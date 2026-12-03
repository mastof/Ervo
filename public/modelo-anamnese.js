// Modelos › Anamnese: o consultório edita o modelo inteiro. Nas seções padrão dá para renomear a seção e cada campo,
// trocar as opções das listas (e os grupos da frequência alimentar e as refeições do recordatório), mudar a ordem
// das seções e dos campos, esconder campos e pôr perguntas próprias dentro delas; e também criar seções próprias.
// Os campos padrão mantêm o id (as respostas já guardadas continuam valendo) e nada é apagado das fichas.
// O que muda fica em /api/anamnese-modelo (server.js › limparModeloAnamnese); a ficha aplica em secoesDaAnamnese.

const TIPOS_PERGUNTA = [['texto', 'Texto curto'], ['area', 'Texto longo'], ['numero', 'Número'], ['select', 'Lista de opções'],
  ['simnao', 'Sim / não'], ['escala', 'Nota de 0 a 10'], ['hora', 'Horário']];
const NOMES_TIPO_PADRAO = { texto: 'Texto curto', area: 'Texto longo', numero: 'Número', hora: 'Horário', select: 'Lista de opções',
  checks: 'Marcar vários', recordatorio: 'Recordatório 24 h', qfa: 'Frequência alimentar' };
const novoIdCampo = (p) => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const linhasDe = (t) => [...new Set(String(t || '').split('\n').map((x) => x.trim()).filter(Boolean))].slice(0, 40);
const mesmaLista = (a, b) => JSON.stringify(a || []) === JSON.stringify(b || []);

let cssModeloAnamnese = null;
const carregarCssModeloAnamnese = () => (cssModeloAnamnese ??= new Promise((ok) => {
  const l = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: 'modelo-anamnese.css' });
  l.onload = ok; l.onerror = ok; document.head.append(l);
}));

async function telaModeloAnamnese() {
  const vez = vezDaTela;
  const [modelo] = await Promise.all([api('GET', '/api/anamnese-modelo'), carregarCssModeloAnamnese()]);
  if (telaMudou(vez)) return; // a pessoa já foi para outra tela
  const ocultos = new Set(modelo.ocultos);
  const extras = modelo.extras;
  const ajustes = modelo.ajustes || {};
  const secoesEd = {};
  for (const s of SECOES_ANAMNESE) secoesEd[s.id] = { titulo: '', ordem: [], campos: [], ...(modelo.secoes?.[s.id] || {}) };
  let ordem = [...(modelo.ordem || [])];
  const abertas = new Set();

  // ---------- salvar (automático, 0,9 s depois da última mudança) ----------
  const status = h('span.status-salvo', { texto: 'As mudanças valem para as fichas de todos os pacientes deste consultório.' });
  let timer, pendente = false;
  const montar = () => ({
    ocultos: [...ocultos],
    extras: extras.map((s) => ({ ...s, campos: s.campos.filter((c) => c.rotulo.trim()) })),
    ajustes: Object.fromEntries(Object.entries(ajustes).filter(([, a]) => a && (a.rotulo || a.opcoes || a.grupos))),
    secoes: Object.fromEntries(SECOES_ANAMNESE.map((s) => {
      const e = secoesEd[s.id];
      return [s.id, { titulo: e.titulo.trim(), ordem: e.ordem, campos: e.campos.filter((c) => c.rotulo.trim()) }];
    })),
    ordem,
  });
  const salvar = async () => {
    clearTimeout(timer);
    pendente = false;
    try {
      const r = await api('PUT', '/api/anamnese-modelo', montar());
      status.textContent = '✓ Modelo salvo.';
      status.className = 'status-salvo';
      return r;
    } catch (e) {
      status.textContent = `⚠ ${e.message}`;
      status.className = 'status-salvo erro';
    }
  };
  const mudou = () => {
    pendente = true;
    status.textContent = '● Salvando…';
    status.className = 'status-salvo pendente';
    clearTimeout(timer);
    timer = setTimeout(salvar, 900);
  };
  window.addEventListener('hashchange', () => { if (pendente) salvar(); }, { once: true });

  // ---------- ordem das seções e dos campos ----------
  // todas as seções (padrão e próprias) na ordem do modelo; o que não está na ordem salva vem depois
  const secoesNaOrdem = () => {
    const todas = [...SECOES_ANAMNESE.map((s) => ({ id: s.id, padrao: s })), ...extras.map((s) => ({ id: s.id, propria: s }))];
    const pos = (x, i) => (ordem.includes(x.id) ? ordem.indexOf(x.id) : ordem.length + i);
    return todas.map((x, i) => [x, pos(x, i)]).sort((a, b) => a[1] - b[1]).map(([x]) => x);
  };
  const moverSecao = (i, j) => {
    const ids = secoesNaOrdem().map((x) => x.id);
    if (j < 0 || j >= ids.length) return;
    const [m] = ids.splice(i, 1); ids.splice(j, 0, m);
    ordem = ids; desenhar(); mudou();
  };
  // campos de uma seção padrão (padrão + perguntas próprias dentro dela) na ordem escolhida
  const camposPadrao = (s) => {
    const e = secoesEd[s.id];
    const todos = new Map([...s.campos.map((c) => [c.id, { padrao: c }]), ...e.campos.map((c) => [c.id, { propria: c }])]);
    return [...new Set([...e.ordem.filter((id) => todos.has(id)), ...todos.keys()])].map((id) => ({ id, ...todos.get(id) }));
  };

  // ---------- peças ----------
  const botaoMini = (texto, titulo, aoClicar, { desligado = false, classe = '' } = {}) => h(`button.icone-btn.ma-mini${classe}`, { type: 'button', title: titulo, 'aria-label': titulo, texto, disabled: desligado || null, onclick: aoClicar });
  const setas = (i, n, mover) => h('span.ma-setas', {}, botaoMini('↑', 'Subir', () => mover(i, i - 1), { desligado: i === 0 }), botaoMini('↓', 'Descer', () => mover(i, i + 1), { desligado: i === n - 1 }));
  // opções de uma lista, uma por linha (opção com vírgula funciona: "Pães, massas e arroz")
  const caixaOpcoes = (rotulo, valor, aoMudar, linhas = 4) => {
    const t = h('textarea.ma-opcoes', { rows: Math.min(10, Math.max(linhas, (valor || []).length)), 'aria-label': rotulo });
    t.value = (valor || []).join('\n');
    t.addEventListener('input', () => aoMudar(linhasDe(t.value)));
    return h('label.ma-campo-opcoes', {}, h('span', { texto: `${rotulo} (uma por linha)` }), t);
  };

  // pergunta própria (numa seção própria ou dentro de uma seção padrão)
  const linhaPropria = (c, lista, i, n, mover, redesenhar) => {
    const rotulo = h('input', { value: c.rotulo, placeholder: 'Pergunta (ex.: Usa adoçante? Qual?)', 'aria-label': 'Pergunta' });
    rotulo.addEventListener('input', () => { c.rotulo = rotulo.value; mudou(); });
    const tipo = h('select', { 'aria-label': 'Tipo de resposta' }, TIPOS_PERGUNTA.map(([v, t]) => h('option', { value: v, texto: t, selected: c.tipo === v || null })));
    const opcoes = caixaOpcoes('Opções', c.opcoes, (v) => { c.opcoes = v; mudou(); }, 3);
    opcoes.hidden = c.tipo !== 'select';
    tipo.addEventListener('change', () => { c.tipo = tipo.value; opcoes.hidden = c.tipo !== 'select'; if (c.tipo === 'select' && !c.opcoes) c.opcoes = []; mudou(); });
    return h('div.ma-linha.ma-propria', {},
      setas(i, n, mover),
      h('span.ma-selo-proprio', { texto: 'Própria', title: 'Pergunta criada pelo consultório' }),
      rotulo, tipo,
      botaoMini('✕', 'Remover pergunta (as respostas já dadas ficam guardadas)', () => { lista.splice(lista.indexOf(c), 1); redesenhar(); mudou(); }, { classe: '.perigo' }),
      opcoes);
  };

  // campo padrão: mostrar/ocultar, rótulo e opções editáveis, "restaurar" quando mudou
  const linhaPadrao = (s, c, i, n, mover, redesenhar) => {
    const a = ajustes[c.id] || {};
    const definir = (chave, valor, padrao) => {
      const novo = { ...(ajustes[c.id] || {}) };
      if (valor == null || valor === '' || (Array.isArray(valor) && (!valor.length || mesmaLista(valor, padrao)))) delete novo[chave]; else novo[chave] = valor;
      if (Object.keys(novo).length) ajustes[c.id] = novo; else delete ajustes[c.id];
      restaurar.hidden = !ajustes[c.id];
      mudou();
    };
    const mostrar = h('input', { type: 'checkbox', checked: !ocultos.has(c.id), role: 'switch', 'aria-label': `Mostrar ${c.rotulo || s.titulo}` });
    const linha = h(`div.ma-linha${ocultos.has(c.id) ? '.ma-oculto' : ''}`);
    mostrar.addEventListener('change', () => { if (mostrar.checked) ocultos.delete(c.id); else ocultos.add(c.id); linha.classList.toggle('ma-oculto', !mostrar.checked); mudou(); });
    const rotulo = h('input', { value: a.rotulo || c.rotulo || '', placeholder: c.rotulo || 'Sem rótulo (usa o título da seção)', 'aria-label': `Rótulo: ${c.rotulo || s.titulo}` });
    rotulo.addEventListener('input', () => definir('rotulo', rotulo.value.trim() === (c.rotulo || '') ? '' : rotulo.value.trim()));
    const restaurar = botaoMini('↺', 'Voltar ao padrão do Ervo', () => { delete ajustes[c.id]; mudou(); redesenhar(); });
    restaurar.hidden = !ajustes[c.id];
    const partes = [setas(i, n, mover), h('span.chave-config', {}, mostrar), rotulo, h('span.ma-tipo', { texto: NOMES_TIPO_PADRAO[c.tipo] || c.tipo }), restaurar];
    if (c.tipo === 'select' || c.tipo === 'checks') partes.push(caixaOpcoes('Opções', a.opcoes || c.opcoes, (v) => definir('opcoes', v, c.opcoes)));
    if (c.tipo === 'recordatorio') partes.push(caixaOpcoes('Refeições', a.opcoes || c.opcoes, (v) => definir('opcoes', v, c.opcoes)));
    if (c.tipo === 'qfa') partes.push(caixaOpcoes('Grupos de alimentos', a.grupos || c.grupos, (v) => definir('grupos', v, c.grupos), 6));
    linha.append(...partes);
    return linha;
  };

  // ---------- uma seção (padrão ou própria) ----------
  const cartaoSecao = (x, i, n) => {
    const s = x.padrao || x.propria;
    const e = x.padrao ? secoesEd[s.id] : null;
    const tituloAtual = () => (x.padrao ? e.titulo || s.titulo : s.titulo);
    const corpoCampos = h('div.ma-campos');
    const contagem = h('span.contagem-secao');
    const desenharCampos = () => {
      if (x.padrao) {
        const lista = camposPadrao(s);
        const mover = (a, b) => { if (b < 0 || b >= lista.length) return; const ids = lista.map((k) => k.id); const [m] = ids.splice(a, 1); ids.splice(b, 0, m); e.ordem = ids; desenharCampos(); mudou(); };
        corpoCampos.replaceChildren(...lista.map((k, j) => (k.padrao ? linhaPadrao(s, k.padrao, j, lista.length, mover, desenharCampos)
          : linhaPropria(k.propria, e.campos, j, lista.length, mover, desenharCampos))));
        const visiveis = lista.filter((k) => !ocultos.has(k.id)).length;
        contagem.textContent = `${visiveis} de ${lista.length} campos`;
      } else {
        const mover = (a, b) => { if (b < 0 || b >= s.campos.length) return; const [m] = s.campos.splice(a, 1); s.campos.splice(b, 0, m); desenharCampos(); mudou(); };
        corpoCampos.replaceChildren(...(s.campos.length ? s.campos.map((c, j) => linhaPropria(c, s.campos, j, s.campos.length, mover, desenharCampos)) : [h('p.sub.mini', { texto: 'Sem perguntas ainda.' })]));
        contagem.textContent = `${s.campos.length} ${s.campos.length === 1 ? 'pergunta' : 'perguntas'}`;
      }
    };
    desenharCampos();
    const nomeResumo = h('b', { texto: tituloAtual() });
    const titulo = h('input.ma-titulo', { value: tituloAtual(), placeholder: x.padrao ? s.titulo : 'Título da seção', 'aria-label': 'Título da seção', maxlength: 60 });
    const restaurarTitulo = x.padrao ? botaoMini('↺', 'Voltar ao título padrão', () => { e.titulo = ''; titulo.value = s.titulo; nomeResumo.textContent = s.titulo; restaurarTitulo.hidden = true; mudou(); }) : null;
    if (restaurarTitulo) restaurarTitulo.hidden = !e.titulo;
    titulo.addEventListener('input', () => {
      if (x.padrao) { e.titulo = titulo.value.trim() === s.titulo ? '' : titulo.value; restaurarTitulo.hidden = !e.titulo; } else s.titulo = titulo.value;
      nomeResumo.textContent = tituloAtual();
      mudou();
    });
    const novaPergunta = () => {
      const lista = x.padrao ? e.campos : s.campos;
      if (lista.length >= 30) { aviso('No máximo 30 perguntas próprias por seção.'); return; }
      lista.push({ id: novoIdCampo('x'), rotulo: '', tipo: 'texto' });
      desenharCampos(); mudou();
      corpoCampos.querySelectorAll('.ma-propria input')[corpoCampos.querySelectorAll('.ma-propria').length - 1]?.focus();
    };
    const det = h(`details.cartao.ma-secao${x.propria ? '.ma-secao-propria' : ''}`, { open: abertas.has(s.id) || null },
      h('summary', {}, setas(i, n, moverSecao), nomeResumo, h('span.ma-selo', { texto: x.padrao ? 'Padrão' : 'Própria' }), contagem),
      h('div.ma-corpo', {},
        h('div.ma-topo', {}, titulo, restaurarTitulo,
          x.propria ? h('button.btn.btn-mini.perigo', { type: 'button', texto: 'Remover seção', onclick: () => {
            if (!confirm(`Remover a seção "${s.titulo || 'sem título'}"? As respostas já dadas continuam guardadas nas fichas.`)) return;
            extras.splice(extras.indexOf(s), 1); ordem = ordem.filter((id) => id !== s.id); desenhar(); mudou();
          } }) : null),
        corpoCampos,
        h('button.btn.btn-mini', { type: 'button', onclick: novaPergunta }, icone('mais', 15), x.padrao ? 'Pergunta própria nesta seção' : 'Pergunta')));
    det.addEventListener('toggle', () => { if (det.open) abertas.add(s.id); else abertas.delete(s.id); });
    // as setas do resumo não abrem/fecham a seção
    for (const b of det.querySelectorAll('summary .ma-mini')) b.addEventListener('click', (ev) => ev.preventDefault(), true);
    return det;
  };

  const lista = h('div.ma-secoes');
  const desenhar = () => { const todas = secoesNaOrdem(); lista.replaceChildren(...todas.map((x, i) => cartaoSecao(x, i, todas.length))); };
  desenhar();

  const novaSecao = () => {
    if (extras.length >= 12) return aviso('No máximo 12 seções próprias.');
    const sec = { id: novoIdCampo('s'), titulo: 'Nova seção', campos: [{ id: novoIdCampo('x'), rotulo: '', tipo: 'texto' }] };
    extras.push(sec);
    abertas.add(sec.id);
    desenhar(); mudou();
    lista.querySelector(`.ma-secao-propria:last-of-type .ma-titulo`)?.select();
  };
  const restaurarTudo = () => {
    if (!confirm('Voltar o modelo padrão do Ervo? Títulos, rótulos, opções, ordem e campos ocultos voltam ao original. Suas seções e perguntas próprias continuam. Nada é apagado das fichas.')) return;
    for (const k of Object.keys(ajustes)) delete ajustes[k];
    for (const s of SECOES_ANAMNESE) Object.assign(secoesEd[s.id], { titulo: '', ordem: [] });
    ocultos.clear();
    ordem = [];
    desenhar(); mudou();
    aviso('Modelo padrão restaurado.');
  };

  app.replaceChildren(
    h('section.cabecalho', {},
      h('div', {}, h('h1', { texto: 'Modelo de anamnese' }),
        h('p.sub', { texto: 'Deixe a anamnese com a cara do seu atendimento: renomeie seções e campos, troque as opções das listas, mude a ordem, esconda o que não usa e crie perguntas próprias. Nada é apagado das fichas.' }))),
    h('div.ma-barra', {},
      h('button.btn', { type: 'button', onclick: () => { for (const x of secoesNaOrdem()) abertas.add(x.id); desenhar(); } }, 'Abrir todas'),
      h('button.btn', { type: 'button', onclick: () => { abertas.clear(); desenhar(); } }, 'Fechar todas'),
      h('span.espaco'),
      h('button.btn', { type: 'button', onclick: restaurarTudo }, '↺ Restaurar o padrão'),
      h('button.btn.primario', { type: 'button', onclick: novaSecao }, icone('mais', 15), 'Nova seção')),
    h('p.sub.mini.ma-dica', { texto: 'Abra uma seção para editar. ↑ ↓ mudam a ordem; a chave esconde o campo; ↺ volta ao padrão do Ervo. Para um questionário com licença (PSQI, TFEQ…), crie uma seção com as perguntas dele.' }),
    lista,
    h('div.barra-salvar', {}, status, h('span.espaco'),
      h('button.btn', { type: 'button', onclick: salvar, texto: 'Salvar agora' })));
}
