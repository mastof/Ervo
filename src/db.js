// Acesso ao PostgreSQL.
// Isolamento entre contas (nutricionistas): toda tabela de dados tem conta_id e uma política de Row Level Security
// que só deixa ver/gravar as linhas da conta definida em app.conta_id. Cada requisição autenticada pega uma conexão,
// define app.conta_id e a guarda num AsyncLocalStorage — as consultas usam essa conexão automaticamente.
// Se alguma consulta de dados rodar sem conta definida, o banco dá erro (nunca devolve dados de outra conta).
import pg from 'pg';
import { AsyncLocalStorage } from 'node:async_hooks';

// datas e horários voltam como texto ('2026-10-13', '2026-10-13 14:05:00'), como a interface espera
pg.types.setTypeParser(1082, (v) => v); // date
pg.types.setTypeParser(1114, (v) => v); // timestamp sem fuso
pg.types.setTypeParser(20, (v) => Number(v)); // bigint (COUNT, SUM de inteiros)
pg.types.setTypeParser(1700, (v) => Number(v)); // numeric (AVG, SUM)

export const FUSO = process.env.APP_TIMEZONE || 'America/Sao_Paulo';
if (!process.env.DATABASE_URL) {
  console.error('Falta DATABASE_URL no arquivo .env (endereço do PostgreSQL).');
  process.exit(1);
}

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: Number(process.env.PG_MAX_CONEXOES) || 20,
  options: `-c timezone=${FUSO}`,
  // conexão parada fecha depois de 30 s; e se o banco não der conexão em 10 s, o pedido falha em vez de esperar para sempre
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});
pool.on('error', (e) => console.error('PostgreSQL (conexão ociosa):', e.message));

const contexto = new AsyncLocalStorage();
export const ctx = () => contexto.getStore() || null;

// Roda fn com uma conexão presa à conta (todas as consultas dentro dela enxergam só essa conta)
// extra pode trazer { usuario } (ou { usuarioId }) e { verTodos }. Sem esses campos, o padrão é VER TODOS os
// pacientes da conta (comportamento antigo) — neutro para tarefas em 2º plano, scripts e portal do paciente.
// Só a sessão de uma nutricionista no modo clínica passa verTodos:false, e aí a RLS filtra pelos pacientes dela.
export async function comConta(contaId, fn, extra = {}) {
  if (!Number.isInteger(contaId) || contaId <= 0) throw new Error('Conta inválida.');
  const cliente = await pool.connect();
  const usuarioId = extra.usuario?.id ?? extra.usuarioId ?? null;
  const verTodos = extra.verTodos ?? true;
  const store = { cliente, contaId, ...extra };
  try {
    // app.ver_todos_pac sempre definido: a RLS nega por padrão (migração 038)
    await cliente.query(
      `SELECT set_config('app.conta_id', $1, false), set_config('app.usuario_id', $2, false), set_config('app.ver_todos_pac', $3, false)`,
      [String(contaId), usuarioId == null ? '' : String(usuarioId), verTodos ? 'on' : 'off']);
    return await contexto.run(store, fn);
  } finally {
    // depois daqui, uma promessa que ficou rodando e ainda tente consultar com este contexto recebe erro (a conexão
    // pode já estar com outra conta): ver executor()
    store.liberado = true;
    // a conexão volta para o pool sem conta/usuário definidos; se não der para limpar, é descartada
    try { await cliente.query('RESET app.conta_id; RESET app.usuario_id; RESET app.ver_todos_pac'); cliente.release(); } catch (e) { cliente.release(e); }
  }
}

// Transação dentro do contexto atual (ou numa conexão própria, fora de contexto)
export async function transacao(fn) {
  const atual = ctx();
  if (atual) {
    await atual.cliente.query('BEGIN');
    try { const r = await fn(); await atual.cliente.query('COMMIT'); return r; } catch (e) { await atual.cliente.query('ROLLBACK'); throw e; }
  }
  const cliente = await pool.connect();
  const store = { cliente, contaId: null };
  try {
    await cliente.query('BEGIN');
    const r = await contexto.run(store, fn);
    await cliente.query('COMMIT');
    return r;
  } catch (e) { await cliente.query('ROLLBACK').catch(() => {}); throw e; } finally { store.liberado = true; cliente.release(); }
}

const executor = () => {
  const c = ctx();
  // consulta "atrasada" de um comConta/transação que já terminou: a conexão já voltou ao pool e pode estar com outra conta
  if (c?.liberado) throw new Error('Consulta fora do contexto da conta (a conexão já foi devolvida ao pool).');
  return c?.cliente || pool;
};
export const query = (sql, params = []) => executor().query(sql, params);

// Converte "?" e ":nome" para $1, $2… (ignora textos entre aspas e conversões ::tipo)
function traduzir(sql) {
  const nomes = [];
  let posicionais = 0, saida = '', i = 0, emTexto = false;
  while (i < sql.length) {
    const c = sql[i];
    if (c === "'") { emTexto = !emTexto; saida += c; i++; continue; }
    if (!emTexto && c === '?') { posicionais++; saida += `$${posicionais}`; i++; continue; }
    if (!emTexto && c === ':' && sql[i - 1] !== ':' && sql[i + 1] !== ':' && /[a-z_]/i.test(sql[i + 1] || '')) {
      const m = sql.slice(i + 1).match(/^[a-z_][a-z0-9_]*/i);
      let k = nomes.indexOf(m[0]);
      if (k < 0) { nomes.push(m[0]); k = nomes.length - 1; }
      saida += `$${k + 1}`;
      i += 1 + m[0].length;
      continue;
    }
    saida += c; i++;
  }
  if (posicionais && nomes.length) throw new Error('Não misture ? e :nome na mesma consulta.');
  return { texto: saida, nomes };
}

const SEM_ID = new Set(['documentos', 'ajustes', 'wa_contas']);

// Interface parecida com a do SQLite (all/get/run), mas assíncrona
export function prepare(sql) {
  const { texto: base, nomes } = traduzir(sql);
  const tabela = base.match(/^\s*INSERT\s+INTO\s+(\w+)/i)?.[1];
  const texto = tabela && !SEM_ID.has(tabela) && !/\bRETURNING\b/i.test(base) ? `${base} RETURNING id` : base;
  const valores = (args) => {
    if (nomes.length) {
      const o = args[0] || {};
      return nomes.map((n) => (o[n] === undefined ? null : o[n]));
    }
    return args.map((v) => (v === undefined ? null : v));
  };
  return {
    all: async (...args) => (await query(texto, valores(args))).rows,
    get: async (...args) => (await query(texto, valores(args))).rows[0],
    run: async (...args) => {
      const r = await query(texto, valores(args));
      return { lastInsertRowid: r.rows[0]?.id, changes: r.rowCount };
    },
  };
}
