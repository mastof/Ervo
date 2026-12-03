/* Lucian UX/UI Prompt #039 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#039 */
// Abas Entrar / Criar conta. A pílula desliza até a aba escolhida; o painel novo entra linha por linha pelo lado
// para onde se moveu e o antigo sai pelo outro. Setas ←/→ trocam de aba pelo teclado.
// Uso: window.abasEntrar.selecionar(indice, { animar, focarAba }); avisa a troca com o evento "trocaraba".
(function () {
  const root = document.querySelector('.u039-tabs');
  if (!root) return;
  const tabs = [...root.querySelectorAll('.u039-tab')];
  const pill = root.querySelector('.u039-pill');
  const paineis = tabs.map((t) => document.getElementById(t.getAttribute('aria-controls')));
  const rm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  let cur = Math.max(0, tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true'));
  const timers = new Map();

  function movePill(animate) {
    const t = tabs[cur];
    if (!t.offsetWidth) return; // abas escondidas: posiciona quando aparecerem (ResizeObserver)
    if (!animate) pill.style.transition = 'none';
    pill.style.setProperty('--x', `${t.offsetLeft}px`);
    pill.style.setProperty('--w', `${t.offsetWidth}px`);
    if (!animate) { void pill.offsetWidth; pill.style.transition = ''; }
  }

  // "linhas" de um painel: o cartão de login entra inteiro; o formulário de cadastro, campo por campo
  const linhasDe = (p) => (p.classList.contains('entrar-form') ? [...p.children] : [p]);
  const limpar = (linhas) => linhas.forEach((r) => { r.classList.remove('u039-linha'); r.style.transform = ''; r.style.opacity = ''; r.style.transitionDelay = ''; });

  function marcar(i) {
    tabs.forEach((t, k) => { t.setAttribute('aria-selected', String(k === i)); t.tabIndex = k === i ? 0 : -1; });
  }

  function selecionar(i, { animar = true, focarAba = false } = {}) {
    if (i === cur && !paineis[i].hidden) { if (focarAba) tabs[i].focus(); return; }
    const dir = i > cur ? 1 : -1;
    const velho = paineis[cur], novo = paineis[i];
    cur = i;
    marcar(i);
    if (focarAba) tabs[i].focus();
    movePill(animar);
    for (const p of paineis) { clearTimeout(timers.get(p)); limpar(linhasDe(p)); }
    novo.hidden = false;
    if (!animar || rm() || velho === novo || velho.hidden) {
      for (const p of paineis) if (p !== novo) p.hidden = true;
    } else {
      const entram = linhasDe(novo), saem = linhasDe(velho);
      entram.forEach((r, k) => { r.classList.add('u039-linha'); r.style.transitionDelay = `${k * 45}ms`; r.style.transform = `translateX(${dir * 70}%)`; r.style.opacity = '0'; });
      void novo.offsetWidth;
      entram.forEach((r) => { r.style.transform = ''; r.style.opacity = ''; });
      saem.forEach((r) => { r.classList.add('u039-linha'); r.style.transform = `translateX(${-dir * 60}%)`; r.style.opacity = '0'; });
      timers.set(velho, setTimeout(() => { velho.hidden = true; limpar(saem); }, 700));
      timers.set(novo, setTimeout(() => limpar(entram), 700 + entram.length * 45));
    }
    root.dispatchEvent(new CustomEvent('trocaraba', { detail: { indice: i, painel: novo, porTeclado: focarAba } }));
  }

  tabs.forEach((t, i) => {
    t.addEventListener('click', () => selecionar(i));
    t.addEventListener('keydown', (e) => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (d) { e.preventDefault(); selecionar((i + d + tabs.length) % tabs.length, { focarAba: true }); }
    });
  });

  // outras partes da página (recuperação de senha) podem marcar a aba direto: a pílula acompanha
  // e esconder/mostrar as abas: a pílula se posiciona assim que elas aparecem
  new MutationObserver(() => {
    const i = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
    if (i >= 0 && i !== cur) { cur = i; marcar(i); }
    movePill(false);
  }).observe(root, { subtree: true, attributes: true, attributeFilter: ['aria-selected', 'hidden'] });
  // reposiciona quando as abas aparecem ou mudam de largura
  new ResizeObserver(() => movePill(false)).observe(root);

  marcar(cur);
  movePill(false);
  window.abasEntrar = { selecionar, el: root };
}());
