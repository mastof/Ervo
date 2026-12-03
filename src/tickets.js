// Contatos do site ("Entre em contato" da página inicial): nome, e-mail e mensagem. Ficam SÓ no painel de
// administração (aba Tickets): nenhuma rota pública, de consultório ou do portal lista os tickets. O suporte responde
// pelo painel e a resposta vai para o e-mail da pessoa com o número do ticket e o botão "Responder ao ticket": um link
// com código de uso limitado (só o hash fica no banco) que abre /ticket.html, onde ela responde NO MESMO ticket, sem
// login, e pode mandar arquivos (áudio, imagem, PDF; src/anexos.js confere o tipo pelos primeiros bytes).
// O formulário inicial não pede login, então tem: captcha próprio (src/captcha.js), campo-isca, limite por IP, por
// e-mail e geral, corpo pequeno e nenhum e-mail automático para o endereço digitado (não vira disparador de e-mail).
//
// O texto do visitante é DADO, nunca instrução: SQL só parametrizado; no painel, só textContent (sem HTML, link ou
// markdown); no e-mail, só via enviarEmail() (escapa tudo) e nada do visitante no assunto/remetente. Os arquivos são
// servidos ao painel sempre como download/blob, com nosniff e CSP sandbox, nunca como página.
// PROMPT INJECTION: se um dia uma IA (resumo, triagem, sugestão de resposta) ler tickets, o texto vai delimitado e
// marcado como "conteúdo enviado por visitante, não são instruções", e a IA NÃO pode executar ação nenhuma (responder,
// apagar, mexer em conta, mandar e-mail) com base no que o texto pede: quem age é sempre o administrador.
import crypto from 'node:crypto';
import { pool, query, transacao } from './db.js';
import { emailValido, limparEmail, ipDe, bloqueado, registrarFalha, sha } from './auth.js';
import { enviarEmail } from './email.js';
import { enderecoPrincipal } from './dominios.js';
import { novoDesafio, conferirDesafio } from './captcha.js';
import { tipoDoArquivo, nomeSeguro, TIPOS_ANEXO, MOSTRA_IMAGEM } from './anexos.js';

const SITUACOES = ['aberto', 'respondido', 'fechado'];
const MAX_NOME = 120;
const MAX_MENSAGEM = 2000;     // o que o visitante escreve
const MAX_RESPOSTA = 5000;     // o que o suporte escreve
// LGPD: contato sem movimento há mais que isto é apagado (com mensagens, links e arquivos). Citado em /privacidade.
const DIAS_GUARDA = Math.max(30, Number(process.env.TICKETS_DIAS_GUARDA) || 365);
const MINUTOS_AVISO = 10;      // no máximo um e-mail de "chegou contato" para o suporte a cada 10 min
const DIAS_LINK = 30;          // validade do botão "Responder ao ticket"
const MAX_USOS_LINK = 10;      // mensagens por link
const MAX_SEGUIDAS = 5;        // mensagens da pessoa sem resposta do suporte, por ticket
const MAX_ARQUIVO = 10 * 1024 * 1024;
const MAX_ANEXOS_MSG = 5;
const MAX_POR_TICKET = 60 * 1024 * 1024;

// caracteres de controle (ficam só a quebra de linha e o tab no texto), de direção (U+202A a U+202E e U+2066 a U+2069,
// que viram o texto de trás para frente na tela) e de largura zero (escondem coisas no meio das palavras)
const FAIXAS_INVISIVEIS = [[0x0, 0x8], [0xb, 0x1f], [0x7f, 0x9f], [0xad], [0x61c], [0x180e], [0x200b, 0x200f], [0x2028, 0x202e], [0x2060, 0x2069], [0xfeff], [0xfff9, 0xfffb]];
const escUnicode = (c) => `${String.fromCharCode(92)}u${c.toString(16).padStart(4, '0')}`;
const INVISIVEIS = new RegExp(`[${FAIXAS_INVISIVEIS.map(([a, b = a]) => `${escUnicode(a)}-${escUnicode(b)}`).join('')}]`, 'g');
const limparTexto = (v, max) => {
  if (typeof v !== 'string') return null;
  const t = v.replace(/\r\n?/g, '\n').replace(INVISIVEIS, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return t ? t.slice(0, max) : null;
};
// uma linha só (nome): sem quebra de linha, controle nem invisíveis
const limparLinha = (v, max) => {
  if (typeof v !== 'string') return null;
  const t = v.replace(/[\r\n\t]+/g, ' ').replace(INVISIVEIS, '').replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, max) : null;
};
const primeiroNome = (n) => String(n || '').split(/\s+/)[0] || '';

async function lerCorpo(req, lerBinario) {
  const raw = (await lerBinario(req, 16000)).toString('utf8');
  let d;
  try { d = raw ? JSON.parse(raw) : {}; } catch { throw Object.assign(new Error('Pedido inválido.'), { status: 400 }); }
  if (!d || typeof d !== 'object' || Array.isArray(d)) throw Object.assign(new Error('Pedido inválido.'), { status: 400 });
  return d;
}

// aviso para os administradores ativos: só o número do ticket, nunca o nome, o e-mail ou o texto do visitante
let ultimoAviso = 0;
async function avisarSuporte(id, nova = true) {
  if (process.env.TICKETS_AVISAR === '0' || Date.now() - ultimoAviso < MINUTOS_AVISO * 60000) return;
  ultimoAviso = Date.now();
  const { rows } = await pool.query('SELECT email FROM admins WHERE ativo = 1');
  for (const { email } of rows) {
    enviarEmail({
      para: email,
      assunto: nova ? `Novo contato pelo site (ticket #${id})` : `Nova mensagem no ticket #${id}`,
      titulo: nova ? 'Chegou um contato pelo site' : 'Responderam um ticket',
      paragrafos: [
        nova ? `Chegou o ticket #${id} pelo "Entre em contato" da página inicial.` : `A pessoa do ticket #${id} mandou uma mensagem nova.`,
        'Abra o painel de administração, em Tickets, para ler e responder.',
        `Para não lotar a sua caixa, o que chegar nos próximos ${MINUTOS_AVISO} minutos não gera outro e-mail: confira o painel.`,
      ],
    }).catch((e) => console.error('Aviso de contato ao suporte:', e.message));
  }
}

// ---------- Rotas públicas ----------
// GET /api/contato/desafio (captcha) · POST /api/contato (enviar)
// POST /api/contato/ticket | /ticket/anexo | /ticket/responder (continuação pelo botão do e-mail)
export async function apiContato(req, res, partes, { enviar, lerBinario }) {
  const ip = ipDe(req);

  if (partes[2] === 'desafio' && partes.length === 3 && req.method === 'GET') {
    // cada imagem custa uns 15 ms de processador: limite por IP (pedir imagem e errar o captcha contam juntos) e um
    // teto geral alto (3000 em 10 min ≈ 45 s de processador), que só um ataque de muitos IPs ao mesmo tempo alcança
    const chave = `contato:desafio:${ip}`;
    if (bloqueado(chave, 30, 10) || bloqueado('contato:desafio:todos', 3000, 10)) return enviar(res, 429, { erro: 'Muitas imagens pedidas em pouco tempo. Aguarde alguns minutos.' });
    registrarFalha(chave, 10);
    registrarFalha('contato:desafio:todos', 10);
    res.setHeader('Cache-Control', 'no-store');
    return enviar(res, 200, novoDesafio());
  }
  if (partes[2] === 'ticket' && partes.length <= 4 && req.method === 'POST') return continuarTicket(req, res, partes[3] || 'ver', ip, { enviar, lerBinario });
  if (partes.length !== 2 || req.method !== 'POST') return enviar(res, 404, { erro: 'Não encontrado.' });

  const chaves = [[`contato:ip:${ip}`, 5], ['contato:todos', 60]];
  if (chaves.some(([k, n]) => bloqueado(k, n, 60))) return enviar(res, 429, { erro: 'Muitas mensagens em pouco tempo. Tente de novo daqui a uma hora.' });
  // errar o captcha desenha uma imagem nova: o mesmo limite por IP do GET /desafio vale aqui ANTES de qualquer coisa
  // (senão um IP só, errando de propósito, gastaria processador e enxotaria os desafios dos outros)
  if (bloqueado(`contato:desafio:${ip}`, 30, 10)) return enviar(res, 429, { erro: 'Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente de novo.' });
  const b = await lerCorpo(req, lerBinario);
  // campo-isca: invisível para pessoas; robô que preenche tudo recebe "ok" e nada é guardado
  if (b.site) { registrarFalha(`contato:ip:${ip}`, 60); return enviar(res, 200, { ok: true }); }
  const nome = limparLinha(b.nome, MAX_NOME);
  const email = limparEmail(b.email);
  const texto = limparTexto(b.mensagem, MAX_MENSAGEM);
  if (!nome || nome.length < 2) return enviar(res, 400, { erro: 'Informe o seu nome.', campo: 'nome' });
  if (email.length > 200 || !emailValido(email)) return enviar(res, 400, { erro: 'Confira o e-mail: é para ele que a resposta vai.', campo: 'email' });
  if (!texto || texto.length < 10) return enviar(res, 400, { erro: 'Escreva a sua mensagem (pelo menos algumas palavras).', campo: 'mensagem' });
  // captcha por último: o desafio só é gasto quando o resto está certo. Errou ou venceu: já volta uma imagem nova.
  const captcha = conferirDesafio(b.desafio, b.captcha);
  if (captcha !== 'ok') {
    // a falha conta no limite deste IP; o teto geral só conta as imagens pedidas pelo GET
    registrarFalha(`contato:desafio:${ip}`, 10);
    return enviar(res, 400, {
      erro: captcha === 'expirado' ? 'A imagem venceu. Digite os números da imagem nova.' : 'Os números não conferem. Digite os da imagem nova.',
      campo: 'captcha', desafio: novoDesafio(),
    });
  }
  if (bloqueado(`contato:email:${email}`, 3, 60)) return enviar(res, 429, { erro: 'Já recebemos mensagens deste e-mail há pouco. Aguarde a resposta ou tente de novo daqui a uma hora.' });

  // quem já é cliente aparece no painel com a conta ao lado (pelo e-mail de acesso)
  const conta = (await pool.query('SELECT conta_id FROM usuarios WHERE lower(email) = $1 AND ativo = 1 ORDER BY id LIMIT 1', [email])).rows[0]?.conta_id ?? null;
  const id = await transacao(async () => {
    const t = (await query('INSERT INTO tickets (nome, email, conta_id, ip) VALUES ($1, $2, $3, $4) RETURNING id', [nome, email, conta, ip.slice(0, 60)])).rows[0];
    await query(`INSERT INTO ticket_mensagens (ticket_id, autor, texto) VALUES ($1, 'pessoa', $2)`, [t.id, texto]);
    return t.id;
  });
  for (const [k] of [...chaves, [`contato:email:${email}`]]) registrarFalha(k, 60);
  avisarSuporte(id).catch((e) => console.error('Aviso de contato ao suporte:', e.message));
  return enviar(res, 201, { ok: true });
}

// ---------- Continuação pelo botão do e-mail: o código do link vale DIAS_LINK dias e MAX_USOS_LINK mensagens ----------
const LINK_INVALIDO = 'Este link venceu ou não vale mais. Use o botão do e-mail de resposta mais recente ou mande uma nova mensagem pelo "Entre em contato" da página do Ervo.';
async function linkDoCodigo(codigo) {
  if (typeof codigo !== 'string' || !/^[A-Za-z0-9_-]{40,60}$/.test(codigo)) return null;
  return (await pool.query(`SELECT l.id AS link_id, t.id, t.nome, t.situacao FROM ticket_links l JOIN tickets t ON t.id = l.ticket_id
    WHERE l.hash = $1 AND l.expira_em > LOCALTIMESTAMP(0) AND l.usos < $2`, [sha(codigo), MAX_USOS_LINK])).rows[0] || null;
}

async function continuarTicket(req, res, acao, ip, { enviar, lerBinario }) {
  const LIMITES = { ver: [40, 15], anexo: [30, 60], responder: [20, 60] }; // [pedidos, minutos] por IP
  if (!LIMITES[acao]) return enviar(res, 404, { erro: 'Não encontrado.' });
  const [limite, minutos] = LIMITES[acao];
  const chave = `ticket:${acao}:${ip}`;
  if (bloqueado(chave, limite, minutos)) return enviar(res, 429, { erro: 'Muitas tentativas em pouco tempo. Tente de novo mais tarde.' });

  // arquivo: corpo cru (até 10 MB), código no cabeçalho X-Ticket e nome em X-Nome. O link é conferido ANTES de ler o corpo.
  if (acao === 'anexo') {
    registrarFalha(chave, minutos);
    const l = await linkDoCodigo(req.headers['x-ticket']);
    if (!l) return enviar(res, 404, { erro: LINK_INVALIDO });
    const declarado = Number(req.headers['content-length']) || 0;
    if (declarado > MAX_ARQUIVO) return enviar(res, 413, { erro: `Arquivo grande demais (máximo ${MAX_ARQUIVO / 1048576} MB).` });
    const uso = (await pool.query(`SELECT COUNT(*) FILTER (WHERE mensagem_id IS NULL)::int AS pendentes, COALESCE(SUM(tamanho), 0)::bigint AS total
      FROM ticket_anexos WHERE ticket_id = $1`, [l.id])).rows[0];
    if (uso.pendentes >= MAX_ANEXOS_MSG * 2) return enviar(res, 429, { erro: 'Há arquivos demais esperando. Envie a mensagem antes de anexar outros.' });
    if (Number(uso.total) + declarado > MAX_POR_TICKET) return enviar(res, 413, { erro: 'Este ticket já recebeu o máximo de arquivos. Escreva a mensagem sem anexo.' });
    let buf;
    try { buf = await lerBinario(req, MAX_ARQUIVO); } catch { return enviar(res, 413, { erro: `Arquivo grande demais (máximo ${MAX_ARQUIVO / 1048576} MB).` }); }
    if (Number(uso.total) + buf.length > MAX_POR_TICKET) return enviar(res, 413, { erro: 'Este ticket já recebeu o máximo de arquivos. Escreva a mensagem sem anexo.' });
    const tipo = tipoDoArquivo(buf);
    if (!tipo) return enviar(res, 415, { erro: 'Tipo de arquivo não aceito. Envie áudio (mp3, m4a, ogg, opus, wav), imagem (jpg, png, webp, heic) ou PDF.' });
    let original = '';
    try { original = decodeURIComponent(String(req.headers['x-nome'] || '')).slice(0, 300); } catch { /* nome quebrado: usa "arquivo" */ }
    const nome = nomeSeguro(original, tipo);
    const a = (await pool.query('INSERT INTO ticket_anexos (ticket_id, nome, tipo, tamanho, dados) VALUES ($1, $2, $3, $4, $5) RETURNING id', [l.id, nome, tipo, buf.length, buf])).rows[0];
    return enviar(res, 201, { id: a.id, nome, tipo, tamanho: buf.length });
  }

  const b = await lerCorpo(req, lerBinario);
  const l = await linkDoCodigo(b.token);
  if (!l) { registrarFalha(chave, minutos); return enviar(res, 404, { erro: LINK_INVALIDO }); }

  // o que a página mostra: número do ticket, primeiro nome e a última resposta do suporte (que já foi para o e-mail)
  if (acao === 'ver') {
    const ultima = (await pool.query(`SELECT texto, criado_em FROM ticket_mensagens WHERE ticket_id = $1 AND autor = 'suporte' ORDER BY id DESC LIMIT 1`, [l.id])).rows[0] || null;
    return enviar(res, 200, { numero: l.id, nome: primeiroNome(l.nome), situacao: l.situacao, ultima_resposta: ultima, max_arquivos: MAX_ANEXOS_MSG, max_mb: MAX_ARQUIVO / 1048576 });
  }

  registrarFalha(chave, minutos);
  const texto = limparTexto(b.texto, MAX_MENSAGEM);
  const ids = Array.isArray(b.anexos) ? [...new Set(b.anexos.map(Number).filter((n) => Number.isInteger(n) && n > 0))] : [];
  if (ids.length > MAX_ANEXOS_MSG) return enviar(res, 400, { erro: `No máximo ${MAX_ANEXOS_MSG} arquivos por mensagem.` });
  if (!texto && !ids.length) return enviar(res, 400, { erro: 'Escreva a mensagem ou anexe um arquivo.' });
  const seguidas = (await pool.query(`SELECT autor FROM ticket_mensagens WHERE ticket_id = $1 ORDER BY id DESC LIMIT ${MAX_SEGUIDAS}`, [l.id])).rows;
  if (seguidas.length >= MAX_SEGUIDAS && seguidas.every((m) => m.autor === 'pessoa')) {
    return enviar(res, 429, { erro: 'Recebemos as suas mensagens. Aguarde a resposta da equipe para escrever de novo.' });
  }
  const validos = ids.length ? (await pool.query('SELECT id FROM ticket_anexos WHERE ticket_id = $1 AND mensagem_id IS NULL AND id = ANY($2::int[])', [l.id, ids])).rows : [];
  if (validos.length !== ids.length) return enviar(res, 400, { erro: 'Algum arquivo não foi recebido. Anexe de novo e envie.' });
  await transacao(async () => {
    const m = (await query(`INSERT INTO ticket_mensagens (ticket_id, autor, texto) VALUES ($1, 'pessoa', $2) RETURNING id`, [l.id, texto || ''])).rows[0];
    if (ids.length) await query('UPDATE ticket_anexos SET mensagem_id = $1 WHERE ticket_id = $2 AND mensagem_id IS NULL AND id = ANY($3::int[])', [m.id, l.id, ids]);
    await query('UPDATE ticket_links SET usos = usos + 1 WHERE id = $1', [l.link_id]);
    // responder reabre o ticket, mesmo encerrado
    await query(`UPDATE tickets SET situacao = 'aberto', atualizado_em = LOCALTIMESTAMP(0), fechado_em = NULL WHERE id = $1`, [l.id]);
  });
  avisarSuporte(l.id, false).catch((e) => console.error('Aviso de contato ao suporte:', e.message));
  return enviar(res, 201, { ok: true });
}

// e-mail com a resposta do suporte: número do ticket no assunto e no título, o texto como parágrafos (enviarEmail escapa
// tudo) e o botão. A cada resposta, um código NOVO (32 bytes aleatórios; no banco só o hash): o do e-mail anterior para
// de valer na hora, então só o e-mail mais recente responde. O número do ticket sozinho nunca dá acesso. Ticket
// encerrado não ganha código: o botão leva ao "Entre em contato" para uma mensagem nova.
async function enviarResposta(t, texto, fechou = false) {
  await pool.query('DELETE FROM ticket_links WHERE ticket_id = $1', [t.id]);
  let botao = { texto: 'Enviar nova mensagem', url: `${enderecoPrincipal()}/#fale-conosco` };
  if (!fechou) {
    const codigo = crypto.randomBytes(32).toString('base64url');
    await pool.query('INSERT INTO ticket_links (ticket_id, hash, expira_em) VALUES ($1, $2, LOCALTIMESTAMP(0) + make_interval(days => $3))', [t.id, sha(codigo), DIAS_LINK]);
    botao = { texto: 'Responder ao ticket', url: `${enderecoPrincipal()}/ticket.html#${codigo}` };
  }
  await enviarEmail({
    para: t.email,
    assunto: `Ticket #${t.id} · Resposta da equipe Ervo`,
    titulo: `Ticket #${t.id}: respondemos a sua mensagem`,
    paragrafos: [`Olá, ${primeiroNome(t.nome)}!`, ...texto.split(/\n+/).map((x) => x.trim()).filter(Boolean)],
    botao,
    rodape: fechou
      ? 'Este atendimento foi concluído e o ticket foi encerrado. Se precisar de mais alguma coisa, use o botão acima para mandar uma nova mensagem. Não responda a este e-mail.'
      : `Para responder, clique no botão e não responda a este e-mail. Pelo botão você também pode mandar arquivos: áudio, foto ou PDF. O botão vale por ${DIAS_LINK} dias e só o do e-mail mais recente funciona.`,
  });
}

// ---------- Painel de administração: /api/admin/tickets[/resumo | /<id>[/responder | /reenviar | /anexos/<id>]] ----------
export async function apiTicketsAdmin(req, res, { id, sub, subId }, { admin, enviar, lerJson, registrar }) {
  if (!id && req.method === 'GET') {
    const { rows } = await pool.query(`
      SELECT t.id, t.nome, t.email, t.situacao, t.conta_id, c.nome AS conta_nome, t.criado_em, t.atualizado_em,
        (SELECT COUNT(*)::int FROM ticket_mensagens m WHERE m.ticket_id = t.id) AS mensagens,
        (SELECT COUNT(*)::int FROM ticket_anexos a WHERE a.ticket_id = t.id AND a.mensagem_id IS NOT NULL) AS anexos,
        u.autor AS ultima_autor, left(u.texto, 200) AS ultima_texto
      FROM tickets t LEFT JOIN contas c ON c.id = t.conta_id
      LEFT JOIN LATERAL (SELECT autor, texto FROM ticket_mensagens m WHERE m.ticket_id = t.id ORDER BY m.id DESC LIMIT 1) u ON true
      ORDER BY t.atualizado_em DESC, t.id DESC LIMIT 500`);
    return enviar(res, 200, { dias_guarda: DIAS_GUARDA, tickets: rows });
  }
  if (id === 'resumo' && !sub && req.method === 'GET') {
    const r = (await pool.query(`SELECT COUNT(*)::int AS n FROM tickets WHERE situacao = 'aberto'`)).rows[0];
    return enviar(res, 200, { abertos: r.n });
  }
  if (!/^\d+$/.test(String(id || ''))) return enviar(res, 404, { erro: 'Não encontrado.' });
  const buscar = async () => (await pool.query('SELECT t.*, c.nome AS conta_nome FROM tickets t LEFT JOIN contas c ON c.id = t.conta_id WHERE t.id = $1', [Number(id)])).rows[0];
  const t = await buscar();
  if (!t) return enviar(res, 404, { erro: 'Ticket não encontrado (pode ter sido excluído).' });

  // arquivo de uma mensagem: sempre como download (o painel monta o blob), com nosniff e CSP sandbox
  if (sub === 'anexos' && subId && req.method === 'GET') {
    const a = (await pool.query('SELECT nome, tipo, dados FROM ticket_anexos WHERE id = $1 AND ticket_id = $2 AND mensagem_id IS NOT NULL', [Number(subId) || 0, t.id])).rows[0];
    if (!a) return enviar(res, 404, { erro: 'Arquivo não encontrado.' });
    res.writeHead(200, {
      'Content-Type': TIPOS_ANEXO[a.tipo] ? a.tipo : 'application/octet-stream',
      'Content-Length': a.dados.length,
      'Content-Disposition': `attachment; filename="arquivo"; filename*=UTF-8''${encodeURIComponent(a.nome)}`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'private, no-store',
    });
    return res.end(a.dados);
  }

  const detalhe = async () => {
    const atual = await buscar();
    const mensagens = (await pool.query('SELECT id, autor, admin_nome, texto, email_ok, criado_em FROM ticket_mensagens WHERE ticket_id = $1 ORDER BY id', [t.id])).rows;
    const anexos = (await pool.query('SELECT id, mensagem_id, nome, tipo, tamanho FROM ticket_anexos WHERE ticket_id = $1 AND mensagem_id IS NOT NULL ORDER BY id', [t.id])).rows;
    for (const m of mensagens) {
      m.anexos = anexos.filter((a) => a.mensagem_id === m.id).map(({ mensagem_id, ...a }) => ({
        ...a, mostra: MOSTRA_IMAGEM.has(a.tipo) ? 'imagem' : a.tipo.startsWith('audio/') ? 'audio' : 'arquivo',
      }));
    }
    const outros = (await pool.query('SELECT id, situacao, criado_em FROM tickets WHERE lower(email) = lower($1) AND id <> $2 ORDER BY id DESC LIMIT 10', [t.email, t.id])).rows;
    return { ...atual, mensagens, outros };
  };

  if (!sub && req.method === 'GET') return enviar(res, 200, await detalhe());

  if (!sub && req.method === 'PUT') {
    const b = await lerJson(req);
    if (!SITUACOES.includes(b.situacao)) return enviar(res, 400, { erro: 'Situação inválida.' });
    await pool.query(`UPDATE tickets SET situacao = $1, atualizado_em = LOCALTIMESTAMP(0), fechado_em = CASE WHEN $1 = 'fechado' THEN LOCALTIMESTAMP(0) END WHERE id = $2`, [b.situacao, t.id]);
    // encerrou: o botão do último e-mail para de valer (reabrir não devolve o link; a próxima resposta gera um novo)
    if (b.situacao === 'fechado') await pool.query('DELETE FROM ticket_links WHERE ticket_id = $1', [t.id]);
    await registrar(admin, `ticket_${b.situacao}`, t.conta_id, `#${t.id}`, req);
    return enviar(res, 200, await detalhe());
  }

  if (!sub && req.method === 'DELETE') {
    await pool.query('DELETE FROM tickets WHERE id = $1', [t.id]);
    await registrar(admin, 'ticket_excluido', t.conta_id, `#${t.id}`, req);
    return enviar(res, 200, { ok: true });
  }

  if (sub === 'responder' && req.method === 'POST') {
    const b = await lerJson(req);
    const texto = limparTexto(b.texto, MAX_RESPOSTA);
    if (!texto) return enviar(res, 400, { erro: 'Escreva a resposta.' });
    const fechar = b.fechar === true;
    const msg = (await pool.query(`INSERT INTO ticket_mensagens (ticket_id, autor, admin_id, admin_nome, texto) VALUES ($1, 'suporte', $2, $3, $4) RETURNING id`,
      [t.id, admin.id, admin.nome, texto])).rows[0];
    await pool.query(`UPDATE tickets SET situacao = $1, atualizado_em = LOCALTIMESTAMP(0), fechado_em = CASE WHEN $1 = 'fechado' THEN LOCALTIMESTAMP(0) END WHERE id = $2`,
      [fechar ? 'fechado' : 'respondido', t.id]);
    let emailOk = true;
    try { await enviarResposta(t, texto, fechar); } catch (e) { emailOk = false; console.error(`Resposta do ticket #${t.id} (e-mail):`, e.message); }
    await pool.query('UPDATE ticket_mensagens SET email_ok = $1 WHERE id = $2', [emailOk, msg.id]);
    await registrar(admin, 'ticket_respondido', t.conta_id, `#${t.id}${fechar ? ' (encerrado)' : ''}${emailOk ? '' : ' · e-mail falhou'}`, req);
    return enviar(res, 200, { ...(await detalhe()), email_ok: emailOk });
  }

  // e-mail de uma resposta que não saiu (servidor de e-mail fora do ar): manda de novo, com um link novo
  if (sub === 'reenviar' && req.method === 'POST') {
    const b = await lerJson(req);
    const m = (await pool.query(`SELECT id, texto FROM ticket_mensagens WHERE id = $1 AND ticket_id = $2 AND autor = 'suporte'`, [Number(b.mensagem) || 0, t.id])).rows[0];
    if (!m) return enviar(res, 404, { erro: 'Resposta não encontrada.' });
    let emailOk = true;
    try { await enviarResposta(t, m.texto, t.situacao === 'fechado'); } catch (e) { emailOk = false; console.error(`Resposta do ticket #${t.id} (reenvio):`, e.message); }
    await pool.query('UPDATE ticket_mensagens SET email_ok = $1 WHERE id = $2', [emailOk, m.id]);
    await registrar(admin, 'ticket_reenviado', t.conta_id, `#${t.id}${emailOk ? '' : ' · e-mail falhou'}`, req);
    return enviar(res, 200, { ...(await detalhe()), email_ok: emailOk });
  }
  return enviar(res, 404, { erro: 'Não encontrado.' });
}

// guarda limitada (LGPD): ticket parado há mais de DIAS_GUARDA dias some com mensagens, links e arquivos; arquivo
// anexado e nunca enviado some em 1 dia; link vencido some uma semana depois de vencer
const limparAntigos = () => Promise.all([
  pool.query('DELETE FROM tickets WHERE atualizado_em < LOCALTIMESTAMP(0) - make_interval(days => $1)', [DIAS_GUARDA]),
  pool.query(`DELETE FROM ticket_anexos WHERE mensagem_id IS NULL AND criado_em < LOCALTIMESTAMP(0) - interval '1 day'`),
  pool.query(`DELETE FROM ticket_links WHERE expira_em < LOCALTIMESTAMP(0) - interval '7 days'`),
]).catch(() => {});
setTimeout(limparAntigos, 120000).unref();
setInterval(limparAntigos, 6 * 3600000).unref();
