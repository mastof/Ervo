// Programa de afiliados (migração 040). Afiliados são cadastrados pelo admin da plataforma.
//  - Link: ervo.com.br/?ref=codigo grava o cookie ervo_ref (60 dias, primeiro toque) e volta para a mesma página sem
//    o ?ref=. A resposta é igual para código válido ou não (não dá para descobrir quem é afiliado).
//  - Cadastro: a conta nova guarda o afiliado do cookie ou do cupom dele (src/auth.js chama afiliadoDoCadastro).
//    Cupom de afiliado usado depois (tela Planos) também vale, pela rotina abaixo (cupom_usos).
//  - Comissão: % de cada pagamento da conta indicada (assinatura_pagamentos), por N meses desde o 1º pagamento,
//    sobre o valor efetivo (sem estorno/contestação) e liberada 30 dias depois. Recalculada a cada rodada.
//  - Repasse: o admin paga por Pix e registra no painel; saldo = comissões liberadas − repasses.
//  - Painel do afiliado: link secreto (/afiliado.html#token, só o sha256 fica no banco), sem dados dos clientes.
import crypto from 'node:crypto';
import { pool, transacao, query } from './db.js';
import { sha, ipDe, lerCookie, bloqueado, registrarFalha, emailValido, limparEmail } from './auth.js';
import { lerRegrasCupom } from './assinatura.js';

const COOKIE = 'ervo_ref';
const DIAS_COOKIE = 60;
const DIAS_LIBERAR = 30;
export const codigoValido = (s) => typeof s === 'string' && /^[a-z0-9-]{3,40}$/.test(s);
const seguro = () => /^https:/i.test(process.env.APP_URL || '');
const dinheiro = (n) => Math.round((Number(n) || 0) * 100) / 100;

// ---------- código do link (cache curto: o link é aberto por visitantes, não consulta o banco a cada visita) ----------
const cacheCodigos = new Map(); // codigo -> { id, ate }
async function afiliadoAtivoPorCodigo(codigo) {
  if (!codigoValido(codigo)) return null;
  const c = cacheCodigos.get(codigo);
  if (c && c.ate > Date.now()) return c.id;
  const id = (await pool.query('SELECT id FROM afiliados WHERE lower(codigo) = $1 AND ativo = 1', [codigo])).rows[0]?.id ?? null;
  if (cacheCodigos.size > 5000) cacheCodigos.clear();
  cacheCodigos.set(codigo, { id, ate: Date.now() + 60_000 });
  return id;
}
const esquecerCodigos = () => cacheCodigos.clear();

// GET de página no endereço principal com ?ref=: grava o cookie (se válido e sem um anterior) e devolve 302 para a
// mesma página sem o ref. Destino montado só com o path do pedido (nunca vira redirecionamento aberto).
export async function capturarRef(req, res, url) {
  const ref = String(url.searchParams.get('ref') || '').trim().toLowerCase().slice(0, 60);
  const cab = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'same-origin' };
  try {
    if (!lerCookie(req, COOKIE)) {
      const id = await afiliadoAtivoPorCodigo(ref);
      if (id) {
        cab['Set-Cookie'] = `${COOKIE}=${ref}; Path=/; Max-Age=${DIAS_COOKIE * 86400}; HttpOnly; SameSite=Lax${seguro() ? '; Secure' : ''}`;
        pool.query('UPDATE afiliados SET cliques = cliques + 1 WHERE id = $1', [id]).catch(() => {});
      }
    }
  } catch (e) { console.error(`Afiliados (link): ${e.message}`); }
  const resto = new URLSearchParams(url.searchParams);
  resto.delete('ref');
  const caminho = url.pathname.startsWith('//') ? '/' : url.pathname;
  cab.Location = `${caminho}${resto.size ? `?${resto}` : ''}`;
  res.writeHead(302, cab);
  res.end();
}

// cadastro de conta: de quem é a indicação (cookie do link primeiro; senão o cupom do afiliado). Recusa autoindicação.
export async function afiliadoDoCadastro(req, cupom, email) {
  let id = null, origem = null;
  const ref = lerCookie(req, COOKIE);
  if (ref) { id = await afiliadoAtivoPorCodigo(String(ref).toLowerCase()).catch(() => null); origem = id ? 'link' : null; }
  if (!id && cupom?.afiliado_id) {
    id = (await pool.query('SELECT id FROM afiliados WHERE id = $1 AND ativo = 1', [cupom.afiliado_id])).rows[0]?.id ?? null;
    origem = id ? 'cupom' : null;
  }
  if (!id) return null;
  const a = (await pool.query('SELECT email FROM afiliados WHERE id = $1', [id])).rows[0];
  if (a?.email && limparEmail(a.email) === limparEmail(email)) return null; // o próprio afiliado criando conta
  return { id, origem };
}

// ---------- comissões (rotina idempotente: cria as que faltam e recalcula as existentes) ----------
// valor efetivo do pagamento: tira o maior entre o valor estornado e a fração de dias estornados
const BASE = `GREATEST(0, p.valor - GREATEST(COALESCE(p.valor_estornado, 0),
  CASE WHEN p.dias > 0 THEN p.valor * p.dias_estornados::double precision / p.dias ELSE 0 END))`;

let rodando = null;
export function atualizarComissoes() {
  rodando ??= (async () => {
    try {
      await transacao(async () => {
        // cupom de afiliado usado depois do cadastro (tela Planos): a conta sem indicação passa a ser dele
        await query(`UPDATE contas c SET afiliado_id = cu.afiliado_id, afiliado_origem = 'cupom', afiliado_em = u.usado_em
          FROM cupom_usos u JOIN cupons cu ON cu.id = u.cupom_id JOIN afiliados a ON a.id = cu.afiliado_id AND a.ativo = 1
          WHERE u.conta_id = c.id AND c.afiliado_id IS NULL
            AND NOT EXISTS (SELECT 1 FROM usuarios x WHERE x.conta_id = c.id AND a.email IS NOT NULL AND lower(x.email) = lower(a.email))`);
        // comissões novas: pagamentos com valor, depois da indicação, dentro da janela de meses do afiliado ativo
        await query(`INSERT INTO afiliado_comissoes (afiliado_id, conta_id, pagamento_id, data, base, pct, valor, libera_em)
          SELECT c.afiliado_id, c.id, p.id, p.data, round((${BASE})::numeric, 2), a.pct,
                 round(((${BASE}) * a.pct / 100)::numeric, 2), p.data + ${DIAS_LIBERAR}
          FROM assinatura_pagamentos p
          JOIN contas c ON c.id = p.conta_id AND c.afiliado_id IS NOT NULL
          JOIN afiliados a ON a.id = c.afiliado_id AND a.ativo = 1
          WHERE p.valor > 0 AND p.data >= c.afiliado_em::date
            AND (a.meses IS NULL OR p.data < (
              SELECT min(p2.data) FROM assinatura_pagamentos p2 WHERE p2.conta_id = c.id AND p2.valor > 0 AND p2.data >= c.afiliado_em::date
            ) + make_interval(months => a.meses))
          ON CONFLICT (pagamento_id) DO NOTHING`);
        // estorno/contestação depois da comissão (ou contestação ganha): o valor acompanha, mesmo já repassado
        await query(`UPDATE afiliado_comissoes k SET base = round((${BASE})::numeric, 2), valor = round(((${BASE}) * k.pct / 100)::numeric, 2)
          FROM assinatura_pagamentos p
          WHERE p.id = k.pagamento_id AND k.base IS DISTINCT FROM round((${BASE})::numeric, 2)`);
      });
    } catch (e) {
      console.error(`Afiliados (comissões): ${e.message}`);
    } finally { rodando = null; }
  })();
  return rodando;
}
// roda sozinha a cada 10 minutos (os pagamentos chegam pelo webhook da Stripe e pelo painel)
if (process.env.AFILIADOS_ROTINA !== '0') setInterval(() => atualizarComissoes(), 10 * 60_000).unref();

// totais de um afiliado (ou de todos): liberado, a liberar, repassado e saldo
const TOTAIS = `SELECT a.id,
    COALESCE((SELECT sum(valor) FROM afiliado_comissoes k WHERE k.afiliado_id = a.id AND k.libera_em <= CURRENT_DATE), 0) AS liberado,
    COALESCE((SELECT sum(valor) FROM afiliado_comissoes k WHERE k.afiliado_id = a.id AND k.libera_em > CURRENT_DATE), 0) AS a_liberar,
    COALESCE((SELECT sum(valor) FROM afiliado_repasses r WHERE r.afiliado_id = a.id), 0) AS repassado,
    (SELECT count(*) FROM contas c WHERE c.afiliado_id = a.id)::int AS indicados,
    (SELECT count(DISTINCT k.conta_id) FROM afiliado_comissoes k WHERE k.afiliado_id = a.id)::int AS pagantes
  FROM afiliados a`;
const comTotais = (a, t) => ({
  ...a, liberado: dinheiro(t?.liberado), a_liberar: dinheiro(t?.a_liberar), repassado: dinheiro(t?.repassado),
  saldo: dinheiro((t?.liberado || 0) - (t?.repassado || 0)), indicados: t?.indicados || 0, pagantes: t?.pagantes || 0,
});
const mascararPix = (p) => {
  const s = String(p || '');
  if (!s) return '';
  if (s.length <= 6) return '•••';
  return `${s.slice(0, 3)}${'•'.repeat(Math.min(8, s.length - 5))}${s.slice(-2)}`;
};
// benefício do cupom em poucas palavras (cupom de afiliado pode ser de qualquer tipo: %, R$ ou dias grátis)
const fmt = (n) => String(Number(n) || 0).replace('.', ',');
const beneficioCupom = (c) => (c.tipo === 'dias' ? `${fmt(c.valor)} dias grátis`
  : c.tipo === 'valor' ? `R$ ${(Number(c.valor) || 0).toFixed(2).replace('.', ',')} de desconto na 1ª cobrança`
  : `${fmt(c.valor)}% de desconto na 1ª cobrança`);
const enderecoBase = () => (process.env.APP_URL || '').replace(/\/$/, '');
const linkDoAfiliado = (codigo) => `${enderecoBase()}/?ref=${codigo}`;

// ---------- API do painel admin: /api/admin/afiliados[/:id[/sub[/subId]]] ----------
const txt = (v, max) => { const s = String(v ?? '').trim(); return s ? s.slice(0, max) : null; };
function limpar(b, a = {}) {
  const num = (v) => (v === '' || v == null ? null : Number(String(v).replace(',', '.')));
  const o = {
    nome: b.nome === undefined ? a.nome : txt(b.nome, 120),
    email: b.email === undefined ? a.email : (txt(b.email, 200) ? limparEmail(b.email) : null),
    telefone: b.telefone === undefined ? a.telefone : txt(b.telefone, 40),
    pix: b.pix === undefined ? a.pix : txt(b.pix, 140),
    codigo: b.codigo === undefined ? a.codigo : String(b.codigo || '').trim().toLowerCase(),
    pct: b.pct === undefined ? a.pct : num(b.pct),
    meses: b.meses === undefined ? a.meses ?? null : (num(b.meses) > 0 ? Math.round(num(b.meses)) : null),
    ativo: b.ativo === undefined ? a.ativo ?? 1 : (b.ativo ? 1 : 0),
    observacoes: b.observacoes === undefined ? a.observacoes ?? null : txt(b.observacoes, 1000),
  };
  const erro = !o.nome ? 'Informe o nome do afiliado.'
    : !codigoValido(o.codigo) ? 'Código do link: de 3 a 40 letras minúsculas, números ou hífen (ex.: ana-souza).'
    : !(o.pct >= 0 && o.pct <= 100) ? 'Comissão: de 0 a 100%.'
    : o.email && !emailValido(o.email) ? 'E-mail inválido.' : null;
  return { o, erro };
}

export async function apiAfiliadosAdmin(req, res, { id, sub, subId }, { admin, enviar, lerJson, registrar }) {
  const n = (v) => (v && /^\d+$/.test(v) ? Number(v) : null);
  // lista
  if (!id && req.method === 'GET') {
    await atualizarComissoes();
    const lista = (await pool.query('SELECT * FROM afiliados ORDER BY ativo DESC, nome')).rows;
    const totais = new Map((await pool.query(TOTAIS)).rows.map((t) => [t.id, t]));
    return enviar(res, 200, lista.map((a) => {
      const { token_hash, pix, ...resto } = a;
      return { ...comTotais(resto, totais.get(a.id)), pix: mascararPix(pix), tem_painel: !!token_hash, link: linkDoAfiliado(a.codigo) };
    }));
  }
  // novo (com cupom opcional: desconto % na 1ª cobrança, ligado ao afiliado)
  if (!id && req.method === 'POST') {
    const b = await lerJson(req);
    const { o, erro } = limpar(b);
    if (erro) return enviar(res, 400, { erro });
    const cupomCodigo = txt(b.cupom_codigo, 40)?.toUpperCase() || null;
    const cupomPct = Number(String(b.cupom_pct ?? '').replace(',', '.'));
    if (cupomCodigo && !/^[A-Z0-9-]{3,40}$/.test(cupomCodigo)) return enviar(res, 400, { erro: 'Cupom: de 3 a 40 letras, números ou hífen.' });
    if (cupomCodigo && !(cupomPct > 0 && cupomPct <= 100)) return enviar(res, 400, { erro: 'Informe o desconto do cupom (1 a 100%).' });
    try {
      const novo = await transacao(async () => {
        const a = (await query(`INSERT INTO afiliados (nome, email, telefone, pix, codigo, pct, meses, ativo, observacoes)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
        [o.nome, o.email, o.telefone, o.pix, o.codigo, o.pct, o.meses, o.ativo, o.observacoes])).rows[0];
        if (cupomCodigo) {
          await query(`INSERT INTO cupons (codigo, descricao, tipo, valor, regras, afiliado_id) VALUES ($1, $2, 'percentual', $3, $4, $5)`,
            [cupomCodigo, `Afiliado: ${o.nome}`, cupomPct, JSON.stringify({ primeira_compra: true }), a.id]);
        }
        return a;
      });
      esquecerCodigos();
      await registrar(admin, 'criou_afiliado', null, `${o.nome} · ${o.codigo} · ${o.pct}%${cupomCodigo ? ` · cupom ${cupomCodigo}` : ''}`, req);
      return enviar(res, 201, { id: novo.id });
    } catch (e) {
      if (e.code === '23505') return enviar(res, 409, { erro: String(e.constraint).includes('cupons') ? 'Já existe um cupom com esse código.' : 'Já existe um afiliado com esse código de link.' });
      throw e;
    }
  }
  const afiliadoId = n(id);
  const atual = afiliadoId ? (await pool.query('SELECT * FROM afiliados WHERE id = $1', [afiliadoId])).rows[0] : null;
  if (!atual) return enviar(res, 404, { erro: 'Afiliado não encontrado.' });

  // detalhe: dados, contas indicadas, comissões, repasses e cupons
  if (!sub && req.method === 'GET') {
    await atualizarComissoes();
    const t = (await pool.query(`${TOTAIS} WHERE a.id = $1`, [afiliadoId])).rows[0];
    const contas = (await pool.query(`SELECT c.id, c.nome, c.slug, c.afiliado_origem, c.afiliado_em, c.pago_ate, c.cortesia, c.ativo,
        COALESCE((SELECT sum(valor) FROM afiliado_comissoes k WHERE k.conta_id = c.id AND k.afiliado_id = $1), 0) AS comissao
      FROM contas c WHERE c.afiliado_id = $1 ORDER BY c.afiliado_em DESC NULLS LAST`, [afiliadoId])).rows;
    const comissoes = (await pool.query(`SELECT k.id, k.data, k.base, k.pct, k.valor, k.libera_em, c.nome AS conta_nome, c.slug
      FROM afiliado_comissoes k JOIN contas c ON c.id = k.conta_id WHERE k.afiliado_id = $1 ORDER BY k.data DESC, k.id DESC LIMIT 300`, [afiliadoId])).rows;
    const repasses = (await pool.query(`SELECT r.id, r.data, r.valor, r.observacoes, a.nome AS admin_nome
      FROM afiliado_repasses r LEFT JOIN admins a ON a.id = r.admin_id WHERE r.afiliado_id = $1 ORDER BY r.data DESC, r.id DESC`, [afiliadoId])).rows;
    // cupons completos (como a aba Cupons recebe): a tela do afiliado edita, pausa e exclui com o mesmo formulário
    const cupons = (await pool.query('SELECT * FROM cupons WHERE afiliado_id = $1 ORDER BY ativo DESC, id', [afiliadoId])).rows
      .map((c) => ({ ...c, beneficio: beneficioCupom(c), regras: lerRegrasCupom(c) }));
    const { token_hash, ...dados } = atual;
    return enviar(res, 200, { ...comTotais(dados, t), tem_painel: !!token_hash, link: linkDoAfiliado(atual.codigo), contas, comissoes, repasses, cupons });
  }
  // editar (o % novo vale para as comissões que ainda vão nascer)
  if (!sub && req.method === 'PUT') {
    const { o, erro } = limpar(await lerJson(req), atual);
    if (erro) return enviar(res, 400, { erro });
    try {
      await pool.query(`UPDATE afiliados SET nome = $1, email = $2, telefone = $3, pix = $4, codigo = $5, pct = $6, meses = $7, ativo = $8, observacoes = $9 WHERE id = $10`,
        [o.nome, o.email, o.telefone, o.pix, o.codigo, o.pct, o.meses, o.ativo, o.observacoes, afiliadoId]);
    } catch (e) {
      if (e.code === '23505') return enviar(res, 409, { erro: 'Já existe um afiliado com esse código de link.' });
      throw e;
    }
    esquecerCodigos();
    await registrar(admin, 'alterou_afiliado', null, `${o.nome} · ${o.codigo} · ${o.pct}%${o.ativo ? '' : ' (inativo)'}`, req);
    return enviar(res, 200, { ok: true });
  }
  // excluir: só sem comissões nem repasses (com histórico, desative)
  if (!sub && req.method === 'DELETE') {
    const tem = (await pool.query('SELECT (SELECT count(*) FROM afiliado_comissoes WHERE afiliado_id = $1) + (SELECT count(*) FROM afiliado_repasses WHERE afiliado_id = $1) AS n', [afiliadoId])).rows[0].n;
    if (Number(tem)) return enviar(res, 409, { erro: 'Este afiliado já tem comissões ou repasses. Desative em vez de excluir.' });
    await pool.query('DELETE FROM afiliados WHERE id = $1', [afiliadoId]);
    esquecerCodigos();
    await registrar(admin, 'excluiu_afiliado', null, atual.nome, req);
    return enviar(res, 200, { ok: true });
  }
  // link secreto do painel do afiliado (gera um novo; o anterior para de valer). Mostrado UMA vez.
  if (sub === 'painel' && req.method === 'POST') {
    const token = crypto.randomBytes(32).toString('base64url');
    await pool.query('UPDATE afiliados SET token_hash = $1, token_em = LOCALTIMESTAMP(0) WHERE id = $2', [sha(token), afiliadoId]);
    await registrar(admin, 'gerou_link_afiliado', null, atual.nome, req);
    return enviar(res, 200, { url: `${enderecoBase()}/afiliado.html#${token}` });
  }
  if (sub === 'painel' && req.method === 'DELETE') {
    await pool.query('UPDATE afiliados SET token_hash = NULL, token_em = NULL WHERE id = $1', [afiliadoId]);
    await registrar(admin, 'desligou_link_afiliado', null, atual.nome, req);
    return enviar(res, 200, { ok: true });
  }
  // repasse por Pix: até o saldo liberado
  if (sub === 'repasses' && !subId && req.method === 'POST') {
    const b = await lerJson(req);
    const valor = dinheiro(String(b.valor ?? '').replace(',', '.'));
    const data = /^\d{4}-\d{2}-\d{2}$/.test(String(b.data || '')) ? b.data : null;
    if (!(valor > 0)) return enviar(res, 400, { erro: 'Informe o valor do repasse.' });
    if (!data) return enviar(res, 400, { erro: 'Informe a data do repasse.' });
    await atualizarComissoes();
    const t = comTotais({}, (await pool.query(`${TOTAIS} WHERE a.id = $1`, [afiliadoId])).rows[0]);
    if (valor > t.saldo + 0.001) return enviar(res, 400, { erro: `O saldo liberado é de R$ ${t.saldo.toFixed(2).replace('.', ',')}.` });
    await pool.query('INSERT INTO afiliado_repasses (afiliado_id, data, valor, observacoes, admin_id) VALUES ($1, $2, $3, $4, $5)',
      [afiliadoId, data, valor, txt(b.observacoes, 300), admin.id]);
    await registrar(admin, 'repasse_afiliado', null, `${atual.nome} · R$ ${valor.toFixed(2)}`, req);
    return enviar(res, 201, { ok: true });
  }
  if (sub === 'repasses' && subId && req.method === 'DELETE') {
    const r = await pool.query('DELETE FROM afiliado_repasses WHERE id = $1 AND afiliado_id = $2 RETURNING valor', [n(subId), afiliadoId]);
    if (!r.rowCount) return enviar(res, 404, { erro: 'Repasse não encontrado.' });
    await registrar(admin, 'apagou_repasse_afiliado', null, `${atual.nome} · R$ ${Number(r.rows[0].valor).toFixed(2)}`, req);
    return enviar(res, 200, { ok: true });
  }
  // cupom novo ligado ao afiliado (desconto % na 1ª cobrança)
  if (sub === 'cupons' && !subId && req.method === 'POST') {
    const b = await lerJson(req);
    const codigo = txt(b.codigo, 40)?.toUpperCase() || '';
    const pct = Number(String(b.pct ?? '').replace(',', '.'));
    if (!/^[A-Z0-9-]{3,40}$/.test(codigo)) return enviar(res, 400, { erro: 'Código do cupom: de 3 a 40 letras, números ou hífen.' });
    if (!(pct > 0 && pct <= 100)) return enviar(res, 400, { erro: 'Desconto: de 1 a 100%.' });
    try {
      await pool.query(`INSERT INTO cupons (codigo, descricao, tipo, valor, regras, afiliado_id) VALUES ($1, $2, 'percentual', $3, $4, $5)`,
        [codigo, `Afiliado: ${atual.nome}`, pct, JSON.stringify({ primeira_compra: true }), afiliadoId]);
    } catch (e) {
      if (e.code === '23505') return enviar(res, 409, { erro: 'Já existe um cupom com esse código.' });
      throw e;
    }
    await registrar(admin, 'criou_cupom_afiliado', null, `${atual.nome} · ${codigo} · ${pct}%`, req);
    return enviar(res, 201, { ok: true });
  }
  // vincular uma conta à mão (pelo endereço) ou desvincular
  if (sub === 'contas' && !subId && req.method === 'POST') {
    const slug = String((await lerJson(req)).slug || '').trim().toLowerCase();
    const c = (await pool.query('SELECT id, nome, afiliado_id FROM contas WHERE slug = $1', [slug])).rows[0];
    if (!c) return enviar(res, 404, { erro: 'Conta não encontrada (use o endereço, ex.: ana-souza).' });
    if (c.afiliado_id && c.afiliado_id !== afiliadoId) return enviar(res, 409, { erro: 'Esta conta já é indicação de outro afiliado.' });
    await pool.query(`UPDATE contas SET afiliado_id = $1, afiliado_origem = 'admin', afiliado_em = COALESCE(afiliado_em, LOCALTIMESTAMP(0)) WHERE id = $2`, [afiliadoId, c.id]);
    await registrar(admin, 'vinculou_conta_afiliado', c.id, `${atual.nome} ← ${c.nome}`, req);
    return enviar(res, 200, { ok: true });
  }
  if (sub === 'contas' && subId && req.method === 'DELETE') {
    const r = await pool.query('UPDATE contas SET afiliado_id = NULL, afiliado_origem = NULL, afiliado_em = NULL WHERE id = $1 AND afiliado_id = $2 RETURNING nome', [n(subId), afiliadoId]);
    if (!r.rowCount) return enviar(res, 404, { erro: 'Conta não encontrada.' });
    await registrar(admin, 'desvinculou_conta_afiliado', n(subId), `${atual.nome} ✕ ${r.rows[0].nome}`, req);
    return enviar(res, 200, { ok: true });
  }
  return enviar(res, 405, { erro: 'Método não permitido.' });
}

// ---------- painel do afiliado: GET /api/afiliado (cabeçalho X-Afiliado com o token do link) ----------
// Sem dados dos clientes: cada conta indicada vira "Cliente 1, 2…" (ordem de chegada) e só mostra mês e status.
export async function apiPainelAfiliado(req, res, { enviar }) {
  if (req.method !== 'GET') return enviar(res, 405, { erro: 'Método não permitido.' });
  const ip = ipDe(req);
  if (bloqueado(`afiliado:${ip}`, 20, 15)) return enviar(res, 429, { erro: 'Muitas tentativas. Aguarde alguns minutos.' });
  const token = String(req.headers['x-afiliado'] || '');
  const a = /^[\w-]{40,60}$/.test(token) ? (await pool.query('SELECT * FROM afiliados WHERE token_hash = $1', [sha(token)])).rows[0] : null;
  if (!a) { registrarFalha(`afiliado:${ip}`, 15); return enviar(res, 404, { erro: 'Link inválido ou desligado. Peça um novo ao Ervo.' }); }
  await atualizarComissoes();
  const t = (await pool.query(`${TOTAIS} WHERE a.id = $1`, [a.id])).rows[0];
  const contas = (await pool.query(`SELECT c.id, c.afiliado_em::date AS desde,
      EXISTS (SELECT 1 FROM afiliado_comissoes k WHERE k.conta_id = c.id AND k.afiliado_id = $1) AS pagou,
      (c.pago_ate IS NOT NULL AND c.pago_ate >= CURRENT_DATE) AS ativa
    FROM contas c WHERE c.afiliado_id = $1 ORDER BY c.afiliado_em NULLS LAST, c.id`, [a.id])).rows;
  const numero = new Map(contas.map((c, i) => [c.id, i + 1]));
  const comissoes = (await pool.query(`SELECT conta_id, data, base, pct, valor, libera_em FROM afiliado_comissoes
    WHERE afiliado_id = $1 ORDER BY data DESC, id DESC LIMIT 200`, [a.id])).rows;
  const repasses = (await pool.query('SELECT data, valor FROM afiliado_repasses WHERE afiliado_id = $1 ORDER BY data DESC, id DESC', [a.id])).rows;
  const cupons = (await pool.query('SELECT codigo, tipo, valor FROM cupons WHERE afiliado_id = $1 AND ativo = 1 ORDER BY id', [a.id])).rows;
  return enviar(res, 200, {
    nome: a.nome, ativo: !!a.ativo, pct: a.pct, meses: a.meses, link: linkDoAfiliado(a.codigo), cliques: a.cliques,
    cupons: cupons.map((c) => ({ codigo: c.codigo, beneficio: beneficioCupom(c) })),
    totais: comTotais({}, t), dias_liberar: DIAS_LIBERAR, dias_cookie: DIAS_COOKIE, pix: mascararPix(a.pix),
    clientes: contas.map((c) => ({ numero: numero.get(c.id), desde: c.desde, pagou: c.pagou, ativa: c.ativa })),
    comissoes: comissoes.map((k) => ({ cliente: numero.get(k.conta_id) ?? null, data: k.data, base: k.base, pct: k.pct, valor: k.valor, libera_em: k.libera_em })),
    repasses,
  });
}
