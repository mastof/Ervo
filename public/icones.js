// Ícones de traço (24×24, stroke = currentColor) e conversão automática dos emojis da interface.
// Os módulos antigos usam emojis como ícones; o conversor troca cada um pelo SVG equivalente
// assim que o elemento entra na tela, sem precisar mexer em cada módulo.

const ICONES = {
  inicio: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
  pacientes: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.3-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8"/><path d="M18 14.8c2 .7 3.2 2.4 3.5 5.2"/>',
  paciente: '<circle cx="12" cy="8" r="4"/><path d="M4 21c.8-4 4-6.5 8-6.5s7.2 2.5 8 6.5"/>',
  novo: '<circle cx="10" cy="8" r="4"/><path d="M3 21c.7-3.8 3.6-6.2 7-6.4"/><path d="M18 14v7M14.5 17.5h7"/>',
  modelos: '<path d="M4 19.5V5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2Z"/><path d="M6 18h13v3H6a2 2 0 0 1 0-3Z"/><path d="M9 7h6M9 10.5h4"/>',
  consultorio: '<path d="M3 21h18"/><path d="M5 21V7l7-4 7 4v14"/><path d="M10 21v-5h4v5"/><path d="M12 8v4M10 10h4"/>',
  backup: '<ellipse cx="12" cy="5.5" rx="8" ry="2.8"/><path d="M4 5.5v6.5c0 1.5 3.6 2.8 8 2.8s8-1.3 8-2.8V5.5"/><path d="M4 12v6.5c0 1.5 3.6 2.8 8 2.8s8-1.3 8-2.8V12"/>',
  busca: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  sino: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15Z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/>',
  sol: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  lua: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/>',
  chevronEsq: '<path d="m14.5 6-6 6 6 6"/>',
  chevronDir: '<path d="m9.5 6 6 6-6 6"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  mais: '<path d="M12 5v14M5 12h14"/>',
  maisAcoes: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
  fechar: '<path d="M6 6l12 12M18 6 6 18"/>',
  editar: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16Z"/><path d="m13.5 6.5 4 4"/>',
  lixeira: '<path d="M4 7h16"/><path d="M9 7V4.5h6V7"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v5M14 11v5"/>',
  pdf: '<path d="M14 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8Z"/><path d="M14 3v5h5"/><path d="M8.5 13h7M8.5 16.5h5"/>',
  imprimir: '<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7Z"/>',
  alvo: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>',
  cadastro: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2.8h6V4"/><path d="M8.5 10h7M8.5 13.5h7M8.5 17h4"/>',
  anamnese: '<path d="M6 3h10l3 3v15H6Z"/><path d="M9 8h6M9 11.5h7M9 15h5"/><path d="M4 6v15"/>',
  regua: '<path d="m3 16.5 13.5-13.5 4.5 4.5L7.5 21Z"/><path d="m7 12.5 1.8 1.8M10 9.5l1.8 1.8M13 6.5l1.8 1.8"/>',
  frasco: '<path d="M9 3h6"/><path d="M10 3v6.5L4.8 18.3A1.8 1.8 0 0 0 6.4 21h11.2a1.8 1.8 0 0 0 1.6-2.7L14 9.5V3"/><path d="M7.2 15h9.6"/>',
  chama: '<path d="M12 21c-3.9 0-6.5-2.6-6.5-6.2 0-3.4 2.4-5.2 3.4-8.3.9 1.6 2 2.4 3 2.6C12.5 6 13.6 4 15.5 3c.2 3.4 3 5.4 3 10.4 0 4.6-2.7 7.6-6.5 7.6Z"/><path d="M12 21c-1.6 0-2.8-1.2-2.8-2.9 0-1.8 1.4-2.6 2.1-4.1.8 1 2 1.6 2.7 3 .5 1.9-.4 4-2 4Z"/>',
  talheres: '<path d="M7 3v8M4.5 3v5a2.5 2.5 0 0 0 5 0V3"/><path d="M7 11v10"/><path d="M17 21V3c-2.2 1.2-3.5 3.7-3.5 7v3H17"/>',
  evolucao: '<path d="M3 20h18"/><path d="m4 15 5-5 4 4 7-7"/><path d="M15 7h5v5"/>',
  grafico: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
  gota: '<path d="M12 3.5C9 8 6.5 10.8 6.5 14.3a5.5 5.5 0 0 0 11 0C17.5 10.8 15 8 12 3.5Z"/>',
  escudo: '<path d="M12 3 5 6v5.5c0 4.4 2.9 8 7 9.5 4.1-1.5 7-5.1 7-9.5V6Z"/>',
  orgao: '<path d="M4 9.5C4 6 7 4.5 11 5.2c4 .7 9 .3 9 4.8 0 5.8-7.3 9.8-12 9.8C5.6 19.8 4 15 4 9.5Z"/><path d="M11 5.2c.4 3-1 5.4-3.8 6.8"/>',
  cubo: '<path d="M12 3 4 7.5v9L12 21l8-4.5v-9Z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/>',
  osso: '<path d="M8.5 9.5 14.5 15.5"/><path d="M6.4 11.6a2.6 2.6 0 1 1-1.8-4.4 2.6 2.6 0 1 1 4.4-1.8Z"/><path d="M17.6 12.4a2.6 2.6 0 1 1 1.8 4.4 2.6 2.6 0 1 1-4.4 1.8Z"/>',
  copo: '<path d="M6 3h12l-1.5 17a1.5 1.5 0 0 1-1.5 1.4H9A1.5 1.5 0 0 1 7.5 20Z"/><path d="M6.7 10h10.6"/>',
  coracao: '<path d="M12 20s-7.5-4.4-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.6-7.5 10-7.5 10Z"/>',
  alerta: '<path d="M12 3.5 2.5 20h19Z"/><path d="M12 10v4.5M12 17.5h.01"/>',
  pilula: '<rect x="2.8" y="8.5" width="18.4" height="7" rx="3.5" transform="rotate(-45 12 12)"/><path d="m8.8 8.8 6.4 6.4"/>',
  borboleta: '<path d="M12 7v13"/><path d="M12 9C10 5 4 3.5 4 7.5c0 3 3 4.5 6 4.5-3 0-5 1.5-5 4 0 3 5 2.5 7-2"/><path d="M12 9c2-4 8-5.5 8-1.5 0 3-3 4.5-6 4.5 3 0 5 1.5 5 4 0 3-5 2.5-7-2"/>',
  raio: '<path d="M13 2.5 4.5 13.5H12l-1 8 8.5-11H12Z"/>',
  relogio: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  hormonio: '<circle cx="10" cy="14" r="5.5"/><path d="M14 10l6-6M15.5 4H20v4.5"/>',
  moto: '<circle cx="13" cy="4.5" r="1.8"/><path d="m9 21 2.5-5.5L14 17v4"/><path d="m6 11.5 3.5-3 3.5 1.5 2 3 3 .5"/><path d="M11.5 15.5 13 10"/>',
  lua2: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/>',
  estetoscopio: '<path d="M6 3v6a4 4 0 0 0 8 0V3"/><path d="M10 13v2a5 5 0 0 0 10 0v-2"/><circle cx="20" cy="11" r="2"/>',
  cerebro: '<path d="M9 4.5a3 3 0 0 0-3 3 3 3 0 0 0-2 5.2A3.2 3.2 0 0 0 7 18.5 3 3 0 0 0 12 19V5.5A3 3 0 0 0 9 4.5Z"/><path d="M15 4.5a3 3 0 0 1 3 3 3 3 0 0 1 2 5.2 3.2 3.2 0 0 1-3 5.8A3 3 0 0 1 12 19"/>',
  folha: '<path d="M5 19c0-8 5-14 15-15-1 10-7 15-15 15Z"/><path d="M5 19c3-5 6-8 10-10"/>',
  familia: '<circle cx="8" cy="6.5" r="2.5"/><circle cx="16" cy="6.5" r="2.5"/><circle cx="12" cy="13" r="2"/><path d="M3.5 20c0-4 2-7 4.5-7M20.5 20c0-4-2-7-4.5-7M9 20c0-2 1.3-3.5 3-3.5s3 1.5 3 3.5"/>',
  nota: '<path d="M5 3h10l4 4v14H5Z"/><path d="M8.5 11h7M8.5 14.5h7M8.5 18h4"/>',
  engrenagem: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2Z"/><circle cx="12" cy="12" r="3"/>',
  camadas: '<path d="m12 3 9 5-9 5-9-5Z"/><path d="m3 13 9 5 9-5"/>',
  pinca: '<path d="M8 20 6 9.5a6 6 0 0 1 12 0L16 20"/><path d="M9.5 20 8.5 11M14.5 20l1-9"/>',
  festa: '<path d="m4 20 4-11 7 7Z"/><path d="M13 4c0 2 1 3 3 3M19 9c-1 1-1 2 0 3M16 3.5l.01.01M20.5 5.5l.01.01M18 15.5l.01.01"/>',
  bolo: '<path d="M4 21V13a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v8Z"/><path d="M4 16c2 1 4 1 6-.5 2 1.5 4 1.5 6 0 1.5 1 2.5 1 4 .5"/><path d="M12 11V7.5M12 4.5l.01.01"/><path d="M3 21h18"/>',
  lista: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6h.01M4 12h.01M4 18h.01"/>',
  atualizar: '<path d="M20 11a8 8 0 0 0-14.3-4.6L4 8.5"/><path d="M4 3.5v5h5"/><path d="M4 13a8 8 0 0 0 14.3 4.6l1.7-2.1"/><path d="M20 20.5v-5h-5"/>',
  pasta: '<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5Z"/>',
  telefone: '<path d="M5 3.5h3.5l1.5 4.5-2 1.5a12 12 0 0 0 6.5 6.5l1.5-2 4.5 1.5V19a1.5 1.5 0 0 1-1.5 1.5C10 20.5 3.5 14 3.5 5A1.5 1.5 0 0 1 5 3.5Z"/>',
  email: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 6.5 8.5 6.5 8.5-6.5"/>',
  mensagem: '<path d="M4 5h16v11H9l-5 4Z"/>',
  etiqueta: '<path d="M3 12V4h8l10 10-8 8Z"/><circle cx="7.5" cy="7.5" r="1.3"/>',
  paleta: '<path d="M12 3a9 9 0 0 0 0 18c1.2 0 1.8-.8 1.8-1.7 0-1.3-1-1.6-1-2.6 0-1 .8-1.7 1.8-1.7H17a4 4 0 0 0 4-4C21 6.5 17 3 12 3Z"/><circle cx="7.5" cy="11" r="1.1"/><circle cx="10" cy="7" r="1.1"/><circle cx="14.5" cy="7" r="1.1"/>',
  olho: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/>',
  ampulheta: '<path d="M6 3h12M6 21h12"/><path d="M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9"/>',
  download: '<path d="M12 4v11"/><path d="m7 10.5 5 5 5-5"/><path d="M4 20h16"/>',
  novoItem: '<circle cx="12" cy="12" r="8.5"/><path d="M12 8v8M8 12h8"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  caixaMarcada: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="m8 12.5 3 3 5-6"/>',
  caixaVazia: '<rect x="4" y="4" width="16" height="16" rx="4"/>',
  calendario: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="M8 14h2M12 14h2M16 14h.01M8 17.5h2M12 17.5h2"/>',
  dinheiro: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6 9.5v.01M18 14.5v.01"/>',
  whatsapp: '<path d="M4 20l1.2-3.9A8 8 0 1 1 8 19z"/><path d="M9 9.2c0 2.8 2.6 5.6 5.6 5.6l1.3-1.4-1.9-1-1 .9c-.9-.4-1.7-1.2-2.1-2.1l.9-1-1-1.9z"/>',
  recibo: '<path d="M6 3h12v18l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4-2 1.4z"/><path d="M9 8h6M9 11.5h6M9 15h3"/>',
  camera: '<path d="M4 8h3l1.5-2.5h7L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  carrinho: '<path d="M3 4h2.5l2.2 10.5h10.6L20 7.5H6.4"/><circle cx="9.5" cy="19" r="1.5"/><circle cx="17" cy="19" r="1.5"/>',
  receita: '<path d="M6 3h9l4 4v14H6z"/><path d="M9.5 9h2.5a2 2 0 0 1 0 4H9.5V9zM9.5 13l4 4M15.5 13l-3.5 4"/>',
  livro: '<path d="M12 6.5C10 5 7 4.5 4 5v14c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5Z"/><path d="M12 6.5V20"/>',
  balanca: '<rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="M8 8.5a5 5 0 0 1 8 0l-2.6 2.2"/><path d="M12 12l1.4-1.3"/>',
  crescimento: '<path d="M4 20h16M4 20V4"/><path d="M6 17c3-1 5-3 7-6s4-5 7-6"/><path d="M6 14c3-1 6-3 8-6"/>',
  copiar: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8"/>',
  exportar: '<path d="M12 15V4"/><path d="m7 8.5 5-5 5 5"/><path d="M4 14v5.5A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5V14"/>',
  pausar: '<circle cx="12" cy="12" r="8.5"/><path d="M10 9v6M14 9v6"/>',
  reativar: '<circle cx="12" cy="12" r="8.5"/><path d="m10 8.5 5 3.5-5 3.5Z"/>',
  bussola: '<circle cx="12" cy="12" r="8.5"/><path d="m15.5 8.5-2 5-5 2 2-5Z"/>',
  microfone: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0"/><path d="M12 17.5V21"/>',
};

function icone(nome, tamanho = 20, classe = '') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', tamanho);
  svg.setAttribute('height', tamanho);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', `ic ${classe}`.trim());
  svg.innerHTML = ICONES[nome] || ICONES.nota;
  return svg;
}

// Emoji usado como ícone → nome do ícone de traço
const EMOJI_ICONE = {
  '🏠': 'inicio', '👥': 'pacientes', '👤': 'paciente', '➕': 'novo', '📚': 'modelos', '🏷️': 'etiqueta', '🏷': 'etiqueta',
  '💾': 'backup', '🔍': 'busca', '🔎': 'busca', '📄': 'pdf', '🖨️': 'imprimir', '🖨': 'imprimir', '🎯': 'alvo',
  '📋': 'cadastro', '🗒️': 'anamnese', '🗒': 'anamnese', '📏': 'regua', '🧪': 'frasco', '🔥': 'chama', '🍽️': 'talheres',
  '🍽': 'talheres', '📈': 'evolucao', '📊': 'grafico', '🩸': 'gota', '💧': 'gota', '🛡️': 'escudo', '🛡': 'escudo',
  '🫀': 'orgao', '🍬': 'cubo', '🦴': 'osso', '🥛': 'copo', '❤️': 'coracao', '❤': 'coracao', '⚠️': 'alerta', '⚠': 'alerta',
  '💊': 'pilula', '🦋': 'borboleta', '⚡': 'raio', '🕒': 'relogio', '⏰': 'relogio', '⚧️': 'hormonio', '⚧': 'hormonio',
  '🏃': 'moto', '😴': 'lua2', '🚽': 'gota', '🩺': 'estetoscopio', '🧠': 'cerebro', '🥗': 'folha', '👪': 'familia',
  '📝': 'nota', '⚙️': 'engrenagem', '⚙': 'engrenagem', '🥩': 'talheres', '🧈': 'camadas', '📐': 'regua', '🤏': 'pinca',
  '🎉': 'festa', '🎂': 'bolo', '🆕': 'novo', '♻️': 'atualizar', '♻': 'atualizar', '🗂️': 'pasta', '🗂': 'pasta',
  '☎': 'telefone', '☎️': 'telefone', '📞': 'telefone', '✉': 'email', '✉️': 'email', '💬': 'mensagem', '🎨': 'paleta',
  '👁️': 'olho', '👁': 'olho', '⏳': 'ampulheta', '⬇️': 'download', '⬇': 'download', '🗑': 'lixeira', '🗑️': 'lixeira',
  '✎': 'editar', '✕': 'fechar', '📅': 'calendario', '💰': 'dinheiro', '🧾': 'recibo', '🛒': 'carrinho', '📷': 'camera', '☑': 'caixaMarcada', '☐': 'caixaVazia',
  '🎙': 'microfone', '🎙️': 'microfone', '🥣': 'receita', '⚖️': 'balanca', '⚖': 'balanca',
};
const RE_EMOJI = new RegExp(
  Object.keys(EMOJI_ICONE).sort((a, b) => b.length - a.length)
    .map((e) => e.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'u');
const RE_EMOJI_G = new RegExp(RE_EMOJI.source, 'gu');

function converterEmojis(raiz) {
  if (!raiz) return;
  if (raiz.nodeType === Node.TEXT_NODE) return converterTexto(raiz);
  if (raiz.nodeType !== Node.ELEMENT_NODE || raiz.closest?.('svg, textarea, script, style')) return;
  // placeholders: só tira o emoji
  for (const el of raiz.querySelectorAll ? [raiz, ...raiz.querySelectorAll('[placeholder]')] : []) {
    const ph = el.getAttribute?.('placeholder');
    if (ph && RE_EMOJI.test(ph)) el.setAttribute('placeholder', ph.replace(RE_EMOJI_G, '').trim());
  }
  const andar = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (RE_EMOJI.test(n.data) && !n.parentElement?.closest('svg, textarea, script, style, option')
      ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
  });
  const nos = [];
  while (andar.nextNode()) nos.push(andar.currentNode);
  nos.forEach(converterTexto);
}

function converterTexto(no) {
  const texto = no.data;
  if (!RE_EMOJI.test(texto) || no.parentElement?.closest('svg, textarea, script, style, option')) return;
  const frag = document.createDocumentFragment();
  let ultimo = 0;
  for (const m of texto.matchAll(RE_EMOJI_G)) {
    if (m.index > ultimo) frag.append(texto.slice(ultimo, m.index));
    frag.append(icone(EMOJI_ICONE[m[0]], 18, 'ic-texto'));
    ultimo = m.index + m[0].length;
  }
  // tira o espaço que vinha depois do emoji (o ícone já tem margem)
  frag.append(texto.slice(ultimo).replace(/^\s/, ''));
  // um botão que era só o emoji vira botão-ícone: o nome acessível vem do title
  const pai = no.parentElement;
  no.replaceWith(frag);
  if (pai && !pai.textContent.trim() && !pai.getAttribute('aria-label') && pai.title) pai.setAttribute('aria-label', pai.title);
}

// Observa toda a página: qualquer conteúdo novo passa pelo conversor
const observadorEmojis = new MutationObserver((mutacoes) => {
  for (const m of mutacoes) {
    if (m.type === 'characterData') converterTexto(m.target);
    else for (const n of m.addedNodes) converterEmojis(n);
  }
});
document.addEventListener('DOMContentLoaded', () => {
  converterEmojis(document.body);
  observadorEmojis.observe(document.body, { childList: true, subtree: true, characterData: true });
});
