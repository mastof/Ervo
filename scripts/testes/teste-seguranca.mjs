// Testes de segurança que faltavam: arquivos fora de public/ (path traversal), cabeçalhos, uploads (logo e foto),
// XSS armazenado, painel admin, modo clínica (nutricionista vendo paciente de outra) e a página do consultório (Ultra).
// Cria as próprias contas de teste e apaga tudo no fim. Servidor ligado em 127.0.0.1:3000, com subdomínios (padrão).
import http from 'node:http';
process.loadEnvFile(new URL('../../.env', import.meta.url));
const { pool } = await import('../../src/db.js');
const { hashSenha } = await import('../../src/auth.js');

let falhas = 0;
const ok = (c, m) => { console.log(`${c ? 'OK    ' : 'FALHOU'} ${m}`); if (!c) falhas++; };
const APEX = 'localhost:3000';
const UA = 'teste-seguranca/1.0';

// pedido HTTP cru (o caminho vai como está, sem normalizar; o Host simula cada endereço)
function req(host, metodo, caminho, { corpo, cookie, tipo, origem, cru, cabecalhos = {} } = {}) {
  return new Promise((resolve, reject) => {
    const dados = cru ?? (corpo !== undefined ? Buffer.from(JSON.stringify(corpo)) : null);
    const r = http.request({ host: '127.0.0.1', port: 3000, agent: false, method: metodo, path: caminho, headers: {
      Host: host, 'User-Agent': UA,
      ...(dados ? { 'Content-Type': tipo || 'application/json', 'Content-Length': dados.length } : {}),
      ...(metodo !== 'GET' && origem !== null ? { Origin: origem || `http://${host}` } : {}),
      ...(cookie ? { Cookie: cookie } : {}), ...cabecalhos,
    } }, (res) => {
      res.on('error', () => {});
      const partes = []; res.on('data', (c) => partes.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(partes), txt = buf.toString('utf8');
        let j = null; try { j = JSON.parse(txt); } catch { /* não é JSON */ }
        resolve({ status: res.statusCode, dados: j, texto: txt, headers: res.headers, cookie: res.headers['set-cookie']?.[0]?.split(';')[0], setCookie: res.headers['set-cookie']?.[0] || '' });
      });
    });
    // servidor que corta o envio grande demais (413 + fecha a conexão) conta como recusa, não como erro do teste
    r.on('error', (e) => resolve({ status: 0, erro: e.code, dados: null, texto: '', headers: {}, cookie: null, setCookie: '' }));
    if (dados) r.write(dados); r.end();
  });
}
const recusou = (r) => r.status === 413 || r.status === 400 || r.erro === 'ECONNRESET' || r.erro === 'EPIPE';

// cria um consultório direto no banco (o cadastro pelo site tem limite de 5 por IP/hora e já é testado em
// teste-api/teste-dominios) e entra pelo endereço dele, como a equipe faz
async function criarConsultorio(rotulo, slug) {
  const email = `${slug}@seguranca.test`;
  const { rows } = await pool.query(`INSERT INTO contas (nome, slug, teste_ate, plano_id)
    VALUES ($1, $2, CURRENT_DATE + 14, (SELECT id FROM planos_assinatura WHERE ativo = 1 ORDER BY ordem, id LIMIT 1)) RETURNING id`, [`Teste Seg ${rotulo}`, slug]);
  const id = rows[0].id;
  contas.push(id);
  await pool.query(`INSERT INTO usuarios (conta_id, nome, email, senha_hash, papel) VALUES ($1, $2, $3, $4, 'dono')`, [id, `Dona ${rotulo} Teste`, email, await hashSenha('senhaTeste1')]);
  const host = `${slug}.localhost:3000`;
  const r = await req(host, 'POST', '/api/auth/entrar', { corpo: { email, senha: 'senhaTeste1' } });
  if (r.status !== 200 || !r.cookie) throw new Error(`login ${rotulo}: ${r.status} ${r.texto}`);
  return { id, host, cookie: r.cookie, email, setCookie: r.setCookie };
}
const api = (c, metodo, caminho, opcoes = {}) => req(c.host, metodo, caminho, { cookie: c.cookie, ...opcoes });

// membro da equipe: criado pela dona, troca a senha provisória e fica logado
async function membro(dona, papel, nome) {
  const email = `${papel}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}@seguranca.test`;
  let r = await api(dona, 'POST', '/api/equipe', { corpo: { nome, email, papel } });
  if (r.status !== 201) throw new Error(`equipe ${papel}: ${r.status} ${r.texto}`);
  const provisoria = r.dados.senha_provisoria;
  r = await req(dona.host, 'POST', '/api/auth/entrar', { corpo: { email, senha: provisoria } });
  const m = { host: dona.host, cookie: r.cookie, id: r.dados?.usuario?.id };
  r = await api(m, 'POST', '/api/auth/senha', { corpo: { atual: provisoria, nova: 'senhaNova123' } });
  if (r.status !== 200) throw new Error(`troca de senha ${papel}: ${r.status} ${r.texto}`);
  if (r.cookie) m.cookie = r.cookie;
  return m;
}

// imagens mínimas válidas (só a assinatura importa para o servidor)
const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'), Buffer.alloc(64)]);
const t = Date.now().toString(36);
const contas = [];
try {
  const A = await criarConsultorio('A', `seg-a-${t}`);
  const B = await criarConsultorio('B', `seg-b-${t}`);

  // ---------- cabeçalhos ----------
  let r = await req(APEX, 'GET', '/');
  const csp = r.headers['content-security-policy'] || '';
  ok(/script-src 'self'(;|$)/.test(csp) && !/script-src[^;]*unsafe-inline/.test(csp), 'CSP sem script embutido (script-src só \'self\')');
  ok(/frame-ancestors 'none'/.test(csp) && r.headers['x-frame-options'] === 'DENY', 'página não pode ser aberta dentro de outro site (clickjacking)');
  ok(r.headers['x-content-type-options'] === 'nosniff', 'nosniff nas páginas');
  ok(!r.headers['x-powered-by'], 'servidor não anuncia a tecnologia (X-Powered-By)');
  r = await req(A.host, 'GET', '/api/auth/eu', { cookie: A.cookie });
  ok(r.status === 200 && /application\/json/.test(r.headers['content-type']) && r.headers['x-content-type-options'] === 'nosniff', 'respostas da API em JSON com nosniff');
  r = await req(A.host, 'POST', '/api/auth/entrar', { corpo: { email: A.email, senha: 'senhaTeste1' } });
  ok(/HttpOnly/i.test(r.setCookie) && /SameSite=(Lax|Strict)/i.test(r.setCookie), `cookie de sessão HttpOnly e SameSite (${r.setCookie.split(';').slice(1).map((s) => s.trim()).join('; ')})`);
  if (r.cookie) A.cookie = r.cookie;

  // ---------- arquivos fora de public/ ----------
  const segredo = (x) => /DATABASE_URL|senha_hash|BEGIN RSA|SESSION|createServer|process\.env/i.test(x.texto);
  for (const caminho of ['/.env', '/../.env', '/..%2f.env', '/%2e%2e/.env', '/%2e%2e%2f.env', '/..%5c.env', '/%2e%2e%5c.env', '/..%5cserver.js',
    '/....//.env', '/%252e%252e/.env', '/public/../.env', '/CONTAS-TESTE.md', '/src/auth.js', '/server.js', '/package.json', '/.postgres/data/postgresql.conf',
    '/migracoes/001_inicial.sql', '/scripts/testes/teste-seguranca.mjs', '/data/acesso-inicial.txt', '/%00.env', '/index.html%00.js']) {
    r = await req(APEX, 'GET', caminho);
    ok(!(r.status === 200 && segredo(r)) && r.status !== 500, `arquivo fora de public/ não sai: ${caminho} → ${r.status}`);
  }

  // ---------- painel admin: só existe no caminho secreto (ADMIN_CAMINHO) e a API só responde com o cabeçalho X-Painel ----------
  // (o valor do caminho vem do .env e nunca é impresso)
  const CAMINHO = process.env.ADMIN_CAMINHO || '';
  const inexistente = await req(APEX, 'GET', '/api/rota-que-nao-existe');
  for (const p of ['/admin.html', '/admin.js', '/ADMIN.HTML', '/admin.html.', '/admin.html%20', '/Admin.Js', '/privado/painel/', '/privado/painel/admin.js']) {
    r = await req(APEX, 'GET', p);
    ok(r.status === 404, `painel antigo fora do ar: ${p} → ${r.status}`);
  }
  r = await req(APEX, 'GET', '/api/admin/contas');
  ok(r.status === inexistente.status && r.texto === inexistente.texto, `API do painel sem o cabeçalho responde igual a uma rota inexistente (${r.status})`);
  r = await req(APEX, 'GET', '/api/admin/contas', { cookie: A.cookie });
  ok(r.status === 404, `sessão de nutricionista não enxerga a API do painel (${r.status})`);
  r = await req(APEX, 'GET', '/api/admin/contas', { cabecalhos: { 'X-Painel': 'chute-errado' } });
  ok(r.status === inexistente.status && r.texto === inexistente.texto, `cabeçalho X-Painel errado não abre (responde como rota inexistente: ${r.status})`);
  r = await req(APEX, 'POST', '/api/admin/planos', { corpo: { nome: 'hack', preco: 0, dias: 9999 }, cookie: A.cookie });
  ok(r.status === 404, `nutricionista não cria plano no painel (${r.status})`);

  // ---------- painel.<domínio>: endereço próprio do painel ----------
  const PAINEL = 'painel.localhost:3000';
  r = await req(PAINEL, 'GET', '/');
  ok(r.status === 200 && /Administração/.test(r.texto) && /noindex/.test(r.headers['x-robots-tag'] || ''), 'painel.<domínio> abre o painel (com noindex)');
  for (const p of ['/entrar.html', '/site', '/index.html', '/portal.html']) {
    r = await req(PAINEL, 'GET', p);
    ok(r.status === 404, `no endereço do painel não existem as páginas do site: ${p} → ${r.status}`);
  }
  r = await req(PAINEL, 'GET', '/api/admin/contas');
  ok(r.status === 401 && /painel de administração/i.test(r.texto), 'no endereço do painel a API pede o login de admin');
  r = await req(PAINEL, 'GET', '/api/admin/contas', { cookie: A.cookie });
  ok(r.status === 401, 'sessão de nutricionista não vale no painel');
  r = await req(PAINEL, 'POST', '/api/admin/entrar', { corpo: { email: 'x@seguranca.test', senha: 'x' }, origem: 'https://site-malicioso.com' });
  ok(r.status === 403, 'CSRF: login do painel vindo de outro site recusado');
  r = await req(A.host, 'GET', '/api/admin/contas');
  ok(r.status !== 200 && !/painel de administração/i.test(r.texto), 'endereço de consultório não abre a API do painel');
  if (CAMINHO) {
    const secreto = { 'X-Painel': CAMINHO };
    r = await req(APEX, 'GET', '/api/admin/contas', { cabecalhos: secreto });
    ok([401, 403].includes(r.status), `com o cabeçalho certo, sem login de admin continua fechado (${r.status})`);
    r = await req(APEX, 'GET', '/api/admin/contas', { cabecalhos: secreto, cookie: A.cookie });
    ok([401, 403].includes(r.status), `com o cabeçalho certo, sessão de nutricionista não vale como admin (${r.status})`);
    r = await req(A.host, 'GET', '/api/admin/contas', { cabecalhos: secreto, cookie: A.cookie });
    ok([401, 403, 404].includes(r.status), `nem pelo endereço de um consultório (${r.status})`);
    r = await req(APEX, 'POST', '/api/admin/entrar', { cabecalhos: secreto, corpo: { email: 'naoexiste@seguranca.test', senha: 'x' } });
    ok(r.status === 401 && !/não existe|não encontrado/i.test(r.texto), 'login do painel com e-mail inexistente não revela se existe');
  } else {
    console.log('(ADMIN_CAMINHO não está no .env: painel desligado; testes com o cabeçalho certo pulados)');
  }

  // ---------- uploads ----------
  r = await api(A, 'PUT', '/api/consultorio/logo', { cru: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'), tipo: 'image/svg+xml' });
  ok(r.status === 400, 'logo em SVG (pode carregar script) recusada');
  r = await api(A, 'PUT', '/api/consultorio/logo', { cru: Buffer.from('<html><script>alert(1)</script></html>'), tipo: 'image/png' });
  ok(r.status === 400, 'logo com cabeçalho PNG mas conteúdo HTML recusada (confere os bytes)');
  r = await api(A, 'PUT', '/api/consultorio/logo', { cru: Buffer.alloc(6 * 1024 * 1024, 1), tipo: 'image/png' });
  ok(recusou(r), `logo maior que 5 MB recusada (${r.status || r.erro})`);
  r = await api(A, 'PUT', '/api/consultorio/logo', { cru: PNG, tipo: 'image/jpeg' });
  ok(r.status === 200, `logo PNG válida aceita, mesmo com o tipo errado no cabeçalho (${r.status || r.erro} ${r.dados?.erro || ''})`);
  r = await req(A.host, 'GET', '/api/publico/logo');
  ok(r.status === 200 && r.headers['content-type'] === 'image/png', `logo servida com o tipo real (${r.headers['content-type']})`);

  r = await api(A, 'POST', '/api/pacientes', { corpo: { nome: 'Paciente A1' } });
  const pA = r.dados.id;
  r = await api(A, 'POST', `/api/pacientes/${pA}/fotos?data=2026-10-01&posicao=frente`, { cru: Buffer.from('GIF89a<script>alert(1)</script>'), tipo: 'image/png' });
  ok(r.status === 400, 'foto com bytes falsos recusada');
  r = await api(A, 'POST', `/api/pacientes/${pA}/fotos?data=2026-10-01&posicao=frente`, { cru: Buffer.from('x'), tipo: 'text/html' });
  ok(r.status === 400, 'foto enviada como text/html recusada');
  r = await api(A, 'POST', `/api/pacientes/${pA}/fotos?data=2026-10-01&posicao=frente&legenda=${encodeURIComponent('<img src=x onerror=alert(1)>')}`, { cru: PNG, tipo: 'image/png' });
  ok(r.status === 201, 'foto PNG válida aceita');
  const fotoA = r.dados?.id;
  r = await api(B, 'GET', `/api/fotos/${fotoA}`);
  ok(r.status === 404, 'outro consultório não abre a foto pelo id');
  r = await api(B, 'POST', `/api/pacientes/${pA}/fotos?data=2026-10-01`, { cru: PNG, tipo: 'image/png' });
  ok(r.status === 404, 'outro consultório não envia foto para paciente alheio');
  r = await api(A, 'GET', `/api/fotos/${fotoA}`);
  ok(r.status === 200 && r.headers['content-type'] === 'image/png' && r.headers['x-content-type-options'] === 'nosniff', 'foto servida como imagem, com nosniff');
  r = await api(A, 'POST', '/api/pacientes', { corpo: { nome: 'x'.repeat(10), observacoes: 'a'.repeat(1_100_000) } });
  ok(recusou(r), `corpo JSON maior que 1 MB recusado (${r.status || r.erro})`);

  // ---------- XSS armazenado: o servidor devolve JSON (nunca HTML) e as telas usam textContent ----------
  const XSS = '<img src=x onerror=alert(1)><script>alert(2)</script>';
  r = await api(A, 'POST', '/api/pacientes', { corpo: { nome: XSS, observacoes: XSS } });
  ok(r.status === 201 && r.dados.nome === XSS, 'texto com HTML é guardado como texto (sem alterar)');
  r = await api(A, 'GET', `/api/pacientes/${r.dados.id}`);
  ok(/application\/json/.test(r.headers['content-type']), 'e volta só em JSON (o navegador não interpreta como página)');
  r = await api(A, 'PUT', '/api/consultorio', { corpo: { nome_consultorio: XSS, cor: 'red;background:url(javascript:alert(1))', site: 'javascript:alert(1)' } });
  ok(r.status === 200 && r.dados.cor === undefined, 'cor do consultório só aceita #rrggbb (sem injetar CSS)');

  // ---------- página do consultório (Ultra) ----------
  r = await api(A, 'PUT', '/api/site', { corpo: { publicado: true, dados: { titulo: 'x' } } });
  ok(r.status === 402, 'sem o plano Ultra, não publica a página');
  // a raiz do endereço do consultório é sempre o site: sem a página própria no ar, o modelo padrão do Ervo
  r = await req(A.host, 'GET', '/');
  ok(/pagina\.js/.test(r.texto), 'sem a página própria, a raiz do consultório mostra o site (modelo padrão)');
  r = await req(A.host, 'GET', '/api/publico/site');
  ok(r.status === 200 && r.dados.padrao === true && r.dados.pagina.blocos.map((b) => b.tipo).join() === 'destaque,contato' && !r.dados.equipe,
    'sem o plano da página, o visitante vê o modelo padrão (só destaque e contato, montados com o cadastro)');
  r = await req(A.host, 'GET', '/api/publico/site', { cookie: A.cookie });
  ok(r.status === 200 && r.dados.equipe === true, 'a equipe logada no próprio endereço recebe o atalho para o sistema');
  r = await req(A.host, 'GET', '/sistema');
  ok(/app\.js/.test(r.texto) && /frame-ancestors 'none'/.test(r.headers['content-security-policy'] || ''), '/sistema serve o sistema (sem poder ser embutido)');
  r = await req(A.host, 'GET', '/sistema/');
  ok(r.status === 301 && r.headers.location === '/sistema', '/sistema/ (com barra) volta para /sistema');
  // cortesia (libera a página) e o plano de 5 acessos, para caber a equipe de teste do modo clínica
  await pool.query(`UPDATE contas SET cortesia = 1, plano_id = (SELECT id FROM planos_assinatura WHERE max_usuarios >= 5 ORDER BY max_usuarios LIMIT 1) WHERE id = $1`, [A.id]);
  // formato antigo (campos soltos) vira blocos; o formato novo é { tema, mensagem_whatsapp, blocos }
  r = await api(A, 'PUT', '/api/site', { corpo: { publicado: true, dados: { titulo: XSS, apresentacao: XSS, servicos: Array.from({ length: 20 }, (_, i) => ({ titulo: `S${i}`, descricao: 'd' })) } } });
  ok(r.status === 200 && r.dados.dados.blocos.find((b) => b.tipo === 'servicos')?.itens.length === 12, 'página publicada (formato antigo convertido em blocos); serviços limitados a 12');
  r = await req(A.host, 'GET', '/api/publico/site');
  ok(r.status === 200 && r.dados.pagina.blocos[0].titulo === XSS && /application\/json/.test(r.headers['content-type']), 'conteúdo público sai em JSON (a página usa textContent)');
  r = await api(A, 'PUT', '/api/site', { corpo: { publicado: true, dados: { tema: 'inventado', blocos: [
    { tipo: 'destaque', titulo: 'ok', variante: 'qualquer', extra: '<script>' }, { tipo: 'script', texto: XSS }, { tipo: 'galeria', imagens: [999999, 'x', -1] },
    ...Array.from({ length: 30 }, () => ({ tipo: 'texto', titulo: 't', texto: 'x' }))] } } });
  const bl = r.dados?.dados?.blocos || [];
  ok(r.status === 200 && r.dados.dados.tema === 'classico' && bl.length === 24 && !bl.some((b) => b.tipo === 'script')
    && bl[0].variante === 'cartao' && !('extra' in bl[0]) && bl[1].tipo === 'galeria' && bl[1].imagens.length === 0,
  'blocos: tipo e campo inventados somem, variante/tema fora da lista voltam ao padrão, até 24 blocos, imagem que não é da conta sai');
  r = await req(A.host, 'GET', '/api/publico/site/imagem/1');
  ok(r.status === 404, 'imagem que a página não usa não é servida no endereço público');
  r = await req(A.host, 'GET', '/pagina.html');
  ok(/frame-ancestors 'self'/.test(r.headers['content-security-policy'] || '') && r.headers['x-frame-options'] === 'SAMEORIGIN', 'pagina.html só pode ser embutida no próprio endereço (prévia do construtor)');
  r = await req(A.host, 'GET', '/index.html');
  ok(/frame-ancestors 'none'/.test(r.headers['content-security-policy'] || '') && r.headers['x-frame-options'] === 'DENY', 'o resto do sistema continua sem poder ser embutido');
  r = await req(A.host, 'GET', '/');
  ok(/pagina\.js/.test(r.texto), 'com Ultra/cortesia e publicada, a raiz mostra a página');
  r = await req(B.host, 'GET', '/api/publico/site?previa=1', { cookie: A.cookie });
  ok(r.status === 401 || r.status === 404, `sessão de A não abre a prévia no endereço de B (${r.status})`);
  r = await req(B.host, 'GET', '/api/publico/site?previa=1');
  ok(r.status === 401, 'prévia sem login recusada');
  // editor visual: tamanho/aparência de cada bloco só em degraus da lista (nada de px livre, HTML ou chave inventada)
  r = await api(A, 'PUT', '/api/site', { corpo: { publicado: true, dados: { tema: 'pastel', blocos: [
    { tipo: 'passos', titulo: 'x', itens: [{ titulo: 'a' }], estilo: { largura: 'cheia', espaco: '999px', fundo: '<script>', colunas: 3, inventado: 'x' } }] } } });
  const estiloSalvo = r.dados?.dados?.blocos?.[0]?.estilo;
  ok(r.status === 200 && r.dados.dados.tema === 'salvia' && r.dados.dados.blocos[0].tipo === 'passos' && JSON.stringify(estiloSalvo) === '{"largura":"cheia","colunas":"3"}',
    `estilo do bloco: só degraus da lista; visual que saiu vira o parecido (${r.dados?.dados?.tema} ${JSON.stringify(estiloSalvo)})`);
  r = await api(A, 'GET', '/api/site/modelos');
  ok(r.status === 200 && r.dados.length === 6 && r.dados.every((m) => m.blocos.length && m.tema && m.blocos.every((bl) => bl.id && bl.estilo)), 'os 6 modelos de página inteira chegam já filtrados');
  // camadas livres e fundo do bloco: só tipos da lista, números com limite, cor #rrggbb ou do visual, link http(s),
  // ids únicos; imagem que não é da conta sai; nada de CSS, HTML ou chave inventada
  const camadas = [
    { id: 'abcd', tipo: 'texto', texto: XSS, x: 9999, y: -9999, tamanho: 'abc', cor: 'red;background:url(//x)', fonte: 'Comic', nivel: 'x', inventado: '<b>', fundo: { tipo: 'cor', cor1: 'expression(1)' } },
    { id: 'abcd', tipo: 'botao', texto: 'ok', acao: 'link', link: 'javascript:alert(1)' },
    { tipo: 'botao', texto: 'ok', acao: 'link', link: 'https://exemplo.test/a b"><script>' },
    { tipo: 'forma', forma: 'hexagono', preenchimento: { tipo: 'gradiente', cor1: 'marca', cor2: '#ABCDEF', angulo: 720 }, desfoque: 999 },
    { tipo: 'script', texto: XSS },
    { tipo: 'galeria', imagens: [999999, 'x', -5, 2 ** 40] },
    { tipo: 'imagem', imagem: 999999, raio: -3 },
  ];
  r = await api(A, 'PUT', '/api/site', { corpo: { publicado: true, dados: { tema: 'clara', blocos: [
    { tipo: 'livre', estilo: { altura: 'gg', tinta: 'clara', altura2: 'x' }, fundo: { tipo: 'imagem', imagem: 999999, escurecer: 500, cor1: 'red;x', foco: 'lado' }, camadas },
    { tipo: 'sobre', titulo: 'x', camadas: Array.from({ length: 60 }, (_, i) => ({ tipo: 'forma', x: i })) },
    { tipo: 'planos', itens: [{ nome: 'P', destaque: 'sim', inventado: 1 }, { nome: 'Q', destaque: true }] },
    { tipo: 'paraquem', itens: [{ titulo: 'a', icone: '<svg onload=alert(1)>' }, { titulo: 'b', icone: 'coracao' }] },
    { tipo: 'equipe', itens: [{ nome: 'N', imagem: 999999 }] }] } } });
  const [livre, sobreCamadas, planosB, paraquemB, equipeB] = r.dados?.dados?.blocos || [];
  const [ct, cb1, cb2, cf, cg, ci] = livre?.camadas || [];
  ok(r.status === 200 && r.dados.dados.tema === 'mare' && JSON.stringify(livre?.estilo) === '{"altura":"gg","tinta":"clara"}'
    && livre.fundo?.tipo === 'imagem' && livre.fundo.imagem === null && livre.fundo.escurecer === 90 && livre.fundo.cor1 === '#2f8f5b' && livre.fundo.foco === 'centro',
  'fundo do bloco: foto que não é da conta sai, escurecer até 90%, cor e foco inválidos voltam ao padrão');
  ok(livre?.camadas.length === 6 && ct.texto === XSS && ct.x === 150 && ct.y === -50 && ct.tamanho === 24 && ct.cor === null && ct.fonte === 'padrao'
    && ct.nivel === 'frente' && !('inventado' in ct) && ct.fundo.cor1 === 'marca' && ct.id !== cb1.id,
  'camadas: tipo inventado some, números no limite, cor/fonte/nível fora da lista voltam ao padrão, ids únicos (texto fica como texto puro)');
  ok(cb1?.link === '' && cb2?.link === '' && cf?.forma === 'retangulo' && cf.preenchimento.cor2 === '#abcdef' && cf.preenchimento.angulo === 360 && cf.desfoque === 60
    && cg?.imagens.length === 0 && ci?.imagem === null && ci.raio === 0,
  'camadas: link só http(s) sem aspas/espaço, forma fora da lista vira retângulo, imagens que não são da conta saem');
  ok(sobreCamadas?.camadas.length === 40, 'até 40 camadas por bloco');
  ok(planosB?.itens[0].destaque === false && planosB.itens[1].destaque === true && !('inventado' in planosB.itens[0])
    && paraquemB?.itens[0].icone === 'folha' && paraquemB.itens[1].icone === 'coracao' && equipeB?.itens[0].imagem === null,
  'blocos novos: sim/não só true, ícone fora da lista vira o padrão, foto de item que não é da conta sai');
  r = await req(A.host, 'GET', '/api/publico/site/imagem/999999');
  ok(r.status === 404, 'a foto de capa recusada não é servida');
  const membroNutri = await membro(A, 'nutricionista', 'Nutri Teste');
  const membroSec = await membro(A, 'secretaria', 'Sec Teste');
  r = await api(membroNutri, 'PUT', '/api/site', { corpo: { publicado: false, dados: {} } });
  ok(r.status === 403, 'nutricionista (sem ser a responsável) não edita a página');
  r = await api(membroSec, 'PUT', '/api/site', { corpo: { publicado: false, dados: {} } });
  ok(r.status === 403, 'secretária não edita a página');
  r = await api(A, 'PUT', '/api/site', { corpo: { publicado: true, dados: { titulo: 'ok' } }, origem: 'https://site-malicioso.com' });
  ok(r.status === 403, 'CSRF: publicar a página vindo de outro site é recusado');

  // ---------- modo clínica: cada nutricionista vê só os próprios pacientes ----------
  const nutri2 = await membro(A, 'nutricionista', 'Nutri Dois');
  r = await api(A, 'PUT', '/api/conta/modo-clinica', { corpo: { ativo: true } });
  ok(r.status === 200 && r.dados.ativo, 'responsável liga o modo clínica');
  r = await api(membroNutri, 'PUT', '/api/conta/modo-clinica', { corpo: { ativo: false } });
  ok(r.status === 403, 'nutricionista comum não desliga o modo clínica');
  r = await api(membroNutri, 'POST', '/api/pacientes', { corpo: { nome: 'Paciente da Nutri 1' } });
  const p1 = r.dados.id;
  ok(r.status === 201 && r.dados.nutricionista_id === membroNutri.id, 'paciente criado pela nutri 1 fica com ela');
  r = await api(membroNutri, 'POST', `/api/pacientes/${p1}/avaliacoes`, { corpo: { data: '2026-10-01', peso: 70, altura: 165 } });
  const av1 = r.dados?.id;
  r = await api(nutri2, 'GET', `/api/pacientes/${p1}`);
  ok(r.status === 404, 'nutri 2 não abre o paciente da nutri 1 pelo id');
  r = await api(nutri2, 'GET', `/api/avaliacoes/${av1}`);
  ok(r.status === 404, 'nutri 2 não abre a avaliação da nutri 1 pelo id');
  r = await api(nutri2, 'GET', `/api/pacientes/${p1}/doc/anamnese`);
  ok(r.status === 404, 'nutri 2 não abre a anamnese do paciente da nutri 1');
  r = await api(nutri2, 'PUT', `/api/pacientes/${p1}`, { corpo: { nome: 'roubado', nutricionista_id: nutri2.id } });
  ok(r.status === 404, 'nutri 2 não altera nem "puxa" o paciente da nutri 1');
  r = await api(nutri2, 'POST', '/api/pacientes', { corpo: { nome: 'Teste atribuição', nutricionista_id: membroNutri.id } });
  ok(r.status === 201 && r.dados.nutricionista_id === nutri2.id, 'nutri comum não cria paciente em nome de outra');
  r = await api(nutri2, 'GET', '/api/pacientes');
  ok(r.status === 200 && !r.dados.some((p) => p.id === p1), 'lista da nutri 2 sem os pacientes da nutri 1');
  r = await api(nutri2, 'GET', '/api/agenda?de=2026-01-01&ate=2027-12-31');
  ok(r.status === 200, 'agenda da nutri 2 abre');
  r = await api(A, 'GET', `/api/pacientes/${p1}`);
  ok(r.status === 200, 'a responsável vê todos os pacientes');
  r = await api(membroSec, 'GET', `/api/pacientes/${p1}`);
  ok(r.status === 200, 'a secretária vê o cadastro (sem dados clínicos)');
  r = await api(membroSec, 'GET', `/api/pacientes/${p1}/avaliacoes`);
  ok(r.status === 403, 'a secretária não vê avaliações');

  // plano de outra nutricionista não pode ser vinculado a um atendimento (a FK passa por fora da RLS)
  r = await api(membroNutri, 'POST', `/api/pacientes/${p1}/planos`, { corpo: { titulo: 'Plano da nutri 1', data: '2026-10-01', refeicoes: [] } });
  const plano1 = r.dados?.id;
  ok(r.status === 201, 'nutri 1 cria plano para o paciente dela');
  r = await api(nutri2, 'POST', '/api/pacientes', { corpo: { nome: 'Paciente da Nutri 2' } });
  const p2 = r.dados.id;
  r = await api(nutri2, 'POST', `/api/pacientes/${p2}/atendimentos`, { corpo: { data: '2026-10-02', queixas: 'x', plano_id: plano1 } });
  ok(r.status === 400, `nutri 2 não vincula o plano do paciente da nutri 1 ao atendimento dela (${r.status})`);
  r = await api(B, 'GET', `/api/planos/${plano1}`);
  ok(r.status === 404, 'outro consultório não abre o plano pelo id');

  // receitas: texto com HTML fica como texto e sai só em JSON
  r = await api(A, 'POST', '/api/receitas', { corpo: { titulo: XSS, preparo: XSS, ingredientes: [] } });
  ok(r.status === 201 && r.dados.titulo.includes('<img') && /application\/json/.test(r.headers['content-type']), 'receita com HTML no título/preparo guardada como texto, devolvida em JSON');
  r = await api(B, 'GET', `/api/receitas/${r.dados?.id}`);
  ok(r.status === 404, 'outro consultório não abre a receita pelo id');
  r = await api(membroSec, 'POST', '/api/receitas', { corpo: { titulo: 'da secretária' } });
  ok(r.status === 403, 'secretária não cria receita');

  // modelos de refeição: biblioteca da conta, só nutricionistas; HTML vira texto; outro consultório não vê nem mexe
  r = await api(A, 'POST', '/api/modelos-refeicao', { corpo: { titulo: XSS, itens: [{ alimento_id: 1, nome: XSS, qtd: 100, medida: XSS }] } });
  const modeloRef = r.dados?.id;
  ok(r.status === 201 && r.dados.titulo.includes('<img') && /application\/json/.test(r.headers['content-type']), 'modelo de refeição com HTML guardado como texto, devolvido em JSON');
  r = await api(A, 'POST', '/api/modelos-refeicao', { corpo: { titulo: 'só lixo', itens: [{ foo: 1 }, 'x', null] } });
  ok(r.status === 400, 'modelo de refeição sem item válido recusado');
  r = await req(A.host, 'GET', '/api/modelos-refeicao');
  ok(r.status === 401, `modelos de refeição sem login: 401 (${r.status})`);
  r = await api(membroSec, 'GET', '/api/modelos-refeicao');
  ok(r.status === 403, `secretária não vê modelos de refeição (${r.status})`);
  r = await api(B, 'GET', '/api/modelos-refeicao');
  ok(r.status === 200 && !r.dados.some((m) => m.id === modeloRef), 'outro consultório não vê o modelo de refeição na lista');
  r = await api(B, 'PUT', `/api/modelos-refeicao/${modeloRef}`, { corpo: { titulo: 'invadido' } });
  ok(r.status === 404, `outro consultório não renomeia o modelo de refeição (${r.status})`);
  r = await api(B, 'DELETE', `/api/modelos-refeicao/${modeloRef}`);
  ok(r.status === 404, `outro consultório não apaga o modelo de refeição (${r.status})`);
  r = await api(A, 'GET', '/api/modelos-refeicao');
  ok(r.status === 200 && r.dados.find((m) => m.id === modeloRef)?.titulo === XSS, 'o modelo de refeição continua intacto na conta dona');
} finally {
  for (const id of contas) await pool.query('DELETE FROM contas WHERE id = $1', [id]);
  await pool.end();
}
console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo.');
process.exit(falhas ? 1 : 0);
