// Biblioteca de orientações nutricionais: textos prontos para inserir no plano e no relatório.

const estadoOrientacoes = { busca: '', categoria: null };

async function telaOrientacoes() {
  const vez = vezDaTela;
  const lista = await api('GET', '/api/orientacoes');
  const categorias = [...new Set(lista.map((o) => o.categoria || 'Outras'))];
  const conteudo = h('div.lista-orientacoes');
  const busca = h('input', { type: 'search', placeholder: 'Buscar orientação (ex.: constipação, sódio, sono)…', value: estadoOrientacoes.busca, 'aria-label': 'Buscar orientação' });
  const chips = h('div.chips-etiquetas');

  const desenhar = () => {
    const q = semAcento(estadoOrientacoes.busca.trim());
    const filtradas = lista.filter((o) => (!estadoOrientacoes.categoria || (o.categoria || 'Outras') === estadoOrientacoes.categoria)
      && (!q || semAcento(`${o.titulo} ${o.texto} ${o.categoria || ''}`).includes(q)));
    chips.replaceChildren(...categorias.map((c) => h(`button.chip-filtro${estadoOrientacoes.categoria === c ? '.ativo' : ''}`, {
      type: 'button', 'aria-pressed': String(estadoOrientacoes.categoria === c), texto: c,
      onclick: () => { estadoOrientacoes.categoria = estadoOrientacoes.categoria === c ? null : c; desenhar(); },
    })));
    conteudo.replaceChildren(...(filtradas.length ? filtradas.map((o) => h('article.cartao.cartao-orientacao', {},
      h('header', {},
        h('div', {}, h('span.etiqueta', { texto: o.categoria || 'Outras' }), h('h3', { texto: o.titulo })),
        menuAcoes([
          { rotulo: 'Editar', ic: 'editar', acao: () => formOrientacao(o) },
          { rotulo: 'Copiar texto', ic: 'copiar', acao: async () => { await navigator.clipboard.writeText(o.texto).catch(() => {}); aviso('Texto copiado.'); } },
          { rotulo: 'Excluir', ic: 'lixeira', perigo: true, acao: async () => { if (!confirm(`Excluir "${o.titulo}"?`)) return; await api('DELETE', `/api/orientacoes/${o.id}`); aviso('Orientação excluída.'); telaOrientacoes(); } },
        ], { rotulo: `Ações para ${o.titulo}` })),
      h('p.texto-orientacao', { texto: o.texto }))) : [h('p.vazio-mini', { texto: 'Nenhuma orientação encontrada.' })]));
  };
  busca.addEventListener('input', () => { estadoOrientacoes.busca = busca.value; desenhar(); });

  if (telaMudou(vez)) return; // a pessoa já foi para outra tela
  app.replaceChildren(
    h('section.cabecalho', {},
      h('div', {}, h('h1', { texto: 'Orientações' }),
        h('p.sub', { texto: 'Textos prontos para inserir no plano alimentar e no relatório. Edite à vontade: eles são seus.' })),
      h('button.btn.primario', { type: 'button', onclick: () => formOrientacao(null) }, icone('mais', 17), 'Nova orientação')),
    h('div.barra-modelos', {}, busca),
    chips, conteudo);
  desenhar();
}

function formOrientacao(o) {
  const titulo = h('input', { value: o?.titulo || '', placeholder: 'Ex.: Constipação intestinal' });
  const categoria = h('input', { value: o?.categoria || '', placeholder: 'Ex.: Sintomas', list: 'categorias-orientacao' });
  const texto = h('textarea', { rows: 12, placeholder: 'Uma orientação por linha deixa o texto mais fácil de ler.' });
  texto.value = o?.texto || '';
  const erro = h('p.erro', { hidden: true });
  const form = h('form', { novalidate: true },
    h('p.sub.mini', { texto: 'Biblioteca de orientações' }),
    h('h2.titulo-detalhe', { texto: o ? 'Editar orientação' : 'Nova orientação' }),
    h('div.campos', {}, h('label.largo', {}, 'Título *', titulo), h('label.largo', {}, 'Categoria', categoria), h('label.largo', {}, 'Texto *', texto)),
    h('datalist', { id: 'categorias-orientacao' }, ['Geral', 'Sintomas', 'Condições clínicas', 'Comportamento', 'Atividade física'].map((c) => h('option', { value: c }))),
    erro,
    h('div.acoes.fim', {}, h('button.btn', { type: 'button', 'data-fechar': true, texto: 'Cancelar' }), h('button.btn.primario', { type: 'submit', texto: 'Salvar orientação' })));
  const fechar = abrirGaveta(form);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const corpo = { titulo: titulo.value, categoria: categoria.value, texto: texto.value };
    try {
      if (o) await api('PUT', `/api/orientacoes/${o.id}`, corpo); else await api('POST', '/api/orientacoes', corpo);
      fechar(); aviso('Orientação salva.'); telaOrientacoes();
    } catch (err) { erro.textContent = err.message; erro.hidden = false; }
  });
  titulo.focus();
}

// Seletor: escolhe uma ou mais orientações e devolve o texto pronto (título + texto)
async function escolherOrientacoes(aoInserir) {
  const lista = await api('GET', '/api/orientacoes');
  const escolhidas = new Set();
  const busca = h('input', { type: 'search', placeholder: 'Buscar…', 'aria-label': 'Buscar orientação' });
  const itens = h('div.escolha-orientacoes');
  const inserir = h('button.btn.primario', { type: 'button', disabled: true }, 'Inserir');
  const desenhar = () => {
    const q = semAcento(busca.value.trim());
    itens.replaceChildren(...lista.filter((o) => !q || semAcento(`${o.titulo} ${o.texto}`).includes(q)).map((o) => {
      const cb = h('input', { type: 'checkbox', checked: escolhidas.has(o.id) });
      cb.addEventListener('change', () => { cb.checked ? escolhidas.add(o.id) : escolhidas.delete(o.id); inserir.disabled = !escolhidas.size; inserir.textContent = escolhidas.size ? `Inserir ${escolhidas.size}` : 'Inserir'; });
      return h('label.opcao-orientacao', {}, cb, h('span', {}, h('b', { texto: o.titulo }), h('small', { texto: `${o.categoria || 'Outras'} · ${o.texto.split('\n')[0]}` })));
    }));
  };
  busca.addEventListener('input', desenhar);
  const fechar = abrirGaveta(h('div', {},
    h('p.sub.mini', { texto: 'Biblioteca de orientações' }),
    h('h2.titulo-detalhe', { texto: 'Inserir orientações' }),
    busca, itens,
    h('div.acoes.fim.acoes-previa', {}, h('a.btn', { href: '#/orientacoes', texto: 'Gerenciar biblioteca' }), h('span.espaco'), h('button.btn', { type: 'button', 'data-fechar': true, texto: 'Cancelar' }), inserir)));
  inserir.addEventListener('click', () => {
    const texto = lista.filter((o) => escolhidas.has(o.id)).map((o) => `${o.titulo.toUpperCase()}\n${o.texto}`).join('\n\n');
    fechar();
    aoInserir(texto);
  });
  desenhar();
  busca.focus();
}

// Junta texto novo ao que já existe num campo, com uma linha em branco entre eles
function anexarTexto(campo, texto) {
  campo.value = [campo.value.trim(), texto].filter(Boolean).join('\n\n');
  campo.dispatchEvent(new Event('input', { bubbles: true }));
}
