// "Entre em contato" do site (src/tickets.js + src/captcha.js): nome, e-mail e mensagem com captcha próprio → ticket
// só no painel admin → resposta pelo painel vai para o e-mail da pessoa. Também: limites (Origin, tamanho, campo-isca,
// por IP/e-mail), caracteres invisíveis, nenhuma rota pública devolvendo ticket e o captcha em PNG (um robô que lê a
// estrutura da imagem não acha nada).
// Servidor local SEM SMTP (e-mails viram arquivos em data/emails), recém-iniciado (limites ficam na memória) e com a
// resposta fixa do captcha (só vale fora de produção):
//   PORT=3100 SUBDOMINIOS=0 TRUST_PROXY=1 CAPTCHA_TESTE=24680 node server.js
//   PORTA_TESTE=3100 node scripts/testes/teste-tickets.mjs
// Cria a própria conta e o próprio admin (domínio .test) e apaga tudo no fim, inclusive os e-mails gravados.
import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
process.loadEnvFile(new URL('../../.env', import.meta.url));
const { pool } = await import('../../src/db.js');
const { hashSenha } = await import('../../src/auth.js');
const { desenhar } = await import('../../src/captcha.js');

let falhas = 0;
const ok = (c, m) => { console.log(`${c ? 'OK    ' : 'FALHOU'} ${m}`); if (!c) falhas++; };
const PORTA = Number(process.env.PORTA_TESTE) || 3000;
const HOST = `localhost:${PORTA}`;
const RESPOSTA = '24680';
const PASTA_EMAILS = new URL('../../data/emails/', import.meta.url);
const CAMINHO = String(process.env.ADMIN_CAMINHO || '').replace(/\/+$/, '');
const P = { 'X-Painel': CAMINHO };
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const ch = (c) => String.fromCharCode(c);

function req(metodo, caminho, { corpo, cru, cookie, cabecalhos = {}, semOrigem = false } = {}) {
  return new Promise((resolve) => {
    const dados = cru ?? (corpo !== undefined ? Buffer.from(JSON.stringify(corpo)) : null);
    const r = http.request({ host: '127.0.0.1', port: PORTA, agent: false, method: metodo, path: caminho, headers: {
      Host: HOST, ...(dados ? { 'Content-Type': 'application/json', 'Content-Length': dados.length } : {}),
      ...(metodo !== 'GET' && !semOrigem ? { Origin: `http://${HOST}` } : {}), ...(cookie ? { Cookie: cookie } : {}), ...cabecalhos,
    } }, (res) => {
      const partes = []; res.on('data', (c) => partes.push(c));
      res.on('end', () => { const bruto = Buffer.concat(partes), t = bruto.toString('utf8'); let j = null; try { j = JSON.parse(t); } catch { /* texto */ } resolve({ status: res.statusCode, dados: j, cabecalhos: res.headers, bruto }); });
    });
    r.on('error', (e) => resolve({ status: 0, erro: e.code }));
    if (dados) r.write(dados); r.end();
  });
}
const de = (ip) => ({ 'X-Forwarded-For': ip });
const desafio = async (ip = '10.8.0.1') => (await req('GET', '/api/contato/desafio', { cabecalhos: de(ip) })).dados;
const emailsAntes = new Set(fs.existsSync(PASTA_EMAILS) ? fs.readdirSync(PASTA_EMAILS) : []);
const emailsNovos = () => (fs.existsSync(PASTA_EMAILS) ? fs.readdirSync(PASTA_EMAILS).filter((f) => !emailsAntes.has(f)) : []);
const lerEmail = (f) => fs.readFileSync(new URL(f, PASTA_EMAILS), 'utf8');

const t = Date.now().toString(36);
const pessoa = `pessoa-${t}@tickets.test`;
const cliente = `cliente-${t}@tickets.test`;
let conta = null, adminId = null;
// nome com quebra de linha e RLO; mensagem com BEL, zero-width, RLO, \r\n e linhas em branco demais, e HTML
const base = { nome: `Ana\nde ${ch(0x202e)}Teste`, email: pessoa, mensagem: `Olá!${ch(7)} Quero${ch(0x200b)} saber\r\n\r\n\r\n\r\nmais sobre o ${ch(0x202e)}Ervo. <script>x</script>` };

try {
  // admin ativo de teste (com 2FA cadastrado): recebe o aviso de contato novo e usa o painel mais abaixo
  adminId = (await pool.query(`INSERT INTO admins (nome, email, senha_hash, trocar_senha, totp_segredo) VALUES ('Bia Suporte Teste', $1, $2, 0, 'JBSWY3DPEHPK3PXP') RETURNING id`,
    [`adm-${t}@tickets.test`, await hashSenha('senhaDoAdmin123')])).rows[0].id;

  // ---------- captcha ----------
  // "robô" que tenta ler a imagem pelo código (como daria com um SVG: contar traços, pontos e comandos de cada dígito)
  const lerPelaEstrutura = (buf) => {
    const txt = buf.toString('latin1');
    const tracos = txt.match(/<path [^>]*d="[^"]*"/g) || [];
    return tracos.length ? tracos.map((p) => (p.match(/[LQ]/g) || []).length).join(',') : null;
  };
  const pedacosPng = (buf) => { const t = []; for (let o = 8; o + 8 <= buf.length;) { const n = buf.readUInt32BE(o); t.push(buf.toString('ascii', o + 4, o + 8)); o += 12 + n; } return t.join(','); };
  const img = desenhar('31415');
  ok(img.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) && pedacosPng(img) === 'IHDR,IDAT,IEND', 'captcha é PNG rasterizado, só IHDR/IDAT/IEND (sem texto nem metadados)');
  ok(lerPelaEstrutura(img) === null && !img.toString('latin1').includes('31415'), 'o robô que lê a estrutura da imagem não acha traço nenhum nem o número');
  const linhasPng = zlib.inflateSync(img.subarray(33 + 8, img.length - 12 - 4));
  ok(linhasPng.length === (460 * 3 + 1) * 152, 'os pixels descomprimem certinho (460 x 152, RGB)');
  ok(!desenhar('31415').equals(img), 'cada imagem sai diferente, mesmo com o mesmo número');
  let r = await req('GET', '/api/contato/desafio', { cabecalhos: de('10.8.0.1') });
  ok(r.status === 200 && /^data:image\/png;base64,/.test(r.dados?.imagem || '') && r.dados?.id && r.cabecalhos['cache-control'] === 'no-store', 'GET /api/contato/desafio devolve o PNG (data:) e o id, sem cache');
  ok(!JSON.stringify(r.dados).includes(RESPOSTA), 'a resposta não vai no JSON');

  // ---------- formulário público ----------
  const d1 = await desafio();
  r = await req('POST', '/api/contato', { corpo: { ...base, desafio: d1.id, captcha: RESPOSTA }, semOrigem: true });
  ok(r.status === 403, 'sem Origin do próprio site: recusado (CSRF)');
  r = await req('GET', '/api/contato');
  ok(r.status === 404, 'GET /api/contato não existe');
  r = await req('POST', '/api/contato/ver', { corpo: { token: 'x'.repeat(43) } });
  ok(r.status === 404, 'não há rota pública para ver ticket');
  r = await req('POST', '/api/contato', { corpo: { ...base, email: 'nao-e-email', desafio: d1.id, captcha: RESPOSTA } });
  ok(r.status === 400 && r.dados?.campo === 'email', 'e-mail inválido: 400 apontando o campo');
  r = await req('POST', '/api/contato', { corpo: { ...base, mensagem: 'oi', desafio: d1.id, captcha: RESPOSTA } });
  ok(r.status === 400 && r.dados?.campo === 'mensagem', 'mensagem curta demais: 400');
  r = await req('POST', '/api/contato', { corpo: { ...base, nome: ' ', desafio: d1.id, captcha: RESPOSTA } });
  ok(r.status === 400 && r.dados?.campo === 'nome', 'sem nome: 400');
  r = await req('POST', '/api/contato', { cru: Buffer.from(JSON.stringify({ ...base, mensagem: 'x'.repeat(20000) })) });
  ok(r.status === 413, 'corpo grande demais: 413');
  r = await req('POST', '/api/contato', { cru: Buffer.from('{quebrado') });
  ok(r.status === 400, 'JSON quebrado: 400');
  r = await req('POST', '/api/contato', { corpo: { ...base, desafio: d1.id, captcha: RESPOSTA } });
  ok(r.status === 400 && r.dados?.campo === 'captcha' && r.dados?.desafio?.id, 'captcha respondido em menos de 3 s: recusado, já com imagem nova');
  r = await req('POST', '/api/contato', { corpo: { ...base, desafio: d1.id, captcha: RESPOSTA } });
  ok(r.status === 400 && /venceu/.test(r.dados?.erro || ''), 'o mesmo desafio não vale duas vezes (mesmo depois de errar)');
  r = await req('POST', '/api/contato', { corpo: { ...base } });
  ok(r.status === 400 && r.dados?.campo === 'captcha', 'sem captcha: 400');

  const [d2, d3, d4] = [await desafio(), await desafio(), await desafio()];
  await esperar(3200);
  r = await req('POST', '/api/contato', { corpo: { ...base, desafio: d2.id, captcha: '11111' } });
  ok(r.status === 400 && /não conferem/.test(r.dados?.erro || '') && r.dados?.desafio?.id, 'números errados: 400 com imagem nova');
  const antesIsca = (await pool.query('SELECT COUNT(*)::int AS n FROM tickets')).rows[0].n;
  r = await req('POST', '/api/contato', { corpo: { ...base, site: 'http://spam.example', desafio: d3.id, captcha: RESPOSTA } });
  const depoisIsca = (await pool.query('SELECT COUNT(*)::int AS n FROM tickets')).rows[0].n;
  ok(r.status === 200 && antesIsca === depoisIsca, 'campo-isca preenchido: responde ok e não guarda nada');

  r = await req('POST', '/api/contato', { corpo: { ...base, telefone: '11 9999', motivo: 'x', desafio: d4.id, captcha: ` ${RESPOSTA} ` } });
  ok(r.status === 201 && JSON.stringify(r.dados) === '{"ok":true}', 'contato válido: 201 e o visitante só recebe {ok:true}');
  const tk = (await pool.query('SELECT * FROM tickets WHERE email = $1 ORDER BY id DESC LIMIT 1', [pessoa])).rows[0];
  const id = tk?.id;
  const m1 = (await pool.query('SELECT * FROM ticket_mensagens WHERE ticket_id = $1', [id])).rows;
  ok(tk?.nome === 'Ana de Teste' && tk?.situacao === 'aberto' && tk?.conta_id === null, 'nome numa linha só e sem caractere de direção; situação "aberto"');
  ok(!('telefone' in (tk || {})) && !('motivo' in (tk || {})) && !('token' in (tk || {})), 'o ticket guarda só nome, e-mail e mensagem (nada de telefone/assunto/token)');
  const msg = m1[0]?.texto || '';
  ok(m1.length === 1 && msg === 'Olá! Quero saber\n\nmais sobre o Ervo. <script>x</script>', 'mensagem sem controle, largura zero, direção nem linhas em branco demais (HTML fica como texto)');
  let avisoSuporte = null;
  for (let i = 0; i < 30 && !avisoSuporte; i++) {
    avisoSuporte = emailsNovos().map(lerEmail).find((x) => x.includes(`Novo contato pelo site (ticket #${id})`) && x.includes(`adm-${t}@tickets.test`));
    if (!avisoSuporte) await esperar(100);
  }
  ok(!!avisoSuporte, 'admins ativos recebem o aviso de contato novo');
  ok(avisoSuporte && !avisoSuporte.includes('Quero saber') && !avisoSuporte.includes(pessoa) && !avisoSuporte.includes('Ana'), 'o aviso ao suporte não leva nome, e-mail nem texto do visitante');
  ok(!emailsNovos().map(lerEmail).some((x) => x.includes(`Para: ${pessoa}`)), 'nenhum e-mail automático vai para o endereço digitado');

  // quem já é cliente aparece com a conta
  conta = (await pool.query(`INSERT INTO contas (nome) VALUES ('Consultório Tickets Teste') RETURNING id`)).rows[0].id;
  await pool.query(`INSERT INTO usuarios (conta_id, nome, email, senha_hash, papel) VALUES ($1, 'Dona Tickets', $2, $3, 'dono')`, [conta, cliente, await hashSenha('senhaTeste1')]);
  const d5 = await desafio('10.8.0.2');
  await esperar(3100);
  r = await req('POST', '/api/contato', { corpo: { nome: 'Dona Tickets', email: cliente.toUpperCase(), mensagem: 'Preciso de ajuda com a minha conta.', desafio: d5.id, captcha: RESPOSTA }, cabecalhos: de('10.8.0.2') });
  const tc = (await pool.query('SELECT id, conta_id, email FROM tickets WHERE email = $1', [cliente])).rows[0];
  const idCliente = tc?.id;
  ok(r.status === 201 && tc?.conta_id === conta, 'cliente é reconhecido pelo e-mail (sem diferença de maiúsculas)');

  // ---------- painel admin ----------
  r = await req('GET', '/api/admin/tickets', { cabecalhos: P });
  ok(r.status === 401, 'painel sem sessão: 401');
  const tokenAdmin = crypto.randomBytes(32).toString('base64url');
  await pool.query(`INSERT INTO admin_sessoes (id, admin_id, expira_em) VALUES ($1, $2, LOCALTIMESTAMP(0) + interval '1 hour')`,
    [crypto.createHash('sha256').update(tokenAdmin).digest('hex'), adminId]);
  const ck = `nutri_admin=${tokenAdmin}`;
  r = await req('GET', '/api/admin/tickets', { cookie: ck, cabecalhos: P });
  const daLista = r.dados?.tickets?.find((x) => x.id === id);
  ok(r.status === 200 && daLista?.nome === 'Ana de Teste' && daLista?.email === pessoa && daLista?.mensagens === 1, 'lista do painel traz nome, e-mail e a mensagem');
  r = await req('GET', '/api/admin/tickets/resumo', { cookie: ck, cabecalhos: P });
  ok(r.status === 200 && r.dados?.abertos >= 2, 'resumo conta os contatos aguardando resposta');
  r = await req('GET', `/api/admin/tickets/${idCliente}`, { cookie: ck, cabecalhos: P });
  ok(r.status === 200 && r.dados?.conta_nome === 'Consultório Tickets Teste' && r.dados?.mensagens?.length === 1, 'detalhe mostra a conta do cliente e a mensagem');
  r = await req('POST', `/api/admin/tickets/${id}/responder`, { cookie: ck, cabecalhos: P, corpo: { texto: '' } });
  ok(r.status === 400, 'resposta vazia do suporte: 400');

  const antesResp = new Set(emailsNovos());
  r = await req('POST', `/api/admin/tickets/${id}/responder`, { cookie: ck, cabecalhos: P, corpo: { texto: 'Olá, Ana!\nO Ervo tem <b>teste grátis</b>.\n\nAbraço.' } });
  ok(r.status === 200 && r.dados?.email_ok === true && r.dados?.situacao === 'respondido', 'suporte responde: e-mail sai e o contato fica "respondido"');
  const emailResp = emailsNovos().filter((f) => !antesResp.has(f)).map(lerEmail).find((x) => x.includes(`Para: ${pessoa}`));
  const codigoDe = (html) => html?.match(/ticket\.html#([A-Za-z0-9_-]{40,60})/)?.[1] || null;
  const codigo1 = codigoDe(emailResp);
  ok(!!emailResp && !!codigo1 && emailResp.includes('Responder ao ticket'), 'o e-mail vai para a pessoa com o botão "Responder ao ticket" (link com código)');
  ok(!!emailResp && emailResp.includes(`Ticket #${id}`) && new RegExp(`Assunto: Ticket #${id} · Resposta da equipe Ervo -->`).test(emailResp), 'número do ticket no assunto e no título; nada do visitante no assunto');
  ok(!!emailResp && emailResp.includes('Para responder, clique no botão e não responda a este e-mail'), 'o e-mail pede para responder pelo botão e não pelo e-mail');
  ok(!!emailResp && emailResp.includes('&lt;b&gt;teste grátis&lt;/b&gt;') && !emailResp.includes('<b>teste grátis</b>'), 'o texto da resposta vai escapado no HTML do e-mail');
  const links = (await pool.query('SELECT hash FROM ticket_links WHERE ticket_id = $1', [id])).rows;
  ok(links.length === 1 && links[0].hash === crypto.createHash('sha256').update(codigo1 || '').digest('hex') && links[0].hash !== codigo1, 'no banco fica só o hash do código do link');

  // ---------- continuação pelo botão do e-mail ----------
  r = await req('POST', '/api/contato/ticket', { corpo: { token: 'x'.repeat(43) } });
  ok(r.status === 404 && !/#\d/.test(r.dados?.erro || ''), 'código inválido: mensagem genérica, sem revelar se o ticket existe');
  r = await req('POST', '/api/contato/ticket', { corpo: { token: codigo1 } });
  ok(r.status === 200 && r.dados?.numero === id && r.dados?.nome === 'Ana' && /teste grátis/.test(r.dados?.ultima_resposta?.texto || ''), 'código certo: número do ticket, primeiro nome e a última resposta');
  ok(!JSON.stringify(r.dados).includes(pessoa) && !JSON.stringify(r.dados).includes('Bia'), 'a página do ticket não mostra o e-mail nem quem respondeu');
  const subir = (corpo, nome, codigo = codigo1) => req('POST', '/api/contato/ticket/anexo', { cru: corpo, cabecalhos: { 'Content-Type': 'application/octet-stream', 'X-Ticket': codigo, 'X-Nome': encodeURIComponent(nome) } });
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), crypto.randomBytes(200)]);
  const OGG = Buffer.concat([Buffer.from('OggS'), crypto.randomBytes(300)]);
  r = await subir(PNG, '../../foto <script>.png', 'y'.repeat(43));
  ok(r.status === 404, 'arquivo com código inválido: 404');
  r = await subir(Buffer.from('<html><script>alert(1)</script></html>'), 'audio.mp3');
  ok(r.status === 415, 'HTML com nome .mp3: recusado (o tipo vem dos primeiros bytes)');
  // o tamanho declarado basta: o servidor recusa antes de ler o corpo
  r = await req('POST', '/api/contato/ticket/anexo', { cru: Buffer.alloc(16, 1), cabecalhos: { 'Content-Type': 'application/octet-stream', 'X-Ticket': codigo1, 'X-Nome': 'grande.mp3', 'Content-Length': String(10 * 1024 * 1024 + 10) } });
  ok(r.status === 413, 'arquivo acima de 10 MB: 413');
  r = await subir(PNG, '../../foto <script>.png');
  const anexoPng = r.dados;
  ok(r.status === 201 && anexoPng?.tipo === 'image/png' && /^[^/\\<>]+\.png$/.test(anexoPng?.nome || ''), `foto aceita, com nome limpo (${anexoPng?.nome})`);
  r = await subir(OGG, 'voz do whats.opus');
  const anexoOgg = r.dados;
  ok(r.status === 201 && anexoOgg?.tipo === 'audio/ogg' && anexoOgg?.nome === 'voz do whats.opus', 'áudio do WhatsApp (.opus) aceito como audio/ogg');
  r = await req('POST', '/api/contato/ticket/responder', { corpo: { token: codigo1, texto: '  ' } });
  ok(r.status === 400, 'sem texto e sem arquivo: 400');
  const msgClienteAnexo = (await pool.query(`SELECT a.id FROM ticket_anexos a WHERE a.ticket_id <> $1 LIMIT 1`, [id])).rows[0]?.id;
  r = await req('POST', '/api/contato/ticket/responder', { corpo: { token: codigo1, texto: 'Segue a foto e um áudio.', anexos: [anexoPng?.id, 999999999] } });
  ok(r.status === 400, 'arquivo que não é deste ticket (ou não existe): 400');
  r = await req('POST', '/api/contato/ticket/responder', { corpo: { token: codigo1, texto: 'Segue a foto e um áudio.', anexos: [anexoPng?.id, anexoOgg?.id] } });
  const tkDepois = (await pool.query('SELECT situacao FROM tickets WHERE id = $1', [id])).rows[0];
  const usos = (await pool.query('SELECT usos FROM ticket_links WHERE ticket_id = $1', [id])).rows[0]?.usos;
  ok(r.status === 201 && tkDepois?.situacao === 'aberto' && usos === 1, 'a pessoa responde no MESMO ticket, com 2 arquivos; o ticket volta a "aguardando"');
  r = await req('GET', `/api/admin/tickets/${id}`, { cookie: ck, cabecalhos: P });
  const ultimaMsg = r.dados?.mensagens?.at(-1);
  ok(ultimaMsg?.autor === 'pessoa' && ultimaMsg?.anexos?.map((a) => a.mostra).join(',') === 'imagem,audio', 'o painel mostra a mensagem com a foto e o áudio');
  r = await req('GET', `/api/admin/tickets/${id}/anexos/${anexoPng?.id}`, { cookie: ck, cabecalhos: P });
  ok(r.status === 200 && r.cabecalhos['content-type'] === 'image/png' && r.cabecalhos['x-content-type-options'] === 'nosniff' && /sandbox/.test(r.cabecalhos['content-security-policy'] || '')
    && /^attachment/.test(r.cabecalhos['content-disposition'] || '') && r.bruto.equals(PNG), 'painel baixa o arquivo igualzinho, como download com nosniff e CSP sandbox');
  r = await req('GET', `/api/admin/tickets/${idCliente}/anexos/${anexoPng?.id}`, { cookie: ck, cabecalhos: P });
  ok(r.status === 404, 'arquivo pedido por outro ticket: 404');
  r = await req('GET', `/api/contato/ticket/anexo`);
  ok(r.status === 404, 'não há rota pública para baixar arquivo');
  ok(msgClienteAnexo === undefined, 'nenhum arquivo foi parar em outro ticket');

  // a cada resposta do suporte, um código novo: o anterior para de valer na hora
  const antesResp2 = new Set(emailsNovos());
  r = await req('POST', `/api/admin/tickets/${id}/responder`, { cookie: ck, cabecalhos: P, corpo: { texto: 'Recebemos a foto e o áudio, obrigado!' } });
  const codigo2 = codigoDe(emailsNovos().filter((f) => !antesResp2.has(f)).map(lerEmail).find((x) => x.includes(`Para: ${pessoa}`)));
  ok(r.status === 200 && !!codigo2 && codigo2 !== codigo1, 'nova resposta do suporte: código novo no e-mail');
  r = await req('POST', '/api/contato/ticket', { corpo: { token: codigo1 } });
  ok(r.status === 404, 'o código do e-mail anterior parou de valer');
  r = await req('POST', '/api/contato/ticket', { corpo: { token: codigo2 } });
  ok(r.status === 200, 'o código do e-mail mais recente vale');

  r = await req('PUT', `/api/admin/tickets/${id}`, { cookie: ck, cabecalhos: P, corpo: { situacao: 'qualquer' } });
  ok(r.status === 400, 'situação inválida: 400');
  r = await req('PUT', `/api/admin/tickets/${id}`, { cookie: ck, cabecalhos: P, corpo: { situacao: 'fechado' } });
  ok(r.status === 200 && r.dados?.situacao === 'fechado' && r.dados?.fechado_em, 'encerrar o contato');
  r = await req('POST', '/api/contato/ticket', { corpo: { token: codigo2 } });
  ok(r.status === 404, 'ticket encerrado: o botão do último e-mail para de valer');
  r = await req('PUT', `/api/admin/tickets/${id}`, { cookie: ck, cabecalhos: P, corpo: { situacao: 'aberto' } });
  ok(r.status === 200 && r.dados?.situacao === 'aberto' && !r.dados?.fechado_em, 'reabrir o contato');
  r = await req('POST', '/api/contato/ticket', { corpo: { token: codigo2 } });
  ok(r.status === 404, 'reabrir não devolve o link antigo');
  const antesResp3 = new Set(emailsNovos());
  r = await req('POST', `/api/admin/tickets/${id}/responder`, { cookie: ck, cabecalhos: P, corpo: { texto: 'Tudo resolvido por aqui.', fechar: true } });
  const emailFechou = emailsNovos().filter((f) => !antesResp3.has(f)).map(lerEmail).find((x) => x.includes(`Para: ${pessoa}`));
  const linksFechou = (await pool.query('SELECT COUNT(*)::int AS n FROM ticket_links WHERE ticket_id = $1', [id])).rows[0].n;
  ok(r.status === 200 && r.dados?.situacao === 'fechado' && !!emailFechou && !codigoDe(emailFechou) && emailFechou.includes('/#fale-conosco') && linksFechou === 0,
    'resposta que encerra: e-mail sem link de continuação (o botão leva a uma mensagem nova)');

  // reenviar: só respostas do suporte deste contato
  const msgSuporte = (await pool.query(`SELECT id FROM ticket_mensagens WHERE ticket_id = $1 AND autor = 'suporte'`, [id])).rows[0].id;
  const msgPessoa = (await pool.query(`SELECT id FROM ticket_mensagens WHERE ticket_id = $1 AND autor = 'pessoa' LIMIT 1`, [id])).rows[0].id;
  r = await req('POST', `/api/admin/tickets/${id}/reenviar`, { cookie: ck, cabecalhos: P, corpo: { mensagem: msgPessoa } });
  ok(r.status === 404, 'reenviar mensagem que não é do suporte: 404');
  r = await req('POST', `/api/admin/tickets/${idCliente}/reenviar`, { cookie: ck, cabecalhos: P, corpo: { mensagem: msgSuporte } });
  ok(r.status === 404, 'reenviar resposta de outro contato: 404');
  r = await req('POST', `/api/admin/tickets/${id}/reenviar`, { cookie: ck, cabecalhos: P, corpo: { mensagem: msgSuporte } });
  ok(r.status === 200 && r.dados?.email_ok === true, 'reenviar a resposta do suporte');

  const log = (await pool.query(`SELECT acao FROM admin_log WHERE admin_id = $1`, [adminId])).rows.map((x) => x.acao);
  ok(['ticket_respondido', 'ticket_fechado', 'ticket_aberto', 'ticket_reenviado'].every((a) => log.includes(a)), 'as ações ficam no registro do painel');

  r = await req('DELETE', `/api/admin/tickets/${idCliente}`, { cookie: ck, cabecalhos: P });
  ok(r.status === 200, 'excluir contato');
  r = await req('GET', `/api/admin/tickets/${idCliente}`, { cookie: ck, cabecalhos: P });
  const sobrou = (await pool.query('SELECT COUNT(*)::int AS n FROM ticket_mensagens WHERE ticket_id = $1', [idCliente])).rows[0].n;
  ok(r.status === 404 && sobrou === 0, 'contato excluído some com as mensagens');

  // ---------- limites por e-mail e por IP (TRUST_PROXY=1: cada X-Forwarded-For vale como um visitante) ----------
  const ds = [];
  for (let i = 0; i < 9; i++) ds.push(await desafio(`10.8.1.${i}`));
  await esperar(3100);
  const env = (i, ip, email, mensagem = 'Mais uma mensagem de teste aqui.') => req('POST', '/api/contato', { corpo: { nome: 'Ana', email, mensagem, desafio: ds[i].id, captcha: RESPOSTA }, cabecalhos: de(ip) });
  ok((await env(0, '10.9.0.1', pessoa)).status === 201, 'segundo contato do mesmo e-mail passa');
  ok((await env(1, '10.9.0.2', pessoa)).status === 201, 'terceiro contato do mesmo e-mail passa');
  r = await env(2, '10.9.0.3', pessoa);
  ok(r.status === 429 && /deste e-mail/.test(r.dados?.erro || ''), 'quarto contato do mesmo e-mail na hora, mesmo de outro IP: 429');
  const doIp = [];
  for (let i = 3; i < 9; i++) doIp.push((await env(i, '10.9.0.9', `ip${i}-${t}@tickets.test`)).status);
  ok(doIp.slice(0, 5).every((x) => x === 201) && doIp[5] === 429, `5 contatos por IP na hora, o sexto é barrado (${doIp.join(' ')})`);
  // errar o captcha de propósito também gasta o limite do IP: na 31ª o servidor nem confere nem desenha imagem nova
  const erros = [];
  for (let i = 0; i < 31; i++) {
    const x = await req('POST', '/api/contato', { corpo: { ...base, email: `erra-${t}@tickets.test`, desafio: 'naoexiste', captcha: '00000' }, cabecalhos: de('10.7.7.7') });
    erros.push(x.status === 429 && !x.dados?.desafio ? 'barrado' : x.status);
  }
  ok(erros.slice(0, 30).every((s) => s === 400) && erros[30] === 'barrado', 'errar o captcha 30 vezes do mesmo IP: a 31ª é barrada sem gerar imagem');
  const muitos = [];
  for (let i = 0; i < 31; i++) muitos.push((await req('GET', '/api/contato/desafio', { cabecalhos: de('10.9.9.9') })).status);
  ok(muitos.slice(0, 30).every((x) => x === 200) && muitos[30] === 429, 'no máximo 30 imagens de captcha por IP em 10 min');
} finally {
  await pool.query(`DELETE FROM tickets WHERE email LIKE '%@tickets.test'`);
  if (conta) await pool.query('DELETE FROM contas WHERE id = $1', [conta]);
  if (adminId) { await pool.query('DELETE FROM admin_log WHERE admin_id = $1', [adminId]); await pool.query('DELETE FROM admins WHERE id = $1', [adminId]); }
  for (const f of emailsNovos()) fs.unlinkSync(new URL(f, PASTA_EMAILS));
  await pool.end();
}
console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
process.exit(falhas ? 1 : 0);
