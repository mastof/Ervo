// Interface do consultório: roteamento por hash (#/, #/novo, #/paciente/ID, #/paciente/ID/editar)
const app = document.getElementById('app');

// Troca rápida de telas: as telas buscam os dados antes de desenhar. Cada tela guarda a "vez" em que
// começou; se a pessoa já foi para outra tela quando a resposta chega, a tela atrasada não desenha
// por cima da nova (nem mostra erro dela).
let vezDaTela = 0;
const telaMudou = (vez) => vez !== vezDaTela;

const SEXO = { F: 'Feminino', M: 'Masculino', O: 'Outro' };

// replaceChildren ignora null/false (como o helper h()), para não aparecer o texto "null" na tela
const replaceChildrenOriginal = Element.prototype.replaceChildren;
Element.prototype.replaceChildren = function (...nos) {
  return replaceChildrenOriginal.apply(this, nos.flat().filter((n) => n != null && n !== false));
};

// ---------- Utilidades ----------

async function api(metodo, url, corpo) {
  const r = await fetch(url, {
    method: metodo,
    headers: corpo ? { 'Content-Type': 'application/json' } : {},
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  if (r.status === 204) return null;
  const dados = await r.json().catch(() => ({}));
  if (r.status === 401 && dados.login) { location.href = '/entrar.html'; throw new Error(dados.erro); }
  if (r.status === 403 && dados.trocar_senha && rotaAtual() !== '#/conta') irPara('#/conta');
  if (r.status === 402 && dados.assinatura_vencida) mostrarFaixaAssinatura(true);
  if (!r.ok) {
    const e = new Error(dados.erro || 'Erro inesperado.');
    e.status = r.status;
    e.dados = dados;
    throw e;
  }
  return dados;
}

function clonar(id) {
  return document.getElementById(id).content.cloneNode(true);
}

function idade(dataNasc) {
  if (!dataNasc) return null;
  const [a, m, d] = dataNasc.split('-').map(Number);
  const hoje = new Date();
  let anos = hoje.getFullYear() - a;
  if (hoje.getMonth() + 1 < m || (hoje.getMonth() + 1 === m && hoje.getDate() < d)) anos--;
  return anos;
}

function dataBR(iso) {
  if (!iso) return '';
  const [data, hora] = iso.split(' ');
  const [a, m, d] = data.split('-');
  return `${d}/${m}/${a}` + (hora ? ` às ${hora.slice(0, 5)}` : '');
}

function mascaraCpf(v = '') {
  return v.replace(/\D/g, '').slice(0, 11)
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d{1,2})$/, '$1-$2');
}

function mascaraTelefone(v = '') {
  const d = v.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : '';
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

// Avisos empilhados (alertas.js). aviso(texto) continua igual em todo o app; o tipo pode ser passado
// (aviso(texto, 'info') ou { tipo, sub, acao }) e, sem tipo, mensagens de erro são reconhecidas pelo começo do texto.
const PARECE_ERRO = /^(erro|não |sem conexão|falh|inválid|só a |seu acesso|esta parte|a assinatura|informe|preencha|escolha |digite|já existe|muitas tentativas|este paciente não|nenhum|o arquivo|faça login|sua sessão)/i;
let toastTimer;
function aviso(msg, opcoes = {}) {
  if (typeof opcoes === 'string') opcoes = { tipo: opcoes };
  const texto = String(msg ?? '');
  const tipo = opcoes.tipo || (PARECE_ERRO.test(texto) ? 'erro' : 'ok');
  if (window.alertas) return window.alertas.mostrar(texto, { ...opcoes, tipo });
  const t = document.getElementById('toast'); // reserva, se alertas.js não carregar
  t.textContent = texto;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2500);
  return { concluir: () => {}, falhar: () => {}, fechar: () => { t.hidden = true; } };
}

// ---------- Lista ----------

const estadoLista = { q: '', ativo: '1', pagina: 1, lista: '' };
const POR_PAGINA = 10;

// Inativa ou reativa mantendo todo o cadastro (o PUT exige o paciente completo)
async function alternarAtivo(p) {
  const salvo = await api('PUT', `/api/pacientes/${p.id}`, { ...p, ativo: !p.ativo });
  aviso(salvo.ativo ? `${p.nome} reativado.` : `${p.nome} inativado.`);
  return salvo;
}

async function excluirPaciente(p, depois) {
  if (!confirm(`Excluir definitivamente o cadastro de ${p.nome}?\n\nTodas as avaliações, exames, planos e atendimentos dele também serão apagados.\nDica: para manter o histórico, prefira inativar.`)) return;
  await api('DELETE', `/api/pacientes/${p.id}`);
  aviso('Paciente excluído.');
  depois?.();
}

// célula de CSV segura: entre aspas e, se o texto começa com = + - @ tab ou CR (e não é um número), ganha ' na frente,
// senão o Excel/LibreOffice executa como fórmula (ex.: nome "=HYPERLINK(...)" vindo de cadastro ou planilha importada)
function celulaCsv(v) {
  let t = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(t) && !/^-?\d+([.,]\d+)?$/.test(t)) t = `'${t}`;
  return `"${t.replace(/"/g, '""')}"`;
}

function exportarCsv(pacientes) {
  if (!podeExportar()) return avisoExportacaoBloqueada(); // só com mensalidade paga em dia
  const colunas =[['nome', 'Nome'], ['cpf', 'CPF'], ['data_nascimento', 'Nascimento'], ['telefone', 'Telefone'], ['email', 'E-mail'], ['objetivo', 'Objetivo'], ['ativo', 'Ativo']];
  const cel = celulaCsv;
  const linhas = [colunas.map(([, t]) => cel(t)).join(';'),
    ...pacientes.map((p) => colunas.map(([k]) => cel(k === 'ativo' ? (p.ativo ? 'sim' : 'não') : k === 'cpf' && p.cpf ? mascaraCpf(p.cpf) : p[k])).join(';'))];
  const blob = new Blob(['﻿' + linhas.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `pacientes-${new Date().toISOString().slice(0, 10)}.csv` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  aviso(`${pacientes.length} paciente(s) exportado(s).`);
}

async function telaLista() {
  const vez = vezDaTela;
  app.replaceChildren(clonar('tpl-lista'));
  // trazer pacientes de outra plataforma ou de uma planilha (importar.js); só a responsável pela conta
  if (ehAdmin()) {
    const novo = app.querySelector('.cabecalho a[href="#/novo"]');
    const grupo = h('div.acoes', {}, h('button.btn', { type: 'button', onclick: () => abrirImportacaoPacientes() }, icone('download', 17), 'Importar planilha'));
    novo.replaceWith(grupo);
    grupo.append(novo);
  }
  const busca = app.querySelector('[data-busca]');
  const filtro = app.querySelector('[data-filtro-ativo]');
  busca.value = estadoLista.q;
  filtro.value = estadoLista.ativo;
  const selecionados = new Set();
  let pacientes = [], todos = [];
  // listas inteligentes e etiquetas (filtradas aqui, sobre o que a busca trouxe)
  const selLista = h('select', { 'aria-label': 'Lista de pacientes' });
  const montarListas = (etiquetas) => {
    selLista.replaceChildren(...LISTAS_PACIENTES.map(([v, t]) => h('option', { value: v, texto: t })),
      etiquetas.length ? h('optgroup', { label: 'Etiquetas' }, etiquetas.map((t) => h('option', { value: `etq:${t}`, texto: `🏷 ${t}` }))) : null);
    selLista.value = estadoLista.lista;
    if (selLista.value !== estadoLista.lista) { estadoLista.lista = ''; selLista.value = ''; }
  };
  montarListas([]);
  carregarEtiquetas(true).then(montarListas);
  selLista.addEventListener('change', () => { estadoLista.lista = selLista.value; estadoLista.pagina = 1; selecionados.clear(); aplicarLista(); });
  filtro.after(selLista);
  const aplicarLista = () => { pacientes = filtrarLista(todos, estadoLista.lista); desenhar(); };

  // seleção em lote (178 bulk-selection-dock)
  const marcarTodos = h('input', { type: 'checkbox', 'aria-label': 'Selecionar todos desta página' });
  app.querySelector('thead tr').prepend(h('th.col-selecao', {}, marcarTodos));
  const contadorSel = h('b');
  const doca = h('div.doca-selecao', { role: 'region', 'aria-label': 'Ações em lote', hidden: true },
    contadorSel,
    h('button.btn', { type: 'button', onclick: () => emLote('inativar') }, icone('pausar', 17), 'Inativar'),
    h('button.btn', { type: 'button', onclick: () => emLote('reativar') }, icone('reativar', 17), 'Reativar'),
    h(`button.btn${podeExportar() ? '' : '.btn-bloqueado'}`, {
      type: 'button', title: podeExportar() ? null : 'Disponível com a assinatura ativa',
      onclick: () => exportarCsv(pacientes.filter((p) => selecionados.has(p.id))),
    }, icone('exportar', 17), 'Exportar CSV'),
    h('button.btn', { type: 'button', onclick: () => etiquetarEmLote(pacientes.filter((p) => selecionados.has(p.id)), () => { carregarEtiquetas(true).then(montarListas); carregar(); }) }, icone('etiqueta', 17), 'Etiquetar'),
    ativo('whatsapp') && podeClinico() ? h('button.btn', { type: 'button', 'data-whatsapp': true, onclick: () => mensagemParaLista(pacientes.filter((p) => selecionados.has(p.id))) }, icone('whatsapp', 17), 'Mensagem') : null,
    h('button.btn.btn-limpar', { type: 'button', onclick: () => { selecionados.clear(); desenhar(); } }, 'Limpar seleção'));
  const paginacao = h('nav.paginacao', { 'aria-label': 'Paginação' });
  app.querySelector('.tabela-wrap').after(paginacao);
  app.append(doca);

  async function emLote(acao) {
    const alvo = pacientes.filter((p) => selecionados.has(p.id) && (acao === 'inativar' ? p.ativo : !p.ativo));
    if (!alvo.length) return aviso(acao === 'inativar' ? 'Os selecionados já estão inativos.' : 'Os selecionados já estão ativos.');
    if (!confirm(`${acao === 'inativar' ? 'Inativar' : 'Reativar'} ${alvo.length} paciente(s)?`)) return;
    for (const p of alvo) await api('PUT', `/api/pacientes/${p.id}`, { ...p, ativo: acao !== 'inativar' });
    aviso(`${alvo.length} paciente(s) ${acao === 'inativar' ? 'inativado(s)' : 'reativado(s)'}.`);
    selecionados.clear();
    carregar();
  }

  function desenhar() {
    const paginas = Math.max(1, Math.ceil(pacientes.length / POR_PAGINA));
    estadoLista.pagina = Math.min(Math.max(1, estadoLista.pagina), paginas);
    const ini = (estadoLista.pagina - 1) * POR_PAGINA;
    const pagina = pacientes.slice(ini, ini + POR_PAGINA);

    app.querySelector('[data-linhas]').replaceChildren(...pagina.map((p) => linhaPaciente(p, {
      selecionado: selecionados.has(p.id),
      aoSelecionar: (sim) => { sim ? selecionados.add(p.id) : selecionados.delete(p.id); desenhar(); },
      recarregar: carregar,
    })));
    app.querySelector('[data-vazio]').hidden = pacientes.length > 0;
    app.querySelector('[data-total]').textContent = `${pacientes.length} paciente${pacientes.length === 1 ? '' : 's'}`;

    const naPagina = pagina.filter((p) => selecionados.has(p.id)).length;
    marcarTodos.checked = pagina.length > 0 && naPagina === pagina.length;
    marcarTodos.indeterminate = naPagina > 0 && naPagina < pagina.length;
    doca.hidden = !selecionados.size;
    contadorSel.textContent = `${selecionados.size} selecionado${selecionados.size > 1 ? 's' : ''}`;

    // paginação (043)
    paginacao.hidden = pacientes.length <= POR_PAGINA;
    const ir = (n) => { estadoLista.pagina = n; desenhar(); app.querySelector('.tabela-wrap').scrollIntoView({ block: 'nearest' }); };
    paginacao.replaceChildren(
      h('span.sub.mini', { texto: `Mostrando ${ini + 1}–${Math.min(ini + POR_PAGINA, pacientes.length)} de ${pacientes.length}` }),
      h('span.espaco'),
      h('button.icone-btn', { type: 'button', 'aria-label': 'Página anterior', disabled: estadoLista.pagina === 1, onclick: () => ir(estadoLista.pagina - 1) }, icone('chevronEsq', 17)),
      ...Array.from({ length: paginas }, (_, i) => h(`button.btn-pagina${i + 1 === estadoLista.pagina ? '.atual' : ''}`, {
        type: 'button', 'aria-label': `Página ${i + 1}`, 'aria-current': i + 1 === estadoLista.pagina ? 'page' : null, texto: String(i + 1), onclick: () => ir(i + 1),
      })),
      h('button.icone-btn', { type: 'button', 'aria-label': 'Próxima página', disabled: estadoLista.pagina === paginas, onclick: () => ir(estadoLista.pagina + 1) }, icone('chevronDir', 17)));
  }

  marcarTodos.addEventListener('change', () => {
    const ini = (estadoLista.pagina - 1) * POR_PAGINA;
    for (const p of pacientes.slice(ini, ini + POR_PAGINA)) marcarTodos.checked ? selecionados.add(p.id) : selecionados.delete(p.id);
    desenhar();
  });

  let timer;
  busca.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { estadoLista.q = busca.value; estadoLista.pagina = 1; carregar(); }, 200);
  });
  filtro.addEventListener('change', () => { estadoLista.ativo = filtro.value; estadoLista.pagina = 1; selecionados.clear(); carregar(); });

  async function carregar() {
    const params = new URLSearchParams();
    if (estadoLista.q) params.set('q', estadoLista.q);
    if (estadoLista.ativo) params.set('ativo', estadoLista.ativo);
    todos = await api('GET', '/api/pacientes?' + params);
    if (telaMudou(vez)) return; // a pessoa já foi para outra tela
    pacientes = filtrarLista(todos, estadoLista.lista);
    for (const id of selecionados) if (!pacientes.some((p) => p.id === id)) selecionados.delete(id);
    desenhar();
  }

  await carregar();
  if (!document.getElementById('paleta')?.contains(document.activeElement)) busca.focus();
}

function linhaPaciente(p, { selecionado = false, aoSelecionar, recarregar } = {}) {
  const tr = document.createElement('tr');
  tr.classList.toggle('selecionada', selecionado);
  tr.addEventListener('click', () => (irPara(`#/paciente/${p.id}`)));

  const caixa = h('input', { type: 'checkbox', checked: selecionado, 'aria-label': `Selecionar ${p.nome}` });
  caixa.addEventListener('click', (e) => e.stopPropagation());
  caixa.addEventListener('change', () => aoSelecionar?.(caixa.checked));
  const tdSel = h('td.col-selecao', { onclick: (e) => { e.stopPropagation(); if (e.target === e.currentTarget) { caixa.checked = !caixa.checked; aoSelecionar?.(caixa.checked); } } }, caixa);

  const tdNome = document.createElement('td');
  const nome = document.createElement('div');
  nome.className = 'nome';
  nome.textContent = p.nome;
  const det = document.createElement('div');
  det.className = 'detalhe';
  det.textContent = [p.cpf && mascaraCpf(p.cpf), p.email].filter(Boolean).join(' · ');
  tdNome.append(nome, det);
  if (p.etiquetas?.length) tdNome.append(h('div.etiquetas-linha', {}, p.etiquetas.map((t) => chipEtiqueta(t))));

  const anos = idade(p.data_nascimento);
  const celulas = [
    anos !== null ? `${anos} anos` : '—',
    p.telefone || '—',
    p.objetivo || '—',
  ].map((txt) => {
    const td = document.createElement('td');
    td.textContent = txt;
    return td;
  });
  celulas[2].classList.add('col-opcional');

  const tdSelo = document.createElement('td');
  if (!p.ativo) {
    const s = document.createElement('span');
    s.className = 'selo';
    s.textContent = 'Inativo';
    tdSelo.append(s);
  }

  const tdAcoes = h('td.acoes-linha', {}, menuAcoes([
    { rotulo: 'Abrir ficha', ic: 'cadastro', href: `#/paciente/${p.id}` },
    { rotulo: 'Editar cadastro', ic: 'editar', href: `#/paciente/${p.id}/editar` },
    { rotulo: p.ativo ? 'Inativar' : 'Reativar', ic: p.ativo ? 'pausar' : 'reativar', acao: async () => { await alternarAtivo(p); recarregar?.(); } },
    podeClinico() ? { rotulo: 'Excluir', ic: 'lixeira', perigo: true, acao: () => excluirPaciente(p, recarregar) } : null,
  ], { rotulo: `Ações para ${p.nome}` }));

  tr.append(tdSel, tdNome, ...celulas, tdSelo, tdAcoes);
  return tr;
}

// ---------- Ficha ----------

const ABAS_FICHA = ['cadastro', 'anamnese', 'antropometria', 'exames', 'energia', 'plano', 'evolucao', 'documentos'];

// Ficha aberta no momento: trocar de aba do mesmo paciente só troca o painel (o cabeçalho fica)
let fichaAtual = null;

async function telaFicha(id, aba = 'cadastro') {
  const vez = vezDaTela;
  const p = await api('GET', `/api/pacientes/${id}`);
  if (telaMudou(vez)) return; // a pessoa já foi para outra tela
  app.replaceChildren(clonar('tpl-ficha'));
  aplicarConfig(); // esconde abas e botões desligados em Configurações

  for (const a of app.querySelectorAll('[data-aba]')) {
    a.href = a.dataset.aba === 'cadastro' ? `#/paciente/${id}` : `#/paciente/${id}/${a.dataset.aba}`;
  }
  app.querySelector('[data-novo-exame]').href = `#/paciente/${id}/exames/novo`;
  app.querySelector('[data-novo-plano]').href = `#/paciente/${id}/plano/novo`;
  for (const a of app.querySelectorAll('[data-relatorio-pdf]')) a.href = `#/paciente/${id}/relatorio`;

  const nav = app.querySelector('.abas');
  let pedido = 0;
  let abaAtual = null;

  async function abrirAba(nova) {
    if (nova === abaAtual) return;
    const meu = ++pedido;
    if (!abaAtual) {
      for (const nome of ABAS_FICHA) {
        app.querySelector(`[data-painel-${nome}]`).hidden = nome !== nova;
        app.querySelector(`[data-acoes-${nome}]`).hidden = nome !== nova;
      }
    }
    // a aba e o indicador mudam na hora; o conteúdo antigo fica (esmaecido) até o novo estar pronto
    for (const a of nav.querySelectorAll('[data-aba]')) a.classList.toggle('ativa', a.dataset.aba === nova);
    if (typeof posicionarIndicador === 'function') posicionarIndicador(nav);
    // só esmaece o conteúdo antigo se a aba nova demorar: em carregamento rápido o esmaecer/voltar piscava
    const anterior = abaAtual && app.querySelector(`[data-painel-${abaAtual}]`);
    const timerTrocando = anterior ? setTimeout(() => anterior.classList.add('trocando'), 160) : null;

    const painel = app.querySelector(`[data-painel-${nova}]`);
    try {
      if (nova === 'exames') await painelExames(painel, p);
      if (nova === 'anamnese') {
        await painelAnamnese(painel, p);
        if (ativo('questionarios') && !telaMudou(vez)) painel.querySelector('.anamnese')?.before(await cartaoQuestionarios(p));
      }
      if (nova === 'energia') await painelEnergia(painel, p);
      if (nova === 'plano') await painelPlanos(painel, p);
      if (nova === 'documentos') await painelDocumentos(painel, p);
      if (nova === 'evolucao') {
        await painelEvolucao(painel, p);
        if (telaMudou(vez)) return;
        app.querySelector('[data-novo-atendimento]').onclick = () => { irPara(`#/paciente/${p.id}/consulta/novo`); };
        app.querySelector('[data-agendar-retorno]').onclick = () => formConsulta({ pacienteId: p.id, sugestaoDias: 30 });
      }
      if (nova === 'antropometria') {
        await painelAntropometria(painel, p);
        if (telaMudou(vez)) return;
        cartoesPublicos(painel, p).catch(() => {});
        app.querySelector('[data-nova-avaliacao]').onclick = () => formAvaliacao(painel, p, null);
        app.querySelector('[data-editar-metas]').onclick = () => formMetas(painel, p);
      }
    } finally {
      clearTimeout(timerTrocando);
      anterior?.classList.remove('trocando');
    }
    if (meu !== pedido || telaMudou(vez)) return; // o usuário já clicou em outra aba ou saiu da ficha

    for (const nome of ABAS_FICHA) {
      app.querySelector(`[data-painel-${nome}]`).hidden = nome !== nova;
      app.querySelector(`[data-acoes-${nome}]`).hidden = nome !== nova;
    }
    painel.classList.remove('painel-entrando');
    painel.getBoundingClientRect();
    if (abaAtual) painel.classList.add('painel-entrando');
    abaAtual = nova;
    // se as abas saíram da tela (rolagem longa), traz de volta para o topo da ficha
    const topoAbas = nav.getBoundingClientRect().top;
    if (topoAbas < 0) window.scrollBy({ top: topoAbas - 80, behavior: reduzMovimento() ? 'auto' : 'smooth' });
  }

  fichaAtual = { id: String(id), nav, abrirAba };
  await abrirAba(aba);
  if (telaMudou(vez)) return; // a pessoa já foi para outra tela

  const anos = idade(p.data_nascimento);
  app.querySelector('[data-nome]').textContent = p.nome;
  const resumo = app.querySelector('[data-resumo]');
  const desenharResumo = () => {
    resumo.replaceChildren(
      [anos !== null && `${anos} anos`, SEXO[p.sexo]].filter(Boolean).join(' · '),
      h(`span.selo-situacao.${p.ativo ? 'ativo' : 'inativo'}`, { texto: p.ativo ? 'Ativo' : 'Inativo' }));
  };
  desenharResumo();
  resumo.after(editorEtiquetas(p));

  // "⋯ Mais ações" no cabeçalho, em todas as abas (037)
  const maisAcoes = () => menuAcoes([
    { rotulo: 'Editar cadastro', ic: 'editar', href: `#/paciente/${id}/editar` },
    ativo('relatorio') ? { rotulo: 'Relatório PDF', ic: 'pdf', href: `#/paciente/${id}/relatorio` } : null,
    ativo('portal_paciente') ? { rotulo: 'Acesso do paciente (portal)', ic: 'olho', acao: () => formAcessoPortal(p) } : null,
    ativo('agenda') ? { rotulo: 'Agendar consulta', ic: 'calendario', acao: () => formConsulta({ pacienteId: Number(id), sugestaoDias: 30 }) } : null,
    veReceitas() ? { rotulo: 'Registrar pagamento', ic: 'dinheiro', acao: () => formPagamento({ pacienteId: Number(id) }) } : null,
    { rotulo: p.ativo ? 'Inativar paciente' : 'Reativar paciente', ic: p.ativo ? 'pausar' : 'reativar', acao: async () => { Object.assign(p, await alternarAtivo(p)); desenharResumo(); trocarMenu(); } },
    podeClinico() ? { rotulo: 'Excluir paciente', ic: 'lixeira', perigo: true, acao: () => excluirPaciente(p, () => (irPara('#/pacientes'))) } : null,
  ].filter(Boolean));
  // o menu fica fixo no cabeçalho (fora das ações de cada aba), então não pisca ao trocar de aba
  let menu = maisAcoes();
  const trocarMenu = () => { const novo = maisAcoes(); menu.replaceWith(novo); menu = novo; };
  const cabecalho = app.querySelector('section.cabecalho');
  cabecalho.append(h('div.acoes-ficha', {}, ...cabecalho.querySelectorAll(':scope > .acoes'), menu));

  // edição direta de alguns campos (033) e botão de copiar (008)
  const salvarCampo = (campo) => async (novo) => {
    const salvo = await api('PUT', `/api/pacientes/${id}`, { ...p, [campo]: novo });
    Object.assign(p, salvo);
    app.querySelector('[data-datas]').textContent = `Cadastrado em ${dataBR(p.criado_em)} · Atualizado em ${dataBR(p.atualizado_em)}`;
  };
  const copiar = (rotulo, comoTexto = (v) => v) => (v) => (v ? botaoCopiar(comoTexto(v), rotulo) : null);
  // modo clínica: mostra a nutricionista responsável para quem vê todos (dona/secretária)
  let nomeResponsavel = null;
  if (SESSAO.conta.modo_clinica && (SESSAO.permissoes.admin || SESSAO.usuario.papel === 'secretaria') && p.nutricionista_id) {
    try { nomeResponsavel = (await api('GET', '/api/nutricionistas')).find((n) => n.id === p.nutricionista_id)?.nome || null; } catch { /* lista indisponível */ }
  }
  preencherDlRico(app.querySelector('[data-pessoais]'), [
    ['CPF', p.cpf && mascaraCpf(p.cpf), { extra: [copiar('CPF')] }],
    ['Nascimento', p.data_nascimento && dataBR(p.data_nascimento)],
    ['Telefone', p.telefone, { editar: 'telefone', mascara: mascaraTelefone, tipo: 'tel', extra: [copiar('Telefone')] }],
    ['E-mail', p.email, { editar: 'email', tipo: 'email', extra: [copiar('E-mail')] }],
    ['Profissão', p.profissao],
    ['Endereço', p.endereco],
    nomeResponsavel ? ['Nutricionista responsável', nomeResponsavel] : null,
  ].filter(Boolean), salvarCampo);
  preencherDlRico(app.querySelector('[data-clinicas]'), [
    ['Objetivo', p.objetivo, { editar: 'objetivo' }],
    ['Patologias', p.patologias],
    ['Alergias / intolerâncias', p.alergias],
    ['Medicamentos', p.medicamentos],
    ['Observações', p.observacoes],
  ], salvarCampo);
  app.querySelector('[data-datas]').textContent =
    `Cadastrado em ${dataBR(p.criado_em)} · Atualizado em ${dataBR(p.atualizado_em)}`;

  app.querySelector('[data-editar]').href = `#/paciente/${id}/editar`;
}

function preencherDlRico(dl, itens, salvarCampo) {
  dl.replaceChildren();
  for (const [rotulo, valor, op = {}] of itens) {
    const dt = h('dt', { texto: rotulo });
    let dd;
    if (op.editar) {
      dd = campoEditavel({ valor, rotulo, salvar: salvarCampo(op.editar), mascara: op.mascara, tipo: op.tipo, extra: op.extra || [] });
    } else {
      dd = h('dd', {}, h('span.valor-campo', { texto: valor || '—' }), ...(op.extra || []).map((f) => f(valor)).filter(Boolean));
    }
    dl.append(dt, dd);
  }
}

// ---------- Formulário ----------

async function telaForm(id) {
  const vez = vezDaTela;
  const p = id ? await api('GET', `/api/pacientes/${id}`) : null;
  if (telaMudou(vez)) return; // a pessoa já foi para outra tela
  app.replaceChildren(clonar('tpl-form'));
  aplicarConfig();

  const destinoVoltar = id ? `#/paciente/${id}` : '#/pacientes';
  app.querySelector('[data-titulo]').textContent = id ? `Editar: ${p.nome}` : 'Novo paciente';
  app.querySelector('[data-voltar]').href = destinoVoltar;
  app.querySelector('[data-cancelar]').href = destinoVoltar;

  const form = app.querySelector('form');
  const el = form.elements;

  if (p) {
    for (const campo of el) {
      if (!campo.name) continue;
      if (campo.type === 'checkbox') campo.checked = !!p[campo.name];
      else campo.value = p[campo.name] ?? '';
    }
    el.cpf.value = mascaraCpf(p.cpf || '');
  }

  el.cpf.addEventListener('input', () => (el.cpf.value = mascaraCpf(el.cpf.value)));
  el.telefone.addEventListener('input', () => (el.telefone.value = mascaraTelefone(el.telefone.value)));

  // modo clínica: a responsável e a secretária escolhem a nutricionista do paciente; a nutricionista comum não vê o campo
  const campoNutri = app.querySelector('[data-nutri-responsavel]');
  if (SESSAO.conta.modo_clinica && (SESSAO.permissoes.admin || SESSAO.usuario.papel === 'secretaria')) {
    try {
      const nutris = await api('GET', '/api/nutricionistas');
      if (telaMudou(vez)) return;
      const sel = campoNutri.querySelector('select');
      sel.replaceChildren(h('option', { value: '', texto: 'Escolha a nutricionista…' }),
        ...nutris.map((n) => h('option', { value: n.id, texto: n.papel === 'dono' ? `${n.nome} (responsável)` : n.nome })));
      if (p?.nutricionista_id) sel.value = String(p.nutricionista_id);
      campoNutri.hidden = false;
    } catch { campoNutri.remove(); }
  } else {
    campoNutri.remove(); // nutricionista comum ou modo desligado: o servidor define o responsável
  }

  const caixaErro = app.querySelector('[data-erro]');
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    caixaErro.hidden = true;

    const dados = {};
    for (const campo of el) {
      if (!campo.name) continue;
      dados[campo.name] = campo.type === 'checkbox' ? campo.checked : campo.value;
    }

    try {
      const salvo = id
        ? await api('PUT', `/api/pacientes/${id}`, dados)
        : await api('POST', '/api/pacientes', dados);
      aviso('Paciente salvo.');
      irPara(`#/paciente/${salvo.id}`);
    } catch (e) {
      caixaErro.textContent = e.message;
      caixaErro.hidden = false;
    }
  });

  el.nome.focus();
}

// ---------- Roteador ----------

function marcarMenu(hash) {
  const fixos = { '#/': 'inicio', '#/novo': 'novo', '#/backup': 'configuracoes', '#/consultorio': 'configuracoes', '#/minha-pagina': 'configuracoes', '#/planos': 'planos', '#/modelos': 'modelos', '#/agenda': 'agenda', '#/financeiro': 'financeiro', '#/orientacoes': 'modelos', '#/receitas': 'modelos', '#/modelo-anamnese': 'modelos', '#/configuracoes': 'configuracoes', '#/whatsapp': 'whatsapp', '#/conversas': 'whatsapp', '#/funil': 'whatsapp', '#/equipe': 'equipe', '#/conta': 'conta', '#/pedagio': 'pedagio' };
  const atual = fixos[hash] || (hash.startsWith('#/modelo/') || hash.startsWith('#/receita/') ? 'modelos' : hash.startsWith('#/recibo/') ? 'financeiro' : 'pacientes');
  for (const a of document.querySelectorAll('[data-menu]')) a.classList.toggle('ativo', a.dataset.menu === atual);
  desenharSubnav(hash);
}

// Seções agrupadas sob um item do menu: barra de abas acima da tela (fica fora do #app, então
// sobrevive quando a tela se redesenha sozinha)
// (Configurações não tem mais sublinks: virou uma página só, com seções recolhíveis — ver telaConfiguracoes)
const GRUPOS_SUBNAV = [
  [['#/modelos', 'Planos alimentares', 'modelos'], ['#/orientacoes', 'Orientações', 'livro'], ['#/receitas', 'Receitas', 'receita'], ['#/modelo-anamnese', 'Anamnese', 'anamnese']],
];
function desenharSubnav(hash) {
  const nav = document.getElementById('subnav');
  if (!nav) return;
  const grupo = GRUPOS_SUBNAV.find((g) => g.some(([href]) => href === hash));
  const itens = grupo ? grupo.filter(([href]) => rotaPermitida(href)) : [];
  nav.hidden = itens.length < 2;
  if (nav.hidden) return nav.replaceChildren();
  nav.replaceChildren(...itens.map(([href, rotulo, ic]) => h(`a.subnav-item${href === hash ? '.ativo' : ''}`, {
    href, 'aria-current': href === hash ? 'page' : null,
  }, icone(ic, 16), rotulo)));
}

// "#/paciente/7" ou "#/paciente/7/exames" → { id, aba }; outras rotas → null
const RE_ABA_FICHA = /^#\/paciente\/(\d+)(?:\/(exames|antropometria|anamnese|energia|plano|evolucao|documentos))?$/;
function rotaDeAba(hash) {
  const m = (hash || '').match(RE_ABA_FICHA);
  return m ? { id: m[1], aba: m[2] || 'cadastro' } : null;
}

async function rotear() {
  const h = rotaAtual() || '#/';
  document.getElementById('gaveta').hidden = true;
  marcarMenu(h);
  let m;

  // troca de aba no mesmo paciente: só o painel muda, sem recarregar a ficha nem voltar ao topo
  // partes desligadas em Configurações não abrem
  const bloqueio = motivoBloqueio(h);
  if (bloqueio) {
    aviso(bloqueio);
    irPara(rotaDeAba(h) ? `#/paciente/${rotaDeAba(h).id}` : '#/');
    return;
  }
  const destino = rotaDeAba(h);
  if (destino && fichaAtual?.id === destino.id && app.contains(fichaAtual.nav)) {
    try { return await fichaAtual.abrirAba(destino.aba); } catch (e) { return aviso(e.message); }
  }
  fichaAtual = null;
  const vez = ++vezDaTela;
  window.scrollTo(0, 0);
  try {
    if (h === '#/') return await telaInicio();
    if (h === '#/pacientes') return await telaLista();
    // Configurações, Dados do consultório, Página do consultório e Exportar dados: a mesma página, com a seção certa aberta
    if (ehRotaConfig(h)) return await telaConfiguracoes();
    if (h === '#/conta') return await telaMinhaConta();
    if (h === '#/equipe') return await telaEquipe();
    if (h === '#/planos') return await telaPlanosConta();
    if (h === '#/whatsapp') return await telaWhatsApp();
    if (h === '#/conversas') return await telaConversas();
    if (h === '#/funil') return await telaFunil();
    if (h === '#/pedagio') return await telaPedagio();
    if (h === '#/modelos') return await telaModelos();
    if (h === '#/agenda') return await telaAgenda();
    if (h === '#/financeiro') return await telaFinanceiro();
    if (h === '#/orientacoes') return await telaOrientacoes();
    if (h === '#/receitas') return await telaReceitas();
    if (h === '#/modelo-anamnese') return await telaModeloAnamnese();
    if ((m = h.match(/^#\/receita\/(\d+)$/))) return await telaReceita(m[1]);
    if ((m = h.match(/^#\/paciente\/(\d+)\/consulta\/(novo|\d+)$/))) return await telaConsulta(m[1], m[2] === 'novo' ? null : m[2]);
    if ((m = h.match(/^#\/paciente\/(\d+)\/consulta\/(\d+)\/pdf$/))) return await telaConsultaPdf(m[1], m[2]);
    if ((m = h.match(/^#\/modelo\/(\d+)$/))) return await telaModelo(m[1]);
    if (h === '#/novo') return await telaForm(null);
    if ((m = h.match(/^#\/paciente\/(\d+)\/editar$/))) return await telaForm(m[1]);
    if ((m = h.match(/^#\/paciente\/(\d+)$/))) return await telaFicha(m[1]);
    if ((m = h.match(/^#\/paciente\/(\d+)\/(exames|antropometria|anamnese|energia|plano|evolucao|documentos)$/))) return await telaFicha(m[1], m[2]);
    if ((m = h.match(/^#\/paciente\/(\d+)\/plano\/(\d+)\/compras$/))) return await telaListaCompras(m[1], m[2]);
    if ((m = h.match(/^#\/paciente\/(\d+)\/prescricao\/(novo|\d+)$/))) return await telaPrescricao(m[1], m[2] === 'novo' ? null : m[2]);
    if ((m = h.match(/^#\/paciente\/(\d+)\/prescricao\/(\d+)\/pdf$/))) return await telaPrescricaoPdf(m[1], m[2]);
    if ((m = h.match(/^#\/paciente\/(\d+)\/pedido\/(novo|\d+)$/))) return await telaPedidoExames(m[1], m[2] === 'novo' ? null : m[2]);
    if ((m = h.match(/^#\/paciente\/(\d+)\/pedido\/(\d+)\/pdf$/))) return await telaPedidoPdf(m[1], m[2]);
    if ((m = h.match(/^#\/recibo\/(\d+)$/))) return await telaRecibo(m[1]);
    if ((m = h.match(/^#\/paciente\/(\d+)\/plano\/(novo|\d+)$/))) return await telaPlano(m[1], m[2] === 'novo' ? null : m[2]);
    if ((m = h.match(/^#\/paciente\/(\d+)\/plano\/(\d+)\/pdf$/))) return await telaPlanoPdf(m[1], m[2]);
    if ((m = h.match(/^#\/paciente\/(\d+)\/relatorio$/))) return await telaRelatorioPdf(m[1]);
    if ((m = h.match(/^#\/paciente\/(\d+)\/exames\/novo$/))) return await telaFormExame(m[1], null);
    if ((m = h.match(/^#\/paciente\/(\d+)\/exames\/(\d+)\/editar$/))) return await telaFormExame(m[1], m[2]);
    return telaNaoEncontrada(h); // rota que não existe: explica em vez de voltar ao Início sem avisar
  } catch (e) {
    if (telaMudou(vez)) return; // erro de uma tela que já foi trocada
    if (e.status === 404) return telaNaoEncontrada(h, e.message); // paciente/registro que não existe mais
    aviso(e.message);
    if (h !== '#/') irPara('#/');
  }
}

// Barra superior: a busca abre a paleta de comandos (shell.js); aqui só a data
function iniciarBuscaGlobal() {
  document.getElementById('data-topo').textContent = new Date()
    .toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    .replace(/^./, (c) => c.toUpperCase());
}

window.addEventListener('hashchange', rotear);
document.addEventListener('DOMContentLoaded', async () => {
  if (!(await carregarSessao())) return; // sem login: vai para /entrar.html
  iniciarBuscaGlobal();
  iniciarMenuUsuario();
  const [, boasVindas] = await Promise.all([carregarConfig(), boasVindasPendente()]);
  if (SESSAO.usuario.trocar_senha) irPara('#/conta');
  // conta nova: "Deixe-nos te conhecer melhor" antes da primeira tela (o tour do Início vem depois)
  else if (boasVindas) { tirarCarregamentoInicial(); await abrirBoasVindas().catch((e) => aviso(e.message)); }
  try { await rotear(); } finally { tirarCarregamentoInicial(); }
});
// segurança: se algo travar antes da primeira tela, o carregamento não fica para sempre na frente
setTimeout(() => tirarCarregamentoInicial(), 20000);

// "Estamos preparando seu espacinho....": sai com uma transição (ou na hora, se a carga foi rápida e ele nem apareceu)
function tirarCarregamentoInicial() {
  const el = document.getElementById('carregando-inicial');
  if (!el) return;
  if (Number(getComputedStyle(el).opacity) < 0.05) { el.remove(); return; }
  el.classList.add('saindo');
  setTimeout(() => el.remove(), 350);
}
