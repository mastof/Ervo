// Regras dos cupons (migração 029, src/assinatura.js): cupom de DIAS não soma com o teste padrão nem reabre teste
// vencido e vale só antes da 1ª compra; regras de uso escolhidas no painel: só no cadastro, só alguns planos,
// a partir de uma data, só na primeira compra. Cria cupons e contas direto no banco e apaga no fim.
// Servidor local em 127.0.0.1:3000 (subdomínios ligados), sem SMTP (o código do cadastro é lido de data/emails).
import fs from 'node:fs';
import http from 'node:http';
process.loadEnvFile(new URL('../../.env', import.meta.url));
const { pool } = await import('../../src/db.js');
const { hashSenha } = await import('../../src/auth.js');

let falhas = 0;
const ok = (c, m) => { console.log(`${c ? 'OK    ' : 'FALHOU'} ${m}`); if (!c) falhas++; };
const t = Date.now().toString(36).toUpperCase();
const APEX = 'localhost:3000';
function req(host, metodo, caminho, corpo, cookie) {
  return new Promise((resolve, reject) => {
    const dados = corpo !== undefined ? Buffer.from(JSON.stringify(corpo)) : null;
    const r = http.request({ host: '127.0.0.1', port: 3000, agent: false, method: metodo, path: caminho, headers: {
      Host: host, ...(dados ? { 'Content-Type': 'application/json', 'Content-Length': dados.length } : {}),
      ...(metodo !== 'GET' ? { Origin: `http://${host}` } : {}), ...(cookie ? { Cookie: cookie } : {}),
    } }, (res) => {
      let b = ''; res.on('data', (c) => { b += c; });
      res.on('end', () => { let j = {}; try { j = JSON.parse(b); } catch { /* vazio */ } resolve({ status: res.statusCode, dados: j, cookie: res.headers['set-cookie']?.[0]?.split(';')[0] }); });
    });
    r.on('error', reject); if (dados) r.write(dados); r.end();
  });
}
const pastaEmails = new URL('../../data/emails/', import.meta.url);
async function criarConta(email, cupom) {
  await req(APEX, 'POST', '/api/auth/codigo-cadastro', { email });
  const arq = fs.readdirSync(pastaEmails).filter((f) => f.includes(email)).sort().pop();
  const txt = arq ? fs.readFileSync(new URL(arq, pastaEmails), 'utf8') : '';
  const codigo = (txt.match(/(\d{6}) é o seu código/) || txt.match(/Código:\s*(\d{6})/) || [])[1];
  return req(APEX, 'POST', '/api/auth/criar-conta', { consultorio: `Teste Cupom ${email}`, nome: 'Dona', email, senha: 'senhaTeste1', aceite: true, codigo, cupom });
}
const diasAte = (iso) => Math.round((Date.parse(`${iso}T12:00:00Z`) - Date.parse(`${new Date().toISOString().slice(0, 10)}T12:00:00Z`)) / 86400000);
const contaDoEmail = async (email) => (await pool.query('SELECT c.* FROM contas c JOIN usuarios u ON u.conta_id = c.id WHERE u.email = $1', [email])).rows[0];
const cupons = [];
async function cupom(codigo, tipo, valor, regras = {}) {
  const id = (await pool.query(`INSERT INTO cupons (codigo, tipo, valor, regras) VALUES ($1, $2, $3, $4) RETURNING id`, [codigo, tipo, valor, JSON.stringify(regras)])).rows[0].id;
  cupons.push(id);
  return codigo;
}
const e = (n) => `cupom-${n}-${t.toLowerCase()}@ervo.test`;
try {
  const D30 = await cupom(`D30${t}`, 'dias', 30);
  const D7 = await cupom(`D7${t}`, 'dias', 7);
  const SOCAD = await cupom(`CAD${t}`, 'percentual', 10, { so_cadastro: true });
  const FUT = await cupom(`FUT${t}`, 'percentual', 10, { inicio: '2099-01-01' });
  const planoId = (await pool.query('SELECT id FROM planos_assinatura WHERE ativo = 1 ORDER BY ordem LIMIT 1')).rows[0]?.id;
  const outroPlano = (await pool.query('SELECT id FROM planos_assinatura WHERE ativo = 1 AND id <> $1 ORDER BY ordem LIMIT 1', [planoId])).rows[0]?.id;
  const PLANO = await cupom(`PL${t}`, 'percentual', 10, { planos: [planoId] });
  const PRIM = await cupom(`PRI${t}`, 'percentual', 10, { primeira_compra: true });

  // dias: não soma com os 14 dias do teste
  let r = await criarConta(e('d30'), D30);
  const c30 = await contaDoEmail(e('d30'));
  ok(r.status === 201 && diasAte(c30.teste_ate) === 30, `cupom de 30 dias no cadastro: teste de 30 dias, não 44 (${c30 && diasAte(c30.teste_ate)})`);
  r = await criarConta(e('d7'), D7);
  const c7 = await contaDoEmail(e('d7'));
  ok(r.status === 201 && diasAte(c7.teste_ate) === 14, `cupom de 7 dias não encurta nem soma: continua o teste padrão (${c7 && diasAte(c7.teste_ate)})`);

  // so_cadastro: no cadastro vale; dentro da conta não
  r = await req(APEX, 'GET', `/api/auth/cupom/${SOCAD}`);
  ok(r.status === 200, 'cupom "só no cadastro" vale na tela de cadastro');
  const dono = (await req(APEX, 'POST', '/api/auth/entrar', { email: e('d7'), senha: 'senhaTeste1' }));
  const host = new URL(dono.dados.redirecionar || 'http://x').host;
  const passe = await req(host, 'GET', new URL(dono.dados.redirecionar).pathname + new URL(dono.dados.redirecionar).search);
  const C = passe.cookie;
  r = await req(host, 'POST', '/api/assinatura/plano', { plano_id: planoId, cupom: SOCAD }, C);
  ok(r.status === 400 && /cria[çc][ãa]o da conta/.test(r.dados.erro || ''), `cupom "só no cadastro" recusado dentro da conta (${r.dados.erro})`);
  r = await req(host, 'POST', '/api/assinatura/plano', { plano_id: planoId, cupom: FUT }, C);
  ok(r.status === 400 && /ainda n[ãa]o est[áa] valendo/.test(r.dados.erro || ''), 'cupom com data de início no futuro é recusado');
  if (outroPlano) {
    r = await req(host, 'POST', '/api/assinatura/plano', { plano_id: outroPlano, cupom: PLANO }, C);
    ok(r.status === 400 && /plano escolhido/.test(r.dados.erro || ''), 'cupom de um plano só é recusado em outro plano');
  } else console.log('(pulado: só um plano à venda)');
  r = await req(host, 'POST', '/api/assinatura/plano', { plano_id: planoId, cupom: PLANO }, C);
  ok(r.status === 200, `cupom do plano certo é aceito (${r.status} ${r.dados.erro || ''})`);

  // depois da primeira compra: cupom de dias e cupom "primeira compra" não valem mais
  await pool.query(`INSERT INTO assinatura_pagamentos (conta_id, data, valor, dias) VALUES ($1, CURRENT_DATE, 1, 30)`, [c7.id]).catch(async () => {
    await pool.query(`INSERT INTO assinatura_pagamentos (conta_id, valor, dias) VALUES ($1, 1, 30)`, [c7.id]);
  });
  const antes = (await contaDoEmail(e('d7'))).teste_ate;
  r = await req(host, 'POST', '/api/assinatura/plano', { plano_id: planoId, cupom: D30 }, C);
  ok(r.status !== 200 && /antes da primeira assinatura/.test(r.dados.erro || ''), `cupom de dias recusado depois da 1ª compra (${r.status} ${r.dados.erro || ''})`);
  ok(String((await contaDoEmail(e('d7'))).teste_ate) === String(antes), 'e o teste não muda');
  r = await req(host, 'POST', '/api/assinatura/plano', { plano_id: planoId, cupom: PRIM }, C);
  ok(r.status !== 200 && /primeira assinatura/.test(r.dados.erro || ''), 'cupom "só primeira compra" recusado depois de pagar');

  // conta vencida que nunca pagou: cupom de dias não reabre o teste (conta da criação da conta)
  r = await criarConta(e('venc'));
  const cv = await contaDoEmail(e('venc'));
  await pool.query(`UPDATE contas SET criado_em = LOCALTIMESTAMP(0) - interval '60 days', teste_ate = CURRENT_DATE - 46 WHERE id = $1`, [cv.id]);
  const D40 = await cupom(`D40${t}`, 'dias', 40);
  const { aplicarCupom, buscarCupom } = await import('../../src/assinatura.js');
  const { comConta } = await import('../../src/db.js');
  await comConta(cv.id, async () => { const b = await buscarCupom(D40, cv.id); if (b.cupom) await aplicarCupom(b.cupom, cv.id); });
  ok(diasAte((await contaDoEmail(e('venc'))).teste_ate) < 0, 'conta vencida há tempo: cupom de 40 dias não reabre o teste (40 dias contados da criação, há 60)');

  // conta vencida há pouco (criada há 20 dias, teste acabou há 6): 30 dias "da criação" ainda estariam no futuro,
  // mas cupom de dias não reabre teste vencido
  await criarConta(e('venc2'));
  const cv2 = await contaDoEmail(e('venc2'));
  await pool.query(`UPDATE contas SET criado_em = LOCALTIMESTAMP(0) - interval '20 days', teste_ate = CURRENT_DATE - 6 WHERE id = $1`, [cv2.id]);
  const D30b = await cupom(`DB30${t}`, 'dias', 30);
  let b2;
  await comConta(cv2.id, async () => { b2 = await buscarCupom(D30b, cv2.id); });
  ok(!!b2.erro && diasAte((await contaDoEmail(e('venc2'))).teste_ate) === -6, `conta vencida há 6 dias: cupom de 30 dias recusado, teste continua vencido (${b2.erro})`);
  // em teste, cupom que não aumenta o teste (7 dias da criação, teste já vai até o dia 14) é recusado sem gastar o uso
  await criarConta(e('curto'));
  const cc = await contaDoEmail(e('curto'));
  const D5 = await cupom(`D5${t}`, 'dias', 5);
  let b3;
  await comConta(cc.id, async () => { b3 = await buscarCupom(D5, cc.id); });
  ok(!!b3.erro, `em teste: cupom de 5 dias, que não aumenta o teste de 14, é recusado (${b3.erro})`);
} finally {
  await pool.query(`DELETE FROM contas WHERE id IN (SELECT conta_id FROM usuarios WHERE email LIKE $1)`, [`cupom-%-${t.toLowerCase()}@ervo.test`]);
  await pool.query(`DELETE FROM verificacoes_email WHERE email LIKE $1`, [`cupom-%-${t.toLowerCase()}@ervo.test`]);
  for (const id of cupons) await pool.query('DELETE FROM cupons WHERE id = $1', [id]);
  await pool.end();
}
console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
process.exit(falhas ? 1 : 0);
