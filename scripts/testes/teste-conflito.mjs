// Duas pessoas da mesma conta editando a mesma anamnese
process.loadEnvFile(new URL('../../.env', import.meta.url));
const { pool } = await import('../../src/db.js');
const BASE = 'http://127.0.0.1:3000';
const cliente = () => { let cookie = ''; return async (metodo, url, corpo) => {
  const r = await fetch(BASE + url, { method: metodo, headers: { 'Content-Type': 'application/json', Origin: BASE, ...(cookie ? { Cookie: cookie } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return { status: r.status, dados: await r.json().catch(() => null) };
}; };
const ok = (c, m) => console.log(`${c ? 'OK    ' : 'FALHOU'} ${m}`);
const A = cliente(), B = cliente();
let conta;
try {
  let r = await A('POST', '/api/auth/criar-conta', { consultorio: 'Teste Conflito', nome: 'Ana Responsável', email: `conf${Date.now()}@ervo.test`, senha: 'senhaTeste1', aceite: true });
  conta = r.dados.conta.id;
  const membro = (await A('POST', '/api/equipe', { nome: 'Beatriz Nutri', email: `bea${Date.now()}@ervo.test`, papel: 'nutricionista' })).dados;
  await B('POST', '/api/auth/entrar', { email: membro.email, senha: membro.senha_provisoria });
  await B('POST', '/api/auth/senha', { atual: membro.senha_provisoria, nova: 'beatriz2026x' });
  const p = (await A('POST', '/api/pacientes', { nome: 'Paciente Conflito' })).dados;
  const url = `/api/pacientes/${p.id}/doc/anamnese`;
  const vA = (await A('GET', url)).dados.versao, vB = (await B('GET', url)).dados.versao;
  ok(vA === 0 && vB === 0, 'as duas abrem a anamnese vazia (versão 0)');
  r = await A('PUT', url, { dados: { sono: 'bom' }, versao: vA });
  ok(r.status === 200 && r.dados.versao === 1 && r.dados.atualizado_por === 'Ana Responsável', 'Ana salva → versão 1');
  r = await B('PUT', url, { dados: { sono: 'ruim' }, versao: vB });
  ok(r.status === 409 && r.dados.conflito && /Ana Responsável/.test(r.dados.erro), `Beatriz é avisada em vez de sobrescrever: "${r.dados?.erro}"`);
  ok((await A('GET', url)).dados.dados.sono === 'bom', 'o que a Ana salvou continua lá');
  r = await B('PUT', url, { dados: { sono: 'ruim' }, versao: 1 });
  ok(r.status === 200 && r.dados.versao === 2, 'depois de recarregar, Beatriz salva → versão 2');
  r = await A('PUT', url, { dados: { sono: 'x' } });
  ok(r.status === 200 && r.dados.versao === 3, 'gravação sem versão (telas antigas) continua funcionando');
  r = await A('PUT', `/api/pacientes/${p.id}/doc/metas`, { dados: { peso: 70 }, versao: 0 });
  r = await B('PUT', `/api/pacientes/${p.id}/doc/metas`, { dados: { peso: 65 }, versao: 0 });
  ok(r.status === 409, 'metas: criação simultânea também é protegida');
} finally {
  if (conta) await pool.query('DELETE FROM contas WHERE id = $1', [conta]);
  await pool.end();
}
