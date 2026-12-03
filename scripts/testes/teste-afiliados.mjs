// Programa de afiliados (migração 040, src/afiliados.js): link ?ref= (cookie de 60 dias, primeiro toque, sem revelar
// quem é afiliado), indicação no cadastro (link ou cupom, sem autoindicação), comissão recorrente com janela de meses,
// estorno/contestação, liberação em 30 dias, repasse até o saldo e painel do afiliado sem dados de clientes.
// Servidor local (subdomínios ligados, sem SMTP: o código do cadastro é lido de data/emails). PORTA=3000 por padrão.
// Cria os próprios afiliados e contas e apaga tudo no fim.
import fs from 'node:fs';
import http from 'node:http';
import crypto from 'node:crypto';
process.loadEnvFile(new URL('../../.env', import.meta.url));
process.env.AFILIADOS_ROTINA = '0';
const PORTA = Number(process.env.PORTA || 3000);
const { pool } = await import('../../src/db.js');
const af = await import('../../src/afiliados.js');

let falhas = 0;
const ok = (c, m) => { console.log(`${c ? 'OK    ' : 'FALHOU'} ${m}`); if (!c) falhas++; };
const t = Date.now().toString(36);
const APEX = `localhost:${PORTA}`;
function req(metodo, caminho, { corpo, cookie, cabecalhos = {} } = {}) {
  return new Promise((resolve, reject) => {
    const dados = corpo !== undefined ? Buffer.from(JSON.stringify(corpo)) : null;
    const r = http.request({ host: '127.0.0.1', port: PORTA, agent: false, method: metodo, path: caminho, headers: {
      Host: APEX, ...(dados ? { 'Content-Type': 'application/json', 'Content-Length': dados.length } : {}),
      ...(metodo !== 'GET' ? { Origin: `http://${APEX}` } : {}), ...(cookie ? { Cookie: cookie } : {}), ...cabecalhos,
    } }, (res) => {
      let b = ''; res.on('data', (c) => { b += c; });
      res.on('end', () => { let j = {}; try { j = JSON.parse(b); } catch { /* html */ } resolve({ status: res.statusCode, dados: j, cab: res.headers }); });
    });
    r.on('error', reject); if (dados) r.write(dados); r.end();
  });
}
const pastaEmails = new URL('../../data/emails/', import.meta.url);
async function cadastrar(email, { cookie, cupom } = {}) {
  await req('POST', '/api/auth/codigo-cadastro', { corpo: { email } });
  const arq = fs.readdirSync(pastaEmails).filter((f) => f.includes(email)).sort().pop();
  const txt = arq ? fs.readFileSync(new URL(arq, pastaEmails), 'utf8') : '';
  const codigo = (txt.match(/(\d{6}) é o seu código/) || txt.match(/Código:\s*(\d{6})/) || [])[1];
  const r = await req('POST', '/api/auth/criar-conta', { cookie, corpo: { consultorio: `Afiliado teste ${email}`, nome: 'Dona', email, senha: 'senhaTeste1', aceite: true, codigo, cupom } });
  return { r, conta: (await pool.query('SELECT c.* FROM contas c JOIN usuarios u ON u.conta_id = c.id WHERE u.email = $1', [email])).rows[0] };
}
const email = (n) => `afi-${n}-${t}@ervo.test`;
const afiliadosCriados = [];
async function novoAfiliado(codigo, extra = {}) {
  const a = (await pool.query(`INSERT INTO afiliados (nome, email, codigo, pct, meses, pix) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [extra.nome || `Afiliado ${codigo}`, extra.email ?? null, codigo, extra.pct ?? 20, extra.meses ?? null, extra.pix ?? null])).rows[0];
  afiliadosCriados.push(a.id);
  return a;
}
const pagar = async (contaId, valor, data, extra = {}) => (await pool.query(
  `INSERT INTO assinatura_pagamentos (conta_id, data, valor, dias, forma, observacoes) VALUES ($1, $2, $3, $4, 'pix', 'teste afiliado') RETURNING id`,
  [contaId, data, valor, extra.dias ?? 30])).rows[0].id;
const comissao = async (pagId) => (await pool.query('SELECT * FROM afiliado_comissoes WHERE pagamento_id = $1', [pagId])).rows[0];
const isoDias = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('sv-SE'); };

// chamada direta à API do painel admin (sem login de admin: req/res falsos)
async function admin(metodo, partes, corpo) {
  let saida;
  const res = {};
  await af.apiAfiliadosAdmin({ method: metodo, headers: {} }, res, partes, {
    admin: { id: null, nome: 'teste' }, enviar: (_r, status, d) => { saida = { status, dados: d }; },
    lerJson: async () => corpo || {}, registrar: async () => {},
  });
  return saida;
}

const cod = `ana-${t}`;
try {
  const A = await novoAfiliado(cod, { email: email('dona-afiliada'), pct: 20, pix: '12345678900' });
  await pool.query(`INSERT INTO cupons (codigo, tipo, valor, regras, afiliado_id) VALUES ($1, 'percentual', 10, '{"primeira_compra":true}', $2)`, [`ANA${t}`.toUpperCase(), A.id]);

  // ---------- link ----------
  let r = await req('GET', `/?ref=${cod}&utm=x`);
  const cookie = String(r.cab['set-cookie']?.[0] || '');
  ok(r.status === 302 && r.cab.location === '/?utm=x', `link: 302 para a mesma página sem o ref (${r.status} ${r.cab.location})`);
  ok(/^ervo_ref=/.test(cookie) && /HttpOnly/i.test(cookie) && /SameSite=Lax/i.test(cookie) && /Max-Age=5184000/.test(cookie), 'cookie ervo_ref: HttpOnly, Lax, 60 dias');
  ok(/no-store/.test(r.cab['cache-control'] || ''), 'resposta do link não fica em cache');
  r = await req('GET', '/?ref=nao-existe-xyz');
  ok(r.status === 302 && r.cab.location === '/' && !r.cab['set-cookie'], 'código que não existe: mesma resposta, sem cookie (não revela afiliados)');
  r = await req('GET', '/?ref=<script>');
  ok(r.status === 302 && !r.cab['set-cookie'], 'código inválido não grava cookie');
  const outro = await novoAfiliado(`bia-${t}`);
  r = await req('GET', `/?ref=bia-${t}`, { cookie: cookie.split(';')[0] });
  ok(r.status === 302 && !r.cab['set-cookie'], 'primeiro toque: com cookie de outro afiliado, não troca');
  r = await req('GET', `//evil.com/?ref=${cod}`);
  ok(r.status !== 302 || !String(r.cab.location || '').startsWith('//'), 'não vira redirecionamento aberto');
  ok((await pool.query('SELECT cliques FROM afiliados WHERE id = $1', [A.id])).rows[0].cliques === 1, 'clique contado uma vez');

  // ---------- cadastro ----------
  const c1 = await cadastrar(email('link'), { cookie: cookie.split(';')[0] });
  ok(c1.r.status === 201 && c1.conta?.afiliado_id === A.id && c1.conta.afiliado_origem === 'link', `cadastro com o cookie: indicação do afiliado (link) (${c1.r.status})`);
  const c2 = await cadastrar(email('cupom'), { cupom: `ANA${t}`.toUpperCase() });
  ok(c2.conta?.afiliado_id === A.id && c2.conta.afiliado_origem === 'cupom', 'cadastro com o cupom do afiliado: indicação (cupom)');
  const c3 = await cadastrar(email('dona-afiliada'), { cookie: cookie.split(';')[0] });
  ok(c3.conta && !c3.conta.afiliado_id, 'autoindicação (e-mail do afiliado) não conta');
  const c4 = await cadastrar(email('sem'));
  ok(c4.conta && !c4.conta.afiliado_id, 'cadastro sem link nem cupom: sem afiliado');
  // cupom de afiliado de qualquer tipo (dias grátis também) indica o afiliado
  const dias = (await pool.query(`INSERT INTO cupons (codigo, tipo, valor, regras, afiliado_id) VALUES ($1, 'dias', 30, '{"primeira_compra":true}', $2) RETURNING *`, [`DIAS${t}`.toUpperCase(), A.id])).rows[0];
  const viaDias = await af.afiliadoDoCadastro({ headers: {} }, dias, email('dias'));
  ok(viaDias?.id === A.id && viaDias.origem === 'cupom', 'cupom de DIAS GRÁTIS do afiliado também vira indicação (cupom)');

  // ---------- comissões ----------
  const hoje = isoDias(0);
  const p1 = await pagar(c1.conta.id, 89.9, hoje);
  await af.atualizarComissoes();
  let k = await comissao(p1);
  ok(k && k.valor === 17.98 && k.base === 89.9, `comissão de 20% sobre 89,90 = 17,98 (${k?.valor})`);
  ok(String(k?.libera_em).slice(0, 10) === isoDias(30), `liberada 30 dias depois do pagamento (${String(k?.libera_em).slice(0, 10)})`);
  await af.atualizarComissoes();
  ok((await pool.query('SELECT count(*)::int n FROM afiliado_comissoes WHERE pagamento_id = $1', [p1])).rows[0].n === 1, 'rodar de novo não duplica');
  await pool.query('UPDATE assinatura_pagamentos SET valor_estornado = 44.95 WHERE id = $1', [p1]);
  await af.atualizarComissoes();
  ok((await comissao(p1)).valor === 8.99, 'estorno de metade: comissão cai para 8,99');
  await pool.query('UPDATE assinatura_pagamentos SET valor_estornado = 0, dias_estornados = dias WHERE id = $1', [p1]);
  await af.atualizarComissoes();
  ok((await comissao(p1)).valor === 0, 'contestação aberta (todos os dias estornados): comissão zera');
  await pool.query('UPDATE assinatura_pagamentos SET dias_estornados = 0 WHERE id = $1', [p1]);
  await af.atualizarComissoes();
  ok((await comissao(p1)).valor === 17.98, 'contestação ganha: comissão volta');
  const p3 = await pagar(c3.conta.id, 50, hoje);
  await af.atualizarComissoes();
  ok(!(await comissao(p3)), 'pagamento de conta sem afiliado não gera comissão');

  // janela de meses: afiliado com 1 mês
  const B = await novoAfiliado(`cris-${t}`, { meses: 1, pct: 10 });
  await pool.query(`UPDATE contas SET afiliado_id = $1, afiliado_origem = 'admin', afiliado_em = LOCALTIMESTAMP(0) - interval '90 days' WHERE id = $2`, [B.id, c4.conta.id]);
  const q1 = await pagar(c4.conta.id, 100, isoDias(-80));
  const q2 = await pagar(c4.conta.id, 100, isoDias(-20));
  await af.atualizarComissoes();
  ok(!!(await comissao(q1)) && !(await comissao(q2)), 'comissão só dentro dos meses do afiliado (1º mês sim, 3º não)');

  // afiliado inativo: não nasce comissão nova
  await pool.query('UPDATE afiliados SET ativo = 0 WHERE id = $1', [A.id]);
  const p4 = await pagar(c2.conta.id, 49.9, hoje);
  await af.atualizarComissoes();
  ok(!(await comissao(p4)), 'afiliado inativo: pagamento novo não gera comissão');
  await pool.query('UPDATE afiliados SET ativo = 1 WHERE id = $1', [A.id]);
  await af.atualizarComissoes();
  ok(!!(await comissao(p4)), 'reativado: a comissão do pagamento aparece');

  // pagamento apagado: comissão some
  await pool.query('DELETE FROM assinatura_pagamentos WHERE id = $1', [p4]);
  ok(!(await comissao(p4)), 'pagamento apagado: comissão some junto');

  // ---------- painel admin: saldo e repasse ----------
  let d = await admin('GET', { id: String(A.id) });
  ok(d.status === 200 && d.dados.a_liberar === 17.98 && d.dados.saldo === 0, `comissão do mês ainda a liberar (a liberar ${d.dados.a_liberar}, saldo ${d.dados.saldo})`);
  ok(!('token_hash' in d.dados) && d.dados.pix === '12345678900', 'detalhe do admin não expõe o token (o Pix vem inteiro: é para fazer o repasse)');
  await pool.query(`UPDATE afiliado_comissoes SET libera_em = CURRENT_DATE - 1 WHERE pagamento_id = $1`, [p1]);
  r = await admin('POST', { id: String(A.id), sub: 'repasses' }, { valor: '50', data: hoje });
  ok(r.status === 400, 'repasse acima do saldo é recusado');
  r = await admin('POST', { id: String(A.id), sub: 'repasses' }, { valor: '17,98', data: hoje });
  ok(r.status === 201, 'repasse do saldo liberado');
  d = await admin('GET', { id: String(A.id) });
  ok(d.dados.saldo === 0 && d.dados.repassado === 17.98, 'saldo zera e o repassado soma');
  r = await admin('DELETE', { id: String(A.id) });
  ok(r.status === 409, 'afiliado com histórico não pode ser excluído (só desativado)');
  r = await admin('POST', {}, { nome: 'X', codigo: 'A B', pct: 20 });
  ok(r.status === 400, 'código de link inválido é recusado');
  r = await admin('POST', {}, { nome: 'Dup', codigo: cod, pct: 20 });
  ok(r.status === 409, 'código de link repetido é recusado');

  // ---------- painel do afiliado ----------
  const lista = (await admin('GET', {})).dados;
  ok(lista.find((x) => x.id === A.id)?.pix === '123••••••00', `lista mascara o Pix (${lista.find((x) => x.id === A.id)?.pix})`);
  const g = await admin('POST', { id: String(A.id), sub: 'painel' });
  const token = String(g.dados.url).split('#')[1];
  r = await req('GET', '/api/afiliado', { cabecalhos: { 'X-Afiliado': token } });
  ok(r.status === 200 && r.dados.nome === A.nome && r.dados.clientes.length === 2, `painel do afiliado abre com o link (${r.status}, ${r.dados.clientes?.length} clientes)`);
  const texto = JSON.stringify(r.dados);
  ok(!texto.includes(email('link')) && !texto.includes('Afiliado teste') && !texto.includes(String(c1.conta.id)), 'painel do afiliado não mostra nome, e-mail nem id dos clientes');
  r = await req('GET', '/api/afiliado', { cabecalhos: { 'X-Afiliado': crypto.randomBytes(32).toString('base64url') } });
  ok(r.status === 404, 'token errado: 404');
  await admin('POST', { id: String(A.id), sub: 'painel' });
  r = await req('GET', '/api/afiliado', { cabecalhos: { 'X-Afiliado': token } });
  ok(r.status === 404, 'link novo gerado: o anterior para de valer');
  void outro;
} catch (e) {
  falhas++;
  console.error('ERRO', e);
} finally {
  await pool.query('DELETE FROM contas WHERE id IN (SELECT conta_id FROM usuarios WHERE email LIKE $1)', [`afi-%-${t}@ervo.test`]);
  await pool.query('DELETE FROM verificacoes_email WHERE email LIKE $1', [`afi-%-${t}@ervo.test`]);
  await pool.query('DELETE FROM cupons WHERE afiliado_id = ANY($1::int[])', [afiliadosCriados]);
  await pool.query('DELETE FROM afiliados WHERE id = ANY($1::int[])', [afiliadosCriados]);
  for (const f of fs.readdirSync(pastaEmails).filter((x) => x.includes(`-${t}@ervo.test`))) fs.rmSync(new URL(f, pastaEmails));
  await pool.end();
}
console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
process.exit(falhas ? 1 : 0);
