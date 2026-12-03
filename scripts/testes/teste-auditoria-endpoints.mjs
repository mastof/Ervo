// Achados da auditoria de endpoints (out/2026):
// A1 convite do portal por e-mail: assunto fixo, 1 por paciente a cada 10 min, 30 por conta/dia, teste grátis só gera link;
// M2 senha do portal/redefinição: link inválido é recusado sem gastar scrypt;
// M4 WhatsApp no modo clínica: a nutricionista não lê mensagens de pacientes de outra (nem as sem paciente);
// B7 estado do WhatsApp: QR code e celular de alertas só para a responsável.
// Cria as contas direto no banco e apaga no fim. Servidor local em 127.0.0.1:3000 (subdomínios ligados), sem SMTP.
import fs from 'node:fs';
import http from 'node:http';
process.loadEnvFile(new URL('../../.env', import.meta.url));
const { pool } = await import('../../src/db.js');
const { hashSenha } = await import('../../src/auth.js');

let falhas = 0;
const ok = (c, m) => { console.log(`${c ? 'OK    ' : 'FALHOU'} ${m}`); if (!c) falhas++; };
const pastaEmails = new URL('../../data/emails/', import.meta.url);

function req(host, metodo, caminho, { corpo, cookie } = {}) {
  return new Promise((resolve, reject) => {
    const dados = corpo !== undefined ? Buffer.from(JSON.stringify(corpo)) : null;
    const r = http.request({ host: '127.0.0.1', port: 3000, agent: false, method: metodo, path: caminho, headers: {
      Host: host, ...(dados ? { 'Content-Type': 'application/json', 'Content-Length': dados.length } : {}),
      ...(metodo !== 'GET' ? { Origin: `http://${host}` } : {}), ...(cookie ? { Cookie: cookie } : {}),
    } }, (res) => {
      const partes = []; res.on('data', (c) => partes.push(c));
      res.on('end', () => { let j = null; try { j = JSON.parse(Buffer.concat(partes).toString()); } catch { /* vazio */ } resolve({ status: res.statusCode, dados: j || {}, cookie: res.headers['set-cookie']?.[0]?.split(';')[0] }); });
    });
    r.on('error', reject); if (dados) r.write(dados); r.end();
  });
}
const contas = [];
async function criarConsultorio(rotulo, slug, extra = {}) {
  const email = `${slug}@auditoria2.test`;
  const plano = extra.plano ?? (await pool.query('SELECT id FROM planos_assinatura ORDER BY coalesce(max_usuarios, 999) DESC, ativo DESC, ordem LIMIT 1')).rows[0].id;
  const { rows } = await pool.query(`INSERT INTO contas (nome, slug, teste_ate, plano_id, cortesia) VALUES ($1, $2, CURRENT_DATE + 7, $3, $4) RETURNING id`,
    [`Auditoria ${rotulo}`, slug, plano, extra.cortesia ? 1 : 0]);
  contas.push(rows[0].id);
  await pool.query(`INSERT INTO usuarios (conta_id, nome, email, senha_hash, papel) VALUES ($1, $2, $3, $4, 'dono')`, [rows[0].id, `Dona ${rotulo}`, email, await hashSenha('senhaTeste1')]);
  const host = `${slug}.localhost:3000`;
  const r = await req(host, 'POST', '/api/auth/entrar', { corpo: { email, senha: 'senhaTeste1' } });
  if (r.status !== 200) throw new Error(`login ${rotulo}: ${r.status} ${JSON.stringify(r.dados)}`);
  return { id: rows[0].id, host, cookie: r.cookie };
}
const api = (c, m, p, corpo) => req(c.host, m, p, { cookie: c.cookie, corpo });

const t = Date.now().toString(36);
try {
  // ---------- A1: convite do portal ----------
  const C = await criarConsultorio('Cortesia', `aud-c-${t}`, { cortesia: true }); // cortesia: tem o portal e não está em teste
  const pac = (await api(C, 'POST', '/api/pacientes', { nome: 'Paula Convite', email: `paula-${t}@auditoria2.test` })).dados;
  let r = await api(C, 'POST', `/api/pacientes/${pac.id}/portal/convite`, { email: `paula-${t}@auditoria2.test`, enviar_email: true });
  ok(r.status === 200 && r.dados.email_enviado === true && r.dados.link, `convite enviado por e-mail (${r.status} ${r.dados.email_motivo || ''})`);
  const arq = fs.readdirSync(pastaEmails).filter((f) => f.includes(`paula-${t}`)).sort().pop();
  const txt = arq ? fs.readFileSync(new URL(arq, pastaEmails), 'utf8') : '';
  ok(/Assunto: Seu acesso ao acompanhamento nutricional -->/.test(txt), 'assunto fixo, sem nada digitado pelo consultório');
  r = await api(C, 'POST', `/api/pacientes/${pac.id}/portal/convite`, { email: `paula-${t}@auditoria2.test`, enviar_email: true });
  ok(r.status === 200 && r.dados.email_enviado === false && /poucos minutos/.test(r.dados.email_motivo || '') && r.dados.link, 'segundo convite em 10 min: só o link, sem e-mail');
  const pac2 = (await api(C, 'POST', '/api/pacientes', { nome: 'Pedro Limite' })).dados;
  await pool.query(`INSERT INTO emails_enviados (conta_id, tipo) SELECT $1, 'convite_portal' FROM generate_series(1, 30)`, [C.id]);
  r = await api(C, 'POST', `/api/pacientes/${pac2.id}/portal/convite`, { email: `pedro-${t}@auditoria2.test`, enviar_email: true });
  ok(r.status === 200 && r.dados.email_enviado === false && /Limite de 30/.test(r.dados.email_motivo || ''), '30 convites no dia: o 31º não sai por e-mail');

  const planoPortal = (await pool.query(`SELECT id FROM planos_assinatura WHERE recursos LIKE '%portal%' ORDER BY id LIMIT 1`)).rows[0]?.id;
  if (planoPortal) {
    const T = await criarConsultorio('Teste', `aud-t-${t}`, { plano: planoPortal }); // teste grátis num plano com portal
    const pacT = (await api(T, 'POST', '/api/pacientes', { nome: 'Tina Teste' })).dados;
    r = await api(T, 'POST', `/api/pacientes/${pacT.id}/portal/convite`, { email: `tina-${t}@auditoria2.test`, enviar_email: true });
    ok(r.status === 200 && r.dados.email_enviado === false && /teste grátis/.test(r.dados.email_motivo || '') && r.dados.link, 'conta em teste grátis: gera o link, mas não manda e-mail');
  } else console.log('(pulado: nenhum plano com o recurso portal)');

  // ---------- M2: link inválido recusado antes do scrypt ----------
  const inicio = Date.now();
  r = await req(C.host, 'POST', '/api/portal/senha', { corpo: { codigo: 'x'.repeat(40), senha: 'senhaMuitoBoa123' } });
  ok(r.status === 400, `portal: link inválido recusado (${r.status}, ${Date.now() - inicio} ms)`);
  r = await req('localhost:3000', 'POST', '/api/auth/redefinir', { corpo: { codigo: 'y'.repeat(40), senha: 'senhaMuitoBoa123' } });
  ok(r.status === 400, 'redefinir senha: link inválido recusado');

  // ---------- M4: WhatsApp no modo clínica ----------
  let s = await api(C, 'POST', '/api/equipe', { nome: 'Nutri B', email: `nutri-b-${t}@auditoria2.test`, papel: 'nutricionista' });
  const prov = s.dados.senha_provisoria;
  s = await req(C.host, 'POST', '/api/auth/entrar', { corpo: { email: `nutri-b-${t}@auditoria2.test`, senha: prov } });
  const B = { host: C.host, cookie: s.cookie };
  s = await api(B, 'POST', '/api/auth/senha', { atual: prov, nova: 'senhaNova123' });
  if (s.cookie) B.cookie = s.cookie;
  await api(C, 'PUT', '/api/conta/modo-clinica', { ativo: true });
  const pg = await pool.connect();
  try {
    await pg.query("SELECT set_config('app.conta_id', $1, false), set_config('app.ver_todos_pac', 'on', false)", [String(C.id)]);
    await pg.query(`INSERT INTO wa_recebidas (paciente_id, telefone, texto) VALUES ($1, '5511999990000', 'mensagem da paciente da dona'), (NULL, '5511888880000', 'número desconhecido')`, [pac.id]);
  } finally { await pg.query('RESET ALL'); pg.release(); }
  r = await api(B, 'GET', '/api/whatsapp/recebidas');
  ok(r.status === 200 && Array.isArray(r.dados) && r.dados.length === 0, `modo clínica: a nutricionista não lê mensagens de pacientes de outra nem as sem paciente (${JSON.stringify(r.dados).slice(0, 80)})`);
  r = await api(C, 'GET', '/api/whatsapp/recebidas');
  ok(r.status === 200 && r.dados.length === 2, 'a responsável continua vendo todas');

  // ---------- B7: estado do WhatsApp ----------
  const pgc = await pool.connect();
  try {
    await pgc.query("SELECT set_config('app.conta_id', $1, false), set_config('app.ver_todos_pac', 'on', false)", [String(C.id)]);
    await pgc.query(`INSERT INTO ajustes (chave, valor) VALUES ('whatsapp', $1) ON CONFLICT (conta_id, chave) DO UPDATE SET valor = excluded.valor`, [JSON.stringify({ numero_alertas: '11977776666' })]);
  } finally { await pgc.query('RESET ALL'); pgc.release(); }
  r = await api(B, 'GET', '/api/whatsapp/estado');
  ok(r.status === 200 && !('numero_alertas' in (r.dados.config || {})) && !r.dados.conexao?.qrcode, 'equipe: estado do WhatsApp sem o celular de alertas nem QR code');
  r = await api(C, 'GET', '/api/whatsapp/estado');
  ok(r.status === 200 && r.dados.config?.numero_alertas === '11977776666', 'responsável: vê o celular de alertas');
} finally {
  for (const id of contas) await pool.query('DELETE FROM contas WHERE id = $1', [id]);
  await pool.end();
}
console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
process.exit(falhas ? 1 : 0);
