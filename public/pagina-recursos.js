// Recursos do editor da "Página do consultório", no formato de blocos do Ervo: paletas e pares de fonte, ícones com
// busca em português, as listas de movimento e textura e a revisão de acabamento. Origem e licenças de terceiros:
// LICENCAS-TERCEIROS.md (fora de public/).
// Carregado só quando o editor abre (pagina-editor.js › carregarRecursosPagina). Os scripts do sistema dividem o
// escopo global, então todo nome daqui termina em "Site".

// ---------- paletas (escolhidas para saúde e nutrição; nomes pelas cores) ----------
// [id, nome, cor principal, destaque, fundo, texto, cartões]
const PALETAS_SITE = [
  ['verde-laranja', 'Verde e laranja', '#059669', '#ea580c', '#ecfdf5', '#0f172a', '#ffffff'],
  ['ciano-verde', 'Ciano e verde', '#0891b2', '#059669', '#ecfeff', '#164e63', '#ffffff'],
  ['petroleo', 'Petróleo e azul', '#0f766e', '#0369a1', '#f0fdfa', '#134e4a', '#ffffff'],
  ['turquesa', 'Turquesa e laranja', '#0d9488', '#ea580c', '#f0fdfa', '#134e4a', '#ffffff'],
  ['folha-mel', 'Folha e mel', '#15803d', '#a16207', '#f0fdf4', '#14532d', '#ffffff'],
  ['folha-rosa', 'Folha e rosa', '#15803d', '#ec4899', '#f0fdf4', '#14532d', '#ffffff'],
  ['agua', 'Água', '#0284c7', '#0891b2', '#f0f9ff', '#0f172a', '#ffffff'],
  ['ceu', 'Céu e verde', '#0284c7', '#059669', '#f0f9ff', '#0f172a', '#ffffff'],
  ['oceano', 'Oceano e ouro', '#0369a1', '#a16207', '#f0f9ff', '#0c4a6e', '#ffffff'],
  ['azul-laranja', 'Azul e laranja', '#2563eb', '#ea580c', '#f8fafc', '#1e293b', '#ffffff'],
  ['marinho', 'Marinho e cobre', '#1e3a8a', '#b45309', '#f8fafc', '#0f172a', '#ffffff'],
  ['lavanda', 'Lavanda e verde', '#8b5cf6', '#059669', '#faf5ff', '#4c1d95', '#ffffff'],
  ['rosa-lilas', 'Rosa e lilás', '#ec4899', '#8b5cf6', '#fdf2f8', '#831843', '#ffffff'],
  ['rosa-azul', 'Rosa e azul', '#ec4899', '#0284c7', '#fdf2f8', '#0f172a', '#ffffff'],
  ['rosa-ciano', 'Rosa e ciano', '#ec4899', '#0891b2', '#fdf2f8', '#831843', '#ffffff'],
  ['chiclete', 'Chiclete e verde', '#f472b6', '#16a34a', '#fdf2f8', '#9d174d', '#ffffff'],
  ['framboesa', 'Framboesa e uva', '#be185d', '#7c3aed', '#fdf2f8', '#0f172a', '#ffffff'],
  ['magenta', 'Magenta e âmbar', '#be185d', '#d97706', '#fdf2f8', '#0f172a', '#ffffff'],
  ['coral', 'Coral e verde', '#ff4d4d', '#059669', '#f5f5f7', '#1c1c1e', '#ffffff'],
  ['tomate', 'Tomate e mostarda', '#dc2626', '#a16207', '#fef2f2', '#450a0a', '#ffffff'],
  ['laranja-azul', 'Laranja e azul', '#ea580c', '#2563eb', '#fff7ed', '#0f172a', '#ffffff'],
  ['ambar', 'Âmbar e verde', '#d97706', '#059669', '#fffbeb', '#0f172a', '#ffffff'],
  ['canela', 'Canela e verde', '#9a3412', '#059669', '#fffbeb', '#0f172a', '#ffffff'],
  ['cafe', 'Café', '#92400e', '#d97706', '#fef3c7', '#78350f', '#ffffff'],
  ['areia', 'Areia e âmbar', '#78716c', '#d97706', '#fffbeb', '#0f172a', '#ffffff'],
  ['pedra', 'Pedra e água', '#6b7280', '#0891b2', '#f5f5f0', '#0f172a', '#ffffff'],
  ['grafite', 'Grafite e ouro', '#1c1917', '#a16207', '#fafaf9', '#0c0a09', '#ffffff'],
].map(([id, nome, marca, acento, fundo, tinta, superficie]) => ({ id, nome, marca, acento, fundo, tinta, superficie }));

// ---------- cores: mistura e contraste (WCAG) ----------
const rgbSite = (hex) => { const n = parseInt(String(hex).slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const hexSite = (rgb) => `#${rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;
const misturarSite = (a, b, p) => { const x = rgbSite(a), y = rgbSite(b); return hexSite(x.map((v, i) => v * p + y[i] * (1 - p))); }; // p de a
const luzSite = (hex) => {
  const [r, g, b] = rgbSite(hex).map((v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
// cor viva (saturada), como a das "bolhas" coloridas; tons suaves e cinzas não contam
const vivaSite = (hex) => { if (!/^#[0-9a-f]{6}$/i.test(hex || '')) return false; const v = rgbSite(hex); return Math.max(...v) - Math.min(...v) >= 70; };
const contrasteSite = (a, b) => { const x = luzSite(a), y = luzSite(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
// escurece (ou clareia, sobre fundo escuro) até chegar no contraste pedido com o fundo
function corLegivelSite(cor, fundo, alvo = 4.5) {
  if (contrasteSite(cor, fundo) >= alvo) return cor;
  const para = luzSite(fundo) > 0.4 ? '#000000' : '#ffffff';
  for (let p = 0.95; p >= 0; p -= 0.05) { const c = misturarSite(cor, para, p); if (contrasteSite(c, fundo) >= alvo) return c; }
  return para;
}
// as seis cores que a página grava: o texto branco dos botões tem de ler bem sobre a cor principal
function coresDaPaletaSite(p) {
  const marca = corLegivelSite(p.marca, '#ffffff', 4.5);
  return { marca, acento: p.acento, tinta: corLegivelSite(p.tinta, p.fundo, 7), fundo: p.fundo, superficie: p.superficie, suave: misturarSite(marca, p.fundo, 0.09) };
}

// ---------- pares de fonte (arquivos próprios em public/fontes; mesmos ids de src/site-consultorio.js) ----------
const FONTES_SITE = [
  ['elegante', 'Elegante', '"Playfair Display", Georgia, serif', 'Inter, system-ui, sans-serif'],
  ['editorial', 'Editorial', 'Lora, Georgia, serif', 'Raleway, system-ui, sans-serif'],
  ['sofisticado', 'Sofisticado', 'Cormorant, Georgia, serif', 'Montserrat, system-ui, sans-serif'],
  ['revista', 'De revista', '"Bodoni Moda", Georgia, serif', 'Jost, system-ui, sans-serif'],
  ['legivel', 'Fácil de ler', '"Crimson Pro", Georgia, serif', '"Atkinson Hyperlegible", system-ui, sans-serif'],
  ['amigavel', 'Amigável', 'Fredoka, system-ui, sans-serif', 'Nunito, system-ui, sans-serif'],
  ['leve', 'Leve', 'Nunito, system-ui, sans-serif', '"DM Sans", system-ui, sans-serif'],
  ['moderno', 'Moderno', 'Outfit, system-ui, sans-serif', '"Work Sans", system-ui, sans-serif'],
  ['atual', 'Atual', '"Plus Jakarta Sans", system-ui, sans-serif', '"Plus Jakarta Sans", system-ui, sans-serif'],
  ['geometrico', 'Geométrico', '"Space Grotesk", system-ui, sans-serif', '"DM Sans", system-ui, sans-serif'],
  ['arrojado', 'Arrojado', 'Syne, system-ui, sans-serif', 'Manrope, system-ui, sans-serif'],
  ['manuscrito', 'Escrito à mão', 'Caveat, cursive', 'Quicksand, system-ui, sans-serif'],
  ['retro', 'Retrô', 'Calistoga, Georgia, serif', 'Inter, system-ui, sans-serif'],
].map(([id, nome, titulo, texto]) => ({ id, nome, titulo, texto }));

// ---------- jeitos do realce, movimento e textura (mesmas listas de src/site-consultorio.js) ----------
const REALCES_SITE = [['cor', 'Só a cor'], ['grifo', 'Marca-texto'], ['sublinhado', 'Sublinhado'], ['circulo', 'Circulado']];
const ENTRADAS_SITE = [[null, 'Nenhum'], ['subir', 'Subir'], ['surgir', 'Surgir'], ['zoom', 'Zoom'], ['esquerda', 'Da esquerda'], ['direita', 'Da direita'], ['desfoque', 'Desfoque']];
const PASSAR_SITE = [[null, 'Nada'], ['levantar', 'Levantar'], ['crescer', 'Crescer'], ['brilho', 'Brilho'], ['girar', 'Girar']];
const CONTINUO_SITE = [[null, 'Parado'], ['flutuar', 'Flutuar'], ['pulsar', 'Pulsar'], ['balancar', 'Balançar'], ['girar', 'Girar devagar']];
const TEXTO_ENTRADA_SITE = [[null, 'Inteiro'], ['palavras', 'Palavra a palavra'], ['letras', 'Letra a letra']];
const TEXTURAS_SITE = [[null, 'Nenhuma'], ['pontos', 'Pontos'], ['grade', 'Grade'], ['linhas', 'Linhas'], ['granulado', 'Granulado']];

// ---------- ícones (public/icones: Lucide + dicionário de busca em português) ----------
let iconesSite = null;
const carregarIconesSite = () => (iconesSite ??= Promise.all([
  fetch('/icones/lucide.json').then((r) => { if (!r.ok) throw new Error('Não foi possível carregar os ícones.'); return r.json(); }),
  fetch('/icones/busca-pt.json').then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
]).then(([lib, raw]) => {
  const tirar = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const dic = Object.fromEntries(Object.entries(raw).map(([k, v]) => [tirar(k.replace(/_/g, ' ')), String(v).split(/\s+/)]));
  return { lista: lib.icons.map(([nome, tags, svg]) => ({ nome, busca: `${nome} ${tags}`.toLowerCase(), svg })), mapa: new Map(lib.icons.map(([n, , s]) => [n, s])), dic, tirar };
}).catch((e) => { iconesSite = null; throw e; }));
// cada palavra da busca vira os termos em inglês equivalentes (e o começo da palavra também vale: "frut" → fruta)
function buscarIconesSite(base, q) {
  const texto = base.tirar(q);
  if (!texto) return base.lista;
  const chaves = Object.keys(base.dic);
  const grupos = texto.split(/\s+/).filter(Boolean).map((w) => {
    const termos = new Set([w, ...(base.dic[w] || [])]);
    if (w.length >= 3) for (const k of chaves) if (k.startsWith(w)) base.dic[k].forEach((t) => termos.add(t));
    return [...termos];
  });
  return base.lista.filter((ic) => grupos.every((g) => g.some((t) => ic.busca.includes(t))));
}
// SVG montado só com elementos e atributos de desenho (o mesmo filtro do pagina.js)
const SVG_NS_SITE = 'http://www.w3.org/2000/svg';
function svgIconeSite(texto, traco = 1.8, tamanho = 24) {
  const doc = new DOMParser().parseFromString(`<svg xmlns="${SVG_NS_SITE}">${String(texto || '')}</svg>`, 'image/svg+xml');
  const svg = document.createElementNS(SVG_NS_SITE, 'svg');
  for (const [k, v] of [['viewBox', '0 0 24 24'], ['width', tamanho], ['height', tamanho], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', traco], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round'], ['aria-hidden', 'true']]) svg.setAttribute(k, String(v));
  if (doc.querySelector('parsererror')) return svg;
  const tags = new Set(['path', 'circle', 'rect', 'line', 'ellipse', 'polyline', 'polygon']);
  const atributos = new Set(['d', 'cx', 'cy', 'r', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'width', 'height', 'rx', 'ry', 'points', 'fill']);
  for (const no of doc.documentElement.children) {
    if (!tags.has(no.localName)) continue;
    const x = document.createElementNS(SVG_NS_SITE, no.localName);
    for (const at of no.attributes) if (atributos.has(at.name) && (at.name !== 'fill' || /^(none|currentColor)$/.test(at.value))) x.setAttribute(at.name, at.value);
    svg.append(x);
  }
  return svg;
}
// janela de escolha: busca em português, até 240 resultados de cada vez; devolve { nome, svg } ou null
function escolherIconeSite(atual = null) {
  return new Promise((concluir) => {
    const campo = h('input.ed-icones-busca', { type: 'search', placeholder: 'Buscar: maçã, água, coração, agenda…', 'aria-label': 'Buscar ícone' });
    const grade = h('div.ed-icones-grade', { role: 'listbox', 'aria-label': 'Ícones' });
    const contagem = h('p.ed-dica');
    const fechar = (valor) => { fundo.remove(); document.removeEventListener('keydown', tecla, true); concluir(valor); };
    const tecla = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fechar(null); } };
    const caixa = h('div.ed-modal', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Escolher ícone' },
      h('div.ed-modal-cab', {}, h('b', { texto: 'Escolher ícone' }), h('button.icone-btn', { type: 'button', 'aria-label': 'Fechar', title: 'Fechar', texto: '×', onclick: () => fechar(null) })),
      campo, contagem, grade);
    const fundo = h('div.ed-modal-fundo', { onclick: (e) => { if (e.target === fundo) fechar(null); } }, caixa);
    document.body.append(fundo);
    document.addEventListener('keydown', tecla, true);
    contagem.textContent = 'Carregando os ícones…';
    carregarIconesSite().then((base) => {
      let vez = 0;
      const desenhar = () => {
        const achados = buscarIconesSite(base, campo.value);
        contagem.textContent = achados.length ? `${achados.length} ${achados.length === 1 ? 'ícone' : 'ícones'}${achados.length > 240 ? ' (mostrando 240: refine a busca)' : ''}` : 'Nenhum ícone com esse nome. Tente outra palavra.';
        const v = ++vez;
        grade.replaceChildren(...achados.slice(0, 240).map((ic) => h(`button.ed-icone-opcao${ic.nome === atual ? '.atual' : ''}`, {
          type: 'button', role: 'option', title: ic.nome, 'aria-label': ic.nome, onclick: () => fechar({ nome: ic.nome, svg: ic.svg }),
        }, svgIconeSite(ic.svg, 1.8, 26))));
        return v;
      };
      let timer = 0;
      campo.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(desenhar, 120); });
      desenhar();
    }).catch((e) => { contagem.textContent = e.message; });
    campo.focus();
  });
}

// ---------- revisão de acabamento (o que deixa a página com cara de feita às pressas, nos blocos do Ervo) ----------
// Cada achado: { id, nivel, titulo, porque, rotulo?, itens: [{ bloco, camada, amostra }] }. corrigirRevisaoSite()
// refaz a revisão na hora e corrige no rascunho (o editor chama dentro do mudar(), então dá para desfazer).
const L_SITE = '(?<![\\p{L}\\p{N}])', R_SITE = '(?![\\p{L}\\p{N}])';
const rxSite = (s) => new RegExp(`${L_SITE}${s}${R_SITE}`, 'iu');
const REGRAS_TEXTO_SITE = [
  { id: 'promessa', nivel: 'alto', titulo: 'Promessa de resultado',
    porque: 'Frases como "perca 10 kg em 30 dias", "resultado garantido" ou "antes e depois" podem ir contra as regras de divulgação do Código de Ética e Disciplina do Nutricionista. Confira antes de publicar.',
    teste: rxSite('(?:perca\\s+\\d+|emagre[çc]a\\s+\\d+|\\d+\\s*(?:kg|quilos)\\s+em\\s+\\d+|resultados?\\s+garantid\\w*|garantia\\s+de\\s+resultado|antes\\s+e\\s+depois|sem\\s+dieta|emagre\\w*\\s+r[áa]pid\\w*|milagr\\w+|detox\\s+milagros\\w*|secar\\s+a\\s+barriga)') },
  { id: 'propaganda', nivel: 'alto', titulo: 'Palavra de propaganda vazia',
    porque: 'Revolucionário, inovador, próximo nível, potencialize, sem esforço… Troque por um fato que dá para conferir.',
    teste: rxSite('(?:revolucion[áa]ri\\w*|revolucione|transformador\\w*|desbloqu\\w+|potencial\\s+m[áa]ximo|nunca\\s+foi\\s+t[ãa]o|no\\s+mundo\\s+de\\s+hoje|jornada\\s+de\\s+(?:sucesso|transforma\\w+)|descubra\\s+o\\s+(?:poder|segredo)|de\\s+outro\\s+n[íi]vel|pr[óo]ximo\\s+n[íi]vel|sem\\s+esfor[çc]o|solu[çc][ãa]o\\s+completa|inovador\\w*|de\\s+ponta|potencialize|alavanc\\w+)') },
  { id: 'negacao', nivel: 'medio', titulo: '"Não é só X, é Y"', porque: 'Frase que se define pelo que não é. Diga direto o que é.',
    teste: rxSite('(?:n[ãa]o\\s+(?:é|s[ãa]o)\\s+(?:apenas|s[óo]|somente)|n[ãa]o\\s+se\\s+trata\\s+de|mais\\s+(?:do\\s+)?que\\s+(?:apenas|s[óo]|um\\s+simples))') },
  { id: 'guru', nivel: 'baixo', titulo: 'Abertura de guru ("Imagine se…", "Prepare-se")', porque: 'Comece pelo fato, sem aquecimento.',
    teste: rxSite('(?:imagine\\s+(?:que|se|s[óo])|e\\s+se\\s+eu\\s+te\\s+dissesse|prepare-se|chegou\\s+a\\s+hora|j[áa]\\s+parou\\s+pra\\s+pensar)') },
  { id: 'urgencia', nivel: 'medio', titulo: 'Urgência genérica', porque: '"Últimas vagas", "só hoje": se a escassez é real, diga o número e a data.',
    teste: rxSite('(?:[úu]ltimas\\s+vagas|vagas\\s+limitadas|[úu]ltima\\s+chance|n[ãa]o\\s+perca\\s+(?:essa|a)\\s+chance|por\\s+tempo\\s+limitado|s[óo]\\s+hoje|corra)') },
  { id: 'prova', nivel: 'medio', titulo: 'Número sem fonte', porque: '"+10.000 pacientes", "99%": só deixe se for verdade e der para comprovar.',
    teste: /(?:\+|mais de\s+)\s?[\d.,]+\s?(?:mil|k)?\+?\s+(?:clientes|pacientes|pessoas|alunos|vidas)|99[,.]9+\s?%|100\s?%\s+(?:de\s+)?(?:sucesso|garantid)/i },
  { id: 'exemplo', nivel: 'alto', titulo: 'Texto de exemplo esquecido', porque: 'Ainda tem texto de exemplo na página. Troque pelo seu antes de publicar.',
    teste: /lorem ipsum|john doe|jane doe|\bacme\b|contato@exemplo\.com|rua exemplo|\(11\) 90000-0000/i },
  { id: 'emoji', nivel: 'baixo', titulo: 'Emoji como enfeite', porque: 'Emoji em título, lista e botão deixa a página com cara de rascunho. Use os ícones do editor.', rotulo: 'Tirar os emojis',
    teste: /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}\u{2B50}\u{2705}\u{274C}]/u,
    trocar: (t) => t.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}\u{2B50}\u{2705}\u{274C}]\u{FE0F}?/gu, '').replace(/ {2,}/g, ' ').trim() },
  { id: 'travessao', nivel: 'baixo', titulo: 'Travessão (—) no meio da frase', porque: 'O travessão em toda frase virou assinatura de texto feito por IA. Vírgula, ponto ou dois-pontos resolvem.', rotulo: 'Trocar por vírgula',
    teste: /\S\s+[—–]\s+\S/u, trocar: (t) => t.replace(/\s+[—–]\s+/gu, ', ') },
  { id: 'pontinhos', nivel: 'baixo', titulo: 'Corrente de pontinhos ( · · · )', porque: 'Três ou mais "·" na mesma linha viram ruído.', rotulo: 'Trocar por vírgulas',
    teste: /·[^·\n]*·[^·\n]*·/u, trocar: (t) => t.replace(/\s*·\s*/gu, ', ').replace(/^,\s*|,\s*$/g, '') },
];
const BOTAO_GENERICO_SITE = /^(saiba mais|clique aqui|veja mais|leia mais|ver mais|confira|acesse|enviar)\s*[→›>»]?$/i;
// textos revisados; endereço, horários, preço e afins ficam de fora (o "–" do endereço, por exemplo, é o formato certo)
const CAMPOS_TEXTO_SITE = new Set(['titulo', 'subtitulo', 'selo', 'texto', 'introducao', 'observacao', 'chamada', 'botao', 'coluna_a', 'coluna_b', 'autor']);
const CAMPOS_FORA_SITE = new Set(['icone', 'modalidade', 'endereco', 'horarios', 'local', 'ano', 'preco', 'periodo', 'registro', 'valor']);

// textos da página, com o caminho para corrigir: { bloco, camada, obj, chave, texto, botao }
function textosDaPaginaSite(pagina) {
  const out = [];
  for (const b of pagina.blocos || []) {
    if (b.oculto) continue;
    for (const k of Object.keys(b)) if (CAMPOS_TEXTO_SITE.has(k) && typeof b[k] === 'string' && b[k]) out.push({ bloco: b.id, camada: null, obj: b, chave: k, texto: b[k], botao: k === 'botao' });
    for (const it of b.itens || []) for (const [k, v] of Object.entries(it)) if (typeof v === 'string' && v && !CAMPOS_FORA_SITE.has(k)) out.push({ bloco: b.id, camada: null, obj: it, chave: k, texto: v, botao: k === 'botao' });
    for (const cam of b.camadas || []) if (!cam.oculto && (cam.tipo === 'texto' || cam.tipo === 'botao') && cam.texto) out.push({ bloco: b.id, camada: cam.id, obj: cam, chave: 'texto', texto: cam.texto, botao: cam.tipo === 'botao', cam });
  }
  return out;
}
const amostraSite = (t) => { const s = String(t).replace(/\*/g, '').replace(/\s+/g, ' ').trim(); return s.length > 70 ? `${s.slice(0, 68)}…` : s; };

// ctx: { cor(v) → #rrggbb (cor do visual ou fixa), temZap }
function revisarPaginaSite(pagina, ctx) {
  const achados = [];
  const add = (regra, itens) => { if (itens.length) achados.push({ ...regra, itens }); };
  const textos = textosDaPaginaSite(pagina);
  for (const r of REGRAS_TEXTO_SITE) {
    add({ id: r.id, nivel: r.nivel, titulo: r.titulo, porque: r.porque, rotulo: r.trocar ? r.rotulo : null },
      textos.filter((t) => r.teste.test(t.texto)).map((t) => ({ bloco: t.bloco, camada: t.camada, amostra: amostraSite(t.texto) })));
  }
  add({ id: 'botao-generico', nivel: 'medio', titulo: 'Botão genérico ("Saiba mais", "Clique aqui")', porque: 'O botão deve dizer o que acontece: "Agendar pelo WhatsApp", "Ver os planos".' },
    textos.filter((t) => t.botao && BOTAO_GENERICO_SITE.test(t.texto.trim())).map((t) => ({ bloco: t.bloco, camada: t.camada, amostra: t.texto })));

  const camadas = (pagina.blocos || []).filter((b) => !b.oculto).flatMap((b) => (b.camadas || []).filter((c) => !c.oculto).map((c) => ({ b, c })));
  const it = ({ b, c }, amostra) => ({ bloco: b.id, camada: c.id, amostra });
  add({ id: 'maiusculas', nivel: 'medio', titulo: 'Parágrafo inteiro em MAIÚSCULAS', porque: 'Maiúsculas cansam a leitura. Ficam bem só em rótulos curtos.', rotulo: 'Letra normal' },
    camadas.filter(({ c }) => c.tipo === 'texto' && c.maiusculas && String(c.texto || '').length > 60).map((x) => it(x, amostraSite(x.c.texto))));
  add({ id: 'espremido', nivel: 'medio', titulo: 'Título com letras espremidas', porque: 'Espaço entre letras apertado demais faz as letras encostarem.', rotulo: 'Espaço normal' },
    camadas.filter(({ c }) => c.tipo === 'texto' && (c.espacamento || 0) < -2).map((x) => it(x, amostraSite(x.c.texto))));
  add({ id: 'espacado', nivel: 'baixo', titulo: 'Parágrafo com letras espaçadas', porque: 'Espaçar letras ajuda em rótulos curtos, mas atrapalha texto corrido.', rotulo: 'Espaço normal' },
    camadas.filter(({ c }) => c.tipo === 'texto' && (c.espacamento || 0) > 4 && String(c.texto || '').length > 60).map((x) => it(x, amostraSite(x.c.texto))));
  add({ id: 'mono', nivel: 'baixo', titulo: 'Texto corrido em fonte de código', porque: 'Fonte monoespaçada é para números e rótulos. Em parágrafo, fica com cara de terminal.', rotulo: 'Fonte do texto' },
    camadas.filter(({ c }) => c.tipo === 'texto' && c.fonte === 'mono' && String(c.texto || '').length > 60).map((x) => it(x, amostraSite(x.c.texto))));
  add({ id: 'bolha', nivel: 'baixo', titulo: 'Bolha borrada de enfeite', porque: 'Formas coloridas muito desfocadas no fundo não dizem nada sobre o seu trabalho.', rotulo: 'Esconder a bolha' },
    camadas.filter(({ c }) => c.tipo === 'forma' && (c.desfoque || 0) >= 30 && vivaSite(ctx.cor(c.preenchimento?.cor1 || 'marca'))).map((x) => it(x, x.c.nome || 'forma desfocada')));
  const roxo = (v) => { const hx = ctx.cor(v); if (!/^#[0-9a-f]{6}$/i.test(hx)) return false; const [r, g, bb] = rgbSite(hx); const mx = Math.max(r, g, bb), mn = Math.min(r, g, bb); if (mx - mn < 40) return false;
    let hue = mx === r ? ((g - bb) / (mx - mn)) % 6 : mx === g ? (bb - r) / (mx - mn) + 2 : (r - g) / (mx - mn) + 4; hue = (hue * 60 + 360) % 360; return hue >= 245 && hue <= 300; };
  const degradeRoxo = (p) => p && p.tipo === 'gradiente' && (roxo(p.cor1) || roxo(p.cor2));
  add({ id: 'roxo', nivel: 'medio', titulo: 'Degradê roxo / azul-violeta', porque: 'O degradê roxo é o "padrão de fábrica" de página feita por IA. A cor deve sair da sua marca.', rotulo: 'Cor lisa' },
    [...(pagina.blocos || []).filter((b) => !b.oculto && degradeRoxo(b.fundo)).map((b) => ({ bloco: b.id, camada: null, amostra: 'fundo do bloco' })),
      ...camadas.filter(({ c }) => degradeRoxo(c.preenchimento) || degradeRoxo(c.fundo)).map((x) => it(x, x.c.nome || 'forma'))]);
  const continuos = camadas.filter(({ c }) => c.continuo);
  add({ id: 'movimento', nivel: 'medio', titulo: 'Coisa demais mexendo sem parar', porque: 'Mais de três partes em movimento contínuo (ou um texto que não para) roubam a atenção do que importa.', rotulo: 'Parar os excessos' },
    continuos.length > 3 || continuos.some(({ c }) => c.tipo === 'texto' || c.tipo === 'botao') ? continuos.map((x) => it(x, x.c.nome || (x.c.tipo === 'icone' ? `ícone ${x.c.icone}` : amostraSite(x.c.texto || x.c.tipo)))) : []);

  // contraste: textos com cor escolhida, sobre o fundo da camada ou do bloco (ícones são enfeite: ficam de fora)
  const fundoDoBloco = (b) => {
    if (b.fundo && (b.fundo.tipo === 'cor' || b.fundo.tipo === 'gradiente')) return ctx.cor(b.fundo.cor1);
    if (b.fundo?.tipo === 'imagem') return null; // foto: não dá para saber
    if (b.estilo?.fundo === 'marca') return ctx.cor('marca');
    if (b.estilo?.fundo === 'suave') return ctx.cor('suave');
    if (b.estilo?.fundo === 'escuro') return null;
    return b.tipo === 'livre' || b.estilo?.fundo === 'claro' || !b.estilo?.fundo ? ctx.cor('fundo') : null;
  };
  const ruins = [];
  for (const x of camadas) {
    const { b, c } = x;
    if (c.tipo !== 'texto' || c.cor == null || c.nivel === 'fundo') continue;
    const fundo = c.fundo && c.fundo.tipo === 'cor' ? ctx.cor(c.fundo.cor1) : fundoDoBloco(b);
    const cor = ctx.cor(c.cor);
    if (!fundo || !/^#[0-9a-f]{6}$/i.test(fundo) || !/^#[0-9a-f]{6}$/i.test(cor)) continue;
    const alvo = c.tipo === 'icone' || (c.tamanho || 24) >= 24 ? 3 : 4.5;
    if (contrasteSite(cor, fundo) < alvo) ruins.push({ ...it(x, c.tipo === 'icone' ? `ícone ${c.icone}` : amostraSite(c.texto)), _fundo: fundo, _alvo: alvo });
  }
  if (pagina.cores && contrasteSite(pagina.cores.marca, '#ffffff') < 4.5) ruins.push({ bloco: null, camada: null, amostra: 'cor principal da paleta (texto branco dos botões)', _paleta: true });
  add({ id: 'contraste', nivel: 'alto', titulo: 'Texto difícil de ler (pouco contraste)', porque: 'Cor clara em fundo claro (ou escura em fundo escuro) some no celular, no sol e para quem enxerga menos.', rotulo: 'Ajustar a cor' }, ruins);

  // agendar: sem nenhum botão de WhatsApp na página, ou com botões mas sem número cadastrado
  const blocos = (pagina.blocos || []).filter((b) => !b.oculto);
  const temBotaoZap = blocos.some((b) => (b.tipo === 'destaque' && b.mostrar_whatsapp !== false) || (b.tipo === 'chamada' && b.acao !== 'portal') || b.tipo === 'planos' || (b.tipo === 'paraquem' && b.chamada))
    || camadas.some(({ c }) => c.tipo === 'botao' && c.acao === 'whatsapp');
  if (!temBotaoZap) add({ id: 'sem-agendar', nivel: 'medio', titulo: 'Nenhum botão para agendar', porque: 'A página não tem botão de WhatsApp. Ponha uma Chamada ou ligue o botão no Destaque.' }, [{ bloco: null, camada: null, amostra: 'página inteira' }]);
  else if (!ctx.temZap) add({ id: 'sem-numero', nivel: 'alto', titulo: 'WhatsApp não cadastrado', porque: 'Os botões de agendar só aparecem com o WhatsApp em Configurações › Dados do consultório.' }, [{ bloco: null, camada: null, amostra: 'Dados do consultório' }]);
  const destaque = blocos.find((b) => b.tipo === 'destaque');
  if (destaque && String(destaque.titulo || '').replace(/\*/g, '').length > 90) add({ id: 'titulo-longo', nivel: 'baixo', titulo: 'Frase principal longa', porque: 'O título do destaque é lido em 3 segundos: até umas 12 palavras. O resto vai no texto de apoio.' }, [{ bloco: destaque.id, camada: null, amostra: amostraSite(destaque.titulo) }]);

  const ordem = { alto: 0, medio: 1, baixo: 2 };
  return achados.sort((a, b) => ordem[a.nivel] - ordem[b.nivel]);
}
// corrige uma regra (todos os itens, ou só o de uma camada/bloco) no próprio rascunho; devolve quantos mudou
function corrigirRevisaoSite(pagina, ctx, regraId, so = null) {
  let n = 0;
  const vale = (x) => !so || (x.bloco === so.bloco && (x.camada || null) === (so.camada || null));
  const regraTexto = REGRAS_TEXTO_SITE.find((r) => r.id === regraId && r.trocar);
  if (regraTexto) {
    for (const t of textosDaPaginaSite(pagina)) if (regraTexto.teste.test(t.texto) && vale(t)) { t.obj[t.chave] = regraTexto.trocar(t.texto); n++; }
    return n;
  }
  const blocoDe = (id) => (pagina.blocos || []).find((b) => b.id === id);
  const camadaDe = (b, id) => b?.camadas?.find((c) => c.id === id);
  const achado = revisarPaginaSite(pagina, ctx).find((a) => a.id === regraId);
  if (!achado) return 0;
  const continuosVistos = [];
  for (const x of achado.itens.filter(vale)) {
    const b = blocoDe(x.bloco), c = camadaDe(b, x.camada);
    if (regraId === 'maiusculas' && c) { c.maiusculas = false; n++; }
    else if ((regraId === 'espremido' || regraId === 'espacado') && c) { c.espacamento = 0; n++; }
    else if (regraId === 'mono' && c) { c.fonte = 'padrao'; n++; }
    else if (regraId === 'bolha' && c) { c.oculto = true; n++; }
    else if (regraId === 'roxo') {
      for (const p of [c ? c.preenchimento : b?.fundo, c?.fundo]) if (p && p.tipo === 'gradiente') { p.tipo = 'cor'; p.cor1 = 'marca'; n++; }
    } else if (regraId === 'movimento' && c) {
      if (c.tipo === 'texto' || c.tipo === 'botao' || continuosVistos.length >= 3) { delete c.continuo; n++; } else continuosVistos.push(c);
    } else if (regraId === 'contraste') {
      if (x._paleta) { pagina.cores.marca = corLegivelSite(pagina.cores.marca, '#ffffff', 4.5); n++; }
      else if (c) { c.cor = corLegivelSite(ctx.cor(c.cor), x._fundo, x._alvo); n++; }
    }
  }
  return n;
}
