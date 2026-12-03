// Palco do editor visual: roda DENTRO da página (pagina.html?previa=1&editor=1), carregado pelo pagina.js.
// Blocos: selecionar, arrastar para mudar a ordem (ou para DENTRO de outro bloco, quando o tipo deixa), puxar as alças
// (espaço, largura, altura e foto, sempre em degraus) e editar os textos no próprio lugar.
// Camadas livres (textos, fotos, botões, galerias e formas soltos no bloco), como no Figma/Canva: clicar seleciona,
// arrastar move (com guias de alinhamento; Alt desliga o encaixe), os 8 pontos redimensionam, a alça de cima gira,
// duplo clique edita o texto, setas empurram, Delete exclui, Ctrl+D duplica, Ctrl+C/V copia e cola, Ctrl+]/[ muda a
// ordem. Do painel do editor dá para arrastar elementos e blocos para dentro da página, e fotos do computador também.
// O rascunho mora no editor (pagina-editor.js, na janela de cima): o palco só PEDE mudanças por postMessage e se
// redesenha quando o editor manda a página de volta. Texto editado sai sempre como texto puro (innerText).
(() => {
  const ORIGEM = location.origin;
  const mandar = (msg) => parent.postMessage(msg, ORIGEM);
  const raiz = document.documentElement;
  const conteudo = document.getElementById('pg-conteudo');
  const blocos = () => [...conteudo.querySelectorAll(':scope > [data-bloco]')];
  const blocoPorId = (id) => (id ? conteudo.querySelector(`:scope > [data-bloco="${CSS.escape(id)}"]`) : null);
  const camadaPorId = (id) => (id ? conteudo.querySelector(`[data-camada="${CSS.escape(id)}"]`) : null);
  const blocoDe = (el) => el?.closest?.('[data-bloco]');
  const r1 = (n) => Math.round(n * 10) / 10;

  // o editor manda: nome de cada tipo, limite de cada campo, quais tipos têm colunas e foto e quais entram em outro bloco
  let config = { nomes: {}, limites: {}, colunas: [], foto: [], dentro: [] };
  let selecionado = null; // id do bloco selecionado
  let camadaSel = null; // id da camada selecionada (dentro do bloco selecionado)
  let editando = null; // texto em edição ([data-campo], ou o texto de uma camada)
  const NOMES_CAMADA = { texto: 'Texto', imagem: 'Foto', forma: 'Forma', botao: 'Botão', galeria: 'Galeria', icone: 'Ícone' };

  const SVG = {
    arrastar: '<path d="M9 5h.01M9 12h.01M9 19h.01M15 5h.01M15 12h.01M15 19h.01"/>',
    cima: '<path d="m6 15 6-6 6 6"/>', baixo: '<path d="m6 9 6 6 6-6"/>',
    duplicar: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
    olho: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
    lixeira: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    ajustes: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
    mais: '<path d="M12 5v14M5 12h14"/>', foto: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 17-5-5-9 9"/>',
    capa: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m3 16 5-5 4 4 3-3 6 6"/><path d="M3 8h18"/>',
    colunas: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M15 4v16"/>',
    esq: '<path d="m15 6-6 6 6 6"/>', dir: '<path d="m9 6 6 6-6 6"/>', fechar: '<path d="M6 6l12 12M18 6 6 18"/>',
    alinharEsq: '<path d="M4 6h16M4 10h10M4 14h16M4 18h10"/>', alinharCentro: '<path d="M4 6h16M7 10h10M4 14h16M7 18h10"/>', alinharDir: '<path d="M4 6h16M10 10h10M4 14h16M10 18h10"/>',
    estrela: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9Z"/>',
    frente: '<path d="M12 20V9M7 13l5-5 5 5M5 4h14"/>', tras: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
    nivel: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 13 9 5 9-5"/>',
    cadeado: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    lapis: '<path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13 7 4 4"/>', semFoto: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 3l18 18"/>',
    trocar: '<path d="M4 8h13l-3-3M20 16H7l3 3"/>', negrito: '<path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z"/>',
  };
  const icone = (k) => `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SVG[k]}</svg>`;
  const botao = (k, rotulo, aoClicar, classe = '') => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = classe; b.title = rotulo; b.setAttribute('aria-label', rotulo); b.innerHTML = icone(k);
    b.addEventListener('click', (e) => { e.stopPropagation(); aoClicar(e); });
    b.addEventListener('pointerdown', (e) => e.stopPropagation());
    return b;
  };
  const botaoTexto = (texto, rotulo, aoClicar) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = texto; b.title = rotulo; b.setAttribute('aria-label', rotulo);
    b.addEventListener('click', (e) => { e.stopPropagation(); aoClicar(e); });
    return b;
  };
  const criar = (classe, html = '') => { const d = document.createElement('div'); d.className = classe; d.innerHTML = html; d.hidden = true; document.body.append(d); return d; };

  // ---------- peças do editor (ficam fora do conteúdo, em cima de tudo) ----------
  const rotulo = criar('ed-rotulo');
  const barra = criar('ed-barra');
  const alcaEspaco = criar('ed-alca ed-alca-espaco'); alcaEspaco.title = 'Arraste para cima ou para baixo: espaço do bloco';
  const alcaAltura = criar('ed-alca ed-alca-espaco'); alcaAltura.title = 'Arraste para cima ou para baixo: altura da seção';
  const alcaEsq = criar('ed-alca ed-alca-largura'); alcaEsq.title = 'Arraste para os lados: largura do conteúdo';
  const alcaDir = criar('ed-alca ed-alca-largura'); alcaDir.title = alcaEsq.title;
  const alcaFoto = criar('ed-alca ed-alca-foto'); alcaFoto.title = 'Arraste: tamanho da foto';
  const selo = criar('ed-selo');
  const linha = criar('ed-linha');
  const barraTexto = criar('ed-barra ed-barra-texto');
  // camada selecionada: moldura com os 8 pontos e a alça de girar, e a barra própria
  const moldura = criar('ed-moldura');
  for (const p of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) {
    const ponto = document.createElement('span');
    ponto.className = `ed-ponto ed-ponto-${p}`;
    ponto.addEventListener('pointerdown', (e) => redimensionar(e, p));
    moldura.append(ponto);
  }
  const alcaGirar = document.createElement('span');
  alcaGirar.className = 'ed-girar'; alcaGirar.title = 'Arraste para girar (Shift: de 15 em 15°)';
  alcaGirar.addEventListener('pointerdown', girar);
  moldura.append(alcaGirar);
  const barraCamada = criar('ed-barra ed-barra-camada');
  const alvo = criar('ed-alvo', '<span></span>'); // destaque do bloco que vai receber o que está sendo arrastado
  const guiaV = criar('ed-guia ed-guia-v'), guiaH = criar('ed-guia ed-guia-h');
  const seletorIcones = criar('ed-barra ed-icones'); // escolher o ícone de um item (para quem é, o que está incluso)
  const fim = document.createElement('div'); // "+ Adicionar bloco" no fim da página
  fim.className = 'ed-fim';
  const botaoFim = document.createElement('button');
  botaoFim.type = 'button'; botaoFim.innerHTML = `${icone('mais')} Adicionar bloco`;
  botaoFim.addEventListener('click', () => mandar({ tipo: 'ervo-inserir', depoisDe: blocos().at(-1)?.dataset.bloco || null }));
  fim.append(botaoFim);
  conteudo.after(fim);

  // ---------- escolher arquivo de foto (o editor envia; aqui só escolhe, porque o clique foi aqui) ----------
  const arquivo = document.createElement('input');
  arquivo.type = 'file'; arquivo.accept = 'image/*'; arquivo.hidden = true; document.body.append(arquivo);
  let destinoArquivo = null;
  // campo: 'imagem' / 'imagens' do bloco ou da camada (com camada), 'fundo' (foto de capa) ou 'item-imagem' (com indice)
  const escolherFoto = (id, campo, varias = false, camada = null, indice = null) => { destinoArquivo = { id, campo, camada, indice }; arquivo.multiple = varias; arquivo.value = ''; arquivo.click(); };
  arquivo.addEventListener('change', () => {
    const arquivos = [...arquivo.files];
    if (arquivos.length && destinoArquivo) mandar({ tipo: 'ervo-arquivos', ...destinoArquivo, arquivos });
    destinoArquivo = null;
  });

  // ---------- seleção (bloco e, dentro dele, uma camada) ----------
  function selecionar(id, { camada = null, avisar = true, rolar = false } = {}) {
    const bloco = blocoPorId(id) ? id : null;
    const cam = bloco ? camada : null;
    if (selecionado !== bloco || camadaSel !== cam) terminarEdicao();
    selecionado = bloco; camadaSel = cam;
    for (const s of blocos()) s.classList.toggle('ed-selecionado', s.dataset.bloco === selecionado);
    for (const c of conteudo.querySelectorAll('.ed-camada-sel')) c.classList.remove('ed-camada-sel');
    camadaPorId(camadaSel)?.classList.add('ed-camada-sel');
    raiz.classList.toggle('ed-com-camada', !!camadaSel);
    desenharControles();
    if (rolar) (camadaPorId(camadaSel) || blocoPorId(selecionado))?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (avisar) mandar({ tipo: 'ervo-selecionar', id: selecionado, camada: camadaSel });
  }

  function desenharControles() {
    // tira os controles de itens que ficaram do bloco anterior
    for (const x of document.querySelectorAll('.ed-item-acoes, .ed-adicionar')) x.remove();
    const sec = blocoPorId(selecionado);
    const cam = camadaPorId(camadaSel);
    for (const el of [barra, alcaEspaco, alcaAltura, alcaEsq, alcaDir, alcaFoto]) el.hidden = !sec || !!camadaSel;
    rotulo.hidden = !sec;
    moldura.hidden = barraCamada.hidden = !cam;
    if (!sec) { barraTexto.hidden = true; return; }
    const tipo = sec.dataset.tipo;
    const nomeBloco = config.nomes[tipo] || tipo;
    if (camadaSel) { // camada: a barra e a moldura dela; os controles do bloco somem
      rotulo.textContent = cam ? `${NOMES_CAMADA[cam.dataset.ctipo] || 'Camada'} · em ${nomeBloco}` : `${nomeBloco} · camada oculta`;
      if (cam) desenharBarraCamada(cam);
      posicionar();
      return;
    }
    rotulo.textContent = `${nomeBloco}${sec.classList.contains('pg-ed-oculto') ? ' · oculto' : ''}`;
    const livre = tipo === 'livre';
    alcaEspaco.hidden = livre; alcaAltura.hidden = !livre; // a seção livre não tem espaço: tem altura
    alcaEsq.hidden = alcaDir.hidden = livre; // nem conteúdo com largura
    // barra de ações do bloco
    const lista = blocos();
    const i = lista.indexOf(sec);
    const acao = (a) => () => mandar({ tipo: 'ervo-acao', id: selecionado, acao: a });
    const pegar = botao('arrastar', config.dentro.includes(tipo) ? 'Arraste para mudar a ordem (ou solte no meio de outro bloco para juntar)' : 'Arraste para mudar a ordem', () => {}, 'ed-pegar');
    pegar.addEventListener('pointerdown', arrastarBloco);
    const itens = [pegar,
      botao('cima', 'Subir', acao('subir'), i === 0 ? 'ed-desligado' : ''),
      botao('baixo', 'Descer', acao('descer'), i === lista.length - 1 ? 'ed-desligado' : '')];
    // modo simples: só o essencial (ordem, foto, adicionar abaixo, duplicar, ajustes, excluir); o resto fica no painel
    const simples = !!config.simples;
    if (!simples && config.colunas.includes(tipo)) itens.push(botao('colunas', 'Itens por linha (clique para trocar)', () => trocarColunas(sec)));
    if (sec.querySelector(':scope [data-foto]')) itens.push(botao('foto', 'Escolher foto', () => escolherFoto(selecionado, 'imagem')));
    if (!simples) itens.push(botao('capa', 'Foto de capa (fundo do bloco)', () => escolherFoto(selecionado, 'fundo')));
    itens.push(
      botao('mais', simples ? 'Adicionar uma seção aqui embaixo' : 'Adicionar bloco abaixo', () => mandar({ tipo: 'ervo-inserir', depoisDe: selecionado })),
      botao('duplicar', 'Duplicar', acao('duplicar')));
    // oculta: o olho continua aparecendo para dar para mostrar de novo
    if (!simples || sec.classList.contains('pg-ed-oculto')) itens.push(botao('olho', sec.classList.contains('pg-ed-oculto') ? 'Mostrar na página' : 'Ocultar da página', acao('ocultar')));
    itens.push(
      botao('ajustes', simples ? 'Ajustes desta seção (painel à direita)' : 'Configurar (painel à direita)', acao('configurar')),
      botao('lixeira', 'Excluir', acao('excluir'), 'ed-perigo'));
    barra.replaceChildren(...itens);
    alcaFoto.hidden = !sec.querySelector('img[data-foto], .pg-foto-vazia[data-foto]') || !config.foto.includes(tipo);
    // itens de listas: "×" e setas em cada item; "+ Adicionar" no fim da lista
    for (const lst of sec.querySelectorAll('[data-lista]')) {
      for (const it of lst.querySelectorAll(':scope > [data-indice]')) {
        const n = Number(it.dataset.indice);
        const caixa = document.createElement('div');
        caixa.className = 'ed-item-acoes';
        const item = (acao) => () => mandar({ tipo: 'ervo-item', id: selecionado, acao, indice: n });
        // extras do item: plano em destaque, presencial/online, tirar a foto
        if (it.dataset.destaque != null) caixa.append(botao('estrela', it.dataset.destaque === '1' ? 'Tirar o destaque' : 'Destacar este plano', item('destaque'), it.dataset.destaque === '1' ? 'ed-ligado' : ''));
        if (it.dataset.modalidade) caixa.append(botao('trocar', it.dataset.modalidade === 'online' ? 'Mudar para presencial' : 'Mudar para online', item('modalidade')));
        if (it.querySelector('img[data-foto="item"]')) caixa.append(botao('semFoto', 'Tirar a foto', item('tirar-foto')));
        caixa.append(
          botao('esq', 'Mover para antes', () => mandar({ tipo: 'ervo-item', id: selecionado, acao: 'mover', indice: n, para: n - 1 }), n === 0 ? 'ed-desligado' : ''),
          botao('dir', 'Mover para depois', () => mandar({ tipo: 'ervo-item', id: selecionado, acao: 'mover', indice: n, para: n + 1 })),
          botao('fechar', 'Remover', () => mandar({ tipo: 'ervo-item', id: selecionado, acao: 'remover', indice: n }), 'ed-perigo'));
        it.append(caixa);
      }
      const add = document.createElement('button');
      add.type = 'button'; add.className = 'ed-adicionar'; add.innerHTML = `${icone('mais')} Adicionar ${lst.dataset.rotulo || 'item'}`;
      add.addEventListener('click', (e) => { e.stopPropagation(); mandar({ tipo: 'ervo-item', id: selecionado, acao: 'adicionar' }); });
      lst.after(add);
    }
    // galeria: setas e "×" em cada foto; "+ Adicionar fotos"
    for (const gal of sec.querySelectorAll('[data-galeria]')) {
      for (const it of gal.querySelectorAll(':scope > [data-indice]')) {
        const n = Number(it.dataset.indice);
        const caixa = document.createElement('div');
        caixa.className = 'ed-item-acoes';
        caixa.append(
          botao('esq', 'Mover para antes', () => mandar({ tipo: 'ervo-galeria', id: selecionado, acao: 'mover', indice: n, para: n - 1 }), n === 0 ? 'ed-desligado' : ''),
          botao('dir', 'Mover para depois', () => mandar({ tipo: 'ervo-galeria', id: selecionado, acao: 'mover', indice: n, para: n + 1 })),
          botao('fechar', 'Tirar esta foto', () => mandar({ tipo: 'ervo-galeria', id: selecionado, acao: 'remover', indice: n }), 'ed-perigo'));
        it.append(caixa);
      }
      const add = document.createElement('button');
      add.type = 'button'; add.className = 'ed-adicionar'; add.innerHTML = `${icone('mais')} Adicionar fotos`;
      add.addEventListener('click', (e) => { e.stopPropagation(); escolherFoto(selecionado, 'imagens', true); });
      gal.after(add);
    }
    posicionar();
  }

  // barra da camada: editar/trocar foto, ordem, frente/atrás do conteúdo, duplicar, travar, propriedades, excluir
  function desenharBarraCamada(cam) {
    const t = cam.dataset.ctipo;
    const acao = (a) => () => mandar({ tipo: 'ervo-camada-acao', id: selecionado, camada: camadaSel, acao: a });
    const travada = cam.classList.contains('pg-c-travada');
    const itens = [];
    if (t === 'texto' || t === 'botao') itens.push(botao('lapis', 'Editar o texto (duplo clique ou Enter)', () => editarCamada(cam)));
    if (t === 'imagem') itens.push(botao('foto', 'Trocar a foto', () => escolherFoto(selecionado, 'imagem', false, camadaSel)));
    if (t === 'galeria') itens.push(botao('foto', 'Adicionar fotos', () => escolherFoto(selecionado, 'imagens', true, camadaSel)));
    if (t === 'icone') itens.push(botao('estrela', 'Trocar o ícone (duplo clique)', acao('icone')));
    if (!config.simples) {
      itens.push(
        botao('frente', 'Trazer para a frente (Ctrl+])', acao('frente')),
        botao('tras', 'Enviar para trás (Ctrl+[)', acao('tras')),
        botao('nivel', cam.closest('.pg-camadas-fundo') ? 'Pôr na frente do conteúdo do bloco' : 'Pôr atrás do conteúdo do bloco', acao('nivel'), cam.closest('.pg-camadas-fundo') ? 'ed-ligado' : ''));
    }
    itens.push(botao('duplicar', 'Duplicar (Ctrl+D)', acao('duplicar')));
    // travada: o cadeado continua aparecendo para dar para destravar
    if (!config.simples || travada) itens.push(botao('cadeado', travada ? 'Destravar' : 'Travar no lugar', acao('travar'), travada ? 'ed-ligado' : ''));
    itens.push(
      botao('ajustes', config.simples ? 'Ajustes (painel à direita)' : 'Propriedades (painel à direita)', acao('configurar')),
      botao('lixeira', 'Excluir (Delete)', acao('excluir'), 'ed-perigo'));
    barraCamada.replaceChildren(...itens);
  }

  // ---------- geometria das camadas ----------
  // posição sem o giro (offsetLeft/Top) dentro do palco das camadas, e onde o palco está na tela
  function geometria(cam) {
    const palco = cam.parentElement;
    const p = palco.getBoundingClientRect();
    return { pl: p.left, pt: p.top, pw: palco.clientWidth, ph: palco.clientHeight, x: cam.offsetLeft, y: cam.offsetTop, w: cam.offsetWidth, h: cam.offsetHeight,
      rot: Number(cam.style.getPropertyValue('--rot')) || 0, solta: getComputedStyle(cam).position === 'absolute' };
  }
  // o palco que um bloco teria (até 1200 px no meio, da altura do bloco), para quando ainda não tem camadas
  function palcoDe(sec) {
    const palco = [...sec.querySelectorAll(':scope > .pg-camadas')].find((p) => getComputedStyle(p).position === 'absolute');
    if (palco) { const r = palco.getBoundingClientRect(); return { left: r.left, top: r.top, w: palco.clientWidth, h: palco.clientHeight }; }
    const r = sec.getBoundingClientRect();
    const w = Math.min(r.width, 1200);
    return { left: r.left + (r.width - w) / 2, top: r.top, w, h: r.height };
  }
  const blocoSob = (x, y) => blocos().find((s) => { const r = s.getBoundingClientRect(); return y >= r.top && y < r.bottom && x >= r.left && x < r.right; }) || null;
  const aplicar = (el, mud) => { for (const [k, v] of Object.entries(mud)) el.style.setProperty(`--${{ tamanho: 'tam' }[k] || k}`, v); };

  // ---------- posição das peças (seguem o bloco ao rolar e ao mudar de tamanho) ----------
  function posicionar() {
    const sec = blocoPorId(selecionado);
    if (!sec) return;
    const r = sec.getBoundingClientRect();
    const topo = r.top + scrollY, esq = r.left + scrollX;
    rotulo.style.cssText = `top:${topo}px;left:${esq}px`;
    if (camadaSel) { posicionarCamada(); if (editando) posicionarBarraTexto(); return; }
    barra.style.top = `${Math.max(scrollY + 6, topo + 8)}px`;
    barra.style.left = `${Math.max(6, r.right + scrollX - barra.offsetWidth - 8)}px`;
    alcaEspaco.style.cssText = alcaAltura.style.cssText = `top:${topo + r.height - 7}px;left:${esq + r.width / 2 - 28}px`;
    const wrap = sec.querySelector(':scope > .pg-wrap') || sec.querySelector('.pg-wrap');
    if (wrap) {
      const w = wrap.getBoundingClientRect();
      const meio = Math.min(Math.max(w.top + w.height / 2, r.top + 40), r.bottom - 40) + scrollY;
      alcaEsq.style.cssText = `top:${meio - 28}px;left:${w.left + scrollX - 6}px`;
      alcaDir.style.cssText = `top:${meio - 28}px;left:${Math.min(w.right - 6, document.documentElement.clientWidth - 14) + scrollX}px`; // sem passar da borda (não cria rolagem para o lado)
    }
    const foto = sec.querySelector('[data-foto]');
    if (foto && !alcaFoto.hidden) {
      const f = foto.getBoundingClientRect();
      alcaFoto.style.cssText = `top:${f.bottom + scrollY - 10}px;left:${f.right + scrollX - 10}px`;
    }
    if (editando) posicionarBarraTexto();
  }
  function posicionarCamada() {
    const cam = camadaPorId(camadaSel);
    if (!cam) return;
    const g = geometria(cam);
    moldura.style.cssText = `left:${g.pl + g.x + scrollX}px;top:${g.pt + g.y + scrollY}px;width:${g.w}px;height:${g.h}px;rotate:${g.rot}deg`;
    // empilhada (celular) ou travada: só o contorno, sem pontos
    moldura.classList.toggle('ed-fixa', !g.solta || cam.classList.contains('pg-c-travada'));
    moldura.classList.toggle('ed-so-largura', ['texto', 'botao', 'galeria'].includes(cam.dataset.ctipo));
    const r = cam.getBoundingClientRect();
    const h = barraCamada.offsetHeight;
    const emCima = r.top - h - 40 > 6;
    barraCamada.style.top = `${(emCima ? r.top - h - 40 : r.bottom + 14) + scrollY}px`;
    barraCamada.style.left = `${Math.min(Math.max(6, r.left + r.width / 2 - barraCamada.offsetWidth / 2), innerWidth - barraCamada.offsetWidth - 6) + scrollX}px`;
  }
  let quadro = 0;
  const reposicionar = () => { cancelAnimationFrame(quadro); quadro = requestAnimationFrame(posicionar); };
  addEventListener('scroll', reposicionar, { passive: true });
  addEventListener('resize', reposicionar);
  new ResizeObserver(reposicionar).observe(conteudo);

  // selo com o degrau atual (ou medida, ou giro) enquanto arrasta
  const mostrarSelo = (texto, x, y) => { selo.textContent = texto; selo.hidden = false; selo.style.cssText = `top:${y + scrollY - 34}px;left:${x + scrollX + 12}px`; };
  // destaque do bloco que vai receber algo
  function mostrarAlvo(sec, texto = '') {
    alvo.hidden = !sec;
    if (!sec) return;
    const r = sec.getBoundingClientRect();
    alvo.style.cssText = `top:${r.top + scrollY}px;left:${r.left + scrollX}px;width:${r.width}px;height:${r.height}px`;
    alvo.firstChild.textContent = texto;
  }

  // ---------- alças do bloco: espaço, largura, altura e foto (sempre em degraus; nada de px livre) ----------
  // arrastar mostra o resultado na hora (data-* no próprio bloco) e, ao soltar, pede a mudança ao editor
  function alca(elemento, { chave, degraus, nomes, calcular }) {
    elemento.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const sec = blocoPorId(selecionado);
      if (!sec) return;
      const inicial = sec.dataset[chave] || null;
      const contexto = { x: e.clientX, y: e.clientY, sec, i0: Math.max(0, degraus.indexOf(inicial)) };
      let atual = inicial;
      elemento.setPointerCapture(e.pointerId);
      raiz.classList.add('ed-redimensionando');
      const mover = (ev) => {
        // se a página foi redesenhada no meio do arrasto, segue no bloco novo (mesmo id)
        contexto.sec = blocoPorId(selecionado) || contexto.sec;
        atual = degraus[Math.max(0, Math.min(degraus.length - 1, calcular(ev, contexto)))];
        if (atual) contexto.sec.dataset[chave] = atual; else delete contexto.sec.dataset[chave];
        mostrarSelo(nomes[degraus.indexOf(atual)], ev.clientX, ev.clientY);
        posicionar();
      };
      const soltar = () => {
        elemento.removeEventListener('pointermove', mover);
        selo.hidden = true;
        raiz.classList.remove('ed-redimensionando');
        if (atual !== inicial) mandar({ tipo: 'ervo-estilo', id: selecionado, chave, valor: atual });
      };
      elemento.addEventListener('pointermove', mover);
      elemento.addEventListener('pointerup', soltar, { once: true });
      elemento.addEventListener('pointercancel', soltar, { once: true });
    });
  }
  // espaço: p · (m, o padrão) · g · gg, um degrau a cada 36 px de arrasto
  alca(alcaEspaco, { chave: 'espaco', degraus: ['p', null, 'g', 'gg'], nomes: ['Espaço pequeno', 'Espaço médio', 'Espaço grande', 'Espaço extra'],
    calcular: (ev, c) => c.i0 + Math.round((ev.clientY - c.y) / 36) });
  // altura da seção livre: p · (m, o padrão) · g · gg
  alca(alcaAltura, { chave: 'altura', degraus: ['p', null, 'g', 'gg'], nomes: ['Altura pequena', 'Altura média', 'Altura grande', 'Altura extra'],
    calcular: (ev, c) => c.i0 + Math.round((ev.clientY - c.y) / 60) });
  // largura: o degrau mais perto da largura que o ponteiro "desenha" (o dobro da distância até o meio do conteúdo)
  const LARGURAS = [['estreita', 760], ['media', 960], [null, 1080], ['cheia', 1320]];
  const larguraCalc = (ev, c) => {
    const w = (c.sec.querySelector(':scope > .pg-wrap') || c.sec.querySelector('.pg-wrap')).getBoundingClientRect();
    const desejada = Math.abs(ev.clientX - (w.left + w.width / 2)) * 2;
    let melhor = 0;
    LARGURAS.forEach(([, px], i) => { if (Math.abs(px - desejada) < Math.abs(LARGURAS[melhor][1] - desejada)) melhor = i; });
    return melhor;
  };
  for (const a of [alcaEsq, alcaDir]) {
    alca(a, { chave: 'largura', degraus: LARGURAS.map(([v]) => v), nomes: ['Conteúdo estreito', 'Conteúdo médio', 'Conteúdo padrão', 'Conteúdo largo'], calcular: larguraCalc });
  }
  // foto: p · (m) · g, puxando o canto
  alca(alcaFoto, { chave: 'imagem', degraus: ['p', null, 'g'], nomes: ['Foto pequena', 'Foto média', 'Foto grande'],
    calcular: (ev, c) => c.i0 + Math.round(((ev.clientX - c.x) + (ev.clientY - c.y)) / 70) });

  function trocarColunas(sec) {
    const ordem = [null, '1', '2', '3', '4'];
    const prox = ordem[(ordem.indexOf(sec.dataset.colunas || null) + 1) % ordem.length];
    mandar({ tipo: 'ervo-estilo', id: selecionado, chave: 'colunas', valor: prox });
  }

  // ---------- arrastar o bloco: muda a ordem, ou entra em outro bloco (solto no meio dele) ----------
  function arrastarBloco(e) {
    e.preventDefault(); e.stopPropagation();
    const sec = blocoPorId(selecionado);
    if (!sec) return;
    const lista = blocos();
    const podeEntrar = config.dentro.includes(sec.dataset.tipo);
    let antesDe = sec.nextElementSibling?.dataset?.bloco || null;
    let dentroDe = null, ponto = null;
    const original = antesDe;
    const y0 = e.clientY;
    sec.classList.add('ed-arrastando');
    raiz.classList.add('ed-arrastando-bloco');
    linha.hidden = false;
    const mover = (ev) => {
      if (ev.clientY < 70) scrollBy(0, -14); else if (ev.clientY > innerHeight - 70) scrollBy(0, 14);
      dentroDe = null;
      if (podeEntrar) { // no meio de outro bloco (30% a 70% da altura): entra nele
        const sob = blocoSob(ev.clientX, ev.clientY);
        if (sob && sob !== sec) { const r = sob.getBoundingClientRect(); const f = (ev.clientY - r.top) / r.height; if (f > 0.3 && f < 0.7) dentroDe = sob; }
      }
      if (dentroDe) {
        ponto = { x: ev.clientX, y: ev.clientY };
        linha.hidden = true;
        mostrarAlvo(dentroDe, `Soltar dentro de ${config.nomes[dentroDe.dataset.tipo] || 'outro bloco'}`);
        return;
      }
      mostrarAlvo(null);
      linha.hidden = false;
      const alvoLinha = lista.find((s) => { const r = s.getBoundingClientRect(); return ev.clientY < r.top + r.height / 2; });
      antesDe = alvoLinha ? alvoLinha.dataset.bloco : null;
      const r = (alvoLinha || lista.at(-1)).getBoundingClientRect();
      const y = (alvoLinha ? r.top : r.bottom) + scrollY;
      const c = conteudo.getBoundingClientRect();
      linha.style.cssText = `top:${y - 2}px;left:${c.left + scrollX}px;width:${c.width}px`;
    };
    const soltar = (ev) => {
      document.removeEventListener('pointermove', mover);
      // o destino também é calculado ao soltar (um arrasto rápido pode não ter nenhum "pointermove" no meio)
      const andou = Math.abs(ev.clientY - y0) > 5;
      if (andou) mover(ev);
      sec.classList.remove('ed-arrastando');
      raiz.classList.remove('ed-arrastando-bloco');
      linha.hidden = true;
      mostrarAlvo(null);
      if (andou && dentroDe) {
        const v = palcoDe(dentroDe);
        mandar({ tipo: 'ervo-fundir', id: selecionado, dentroDe: dentroDe.dataset.bloco,
          x: r1((ponto.x - v.left) / v.w * 100), y: r1((ponto.y - v.top) / v.h * 100), largura: Math.round(v.w), altura: Math.round(v.h) });
      } else if (andou && antesDe !== original && antesDe !== selecionado) mandar({ tipo: 'ervo-mover', id: selecionado, antesDe });
    };
    document.addEventListener('pointermove', mover);
    document.addEventListener('pointerup', soltar, { once: true });
  }

  // ---------- camadas: mover (com guias), redimensionar, girar ----------
  // guias: bordas e meio do palco, das outras camadas do bloco e do conteúdo do bloco
  function guiasDe(cam, g) {
    const xs = [0, g.pw / 2, g.pw], ys = [0, g.ph / 2, g.ph];
    const sec = blocoDe(cam);
    for (const outra of sec.querySelectorAll('[data-camada]')) {
      if (outra === cam || getComputedStyle(outra).position !== 'absolute') continue;
      const o = geometria(outra); // os dois palcos (atrás e na frente) têm a mesma posição e tamanho
      xs.push(o.x, o.x + o.w / 2, o.x + o.w); ys.push(o.y, o.y + o.h / 2, o.y + o.h);
    }
    const wrap = sec.querySelector(':scope > .pg-wrap');
    if (wrap) {
      const w = wrap.getBoundingClientRect(), pad = parseFloat(getComputedStyle(wrap).paddingLeft) || 0;
      xs.push(w.left + pad - g.pl, w.right - pad - g.pl);
    }
    return { xs, ys };
  }
  function encaixar(nx, ny, g, guias) {
    const LIMITE = 6;
    let bx = null, by = null;
    for (const off of [0, g.w / 2, g.w]) for (const gx of guias.xs) { const d = gx - (nx + off); if (Math.abs(d) <= LIMITE && (!bx || Math.abs(d) < Math.abs(bx.d))) bx = { d, gx }; }
    for (const off of [0, g.h / 2, g.h]) for (const gy of guias.ys) { const d = gy - (ny + off); if (Math.abs(d) <= LIMITE && (!by || Math.abs(d) < Math.abs(by.d))) by = { d, gy }; }
    guiaV.hidden = !bx; guiaH.hidden = !by;
    if (bx) guiaV.style.cssText = `left:${g.pl + bx.gx + scrollX}px;top:${g.pt + scrollY}px;height:${g.ph}px`;
    if (by) guiaH.style.cssText = `left:${g.pl + scrollX}px;top:${g.pt + by.gy + scrollY}px;width:${g.pw}px`;
    return [nx + (bx?.d || 0), ny + (by?.d || 0)];
  }
  const esconderGuias = () => { guiaV.hidden = guiaH.hidden = true; };

  let toque = null; // último clique numa camada: já estava selecionada? arrastou? (um clique a mais num texto edita)
  function moverCamada(e, cam) {
    const id = cam.dataset.camada;
    const g = geometria(cam);
    toque = { camada: id, mexeu: false, estava: toque?.proxEstava ?? false };
    if (!g.solta || cam.classList.contains('pg-c-travada')) return;
    const x0 = e.clientX, y0 = e.clientY;
    const guias = guiasDe(cam, g);
    let mexeu = false, nx = g.x, ny = g.y, destino = null;
    const mover = (ev) => {
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      if (!mexeu && Math.hypot(dx, dy) < 4) return;
      if (!mexeu) { mexeu = true; toque.mexeu = true; raiz.classList.add('ed-movendo'); terminarEdicao(); }
      nx = g.x + dx; ny = g.y + dy;
      if (ev.altKey) esconderGuias(); else [nx, ny] = encaixar(nx, ny, g, guias);
      aplicar(camadaPorId(id) || cam, { x: (nx / g.pw * 100).toFixed(2), y: (ny / g.ph * 100).toFixed(2) });
      // solta em cima de outro bloco: a camada vai para ele
      const sob = blocoSob(ev.clientX, ev.clientY);
      destino = sob && sob.dataset.bloco !== selecionado ? sob : null;
      mostrarAlvo(destino, destino ? `Mover para ${config.nomes[destino.dataset.tipo] || 'outro bloco'}` : '');
      posicionar();
    };
    const soltar = () => {
      document.removeEventListener('pointermove', mover);
      document.removeEventListener('pointerup', soltar);
      raiz.classList.remove('ed-movendo');
      esconderGuias(); mostrarAlvo(null);
      if (!mexeu) return;
      if (destino) {
        const v = palcoDe(destino);
        mandar({ tipo: 'ervo-camada-bloco', id: selecionado, camada: id, para: destino.dataset.bloco, mudancas: {
          x: r1((g.pl + nx - v.left) / v.w * 100), y: r1((g.pt + ny - v.top) / v.h * 100), l: r1(g.w / v.w * 100), a: r1(g.h / v.w * 100) } });
      } else mandar({ tipo: 'ervo-camada', id: selecionado, camada: id, mudancas: { x: r1(nx / g.pw * 100), y: r1(ny / g.ph * 100) } });
    };
    document.addEventListener('pointermove', mover);
    document.addEventListener('pointerup', soltar);
  }

  // 8 pontos: os lados mudam uma medida, os cantos as duas (foto e galeria mantêm a proporção; Shift mantém em
  // qualquer uma). Texto e botão: os lados mudam a largura e os cantos aumentam a letra junto. O lado oposto fica parado.
  function redimensionar(e, p) {
    e.preventDefault(); e.stopPropagation();
    const cam = camadaPorId(camadaSel);
    if (!cam) return;
    const g = geometria(cam);
    if (!g.solta || cam.classList.contains('pg-c-travada')) return;
    const id = camadaSel, tipo = cam.dataset.ctipo;
    const autoAltura = ['texto', 'botao', 'galeria'].includes(tipo);
    const sx = p.includes('e') ? 1 : p.includes('w') ? -1 : 0;
    const sy = p.includes('s') ? 1 : p.includes('n') ? -1 : 0;
    const canto = !!(sx && sy);
    const escalaLetra = canto && (tipo === 'texto' || tipo === 'botao');
    const th = g.rot * Math.PI / 180, cos = Math.cos(th), sin = Math.sin(th);
    const tam0 = Number(cam.style.getPropertyValue('--tam')) || 0;
    const cx0 = g.x + g.w / 2, cy0 = g.y + g.h / 2;
    const x0 = e.clientX, y0 = e.clientY;
    let res = null;
    raiz.classList.add('ed-redimensionando');
    const mover = (ev) => {
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      const lx = dx * cos + dy * sin, ly = -dx * sin + dy * cos; // o arrasto nos eixos da camada (que pode estar girada)
      let w = Math.max(12, g.w + sx * lx);
      let h = autoAltura ? g.h : Math.max(8, g.h + sy * ly);
      if (canto && !autoAltura && (['imagem', 'galeria', 'icone'].includes(tipo) || ev.shiftKey)) { const s = Math.max(w / g.w, h / g.h); w = g.w * s; h = g.h * s; }
      if (autoAltura && canto) h = g.h * (w / g.w); // estimativa: a altura acompanha
      const dcx = sx * (w - g.w) / 2, dcy = sy * (h - g.h) / 2;
      const cx = cx0 + dcx * cos - dcy * sin, cy = cy0 + dcx * sin + dcy * cos;
      res = { x: r1((cx - w / 2) / g.pw * 100), y: r1((cy - h / 2) / g.ph * 100), l: r1(w / g.pw * 100) };
      if (!autoAltura) res.a = r1(h / g.pw * 100);
      if (escalaLetra && tam0) res.tamanho = Math.round(Math.min(tipo === 'botao' ? 40 : 160, Math.max(tipo === 'botao' ? 10 : 8, tam0 * (w / g.w))));
      const atual = camadaPorId(id) || cam;
      aplicar(atual, res);
      mostrarSelo(`${Math.round(w)} × ${Math.round(autoAltura ? atual.offsetHeight : h)}${res.tamanho ? ` · letra ${res.tamanho}` : ''}`, ev.clientX, ev.clientY);
      posicionar();
    };
    const soltar = () => {
      document.removeEventListener('pointermove', mover);
      document.removeEventListener('pointerup', soltar);
      selo.hidden = true;
      raiz.classList.remove('ed-redimensionando');
      if (res) mandar({ tipo: 'ervo-camada', id: selecionado, camada: id, mudancas: res });
    };
    document.addEventListener('pointermove', mover);
    document.addEventListener('pointerup', soltar);
  }

  function girar(e) {
    e.preventDefault(); e.stopPropagation();
    const cam = camadaPorId(camadaSel);
    if (!cam) return;
    const g = geometria(cam);
    if (!g.solta || cam.classList.contains('pg-c-travada')) return;
    const id = camadaSel;
    const cx = g.pl + g.x + g.w / 2, cy = g.pt + g.y + g.h / 2;
    let rot = g.rot;
    raiz.classList.add('ed-redimensionando');
    const mover = (ev) => {
      let ang = Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180 / Math.PI + 90;
      if (ang > 180) ang -= 360;
      if (ev.shiftKey) ang = Math.round(ang / 15) * 15;
      else { const perto = Math.round(ang / 45) * 45; if (Math.abs(perto - ang) < 4) ang = perto; } // encaixa em 0, 45, 90…
      rot = Math.round(ang) === -180 ? 180 : Math.round(ang);
      aplicar(camadaPorId(id) || cam, { rot });
      mostrarSelo(`${rot}°`, ev.clientX, ev.clientY);
      posicionar();
    };
    const soltar = () => {
      document.removeEventListener('pointermove', mover);
      document.removeEventListener('pointerup', soltar);
      selo.hidden = true;
      raiz.classList.remove('ed-redimensionando');
      if (rot !== g.rot) mandar({ tipo: 'ervo-camada', id: selecionado, camada: id, mudancas: { rot } });
    };
    document.addEventListener('pointermove', mover);
    document.addEventListener('pointerup', soltar);
  }

  // ---------- editar texto no lugar (campos do bloco e textos/botões das camadas) ----------
  const suportaTextoPuro = (() => { const t = document.createElement('div'); t.contentEditable = 'plaintext-only'; return t.contentEditable === 'plaintext-only'; })();
  const MULTILINHA = new Set(['texto', 'resposta', 'horarios', 'subtitulo', 'introducao', 'descricao', 'inclui']);
  const TITULOS = new Set(['H1', 'H2', 'H3']);
  const ehMultilinha = (alvoTexto) => (alvoTexto.classList.contains('pg-c-txt') ? true : alvoTexto.classList.contains('pg-c-btn') ? false : MULTILINHA.has(alvoTexto.dataset.campo));
  const lerTexto = (alvoTexto) => alvoTexto.innerText.replace(/ /g, ' ').replace(/\n$/, '');
  function editar(alvoTexto) {
    if (editando === alvoTexto) return;
    terminarEdicao();
    editando = alvoTexto;
    alvoTexto.textContent = alvoTexto.dataset.bruto || ''; // tira o realce: edita o texto como ele é (com os *asteriscos*)
    alvoTexto.contentEditable = suportaTextoPuro ? 'plaintext-only' : 'true';
    alvoTexto.spellcheck = true;
    alvoTexto.focus();
    const sel = getSelection();
    sel.selectAllChildren(alvoTexto);
    sel.collapseToEnd();
    desenharBarraTexto();
  }
  const editarCamada = (cam) => { const t = cam?.querySelector('.pg-c-txt, .pg-c-btn'); if (t) editar(t); };
  function terminarEdicao() {
    if (!editando) return;
    const alvoTexto = editando;
    editando = null;
    alvoTexto.removeAttribute('contenteditable');
    barraTexto.hidden = true;
    mandar({ tipo: 'ervo-texto-fim' }); // o editor redesenha (realce, textos de ajuda)
  }
  function enviarTexto(alvoTexto) {
    const sec = blocoDe(alvoTexto);
    const cam = alvoTexto.closest('[data-camada]');
    // limites: "titulo" é o do bloco; "item.titulo" é o de um item da lista (ex.: serviço); camada: texto 2000, botão 40
    const chaveLimite = alvoTexto.dataset.item != null ? `item.${alvoTexto.dataset.campo}` : alvoTexto.dataset.campo;
    const limite = cam ? (cam.dataset.ctipo === 'botao' ? 40 : 2000) : config.limites[sec?.dataset.tipo]?.[chaveLimite] || 3000;
    let valor = lerTexto(alvoTexto);
    if (!ehMultilinha(alvoTexto)) valor = valor.replace(/\n+/g, ' ');
    if (valor.length > limite) { valor = valor.slice(0, limite); alvoTexto.textContent = valor; const s = getSelection(); s.selectAllChildren(alvoTexto); s.collapseToEnd(); }
    alvoTexto.dataset.bruto = valor;
    if (cam) mandar({ tipo: 'ervo-camada-texto', id: sec.dataset.bloco, camada: cam.dataset.camada, valor });
    else mandar({ tipo: 'ervo-texto', id: sec.dataset.bloco, campo: alvoTexto.dataset.campo, item: alvoTexto.dataset.item != null ? Number(alvoTexto.dataset.item) : null, valor });
  }
  document.addEventListener('input', (e) => { if (editando && e.target === editando) enviarTexto(editando); });
  document.addEventListener('paste', (e) => { // sem "plaintext-only": cola só o texto
    if (!editando || suportaTextoPuro) return;
    e.preventDefault();
    document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
  });
  document.addEventListener('focusout', (e) => {
    if (editando && e.target === editando && !barraTexto.contains(e.relatedTarget)) terminarEdicao();
  });

  // barra do texto do bloco: destacar palavra (títulos), tamanho do título e alinhamento do bloco
  function desenharBarraTexto() {
    if (!editando) return;
    const cam = editando.closest('[data-camada]');
    if (cam) { barraTextoCamada(cam); return; }
    const sec = blocoDe(editando);
    const itens = [];
    if (TITULOS.has(editando.tagName)) {
      itens.push(botao('estrela', 'Destacar na cor (selecione a palavra)', destacarSelecao));
      const tamanhos = ['p', null, 'g'];
      const i = tamanhos.indexOf(sec.dataset.titulo || null);
      const menor = botaoTexto('A−', 'Título menor', () => mandar({ tipo: 'ervo-estilo', id: sec.dataset.bloco, chave: 'titulo', valor: tamanhos[i - 1] }));
      const maior = botaoTexto('A+', 'Título maior', () => mandar({ tipo: 'ervo-estilo', id: sec.dataset.bloco, chave: 'titulo', valor: tamanhos[i + 1] }));
      menor.disabled = i === 0; maior.disabled = i === 2;
      itens.push(menor, maior);
    }
    const alinhar = (valor, k, rotuloAlinhar) => {
      const b = botao(k, rotuloAlinhar, () => mandar({ tipo: 'ervo-estilo', id: sec.dataset.bloco, chave: 'alinhamento', valor }));
      if ((sec.dataset.alinhamento || null) === valor) b.classList.add('ed-ligado');
      return b;
    };
    itens.push(alinhar('esquerda', 'alinharEsq', 'Alinhar à esquerda'), alinhar('centro', 'alinharCentro', 'Centralizar'));
    mostrarBarraTexto(itens);
  }
  // barra do texto de uma camada: destacar, letra menor/maior, negrito e alinhamento (aplica aqui na hora; o editor
  // guarda sem redesenhar a página, para não interromper a digitação)
  function barraTextoCamada(cam) {
    const id = cam.dataset.camada, ehBotao = cam.dataset.ctipo === 'botao';
    const pedir = (mudancas) => mandar({ tipo: 'ervo-camada', id: selecionado, camada: id, mudancas, local: true });
    const tam = () => Number(cam.style.getPropertyValue('--tam')) || 24;
    const letra = (fator) => () => {
      const n = Math.round(Math.min(ehBotao ? 40 : 160, Math.max(ehBotao ? 10 : 8, fator > 1 ? Math.max(tam() + 1, tam() * fator) : Math.min(tam() - 1, tam() * fator))));
      cam.style.setProperty('--tam', n); pedir({ tamanho: n }); posicionar();
    };
    const itens = [];
    if (!ehBotao) itens.push(botao('estrela', 'Destacar na cor (selecione a palavra)', destacarSelecao));
    itens.push(botaoTexto('A−', 'Letra menor', letra(1 / 1.12)), botaoTexto('A+', 'Letra maior', letra(1.12)));
    if (!ehBotao) {
      const negrito = botao('negrito', 'Negrito', () => { const n = Number(cam.style.fontWeight || 600) >= 700 ? '400' : '700'; cam.style.fontWeight = n; pedir({ peso: n }); desenharBarraTexto(); });
      if (Number(cam.style.fontWeight || 600) >= 700) negrito.classList.add('ed-ligado');
      itens.push(negrito);
      const ALINHA = { esquerda: 'left', centro: 'center', direita: 'right' };
      for (const [v, k, r] of [['esquerda', 'alinharEsq', 'Alinhar à esquerda'], ['centro', 'alinharCentro', 'Centralizar'], ['direita', 'alinharDir', 'Alinhar à direita']]) {
        const b = botao(k, r, () => { cam.style.textAlign = ALINHA[v]; pedir({ alinhar: v }); desenharBarraTexto(); });
        if ((cam.style.textAlign || 'left') === ALINHA[v]) b.classList.add('ed-ligado');
        itens.push(b);
      }
    }
    mostrarBarraTexto(itens);
  }
  function mostrarBarraTexto(itens) {
    for (const b of itens) b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); }); // não tira o foco do texto
    barraTexto.replaceChildren(...itens);
    barraTexto.hidden = false;
    posicionarBarraTexto();
  }
  function posicionarBarraTexto() {
    if (!editando) return;
    const r = editando.getBoundingClientRect();
    barraTexto.style.top = `${Math.max(scrollY + 4, r.top + scrollY - barraTexto.offsetHeight - 8)}px`;
    barraTexto.style.left = `${Math.max(6, r.left + scrollX)}px`;
  }
  // *palavra*: põe ou tira os asteriscos em volta da seleção
  function destacarSelecao() {
    if (!editando) return;
    const sel = getSelection();
    const texto = editando.textContent;
    if (!sel.rangeCount || sel.isCollapsed || !editando.contains(sel.anchorNode)) return;
    const r = sel.getRangeAt(0);
    const pre = document.createRange();
    pre.selectNodeContents(editando);
    pre.setEnd(r.startContainer, r.startOffset);
    const ini = pre.toString().length, fimSel = ini + r.toString().length;
    let novo;
    if (texto[ini - 1] === '*' && texto[fimSel] === '*') novo = texto.slice(0, ini - 1) + texto.slice(ini, fimSel) + texto.slice(fimSel + 1);
    else novo = `${texto.slice(0, ini)}*${texto.slice(ini, fimSel).trim()}*${texto.slice(fimSel)}`;
    editando.textContent = novo;
    enviarTexto(editando);
  }

  // ---------- arrastar do painel do editor (elementos e blocos) e fotos do computador para dentro da página ----------
  const DND = { elemento: 'application/x-ervo-elemento', bloco: 'application/x-ervo-bloco', dentro: 'application/x-ervo-dentro' };
  const tiposDnd = (e) => {
    const tipos = [...(e.dataTransfer?.types || [])];
    return { elemento: tipos.includes(DND.elemento), bloco: tipos.includes(DND.bloco), dentro: tipos.includes(DND.dentro), fotos: tipos.includes('Files') };
  };
  // onde vai: elemento/foto entra no bloco sob o ponteiro (fora dos blocos: numa seção livre nova); bloco entra entre
  // os blocos, ou dentro de um bloco quando solto no meio dele (só os tipos que viram camadas)
  function destinoSoltar(x, y, t) {
    const sec = blocoSob(x, y);
    const noPalco = (s) => { const v = palcoDe(s); return { id: s.dataset.bloco, x: r1((x - v.left) / v.w * 100), y: r1((y - v.top) / v.h * 100), largura: Math.round(v.w), altura: Math.round(v.h) }; };
    if (t.elemento || t.fotos) return sec ? { ...noPalco(sec), sec } : { id: null, depoisDe: blocos().at(-1)?.dataset.bloco || null };
    if (t.dentro && sec) {
      const r = sec.getBoundingClientRect();
      const f = (y - r.top) / r.height;
      if (f > 0.3 && f < 0.7) return { ...noPalco(sec), dentro: true, sec };
    }
    const lista = blocos();
    const proximo = lista.find((s) => { const r = s.getBoundingClientRect(); return y < r.top + r.height / 2; });
    return { antesDe: proximo ? proximo.dataset.bloco : null, linhaEm: proximo || null, fimDaLista: !proximo };
  }
  function indicar(dest, t) {
    if (!dest) { mostrarAlvo(null); linha.hidden = true; return; }
    if (t.elemento || t.fotos) {
      linha.hidden = true;
      if (dest.sec) mostrarAlvo(dest.sec, `${t.fotos ? 'Soltar a foto' : 'Soltar'} em ${config.nomes[dest.sec.dataset.tipo] || 'bloco'}`);
      else { mostrarAlvo(null); linhaNoFim(); }
      return;
    }
    if (dest.dentro) { linha.hidden = true; mostrarAlvo(dest.sec, `Soltar dentro de ${config.nomes[dest.sec.dataset.tipo] || 'bloco'}`); return; }
    mostrarAlvo(null);
    if (dest.linhaEm) {
      const r = dest.linhaEm.getBoundingClientRect(), c = conteudo.getBoundingClientRect();
      linha.style.cssText = `top:${r.top + scrollY - 2}px;left:${c.left + scrollX}px;width:${c.width}px`;
      linha.hidden = false;
    } else linhaNoFim();
  }
  function linhaNoFim() {
    const c = conteudo.getBoundingClientRect();
    linha.style.cssText = `top:${c.bottom + scrollY - 2}px;left:${c.left + scrollX}px;width:${c.width}px`;
    linha.hidden = false;
  }
  document.addEventListener('dragover', (e) => {
    const t = tiposDnd(e);
    if (!t.elemento && !t.bloco && !t.fotos) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (e.clientY < 50) scrollBy(0, -12); else if (e.clientY > innerHeight - 50) scrollBy(0, 12);
    indicar(destinoSoltar(e.clientX, e.clientY, t), t);
  });
  document.addEventListener('dragleave', (e) => { if (!e.relatedTarget || !document.documentElement.contains(e.relatedTarget)) indicar(null); });
  document.addEventListener('drop', (e) => {
    const t = tiposDnd(e);
    if (!t.elemento && !t.bloco && !t.fotos) return;
    e.preventDefault();
    indicar(null);
    const { sec, linhaEm, ...dest } = destinoSoltar(e.clientX, e.clientY, t);
    if (t.fotos && !t.elemento && !t.bloco) {
      const arquivos = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/')).slice(0, 12);
      if (arquivos.length) mandar({ tipo: 'ervo-arquivos', campo: 'soltas', arquivos, ...dest });
      return;
    }
    let item = null;
    try { item = JSON.parse(e.dataTransfer.getData(t.elemento ? DND.elemento : DND.bloco) || 'null'); } catch { item = null; }
    if (item) mandar({ tipo: 'ervo-soltar', item, ...dest });
  });

  // ---------- ícone de um item: a lista dos ícones, para escolher ----------
  function abrirIcones(alvoIcone) {
    const sec = blocoDe(alvoIcone);
    const indice = Number(alvoIcone.dataset.indiceIcone);
    const desenhos = window.ervoIconesItem || {};
    seletorIcones.replaceChildren(...(config.icones?.length ? config.icones : Object.keys(desenhos)).filter((k) => desenhos[k]).map((k) => {
      const b = botao('mais', k, () => { seletorIcones.hidden = true; mandar({ tipo: 'ervo-item', id: sec.dataset.bloco, acao: 'icone', indice, valor: k }); },
        k === alvoIcone.dataset.iconeItem ? 'ed-ligado' : '');
      b.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${desenhos[k]}</svg>`;
      return b;
    }));
    const r = alvoIcone.getBoundingClientRect();
    seletorIcones.hidden = false;
    seletorIcones.style.top = `${r.bottom + scrollY + 6}px`;
    seletorIcones.style.left = `${Math.max(6, Math.min(r.left, innerWidth - seletorIcones.offsetWidth - 6)) + scrollX}px`;
  }

  // ---------- cliques e teclado ----------
  const PECAS = '.ed-barra, .ed-alca, .ed-item-acoes, .ed-adicionar, .ed-fim, .ed-moldura';
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.ed-icones')) seletorIcones.hidden = true;
    if (e.target.closest(PECAS)) return;
    if (editando && editando.contains(e.target)) return; // clique dentro do texto em edição: só move o cursor
    const sec = blocoDe(e.target);
    const cam = e.target.closest('[data-camada]');
    if (cam && sec) {
      e.preventDefault(); // sem selecionar texto nem arrastar a imagem do navegador
      const estava = camadaSel === cam.dataset.camada;
      if (!estava) selecionar(sec.dataset.bloco, { camada: cam.dataset.camada });
      toque = { proxEstava: estava };
      if (e.button === 0) moverCamada(e, cam);
      return;
    }
    if (!sec) { if (!e.target.closest('[contenteditable]')) selecionar(null); return; }
    if (sec.dataset.bloco !== selecionado || camadaSel) selecionar(sec.dataset.bloco);
  });
  document.addEventListener('click', (e) => {
    if (e.target.closest(PECAS)) return;
    const cam = e.target.closest('[data-camada]');
    if (cam) {
      const bloco = blocoDe(cam).dataset.bloco;
      if (e.target.closest('.pg-foto-vazia')) { // lugar vazio: escolher a foto (ou as fotos da galeria)
        escolherFoto(bloco, cam.dataset.ctipo === 'galeria' ? 'imagens' : 'imagem', cam.dataset.ctipo === 'galeria', cam.dataset.camada);
        return;
      }
      // clique a mais num texto já selecionado (sem arrastar): começa a editar, como no Canva
      if (toque?.camada === cam.dataset.camada && toque.estava && !toque.mexeu && ['texto', 'botao'].includes(cam.dataset.ctipo)) editarCamada(cam);
      return;
    }
    const foto = e.target.closest('[data-foto]');
    if (foto) {
      if (foto.dataset.foto === 'item') escolherFoto(blocoDe(foto).dataset.bloco, 'item-imagem', false, null, Number(foto.dataset.indiceFoto));
      else escolherFoto(blocoDe(foto).dataset.bloco, foto.dataset.foto);
      return;
    }
    const iconeItem = e.target.closest('[data-icone-item]');
    if (iconeItem) { abrirIcones(iconeItem); return; }
    const campo = e.target.closest('[data-campo]');
    if (campo) editar(campo);
  });
  document.addEventListener('dblclick', (e) => {
    const cam = e.target.closest('[data-camada]');
    if (!cam || editando) return;
    if (['texto', 'botao'].includes(cam.dataset.ctipo)) editarCamada(cam);
    else if (cam.dataset.ctipo === 'imagem') escolherFoto(blocoDe(cam).dataset.bloco, 'imagem', false, cam.dataset.camada);
    else if (cam.dataset.ctipo === 'galeria') escolherFoto(blocoDe(cam).dataset.bloco, 'imagens', true, cam.dataset.camada);
    else if (cam.dataset.ctipo === 'icone') mandar({ tipo: 'ervo-camada-acao', id: blocoDe(cam).dataset.bloco, camada: cam.dataset.camada, acao: 'icone' });
  });
  document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key;
    if (editando) {
      if (k === 'Escape') { e.preventDefault(); editando.blur(); terminarEdicao(); return; }
      if (k === 'Enter' && !e.shiftKey && !ehMultilinha(editando)) { e.preventDefault(); editando.blur(); return; }
      return; // dentro do texto, Ctrl+Z é o desfazer do próprio texto
    }
    if (mod && k.toLowerCase() === 'z') { e.preventDefault(); mandar({ tipo: e.shiftKey ? 'ervo-refazer' : 'ervo-desfazer' }); return; }
    if (mod && k.toLowerCase() === 'y') { e.preventDefault(); mandar({ tipo: 'ervo-refazer' }); return; }
    if (mod && k.toLowerCase() === 's') { e.preventDefault(); mandar({ tipo: 'ervo-salvar' }); return; }
    if (mod && k.toLowerCase() === 'v') { e.preventDefault(); mandar({ tipo: 'ervo-colar', id: selecionado }); return; }
    if (!selecionado) return;
    if (camadaSel) {
      const cam = camadaPorId(camadaSel);
      const acao = (a) => { e.preventDefault(); mandar({ tipo: 'ervo-camada-acao', id: selecionado, camada: camadaSel, acao: a }); };
      if (k === 'Escape') { e.preventDefault(); selecionar(selecionado); return; }
      if (k === 'Delete' || k === 'Backspace') return acao('excluir');
      if (mod && k.toLowerCase() === 'd') return acao('duplicar');
      if (mod && k.toLowerCase() === 'c') return acao('copiar');
      if (mod && (k === ']' || k === '}')) return acao(e.shiftKey ? 'topo' : 'frente');
      if (mod && (k === '[' || k === '{')) return acao(e.shiftKey ? 'base' : 'tras');
      if (k === 'Enter' && cam && ['texto', 'botao'].includes(cam.dataset.ctipo)) { e.preventDefault(); editarCamada(cam); return; }
      if (cam && k.startsWith('Arrow')) { // empurrar 1 px (Shift: 10 px)
        e.preventDefault();
        const g = geometria(cam);
        if (!g.solta || cam.classList.contains('pg-c-travada')) return;
        const passo = e.shiftKey ? 10 : 1;
        const nx = g.x + (k === 'ArrowLeft' ? -passo : k === 'ArrowRight' ? passo : 0);
        const ny = g.y + (k === 'ArrowUp' ? -passo : k === 'ArrowDown' ? passo : 0);
        const mud = { x: Math.round(nx / g.pw * 1000) / 10, y: Math.round(ny / g.ph * 1000) / 10 };
        aplicar(cam, mud); posicionar();
        mandar({ tipo: 'ervo-camada', id: selecionado, camada: camadaSel, mudancas: mud, chave: 'teclado' });
      }
      return;
    }
    if (k === 'Escape') selecionar(null);
    else if ((k === 'Delete' || k === 'Backspace') && !e.target.closest('input, textarea')) { e.preventDefault(); mandar({ tipo: 'ervo-acao', id: selecionado, acao: 'excluir' }); }
    else if (e.altKey && k === 'ArrowUp') { e.preventDefault(); mandar({ tipo: 'ervo-acao', id: selecionado, acao: 'subir' }); }
    else if (e.altKey && k === 'ArrowDown') { e.preventDefault(); mandar({ tipo: 'ervo-acao', id: selecionado, acao: 'descer' }); }
  });

  // ---------- mensagens do editor ----------
  addEventListener('message', (e) => {
    if (e.origin !== ORIGEM || e.source !== parent) return;
    const m = e.data || {};
    if (m.tipo === 'ervo-config') {
      config = { ...config, ...m.config };
      raiz.classList.toggle('ed-simples', !!config.simples); // modo simples: sem alça de girar (pagina-construtor.css)
      desenharControles();
    }
    if (m.tipo === 'ervo-selecionar') selecionar(m.id, { camada: m.camada || null, avisar: false, rolar: !!m.rolar });
  });
  // a página foi redesenhada (pagina.js): a seleção continua no mesmo bloco e na mesma camada
  document.addEventListener('pg-desenhado', () => {
    if (editando && !document.contains(editando)) { editando = null; barraTexto.hidden = true; }
    seletorIcones.hidden = true;
    selecionar(selecionado, { camada: camadaSel, avisar: false });
  });
  selecionar(null, { avisar: false });
})();
