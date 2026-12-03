// Importar pacientes de planilha (src/importar.js): simular não grava; novos e atualizados; quem já existe é achado
// por CPF, e-mail (sem diferenciar maiúsculas) ou nome + nascimento; o que já está no Ervo não é apagado; peso/altura
// viram avaliação (altura em metros vira cm); consultas sem duplicar; reimportar não duplica; limites e permissões.
// Cria a conta direto no banco e apaga no fim. Servidor local em 127.0.0.1:3000 (subdomínios ligados).
import http from 'node:http';
process.loadEnvFile(new URL('../../.env', import.meta.url));
const { pool } = await import('../../src/db.js');
const { hashSenha } = await import('../../src/auth.js');

let falhas = 0;
const ok = (c, m) => { console.log(`${c ? 'OK    ' : 'FALHOU'} ${m}`); if (!c) falhas++; };
const t = Date.now().toString(36), slug = `imp-${t}`, H = `${slug}.localhost:3000`;
function req(metodo, caminho, corpo, cookie) {
  return new Promise((resolve, reject) => {
    const dados = corpo !== undefined ? Buffer.from(JSON.stringify(corpo)) : null;
    const r = http.request({ host: '127.0.0.1', port: 3000, agent: false, method: metodo, path: caminho, headers: {
      Host: H, ...(dados ? { 'Content-Type': 'application/json', 'Content-Length': dados.length } : {}),
      ...(metodo !== 'GET' ? { Origin: `http://${H}` } : {}), ...(cookie ? { Cookie: cookie } : {}),
    } }, (res) => {
      let b = ''; res.on('data', (c) => { b += c; });
      res.on('end', () => { let j = {}; try { j = JSON.parse(b); } catch { /* vazio */ } resolve({ status: res.statusCode, dados: j, cookie: res.headers['set-cookie']?.[0]?.split(';')[0] }); });
    });
    r.on('error', reject); if (dados) r.write(dados); r.end();
  });
}
let contaId;
// consultas diretas às tabelas com RLS: na conexão, com a conta definida
async function naConta(sql, params = []) {
  const c = await pool.connect();
  try { await c.query("SELECT set_config('app.conta_id', $1, false), set_config('app.ver_todos_pac', 'on', false)", [String(contaId)]); return (await c.query(sql, params)).rows; } finally { await c.query('RESET ALL'); c.release(); }
}
try {
  contaId = (await pool.query(`INSERT INTO contas (nome, slug, teste_ate, cortesia, plano_id) VALUES ('Teste Importar', $1, CURRENT_DATE + 7, 1,
    (SELECT id FROM planos_assinatura ORDER BY coalesce(max_usuarios, 999) DESC, ativo DESC, ordem LIMIT 1)) RETURNING id`, [slug])).rows[0].id;
  await pool.query(`INSERT INTO usuarios (conta_id, nome, email, senha_hash, papel) VALUES ($1, 'Dona', $2, $3, 'dono')`, [contaId, `dona-${t}@importar.test`, await hashSenha('senhaTeste1')]);
  const C = (await req('POST', '/api/auth/entrar', { email: `dona-${t}@importar.test`, senha: 'senhaTeste1' })).cookie;
  const api = (m, p, c) => req(m, p, c, C);
  const carla = (await api('POST', '/api/pacientes', { nome: 'Carla Antiga', cpf: '52998224725', observacoes: 'anotação que fica' })).dados;

  const hoje = new Date(); const futuro = new Date(hoje.getTime() + 10 * 86400000).toISOString().slice(0, 10);
  const linhas = [
    { nome: 'Carla Nova', cpf: '529.982.247-25', sexo: 'Feminino', telefone: '(19) 99999-1111', peso: '71,2', altura: '1,62', ultima_consulta: '2026-09-10' },
    { nome: 'Débora', cpf: '111.111.111-11', data_nascimento: '1990-02-31', email: 'debora@' },
    { nome: 'Ana Imp', email: 'ana.imp@exemplo.test', sexo: 'female', peso: '68.4', altura: '165', proxima_consulta: futuro, proxima_hora: '14h30' },
    { nome: 'Ana Imp', email: 'ANA.IMP@exemplo.test' }, // a mesma pessoa duas vezes na planilha
    { cpf: '123' }, // sem nome
  ];
  let r = await api('POST', '/api/importar/pacientes', { linhas, simular: true });
  ok(r.status === 200 && r.dados.simulado && r.dados.novos === 2 && r.dados.atualizados === 2 && r.dados.erros === 1, `simulação: 2 novos, 2 atualizados (Carla e a Ana repetida), 1 erro (${JSON.stringify([r.dados.novos, r.dados.atualizados, r.dados.erros])})`);
  ok((await naConta('SELECT count(*)::int AS n FROM pacientes'))[0].n === 1, 'simular não grava nada');
  ok(r.dados.resultado[1].avisos.some((a) => /CPF/.test(a)) && r.dados.resultado[1].avisos.some((a) => /nascimento/.test(a)), 'CPF e data inválidos são ignorados com aviso (a linha entra)');

  r = await api('POST', '/api/importar/pacientes', { linhas, simular: false });
  ok(r.status === 200 && r.dados.novos === 2 && r.dados.atualizados >= 1, `importação gravada (${r.dados.novos} novos, ${r.dados.atualizados} atualizados)`);
  const c2 = (await api('GET', `/api/pacientes/${carla.id}`)).dados;
  ok(c2.nome === 'Carla Nova' && c2.sexo === 'F' && c2.telefone === '(19) 99999-1111' && c2.observacoes === 'anotação que fica', 'quem já existe é atualizado só com o que veio (a anotação continua)');
  const av = await naConta('SELECT p.nome, a.peso, a.altura, a.data FROM avaliacoes a JOIN pacientes p ON p.id = a.paciente_id ORDER BY p.nome');
  ok(av.length === 2 && av.find((a) => a.nome === 'Carla Nova')?.altura === 162 && av.find((a) => a.nome === 'Carla Nova')?.data === '2026-09-10' && av.find((a) => a.nome === 'Ana Imp')?.altura === 165,
    'peso + altura viram avaliação (1,62 m → 162 cm; data da última consulta)');
  const cs = await naConta('SELECT status, hora FROM consultas ORDER BY data');
  ok(cs.length === 2 && cs[0].status === 'realizada' && cs[1].status === 'agendada' && cs[1].hora === '14:30', 'última consulta (realizada) e próxima (agendada, 14h30) na agenda');

  r = await api('POST', '/api/importar/pacientes', { linhas, simular: false });
  const contagem = async (tab) => (await naConta(`SELECT count(*)::int AS n FROM ${tab}`))[0].n;
  ok(r.dados.novos === 0 && await contagem('pacientes') === 3 && await contagem('avaliacoes') === 2 && await contagem('consultas') === 2, 'importar de novo não duplica pacientes, avaliações nem consultas');

  r = await api('POST', '/api/importar/pacientes', { linhas: Array.from({ length: 501 }, (_, i) => ({ nome: `X${i}` })), simular: true });
  ok(r.status === 400, 'mais de 500 linhas por pedido é recusado');
  r = await req('POST', '/api/importar/pacientes', { linhas: [{ nome: 'x' }], simular: true });
  ok(r.status === 401, 'sem login: recusado');
  const sec = (await api('POST', '/api/equipe', { nome: 'Sec', email: `sec-${t}@importar.test`, papel: 'secretaria' })).dados;
  let ck = (await req('POST', '/api/auth/entrar', { email: `sec-${t}@importar.test`, senha: sec.senha_provisoria })).cookie;
  const tr = await req('POST', '/api/auth/senha', { atual: sec.senha_provisoria, nova: 'senhaNova123' }, ck);
  if (tr.cookie) ck = tr.cookie;
  r = await req('POST', '/api/importar/pacientes', { linhas: [{ nome: 'x' }], simular: true }, ck);
  ok(r.status === 403, 'secretária não importa (só a responsável)');
} finally {
  if (contaId) await pool.query('DELETE FROM contas WHERE id = $1', [contaId]);
  await pool.end();
}
console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
process.exit(falhas ? 1 : 0);
