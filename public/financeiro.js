// Financeiro: pagamentos, pendências, resumo do mês e recibo em PDF.

const FORMAS_PAGAMENTO = ['Pix', 'Dinheiro', 'Cartão de crédito', 'Cartão de débito', 'Transferência', 'Convênio'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

// Valor por extenso (para o recibo): até 999.999,99
function porExtenso(valor) {
  const un = ['', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
  const dez = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
  const cen = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];
  const ate999 = (n) => {
    if (n === 0) return '';
    if (n === 100) return 'cem';
    const c = Math.floor(n / 100), r = n % 100;
    const resto = r < 20 ? un[r] : dez[Math.floor(r / 10)] + (r % 10 ? ` e ${un[r % 10]}` : '');
    return [cen[c], resto].filter(Boolean).join(' e ');
  };
  const inteiro = Math.floor(Math.round(valor * 100) / 100);
  const centavos = Math.round(valor * 100) % 100;
  const mil = Math.floor(inteiro / 1000), resto = inteiro % 1000;
  let reais = '';
  if (mil) reais = (mil === 1 ? 'mil' : `${ate999(mil)} mil`) + (resto ? (resto < 100 || resto % 100 === 0 ? ' e ' : ' ') + ate999(resto) : '');
  else reais = ate999(resto);
  const partes = [];
  if (inteiro) partes.push(`${reais} ${inteiro === 1 ? 'real' : 'reais'}`);
  if (centavos) partes.push(`${ate999(centavos)} ${centavos === 1 ? 'centavo' : 'centavos'}`);
  return partes.join(' e ') || 'zero reais';
}

const CATEGORIAS_DESPESA = [
  'Aluguel e condomínio', 'Contas (luz, água, internet, telefone)', 'Sistema e softwares', 'Materiais e equipamentos',
  'Marketing e divulgação', 'Impostos, taxas e CRN', 'Contador', 'Cursos e congressos', 'Transporte', 'Salários e terceiros', 'Outros',
];
const corCategoria = (i) => `hsl(${(18 + i * 37) % 360} 55% 48%)`;

const estadoFinanceiro = { mes: null, aba: 'geral' };

async function telaFinanceiro() {
  const vez = vezDaTela;
  const hoje = new Date();
  const hojeIso = isoData(hoje);
  if (!estadoFinanceiro.mes) estadoFinanceiro.mes = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}`;
  const [a, m] = estadoFinanceiro.mes.split('-').map(Number);
  const de = `${estadoFinanceiro.mes}-01`;
  const ate = isoData(new Date(a, m, 0));
  const [dados, consultasMes] = await Promise.all([
    api('GET', `/api/financeiro?de=${de}&ate=${ate}`),
    api('GET', `/api/agenda?de=${de}&ate=${ate}`),
  ]);
  // o servidor só manda as partes que esta pessoa pode ver (acesso): listas de receitas e/ou despesas, e os
  // totais prontos do Resumo. Quem não vê despesas recebe os números do mês, mas não a lista de contas.
  const { acesso = {}, pagamentos = [], pendentes = [], despesas = [], despesas_pendentes: despesasPendentes = [], fixas = [], resumo = null } = dados;
  const pode = { exportar: !!acessoFinanceiro().exportar, ...acesso };

  // números do mês (Resumo): vêm prontos do servidor
  const r = resumo || { recebido: 0, pagos: 0, a_receber: 0, pendentes: 0, gasto: 0, despesas_pagas: 0, a_pagar_mes: 0, por_forma: [], por_categoria: [], serie: [] };
  const { recebido, gasto, a_pagar_mes: aPagarMes, serie } = r;
  const resultado = recebido - gasto;
  const margem = recebido ? (resultado / recebido) * 100 : null;
  // totais das listas (abas Receitas e Despesas)
  const somaLista = (l) => l.reduce((s, x) => s + x.valor, 0);
  const recebidoLista = somaLista(pagamentos.filter((g) => g.status === 'pago'));
  const aReceber = somaLista(pendentes);
  const vencidas = despesasPendentes.filter((d) => d.data < hojeIso);
  const vencendo = despesasPendentes.filter((d) => d.data >= hojeIso && d.data <= isoData(somarDias(hoje, 7)));
  const realizadas = consultasMes.filter((c) => c.status === 'realizada');
  const semPagamento = pode.receitas ? realizadas.filter((c) => !c.pago && !pagamentos.some((g) => g.consulta_id === c.id)) : [];
  const totalDe = (lista, nome) => lista.find((x) => x.nome === nome)?.total || 0;
  const porForma = FORMAS_PAGAMENTO.map((f) => [f, totalDe(r.por_forma, f)])
    .concat(r.por_forma.filter((x) => !FORMAS_PAGAMENTO.includes(x.nome)).map((x) => [x.nome, x.total])).filter(([, v]) => v > 0);
  const porCategoria = CATEGORIAS_DESPESA.map((c, i) => [c, totalDe(r.por_categoria, c), i])
    .concat(r.por_categoria.filter((x) => !CATEGORIAS_DESPESA.includes(x.nome)).map((x, k) => [x.nome, x.total, CATEGORIAS_DESPESA.length + k]))
    .filter(([, v]) => v > 0).sort((x, y) => y[1] - x[1]);
  const totalCategorias = porCategoria.reduce((s, [, v]) => s + v, 0);
  const nomeMes = `${MESES[m - 1]} de ${a}`;

  const recarregar = () => telaFinanceiro();
  // ações dos menus: se o servidor recusar, mostra o motivo em vez de falhar em silêncio
  const tentar = (fn) => async () => { try { await fn(); } catch (e) { aviso(e.message); } };
  const ir = (n) => { const d = new Date(a, m - 1 + n, 1); estadoFinanceiro.mes = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; recarregar(); };

  // ----- tabelas -----
  const linhaReceita = (g) => h('tr', {},
    h('td', { texto: dataBR(g.data) }),
    h('td', {}, h('a.link-paciente', { href: `#/paciente/${g.paciente_id}/documentos`, texto: g.nome }), g.descricao ? h('div.detalhe', { texto: g.descricao }) : null),
    h('td', { texto: g.forma || '—' }),
    h('td.valor-moeda.receita', { texto: moeda(g.valor) }),
    h('td', {}, h(`span.selo-status.${g.status === 'pago' ? 'ideal' : 'baixo'}`, { texto: g.status === 'pago' ? 'Recebido' : 'A receber' })),
    h('td.acoes-linha', {}, menuAcoes([
      g.status === 'pago' ? { rotulo: 'Recibo em PDF', ic: 'recibo', href: `#/recibo/${g.id}` } : null,
      g.status === 'pendente' ? { rotulo: 'Marcar como recebido', ic: 'check', acao: tentar(async () => { await api('PUT', `/api/pagamentos/${g.id}`, { ...g, status: 'pago' }); aviso('Pagamento confirmado.'); recarregar(); }) } : null,
      { rotulo: 'Editar', ic: 'editar', acao: () => formPagamento({ pagamento: g }) },
      g.status === 'pendente' ? { rotulo: 'WhatsApp: lembrete de pagamento', ic: 'whatsapp', acao: async () => abrirWhatsApp(g.telefone, MENSAGENS.cobranca(g, null, await nomeDoConsultorio(), g.valor)) } : null,
      { rotulo: 'Excluir', ic: 'lixeira', perigo: true, acao: tentar(async () => { if (!confirm(`Excluir o pagamento de ${moeda(g.valor)} de ${g.nome}?`)) return; await api('DELETE', `/api/pagamentos/${g.id}`); aviso('Pagamento excluído.'); recarregar(); }) },
    ].filter(Boolean), { rotulo: `Ações do pagamento de ${g.nome}` })));

  const situacaoDespesa = (d) => (d.status === 'pago' ? ['ideal', 'Paga'] : d.data < hojeIso ? ['alto', 'Vencida'] : ['baixo', 'A pagar']);
  const linhaDespesa = (d) => {
    const [cls, txt] = situacaoDespesa(d);
    return h('tr', {},
      h('td', { texto: dataBR(d.data) }),
      h('td', {}, h('b', { texto: d.descricao }), d.fixa_id ? h('span.etiqueta.fixa', { texto: 'Fixa' }) : null, d.observacoes ? h('div.detalhe', { texto: d.observacoes }) : null),
      h('td', {}, h('span.categoria-despesa', { style: `--cor:${corCategoria(Math.max(0, CATEGORIAS_DESPESA.indexOf(d.categoria)))}` }, d.categoria)),
      h('td.valor-moeda.despesa', { texto: moeda(d.valor) }),
      h('td', {}, h(`span.selo-status.${cls}`, { texto: txt })),
      h('td.acoes-linha', {}, menuAcoes([
        d.status === 'pendente' ? { rotulo: 'Marcar como paga', ic: 'check', acao: tentar(async () => { await api('PUT', `/api/despesas/${d.id}`, { ...d, status: 'pago', pago_em: hojeIso }); aviso('Despesa paga.'); recarregar(); }) } : null,
        d.status === 'pago' ? { rotulo: 'Voltar para a pagar', ic: 'relogio', acao: tentar(async () => { await api('PUT', `/api/despesas/${d.id}`, { ...d, status: 'pendente' }); recarregar(); }) } : null,
        { rotulo: 'Editar', ic: 'editar', acao: () => formDespesa({ despesa: d }) },
        { rotulo: 'Excluir', ic: 'lixeira', perigo: true, acao: tentar(async () => { if (!confirm(`Excluir a despesa "${d.descricao}" (${moeda(d.valor)})?`)) return; await api('DELETE', `/api/despesas/${d.id}`); aviso('Despesa excluída.'); recarregar(); }) },
      ].filter(Boolean), { rotulo: `Ações da despesa ${d.descricao}` })));
  };

  const tabela = (cabecalhos, lista, linha, vazio) => (lista.length
    ? h('div.tabela-wrap', {}, h('table.tabela.tabela-financeiro', {},
      h('thead', {}, h('tr', {}, cabecalhos.map((t) => h('th', { texto: t })))),
      h('tbody', {}, lista.map(linha))))
    : h('p.vazio-mini', { texto: vazio }));

  // ----- gráfico: 12 meses de receitas × despesas, com a linha do resultado -----
  function graficoSerie() {
    const L = 760, A = 250, mg = { e: 56, d: 12, t: 16, b: 34 };
    const max = Math.max(1, ...serie.flatMap((s) => [s.receitas, s.despesas]));
    const minRes = Math.min(0, ...serie.map((s) => s.receitas - s.despesas));
    const lo = minRes, hi = max * 1.1;
    const larg = (L - mg.e - mg.d) / serie.length;
    const y = (v) => mg.t + (1 - (v - lo) / (hi - lo)) * (A - mg.t - mg.b);
    let s = '';
    for (let i = 0; i <= 4; i++) {
      const v = lo + ((hi - lo) * i) / 4;
      s += `<line x1="${mg.e}" x2="${L - mg.d}" y1="${y(v)}" y2="${y(v)}" stroke="var(--borda-suave)"/>`;
      s += `<text x="${mg.e - 6}" y="${y(v) + 4}" text-anchor="end" font-size="10" fill="var(--suave)">${v >= 1000 ? `${fmtNum(v / 1000, 1)} mil` : fmtNum(v, 0)}</text>`;
    }
    if (lo < 0) s += `<line x1="${mg.e}" x2="${L - mg.d}" y1="${y(0)}" y2="${y(0)}" stroke="var(--suave)" opacity=".6"/>`;
    const pts = [];
    serie.forEach((p, i) => {
      const x0 = mg.e + i * larg, bw = Math.min(16, larg * 0.32);
      const atual = p.mes === estadoFinanceiro.mes;
      if (atual) s += `<rect x="${x0 + 2}" y="${mg.t}" width="${larg - 4}" height="${A - mg.t - mg.b}" rx="6" fill="var(--primaria-suave)"/>`;
      s += `<rect class="barra-serie" x="${x0 + larg / 2 - bw - 1}" y="${y(p.receitas)}" width="${bw}" height="${Math.max(0, y(0) - y(p.receitas))}" rx="3" fill="var(--st-ideal)" style="--i:${i}"><title>Receitas ${p.mes}: ${moeda(p.receitas)}</title></rect>`;
      s += `<rect class="barra-serie" x="${x0 + larg / 2 + 1}" y="${y(p.despesas)}" width="${bw}" height="${Math.max(0, y(0) - y(p.despesas))}" rx="3" fill="#e8743b" style="--i:${i}"><title>Despesas ${p.mes}: ${moeda(p.despesas)}</title></rect>`;
      const [aa, mm] = p.mes.split('-').map(Number);
      s += `<text x="${x0 + larg / 2}" y="${A - mg.b + 16}" text-anchor="middle" font-size="10.5" fill="${atual ? 'var(--primaria-escura)' : 'var(--suave)'}" font-weight="${atual ? 700 : 400}">${MESES[mm - 1].slice(0, 3)}${mm === 1 ? ` ${String(aa).slice(2)}` : ''}</text>`;
      pts.push([x0 + larg / 2, y(p.receitas - p.despesas), p]);
    });
    s += `<polyline fill="none" stroke="var(--texto)" stroke-width="2" opacity=".7" points="${pts.map(([x, yy]) => `${x},${yy}`).join(' ')}"/>`;
    for (const [x, yy, p] of pts) s += `<circle cx="${x}" cy="${yy}" r="3.5" fill="var(--cartao)" stroke="var(--texto)" stroke-width="2"><title>Resultado ${p.mes}: ${moeda(p.receitas - p.despesas)}</title></circle>`;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', `0 0 ${L} ${A}`);
    svg.setAttribute('class', 'grafico grafico-financeiro');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', `Receitas e despesas dos últimos 12 meses. ${serie.map((p) => `${p.mes}: receitas ${moeda(p.receitas)}, despesas ${moeda(p.despesas)}`).join('; ')}`);
    svg.innerHTML = s;
    return svg;
  }

  const kpi = (rotulo, valor, sub, classe = '') => h(`div.kpi${classe}`, {}, h('span.kpi-rotulo', { texto: rotulo }), h('strong.kpi-grande', { texto: valor }), sub ? h('span.kpi-sub', { texto: sub }) : null);

  // ----- abas -----
  const abaGeral = () => [
    h('div.kpis.kpis-financeiro', {},
      kpi('Receitas do mês', moeda(recebido), `${r.pagos} pagamento(s) recebido(s)`, '.receita'),
      kpi('Despesas pagas', moeda(gasto), aPagarMes ? `+ ${moeda(aPagarMes)} a pagar no mês` : `${r.despesas_pagas} despesa(s)`, '.despesa'),
      kpi('Resultado do mês', moeda(resultado), margem != null ? `margem de ${fmtNum(margem, 0)}%` : 'sem receitas no mês', resultado >= 0 ? '.positivo' : '.negativo'),
      kpi('A receber', moeda(r.a_receber), `${r.pendentes} pendente(s) de pacientes`, '.baixo')),
    vencidas.length || vencendo.length ? h('div.faixa-aviso', {},
      icone('alerta', 20),
      h('span', {},
        vencidas.length ? h('b', { texto: `${vencidas.length} despesa(s) vencida(s) (${moeda(vencidas.reduce((s, d) => s + d.valor, 0))}). ` }) : null,
        vencendo.length ? `Vencendo nos próximos 7 dias: ${vencendo.map((d) => `${d.descricao} ${dataBR(d.data).slice(0, 5)}`).join(', ')}.` : ''),
      h('button.btn.btn-mini', { type: 'button', onclick: () => { estadoFinanceiro.aba = 'despesas'; recarregar(); } }, 'Ver despesas')) : null,
    semPagamento.length ? h('div.faixa-aviso', {},
      icone('alerta', 20),
      h('span', {}, h('b', { texto: `${semPagamento.length} consulta(s) realizada(s) sem pagamento: ` }), semPagamento.map((c) => `${c.nome} (${dataBR(c.data)})`).join(', ')),
      h('button.btn.btn-mini', { type: 'button', onclick: () => formPagamento({ pacienteId: semPagamento[0].paciente_id, consulta: semPagamento[0] }) }, 'Registrar')) : null,
    h('section.cartao.margem-topo', {},
      h('div.topo-bloco', {}, h('h2', { texto: 'Últimos 12 meses' }),
        h('div.legenda-financeiro', {},
          h('span', {}, h('i.receita'), 'Receitas'), h('span', {}, h('i.despesa'), 'Despesas'), h('span', {}, h('i.resultado'), 'Resultado'))),
      graficoSerie(),
      h('p.sub.mini', { texto: `Acumulado do período: receitas ${moeda(serie.reduce((s, p) => s + p.receitas, 0))} · despesas ${moeda(serie.reduce((s, p) => s + p.despesas, 0))} · resultado ${moeda(serie.reduce((s, p) => s + p.receitas - p.despesas, 0))}` })),
    h('div.duas-colunas.margem-topo', {},
      h('section.cartao', {}, h('h2', { texto: `Despesas por categoria · ${MESES[m - 1]}` }),
        porCategoria.length ? h('ul.lista-categorias', {}, porCategoria.map(([c, v, i]) => h('li', { style: `--cor:${corCategoria(i)}` },
          h('div.topo-categoria', {}, h('span', {}, h('i'), c), h('b', { texto: `${moeda(v)} · ${Math.round((v / totalCategorias) * 100)}%` })),
          h('div.trilho', {}, h('div.preenchido', { style: `width:${(v / porCategoria[0][1]) * 100}%` })))))
          : h('p.vazio-mini', { texto: 'Nenhuma despesa neste mês.' })),
      h('section.cartao', {}, h('h2', { texto: 'Receitas por forma de pagamento' }),
        porForma.length ? [
          h('div.barra-formas', {}, porForma.map(([f, v], i) => h('span', { style: `flex:${v}; --i:${i}`, title: `${f}: ${moeda(v)}` }))),
          h('div.legenda-formas', {}, porForma.map(([f, v], i) => h('span', { style: `--i:${i}` }, h('i'), `${f} · ${moeda(v)} (${Math.round((v / recebido) * 100)}%)`))),
          h('p.sub.mini.margem-topo', { texto: `${realizadas.length} consulta(s) realizada(s) · ticket médio ${r.pagos ? moeda(recebido / r.pagos) : '—'}` }),
        ] : h('p.vazio-mini', { texto: 'Nenhuma receita neste mês.' }))),
  ];

  const abaReceitas = () => [
    pendentes.length ? h('section.cartao.tabela-cartao', {}, h('h2', { texto: `A receber · ${moeda(aReceber)}` }),
      tabela(['Data', 'Paciente', 'Forma', 'Valor', 'Situação', ''], pendentes, linhaReceita, '')) : null,
    h('section.cartao.tabela-cartao', {}, h('h2', { texto: `Receitas de ${MESES[m - 1]} · ${moeda(recebidoLista)}` }),
      tabela(['Data', 'Paciente', 'Forma', 'Valor', 'Situação', ''], pagamentos, linhaReceita, 'Nenhum pagamento registrado neste mês.')),
  ];

  const abaDespesas = () => {
    const fixasAtivas = fixas.filter((f) => !f.fim || f.fim >= estadoFinanceiro.mes);
    const atrasadasOutrosMeses = despesasPendentes.filter((d) => d.data < de);
    return [
      atrasadasOutrosMeses.length ? h('section.cartao.tabela-cartao', {}, h('h2', { texto: `Vencidas de meses anteriores · ${moeda(atrasadasOutrosMeses.reduce((s, d) => s + d.valor, 0))}` }),
        tabela(['Vencimento', 'Descrição', 'Categoria', 'Valor', 'Situação', ''], atrasadasOutrosMeses, linhaDespesa, '')) : null,
      h('section.cartao.tabela-cartao', {}, h('h2', { texto: `Despesas de ${MESES[m - 1]} · ${moeda(despesas.reduce((s, d) => s + d.valor, 0))}` }),
        tabela(['Vencimento', 'Descrição', 'Categoria', 'Valor', 'Situação', ''], despesas, linhaDespesa, 'Nenhuma despesa neste mês.')),
      h('section.cartao.margem-topo', {},
        h('div.topo-bloco', {}, h('h2', { texto: 'Despesas fixas mensais' }),
          h('button.btn.btn-mini', { type: 'button', onclick: () => formDespesaFixa(null) }, icone('mais', 16), 'Nova despesa fixa')),
        h('p.sub.mini', { texto: 'Aluguel, sistema, contador… Entram sozinhas em cada mês como "a pagar". Ao editar o valor, as parcelas em aberto daqui pra frente são reajustadas.' }),
        fixas.length ? h('ul.lista-fixas', {}, fixas.map((f) => h('li', { class: f.fim && f.fim < estadoFinanceiro.mes ? 'encerrada' : '' },
          h('div', {}, h('b', { texto: f.descricao }), h('small', { texto: `${f.categoria} · vence dia ${f.dia} · desde ${f.inicio.split('-').reverse().join('/')}${f.fim ? ` · até ${f.fim.split('-').reverse().join('/')}` : ''}` })),
          h('strong.valor-moeda.despesa', { texto: moeda(f.valor) }),
          menuAcoes([
            { rotulo: 'Editar / reajustar', ic: 'editar', acao: () => formDespesaFixa(f) },
            !f.fim ? { rotulo: 'Encerrar (a partir do próximo mês)', ic: 'pausar', acao: tentar(async () => { if (!confirm(`Encerrar "${f.descricao}"? Ela não será mais lançada a partir do próximo mês.`)) return; await api('PUT', `/api/despesas-fixas/${f.id}`, { ...f, fim: estadoFinanceiro.mes }); aviso('Despesa fixa encerrada.'); recarregar(); }) } : { rotulo: 'Reativar', ic: 'reativar', acao: tentar(async () => { await api('PUT', `/api/despesas-fixas/${f.id}`, { ...f, fim: null }); aviso('Despesa fixa reativada.'); recarregar(); }) },
            { rotulo: 'Excluir', ic: 'lixeira', perigo: true, acao: tentar(async () => { if (!confirm(`Excluir "${f.descricao}"? As parcelas já pagas continuam no histórico; as em aberto são removidas.`)) return; await api('DELETE', `/api/despesas-fixas/${f.id}`); aviso('Despesa fixa excluída.'); recarregar(); }) },
          ].filter(Boolean), { rotulo: `Ações de ${f.descricao}` }))))
          : h('p.vazio-mini', { texto: 'Nenhuma despesa fixa cadastrada.' }),
        fixasAtivas.length ? h('p.sub.mini.margem-topo', { texto: `Custo fixo mensal: ${moeda(fixasAtivas.reduce((s, f) => s + f.valor, 0))}` }) : null),
    ];
  };

  // só as abas das partes liberadas para esta pessoa; se a aba guardada não vale mais, abre a primeira que vale
  const abas = [['geral', 'Visão geral', pode.resumo], ['receitas', 'Receitas', pode.receitas], ['despesas', 'Despesas', pode.despesas]].filter(([, , ok]) => ok);
  if (!abas.some(([k]) => k === estadoFinanceiro.aba)) estadoFinanceiro.aba = abas[0]?.[0];
  const conteudoAba = { geral: abaGeral, receitas: abaReceitas, despesas: abaDespesas };

  // exportação do mês (CSV para planilha / contador)
  const exportar = () => {
    if (!podeExportar()) return avisoExportacaoBloqueada(); // só com mensalidade paga em dia
    const cel = celulaCsv; // app.js: neutraliza fórmulas (= + - @) sem estragar os valores negativos
    const num = (v) => String(v.toFixed(2)).replace('.', ',');
    const linhas = [['Tipo', 'Data', 'Descrição', 'Paciente / categoria', 'Forma', 'Valor', 'Situação'].map(cel).join(';'),
      ...pagamentos.map((g) => ['Receita', dataBR(g.data), g.descricao || 'Atendimento', g.nome, g.forma, num(g.valor), g.status === 'pago' ? 'Recebido' : 'A receber'].map(cel).join(';')),
      ...despesas.map((d) => ['Despesa', dataBR(d.data), d.descricao, d.categoria, d.forma, num(-d.valor), d.status === 'pago' ? 'Paga' : 'A pagar'].map(cel).join(';'))];
    const blob = new Blob(['﻿' + linhas.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const link = h('a', { href: URL.createObjectURL(blob), download: `financeiro-${estadoFinanceiro.mes}.csv` });
    document.body.append(link); link.click(); link.remove();
    aviso('Planilha do mês exportada.');
  };

  if (telaMudou(vez)) return; // a pessoa já foi para outra tela
  app.replaceChildren(
    h('section.cabecalho', {},
      h('div', {}, h('h1', { texto: 'Financeiro' }), h('p.sub', { texto: 'Receitas, despesas e resultado do consultório.' })),
      h('div.acoes', {},
        pode.despesas ? h('button.btn', { type: 'button', onclick: () => formDespesa({}) }, icone('mais', 17), 'Despesa') : null,
        pode.receitas ? h('button.btn.primario', { type: 'button', onclick: () => formPagamento({}) }, icone('mais', 17), 'Receita') : null,
        // a planilha leva só as listas que esta pessoa vê (receitas e/ou despesas)
        pode.exportar && (pode.receitas || pode.despesas)
          ? menuAcoes([{ rotulo: podeExportar() ? 'Exportar o mês (planilha CSV)' : 'Exportar o mês (com a assinatura ativa)', ic: 'exportar', acao: exportar }], { rotulo: 'Mais ações do financeiro' })
          : null)),
    h('div.barra-agenda', {},
      h('div.navegacao-semana', {},
        h('button.icone-btn', { type: 'button', 'aria-label': 'Mês anterior', onclick: () => ir(-1) }, icone('chevronEsq', 18)),
        h('strong.mes-financeiro', { texto: nomeMes }),
        h('button.icone-btn', { type: 'button', 'aria-label': 'Próximo mês', onclick: () => ir(1) }, icone('chevronDir', 18)),
        estadoFinanceiro.mes !== `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}` ? h('button.btn.btn-mini', { type: 'button', onclick: () => { estadoFinanceiro.mes = null; recarregar(); } }, 'Mês atual') : null),
      abas.length < 2 ? null : h('div.segmentado.abas-modelos', { role: 'tablist', 'aria-label': 'Seção do financeiro' }, abas.map(([k, t]) => h('button', {
        type: 'button', role: 'tab', 'aria-selected': String(estadoFinanceiro.aba === k),
        onclick: () => { estadoFinanceiro.aba = k; recarregar(); },
      }, t, k === 'despesas' && vencidas.length ? h('span.contador-aba', { texto: String(vencidas.length) }) : null)))),
    ...(conteudoAba[estadoFinanceiro.aba]?.() || []),
  );
}

// ---------- Formulário de despesa (gaveta) ----------

function formDespesa({ despesa = null } = {}) {
  const hojeIso = isoData(new Date());
  const descricao = h('input', { placeholder: 'Ex.: aluguel da sala, material de escritório…', value: despesa?.descricao || '' });
  const categoria = h('select', {}, CATEGORIAS_DESPESA.map((c) => h('option', { value: c, texto: c })));
  categoria.value = despesa?.categoria || 'Outros';
  if (despesa && !CATEGORIAS_DESPESA.includes(despesa.categoria)) categoria.append(h('option', { value: despesa.categoria, texto: despesa.categoria })), categoria.value = despesa.categoria;
  const valor = h('input', { inputmode: 'decimal', placeholder: '0,00', value: despesa ? String(despesa.valor).replace('.', ',') : '' });
  const data = h('input', { type: 'date', value: despesa?.data || hojeIso });
  const forma = h('select', {}, h('option', { value: '', texto: '—' }), [...FORMAS_PAGAMENTO, 'Boleto', 'Débito automático'].map((f) => h('option', { value: f, texto: f })));
  forma.value = despesa?.forma || '';
  const obs = h('input', { placeholder: 'Opcional', value: despesa?.observacoes || '' });
  let status = despesa?.status || 'pago';
  const statusBtns = h('div.segmentado', { role: 'radiogroup', 'aria-label': 'Situação' });
  const desenharStatus = () => statusBtns.replaceChildren(...[['pago', 'Paga'], ['pendente', 'A pagar']].map(([k, t]) => h('button', {
    type: 'button', role: 'radio', 'aria-checked': String(status === k), texto: t, onclick: () => { status = k; desenharStatus(); },
  })));
  desenharStatus();
  const repetir = h('input', { type: 'checkbox' });
  const erro = h('p.erro', { hidden: true });

  const form = h('form', { novalidate: true },
    h('p.sub.mini', { texto: 'Financeiro' }),
    h('h2.titulo-detalhe', { texto: despesa ? 'Editar despesa' : 'Nova despesa' }),
    despesa?.fixa_id ? h('p.nota-grupo.sem-margem', { texto: 'Esta despesa foi gerada por uma despesa fixa. Para mudar todas as próximas, edite a despesa fixa na aba Despesas.' }) : null,
    h('div.campos', {},
      h('label.largo', {}, 'Descrição *', descricao),
      h('label', {}, 'Categoria', categoria),
      h('label', {}, 'Valor (R$) *', valor),
      h('label', {}, 'Data / vencimento *', data),
      h('label', {}, 'Forma de pagamento', forma),
      h('div.campo-status', {}, h('span.rotulo-campo', { texto: 'Situação' }), statusBtns),
      h('label', {}, 'Observação', obs),
      despesa ? null : h('label.check.largo.campos-check', {}, repetir, h('span', {}, h('b', { texto: 'Repetir todo mês' }), h('small', { texto: ' — vira uma despesa fixa (ex.: aluguel), lançada sozinha nos próximos meses' })))),
    erro,
    h('div.acoes.fim', {},
      h('button.btn', { type: 'button', 'data-fechar': true, texto: 'Cancelar' }),
      h('button.btn.primario', { type: 'submit', texto: 'Salvar despesa' })));
  const fechar = abrirGaveta(form);
  let enviando = false; // clique duplo não lança a despesa (ou a despesa fixa) duas vezes

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (enviando) return;
    erro.hidden = true;
    const v = lerNumero(valor.value);
    const corpo = { descricao: descricao.value, categoria: categoria.value, valor: v, data: data.value, status, forma: forma.value, observacoes: obs.value, pago_em: status === 'pago' ? (despesa?.pago_em || hojeIso) : null };
    enviando = true;
    try {
      if (despesa) await api('PUT', `/api/despesas/${despesa.id}`, corpo);
      else if (repetir.checked) {
        // despesa fixa: o servidor lança as parcelas; a deste mês recebe a situação escolhida
        const comp = corpo.data.slice(0, 7);
        const fixa = await api('POST', '/api/despesas-fixas', { descricao: corpo.descricao, categoria: corpo.categoria, valor: v, dia: Number(corpo.data.slice(8, 10)), forma: corpo.forma, inicio: comp });
        if (status === 'pago') {
          const [aa, mm] = comp.split('-').map(Number);
          const { despesas } = await api('GET', `/api/financeiro?de=${comp}-01&ate=${isoData(new Date(aa, mm, 0))}`);
          const parcela = despesas.find((d) => d.fixa_id === fixa.id);
          if (parcela) await api('PUT', `/api/despesas/${parcela.id}`, { ...parcela, status: 'pago', pago_em: hojeIso });
        }
      } else await api('POST', '/api/despesas', corpo);
      fechar();
      aviso(repetir.checked ? 'Despesa fixa criada.' : 'Despesa salva.');
      if (rotaAtual() === '#/financeiro') telaFinanceiro();
    } catch (err) { erro.textContent = err.message; erro.hidden = false; } finally { enviando = false; }
  });
  descricao.focus();
}

function formDespesaFixa(fixa) {
  const descricao = h('input', { value: fixa?.descricao || '', placeholder: 'Ex.: aluguel da sala' });
  const categoria = h('select', {}, CATEGORIAS_DESPESA.map((c) => h('option', { value: c, texto: c })));
  categoria.value = fixa?.categoria || 'Aluguel e condomínio';
  const valor = h('input', { inputmode: 'decimal', value: fixa ? String(fixa.valor).replace('.', ',') : '', placeholder: '0,00' });
  const dia = h('input', { type: 'number', min: 1, max: 31, value: fixa?.dia || 10 });
  const inicio = h('input', { type: 'month', value: fixa?.inicio || isoData(new Date()).slice(0, 7), disabled: !!fixa });
  const forma = h('select', {}, h('option', { value: '', texto: '—' }), [...FORMAS_PAGAMENTO, 'Boleto', 'Débito automático'].map((f) => h('option', { value: f, texto: f })));
  forma.value = fixa?.forma || '';
  const erro = h('p.erro', { hidden: true });
  const form = h('form', { novalidate: true },
    h('p.sub.mini', { texto: 'Financeiro' }),
    h('h2.titulo-detalhe', { texto: fixa ? 'Editar despesa fixa' : 'Nova despesa fixa' }),
    h('div.campos', {},
      h('label.largo', {}, 'Descrição *', descricao),
      h('label', {}, 'Categoria', categoria),
      h('label', {}, 'Valor mensal (R$) *', valor),
      h('label', {}, 'Dia do vencimento', dia),
      h('label', {}, 'Primeiro mês', inicio),
      h('label', {}, 'Forma de pagamento', forma)),
    fixa ? h('p.sub.mini', { texto: 'Mudanças valem para as parcelas em aberto do mês atual em diante. As já pagas não mudam.' }) : null,
    erro,
    h('div.acoes.fim', {}, h('button.btn', { type: 'button', 'data-fechar': true, texto: 'Cancelar' }), h('button.btn.primario', { type: 'submit', texto: 'Salvar' })));
  const fechar = abrirGaveta(form);
  let enviando = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (enviando) return;
    erro.hidden = true;
    enviando = true;
    const corpo = { descricao: descricao.value, categoria: categoria.value, valor: lerNumero(valor.value), dia: Number(dia.value), forma: forma.value, inicio: inicio.value, fim: fixa?.fim ?? null };
    try {
      if (fixa) await api('PUT', `/api/despesas-fixas/${fixa.id}`, corpo); else await api('POST', '/api/despesas-fixas', corpo);
      fechar(); aviso('Despesa fixa salva.'); telaFinanceiro();
    } catch (err) { erro.textContent = err.message; erro.hidden = false; } finally { enviando = false; }
  });
  descricao.focus();
}

// ---------- Formulário de pagamento (gaveta) ----------

async function formPagamento({ pagamento = null, pacienteId = null, consulta = null } = {}) {
  const pacientes = await api('GET', '/api/pacientes?ativo=');
  const campoPaciente = h('select', {}, h('option', { value: '', texto: 'Escolha o paciente…' }),
    pacientes.sort((a, b) => a.nome.localeCompare(b.nome)).map((p) => h('option', { value: p.id, texto: p.nome + (p.ativo ? '' : ' (inativo)') })));
  campoPaciente.value = String(pagamento?.paciente_id || pacienteId || '');
  campoPaciente.disabled = !!pagamento;
  const campoData = h('input', { type: 'date', value: pagamento?.data || consulta?.data || isoData(new Date()) });
  const campoValor = h('input', { inputmode: 'decimal', placeholder: '0,00', value: pagamento ? String(pagamento.valor).replace('.', ',') : consulta?.valor != null ? String(consulta.valor).replace('.', ',') : '' });
  const campoForma = h('select', {}, FORMAS_PAGAMENTO.map((f) => h('option', { value: f, texto: f })));
  campoForma.value = pagamento?.forma || (() => { try { return localStorage.getItem(chaveDoUsuario('nutriacao-forma-pagamento')) || 'Pix'; } catch { return 'Pix'; } })();
  const campoDescricao = h('input', { placeholder: 'Ex.: consulta de retorno, pacote 3 meses…', value: pagamento?.descricao || (consulta ? `${TIPOS_CONSULTA[consulta.tipo] || 'Consulta'} de ${dataBR(consulta.data)}` : '') });
  let status = pagamento?.status || 'pago';
  const statusBtns = h('div.segmentado', { role: 'radiogroup', 'aria-label': 'Situação' });
  const desenharStatus = () => statusBtns.replaceChildren(...[['pago', 'Pago'], ['pendente', 'Pendente']].map(([k, t]) => h('button', {
    type: 'button', role: 'radio', 'aria-checked': String(status === k), texto: t, onclick: () => { status = k; desenharStatus(); },
  })));
  desenharStatus();
  const erro = h('p.erro', { hidden: true });

  const form = h('form', { novalidate: true },
    h('p.sub.mini', { texto: 'Financeiro' }),
    h('h2.titulo-detalhe', { texto: pagamento ? 'Editar pagamento' : 'Registrar pagamento' }),
    h('div.campos', {},
      h('label.largo', {}, 'Paciente *', campoPaciente),
      h('label', {}, 'Data *', campoData),
      h('label', {}, 'Valor (R$) *', campoValor),
      h('label', {}, 'Forma de pagamento', campoForma),
      h('div.campo-status', {}, h('span.rotulo-campo', { texto: 'Situação' }), statusBtns),
      h('label.largo', {}, 'Descrição', campoDescricao)),
    erro,
    h('div.acoes.fim', {},
      h('button.btn', { type: 'button', 'data-fechar': true, texto: 'Cancelar' }),
      h('button.btn.primario', { type: 'submit', texto: 'Salvar pagamento' })));
  const fechar = abrirGaveta(form);
  let enviando = false; // clique duplo não registra o pagamento duas vezes

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (enviando) return;
    erro.hidden = true;
    const valor = lerNumero(campoValor.value);
    if (!campoPaciente.value) { erro.textContent = 'Escolha o paciente.'; erro.hidden = false; return; }
    if (!(valor > 0)) { erro.textContent = 'Informe o valor.'; erro.hidden = false; return; }
    const corpo = { data: campoData.value, valor, forma: campoForma.value, status, descricao: campoDescricao.value, consulta_id: pagamento?.consulta_id ?? consulta?.id ?? null };
    enviando = true;
    try {
      if (pagamento) await api('PUT', `/api/pagamentos/${pagamento.id}`, corpo); else await api('POST', `/api/pacientes/${campoPaciente.value}/pagamentos`, corpo);
      try { localStorage.setItem(chaveDoUsuario('nutriacao-forma-pagamento'), corpo.forma); } catch { /* ok */ }
      fechar();
      aviso(status === 'pago' ? 'Pagamento registrado.' : 'Pagamento pendente registrado.');
      if (rotaAtual() === '#/financeiro') telaFinanceiro();
      else if (rotaAtual() === '#/agenda') telaAgenda();
      else window.dispatchEvent(new Event('hashchange'));
    } catch (err) { erro.textContent = err.message; erro.hidden = false; } finally { enviando = false; }
  });
  (campoPaciente.value ? campoValor : campoPaciente).focus();
}

// ---------- Recibo (PDF) ----------

async function telaRecibo(pagamentoId) {
  const vez = vezDaTela;
  const [g, cfg] = await Promise.all([api('GET', `/api/pagamentos/${pagamentoId}`), dadosConsultorio(true)]);
  const p = await api('GET', `/api/pacientes/${g.paciente_id}`);
  const numero = String(g.id).padStart(5, '0');
  const estado = { mostrarCpf: !!p.cpf };
  if (telaMudou(vez)) return; // a pessoa já foi para outra tela
  telaPreviaPdf({
    voltar: '#/financeiro', voltarTexto: 'Financeiro', titulo: 'Recibo em PDF', cfg,
    nomeArquivo: `Recibo ${numero} - ${p.nome}`,
    opcoes: (redesenhar) => h('div.grupo-opcoes-pdf', {},
      p.cpf ? caixaOpcao('Mostrar o CPF do paciente', estado, 'mostrarCpf', redesenhar) : null),
    desenhar: () => [
      cabecalhoPdf(cfg),
      h('div.titulo-documento', {}, h('h1', { texto: 'Recibo' }), h('span', { texto: `Nº ${numero}` })),
      h('div.valor-recibo', {}, h('small', { texto: 'Valor' }), h('b', { texto: moeda(g.valor) })),
      h('p.texto-recibo', {},
        'Recebi de ', h('b', { texto: p.nome }),
        estado.mostrarCpf && p.cpf ? `, CPF ${mascaraCpf(p.cpf)},` : '',
        ' a quantia de ', h('b', { texto: `${moeda(g.valor)} (${porExtenso(g.valor)})` }),
        `, referente a ${g.descricao ? g.descricao.charAt(0).toLowerCase() + g.descricao.slice(1) : 'atendimento nutricional'}`,
        g.forma ? `, pago via ${g.forma.toLowerCase()}` : '', '.'),
      h('p.texto-recibo', { texto: `${cfg.cidade || ''}${cfg.cidade ? ', ' : ''}${deIso(g.data).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' })}.` }),
      assinaturaPdf(cfg, 'Recibo emitido para fins de comprovação de pagamento.'),
    ],
  });
}
