// Bloqueio progressivo de login (src/limite-login.js) e verificação em duas etapas do painel admin (src/totp.js).
// Parte 1 testa o módulo direto, com o relógio adiantado (sem esperar minutos de verdade).
// Parte 2 testa pelo servidor ligado em 127.0.0.1:3000: login da equipe, pedidos em paralelo e o 2FA do admin.
// Cria as próprias contas e o admin de teste e apaga tudo no fim.
import http from 'node:http';
process.loadEnvFile(new URL('../../.env', import.meta.url));
const { pool } = await import('../../src/db.js');
const { hashSenha } = await import('../../src/auth.js');
const { tentarLogin, liberarEmail } = await import('../../src/limite-login.js');
const { codigoAtual } = await import('../../src/totp.js');

let falhas = 0;
const ok = (c, m) => { console.log(`${c ? 'OK    ' : 'FALHOU'} ${m}`); if (!c) falhas++; };
const t = Date.now().toString(36);

// ---------- parte 1: a escada de bloqueio, com o relógio adiantado ----------
{
  const agoraReal = Date.now;
  let deslocamento = 0;
  Date.now = () => agoraReal() + deslocamento;
  const avancar = (min) => { deslocamento += min * 60000 + 1000; };
  const errar = (email = 'escada@teste') => { const x = tentarLogin('teste', '10.0.0.1', email); return x.bloqueio ? { bloqueio: x.bloqueio } : x.falhou(); };

  const r = [];
  for (let i = 1; i <= 4; i++) r.push(errar());
  ok(r.map((x) => x.tentativas_restantes).join(',') === '4,3,2,1', 'erros 1 a 4: mostra quantas tentativas restam (4,3,2,1)');
  let x = errar();
  ok(x.bloqueio?.espera_min === 5 && /aguarde 5 minutos/.test(x.bloqueio.erro), '5º erro: aguarde 5 minutos');
  x = tentarLogin('teste', '10.0.0.1', 'escada@teste');
  ok(!!x.bloqueio, 'durante a espera nem confere a senha');
  avancar(5);
  x = errar();
  ok(x.esqueci === true && x.tentativas_restantes === 2, '6º erro (depois da espera): pergunta se esqueceu a senha');
  errar();
  x = errar();
  ok(x.bloqueio?.espera_min === 15 && x.bloqueio.esqueci && /Esqueceu a senha/.test(x.bloqueio.erro), '8º erro: aguarde 15 minutos + "Esqueceu a senha?"');
  avancar(15);
  x = errar();
  ok(x.ultima === true, '9º erro: avisa que o próximo bloqueia');
  x = errar();
  ok(x.bloqueio?.banido && /administrador/.test(x.bloqueio.erro) && x.bloqueio.espera_min >= 23 * 60, '10º erro: bloqueado por 24 h, "contato com um administrador"');
  avancar(60);
  ok(!!tentarLogin('teste', '10.0.0.1', 'escada@teste').bloqueio, 'uma hora depois continua bloqueado');
  liberarEmail('escada@teste');
  x = tentarLogin('teste', '10.0.0.1', 'escada@teste');
  ok(!x.bloqueio, 'senha nova pelo link do e-mail libera na hora');
  x.ok();

  // portal: mensagem para o paciente
  let banidoPortal = null;
  for (let i = 0; i < 30 && !banidoPortal; i++) {
    const y = tentarLogin('portal', '10.0.0.2', 'pac@teste');
    const b = y.bloqueio || y.falhou().bloqueio;
    if (b?.banido) banidoPortal = b; else if (b) avancar(16);
  }
  ok(/nutricionista/.test(banidoPortal?.erro || ''), 'portal bloqueado: "fale com a sua nutricionista"');

  // senha certa zera a contagem
  for (let i = 0; i < 3; i++) errar('zera@teste');
  tentarLogin('teste', '10.0.0.1', 'zera@teste').ok();
  ok(errar('zera@teste').tentativas_restantes === 4, 'senha certa zera os erros anteriores');

  // vários IPs contra o mesmo e-mail: teto de 30 por hora
  let barrado = 0;
  for (let i = 0; i < 40; i++) { const z = tentarLogin('teste', `10.1.${i}.1`, 'alvo@teste'); if (z.bloqueio) barrado++; else z.falhou(); }
  ok(barrado >= 9, `ataque de muitos IPs contra um e-mail é barrado (${barrado} de 40 recusados)`);
  Date.now = agoraReal;
}

// ---------- parte 2: pelo servidor ----------
function req(host, metodo, caminho, { corpo, cookie, cabecalhos = {} } = {}) {
  return new Promise((resolve) => {
    const dados = corpo !== undefined ? Buffer.from(JSON.stringify(corpo)) : null;
    const r = http.request({ host: '127.0.0.1', port: 3000, agent: false, method: metodo, path: caminho, headers: {
      Host: host, 'User-Agent': 'teste-bloqueio/1.0',
      ...(dados ? { 'Content-Type': 'application/json', 'Content-Length': dados.length } : {}),
      ...(metodo !== 'GET' ? { Origin: `http://${host}` } : {}),
      ...(cookie ? { Cookie: cookie } : {}), ...cabecalhos,
    } }, (res) => {
      const partes = []; res.on('data', (c) => partes.push(c));
      res.on('end', () => {
        const txt = Buffer.concat(partes).toString('utf8');
        let j = null; try { j = JSON.parse(txt); } catch { /* não é JSON */ }
        resolve({ status: res.statusCode, dados: j, texto: txt, cookie: res.headers['set-cookie']?.[0]?.split(';')[0] });
      });
    });
    r.on('error', (e) => resolve({ status: 0, erro: e.code }));
    if (dados) r.write(dados); r.end();
  });
}

const contas = [];
let adminId = null;
try {
  // consultório de teste
  const slug = `blq-${t}`, email = `${slug}@bloqueio.test`, host = `${slug}.localhost:3000`;
  const conta = (await pool.query(`INSERT INTO contas (nome, slug, teste_ate, plano_id)
    VALUES ($1, $2, CURRENT_DATE + 14, (SELECT id FROM planos_assinatura WHERE ativo = 1 ORDER BY ordem, id LIMIT 1)) RETURNING id`, ['Teste Bloqueio', slug])).rows[0].id;
  contas.push(conta);
  await pool.query(`INSERT INTO usuarios (conta_id, nome, email, senha_hash, papel) VALUES ($1, 'Dona Bloqueio', $2, $3, 'dono')`, [conta, email, await hashSenha('senhaCerta1')]);

  let r = await req(host, 'POST', '/api/auth/entrar', { corpo: { email, senha: 'errada' } });
  ok(r.status === 401 && r.dados?.tentativas_restantes === 4, 'login da equipe: senha errada mostra tentativas restantes');
  r = await req(host, 'POST', '/api/auth/entrar', { corpo: { email, senha: 'senhaCerta1' } });
  ok(r.status === 200 && r.cookie, 'senha certa entra normalmente');

  // 15 pedidos errados AO MESMO TEMPO: só 5 chegam a conferir a senha, o resto já recebe 429
  const email2 = `par-${t}@bloqueio.test`;
  const rs = await Promise.all(Array.from({ length: 15 }, () => req(host, 'POST', '/api/auth/entrar', { corpo: { email: email2, senha: 'x' } })));
  const conferidos = rs.filter((x) => x.status === 401).length, barrados = rs.filter((x) => x.status === 429).length;
  ok(conferidos <= 4 && conferidos + barrados === 15, `pedidos em paralelo não furam o limite (${conferidos} conferidos, ${barrados} barrados)`);
  const espera = rs.find((x) => x.status === 429);
  ok(/aguarde 5 minutos/.test(espera?.dados?.erro || ''), 'mensagem: "Por excesso de tentativas, aguarde 5 minutos"');

  // ---------- 2FA do admin ----------
  const CAMINHO = String(process.env.ADMIN_CAMINHO || '').replace(/\/+$/, '');
  const P = { 'X-Painel': CAMINHO };
  const adminEmail = `adm-${t}@bloqueio.test`, adminSenha = 'senhaDoAdmin123';
  adminId = (await pool.query(`INSERT INTO admins (nome, email, senha_hash, trocar_senha) VALUES ('Admin Teste', $1, $2, 0) RETURNING id`, [adminEmail, await hashSenha(adminSenha)])).rows[0].id;
  r = await req('localhost:3000', 'POST', '/api/admin/entrar', { corpo: { email: adminEmail, senha: adminSenha }, cabecalhos: P });
  ok(r.status === 200 && r.dados?.admin?.configurar_2fa === true, 'admin sem 2FA entra, mas o painel pede para cadastrar');
  let ck = r.cookie;
  r = await req('localhost:3000', 'GET', '/api/admin/painel', { cookie: ck, cabecalhos: P });
  ok(r.status === 403 && r.dados?.configurar_2fa, 'sem 2FA cadastrado o painel não abre (403)');
  r = await req('localhost:3000', 'GET', '/api/admin/2fa', { cookie: ck, cabecalhos: P });
  ok(r.status === 200 && /^<svg/.test(r.dados?.svg || '') && /^otpauth:\/\/totp\//.test(r.dados?.url || ''), 'cadastro devolve o QR (SVG) e o endereço otpauth');
  const segredo = (r.dados?.segredo || '').replace(/\s+/g, '');
  r = await req('localhost:3000', 'POST', '/api/admin/2fa', { cookie: ck, cabecalhos: P, corpo: { codigo: '000000' } });
  ok(r.status === 400, 'código errado não ativa o 2FA');
  r = await req('localhost:3000', 'POST', '/api/admin/2fa', { cookie: ck, cabecalhos: P, corpo: { codigo: codigoAtual(segredo) } });
  ok(r.status === 200, 'código certo do app ativa o 2FA');
  r = await req('localhost:3000', 'GET', '/api/admin/painel', { cookie: ck, cabecalhos: P });
  ok(r.status === 200, 'depois de ativar, o painel abre');
  await req('localhost:3000', 'POST', '/api/admin/sair', { cookie: ck, cabecalhos: P });

  r = await req('localhost:3000', 'POST', '/api/admin/entrar', { corpo: { email: adminEmail, senha: adminSenha }, cabecalhos: P });
  ok(r.status === 200 && r.dados?.precisa_codigo && !r.cookie, 'senha certa sozinha não abre: pede o código, sem criar sessão');
  r = await req('localhost:3000', 'POST', '/api/admin/entrar', { corpo: { email: adminEmail, senha: adminSenha, codigo: '123456' }, cabecalhos: P });
  ok(r.status === 401 && r.dados?.precisa_codigo && !r.cookie, 'código errado: recusado');
  r = await req('localhost:3000', 'POST', '/api/admin/entrar', { corpo: { email: adminEmail, senha: adminSenha, codigo: codigoAtual(segredo) } , cabecalhos: P });
  ok(r.status === 401, 'o mesmo código da ativação não serve de novo (sem reuso)');
  const proximo = codigoAtual(segredo, 1);
  r = await req('localhost:3000', 'POST', '/api/admin/entrar', { corpo: { email: adminEmail, senha: adminSenha, codigo: proximo }, cabecalhos: P });
  ok(r.status === 200 && r.cookie, 'senha + código válido entra');
  ck = r.cookie;
  r = await req('localhost:3000', 'POST', '/api/admin/entrar', { corpo: { email: adminEmail, senha: adminSenha, codigo: proximo }, cabecalhos: P });
  ok(r.status === 401, 'código já usado no login não entra de novo');

  // redefinir senha pelo painel: manda link, não devolve senha
  const uid = (await pool.query('SELECT id FROM usuarios WHERE conta_id = $1', [conta])).rows[0].id;
  r = await req('localhost:3000', 'POST', `/api/admin/contas/${conta}/usuarios/${uid}/redefinir-senha`, { cookie: ck, cabecalhos: P });
  ok(r.status === 200 && r.dados?.link_enviado && !('senha_provisoria' in (r.dados || {})), 'suporte envia link de senha nova (não vê senha nenhuma)');
  const link = (await pool.query("SELECT COUNT(*)::int AS n FROM redefinicoes_senha WHERE usuario_id = $1 AND usado_em IS NULL AND expira_em > LOCALTIMESTAMP(0) + interval '23 hours'", [uid])).rows[0].n;
  ok(link === 1, 'o link do suporte vale 24 h');
  r = await req(host, 'POST', '/api/auth/entrar', { corpo: { email, senha: 'senhaCerta1' } });
  ok(r.status === 200, 'a senha atual continua valendo até o link ser usado');
} finally {
  for (const id of contas) await pool.query('DELETE FROM contas WHERE id = $1', [id]);
  if (adminId) { await pool.query('DELETE FROM admin_log WHERE admin_id = $1', [adminId]); await pool.query('DELETE FROM admins WHERE id = $1', [adminId]); }
  await pool.end();
}
console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
process.exitCode = falhas ? 1 : 0;
