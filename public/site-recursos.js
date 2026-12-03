// Página de apresentação: a lista "Tudo o que a consulta pede" em carrossel. Rolar, encaixar e arrastar com o dedo ou
// no touchpad são do próprio CSS (scroll-snap); aqui entram as setas, os pontos de cada grupo e o arrastar com o mouse.
(() => {
  for (const caixa of document.querySelectorAll('[data-carrossel]')) {
    const trilho = caixa.querySelector('.recursos');
    const controles = caixa.querySelector('.carrossel-controles');
    const pontos = caixa.querySelector('.carrossel-pontos');
    const voltar = caixa.querySelector('.carrossel-seta.voltar');
    const avancar = caixa.querySelector('.carrossel-seta.avancar');
    if (!trilho || !controles || !pontos || !voltar || !avancar) continue;
    const itens = [...trilho.children];
    if (itens.length < 2) continue;
    const suave = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

    // passo = largura de um cartão + espaço; "vistos" = quantos cabem inteiros na tela agora (3, 2 ou 1)
    const passo = () => itens[1].offsetLeft - itens[0].offsetLeft || trilho.clientWidth;
    const vistos = () => Math.max(1, Math.floor((trilho.clientWidth + 18) / passo() + 0.05));
    const grupos = () => Math.ceil(itens.length / vistos());
    const maximo = () => trilho.scrollWidth - trilho.clientWidth;
    const posicao = (cartao) => Math.min(maximo(), itens[cartao].offsetLeft - itens[0].offsetLeft);
    const grupoAtual = () => (trilho.scrollLeft >= maximo() - 4 ? grupos() - 1 : Math.round(trilho.scrollLeft / passo() / vistos()));
    const irPara = (grupo) => {
      const g = Math.max(0, Math.min(grupos() - 1, grupo));
      trilho.scrollTo({ left: posicao(Math.min(itens.length - 1, g * vistos())), behavior: suave() });
    };

    let total = 0;
    const atualizar = () => {
      const n = grupos();
      controles.hidden = n < 2;
      if (n !== total) {
        total = n;
        pontos.replaceChildren(...Array.from({ length: n }, (_, i) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.setAttribute('aria-label', `Grupo ${i + 1} de ${n}`);
          b.setAttribute('aria-controls', trilho.id);
          b.addEventListener('click', () => irPara(i));
          return b;
        }));
      }
      const atual = grupoAtual();
      pontos.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-current', String(i === atual)));
      voltar.disabled = trilho.scrollLeft <= 4;
      avancar.disabled = trilho.scrollLeft >= maximo() - 4;
    };
    let quadro = 0;
    const agendar = () => { if (!quadro) quadro = requestAnimationFrame(() => { quadro = 0; atualizar(); }); };

    voltar.addEventListener('click', () => irPara(grupoAtual() - 1));
    avancar.addEventListener('click', () => irPara(grupoAtual() + 1));
    trilho.addEventListener('scroll', agendar, { passive: true });
    // teclado com o foco no trilho: setas andam um grupo; Home/End vão ao começo/fim
    trilho.addEventListener('keydown', (e) => {
      const mapa = { ArrowRight: grupoAtual() + 1, ArrowLeft: grupoAtual() - 1, Home: 0, End: grupos() - 1 };
      if (!(e.key in mapa) || e.altKey || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      irPara(mapa[e.key]);
    });

    // arrastar com o mouse (no toque e no touchpad o navegador já rola sozinho)
    let arraste = null;
    trilho.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      arraste = { x: e.clientX, inicio: trilho.scrollLeft, moveu: false, id: e.pointerId };
    });
    trilho.addEventListener('pointermove', (e) => {
      if (!arraste || e.pointerId !== arraste.id) return;
      const dx = e.clientX - arraste.x;
      if (!arraste.moveu && Math.abs(dx) < 6) return;
      if (!arraste.moveu) { arraste.moveu = true; trilho.classList.add('arrastando'); trilho.setPointerCapture(e.pointerId); }
      trilho.scrollLeft = arraste.inicio - dx;
    });
    const soltar = (e) => {
      if (!arraste || e.pointerId !== arraste.id) return;
      const { moveu, inicio } = arraste;
      arraste = null;
      if (!moveu) return;
      trilho.classList.remove('arrastando');
      // encaixa no cartão mais perto, puxando um pouco para o lado do arraste
      const andou = trilho.scrollLeft - inicio;
      const alvo = trilho.scrollLeft / passo() + (Math.abs(andou) > passo() * 0.15 ? Math.sign(andou) * 0.35 : 0);
      trilho.scrollTo({ left: posicao(Math.max(0, Math.min(itens.length - 1, Math.round(alvo)))), behavior: suave() });
    };
    trilho.addEventListener('pointerup', soltar);
    trilho.addEventListener('pointercancel', soltar);

    if ('ResizeObserver' in window) new ResizeObserver(agendar).observe(trilho);
    else addEventListener('resize', agendar);
    atualizar();
  }
})();
