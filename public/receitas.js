// Receitas culinárias: ingredientes da TACO, valores por porção e uso no plano alimentar.

const estadoReceitas = { busca: '', categoria: null };
const CATEGORIAS_RECEITA = ['Café da manhã', 'Lanches', 'Pratos principais', 'Acompanhamentos', 'Saladas', 'Sopas', 'Sobremesas', 'Bebidas'];

// Totais da receita inteira, por porção e por 100 g (cru, somando os ingredientes)
function nutricaoReceita(r) {
  const total = somarNutr(r.ingredientes.map(nutrItem));
  const gramas = r.ingredientes.reduce((s, i) => s + (Number(i.qtd) || 0), 0);
  const porcoes = Number(r.porcoes) > 0 ? Number(r.porcoes) : 1;
  const div = (n) => Object.fromEntries(NUTRIENTES.map((k) => [k, total[k] / n]));
  return {
    total, gramas, porcoes,
    porcao: { ...div(porcoes), incompleto: total.incompleto },
    gramasPorcao: gramas / porcoes,
    por100: gramas > 0 ? { ...Object.fromEntries(NUTRIENTES.map((k) => [k, (total[k] / gramas) * 100])), incompleto: total.incompleto } : null,
  };
}

const textoMacros = (n) => `${fmtNum(n.kcal, 0)} kcal · P ${fmtNum(n.p, 1)} g · C ${fmtNum(n.c, 1)} g · G ${fmtNum(n.g, 1)} g`;

// ---------- Lista ----------

async function telaReceitas() {
  const vez = vezDaTela;
  const [lista] = await Promise.all([api('GET', '/api/receitas'), carregarTaco()]);
  if (telaMudou(vez)) return; // a pessoa já foi para outra tela
  const categorias = [...new Set(lista.map((r) => r.categoria || 'Outras'))];
  const conteudo = h('div.lista-receitas');
  const busca = h('input', { type: 'search', placeholder: 'Buscar receita ou ingrediente…', value: estadoReceitas.busca, 'aria-label': 'Buscar receita' });
  const chips = h('div.chips-etiquetas');

  const desenhar = () => {
    const q = semAcento(estadoReceitas.busca.trim());
    const filtradas = lista.filter((r) => (!estadoReceitas.categoria || (r.categoria || 'Outras') === estadoReceitas.categoria)
      && (!q || semAcento(`${r.titulo} ${r.categoria || ''} ${r.ingredientes.map((i) => i.nome).join(' ')}`).includes(q)));
    chips.replaceChildren(...(categorias.length > 1 ? categorias.map((c) => h(`button.chip-filtro${estadoReceitas.categoria === c ? '.ativo' : ''}`, {
      type: 'button', 'aria-pressed': String(estadoReceitas.categoria === c), texto: c,
      onclick: () => { estadoReceitas.categoria = estadoReceitas.categoria === c ? null : c; desenhar(); },
    })) : []));
    conteudo.replaceChildren(...(filtradas.length ? filtradas.map((r) => {
      const n = nutricaoReceita(r);
      return h('a.cartao.cartao-receita', { href: `#/receita/${r.id}` },
        h('span.etiqueta', { texto: r.categoria || 'Outras' }),
        h('h3', { texto: r.titulo }),
        h('p.sub.mini', { texto: `${fmtNum(n.porcoes, 0)} ${n.porcoes === 1 ? 'porção' : 'porções'}${r.medida_porcao ? ` de ${r.medida_porcao}` : ''} · ${r.ingredientes.length} ingrediente(s)` }),
        h('small.dono-receita', { texto: r.aberta ? `👥 Aberta ao consultório${r.minha ? '' : ` · de ${r.autor || 'outra nutricionista'}`}` : `🔒 Fechada${r.minha ? ' · só você vê' : ` · de ${r.autor || 'outra nutricionista'}`}` }),
        h('div.macros-receita', {},
          h('b', { texto: `${fmtNum(n.porcao.kcal, 0)} kcal` }), h('span', { texto: '/porção' }),
          h('small', { texto: `P ${fmtNum(n.porcao.p, 1)} · C ${fmtNum(n.porcao.c, 1)} · G ${fmtNum(n.porcao.g, 1)}` })));
    }) : [lista.length ? h('p.vazio-mini', { texto: 'Nenhuma receita encontrada.' })
      : h('div.cartao.vazio-exames', {},
        h('div.vazio-icone', { texto: '🥣' }),
        h('h3', { texto: 'Nenhuma receita ainda' }),
        h('p', { texto: 'Cadastre os ingredientes pela TACO e o sistema calcula calorias e macros por porção. Depois é só inserir a receita numa refeição do plano.' }))]));
  };
  busca.addEventListener('input', () => { estadoReceitas.busca = busca.value; desenhar(); });

  app.replaceChildren(
    h('section.cabecalho', {},
      h('div', {}, h('h1', { texto: 'Receitas' }),
        h('p.sub', { texto: 'Receitas com valores calculados pela TACO. Insira no plano alimentar pelo botão "Receita" de cada refeição.' })),
      h('button.btn.primario', { type: 'button', onclick: novaReceita }, icone('mais', 17), 'Nova receita')),
    h('div.barra-modelos', {}, busca),
    chips, conteudo);
  desenhar();
}

async function novaReceita() {
  const titulo = prompt('Nome da receita:');
  if (!titulo?.trim()) return;
  // nasce fechada (só quem criou vê); a nutricionista abre ao consultório se quiser
  const r = await api('POST', '/api/receitas', { titulo: titulo.trim(), porcoes: 1, ingredientes: [], aberta: false });
  irPara(`#/receita/${r.id}`);
}

// cópia para a própria nutricionista (de uma receita aberta de outra pessoa, ou para variar uma sua)
async function duplicarReceita(r) {
  const nova = await api('POST', '/api/receitas', {
    titulo: `${r.titulo} (cópia)`, categoria: r.categoria, porcoes: r.porcoes, medida_porcao: r.medida_porcao,
    ingredientes: r.ingredientes, preparo: r.preparo, aberta: false,
  });
  aviso('Receita duplicada: esta cópia é sua.');
  irPara(`#/receita/${nova.id}`);
}

// ---------- Editor ----------

async function telaReceita(id) {
  const vez = vezDaTela;
  const [r] = await Promise.all([api('GET', `/api/receitas/${id}`), carregarTaco()]);
  if (telaMudou(vez)) return; // a pessoa já foi para outra tela
  const editavel = r.pode_editar; // receita aberta de outra nutricionista: só leitura (pode duplicar)

  const status = h('span.status-salvo', { texto: editavel ? `✓ Salvo em ${dataBR(String(r.atualizado_em).slice(0, 10))}` : `Receita de ${r.autor || 'outra nutricionista'} · só leitura` });
  let timer, pendente = false;
  const salvar = async () => {
    clearTimeout(timer);
    if (!editavel) return;
    pendente = false;
    try {
      const s = await api('PUT', `/api/receitas/${r.id}`, r);
      status.textContent = `✓ Salvo às ${String(s.atualizado_em).slice(11, 16)}`;
      status.className = 'status-salvo';
    } catch (e) {
      status.textContent = `⚠ Não foi possível salvar: ${e.message}`;
      status.className = 'status-salvo erro';
    }
  };
  const mudou = () => {
    pendente = true;
    status.textContent = '● Salvando…';
    status.className = 'status-salvo pendente';
    clearTimeout(timer);
    timer = setTimeout(salvar, 1000);
    atualizarTotais();
  };
  window.addEventListener('hashchange', () => { if (pendente) salvar(); }, { once: true });

  const campo = (chave, attrs, aoMudar) => {
    const el = h('input', { value: r[chave] ?? '', ...attrs });
    el.addEventListener('input', () => { r[chave] = aoMudar ? aoMudar(el.value) : el.value; mudou(); });
    return el;
  };
  const titulo = campo('titulo', { class: 'titulo-plano' }, (v) => v.trim() || 'Receita');
  const categoria = campo('categoria', { list: 'categorias-receita', placeholder: 'Ex.: Lanches' });
  const porcoes = campo('porcoes', { inputmode: 'decimal' }, (v) => { const n = lerNumero(v); return n > 0 ? n : 1; });
  const medida = campo('medida_porcao', { placeholder: 'Ex.: 1 fatia, 1 concha, 1 unidade' });
  const preparo = h('textarea', { rows: 6, placeholder: 'Modo de preparo (um passo por linha)…' });
  preparo.value = r.preparo || '';
  preparo.addEventListener('input', () => { r.preparo = preparo.value; mudou(); });

  const totais = h('div.totais-receita');
  const atualizarTotais = () => {
    const n = nutricaoReceita(r);
    totais.replaceChildren(
      h('div.caixa-total', {}, h('small', { texto: 'Por porção' }), h('b', { texto: `${fmtNum(n.porcao.kcal, 0)} kcal` }),
        h('span', { texto: `P ${fmtNum(n.porcao.p, 1)} g · C ${fmtNum(n.porcao.c, 1)} g · G ${fmtNum(n.porcao.g, 1)} g` }),
        h('span', { texto: `≈ ${fmtNum(n.gramasPorcao, 0)} g de ingredientes` })),
      h('div.caixa-total', {}, h('small', { texto: 'Receita inteira' }), h('b', { texto: `${fmtNum(n.total.kcal, 0)} kcal` }),
        h('span', { texto: `P ${fmtNum(n.total.p, 1)} g · C ${fmtNum(n.total.c, 1)} g · G ${fmtNum(n.total.g, 1)} g` }),
        h('span', { texto: `${fmtNum(n.gramas, 0)} g · fibras ${fmtNum(n.total.fib, 1)} g · sódio ${fmtNum(n.total.na, 0)} mg` })),
      n.total.incompleto ? h('p.sub.mini.cor-baixo', { texto: '⚠ Algum ingrediente está sem valores completos.' }) : null);
  };

  const lista = h('div.ingredientes-receita');
  const desenharIngredientes = () => {
    lista.replaceChildren(...(r.ingredientes.length ? r.ingredientes.map((it, k) => linhaIngrediente(it, k))
      : [h('p.sub.mini', { texto: 'Nenhum ingrediente ainda — busque abaixo.' })]));
    atualizarTotais();
  };
  const linhaIngrediente = (it, k) => {
    const kcal = h('span.num-item');
    const atual = () => { kcal.textContent = `${fmtNum(nutrItem(it).kcal, 0)} kcal`; };
    const qtd = h('input.qtd-item', { inputmode: 'decimal', value: it.qtd ?? '', 'aria-label': 'Quantidade em gramas' });
    qtd.addEventListener('input', () => { const v = lerNumero(qtd.value); it.qtd = v == null || Number.isNaN(v) ? 0 : v; atual(); mudou(); });
    const med = h('input', { value: it.medida || '', placeholder: 'ex.: 2 xíc.', 'aria-label': 'Medida caseira' });
    med.addEventListener('input', () => { it.medida = med.value; mudou(); });
    let nome;
    if (it.manual) {
      const n = h('input', { value: it.nome || '', placeholder: 'Ingrediente' });
      n.addEventListener('input', () => { it.nome = n.value; mudou(); });
      const manuais = ['kcal', 'p', 'c', 'g'].map((x) => {
        const inp = h('input.num-manual', { inputmode: 'decimal', value: it.manual[x] ?? '', placeholder: x === 'kcal' ? 'kcal' : x.toUpperCase(), 'aria-label': x });
        inp.addEventListener('input', () => { const v = lerNumero(inp.value); it.manual[x] = v == null || Number.isNaN(v) ? '' : v; atual(); mudou(); });
        return inp;
      });
      nome = h('div.nome-item', {}, n, h('small.cor-baixo', { texto: 'Fora da TACO: valores da quantidade usada' }), h('div.manuais-ingrediente', {}, manuais));
    } else {
      const a = TACO.porId.get(it.alimento_id);
      nome = h('div.nome-item', {}, h('b', { texto: it.nome }), h('small', { texto: a ? `${fmtNum(a.kcal, 0)} kcal/100 g` : 'não encontrado na TACO' }));
    }
    atual();
    return h('div.linha-ingrediente', {}, nome, h('label.mini-campo', {}, qtd, h('span', { texto: 'g' })), med, kcal,
      h('button.icone-btn.perigo', { type: 'button', title: 'Remover', texto: '✕', onclick: () => { r.ingredientes.splice(k, 1); desenharIngredientes(); mudou(); } }));
  };

  const busca = buscaIngrediente((it) => {
    r.ingredientes.push(it);
    desenharIngredientes(); mudou();
    setTimeout(() => lista.querySelector('.linha-ingrediente:last-child .qtd-item')?.select(), 0);
  });

  // aberta ao consultório × fechada (só quem criou)
  const cbAberta = h('input', { type: 'checkbox', checked: !!r.aberta, role: 'switch', 'aria-checked': String(!!r.aberta), disabled: !editavel });
  const textoAberta = h('small');
  const descreverAberta = () => {
    textoAberta.textContent = r.aberta ? 'Todo o consultório vê e pode usar nos planos. Só você (e a responsável pela conta) altera.'
      : 'Fechada: só você vê esta receita (a responsável pela conta também vê).';
  };
  cbAberta.addEventListener('change', () => { r.aberta = cbAberta.checked; cbAberta.setAttribute('aria-checked', String(r.aberta)); descreverAberta(); mudou(); });
  descreverAberta();

  app.replaceChildren(
    h('section.cabecalho', {},
      h('div.cabecalho-plano', {},
        h('a.voltar', { href: '#/receitas', texto: '← Receitas' }),
        h('span.selo-modelo', { texto: r.aberta ? '🥣 Receita · 👥 aberta' : '🥣 Receita · 🔒 fechada' }),
        titulo),
      h('div.acoes', {},
        h('button.btn', { type: 'button', texto: 'Duplicar', title: 'Cria uma cópia sua desta receita', onclick: () => duplicarReceita(r).catch((e) => aviso(e.message)) }),
        !editavel ? null : h('button.btn.perigo', {
          type: 'button', texto: 'Excluir receita', onclick: async () => {
            if (!confirm(`Excluir a receita "${r.titulo}"? Os planos que já usam a receita não mudam.`)) return;
            pendente = false; clearTimeout(timer);
            await api('DELETE', `/api/receitas/${r.id}`);
            aviso('Receita excluída.');
            irPara('#/receitas');
          },
        }))),
    !editavel ? h('p.aviso-config', { texto: `Esta receita é de ${r.autor || 'outra nutricionista'} e está aberta ao consultório: você pode usá-la nos planos, mas só ela altera. Use "Duplicar" para ter uma cópia sua.` }) : null,
    h('section.cartao', {},
      h('label.linha-config.compartilhar-receita', {},
        h('span.texto-config', {}, h('b', { texto: 'Compartilhar com o consultório' }), textoAberta),
        h('span.chave-config', {}, cbAberta)),
      h('div.campos', {},
        h('label', {}, 'Categoria', categoria),
        h('label', {}, 'Rende (porções)', porcoes),
        h('label', {}, 'Medida da porção', medida)),
      h('datalist', { id: 'categorias-receita' }, CATEGORIAS_RECEITA.map((c) => h('option', { value: c })))),
    h('section.cartao', {}, h('h2', { texto: '🧮 Valores nutricionais' }), totais),
    h('section.cartao', {}, h('h2', { texto: '🥕 Ingredientes' }), lista, busca,
      h('p.sub.mini', { texto: 'Use o peso cru de cada ingrediente. Os valores são da TACO (4ª ed.).' })),
    h('section.cartao', {}, h('h2', { texto: '👩‍🍳 Modo de preparo' }), preparo),
    h('div.barra-salvar', {}, status, h('span.espaco'),
      editavel ? h('button.btn', { type: 'button', onclick: salvar, texto: 'Salvar agora' }) : null,
      h('a.btn.primario', { href: '#/receitas', texto: 'Concluir' })));
  desenharIngredientes();
  if (!editavel) {
    // só leitura: nada de campos editáveis nem busca de ingredientes
    busca.remove();
    for (const el of app.querySelectorAll('.cabecalho-plano input, .cartao input, .cartao textarea, .linha-ingrediente button')) el.disabled = true;
  }
}

// Busca de ingrediente na TACO (com opção de ingrediente manual)
function buscaIngrediente(aoEscolher) {
  const campo = h('input', { type: 'search', placeholder: '🔎 Adicionar ingrediente (ex.: aveia, ovo, banana)…', autocomplete: 'off' });
  const caixa = h('div.resultados-busca', { hidden: true });
  let resultados = [], sel = 0;
  const escolher = (a) => {
    if (a === 'manual' || a.kcal == null) aoEscolher({ nome: a === 'manual' ? campo.value.trim() : a.nome, qtd: 100, medida: '', manual: { kcal: '', p: '', c: '', g: '' } });
    else aoEscolher({ alimento_id: a.id, nome: a.nome, qtd: 100, medida: '' });
    campo.value = '';
    caixa.hidden = true;
  };
  const desenhar = () => {
    caixa.replaceChildren(...resultados.map((a, i) => h(`button.resultado${i === sel ? '.sel' : ''}`, {
      type: 'button', onmousedown: (e) => { e.preventDefault(); escolher(a); },
    }, h('span', {}, nomeComTaco(a)), h('small', { texto: a.kcal != null ? `${fmtNum(a.kcal, 0)} kcal/100 g` : 'sem valores na TACO' }))),
    h(`button.resultado.manual${sel === resultados.length ? '.sel' : ''}`, {
      type: 'button', onmousedown: (e) => { e.preventDefault(); escolher('manual'); },
    }, h('span', { texto: `✎ Adicionar "${campo.value.trim()}" com valores manuais` })));
    caixa.hidden = false;
  };
  campo.addEventListener('input', () => {
    if (!campo.value.trim()) { caixa.hidden = true; return; }
    resultados = TACO.buscar(campo.value);
    sel = 0;
    desenhar();
  });
  campo.addEventListener('keydown', (e) => {
    if (caixa.hidden) return;
    if (e.key === 'ArrowDown') { sel = Math.min(sel + 1, resultados.length); desenhar(); e.preventDefault(); }
    if (e.key === 'ArrowUp') { sel = Math.max(sel - 1, 0); desenhar(); e.preventDefault(); }
    if (e.key === 'Enter') { e.preventDefault(); escolher(sel === resultados.length ? 'manual' : resultados[sel]); }
    if (e.key === 'Escape') caixa.hidden = true;
  });
  campo.addEventListener('blur', () => setTimeout(() => (caixa.hidden = true), 150));
  return h('div.busca-alimento', {}, campo, caixa);
}

// ---------- Inserir no plano ----------
// O item guarda os valores por 100 g da receita (cópia): editar a receita depois não muda planos já entregues.
async function escolherReceita(aoEscolher) {
  const [lista] = await Promise.all([api('GET', '/api/receitas'), carregarTaco()]);
  const busca = h('input', { type: 'search', placeholder: 'Buscar receita…', 'aria-label': 'Buscar receita' });
  const porcoes = h('input', { inputmode: 'decimal', value: '1', 'aria-label': 'Porções' });
  const itens = h('div.lista-escolha-receita');
  const desenhar = () => {
    const q = semAcento(busca.value.trim());
    const filtradas = lista.filter((r) => !q || semAcento(`${r.titulo} ${r.categoria || ''}`).includes(q));
    itens.replaceChildren(...(filtradas.length ? filtradas.map((r) => {
      const n = nutricaoReceita(r);
      return h('button.item-escolha-receita', {
        type: 'button', disabled: !n.por100,
        onclick: () => {
          const qtdPorcoes = lerNumero(porcoes.value) > 0 ? lerNumero(porcoes.value) : 1;
          const unidade = r.medida_porcao || (qtdPorcoes === 1 ? 'porção' : 'porções');
          aoEscolher({
            receita_id: r.id, nome: r.titulo,
            qtd: Math.round(n.gramasPorcao * qtdPorcoes), medida: `${fmtNum(qtdPorcoes, 1)} ${unidade}`,
            subs: '', por100: n.por100,
          });
          fechar();
        },
      }, h('b', { texto: r.titulo }), h('small', { texto: n.por100 ? `${textoMacros(n.porcao)} por porção` : 'sem ingredientes' }));
    }) : [h('p.sub', {}, lista.length ? 'Nenhuma receita encontrada.' : 'Nenhuma receita cadastrada. ', lista.length ? null : h('a', { href: '#/receitas', texto: 'Criar receitas' }))]));
  };
  busca.addEventListener('input', desenhar);
  desenhar();
  const fechar = abrirGaveta(h('div', {},
    h('p.sub.mini', { texto: 'Biblioteca de receitas' }),
    h('h2.titulo-detalhe', { texto: 'Inserir receita na refeição' }),
    h('div.campos', {}, h('label.largo', {}, 'Buscar', busca), h('label', {}, 'Porções', porcoes)),
    itens));
  busca.focus();
}
