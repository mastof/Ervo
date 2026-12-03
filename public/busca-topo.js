/* Lucian UX/UI Prompt #027 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#027 */
// Busca da barra superior (substitui o botão que abria a paleta). A lupa (ou Ctrl+K) estica o campo pela barra;
// embaixo aparecem as buscas recentes e os resultados: pacientes (por nome, CPF ou telefone) e ações do sistema,
// com as letras encontradas destacadas. ↑/↓ escolhem, Enter abre, Esc fecha.
// As ações vêm de shell.js (ACOES_FIXAS, acoesDoPaciente) e os pacientes de /api/pacientes.
(function () {
  const root = document.getElementById('busca-topo');
  if (!root) return;
  const go = root.querySelector('.u027-go');
  const input = root.querySelector('.u027-in');
  const x = root.querySelector('.u027-x');
  const list = root.querySelector('.u027-list');
  const recentes = root.querySelector('.u027-recent');
  const secRecentes = root.querySelector('[data-sec="recentes"]');
  const secLista = root.querySelector('[data-sec="lista"]');
  const CHAVE = 'nutriacao-buscas';
  let shown = [], act = -1, pedido = 0, timer = 0;

  const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // destaca o trecho encontrado sem ligar para acentos ("joao" acha "João")
  function destacar(texto, q) {
    if (!q) return esc(texto);
    const norm = [...texto].map((c) => semAcento(c));
    const alvo = semAcento(q);
    const junto = norm.join('');
    const pos = junto.indexOf(alvo);
    if (pos < 0) return esc(texto);
    let acc = 0, ini = -1, fim = -1;
    norm.forEach((c, i) => { if (ini < 0 && acc + c.length > pos) ini = i; acc += c.length; if (fim < 0 && acc >= pos + alvo.length) fim = i + 1; });
    const chars = [...texto];
    return esc(chars.slice(0, ini).join('')) + '<mark>' + esc(chars.slice(ini, fim).join('')) + '</mark>' + esc(chars.slice(fim).join(''));
  }

  const lerRecentes = () => { try { return JSON.parse(localStorage.getItem(chaveDoUsuario(CHAVE)) || '[]'); } catch { return []; } };
  function guardarRecente(it) {
    if (!it.href) return;
    const lista = [{ rotulo: it.rotulo, href: it.href }, ...lerRecentes().filter((r) => r.href !== it.href)].slice(0, 5);
    try { localStorage.setItem(chaveDoUsuario(CHAVE), JSON.stringify(lista)); } catch { /* sem armazenamento */ }
  }
  function desenharRecentes() {
    const lista = lerRecentes().filter((r) => typeof rotaPermitida !== 'function' || rotaPermitida(r.href));
    secRecentes.hidden = recentes.hidden = !lista.length;
    recentes.replaceChildren(...lista.map((r) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = r.rotulo;
      b.addEventListener('click', () => { fechar(false); irPara(r.href); });
      return b;
    }));
  }

  async function render() {
    const q = input.value.trim();
    const n = ++pedido;
    const acoes = [...acoesDoPaciente(), ...ACOES_FIXAS]
      .filter((a) => !a.href || rotaPermitida(a.href))
      .filter((a) => !q || semAcento(a.rotulo).includes(semAcento(q)))
      .map((a) => ({ ...a, grupo: 'Ação' }));
    let pacientes = [];
    try {
      // só os que aparecem aqui (o servidor não precisa montar a lista inteira a cada letra)
      const params = new URLSearchParams({ ativo: '', limite: q ? '8' : '5' });
      if (q) params.set('q', q);
      const r = await fetch(`/api/pacientes?${params}`, { cache: 'no-store' });
      if (r.ok) {
        pacientes = (await r.json()).slice(0, q ? 8 : 5).map((p) => ({
          rotulo: p.nome, ic: 'paciente', href: `#/paciente/${p.id}`, grupo: p.ativo ? 'Paciente' : 'Inativo',
          sub: [p.cpf && mascaraCpf(p.cpf), p.telefone, p.objetivo].filter(Boolean).join(' · '),
        }));
      }
    } catch { /* sem resultados */ }
    if (n !== pedido) return;
    shown = q ? [...pacientes, ...acoes] : [...acoes.slice(0, 6), ...pacientes];
    act = shown.length ? 0 : -1;
    secLista.textContent = q ? 'Resultados' : 'Sugestões';
    if (!shown.length) {
      list.innerHTML = `<li class="u027-empty">Nada encontrado para “${esc(q)}”. Tente o nome, o CPF ou o telefone.</li>`;
      input.removeAttribute('aria-activedescendant');
      return;
    }
    list.replaceChildren(...shown.map((d, i) => {
      const li = document.createElement('li');
      li.className = 'u027-opt';
      li.id = `u027-op-${i}`;
      li.setAttribute('role', 'option');
      li.style.transitionDelay = `${Math.min(i, 8) * 40}ms`;
      if (d.ic === 'paciente') li.style.setProperty('--c', 'var(--ux-accent-soft)');
      const ic = document.createElement('i');
      ic.setAttribute('aria-hidden', 'true');
      ic.append(icone(d.ic, 18));
      const sp = document.createElement('span');
      sp.innerHTML = `<b>${destacar(d.rotulo, q)}</b>${d.sub ? `<small>${destacar(d.sub, q)}</small>` : ''}`;
      const em = document.createElement('em');
      em.textContent = d.grupo;
      li.append(ic, sp, em);
      li.addEventListener('click', () => escolher(i));
      li.addEventListener('mousemove', () => { if (act !== i) { act = i; mark(); } });
      return li;
    }));
    mark();
  }
  function mark() {
    [...list.children].forEach((li, i) => li.setAttribute?.('aria-selected', String(i === act)));
    if (act >= 0) { input.setAttribute('aria-activedescendant', `u027-op-${act}`); list.children[act]?.scrollIntoView({ block: 'nearest' }); }
    else input.removeAttribute('aria-activedescendant');
  }
  function escolher(i) {
    const it = shown[i];
    if (!it) return;
    guardarRecente(it);
    fechar(false);
    if (it.acao) it.acao(); else irPara(it.href);
  }

  function abrir(focus = true) {
    if (root.classList.contains('is-open')) { input.focus(); return; }
    root.classList.add('is-open');
    go.setAttribute('aria-expanded', 'true');
    input.setAttribute('aria-expanded', 'true');
    input.tabIndex = 0; x.tabIndex = 0;
    input.value = '';
    desenharRecentes();
    render();
    if (focus) setTimeout(() => input.focus(), 120);
  }
  function fechar(devolverFoco = true) {
    if (!root.classList.contains('is-open')) return;
    root.classList.remove('is-open');
    go.setAttribute('aria-expanded', 'false');
    input.setAttribute('aria-expanded', 'false');
    input.tabIndex = -1; x.tabIndex = -1;
    input.value = '';
    if (devolverFoco) go.focus();
  }

  go.addEventListener('click', () => abrir());
  x.addEventListener('click', () => fechar());
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(render, 150); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); fechar(); }
    if (e.key === 'ArrowDown' && shown.length) { e.preventDefault(); act = (act + 1) % shown.length; mark(); }
    if (e.key === 'ArrowUp' && shown.length) { e.preventDefault(); act = (act - 1 + shown.length) % shown.length; mark(); }
    if (e.key === 'Enter' && act >= 0 && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); escolher(act); }
  });
  // clique fora ou troca de tela fecha
  document.addEventListener('pointerdown', (e) => { if (!root.contains(e.target)) fechar(false); });
  window.addEventListener('hashchange', () => fechar(false));
  root.addEventListener('focusout', (e) => { if (e.relatedTarget && !root.contains(e.relatedTarget)) fechar(false); });

  window.buscaTopo = { abrir, fechar, aberta: () => root.classList.contains('is-open') };
}());
