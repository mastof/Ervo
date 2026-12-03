/* Lucian UX/UI Prompt #044 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#044 */
// Perguntas frequentes: clicar abre a resposta (só uma por vez); setas ↑/↓, Home e End andam entre as perguntas.
(function () {
  for (const root of document.querySelectorAll('.u044')) {
    const items = [...root.querySelectorAll('.u044-it')];
    const qs = items.map((it) => it.querySelector('.u044-q'));
    const uid = `u044-${Math.random().toString(36).slice(2, 7)}`;
    items.forEach((it, i) => {
      const q = qs[i], body = it.querySelector('.u044-body');
      q.id = `${uid}-q${i}`; body.id = `${uid}-a${i}`;
      q.setAttribute('aria-controls', body.id); body.setAttribute('aria-labelledby', q.id);
    });
    const set = (it, open) => {
      it.classList.toggle('open', open);
      it.querySelector('.u044-q').setAttribute('aria-expanded', String(open));
      const link = it.querySelector('.u044-a a');
      if (link) link.tabIndex = open ? 0 : -1;
    };
    items.forEach((it, i) => {
      set(it, it.classList.contains('open'));
      qs[i].addEventListener('click', () => {
        const willOpen = !it.classList.contains('open');
        items.forEach((o) => { if (o !== it) set(o, false); });
        set(it, willOpen);
      });
      qs[i].addEventListener('keydown', (e) => {
        const n = e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowUp' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? qs.length - 1 : -2;
        if (n === -2) return;
        e.preventDefault();
        qs[(n + qs.length) % qs.length].focus();
      });
    });
  }
}());
