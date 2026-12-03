// Atendimento clínico: receitas (isolamento entre contas, secretária bloqueada, limpeza dos dados),
// prontuário por consulta (medidas, anamnese, plano do próprio paciente), receitas abertas/fechadas entre
// nutricionistas e configuração do ditado (opt-in). Usa o plano com mais acessos (dona + secretária + 2 nutricionistas).
// Cria as próprias contas de teste direto no banco e apaga tudo no fim. Servidor ligado em 127.0.0.1:3000.
import http from 'node:http';
process.loadEnvFile(new URL('../../.env', import.meta.url));
const { pool } = await import('../../src/db.js');
const { hashSenha } = await import('../../src/auth.js');

let falhas = 0;
const ok = (c, m) => { console.log(`${c ? 'OK    ' : 'FALHOU'} ${m}`); if (!c) falhas++; };

function req(host, metodo, caminho, { corpo, cookie } = {}) {
  return new Promise((resolve, reject) => {
    const dados = corpo !== undefined ? Buffer.from(JSON.stringify(corpo)) : null;
    const r = http.request({ host: '127.0.0.1', port: 3000, agent: false, method: metodo, path: caminho, headers: {
      Host: host,
      ...(dados ? { 'Content-Type': 'application/json', 'Content-Length': dados.length } : {}),
      ...(metodo !== 'GET' ? { Origin: `http://${host}` } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    } }, (res) => {
      const partes = []; res.on('data', (c) => partes.push(c));
      res.on('end', () => {
        const txt = Buffer.concat(partes).toString('utf8');
        let j = null; try { j = JSON.parse(txt); } catch { /* não é JSON */ }
        resolve({ status: res.statusCode, dados: j, texto: txt, cookie: res.headers['set-cookie']?.[0]?.split(';')[0] });
      });
    });
    r.on('error', reject);
    if (dados) r.write(dados); r.end();
  });
}

const contas = [];
async function criarConsultorio(rotulo, slug) {
  const email = `${slug}@clinico.test`;
  const { rows } = await pool.query(`INSERT INTO contas (nome, slug, teste_ate, plano_id)
    VALUES ($1, $2, CURRENT_DATE + 14, (SELECT id FROM planos_assinatura ORDER BY coalesce(max_usuarios, 999) DESC, ativo DESC, ordem LIMIT 1)) RETURNING id`, [`Teste Clínico ${rotulo}`, slug]);
  contas.push(rows[0].id);
  await pool.query(`INSERT INTO usuarios (conta_id, nome, email, senha_hash, papel) VALUES ($1, $2, $3, $4, 'dono')`, [rows[0].id, `Dona ${rotulo}`, email, await hashSenha('senhaTeste1')]);
  const host = `${slug}.localhost:3000`;
  const r = await req(host, 'POST', '/api/auth/entrar', { corpo: { email, senha: 'senhaTeste1' } });
  if (r.status !== 200 || !r.cookie) throw new Error(`login ${rotulo}: ${r.status} ${r.texto}`);
  return { host, cookie: r.cookie };
}
const api = (c, metodo, caminho, corpo) => req(c.host, metodo, caminho, { cookie: c.cookie, corpo });

async function secretaria(dona, papel = 'secretaria', nome = 'Secretária Teste') {
  const email = `${papel.slice(0, 3)}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}@clinico.test`;
  let r = await api(dona, 'POST', '/api/equipe', { nome, email, papel });
  const provisoria = r.dados.senha_provisoria;
  r = await req(dona.host, 'POST', '/api/auth/entrar', { corpo: { email, senha: provisoria } });
  const s = { host: dona.host, cookie: r.cookie };
  r = await api(s, 'POST', '/api/auth/senha', { atual: provisoria, nova: 'senhaNova123' });
  if (r.cookie) s.cookie = r.cookie;
  return s;
}

const t = Date.now().toString(36);
try {
  const A = await criarConsultorio('A', `cli-a-${t}`);
  const B = await criarConsultorio('B', `cli-b-${t}`);

  // ---------- receitas ----------
  let r = await api(A, 'POST', '/api/receitas', {
    titulo: '  Panqueca de aveia  ', categoria: 'Café da manhã', porcoes: '2', medida_porcao: '1 unidade', preparo: 'Bata tudo.',
    ingredientes: [
      { alimento_id: 1, nome: 'Aveia', qtd: '40', medida: '4 col. sopa' },
      { nome: 'Whey', qtd: 30, manual: { kcal: '120', p: 24, c: 3, g: '1,5' } },
      { nome: '', alimento_id: 'x' }, // inválido: descartado
      'lixo',
    ],
  });
  ok(r.status === 201 && r.dados.titulo === 'Panqueca de aveia' && r.dados.porcoes === 2, 'cria receita (título limpo, porções numéricas)');
  ok(r.dados?.ingredientes.length === 2 && r.dados.ingredientes[1].manual.g === 1.5 && !r.dados.ingredientes[0].manual, 'ingredientes inválidos descartados; valores manuais com vírgula');
  const receita = r.dados;
  r = await api(A, 'POST', '/api/receitas', { titulo: '   ' });
  ok(r.status === 400, 'receita sem nome recusada');
  r = await api(A, 'POST', '/api/receitas', { titulo: 'Porções absurdas', porcoes: -3 });
  ok(r.status === 201 && r.dados.porcoes === 1, 'porções inválidas viram 1');
  r = await api(A, 'POST', '/api/receitas', { titulo: 'Muitos', ingredientes: Array.from({ length: 200 }, (_, i) => ({ nome: `i${i}`, qtd: 1 })) });
  ok(r.status === 201 && r.dados.ingredientes.length === 60, 'no máximo 60 ingredientes');
  r = await api(A, 'PUT', `/api/receitas/${receita.id}`, { ...receita, titulo: 'Panqueca fit', porcoes: 4 });
  ok(r.status === 200 && r.dados.titulo === 'Panqueca fit' && r.dados.porcoes === 4, 'edita receita');
  r = await api(A, 'GET', '/api/receitas');
  ok(r.status === 200 && r.dados.length === 3, 'lista as receitas da conta');

  // isolamento entre contas
  r = await api(B, 'GET', '/api/receitas');
  ok(r.status === 200 && r.dados.length === 0, 'outra conta não vê as receitas');
  r = await api(B, 'GET', `/api/receitas/${receita.id}`);
  ok(r.status === 404, 'outra conta não abre a receita pelo id');
  r = await api(B, 'PUT', `/api/receitas/${receita.id}`, { titulo: 'invadida' });
  ok(r.status === 404, 'outra conta não edita a receita');
  r = await api(B, 'DELETE', `/api/receitas/${receita.id}`);
  ok(r.status === 404, 'outra conta não exclui a receita');
  r = await api(A, 'GET', '/api/receitas/abc');
  ok(r.status === 404, 'id inválido dá 404');

  // secretária sem dados clínicos
  const S = await secretaria(A);
  r = await api(S, 'GET', '/api/receitas');
  ok(r.status === 403, `secretária não vê receitas (${r.status})`);

  // ---------- receitas abertas × fechadas (várias nutricionistas na mesma conta) ----------
  const N1 = await secretaria(A, 'nutricionista', 'Nutri Um');
  const N2 = await secretaria(A, 'nutricionista', 'Nutri Dois');
  r = await api(N1, 'POST', '/api/receitas', { titulo: 'Fechada da N1', ingredientes: [] });
  const fechada = r.dados;
  ok(r.status === 201 && fechada.aberta === false && fechada.minha === true && fechada.autor === 'Nutri Um' && !('conta_id' in fechada), 'receita nasce fechada, da autora, sem conta_id na resposta');
  r = await api(N2, 'GET', '/api/receitas');
  ok(r.status === 200 && !r.dados.some((x) => x.id === fechada.id), 'outra nutricionista não vê a receita fechada');
  r = await api(N2, 'GET', `/api/receitas/${fechada.id}`);
  ok(r.status === 404, 'nem abrindo pelo id');
  r = await api(A, 'GET', `/api/receitas/${fechada.id}`);
  ok(r.status === 200 && r.dados.pode_editar === true && r.dados.minha === false, 'a responsável vê e pode editar a receita fechada');
  r = await api(N1, 'PUT', `/api/receitas/${fechada.id}`, { ...fechada, aberta: true });
  ok(r.status === 200 && r.dados.aberta === true, 'autora abre a receita ao consultório');
  r = await api(N2, 'GET', `/api/receitas/${fechada.id}`);
  ok(r.status === 200 && r.dados.pode_editar === false, 'aberta: a outra nutricionista vê, só leitura');
  r = await api(N2, 'PUT', `/api/receitas/${fechada.id}`, { ...fechada, titulo: 'Mexida pela N2', aberta: true });
  ok(r.status === 403, 'aberta: a outra nutricionista não edita (403)');
  r = await api(N2, 'DELETE', `/api/receitas/${fechada.id}`);
  ok(r.status === 403, 'aberta: a outra nutricionista não exclui (403)');
  r = await api(N1, 'GET', `/api/receitas/${fechada.id}`);
  ok(r.dados.titulo === 'Fechada da N1', 'o título continua o da autora');
  r = await api(N2, 'POST', '/api/receitas', { titulo: 'Cópia da N2', nutricionista_id: 1, ingredientes: [] });
  ok(r.status === 201 && r.dados.minha === true && r.dados.autor === 'Nutri Dois', 'não dá para criar em nome de outra pessoa');
  const pg = await pool.connect();
  try { // a própria policy do banco (sem passar pela API) recusa editar a receita de outra nutricionista
    await pg.query(`SELECT set_config('app.conta_id', $1, false), set_config('app.usuario_id', $2, false), set_config('app.ver_todos_pac', 'off', false)`,
      [String(contas[0]), String((await pool.query('SELECT id FROM usuarios WHERE nome = $1 AND conta_id = $2', ['Nutri Dois', contas[0]])).rows[0].id)]);
    const u = await pg.query("UPDATE receitas SET titulo = 'x' WHERE id = $1", [fechada.id]);
    ok(u.rowCount === 0, 'policy do banco: UPDATE na receita de outra nutricionista não altera nada');
  } finally { await pg.query('RESET ALL'); pg.release(); }

  // ---------- prontuário por consulta ----------
  const pa = (await api(A, 'POST', '/api/pacientes', { nome: 'Paciente Clínico A', sexo: 'F', data_nascimento: '1990-05-10' })).dados;
  const pb = (await api(B, 'POST', '/api/pacientes', { nome: 'Paciente Clínico B', sexo: 'M', data_nascimento: '1985-01-01' })).dados;
  const planoA = (await api(A, 'POST', `/api/pacientes/${pa.id}/planos`, { titulo: 'Plano A', data: '2026-10-01', refeicoes: [] })).dados;
  const planoB = (await api(B, 'POST', `/api/pacientes/${pb.id}/planos`, { titulo: 'Plano B', data: '2026-10-01', refeicoes: [] })).dados;
  ok(pa?.id && planoA?.id && planoB?.id, 'pacientes e planos de teste criados');

  r = await api(A, 'POST', `/api/pacientes/${pa.id}/atendimentos`, {
    data: '2026-10-13', anamnese: 'Sono: bom', queixas: 'Ansiedade à noite', adesao: 4, conduta: 'Ajustar ceia',
    medidas: { peso: '72,4', cintura: 80, quadril: 'abc', gordura_pct: 300, pa: '12 x 8', extra: 'x' }, plano_id: planoA.id,
  });
  ok(r.status === 201 && r.dados.anamnese === 'Sono: bom' && r.dados.plano_id === planoA.id, 'consulta com anamnese e plano vinculado');
  const m = r.dados?.medidas || {};
  ok(m.peso === 72.4 && m.cintura === 80 && !('quadril' in m) && !('gordura_pct' in m) && !('extra' in m) && !('pa' in m), `medidas limpas (${JSON.stringify(m)})`);
  const atend = r.dados;
  r = await api(A, 'PUT', `/api/atendimentos/${atend.id}`, { ...atend, medidas: { peso: 72, pa: '120x80' } });
  ok(r.status === 200 && r.dados.medidas.pa === '120/80' && r.dados.medidas.peso === 72, 'pressão arterial normalizada (120/80)');
  r = await api(A, 'PUT', `/api/atendimentos/${atend.id}`, { ...atend, plano_id: planoB.id });
  ok(r.status === 400, 'não vincula plano de outra conta');
  const pa2 = (await api(A, 'POST', '/api/pacientes', { nome: 'Outro Paciente A', sexo: 'M', data_nascimento: '1980-02-02' })).dados;
  const planoOutro = (await api(A, 'POST', `/api/pacientes/${pa2.id}/planos`, { titulo: 'Plano do outro', data: '2026-10-01', refeicoes: [] })).dados;
  r = await api(A, 'PUT', `/api/atendimentos/${atend.id}`, { ...atend, plano_id: planoOutro.id });
  ok(r.status === 400, 'não vincula plano de outro paciente da mesma conta');
  r = await api(A, 'POST', `/api/pacientes/${pa.id}/atendimentos`, { data: '2026-10-15', plano_id: planoOutro.id });
  ok(r.status === 400, 'nem ao criar a consulta');
  r = await api(A, 'PUT', `/api/atendimentos/${atend.id}`, { ...atend, plano_id: 'zz' });
  ok(r.status === 400, 'plano_id inválido recusado');
  r = await api(A, 'POST', `/api/pacientes/${pa.id}/atendimentos`, { data: '2026-10-14' });
  ok(r.status === 201 && JSON.stringify(r.dados.medidas) === '{}' && r.dados.plano_id === null, 'consulta sem medidas nem plano');
  r = await api(B, 'GET', `/api/atendimentos/${atend.id}`);
  ok(r.status === 404, 'outra conta não abre a consulta');
  r = await api(S, 'GET', `/api/atendimentos/${atend.id}`);
  ok(r.status === 403, 'secretária não abre a consulta');
  await api(A, 'DELETE', `/api/planos/${planoA.id}`);
  r = await api(A, 'GET', `/api/atendimentos/${atend.id}`);
  ok(r.status === 200 && r.dados.plano_id === null, 'excluir o plano só desvincula da consulta');

  // ---------- ditado por voz: opt-in guardado nas configurações ----------
  r = await api(A, 'GET', '/api/configuracoes');
  ok(r.status === 200 && r.dados.ditado_voz !== true, 'ditado começa desligado');
  r = await api(A, 'PUT', '/api/configuracoes', { ...r.dados, ditado_voz: true });
  ok(r.status === 200 && r.dados.ditado_voz === true, 'responsável liga o ditado');

  // ---------- exportação inclui receitas ----------
  // exportar exige assinatura ativa ou cortesia (no teste grátis não exporta): as contas deste teste viram cortesia
  for (const id of contas) await pool.query('UPDATE contas SET cortesia = 1 WHERE id = $1', [id]);
  r = await api(A, 'GET', '/api/exportar');
  ok(r.status === 200 && r.dados.tabelas.receitas?.length === 5, `exportação da responsável inclui todas as receitas, inclusive fechadas (${r.dados?.tabelas?.receitas?.length})`);
} finally {
  for (const id of contas) await pool.query('DELETE FROM contas WHERE id = $1', [id]);
  await pool.end();
}
console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
process.exit(falhas ? 1 : 0);
