// Checagens dos achados da auditoria (portal + subdomínios)
import fs from 'node:fs';
import http from 'node:http';
process.loadEnvFile(new URL('../../.env', import.meta.url));
const { pool } = await import('../../src/db.js');
const ok = (c, m) => console.log(`${c ? 'OK    ' : 'FALHOU'} ${m}`);
function req(host, metodo, caminho, corpo, cookie, extra = {}) {
  return new Promise((resolve, reject) => {
    const dados = corpo ? JSON.stringify(corpo) : null;
    const r = http.request({ host: '127.0.0.1', port: 3000, method: metodo, path: caminho, headers: {
      Host: host, 'User-Agent': 'teste-navegador-1', ...(dados ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(dados) } : {}),
      ...(metodo !== 'GET' ? { Origin: `http://${host}` } : {}), ...(cookie ? { Cookie: cookie } : {}), ...extra,
    } }, (res) => {
      let b = ''; res.on('data', (c) => { b += c; });
      res.on('end', () => { let j = null; try { j = JSON.parse(b); } catch { /* */ } resolve({ status: res.statusCode, dados: j, headers: res.headers, cookie: res.headers['set-cookie']?.[0]?.split(';')[0] }); });
    });
    r.on('error', reject); if (dados) r.write(dados); r.end();
  });
}
const t = Date.now().toString(36), APEX = 'localhost:3000';
// o cadastro pede o código de 6 dígitos do e-mail: sem SMTP ele fica em data/emails, de onde o teste lê
const pastaEmails = new URL('../../data/emails/', import.meta.url);
async function criarConta(dados) {
  await req(APEX, 'POST', '/api/auth/codigo-cadastro', { email: dados.email });
  const arq = fs.readdirSync(pastaEmails).filter((f) => f.includes(dados.email)).sort().pop();
  const txt = fs.readFileSync(new URL(arq, pastaEmails), 'utf8');
  const codigo = (txt.match(/(\d{6}) é o seu código/) || txt.match(/Código:\s*(\d{6})/) || [])[1];
  return req(APEX, 'POST', '/api/auth/criar-conta', { ...dados, codigo });
}
try {
  // 1) TLS ask: só chamada local direta
  ok((await req(APEX, 'GET', '/api/tls/permitido?domain=localhost')).status === 200, 'TLS: chamada direta local (Caddy) responde');
  ok((await req(APEX, 'GET', '/api/tls/permitido?domain=localhost', null, null, { 'X-Forwarded-For': '203.0.113.9' })).status === 404, 'TLS: chamada vinda de fora (via proxy) → 404');

  // 2) transferência amarrada ao navegador/IP
  const slugA = `aud-a-${t}`, slugB = `aud-b-${t}`;
  let r = await criarConta({ consultorio: 'Teste Aud A', nome: 'A', email: `auda${t}@ervo.test`, senha: 'senhaTeste1', aceite: true, endereco: slugA });
  let cont = new URL(r.dados.redirecionar);
  r = await req(`${slugA}.localhost:3000`, 'GET', cont.pathname + cont.search, null, null, { 'User-Agent': 'navegador-de-outra-pessoa' });
  ok(r.status === 302 && r.headers.location === '/entrar.html' && !r.cookie, 'código de passagem usado em outro navegador é recusado (login-CSRF)');
  r = await req(APEX, 'POST', '/api/auth/entrar', { email: `auda${t}@ervo.test`, senha: 'senhaTeste1' });
  cont = new URL(r.dados.redirecionar);
  r = await req(`${slugA}.localhost:3000`, 'GET', cont.pathname + cont.search);
  ok(r.status === 302 && r.headers.location === '/sistema' && r.cookie, 'mesmo navegador: passagem funciona (vai para o sistema, /sistema)');
  const cA = r.cookie;
  r = await criarConta({ consultorio: 'Teste Aud B', nome: 'B', email: `audb${t}@ervo.test`, senha: 'senhaTeste1', aceite: true, endereco: slugB });
  cont = new URL(r.dados.redirecionar);
  const cB = (await req(`${slugB}.localhost:3000`, 'GET', cont.pathname + cont.search)).cookie;

  // o portal é recurso de plano: as contas de teste viram cortesia (tudo liberado, fora do teste grátis)
  await pool.query("UPDATE contas SET cortesia = 1 WHERE nome LIKE 'Teste Aud%'");

  // 3) mesmo e-mail de paciente em dois consultórios
  const email = `mesmo${t}@ervo.test`;
  const pA = (await req(`${slugA}.localhost:3000`, 'POST', '/api/pacientes', { nome: 'Paula A', email }, cA)).dados;
  const pB = (await req(`${slugB}.localhost:3000`, 'POST', '/api/pacientes', { nome: 'Paula B', email }, cB)).dados;
  const cvA = await req(`${slugA}.localhost:3000`, 'POST', `/api/pacientes/${pA.id}/portal/convite`, {}, cA);
  const cvB = await req(`${slugB}.localhost:3000`, 'POST', `/api/pacientes/${pB.id}/portal/convite`, {}, cB);
  ok(cvA.status === 200 && cvB.status === 200, 'mesmo e-mail com portal em dois consultórios (sem revelar o outro)');
  const pA2 = (await req(`${slugA}.localhost:3000`, 'POST', '/api/pacientes', { nome: 'Outra A' }, cA)).dados;
  r = await req(`${slugA}.localhost:3000`, 'POST', `/api/pacientes/${pA2.id}/portal/convite`, { email }, cA);
  ok(r.status === 409 && /deste consultório/.test(r.dados.erro), 'e-mail repetido só é recusado dentro do mesmo consultório');
  await req(`${slugA}.localhost:3000`, 'POST', '/api/portal/senha', { codigo: cvA.dados.link.split('#codigo=')[1], senha: 'senhaDoA1' });
  await req(`${slugB}.localhost:3000`, 'POST', '/api/portal/senha', { codigo: cvB.dados.link.split('#codigo=')[1], senha: 'senhaDoB1' });
  r = await req(`${slugA}.localhost:3000`, 'POST', '/api/portal/entrar', { email, senha: 'senhaDoA1' });
  ok(r.status === 200, 'portal A: entra com a senha do A');
  r = await req(`${slugA}.localhost:3000`, 'POST', '/api/portal/entrar', { email, senha: 'senhaDoB1' });
  ok(r.status === 401, 'portal A: a senha do consultório B não abre o A');
  r = await req(APEX, 'POST', '/api/portal/entrar', { email, senha: 'senhaDoB1' });
  const eu = await req(APEX, 'GET', '/api/portal/eu', null, r.cookie);
  ok(r.status === 200 && eu.dados?.paciente?.nome === 'Paula B', 'endereço principal: a senha escolhe o consultório certo');

  // 4) consultório bloqueado: portal recusa já no login
  const contaA = (await pool.query('SELECT id FROM contas WHERE slug = $1', [slugA])).rows[0].id;
  await pool.query('UPDATE contas SET ativo = 0 WHERE id = $1', [contaA]);
  const antes = (await pool.query('SELECT COUNT(*) n FROM paciente_sessoes')).rows[0].n;
  r = await req(APEX, 'POST', '/api/portal/entrar', { email, senha: 'senhaDoA1' });
  const depois = (await pool.query('SELECT COUNT(*) n FROM paciente_sessoes')).rows[0].n;
  ok(r.status === 401 && antes === depois, 'consultório bloqueado: login do portal recusado sem criar sessão');

  // 5) limite nas rotas públicas
  let limitou = false;
  for (let i = 0; i < 130 && !limitou; i++) limitou = (await req(APEX, 'GET', `/api/auth/endereco?slug=x${i}x`, null, null, { 'X-Forwarded-For': `198.51.100.${i % 2}` })).status === 429;
  ok(limitou || process.env.TRUST_PROXY !== '1', 'consulta de endereços tem limite por IP');
  let lim2 = false;
  for (let i = 0; i < 125 && !lim2; i++) lim2 = (await req(APEX, 'GET', `/api/auth/endereco?slug=y${i}y`)).status === 429;
  ok(lim2, 'consulta de endereços tem limite (120 a cada 15 min)');
} finally {
  await pool.query("DELETE FROM contas WHERE nome LIKE 'Teste Aud%'");
  await pool.query("DELETE FROM verificacoes_email WHERE email LIKE 'aud%@ervo.test'");
  await pool.end();
}
