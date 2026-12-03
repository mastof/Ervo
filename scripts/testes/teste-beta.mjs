// Fase BETA (src/plataforma.js, migração 035): enquanto ligada, conta que nunca pagou fica em teste SEM prazo (não
// vence); desde 16/10/2026 (decisão do usuário) quem quiser já pode pagar, mas vaga de nutricionista não é cobrada.
// Quem já pagou segue as regras de sempre. Encerrar pelo painel admin dá 14 dias
// a partir de hoje a toda conta que nunca pagou (sem encurtar quem já tinha mais). Ligar de novo não mexe em datas.
// Servidor local em 127.0.0.1:3000 (subdomínios ligados). Cria contas e admin próprios e, no fim, devolve o BETA e os
// prazos das outras contas do banco local como estavam.
import http from 'node:http';
import crypto from 'node:crypto';
process.loadEnvFile(new URL('../../.env', import.meta.url));
const { pool } = await import('../../src/db.js');
const { hashSenha } = await import('../../src/auth.js');

let falhas = 0;
const ok = (c, m) => { console.log(`${c ? 'OK    ' : 'FALHOU'} ${m}`); if (!c) falhas++; };
const PORTA = 3000;
const CAMINHO = String(process.env.ADMIN_CAMINHO || '').replace(/\/+$/, '');

function req(host, metodo, caminho, { corpo, cookie, cabecalhos = {} } = {}) {
  return new Promise((resolve) => {
    const dados = corpo !== undefined ? Buffer.from(JSON.stringify(corpo)) : null;
    const r = http.request({ host: '127.0.0.1', port: PORTA, agent: false, method: metodo, path: caminho, headers: {
      Host: host, ...(dados ? { 'Content-Type': 'application/json', 'Content-Length': dados.length } : {}),
      ...(metodo !== 'GET' ? { Origin: `http://${host}` } : {}), ...(cookie ? { Cookie: cookie } : {}), ...cabecalhos,
    } }, (res) => {
      const partes = []; res.on('data', (c) => partes.push(c));
      res.on('end', () => { const t = Buffer.concat(partes).toString('utf8'); let j = null; try { j = JSON.parse(t); } catch { /* texto */ } resolve({ status: res.statusCode, dados: j, cookie: res.headers['set-cookie']?.[0]?.split(';')[0] }); });
    });
    r.on('error', (e) => resolve({ status: 0, erro: e.code }));
    if (dados) r.write(dados); r.end();
  });
}
const somar = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const t = Date.now().toString(36);
const contas = [];
let adminId = null;
const betaAntes = (await pool.query(`SELECT valor FROM plataforma WHERE chave = 'fase_beta'`)).rows[0]?.valor ?? '1';
// prazos de todas as contas que um "encerrar BETA" mexeria (banco local de desenvolvimento): voltam no fim
const prazosAntes = (await pool.query('SELECT id, teste_ate FROM contas WHERE pago_ate IS NULL')).rows;

async function criarConta(rotulo, { teste, pago = null }) {
  const slug = `beta-${rotulo}-${t}`;
  const id = (await pool.query(`INSERT INTO contas (nome, slug, teste_ate, pago_ate) VALUES ($1, $2, $3, $4) RETURNING id`, [`Teste BETA ${rotulo}`, slug, teste, pago])).rows[0].id;
  contas.push(id);
  const email = `${slug}@beta.test`;
  await pool.query(`INSERT INTO usuarios (conta_id, nome, email, senha_hash, papel) VALUES ($1, 'Dona BETA', $2, $3, 'dono')`, [id, email, await hashSenha('senhaTeste1')]);
  const host = `${slug}.localhost:${PORTA}`;
  const r = await req(host, 'POST', '/api/auth/entrar', { corpo: { email, senha: 'senhaTeste1' } });
  return { id, host, cookie: r.cookie };
}
const assinatura = async (c) => (await req(c.host, 'GET', '/api/assinatura', { cookie: c.cookie })).dados;

try {
  // admin de teste (com 2FA cadastrado) e sessão direto no banco
  adminId = (await pool.query(`INSERT INTO admins (nome, email, senha_hash, trocar_senha, totp_segredo) VALUES ('Admin BETA', $1, $2, 0, 'JBSWY3DPEHPK3PXP') RETURNING id`,
    [`adm-${t}@beta.test`, await hashSenha('senhaDoAdmin123')])).rows[0].id;
  const token = crypto.randomBytes(32).toString('base64url');
  await pool.query(`INSERT INTO admin_sessoes (id, admin_id, expira_em) VALUES ($1, $2, LOCALTIMESTAMP(0) + interval '1 hour')`, [crypto.createHash('sha256').update(token).digest('hex'), adminId]);
  const adm = (metodo, corpo) => req(`localhost:${PORTA}`, metodo, '/api/admin/plataforma', { cookie: `nutri_admin=${token}`, cabecalhos: { 'X-Painel': CAMINHO }, corpo });

  let r = await adm('POST', { beta: true });
  ok(r.status === 200 && r.dados.beta === true, 'painel liga a fase BETA');
  const vencida = await criarConta('vencido', { teste: somar(hoje, -5) });           // teste acabou há 5 dias, nunca pagou
  const longo = await criarConta('longo', { teste: somar(hoje, 40) });                // teste longo (cupom de dias)
  const pagou = await criarConta('pagou', { teste: somar(hoje, -60), pago: somar(hoje, -20) }); // pagou e venceu

  r = await req(`localhost:${PORTA}`, 'GET', '/api/auth/config');
  ok(r.dados?.beta === true, '/api/auth/config avisa que é BETA (cadastro e landing mostram "gratuito para testes")');
  let s = await assinatura(vencida);
  ok(s.situacao.situacao === 'teste' && s.situacao.beta === true && s.situacao.vence_em === null && s.situacao.somente_leitura === false,
    'BETA: conta que nunca pagou fica em teste, sem prazo, mesmo com o teste já vencido');
  ok(s.beta === true, 'BETA: a tela Planos sabe que é BETA (aviso de gratuito para testes)');
  s = await assinatura(pagou);
  ok(s.situacao.situacao === 'vencida' && !s.situacao.beta, 'quem já pagou segue as regras de sempre (venceu = vencida)');
  // o BETA não barra mais o pagamento (este servidor de teste não tem a Stripe ligada: a recusa vem dela, não do BETA)
  r = await req(vencida.host, 'POST', '/api/assinatura/pagar', { cookie: vencida.cookie, corpo: { plano_id: 1, forma: 'pix' } });
  ok(!/fase BETA/i.test(r.dados?.erro || ''), `BETA: o pagamento não é barrado pela fase BETA (${r.status} ${r.dados?.erro || ''})`);
  r = await req(vencida.host, 'POST', '/api/assinatura/vagas', { cookie: vencida.cookie, corpo: { quantidade: 1 } });
  ok(r.status === 409 && /liberadas sem custo/i.test(r.dados?.erro || '') && !/BETA/.test(r.dados?.erro || ''), `BETA: vaga de nutricionista não é cobrada, e a mensagem não fala em BETA (${r.status})`);

  r = await adm('GET');
  ok(r.status === 200 && r.dados.beta === true && r.dados.contas_sem_pagamento >= 2 && r.dados.dias_teste > 0, `painel mostra a fase BETA e ${r.dados?.contas_sem_pagamento} contas sem pagamento`);
  r = await adm('POST', { beta: 'sim' });
  ok(r.status === 400, 'valor inválido: 400');

  // encerrar: o teste volta a contar (14 dias a partir de hoje), sem encurtar quem já tinha mais
  r = await adm('POST', { beta: false });
  const dias = r.dados?.dias_teste;
  const ate = async (c) => (await pool.query('SELECT teste_ate FROM contas WHERE id = $1', [c.id])).rows[0].teste_ate;
  ok(r.status === 200 && r.dados.beta === false && r.dados.afetadas >= 2, `encerrar a fase BETA (${r.dados?.afetadas} conta(s) ajustadas)`);
  ok((await ate(vencida)) === somar(hoje, dias), `conta que nunca pagou ganha ${dias} dias a partir de hoje (até ${await ate(vencida)})`);
  ok((await ate(longo)) === somar(hoje, 40), 'quem já tinha mais dias (cupom) não perde nada');
  ok((await ate(pagou)) === somar(hoje, -60), 'quem já pagou não ganha teste novo');
  s = await assinatura(vencida);
  ok(s.situacao.situacao === 'teste' && s.situacao.dias_restantes === dias && !s.situacao.beta, `depois do BETA: teste de ${dias} dias contando`);
  r = await req(`localhost:${PORTA}`, 'GET', '/api/auth/config');
  ok(r.dados?.beta === false, '/api/auth/config: BETA desligado');

  // ligar de novo não mexe em datas
  r = await adm('POST', { beta: true });
  ok(r.dados.beta === true && (await ate(vencida)) === somar(hoje, dias), 'ligar o BETA de novo não mexe nas datas');
  const log = (await pool.query('SELECT acao FROM admin_log WHERE admin_id = $1', [adminId])).rows.map((x) => x.acao);
  ok(log.includes('beta_encerrado') && log.includes('beta_ligado'), 'ligar e encerrar ficam no registro do painel');
} catch (e) {
  falhas++;
  console.error('ERRO', e);
} finally {
  await pool.query(`UPDATE plataforma SET valor = $1 WHERE chave = 'fase_beta'`, [betaAntes]);
  for (const p of prazosAntes) await pool.query('UPDATE contas SET teste_ate = $1 WHERE id = $2', [p.teste_ate, p.id]);
  for (const id of contas) await pool.query('DELETE FROM contas WHERE id = $1', [id]);
  if (adminId) { await pool.query('DELETE FROM admin_log WHERE admin_id = $1', [adminId]); await pool.query('DELETE FROM admins WHERE id = $1', [adminId]); }
  await pool.end();
}
console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
process.exit(falhas ? 1 : 0);
