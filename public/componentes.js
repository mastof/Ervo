// Componentes de interface reutilizáveis (segunda leva do redesign Ervo).
// Padrões inspirados em lucian-uxui-prompt (MIT, Seokwoooo) — o número do elemento de referência vai entre parênteses.

// ---------- Carregamento (083) e botão de salvar (009) aplicados a toda chamada à API ----------

let ultimoBotaoAcao = null;
let ultimoCliqueEm = 0;
document.addEventListener('click', (e) => {
  const b = e.target.closest('.btn.primario, button[type="submit"]');
  if (b) { ultimoBotaoAcao = b; ultimoCliqueEm = Date.now(); }
}, true);
document.addEventListener('submit', (e) => {
  const b = e.submitter || e.target.querySelector('button[type="submit"]');
  if (b) { ultimoBotaoAcao = b; ultimoCliqueEm = Date.now(); }
}, true);

let chamadasPendentes = 0;
let timerBarra;
function barraCarregando(mais) {
  chamadasPendentes = Math.max(0, chamadasPendentes + mais);
  const barra = document.getElementById('barra-carregando');
  clearTimeout(timerBarra);
  if (chamadasPendentes) timerBarra = setTimeout(() => (barra.hidden = false), 250); // só aparece se demorar
  else barra.hidden = true;
}

// Botão de salvar: o rótulo rola de "Salvar…" para "Salvando…" e depois "Salvo ✓"
function estadoBotao(btn, estado) {
  if (!btn.dataset.rotulo) btn.dataset.rotulo = btn.textContent.trim();
  const texto = { salvando: 'Salvando…', salvo: 'Salvo ✓', normal: btn.dataset.rotulo }[estado];
  btn.classList.toggle('salvando', estado === 'salvando');
  btn.classList.toggle('salvo', estado === 'salvo');
  btn.setAttribute('aria-busy', String(estado === 'salvando'));
  if (estado !== 'normal') btn.style.minWidth = `${btn.offsetWidth}px`; // largura estável durante a troca
  const novo = h('span.rotulo-rolante', { texto });
  btn.replaceChildren(novo);
  if (estado === 'normal') setTimeout(() => (btn.style.minWidth = ''), 300);
}

const apiOriginal = api;
// eslint-disable-next-line no-global-assign
api = async function apiComFeedback(metodo, url, corpo) {
  const grava = metodo !== 'GET';
  const btn = grava && ultimoBotaoAcao?.isConnected && Date.now() - ultimoCliqueEm < 1500 ? ultimoBotaoAcao : null;
  if (btn) { ultimoBotaoAcao = null; estadoBotao(btn, 'salvando'); }
  barraCarregando(+1);
  try {
    const r = await apiOriginal(metodo, url, corpo);
    if (btn?.isConnected) {
      estadoBotao(btn, 'salvo');
      setTimeout(() => btn.isConnected && estadoBotao(btn, 'normal'), 1400);
    }
    return r;
  } catch (e) {
    if (btn?.isConnected) estadoBotao(btn, 'normal');
    throw e;
  } finally {
    barraCarregando(-1);
  }
};

// ---------- Menu "⋯ Mais ações" (037 dropdown-menu-stagger) ----------

// itens: [{ rotulo, ic, href?, acao?, perigo? }]
function menuAcoes(itens, { rotulo = 'Mais ações', classe = '' } = {}) {
  // atalhos de WhatsApp somem quando desligados em Configurações
  if (typeof ativo === 'function' && !ativo('whatsapp')) itens = itens.filter((it) => it?.ic !== 'whatsapp');
  const btn = h(`button.icone-btn.btn-mais${classe ? '.' + classe : ''}`, {
    type: 'button', 'aria-label': rotulo, 'aria-haspopup': 'menu', 'aria-expanded': 'false', title: rotulo,
  }, icone('maisAcoes', 18));
  const lista = h('div.menu-acoes', { role: 'menu', hidden: true }, itens.filter(Boolean).map((it, i) => {
    const conteudo = [icone(it.ic || 'chevronDir', 17), h('span', { texto: it.rotulo })];
    const el = it.href
      ? h('a', { role: 'menuitem', href: it.href, tabindex: '-1', style: `--i:${i}`, class: it.perigo ? 'perigo' : '' }, conteudo)
      : h('button', { type: 'button', role: 'menuitem', tabindex: '-1', style: `--i:${i}`, class: it.perigo ? 'perigo' : '' }, conteudo);
    el.addEventListener('click', (e) => { e.stopPropagation(); fechar(); it.acao?.(); });
    return el;
  }));
  const wrap = h('div.menu-acoes-wrap', {}, btn, lista);
  const opcoes = () => [...lista.querySelectorAll('[role="menuitem"]')];

  // o menu é posicionado em relação à tela (fixed), colado ao botão: assim nenhuma caixa com rolagem
  // (ex.: a tabela de pacientes) corta o menu ou cria barra de rolagem
  function posicionar() {
    const b = btn.getBoundingClientRect();
    const w = lista.offsetWidth, hgt = lista.offsetHeight;
    const cabeEmbaixo = b.bottom + 6 + hgt <= innerHeight - 8;
    lista.classList.toggle('para-cima', !cabeEmbaixo && b.top - 6 - hgt >= 8);
    const top = lista.classList.contains('para-cima') ? b.top - 6 - hgt : Math.min(b.bottom + 6, innerHeight - 8 - hgt);
    const left = Math.min(Math.max(8, b.right - w), innerWidth - 8 - w);
    const alvoTop = Math.max(8, top);
    lista.style.top = `${alvoTop}px`;
    lista.style.left = `${left}px`;
    // se algum elemento acima tiver transform, o fixed fica relativo a ele: corrige pela diferença medida
    const real = lista.getBoundingClientRect();
    if (Math.abs(real.left - left) > 1 || Math.abs(real.top - alvoTop) > 1) {
      lista.style.left = `${left * 2 - real.left}px`;
      lista.style.top = `${alvoTop * 2 - real.top}px`;
    }
  }
  const aoRolar = (e) => { if (!lista.contains(e.target)) fechar(); };
  function abrir() {
    lista.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    posicionar();
    opcoes()[0]?.focus();
    setTimeout(() => document.addEventListener('click', fora), 0);
    window.addEventListener('scroll', aoRolar, true);
    window.addEventListener('resize', fechar);
  }
  function fechar(devolver = false) {
    if (lista.hidden) return;
    lista.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    document.removeEventListener('click', fora);
    window.removeEventListener('scroll', aoRolar, true);
    window.removeEventListener('resize', fechar);
    if (devolver === true) btn.focus();
  }
  const fora = (e) => { if (!wrap.contains(e.target)) fechar(); };
  btn.addEventListener('click', (e) => { e.stopPropagation(); lista.hidden ? abrir() : fechar(); });
  lista.addEventListener('keydown', (e) => {
    const ops = opcoes();
    const i = ops.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); ops[(i + 1) % ops.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); ops[(i - 1 + ops.length) % ops.length].focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fechar(true); }
    else if (e.key === 'Tab') fechar();
  });
  wrap.addEventListener('click', (e) => e.stopPropagation()); // não aciona o clique da linha da tabela
  return wrap;
}

// ---------- Busca de alimento na TACO (034 autocomplete-combobox) ----------

// nome do alimento na lista de busca: o popular e, entre parênteses, o oficial da TACO quando é diferente
const nomeComTaco = (a) => [a.nome, a.taco ? h('em.nome-taco', { texto: ` (${a.taco})` }) : null];

// aoEscolher(alimento) recebe o item da TACO; precisa de carregarTaco() já feito
function buscaTaco(aoEscolher, { placeholder = 'Buscar alimento na TACO (ex.: arroz, banana, frango)…' } = {}) {
  const id = `lista-taco-${Math.random().toString(36).slice(2, 8)}`;
  const campo = h('input', { type: 'search', placeholder, autocomplete: 'off', role: 'combobox', 'aria-expanded': 'false', 'aria-controls': id, 'aria-autocomplete': 'list' });
  const lista = h('div.resultados-busca', { id, role: 'listbox', hidden: true });
  let resultados = [], sel = 0;
  const desenhar = () => {
    lista.replaceChildren(...resultados.map((a, i) => h(`button.resultado${i === sel ? '.sel' : ''}`, {
      type: 'button', role: 'option', 'aria-selected': String(i === sel), onmousedown: (e) => { e.preventDefault(); escolher(a); },
    }, h('span', {}, nomeComTaco(a)), h('small', { texto: a.kcal != null ? `${fmtNum(a.kcal, 0)} kcal/100 g` : 'sem dados' }))));
    lista.hidden = !resultados.length;
    campo.setAttribute('aria-expanded', String(!lista.hidden));
  };
  const escolher = (a) => { campo.value = ''; resultados = []; desenhar(); aoEscolher(a); campo.focus(); };
  campo.addEventListener('input', () => { resultados = TACO ? TACO.buscar(campo.value, 8) : []; sel = 0; desenhar(); });
  campo.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(sel + 1, resultados.length - 1); desenhar(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(sel - 1, 0); desenhar(); }
    else if (e.key === 'Enter' && resultados[sel]) { e.preventDefault(); escolher(resultados[sel]); }
    else if (e.key === 'Escape') { resultados = []; desenhar(); }
  });
  campo.addEventListener('blur', () => setTimeout(() => { resultados = []; desenhar(); }, 150));
  return h('div.busca-alimento.busca-taco', {}, campo, lista);
}

// ---------- Dica com "i" (aparece ao passar o mouse ou ao focar pelo teclado; o leitor de tela lê o texto) ----------

function dicaInfo(texto) {
  return h('span.dica-info', { tabindex: '0', role: 'note', 'aria-label': texto, 'data-texto': texto }, 'i');
}

// ---------- Copiar (008 copy-to-check) ----------

function botaoCopiar(texto, rotulo) {
  const btn = h('button.icone-btn.btn-copiar', { type: 'button', 'aria-label': `Copiar ${rotulo}`, title: `Copiar ${rotulo}` }, icone('copiar', 15));
  btn.addEventListener('click', async (e) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(texto);
    } catch {
      const t = h('textarea', {}, texto); document.body.append(t); t.select(); document.execCommand('copy'); t.remove();
    }
    btn.replaceChildren(icone('check', 15));
    btn.classList.add('copiado');
    btn.setAttribute('aria-label', `${rotulo} copiado`);
    aviso(`${rotulo} copiado.`);
    setTimeout(() => { btn.replaceChildren(icone('copiar', 15)); btn.classList.remove('copiado'); btn.setAttribute('aria-label', `Copiar ${rotulo}`); }, 1500);
  });
  return btn;
}

// ---------- Edição direta (033 inline-edit-field) ----------

// salvar(novoValor) → Promise; mascara(v) opcional; retorna o <dd> pronto
function campoEditavel({ valor, rotulo, salvar, mascara, tipo = 'text', extra = [] }) {
  const dd = h('dd.editavel');
  const mostrar = (v) => {
    const btn = h('button.icone-btn.btn-editar-campo', { type: 'button', 'aria-label': `Editar ${rotulo}`, title: `Editar ${rotulo}` }, icone('editar', 15));
    btn.addEventListener('click', editar);
    dd.replaceChildren(h('span.valor-campo', { texto: v || '—' }), ...extra.map((f) => f(v)).filter(Boolean), btn);
  };
  function editar() {
    const campo = h('input.campo-inline', { type: tipo, value: valor || '', 'aria-label': rotulo });
    if (mascara) campo.addEventListener('input', () => (campo.value = mascara(campo.value)));
    const erro = h('small.erro-inline', { role: 'alert' });
    let ocupado = false;
    const confirmar = async () => {
      if (ocupado) return;
      const novo = campo.value.trim();
      if (novo === (valor || '')) return mostrar(valor);
      ocupado = true;
      try {
        await salvar(novo);
        valor = novo;
        mostrar(novo);
        aviso(`${rotulo} atualizado.`);
      } catch (e) {
        erro.textContent = e.message;
        ocupado = false;
        campo.focus();
      }
    };
    campo.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); confirmar(); }
      if (e.key === 'Escape') { e.preventDefault(); mostrar(valor); dd.querySelector('.btn-editar-campo')?.focus(); }
    });
    campo.addEventListener('blur', () => setTimeout(() => { if (dd.contains(campo) && !ocupado) confirmar(); }, 120));
    dd.replaceChildren(campo, erro, h('small.dica-inline', { texto: 'Enter salva · Esc cancela' }));
    campo.focus();
    campo.select();
  }
  mostrar(valor);
  return dd;
}

// ---------- Anéis de metas (099 activity-rings) ----------

// aneis: [{ rotulo, pct (0–1), cor }]
function aneisMetas(aneis, tamanho = 112) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 120 120');
  svg.setAttribute('width', tamanho);
  svg.setAttribute('height', tamanho);
  svg.setAttribute('class', 'aneis');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', aneis.map((a) => `${a.rotulo}: ${Math.round(a.pct * 100)}% do caminho`).join('; '));
  svg.innerHTML = aneis.map((a, i) => {
    const r = 52 - i * 15, c = 2 * Math.PI * r;
    return `<circle cx="60" cy="60" r="${r}" fill="none" stroke="${a.cor}" stroke-opacity=".16" stroke-width="11"/>
      <circle class="anel-progresso" cx="60" cy="60" r="${r}" fill="none" stroke="${a.cor}" stroke-width="11" stroke-linecap="round"
        stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - Math.min(Math.max(a.pct, 0), 1))}" style="--c:${c}" transform="rotate(-90 60 60)"/>`;
  }).join('');
  return svg;
}
const CORES_ANEIS = { peso: '#2f8f5b', gordura: '#c98500', cintura: '#1f7a8c' };
