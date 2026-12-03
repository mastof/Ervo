// Tela inicial: visão geral do consultório.

function saudacao() {
  const hora = new Date().getHours();
  return hora < 12 ? 'Bom dia!' : hora < 18 ? 'Boa tarde!' : 'Boa noite!';
}

function iniciais(nome) {
  const partes = nome.trim().split(/\s+/);
  return ((partes[0]?.[0] || '') + (partes.length > 1 ? partes[partes.length - 1][0] : '')).toUpperCase();
}

const CORES_AVATAR = ['#237046', '#1f7a8c', '#8a5a00', '#7b4b94', '#2f8f5b', '#4a6fa5', '#a8502e'];
function avatar(nome, id) {
  return h('span.avatar', { style: `background:${CORES_AVATAR[id % CORES_AVATAR.length]}`, texto: iniciais(nome) });
}

function cartaoKpi(icone, cor, rotulo, valor, sub) {
  return h('div.kpi-inicio', {},
    h('span.kpi-icone', { style: `background:${cor}22;color:${cor}`, texto: icone }),
    h('span.kpi-rotulo', { texto: rotulo }),
    h('strong.kpi-valor', { texto: valor }),
    sub ? h('span.kpi-sub', { texto: sub }) : null);
}

function cartaoLista(titulo, icone, verTodos, conteudo) {
  return h('section.cartao.cartao-inicio', {},
    h('header.cartao-titulo', {},
      h('h3', {}, h('span', { texto: icone }), titulo),
      verTodos ? h('a.ver-todos', { href: verTodos, texto: 'Ver todos' }) : null),
    conteudo);
}

function diasDesde(iso) {
  const [a, m, d] = iso.split('-').map(Number);
  return Math.floor((Date.now() - new Date(a, m - 1, d)) / 86400000);
}

// Avaliações por mês, últimos 6 meses (095 bar-chart-hover)
function graficoPorMes(porMes) {
  const hoje = new Date();
  const meses = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(hoje.getFullYear(), hoje.getMonth() - 5 + i, 1);
    const chave = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    return { chave, rotulo: d.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', ''), n: porMes.find((m) => m.mes === chave)?.n || 0 };
  });
  const max = Math.max(1, ...meses.map((m) => m.n));
  return h('div.barras-mes', { role: 'list', 'aria-label': 'Avaliações por mês' }, meses.map((m, i) =>
    h(`div.barra-mes${i === 5 ? '.atual' : ''}`, { role: 'listitem', tabindex: '0', 'aria-label': `${m.rotulo}: ${m.n} avaliação(ões)` },
      h('span.valor-barra', { texto: String(m.n) }),
      h('span.coluna-barra', { style: `--alt:${Math.round((m.n / max) * 100)}px; --i:${i}` }),
      h('small', { texto: m.rotulo }))));
}

// Metas em andamento (099 activity-rings): progresso da primeira avaliação até a meta
function cartaoMetasInicio(lista) {
  const itens = lista.map((m) => {
    const avs = m.avaliacoes.map((a) => enriquecerAvaliacao(a, m));
    const aneis = [
      ['peso', 'Peso', (a) => a.peso],
      ['gordura', '% gordura', (a) => a.pctGordura],
      ['cintura', 'Cintura', (a) => a.medidas.c_cintura ?? null],
    ].filter(([k]) => m.metas[k] != null).map(([k, rotulo, valor]) => {
      const com = avs.filter((a) => valor(a) != null);
      const p = com.length ? progressoMeta(valor(com[0]), valor(com[com.length - 1]), m.metas[k]) : 0;
      return { chave: k, rotulo, pct: p ?? 0, cor: CORES_ANEIS[k] };
    });
    return { m, aneis };
  }).filter((x) => x.aneis.length);
  if (!itens.length) return null;
  return h('section.cartao.cartao-inicio', {},
    h('header.cartao-titulo', {}, h('h3', {}, icone('alvo', 18), 'Metas em andamento')),
    h('div.lista-metas-inicio', {}, itens.map(({ m, aneis }) => h('a.meta-inicio', { href: `#/paciente/${m.id}/antropometria` },
      aneisMetas(aneis, 64),
      h('span.item-texto', {}, h('b', { texto: m.nome }),
        h('span.legenda-aneis', {}, aneis.map((a) => h('span', {}, h('i', { style: `background:${a.cor}` }), `${a.rotulo} ${Math.round(a.pct * 100)}%`))))))));
}

// Próximas consultas (7 dias): hoje em destaque, com lembrete por WhatsApp
function cartaoProximasConsultas(consultas) {
  if (!consultas.length) {
    return h('div.vazio-mini.vazio-com-acao', {}, h('span', { texto: 'Nenhuma consulta nos próximos 7 dias.' }),
      h('button.btn.btn-mini', { type: 'button', onclick: () => formConsulta({}) }, icone('mais', 16), 'Agendar'));
  }
  const hoje = isoData(new Date());
  return h('div.lista-inicio', {}, consultas.slice(0, 6).map((c) => h('div.item-inicio.item-consulta', {},
    h('span.dia-consulta' + (c.data === hoje ? '.hoje' : ''), {}, h('b', { texto: c.data === hoje ? 'Hoje' : DIAS_SEMANA[deIso(c.data).getDay()] }), h('small', { texto: c.hora })),
    h('button.item-texto.botao-texto', { type: 'button', onclick: () => formConsulta({ consulta: c }) },
      h('b', { texto: c.nome }), h('small', { texto: `${TIPOS_CONSULTA[c.tipo]} · ${dataBR(c.data)}` })),
    h('span.selo-status.' + STATUS_CONSULTA[c.status].classe, { texto: STATUS_CONSULTA[c.status].rotulo }),
    h('button.icone-btn', { type: 'button', 'data-whatsapp': true, 'aria-label': `Lembrete por WhatsApp para ${c.nome}`, title: 'Lembrete no WhatsApp',
      onclick: async () => abrirWhatsApp(c.telefone, MENSAGENS.lembrete(c, c, await nomeDoConsultorio())) }, icone('whatsapp', 17)))));
}

// "O que pede atenção" (visual novo, tema-novo.css): consultas de hoje, aniversários de hoje e avaliações pendentes
function cartaoAtencaoInicio(consultas, r, hoje) {
  const hojeIso = isoData(hoje);
  const itens = [];
  for (const c of consultas.filter((x) => x.data === hojeIso && x.status !== 'cancelada')) {
    itens.push(h('button.atencao-item.hoje', { type: 'button', onclick: () => formConsulta({ consulta: c }) },
      h('i', {}, icone('calendario', 15)),
      h('span', {}, h('b', { texto: c.nome }), h('small', { texto: `Consulta hoje às ${c.hora} · ${TIPOS_CONSULTA[c.tipo] || 'Consulta'}` })),
      h('em', { texto: '›' })));
  }
  for (const p of r.aniversariantes || []) {
    const [, m, d] = p.data_nascimento.split('-');
    if (Number(d) !== hoje.getDate() || Number(m) !== hoje.getMonth() + 1) continue;
    itens.push(h('a.atencao-item.festa', { href: `#/paciente/${p.id}` },
      h('i', {}, icone('bolo', 15)), h('span', {}, h('b', { texto: p.nome }), h('small', { texto: 'Faz aniversário hoje' })), h('em', { texto: '›' })));
  }
  if (podeClinico() && ativo('inicio_pendentes')) {
    for (const p of (r.sem_avaliacao || []).slice(0, 3)) {
      itens.push(h('a.atencao-item', { href: `#/paciente/${p.id}/antropometria` },
        h('i', { texto: '↑' }),
        h('span', {}, h('b', { texto: p.nome }), h('small', { texto: p.ultima ? `Avaliação pendente: a última foi há ${diasDesde(p.ultima)} dias` : 'Avaliação pendente: nenhuma registrada' })),
        h('em', { texto: '›' })));
    }
  }
  const n = itens.length;
  return h('section.atencao-inicio', { 'aria-label': 'O que pede atenção hoje' },
    h('div.atencao-topo', {},
      h('div', {}, h('small', { texto: 'Hoje' }), h('h2', { texto: 'O que pede atenção' })),
      h('span.atencao-total', { texto: n ? `${n} ${n === 1 ? 'ponto' : 'pontos'} de atenção` : 'Tudo em dia' })),
    h('ul.atencao-lista', {}, n ? itens.slice(0, 6).map((i) => h('li', {}, i))
      : h('li', {}, h('p.atencao-vazio', { texto: 'Nenhuma consulta, aniversário ou avaliação pendente para hoje.' }))));
}

async function telaInicio() {
  const vez = vezDaTela;
  const visualNovo = document.documentElement.classList.contains('visual-novo') && document.documentElement.dataset.tema !== 'escuro';
  const [r, consultas] = await Promise.all([api('GET', '/api/resumo'), proximasConsultas(7).catch(() => [])]);
  const hoje = new Date();
  const mes = hoje.toLocaleDateString('pt-BR', { month: 'long' });

  const ultimasAvaliacoes = r.ultimas_avaliacoes.length
    ? h('div.lista-inicio', {}, r.ultimas_avaliacoes.map((a) => {
      const imc = calcImc(a.peso, a.altura);
      const classe = classificarImc(imc, idadeEm(a.data_nascimento, a.data));
      return h('a.item-inicio', { href: `#/paciente/${a.paciente_id}/antropometria` },
        avatar(a.nome, a.paciente_id),
        h('span.item-texto', {}, h('b', { texto: a.nome }), h('small', { texto: dataBR(a.data) })),
        h('span.item-numeros', {},
          h('b', { texto: `${fmtNum(a.peso, 1)} kg` }),
          h('small', { texto: `IMC ${fmtNum(imc, 1)}` })),
        selo(classe, ''));
    }))
    : h('p.vazio-mini', { texto: 'Nenhuma avaliação registrada ainda. Abra um paciente e use a aba Antropometria.' });

  const ultimosPacientes = r.ultimos_pacientes.length
    ? h('div.lista-inicio', {}, r.ultimos_pacientes.map((p) =>
      h('a.item-inicio', { href: `#/paciente/${p.id}` },
        avatar(p.nome, p.id),
        h('span.item-texto', {}, h('b', { texto: p.nome }), h('small', { texto: p.objetivo || 'Sem objetivo definido' })),
        h('small.item-data', { texto: dataBR(p.criado_em.slice(0, 10)) }))))
    : h('p.vazio-mini', { texto: 'Nenhum paciente cadastrado.' });

  const semAvaliacao = r.sem_avaliacao.length
    ? h('div.lista-alertas', {}, r.sem_avaliacao.slice(0, 5).map((p) =>
      h('a.alerta', { href: `#/paciente/${p.id}/antropometria` },
        h('span.ponto-alerta', { style: `background:${p.ultima ? '#f2c94c' : '#eb5757'}` }),
        h('span', {}, h('b', { texto: p.nome }), h('small', {
          texto: p.ultima ? `Última avaliação há ${diasDesde(p.ultima)} dias` : 'Nenhuma avaliação registrada',
        })))),
      r.sem_avaliacao.length > 5 ? h('small.sub', { texto: `+ ${r.sem_avaliacao.length - 5} paciente(s)` }) : null)
    : h('p.vazio-mini', { texto: '✓ Todos os pacientes ativos foram avaliados nos últimos 60 dias.' });

  const aniversariantes = r.aniversariantes.length
    ? h('div.lista-alertas', {}, r.aniversariantes.map((p) => {
      const [, m, d] = p.data_nascimento.split('-');
      const ehHoje = Number(d) === hoje.getDate() && Number(m) === hoje.getMonth() + 1;
      const link = h('a.alerta', { href: `#/paciente/${p.id}` },
        h('span.dia-aniversario', { texto: d }),
        h('span', {}, h('b', { texto: p.nome }), h('small', { texto: ehHoje ? '🎉 É hoje!' : `${idadeEm(p.data_nascimento, `${hoje.getFullYear()}-${m}-${d}`)} anos` })));
      // no dia: parabéns pelo WhatsApp com o modelo de mensagem (Configurações › Modelos de mensagem)
      return ehHoje && p.telefone ? h('div.alerta-com-acao', {}, link,
        h('button.icone-btn', { type: 'button', 'data-whatsapp': true, 'aria-label': `Parabéns por WhatsApp para ${p.nome}`, title: 'Parabéns no WhatsApp',
          onclick: async () => abrirWhatsApp(p.telefone, MENSAGENS.aniversario(p, null, await nomeDoConsultorio())) }, icone('whatsapp', 17))) : link;
    }))
    : h('p.vazio-mini', { texto: `Nenhum aniversariante em ${mes}.` });

  if (telaMudou(vez)) return; // a pessoa já foi para outra tela
  const dataExtenso = hoje.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).replace(/^./, (c) => c.toUpperCase());
  app.replaceChildren(
    h('section.boas-vindas', {},
      h('div', {},
        visualNovo ? h('p.sobretitulo', { texto: 'Visão geral do consultório' }) : null,
        h('h1', { texto: saudacao() }),
        visualNovo ? null : h('p.sub', { texto: dataExtenso })),
      h('div.acoes-inicio', {},
        visualNovo ? h('span.data-inicio', { texto: dataExtenso }) : null,
        // ações rápidas como ícones, com dica ao passar o mouse (no visual novo, "Novo paciente" vira o botão principal)
        [['#/novo', 'novo', 'Novo paciente'], ['#/agenda', 'calendario', 'Agenda'], ['#/pacientes', 'pacientes', 'Ver pacientes'], ['#/financeiro', 'dinheiro', 'Financeiro'], ['#/modelos', 'modelos', 'Modelos de plano']]
          .filter(([href]) => rotaPermitida(href) && !(visualNovo && href === '#/novo'))
          .map(([href, ic, rotulo]) => h('a.acao-icone', { href, 'aria-label': rotulo, 'data-dica': rotulo }, icone(ic, 20))),
        ativo('tour') ? h('button.btn', { type: 'button', onclick: iniciarTour }, icone('bussola', 18), 'Conhecer o sistema') : null,
        visualNovo && rotaPermitida('#/novo') ? h('a.btn.primario', { href: '#/novo' }, icone('mais', 16), 'Novo paciente') : null)),

    h('div.kpis-inicio', {},
      cartaoKpi('👥', '#2f8f5b', 'Pacientes ativos', String(r.ativos), `${r.total} cadastrados no total`),
      cartaoKpi('🆕', '#1f7a8c', 'Novos no mês', String(r.novos_mes), `cadastrados em ${mes}`),
      podeClinico() ? cartaoKpi('📏', '#7b4b94', 'Avaliações no mês', String(r.avaliacoes_mes), 'antropométricas') : null,
      podeClinico() ? cartaoKpi('🧪', '#c98500', 'Exames no mês', String(r.exames_mes), 'laboratoriais lançados') : null),

    visualNovo ? cartaoAtencaoInicio(consultas, r, hoje) : null,

    h('div.grade-inicio', {},
      h('div.coluna-principal', {},
        ativo('agenda') && ativo('inicio_consultas') ? cartaoLista('Próximas consultas', '📅', '#/agenda', cartaoProximasConsultas(consultas)) : null,
        podeClinico() ? cartaoLista('Últimas avaliações', '📏', null, ultimasAvaliacoes) : null,
        ativo('inicio_grafico') ? cartaoLista('Avaliações por mês', '📊', null, graficoPorMes(r.avaliacoes_por_mes || [])) : null,
        cartaoLista('Últimos pacientes cadastrados', '👥', '#/pacientes', ultimosPacientes)),
      h('div.coluna-lateral', {},
        ativo('metas') && ativo('inicio_metas') ? cartaoMetasInicio(r.metas_andamento || []) : null,
        !ativo('inicio_pendentes') ? null : cartaoLista('Avaliação pendente', '⏰', null,
          h('div', {}, h('p.sub.mini.legenda-alerta', { texto: 'Pacientes ativos sem avaliação há mais de 60 dias' }), semAvaliacao)),
        ativo('inicio_aniversariantes') ? cartaoLista(`Aniversariantes de ${mes}`, '🎂', null, aniversariantes) : null)),
  );

  // tour de primeiro uso: abre sozinho uma única vez por pessoa (marca no servidor, ver tour.js › marcarTourVisto).
  // Quem já tinha visto neste navegador antes da marca no servidor só tem a marca copiada para lá.
  let viuAqui = null;
  try { viuAqui = localStorage.getItem(chaveDoUsuario('nutriacao-tour')); } catch { /* sem armazenamento: vale o servidor */ }
  if (!SESSAO.usuario.tour_visto && viuAqui) marcarTourVisto();
  else if (!SESSAO.usuario.tour_visto && ativo('tour')) setTimeout(() => { if ((rotaAtual() || '#/') === '#/' && !document.querySelector('.tour')) iniciarTour(); }, 600);
}
