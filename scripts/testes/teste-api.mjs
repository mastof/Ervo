// Teste de ponta a ponta da API multi-conta (cria contas de teste e apaga no fim)
const BASE = 'http://127.0.0.1:3000';
let falhas = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'OK  ' : 'FALHOU'} ${msg}`); if (!cond) falhas++; };

function cliente() {
  let cookie = '';
  return async (metodo, url, corpo, extra = {}) => {
    const r = await fetch(BASE + url, {
      method: metodo,
      headers: { ...(corpo ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), Origin: BASE, ...extra },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    const txt = await r.text();
    let dados; try { dados = JSON.parse(txt); } catch { dados = txt; }
    return { status: r.status, dados };
  };
}
const sufixo = Date.now();
const A = cliente(), B = cliente(), S = cliente();

let r = await A('POST', '/api/auth/criar-conta', { consultorio: 'Teste A', nome: 'Ana Teste', email: `a${sufixo}@teste.dev`, senha: 'senhaA123', aceite: true });
ok(r.status === 201 && r.dados.usuario.papel === 'dono', 'criar conta A');
r = await A('POST', '/api/auth/criar-conta', { consultorio: 'X', nome: 'X', email: `a${sufixo}@teste.dev`, senha: 'senhaA123', aceite: true });
ok(r.status === 409, 'e-mail duplicado recusado');
r = await B('POST', '/api/auth/criar-conta', { consultorio: 'Teste B', nome: 'Bia Teste', email: `b${sufixo}@teste.dev`, senha: 'curta', aceite: true });
ok(r.status === 400, 'senha fraca recusada');
r = await B('POST', '/api/auth/criar-conta', { consultorio: 'Teste B', nome: 'Bia Teste', email: `b${sufixo}@teste.dev`, senha: 'senhaB123', aceite: true });
ok(r.status === 201, 'criar conta B');

r = await A('GET', '/api/modelos');
ok(r.status === 200 && r.dados.length >= 17, `conta nova já tem modelos pré-feitos (${r.dados.length})`);
r = await A('GET', '/api/orientacoes');
ok(r.status === 200 && r.dados.length >= 16, `conta nova já tem orientações (${r.dados.length})`);

r = await A('POST', '/api/pacientes', { nome: 'Paciente da A', telefone: '(11) 98888-7777', patologias: 'Diabetes tipo 2', objetivo: 'Emagrecer', cpf: '529.982.247-25' });
ok(r.status === 201, 'A cria paciente');
const pA = r.dados.id;
r = await B('POST', '/api/pacientes', { nome: 'Outro com mesmo CPF', cpf: '529.982.247-25' });
ok(r.status === 201, 'mesmo CPF pode existir em outra conta');
r = await A('POST', '/api/pacientes', { nome: 'Duplicado', cpf: '529.982.247-25' });
ok(r.status === 409, 'CPF duplicado na mesma conta recusado');
r = await A('POST', `/api/pacientes/${pA}/avaliacoes`, { data: '2026-10-01', peso: 80, altura: 170 });
ok(r.status === 201, 'A lança avaliação');
const avA = r.dados.id;
r = await A('PUT', `/api/pacientes/${pA}/doc/anamnese`, { dados: { sono: 'ruim' } });
ok(r.status === 200, 'A grava anamnese');
r = await A('POST', `/api/pacientes/${pA}/consultas`, { data: '2026-10-20', hora: '14:00', duracao: 60, tipo: 'retorno', status: 'agendada' });
ok(r.status === 201, 'A agenda consulta');
r = await A('POST', `/api/pacientes/${pA}/pagamentos`, { data: '2026-10-13', valor: 200, forma: 'pix', status: 'pago' });
ok(r.status === 201, 'A registra pagamento');

// isolamento
r = await B('GET', `/api/pacientes/${pA}`);
ok(r.status === 404, 'B não vê paciente da A');
r = await B('GET', `/api/avaliacoes/${avA}`);
ok(r.status === 404, 'B não vê avaliação da A');
r = await B('PUT', `/api/pacientes/${pA}`, { nome: 'hackeado' });
ok(r.status === 404, 'B não altera paciente da A');
r = await B('DELETE', `/api/pacientes/${pA}`);
ok(r.status === 404, 'B não exclui paciente da A');
r = await B('POST', `/api/pacientes/${pA}/avaliacoes`, { data: '2026-10-01', peso: 1, altura: 100 });
ok(r.status === 404, 'B não lança avaliação em paciente da A');
r = await B('GET', '/api/pacientes');
ok(r.status === 200 && !r.dados.some((p) => p.id === pA), 'lista de B não tem pacientes da A');
r = await B('GET', '/api/agenda?de=2026-10-01&ate=2026-10-31');
ok(r.status === 200 && r.dados.length === 0, 'agenda de B vazia');
r = await B('GET', '/api/financeiro?de=2026-10-01&ate=2026-10-31');
ok(r.status === 200 && r.dados.pagamentos.length === 0, 'financeiro de B vazio');

// equipe: secretária
r = await A('POST', '/api/equipe', { nome: 'Sara Secretária', email: `s${sufixo}@teste.dev`, papel: 'secretaria' });
ok(r.status === 201 && r.dados.senha_provisoria, 'A cria acesso de secretária');
const senhaS = r.dados.senha_provisoria, idS = r.dados.id;
r = await B('PUT', `/api/equipe/${idS}`, { ativo: false });
ok(r.status === 404, 'B não mexe na equipe da A');
r = await S('POST', '/api/auth/entrar', { email: `s${sufixo}@teste.dev`, senha: senhaS });
ok(r.status === 200 && r.dados.usuario.trocar_senha, 'secretária entra com senha provisória');
r = await S('GET', '/api/pacientes');
ok(r.status === 403 && r.dados.trocar_senha, 'antes de trocar a senha, nada além da conta');
r = await S('POST', '/api/auth/senha', { atual: senhaS, nova: 'secretaria2026' });
ok(r.status === 200, 'secretária troca a senha');
r = await S('GET', '/api/pacientes');
ok(r.status === 200 && r.dados.length === 1 && !('patologias' in r.dados[0]) && !('objetivo' in r.dados[0]), 'secretária vê pacientes sem campos clínicos');
r = await S('GET', `/api/pacientes/${pA}`);
ok(r.status === 200 && r.dados.patologias === undefined && r.dados.telefone, 'ficha para a secretária sem dados clínicos');
for (const url of [`/api/pacientes/${pA}/avaliacoes`, `/api/avaliacoes/${avA}`, `/api/pacientes/${pA}/doc/anamnese`, `/api/pacientes/${pA}/exames`,
  `/api/pacientes/${pA}/planos`, `/api/pacientes/${pA}/atendimentos`, `/api/pacientes/${pA}/prescricoes`, `/api/pacientes/${pA}/fotos`, '/api/modelos', '/api/orientacoes']) {
  r = await S('GET', url);
  ok(r.status === 403, `secretária bloqueada em ${url}`);
}
r = await S('PUT', `/api/pacientes/${pA}`, { nome: 'Paciente da A', telefone: '(11) 97777-6666', ativo: true });
ok(r.status === 200, 'secretária atualiza telefone');
r = await A('GET', `/api/pacientes/${pA}`);
ok(r.dados.patologias === 'Diabetes tipo 2' && r.dados.telefone === '(11) 97777-6666', 'dados clínicos preservados após edição da secretária');
r = await S('DELETE', `/api/pacientes/${pA}`);
ok(r.status === 403, 'secretária não exclui paciente');
r = await S('GET', '/api/agenda?de=2026-10-01&ate=2026-10-31');
ok(r.status === 200 && r.dados.length === 1, 'secretária vê a agenda');
r = await S('GET', '/api/financeiro?de=2026-10-01&ate=2026-10-31');
ok(r.status === 200 && r.dados.pagamentos.length === 1, 'secretária vê o financeiro');
r = await S('GET', '/api/resumo');
ok(r.status === 200 && r.dados.ultimas_avaliacoes.length === 0 && r.dados.metas_andamento.length === 0, 'resumo da secretária sem dados clínicos');
r = await S('PUT', '/api/configuracoes', { agenda: false });
ok(r.status === 403, 'secretária não muda configurações');
r = await S('GET', '/api/equipe');
ok(r.status === 403, 'secretária não vê a equipe');
r = await S('GET', '/api/exportar');
ok(r.status === 403, 'secretária não exporta dados');
r = await S('PUT', '/api/whatsapp/config', { ativo: true });
ok(r.status === 403, 'secretária não liga o WhatsApp');

// suspender acesso derruba a sessão na hora
r = await A('PUT', `/api/equipe/${idS}`, { ativo: false });
ok(r.status === 200, 'A suspende a secretária');
r = await S('GET', '/api/agenda?de=2026-10-01&ate=2026-10-31');
ok(r.status === 401, 'sessão da secretária suspensa cai');

// CSRF e sessão
r = await A('POST', '/api/pacientes', { nome: 'csrf' }, { Origin: 'https://site-malicioso.com' });
ok(r.status === 403, 'pedido de outro site (CSRF) recusado');
r = await A('GET', '/api/exportar');
ok(r.status === 200 && r.dados.tabelas.pacientes.length === 1, 'exportação da A só com os dados dela');
r = await A('POST', '/api/auth/sair');
r = await A('GET', '/api/pacientes');
ok(r.status === 401, 'depois de sair, sem acesso');

// força bruta
const X = cliente();
let bloqueou = false;
for (let i = 0; i < 10; i++) { r = await X('POST', '/api/auth/entrar', { email: `b${sufixo}@teste.dev`, senha: 'errada' + i }); if (r.status === 429) { bloqueou = true; break; } }
ok(bloqueou, 'tentativas de senha em excesso são bloqueadas');

console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo.');
process.stdout.write(JSON.stringify({ sufixo }) + '\n');
