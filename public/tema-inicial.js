// Tema e menu recolhido aplicados antes de pintar a página (evita piscar)
// O Ervo sempre começa no tema CLARO. Só fica escuro se a pessoa escolher "Escuro" (ou "Automático", que segue
// o computador) em Configurações › Aparência — a escolha fica guardada neste navegador.
try {
  const t = localStorage.getItem('nutriacao-tema');
  // páginas com tema fixo (ex.: a de entrar, sempre clara) não seguem o tema salvo
  if (document.documentElement.dataset.temaFixo === 'claro') { /* fica no claro */ }
  else if (t === 'escuro' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches)) document.documentElement.dataset.tema = 'escuro';
  if (localStorage.getItem('nutriacao-menu') === 'recolhido') document.documentElement.classList.add('menu-recolhido');
} catch { /* sem armazenamento: fica no claro */ }
// Visual novo (tema-novo.css), em teste: ligado por padrão; ?visual=antigo na URL volta ao anterior e ?visual=novo religa
// (a escolha fica guardada neste navegador)
try {
  const pedido = new URLSearchParams(location.search).get('visual');
  if (pedido === 'antigo' || pedido === 'novo') localStorage.setItem('ervo-visual', pedido);
  if (localStorage.getItem('ervo-visual') !== 'antigo') document.documentElement.classList.add('visual-novo');
} catch { document.documentElement.classList.add('visual-novo'); }
