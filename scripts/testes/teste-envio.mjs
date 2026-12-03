// Restrição de envio livre pelo WhatsApp (secretária x responsável)
process.loadEnvFile(new URL('../../.env', import.meta.url));
const { pool } = await import('../../src/db.js');
const BASE = 'http://127.0.0.1:3000';
const cliente = () => { let cookie = ''; return async (metodo, url, corpo) => {
  const r = await fetch(BASE + url, { method: metodo, headers: { 'Content-Type': 'application/json', Origin: BASE, ...(cookie ? { Cookie: cookie } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return { status: r.status, dados: await r.json().catch(() => null) };
}; };
const ok = (c, m) => console.log(`${c ? 'OK    ' : 'FALHOU'} ${m}`);
let conta;
try {
  const A = cliente(), S = cliente();
  // conta direto no banco (o cadastro pela tela pede o código do e-mail)
  const { hashSenha } = await import('../../src/auth.js');
  const email = `env${Date.now()}@ervo.test`;
  conta = (await pool.query(`INSERT INTO contas (nome, slug, teste_ate, plano_id) VALUES ('Teste Envio', $1, CURRENT_DATE + 14, (SELECT id FROM planos_assinatura WHERE ativo = 1 AND max_usuarios >= 2 ORDER BY ordem, id LIMIT 1)) RETURNING id`, [`envio-${Date.now().toString(36)}`])).rows[0].id;
  await pool.query(`INSERT INTO usuarios (conta_id, nome, email, senha_hash, papel) VALUES ($1, 'Resp Envio', $2, $3, 'dono')`, [conta, email, await hashSenha('senhaTeste1')]);
  await A('POST', '/api/auth/entrar', { email, senha: 'senhaTeste1' });
  // plano com 2 acessos: a secretária entra pela equipe
  const sec = (await A('POST', '/api/equipe', { nome: 'Sec Envio', email: `sec${Date.now()}@ervo.test`, papel: 'secretaria' })).dados;
  await S('POST', '/api/auth/entrar', { email: sec.email, senha: sec.senha_provisoria });
  await S('POST', '/api/auth/senha', { atual: sec.senha_provisoria, nova: 'secretaria99x' });
  const p = (await A('POST', '/api/pacientes', { nome: 'Pac Envio', telefone: '(11) 93333-2222' })).dados;
  let r = await S('POST', '/api/whatsapp/enviar', { telefone: '(21) 98888-7777', texto: 'spam' });
  ok(r.status === 403, 'secretária não envia para número livre');
  r = await S('POST', '/api/whatsapp/enviar', { paciente_id: p.id, texto: 'Olá! Sua consulta foi remarcada.' });
  ok(r.status === 201 && r.dados.tipo === 'avulsa', 'secretária envia para paciente cadastrado');
  r = await S('POST', '/api/whatsapp/enviar', { paciente_id: p.id, texto: 'x'.repeat(1001) });
  ok(r.status === 400, 'texto acima de 1.000 caracteres é recusado');
  r = await A('POST', '/api/whatsapp/enviar', { telefone: '(21) 98888-7777', texto: 'teste' });
  ok(r.status === 201 && r.dados.tipo === 'teste', 'responsável envia teste para número livre');
  r = await S('POST', '/api/whatsapp/enviar', { paciente_id: 999999, texto: 'oi' });
  ok(r.status === 404, 'paciente de outra conta/inexistente → 404');
} finally {
  if (conta) await pool.query('DELETE FROM contas WHERE id = $1', [conta]);
  await pool.end();
}
