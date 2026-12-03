// Agenda de consultas e atalhos de WhatsApp com mensagem pronta.

const TIPOS_CONSULTA = { primeira: 'Primeira consulta', retorno: 'Retorno', online: 'Online' };
const STATUS_CONSULTA = {
  agendada: { rotulo: 'Agendada', classe: 'neutro' },
  confirmada: { rotulo: 'Confirmada', classe: 'ideal' },
  realizada: { rotulo: 'Realizada', classe: 'realizada' },
  faltou: { rotulo: 'Faltou', classe: 'alto' },
  cancelada: { rotulo: 'Cancelada', classe: 'cancelada' },
};
const DIAS_SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

// atendimento da conta (Configurações › Atendimento / "Deixe-nos te conhecer melhor"): faixa de horários, dias sem
// atendimento e valores iniciais da consulta nova. definido: false = conta que ainda não preencheu (padrão de sempre:
// 7h às 20h, 60 min, sábado e domingo sombreados). Configurações zera o cache ao salvar.
let atendimentoAgenda = null;
const carregarAtendimento = async () => (atendimentoAgenda ??= await api('GET', '/api/atendimento').catch(() => ({ definido: false })));
const semAtendimento = (diaSemana) => (atendimentoAgenda?.definido ? !atendimentoAgenda.dias.includes(diaSemana) : diaSemana === 0 || diaSemana === 6);

const isoData = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const deIso = (s) => { const [a, m, d] = s.split('-').map(Number); return new Date(a, m - 1, d); };
const somarDias = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const inicioSemana = (d) => somarDias(d, -((d.getDay() + 6) % 7)); // segunda-feira
const dataLonga = (iso) => deIso(iso).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
const moeda = (v) => (v == null || v === '' ? '—' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const primeiroNome = (n) => (n || '').trim().split(/\s+/)[0];

// ---------- WhatsApp ----------

function linkWhatsApp(telefone, texto) {
  let n = String(telefone || '').replace(/\D/g, '');
  if (!n) return null;
  if (n.length <= 11) n = `55${n}`; // número brasileiro sem DDI
  return `https://wa.me/${n}?text=${encodeURIComponent(texto)}`;
}

function abrirWhatsApp(telefone, texto) {
  if (!ativo('whatsapp')) return aviso('Os atalhos de WhatsApp estão desligados em Configurações.');
  const url = linkWhatsApp(telefone, texto);
  if (!url) return aviso('Este paciente não tem telefone cadastrado.');
  window.open(url, '_blank', 'noopener');
}

async function nomeDoConsultorio() {
  await carregarModelosMensagem(); // quem monta uma mensagem sempre passa por aqui: os modelos já estão prontos
  try { const c = await dadosConsultorio(); return c.nutricionista || c.nome || 'sua nutricionista'; } catch { return 'sua nutricionista'; }
}

// Mensagens prontas (modelos editáveis em Configurações, public/mensagens.js); o texto pode ser revisado no próprio
// WhatsApp antes de enviar
const MENSAGENS = {
  lembrete: (p, c, eu) => preencherMensagem('lembrete', { ...varsPaciente(p, eu), data: c ? dataLonga(c.data) : '', hora: c?.hora }),
  cobranca: (p, _c, eu, valor) => preencherMensagem('cobranca', { ...varsPaciente(p, eu), valor: moeda(valor) }),
  falta: (p, c, eu) => preencherMensagem('falta', { ...varsPaciente(p, eu), data: c ? dataLonga(c.data) : '', hora: c?.hora }),
  pos_consulta: (p, _c, eu) => preencherMensagem('pos_consulta', varsPaciente(p, eu)),
  aniversario: (p, _c, eu) => preencherMensagem('aniversario', varsPaciente(p, eu)),
};

// ---------- Tela da agenda (calendário: mês, semana, dia) ----------

const VISTAS_AGENDA = { mes: 'Mês', semana: 'Semana', dia: 'Dia' };
const estadoAgenda = {
  vista: null, // lida na primeira abertura (depende do usuário logado)
  data: null, // dia de referência (iso)
  selecionado: null, // dia aberto no painel da vista mensal
};
const minutosDe = (hora) => { const [a, b] = String(hora || '0:0').split(':').map(Number); return a * 60 + (b || 0); };
const horaDe = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

function periodoAgenda(vista, ref) {
  if (vista === 'dia') return [ref, ref];
  if (vista === 'semana') { const i = inicioSemana(ref); return [i, somarDias(i, 6)]; }
  const ini = inicioSemana(new Date(ref.getFullYear(), ref.getMonth(), 1));
  const fim = somarDias(inicioSemana(new Date(ref.getFullYear(), ref.getMonth() + 1, 0)), 6);
  return [ini, fim];
}

function tituloAgenda(vista, ref, ini, fim) {
  if (vista === 'mes') return ref.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  if (vista === 'dia') return ref.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return ini.getMonth() === fim.getMonth()
    ? `${ini.getDate()} a ${fim.getDate()} de ${fim.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}`
    : `${ini.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })} a ${fim.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

const rotuloConsulta = (c) => `${c.hora}, ${c.nome}, ${TIPOS_CONSULTA[c.tipo]}, ${STATUS_CONSULTA[c.status].rotulo}`;
const nomeCurto = (n) => { const p = (n || '').trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p[p.length - 1][0]}.` : p[0]; };

function cartaoConsulta(c) {
  return h(`button.consulta-agenda.${STATUS_CONSULTA[c.status].classe}`, { type: 'button', onclick: () => formConsulta({ consulta: c }), 'aria-label': rotuloConsulta(c) },
    h('span.hora-consulta', { texto: `${c.hora} – ${horaDe(minutosDe(c.hora) + c.duracao)}` }),
    h('b', { texto: c.nome }),
    h('small', { texto: `${TIPOS_CONSULTA[c.tipo]} · ${c.duracao} min` }),
    h(`span.selo-status.${STATUS_CONSULTA[c.status].classe}`, { texto: STATUS_CONSULTA[c.status].rotulo + (c.pago ? ' · pago' : '') }));
}

async function telaAgenda() {
  const vez = vezDaTela;
  const hojeIso = isoData(new Date());
  if (!estadoAgenda.data) estadoAgenda.data = hojeIso;
  if (estadoAgenda.vista === null) {
    try { estadoAgenda.vista = localStorage.getItem(chaveDoUsuario('nutriacao-vista-agenda')); } catch { /* sem armazenamento */ }
  }
  if (!VISTAS_AGENDA[estadoAgenda.vista]) estadoAgenda.vista = 'mes';
  const { vista } = estadoAgenda;
  const ref = deIso(estadoAgenda.data);
  const [ini, fim] = periodoAgenda(vista, ref);
  const [consultas] = await Promise.all([api('GET', `/api/agenda?de=${isoData(ini)}&ate=${isoData(fim)}`), carregarAtendimento()]);

  // o resumo conta só o período visível (no mês, ignora os dias das semanas vizinhas)
  const doPeriodo = vista === 'mes' ? consultas.filter((c) => deIso(c.data).getMonth() === ref.getMonth()) : consultas;
  const ativas = doPeriodo.filter((c) => c.status !== 'cancelada');
  const conta = (s) => doPeriodo.filter((c) => c.status === s).length;

  const mover = (n) => {
    const d = vista === 'mes' ? new Date(ref.getFullYear(), ref.getMonth() + n, 1) : somarDias(ref, vista === 'semana' ? 7 * n : n);
    estadoAgenda.data = isoData(d);
    estadoAgenda.selecionado = null;
    telaAgenda();
  };
  const trocarVista = (v) => {
    estadoAgenda.vista = v;
    if (estadoAgenda.selecionado) estadoAgenda.data = estadoAgenda.selecionado;
    try { localStorage.setItem(chaveDoUsuario('nutriacao-vista-agenda'), v); } catch { /* ok */ }
    telaAgenda();
  };
  const nomeAnt = { mes: 'Mês anterior', semana: 'Semana anterior', dia: 'Dia anterior' }[vista];
  const nomeProx = { mes: 'Próximo mês', semana: 'Próxima semana', dia: 'Próximo dia' }[vista];

  const corpo = vista === 'mes'
    ? vistaMes(consultas, ini, fim, ref)
    : vistaHorarios(consultas, vista === 'dia' ? [ref] : Array.from({ length: 7 }, (_, i) => somarDias(ini, i)));

  if (telaMudou(vez)) return; // a pessoa já foi para outra tela
  app.replaceChildren(
    h('section.cabecalho', {},
      h('div', {}, h('h1', { texto: 'Agenda' }), h('p.sub.titulo-agenda', { texto: tituloAgenda(vista, ref, ini, fim) })),
      h('div.acoes', {},
        h('button.btn.primario', { type: 'button', onclick: () => formConsulta({ data: vista === 'mes' ? estadoAgenda.selecionado : vista === 'dia' ? estadoAgenda.data : null }) }, icone('mais', 17), 'Nova consulta'))),
    h('div.barra-agenda', {},
      h('div.navegacao-semana', {},
        h('button.icone-btn', { type: 'button', 'aria-label': nomeAnt, title: nomeAnt, onclick: () => mover(-1) }, icone('chevronEsq', 18)),
        h('button.btn.btn-mini', { type: 'button', onclick: () => { estadoAgenda.data = hojeIso; estadoAgenda.selecionado = hojeIso; telaAgenda(); } }, 'Hoje'),
        h('button.icone-btn', { type: 'button', 'aria-label': nomeProx, title: nomeProx, onclick: () => mover(1) }, icone('chevronDir', 18))),
      h('div.segmentado.vistas-agenda', { role: 'radiogroup', 'aria-label': 'Visualização' }, Object.entries(VISTAS_AGENDA).map(([k, t]) => h('button', {
        type: 'button', role: 'radio', 'aria-checked': String(vista === k), texto: t, onclick: () => trocarVista(k),
      }))),
      h('div.resumo-semana', {},
        h('span', {}, h('b', { texto: String(ativas.length) }), ativas.length === 1 ? ' consulta' : ' consultas'),
        h('span.ideal', {}, h('b', { texto: String(conta('confirmada')) }), ' confirmadas'),
        h('span', {}, h('b', { texto: String(conta('realizada')) }), ' realizadas'),
        conta('faltou') ? h('span.alto', {}, h('b', { texto: String(conta('faltou')) }), ' faltas') : null)),
    corpo,
  );
}

// ----- Mês: grade de 7 colunas + painel do dia escolhido -----

function vistaMes(consultas, ini, fim, ref) {
  const hoje = isoData(new Date());
  const porDia = new Map();
  for (const c of consultas) {
    if (!porDia.has(c.data)) porDia.set(c.data, []);
    porDia.get(c.data).push(c);
  }
  const doMes = (iso) => { const d = deIso(iso); return d.getMonth() === ref.getMonth() && d.getFullYear() === ref.getFullYear(); };
  if (!estadoAgenda.selecionado || !doMes(estadoAgenda.selecionado)) {
    estadoAgenda.selecionado = doMes(hoje) ? hoje : isoData(new Date(ref.getFullYear(), ref.getMonth(), 1));
  }

  const painel = h('aside.cartao.painel-dia-agenda', { 'aria-live': 'polite' });
  const desenharPainel = () => {
    const iso = estadoAgenda.selecionado;
    const doDia = porDia.get(iso) || [];
    painel.replaceChildren(
      h('header', {},
        h('div', {},
          h('span.dia-semana', { texto: iso === hoje ? 'hoje' : DIAS_SEMANA[deIso(iso).getDay()] }),
          h('h2', { texto: deIso(iso).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' }) })),
        h('button.icone-btn', {
          type: 'button', 'aria-label': 'Ver o dia por horário', title: 'Ver o dia por horário',
          onclick: () => { estadoAgenda.data = iso; estadoAgenda.vista = 'dia'; telaAgenda(); },
        }, icone('relogio', 18))),
      doDia.length
        ? h('div.consultas-dia', {}, doDia.map(cartaoConsulta))
        : h('p.vazio-dia', { texto: iso < hoje ? 'Nenhuma consulta neste dia.' : 'Nenhuma consulta. Dia livre.' }),
      h('button.btn.agendar-no-dia', { type: 'button', onclick: () => formConsulta({ data: iso }) }, icone('mais', 16), 'Agendar neste dia'));
  };

  const grade = h('div.cal-mes', { role: 'grid', 'aria-label': 'Calendário do mês' });
  const selecionar = (iso) => {
    estadoAgenda.selecionado = iso;
    for (const cel of grade.querySelectorAll('.cal-dia')) cel.classList.toggle('selecionado', cel.dataset.dia === iso);
    desenharPainel();
  };

  const linhas = [];
  for (let d = new Date(ini); d <= fim; d = somarDias(d, 7)) {
    linhas.push(h('div.cal-linha', { role: 'row' }, Array.from({ length: 7 }, (_, i) => {
      const dia = somarDias(d, i);
      const iso = isoData(dia);
      const doDia = porDia.get(iso) || [];
      const classes = [doMes(iso) ? '' : '.fora', iso === hoje ? '.hoje' : '', iso < hoje ? '.passado' : '', semAtendimento(dia.getDay()) ? '.fim-semana' : '', iso === estadoAgenda.selecionado ? '.selecionado' : ''].join('');
      const cel = h(`div.cal-dia${classes}`, { role: 'gridcell', 'data-dia': iso },
        h('button.cal-numero', {
          type: 'button', texto: String(dia.getDate()),
          'aria-label': `${dataLonga(iso)}${doDia.length ? `, ${doDia.length} ${doDia.length > 1 ? 'consultas' : 'consulta'}` : ''}`,
          onclick: (e) => { e.stopPropagation(); selecionar(iso); },
        }),
        h('div.cal-eventos', {},
          doDia.slice(0, 3).map((c) => h(`button.cal-evento.${STATUS_CONSULTA[c.status].classe}`, {
            type: 'button', 'aria-label': rotuloConsulta(c), title: `${c.hora} · ${c.nome}`,
            onclick: (e) => { e.stopPropagation(); formConsulta({ consulta: c }); },
          }, h('span.hora-evento', { texto: c.hora }), h('span.nome-evento', { texto: nomeCurto(c.nome) }))),
          doDia.length > 3 ? h('button.cal-mais', { type: 'button', texto: `+${doDia.length - 3} mais`, onclick: (e) => { e.stopPropagation(); selecionar(iso); } }) : null));
      // clicar no espaço vazio escolhe o dia; dois cliques já abre o agendamento
      cel.addEventListener('click', () => selecionar(iso));
      cel.addEventListener('dblclick', (e) => { if (!e.target.closest('.cal-evento')) formConsulta({ data: iso }); });
      return cel;
    })));
  }
  grade.append(h('div.cal-cabeca', { role: 'row' }, ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'].map((d) => h('span', { role: 'columnheader', texto: d }))), ...linhas);
  desenharPainel();
  return h('div.layout-cal-mes', {}, h('div.cartao.cartao-cal', {}, grade), painel);
}

// ----- Semana e dia: grade de horários -----

function vistaHorarios(consultas, dias) {
  const hoje = isoData(new Date());
  const ESCALA = 1; // px por minuto (1 h = 60 px)
  // com o atendimento preenchido: do início ao fim do expediente, com 1 h de folga de cada lado
  const at = atendimentoAgenda?.definido ? atendimentoAgenda : null;
  let hIni = at ? Math.max(0, Math.floor(minutosDe(at.inicio) / 60) * 60 - 60) : 7 * 60;
  let hFim = at ? Math.min(24 * 60, Math.ceil(minutosDe(at.fim) / 60) * 60 + 60) : 20 * 60;
  for (const c of consultas) {
    const m = minutosDe(c.hora);
    hIni = Math.min(hIni, Math.floor(m / 60) * 60);
    hFim = Math.max(hFim, Math.ceil((m + c.duracao) / 60) * 60);
  }
  hFim = Math.min(hFim, 24 * 60);
  const altura = (hFim - hIni) * ESCALA;

  const guia = h('div.cal-guia', { 'aria-hidden': 'true', style: `height:${altura}px` });
  for (let m = hIni; m < hFim; m += 60) guia.append(h('span', { texto: horaDe(m), style: `top:${(m - hIni) * ESCALA}px` }));

  // consultas que se sobrepõem dividem a largura da coluna
  const posicionar = (lista) => {
    const saida = [];
    let grupo = [], fimGrupo = -1, faixas = [];
    const fecharGrupo = () => { const n = faixas.length; grupo.forEach((x) => { x.n = n; }); grupo = []; faixas = []; fimGrupo = -1; };
    for (const c of [...lista].sort((a, b) => minutosDe(a.hora) - minutosDe(b.hora))) {
      const ini = minutosDe(c.hora), fim = ini + c.duracao;
      if (grupo.length && ini >= fimGrupo) fecharGrupo();
      let faixa = faixas.findIndex((x) => x <= ini);
      if (faixa < 0) faixa = faixas.length;
      faixas[faixa] = fim;
      const item = { c, ini, fim, faixa, n: 1 };
      grupo.push(item); saida.push(item);
      fimGrupo = Math.max(fimGrupo, fim);
    }
    if (grupo.length) fecharGrupo();
    return saida;
  };

  const cabecas = dias.map((d) => {
    const iso = isoData(d);
    return h(`button.cal-cabeca-dia${iso === hoje ? '.hoje' : ''}`, {
      type: 'button', title: 'Ver este dia', 'aria-label': `Ver ${dataLonga(iso)}`,
      onclick: () => { estadoAgenda.data = iso; estadoAgenda.vista = 'dia'; telaAgenda(); },
    }, h('span.dia-semana', { texto: DIAS_SEMANA[d.getDay()] }), h('strong', { texto: String(d.getDate()) }));
  });

  const colunas = dias.map((d) => {
    const iso = isoData(d);
    const col = h(`div.cal-coluna${iso === hoje ? '.hoje' : ''}${semAtendimento(d.getDay()) ? '.fim-semana' : ''}`, {
      style: `height:${altura}px`, title: 'Clique num horário livre para agendar',
    });
    for (const { c, ini, fim, faixa, n } of posicionar(consultas.filter((x) => x.data === iso))) {
      const alto = (fim - ini) * ESCALA;
      col.append(h(`button.cal-bloco.${STATUS_CONSULTA[c.status].classe}${alto < 45 ? '.curto' : ''}`, {
        type: 'button', 'aria-label': rotuloConsulta(c),
        style: `top:${(ini - hIni) * ESCALA + 1}px;height:${Math.max(alto, 24) - 2}px;left:calc(${(faixa / n) * 100}% + 2px);width:calc(${100 / n}% - 4px)`,
        onclick: (e) => { e.stopPropagation(); formConsulta({ consulta: c }); },
      },
      h('span.hora-evento', { texto: `${c.hora} – ${horaDe(fim)}` }),
      h('b', { texto: c.nome }),
      h('small', { texto: `${TIPOS_CONSULTA[c.tipo]} · ${STATUS_CONSULTA[c.status].rotulo}` })));
    }
    if (iso === hoje) {
      const agora = new Date().getHours() * 60 + new Date().getMinutes();
      if (agora >= hIni && agora <= hFim) col.append(h('div.linha-agora', { style: `top:${(agora - hIni) * ESCALA}px`, 'aria-hidden': 'true' }));
    }
    // clicar num horário livre abre o agendamento com dia e hora (de 30 em 30 min)
    col.addEventListener('click', (e) => {
      if (e.target !== col) return;
      const m = hIni + Math.floor(e.offsetY / ESCALA / 30) * 30;
      formConsulta({ data: iso, hora: horaDe(Math.min(m, 23 * 60 + 30)) });
    });
    return col;
  });

  return h('div.cartao.cartao-cal.rolagem-cal', {},
    h(`div.cal-horarios${dias.length === 1 ? '.um-dia' : ''}`, { style: `--dias:${dias.length}` },
      h('div.cal-topo', {}, h('span.cal-canto'), cabecas),
      h('div.cal-corpo', {}, guia, colunas)));
}

// ---------- Formulário da consulta (gaveta) ----------

async function formConsulta({ consulta = null, data = null, hora = null, pacienteId = null, sugestaoDias = null } = {}) {
  const [pacientes, at] = await Promise.all([api('GET', '/api/pacientes?ativo=1'), carregarAtendimento()]);
  if (consulta && !pacientes.some((p) => p.id === consulta.paciente_id)) pacientes.push({ id: consulta.paciente_id, nome: consulta.nome, telefone: consulta.telefone });
  // valor da consulta nova: o último usado neste navegador; senão o de Configurações › Atendimento
  const ultimoValor = (() => { try { return localStorage.getItem(chaveDoUsuario('nutriacao-valor-consulta')) || ''; } catch { return ''; } })()
    || (at.valor != null ? Number(at.valor).toFixed(2).replace('.', ',') : '');
  const dataSugerida = data || (sugestaoDias ? isoData(somarDias(new Date(), sugestaoDias)) : isoData(new Date()));

  const campoPaciente = h('select', { required: true },
    h('option', { value: '', texto: 'Escolha o paciente…' }),
    pacientes.sort((a, b) => a.nome.localeCompare(b.nome)).map((p) => h('option', { value: p.id, texto: p.nome })));
  campoPaciente.value = String(consulta?.paciente_id || pacienteId || '');
  campoPaciente.disabled = !!consulta;
  const campoData = h('input', { type: 'date', value: consulta?.data || dataSugerida, required: true });
  const campoHora = h('input', { type: 'time', value: consulta?.hora || hora || (at.definido ? at.inicio : '09:00'), step: 900, required: true });
  // durações comuns + a do consultório ("Outro" em Atendimento) + a desta consulta, se forem diferentes
  const duracaoInicial = Number(consulta?.duracao || (at.definido ? at.duracao : 60));
  const duracoes = [...new Set([30, 45, 60, 90, Number(at.duracao) || 60, duracaoInicial])].sort((x, y) => x - y);
  const campoDuracao = h('select', {}, duracoes.map((m) => h('option', { value: m, texto: `${m} min` })));
  campoDuracao.value = String(duracaoInicial);
  const campoTipo = h('select', {}, Object.entries(TIPOS_CONSULTA).map(([k, v]) => h('option', { value: k, texto: v })));
  campoTipo.value = consulta?.tipo || (pacienteId || consulta ? 'retorno' : 'primeira');
  const campoValor = h('input', { inputmode: 'decimal', placeholder: 'R$', value: consulta?.valor != null ? String(consulta.valor).replace('.', ',') : ultimoValor });
  const campoObs = h('textarea', { rows: 2, placeholder: 'Ex.: trazer exames, primeira vez online…' });
  campoObs.value = consulta?.observacoes || '';
  let status = consulta?.status || 'agendada';
  const statusBtns = h('div.segmentado.status-consulta', { role: 'radiogroup', 'aria-label': 'Situação' });
  const desenharStatus = () => statusBtns.replaceChildren(...Object.entries(STATUS_CONSULTA).map(([k, s]) => h('button', {
    type: 'button', role: 'radio', 'aria-checked': String(status === k), texto: s.rotulo, onclick: () => { status = k; desenharStatus(); },
  })));
  desenharStatus();
  const conflito = h('p.aviso-config', { hidden: true });
  const erro = h('p.erro', { hidden: true });

  // aviso de horário ocupado (não impede salvar)
  const verificarConflito = async () => {
    if (!campoData.value || !campoHora.value) return;
    let dia;
    try { dia = await api('GET', `/api/agenda?de=${campoData.value}&ate=${campoData.value}`); } catch { return; } // é só um aviso
    const minutos = (h) => { const [a, b] = h.split(':').map(Number); return a * 60 + b; };
    const ini = minutos(campoHora.value), fim = ini + Number(campoDuracao.value);
    const choque = dia.find((c) => c.id !== consulta?.id && c.status !== 'cancelada' && minutos(c.hora) < fim && minutos(c.hora) + c.duracao > ini);
    conflito.hidden = !choque;
    if (choque) conflito.textContent = `Atenção: ${choque.nome} já está agendado(a) às ${choque.hora} neste dia.`;
  };
  [campoData, campoHora, campoDuracao].forEach((c) => c.addEventListener('change', verificarConflito));

  // na consulta já marcada: abrir ficha, mandar o lembrete pronto pelo WhatsApp, registrar o pagamento
  // a mensagem segue a situação marcada: faltou → "vamos remarcar?", realizada → pós-consulta, senão o lembrete
  const MSG_POR_STATUS = { faltou: ['falta', 'Remarcar no WhatsApp'], realizada: ['pos_consulta', 'Mensagem pós-consulta'] };
  const msgAtual = () => MSG_POR_STATUS[status] || ['lembrete', 'Lembrete no WhatsApp'];
  const rotuloWhats = h('span', { texto: msgAtual()[1] });
  const lembrete = async () => abrirWhatsApp(consulta.telefone, MENSAGENS[msgAtual()[0]](consulta, { data: campoData.value, hora: campoHora.value }, await nomeDoConsultorio()));
  statusBtns.addEventListener('click', () => { rotuloWhats.textContent = msgAtual()[1]; });
  const acoesExtras = consulta ? h('div.acoes-consulta', {},
    h('a.btn.btn-mini', { href: `#/paciente/${consulta.paciente_id}` }, icone('cadastro', 16), 'Abrir ficha'),
    podeClinico() ? h('button.btn.btn-mini.primario', { type: 'button', title: 'Abre o prontuário desta consulta, com o combinado na anterior', onclick: () => { fechar(); irPara(`#/paciente/${consulta.paciente_id}/consulta/novo`); } }, '🩺 Iniciar atendimento') : null,
    h('button.btn.btn-mini', { type: 'button', onclick: lembrete, 'data-whatsapp': true }, icone('whatsapp', 16), rotuloWhats),
    veReceitas() ? h('button.btn.btn-mini', { type: 'button', onclick: () => { fechar(); formPagamento({ pacienteId: consulta.paciente_id, consulta }); } }, icone('dinheiro', 16), 'Registrar pagamento') : null) : null;

  const form = h('form', { novalidate: true },
    h('p.sub.mini', { texto: consulta ? 'Consulta' : 'Nova consulta' }),
    h('h2.titulo-detalhe', { texto: consulta ? consulta.nome : 'Agendar consulta' }),
    acoesExtras,
    h('div.campos', {},
      h('label.largo', {}, 'Paciente *', campoPaciente),
      h('label', {}, 'Data *', campoData),
      h('label', {}, 'Horário *', campoHora),
      h('label', {}, 'Duração', campoDuracao),
      h('label', {}, 'Tipo', campoTipo),
      h('label', {}, 'Valor da consulta', campoValor),
      h('div.largo.campo-status', {}, h('span.rotulo-campo', { texto: 'Situação' }), statusBtns),
      h('label.largo', {}, 'Observações', campoObs)),
    conflito, erro,
    h('div.acoes.fim', {},
      consulta ? h('button.btn.perigo', {
        type: 'button', texto: 'Excluir', onclick: async () => {
          if (!confirm('Excluir esta consulta da agenda?')) return;
          try { await api('DELETE', `/api/consultas/${consulta.id}`); } catch (err) { erro.textContent = err.message; erro.hidden = false; return; }
          fechar(); aviso('Consulta excluída.'); atualizarDepois();
        },
      }) : null,
      h('span.espaco'),
      h('button.btn', { type: 'button', 'data-fechar': true, texto: 'Cancelar' }),
      h('button.btn.primario', { type: 'submit', texto: consulta ? 'Salvar consulta' : 'Agendar' })));

  const atualizarDepois = () => {
    if (rotaAtual() === '#/agenda') telaAgenda();
    else if (rotaAtual() === '#/' || rotaAtual() === '') telaInicio();
    else window.dispatchEvent(new Event('hashchange'));
  };

  const fechar = abrirGaveta(form);
  let enviando = false; // evita agendar duas vezes com clique duplo
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (enviando) return;
    erro.hidden = true;
    if (!campoPaciente.value) { erro.textContent = 'Escolha o paciente.'; erro.hidden = false; return; }
    const valor = lerNumero(campoValor.value);
    if (Number.isNaN(valor) || valor < 0) { erro.textContent = 'Valor inválido.'; erro.hidden = false; return; }
    const corpo = {
      data: campoData.value, hora: campoHora.value, duracao: Number(campoDuracao.value), tipo: campoTipo.value, status,
      valor, observacoes: campoObs.value,
    };
    enviando = true;
    try {
      if (consulta) await api('PUT', `/api/consultas/${consulta.id}`, corpo);
      else await api('POST', `/api/pacientes/${campoPaciente.value}/consultas`, corpo);
      if (corpo.valor != null) try { localStorage.setItem(chaveDoUsuario('nutriacao-valor-consulta'), String(corpo.valor).replace('.', ',')); } catch { /* ok */ }
      fechar();
      aviso(consulta ? 'Consulta atualizada.' : `Consulta agendada para ${dataLonga(corpo.data)}, ${corpo.hora}.`);
      if (!consulta) { estadoAgenda.data = corpo.data; estadoAgenda.selecionado = corpo.data; }
      atualizarDepois();
    } catch (err) {
      erro.textContent = err.message;
      erro.hidden = false;
    } finally {
      enviando = false;
    }
  });
  verificarConflito();
  (consulta ? campoHora : campoPaciente.value ? campoData : campoPaciente).focus();
}

// ---------- Próximas consultas (Início e avisos) ----------

async function proximasConsultas(dias = 7) {
  const hoje = new Date();
  return (await api('GET', `/api/agenda?de=${isoData(hoje)}&ate=${isoData(somarDias(hoje, dias))}`))
    .filter((c) => c.status !== 'cancelada' && c.status !== 'realizada');
}
