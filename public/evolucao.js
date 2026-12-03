// Evolução: registro de atendimentos e linha do tempo do paciente.

const ADESAO = { 1: 'Muito baixa', 2: 'Baixa', 3: 'Moderada', 4: 'Boa', 5: 'Excelente' };
const TIPOS_EVENTO = {
  atendimento: { icone: '📝', rotulo: 'Atendimentos', cor: '#237046' },
  avaliacao: { icone: '📏', rotulo: 'Avaliações', cor: '#1f7a8c' },
  exame: { icone: '🧪', rotulo: 'Exames', cor: '#c98500' },
  plano: { icone: '🍽️', rotulo: 'Planos', cor: '#2f8f5b' },
  questionario: { icone: '📋', rotulo: 'Questionários', cor: '#7a5aa6' },
};
const filtroEvolucao = new Map(); // por paciente

function estrelas(n) {
  return h('span.estrelas', { title: n ? `Adesão: ${ADESAO[n]}` : 'Adesão não informada' },
    [1, 2, 3, 4, 5].map((i) => h(`span${i <= (n || 0) ? '.cheia' : ''}`, { texto: '★' })));
}

function diasEntre(a, b) {
  return Math.round((deIsoData(b) - deIsoData(a)) / 86400000);
}
const deIsoData = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };

async function painelEvolucao(container, paciente) {
  const [atendimentos, avaliacoes, exames, planos, questionarios] = await Promise.all([
    api('GET', `/api/pacientes/${paciente.id}/atendimentos`),
    api('GET', `/api/pacientes/${paciente.id}/avaliacoes`),
    api('GET', `/api/pacientes/${paciente.id}/exames`),
    api('GET', `/api/pacientes/${paciente.id}/planos`),
    ativo('questionarios') ? lerQuestionarios(paciente.id).catch(() => ({ aplicacoes: [] })) : { aplicacoes: [] },
    carregarTaco(),
  ]);

  // ----- eventos da linha do tempo -----
  const eventos = [];
  for (const q of questionarios.aplicacoes) if (questionarioPorId(q.q)) eventos.push({ tipo: 'questionario', data: q.data, item: q });
  for (const a of atendimentos) eventos.push({ tipo: 'atendimento', data: a.data, item: a });
  avaliacoes.forEach((a, i) => {
    const imc = calcImc(a.peso, a.altura);
    const ant = avaliacoes[i - 1];
    eventos.push({ tipo: 'avaliacao', data: a.data, item: a, imc, gordura: enriquecerAvaliacao(a, paciente).pctGordura, dif: ant ? a.peso - ant.peso : null });
  });
  for (const e of exames) {
    const v = comCalculados(e.valores);
    let fora = 0, total = 0;
    for (const g of CATALOGO_EXAMES) for (const it of g.itens) {
      const st = statusDe(v[it.id], faixaDe(it, paciente.sexo));
      if (st) { total++; if (st !== 'ideal') fora++; }
    }
    eventos.push({ tipo: 'exame', data: e.data, item: e, fora, total });
  }
  for (const p of planos) eventos.push({ tipo: 'plano', data: p.data, item: p, kcal: (p.dias?.length >= 2 ? mediaDosDias(p.dias) : totalPlano(p.refeicoes)).kcal });
  eventos.sort((a, b) => b.data.localeCompare(a.data) || b.item.id - a.item.id);

  // ----- indicadores -----
  const ultimo = atendimentos[atendimentos.length - 1];
  const comAdesao = atendimentos.filter((a) => a.adesao);
  const media = comAdesao.length ? comAdesao.reduce((s, a) => s + a.adesao, 0) / comAdesao.length : null;
  const primeiraData = eventos.length ? eventos[eventos.length - 1].data : null;
  const pesoIni = avaliacoes[0], pesoFim = avaliacoes[avaliacoes.length - 1];

  const kpis = h('div.kpis', {},
    h('div.kpi', {}, h('span.kpi-rotulo', { texto: 'Atendimentos' }), h('strong.kpi-grande', { texto: String(atendimentos.length) }),
      h('span.kpi-sub', { texto: primeiraData ? `acompanhamento desde ${dataBR(primeiraData)}` : 'nenhum registro ainda' })),
    h('div.kpi', {}, h('span.kpi-rotulo', { texto: 'Último atendimento' }), h('strong', { texto: ultimo ? dataBR(ultimo.data) : '—' }),
      h('span.kpi-sub', { texto: ultimo ? `há ${diasEntre(ultimo.data, hojeIso())} dia(s)` : '' })),
    h('div.kpi', {}, h('span.kpi-rotulo', { texto: 'Adesão média' }), estrelas(media ? Math.round(media) : 0),
      h('span.kpi-sub', { texto: media ? `${fmtNum(media, 1)} de 5 · ${ADESAO[Math.round(media)]}` : 'sem avaliações de adesão' })),
    h('div.kpi', {}, h('span.kpi-rotulo', { texto: 'Peso no período' }),
      pesoIni && pesoFim && pesoIni !== pesoFim ? variacao(pesoFim.peso - pesoIni.peso) : h('strong', { texto: pesoFim ? fmtKg(pesoFim.peso) : '—' }),
      h('span.kpi-sub', { texto: pesoIni && pesoFim && pesoIni !== pesoFim ? `${fmtKg(pesoIni.peso)} → ${fmtKg(pesoFim.peso)}` : '' })));

  if (!eventos.length) {
    container.replaceChildren(kpis, h('div.cartao.vazio-exames', {},
      h('div.vazio-icone', { texto: '📈' }),
      h('h3', { texto: 'A linha do tempo ainda está vazia' }),
      h('p', { texto: 'Registre cada atendimento (queixas, adesão, conduta). Avaliações, exames e planos também aparecem aqui automaticamente.' }),
      h('a.btn.primario', { href: `#/paciente/${paciente.id}/consulta/novo`, texto: '+ Registrar primeira consulta' })));
    return;
  }

  const filtro = filtroEvolucao.get(paciente.id) || 'todos';
  const contagem = (t) => eventos.filter((e) => e.tipo === t).length;
  const chips = h('div.filtros-evolucao', {},
    h(`button${filtro === 'todos' ? '.ativo' : ''}`, { texto: `Tudo (${eventos.length})`, onclick: () => { filtroEvolucao.set(paciente.id, 'todos'); painelEvolucao(container, paciente); } }),
    Object.entries(TIPOS_EVENTO).map(([t, d]) => h(`button${filtro === t ? '.ativo' : ''}`, {
      texto: `${d.icone} ${d.rotulo} (${contagem(t)})`, disabled: !contagem(t),
      onclick: () => { filtroEvolucao.set(paciente.id, t); painelEvolucao(container, paciente); },
    })));

  const visiveis = eventos.filter((e) => filtro === 'todos' || e.tipo === filtro);
  container.replaceChildren(kpis, chips, h('ol.linha-tempo', {}, visiveis.map((e) => itemLinhaTempo(e, container, paciente))));
}

function itemLinhaTempo(e, container, paciente) {
  const d = TIPOS_EVENTO[e.tipo];
  let titulo, corpo = [], acao = null;

  if (e.tipo === 'atendimento') {
    const a = e.item;
    titulo = h('span', {}, 'Atendimento ', estrelas(a.adesao));
    const bloco = (rotulo, texto) => texto ? h('div.bloco-atendimento', {}, h('span.kpi-rotulo', { texto: rotulo }), h('p', { texto })) : null;
    const m = a.medidas || {};
    const medidas = [m.peso != null && `Peso ${fmtKg(m.peso)}`, m.cintura != null && `Cintura ${fmtNum(m.cintura, 1)} cm`,
      m.quadril != null && `Quadril ${fmtNum(m.quadril, 1)} cm`, m.gordura_pct != null && `Gordura ${fmtNum(m.gordura_pct, 1)}%`, m.pa && `PA ${m.pa}`].filter(Boolean);
    corpo = [medidas.length ? h('div.numeros-evento', {}, medidas.map((t) => h('span', { texto: t }))) : null,
      bloco('Anamnese rápida', semTopicosVazios(a.anamnese)), bloco('Queixas / relato', a.queixas), bloco('Conduta', a.conduta), bloco('Próximos passos', a.proximos_passos), bloco('Observações', a.observacoes)];
    acao = h('div.acoes', {},
      h('a.btn.btn-mini', { href: `#/paciente/${paciente.id}/consulta/${a.id}/pdf`, title: 'Resumo da consulta em PDF', texto: '📄' }),
      h('a.btn.btn-mini', { href: `#/paciente/${paciente.id}/consulta/${a.id}`, texto: 'Abrir' }));
  } else if (e.tipo === 'avaliacao') {
    titulo = 'Avaliação antropométrica';
    corpo = [h('div.numeros-evento', {},
      h('span', {}, 'Peso ', h('b', { texto: fmtKg(e.item.peso) }), e.dif != null ? [' ', variacao(e.dif)] : null),
      h('span', {}, 'IMC ', h('b', { texto: fmtNum(e.imc, 1) })),
      e.item.medidas.c_cintura ? h('span', {}, 'Cintura ', h('b', { texto: `${fmtNum(e.item.medidas.c_cintura, 1)} cm` })) : null,
      e.gordura != null ? h('span', {}, 'Gordura ', h('b', { texto: `${fmtNum(e.gordura, 1)}%` })) : null)];
    acao = h('a.btn.btn-mini', { href: `#/paciente/${paciente.id}/antropometria`, texto: 'Ver' });
  } else if (e.tipo === 'questionario') {
    const q = questionarioPorId(e.item.q);
    const r = e.item.resultado || {};
    titulo = `${q.curto}: ${r.rotulo || ''}`;
    corpo = [h(`p.${r.nivel === 'alerta' ? 'cor-alto' : r.nivel === 'atencao' ? 'cor-baixo' : 'cor-ideal'}`, { texto: r.texto || '' })];
    acao = h('button.btn.btn-mini', { type: 'button', texto: 'Ver', onclick: () => aplicarQuestionario(paciente, e.item, () => painelEvolucao(container, paciente)) });
  } else if (e.tipo === 'exame') {
    titulo = `Exame laboratorial${e.item.laboratorio ? ` · ${e.item.laboratorio}` : ''}`;
    corpo = [h('div.numeros-evento', {},
      h('span', {}, h('b', { texto: String(e.total) }), ' marcadores com referência'),
      e.fora ? h('span.cor-alto', {}, h('b', { texto: String(e.fora) }), ' fora do ideal') : h('span.cor-ideal', { texto: '✓ todos no ideal' }))];
    acao = h('a.btn.btn-mini', { href: `#/paciente/${paciente.id}/exames`, texto: 'Ver' });
  } else {
    titulo = e.item.titulo === 'Plano alimentar' ? 'Plano alimentar' : `Plano alimentar · ${e.item.titulo}`;
    corpo = [h('div.numeros-evento', {},
      h('span', {}, h('b', { texto: `${fmtNum(e.kcal, 0)} kcal` })),
      h('span', { texto: `${e.item.refeicoes.length} refeições` }))];
    acao = h('a.btn.btn-mini', { href: `#/paciente/${paciente.id}/plano/${e.item.id}`, texto: 'Abrir' });
  }

  return h('li.evento', { style: `--cor:${d.cor}` },
    h('span.marcador-evento', { texto: d.icone }),
    h('div.cartao.conteudo-evento', {},
      h('header', {}, h('div', {}, h('small', { texto: dataBR(e.data) }), h('b', {}, titulo)), acao),
      corpo.filter(Boolean)));
}
