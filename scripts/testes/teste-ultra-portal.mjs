// Portal do paciente só no plano Ultra
import http from 'node:http';
process.loadEnvFile(new URL('../../.env', import.meta.url));
const { pool } = await import('../../src/db.js');
const ok = (c, m) => console.log(`${c ? 'OK    ' : 'FALHOU'} ${m}`);
function req(host, metodo, caminho, corpo, cookie) {
  return new Promise((resolve, reject) => {
    const dados = corpo ? JSON.stringify(corpo) : null;
    const r = http.request({ host: '127.0.0.1', port: 3000, method: metodo, path: caminho, headers: {
      Host: host, 'User-Agent': 'teste-ultra', ...(dados ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(dados) } : {}),
      ...(metodo !== 'GET' ? { Origin: `http://${host}` } : {}), ...(cookie ? { Cookie: cookie } : {}),
    } }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => { let j = null; try { j = JSON.parse(b); } catch { /* */ } resolve({ status: res.statusCode, dados: j, headers: res.headers, cookie: res.headers['set-cookie']?.[0]?.split(';')[0] }); }); });
    r.on('error', reject); if (dados) r.write(dados); r.end();
  });
}
const t = Date.now().toString(36), slug = `ultra-${t}`, H = `${slug}.localhost:3000`;
try {
  let r = await req('localhost:3000', 'POST', '/api/auth/criar-conta', { consultorio: 'Teste Ultra', nome: 'U', email: `ultra${t}@ervo.test`, senha: 'senhaTeste1', aceite: true, endereco: slug });
  const cont = new URL(r.dados.redirecionar);
  const cN = (await req(H, 'GET', cont.pathname + cont.search)).cookie;
  const conta = (await pool.query('SELECT c.id, c.plano_id, pl.nome, pl.recursos FROM contas c LEFT JOIN planos_assinatura pl ON pl.id = c.plano_id WHERE c.slug = $1', [slug])).rows[0];
  const ultra = (await pool.query("SELECT id FROM planos_assinatura WHERE recursos::jsonb ->> 'portal' = 'true' LIMIT 1")).rows[0];
  // garante começar SEM o plano Ultra
  const semUltra = (await pool.query("SELECT id FROM planos_assinatura WHERE COALESCE(recursos::jsonb ->> 'portal', 'false') <> 'true' ORDER BY ordem, id LIMIT 1")).rows[0];
  await pool.query('UPDATE contas SET plano_id = $1, cortesia = 0 WHERE id = $2', [semUltra?.id ?? null, conta.id]);
  const p = (await req(H, 'POST', '/api/pacientes', { nome: 'Paciente Ultra', email: `pu${t}@ervo.test` }, cN)).dados;

  r = await req(H, 'GET', `/api/pacientes/${p.id}/portal`, null, cN);
  ok(r.status === 200 && r.dados.recurso === false, 'sem Ultra: a tela sabe que o recurso não está no plano');
  r = await req(H, 'POST', `/api/pacientes/${p.id}/portal/convite`, {}, cN);
  ok(r.status === 402 && r.dados.recurso === 'portal' && /Ultra/.test(r.dados.erro), 'sem Ultra: convite recusado (402)');

  await pool.query('UPDATE contas SET plano_id = $1 WHERE id = $2', [ultra.id, conta.id]);
  r = await req(H, 'POST', `/api/pacientes/${p.id}/portal/convite`, {}, cN);
  ok(r.status === 200 && r.dados.link, 'com Ultra: convite funciona');
  const codigo = r.dados.link.split('#codigo=')[1];
  r = await req(H, 'POST', '/api/portal/senha', { codigo, senha: 'pacUltra1' });
  const cP = r.cookie;
  ok(r.status === 200 && cP, 'com Ultra: paciente cria a senha e entra');
  ok((await req(H, 'GET', '/api/portal/eu', null, cP)).status === 200, 'com Ultra: paciente vê o portal');

  // volta para um plano sem o portal
  await pool.query('UPDATE contas SET plano_id = $1 WHERE id = $2', [semUltra?.id ?? null, conta.id]);
  ok((await req(H, 'GET', '/api/portal/eu', null, cP)).status === 401, 'saiu do Ultra: paciente já logado perde o acesso');
  r = await req(H, 'POST', '/api/portal/entrar', { email: `pu${t}@ervo.test`, senha: 'pacUltra1' });
  ok(r.status === 401 && /desativado/.test(r.dados.erro), 'saiu do Ultra: login do paciente recusado (mensagem de acesso desativado)');
  r = await req(H, 'PUT', `/api/pacientes/${p.id}/portal`, { ativo: false }, cN);
  ok(r.status === 200, 'sem Ultra: ainda dá para desativar um acesso antigo');
  r = await req(H, 'PUT', `/api/pacientes/${p.id}/portal`, { ativo: true }, cN);
  ok(r.status === 402, 'sem Ultra: reativar é recusado');
  await pool.query('UPDATE contas SET cortesia = 1 WHERE id = $1', [conta.id]);
  r = await req(H, 'PUT', `/api/pacientes/${p.id}/portal`, { ativo: true }, cN);
  ok(r.status === 200, 'cortesia libera o portal');
} finally {
  await pool.query("DELETE FROM contas WHERE nome = 'Teste Ultra'");
  await pool.end();
}
