// Página de apresentação: os links do menu (Vantagens, Planos, Perguntas…) só rolam até a seção, sem colocar "#" no
// endereço (pedido do usuário). Um link de fora com "#secao" (ex.: ervo.com.br/#planos) abre na seção e o # some da barra.
(() => {
  const topo = () => document.querySelector('header')?.getBoundingClientRect().height || 0;
  const rolarAte = (id, suave = true) => {
    const alvo = id === 'inicio' && !document.getElementById('inicio') ? document.body : document.getElementById(id);
    if (!alvo) return false;
    const y = alvo === document.body ? 0 : alvo.getBoundingClientRect().top + scrollY - topo() - 8;
    scrollTo({ top: Math.max(0, y), behavior: suave && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
    // leitor de tela e teclado seguem para a seção
    if (alvo !== document.body) {
      if (!alvo.hasAttribute('tabindex')) alvo.setAttribute('tabindex', '-1');
      alvo.focus({ preventScroll: true });
    }
    return true;
  };

  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest?.('a[href^="#"]');
    const id = a?.getAttribute('href').slice(1);
    if (!id || id.startsWith('/')) return;
    if (rolarAte(id)) e.preventDefault();
  });

  // chegou com #secao no endereço: tira da barra e rola quando a página terminar de montar (planos chegam depois)
  if (location.hash.length > 1 && !location.hash.startsWith('#/')) {
    const id = decodeURIComponent(location.hash.slice(1));
    history.replaceState(history.state, '', location.pathname + location.search);
    const ir = () => rolarAte(id, false);
    if (document.readyState === 'complete') setTimeout(ir, 50); else addEventListener('load', () => setTimeout(ir, 50), { once: true });
  }
})();
