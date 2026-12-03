/* Lucian UX/UI Prompt #040 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#040 */
// Menu lateral: alarga/recolhe (lembrado neste navegador), o destaque desliza até a tela atual,
// setas ↑/↓ andam pelos itens, a Agenda mostra quantas consultas faltam hoje e o rodapé mostra quem está logado.
(function () {
  const root = document.querySelector('.u040');
  if (!root) return;
  const html = document.documentElement;
  const tog = root.querySelector('.u040-tog');
  const nav = root.querySelector('.u040-nav');
  const hl = root.querySelector('.u040-hl');
  const itens = () => [...root.querySelectorAll('.u040-it')].filter((a) => !a.hidden);

  // ---------- alargar / recolher ----------
  const aplicarLargura = () => {
    const w = !html.classList.contains('menu-recolhido');
    root.classList.toggle('is-wide', w);
    tog.setAttribute('aria-expanded', String(w));
    tog.setAttribute('aria-label', w ? 'Recolher menu' : 'Expandir menu');
    // recolhido: o nome aparece ao passar o mouse
    for (const a of root.querySelectorAll('.u040-it')) { if (w) a.removeAttribute('title'); else a.title = a.dataset.dica; }
  };
  tog.addEventListener('click', () => {
    html.classList.toggle('menu-recolhido');
    try { localStorage.setItem('nutriacao-menu', html.classList.contains('menu-recolhido') ? 'recolhido' : 'aberto'); } catch { /* sem armazenamento */ }
    aplicarLargura();
  });
  aplicarLargura();

  // ---------- destaque da tela atual ----------
  // o app marca o item da tela com .ativo (marcarMenu); aqui vira aria-current e o destaque desliza até ele
  const posicionar = () => {
    let atual = null;
    for (const a of root.querySelectorAll('.u040-it')) {
      const sim = a.classList.contains('ativo') && !a.hidden;
      if (sim) { a.setAttribute('aria-current', 'page'); atual = a; } else a.removeAttribute('aria-current');
    }
    hl.classList.toggle('sem', !atual);
    if (atual) hl.style.setProperty('--y', `${atual.parentNode.offsetTop}px`);
  };
  new MutationObserver(posicionar).observe(nav, { subtree: true, attributes: true, attributeFilter: ['class', 'hidden'] });
  posicionar();

  // ---------- teclado: ↑/↓ entre os itens visíveis ----------
  nav.addEventListener('keydown', (e) => {
    const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!d) return;
    const lista = itens();
    const i = lista.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    lista[(i + d + lista.length) % lista.length].focus();
  });

  // ---------- selo da Agenda: consultas que ainda faltam hoje ----------
  const selo = root.querySelector('[data-badge="agenda"]');
  const hojeIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  async function atualizarSelo() {
    if (!selo || selo.closest('a').hidden) return;
    try {
      const r = await fetch(`/api/agenda?de=${hojeIso()}&ate=${hojeIso()}`, { cache: 'no-store' });
      if (!r.ok) return;
      const n = (await r.json()).filter((c) => !['cancelada', 'realizada', 'faltou'].includes(c.status)).length;
      selo.textContent = String(n);
      selo.hidden = !n;
      selo.setAttribute('aria-label', `${n} ${n === 1 ? 'consulta' : 'consultas'} hoje`);
    } catch { /* sem conexão: fica sem selo */ }
  }

  // ---------- rodapé: usuário logado (chamado depois que a sessão carrega) ----------
  const PAPEIS = { dono: 'Responsável', nutricionista: 'Nutricionista', secretaria: 'Secretária' };
  window.menuLateralUsuario = (sessao) => {
    const u = sessao?.usuario;
    if (!u) return;
    const me = root.querySelector('.u040-me');
    const partes = u.nome.trim().split(/\s+/);
    me.querySelector('i').textContent = ((partes[0]?.[0] || '') + (partes.length > 1 ? partes[partes.length - 1][0] : '')).toUpperCase();
    me.querySelector('.u040-me-nome').textContent = u.nome;
    me.querySelector('.u040-me-papel').textContent = PAPEIS[u.papel] || '';
    me.setAttribute('aria-label', `Minha conta — ${u.nome}`);
    atualizarSelo();
  };
  window.addEventListener('hashchange', () => { if (rotaAtual().startsWith('#/agenda') || rotaAtual() === '#/') atualizarSelo(); });
}());
