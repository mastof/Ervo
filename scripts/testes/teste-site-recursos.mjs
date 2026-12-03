// Página do consultório: recursos que vieram do PageCraft (paletas, pares de fonte, realce, movimento, textura,
// ícones soltos e seções prontas). Confere que o servidor só aceita valores das listas e que o ícone vem sempre da
// biblioteca (nunca do SVG que o navegador mandou). Precisa do servidor local em 127.0.0.1:3000.
// node scripts/testes/teste-site-recursos.mjs      (MANTER=1 deixa a conta de teste para olhar no navegador)
import http from 'node:http';
import fs from 'node:fs';
process.loadEnvFile(new URL('../../.env', import.meta.url));
const { pool } = await import('../../src/db.js');
let falhas = 0;
const ok = (c, m) => { if (!c) falhas++; console.log(`${c ? 'OK    ' : 'FALHOU'} ${m}`); };
function req(host, metodo, caminho, corpo, cookie) {
  return new Promise((resolve, reject) => {
    const dados = corpo ? JSON.stringify(corpo) : null;
    const r = http.request({ host: '127.0.0.1', port: 3000, method: metodo, path: caminho, headers: {
      Host: host, 'User-Agent': 'teste-site-recursos', ...(dados ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(dados) } : {}),
      ...(metodo !== 'GET' ? { Origin: `http://${host}` } : {}), ...(cookie ? { Cookie: cookie } : {}),
    } }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => { let j = null; try { j = JSON.parse(b); } catch { /* */ } resolve({ status: res.statusCode, dados: j, texto: b, headers: res.headers, cookie: res.headers['set-cookie']?.[0]?.split(';')[0] }); }); });
    r.on('error', reject); if (dados) r.write(dados); r.end();
  });
}
const t = Date.now().toString(36), slug = `recursos-${t}`, H = `${slug}.localhost:3000`, email = `recursos${t}@ervo.test`, senha = 'senhaTeste1';
const manter = process.env.MANTER === '1';
try {
  // cadastro com o código do e-mail (sem SMTP no local, o e-mail fica em data/emails)
  await req('localhost:3000', 'POST', '/api/auth/codigo-cadastro', { email });
  const pasta = new URL('../../data/emails/', import.meta.url);
  const arqs = fs.readdirSync(pasta).filter((f) => f.includes(email)).sort();
  const txt = arqs.length ? fs.readFileSync(new URL(arqs.at(-1), pasta), 'utf8') : '';
  const codigo = (txt.match(/(\d{6}) é o seu código/) || txt.match(/Código:\s*(\d{6})/) || [])[1] || [...txt.matchAll(/>\s*(\d)\s*</g)].map((m) => m[1]).join('').slice(0, 6);
  let r = await req('localhost:3000', 'POST', '/api/auth/criar-conta', { consultorio: 'Teste Recursos Site', nome: 'Nutri Teste', email, senha, aceite: true, endereco: slug, codigo });
  ok([200, 201].includes(r.status) && r.dados?.redirecionar, `conta de teste criada (${r.status} ${r.dados?.erro || ''})`);
  const cont = new URL(r.dados.redirecionar);
  const cookie = (await req(H, 'GET', cont.pathname + cont.search)).cookie;
  const conta = (await pool.query('SELECT id FROM contas WHERE slug = $1', [slug])).rows[0];
  const plano = (await pool.query("SELECT id FROM planos_assinatura WHERE recursos::jsonb ->> 'site' = 'true' ORDER BY id LIMIT 1")).rows[0];
  await pool.query('UPDATE contas SET plano_id = $1, cortesia = 1 WHERE id = $2', [plano?.id ?? null, conta.id]);

  // seções prontas
  r = await req(H, 'GET', '/api/site/secoes', null, cookie);
  const secoes = r.dados?.secoes || [];
  ok(r.status === 200 && r.dados.prateleiras.length >= 6 && secoes.length >= 30 && secoes.every((s) => s.bloco?.id && s.bloco.tipo && s.prateleira),
    `seções prontas chegam filtradas (${secoes.length} em ${r.dados?.prateleiras?.length} prateleiras)`);
  const comIcone = secoes.flatMap((s) => s.bloco.camadas || []).filter((c) => c.tipo === 'icone');
  ok(comIcone.length > 0 && comIcone.every((c) => c.svg && /^<(path|circle|rect|line|polyline|polygon|ellipse)/.test(c.svg)), 'ícones das seções prontas trazem o desenho da biblioteca');
  const textos = JSON.stringify(secoes);
  ok(!/@[a-z0-9_]{3,}/i.test(textos.replace(/"svg":"[^"]*"/g, '')), 'seções prontas sem nenhum perfil (@) de terceiros');

  // página com os recursos novos, misturados com valores inventados
  const XSS = '<img src=x onerror=alert(1)>';
  const dados = {
    tema: 'mare', cores: { marca: '#0f766e', acento: '#0369a1', tinta: '#134e4a', fundo: '#f0fdfa', superficie: '#ffffff', suave: '#e3f5f1' }, paleta: 'petroleo',
    fontes: 'elegante', realce: 'grifo',
    blocos: [
      { tipo: 'destaque', titulo: 'Oi', estilo: { entrada: 'subir', textura: 'pontos', inventado: 'x' } },
      { tipo: 'numeros', itens: [{ valor: '120', rotulo: 'pacientes' }], estilo: { contar: 'sim', entrada: 'voar' } },
      { tipo: 'livre', estilo: { altura: 'm' }, camadas: [
        { tipo: 'icone', icone: 'apple', svg: `<script>alert(1)</script>${XSS}`, cor: 'acento', traco: 9, entrada: 'zoom', atraso: 99999, passar: 'girar', continuo: 'flutuar' },
        { tipo: 'icone', icone: 'nao-existe-este', svg: '<path d="M0 0"/>' },
        { tipo: 'texto', texto: 'Olá', texto_entrada: 'palavras', entrada: 'inventada', continuo: 'explodir' },
        { tipo: 'forma', forma: 'circulo', texto_entrada: 'letras' },
      ] },
    ],
  };
  r = await req(H, 'PUT', '/api/site', { publicado: true, dados }, cookie);
  const p = r.dados?.dados;
  ok(r.status === 200 && p, 'página com os recursos novos salva e publicada');
  ok(p?.cores?.marca === '#0f766e' && p.paleta === 'petroleo' && p.fontes === 'elegante' && p.realce === 'grifo', 'paleta, par de fontes e realce gravados');
  const [d0, n0, l0] = p?.blocos || [];
  ok(JSON.stringify(d0?.estilo) === '{"entrada":"subir","textura":"pontos"}', `estilo: entrada e textura da lista; chave inventada sai (${JSON.stringify(d0?.estilo)})`);
  ok(JSON.stringify(n0?.estilo) === '{"contar":"sim"}', `números: "contar" fica, entrada fora da lista sai (${JSON.stringify(n0?.estilo)})`);
  const ic = l0?.camadas?.find((c) => c.tipo === 'icone');
  ok(l0?.camadas?.filter((c) => c.tipo === 'icone').length === 1, 'ícone que não existe na biblioteca some');
  ok(ic && !/script|onerror|<img/i.test(ic.svg) && /^<(path|circle|rect|line|polyline|polygon|ellipse)/.test(ic.svg), 'o SVG do ícone vem da biblioteca, não do que foi mandado');
  ok(ic && ic.traco === 3 && ic.atraso === 3000 && ic.entrada === 'zoom' && ic.passar === 'girar' && ic.continuo === 'flutuar' && ic.cor === 'acento', 'ícone: números com limite, movimento da lista');
  const tx = l0?.camadas?.find((c) => c.tipo === 'texto');
  ok(tx && tx.texto_entrada === 'palavras' && !('entrada' in tx) && !('continuo' in tx), 'texto: entrada aos pedaços fica; movimento inventado sai');
  const fm = l0?.camadas?.find((c) => c.tipo === 'forma');
  ok(fm && !('texto_entrada' in fm), 'forma não tem entrada de texto');

  // cores e fontes fora da lista
  r = await req(H, 'PUT', '/api/site', { publicado: true, dados: { ...dados, cores: { ...dados.cores, marca: 'red;background:url(//x)' }, paleta: '<b>', fontes: 'Comic Sans', realce: 'piscar' } }, cookie);
  const q = r.dados?.dados;
  ok(r.status === 200 && !q.cores && !q.paleta && !q.fontes && !q.realce, 'paleta com cor inválida, fonte e realce fora da lista: nada é gravado (vale o visual)');
  r = await req(H, 'PUT', '/api/site', { publicado: true, dados: { ...dados, realce: 'cor' } }, cookie);
  ok(r.status === 200 && !('realce' in r.dados.dados), 'realce "só a cor" é o padrão (não é gravado)');

  // página pública
  r = await req(H, 'GET', '/api/publico/site');
  ok(r.status === 200 && r.dados.pagina.fontes === 'elegante' && r.dados.pagina.blocos[2].camadas.some((c) => c.tipo === 'icone' && c.svg), 'a página pública recebe fontes, cores e ícones');
  r = await req(H, 'GET', '/');
  ok(/fontes\/fontes\.css\?v=/.test(r.texto), 'a página do consultório carrega as fontes próprias (com versão)');
  r = await req(H, 'GET', '/fontes/playfair-display.woff2');
  ok(r.status === 200 && r.headers['content-type'] === 'font/woff2', 'arquivo de fonte servido como font/woff2 (mesma origem, CSP font-src self)');
  r = await req(H, 'GET', '/icones/lucide.json');
  ok(r.status === 200 && /application\/json/.test(r.headers['content-type']), 'biblioteca de ícones servida');

  if (manter) console.log(`\nConta mantida para o navegador: http://${H}/entrar.html  ·  ${email} / ${senha}`);
} finally {
  if (!manter) await pool.query("DELETE FROM contas WHERE nome = 'Teste Recursos Site'");
  await pool.end();
}
console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
process.exit(falhas ? 1 : 0);
