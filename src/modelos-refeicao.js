// Modelos de refeição da conta (dado clínico: só nutricionistas, como os modelos de plano).
// GET/POST /api/modelos-refeicao   ·   PUT/DELETE /api/modelos-refeicao/:id
// Guardam os itens de UMA opção de refeição do plano alimentar ("Salvar como modelo" na refeição) para
// carregar em outro plano ("Carregar modelo"). Os valores nutricionais continuam vindo da TACO pela tela.
import { query } from './db.js';

const MAX_ITENS = 40;
const MAX_MODELOS = 500;
const texto = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const numero = (v, max = 100000) => {
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : Number(v);
  return v === '' || v == null || !Number.isFinite(n) || n < 0 || n >= max ? null : n;
};
const idValido = (v) => (Number.isInteger(Number(v)) && Number(v) > 0 && Number(v) < 2 ** 31 ? Number(v) : null);

// mesmo formato dos itens do plano; o que não for desse formato fica de fora
function limparItem(i) {
  if (!i || typeof i !== 'object') return null;
  const o = {
    alimento_id: idValido(i.alimento_id), nome: texto(i.nome, 160), qtd: numero(i.qtd) ?? 0,
    medida: texto(i.medida, 80), subs: texto(i.subs, 400),
  };
  if (!o.alimento_id) delete o.alimento_id;
  if (i.manual && typeof i.manual === 'object') {
    o.manual = Object.fromEntries(['kcal', 'p', 'c', 'g'].map((k) => [k, numero(i.manual[k]) ?? '']));
    const aviso = texto(i.aviso, 120);
    if (aviso) o.aviso = aviso;
  } else if (i.por100 && typeof i.por100 === 'object') {
    // receita: valores por 100 g calculados na tela (chaves curtas de nutrientes, só números)
    o.por100 = Object.fromEntries(Object.entries(i.por100).filter(([k]) => /^[a-z_]{1,12}$/.test(k)).slice(0, 40)
      .map(([k, v]) => [k, k === 'incompleto' ? !!v : numero(v) ?? 0]));
    const receita = idValido(i.receita_id);
    if (receita) o.receita_id = receita;
  } else if (!o.alimento_id) return null;
  return o.nome || o.alimento_id ? o : null;
}

const limpar = (b) => ({
  titulo: texto(b?.titulo, 120),
  itens: (Array.isArray(b?.itens) ? b.itens : []).slice(0, MAX_ITENS).map(limparItem).filter(Boolean),
});
const saida = (m) => ({ id: m.id, titulo: m.titulo, itens: JSON.parse(m.itens || '[]'), atualizado_em: m.atualizado_em });

export async function apiModelosRefeicao(req, res, partes, { enviar, lerJson }) {
  const id = partes[2] ? idValido(partes[2]) : null;
  if (partes[2] && !id) return enviar(res, 404, { erro: 'Modelo não encontrado.' });
  if (!id) {
    if (req.method === 'GET') {
      const { rows } = await query('SELECT * FROM modelos_refeicao ORDER BY lower(titulo), id');
      return enviar(res, 200, rows.map(saida));
    }
    if (req.method === 'POST') {
      const m = limpar(await lerJson(req));
      if (!m.titulo) return enviar(res, 400, { erro: 'Dê um nome ao modelo.' });
      if (!m.itens.length) return enviar(res, 400, { erro: 'A refeição precisa de pelo menos um alimento para virar modelo.' });
      if (Number((await query('SELECT count(*) AS n FROM modelos_refeicao')).rows[0].n) >= MAX_MODELOS) {
        return enviar(res, 400, { erro: `Limite de ${MAX_MODELOS} modelos de refeição. Exclua os que não usa mais.` });
      }
      const { rows } = await query('INSERT INTO modelos_refeicao (titulo, itens) VALUES ($1, $2) RETURNING *', [m.titulo, JSON.stringify(m.itens)]);
      return enviar(res, 201, saida(rows[0]));
    }
    return enviar(res, 405, { erro: 'Método não permitido.' });
  }
  if (req.method === 'PUT') {
    const m = limpar(await lerJson(req));
    if (!m.titulo) return enviar(res, 400, { erro: 'Dê um nome ao modelo.' });
    // sem itens no corpo: só renomeia
    const { rows } = await query(
      `UPDATE modelos_refeicao SET titulo = $1, itens = CASE WHEN $2::text = '[]' THEN itens ELSE $2::text END,
        atualizado_em = LOCALTIMESTAMP(0) WHERE id = $3 RETURNING *`, [m.titulo, JSON.stringify(m.itens), id]);
    if (!rows.length) return enviar(res, 404, { erro: 'Modelo não encontrado.' });
    return enviar(res, 200, saida(rows[0]));
  }
  if (req.method === 'DELETE') {
    const { rowCount } = await query('DELETE FROM modelos_refeicao WHERE id = $1', [id]);
    if (!rowCount) return enviar(res, 404, { erro: 'Modelo não encontrado.' });
    res.writeHead(204);
    return res.end();
  }
  return enviar(res, 405, { erro: 'Método não permitido.' });
}
