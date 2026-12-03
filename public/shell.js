// Casca do Ervo: menu lateral, barra superior, paleta de comandos (Ctrl+K), avisos, tema
// e as animações comuns (abas, caixas recolhíveis, gaveta e aviso).
// Padrões de interação inspirados em lucian-uxui-prompt (MIT, Seokwoooo).

const raizDoc = document.documentElement;
const reduzMovimento = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const EASE = 'cubic-bezier(.2,.8,.2,1)';
const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sem armazenamento */ } };

function preencherIcones(raiz = document) {
  for (const el of raiz.querySelectorAll('[data-ic]')) {
    if (!el.firstElementChild) el.append(icone(el.dataset.ic, 20));
  }
}

// ---------- Menu lateral (040 vertical-rail-expand) ----------

// alargar/recolher fica em menu-lateral.js; aqui só a folha do celular
function iniciarMenu() {
  // celular: o menu vira uma folha lateral
  const fundo = document.getElementById('fundo-menu');
  const btnCel = document.getElementById('btn-menu-celular');
  const abrirCel = (abrir) => {
    raizDoc.classList.toggle('menu-aberto', abrir);
    fundo.hidden = !abrir;
    btnCel.setAttribute('aria-expanded', String(abrir));
    if (abrir) document.querySelector('#lateral [data-menu]')?.focus();
  };
  btnCel.addEventListener('click', () => abrirCel(true));
  document.getElementById('btn-mais-celular').addEventListener('click', () => abrirCel(true));
  fundo.addEventListener('click', () => abrirCel(false));
  document.getElementById('lateral').addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && raizDoc.classList.contains('menu-aberto')) { abrirCel(false); btnCel.focus(); }
  });
  window.addEventListener('hashchange', () => abrirCel(false));
}

// ---------- Tema ----------

function iniciarTema() {
  const btn = document.getElementById('btn-tema');
  const atualizar = () => {
    const escuro = raizDoc.dataset.tema === 'escuro';
    btn.setAttribute('aria-label', escuro ? 'Ativar tema claro' : 'Ativar tema escuro');
    btn.dataset.dica = escuro ? 'Tema claro' : 'Tema escuro';
    btn.replaceChildren(icone(escuro ? 'sol' : 'lua'));
  };
  btn.addEventListener('click', () => {
    const escuro = raizDoc.dataset.tema !== 'escuro';
    if (escuro) raizDoc.dataset.tema = 'escuro'; else delete raizDoc.dataset.tema;
    guardar('nutriacao-tema', escuro ? 'escuro' : 'claro');
  });
  // o tema também muda por Configurações › Aparência: o botão acompanha
  new MutationObserver(atualizar).observe(raizDoc, { attributes: true, attributeFilter: ['data-tema'] });
  atualizar();
}

// ---------- Paleta de comandos (046 command-palette + 034 autocomplete) ----------

const ACOES_FIXAS = [
  { rotulo: 'Início', href: '#/', ic: 'inicio' },
  { rotulo: 'Pacientes', href: '#/pacientes', ic: 'pacientes' },
  { rotulo: 'Novo paciente', href: '#/novo', ic: 'novo' },
  { rotulo: 'Agenda', href: '#/agenda', ic: 'calendario' },
  { rotulo: 'Financeiro', href: '#/financeiro', ic: 'dinheiro' },
  { rotulo: 'Modelos de plano', href: '#/modelos', ic: 'modelos' },
  { rotulo: 'Orientações', href: '#/orientacoes', ic: 'livro' },
  { rotulo: 'Receitas', href: '#/receitas', ic: 'receita' },
  { rotulo: 'Configurações', href: '#/configuracoes', ic: 'engrenagem' },
  { rotulo: 'Conversas do WhatsApp', href: '#/conversas', ic: 'whatsapp' },
  { rotulo: 'Funil de atendimento', href: '#/funil', ic: 'lista' },
  { rotulo: 'Dados do consultório', href: '#/consultorio', ic: 'consultorio' },
  { rotulo: 'Exportar dados', href: '#/backup', ic: 'download' },
  { rotulo: 'Equipe e acessos', href: '#/equipe', ic: 'familia' },
  { rotulo: 'Minha conta (nome e senha)', href: '#/conta', ic: 'paciente' },
  { rotulo: 'Sair', acao: () => sair(), ic: 'chevronDir' },
  { rotulo: 'Alternar tema claro/escuro', acao: () => document.getElementById('btn-tema').click(), ic: 'lua' },
];

function acoesDoPaciente() {
  const m = rotaAtual().match(/^#\/paciente\/(\d+)/);
  if (!m) return [];
  const nome = document.querySelector('[data-nome]')?.textContent || 'paciente';
  const base = `#/paciente/${m[1]}`;
  return [
    { rotulo: `Anamnese de ${nome}`, href: `${base}/anamnese`, ic: 'anamnese' },
    { rotulo: `Antropometria de ${nome}`, href: `${base}/antropometria`, ic: 'regua' },
    { rotulo: `Exames de ${nome}`, href: `${base}/exames`, ic: 'frasco' },
    { rotulo: `Lançar exame para ${nome}`, href: `${base}/exames/novo`, ic: 'novoItem' },
    { rotulo: `Plano alimentar de ${nome}`, href: `${base}/plano`, ic: 'talheres' },
    { rotulo: `Relatório PDF de ${nome}`, href: `${base}/relatorio`, ic: 'pdf' },
  ];
}

function iniciarPaleta() {
  const paleta = document.getElementById('paleta');
  const campo = document.getElementById('paleta-campo');
  const lista = document.getElementById('paleta-lista');
  let itens = [];
  let sel = 0;
  let pedido = 0;
  let origem = null;

  const semAcento = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  function desenhar() {
    lista.replaceChildren(...itens.map((it, i) => {
      const li = h('li', {
        id: `paleta-op-${i}`, role: 'option', 'aria-selected': String(i === sel), class: i === sel ? 'sel' : '',
        onclick: () => escolher(i), onmousemove: () => { if (sel !== i) { sel = i; marcar(); } },
      },
      h('span.paleta-ic', {}, icone(it.ic, 18)),
      h('span.paleta-texto', {}, h('b', { texto: it.rotulo }), it.sub ? h('small', { texto: it.sub }) : null),
      it.grupo ? h('span.paleta-grupo', { texto: it.grupo }) : null);
      return li;
    }));
    if (!itens.length) lista.append(h('li.paleta-vazio', { texto: 'Nada encontrado. Tente o nome, o CPF ou o telefone.' }));
    marcar();
  }
  function marcar() {
    [...lista.children].forEach((li, i) => { li.classList.toggle('sel', i === sel); li.setAttribute('aria-selected', String(i === sel)); });
    campo.setAttribute('aria-activedescendant', itens.length ? `paleta-op-${sel}` : '');
    lista.children[sel]?.scrollIntoView({ block: 'nearest' });
  }

  async function buscar() {
    const q = campo.value.trim();
    const n = ++pedido;
    const acoes = [...acoesDoPaciente(), ...ACOES_FIXAS.filter((x) => !ROTA_WHATSAPP.test(x.href) || WHATSAPP_AUTOMATICO)]
      .filter((a) => !a.href || rotaPermitida(a.href))
      .filter((a) => !q || semAcento(a.rotulo).includes(semAcento(q)))
      .map((a) => ({ ...a, grupo: 'Ação' }));
    let pacientes = [];
    try {
      const params = new URLSearchParams({ ativo: '' });
      if (q) params.set('q', q);
      const r = await api('GET', '/api/pacientes?' + params);
      pacientes = r.slice(0, q ? 8 : 5).map((p) => ({
        rotulo: p.nome, ic: 'paciente', href: `#/paciente/${p.id}`, grupo: p.ativo ? 'Paciente' : 'Inativo',
        sub: [p.cpf && mascaraCpf(p.cpf), p.telefone, p.objetivo].filter(Boolean).join(' · '),
      }));
    } catch { /* sem resultados */ }
    if (n !== pedido) return;
    itens = q ? [...pacientes, ...acoes] : [...acoes.slice(0, 6), ...pacientes];
    sel = 0;
    desenhar();
  }

  function escolher(i) {
    const it = itens[i];
    if (!it) return;
    fechar(false);
    if (it.acao) it.acao(); else irPara(it.href);
  }

  function abrir() {
    if (!paleta.hidden) return;
    origem = document.activeElement;
    paleta.hidden = false;
    campo.value = '';
    campo.focus();
    buscar();
  }
  function fechar(devolverFoco = true) {
    paleta.hidden = true;
    if (devolverFoco) origem?.focus?.();
  }

  let timer;
  campo.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(buscar, 150); });
  campo.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(sel + 1, itens.length - 1); marcar(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(sel - 1, 0); marcar(); }
    else if (e.key === 'Enter') { e.preventDefault(); escolher(sel); }
    else if (e.key === 'Escape') { e.preventDefault(); fechar(); }
    else if (e.key === 'Tab') e.preventDefault(); // o foco fica no campo enquanto a paleta está aberta
  });
  paleta.querySelector('[data-fechar-paleta]').addEventListener('click', () => fechar());
  document.addEventListener('keydown', (e) => {
    if (!((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) return;
    e.preventDefault();
    // com a busca da barra (busca-topo.js), o Ctrl+K abre ela; a paleta fica só como reserva
    if (window.buscaTopo) { window.buscaTopo.aberta() ? window.buscaTopo.fechar() : window.buscaTopo.abrir(); return; }
    paleta.hidden ? abrir() : fechar();
  });
}

// ---------- Avisos (074 notification-bell) ----------

function iniciarAvisos() {
  const btn = document.getElementById('btn-avisos');
  const caixa = document.getElementById('avisos');
  const contador = document.getElementById('contador-avisos');

  let pedido = 0; // cada troca de tela recarrega: só a resposta mais nova desenha
  async function carregar() {
    const meu = ++pedido;
    let r;
    try { r = await api('GET', '/api/resumo'); } catch { return; }
    const hoje = new Date();
    const itens = [];
    const dataHoje = isoData(hoje); // data local (toISOString é UTC e vira o dia às 21h)
    try {
      const doDia = (await api('GET', `/api/agenda?de=${isoData(hoje)}&ate=${isoData(hoje)}`)).filter((c) => !['cancelada', 'realizada', 'faltou'].includes(c.status));
      if (doDia.length) itens.push({ id: `consultas-${dataHoje}-${doDia.length}`, ic: 'calendario', titulo: `${doDia.length} consulta(s) hoje`, sub: doDia.map((c) => `${c.hora} ${c.nome}`).join(' · '), href: '#/agenda', atencao: true });
    } catch { /* agenda indisponível */ }
    try {
      for (const x of await api('GET', '/api/whatsapp-avisos')) {
        itens.push({ id: `wa-remarcar-${x.id}`, ic: 'whatsapp', titulo: `${x.nome || 'Paciente'} pediu para remarcar`, sub: x.data ? `Consulta de ${dataBR(x.data)}, ${x.hora} · resposta no WhatsApp` : 'Resposta no WhatsApp', href: '#/whatsapp', atencao: true });
      }
    } catch { /* WhatsApp automático desligado */ }
    if (meu !== pedido) return;
    for (const p of r.aniversariantes) {
      const [, m, d] = p.data_nascimento.split('-').map(Number);
      if (d === hoje.getDate() && m === hoje.getMonth() + 1) {
        itens.push({ id: `aniv-${p.id}-${dataHoje}`, ic: 'bolo', titulo: `Aniversário de ${p.nome}`, sub: 'É hoje!', href: `#/paciente/${p.id}`, atencao: true });
      }
    }
    if (r.sem_avaliacao.length) {
      itens.push({ id: `sem-${r.sem_avaliacao.map((p) => p.id).join('.')}`, ic: 'relogio', titulo: `${r.sem_avaliacao.length} paciente(s) sem avaliação há mais de 60 dias`, sub: r.sem_avaliacao.slice(0, 3).map((p) => p.nome).join(', '), href: '#/', atencao: true });
    }

    // avisos lidos ficam guardados neste navegador
    let lidos = [];
    try { lidos = JSON.parse(localStorage.getItem(chaveDoUsuario('nutriacao-avisos-lidos')) || '[]'); } catch { /* sem armazenamento */ }
    for (const i of itens) i.novo = i.atencao && !lidos.includes(i.id);
    const n = itens.filter((i) => i.novo).length;
    contador.hidden = !n;
    contador.textContent = n;
    btn.setAttribute('aria-label', n ? `Avisos (${n} novo${n > 1 ? 's' : ''})` : 'Avisos');
    const marcarLidas = h('button.link-lidas', {
      type: 'button', texto: 'Marcar como lidas', hidden: !n,
      onclick: (e) => {
        e.stopPropagation();
        guardar(chaveDoUsuario('nutriacao-avisos-lidos'), JSON.stringify([...new Set([...lidos, ...itens.map((i) => i.id)])].slice(-50)));
        carregar();
      },
    });
    caixa.replaceChildren(
      h('div.avisos-topo', {}, h('p.avisos-titulo', { texto: 'Avisos' }), marcarLidas),
      h('ul.avisos-lista', {}, itens.map((i, k) => h('li', { style: `--i:${k}` },
        h('a', { href: i.href, class: `${i.atencao ? 'atencao' : ''} ${i.novo ? 'novo' : ''}`.trim() },
          h('span.aviso-ic', {}, icone(i.ic, 18)),
          h('span', {}, h('b', { texto: i.titulo }), i.sub ? h('small', { texto: i.sub }) : null))))));
  }

  const abrir = (sim) => {
    caixa.hidden = !sim;
    btn.setAttribute('aria-expanded', String(sim));
  };
  btn.addEventListener('click', (e) => { e.stopPropagation(); abrir(caixa.hidden); });
  caixa.addEventListener('click', (e) => { if (e.target.closest('a')) abrir(false); });
  document.addEventListener('click', (e) => { if (!caixa.hidden && !e.target.closest('.avisos-wrap')) abrir(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !caixa.hidden) { abrir(false); btn.focus(); } });
  window.addEventListener('hashchange', carregar);
  carregar();
}

// ---------- Abas da ficha: indicador deslizante (048 scroll-underline-tabs) ----------

let ultimaPosAba = null;
function posicionarIndicador(nav) {
  const ativa = nav.querySelector('a.ativa');
  if (!ativa) return;
  let ind = nav.querySelector('.aba-indicador');
  if (!ind) { ind = h('span.aba-indicador', { 'aria-hidden': 'true' }); nav.append(ind); }
  for (const a of nav.querySelectorAll('a')) {
    if (a.classList.contains('ativa')) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  const destino = { x: ativa.offsetLeft, w: ativa.offsetWidth };
  const de = ultimaPosAba && !reduzMovimento() ? ultimaPosAba : destino;  // sem posição anterior: aparece já no lugar
  ind.style.transition = 'none';
  ind.style.transform = `translateX(${de.x}px)`;
  ind.style.width = `${de.w}px`;
  ind.getBoundingClientRect();
  ind.style.transition = '';
  ind.style.transform = `translateX(${destino.x}px)`;
  ind.style.width = `${destino.w}px`;
  ultimaPosAba = destino;
  ativa.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

// ---------- Caixas recolhíveis: altura animada em todo <details> ----------

function animarDetails(d) {
  const resumo = d.querySelector(':scope > summary');
  if (d.dataset.animando) return;
  const inicio = d.offsetHeight;
  const abrir = !d.open;
  d.dataset.animando = '1';
  d.classList.toggle('abrindo', abrir);
  if (abrir) d.open = true;
  const fim = abrir ? d.scrollHeight + (d.offsetHeight - d.clientHeight) : resumo.offsetHeight + (d.offsetHeight - d.clientHeight);
  d.style.overflow = 'hidden';
  const anim = d.animate([{ height: `${inicio}px` }, { height: `${fim}px` }], { duration: abrir ? 260 : 190, easing: EASE });
  anim.onfinish = anim.oncancel = () => {
    if (!abrir) d.open = false;
    d.style.overflow = '';
    d.classList.remove('abrindo');
    delete d.dataset.animando;
  };
}
document.addEventListener('click', (e) => {
  const resumo = e.target.closest('details > summary');
  if (!resumo || reduzMovimento() || e.target.closest('a, button, input, select')) return;
  e.preventDefault();
  animarDetails(resumo.parentElement);
});

// ---------- Gaveta e aviso: saída animada sem mexer nos módulos ----------

function ocultarComAnimacao(el, classe, ms) {
  const desc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'hidden');
  let timer;
  Object.defineProperty(el, 'hidden', {
    configurable: true,
    get() { return desc.get.call(this); },
    set(v) {
      clearTimeout(timer);
      if (!v) { this.classList.remove(classe); desc.set.call(this, false); return; }
      if (desc.get.call(this) || reduzMovimento()) { desc.set.call(this, true); return; }
      this.classList.add(classe);
      timer = setTimeout(() => { desc.set.call(this, true); this.classList.remove(classe); }, ms);
    },
  });
}

// ---------- Troca de tela: conteúdo surge suavemente ----------

function iniciarTransicoes() {
  const main = document.getElementById('app');
  main.addEventListener('animationend', (e) => { if (e.target.parentElement === main) main.classList.remove('trocou'); });

  // A animação de entrada roda quando a tela NOVA chega, não no clique. Antes ela rodava no hashchange, sobre o
  // conteúdo antigo, enquanto a tela nova ainda carregava — e o conteúdo "piscava" duas vezes.
  // Só anima quando muda de endereço: a tela que se redesenha sozinha (ex.: depois de salvar) não pisca.
  // Troca de aba no mesmo paciente não troca os filhos de #app (só o painel), então não passa por aqui.
  let ultimaTela = null;
  new MutationObserver(() => {
    const agora = rotaAtual() || '#/';
    if (agora !== ultimaTela) {
      ultimaTela = agora;
      if (!reduzMovimento()) {
        main.classList.remove('trocou');
        main.getBoundingClientRect();
        main.classList.add('trocou');
      }
    }
    // abas: posiciona o indicador sempre que a ficha é desenhada
    const nav = main.querySelector('.abas');
    if (nav && !nav.querySelector('.aba-indicador')) posicionarIndicador(nav);
  }).observe(main, { childList: true, subtree: false });
  window.addEventListener('resize', () => { const nav = main.querySelector('.abas'); if (nav) { ultimaPosAba = null; posicionarIndicador(nav); } });
}

document.addEventListener('DOMContentLoaded', () => {
  preencherIcones();
  iniciarMenu();
  iniciarTema();
  iniciarPaleta();
  iniciarAvisos();
  iniciarTransicoes();
  ocultarComAnimacao(document.getElementById('gaveta'), 'saindo', 200);
  ocultarComAnimacao(document.getElementById('toast'), 'saindo', 180);
});
