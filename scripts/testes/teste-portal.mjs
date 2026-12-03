// Portal do paciente: convite, senha, dados compartilhados, isolamento e permissões
process.loadEnvFile(new URL('../../.env', import.meta.url));
const { pool } = await import('../../src/db.js');
const BASE = 'http://127.0.0.1:3000';
const cliente = () => { let cookie = ''; return async (metodo, url, corpo) => {
  const r = await fetch(BASE + url, { method: metodo, headers: { 'Content-Type': 'application/json', Origin: BASE, ...(cookie ? { Cookie: cookie } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return { status: r.status, dados: await r.json().catch(() => null) };
}; };
const ok = (c, m) => console.log(`${c ? 'OK    ' : 'FALHOU'} ${m}`);
const contas = [];
const t = Date.now();
try {
  const A = cliente(), B = cliente(), S = cliente(), P = cliente(), Q = cliente();
  contas.push((await A('POST', '/api/auth/criar-conta', { consultorio: 'Portal A', nome: 'Nutri A', email: `pa${t}@ervo.test`, senha: 'senhaTeste1', aceite: true })).dados.conta.id);
  contas.push((await B('POST', '/api/auth/criar-conta', { consultorio: 'Portal B', nome: 'Nutri B', email: `pb${t}@ervo.test`, senha: 'senhaTeste1', aceite: true })).dados.conta.id);
  const p = (await A('POST', '/api/pacientes', { nome: 'Maria Portal', email: `maria${t}@ervo.test`, sexo: 'F', data_nascimento: '1990-01-01', patologias: 'SEGREDO CLINICO' })).dados;
  const outro = (await A('POST', '/api/pacientes', { nome: 'Outra Paciente' })).dados;
  await A('POST', `/api/pacientes/${p.id}/avaliacoes`, { data: '2026-08-01', peso: 82, altura: 165, medidas: { c_cintura: 90, b_gordura_pct: 35 } });
  await A('POST', `/api/pacientes/${p.id}/avaliacoes`, { data: '2026-10-01', peso: 78.5, altura: 165, medidas: { c_cintura: 85, b_gordura_pct: 32 } });
  await A('POST', `/api/pacientes/${outro.id}/avaliacoes`, { data: '2026-10-01', peso: 120, altura: 170 });
  await A('PUT', `/api/pacientes/${p.id}/doc/metas`, { dados: { peso: 70, prazo: '2027-03-01' } });
  await A('PUT', `/api/pacientes/${p.id}/doc/anamnese`, { dados: { sono: 'ANAMNESE PRIVADA' } });
  await A('POST', `/api/pacientes/${p.id}/planos`, { titulo: 'Plano Outubro', data: '2026-10-01', refeicoes: [{ nome: 'Café da manhã', horario: '07:00', itens: [{ nome: 'Pão integral', qtd: 50, medida: '2 fatias' }] }] });
  await A('POST', `/api/pacientes/${p.id}/exames`, { data: '2026-09-01', valores: { glicose: 95 } });
  const cons = (await A('POST', `/api/pacientes/${p.id}/consultas`, { data: '2026-12-10', hora: '10:00', status: 'agendada' })).dados;
  const consOutro = (await A('POST', `/api/pacientes/${outro.id}/consultas`, { data: '2026-12-11', hora: '11:00', status: 'agendada' })).dados;

  // equipe: secretária não gerencia o portal
  const sec = (await A('POST', '/api/equipe', { nome: 'Sec', email: `ps${t}@ervo.test`, papel: 'secretaria' })).dados;
  await S('POST', '/api/auth/entrar', { email: sec.email, senha: sec.senha_provisoria }); await S('POST', '/api/auth/senha', { atual: sec.senha_provisoria, nova: 'secretaria99x' });
  ok((await S('POST', `/api/pacientes/${p.id}/portal/convite`, {})).status === 403, 'secretária não cria acesso ao portal');
  ok((await B('POST', `/api/pacientes/${p.id}/portal/convite`, {})).status === 404, 'outra conta não cria acesso para paciente alheio');

  let r = await A('GET', `/api/pacientes/${p.id}/portal`);
  ok(r.status === 200 && r.dados.acesso === null && r.dados.padrao.exames === false, 'sem acesso ainda; exames desligado por padrão');
  r = await A('POST', `/api/pacientes/${p.id}/portal/convite`, { enviar_email: true });
  ok(r.status === 200 && /portal\.html#codigo=/.test(r.link || r.dados.link), 'convite gerado (link + e-mail)');
  const codigo = r.dados.link.split('#codigo=')[1];
  r = await A('POST', `/api/pacientes/${outro.id}/portal/convite`, { email: `maria${t}@ervo.test` });
  ok(r.status === 409, 'mesmo e-mail em outro paciente é recusado');

  ok((await P('GET', '/api/portal/eu')).status === 401, 'portal sem login → 401');
  r = await P('POST', '/api/portal/senha', { codigo });
  ok(r.status === 200 && r.dados.nome === 'Maria', 'link do convite é válido');
  r = await P('POST', '/api/portal/senha', { codigo, senha: 'maria2026x' });
  ok(r.status === 200, 'paciente cria a senha e entra');
  ok((await Q('POST', '/api/portal/senha', { codigo, senha: 'outra2026x' })).status === 400, 'link do convite não pode ser reusado');
  // sessão do paciente não serve para a área da equipe
  ok((await P('GET', '/api/pacientes')).status === 401, 'login do paciente não abre a área da equipe');

  r = await P('GET', '/api/portal/eu');
  ok(r.status === 200 && r.dados.paciente.primeiro_nome === 'Maria' && !('patologias' in r.dados.paciente), 'portal: dados básicos, sem informações clínicas');
  r = await P('GET', '/api/portal/dados');
  const d = r.dados;
  ok(d.avaliacoes?.length === 2 && d.avaliacoes[1].peso === 78.5 && d.avaliacoes[1].medidas.b_gordura_pct === 32, 'portal: evolução do próprio paciente');
  ok(!JSON.stringify(d).includes('120') || !d.avaliacoes.some((a) => a.peso === 120), 'portal: não vê avaliação de outra paciente');
  ok(d.metas?.peso === 70 && d.plano?.titulo === 'Plano Outubro' && d.consultas?.length === 1, 'portal: metas, plano e consultas');
  ok(d.exames === undefined, 'portal: exames não aparecem (desligado por padrão)');
  ok(!JSON.stringify(d).includes('ANAMNESE PRIVADA') && !JSON.stringify(d).includes('SEGREDO CLINICO'), 'portal: anamnese e informações clínicas nunca aparecem');

  ok((await P('POST', `/api/portal/consultas/${consOutro.id}/confirmar`)).status === 404, 'não confirma consulta de outra paciente');
  ok((await P('POST', `/api/portal/consultas/${cons.id}/confirmar`)).status === 200, 'confirma a própria consulta');
  ok((await A('GET', `/api/consultas/${cons.id}`)).dados.status === 'confirmada', 'confirmação aparece na agenda da nutricionista');

  // a nutricionista muda o que compartilha: vale na hora
  await A('PUT', `/api/pacientes/${p.id}/portal`, { compartilhar: { evolucao: true, medidas: false, composicao: false, metas: false, plano: false, consultas: false, exames: true } });
  const d2 = (await P('GET', '/api/portal/dados')).dados;
  ok(d2.exames?.length === 1 && d2.plano === undefined && Object.keys(d2.avaliacoes[1].medidas).length === 0, 'compartilhamento alterado vale na hora (exames sim, plano e medidas não)');

  // desativar derruba a sessão
  await A('PUT', `/api/pacientes/${p.id}/portal`, { ativo: false });
  ok((await P('GET', '/api/portal/eu')).status === 401, 'acesso desativado: paciente sai na hora');
  r = await Q('POST', '/api/portal/entrar', { email: `maria${t}@ervo.test`, senha: 'maria2026x' });
  ok(r.status === 401 && /desativado/.test(r.dados.erro), 'login com acesso desativado é recusado');
  await A('PUT', `/api/pacientes/${p.id}/portal`, { ativo: true });
  r = await Q('POST', '/api/portal/entrar', { email: `MARIA${t}@ervo.test`, senha: 'maria2026x' });
  ok(r.status === 200, 'reativado: entra de novo (e-mail sem diferenciar maiúsculas)');
  r = await Q('POST', '/api/portal/esqueci', { email: `maria${t}@ervo.test` });
  const r2 = await Q('POST', '/api/portal/esqueci', { email: `naoexiste${t}@ervo.test` });
  ok(r.dados.mensagem === r2.dados.mensagem, '"esqueci a senha" não revela quem tem acesso');
} finally {
  for (const id of contas) await pool.query('DELETE FROM contas WHERE id = $1', [id]);
  await pool.end();
}
