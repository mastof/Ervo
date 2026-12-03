// Conversas do WhatsApp e funil de secretária (whatsapp.js + src/whatsapp-conectores.js, migração 043).
// Servidor em 127.0.0.1:3000 ligado com WA_GATEWAY_LOCAL=1 (deixa o gateway falso deste teste rodar em http local).
// Sobe um gateway falso (formato WAHA) e um envio de teste da API oficial; cria as próprias contas e apaga tudo no fim.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
process.loadEnvFile(new URL('../../.env', import.meta.url));
const { pool, comConta, query } = await import('../../src/db.js');
const { hashSenha } = await import('../../src/auth.js');
const { criarConectores } = await import('../../src/whatsapp-conectores.js');

const raiz = path.resolve(new URL('../..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
let falhas = 0;
const ok = (c, m) => { console.log(`${c ? 'OK    ' : 'FALHOU'} ${m}`); if (!c) falhas++; };
const t = Date.now().toString(36);
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const req = (host, metodo, caminho, { corpo, cookie, bruto, cab = {} } = {}) => new Promise((resolve) => {
  const dados = bruto ?? (corpo !== undefined ? Buffer.from(JSON.stringify(corpo)) : null);
  const r = http.request({ host: '127.0.0.1', port: 3000, agent: false, method: metodo, path: caminho, headers: {
    Host: host, ...(dados ? { 'Content-Type': 'application/json', 'Content-Length': dados.length } : {}),
    ...(metodo !== 'GET' && !caminho.startsWith('/api/whatsapp/entrada/') ? { Origin: `http://${host}` } : {}), ...(cookie ? { Cookie: cookie } : {}), ...cab } }, (res) => {
    const p = []; res.on('data', (c) => p.push(c));
    res.on('end', () => { const buf = Buffer.concat(p); const txt = buf.toString('utf8'); let j = null; try { j = JSON.parse(txt); } catch { /* */ }
      resolve({ status: res.statusCode, dados: j, txt, buf, cab: res.headers, cookie: res.headers['set-cookie']?.[0]?.split(';')[0] }); });
  });
  r.on('error', () => resolve({ status: 0 })); if (dados) r.write(dados); r.end();
});

// ---------- gateway falso (WAHA): guarda o que o Ervo mandou ----------
const enviados = [];
const gateway = http.createServer((rq, rs) => {
  const p = []; rq.on('data', (c) => p.push(c));
  rq.on('end', () => {
    let b = {}; try { b = JSON.parse(Buffer.concat(p).toString()); } catch { /* */ }
    enviados.push({ caminho: rq.url, chave: rq.headers['x-api-key'], ...b });
    rs.writeHead(201, { 'Content-Type': 'application/json' }); rs.end(JSON.stringify({ id: `true_${b.chatId}_${crypto.randomBytes(6).toString('hex')}` }));
  });
});
await new Promise((r) => gateway.listen(0, '127.0.0.1', r));
const urlGateway = `http://127.0.0.1:${gateway.address().port}`;
const chegouPara = async (numero, trecho, ms = 35000) => {
  const fim = Date.now() + ms;
  while (Date.now() < fim) {
    const e = enviados.find((x) => x.chatId === `${numero}@c.us` && (!trecho || String(x.text).includes(trecho)));
    if (e) return e;
    await esperar(500);
  }
  return null;
};

const contas = [];
async function conta(rotulo, { secretaria = false } = {}) {
  const slug = `cv-${rotulo}-${t}`, email = `${slug}@conversa.test`;
  const id = (await pool.query(`INSERT INTO contas (nome, slug, teste_ate) VALUES ($1, $2, CURRENT_DATE + 14) RETURNING id`, [`Conversas ${rotulo}`, slug])).rows[0].id;
  contas.push(id);
  await pool.query(`INSERT INTO usuarios (conta_id, nome, email, senha_hash, papel) VALUES ($1, 'Dona', $2, $3, 'dono')`, [id, email, await hashSenha('senhaConversa1')]);
  const host = `${slug}.localhost:3000`;
  const c = { id, host, cookie: (await req(host, 'POST', '/api/auth/entrar', { corpo: { email, senha: 'senhaConversa1' } })).cookie };
  if (secretaria) {
    const e2 = `sec-${slug}@conversa.test`;
    await pool.query(`INSERT INTO usuarios (conta_id, nome, email, senha_hash, papel) VALUES ($1, 'Secretária', $2, $3, 'secretaria')`, [id, e2, await hashSenha('senhaConversa1')]);
    c.sec = (await req(host, 'POST', '/api/auth/entrar', { corpo: { email: e2, senha: 'senhaConversa1' } })).cookie;
  }
  return c;
}
const naConta = (c, sql, p) => comConta(c.id, () => query(sql, p));
const waha = (texto, numero, extra = {}) => Buffer.from(JSON.stringify({ event: 'message', session: 'default',
  payload: { id: `false_${numero}@c.us_${crypto.randomBytes(5).toString('hex')}`, from: `${numero}@c.us`, fromMe: false, body: texto, hasMedia: false, _data: { notifyName: 'Fulana Teste' }, ...extra } }));

try {
  // ---------- endereço de gateway (sem WA_GATEWAY_LOCAL neste processo) ----------
  delete process.env.WA_GATEWAY_LOCAL;
  const cx = criarConectores({ raiz, aoReceber: async () => {}, aoMudar: () => {} });
  ok(!!cx.validarUrlGateway('http://gateway.exemplo.com').erro, 'gateway: http:// é recusado (só https)');
  ok(!!cx.validarUrlGateway('https://user:senha@gateway.exemplo.com').erro, 'gateway: endereço com usuário e senha é recusado');
  for (const alvo of ['https://127.0.0.1', 'https://10.0.0.5', 'https://192.168.0.10', 'https://169.254.169.254', 'https://[::1]', 'https://localhost']) {
    let msg = '';
    try { await cx.enviarTexto(1, { conector: 'evolution', evolution: { url: alvo, chave: 'x', instancia: 'i' } }, '5511999999999', 'oi'); } catch (e) { msg = e.message; }
    ok(/rede interna/.test(msg), `gateway: ${alvo} não é chamado (rede interna)`);
  }

  const a = await conta('a', { secretaria: true });
  const b = await conta('b');
  const NUM_X = `55119${String(Date.now()).slice(-8)}`;
  const NUM_Y = `55219${String(Date.now() + 7).slice(-8)}`;

  // ---------- ligar e escolher o gateway ----------
  let r = await req(a.host, 'PUT', '/api/whatsapp/config', { cookie: a.cookie, corpo: { ativo: true, intervalo_s: 10 } });
  ok(r.status === 200, `liga o WhatsApp da conta${r.status === 200 ? '' : ` (${r.status} ${r.txt?.slice(0, 160)})`}`);
  r = await req(a.host, 'PUT', '/api/whatsapp/conexao', { cookie: a.cookie, corpo: { conector: 'waha', waha: { url: urlGateway, sessao: 'default', chave: 'segredo-waha-123' } } });
  ok(r.status === 200 && /\/api\/whatsapp\/entrada\/ent_[a-f0-9]{40}$/.test(r.dados?.endereco_entrada || ''), 'gateway salvo e endereço de entrada gerado');
  ok(r.dados?.waha?.chave === '••••-123', 'a chave do gateway volta mascarada');
  const entrada = new URL(r.dados.endereco_entrada).pathname;
  const token = entrada.split('/').pop();
  ok(!JSON.stringify((await pool.query('SELECT * FROM wa_contas WHERE conta_id = $1', [a.id])).rows).includes(token), 'o token não fica na tabela pública (só o hash)');
  r = await req(a.host, 'GET', '/api/whatsapp/estado', { cookie: a.sec });
  ok(r.status === 200 && r.dados.dados_conexao === null && !JSON.stringify(r.dados).includes('segredo-waha'), 'secretária não vê os dados da conexão');
  ok((await req(a.host, 'PUT', '/api/whatsapp/conexao', { cookie: a.sec, corpo: { conector: 'qr' } })).status === 403, 'secretária não troca a conexão');
  ok((await req(a.host, 'PUT', '/api/whatsapp/automaticas', { cookie: a.sec, corpo: { ativo: true } })).status === 403, 'secretária não muda as respostas automáticas');

  // respostas automáticas: boas-vindas e uma palavra-chave; fora do horário desligado (teste não depende da hora)
  r = await req(a.host, 'PUT', '/api/whatsapp/automaticas', { cookie: a.cookie, corpo: {
    ativo: true, pausa_horas: 12, boas_vindas: { ativo: true, texto: 'Oi {nome}, bem-vinda ao consultório!' }, fora_horario: { ativo: false },
    palavras: [{ palavras: 'quanto custa, valor', resposta: 'A consulta custa R$ 200.', ativo: true }] } });
  ok(r.status === 200 && r.dados.ativo && r.dados.palavras.length === 1, 'salva as respostas automáticas');

  // ---------- entrada ----------
  ok((await req('localhost:3000', 'POST', '/api/whatsapp/entrada/ent_' + 'a'.repeat(40), { bruto: waha('oi', NUM_X) })).status === 404, 'entrada com token errado: 404');
  ok((await req('localhost:3000', 'POST', '/api/whatsapp/entrada/qualquer', { bruto: waha('oi', NUM_X) })).status === 404, 'entrada com token mal formado: 404');
  const m1 = waha('oi, boa tarde', NUM_X);
  r = await req('localhost:3000', 'POST', entrada, { bruto: m1 });
  ok(r.status === 200, 'entrada aceita a mensagem do gateway');
  await req('localhost:3000', 'POST', entrada, { bruto: m1 }); // reentrega do mesmo id
  await req('localhost:3000', 'POST', entrada, { bruto: Buffer.from(JSON.stringify({ event: 'message', payload: { id: 'g1', from: '120363@g.us', fromMe: false, body: 'grupo' } })) });
  await esperar(800);
  let lista = (await req(a.host, 'GET', '/api/whatsapp/conversas', { cookie: a.cookie })).dados;
  const cx1 = lista.contatos.find((c) => c.telefone === NUM_X);
  ok(cx1 && cx1.etapa === 'novo' && cx1.nao_lidas === 1 && cx1.nome === 'Fulana Teste', 'número novo vira contato em "Novo contato", com 1 não lida');
  ok(lista.contatos.length === 1, 'mensagem de grupo não vira conversa');
  let msgs = (await req(a.host, 'GET', `/api/whatsapp/conversas/${cx1.id}/mensagens`, { cookie: a.cookie })).dados;
  ok(msgs.filter((m) => m.direcao === 'entrada').length === 1, 'mensagem repetida (mesmo id) entra uma vez só');
  ok(!!(await chegouPara(NUM_X, 'bem-vinda')), 'boas-vindas sai pelo gateway para o número novo');
  const envioX = enviados.find((x) => x.chatId === `${NUM_X}@c.us`);
  ok(envioX?.chave === 'segredo-waha-123' && envioX.session === 'default' && envioX.caminho === '/api/sendText', 'o envio usa a chave e a sessão do gateway');

  await req('localhost:3000', 'POST', entrada, { bruto: waha('quanto custa a consulta?', NUM_Y) });
  ok(!!(await chegouPara(NUM_Y, 'R$ 200')), 'palavra-chave responde antes das boas-vindas');
  ok(!enviados.some((x) => x.chatId === `${NUM_Y}@c.us` && /bem-vinda/.test(x.text)), 'uma resposta automática por mensagem');

  // ---------- a equipe responde ----------
  r = await req(a.host, 'POST', `/api/whatsapp/conversas/${cx1.id}/enviar`, { cookie: a.sec, corpo: { texto: 'Olá! Temos horário quinta às 14h.' } });
  ok(r.status === 201 && r.dados.status === 'pendente', 'secretária responde pela conversa');
  ok(!!(await chegouPara(NUM_X, 'quinta às 14h', 15000)), 'resposta da equipe sai pelo gateway');
  await esperar(1500);
  msgs = (await req(a.host, 'GET', `/api/whatsapp/conversas/${cx1.id}/mensagens`, { cookie: a.cookie })).dados;
  ok(msgs.find((m) => m.origem === 'equipe')?.status === 'enviado' && msgs.find((m) => m.origem === 'equipe')?.usuario_nome === 'Secretária', 'mensagem da equipe fica "enviada", com o nome de quem mandou');
  lista = (await req(a.host, 'GET', '/api/whatsapp/conversas', { cookie: a.cookie })).dados;
  const cx1b = lista.contatos.find((c) => c.id === cx1.id);
  ok(cx1b.etapa === 'atendimento' && cx1b.automacao_pausada, 'contato vai para "Em atendimento" e as automáticas pausam');
  const antes = enviados.length;
  await req('localhost:3000', 'POST', entrada, { bruto: waha('qual o valor?', NUM_X) });
  await esperar(6000);
  ok(enviados.length === antes, 'com a equipe respondendo, a palavra-chave não responde');

  // escrita no próprio celular: entra só para quem já é contato
  await req('localhost:3000', 'POST', entrada, { bruto: Buffer.from(JSON.stringify({ event: 'message.any', payload: { id: `true_${NUM_X}_c1`, from: '5511000000000@c.us', to: `${NUM_X}@c.us`, fromMe: true, body: 'mandei do celular' } })) });
  await req('localhost:3000', 'POST', entrada, { bruto: Buffer.from(JSON.stringify({ event: 'message.any', payload: { id: 'true_pessoal_1', from: '5511000000000@c.us', to: '5531988887777@c.us', fromMe: true, body: 'conversa pessoal' } })) });
  await esperar(4500);
  msgs = (await req(a.host, 'GET', `/api/whatsapp/conversas/${cx1.id}/mensagens`, { cookie: a.cookie })).dados;
  ok(msgs.some((m) => m.origem === 'celular' && m.texto === 'mandei do celular'), 'mensagem escrita no celular entra na conversa do contato');
  lista = (await req(a.host, 'GET', '/api/whatsapp/conversas', { cookie: a.cookie })).dados;
  ok(!lista.contatos.some((c) => c.telefone === '5531988887777'), 'conversa pessoal do celular não vira contato');

  // ---------- funil segue a agenda ----------
  const pac = (await naConta(a, `INSERT INTO pacientes (conta_id, nome, telefone) VALUES ($1, 'Fulana de Tal', $2) RETURNING id`, [a.id, NUM_X.slice(2)])).rows[0].id;
  ok((await req(a.host, 'POST', `/api/whatsapp/conversas/${cx1.id}/paciente`, { cookie: a.sec, corpo: { paciente_id: pac } })).status === 200, 'liga a conversa ao paciente');
  const cons = (await naConta(a, `INSERT INTO consultas (conta_id, paciente_id, data, hora, status) VALUES ($1, $2, CURRENT_DATE + 3, '14:00', 'agendada') RETURNING id`, [a.id, pac])).rows[0].id;
  lista = (await req(a.host, 'GET', '/api/whatsapp/conversas', { cookie: a.cookie })).dados;
  let c1 = lista.contatos.find((c) => c.id === cx1.id);
  ok(c1.etapa === 'agendada' && c1.paciente_nome === 'Fulana de Tal' && !!c1.proxima_consulta, 'consulta marcada move para "Consulta marcada"');
  await naConta(a, `UPDATE consultas SET status = 'confirmada' WHERE id = $1`, [cons]);
  await esperar(21000); // a sincronia do funil roda no máximo a cada 20 s por conta
  lista = (await req(a.host, 'GET', '/api/whatsapp/conversas', { cookie: a.cookie })).dados;
  c1 = lista.contatos.find((c) => c.id === cx1.id);
  ok(c1.etapa === 'confirmada', 'consulta confirmada move para "Confirmada"');
  ok((await req(a.host, 'POST', `/api/whatsapp/conversas/${cx1.id}/etapa`, { cookie: a.cookie, corpo: { etapa: 'qualquer' } })).status === 400, 'etapa inválida é recusada');
  await req(a.host, 'POST', `/api/whatsapp/conversas/${cx1.id}/etapa`, { cookie: a.cookie, corpo: { etapa: 'arquivado' } });
  await esperar(21000);
  lista = (await req(a.host, 'GET', '/api/whatsapp/conversas', { cookie: a.cookie })).dados;
  ok(lista.contatos.find((c) => c.id === cx1.id).etapa === 'arquivado', 'movido à mão fica onde foi posto enquanto a agenda não muda');
  await naConta(a, `UPDATE consultas SET status = 'realizada', data = CURRENT_DATE - 2 WHERE id = $1`, [cons]);
  await esperar(21000);
  lista = (await req(a.host, 'GET', '/api/whatsapp/conversas', { cookie: a.cookie })).dados;
  ok(lista.contatos.find((c) => c.id === cx1.id).etapa === 'arquivado', 'arquivado só volta sozinho com consulta marcada');
  await naConta(a, `INSERT INTO consultas (conta_id, paciente_id, data, hora, status) VALUES ($1, $2, CURRENT_DATE + 30, '09:00', 'agendada')`, [a.id, pac]);
  await esperar(21000);
  lista = (await req(a.host, 'GET', '/api/whatsapp/conversas', { cookie: a.cookie })).dados;
  ok(lista.contatos.find((c) => c.id === cx1.id).etapa === 'agendada', 'retorno marcado traz o arquivado de volta para "Consulta marcada"');

  // ---------- mídia e isolamento ----------
  const arq = `${crypto.randomBytes(16).toString('hex')}.png`;
  const pasta = path.join(raiz, 'data', 'whatsapp', 'midia', `conta${a.id}`);
  fs.mkdirSync(pasta, { recursive: true });
  fs.writeFileSync(path.join(pasta, arq), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  const mid = (await naConta(a, `INSERT INTO wa_mensagens (contato_id, direcao, origem, midia_tipo, midia_mime, midia_arquivo) VALUES ($1, 'entrada', 'paciente', 'imagem', 'image/png', $2) RETURNING id`, [cx1.id, arq])).rows[0].id;
  r = await req(a.host, 'GET', `/api/whatsapp/midia/${mid}`, { cookie: a.sec });
  ok(r.status === 200 && r.cab['content-type'] === 'image/png' && r.cab['x-content-type-options'] === 'nosniff' && /sandbox/.test(r.cab['content-security-policy'] || ''), 'foto recebida abre com login (nosniff e CSP sandbox)');
  ok((await req(a.host, 'GET', `/api/whatsapp/midia/${mid}`)).status === 401 || (await req(a.host, 'GET', `/api/whatsapp/midia/${mid}`)).status === 403, 'foto sem login: recusada');
  ok((await req(b.host, 'GET', `/api/whatsapp/midia/${mid}`, { cookie: b.cookie })).status === 404, 'outra conta não abre a foto');
  ok((await req(b.host, 'GET', `/api/whatsapp/conversas/${cx1.id}/mensagens`, { cookie: b.cookie })).status === 404, 'outra conta não lê a conversa');
  ok(!(await req(b.host, 'GET', '/api/whatsapp/conversas', { cookie: b.cookie })).dados.contatos.length, 'outra conta não vê os contatos');
  ok((await req(a.host, 'DELETE', `/api/whatsapp/conversas/${cx1.id}`, { cookie: a.sec })).status === 403, 'secretária não apaga conversa');

  // ---------- modo clínica: a nutricionista só vê as conversas dos próprios pacientes ----------
  await pool.query('UPDATE contas SET pac_por_nutri = 1 WHERE id = $1', [a.id]);
  const emailN = (n) => `nutri${n}-${t}@conversa.test`;
  const nutri = [];
  for (const n of [1, 2]) {
    nutri.push((await pool.query(`INSERT INTO usuarios (conta_id, nome, email, senha_hash, papel) VALUES ($1, $2, $3, $4, 'nutricionista') RETURNING id`, [a.id, `Nutri ${n}`, emailN(n), await hashSenha('senhaConversa1')])).rows[0].id);
  }
  const cookieN1 = (await req(a.host, 'POST', '/api/auth/entrar', { corpo: { email: emailN(1), senha: 'senhaConversa1' } })).cookie;
  const pacN2 = (await naConta(a, `INSERT INTO pacientes (conta_id, nome, telefone, nutricionista_id) VALUES ($1, 'Paciente da Nutri 2', '31977770000', $2) RETURNING id`, [a.id, nutri[1]])).rows[0].id;
  const ctN2 = (await naConta(a, `INSERT INTO wa_contatos (telefone, paciente_id) VALUES ('5531977770000', $1) RETURNING id`, [pacN2])).rows[0].id;
  await naConta(a, `INSERT INTO wa_mensagens (contato_id, direcao, origem, texto) VALUES ($1, 'entrada', 'paciente', 'sigilo')`, [ctN2]);
  const verN1 = (await req(a.host, 'GET', '/api/whatsapp/conversas', { cookie: cookieN1 })).dados.contatos.map((c) => c.id);
  ok(!verN1.includes(ctN2) && verN1.length >= 1, 'modo clínica: a nutricionista não vê a conversa do paciente de outra (vê os números sem paciente)');
  ok((await req(a.host, 'GET', `/api/whatsapp/conversas/${ctN2}/mensagens`, { cookie: cookieN1 })).status === 404, 'modo clínica: nem abrindo pelo número da conversa');
  ok((await req(a.host, 'GET', '/api/whatsapp/conversas', { cookie: a.sec })).dados.contatos.some((c) => c.id === ctN2), 'modo clínica: a secretária vê todas');
  await pool.query('UPDATE contas SET pac_por_nutri = 0 WHERE id = $1', [a.id]);

  // ---------- API oficial (Meta): assinatura e verificação ----------
  await req(b.host, 'PUT', '/api/whatsapp/config', { cookie: b.cookie, corpo: { ativo: true } });
  r = await req(b.host, 'PUT', '/api/whatsapp/conexao', { cookie: b.cookie, corpo: { conector: 'meta', meta: { phone_id: '123', token: 'tok-meta', app_secret: 'segredo-do-app' } } });
  ok(r.status === 200 && !!r.dados.token_verificacao, 'API oficial: mostra o token de verificação');
  const entradaB = new URL(r.dados.endereco_entrada).pathname;
  const tokB = r.dados.token_verificacao;
  r = await req('localhost:3000', 'GET', `${entradaB}?hub.mode=subscribe&hub.verify_token=${tokB}&hub.challenge=12345`);
  ok(r.status === 200 && r.txt === '12345', 'API oficial: verificação do webhook devolve o desafio');
  ok((await req('localhost:3000', 'GET', `${entradaB}?hub.mode=subscribe&hub.verify_token=errado&hub.challenge=1`)).status === 403, 'API oficial: token de verificação errado é recusado');
  const corpoMeta = Buffer.from(JSON.stringify({ entry: [{ changes: [{ value: { contacts: [{ wa_id: '5511977776666', profile: { name: 'Pela Meta' } }], messages: [{ from: '5511977776666', id: 'wamid.T1', type: 'text', text: { body: 'olá pela meta' } }] } }] }] }));
  ok((await req('localhost:3000', 'POST', entradaB, { bruto: corpoMeta })).status === 401, 'API oficial: sem assinatura é recusado');
  ok((await req('localhost:3000', 'POST', entradaB, { bruto: corpoMeta, cab: { 'X-Hub-Signature-256': 'sha256=' + '0'.repeat(64) } })).status === 401, 'API oficial: assinatura errada é recusada');
  const assin = 'sha256=' + crypto.createHmac('sha256', 'segredo-do-app').update(corpoMeta).digest('hex');
  ok((await req('localhost:3000', 'POST', entradaB, { bruto: corpoMeta, cab: { 'X-Hub-Signature-256': assin } })).status === 200, 'API oficial: assinatura certa é aceita');
  await esperar(800);
  const lb = (await req(b.host, 'GET', '/api/whatsapp/conversas', { cookie: b.cookie })).dados.contatos;
  ok(lb.length === 1 && lb[0].nome === 'Pela Meta', 'API oficial: a mensagem entra na conversa da conta certa');
  ok((await req('localhost:3000', 'POST', entradaB, { bruto: waha('oi', NUM_X) })).status === 401, 'endereço da conta B não aceita payload sem assinatura');
  r = await req(b.host, 'PUT', '/api/whatsapp/conexao', { cookie: b.cookie, corpo: { conector: 'meta', novo_endereco: true } });
  ok((await req('localhost:3000', 'GET', `${entradaB}?hub.mode=subscribe&hub.verify_token=${tokB}&hub.challenge=1`)).status === 404, 'gerar novo endereço desliga o antigo');
} catch (e) {
  console.error(e);
  falhas++;
} finally {
  for (const id of contas) {
    await pool.query('DELETE FROM contas WHERE id = $1', [id]).catch((e) => console.error('limpeza', e.message));
    fs.rmSync(path.join(raiz, 'data', 'whatsapp', 'midia', `conta${id}`), { recursive: true, force: true });
  }
  await pool.query('DELETE FROM wa_contas WHERE conta_id = ANY($1::int[])', [contas]).catch(() => {});
  gateway.close();
  await pool.end();
  console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
}
