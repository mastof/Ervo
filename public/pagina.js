// Página própria do consultório: lê /api/publico/site e desenha os BLOCOS na ordem escolhida pela nutricionista
// (destaque, sobre, serviços, depoimentos, perguntas, números, galeria, texto, chamada, passos, contato).
// ?previa=1 mostra a página da conta logada mesmo antes de publicar (aberta pela tela "Página do consultório").
// ?previa=1&editor=1: é o "palco" do editor visual. A página recebe o rascunho por postMessage e se redesenha, e
// cada texto vem marcado (data-campo) com o texto de ajuda quando está vazio; o pagina-construtor.js deixa
// selecionar, arrastar, redimensionar e editar ali mesmo.
(async () => {
  const $ = (id) => document.getElementById(id);
  const parametros = new URLSearchParams(location.search);
  const previa = parametros.get('previa') === '1';
  const noEditor = previa && parametros.get('editor') === '1';
  const el = (tag, attrs = {}, ...filhos) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'texto') e.textContent = v; else if (k === 'classe') e.className = v; else e.setAttribute(k, v === true ? '' : v);
    }
    e.append(...filhos.flat().filter((f) => f != null && f !== false));
    return e;
  };
  const mostrar = (id, sim = true) => { $(id).hidden = !sim; };
  const digitos = (t) => String(t || '').replace(/\D/g, '');
  // número brasileiro sem DDI ganha o 55 (wa.me precisa do número completo)
  const numeroZap = (t) => { const d = digitos(t); return d.length === 10 || d.length === 11 ? `55${d}` : d; };
  const comProtocolo = (u) => (/^https?:\/\//i.test(u) ? u : `https://${u}`);
  const paragrafos = (t) => String(t || '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map((p) => el('p', { texto: p }));
  const perfilInstagram = (t) => String(t || '').replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/\/$/, '');

  let r;
  try {
    r = await fetch(`/api/publico/site${previa ? '?previa=1' : ''}`, { cache: 'no-store' });
  } catch { r = null; }
  const d = r && r.ok ? await r.json().catch(() => null) : null;
  $('pg-conteudo').removeAttribute('aria-busy');
  if (!d) {
    mostrar('pg-conteudo', false);
    mostrar('pg-vazio');
    if (previa && r?.status === 401) $('pg-vazio').querySelector('p').textContent = 'Entre no sistema para ver a prévia da página.';
    return;
  }

  const c = d.consultorio;
  const nome = c.nome || c.nutricionista || 'Consultório de nutrição';
  document.title = c.nutricionista && c.nome && c.nome !== c.nutricionista ? `${c.nome} · ${c.nutricionista}` : nome;

  // equipe logada desta conta: o topo leva ao sistema (no endereço do consultório a raiz é o site; o sistema fica em /sistema)
  if (d.equipe) { const eq = $('pg-equipe'); eq.textContent = 'Abrir o sistema'; eq.href = '/sistema'; eq.className = 'pg-btn pg-btn-cheio'; }

  // prévia em outra aba: faixas no topo dizendo se já está no ar (dentro do editor não: o editor tem a própria barra)
  if (d.previa && !noEditor) {
    $('pg-construcao').hidden = false;
    const f = $('pg-previa');
    f.textContent = !d.disponivel ? 'Prévia · a página não está no ar (o plano da conta não inclui a página própria ou a assinatura venceu).'
      : d.publicado ? 'Prévia · esta página está no ar.' : 'Prévia · rascunho, ainda não publicado. Só você está vendo.';
    f.hidden = false;
  }

  // logo: no endereço do consultório vem da rota pública; na prévia pelo endereço principal, da conta logada
  const srcLogo = c.tem_logo ? `${d.previa ? '/api/consultorio/logo' : '/api/publico/logo'}?v=${encodeURIComponent(c.logo_versao ?? '')}` : null;
  if (srcLogo) { $('pg-logo').src = srcLogo; $('pg-logo').alt = `Logo ${nome}`; $('pg-logo').hidden = false; }
  $('pg-nome-topo').textContent = nome;
  $('pg-rodape-nome').textContent = `© ${new Date().getFullYear()} ${nome}${c.crn ? ` · ${c.crn}` : ''}`;
  if (d.portal) mostrar('pg-portal-topo');

  const srcImagem = (id) => (d.previa ? `/api/site/imagens/${id}` : `/api/publico/site/imagem/${id}`);
  // foto sem descrição própria leva o nome do consultório (leitor de tela e busca de imagens);
  // a do destaque (pg-hero-foto) aparece logo de cara: carrega primeiro, sem esperar a rolagem
  const imagem = (id, alt = '', classe = '') => {
    if (!id) return null;
    const principal = classe === 'pg-hero-foto';
    return el('img', { src: srcImagem(id), alt: alt || `Foto · ${nome}`, loading: principal ? 'eager' : 'lazy', fetchpriority: principal ? 'high' : null, decoding: 'async', classe });
  };
  const zap = c.whatsapp || c.telefone;
  const temZap = zap && numeroZap(zap).length >= 12;
  const linkZap = (pagina) => `https://wa.me/${numeroZap(zap)}?text=${encodeURIComponent(pagina.mensagem_whatsapp || 'Olá! Gostaria de agendar uma consulta.')}`;
  const botaoZap = (pagina, rotulo = 'Agendar pelo WhatsApp', classe = 'pg-btn pg-btn-cheio') => (temZap ? el('a', { classe, href: linkZap(pagina), target: '_blank', rel: 'noopener', texto: rotulo }) : null);
  const botaoPortal = (rotulo = 'Área do paciente', classe = 'pg-btn pg-btn-contorno') => (d.portal ? el('a', { classe, href: '/portal.html', texto: rotulo }) : null);
  // *palavra* no título vira destaque na cor (o resto continua texto puro: nada de HTML vindo do conteúdo)
  const comRealce = (t) => String(t || '').split(/\*([^*\n]+)\*/).map((parte, i) => (i % 2 ? el('span', { classe: 'pg-realce', texto: parte }) : parte)).filter((x) => x !== '');
  // tamanhos e aparência do bloco (degraus de src/site-consultorio.js › ESTILO_BLOCO), lidos pelo pagina.css
  const estiloDe = (b) => Object.fromEntries(Object.entries(b.estilo || {}).map(([k, v]) => [`data-${k}`, v]));
  const bloco = (b, classe, ...filhos) => el('section', { classe: `pg-bloco pg-b-${b.tipo} pg-b-${b.tipo}-${b.variante} ${classe || ''}`.trim(), 'data-bloco': b.id, ...estiloDe(b) }, ...filhos);

  // ---------- textos (editáveis no construtor) ----------
  // Fora do editor: só aparece o que tem conteúdo. No editor: todo campo aparece, com data-campo (e data-item nos itens
  // de listas), o valor cru em data-bruto (o *realce* sem formatação) e o texto de ajuda em data-ph quando está vazio.
  const ed = (campo, item, ph, valor) => (noEditor ? { 'data-campo': campo, 'data-item': item ?? null, 'data-ph': ph || '', 'data-bruto': valor || '' } : {});
  const tituloEd = (campo, nivel, valor, { ph = 'Título', padrao = '', item = null, classe = null } = {}) => {
    if (!noEditor) { const t = valor || padrao; return t ? el(nivel, { classe }, ...comRealce(t)) : null; }
    return el(nivel, { classe, ...ed(campo, item, padrao || ph, valor) }, ...comRealce(valor));
  };
  const textoEd = (campo, tag, valor, { classe = null, ph = 'Escreva aqui', item = null, varios = false } = {}) => {
    if (!noEditor) return !valor ? null : varios ? paragrafos(valor) : el(tag, { classe, texto: valor });
    return el(varios ? 'div' : tag, { classe: [classe, varios ? 'pg-ed-varios' : null].filter(Boolean).join(' ') || null, ...ed(campo, item, ph, valor), texto: valor });
  };
  // lista (serviços, depoimentos…): no editor, o construtor põe o "+ Adicionar" e o "×" de cada item por estas marcas
  const lista = (tag, classe, b, itens, desenharItem, rotulo) => el(tag, { classe, ...(noEditor ? { 'data-lista': '', 'data-rotulo': rotulo } : {}) },
    itens.map((x, i) => { const item = desenharItem(x, i); if (noEditor && item) item.dataset.indice = i; return item; }));
  // foto de um bloco: no editor, o lugar da foto aparece mesmo vazio (clicar nele escolhe a foto)
  const fotoEd = (b, classe, alt) => {
    const f = b.imagem ? imagem(b.imagem, alt, classe) : noEditor ? el('div', { classe: `${classe} pg-foto-vazia`, texto: 'Sua foto aqui' }) : null;
    if (f && noEditor) f.dataset.foto = 'imagem';
    return f;
  };

  // ---------- camadas livres e fundo do bloco (src/site-consultorio.js › limparCamada / limparFundo) ----------
  // Cada bloco pode ter textos, fotos, botões, galerias e formas soltos, na frente ou atrás do conteúdo. Ficam num
  // "palco" de até 1200 px centralizado no bloco: x, y e largura em %, altura em unidades da largura (não deformam);
  // letras, bordas e cantos escalam com a largura (pagina.css). No celular, o que é conteúdo fica um embaixo do outro.
  // Tudo vira estilo pelo style.setProperty, com valores conferidos aqui também (o rascunho do editor não passou no servidor).
  const CORES_TEMA = { marca: 'var(--marca)', acento: 'var(--acento, var(--marca))', tinta: 'var(--tinta)', fundo: 'var(--fundo)', superficie: 'var(--superficie)', suave: 'var(--suave)' };
  const corCss = (v, padrao = null) => (/^#[0-9a-f]{6}$/i.test(String(v || '')) ? v : CORES_TEMA[v] || padrao);
  const num = (v, min, max, padrao) => { const n = Number(v); return v != null && v !== '' && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : padrao; };
  const idOk = (v) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);
  const preenchimentoCss = (p) => (!p || p.tipo === 'nenhum' ? 'transparent'
    : p.tipo === 'gradiente' ? `linear-gradient(${num(p.angulo, 0, 360, 135)}deg, ${corCss(p.cor1, 'var(--marca)')}, ${corCss(p.cor2, 'var(--acento, var(--marca))')})`
      : corCss(p.cor1, 'var(--marca)'));
  const FONTES = { titulo: 'var(--fonte-titulo)', serifa: '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif',
    arredondada: '"Nunito", "Arial Rounded MT Bold", "Segoe UI Variable Display", system-ui, sans-serif', mono: 'ui-monospace, "Cascadia Mono", Consolas, monospace' };
  // formas: cantos (border-radius) ou recorte (clip-path), sempre em %, então acompanham o tamanho da camada
  const poligono = (pts) => `polygon(${pts.map(([x, y]) => `${x.toFixed(1)}% ${y.toFixed(1)}%`).join(', ')})`;
  const estrela = poligono(Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 21 : 50, ang = (i * 36 - 90) * Math.PI / 180; return [50 + r * Math.cos(ang), 50 + r * Math.sin(ang)]; }));
  const ondaPts = (base, sinal) => Array.from({ length: 25 }, (_, i) => [i / 24 * 100, base + sinal * Math.sin(i / 24 * Math.PI * 2) * 10]);
  const FORMAS = {
    retangulo: {}, circulo: { raio: '50%' }, anel: { raio: '50%' }, linha: {},
    blob1: { raio: '42% 58% 63% 37% / 41% 44% 56% 59%' }, blob2: { raio: '60% 40% 30% 70% / 60% 30% 70% 40%' }, blob3: { raio: '50% 50% 46% 54% / 62% 58% 42% 38%' },
    arco: { raio: '9999px 9999px 0 0' }, triangulo: { recorte: poligono([[50, 0], [100, 100], [0, 100]]) }, estrela: { recorte: estrela },
    onda: { recorte: poligono([...ondaPts(22, 1), [100, 100], [0, 100]]) }, onda2: { recorte: poligono([...ondaPts(22, 1), ...ondaPts(78, -1).reverse()]) },
  };
  const EMPILHA = ['texto', 'imagem', 'botao', 'galeria', 'icone']; // no celular, ficam um embaixo do outro (formas continuam soltas)
  // movimento: as mesmas listas de src/site-consultorio.js (MOVIMENTOS_*)
  const MOV = { entrada: ['subir', 'surgir', 'zoom', 'esquerda', 'direita', 'desfoque'], passar: ['levantar', 'crescer', 'brilho', 'girar'],
    continuo: ['flutuar', 'pulsar', 'balancar', 'girar'], texto: ['palavras', 'letras'] };

  function camadaEl(cm, pagina, ordem) {
    const t = cm.tipo;
    const e = el('div', { classe: `pg-camada pg-c-${t}${cm.celular === 'ocultar' ? ' pg-c-sem-celular' : ''}${noEditor && cm.travado ? ' pg-c-travada' : ''}`,
      'aria-hidden': t === 'forma' ? 'true' : null, ...(noEditor ? { 'data-camada': cm.id, 'data-ctipo': t } : {}) });
    const v = (k, val) => e.style.setProperty(k, String(val));
    const x = num(cm.x, -50, 150, 10), l = num(cm.l, 1, 200, 30);
    v('--x', x); v('--y', num(cm.y, -50, 150, 10)); v('--l', l); v('--a', num(cm.a, 1, 300, 20));
    v('--rot', num(cm.rot, -180, 180, 0)); v('--op', num(cm.opacidade, 0, 100, 100) / 100); v('--ordem', ordem);
    const meio = x + l / 2; // de que lado fica, para o alinhamento quando empilha no celular
    e.dataset.lado = Math.abs(meio - 50) < 12 ? 'centro' : meio > 50 ? 'direita' : 'esquerda';
    // movimento (só nomes conhecidos; o pagina.css desenha e o ligarMovimento() dispara quando aparece na tela)
    if (MOV.entrada.includes(cm.entrada)) { e.dataset.entrada = cm.entrada; v('--atraso', `${num(cm.atraso, 0, 3000, 0)}ms`); }
    if (MOV.passar.includes(cm.passar)) e.dataset.passar = cm.passar;
    if (MOV.continuo.includes(cm.continuo)) e.dataset.continuo = cm.continuo;
    if (t === 'texto' && MOV.texto.includes(cm.texto_entrada)) e.dataset.textoEntrada = cm.texto_entrada;
    if (t === 'texto') {
      if (!cm.texto && !noEditor) return null;
      v('--tam', num(cm.tamanho, 8, 160, 24)); v('--esp', num(cm.espacamento, -5, 30, 0)); v('--mg', num(cm.margem, 0, 80, 0)); v('--raio', num(cm.raio, 0, 100, 0));
      e.style.fontWeight = ['400', '500', '600', '700', '800'].includes(String(cm.peso)) ? String(cm.peso) : '600';
      if (FONTES[cm.fonte]) e.style.fontFamily = FONTES[cm.fonte];
      if (corCss(cm.cor)) e.style.color = corCss(cm.cor);
      e.style.textAlign = { centro: 'center', direita: 'right' }[cm.alinhar] || 'left';
      e.style.lineHeight = String(num(cm.linha, 0.8, 3, 1.3));
      if (cm.maiusculas) e.style.textTransform = 'uppercase';
      if (cm.fundo && cm.fundo.tipo && cm.fundo.tipo !== 'nenhum') e.style.background = preenchimentoCss(cm.fundo);
      e.append(el('div', { classe: 'pg-c-txt', ...(noEditor ? { 'data-bruto': cm.texto || '', 'data-ph': 'Clique duas vezes para escrever' } : {}) }, ...comRealce(cm.texto)));
    } else if (t === 'imagem') {
      const id = idOk(cm.imagem);
      if (!id && !noEditor) return null;
      v('--raio', num(cm.raio, 0, 50, 12)); v('--borda', num(cm.borda, 0, 30, 0)); e.style.setProperty('--borda-cor', corCss(cm.borda_cor, '#ffffff'));
      if (cm.sombra) e.classList.add('pg-c-sombra');
      const img = id ? el('img', { src: srcImagem(id), alt: cm.nome || '', loading: 'lazy', decoding: 'async' }) : el('div', { classe: 'pg-foto-vazia', texto: 'Sua foto aqui' });
      if (id) img.style.objectFit = cm.ajuste === 'conter' ? 'contain' : 'cover';
      e.append(img);
    } else if (t === 'forma') {
      const f = FORMAS[cm.forma] ? cm.forma : 'retangulo';
      e.classList.add(`pg-f-${f}`);
      const corpo = el('span', { classe: 'pg-c-corpo' });
      corpo.style.background = preenchimentoCss(cm.preenchimento || { tipo: 'cor', cor1: 'marca' });
      if (FORMAS[f].raio) corpo.style.borderRadius = FORMAS[f].raio;
      if (f === 'retangulo') corpo.style.borderRadius = `${num(cm.raio, 0, 50, 0)}%`;
      if (FORMAS[f].recorte) corpo.style.clipPath = FORMAS[f].recorte;
      const borda = num(cm.borda, 0, 30, 0);
      v('--borda', FORMAS[f].recorte ? 0 : borda); e.style.setProperty('--borda-cor', corCss(cm.borda_cor, '#ffffff'));
      v('--grossura', borda || (f === 'anel' ? 8 : 4)); // anel e linha: a "borda" é a espessura
      if (num(cm.desfoque, 0, 60, 0)) v('--desfoque', num(cm.desfoque, 0, 60, 0));
      e.append(corpo);
    } else if (t === 'botao') {
      let href = null, fora = false;
      if (cm.acao === 'whatsapp' && temZap) { href = linkZap(pagina); fora = true; }
      else if (cm.acao === 'portal' && d.portal) href = '/portal.html';
      else if (cm.acao === 'link' && /^https?:\/\/[^\s<>"'`]+$/i.test(cm.link || '')) { href = cm.link; fora = true; }
      if (!href && !noEditor) return null;
      const estilo = ['cheio', 'contorno', 'claro'].includes(cm.estilo) ? cm.estilo : 'cheio';
      const a = el('a', { classe: `pg-btn pg-c-btn pg-c-btn-${estilo}`, href: href || '#', ...(fora ? { target: '_blank', rel: 'noopener' } : {}), texto: cm.texto || (noEditor ? '' : 'Saiba mais') });
      if (noEditor) Object.assign(a.dataset, { bruto: cm.texto || '', ph: 'Texto do botão' });
      v('--tam', num(cm.tamanho, 10, 40, 16)); v('--raio', num(cm.raio, 0, 40, 12));
      if (corCss(cm.cor)) e.style.setProperty('--btn-cor', corCss(cm.cor));
      e.append(a);
    } else if (t === 'galeria') {
      const ids = (Array.isArray(cm.imagens) ? cm.imagens : []).map(idOk).filter(Boolean).slice(0, 12);
      if (!ids.length && !noEditor) return null;
      v('--cols', num(cm.colunas, 1, 4, 3)); v('--gap', num(cm.espaco, 0, 40, 8)); v('--raio', num(cm.raio, 0, 40, 8));
      e.append(el('div', { classe: 'pg-c-grade' }, ids.length ? ids.map((id) => (noEditor ? el('figure', {}, imagem(id))
        : el('a', { href: srcImagem(id), target: '_blank', rel: 'noopener', 'aria-label': 'Abrir a imagem' }, imagem(id))))
        : el('div', { classe: 'pg-foto-vazia', texto: 'Galeria: adicione fotos' })));
    } else if (t === 'icone') {
      const svg = svgDoIcone(cm.svg, num(cm.traco, 0.5, 3, 1.8));
      if (!svg) return null;
      if (corCss(cm.cor)) e.style.color = corCss(cm.cor);
      if (cm.fundo && cm.fundo.tipo && cm.fundo.tipo !== 'nenhum') e.style.background = preenchimentoCss(cm.fundo);
      v('--raio', num(cm.raio, 0, 50, 50)); v('--mg', num(cm.margem, 0, 40, 0));
      e.setAttribute('aria-hidden', 'true');
      e.append(svg);
    } else return null;
    return e;
  }
  // ícone (Lucide): o desenho vem do servidor, mas é remontado aqui só com elementos e atributos de desenho
  // (nada de script, link, estilo ou evento passa, venha de onde vier)
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const SVG_TAGS = new Set(['path', 'circle', 'rect', 'line', 'ellipse', 'polyline', 'polygon']);
  const SVG_ATRIBUTOS = new Set(['d', 'cx', 'cy', 'r', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'width', 'height', 'rx', 'ry', 'points', 'fill']);
  function svgDoIcone(texto, traco) {
    if (typeof texto !== 'string' || !texto || texto.length > 20000) return null;
    const doc = new DOMParser().parseFromString(`<svg xmlns="${SVG_NS}">${texto}</svg>`, 'image/svg+xml');
    if (doc.querySelector('parsererror')) return null;
    const svg = document.createElementNS(SVG_NS, 'svg');
    for (const [k, val] of [['viewBox', '0 0 24 24'], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', String(traco)], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round']]) svg.setAttribute(k, val);
    for (const no of doc.documentElement.children) {
      if (!SVG_TAGS.has(no.localName)) continue;
      const x = document.createElementNS(SVG_NS, no.localName);
      for (const at of no.attributes) {
        if (!SVG_ATRIBUTOS.has(at.name)) continue;
        if (at.name === 'fill' && !/^(none|currentColor)$/.test(at.value)) continue;
        x.setAttribute(at.name, at.value);
      }
      svg.append(x);
    }
    return svg.childNodes.length ? svg : null;
  }
  // fundo escolhido no bloco (cor, degradê ou foto de capa com véu escuro) e as camadas dele
  function comCamadas(s, b, pagina) {
    const f = b.fundo;
    if (f && ['cor', 'gradiente', 'imagem'].includes(f.tipo)) {
      if (f.tipo === 'cor') s.style.background = corCss(f.cor1, 'var(--marca)');
      else if (f.tipo === 'gradiente') s.style.background = preenchimentoCss({ ...f, tipo: 'gradiente' });
      else {
        const veu = num(f.escurecer, 0, 90, 35) / 100;
        const id = idOk(f.imagem);
        const pos = { topo: 'center top', base: 'center bottom' }[f.foco] || 'center';
        s.style.background = `linear-gradient(rgba(0, 0, 0, ${veu}), rgba(0, 0, 0, ${veu})), ${id ? `url("${srcImagem(id)}") ${pos} / cover no-repeat` : corCss(f.cor1, 'var(--marca)')}`;
      }
      s.classList.add('pg-com-fundo');
    }
    const visiveis = (Array.isArray(b.camadas) ? b.camadas : []).filter((cm) => cm && !cm.oculto);
    if (!visiveis.length) return s;
    s.classList.add('pg-com-camadas');
    // no celular, a ordem de leitura é de cima para baixo (e da esquerda para a direita)
    const ordem = new Map([...visiveis].sort((p, q) => num(p.y, -50, 150, 0) - num(q.y, -50, 150, 0) || num(p.x, -50, 150, 0) - num(q.x, -50, 150, 0)).map((cm, i) => [cm.id, i]));
    for (const nivel of ['fundo', 'frente']) {
      const deste = visiveis.filter((cm) => (cm.nivel === 'fundo') === (nivel === 'fundo'));
      const els = deste.map((cm) => camadaEl(cm, pagina, ordem.get(cm.id))).filter(Boolean);
      if (!els.length) continue;
      const empilha = nivel === 'frente' && deste.some((cm) => EMPILHA.includes(cm.tipo) && cm.celular !== 'ocultar');
      s.append(el('div', { classe: `pg-camadas pg-camadas-${nivel}${empilha ? ' pg-camadas-empilha' : ''}` }, els));
    }
    return s;
  }

  // ícones dos itens ("Para quem é", "O que está incluso"): mesmas chaves do ICONES_ITEM de src/site-consultorio.js
  const ICONES_ITEM = {
    folha: '<path d="M5 19c8 0 14-6 14-14-8 0-14 6-14 14Z"/><path d="m5 19 9-9"/>',
    coracao: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z"/>',
    balanca: '<path d="M12 4v16M7 20h10M5 7h14M5 7l-3 6a3 3 0 0 0 6 0ZM19 7l-3 6a3 3 0 0 0 6 0Z"/>',
    prato: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/>',
    gota: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11Z"/>',
    raio: '<path d="M13 2 4 14h7l-1 8 9-12h-7Z"/>',
    lua: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z"/>',
    pessoa: '<circle cx="12" cy="8" r="4"/><path d="M5 21a7 7 0 0 1 14 0"/>',
    corrida: '<circle cx="15" cy="4.5" r="2"/><path d="m7 21 3.5-6 3 2.5V22M5.5 11.5 9 8h5l2.5 4 3 1"/>',
    ideia: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.8.8 1 1.5 1 2.5h6c0-1 .2-1.7 1-2.5A6 6 0 0 0 12 3Z"/>',
    check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
    estrela: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9Z"/>',
    relogio: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    casa: '<path d="M4 11 12 4l8 7v9H4Z"/><path d="M10 20v-5h4v5"/>',
    video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3"/>',
    grafico: '<path d="M5 20V11M11 20V5M17 20v-7M3 20h18"/>',
    maca: '<path d="M12 7.5c-2-2-6.5-1.5-6.5 3.5 0 4 2.5 9 6.5 9s6.5-5 6.5-9c0-5-4.5-5.5-6.5-3.5Z"/><path d="M12 7.5c0-2 1-3.5 3-4.5"/>',
    mensagem: '<path d="M4 5h16v11H9l-5 4Z"/>',
  };
  const iconeItem = (k, i) => {
    const nomeIcone = ICONES_ITEM[k] ? k : 'folha';
    const caixa = el('span', { classe: 'pg-icone-item', 'aria-hidden': 'true', ...(noEditor ? { 'data-icone-item': nomeIcone, 'data-indice-icone': i } : {}) });
    caixa.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONES_ITEM[nomeIcone]}</svg>`;
    return caixa;
  };
  if (noEditor) window.ervoIconesItem = ICONES_ITEM; // o construtor mostra a mesma lista para escolher
  // foto de um item (equipe, locais): no editor o lugar aparece mesmo vazio; publicada sem foto, as iniciais (equipe)
  const fotoItem = (x, i, classe, alt, { iniciais = false } = {}) => {
    let f = x.imagem ? imagem(x.imagem, alt || '', classe) : null;
    if (!f && noEditor) f = el('div', { classe: `${classe} pg-foto-vazia`, texto: 'Foto' });
    if (!f && iniciais) f = el('div', { classe: `${classe} pg-iniciais`, 'aria-hidden': 'true', texto: String(x.nome || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase() });
    if (f && noEditor) { f.dataset.foto = 'item'; f.dataset.indiceFoto = i; }
    return f;
  };
  // botão de WhatsApp com texto editável (no editor aparece mesmo sem número cadastrado)
  const botaoEd = (campo, item, valor, padrao, href, classe = 'pg-btn pg-btn-cheio') => {
    if (!noEditor) return href ? el('a', { classe, href, target: '_blank', rel: 'noopener', texto: valor || padrao }) : null;
    return el('a', { classe, href: '#', ...ed(campo, item, padrao, valor), texto: valor });
  };
  const zapCom = (texto) => (temZap ? `https://wa.me/${numeroZap(zap)}?text=${encodeURIComponent(texto)}` : null);
  // cartões com ícone (para quem é, o que está incluso)
  const cartoesComIcone = (b, rotulo, ph) => lista('div', `pg-cartoes${b.variante === 'lista' ? ' pg-cartoes-lista' : ''}`, b, b.itens, (x, i) => el('article', { classe: 'pg-cartao-icone' },
    iconeItem(x.icone, i), el('div', {}, tituloEd('titulo', 'h3', x.titulo, { item: i, ph }), textoEd('texto', 'p', x.texto, { item: i, ph: 'Uma frase (opcional)' }))), rotulo);

  // ---------- um desenho por tipo de bloco ----------
  const DESENHOS = {
    destaque(b, pagina) {
      // com foto: a foto com as formas do visual e cartões com dados reais (nome/CRN e Instagram).
      // Sem a foto escolhida, o construtor mostra o lugar dela; a página publicada usa o cartão da nutricionista.
      const foto = b.variante === 'imagem' ? fotoEd(b, 'pg-hero-foto', c.nutricionista || nome) : null;
      const cartao = (c.nutricionista || srcLogo) ? el('aside', { classe: 'pg-cartao-nutri' },
        srcLogo ? el('img', { src: srcLogo, alt: `Logo ${nome}` }) : null, el('b', { texto: c.nutricionista || '' }), el('small', { texto: c.crn || '' })) : null;
      const lado = foto ? el('div', { classe: 'pg-hero-midia' },
        el('span', { classe: 'pg-forma pg-forma-1', 'aria-hidden': 'true' }), el('span', { classe: 'pg-forma pg-forma-2', 'aria-hidden': 'true' }), foto,
        c.nutricionista ? el('div', { classe: 'pg-chip pg-chip-1' }, el('b', { texto: c.nutricionista }), c.crn ? el('small', { texto: c.crn }) : null) : null,
        c.instagram ? el('div', { classe: 'pg-chip pg-chip-2', texto: `@${perfilInstagram(c.instagram)}` }) : null)
        : b.variante !== 'centro' ? cartao : null;
      const selo = noEditor ? el('span', { classe: 'pg-pilula', ...ed('selo', null, c.especializacao || 'Etiqueta (ex.: Nutrição clínica)', b.selo), texto: b.selo })
        : (b.selo || c.especializacao) ? el('span', { classe: 'pg-pilula', texto: b.selo || c.especializacao }) : null;
      return el('section', { classe: `pg-hero pg-hero-${b.variante}${b.variante === 'imagem' && !foto ? ' pg-hero-cartao' : ''}`, 'data-bloco': b.id, ...estiloDe(b) },
        el('div', { classe: `pg-wrap pg-hero-grade${lado ? '' : ' pg-hero-so-texto'}` },
          el('div', { classe: 'pg-hero-texto' },
            selo,
            tituloEd('titulo', 'h1', b.titulo, { padrao: nome }),
            textoEd('subtitulo', 'p', b.subtitulo, { classe: 'pg-lead', ph: 'Texto de apoio: como você atende, para quem…' }),
            el('div', { classe: 'pg-acoes' }, b.mostrar_whatsapp ? botaoZap(pagina) : null, b.mostrar_portal ? botaoPortal() : null)),
          lado));
    },
    sobre(b) {
      const foto = b.variante !== 'texto' ? fotoEd(b, 'pg-sobre-foto', b.titulo || 'Foto') : null;
      return bloco(b, foto ? '' : 'pg-so-texto', el('div', { classe: `pg-wrap ${foto ? 'pg-sobre-grade' : 'pg-estreito'}` },
        foto, el('div', { classe: 'pg-texto' }, tituloEd('titulo', 'h2', b.titulo), textoEd('texto', 'p', b.texto, { varios: true, ph: 'Sua formação, como você atende e o que o paciente pode esperar.' }))));
    },
    servicos(b) {
      return bloco(b, '', el('div', { classe: 'pg-wrap' }, tituloEd('titulo', 'h2', b.titulo), textoEd('introducao', 'p', b.introducao, { classe: 'pg-intro', ph: 'Introdução (opcional)' }),
        lista('div', b.variante === 'lista' ? 'pg-servicos-lista' : 'pg-servicos', b, b.itens, (s, i) => el('article', { classe: 'pg-servico' },
          tituloEd('titulo', 'h3', s.titulo, { item: i, ph: 'Serviço' }), textoEd('descricao', 'p', s.descricao, { item: i, ph: 'Uma frase sobre o serviço (opcional)' })), 'serviço')));
    },
    depoimentos(b) {
      return bloco(b, '', el('div', { classe: 'pg-wrap' }, tituloEd('titulo', 'h2', b.titulo),
        lista('div', b.variante === 'destaque' ? 'pg-depoimentos-destaque' : 'pg-depoimentos', b, b.itens, (x, i) => el('figure', { classe: 'pg-depoimento' },
          textoEd('texto', 'blockquote', x.texto, { item: i, ph: 'O que o paciente disse (com autorização dele)' }), textoEd('autor', 'figcaption', x.autor, { item: i, ph: 'Nome ou iniciais' })), 'depoimento')));
    },
    perguntas(b) {
      // no editor as perguntas ficam abertas (pergunta e resposta editáveis); publicada, cada uma abre e fecha
      return bloco(b, '', el('div', { classe: 'pg-wrap pg-estreito' }, tituloEd('titulo', 'h2', b.titulo),
        lista('div', 'pg-perguntas', b, b.itens, (x, i) => (noEditor
          ? el('div', { classe: 'pg-pergunta-ed' }, tituloEd('pergunta', 'h3', x.pergunta, { item: i, ph: 'Pergunta' }), textoEd('resposta', 'p', x.resposta, { item: i, varios: true, ph: 'Resposta' }))
          : el('details', {}, el('summary', { texto: x.pergunta }), paragrafos(x.resposta))), 'pergunta')));
    },
    numeros(b) {
      return bloco(b, '', el('div', { classe: 'pg-wrap' }, tituloEd('titulo', 'h2', b.titulo, { ph: 'Título (opcional)' }),
        lista('dl', 'pg-numeros-lista', b, b.itens, (x, i) => el('div', {}, textoEd('valor', 'dt', x.valor, { item: i, ph: '00' }), textoEd('rotulo', 'dd', x.rotulo, { item: i, ph: 'legenda' })), 'número')));
    },
    galeria(b) {
      // em movimento: as fotos passam sozinhas (a trilha vai duas vezes para emendar); no editor fica parada, como faixa
      if (b.variante === 'movimento' && !noEditor) {
        const trilha = el('div', { classe: 'pg-mov-trilha' }, [...b.imagens, ...b.imagens].map((id, i) => el('a', { href: srcImagem(id), target: '_blank', rel: 'noopener', 'aria-label': 'Abrir a imagem', ...(i >= b.imagens.length ? { 'aria-hidden': 'true', tabindex: '-1' } : {}) }, imagem(id))));
        trilha.style.setProperty('--n', b.imagens.length);
        return bloco(b, '', el('div', { classe: 'pg-wrap' }, tituloEd('titulo', 'h2', b.titulo)), el('div', { classe: 'pg-galeria-movimento' }, trilha));
      }
      const fotos = el('div', { classe: b.variante === 'grade' ? 'pg-galeria-grade' : 'pg-galeria-faixa', ...(noEditor ? { 'data-galeria': '' } : {}) },
        b.imagens.map((id, i) => (noEditor ? el('figure', { classe: 'pg-galeria-item', 'data-indice': i }, imagem(id))
          : el('a', { href: srcImagem(id), target: '_blank', rel: 'noopener', 'aria-label': 'Abrir a imagem' }, imagem(id)))));
      return bloco(b, '', el('div', { classe: 'pg-wrap' }, tituloEd('titulo', 'h2', b.titulo), fotos));
    },
    texto(b) {
      return bloco(b, '', el('div', { classe: 'pg-wrap pg-estreito pg-texto' }, tituloEd('titulo', 'h2', b.titulo), textoEd('texto', 'p', b.texto, { varios: true, ph: 'Escreva o texto. Uma linha em branco separa os parágrafos.' })));
    },
    chamada(b, pagina) {
      const padrao = b.acao === 'portal' ? 'Entrar na Área do paciente' : 'Agendar pelo WhatsApp';
      let botao = b.acao === 'portal' ? botaoPortal(b.botao || padrao, 'pg-btn pg-btn-invertido') : botaoZap(pagina, b.botao || padrao, 'pg-btn pg-btn-invertido');
      if (noEditor) { // no editor o texto do botão se edita no próprio botão
        botao = botao || el('a', { classe: 'pg-btn pg-btn-invertido', href: '#' });
        for (const [k, v] of Object.entries(ed('botao', null, padrao, b.botao))) if (v != null) botao.setAttribute(k, v);
        botao.textContent = b.botao;
      }
      return bloco(b, '', el('div', { classe: 'pg-wrap pg-chamada-caixa' },
        el('div', {}, tituloEd('titulo', 'h2', b.titulo, { padrao: 'Vamos conversar?' }), textoEd('texto', 'p', b.texto, { ph: 'Texto (opcional)' })), botao));
    },
    passos(b) {
      return bloco(b, '', el('div', { classe: 'pg-wrap' }, tituloEd('titulo', 'h2', b.titulo), textoEd('introducao', 'p', b.introducao, { classe: 'pg-intro', ph: 'Introdução (opcional)' }),
        lista('ol', b.variante === 'linha' ? 'pg-passos pg-passos-linha' : 'pg-passos', b, b.itens, (x, i) => el('li', { classe: 'pg-passo' }, el('span', { classe: 'pg-passo-n', 'aria-hidden': 'true', texto: String(i + 1) }),
          el('div', {}, tituloEd('titulo', 'h3', x.titulo, { item: i, ph: 'Passo' }), textoEd('descricao', 'p', x.descricao, { item: i, ph: 'Explique o passo (opcional)' }))), 'passo')));
    },
    planos(b) {
      return bloco(b, '', el('div', { classe: 'pg-wrap' }, tituloEd('titulo', 'h2', b.titulo), textoEd('introducao', 'p', b.introducao, { classe: 'pg-intro', ph: 'Introdução (opcional)' }),
        lista('div', `pg-planos${b.variante === 'lista' ? ' pg-planos-lista' : ''}`, b, b.itens, (x, i) => el('article', { classe: `pg-plano${x.destaque ? ' pg-plano-destaque' : ''}`, ...(noEditor ? { 'data-destaque': x.destaque ? '1' : '0' } : {}) },
          textoEd('selo', 'span', x.selo, { classe: 'pg-plano-selo', item: i, ph: 'Selo (ex.: Mais escolhido)' }),
          tituloEd('nome', 'h3', x.nome, { item: i, ph: 'Nome do plano' }),
          el('div', { classe: 'pg-plano-preco' }, textoEd('preco', 'b', x.preco, { item: i, ph: 'R$ 000' }), textoEd('periodo', 'span', x.periodo, { item: i, ph: 'por consulta' })),
          textoEd('descricao', 'p', x.descricao, { item: i, ph: 'Para quem é este plano (opcional)' }),
          noEditor ? textoEd('inclui', 'div', x.inclui, { classe: 'pg-plano-inclui pg-plano-inclui-ed', item: i, ph: 'O que inclui: um item por linha' })
            : x.inclui ? el('ul', { classe: 'pg-plano-inclui' }, x.inclui.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => el('li', { texto: l }))) : null,
          botaoEd('botao', i, x.botao, 'Quero este plano', zapCom(`Olá! Tenho interesse no plano ${x.nome}.`), `pg-btn ${x.destaque ? 'pg-btn-cheio' : 'pg-btn-contorno'}`)), 'plano'),
        textoEd('observacao', 'p', b.observacao, { classe: 'pg-planos-obs', ph: 'Observação (ex.: formas de pagamento, reembolso)' })));
    },
    metodo(b) {
      return bloco(b, '', el('div', { classe: 'pg-wrap' }, textoEd('selo', 'span', b.selo, { classe: 'pg-sobretitulo', ph: 'Nome do método (opcional)' }),
        tituloEd('titulo', 'h2', b.titulo), textoEd('introducao', 'p', b.introducao, { classe: 'pg-intro', ph: 'Como você trabalha, em poucas linhas' }),
        lista('div', 'pg-metodo', b, b.itens, (x, i) => el('article', { classe: 'pg-pilar' }, el('span', { classe: 'pg-pilar-n', 'aria-hidden': 'true', texto: String(i + 1).padStart(2, '0') }),
          tituloEd('titulo', 'h3', x.titulo, { item: i, ph: 'Pilar' }), textoEd('texto', 'p', x.texto, { item: i, ph: 'Explique este pilar' })), 'pilar')));
    },
    paraquem(b, pagina) {
      const caixa = noEditor || b.chamada ? el('aside', { classe: 'pg-caixa-chamada' }, textoEd('chamada', 'p', b.chamada, { ph: 'Frase de chamada (opcional; vazia, a caixa some)' }),
        botaoEd('botao', null, b.botao, 'Agendar uma conversa', temZap ? linkZap(pagina) : null)) : null;
      return bloco(b, '', el('div', { classe: 'pg-wrap' }, tituloEd('titulo', 'h2', b.titulo), textoEd('introducao', 'p', b.introducao, { classe: 'pg-intro', ph: 'Introdução (opcional)' }),
        cartoesComIcone(b, 'item', 'Para quem'), caixa));
    },
    incluso(b) {
      return bloco(b, '', el('div', { classe: 'pg-wrap' }, tituloEd('titulo', 'h2', b.titulo), textoEd('introducao', 'p', b.introducao, { classe: 'pg-intro', ph: 'Introdução (opcional)' }),
        cartoesComIcone(b, 'item', 'O que inclui')));
    },
    comparativo(b) {
      const cab = (campo, valor, padrao) => (noEditor ? textoEd(campo, 'b', valor, { ph: padrao }) : el('b', { texto: valor || padrao }));
      return bloco(b, '', el('div', { classe: 'pg-wrap pg-estreito' }, tituloEd('titulo', 'h2', b.titulo),
        el('div', { classe: 'pg-comparativo' },
          el('div', { classe: 'pg-comp-linha pg-comp-cab' }, el('div', { classe: 'pg-comp-a' }, cab('coluna_a', b.coluna_a, 'Sem acompanhamento')), el('div', { classe: 'pg-comp-b' }, cab('coluna_b', b.coluna_b, 'Com acompanhamento'))),
          lista('div', 'pg-comp-linhas', b, b.itens, (x, i) => el('div', { classe: 'pg-comp-linha' },
            el('div', { classe: 'pg-comp-a' }, el('span', { classe: 'pg-comp-sinal', 'aria-hidden': 'true', texto: '✕' }), textoEd('a', 'span', x.a, { item: i, ph: 'Como é sem' })),
            el('div', { classe: 'pg-comp-b' }, el('span', { classe: 'pg-comp-sinal', 'aria-hidden': 'true', texto: '✓' }), textoEd('b', 'span', x.b, { item: i, ph: 'Como é com' }))), 'linha'))));
    },
    formacao(b) {
      const foto = b.variante === 'com-foto' ? fotoEd(b, 'pg-formacao-foto', 'Foto') : null;
      const linhas = el('div', {}, tituloEd('titulo', 'h2', b.titulo), c.crn ? el('span', { classe: 'pg-pilula pg-crn', texto: c.crn }) : null,
        textoEd('introducao', 'p', b.introducao, { classe: 'pg-intro', ph: 'Introdução (opcional)' }),
        lista('ol', 'pg-formacao', b, b.itens, (x, i) => el('li', { classe: 'pg-formacao-item' }, textoEd('ano', 'span', x.ano, { classe: 'pg-formacao-ano', item: i, ph: 'Ano' }),
          el('div', {}, tituloEd('titulo', 'h3', x.titulo, { item: i, ph: 'Curso ou título' }), textoEd('local', 'p', x.local, { item: i, ph: 'Instituição (opcional)' }))), 'item'));
      return bloco(b, foto ? '' : 'pg-so-texto', el('div', { classe: `pg-wrap ${foto ? 'pg-sobre-grade' : 'pg-estreito'}` }, foto, linhas));
    },
    equipe(b) {
      return bloco(b, '', el('div', { classe: 'pg-wrap' }, tituloEd('titulo', 'h2', b.titulo), textoEd('introducao', 'p', b.introducao, { classe: 'pg-intro', ph: 'Introdução (opcional)' }),
        lista('div', `pg-equipe${b.variante === 'lista' ? ' pg-equipe-lista' : ''}`, b, b.itens, (x, i) => el('article', { classe: 'pg-membro' }, fotoItem(x, i, 'pg-membro-foto', x.nome, { iniciais: true }),
          el('div', { classe: 'pg-membro-texto' }, tituloEd('nome', 'h3', x.nome, { item: i, ph: 'Nome' }), textoEd('cargo', 'p', x.cargo, { classe: 'pg-membro-cargo', item: i, ph: 'Função (ex.: Nutricionista)' }),
            textoEd('registro', 'small', x.registro, { item: i, ph: 'CRN (opcional)' }), textoEd('texto', 'p', x.texto, { item: i, ph: 'Breve apresentação (opcional)' }))), 'pessoa')));
    },
    locais(b) {
      return bloco(b, '', el('div', { classe: 'pg-wrap' }, tituloEd('titulo', 'h2', b.titulo), textoEd('introducao', 'p', b.introducao, { classe: 'pg-intro', ph: 'Introdução (opcional)' }),
        lista('div', 'pg-locais', b, b.itens, (x, i) => el('article', { classe: 'pg-local', ...(noEditor ? { 'data-modalidade': x.modalidade } : {}) }, fotoItem(x, i, 'pg-local-foto', x.nome),
          el('div', { classe: 'pg-local-texto' }, el('span', { classe: 'pg-local-tipo', texto: x.modalidade === 'online' ? 'Online' : 'Presencial' }), tituloEd('nome', 'h3', x.nome, { item: i, ph: 'Nome do local' }),
            x.modalidade === 'online' ? null : noEditor ? textoEd('endereco', 'p', x.endereco, { item: i, ph: 'Endereço' })
              : x.endereco ? el('p', {}, el('a', { href: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(x.endereco)}`, target: '_blank', rel: 'noopener', texto: x.endereco })) : null,
            textoEd('texto', 'p', x.texto, { item: i, ph: 'Detalhes (opcional)' }))), 'local')));
    },
    frase(b) {
      return bloco(b, '', el('div', { classe: 'pg-wrap pg-estreito' }, el('figure', { classe: 'pg-frase' },
        tituloEd('texto', 'blockquote', b.texto, { ph: 'Uma frase que resume o seu trabalho' }), textoEd('autor', 'figcaption', b.autor, { ph: 'Autor (opcional)' }))));
    },
    // seção livre: só o fundo e as camadas (no editor, um aviso enquanto está vazia)
    livre(b) {
      const s = bloco(b, 'pg-b-livre');
      if (noEditor && !(b.camadas || []).some((cm) => !cm.oculto)) s.append(el('p', { classe: 'pg-livre-dica', texto: 'Seção livre: arraste para cá textos, fotos, botões e formas (painel Adicionar › Elementos).' }));
      return s;
    },
    contato(b) {
      const endereco = b.endereco || c.endereco;
      const local = [];
      if (noEditor) {
        local.push(el('dt', { texto: 'Horários' }), textoEd('horarios', 'dd', b.horarios, { ph: 'Ex.: Segunda a sexta, das 8h às 18h' }),
          el('dt', { texto: 'Endereço' }), textoEd('endereco', 'dd', b.endereco, { ph: c.endereco || 'Rua, nº – bairro – cidade/UF (vazio: atende só online)' }));
      } else {
        if (b.horarios) local.push(el('dt', { texto: 'Horários' }), el('dd', { texto: b.horarios }));
        if (endereco) {
          local.push(el('dt', { texto: 'Endereço' }), el('dd', {}, el('a', {
            href: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(endereco)}`, target: '_blank', rel: 'noopener', texto: endereco,
          })));
        }
      }
      const contatos = [];
      if (b.mostrar_contatos) {
        if (c.whatsapp) contatos.push(['WhatsApp', c.whatsapp, `https://wa.me/${numeroZap(c.whatsapp)}`]);
        if (c.telefone && digitos(c.telefone) !== digitos(c.whatsapp)) contatos.push(['Telefone', c.telefone, `tel:+${numeroZap(c.telefone)}`]);
        if (c.email) contatos.push(['E-mail', c.email, `mailto:${c.email}`]);
        if (c.instagram) { const u = perfilInstagram(c.instagram); contatos.push(['Instagram', `@${u}`, `https://instagram.com/${encodeURIComponent(u)}`]); }
        if (c.site) contatos.push(['Site', c.site.replace(/^https?:\/\//i, ''), comProtocolo(c.site)]);
      }
      const portal = b.mostrar_portal && d.portal;
      if (!local.length && !contatos.length && !portal) return null;
      return bloco(b, '', el('div', { classe: 'pg-wrap pg-contato-grade' },
        local.length ? el('div', {}, tituloEd('titulo', 'h2', b.titulo, { padrao: 'Atendimento' }), el('dl', { classe: 'pg-dados' }, local)) : null,
        contatos.length ? el('div', {}, el('h2', { texto: 'Contato' }), el('ul', { classe: 'pg-contatos' }, contatos.map(([rotulo, texto, href]) => el('li', {},
          el('span', { texto: rotulo }), el('a', { href, texto, ...(href.startsWith('http') ? { target: '_blank', rel: 'noopener' } : {}) }))))) : null,
        portal ? el('div', { classe: 'pg-portal-caixa' }, el('h2', { texto: 'Já é paciente?' }),
          el('p', { texto: 'Acompanhe sua evolução, seu plano alimentar e suas consultas na Área do paciente.' }),
          el('a', { classe: 'pg-btn pg-btn-cheio', href: '/portal.html', texto: 'Entrar na Área do paciente' })) : null));
    },
  };
  // bloco sem conteúdo não aparece na página publicada (um "Serviços" sem serviços, uma galeria sem fotos…);
  // no editor aparece, para dar para preencher ali mesmo
  const vazio = (b) => !noEditor && !(b.camadas || []).some((cm) => !cm.oculto) && (b.tipo === 'livre'
    || (['servicos', 'depoimentos', 'perguntas', 'numeros', 'passos', 'planos', 'metodo', 'paraquem', 'incluso', 'comparativo', 'formacao', 'equipe', 'locais'].includes(b.tipo) && !b.itens?.length)
    || (b.tipo === 'frase' && !b.texto)
    || (b.tipo === 'galeria' && !b.imagens?.length) || (['texto', 'sobre'].includes(b.tipo) && !b.texto && !b.imagem));

  // Visual escolhido no editor por cima do tema: paleta (as seis cores, já conferidas no servidor), par de fontes
  // (arquivos de public/fontes) e o jeito do *realce*. Sem paleta, a cor do consultório (Dados do consultório) é a principal.
  const FONTES_PAR = {
    elegante: ['"Playfair Display", Georgia, serif', 'Inter, system-ui, sans-serif'],
    editorial: ['Lora, Georgia, serif', 'Raleway, system-ui, sans-serif'],
    sofisticado: ['Cormorant, Georgia, serif', 'Montserrat, system-ui, sans-serif'],
    amigavel: ['Fredoka, system-ui, sans-serif', 'Nunito, system-ui, sans-serif'],
    moderno: ['Outfit, system-ui, sans-serif', '"Work Sans", system-ui, sans-serif'],
    atual: ['"Plus Jakarta Sans", system-ui, sans-serif', '"Plus Jakarta Sans", system-ui, sans-serif'],
    arrojado: ['Syne, system-ui, sans-serif', 'Manrope, system-ui, sans-serif'],
    revista: ['"Bodoni Moda", Georgia, serif', 'Jost, system-ui, sans-serif'],
    legivel: ['"Crimson Pro", Georgia, serif', '"Atkinson Hyperlegible", system-ui, sans-serif'],
    manuscrito: ['Caveat, cursive', 'Quicksand, system-ui, sans-serif'],
    leve: ['Nunito, system-ui, sans-serif', '"DM Sans", system-ui, sans-serif'],
    geometrico: ['"Space Grotesk", system-ui, sans-serif', '"DM Sans", system-ui, sans-serif'],
    retro: ['Calistoga, Georgia, serif', 'Inter, system-ui, sans-serif'],
  };
  const VARS_VISUAL = ['--marca', '--acento', '--tinta', '--fundo', '--superficie', '--suave', '--tinta-2', '--linha', '--marca-escura', '--fonte', '--fonte-titulo', 'color-scheme'];
  function aplicarVisual(pagina) {
    const raiz = document.documentElement, st = raiz.style;
    for (const k of VARS_VISUAL) st.removeProperty(k);
    const cores = pagina.cores && typeof pagina.cores === 'object' ? pagina.cores : null;
    const hex = (v) => /^#[0-9a-f]{6}$/i.test(String(v || ''));
    if (cores && ['marca', 'acento', 'tinta', 'fundo', 'superficie', 'suave'].every((k) => hex(cores[k]))) {
      for (const k of ['marca', 'acento', 'tinta', 'fundo', 'superficie', 'suave']) st.setProperty(`--${k}`, cores[k]);
      st.setProperty('--tinta-2', 'color-mix(in srgb, var(--tinta) 72%, var(--fundo))');
      st.setProperty('--linha', 'color-mix(in srgb, var(--tinta) 13%, var(--fundo))');
      st.setProperty('--marca-escura', 'color-mix(in srgb, var(--marca) 80%, #000)');
      st.setProperty('color-scheme', 'light');
    } else if (hex(c.cor)) st.setProperty('--marca', c.cor);
    const par = FONTES_PAR[pagina.fontes];
    if (par) { st.setProperty('--fonte-titulo', par[0]); st.setProperty('--fonte', par[1]); }
    if (['grifo', 'sublinhado', 'circulo'].includes(pagina.realce)) raiz.dataset.realce = pagina.realce; else delete raiz.dataset.realce;
  }

  function desenhar(pagina) {
    document.documentElement.dataset.tema = pagina.tema || 'classico';
    aplicarVisual(pagina);
    const desc = document.querySelector('meta[name="description"]');
    const destaque = pagina.blocos.find((b) => b.tipo === 'destaque' && !b.oculto);
    const sobre = pagina.blocos.find((b) => b.tipo === 'sobre' && !b.oculto);
    const resumo = (destaque?.titulo || sobre?.texto || '').replace(/\*/g, '');
    if (desc && resumo) desc.setAttribute('content', resumo.slice(0, 160));
    // blocos comuns alternam o fundo (claro / suave) para separar as seções
    let alterna = 0;
    const secoes = pagina.blocos.filter((b) => (noEditor || !b.oculto) && DESENHOS[b.tipo] && !vazio(b)).map((b) => {
      const s = DESENHOS[b.tipo](b, pagina);
      if (s) comCamadas(s, b, pagina);
      // fundo escolhido no bloco (estilo.fundo, cor/degradê/foto de capa) não entra na alternância
      if (s && s.classList.contains('pg-bloco') && !b.estilo?.fundo && !s.classList.contains('pg-com-fundo') && !['chamada', 'numeros', 'livre', 'frase'].includes(b.tipo) && !(b.tipo === 'metodo' && b.variante === 'faixa') && !(b.tipo === 'texto' && b.variante === 'destacado')) {
        if (alterna++ % 2 === 1) s.classList.add('pg-bloco-suave');
      }
      if (s && noEditor) { s.dataset.tipo = b.tipo; if (b.oculto) s.classList.add('pg-ed-oculto'); } // oculto: o editor mostra apagado
      return s;
    }).filter(Boolean);
    $('pg-conteudo').replaceChildren(...secoes);
    if (!secoes.length) $('pg-conteudo').append(el('section', { classe: 'pg-vazio' }, el('p', { texto: noEditor ? 'A página está vazia. Escolha um modelo ou adicione um bloco.' : 'Página em preparação.' })));
    document.dispatchEvent(new CustomEvent('pg-desenhado'));
  }
  desenhar(d.pagina);

  // Movimento da página publicada: cada parte com data-entrada (bloco ou camada), texto aos pedaços, números que
  // contam e o *realce* desenhado entram quando aparecem na tela. No editor e para quem pede "reduzir movimento"
  // no aparelho, tudo fica parado e visível (o CSS só esconde o que vai entrar quando a página tem .pg-mov).
  function partirTexto(raiz, modo) {
    let i = 0;
    const partir = (no) => {
      for (const filho of [...no.childNodes]) {
        if (filho.nodeType === 1) { partir(filho); continue; }
        if (filho.nodeType !== 3 || !filho.textContent.trim()) continue;
        const pedacos = modo === 'letras' ? [...filho.textContent] : filho.textContent.split(/(\s+)/);
        const frag = document.createDocumentFragment();
        for (const p of pedacos) {
          if (!p) continue;
          if (/^\s+$/.test(p)) { frag.append(p); continue; }
          const s = el('span', { classe: 'pg-pedaco', texto: p });
          s.style.setProperty('--i', String(i++));
          frag.append(s);
        }
        filho.replaceWith(frag);
      }
    };
    partir(raiz);
  }
  function contarNumeros(secao) {
    for (const dt of secao.querySelectorAll('.pg-numeros-lista dt')) {
      const m = String(dt.textContent).match(/^(\D*)(\d{1,3}(?:\.\d{3})+|\d+)(\D*)$/);
      if (!m) continue; // "[00]", "4,5" e afins ficam como estão
      const alvo = Number(m[2].replace(/\./g, '')), inicio = performance.now(), dur = 1400;
      if (!(alvo > 0) || alvo > 1e7) continue;
      const passo = (agora) => {
        const p = Math.min(1, (agora - inicio) / dur), n = Math.round(alvo * (1 - (1 - p) ** 3));
        dt.textContent = `${m[1]}${m[2].includes('.') ? n.toLocaleString('pt-BR') : n}${m[3]}`;
        if (p < 1) requestAnimationFrame(passo);
      };
      requestAnimationFrame(passo);
    }
  }
  function ligarMovimento() {
    if (noEditor || !('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const cam of document.querySelectorAll('[data-texto-entrada]')) { const t = cam.querySelector('.pg-c-txt'); if (t) partirTexto(t, cam.dataset.textoEntrada); }
    const alvos = document.querySelectorAll('[data-entrada], [data-texto-entrada], [data-contar], :root[data-realce] .pg-realce');
    if (!alvos.length && !document.querySelector('[data-continuo]')) return;
    const obs = new IntersectionObserver((itens) => {
      for (const it of itens) {
        if (!it.isIntersecting) continue;
        it.target.classList.add('pg-visto');
        if (it.target.dataset.contar) contarNumeros(it.target);
        obs.unobserve(it.target);
      }
    }, { threshold: 0.12, rootMargin: '0px 0px -4% 0px' });
    document.documentElement.classList.add('pg-mov');
    for (const a of alvos) obs.observe(a);
  }
  ligarMovimento();

  // palco do editor visual: o rascunho chega do editor (pagina-editor.js) e o pagina-construtor.js cuida da edição
  if (noEditor) {
    document.documentElement.classList.add('pg-no-editor');
    addEventListener('message', (e) => {
      if (e.origin !== location.origin || e.source !== parent || e.data?.tipo !== 'ervo-previa' || !e.data.pagina) return;
      const y = scrollY;
      desenhar(e.data.pagina);
      if (e.data.rolarPara) document.querySelector(`[data-bloco="${CSS.escape(e.data.rolarPara)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      else scrollTo(0, y);
    });
    document.addEventListener('click', (e) => { if (e.target.closest('a')) e.preventDefault(); }, true); // no palco os links não saem da página
    const css = el('link', { rel: 'stylesheet', href: 'pagina-construtor.css' });
    const js = el('script', { src: 'pagina-construtor.js' });
    js.addEventListener('load', () => parent.postMessage({ tipo: 'ervo-previa-pronta' }, location.origin));
    document.head.append(css, js);
  }
})();
