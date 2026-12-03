// Prontuário por consulta: anamnese rápida, medidas do dia, conduta e plano numa tela só, com resumo em PDF.
// Cada consulta é um "atendimento" (aparece na Evolução); salva sozinha enquanto a nutricionista escreve.

const ROTEIRO_ANAMNESE = ['Sono', 'Intestino', 'Água (L/dia)', 'Atividade física', 'Apetite / fome emocional', 'Sintomas', 'Uso de medicamentos/suplementos'];
// tópicos do roteiro deixados em branco ("Intestino: ") não aparecem na linha do tempo nem no PDF
const semTopicosVazios = (t) => (t || '').split('\n').filter((l) => !/^[^:\n]{1,40}:\s*$/.test(l)).join('\n').trim();
const CAMPOS_MEDIDA = [['peso', 'Peso', 'kg'], ['cintura', 'Cintura', 'cm'], ['quadril', 'Quadril', 'cm'], ['gordura_pct', '% gordura', '%']];

// valor anterior de cada medida: último atendimento ou avaliação antes desta data
function medidasAnteriores(data, idAtual, atendimentos, avaliacoes) {
  const fontes = [
    ...atendimentos.filter((a) => a.id !== idAtual && a.data < data).map((a) => ({ data: a.data, m: a.medidas || {} })),
    ...avaliacoes.filter((a) => a.data < data).map((a) => ({
      data: a.data, m: { peso: a.peso, cintura: a.medidas.c_cintura, quadril: a.medidas.c_quadril, gordura_pct: a.medidas.b_gordura_pct },
    })),
  ].sort((x, y) => x.data.localeCompare(y.data));
  const r = {};
  for (const f of fontes) for (const [k] of CAMPOS_MEDIDA) if (f.m[k] != null) r[k] = { valor: f.m[k], data: f.data };
  return r;
}

async function telaConsulta(pacienteId, atendimentoId) {
  const vez = vezDaTela;
  const [paciente, atendimentos, avaliacoes, planos] = await Promise.all([
    api('GET', `/api/pacientes/${pacienteId}`),
    api('GET', `/api/pacientes/${pacienteId}/atendimentos`),
    api('GET', `/api/pacientes/${pacienteId}/avaliacoes`),
    api('GET', `/api/pacientes/${pacienteId}/planos`),
  ]);
  if (telaMudou(vez)) return; // a pessoa já foi para outra tela
  let a = atendimentoId ? atendimentos.find((x) => String(x.id) === String(atendimentoId)) : null;
  if (atendimentoId && !a) return telaNaoEncontrada(rotaAtual(), 'Consulta não encontrada.');
  const ultimoPlano = planos[planos.length - 1];
  // retorno: a consulta nova mostra o que foi combinado na anterior (conduta, próximos passos, adesão)
  const anterior = a ? null : [...atendimentos].sort((x, y) => String(x.data).localeCompare(String(y.data)) || x.id - y.id).pop() || null;
  const dados = {
    data: a?.data || hojeIso(), anamnese: a?.anamnese || '', queixas: a?.queixas || '', adesao: a?.adesao || null,
    conduta: a?.conduta || '', proximos_passos: a?.proximos_passos || '', observacoes: a?.observacoes || '',
    medidas: { ...(a?.medidas || {}) }, plano_id: a ? a.plano_id : ultimoPlano?.id ?? null,
  };

  // ----- salvamento automático (a consulta nova é criada na primeira alteração) -----
  const status = h('span.status-salvo', { texto: a ? `✓ Salvo em ${dataBR(String(a.atualizado_em).slice(0, 10))}` : 'Nova consulta: salva sozinha ao preencher.' });
  let timer, pendente = false, salvando = null;
  const salvar = async () => {
    clearTimeout(timer);
    if (salvando) await salvando;
    if (!pendente) return;
    pendente = false;
    salvando = (async () => {
      try {
        const corpo = { ...dados, medidas: dados.medidas };
        a = a ? await api('PUT', `/api/atendimentos/${a.id}`, corpo) : await api('POST', `/api/pacientes/${pacienteId}/atendimentos`, corpo);
        // a URL passa a apontar para a consulta criada, sem recarregar a tela
        const certo = `#/paciente/${pacienteId}/consulta/${a.id}`;
        if (rotaAtual() !== certo && vezDaTela === vez) substituirRota(certo);
        status.textContent = `✓ Salvo às ${String(a.atualizado_em).slice(11, 16)}`;
        status.className = 'status-salvo';
        btnPdf.hidden = false;
        btnExcluir.hidden = false;
      } catch (e) {
        pendente = true;
        status.textContent = `⚠ Não foi possível salvar: ${e.message}`;
        status.className = 'status-salvo erro';
      }
    })();
    await salvando;
    salvando = null;
  };
  const mudou = () => {
    pendente = true;
    status.textContent = '● Salvando…';
    status.className = 'status-salvo pendente';
    clearTimeout(timer);
    timer = setTimeout(salvar, 1200);
  };
  window.addEventListener('hashchange', () => { if (pendente) salvar(); }, { once: true });

  // ----- campos de texto (com ditado por voz, se ligado) -----
  const area = (chave, rows, placeholder) => {
    const t = h('textarea', { rows, placeholder });
    t.value = dados[chave];
    t.addEventListener('input', () => { dados[chave] = t.value; mudou(); });
    return t;
  };
  const anamnese = area('anamnese', 8, 'Sono, intestino, água, atividade física, sintomas…');
  const queixas = area('queixas', 3, 'Como o paciente chegou: relato, dificuldades, conquistas…');
  const conduta = area('conduta', 4, 'O que foi orientado ou ajustado nesta consulta');
  const proximos = area('proximos_passos', 3, 'Metas até o próximo encontro, exames a pedir…');
  const obs = area('observacoes', 2, 'Anotações internas (não vão para o PDF do paciente, a não ser que você marque)');
  const roteiro = h('button.btn.btn-mini', {
    type: 'button', title: 'Insere os tópicos da anamnese rápida',
    onclick: () => {
      const faltam = ROTEIRO_ANAMNESE.filter((t) => !anamnese.value.includes(`${t}:`));
      if (!faltam.length) return anamnese.focus();
      anamnese.value = `${anamnese.value.trim() ? `${anamnese.value.trimEnd()}\n` : ''}${faltam.map((t) => `${t}: `).join('\n')}`;
      dados.anamnese = anamnese.value; mudou();
      anamnese.focus();
      const pos = anamnese.value.lastIndexOf(faltam[0] + ': ') + faltam[0].length + 2;
      anamnese.setSelectionRange(pos, pos);
    },
  }, '📋 Roteiro');

  // ----- data e adesão -----
  const campoData = h('input', { type: 'date', value: dados.data });
  campoData.addEventListener('change', () => { if (campoData.value) { dados.data = campoData.value; desenharMedidas(); mudou(); } });
  const botoesAdesao = h('div.seletor-adesao');
  const rotuloAdesao = h('small.rotulo-adesao');
  const desenharAdesao = () => {
    botoesAdesao.replaceChildren(...[1, 2, 3, 4, 5].map((n) => h(`button${dados.adesao && n <= dados.adesao ? '.cheia' : ''}`, {
      type: 'button', title: ADESAO[n], 'aria-label': `Adesão ${ADESAO[n]}`, texto: '★',
      onclick: () => { dados.adesao = dados.adesao === n ? null : n; desenharAdesao(); mudou(); },
    })));
    rotuloAdesao.textContent = dados.adesao ? ADESAO[dados.adesao] : 'Não avaliada';
  };
  desenharAdesao();

  // ----- medidas do dia -----
  const medidasEl = h('div.medidas-consulta');
  const avisoAvaliacao = h('div.registrar-avaliacao');
  const ultimaAltura = [...avaliacoes].reverse().find((x) => x.altura)?.altura;
  const desenharMedidas = () => {
    const ant = medidasAnteriores(dados.data, a?.id, atendimentos, avaliacoes);
    medidasEl.replaceChildren(...CAMPOS_MEDIDA.map(([k, rotulo, un]) => {
      const inp = h('input', { inputmode: 'decimal', value: dados.medidas[k] != null ? fmtNum(dados.medidas[k], 1) : '', 'aria-label': `${rotulo} (${un})` });
      const dif = h('small.dif-medida');
      const atualizarDif = () => {
        const v = dados.medidas[k];
        dif.replaceChildren(ant[k] ? (v != null ? variacao(v - ant[k].valor, un) : h('span', { texto: `antes: ${fmtNum(ant[k].valor, 1)} ${un}` })) : '');
        if (ant[k]) dif.title = `Anterior: ${fmtNum(ant[k].valor, 1)} ${un} em ${dataBR(ant[k].data)}`;
      };
      inp.addEventListener('input', () => {
        const n = lerNumero(inp.value);
        if (n == null || Number.isNaN(n)) delete dados.medidas[k]; else dados.medidas[k] = n;
        atualizarDif(); desenharAvaliacao(); mudou();
      });
      atualizarDif();
      return h('label.campo-medida', {}, rotulo, h('span.mini-campo', {}, inp, h('span', { texto: un })), dif);
    }),
    (() => {
      const pa = h('input', { value: dados.medidas.pa || '', placeholder: '120/80', 'aria-label': 'Pressão arterial' });
      pa.addEventListener('input', () => { if (pa.value.trim()) dados.medidas.pa = pa.value.trim(); else delete dados.medidas.pa; mudou(); });
      return h('label.campo-medida', {}, 'Pressão', h('span.mini-campo', {}, pa, h('span', { texto: 'mmHg' })));
    })());
    desenharAvaliacao();
  };
  // as medidas da consulta podem virar uma avaliação na Antropometria (gráficos e relatório usam as avaliações)
  const desenharAvaliacao = () => {
    const m = dados.medidas;
    const jaTem = avaliacoes.some((x) => x.data === dados.data && Math.abs(x.peso - (m.peso ?? -1)) < 0.05);
    if (!(m.peso > 0)) return avisoAvaliacao.replaceChildren();
    if (jaTem) return avisoAvaliacao.replaceChildren(h('small.cor-ideal', { texto: '✓ Peso desta data já está na Antropometria.' }));
    if (!ultimaAltura) return avisoAvaliacao.replaceChildren(h('small.sub', { texto: 'Para levar o peso aos gráficos, faça uma avaliação com altura na aba Antropometria.' }));
    avisoAvaliacao.replaceChildren(h('button.btn.btn-mini', {
      type: 'button', title: `Cria uma avaliação de ${dataBR(dados.data)} com a altura de ${fmtNum(ultimaAltura, 1)} cm`,
      onclick: async (e) => {
        e.currentTarget.disabled = true;
        try {
          const nova = await api('POST', `/api/pacientes/${pacienteId}/avaliacoes`, {
            data: dados.data, peso: m.peso, altura: ultimaAltura, observacoes: 'Registrada na consulta.',
            medidas: { c_cintura: m.cintura, c_quadril: m.quadril, b_gordura_pct: m.gordura_pct },
          });
          avaliacoes.push(nova);
          aviso('Medidas registradas na Antropometria.');
          desenharAvaliacao();
        } catch (err) { aviso(err.message); e.currentTarget.disabled = false; }
      },
    }, icone('regua', 15), 'Registrar na Antropometria'));
  };
  desenharMedidas();

  // ----- plano alimentar entregue -----
  const seletorPlano = h('select', { 'aria-label': 'Plano alimentar desta consulta' },
    h('option', { value: '', texto: 'Nenhum plano vinculado' }),
    [...planos].reverse().map((p) => h('option', { value: String(p.id), selected: String(p.id) === String(dados.plano_id) || null, texto: `${p.titulo} · ${dataBR(p.data)}` })));
  seletorPlano.addEventListener('change', () => { dados.plano_id = seletorPlano.value ? Number(seletorPlano.value) : null; resumoPlano(); mudou(); });
  const infoPlano = h('div.info-plano-consulta');
  const resumoPlano = async () => {
    const p = planos.find((x) => String(x.id) === String(dados.plano_id));
    if (!p) return infoPlano.replaceChildren(h('a.btn.btn-mini', { href: `#/paciente/${pacienteId}/plano/novo` }, icone('mais', 15), 'Novo plano'));
    await carregarTaco();
    const t = totalPlano(p.refeicoes);
    infoPlano.replaceChildren(h('span.sub', { texto: `${fmtNum(t.kcal, 0)} kcal · P ${fmtNum(t.p, 0)} g · C ${fmtNum(t.c, 0)} g · G ${fmtNum(t.g, 0)} g` }),
      h('a.btn.btn-mini', { href: `#/paciente/${pacienteId}/plano/${p.id}` }, 'Abrir plano'));
  };
  resumoPlano();

  // ----- ações -----
  const irPdf = async (e) => {
    e.preventDefault();
    await salvar();
    if (a) irPara(`#/paciente/${pacienteId}/consulta/${a.id}/pdf`);
  };
  const btnPdf = h('a.btn', { href: '#', hidden: !a, onclick: irPdf }, '📄 Resumo em PDF');
  const btnExcluir = h('button.btn.perigo', {
    type: 'button', hidden: !a, texto: 'Excluir',
    onclick: async () => {
      if (!a || !confirm(`Excluir a consulta de ${dataBR(a.data)}?`)) return;
      pendente = false; clearTimeout(timer);
      await api('DELETE', `/api/atendimentos/${a.id}`);
      aviso('Consulta excluída.');
      irPara(`#/paciente/${pacienteId}/evolucao`);
    },
  });
  const secao = (titulo, extra, ...conteudo) => h('section.cartao.secao-consulta', {}, h('div.topo-bloco', {}, h('h2', { texto: titulo }), extra), conteudo);

  // ----- retorno: o combinado na última consulta, só para leitura -----
  const cartaoRetorno = (() => {
    if (!anterior) return null;
    const trecho = (rotulo, texto) => (texto || '').trim() ? h('div.retorno-trecho', {}, h('strong', { texto: rotulo }), h('p', { texto: texto.trim() })) : null;
    const anam = semTopicosVazios(anterior.anamnese);
    const trazer = anam ? h('button.btn.btn-mini', {
      type: 'button', title: 'Copia a anamnese da última consulta para esta, para você só atualizar',
      onclick: (e) => {
        if (anamnese.value.trim() && !confirm('Substituir a anamnese que você já escreveu pela da última consulta?')) return;
        anamnese.value = anam; dados.anamnese = anam; mudou();
        e.currentTarget.disabled = true;
        anamnese.focus();
      },
    }, '↩ Trazer anamnese anterior') : null;
    const corpo = [
      trecho('Conduta', anterior.conduta),
      trecho('Próximos passos', anterior.proximos_passos),
      anterior.adesao ? trecho('Adesão', `${'★'.repeat(anterior.adesao)} ${ADESAO[anterior.adesao]}`) : null,
    ].filter(Boolean);
    return h('section.cartao.secao-consulta.cartao-retorno', {},
      h('div.topo-bloco', {}, h('h2', { texto: `↩️ Combinado na consulta de ${dataBR(anterior.data)}` }),
        h('span.acoes-retorno', {}, trazer, h('a.btn.btn-mini', { href: `#/paciente/${pacienteId}/consulta/${anterior.id}`, texto: 'Abrir' }))),
      corpo.length ? h('div.retorno-corpo', {}, corpo) : h('p.sub', { texto: 'Nada registrado em conduta ou próximos passos.' }));
  })();

  app.replaceChildren(
    h('section.cabecalho', {},
      h('div', {},
        h('a.voltar', { href: `#/paciente/${pacienteId}/evolucao`, texto: `← ${paciente.nome} · Evolução` }),
        h('h1', { texto: a ? 'Consulta' : anterior ? 'Retorno' : 'Nova consulta' }),
        h('p.sub', { texto: `${paciente.nome}${paciente.objetivo ? ` · Objetivo: ${paciente.objetivo}` : ''}` })),
      h('div.acoes', {}, h('label.data-plano', {}, 'Data', campoData), btnPdf, btnExcluir)),
    cartaoRetorno,
    h('div.grade-consulta', {},
      h('div.coluna-consulta', {},
        secao('🗒️ Anamnese rápida', roteiro, comDitado(anamnese)),
        secao('💬 Relato do paciente', null, comDitado(queixas)),
        secao('📏 Medidas de hoje', null, medidasEl, avisoAvaliacao)),
      h('div.coluna-consulta', {},
        secao('⭐ Adesão ao plano', null, h('div.campo-adesao', {}, botoesAdesao, rotuloAdesao)),
        secao('🩺 Conduta', null, comDitado(conduta)),
        secao('🎯 Próximos passos', null, comDitado(proximos)),
        secao('🍽️ Plano alimentar', null, seletorPlano, infoPlano),
        secao('🔒 Observações internas', null, comDitado(obs)))),
    h('div.barra-salvar', {}, status, h('span.espaco'),
      paciente.telefone ? h('button.btn', {
        type: 'button', 'data-whatsapp': true, title: 'Abre o WhatsApp com a mensagem de pós-consulta (Configurações › Modelos de mensagem)',
        onclick: async () => abrirWhatsApp(paciente.telefone, MENSAGENS.pos_consulta(paciente, null, await nomeDoConsultorio())),
      }, icone('whatsapp', 16), 'Pós-consulta') : null,
      h('button.btn', { type: 'button', onclick: () => { pendente = true; salvar(); }, texto: 'Salvar agora' }),
      h('a.btn.primario', { href: `#/paciente/${pacienteId}/evolucao`, texto: 'Concluir' })));
  (a ? conduta : anamnese).focus();
}

// ---------- Resumo da consulta em PDF ----------

async function telaConsultaPdf(pacienteId, atendimentoId) {
  const vez = vezDaTela;
  const [p, a, atendimentos, avaliacoes, cfg] = await Promise.all([
    api('GET', `/api/pacientes/${pacienteId}`),
    api('GET', `/api/atendimentos/${atendimentoId}`),
    api('GET', `/api/pacientes/${pacienteId}/atendimentos`),
    api('GET', `/api/pacientes/${pacienteId}/avaliacoes`),
    dadosConsultorio(true),
    carregarTaco(),
  ]);
  const plano = a.plano_id ? await api('GET', `/api/planos/${a.plano_id}`).catch(() => null) : null;
  if (telaMudou(vez)) return; // a pessoa já foi para outra tela
  const ant = medidasAnteriores(a.data, a.id, atendimentos, avaliacoes);
  const temMedidas = CAMPOS_MEDIDA.some(([k]) => a.medidas[k] != null) || a.medidas.pa;
  const estado = { medidas: !!temMedidas, relato: false, anamnese: false, conduta: !!a.conduta, proximos: !!a.proximos_passos, plano: !!plano, observacoes: false };

  const desenhar = () => {
    const blocos = [cabecalhoPdf(cfg, { compacto: true }),
      h('div.titulo-documento', {}, h('h1', { texto: 'Resumo da consulta' }), h('span', { texto: `${p.nome} · ${dataBR(a.data)}` }))];
    if (estado.medidas && temMedidas) {
      blocos.push(secaoPdf('📏', 'Medidas', h('div.grade-pdf.g4', {},
        CAMPOS_MEDIDA.filter(([k]) => a.medidas[k] != null).map(([k, rotulo, un]) => h('div.caixa-pdf', {},
          h('small', { texto: rotulo }), h('b', { texto: `${fmtNum(a.medidas[k], 1)} ${un}` }),
          ant[k] ? h('span.dif-pdf', { texto: `${a.medidas[k] - ant[k].valor > 0 ? '+' : ''}${fmtNum(a.medidas[k] - ant[k].valor, 1)} ${un} desde ${dataBR(ant[k].data)}` }) : null)),
        a.medidas.pa ? h('div.caixa-pdf', {}, h('small', { texto: 'Pressão arterial' }), h('b', { texto: `${a.medidas.pa} mmHg` })) : null)));
    }
    const texto = (icone, titulo, t) => (t?.trim() ? secaoPdf(icone, titulo, h('div.texto-pdf', { texto: t.trim() })) : null);
    if (estado.relato) blocos.push(texto('💬', 'Relato', a.queixas));
    if (estado.anamnese) blocos.push(texto('🗒️', 'Anamnese', semTopicosVazios(a.anamnese)));
    if (estado.conduta) blocos.push(texto('🩺', 'Orientações desta consulta', a.conduta));
    if (estado.proximos) blocos.push(texto('🎯', 'Próximos passos', a.proximos_passos));
    if (estado.plano && plano) {
      const t = totalPlano(plano.refeicoes);
      blocos.push(secaoPdf('🍽️', 'Plano alimentar', h('p', {}, h('b', { texto: plano.titulo }), ` (${dataBR(plano.data)}) · ${fmtNum(t.kcal, 0)} kcal por dia`),
        h('ul.lista-refeicoes-pdf', {}, plano.refeicoes.filter((r) => r.itens.length).map((r) => h('li', {}, h('b', { texto: `${r.horario ? `${r.horario} · ` : ''}${r.nome}: ` }),
          r.itens.map((i) => nomeAmigavel(i.nome)).join(', '),
          r.opcoes?.length ? h('small', { texto: ` (+${r.opcoes.length} ${r.opcoes.length === 1 ? 'opção' : 'opções'})` }) : null)))));
    }
    if (estado.observacoes) blocos.push(texto('🔒', 'Observações', a.observacoes));
    blocos.push(assinaturaPdf(cfg, 'Documento individual do acompanhamento nutricional.'));
    return blocos.filter(Boolean);
  };

  telaPreviaPdf({
    voltar: `#/paciente/${pacienteId}/consulta/${a.id}`, voltarTexto: 'Consulta', titulo: 'Resumo da consulta em PDF', cfg,
    nomeArquivo: `Consulta - ${p.nome} - ${a.data}`,
    envio: { pacienteId, tipo: 'consulta', titulo: `Resumo da consulta de ${dataBR(a.data)}` },
    desenhar,
    opcoes: (redesenhar) => h('div.grupo-opcoes-pdf', {},
      h('span.kpi-rotulo', { texto: 'Mostrar' }),
      temMedidas ? caixaOpcao('Medidas (com a diferença da anterior)', estado, 'medidas', redesenhar) : null,
      a.conduta ? caixaOpcao('Orientações (conduta)', estado, 'conduta', redesenhar) : null,
      a.proximos_passos ? caixaOpcao('Próximos passos', estado, 'proximos', redesenhar) : null,
      plano ? caixaOpcao('Resumo do plano alimentar', estado, 'plano', redesenhar) : null,
      a.queixas ? caixaOpcao('Relato do paciente', estado, 'relato', redesenhar) : null,
      semTopicosVazios(a.anamnese) ? caixaOpcao('Anamnese rápida', estado, 'anamnese', redesenhar) : null,
      a.observacoes ? caixaOpcao('Observações internas', estado, 'observacoes', redesenhar) : null),
  });
}
