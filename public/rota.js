// Rota do app sem "#" no endereço: a tela atual ("#/agenda", "#/paciente/7/exames"…) fica em memória e a barra do
// navegador mostra sempre o mesmo endereço (ex.: cidade-nova.ervo.com.br/). Pedido do usuário: o endereço não
// revela a tela. Carregado ANTES dos outros scripts do index.html.
//   rotaAtual()        → a rota de agora, no mesmo formato de antes ("#/…"); o código antigo comparava com location.hash
//   irPara(r)          → troca de tela (era location.hash = r); entra no histórico, então o "voltar" funciona
//   substituirRota(r)  → corrige a rota sem nova entrada no histórico e sem redesenhar (era history.replaceState)
// Cada troca dispara um 'hashchange' sintético na window: os ouvintes que já existiam continuam funcionando.
// O F5 volta para a mesma tela (a rota fica em history.state). Um "#/…" que chegar no endereço (favorito antigo,
// "abrir em nova aba") é aplicado uma vez e some da barra.
(() => {
  const semHash = () => location.pathname + location.search;
  const normalizar = (r) => {
    const s = String(r ?? '').trim();
    if (!s || s === '#') return '#/';
    return s.startsWith('#') ? s : `#${s.startsWith('/') ? '' : '/'}${s}`;
  };
  let rota = location.hash.startsWith('#/') ? location.hash : (history.state?.rota || '#/');
  history.replaceState({ ...(history.state || {}), rota }, '', semHash());

  const avisar = () => window.dispatchEvent(new Event('hashchange'));
  window.rotaAtual = () => rota;
  window.irPara = (destino) => {
    const nova = normalizar(destino);
    if (nova === rota) return; // como location.hash igual: nada muda
    rota = nova;
    history.pushState({ rota }, '', semHash());
    avisar();
  };
  window.substituirRota = (destino) => {
    rota = normalizar(destino);
    history.replaceState({ rota }, '', semHash());
  };

  // "voltar"/"avançar" do navegador
  window.addEventListener('popstate', (e) => {
    if (!e.state?.rota || e.state.rota === rota) return;
    rota = e.state.rota;
    avisar();
  });

  // alguém digitou "#/…" na barra com o app aberto: vai para a tela e tira o # do endereço
  window.addEventListener('hashchange', (e) => {
    if (!e.isTrusted || !location.hash.startsWith('#/')) return;
    e.stopImmediatePropagation(); // os outros ouvintes recebem o evento sintético do irPara (com a rota nova)
    const nova = location.hash;
    history.replaceState({ rota }, '', semHash());
    irPara(nova);
  });

  // links internos (href="#/…"): trocam a tela sem mexer no endereço. Ctrl/⌘/Shift/botão do meio continuam abrindo
  // em outra aba (lá o # é aplicado e some). Se o próprio link já tratou o clique (preventDefault), não faz nada.
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest?.('a[href^="#/"]');
    if (!a || a.target === '_blank') return;
    e.preventDefault();
    irPara(a.getAttribute('href'));
  });
})();
