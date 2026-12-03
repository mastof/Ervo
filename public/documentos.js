// Documentos da ficha: prescrição de suplementos, pedido de exames e recibos (com PDF).

// Sugestões rápidas de suplementos (texto inicial editável; a conduta é da nutricionista)
const SUPLEMENTOS_COMUNS = [
  { nome: 'Vitamina D3 (colecalciferol)', dose: '2.000 UI', posologia: '1 cápsula ao dia, junto do almoço', duracao: '90 dias' },
  { nome: 'Ômega 3 (EPA + DHA)', dose: '1 g', posologia: '1 cápsula 2x ao dia, junto das refeições', duracao: '90 dias' },
  { nome: 'Magnésio dimalato', dose: '300 mg', posologia: '1 dose à noite', duracao: '60 dias' },
  { nome: 'Vitamina B12 (metilcobalamina)', dose: '1.000 mcg', posologia: '1 comprimido sublingual ao dia', duracao: '60 dias' },
  { nome: 'Zinco quelato', dose: '15 mg', posologia: '1 cápsula ao dia, longe do ferro e do cálcio', duracao: '60 dias' },
  { nome: 'Ferro bisglicinato', dose: '30 mg', posologia: '1 cápsula em jejum, com fruta cítrica', duracao: '90 dias' },
  { nome: 'Creatina monohidratada', dose: '3 g', posologia: '1 dose ao dia, em qualquer horário', duracao: 'uso contínuo' },
  { nome: 'Whey protein', dose: '30 g', posologia: '1 dose após o treino', duracao: 'uso contínuo' },
  { nome: 'Probiótico', dose: '1 sachê', posologia: '1 ao dia, em jejum', duracao: '30 dias' },
  { nome: 'Coenzima Q10', dose: '100 mg', posologia: '1 cápsula ao dia, com refeição', duracao: '60 dias' },
  { nome: 'Psyllium', dose: '5 g', posologia: '1 colher de chá em 200 ml de água, 1x ao dia', duracao: '30 dias' },
];

// Pacotes rápidos para o pedido de exames (ids do catálogo)
const PACOTES_EXAMES = [
  ['Check-up básico', ['hemacias', 'hemoglobina', 'hematocrito', 'vcm', 'rdw', 'leucocitos', 'plaquetas', 'glicose', 'hba1c', 'ct', 'ldl', 'hdl', 'tg', 'tgo', 'tgp', 'ggt', 'ureia', 'creatinina', 'tsh', 'vit_d', 'b12', 'ferritina']],
  ['Glicemia e insulina', ['glicose', 'insulina', 'hba1c', 'peptideo_c', 'frutosamina']],
  ['Perfil lipídico', ['ct', 'ldl', 'hdl', 'tg', 'apob_apoa1', 'lpa']],
  ['Tireoide', ['tsh', 't4l', 't3_total', 't3l', 't3_reverso', 'anti_tpo', 'tireoglobulina']],
  ['Ferro e anemia', ['hemoglobina', 'vcm', 'rdw', 'ferritina', 'ist', 'ferro', 'b12', 'b9']],
  ['Vitaminas e minerais', ['vit_d', 'b12', 'b9', 'zinco', 'magnesio', 'selenio', 'cobre', 'vit_a', 'vit_c']],
  ['Fígado', ['tgo', 'tgp', 'ggt', 'fa', 'albumina', 'bili_total']],
  ['Rins', ['ureia', 'creatinina', 'acido_urico', 'ph_urinario']],
  ['Inflamação', ['pcr_us', 'homocisteina', 'ferritina', 'fibrinogenio', 'acido_urico']],
  ['Hormonal feminino', ['lh', 'fsh', 'estradiol', 'progesterona', 'prolactina', 'testo_total', 'shbg']],
  ['Hormonal masculino', ['testo_total', 'testo_livre', 'shbg', 'estradiol', 'lh', 'fsh', 'prolactina']],
];

// ---------- Aba "Documentos" na ficha ----------

async function painelDocumentos(container, paciente) {
  // prescrições e pedidos de exame são clínicos: só carregam para quem tem acesso
  const [prescricoes, pedidos, pagamentos, consultas] = await Promise.all([
    ativo('prescricoes') ? api('GET', `/api/pacientes/${paciente.id}/prescricoes`) : [],
    ativo('pedidos_exames') ? api('GET', `/api/pacientes/${paciente.id}/pedidos`) : [],
    veReceitas() ? api('GET', `/api/pacientes/${paciente.id}/pagamentos`) : [], // financeiro por pessoa: sem receitas, não busca
    api('GET', `/api/pacientes/${paciente.id}/consultas`),
  ]);
  const base = `#/paciente/${paciente.id}`;

  const bloco = (titulo, ic, botao, lista, vazio) => h('section.cartao.bloco-documentos', {},
    h('header.topo-bloco', {}, h('h2', {}, icone(ic, 18, 'ic-texto'), titulo), botao),
    lista.length ? h('ul.lista-documentos', {}, lista) : h('p.vazio-mini', { texto: vazio }));

  container.replaceChildren(
    h('div.grade-documentos', {},
      !ativo('agenda') ? null : bloco('Consultas', 'calendario',
        h('button.btn.btn-mini', { type: 'button', onclick: () => formConsulta({ pacienteId: paciente.id, sugestaoDias: 30 }) }, icone('mais', 16), 'Agendar'),
        [...consultas].reverse().slice(0, 6).map((c) => h('li', {},
          h('button.item-documento', { type: 'button', onclick: () => formConsulta({ consulta: { ...c, nome: paciente.nome, telefone: paciente.telefone } }) },
            h('b', { texto: `${dataBR(c.data)} · ${c.hora}` }), h('small', { texto: `${TIPOS_CONSULTA[c.tipo]} · ${c.duracao} min` })),
          h(`span.selo-status.${STATUS_CONSULTA[c.status].classe}`, { texto: STATUS_CONSULTA[c.status].rotulo }))),
        'Nenhuma consulta registrada.'),
      !ativo('prescricoes') ? null : bloco('Prescrições de suplementos', 'receita',
        h('a.btn.btn-mini', { href: `${base}/prescricao/novo` }, icone('mais', 16), 'Nova prescrição'),
        [...prescricoes].reverse().map((r) => h('li', {},
          h('a.item-documento', { href: `${base}/prescricao/${r.id}` }, h('b', { texto: r.titulo || 'Prescrição' }), h('small', { texto: `${dataBR(r.data)} · ${r.itens.length} item(ns)` })),
          h('a.icone-btn', { href: `${base}/prescricao/${r.id}/pdf`, 'aria-label': 'PDF da prescrição', title: 'PDF' }, icone('pdf', 16)))),
        'Nenhuma prescrição ainda.'),
      !ativo('pedidos_exames') ? null : bloco('Pedidos de exames', 'frasco',
        h('a.btn.btn-mini', { href: `${base}/pedido/novo` }, icone('mais', 16), 'Novo pedido'),
        [...pedidos].reverse().map((r) => h('li', {},
          h('a.item-documento', { href: `${base}/pedido/${r.id}` }, h('b', { texto: `Pedido de ${dataBR(r.data)}` }), h('small', { texto: `${r.marcadores.length} exame(s)${r.extras ? ' + outros' : ''}` })),
          h('a.icone-btn', { href: `${base}/pedido/${r.id}/pdf`, 'aria-label': 'PDF do pedido', title: 'PDF' }, icone('pdf', 16)))),
        'Nenhum pedido de exames ainda.'),
      !veReceitas() ? null : bloco('Pagamentos e recibos', 'dinheiro',
        h('button.btn.btn-mini', { type: 'button', onclick: () => formPagamento({ pacienteId: paciente.id }) }, icone('mais', 16), 'Registrar'),
        [...pagamentos].reverse().map((g) => h('li', {},
          h('button.item-documento', { type: 'button', onclick: () => formPagamento({ pagamento: { ...g, nome: paciente.nome } }) },
            h('b', { texto: `${moeda(g.valor)} · ${dataBR(g.data)}` }), h('small', { texto: [g.descricao, g.forma].filter(Boolean).join(' · ') || '—' })),
          g.status === 'pago'
            ? h('a.icone-btn', { href: `#/recibo/${g.id}`, 'aria-label': 'Recibo em PDF', title: 'Recibo' }, icone('recibo', 16))
            : h('span.selo-status.baixo', { texto: 'Pendente' }))),
        'Nenhum pagamento registrado.')),
  );
}

// ---------- Prescrições-modelo (kits de suplementos) ----------
// Os do Ervo vêm SEM dose (a dose é sempre da nutricionista); os salvos pela clínica vêm como foram salvos.

async function escolherModeloPrescricao(aoEscolher) {
  let modelos = await api('GET', '/api/modelos-prescricao');
  const busca = h('input', { type: 'search', placeholder: 'Buscar modelo ou suplemento…', 'aria-label': 'Buscar modelo' });
  const lista = h('div.lista-modelos-prescricao');
  const desenhar = () => {
    const q = semAcento(busca.value.trim());
    const filtrados = modelos.filter((m) => !q || semAcento(`${m.titulo} ${m.categoria || ''} ${m.itens.map((i) => [i.nome, ...(i.componentes || []).map((c) => c.nome)].join(' ')).join(' ')}`).includes(q));
    const grupo = (titulo, itens) => (itens.length ? [h('p.rotulo-grupo-modelos', { texto: titulo }), ...itens.map((m) => h('div.opcao-modelo-prescricao', {},
      h('button.item-documento', { type: 'button', onclick: () => { fechar(); aoEscolher(m); } },
        h('b', { texto: m.titulo }),
        h('small', { texto: `${m.categoria ? `${m.categoria} · ` : ''}${m.itens.map((i) => i.nome.split(' (')[0]).join(', ')}` })),
      m.pronto ? h('span.selo-papel', { texto: 'Do Ervo' }) : h('button.icone-btn.perigo', {
        type: 'button', 'aria-label': `Excluir o modelo ${m.titulo}`, title: 'Excluir modelo',
        onclick: async () => {
          if (!confirm(`Excluir o modelo "${m.titulo}"? As prescrições já feitas com ele não mudam.`)) return;
          await api('DELETE', `/api/modelos-prescricao/${m.id}`);
          modelos = modelos.filter((x) => x.id !== m.id);
          desenhar();
        },
      }, icone('lixeira', 16))))] : []);
    lista.replaceChildren(...grupo('Meus modelos', filtrados.filter((m) => !m.pronto)), ...grupo('Modelos do Ervo (sem dose: você preenche)', filtrados.filter((m) => m.pronto)),
      filtrados.length ? null : h('p.vazio-mini', { texto: 'Nenhum modelo encontrado.' }));
  };
  busca.addEventListener('input', desenhar);
  const fechar = abrirGaveta(h('div', {},
    h('p.sub.mini', { texto: 'Prescrições-modelo' }),
    h('h2.titulo-detalhe', { texto: 'Usar um modelo' }),
    h('p.sub', { texto: 'Os suplementos do modelo entram na prescrição. Depois é só preencher a dose e ajustar o que precisar.' }),
    busca, lista,
    h('div.acoes.fim', {}, h('span.espaco'), h('button.btn', { type: 'button', 'data-fechar': true, texto: 'Cancelar' }))));
  desenhar();
  busca.focus();
}

function salvarComoModeloPrescricao({ titulo, itens, observacoes }) {
  const nome = h('input', { value: titulo && titulo !== 'Prescrição de suplementos' ? titulo : '', placeholder: 'Ex.: Pós-bariátrica, Tensão pré-menstrual…', maxlength: 120, required: true });
  const categoria = h('input', { placeholder: 'Opcional (ex.: Esportiva)', maxlength: 60 });
  const erro = h('p.erro', { hidden: true });
  const form = h('form', { novalidate: true },
    h('p.sub.mini', { texto: 'Prescrições-modelo' }),
    h('h2.titulo-detalhe', { texto: 'Salvar como modelo' }),
    h('p.sub', { texto: `${itens.length} suplemento(s), com as doses e orientações como estão agora. Fica disponível em "Usar modelo" para toda a equipe clínica.` }),
    h('div.campos', {}, h('label.largo', {}, 'Nome do modelo', nome), h('label.largo', {}, 'Categoria', categoria)),
    erro,
    h('div.acoes.fim', {}, h('span.espaco'), h('button.btn', { type: 'button', 'data-fechar': true, texto: 'Cancelar' }), h('button.btn.primario', { type: 'submit', texto: 'Salvar modelo' })));
  const fechar = abrirGaveta(form);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    erro.hidden = true;
    try {
      await api('POST', '/api/modelos-prescricao', { titulo: nome.value, categoria: categoria.value, itens, observacoes });
      fechar();
      aviso('Modelo salvo.', { sub: 'Use em qualquer prescrição pelo botão "Usar modelo".' });
    } catch (err) { erro.textContent = err.message; erro.hidden = false; }
  });
  nome.focus();
}

// ---------- Editor de prescrição ----------
// Item: { nome, dose, posologia, duracao, obs } ou, na fórmula manipulada, também componentes: [{ nome, dose }]
// (os ativos; aí a "dose" do item é a quantidade a manipular, ex.: 60 cápsulas).

// o que vai para o banco: ativos sem nome saem; fórmula sem nome ganha "Fórmula manipulada"
function itensProntos(itens) {
  return itens.map((i) => {
    const { componentes, ...item } = i;
    const ativos = (componentes || []).filter((c) => (c.nome || '').trim());
    if (!ativos.length) return item;
    return { ...item, nome: (item.nome || '').trim() || 'Fórmula manipulada', componentes: ativos };
  }).filter((i) => (i.nome || '').trim());
}
// nomes do que está sem dose (na fórmula, a dose que conta é a de cada ativo)
const semDoseDe = (itens) => itens.flatMap((i) => (i.componentes?.length
  ? i.componentes.filter((c) => !(c.dose || '').trim()).map((c) => `${c.nome || 'ativo'} (${i.nome})`)
  : (i.dose || '').trim() ? [] : [i.nome]));

async function telaPrescricao(pacienteId, prescricaoId) {
  const vez = vezDaTela;
  const [p, r] = await Promise.all([
    api('GET', `/api/pacientes/${pacienteId}`),
    prescricaoId ? api('GET', `/api/prescricoes/${prescricaoId}`) : null,
  ]);
  const voltar = `#/paciente/${pacienteId}/documentos`;
  const itens = r ? structuredClone(r.itens) : [];
  const titulo = h('input.titulo-plano', { value: r?.titulo || 'Prescrição de suplementos', 'aria-label': 'Título da prescrição' });
  const data = h('input', { type: 'date', value: r?.data || isoData(new Date()) });
  const obs = h('textarea', { rows: 3, placeholder: 'Ex.: Tomar os suplementos conforme orientado. Suspender e avisar em caso de desconforto.' });
  obs.value = r?.observacoes || '';
  const lista = h('div.itens-prescricao');
  const erro = h('p.erro', { hidden: true });
  // sugestões para o nome de cada ativo da fórmula (escolher um conhecido preenche a dose, se estiver vazia)
  const sugestoesAtivos = h('datalist', { id: 'ativos-formula-sugeridos' }, SUPLEMENTOS_COMUNS.map((s) => h('option', { value: s.nome })));

  const desenhar = () => {
    lista.replaceChildren(...(itens.length ? itens.map((it, i) => {
      const campo = (k, ph, classe = '') => {
        const el = h(`input${classe}`, { value: it[k] || '', placeholder: ph, 'aria-label': ph });
        el.addEventListener('input', () => (it[k] = el.value));
        return el;
      };
      // dose em branco fica destacada (os modelos do Ervo vêm sem dose, de propósito)
      const destacarSemDose = (el) => {
        const marcar = () => el.classList.toggle('falta-dose', !el.value.trim());
        el.addEventListener('input', marcar);
        marcar();
        return el;
      };
      // fórmula manipulada: vários ativos (cada um com a sua dose) no mesmo item; aí a "dose" do item é a quantidade
      const formula = it.componentes?.length > 0;
      const dose = formula ? campo('dose', 'Quantidade (ex.: 60 cápsulas)') : destacarSemDose(campo('dose', 'Dose (preencha)'));
      const focarUltimoAtivo = () => lista.children[i]?.querySelector('.ativo-formula:last-of-type input')?.focus();
      const juntarAtivo = () => {
        if (!formula) {
          // o suplemento que já estava no item vira o 1º ativo da fórmula
          it.componentes = (it.nome || '').trim() ? [{ nome: it.nome, dose: it.dose || '' }] : [{ nome: '', dose: '' }];
          it.nome = 'Fórmula manipulada';
          it.dose = '';
        }
        it.componentes.push({ nome: '', dose: '' });
        desenhar();
        focarUltimoAtivo();
      };
      const ativos = formula ? h('div.ativos-formula', {},
        h('span.kpi-rotulo', { texto: 'Ativos da fórmula' }),
        it.componentes.map((c, j) => {
          const nomeAtivo = h('input', { value: c.nome || '', placeholder: 'Ativo (ex.: Vitamina D3)', 'aria-label': `Ativo ${j + 1} da fórmula`, list: 'ativos-formula-sugeridos' });
          const doseAtivo = destacarSemDose(h('input', { value: c.dose || '', placeholder: 'Dose (preencha)', 'aria-label': `Dose do ativo ${j + 1}` }));
          nomeAtivo.addEventListener('input', () => {
            c.nome = nomeAtivo.value;
            const conhecido = SUPLEMENTOS_COMUNS.find((s) => s.nome === nomeAtivo.value);
            if (conhecido && !doseAtivo.value.trim()) { doseAtivo.value = c.dose = conhecido.dose; doseAtivo.dispatchEvent(new Event('input')); }
          });
          doseAtivo.addEventListener('input', () => (c.dose = doseAtivo.value));
          return h('div.ativo-formula', {}, nomeAtivo, doseAtivo,
            h('button.icone-btn.perigo', {
              type: 'button', 'aria-label': `Remover o ativo ${c.nome || j + 1}`, title: 'Remover ativo',
              onclick: () => { it.componentes.splice(j, 1); if (!it.componentes.length) delete it.componentes; desenhar(); },
            }, icone('lixeira', 16)));
        })) : null;
      return h('div.item-prescricao', {},
        h('span.numero-item', { texto: String(i + 1) }),
        h('div.campos-item', {},
          campo('nome', formula ? 'Nome da fórmula (ex.: Fórmula 1 — cápsulas)' : 'Suplemento / fórmula', '.nome-suplemento'),
          dose,
          campo('posologia', 'Como tomar'),
          campo('duracao', 'Duração'),
          ativos,
          h('div.acoes-item-prescricao', {},
            h('button.btn.btn-mini', { type: 'button', onclick: juntarAtivo, title: 'Junta vários suplementos numa fórmula só, cada um com a sua dose' },
              icone('mais', 14), formula ? 'Ativo' : 'Juntar outro ativo (fórmula)')),
          campo('obs', 'Observação (opcional)', '.obs-item')),
        h('button.icone-btn.perigo', { type: 'button', 'aria-label': `Remover ${it.nome || 'item'}`, onclick: () => { itens.splice(i, 1); desenhar(); } }, icone('lixeira', 16)));
    }) : [h('p.vazio-mini', { texto: 'Adicione um suplemento pelos atalhos abaixo ou em branco.' })]));
  };

  // "Usar modelo": os suplementos do kit entram de uma vez; as orientações do kit só entram se o campo estiver vazio
  const usarModelo = () => escolherModeloPrescricao((m) => {
    for (const it of m.itens) {
      itens.push({ nome: it.nome, dose: it.dose || '', posologia: it.posologia || '', duracao: it.duracao || '', obs: it.obs || '',
        ...(it.componentes?.length ? { componentes: it.componentes.map((c) => ({ nome: c.nome, dose: c.dose || '' })) } : {}) });
    }
    if (!obs.value.trim() && m.observacoes) obs.value = m.observacoes;
    desenhar();
    const semDose = semDoseDe(m.itens).length;
    aviso(`Modelo "${m.titulo}" aplicado.`, semDose ? { sub: `Preencha a dose de ${semDose} suplemento(s).` } : {});
    lista.querySelector('.falta-dose')?.focus();
  });

  const novoItem = (base) => { itens.push(base); desenhar(); lista.lastElementChild?.querySelector('input')?.focus(); };
  const atalhos = h('div.chips-etiquetas', {},
    SUPLEMENTOS_COMUNS.map((s) => h('button.chip-filtro', { type: 'button', texto: `+ ${s.nome.split(' (')[0]}`, onclick: () => novoItem({ ...s, obs: '' }) })),
    h('button.chip-filtro', { type: 'button', texto: '+ Fórmula manipulada', title: 'Vários ativos na mesma fórmula, cada um com a sua dose',
      onclick: () => novoItem({ nome: 'Fórmula manipulada', dose: '', posologia: '', duracao: '', obs: '', componentes: [{ nome: '', dose: '' }, { nome: '', dose: '' }] }) }),
    h('button.chip-filtro', { type: 'button', texto: '+ Em branco', onclick: () => novoItem({ nome: '', dose: '', posologia: '', duracao: '', obs: '' }) }));

  const salvar = async () => {
    erro.hidden = true;
    const corpo = { titulo: titulo.value, data: data.value, itens: itensProntos(itens), observacoes: obs.value };
    if (!corpo.itens.length) { erro.textContent = 'Adicione pelo menos um suplemento.'; erro.hidden = false; return null; }
    // os modelos do Ervo vêm sem dose: antes de salvar, confere se ficou algum suplemento (ou ativo da fórmula) sem ela
    const semDose = semDoseDe(corpo.itens);
    if (semDose.length && !confirm(`${semDose.length} suplemento(s) sem dose: ${semDose.join(', ')}.\n\nSalvar assim mesmo?`)) return null;
    try {
      const s = prescricaoId ? await api('PUT', `/api/prescricoes/${prescricaoId}`, corpo) : await api('POST', `/api/pacientes/${pacienteId}/prescricoes`, corpo);
      aviso('Prescrição salva.');
      return s;
    } catch (e) { erro.textContent = e.message; erro.hidden = false; return null; }
  };

  if (telaMudou(vez)) return; // a pessoa já foi para outra tela
  app.replaceChildren(
    h('section.cabecalho', {}, h('div', {},
      h('a.voltar', { href: voltar, texto: `← ${p.nome} · Documentos` }),
      titulo,
      h('label.data-plano', {}, 'Data', data))),
    h('section.cartao', {},
      h('header.topo-bloco', {}, h('h2', { texto: 'Suplementos e fórmulas' }),
        h('button.btn.btn-mini', { type: 'button', onclick: usarModelo }, icone('modelos', 16), 'Usar modelo')),
      lista, h('div.margem-topo', {}, atalhos), sugestoesAtivos),
    h('section.cartao.margem-topo', {},
      h('header.topo-bloco', {}, h('h2', { texto: 'Orientações gerais' }),
        ativo('orientacoes') ? h('button.btn.btn-mini', { type: 'button', onclick: () => escolherOrientacoes((t) => anexarTexto(obs, t)) }, icone('livro', 16), 'Inserir da biblioteca') : null),
      obs),
    erro,
    h('div.barra-salvar', {},
      prescricaoId ? h('button.btn.perigo', { type: 'button', texto: 'Excluir', onclick: async () => { if (!confirm('Excluir esta prescrição?')) return; await api('DELETE', `/api/prescricoes/${prescricaoId}`); aviso('Prescrição excluída.'); irPara(voltar); } }) : null,
      h('span.espaco'),
      h('a.btn', { href: voltar, texto: 'Voltar' }),
      h('button.btn', {
        type: 'button',
        onclick: () => {
          const prontos = itensProntos(itens);
          if (!prontos.length) return aviso('Adicione pelo menos um suplemento antes de salvar como modelo.');
          salvarComoModeloPrescricao({ titulo: titulo.value, itens: prontos, observacoes: obs.value });
        },
      }, icone('modelos', 17), 'Salvar como modelo'),
      h('button.btn', { type: 'button', onclick: async () => { const s = await salvar(); if (s) irPara(`#/paciente/${pacienteId}/prescricao/${s.id}/pdf`); } }, icone('pdf', 17), 'Salvar e gerar PDF'),
      h('button.btn.primario', { type: 'button', onclick: async () => { const s = await salvar(); if (s && !prescricaoId) location.replace(`#/paciente/${pacienteId}/prescricao/${s.id}`); } }, 'Salvar prescrição')));
  desenhar();
}

async function telaPrescricaoPdf(pacienteId, prescricaoId) {
  const vez = vezDaTela;
  const [p, r, cfg] = await Promise.all([api('GET', `/api/pacientes/${pacienteId}`), api('GET', `/api/prescricoes/${prescricaoId}`), dadosConsultorio(true)]);
  if (telaMudou(vez)) return; // a pessoa já foi para outra tela
  telaPreviaPdf({
    voltar: `#/paciente/${pacienteId}/prescricao/${prescricaoId}`, voltarTexto: 'Prescrição', titulo: 'Prescrição em PDF', cfg,
    nomeArquivo: `Prescrição - ${p.nome} - ${r.data}`,
    envio: { pacienteId, tipo: 'outro', titulo: `Prescrição de ${dataBR(r.data)}` },
    opcoes: () => null,
    desenhar: () => [
      cabecalhoPdf(cfg),
      h('div.titulo-documento', {}, h('h1', { texto: r.titulo || 'Prescrição de suplementos' }), h('span', { texto: dataBR(r.data) })),
      h('div.caixa-pdf.paciente-doc', {}, h('small', { texto: 'Paciente' }), p.nome),
      h('ol.lista-prescricao-pdf', {}, r.itens.map((it) => h('li', {},
        h('b', { texto: it.nome }), it.dose && !it.componentes?.length ? ` — ${it.dose}` : '',
        // fórmula manipulada: um ativo por linha, com a dose, e depois a quantidade a manipular
        it.componentes?.length ? h('ul.ativos-formula-pdf', {}, it.componentes.map((c) => h('li', {}, h('span', { texto: c.nome }), h('span.dose-ativo-pdf', { texto: c.dose || '' })))) : null,
        it.componentes?.length && it.dose ? h('div', { texto: `Manipular: ${it.dose}` }) : null,
        it.posologia ? h('div', { texto: it.posologia }) : null,
        it.duracao ? h('small', { texto: `Duração: ${it.duracao}` }) : null,
        it.obs ? h('small.obs-ref-pdf', { texto: it.obs }) : null))),
      r.observacoes ? secaoPdf('📝', 'Orientações', h('div.texto-pdf', { texto: r.observacoes })) : null,
      assinaturaPdf(cfg, 'Prescrição individual. Não use sem acompanhamento profissional.'),
    ],
  });
}

// ---------- Editor do pedido de exames ----------

async function telaPedidoExames(pacienteId, pedidoId) {
  const vez = vezDaTela;
  const [p, r] = await Promise.all([api('GET', `/api/pacientes/${pacienteId}`), pedidoId ? api('GET', `/api/pedidos/${pedidoId}`) : null]);
  const voltar = `#/paciente/${pacienteId}/documentos`;
  const marcados = new Set(r?.marcadores || []);
  const data = h('input', { type: 'date', value: r?.data || isoData(new Date()) });
  const extras = h('textarea', { rows: 2, placeholder: 'Outros exames (um por linha), ex.: Parasitológico de fezes, Urina tipo 1' });
  extras.value = r?.extras || '';
  const obs = h('textarea', { rows: 2, placeholder: 'Ex.: Jejum de 8 a 12 horas. Colher pela manhã.' });
  obs.value = r?.observacoes ?? 'Jejum de 8 a 12 horas. Colher pela manhã.';
  const contador = h('b');
  const erro = h('p.erro', { hidden: true });
  const grupos = h('div.grupos-pedido');

  // só marcadores que se pedem no laboratório (os calculados ficam de fora)
  const desenhar = () => {
    contador.textContent = `${marcados.size} exame(s) selecionado(s)`;
    grupos.replaceChildren(...CATALOGO_EXAMES.map((g) => {
      const itens = g.itens.filter((it) => !it.calc);
      if (!itens.length) return null;
      const n = itens.filter((it) => marcados.has(it.id)).length;
      return h('details.cartao.grupo-form', { open: n > 0 },
        h('summary', {}, h('span.icone-grupo', { texto: g.icone }), h('b', { texto: g.titulo }),
          h('span.contagem-preenchidos', { texto: n ? `${n} marcado(s)` : '' })),
        h('div.checks-pedido', {}, itens.map((it) => {
          const cb = h('input', { type: 'checkbox', checked: marcados.has(it.id) });
          cb.addEventListener('change', () => { cb.checked ? marcados.add(it.id) : marcados.delete(it.id); desenhar(); });
          return h('label.check-exame', {}, cb, h('span', { texto: it.nome }));
        })));
    }));
  };

  const pacotes = h('div.chips-etiquetas', {}, PACOTES_EXAMES.map(([nome, ids]) => h('button.chip-filtro', {
    type: 'button', texto: `+ ${nome}`, onclick: () => { ids.forEach((id) => marcados.add(id)); desenhar(); aviso(`${nome} adicionado.`); },
  })), h('button.chip-filtro', { type: 'button', texto: 'Limpar', onclick: () => { marcados.clear(); desenhar(); } }));

  const salvar = async () => {
    erro.hidden = true;
    const corpo = { data: data.value, marcadores: [...marcados], extras: extras.value, observacoes: obs.value };
    if (!corpo.marcadores.length && !corpo.extras.trim()) { erro.textContent = 'Selecione pelo menos um exame.'; erro.hidden = false; return null; }
    try {
      const s = pedidoId ? await api('PUT', `/api/pedidos/${pedidoId}`, corpo) : await api('POST', `/api/pacientes/${pacienteId}/pedidos`, corpo);
      aviso('Pedido salvo.');
      return s;
    } catch (e) { erro.textContent = e.message; erro.hidden = false; return null; }
  };

  if (telaMudou(vez)) return; // a pessoa já foi para outra tela
  app.replaceChildren(
    h('section.cabecalho', {}, h('div', {},
      h('a.voltar', { href: voltar, texto: `← ${p.nome} · Documentos` }),
      h('h1', { texto: 'Pedido de exames' }),
      h('p.sub', {}, contador))),
    h('div.cartao.dados-exame', {}, h('div.campos', {}, h('label', {}, 'Data do pedido', data), h('label.largo', {}, 'Orientações para a coleta', obs))),
    h('section.margem-topo', {}, h('span.kpi-rotulo', { texto: 'Pacotes rápidos' }), pacotes),
    grupos,
    h('section.cartao.margem-topo', {}, h('h2', { texto: 'Outros exames' }), extras),
    erro,
    h('div.barra-salvar', {},
      pedidoId ? h('button.btn.perigo', { type: 'button', texto: 'Excluir', onclick: async () => { if (!confirm('Excluir este pedido?')) return; await api('DELETE', `/api/pedidos/${pedidoId}`); aviso('Pedido excluído.'); irPara(voltar); } }) : null,
      h('span.espaco'),
      h('a.btn', { href: voltar, texto: 'Voltar' }),
      h('button.btn', { type: 'button', onclick: async () => { const s = await salvar(); if (s) irPara(`#/paciente/${pacienteId}/pedido/${s.id}/pdf`); } }, icone('pdf', 17), 'Salvar e gerar PDF'),
      h('button.btn.primario', { type: 'button', onclick: async () => { const s = await salvar(); if (s && !pedidoId) location.replace(`#/paciente/${pacienteId}/pedido/${s.id}`); } }, 'Salvar pedido')));
  desenhar();
}

async function telaPedidoPdf(pacienteId, pedidoId) {
  const vez = vezDaTela;
  const [p, r, cfg] = await Promise.all([api('GET', `/api/pacientes/${pacienteId}`), api('GET', `/api/pedidos/${pedidoId}`), dadosConsultorio(true)]);
  const grupos = CATALOGO_EXAMES.map((g) => ({ g, itens: g.itens.filter((it) => r.marcadores.includes(it.id)) })).filter((x) => x.itens.length);
  const outros = (r.extras || '').split('\n').map((s) => s.trim()).filter(Boolean);
  if (telaMudou(vez)) return; // a pessoa já foi para outra tela
  telaPreviaPdf({
    voltar: `#/paciente/${pacienteId}/pedido/${pedidoId}`, voltarTexto: 'Pedido de exames', titulo: 'Pedido de exames em PDF', cfg,
    nomeArquivo: `Pedido de exames - ${p.nome} - ${r.data}`,
    envio: { pacienteId, tipo: 'outro', titulo: `Pedido de exames de ${dataBR(r.data)}` },
    opcoes: () => null,
    desenhar: () => [
      cabecalhoPdf(cfg),
      h('div.titulo-documento', {}, h('h1', { texto: 'Solicitação de exames laboratoriais' }), h('span', { texto: dataBR(r.data) })),
      h('div.caixa-pdf.paciente-doc', {}, h('small', { texto: 'Paciente' }), p.nome + (p.data_nascimento ? ` · nascimento ${dataBR(p.data_nascimento)}` : '')),
      h('p.texto-recibo', { texto: 'Solicito os seguintes exames:' }),
      h('div.colunas-pedido-pdf', {},
        grupos.map(({ g, itens }) => h('div.grupo-pedido-pdf', {}, h('b', { texto: g.titulo }), h('ul', {}, itens.map((it) => h('li', { texto: it.nome }))))),
        outros.length ? h('div.grupo-pedido-pdf', {}, h('b', { texto: 'Outros' }), h('ul', {}, outros.map((t) => h('li', { texto: t })))) : null),
      r.observacoes ? secaoPdf('📝', 'Orientações para a coleta', h('div.texto-pdf', { texto: r.observacoes })) : null,
      assinaturaPdf(cfg, ''),
    ],
  });
}
