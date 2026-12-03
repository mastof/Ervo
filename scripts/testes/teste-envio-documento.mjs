// Envio de documento ao paciente por link seguro (src/envios.js) e modelos de mensagem.
// Servidor em 127.0.0.1:3000. Cria as próprias contas e apaga tudo no fim.
import http from 'node:http';
process.loadEnvFile(new URL('../../.env', import.meta.url));
const { pool, comConta, query } = await import('../../src/db.js');
const { hashSenha } = await import('../../src/auth.js');
const { limparFolha } = await import('../../src/envios.js');

let falhas = 0;
const ok = (c, m) => { console.log(`${c ? 'OK    ' : 'FALHOU'} ${m}`); if (!c) falhas++; };
const t = Date.now().toString(36);
const req = (host, metodo, caminho, { corpo, cookie, form } = {}) => new Promise((resolve) => {
  const dados = form !== undefined ? Buffer.from(new URLSearchParams(form).toString()) : corpo !== undefined ? Buffer.from(JSON.stringify(corpo)) : null;
  const tipo = form !== undefined ? 'application/x-www-form-urlencoded' : 'application/json';
  const r = http.request({ host: '127.0.0.1', port: 3000, agent: false, method: metodo, path: caminho, headers: {
    Host: host, ...(dados ? { 'Content-Type': tipo, 'Content-Length': dados.length } : {}),
    ...(metodo !== 'GET' ? { Origin: `http://${host}` } : {}), ...(cookie ? { Cookie: cookie } : {}) } }, (res) => {
    const p = []; res.on('data', (c) => p.push(c));
    res.on('end', () => { const txt = Buffer.concat(p).toString('utf8'); let j = null; try { j = JSON.parse(txt); } catch { /* */ }
      resolve({ status: res.statusCode, dados: j, txt, cab: res.headers, cookie: res.headers['set-cookie']?.[0]?.split(';')[0] }); });
  });
  r.on('error', () => resolve({ status: 0 })); if (dados) r.write(dados); r.end();
});

const contas = [];
async function conta(rotulo) {
  const slug = `ev-${rotulo}-${t}`, email = `${slug}@envio.test`;
  const id = (await pool.query(`INSERT INTO contas (nome, slug, teste_ate) VALUES ($1, $2, CURRENT_DATE + 14) RETURNING id`, [`Envio ${rotulo}`, slug])).rows[0].id;
  contas.push(id);
  await pool.query(`INSERT INTO usuarios (conta_id, nome, email, senha_hash, papel) VALUES ($1, 'Dona', $2, $3, 'dono')`, [id, email, await hashSenha('senhaEnvio1')]);
  const host = `${slug}.localhost:3000`;
  const r = await req(host, 'POST', '/api/auth/entrar', { corpo: { email, senha: 'senhaEnvio1' } });
  return { id, host, cookie: r.cookie, slug };
}
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const FOLHA = `<div class="folha-pdf" style="--marca:#237046"><header class="cabecalho-pdf"><img class="logo-pdf" src="${PNG}" alt="Logo"></header>
<h1>Plano alimentar de teste</h1><p onclick="alert(1)">Café da manhã: pão integral</p><script>alert('xss')</script>
<img src="https://maligno.example/rastreio.png"><a href="javascript:alert(1)">clique</a><iframe src="https://x.example"></iframe>
<div style="background:url(https://maligno.example/x.png)">fundo</div><p>${'texto '.repeat(40)}</p></div>`;

try {
  // ---------- limpeza da folha ----------
  const limpa = limparFolha(FOLHA);
  ok(!/<script|onclick|javascript:|<iframe|maligno/i.test(limpa), 'limparFolha tira script, eventos, javascript:, iframe e endereços externos');
  ok(limpa.includes(PNG) && limpa.includes('Café da manhã'), 'limparFolha mantém o conteúdo e as imagens embutidas');

  const a = await conta('a');
  const b = await conta('b');
  const naConta = (c, sql, params) => comConta(c.id, () => query(sql, params));
  const pac = async (c, extra) => (await naConta(c, `INSERT INTO pacientes (conta_id, nome, data_nascimento, telefone, email) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [c.id, extra.nome, extra.nasc ?? null, extra.tel ?? null, extra.email ?? null])).rows[0].id;
  const p1 = await pac(a, { nome: 'Ana Souza', nasc: '1990-05-31', tel: '(11) 98765-4321', email: `ana-${t}@envio.test` });
  const p2 = await pac(a, { nome: 'Bia Lima', tel: '11 91234-5678' });
  const p3 = await pac(a, { nome: 'Caio Sem Dados' });

  // ---------- criar o link ----------
  let r = await req(a.host, 'POST', `/api/pacientes/${p1}/envios`, { cookie: a.cookie, corpo: { tipo: 'plano', titulo: 'Plano de outubro', canal: 'link', html: FOLHA } });
  ok(r.status === 201 && /\/d\/[A-Za-z0-9_-]{43}$/.test(r.dados?.link || ''), 'cria o link (token de 43 caracteres no caminho)');
  const caminho = new URL(r.dados.link).pathname;
  const token = caminho.slice(3);
  const linha = (await naConta(a, 'SELECT html FROM documentos_enviados WHERE id = $1', [r.dados.envio.id])).rows[0];
  ok(!/<script|onclick|maligno/i.test(linha.html), 'o banco guarda a folha já limpa');
  ok(!(await pool.query('SELECT 1 FROM documentos_links WHERE token_hash = $1', [token])).rows.length, 'o token não fica no banco (só o hash)');

  // ---------- página pública ----------
  r = await req('localhost:3000', 'GET', caminho);
  ok(r.status === 200 && /data de nascimento/.test(r.txt) && !/Café da manhã/.test(r.txt), 'GET mostra só a confirmação, sem o documento');
  ok(/no-store/.test(r.cab['cache-control']) && /noindex/.test(r.cab['x-robots-tag']) && r.cab['referrer-policy'] === 'no-referrer', 'sem cache, noindex e no-referrer');
  ok((await req('localhost:3000', 'GET', `${caminho}?x=1`)).status === 404, 'link com ?query é recusado');
  ok((await req('localhost:3000', 'GET', '/d/' + 'A'.repeat(43))).status === 404, 'token inexistente: 404 genérico');
  r = await req('localhost:3000', 'POST', caminho, { form: { confirmacao: '1990-01-01' } });
  ok(r.status === 403 && /Restam 4 tentativas/.test(r.txt) && !/Café da manhã/.test(r.txt), 'data errada: recusa e conta as tentativas');
  r = await req('localhost:3000', 'POST', caminho, { form: { confirmacao: '31/05/1990' } });
  ok(r.status === 200 && /Café da manhã/.test(r.txt), 'data certa (dd/mm/aaaa) abre o documento');
  ok(/sandbox/.test(r.cab['content-security-policy'] || '') && /script-src 'sha256-[A-Za-z0-9+/=]+'(;|$)/.test(r.cab['content-security-policy']) && !/'self'/.test(r.cab['content-security-policy']),
    'documento servido com CSP em sandbox e só o script do botão de salvar');
  ok(!/<script>alert/.test(r.txt) && /\.folha-pdf \{/.test(r.txt) && (r.txt.match(/<script/g) || []).length === 1 && /salvar-pdf/.test(r.txt),
    'o documento traz o CSS embutido e um único script (o do botão de salvar), nenhum do conteúdo');
  r = await req('localhost:3000', 'POST', caminho, { form: { confirmacao: '1990-05-31' } });
  ok(r.status === 200, 'data certa no formato do campo de data (aaaa-mm-dd) também abre');
  const visto = (await naConta(a, `SELECT vezes_visto, visto_em FROM documentos_enviados WHERE paciente_id = $1 AND tipo = 'plano'`, [p1])).rows[0];
  ok(visto.vezes_visto === 2 && visto.visto_em, 'registra quando e quantas vezes foi aberto');

  // ---------- bloqueio por tentativas ----------
  const r2 = await req(a.host, 'POST', `/api/pacientes/${p1}/envios`, { cookie: a.cookie, corpo: { tipo: 'consulta', titulo: 'Resumo', canal: 'link', html: FOLHA } });
  const caminho2 = new URL(r2.dados.link).pathname;
  let ultima;
  for (let i = 0; i < 5; i++) ultima = await req('localhost:3000', 'POST', caminho2, { form: { confirmacao: `2000-01-0${i + 1}` } });
  ok(ultima.status === 429 && !/<form/.test(ultima.txt), '5 erros: pausa (429) sem o formulário');
  r = await req('localhost:3000', 'POST', caminho2, { form: { confirmacao: '31/05/1990' } });
  ok(r.status === 429 && !/Café da manhã/.test(r.txt), 'durante a pausa nem a data certa abre');

  // ---------- telefone e sem dados ----------
  r = await req(a.host, 'POST', `/api/pacientes/${p2}/envios`, { cookie: a.cookie, corpo: { tipo: 'plano', titulo: 'Plano', canal: 'whatsapp', html: FOLHA } });
  const caminho3 = new URL(r.dados.link).pathname;
  ok(r.status === 201 && r.dados.envio.enviado_para === '11912345678' && r.dados.whatsapp?.manual, 'WhatsApp: guarda o número e fica no modo manual (pronto para a integração)');
  ok(/4 últimos dígitos/.test((await req('localhost:3000', 'GET', caminho3)).txt), 'sem data de nascimento: pede o fim do telefone');
  ok((await req('localhost:3000', 'POST', caminho3, { form: { confirmacao: '1234' } })).status === 403, 'fim do telefone errado é recusado');
  ok((await req('localhost:3000', 'POST', caminho3, { form: { confirmacao: '5678' } })).status === 200, 'fim do telefone certo abre');
  r = await req(a.host, 'GET', `/api/pacientes/${p3}/envios`, { cookie: a.cookie });
  ok(r.status === 200 && r.dados.paciente.confirmacao === null, 'a tela sabe quando o paciente não tem como confirmar (mostra o aviso)');

  // ---------- e-mail ----------
  r = await req(a.host, 'POST', `/api/pacientes/${p1}/envios`, { cookie: a.cookie, corpo: { tipo: 'relatorio', titulo: 'Relatório', canal: 'email', html: FOLHA } });
  ok(r.status === 201 && r.dados.envio.enviado_para === `ana-${t}@envio.test`, 'e-mail: usa o e-mail do cadastro');
  r = await req(a.host, 'POST', `/api/pacientes/${p1}/envios`, { cookie: a.cookie, corpo: { tipo: 'relatorio', titulo: 'Relatório', canal: 'email', html: FOLHA } });
  ok(r.status === 429, 'e-mail: segundo envio ao mesmo paciente logo em seguida é recusado');
  r = await req(a.host, 'POST', `/api/pacientes/${p2}/envios`, { cookie: a.cookie, corpo: { tipo: 'plano', titulo: 'Plano', canal: 'email', email: 'nao-e-email', html: FOLHA } });
  ok(r.status === 400, 'e-mail inválido é recusado');
  ok((await req(a.host, 'POST', `/api/pacientes/${p1}/envios`, { cookie: a.cookie, corpo: { tipo: 'plano', canal: 'link', html: '<p>oi</p>' } })).status === 400, 'documento sem folha é recusado');

  // ---------- isolamento e revogação ----------
  ok((await req(b.host, 'GET', `/api/pacientes/${p1}/envios`, { cookie: b.cookie })).status === 404, 'outra conta não vê os envios do paciente');
  ok((await req(b.host, 'DELETE', `/api/envios/${r2.dados.envio.id}`, { cookie: b.cookie })).status === 404, 'outra conta não desativa o link');
  r = await req(a.host, 'GET', `/api/pacientes/${p1}/envios`, { cookie: a.cookie });
  ok(r.status === 200 && r.dados.envios.length === 3 && !('html' in r.dados.envios[0]), 'a lista traz os envios sem o conteúdo');
  const id1 = r.dados.envios.find((e) => e.tipo === 'plano').id;
  r = await req(a.host, 'DELETE', `/api/envios/${id1}`, { cookie: a.cookie });
  ok(r.status === 200 && r.dados.ativo === false, 'desativa o link');
  ok((await req('localhost:3000', 'POST', caminho, { form: { confirmacao: '31/05/1990' } })).status === 404, 'link desativado não abre mais');
  await naConta(a, `UPDATE documentos_enviados SET expira_em = LOCALTIMESTAMP(0) - interval '1 minute' WHERE id = $1`, [r2.dados.envio.id]);
  ok((await req('localhost:3000', 'GET', caminho2)).status === 404, 'link expirado não abre');

  // secretária não envia documento clínico
  const sec = `sec-${t}@envio.test`;
  await pool.query(`INSERT INTO usuarios (conta_id, nome, email, senha_hash, papel) VALUES ($1, 'Sec', $2, $3, 'secretaria')`, [a.id, sec, await hashSenha('senhaEnvio1')]);
  const cs = (await req(a.host, 'POST', '/api/auth/entrar', { corpo: { email: sec, senha: 'senhaEnvio1' } })).cookie;
  ok((await req(a.host, 'POST', `/api/pacientes/${p1}/envios`, { cookie: cs, corpo: { tipo: 'plano', canal: 'link', html: FOLHA } })).status === 403, 'secretária não envia documento clínico');

  // ---------- modelos de mensagem ----------
  r = await req(a.host, 'PUT', '/api/modelos-mensagem', { cookie: a.cookie, corpo: { lembrete: '  Oi {nome}!  ', inventado: 'x', falta: '' } });
  ok(r.status === 200 && r.dados.lembrete === 'Oi {nome}!' && !('inventado' in r.dados) && !('falta' in r.dados), 'modelos: grava só as chaves conhecidas e não vazias');
  ok((await req(a.host, 'GET', '/api/modelos-mensagem', { cookie: cs })).dados?.lembrete === 'Oi {nome}!', 'modelos: a equipe lê');
  ok((await req(a.host, 'PUT', '/api/modelos-mensagem', { cookie: cs, corpo: { lembrete: 'x' } })).status === 403, 'modelos: só a responsável altera');
  ok((await req(b.host, 'GET', '/api/modelos-mensagem', { cookie: b.cookie })).dados?.lembrete === undefined, 'modelos: cada conta tem os seus');
} catch (e) {
  console.error(e); falhas++;
} finally {
  for (const id of contas) await pool.query('DELETE FROM contas WHERE id = $1', [id]);
  await pool.end();
  console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
  process.exitCode = falhas ? 1 : 0;
}
