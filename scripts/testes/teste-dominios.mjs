// Endereço próprio por consultório: simula cada endereço pelo cabeçalho Host (como o Caddy entrega)
import fs from 'node:fs';
import http from 'node:http';
process.loadEnvFile(new URL('../../.env', import.meta.url));
const { pool } = await import('../../src/db.js');
const ok = (c, m) => console.log(`${c ? 'OK    ' : 'FALHOU'} ${m}`);
function req(host, metodo, caminho, corpo, cookie) {
  return new Promise((resolve, reject) => {
    const dados = corpo ? JSON.stringify(corpo) : null;
    const r = http.request({ host: '127.0.0.1', port: 3000, method: metodo, path: caminho, headers: {
      Host: host, ...(dados ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(dados) } : {}),
      ...(metodo !== 'GET' ? { Origin: `http://${host}` } : {}), ...(cookie ? { Cookie: cookie } : {}),
    } }, (res) => {
      let b = ''; res.on('data', (c) => { b += c; });
      res.on('end', () => { let j = null; try { j = JSON.parse(b); } catch { /* não é JSON */ } resolve({ status: res.statusCode, dados: j, headers: res.headers, cookie: res.headers['set-cookie']?.[0]?.split(';')[0] }); });
    });
    r.on('error', reject); if (dados) r.write(dados); r.end();
  });
}
const APEX = 'localhost:3000';
const t = Date.now().toString(36);
const contas = [];
// o cadastro pede o código de 6 dígitos do e-mail: sem SMTP ele fica em data/emails, de onde o teste lê
const pastaEmails = new URL('../../data/emails/', import.meta.url);
async function criarConta(dados) {
  await req(APEX, 'POST', '/api/auth/codigo-cadastro', { email: dados.email });
  const arq = fs.readdirSync(pastaEmails).filter((f) => f.includes(dados.email)).sort().pop();
  const txt = arq ? fs.readFileSync(new URL(arq, pastaEmails), 'utf8') : '';
  const codigo = (txt.match(/(\d{6}) é o seu código/) || txt.match(/Código:\s*(\d{6})/) || [])[1];
  return req(APEX, 'POST', '/api/auth/criar-conta', { ...dados, codigo });
}
try {
  const slugsAntigos = (await pool.query("SELECT nome, slug FROM contas WHERE nome NOT LIKE 'Teste%' ORDER BY id")).rows;
  ok(slugsAntigos.every((c) => c.slug), `contas antigas ganharam endereço: ${slugsAntigos.map((c) => c.slug).join(', ')}`);

  let r = await req(APEX, 'GET', `/api/auth/endereco?nome=${encodeURIComponent('Consultório Dra. Ana Souza')}`);
  ok(r.dados.sugestao === 'ana-souza' || /^ana-souza/.test(r.dados.sugestao), `sugestão a partir do nome: ${r.dados.sugestao}`);
  r = await req(APEX, 'GET', '/api/auth/endereco?slug=www');
  ok(r.dados.livre === false && /reservado/.test(r.dados.erro), 'endereço reservado recusado');
  r = await req(APEX, 'GET', `/api/auth/endereco?slug=${slugsAntigos[0].slug}`);
  ok(r.dados.livre === false && r.dados.sugestao, `endereço em uso → sugere ${r.dados.sugestao}`);

  // cadastro no endereço principal → vai para o endereço do consultório já logado
  const slugA = `clinica-a-${t}`, slugB = `clinica-b-${t}`;
  r = await criarConta({ consultorio: 'Teste Dom A', nome: 'Ana Dom', email: `doma${t}@ervo.test`, senha: 'senhaTeste1', aceite: true, endereco: slugA });
  ok(r.status === 201 && r.dados.redirecionar?.startsWith(`http://${slugA}.localhost:3000/api/auth/continuar?t=`) && !r.cookie, 'cadastro devolve o endereço do consultório (sem cookie no principal)');
  contas.push(r.dados.conta.id);
  const continuar = new URL(r.dados.redirecionar);
  r = await req(`${slugA}.localhost:3000`, 'GET', continuar.pathname + continuar.search);
  ok(r.status === 302 && r.headers.location === '/sistema' && r.cookie, 'chegada no endereço do consultório cria a sessão e abre o sistema (/sistema)');
  const cookieA = r.cookie;
  r = await req(`${slugA}.localhost:3000`, 'GET', continuar.pathname + continuar.search);
  ok(r.status === 302 && r.headers.location === '/entrar.html' && !r.cookie, 'código de passagem não pode ser reusado');
  r = await req(`${slugA}.localhost:3000`, 'GET', '/api/auth/eu', null, cookieA);
  ok(r.status === 200 && r.dados.conta.endereco === `http://${slugA}.localhost:3000`, 'logado no próprio endereço');

  r = await criarConta({ consultorio: 'Teste Dom B', nome: 'Bia Dom', email: `domb${t}@ervo.test`, senha: 'senhaTeste1', aceite: true, endereco: slugB });
  contas.push(r.dados.conta.id);
  r = await criarConta({ consultorio: 'Teste Dom C', nome: 'C', email: `domc${t}@ervo.test`, senha: 'senhaTeste1', aceite: true, endereco: slugA });
  ok(r.status === 409, 'cadastro com endereço já usado é recusado');

  // sessão de A não vale no endereço de B
  r = await req(`${slugB}.localhost:3000`, 'GET', '/api/auth/eu', null, cookieA);
  ok(r.status === 401, 'sessão do consultório A é recusada no endereço do B');
  // login: no endereço de B, a equipe de A não entra
  r = await req(`${slugB}.localhost:3000`, 'POST', '/api/auth/entrar', { email: `doma${t}@ervo.test`, senha: 'senhaTeste1' });
  ok(r.status === 401 && r.dados.erro === 'E-mail ou senha incorretos.', 'equipe de A não entra pelo endereço de B (mesma mensagem genérica)');
  r = await req(`${slugA}.localhost:3000`, 'POST', '/api/auth/entrar', { email: `doma${t}@ervo.test`, senha: 'senhaTeste1' });
  ok(r.status === 200 && r.cookie && !r.dados.redirecionar, 'equipe de A entra direto pelo próprio endereço');
  r = await req(APEX, 'POST', '/api/auth/entrar', { email: `doma${t}@ervo.test`, senha: 'senhaTeste1' });
  ok(r.status === 200 && r.dados.redirecionar?.includes(`${slugA}.localhost`), 'login no principal leva ao endereço do consultório');

  // páginas públicas e cadastro no subdomínio
  r = await req(`${slugA}.localhost:3000`, 'GET', '/api/publico/consultorio');
  ok(r.status === 200 && r.dados.consultorio?.nome === 'Teste Dom A', 'identidade do consultório no endereço dele');
  r = await req(`inexistente-${t}.localhost:3000`, 'GET', '/api/publico/consultorio');
  ok(r.status === 404 && r.dados.inexistente, 'endereço sem consultório → "não encontrado"');
  r = await req(`${slugA}.localhost:3000`, 'GET', '/api/auth/config');
  ok(r.dados.cadastro_aberto === false, 'sem cadastro de consultório no endereço do consultório');
  r = await req(`${slugA}.localhost:3000`, 'POST', '/api/auth/criar-conta', { consultorio: 'X', nome: 'X', email: `x${t}@ervo.test`, senha: 'senhaTeste1', aceite: true });
  ok(r.status === 403, 'cadastro pelo endereço do consultório é recusado');

  // certificado HTTPS só para endereços que existem
  ok((await req(APEX, 'GET', `/api/tls/permitido?domain=${slugA}.localhost`)).status === 200, 'TLS: endereço existente liberado');
  ok((await req(APEX, 'GET', `/api/tls/permitido?domain=nada-${t}.localhost`)).status === 404, 'TLS: endereço inventado recusado');
  ok((await req(APEX, 'GET', '/api/tls/permitido?domain=evil.com')).status === 404, 'TLS: outro domínio recusado');

  // portal: convite no endereço do consultório; paciente de A não entra pelo endereço de B
  // (o portal é recurso de plano: as contas do teste viram cortesia, que libera tudo)
  for (const id of contas) await pool.query('UPDATE contas SET cortesia = 1 WHERE id = $1', [id]);
  const p = (await req(`${slugA}.localhost:3000`, 'POST', '/api/pacientes', { nome: 'Pac Dom', email: `pd${t}@ervo.test` }, cookieA)).dados;
  r = await req(`${slugA}.localhost:3000`, 'POST', `/api/pacientes/${p.id}/portal/convite`, {}, cookieA);
  ok(r.dados.link?.startsWith(`http://${slugA}.localhost:3000/portal.html#codigo=`), 'convite do portal no endereço do consultório');
  const codigo = r.dados.link.split('#codigo=')[1];
  await req(`${slugA}.localhost:3000`, 'POST', '/api/portal/senha', { codigo, senha: 'pacienteDom1' });
  r = await req(`${slugB}.localhost:3000`, 'POST', '/api/portal/entrar', { email: `pd${t}@ervo.test`, senha: 'pacienteDom1' });
  ok(r.status === 401, 'paciente de A não entra no portal pelo endereço de B');
  r = await req(`${slugA}.localhost:3000`, 'POST', '/api/portal/entrar', { email: `pd${t}@ervo.test`, senha: 'pacienteDom1' });
  ok(r.status === 200, 'paciente entra pelo endereço do próprio consultório');

  // trocar o endereço (só a responsável)
  r = await req(`${slugA}.localhost:3000`, 'PUT', '/api/endereco', { slug: slugB }, cookieA);
  ok(r.status === 409, 'trocar para endereço de outro consultório é recusado');
  const novo = `clinica-a2-${t}`;
  r = await req(`${slugA}.localhost:3000`, 'PUT', '/api/endereco', { slug: novo }, cookieA);
  ok(r.status === 200 && r.dados.endereco === `http://${novo}.localhost:3000`, 'responsável troca o endereço');
  r = await req(`${slugA}.localhost:3000`, 'GET', '/api/publico/consultorio');
  ok(r.status === 404, 'endereço antigo deixa de funcionar');
  r = await req(`${novo}.localhost:3000`, 'GET', '/api/publico/consultorio');
  ok(r.status === 200, 'endereço novo funciona');
} finally {
  for (const id of contas) await pool.query('DELETE FROM contas WHERE id = $1', [id]);
  await pool.query("DELETE FROM contas WHERE nome LIKE 'Teste Dom%'");
  await pool.query("DELETE FROM verificacoes_email WHERE email LIKE 'dom%@ervo.test'");
  await pool.end();
}
