// Importa os dados da versão antiga (arquivo SQLite data/consultorio.db) para uma conta nova no PostgreSQL.
// Uso: node scripts/importar-sqlite.js --db data/consultorio.db --consultorio "Nome do consultório"
//        --nome "Nome da nutricionista" --email email@exemplo.com [--saida arquivo.txt]
// Cria a conta e a usuária responsável com senha provisória (mostrada no fim ou gravada em --saida).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
try { process.loadEnvFile(path.join(raiz, '.env')); } catch { /* usa as variáveis do ambiente */ }
const { pool, comConta, query } = await import('../src/db.js');
const { migrar } = await import('../src/migrar.js');
const { hashSenha, senhaProvisoria } = await import('../src/auth.js');
const { DIAS_TESTE } = await import('../src/assinatura.js');

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
const email = String(args.email || '').trim().toLowerCase();
if (!args.db || !args.consultorio || !args.nome || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
  console.error('Uso: node scripts/importar-sqlite.js --db data/consultorio.db --consultorio "Nome" --nome "Nutricionista" --email email@exemplo.com');
  process.exit(1);
}
if (!fs.existsSync(args.db)) { console.error(`Arquivo não encontrado: ${args.db}`); process.exit(1); }

const sqlite = new DatabaseSync(args.db, { readOnly: true });
const existe = (t) => !!sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
const colunasPg = async (t) => new Map((await pool.query(
  `SELECT column_name, data_type FROM information_schema.columns WHERE table_name = $1 AND table_schema = current_schema()`, [t])).rows.map((r) => [r.column_name, r.data_type]));

// ordem respeita as ligações; mapas traduzem os ids antigos para os novos
const ORDEM = [
  ['pacientes', {}], ['consultas', { paciente_id: 'pacientes' }], ['pagamentos', { paciente_id: 'pacientes', consulta_id: 'consultas' }],
  ['exames', { paciente_id: 'pacientes' }], ['avaliacoes', { paciente_id: 'pacientes' }], ['documentos', { paciente_id: 'pacientes' }],
  ['planos', { paciente_id: 'pacientes' }], ['atendimentos', { paciente_id: 'pacientes' }], ['prescricoes', { paciente_id: 'pacientes' }],
  ['pedidos', { paciente_id: 'pacientes' }], ['fotos', { paciente_id: 'pacientes' }], ['modelos_plano', {}], ['orientacoes', {}],
  ['despesas_fixas', {}], ['despesas', { fixa_id: 'despesas_fixas' }], ['ajustes', {}],
  ['wa_fila', { paciente_id: 'pacientes', consulta_id: 'consultas' }], ['wa_recebidas', { paciente_id: 'pacientes', consulta_id: 'consultas' }],
];

let conta = null;
try {
  await migrar(path.join(raiz, 'migracoes'));
  const ja = await pool.query('SELECT 1 FROM usuarios WHERE lower(email) = $1', [email]);
  if (ja.rowCount) throw new Error('Já existe um usuário com este e-mail.');

  const senha = senhaProvisoria();
  // mesmo período de teste e plano de uma conta criada pelo site (sem teste_ate a conta já nasceria "vencida", só leitura)
  conta = (await pool.query(`INSERT INTO contas (nome, teste_ate, plano_id) VALUES ($1, CURRENT_DATE + $2::int,
    (SELECT id FROM planos_assinatura WHERE ativo = 1 ORDER BY ordem, id LIMIT 1)) RETURNING id`, [args.consultorio, DIAS_TESTE])).rows[0].id;
  await pool.query(`INSERT INTO usuarios (conta_id, nome, email, senha_hash, papel, trocar_senha) VALUES ($1, $2, $3, $4, 'dono', 1)`,
    [conta, args.nome, email, await hashSenha(senha)]);

  const contagem = {};
  await comConta(conta, async () => {
    await query('BEGIN');
    try {
      const mapas = {};
      for (const [tabela, ligacoes] of ORDEM) {
        if (!existe(tabela)) continue;
        const destino = await colunasPg(tabela);
        mapas[tabela] = new Map();
        const linhas = sqlite.prepare(`SELECT * FROM ${tabela}`).all();
        for (const l of linhas) {
          const o = {};
          for (const [k, v] of Object.entries(l)) {
            if (k === 'id' || k === 'conta_id' || !destino.has(k)) continue;
            // datas vazias da versão antiga viram "sem data"
            o[k] = v instanceof Uint8Array ? Buffer.from(v) : v === '' && /date|timestamp/.test(destino.get(k)) ? null : v;
          }
          for (const [col, alvo] of Object.entries(ligacoes)) if (o[col] != null) o[col] = mapas[alvo]?.get(o[col]) ?? null;
          if (tabela === 'ajustes' && o.chave === 'whatsapp') { // a conexão do WhatsApp é refeita na conta nova
            const c = JSON.parse(o.valor || '{}');
            for (const k of ['segredo', 'token', 'chave_webhook', 'url', 'sessao', 'iniciar_servidor']) delete c[k];
            o.valor = JSON.stringify({ ...c, ativo: false });
          }
          if ('paciente_id' in ligacoes && o.paciente_id == null && !tabela.startsWith('wa_')) continue; // registro sem paciente
          const cols = Object.keys(o);
          const sql = `INSERT INTO ${tabela} (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})${'id' in l ? ' RETURNING id' : ''}`;
          const r = await query(sql, cols.map((c) => o[c]));
          if ('id' in l) mapas[tabela].set(l.id, r.rows[0].id);
        }
        contagem[tabela] = linhas.length;
      }
      await query('COMMIT');
    } catch (e) { await query('ROLLBACK'); throw e; }
  });

  console.log(`Conta "${args.consultorio}" criada (id ${conta}). Importado:`);
  for (const [t, n] of Object.entries(contagem)) if (n) console.log(`  ${t}: ${n}`);
  const msg = `Acesso: ${email}\nSenha provisória: ${senha}\n(o sistema pede para trocar no primeiro acesso)\n`;
  if (args.saida) { fs.writeFileSync(args.saida, msg, { mode: 0o600 }); console.log(`Senha provisória gravada em ${args.saida}`); } else console.log(msg);
} catch (e) {
  console.error('Importação cancelada:', e.message);
  if (conta) await pool.query('DELETE FROM contas WHERE id = $1', [conta]).catch(() => {}); // nada fica pela metade
  process.exitCode = 1;
} finally {
  sqlite.close();
  await pool.end();
}
