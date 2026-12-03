// Lote clínico 2: cardápio por dia (planos.dias), etiquetas e listas, modelo de anamnese, documentos novos
// (questionários e gestação) e mensagem do WhatsApp para uma lista (só nutricionista, só quem autorizou,
// só pacientes visíveis para quem envia — RLS e modo clínica).
// Cria as contas direto no banco e apaga tudo no fim. Nada é enviado de verdade: o WhatsApp da conta de teste
// fica "ligado" só na configuração, sem sessão (wa_contas), então a fila nunca é processada.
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
        resolve({ status: res.statusCode, dados: j, cookie: res.headers['set-cookie']?.[0]?.split(';')[0] });
      });
    });
    r.on('error', reject);
    if (dados) r.write(dados); r.end();
  });
}

const contas = [];
async function criarConsultorio(rotulo, slug) {
  const email = `${slug}@lote.test`;
  const { rows } = await pool.query(`INSERT INTO contas (nome, slug, teste_ate, plano_id)
    VALUES ($1, $2, CURRENT_DATE + 7, (SELECT id FROM planos_assinatura ORDER BY coalesce(max_usuarios, 999) DESC, ativo DESC, ordem LIMIT 1)) RETURNING id`, [`Teste Lote ${rotulo}`, slug]);
  contas.push(rows[0].id);
  await pool.query(`INSERT INTO usuarios (conta_id, nome, email, senha_hash, papel) VALUES ($1, $2, $3, $4, 'dono')`, [rows[0].id, `Dona ${rotulo}`, email, await hashSenha('senhaTeste1')]);
  const host = `${slug}.localhost:3000`;
  const r = await req(host, 'POST', '/api/auth/entrar', { corpo: { email, senha: 'senhaTeste1' } });
  if (r.status !== 200 || !r.cookie) throw new Error(`login ${rotulo}: ${r.status}`);
  return { id: rows[0].id, host, cookie: r.cookie };
}
const api = (c, metodo, caminho, corpo) => req(c.host, metodo, caminho, { cookie: c.cookie, corpo });
async function membro(dona, papel, nome) {
  const email = `${papel.slice(0, 3)}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}@lote.test`;
  let r = await api(dona, 'POST', '/api/equipe', { nome, email, papel });
  if (r.status !== 201) throw new Error(`equipe ${papel}: ${r.status}`);
  const prov = r.dados.senha_provisoria;
  r = await req(dona.host, 'POST', '/api/auth/entrar', { corpo: { email, senha: prov } });
  const m = { host: dona.host, cookie: r.cookie, id: r.dados?.usuario?.id };
  r = await api(m, 'POST', '/api/auth/senha', { atual: prov, nova: 'senhaNova123' });
  if (r.cookie) m.cookie = r.cookie;
  return m;
}

const t = Date.now().toString(36);
try {
  const A = await criarConsultorio('A', `lote-a-${t}`);
  const B = await criarConsultorio('B', `lote-b-${t}`);
  const S = await membro(A, 'secretaria', 'Secretária Lote');

  const pa = (await api(A, 'POST', '/api/pacientes', { nome: 'Ana Lote', sexo: 'F', data_nascimento: '1990-01-01', telefone: '(11) 98888-7777', wa_autoriza: true })).dados;
  const pa2 = (await api(A, 'POST', '/api/pacientes', { nome: 'Beto Lote', sexo: 'M', data_nascimento: '1950-01-01', telefone: '11977776666', wa_autoriza: false })).dados;
  const pb = (await api(B, 'POST', '/api/pacientes', { nome: 'Carla de B', sexo: 'F', telefone: '11966665555', wa_autoriza: true })).dados;
  ok(pa?.id && pa2?.id && pb?.id, 'pacientes de teste criados');

  // ---------- cardápio por dia ----------
  const ref = (nome, qtd) => [{ nome: 'Almoço', horario: '12:00', obs: '', itens: [{ alimento_id: 1, nome, qtd, medida: '', subs: '' }] }];
  let r = await api(A, 'POST', `/api/pacientes/${pa.id}/planos`, {
    titulo: 'Semanal', data: '2026-10-13', refeicoes: ref('x', 1),
    dias: [{ nome: 'Treino', refeicoes: ref('Arroz treino', 200) }, { nome: 'Descanso', refeicoes: ref('Arroz descanso', 100) }],
  });
  ok(r.status === 201 && r.dados.dias.length === 2 && r.dados.refeicoes[0].itens[0].nome === 'Arroz treino', 'plano com 2 dias: refeicoes vira o 1º dia');
  const plano = r.dados;
  r = await api(A, 'PUT', `/api/planos/${plano.id}`, { ...plano, dias: Array.from({ length: 8 }, (_, i) => ({ nome: `D${i}`, refeicoes: [] })) });
  ok(r.status === 400, 'mais de 7 dias recusado');
  r = await api(A, 'PUT', `/api/planos/${plano.id}`, { ...plano, dias: [{ nome: '', refeicoes: [] }, { nome: 'B', refeicoes: [] }] });
  ok(r.status === 400, 'dia sem nome recusado');
  r = await api(A, 'PUT', `/api/planos/${plano.id}`, { ...plano, dias: [{ nome: 'Só um', refeicoes: ref('a', 1) }] });
  ok(r.status === 200 && r.dados.dias.length === 0, 'um dia só = todos os dias iguais (dias vazio)');
  r = await api(A, 'PUT', `/api/planos/${plano.id}`, { ...plano, dias: 'lixo' });
  ok(r.status === 400, 'dias que não é lista recusado');

  // ---------- etiquetas e listas ----------
  r = await api(A, 'PUT', `/api/pacientes/${pa.id}/etiquetas`, { etiquetas: ['  Retorno   Mensal ', 'retorno mensal', 'VIP', '<b>x</b>', 12, ''] });
  ok(r.status === 200 && JSON.stringify(r.dados.etiquetas) === JSON.stringify(['retorno mensal', 'vip', 'bx/b']), `etiquetas normalizadas (${JSON.stringify(r.dados?.etiquetas)})`);
  r = await api(A, 'PUT', `/api/pacientes/${pa.id}/etiquetas`, { etiquetas: Array.from({ length: 20 }, (_, i) => `e${i}`) });
  ok(r.status === 200 && r.dados.etiquetas.length === 12, 'no máximo 12 etiquetas');
  r = await api(S, 'PUT', `/api/pacientes/${pa.id}/etiquetas`, { etiquetas: ['retorno mensal', 'vip'] });
  ok(r.status === 200, 'secretária também organiza etiquetas');
  r = await api(B, 'PUT', `/api/pacientes/${pa.id}/etiquetas`, { etiquetas: ['invadido'] });
  ok(r.status === 404, 'outra conta não etiqueta o paciente');
  r = await api(A, 'GET', '/api/etiquetas');
  ok(r.status === 200 && r.dados.includes('vip') && !r.dados.includes('invadido'), 'lista das etiquetas do consultório');
  r = await api(B, 'GET', '/api/etiquetas');
  ok(r.status === 200 && !r.dados.includes('vip'), 'etiquetas de outra conta não aparecem');
  await api(S, 'POST', `/api/pacientes/${pa.id}/consultas`, { data: '2099-01-10', hora: '10:00', tipo: 'retorno', status: 'agendada' });
  r = await api(A, 'GET', '/api/pacientes?ativo=1');
  const linhaA = r.dados.find((p) => p.id === pa.id);
  ok(linhaA?.etiquetas?.includes('vip') && linhaA.proxima_consulta === '2099-01-10', 'a lista traz etiquetas e o próximo retorno');
  r = await api(S, 'GET', '/api/pacientes?ativo=1');
  ok(r.dados.find((p) => p.id === pa.id)?.etiquetas?.includes('vip'), 'secretária vê as etiquetas na lista');

  // ---------- documentos novos ----------
  r = await api(A, 'PUT', `/api/pacientes/${pa.id}/doc/gestacao`, { dados: { ativa: true, dum: '2026-06-01', peso_pre: 60 } });
  ok(r.status === 200 && r.dados.dados?.dum === '2026-06-01', 'documento de gestação salvo');
  ok(r.dados.etiquetas?.includes('gestante') && r.dados.etiquetas.includes('vip'), `gestação ativa põe a etiqueta "gestante" sem tirar as outras (${JSON.stringify(r.dados.etiquetas)})`);
  r = await api(A, 'GET', `/api/pacientes/${pa.id}`);
  ok(r.dados.etiquetas?.filter((e) => e === 'gestante').length === 1, 'etiqueta "gestante" gravada no paciente (uma vez só)');
  r = await api(A, 'PUT', `/api/pacientes/${pa.id}/doc/gestacao`, { dados: { ativa: true, dum: '2026-06-02', peso_pre: 60 } });
  ok(r.dados.etiquetas?.filter((e) => e === 'gestante').length === 1, 'editar a gestação não repete a etiqueta');
  r = await api(A, 'PUT', `/api/pacientes/${pa.id}/doc/gestacao`, { dados: { ativa: false, dum: '2026-06-02', peso_pre: 60 } });
  ok(r.status === 200 && !r.dados.etiquetas?.includes('gestante') && r.dados.etiquetas.includes('vip'), 'encerrar a gestação tira só a etiqueta "gestante"');
  r = await api(A, 'PUT', `/api/pacientes/${pa.id}/doc/gestacao`, { dados: { ativa: true, dum: '2026-06-01', peso_pre: 60 } });
  ok(r.dados.etiquetas?.includes('gestante'), 'reabrir a gestação devolve a etiqueta');
  r = await api(S, 'PUT', `/api/pacientes/${pa.id}/doc/gestacao`, { dados: { ativa: false } });
  ok(r.status === 403, 'secretária não mexe na gestação (nem na etiqueta por ela)');

  // ---------- prescrição com fórmula manipulada (vários ativos no mesmo item) ----------
  const formula = { nome: 'Fórmula 1 — cápsulas', dose: '60 cápsulas', posologia: '1 cápsula ao dia', duracao: '60 dias', obs: '',
    componentes: [{ nome: 'Vitamina D3', dose: '2.000 UI' }, { nome: 'Magnésio dimalato', dose: '300 mg' }, { nome: 'Zinco quelato', dose: '15 mg' }] };
  r = await api(A, 'POST', `/api/pacientes/${pa.id}/prescricoes`, { titulo: 'Prescrição', data: '2026-11-01', itens: [formula, { nome: 'Ômega 3', dose: '1 g', posologia: '', duracao: '', obs: '' }], observacoes: '' });
  ok(r.status === 201, 'prescrição com fórmula salva');
  r = await api(A, 'GET', `/api/prescricoes/${r.dados?.id}`);
  ok(r.dados?.itens?.[0]?.componentes?.length === 3 && r.dados.itens[0].componentes[1].dose === '300 mg' && !r.dados.itens[1].componentes, 'ativos da fórmula voltam com as doses; suplemento simples fica igual');
  r = await api(A, 'POST', '/api/modelos-prescricao', { titulo: `Kit fórmula ${t}`, itens: [{ ...formula, componentes: [...formula.componentes, { nome: '', dose: 'x' }, 'lixo'] }] });
  ok(r.status === 201 && r.dados.itens[0].componentes?.length === 3 && r.dados.itens[0].componentes[2].nome === 'Zinco quelato', 'modelo guarda os ativos (sem nome ou inválido sai)');
  if (r.dados?.id) await api(A, 'DELETE', `/api/modelos-prescricao/${r.dados.id}`);
  r = await api(A, 'PUT', `/api/pacientes/${pa.id}/doc/questionarios`, { dados: { aplicacoes: [{ id: 'a1', q: 'scoff', data: '2026-10-13', respostas: {}, resultado: { pontos: 0 } }] } });
  ok(r.status === 200, 'documento de questionários salvo');
  r = await api(S, 'GET', `/api/pacientes/${pa.id}/doc/questionarios`);
  ok(r.status === 403, 'secretária não lê questionários (dado clínico)');
  r = await api(A, 'GET', `/api/pacientes/${pa.id}/doc/outro`);
  ok(r.status === 404, 'tipo de documento desconhecido continua recusado');

  // ---------- modelo de anamnese ----------
  r = await api(A, 'PUT', '/api/anamnese-modelo', {
    ocultos: ['tabagismo', 'alcool', 'Inválido!', 'tabagismo'],
    extras: [
      { id: 's_1', titulo: 'Rotina de treino', campos: [
        { id: 'x_horario', rotulo: 'Horário do treino', tipo: 'hora' },
        { id: 'x_supl', rotulo: 'Usa suplemento?', tipo: 'select', opcoes: ['Whey', 'Creatina', ''] },
        { id: 'queixa', rotulo: 'tenta sobrescrever campo padrão', tipo: 'texto' },
        { id: 'x_sem_rotulo', rotulo: '   ', tipo: 'texto' },
        { id: 'x_tipo', rotulo: 'Tipo estranho', tipo: '<script>' },
      ] },
      { id: 'BAD ID', titulo: 'descartada', campos: [] },
    ],
  });
  const mod = r.dados;
  ok(r.status === 200 && JSON.stringify(mod.ocultos) === JSON.stringify(['tabagismo', 'alcool']), 'campos ocultos limpos');
  ok(mod?.extras?.length === 1 && mod.extras[0].campos.map((c) => c.id).join(',') === 'x_horario,x_supl,x_tipo', 'só perguntas próprias válidas (x_…) e sem rótulo vazio');
  ok(JSON.stringify(mod?.extras?.[0].campos[1].opcoes) === '["Whey","Creatina"]' && mod.extras[0].campos[2].tipo === 'texto', 'opções limpas e tipo desconhecido vira texto');
  // edição do modelo padrão: textos e opções trocados, ordem, perguntas próprias dentro das seções padrão
  r = await api(A, 'PUT', '/api/anamnese-modelo', {
    ocultos: ['tabagismo'], extras: mod.extras,
    ajustes: { queixa: { rotulo: 'Motivo da consulta', opcoes: [] }, quem_prepara: { opcoes: ['Eu', 'Mãe', '', 'Eu'] }, qfa: { grupos: ['Frutas', 'Pães, massas e arroz'] },
      x_horario: { rotulo: 'pergunta própria não tem ajuste' }, ['__proto__']: { rotulo: 'x' }, 'BAD!': { rotulo: 'x' }, alcool: 'texto solto' },
    secoes: { rotina: { titulo: '<b>Rotina</b>', ordem: ['agua', 'acorda', 'NAO VALE', 'agua'], campos: [{ id: 'x_cafe', rotulo: 'Toma café?', tipo: 'simnao' }, { id: 'x_horario', rotulo: 'repetida de outra seção', tipo: 'texto' }] },
      inventada: { titulo: 'não existe' } },
    ordem: ['rotina', 's_1', 'motivo', 'invalida', 'rotina'],
  });
  const ed = r.dados;
  ok(r.status === 200 && JSON.stringify(ed.ajustes) === JSON.stringify({ queixa: { rotulo: 'Motivo da consulta' }, quem_prepara: { opcoes: ['Eu', 'Mãe'] }, qfa: { grupos: ['Frutas', 'Pães, massas e arroz'] } }),
    `modelo padrão editável: rótulos e opções limpos; chave inválida, de pergunta própria ou __proto__ some (${JSON.stringify(ed?.ajustes)})`);
  ok(JSON.stringify(ed?.secoes) === JSON.stringify({ rotina: { titulo: '<b>Rotina</b>', ordem: ['agua', 'acorda'], campos: [{ id: 'x_cafe', rotulo: 'Toma café?', tipo: 'simnao' }] } })
    && JSON.stringify(ed.ordem) === '["rotina","s_1","motivo"]' && ed.extras[0].campos.length === 3,
  `seções padrão: título como texto, ordem só de ids válidos, pergunta própria repetida no modelo some, seção inventada some (${JSON.stringify(ed?.secoes)} ${JSON.stringify(ed?.ordem)})`);
  r = await api(A, 'GET', '/api/anamnese-modelo');
  ok(r.status === 200 && r.dados.ajustes?.queixa?.rotulo === 'Motivo da consulta' && r.dados.secoes?.rotina?.campos?.[0]?.id === 'x_cafe', 'edições do modelo padrão ficam guardadas');
  r = await api(B, 'GET', '/api/anamnese-modelo');
  ok(r.status === 200 && r.dados.extras.length === 0, 'outra conta tem o próprio modelo');
  r = await api(S, 'GET', '/api/anamnese-modelo');
  ok(r.status === 403, 'secretária não mexe no modelo de anamnese');

  // ---------- WhatsApp: mensagem para uma lista ----------
  r = await api(A, 'POST', '/api/whatsapp/massa', { paciente_ids: [pa.id], texto: 'Oi {nome}' });
  ok(r.status === 409, 'com o WhatsApp automático desligado, recusa');
  // liga só na configuração da conta (sem wa_contas = sem sessão, nada sai de verdade)
  const pg = await pool.connect();
  try {
    await pg.query("SELECT set_config('app.conta_id', $1, false), set_config('app.ver_todos_pac', 'on', false)", [String(A.id)]);
    await pg.query(`INSERT INTO ajustes (chave, valor) VALUES ('whatsapp', $1) ON CONFLICT (conta_id, chave) DO UPDATE SET valor = excluded.valor`, [JSON.stringify({ ativo: true })]);
  } finally { await pg.query('RESET ALL'); pg.release(); }
  r = await api(S, 'POST', '/api/whatsapp/massa', { paciente_ids: [pa.id], texto: 'Oi {nome}' });
  ok(r.status === 403, 'secretária não envia para lista');
  r = await api(A, 'POST', '/api/whatsapp/massa', { paciente_ids: [pa.id, pa2.id, pb.id, 99999999, 'x', -1], texto: 'Olá, {nome}! Vamos remarcar?' });
  ok(r.status === 201 && r.dados.enfileiradas === 1, `só quem autorizou entra na fila (${r.dados?.enfileiradas})`);
  ok(r.dados?.ignorados?.length === 1 && r.dados.ignorados[0].motivo === 'não autorizou mensagens', 'quem não autorizou aparece como ignorado');
  ok(r.dados?.nao_encontrados === 2, `paciente de outra conta e id inexistente não entram nem são identificados (${r.dados?.nao_encontrados})`);
  r = await api(A, 'GET', '/api/whatsapp/fila');
  const msg = (r.dados || []).find((f) => f.tipo === 'campanha');
  ok(msg && msg.paciente_id === pa.id && msg.texto.startsWith('Olá, Ana! Vamos remarcar?') && /responda SAIR/.test(msg.texto), 'mensagem com o primeiro nome e a opção de SAIR');
  ok(!(r.dados || []).some((f) => f.paciente_id === pb.id), 'nada na fila para o paciente da outra conta');
  r = await api(A, 'POST', '/api/whatsapp/massa', { paciente_ids: Array.from({ length: 201 }, (_, i) => i + 1), texto: 'x' });
  ok(r.status === 400, 'mais de 200 pacientes recusado');
  r = await api(A, 'POST', '/api/whatsapp/massa', { paciente_ids: [pa.id], texto: 'x'.repeat(1001) });
  ok(r.status === 400, 'texto acima de 1.000 caracteres recusado');
  r = await api(A, 'POST', '/api/whatsapp/massa', { paciente_ids: [], texto: 'x' });
  ok(r.status === 400, 'lista vazia recusada');
  r = await api(A, 'POST', '/api/whatsapp/massa', { paciente_ids: [pa.id], texto: 'De novo, {nome}' });
  ok(r.status === 201 && r.dados.enfileiradas === 0 && /hoje/.test(r.dados.ignorados[0]?.motivo || ''), 'mesmo paciente não recebe duas mensagens de lista no mesmo dia');

  // SAIR pelo WhatsApp cancela a campanha que ainda está na fila e tira o consentimento
  // gateway (WAHA) apontando para uma porta fechada: nada sai, a campanha fica na fila; o SAIR chega pela entrada
  // (precisa do servidor com WA_GATEWAY_LOCAL=1, que libera gateway em http local)
  r = await api(A, 'PUT', '/api/whatsapp/config', { ativo: true });
  const conexaoSair = await api(A, 'PUT', '/api/whatsapp/conexao', { conector: 'waha', waha: { url: 'http://127.0.0.1:9' } });
  if (conexaoSair.status === 200 && conexaoSair.dados?.endereco_entrada) {
    await fetch(`http://127.0.0.1:3000${new URL(conexaoSair.dados.endereco_entrada).pathname}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: 'message', session: 'default', payload: { id: `sair-${Date.now()}`, from: '5511988887777@c.us', fromMe: false, body: 'SAIR' } }),
    });
    await new Promise((s) => setTimeout(s, 800));
    const filaDepois = (await api(A, 'GET', '/api/whatsapp/fila')).dados || [];
    const camp = filaDepois.find((f) => f.tipo === 'campanha' && f.paciente_id === pa.id);
    ok(camp?.status === 'cancelado', `SAIR cancela a mensagem de lista ainda na fila (${camp?.status})`);
    const pac = (await api(A, 'GET', `/api/pacientes/${pa.id}`)).dados;
    ok(pac?.wa_autoriza === 0 || pac?.wa_autoriza === false, 'SAIR tira a autorização do paciente');
    await api(A, 'PUT', '/api/whatsapp/config', { ativo: false });
  } else console.log(`(pulado: SAIR pela entrada precisa do servidor com WA_GATEWAY_LOCAL=1 — ${conexaoSair.dados?.erro || conexaoSair.status})`);

  // teto da fila: com 600 mensagens de lista pendentes, recusa a próxima lista
  const pgf = await pool.connect();
  try {
    await pgf.query("SELECT set_config('app.conta_id', $1, false), set_config('app.ver_todos_pac', 'on', false)", [String(A.id)]);
    await pgf.query(`INSERT INTO wa_fila (paciente_id, tipo, telefone, texto) SELECT $1, 'campanha', '5511900000000', 'x' FROM generate_series(1, 600)`, [pa2.id]);
  } finally { await pgf.query('RESET ALL'); pgf.release(); }
  await pool.query(`INSERT INTO ajustes (conta_id, chave, valor) VALUES ($1, 'whatsapp', '{"ativo":true}') ON CONFLICT (conta_id, chave) DO UPDATE SET valor = excluded.valor`, [A.id]).catch(async () => {
    const pg2 = await pool.connect();
    try { await pg2.query("SELECT set_config('app.conta_id', $1, false), set_config('app.ver_todos_pac', 'on', false)", [String(A.id)]); await pg2.query(`UPDATE ajustes SET valor = '{"ativo":true}' WHERE chave = 'whatsapp'`); } finally { await pg2.query('RESET ALL'); pg2.release(); }
  });
  r = await api(A, 'POST', '/api/whatsapp/massa', { paciente_ids: [pb.id], texto: 'Oi' });
  ok(r.status === 429, `fila de mensagens de lista cheia: recusa (${r.status})`);

  // esvazia a fila do teste do teto antes de seguir
  const pgl = await pool.connect();
  try { await pgl.query("SELECT set_config('app.conta_id', $1, false), set_config('app.ver_todos_pac', 'on', false)", [String(A.id)]); await pgl.query("DELETE FROM wa_fila WHERE tipo = 'campanha'"); } finally { await pgl.query('RESET ALL'); pgl.release(); }

  // modo clínica: a nutricionista só alcança os próprios pacientes
  const N = await membro(A, 'nutricionista', 'Nutri Lote');
  r = await api(A, 'PUT', '/api/conta/modo-clinica', { ativo: true });
  ok(r.status === 200 && r.dados.ativo === true, 'modo clínica ligado');
  const N2 = { host: N.host, cookie: (await req(N.host, 'POST', '/api/auth/entrar', { corpo: { email: (await pool.query('SELECT email FROM usuarios WHERE id = $1', [N.id])).rows[0]?.email, senha: 'senhaNova123' } })).cookie || N.cookie };
  r = await api(N2, 'POST', '/api/whatsapp/massa', { paciente_ids: [pa.id], texto: 'Oi {nome}' });
  ok(r.status === 201 && r.dados.enfileiradas === 0 && r.dados.nao_encontrados === 1, `modo clínica: paciente de outra nutricionista não entra (${JSON.stringify(r.dados)})`);
} finally {
  for (const id of contas) await pool.query('DELETE FROM contas WHERE id = $1', [id]);
  await pool.end();
}
console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
process.exit(falhas ? 1 : 0);
