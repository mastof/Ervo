// Lista de compras gerada a partir do plano alimentar (quantidade diária × número de dias).

const SECOES_MERCADO = [
  ['Hortifrúti', [2, 3]],
  ['Açougue e peixaria', [5, 6]],
  ['Ovos e laticínios', [7, 9]],
  ['Grãos, cereais e pães', [1, 14]],
  ['Oleaginosas e sementes', [15]],
  ['Óleos, temperos e outros', [4, 10, 11, 12, 13]],
  ['Bebidas', [8]],
];

// grãos e massas aparecem cozidos no plano; na compra, o equivalente cru (rendimento médio)
const RENDIMENTO_COZIDO = [[/^arroz/i, 2.5], [/^feij[ãa]o/i, 2.4], [/^lentilha/i, 2.5], [/^macarr[ãa]o/i, 2.4], [/^gr[ãa]o-de-bico/i, 2.4], [/^cuscuz/i, 2.2]];

const fmtPeso = (g, liquido) => (liquido
  ? (g >= 1000 ? `${fmtNum(g / 1000, 1)} L` : `${fmtNum(Math.round(g / 10) * 10, 0)} ml`)
  : (g >= 1000 ? `${fmtNum(g / 1000, 1)} kg` : `${fmtNum(Math.round(g / 5) * 5, 0)} g`));

function montarListaCompras(plano, dias) {
  const porChave = new Map();
  // cardápio com dias diferentes: soma todos os dias e divide, para ter a média por dia
  const diasPlano = plano.dias?.length >= 2 ? plano.dias : [{ refeicoes: plano.refeicoes }];
  const peso = 1 / diasPlano.length;
  for (const ref of diasPlano.flatMap((d) => d.refeicoes)) {
    for (const it of ref.itens) {
      const a = it.alimento_id ? TACO.porId.get(it.alimento_id) : null;
      const chave = a ? `taco-${a.id}` : `manual-${semAcento(it.nome || '')}`;
      const atual = porChave.get(chave) || {
        nome: nomeAmigavel(it.nome || a?.nome || 'Item'), alimento: a, gDia: 0, unidadesDia: 0, refeicoes: new Set(),
      };
      atual.gDia += (Number(it.qtd) || 0) * peso;
      // "2 unidades", "1 fatia", "1 pote"… vira contagem de unidades por dia
      const m = String(it.medida || '').match(/^(\d+(?:[.,]\d+)?)\s*(unidades?|fatias?|potes?|fil[ée]s?|copos?)/i);
      if (m) atual.unidadesDia += Number(m[1].replace(",", ".")) * peso;
      atual.unidade = m ? m[2].toLowerCase().replace(/s$/, '') : atual.unidade;
      atual.refeicoes.add(ref.nome);
      porChave.set(chave, atual);
    }
  }
  const secoes = SECOES_MERCADO.map(([nome]) => ({ nome, itens: [] }));
  const outros = { nome: 'Outros', itens: [] };
  for (const x of porChave.values()) {
    const total = x.gDia * dias;
    const liquido = x.alimento?.cat === 8 || /bebida|leite|suco|iogurte l[íi]quido/i.test(x.nome) && !/iogurte natural/i.test(x.nome);
    const rend = /cozid/i.test(x.alimento?.nome || '') && RENDIMENTO_COZIDO.find(([re]) => re.test(x.nome) || re.test(x.alimento?.nome || ''));
    const unidades = x.unidadesDia ? Math.ceil(x.unidadesDia * dias) : null;
    const item = {
      nome: x.nome,
      qtd: x.gDia ? fmtPeso(total, liquido) : '—',
      detalhe: [
        unidades ? `${unidades} ${x.unidade}${unidades > 1 ? (x.unidade.endsWith('l') ? 'es' : 's') : ''}${x.unidade === 'unidade' && unidades >= 12 ? ` (≈ ${fmtNum(unidades / 12, 1)} dúzia${unidades >= 24 ? 's' : ''})` : ''}` : null,
        rend ? `≈ ${fmtPeso(total / rend[1])} cru` : null,
      ].filter(Boolean).join(' · '),
      porDia: x.gDia ? `${fmtNum(x.gDia, 0)} ${liquido ? 'ml' : 'g'}/dia` : '',
    };
    const sec = x.alimento ? secoes.find((s, i) => SECOES_MERCADO[i][1].includes(x.alimento.cat)) : null;
    (sec || outros).itens.push(item);
  }
  return [...secoes, outros].filter((s) => s.itens.length).map((s) => ({ ...s, itens: s.itens.sort((a, b) => a.nome.localeCompare(b.nome)) }));
}

async function telaListaCompras(pacienteId, planoId) {
  const vez = vezDaTela;
  const [p, plano, cfg] = await Promise.all([
    api('GET', `/api/pacientes/${pacienteId}`), api('GET', `/api/planos/${planoId}`), dadosConsultorio(true), carregarTaco(),
  ]);
  const estado = { dias: 7, detalhe: true };
  const textoLista = () => montarListaCompras(plano, estado.dias)
    .map((s) => `*${s.nome}*\n${s.itens.map((i) => `☐ ${i.nome}: ${i.qtd}${i.detalhe ? ` (${i.detalhe})` : ''}`).join('\n')}`)
    .join('\n\n');

  if (telaMudou(vez)) return; // a pessoa já foi para outra tela
  telaPreviaPdf({
    voltar: `#/paciente/${pacienteId}/plano/${planoId}`, voltarTexto: 'Plano alimentar', titulo: 'Lista de compras', cfg,
    nomeArquivo: `Lista de compras - ${p.nome}`,
    envio: { pacienteId, tipo: 'outro', titulo: 'Lista de compras' },
    opcoes: (redesenhar) => {
      const periodo = h('div.segmentado', { role: 'radiogroup', 'aria-label': 'Período das compras' }, [[7, '1 semana'], [14, '2 semanas'], [30, '1 mês']].map(([d, t]) => {
        const b = h('button', { type: 'button', role: 'radio', 'aria-checked': String(estado.dias === d), texto: t });
        b.addEventListener('click', () => { estado.dias = d; for (const x of periodo.children) x.setAttribute('aria-checked', String(x === b)); redesenhar(); });
        return b;
      }));
      return h('div.grupo-opcoes-pdf', {},
        h('span.kpi-rotulo', { texto: 'Comprar para' }), periodo,
        h('span.kpi-rotulo.margem-topo', { texto: 'Mostrar' }),
        caixaOpcao('Unidades e equivalente cru', estado, 'detalhe', redesenhar),
        h('div.acoes-lista-compras', {},
          h('button.btn', { type: 'button', onclick: async () => { await navigator.clipboard.writeText(textoLista()).catch(() => {}); aviso('Lista copiada.'); } }, icone('copiar', 16), 'Copiar lista'),
          h('button.btn', { type: 'button', 'data-whatsapp': true, onclick: () => abrirWhatsApp(p.telefone, `Olá, ${primeiroNome(p.nome)}! Segue sua lista de compras para ${estado.dias === 30 ? '1 mês' : estado.dias === 14 ? '2 semanas' : '1 semana'}:\n\n${textoLista()}`) }, icone('whatsapp', 16), 'Enviar por WhatsApp')),
        h('small.sub', { texto: 'Quantidades calculadas do plano. Arredonde conforme as embalagens do mercado.' }));
    },
    desenhar: () => [
      cabecalhoPdf(cfg, { compacto: true }),
      h('div.titulo-documento', {}, h('h1', { texto: 'Lista de compras' }),
        h('span', { texto: `${p.nome} · ${estado.dias === 30 ? '1 mês' : estado.dias === 14 ? '2 semanas' : '1 semana'}` })),
      h('div.colunas-compras', {}, montarListaCompras(plano, estado.dias).map((s) => h('section.secao-compras', {},
        h('h3', { texto: s.nome }),
        h('ul', {}, s.itens.map((i) => h('li', {},
          h('span.caixinha', { 'aria-hidden': 'true' }),
          h('span.nome-compra', {}, h('b', { texto: i.nome }), estado.detalhe && i.detalhe ? h('small', { texto: i.detalhe }) : null),
          h('span.qtd-compra', { texto: i.qtd }))))))),
      h('p.nota-pdf', { texto: `Gerada do plano "${plano.titulo}" (${dataBR(plano.data)}). Gerado pelo Ervo.` }),
    ],
  });
}
