/* Lucian UX/UI Prompt #070 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#070 */
// Avisos empilhados: o novo sobe para a frente e os anteriores encolhem atrás; com o mouse em cima a pilha abre em
// lista e para de sumir sozinha; arrastar para o lado tira só aquele aviso. "Salvando…" gira e vira "pronto".
// Uso: alertas.mostrar(titulo, { tipo: 'ok'|'erro'|'info'|'espera', sub, acao: { rotulo, fn }, duracao })
//      → { concluir(titulo, sub), falhar(titulo, sub), fechar() }
(function () {
  const zone = document.createElement('div');
  zone.className = 'u070 u070-zone';
  zone.setAttribute('role', 'region');
  zone.setAttribute('aria-label', 'Avisos');
  zone.tabIndex = -1;
  const live = document.createElement('div');
  live.className = 'u070-live';
  live.setAttribute('aria-live', 'polite');
  zone.append(live);
  const montar = () => document.body.append(zone);
  if (document.body) montar(); else document.addEventListener('DOMContentLoaded', montar);

  const rm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ICON = {
    ok: '<svg viewBox="0 0 18 18"><path d="M4 9.4l3.2 3.2L14 5.6"/></svg>',
    erro: '<svg viewBox="0 0 18 18"><path d="M9 5v5M9 13h.01"/></svg>',
    info: '<svg viewBox="0 0 18 18"><path d="M3.5 4.5h11v7h-6l-3 2.5v-2.5h-2z"/></svg>',
    espera: '<i></i>',
  };
  const COR = { ok: 'var(--ux-mint)', erro: 'var(--ux-danger)', info: 'var(--ux-info)', espera: 'var(--ux-warn)' };
  const DUR = 4500, MAX = 5;
  let list = [], open = false, fecharTimer = 0;

  function layout() {
    let acc = 0;
    list.forEach((t, i) => {
      const el = t.el;
      el.classList.toggle('back', !open && i > 0);
      if (open) { el.style.setProperty('--y', `${-acc}px`); el.style.setProperty('--s', 1); el.style.setProperty('--o', 1); acc += el.offsetHeight + 8; }
      else { el.style.setProperty('--y', `${-(i * 14)}px`); el.style.setProperty('--s', (1 - i * 0.06).toFixed(2)); el.style.setProperty('--o', i > 2 ? 0 : 1); }
      el.style.zIndex = 50 - i;
      el.inert = !open && i > 0;
    });
  }
  function remove(t, dir) {
    const i = list.indexOf(t);
    if (i < 0) return;
    list.splice(i, 1);
    t.el.classList.add('leave');
    if (dir) { t.el.style.setProperty('--dir', dir); t.el.classList.add('side'); }
    setTimeout(() => t.el.remove(), 450);
    if (!list.length) open = false;
    layout();
  }
  function pintar(t, tipo, titulo, sub) {
    t.el.style.setProperty('--c', COR[tipo]);
    t.el.querySelector('.u070-ic').innerHTML = ICON[tipo];
    t.el.querySelector('b').textContent = titulo;
    t.el.querySelector('small').textContent = sub || '';
    t.el.setAttribute('role', tipo === 'erro' ? 'alert' : 'status');
    live.textContent = titulo;
  }

  function mostrar(titulo, { tipo = 'ok', sub = '', acao = null, duracao = DUR } = {}) {
    const el = document.createElement('div');
    el.className = 'u070-t enter';
    el.innerHTML = '<span class="u070-ic" aria-hidden="true"></span><span class="u070-tx"><b></b><small></small></span>'
      + (acao ? '<button class="u070-act" type="button"></button>' : '')
      + '<button class="u070-x" type="button" aria-label="Fechar aviso"><svg viewBox="0 0 14 14"><path d="M3.5 3.5l7 7M10.5 3.5l-7 7"/></svg></button><span class="u070-bar" aria-hidden="true"></span>';
    const t = { el, left: tipo === 'espera' ? Infinity : duracao, dur: duracao };
    pintar(t, tipo, titulo, sub);
    if (acao) el.querySelector('.u070-act').textContent = acao.rotulo;
    zone.append(el);
    list.unshift(t);
    while (list.length > MAX) remove(list[list.length - 1]);
    void el.offsetWidth;
    el.classList.remove('enter');
    layout();
    el.querySelector('.u070-x').addEventListener('click', () => remove(t));
    if (acao) el.querySelector('.u070-act').addEventListener('click', () => { remove(t); acao.fn?.(); });

    // arrastar para o lado tira o aviso
    let sx = 0, dx = 0, down = false;
    el.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) return; down = true; sx = e.clientX; dx = 0; el.setPointerCapture(e.pointerId); el.classList.add('drag'); });
    el.addEventListener('pointermove', (e) => { if (!down) return; dx = e.clientX - sx; el.style.setProperty('--dx', `${dx}px`); el.style.setProperty('--o', Math.max(0.2, 1 - Math.abs(dx) / 260)); });
    const end = () => { if (!down) return; down = false; el.classList.remove('drag'); if (Math.abs(dx) > 90) remove(t, dx > 0 ? 1 : -1); else { el.style.setProperty('--dx', '0px'); layout(); } };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    // abrir a pilha com o mouse em cima (fecha com um pequeno atraso, para atravessar o espaço entre os avisos)
    el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { clearTimeout(fecharTimer); setOpen(true); } });
    el.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !zone.contains(document.activeElement)) { clearTimeout(fecharTimer); fecharTimer = setTimeout(() => setOpen(false), 160); } });
    el.addEventListener('click', (e) => { if (!e.target.closest('button') && list.length > 1) setOpen(!open); });

    const fim = (tipoFinal) => (novoTitulo, novoSub) => {
      if (!list.includes(t)) return;
      pintar(t, tipoFinal, novoTitulo, novoSub);
      t.left = t.dur;
      el.style.setProperty('--left', 1);
    };
    return { concluir: fim('ok'), falhar: fim('erro'), fechar: () => remove(t) };
  }

  let last = performance.now();
  (function loop(now) {
    const dt = now - last; last = now;
    if (!open) list.slice().forEach((t, i) => {
      if (i > 0 || t.left === Infinity) return;
      t.left -= dt;
      t.el.style.setProperty('--left', Math.max(0, t.left / t.dur).toFixed(3));
      if (t.left <= 0) remove(t);
    });
    requestAnimationFrame(loop);
  }(last));
  function setOpen(v) { if (open === v) return; open = v; layout(); }
  zone.addEventListener('focusin', () => setOpen(true));
  zone.addEventListener('focusout', (e) => { if (!zone.contains(e.relatedTarget)) setOpen(false); });
  zone.addEventListener('keydown', (e) => { if (e.key === 'Escape' && list[0]) remove(list[0]); });

  window.alertas = { mostrar, reduzido: rm };
}());
