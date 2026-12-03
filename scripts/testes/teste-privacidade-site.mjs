// Privacidade do site do consultório (servidor ligado em 127.0.0.1:3000): o modelo padrão do site do consultório não pode expor contatos nem entrar no Google;
// depois de publicar a página, os contatos aparecem (escolha da pessoa).
import http from 'node:http';
process.loadEnvFile(new URL('../../.env', import.meta.url));
const { pool, comConta, query } = await import('../../src/db.js');
let falhas = 0;
const ok = (c, m) => { console.log(`${c ? 'OK    ' : 'FALHOU'} ${m}`); if (!c) falhas++; };
const req = (host, caminho) => new Promise((resolve) => {
  http.get({ host: '127.0.0.1', port: 3000, path: caminho, agent: false, headers: { Host: host } }, (res) => {
    const p = []; res.on('data', (c) => p.push(c));
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, texto: Buffer.concat(p).toString('utf8') }));
  }).on('error', () => resolve({ status: 0, headers: {}, texto: '' }));
});
const slug = `priv-${Date.now().toString(36)}`, host = `${slug}.localhost:3000`;
const SEGREDOS = ['Rua das Flores, 123', '11987654321', 'contato@privado.test', 'CRN-3 99999'];
let conta;
try {
  conta = (await pool.query(`INSERT INTO contas (nome, slug, teste_ate, plano_id) VALUES ('Teste Privacidade', $1, CURRENT_DATE + 14,
    (SELECT id FROM planos_assinatura WHERE ativo = 1 ORDER BY ordem, id LIMIT 1)) RETURNING id`, [slug])).rows[0].id;
  await comConta(conta, () => query(`INSERT INTO ajustes (chave, valor) VALUES ('consultorio', $1) ON CONFLICT (conta_id, chave) DO UPDATE SET valor = excluded.valor`,
    [JSON.stringify({ nome_consultorio: 'Consultório Privado', nutricionista: 'Ana Teste', crn: 'CRN-3 99999', endereco: 'Rua das Flores, 123',
      whatsapp: '11987654321', telefone: '11987654321', email: 'contato@privado.test', especializacao: 'Nutrição clínica' })]));

  // ---- sem publicar: modelo padrão ----
  let r = await req(host, '/api/publico/site');
  const c = r.texto;
  ok(r.status === 200 && /Consultório Privado/.test(c), 'modelo padrão responde com o nome do consultório');
  ok(!SEGREDOS.some((s) => c.includes(s)), 'API pública do modelo padrão NÃO traz endereço, telefone, e-mail nem CRN');
  r = await req(host, '/');
  ok(r.status === 200 && /noindex/.test(String(r.headers['x-robots-tag'] || '')), 'raiz do consultório (modelo padrão) sai com noindex');
  ok(!SEGREDOS.some((s) => r.texto.includes(s)), 'HTML da raiz (meta tags e schema) sem contatos');
  r = await req(host, '/robots.txt');
  ok(/Disallow: \/\s*$/.test(r.texto) && !/Allow: \/\$/.test(r.texto), 'robots.txt do modelo padrão bloqueia tudo');
  r = await req(host, '/sitemap.xml');
  ok(r.status === 404, 'sitemap.xml do modelo padrão não existe (404)');

  // ---- publicado: a pessoa escolheu mostrar ----
  await comConta(conta, () => query(`INSERT INTO sites_consultorio (conta_id, dados, publicado) VALUES ($1, $2, 1)
    ON CONFLICT (conta_id) DO UPDATE SET dados = excluded.dados, publicado = 1`,
    [conta, JSON.stringify({ tema: 'mare', blocos: [{ tipo: 'destaque', variante: 'cartao', titulo: 'Bem-vinda', subtitulo: 'Atendimento', mostrar_whatsapp: true },
      { tipo: 'contato', variante: 'colunas', titulo: 'Contato', horarios: '', endereco: '', mostrar_contatos: true }] })]));
  // plano com o recurso "site" para poder publicar
  await pool.query(`UPDATE contas SET plano_id = (SELECT id FROM planos_assinatura WHERE recursos::text LIKE '%"site": true%' OR recursos::text LIKE '%"site":true%' ORDER BY id LIMIT 1) WHERE id = $1`, [conta]);
  r = await req(host, '/api/publico/site');
  const publicado = JSON.parse(r.texto || '{}');
  if (publicado.padrao === false) {
    ok(publicado.consultorio?.email === 'contato@privado.test', 'página PUBLICADA mostra os contatos (escolha da pessoa)');
    r = await req(host, '/');
    ok(!/noindex/.test(String(r.headers['x-robots-tag'] || '')), 'página publicada pode ir para o Google');
  } else console.log('(pulado: nenhum plano local com o recurso "site" para testar a página publicada)');
} finally {
  if (conta) await pool.query('DELETE FROM contas WHERE id = $1', [conta]);
  await pool.end();
}
console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
process.exitCode = falhas ? 1 : 0;
