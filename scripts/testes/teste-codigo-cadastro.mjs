// Confirmação do e-mail no cadastro (código de 6 dígitos): pedir, reenviar cedo demais, conferir errado/certo,
// criar a conta só com o código, código de uso único, limite de 5 erros, e-mail já cadastrado.
// Servidor local em 127.0.0.1:3000 SEM SMTP (os e-mails ficam em data/emails, de onde o teste lê o código).
// Apaga as contas e os códigos criados no fim.
import fs from 'node:fs';
import http from 'node:http';
process.loadEnvFile(new URL('../../.env', import.meta.url));
const { pool } = await import('../../src/db.js');

let falhas = 0;
const ok = (c, m) => { console.log(`${c ? 'OK    ' : 'FALHOU'} ${m}`); if (!c) falhas++; };
const HOST = 'localhost:3000';
const pastaEmails = new URL('../../data/emails/', import.meta.url);

function post(caminho, corpo, ip) {
  return new Promise((resolve, reject) => {
    const dados = Buffer.from(JSON.stringify(corpo));
    const r = http.request({ host: '127.0.0.1', port: 3000, agent: false, method: 'POST', path: caminho, headers: {
      Host: HOST, Origin: `http://${HOST}`, 'Content-Type': 'application/json', 'Content-Length': dados.length,
      ...(ip ? { 'X-Forwarded-For': ip } : {}),
    } }, (res) => {
      const partes = []; res.on('data', (c) => partes.push(c));
      res.on('end', () => { let j = null; try { j = JSON.parse(Buffer.concat(partes).toString()); } catch { /* vazio */ } resolve({ status: res.statusCode, dados: j || {} }); });
    });
    r.on('error', reject); r.write(dados); r.end();
  });
}
// último e-mail gravado para o endereço → os 6 dígitos (no texto "Código: 123456" ou no assunto)
function codigoDoEmail(email) {
  const arqs = fs.readdirSync(pastaEmails).filter((f) => f.endsWith(`${email}.html`) || f.includes(email)).sort();
  const txt = fs.readFileSync(new URL(arqs[arqs.length - 1], pastaEmails), 'utf8');
  return (txt.match(/(\d{6}) é o seu código/) || txt.match(/Código:\s*(\d{6})/) || [])[1]
    || [...txt.matchAll(/>\s*(\d)\s*</g)].map((m) => m[1]).join('').slice(0, 6);
}

const t = Date.now().toString(36);
const email = `codigo-${t}@ervo.test`;
const cadastro = (extra = {}) => ({ consultorio: `Consultório Código ${t}`, nome: 'Nutri Código', email, senha: 'senhaTeste123', aceite: true, ...extra });
try {
  let r = await post('/api/auth/codigo-cadastro', { email: 'nao-e-email' });
  ok(r.status === 400, 'e-mail inválido recusado');

  r = await post('/api/auth/codigo-cadastro', { email });
  ok(r.status === 200 && r.dados.minutos === 15 && r.dados.reenviar_em === 60, 'código pedido (vale 15 min, reenvio em 60 s)');
  const codigo = codigoDoEmail(email);
  ok(/^\d{6}$/.test(codigo), 'o e-mail traz um código de 6 dígitos');
  const linha = (await pool.query('SELECT codigo_hash FROM verificacoes_email WHERE email = $1 ORDER BY id DESC LIMIT 1', [email])).rows[0];
  ok(linha && linha.codigo_hash.length === 64 && !linha.codigo_hash.includes(codigo), 'no banco fica só o hash, não o código');

  r = await post('/api/auth/codigo-cadastro', { email });
  ok(r.status === 429 && r.dados.aguardar > 0, `reenviar antes de 60 s: espera (${r.dados.aguardar} s)`);

  r = await post('/api/auth/criar-conta', cadastro());
  ok(r.status === 400 && r.dados.precisa_codigo, 'sem código a conta não é criada');
  const errado = codigo === '000000' ? '111111' : '000000';
  r = await post('/api/auth/conferir-codigo', { email, codigo: errado });
  ok(r.status === 400 && /incorreto/.test(r.dados.erro) && !r.dados.vencido, `código errado: recusado (${r.dados.erro})`);
  r = await post('/api/auth/conferir-codigo', { email: `ninguem-${t}@ervo.test`, codigo: '123456' });
  ok(r.status === 400 && r.dados.erro === 'Código incorreto ou vencido. Confira ou peça um código novo.' && !r.dados.vencido, 'e-mail sem código pendente: mesma resposta de código errado (não revela nada)');
  r = await post('/api/auth/conferir-codigo', { email, codigo });
  ok(r.status === 200 && r.dados.ok, 'código certo confere (sem gastar)');
  r = await post('/api/auth/conferir-codigo', { email, codigo });
  ok(r.status === 200, 'conferir de novo ainda vale (só a criação da conta gasta o código)');

  r = await post('/api/auth/criar-conta', cadastro({ codigo }));
  ok(r.status === 201, `conta criada com o código (${r.status} ${r.dados.erro || ''})`);
  r = await post('/api/auth/conferir-codigo', { email, codigo });
  ok(r.status === 400, 'depois de criar a conta o código não vale mais');
  // e-mail que já tem conta: mesma resposta 200 (não revela quem é cliente); o e-mail diz "você já tem acesso", sem código
  const emailExistente = `codigo-existente-${t}@ervo.test`;
  const contaEx = (await pool.query(`INSERT INTO contas (nome, teste_ate) VALUES ('Conta Existente', CURRENT_DATE + 3) RETURNING id`)).rows[0].id;
  await pool.query(`INSERT INTO usuarios (conta_id, nome, email, senha_hash, papel) VALUES ($1, 'Fulana Existente', $2, 'x', 'dono')`, [contaEx, emailExistente]);
  r = await post('/api/auth/codigo-cadastro', { email: emailExistente }, '10.8.8.8');
  ok(r.status === 200 && r.dados.minutos === 15, `e-mail já cadastrado: mesma resposta de um e-mail novo (${r.status})`);
  const arqs = fs.readdirSync(pastaEmails).filter((f) => f.includes(emailExistente)).sort();
  const txt = arqs.length ? fs.readFileSync(new URL(arqs[arqs.length - 1], pastaEmails), 'utf8') : '';
  ok(/já tem uma conta/.test(txt) && /Entrar no Ervo/.test(txt) && !/é o seu código/.test(txt), 'quem já tem conta recebe "você já tem acesso" (com Entrar), sem código');
  r = await post('/api/auth/codigo-cadastro', { email: emailExistente }, '10.8.8.8');
  ok(r.status === 429 && r.dados.aguardar > 0, 'e-mail já cadastrado: a mesma espera de reenvio de um e-mail novo');
  await pool.query('DELETE FROM contas WHERE id = $1', [contaEx]);

  // 5 erros: o código deixa de valer (outro e-mail, outro IP para não esbarrar nos limites)
  const email2 = `codigo2-${t}@ervo.test`;
  r = await post('/api/auth/codigo-cadastro', { email: email2 }, '10.9.9.9');
  const codigo2 = codigoDoEmail(email2);
  let ultimo;
  for (let i = 0; i < 5; i++) ultimo = await post('/api/auth/conferir-codigo', { email: email2, codigo: codigo2 === '999999' ? '888888' : '999999' }, '10.9.9.9');
  ok(ultimo.dados.vencido === true, 'no 5º erro o código vence');
  r = await post('/api/auth/conferir-codigo', { email: email2, codigo: codigo2 }, '10.9.9.9');
  ok(r.status === 400, 'mesmo o código certo não vale mais depois de 5 erros');
} finally {
  await pool.query(`DELETE FROM contas WHERE id IN (SELECT conta_id FROM usuarios WHERE email LIKE 'codigo%@ervo.test')`);
  await pool.query(`DELETE FROM verificacoes_email WHERE email LIKE 'codigo%@ervo.test'`);
  await pool.end();
}
console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
process.exit(falhas ? 1 : 0);
