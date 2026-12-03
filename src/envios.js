// Envio de documentos ao paciente (plano alimentar, resumo da consulta, relatório) por LINK SEGURO.
// A nutricionista envia a folha que está vendo na prévia do PDF: o navegador manda o HTML da folha com as imagens já
// embutidas (data:), e o paciente abre em /d/<token>.
// Segurança (documento de saúde sem login):
//   - token de 32 bytes aleatórios só no caminho do link (nunca em ?query); no banco, só o sha256 (documentos_links)
//   - vale 30 dias, pode ser revogado; erro sempre genérico
//   - antes de mostrar, o paciente confirma a data de nascimento (ou os 4 últimos dígitos do telefone), com o mesmo
//     bloqueio progressivo do login (limite-login.js, escopo 'documento') — um link encaminhado por engano não basta
//   - a folha é servida com CSP em sandbox: nenhum script do documento roda (só /doc-publico.js, o botão de salvar),
//     sem imagens externas, noindex, no-referrer, sem cache
//   - o e-mail leva só o link, nunca o conteúdo clínico
// Canais: 'email' (agora), 'whatsapp' (hoje abre o WhatsApp com a mensagem pronta; com a integração, envia sozinho),
// 'link' (só copia).
import crypto from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { pool, comConta, query } from './db.js';
import { sha, ipDe, emailValido, limparEmail } from './auth.js';
import { enviarEmail, enderecoPublico } from './email.js';
import { situacaoDa } from './assinatura.js';
import { tentarLogin } from './limite-login.js';

export const DIAS_VALIDADE = 30;
const TIPOS = { plano: 'Plano alimentar', consulta: 'Resumo da consulta', relatorio: 'Relatório de acompanhamento', outro: 'Documento' };
const CANAIS = new Set(['link', 'email', 'whatsapp']);
const LIMITE_HTML = 6 * 1024 * 1024; // a folha com logo e gráficos embutidos
const EMAILS_DIA = { teste: 20, pago: 60 };

const escapar = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const soDigitos = (s) => String(s || '').replace(/\D/g, '');

async function lerCorpo(req, limite) {
  const partes = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > limite) throw Object.assign(new Error('Payload muito grande'), { status: 413 });
    partes.push(chunk);
  }
  return Buffer.concat(partes).toString('utf8');
}

// ---------- limpeza da folha ----------
// A folha vem do navegador da nutricionista (é o DOM da prévia). Mesmo servida em sandbox sem scripts, tiramos tudo o
// que não é conteúdo: scripts, frames, formulários, atributos de evento, links e imagens que não sejam data:image.
export function limparFolha(html) {
  let s = String(html || '');
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<(script|style|iframe|frame|frameset|object|embed|applet|form|template|noscript|textarea|select|button|base|link|meta|title)\b[\s\S]*?<\/\1\s*>/gi, '');
  s = s.replace(/<\/?(script|style|iframe|frame|frameset|object|embed|applet|form|template|noscript|input|textarea|select|button|base|link|meta|title)\b[^>]*>/gi, '');
  s = s.replace(/\s(on[a-z]+|formaction|srcset|xlink:href|action|background|ping)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  // src: só data:image/(png|jpeg|webp|gif|svg+xml) ; href: só âncora interna
  s = s.replace(/\s(src|href)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/gi, (todo, attr, _v, a, b, c) => {
    const v = (a ?? b ?? c ?? '').trim();
    if (attr.toLowerCase() === 'src' && /^data:image\/(png|jpe?g|webp|gif|svg\+xml);base64,[a-z0-9+/=\s]+$/i.test(v)) return ` src="${v}"`;
    if (attr.toLowerCase() === 'href' && /^#[\w-]*$/.test(v)) return ` href="${v}"`;
    return '';
  });
  // url(...) dentro de style="..." só para data:
  s = s.replace(/url\(\s*(['"]?)(?!data:image\/)[^)]*\)/gi, 'none');
  s = s.replace(/expression\s*\(/gi, '(');
  return s;
}

// ---------- página pública /d/<token> ----------

const MOLDURA_CSS = `
:root{--fundo:#f3f1ea;--texto:#23262b;--suave:#5c6470;--marca:#237046;--borda:#dcd8cc}
*{box-sizing:border-box}body{margin:0;background:var(--fundo);color:var(--texto);font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.portao{max-width:420px;margin:8vh auto;padding:28px 24px;background:#fff;border:1px solid var(--borda);border-radius:16px;margin-inline:16px}
@media(min-width:460px){.portao{margin-inline:auto}}
.portao h1{font-size:1.25rem;margin:0 0 6px;text-wrap:balance}.portao p{margin:0 0 14px;color:var(--suave)}
.portao label{display:grid;gap:6px;font-weight:600;margin:18px 0 14px}
.portao input{font:inherit;padding:12px 14px;border:1px solid var(--borda);border-radius:10px;width:100%}
.portao button{font:inherit;font-weight:600;background:var(--marca);color:#fff;border:0;border-radius:10px;padding:12px 16px;width:100%;cursor:pointer}
.portao .erro{background:#fdecea;color:#8a1f11;padding:10px 12px;border-radius:10px}
.portao small{display:block;margin-top:16px;color:var(--suave);font-size:.8rem}`;

function paginaPortao({ consultorio, pergunta, erro, bloqueado }) {
  const campo = pergunta === 'nascimento'
    ? '<label>Sua data de nascimento<input name="confirmacao" type="date" required autocomplete="bday"></label>'
    : '<label>Os 4 últimos dígitos do seu telefone<input name="confirmacao" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required autocomplete="off"></label>';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Documento da sua nutricionista</title><style>${MOLDURA_CSS}</style></head><body>
<main class="portao"><h1>${escapar(consultorio)} enviou um documento para você</h1>
<p>Para proteger seus dados de saúde, confirme quem é você antes de abrir.</p>
${erro ? `<p class="erro" role="alert">${escapar(erro)}</p>` : ''}
${bloqueado ? '' : `<form method="post" autocomplete="off">${campo}<button type="submit">Abrir documento</button></form>`}
<small>Se este link chegou a você por engano, apenas feche esta página.</small></main></body></html>`;
}

function paginaErro(texto) {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Link indisponível</title><style>${MOLDURA_CSS}</style></head><body>
<main class="portao"><h1>Link indisponível</h1><p>${escapar(texto)}</p></main></body></html>`;
}

// O CSS e o script vão DENTRO da página: num documento em sandbox (origem opaca) há navegadores que recusam buscar
// arquivos, e assim a folha sai igual em qualquer um. O script é liberado na CSP pelo hash (nenhum outro roda).
// Lidos uma vez e relidos se o arquivo mudar (deploy).
const ARQ_CSS = fileURLToPath(new URL('../public/style.css', import.meta.url));
const ARQ_JS = fileURLToPath(new URL('../public/doc-publico.js', import.meta.url));
const recursos = { chave: null, css: '', js: '', hash: '' };
async function recursosDaPagina() {
  const [a, b] = await Promise.all([fs.promises.stat(ARQ_CSS), fs.promises.stat(ARQ_JS)]);
  const chave = `${a.mtimeMs}-${a.size}-${b.mtimeMs}-${b.size}`;
  if (recursos.chave !== chave) {
    const [css, js] = await Promise.all([fs.promises.readFile(ARQ_CSS, 'utf8'), fs.promises.readFile(ARQ_JS, 'utf8')]);
    Object.assign(recursos, { chave, css: css.replace(/<\/style/gi, '<\\/style'), js: js.replace(/<\/script/gi, '<\\/script'),
      hash: crypto.createHash('sha256').update(js.replace(/<\/script/gi, '<\\/script')).digest('base64') });
  }
  return recursos;
}

function paginaDocumento({ titulo, folha, css, js }) {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${escapar(titulo)}</title><style>${css}</style></head>
<body class="doc-publico"><div class="doc-publico-barra"><span>${escapar(titulo)}</span><button type="button" id="salvar-pdf" hidden>Salvar em PDF / imprimir</button></div>
<div class="area-folha doc-publico-area">${folha}</div><script>${js}</script></body></html>`;
}

const CAB_PRIVADO = {
  'Cache-Control': 'private, no-store, max-age=0',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'Referrer-Policy': 'no-referrer',
};

function responder(res, status, html, extra = {}) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', ...CAB_PRIVADO, ...extra });
  res.end(html);
}

const linkInvalido = (res) => responder(res, 404, paginaErro('Este link não existe, expirou ou foi desativado. Peça um novo à sua nutricionista.'));

// /d/<token> — GET mostra a confirmação; POST confere e mostra o documento
export async function paginaPublica(req, res, url, { dadosConsultorio }) {
  const m = url.pathname.match(/^\/d\/([A-Za-z0-9_-]{43})\/?$/);
  if (!m || url.search) return linkInvalido(res); // token só no caminho
  if (!['GET', 'HEAD', 'POST'].includes(req.method)) { res.writeHead(405, { Allow: 'GET, POST' }); return res.end(); }
  const hash = sha(m[1]);
  const { rows } = await pool.query('SELECT conta_id, documento_id FROM documentos_links WHERE token_hash = $1', [hash]);
  if (!rows[0]) return linkInvalido(res);
  const { conta_id: contaId, documento_id: docId } = rows[0];

  const dados = await comConta(contaId, async () => {
    const d = (await query(`SELECT d.id, d.titulo, d.html, d.expira_em <= LOCALTIMESTAMP(0) AS expirado, d.revogado_em,
        to_char(p.data_nascimento, 'YYYY-MM-DD') AS nascimento, p.telefone
      FROM documentos_enviados d JOIN pacientes p ON p.id = d.paciente_id WHERE d.id = $1`, [docId])).rows[0];
    const cfg = await dadosConsultorio().catch(() => ({}));
    return d && { ...d, consultorio: cfg.nome_consultorio || cfg.nutricionista || 'Sua nutricionista' };
  });
  if (!dados || dados.expirado || dados.revogado_em) return linkInvalido(res);

  const pergunta = dados.nascimento ? 'nascimento' : soDigitos(dados.telefone).length >= 4 ? 'telefone' : null;
  if (pergunta && req.method !== 'POST') return responder(res, 200, req.method === 'HEAD' ? '' : paginaPortao({ consultorio: dados.consultorio, pergunta }));

  if (pergunta) {
    const t = tentarLogin('documento', ipDe(req), hash);
    if (t.bloqueio) return responder(res, 429, paginaPortao({ consultorio: dados.consultorio, pergunta, bloqueado: true,
      erro: t.bloqueio.banido ? 'Muitas tentativas erradas. Peça um novo link à sua nutricionista.' : t.bloqueio.erro }));
    const corpo = new URLSearchParams(await lerCorpo(req, 2000));
    const resposta = String(corpo.get('confirmacao') || '').trim();
    let certo;
    if (pergunta === 'nascimento') {
      // aceita 1990-05-31 (campo de data) e 31/05/1990 (digitado)
      const br = resposta.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      const iso = br ? `${br[3]}-${br[2].padStart(2, '0')}-${br[1].padStart(2, '0')}` : resposta;
      certo = iso === dados.nascimento;
    } else {
      certo = /^\d{4}$/.test(resposta) && soDigitos(dados.telefone).slice(-4) === resposta;
    }
    if (!certo) {
      const f = t.falhou();
      if (f.bloqueio) return responder(res, 429, paginaPortao({ consultorio: dados.consultorio, pergunta, bloqueado: true,
        erro: f.bloqueio.banido ? 'Muitas tentativas erradas. Peça um novo link à sua nutricionista.' : f.bloqueio.erro }));
      return responder(res, 403, paginaPortao({ consultorio: dados.consultorio, pergunta,
        erro: `Não confere. ${f.tentativas_restantes === 1 ? 'Resta 1 tentativa' : `Restam ${f.tentativas_restantes} tentativas`} antes de uma pausa.` }));
    }
    t.ok();
  }

  await comConta(contaId, () => query(`UPDATE documentos_enviados SET visto_em = coalesce(visto_em, LOCALTIMESTAMP(0)), vezes_visto = vezes_visto + 1 WHERE id = $1`, [docId]));
  const { css, js, hash: hashJs } = await recursosDaPagina();
  // sandbox sem allow-same-origin: origem opaca (sem cookies do Ervo); só o script do botão de salvar roda (pelo hash)
  const csp = [`default-src 'none'`, `style-src 'unsafe-inline'`, `img-src data:`, `script-src 'sha256-${hashJs}'`,
    `base-uri 'none'`, `form-action 'none'`, `frame-ancestors 'none'`, `sandbox allow-scripts allow-modals`].join('; ');
  responder(res, 200, paginaDocumento({ titulo: dados.titulo, folha: dados.html, css, js }), { 'Content-Security-Policy': csp });
}

// ---------- API da equipe: /api/pacientes/:id/envios e /api/envios/:id ----------

async function motivoSemEmail(contaId, pacienteId) {
  const conta = (await pool.query('SELECT ativo, cortesia, teste_ate, pago_ate, cancelada_em FROM contas WHERE id = $1', [contaId])).rows[0];
  const limite = conta && situacaoDa(conta).situacao === 'teste' ? EMAILS_DIA.teste : EMAILS_DIA.pago;
  const { rows } = await pool.query(`SELECT
      count(*) FILTER (WHERE paciente_id = $2 AND criado_em > LOCALTIMESTAMP(0) - interval '2 minutes') AS paciente,
      count(*) FILTER (WHERE criado_em >= CURRENT_DATE) AS hoje
    FROM emails_enviados WHERE conta_id = $1 AND tipo = 'documento'`, [contaId, pacienteId]);
  if (Number(rows[0].paciente) > 0) return 'Um documento acabou de ser enviado a este paciente por e-mail. Aguarde um pouco ou copie o link.';
  if (Number(rows[0].hoje) >= limite) return `Limite de ${limite} e-mails de documento por dia atingido. Copie o link e mande ao paciente.`;
  return null;
}

// WhatsApp: hoje a tela abre o WhatsApp com a mensagem e o link (o envio é da nutricionista). Quando a integração
// estiver ligada para a conta, este é o ponto para pôr na fila (wa_fila) e enviar sozinho.
async function enviarPorWhatsApp() { return { manual: true }; }

const COLUNAS_LISTA = `id, tipo, titulo, canal, enviado_para, criado_em, expira_em, revogado_em, visto_em, vezes_visto,
  (revogado_em IS NULL AND expira_em > LOCALTIMESTAMP(0)) AS ativo`;

export async function api(req, res, partes, { enviar, usuario, dadosConsultorio }) {
  const contaId = usuario.conta_id;
  // /api/envios/:id (DELETE = desativar o link)
  if (partes[1] === 'envios') {
    const id = Number(partes[2]);
    if (!Number.isInteger(id) || id <= 0) return enviar(res, 404, { erro: 'Envio não encontrado.' });
    if (req.method !== 'DELETE') return enviar(res, 405, { erro: 'Método não permitido.' });
    const { rows } = await query(`UPDATE documentos_enviados SET revogado_em = coalesce(revogado_em, LOCALTIMESTAMP(0)) WHERE id = $1 RETURNING ${COLUNAS_LISTA}`, [id]);
    if (!rows[0]) return enviar(res, 404, { erro: 'Envio não encontrado.' });
    await pool.query('DELETE FROM documentos_links WHERE documento_id = $1 AND conta_id = $2', [id, contaId]);
    return enviar(res, 200, rows[0]);
  }

  const pacienteId = Number(partes[2]);
  const pac = (await query('SELECT id, nome, email, telefone, data_nascimento IS NOT NULL AS tem_nascimento FROM pacientes WHERE id = $1', [pacienteId])).rows[0];
  if (!pac) return enviar(res, 404, { erro: 'Paciente não encontrado.' });

  if (req.method === 'GET') {
    const { rows } = await query(`SELECT ${COLUNAS_LISTA} FROM documentos_enviados WHERE paciente_id = $1 ORDER BY criado_em DESC, id DESC LIMIT 50`, [pacienteId]);
    return enviar(res, 200, {
      envios: rows,
      // o que a tela precisa para escolher o canal e avisar sobre a confirmação
      paciente: { nome: pac.nome, email: pac.email || '', telefone: pac.telefone || '', confirmacao: pac.tem_nascimento ? 'nascimento' : soDigitos(pac.telefone).length >= 4 ? 'telefone' : null },
      dias_validade: DIAS_VALIDADE,
    });
  }

  if (req.method !== 'POST') return enviar(res, 405, { erro: 'Método não permitido.' });
  let corpo;
  try { corpo = JSON.parse(await lerCorpo(req, LIMITE_HTML)); } catch (e) { return enviar(res, e.status || 400, { erro: e.status === 413 ? 'O documento ficou grande demais para enviar (imagens pesadas?).' : 'Requisição inválida.' }); }
  const tipo = TIPOS[corpo?.tipo] ? corpo.tipo : 'outro';
  const canal = CANAIS.has(corpo?.canal) ? corpo.canal : 'link';
  const titulo = String(corpo?.titulo || TIPOS[tipo]).trim().slice(0, 150) || TIPOS[tipo];
  const html = limparFolha(corpo?.html);
  if (!/class="folha-pdf/.test(html) || html.length < 200) return enviar(res, 400, { erro: 'Documento vazio.' });
  let para = null;
  if (canal === 'email') {
    para = limparEmail(corpo?.email || pac.email || '');
    if (!emailValido(para)) return enviar(res, 400, { erro: 'Informe um e-mail válido do paciente.' });
    const motivo = await motivoSemEmail(contaId, pacienteId);
    if (motivo) return enviar(res, 429, { erro: motivo });
  } else if (canal === 'whatsapp') {
    para = soDigitos(corpo?.telefone || pac.telefone).slice(0, 15) || null;
  }

  const token = crypto.randomBytes(32).toString('base64url');
  const doc = (await query(`INSERT INTO documentos_enviados (paciente_id, tipo, titulo, html, canal, enviado_para, criado_por, expira_em)
      VALUES ($1, $2, $3, $4, $5, $6, $7, LOCALTIMESTAMP(0) + make_interval(days => $8)) RETURNING ${COLUNAS_LISTA}`,
  [pacienteId, tipo, titulo, html, canal, para, usuario.id ?? null, DIAS_VALIDADE])).rows[0];
  await pool.query('INSERT INTO documentos_links (token_hash, conta_id, documento_id) VALUES ($1, $2, $3)', [sha(token), contaId, doc.id]);
  const link = `${enderecoPublico()}/d/${token}`;

  if (canal === 'email') {
    const cfg = await dadosConsultorio().catch(() => ({}));
    const quem = cfg.nutricionista || cfg.nome_consultorio || 'Sua nutricionista';
    try {
      await enviarEmail({
        para, assunto: `${quem} enviou um documento para você`.slice(0, 150), titulo: `Olá, ${String(pac.nome).split(/\s+/)[0]}!`,
        paragrafos: [`${quem} enviou um documento para você pelo Ervo.`,
          `Para abrir, confirme ${pac.tem_nascimento ? 'a sua data de nascimento' : 'os 4 últimos dígitos do seu telefone'}. O link vale ${DIAS_VALIDADE} dias.`],
        botao: { texto: 'Abrir documento', url: link },
        rodape: 'Por segurança, este e-mail não traz os seus dados de saúde, só o link. Se você não esperava este documento, ignore este e-mail.',
      });
      await pool.query(`INSERT INTO emails_enviados (conta_id, paciente_id, tipo) VALUES ($1, $2, 'documento')`, [contaId, pacienteId]);
    } catch (e) {
      console.error('[envios] e-mail não saiu:', e.message);
      return enviar(res, 502, { erro: 'O documento foi salvo, mas o e-mail não saiu. Copie o link e mande ao paciente.', envio: doc, link });
    }
  }
  const wa = canal === 'whatsapp' ? await enviarPorWhatsApp() : null;
  return enviar(res, 201, { envio: doc, link, whatsapp: wa });
}
