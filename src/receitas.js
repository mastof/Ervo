// Receitas culinárias da conta (dado clínico: só nutricionistas).
// GET/POST /api/receitas   ·   GET/PUT/DELETE /api/receitas/:id
// Cada receita é ABERTA (o consultório todo vê e usa) ou FECHADA (só quem criou vê). Só quem criou — ou a
// responsável pela conta — altera e exclui. As regras ficam nas policies da migração 013; aqui só respondemos claro.
// Os valores nutricionais são calculados na tela pela TACO (a partir de alimento_id + gramas), como no plano.
import { query } from './db.js';

const MAX_INGREDIENTES = 60;
const texto = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const numero = (v) => {
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : Number(v);
  return v === '' || v == null || !Number.isFinite(n) ? null : n;
};

function limparIngrediente(i) {
  if (!i || typeof i !== 'object') return null;
  const nome = texto(i.nome, 160);
  const alimentoId = Number.isInteger(Number(i.alimento_id)) && Number(i.alimento_id) > 0 && Number(i.alimento_id) < 100000 ? Number(i.alimento_id) : null;
  if (!nome && !alimentoId) return null;
  const qtd = numero(i.qtd);
  const o = { alimento_id: alimentoId, nome: nome || '', qtd: qtd != null && qtd >= 0 && qtd < 100000 ? qtd : 0, medida: texto(i.medida, 80) || '' };
  if (!alimentoId) {
    // fora da TACO: valores da quantidade usada, digitados
    const m = i.manual && typeof i.manual === 'object' ? i.manual : {};
    o.manual = Object.fromEntries(['kcal', 'p', 'c', 'g'].map((k) => {
      const n = numero(m[k]);
      return [k, n != null && n >= 0 && n < 100000 ? n : ''];
    }));
  }
  return o;
}

function limpar(b) {
  const porcoes = numero(b.porcoes);
  return {
    titulo: texto(b.titulo, 160),
    categoria: texto(b.categoria, 60),
    porcoes: porcoes != null && porcoes > 0 && porcoes <= 200 ? porcoes : 1,
    medida_porcao: texto(b.medida_porcao, 80),
    ingredientes: JSON.stringify((Array.isArray(b.ingredientes) ? b.ingredientes : []).slice(0, MAX_INGREDIENTES).map(limparIngrediente).filter(Boolean)),
    preparo: texto(b.preparo, 8000),
    aberta: b.aberta === true,
  };
}

// quem criou e se o usuário atual pode mudar vêm do banco (mesma regra das policies); conta_id não sai na resposta
const COLUNAS = `r.id, r.titulo, r.categoria, r.porcoes, r.medida_porcao, r.ingredientes, r.preparo, r.aberta,
  r.criado_em, r.atualizado_em, u.nome AS autor, coalesce(r.nutricionista_id = usuario_atual(), false) AS minha,
  coalesce(r.nutricionista_id = usuario_atual(), false) OR responsavel_atual() AS pode_editar`;
const DE = 'FROM receitas r LEFT JOIN usuarios u ON u.id = r.nutricionista_id';
const saida = (r) => r && { ...r, ingredientes: JSON.parse(r.ingredientes || '[]') };
// RLS: só as da conta — e, dentro dela, as abertas, as próprias ou (responsável) todas
const obter = async (id) => (await query(`SELECT ${COLUNAS} ${DE} WHERE r.id = $1`, [id])).rows[0];
const SO_QUEM_CRIOU = 'Só quem criou a receita (ou a responsável pela conta) pode alterá-la. Você pode duplicá-la para ter a sua.';

export async function apiReceitas(req, res, partes, { enviar, lerJson }) {
  const id = partes[2] ? Number(partes[2]) : null;
  if (partes[2] && !(Number.isInteger(id) && id > 0 && id < 2 ** 31)) return enviar(res, 404, { erro: 'Receita não encontrada.' });
  if (!id) {
    if (req.method === 'GET') {
      const { rows } = await query(`SELECT ${COLUNAS} ${DE} ORDER BY lower(coalesce(r.categoria, '')), lower(r.titulo)`);
      return enviar(res, 200, rows.map(saida));
    }
    if (req.method === 'POST') {
      const r = limpar(await lerJson(req));
      if (!r.titulo) return enviar(res, 400, { erro: 'Dê um nome à receita.' });
      // nutricionista_id = quem está logado (padrão da coluna; a policy não deixa criar em nome de outra pessoa)
      const { rows } = await query(`INSERT INTO receitas (titulo, categoria, porcoes, medida_porcao, ingredientes, preparo, aberta)
        VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`, [r.titulo, r.categoria, r.porcoes, r.medida_porcao, r.ingredientes, r.preparo, r.aberta]);
      return enviar(res, 201, saida(await obter(rows[0].id)));
    }
    return enviar(res, 405, { erro: 'Método não permitido.' });
  }
  const atual = await obter(id);
  if (!atual) return enviar(res, 404, { erro: 'Receita não encontrada.' });
  if (req.method === 'GET') return enviar(res, 200, saida(atual));
  if (req.method === 'PUT') {
    if (!atual.pode_editar) return enviar(res, 403, { erro: SO_QUEM_CRIOU });
    const r = limpar(await lerJson(req));
    if (!r.titulo) return enviar(res, 400, { erro: 'Dê um nome à receita.' });
    const { rowCount } = await query(`UPDATE receitas SET titulo = $1, categoria = $2, porcoes = $3, medida_porcao = $4, ingredientes = $5,
      preparo = $6, aberta = $7, atualizado_em = LOCALTIMESTAMP(0) WHERE id = $8`,
    [r.titulo, r.categoria, r.porcoes, r.medida_porcao, r.ingredientes, r.preparo, r.aberta, id]);
    if (!rowCount) return enviar(res, 403, { erro: SO_QUEM_CRIOU }); // a policy recusou
    return enviar(res, 200, saida(await obter(id)));
  }
  if (req.method === 'DELETE') {
    if (!atual.pode_editar) return enviar(res, 403, { erro: SO_QUEM_CRIOU });
    const { rowCount } = await query('DELETE FROM receitas WHERE id = $1', [id]);
    if (!rowCount) return enviar(res, 403, { erro: SO_QUEM_CRIOU });
    res.writeHead(204);
    return res.end();
  }
  return enviar(res, 405, { erro: 'Método não permitido.' });
}
