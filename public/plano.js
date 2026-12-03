// Plano alimentar: refeições com alimentos da TACO, totais e comparação com a prescrição energética.

const REFEICOES_INICIAIS = [
  ['Café da manhã', '07:00'], ['Lanche da manhã', '10:00'], ['Almoço', '12:30'],
  ['Lanche da tarde', '16:00'], ['Jantar', '19:30'], ['Ceia', '21:30'],
];
const MACROS = [['kcal', 'Calorias', 'kcal', '#64748b'], ['p', 'Proteína', 'g', '#2f80ed'], ['c', 'Carboidrato', 'g', '#27a160'], ['g', 'Gordura', 'g', '#f2994a']];
const NUTRIENTES = ['kcal', 'p', 'c', 'g', 'fib', 'na', 'ca', 'fe', 'k', 'mg', 'zn', 'vc'];

// ---------- TACO ----------

let TACO = null;
const semAcento = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// mesmo formato do campo "taco" do taco.json (espaços e vírgulas normalizados), para achar o nome popular
const chaveNomeTaco = (s) => String(s || '').replace(/\s+/g, ' ').replace(/\s*,\s*/g, ', ').trim();

async function carregarTaco() {
  if (TACO) return TACO;
  const t = await fetch('/taco.json').then((r) => r.json());
  t.porId = new Map(t.alimentos.map((a) => [a.id, a]));
  t.catNome = new Map(t.categorias.map((c) => [c.id, c.nome]));
  // busca pelo nome popular, pelo nome oficial da TACO (a.taco) e pelos sinônimos (a.sin: "suína", "aipim"…)
  for (const a of t.alimentos) a.busca = semAcento([a.nome, a.taco, a.sin].filter(Boolean).join(' '));
  // planos antigos guardam o nome oficial: mostra o popular no lugar (nomeAmigavel, itens do plano)
  t.popularDe = new Map(t.alimentos.filter((a) => a.taco).map((a) => [chaveNomeTaco(a.taco), a.nome]));
  t.buscar = (q, n = 14) => {
    const termos = semAcento(q).split(/[\s,]+/).filter(Boolean);
    if (!termos.length) return [];
    const comeca = (a) => (a.busca.startsWith(termos[0]) ? 0 : 1);
    return t.alimentos.filter((a) => termos.every((x) => a.busca.includes(x)))
      .sort((a, b) => comeca(a) - comeca(b) || a.nome.length - b.nome.length)
      .slice(0, n);
  };
  TACO = t;
  return t;
}

// Nutrientes de um item: TACO (por 100 g × quantidade) ou valores digitados para a porção
function nutrItem(it) {
  const r = Object.fromEntries(NUTRIENTES.map((k) => [k, 0]));
  r.incompleto = false;
  if (it.alimento_id) {
    const a = TACO.porId.get(it.alimento_id);
    const f = (Number(it.qtd) || 0) / 100;
    if (!a) return { ...r, incompleto: true };
    for (const k of NUTRIENTES) {
      if (a[k] == null) { if (['kcal', 'p', 'c', 'g'].includes(k)) r.incompleto = true; } else r[k] = a[k] * f;
    }
  } else if (it.por100) {
    // receita: cópia dos valores por 100 g feita ao inserir
    const f = (Number(it.qtd) || 0) / 100;
    for (const k of NUTRIENTES) r[k] = (Number(it.por100[k]) || 0) * f;
    r.incompleto = !!it.por100.incompleto;
  } else if (it.manual) {
    for (const k of ['kcal', 'p', 'c', 'g']) r[k] = Number(it.manual[k]) || 0;
    r.incompleto = ['kcal', 'p', 'c', 'g'].some((k) => it.manual[k] === '' || it.manual[k] == null);
  }
  return r;
}

function somarNutr(lista) {
  const r = Object.fromEntries(NUTRIENTES.map((k) => [k, 0]));
  r.incompleto = false;
  for (const n of lista) { for (const k of NUTRIENTES) r[k] += n[k]; r.incompleto ||= n.incompleto; }
  return r;
}
const totalRefeicao = (ref) => somarNutr(ref.itens.map(nutrItem));
const totalPlano = (refeicoes) => somarNutr(refeicoes.map(totalRefeicao));
// Opções de uma refeição (Almoço – Opção 1, Opção 2…): a 1ª é a própria refeição (ref.itens, a que entra nos totais
// do dia); as outras ficam em ref.opcoes = [{ nome, itens }] e o paciente escolhe uma. Planos antigos não têm ref.opcoes.
const opcoesDa = (ref) => [{ nome: ref.opcao_nome || '', itens: ref.itens }, ...(Array.isArray(ref.opcoes) ? ref.opcoes : [])];
const MAX_OPCOES = 6;

// ---------- Lista de planos (aba) ----------

async function painelPlanos(container, paciente) {
  const [planos, energia] = await Promise.all([
    api('GET', `/api/pacientes/${paciente.id}/planos`),
    api('GET', `/api/pacientes/${paciente.id}/doc/energia`),
    carregarTaco(),
  ]);
  const meta = energia.dados?.resultado;

  const prescricao = meta
    ? h('div.cartao.faixa-prescricao', {},
      h('span', {}, '🔥 Prescrição: ', h('b', { texto: `${fmtNum(meta.meta_kcal, 0)} kcal` }),
        ` · P ${fmtNum(meta.macros_g.p, 0)} g · C ${fmtNum(meta.macros_g.c, 0)} g · G ${fmtNum(meta.macros_g.g, 0)} g`),
      h('a', { href: `#/paciente/${paciente.id}/energia`, texto: 'alterar' }))
    : h('div.cartao.faixa-prescricao.sem', {},
      h('span', { texto: 'Sem prescrição energética: os planos mostram os totais, mas sem comparar com uma meta.' }),
      h('a', { href: `#/paciente/${paciente.id}/energia`, texto: 'Definir no Gasto energético →' }));

  if (!planos.length) {
    container.replaceChildren(prescricao, h('div.cartao.vazio-exames', {},
      h('div.vazio-icone', { texto: '🍽️' }),
      h('h3', { texto: 'Nenhum plano alimentar ainda' }),
      h('p', { texto: 'Monte as refeições com alimentos da tabela TACO: calorias e macronutrientes são calculados automaticamente.' }),
      h('a.btn.primario', { href: `#/paciente/${paciente.id}/plano/novo`, texto: '+ Criar primeiro plano' })));
    return;
  }

  const ordenados = [...planos].reverse();
  container.replaceChildren(prescricao, h('div.lista-planos', {}, ordenados.map((p, i) => {
    // cardápio com dias diferentes: os números são a média dos dias
    const variaDias = p.dias?.length >= 2;
    const t = variaDias ? mediaDosDias(p.dias) : totalPlano(p.refeicoes);
    const nItens = p.refeicoes.reduce((s, r) => s + r.itens.length, 0);
    return h('article.cartao.cartao-plano', {},
      h('div.plano-topo', {},
        h('div', {},
          h('h3', {}, p.titulo, i === 0 ? h('span.selo-atual', { texto: 'Mais recente' }) : null),
          h('p.sub.mini', { texto: `${dataBR(p.data)} · ${variaDias ? `${p.dias.length} dias diferentes (média)` : `${p.refeicoes.length} refeições · ${nItens} itens`}` })),
        h('div.acoes', {},
          h('a.btn.primario', { href: `#/paciente/${paciente.id}/plano/${p.id}`, texto: 'Abrir' }),
          h('a.btn', { href: `#/paciente/${paciente.id}/plano/${p.id}/pdf`, texto: '📄 PDF' }),
          h('button.btn', {
            texto: 'Duplicar', onclick: async () => {
              const novo = await api('POST', `/api/pacientes/${paciente.id}/planos`, {
                titulo: `${p.titulo} (cópia)`, data: hojeIso(), observacoes: p.observacoes, refeicoes: p.refeicoes, dias: p.dias || [],
              });
              irPara(`#/paciente/${paciente.id}/plano/${novo.id}`);
            },
          }),
          h('button.icone-btn.perigo', {
            title: 'Excluir', texto: '🗑', onclick: async () => {
              if (!confirm(`Excluir o plano "${p.titulo}"?`)) return;
              await api('DELETE', `/api/planos/${p.id}`);
              aviso('Plano excluído.');
              painelPlanos(container, paciente);
            },
          }))),
      h('div.numeros-plano', {}, MACROS.map(([k, nome, un, cor]) => {
        const bruto = meta && (k === 'kcal' ? meta.meta_kcal : meta.macros_g[k]);
        const alvo = bruto > 0 ? bruto : null;
        return h('div.numero-plano', { style: `--cor:${cor}` },
          h('small', { texto: nome }),
          h('b', { texto: `${fmtNum(t[k], 0)} ${un}` }),
          alvo ? h('span', { texto: `${fmtNum((t[k] / alvo) * 100, 0)}% da meta` }) : null);
      })));
  })));
}

// ---------- Modelos ----------

// Escala as quantidades para chegar à meta calórica (arredonda para 5 g; itens manuais escalam os valores digitados)
function escalarRefeicoes(refeicoes, fator) {
  return refeicoes.map((ref) => ({
    ...ref,
    itens: escalarItens(ref.itens, fator),
    ...(ref.opcoes?.length ? { opcoes: ref.opcoes.map((o) => ({ ...o, itens: escalarItens(o.itens, fator) })) } : {}),
  }));
}
function escalarItens(itens, fator) {
  const r5 = (n) => Math.max(5, Math.round((n * fator) / 5) * 5);
  return itens.map((it) => {
    const novo = { ...it };
    if (it.manual) {
      novo.manual = Object.fromEntries(Object.entries(it.manual).map(([k, v]) => [k, v === '' ? '' : Math.round(Number(v) * fator * 10) / 10]));
      if (it.qtd) novo.qtd = r5(Number(it.qtd));
    } else if (it.alimento_id || it.por100) {
      novo.qtd = r5(Number(it.qtd) || 0);
    }
    if (novo.qtd !== it.qtd && it.medida) novo.medida = `${it.medida} — conferir`;
    return novo;
  });
}

function resumoMacros(refeicoes) {
  const t = totalPlano(refeicoes);
  const pct = (g, f) => (t.kcal ? Math.round(((g * f) / t.kcal) * 100) : 0);
  return { t, texto: `P ${fmtNum(t.p, 0)} g (${pct(t.p, 4)}%) · C ${fmtNum(t.c, 0)} g (${pct(t.c, 4)}%) · G ${fmtNum(t.g, 0)} g (${pct(t.g, 9)}%)` };
}

// Etiquetas dos modelos, deduzidas do título e da descrição
const ETIQUETAS_MODELO = [
  ['Emagrecimento', /emagrec|d[ée]ficit/i],
  ['Manutenção', /manuten|equilibrad/i],
  ['Ganho de massa', /hipertrof|ganho de massa|super[áa]vit/i],
  ['Low carb', /low carb/i],
  ['Diabetes', /glic[êe]m|diabet|resist[êe]ncia [àa] insulina/i],
  ['Hipertensão', /hipertens|dash/i],
  ['Fígado e colesterol', /esteatose|dislipid|colesterol/i],
  ['Sem lactose', /sem lactose|intoler[âa]ncia [àa] lactose/i],
  ['Sem glúten', /sem gl[úu]ten|cel[íi]ac/i],
  ['Vegano', /vegan/i],
  ['Vegetariano', /vegetarian/i],
  ['Gestante', /gestan|gr[áa]vid/i],
  ['Idoso', /idoso/i],
];
const etiquetasDe = (m) => ETIQUETAS_MODELO.filter(([, re]) => re.test(`${m.titulo} ${m.descricao || ''}`)).map(([t]) => t);

// O que o cadastro e a anamnese sugerem para este paciente → etiquetas recomendadas (com o motivo)
function sugestoesDoPaciente(p, anamnese) {
  const txt = [p.objetivo, p.patologias, p.alergias, p.observacoes, anamnese?.intolerancias, anamnese?.restricoes?.join?.(' '), anamnese?.queixa]
    .filter(Boolean).join(' ').toLowerCase();
  const anos = idade(p.data_nascimento);
  const s = new Map();
  const add = (tag, motivo) => { if (!s.has(tag)) s.set(tag, motivo); };
  if (/lactose/.test(txt)) add('Sem lactose', 'intolerância à lactose');
  if (/gl[úu]ten|cel[íi]ac/.test(txt)) add('Sem glúten', 'restrição ao glúten');
  if (/diabet|resist[êe]ncia [àa] insulina|glic|pr[ée]-?diab/.test(txt)) add('Diabetes', 'glicemia / resistência à insulina');
  if (/hipertens|press[ãa]o alta/.test(txt)) add('Hipertensão', 'hipertensão');
  if (/esteatose|gordura no f[íi]gado|colesterol|dislipid|triglic/.test(txt)) add('Fígado e colesterol', 'fígado / colesterol');
  if (/gestan|gr[áa]vid/.test(txt) || p.etiquetas?.includes('gestante')) add('Gestante', 'gestação');
  if (/vegan/.test(txt)) add('Vegano', 'alimentação vegana');
  else if (/vegetarian/.test(txt)) add('Vegetariano', 'alimentação vegetariana');
  if (anos != null && anos >= 60) add('Idoso', `${anos} anos`);
  if (/emagrec|perder peso|perda de peso|redu[çc][ãa]o de (peso|gordura)/.test(txt)) add('Emagrecimento', 'objetivo: emagrecimento');
  if (/hipertrof|ganho de massa|massa (magra|muscular)/.test(txt)) add('Ganho de massa', 'objetivo: ganho de massa');
  return s;
}

const estadoNovoPlano = { aba: 'todos', etiqueta: null, busca: '' };

async function telaNovoPlano(pacienteId) {
  const vez = vezDaTela;
  const [paciente, modelos, energia, docAnamnese] = await Promise.all([
    api('GET', `/api/pacientes/${pacienteId}`),
    api('GET', '/api/modelos'),
    api('GET', `/api/pacientes/${pacienteId}/doc/energia`),
    api('GET', `/api/pacientes/${pacienteId}/doc/anamnese`).catch(() => ({})),
    carregarTaco(),
  ]);
  const meta = energia.dados?.resultado;
  const metaKcal = meta?.meta_kcal > 0 ? meta.meta_kcal : null;
  const ajustar = h('input', { type: 'checkbox', checked: !!metaKcal, disabled: !metaKcal, 'aria-label': 'Ajustar as porções à meta do paciente' });

  const criar = async (base) => {
    let refeicoes = base ? structuredClone(base.refeicoes) : refeicoesEmBranco();
    // plano de outro paciente pode ter cardápio por dia: copia os dias inteiros (com as opções de cada refeição)
    let dias = base?.dias?.length >= 2 ? structuredClone(base.dias) : [];
    if (base && metaKcal && ajustar.checked) {
      const total = dias.length ? mediaDosDias(dias).kcal : totalPlano(refeicoes).kcal;
      if (total > 0) {
        refeicoes = escalarRefeicoes(refeicoes, metaKcal / total);
        dias = dias.map((d) => ({ ...d, refeicoes: escalarRefeicoes(d.refeicoes, metaKcal / total) }));
      }
    }
    if (dias.length) refeicoes = dias[0].refeicoes; // a coluna refeicoes guarda o 1º dia
    const novo = await api('POST', `/api/pacientes/${pacienteId}/planos`, {
      titulo: base ? base.titulo.replace(/\s*·\s*~?[\d.]+\s*kcal\s*$/i, '') : 'Plano alimentar',
      data: hojeIso(), observacoes: base?.observacoes || '', refeicoes, dias,
    });
    location.replace(`#/paciente/${pacienteId}/plano/${novo.id}`);
  };

  // dados de cada modelo calculados uma vez
  const sugestoes = sugestoesDoPaciente(paciente, docAnamnese?.dados);
  const itens = modelos.map((m) => {
    const { t } = resumoMacros(m.refeicoes);
    const tags = etiquetasDe(m);
    const motivos = tags.filter((tg) => sugestoes.has(tg)).map((tg) => sugestoes.get(tg));
    // sexo: o "emagrecimento masculino" não é sugerido para mulheres e vice-versa
    const sexoOk = !(/masculino/i.test(m.titulo) && paciente.sexo === 'F') && !(tags.includes('Gestante') && paciente.sexo === 'M');
    const diff = metaKcal && t.kcal ? t.kcal / metaKcal - 1 : null;
    return { m, t, tags, motivos, sexoOk, diff, titulo: m.titulo.replace(/\s*·\s*~?[\d.]+\s*kcal\s*$/i, '') };
  });
  // recomendação: um modelo por necessidade do paciente — condições clínicas e restrições antes dos objetivos;
  // entre modelos da mesma etiqueta, o mais próximo da meta (as porções ainda podem ser ajustadas)
  const OBJETIVOS = ['Emagrecimento', 'Ganho de massa', 'Manutenção'];
  const tagsSugeridas = [...sugestoes.keys()].sort((a, b) => OBJETIVOS.includes(a) - OBJETIVOS.includes(b));
  const recomendados = [];
  for (const tag of tagsSugeridas) {
    const melhor = itens.filter((x) => x.tags.includes(tag) && x.sexoOk && !recomendados.includes(x))
      .sort((a, b) => b.motivos.length - a.motivos.length || Math.abs(a.diff ?? 0) - Math.abs(b.diff ?? 0))[0];
    if (melhor) recomendados.push(melhor);
    if (recomendados.length === 3) break;
  }

  const pctMacro = (x, k, f) => (x.t.kcal ? Math.round(((x.t[k] * f) / x.t.kcal) * 100) : 0);
  const barraMacros = (x) => h('span.barra-macros-modelo', { 'aria-hidden': 'true' },
    h('i.p', { style: `width:${pctMacro(x, 'p', 4)}%` }), h('i.c', { style: `width:${pctMacro(x, 'c', 4)}%` }), h('i.g', { style: `width:${pctMacro(x, 'g', 9)}%` }));
  const seloMeta = (x) => {
    if (x.diff == null) return null;
    const d = Math.round(x.diff * 100);
    if (ajustar.checked) return h('span.selo-meta.ajustado', { texto: `ajusta para ${fmtNum(metaKcal, 0)} kcal` });
    const classe = Math.abs(d) <= 10 ? 'perto' : Math.abs(d) <= 25 ? 'medio' : 'longe';
    return h(`span.selo-meta.${classe}`, { texto: Math.abs(d) <= 3 ? 'na meta' : `${d > 0 ? '+' : '−'}${Math.abs(d)}% da meta` });
  };

  const cartao = (x, destaque = false) => h(`button.cartao.cartao-modelo-novo${destaque ? '.recomendado' : ''}`, {
    type: 'button', onclick: () => previa(x),
    'aria-label': `${x.titulo}, ${fmtNum(x.t.kcal, 0)} kcal. Ver prévia`,
  },
  h('span.topo-cartao-modelo', {},
    h('span.etiquetas-modelo', {}, (x.tags.length ? x.tags : [x.origem ? dataBR(x.m.data) : x.m.pronto ? 'Pré-feito' : 'Meu plano']).map((t) => h('span.etiqueta', { texto: t }))),
    x.m.pronto || x.origem ? null : h('span.etiqueta.meu', { texto: 'Meu' })),
  h('b.titulo-cartao-modelo', { texto: x.titulo }),
  destaque && x.motivos.length ? h('small.motivo-recomendado', {}, icone('check', 14), `Combina com: ${x.motivos.join(', ')}`) : null,
  h('span.linha-kcal-modelo', {}, h('strong', { texto: `${fmtNum(x.t.kcal, 0)} kcal` }), seloMeta(x)),
  barraMacros(x),
  h('small.macros-modelo', { texto: `P ${fmtNum(x.t.p, 0)} g · C ${fmtNum(x.t.c, 0)} g · G ${fmtNum(x.t.g, 0)} g · ${x.m.refeicoes.length} refeições` }));

  // prévia do modelo na gaveta, antes de criar
  function previa(x) {
    const fator = metaKcal && ajustar.checked && x.t.kcal ? metaKcal / x.t.kcal : 1;
    const porDia = x.m.dias?.length >= 2;
    const base1 = porDia ? x.m.dias[0].refeicoes : x.m.refeicoes;
    const refeicoes = fator !== 1 ? escalarRefeicoes(base1, fator) : base1;
    const usar = h('button.btn.primario', { type: 'button', onclick: () => { fechar(); criar(x.m); } }, icone('check', 17), x.origem ? 'Copiar este plano' : 'Usar este modelo');
    const fechar = abrirGaveta(h('div.previa-modelo', {},
      h('p.sub.mini', { texto: x.origem ? `Plano de ${x.origem} · ${dataBR(x.m.data)}` : x.m.pronto ? 'Plano pré-feito' : 'Meu plano' }),
      h('h2.titulo-detalhe', { texto: x.titulo }),
      x.m.descricao ? h('p.sub', { texto: x.m.descricao }) : null,
      porDia ? h('p.sub.mini', { texto: `Cardápio com ${x.m.dias.length} dias diferentes (${x.m.dias.map((d) => d.nome).join(', ')}). A prévia mostra "${x.m.dias[0].nome}"; todos os dias são copiados.` }) : null,
      h('div.detalhe-topo', {},
        h('div', {}, h('span.kpi-rotulo', { texto: 'Modelo' }), h('strong', { texto: `${fmtNum(x.t.kcal, 0)} kcal` })),
        h('div', {}, h('span.kpi-rotulo', { texto: fator !== 1 ? 'Após ajuste' : 'Meta do paciente' }),
          h('strong', { texto: metaKcal ? `${fmtNum(metaKcal, 0)} kcal` : '—' }))),
      fator !== 1 ? h('p.sub.mini', { texto: `As quantidades serão multiplicadas por ${fmtNum(fator, 2)} (arredondadas de 5 em 5 g). As medidas caseiras ficam marcadas com "conferir".` }) : null,
      h('div.refeicoes-previa', {}, refeicoes.map((r) => h('section.refeicao-previa', {},
        h('h4', {}, h('span.hora-previa', { texto: r.horario || '' }), r.nome),
        h('ul', {}, r.itens.map((i) => h('li', {},
          h('span', { texto: i.nome }),
          h('small', { texto: [i.medida, i.qtd ? `${fmtNum(Number(i.qtd), 0)} g` : null].filter(Boolean).join(' · ') }))))))),
      x.m.observacoes ? h('div.nota-detalhe', {}, h('h4', { texto: 'Orientações' }), h('p', { texto: x.m.observacoes })) : null,
      h('div.acoes.fim.acoes-previa', {}, h('button.btn', { type: 'button', 'data-fechar': true, texto: 'Voltar' }), usar)));
    usar.focus();
  }

  // filtros: abas (todos / meus / pré-feitos), etiquetas e busca; ordem: mais perto da meta
  const conteudo = h('div.lista-novo-plano');
  const busca = h('input', { type: 'search', placeholder: 'Buscar (ex.: vegano, 1.600, gestante)…', value: estadoNovoPlano.busca, 'aria-label': 'Buscar modelo' });
  const abas = h('div.segmentado.abas-modelos', { role: 'tablist', 'aria-label': 'Origem do modelo' });
  const chips = h('div.chips-etiquetas', { role: 'group', 'aria-label': 'Filtrar por etiqueta' });
  const todasEtiquetas = ETIQUETAS_MODELO.map(([t]) => t).filter((t) => itens.some((x) => x.tags.includes(t)));

  // ----- copiar o plano de outro paciente (carrega a lista só quando a aba é aberta) -----
  const origem = { pacientes: null, escolhido: null, planos: null, erro: null };
  const itemDePlano = (p, nome) => {
    const t = p.dias?.length >= 2 ? mediaDosDias(p.dias) : totalPlano(p.refeicoes);
    // o título com o nome do outro paciente ("Plano da Bia") não vai para a cópia: sairia no PDF de quem recebe
    const primeiro = semAcento(String(nome).trim().split(/\s+/)[0] || '');
    const titulo = primeiro.length >= 3 && semAcento(p.titulo).includes(primeiro) ? 'Plano alimentar' : p.titulo;
    return { m: { ...p, titulo, pronto: false }, t, tags: [], motivos: [], sexoOk: true, diff: metaKcal && t.kcal ? t.kcal / metaKcal - 1 : null, titulo: p.titulo, origem: nome };
  };
  async function abrirOrigem(pac) {
    origem.escolhido = pac; origem.planos = null;
    estadoNovoPlano.busca = ''; busca.value = '';
    desenhar();
    try {
      const planos = await api('GET', `/api/pacientes/${pac.id}/planos`);
      if (origem.escolhido !== pac) return;
      origem.planos = [...planos].reverse().map((p) => itemDePlano(p, pac.nome));
    } catch (e) { origem.planos = []; aviso(e.message); }
    desenhar();
  }
  function desenharOrigem(q) {
    if (!origem.pacientes) {
      api('GET', '/api/pacientes?ativo=').then((l) => { origem.pacientes = l.filter((p) => String(p.id) !== String(pacienteId)); desenhar(); })
        .catch((e) => { origem.pacientes = []; aviso(e.message); desenhar(); });
      return h('p.sub', { texto: 'Carregando pacientes…' });
    }
    if (origem.escolhido) {
      const lista = (origem.planos || []).filter((x) => !q || x.titulo.toLowerCase().includes(q));
      return h('section.secao-novo-plano', {},
        h('h2.titulo-secao-modelos', {}, h('button.btn.btn-mini', { type: 'button', onclick: () => { origem.escolhido = null; desenhar(); } }, '← Pacientes'),
          `Planos de ${origem.escolhido.nome}`, origem.planos ? h('span.contagem-modelos', { texto: String(lista.length) }) : null),
        !origem.planos ? h('p.sub', { texto: 'Carregando planos…' })
          : h('div.grade-modelos-novo', {}, lista.map((x) => cartao(x)), !lista.length ? h('p.vazio-mini', { texto: 'Este paciente não tem planos alimentares.' }) : null));
    }
    const lista = origem.pacientes.filter((p) => !q || semAcento(p.nome).includes(semAcento(q))).slice(0, 60);
    return h('section.secao-novo-plano', {},
      h('h2.titulo-secao-modelos', {}, 'Escolha o paciente', h('small.ordem-modelos', { texto: '· o plano é copiado inteiro (opções e dias) e você ajusta depois' })),
      h('div.lista-origem-plano', {}, lista.map((p) => h('button.cartao.item-origem-plano', { type: 'button', onclick: () => abrirOrigem(p) },
        h('b', { texto: p.nome }), p.objetivo ? h('small', { texto: p.objetivo }) : null)),
      !lista.length ? h('p.vazio-mini', { texto: 'Nenhum paciente com esse nome.' }) : null));
  }

  function desenhar() {
    const q = estadoNovoPlano.busca.trim().toLowerCase().replace(/\./g, '');
    const lista = itens
      .filter((x) => estadoNovoPlano.aba === 'todos' || (estadoNovoPlano.aba === 'meus' ? !x.m.pronto : x.m.pronto))
      .filter((x) => !estadoNovoPlano.etiqueta || x.tags.includes(estadoNovoPlano.etiqueta))
      .filter((x) => !q || `${x.m.titulo} ${x.m.descricao || ''} ${x.tags.join(' ')}`.toLowerCase().replace(/\./g, '').includes(q))
      .sort((a, b) => (b.sexoOk - a.sexoOk) || (a.diff != null && b.diff != null ? Math.abs(a.diff) - Math.abs(b.diff) : a.titulo.localeCompare(b.titulo)));

    abas.replaceChildren(...[['todos', 'Todos', itens.length], ['meus', 'Meus planos', itens.filter((x) => !x.m.pronto).length], ['prontos', 'Pré-feitos', itens.filter((x) => x.m.pronto).length], ['pacientes', 'De outro paciente', null]]
      .map(([k, t, n]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(estadoNovoPlano.aba === k), onclick: () => {
        // a busca da aba de pacientes procura nomes, não modelos
        if ((k === 'pacientes') !== (estadoNovoPlano.aba === 'pacientes')) { estadoNovoPlano.busca = ''; busca.value = ''; }
        estadoNovoPlano.aba = k; desenhar();
      } },
        t, n != null ? h('span.contagem-modelos', { texto: String(n) }) : null)));
    chips.hidden = estadoNovoPlano.aba === 'pacientes';
    busca.placeholder = estadoNovoPlano.aba === 'pacientes' ? (origem.escolhido ? 'Buscar plano…' : 'Buscar paciente…') : 'Buscar (ex.: vegano, 1.600, gestante)…';
    if (estadoNovoPlano.aba === 'pacientes') return conteudo.replaceChildren(desenharOrigem(estadoNovoPlano.busca.trim().toLowerCase()));
    chips.replaceChildren(...todasEtiquetas.map((t) => h(`button.chip-filtro${estadoNovoPlano.etiqueta === t ? '.ativo' : ''}`, {
      type: 'button', 'aria-pressed': String(estadoNovoPlano.etiqueta === t), texto: t,
      onclick: () => { estadoNovoPlano.etiqueta = estadoNovoPlano.etiqueta === t ? null : t; desenhar(); },
    })));

    const filtrando = q || estadoNovoPlano.etiqueta || estadoNovoPlano.aba !== 'todos';
    conteudo.replaceChildren(
      !filtrando && recomendados.length ? h('section.secao-novo-plano', {},
        h('h2.titulo-secao-modelos', {}, icone('alvo', 18, 'ic-texto'), 'Recomendados para este paciente'),
        h('div.grade-modelos-novo', {}, recomendados.map((x) => cartao(x, true)))) : null,
      h('section.secao-novo-plano', {},
        h('h2.titulo-secao-modelos', {}, filtrando ? 'Resultado' : 'Todos os modelos', h('span.contagem-modelos', { texto: String(lista.length) }),
          metaKcal ? h('small.ordem-modelos', { texto: '· do mais próximo ao mais distante da meta' }) : null),
        h('div.grade-modelos-novo', {},
          !filtrando || estadoNovoPlano.aba !== 'prontos' ? h('button.cartao.cartao-modelo-novo.em-branco', { type: 'button', onclick: () => criar(null) },
            icone('novoItem', 26), h('b.titulo-cartao-modelo', { texto: 'Em branco' }), h('small', { texto: '6 refeições vazias, para montar do zero.' })) : null,
          lista.map((x) => cartao(x)),
          !lista.length ? h('p.vazio-mini', { texto: 'Nenhum modelo com esses filtros.' }) : null)));
  }
  busca.addEventListener('input', () => { estadoNovoPlano.busca = busca.value; desenhar(); });
  ajustar.addEventListener('change', desenhar);

  if (telaMudou(vez)) return; // a pessoa já foi para outra tela
  app.replaceChildren(
    h('section.cabecalho', {}, h('div', {},
      h('a.voltar', { href: `#/paciente/${pacienteId}/plano`, texto: `← ${paciente.nome} · Planos alimentares` }),
      h('h1', { texto: 'Novo plano alimentar' }),
      h('p.sub', { texto: 'Escolha um ponto de partida. Clique num modelo para ver as refeições antes de usar.' }))),
    h('div.cartao.faixa-meta-plano', {},
      h('div.meta-plano-numero', {},
        h('span.kpi-rotulo', { texto: 'Meta do paciente' }),
        h('strong', { texto: metaKcal ? `${fmtNum(metaKcal, 0)} kcal/dia` : 'Sem prescrição' }),
        metaKcal ? null : h('a.sub.mini', { href: `#/paciente/${pacienteId}/energia`, texto: 'Calcular no Gasto energético →' })),
      h('label.opcao-pdf.ajuste-meta', {}, ajustar,
        h('span', {}, h('b', { texto: 'Ajustar as porções à meta' }),
          h('small', { texto: metaKcal ? 'As gramas são multiplicadas proporcionalmente; as medidas caseiras ficam marcadas com "conferir".' : 'Disponível depois de calcular a meta do paciente.' })))),
    h('div.barra-modelos', {}, abas, busca),
    chips,
    conteudo,
    h('p.sub.mini', {}, 'Os modelos são gerenciados em ', h('a', { href: '#/modelos', texto: 'Modelos de plano' }), '.'),
  );
  desenhar();
}

const estadoModelos = { aba: 'meus', busca: '', etiqueta: null };

async function telaModelos() {
  const vez = vezDaTela;
  const [modelos] = await Promise.all([api('GET', '/api/modelos'), carregarTaco()]);
  const meus = modelos.filter((m) => !m.pronto);
  const prontos = modelos.filter((m) => m.pronto);
  if (!meus.length && estadoModelos.aba === 'meus' && !estadoModelos.visitou) estadoModelos.aba = 'prontos'; // sem planos próprios ainda: abre nos pré-feitos
  estadoModelos.visitou = true;

  // cartão compacto em grade: etiquetas, nome, descrição curta, kcal, barra de macros e as ações sempre no rodapé
  const MACROS_CARTAO = [['p', 'Proteína', 4], ['c', 'Carboidrato', 4], ['g', 'Gordura', 9]];
  const cartaoModelo = (m) => {
    const { t } = resumoMacros(m.refeicoes);
    const itens = m.refeicoes.reduce((s, r) => s + r.itens.length, 0);
    const titulo = m.titulo.replace(/\s*·\s*~?[\d.]+\s*kcal\s*$/i, ''); // as kcal já aparecem em destaque no cartão
    const descricao = (m.descricao || '').replace(/\s*\d+\s+refei[çc][õo]es\.?\s*$/i, '').trim(); // "5 refeições." repetia o rodapé
    const pct = (k, f) => (t.kcal ? Math.round(((t[k] * f) / t.kcal) * 100) : 0);
    const copiar = async () => {
      const c = await api('POST', '/api/modelos', { ...m, titulo: m.pronto ? m.titulo : `${m.titulo} (cópia)` });
      estadoModelos.aba = 'meus';
      aviso(m.pronto ? 'Copiado para Meus planos.' : 'Modelo duplicado.');
      irPara(`#/modelo/${c.id}`);
    };
    return h('article.cartao.cartao-modelo', {},
      h('div.topo-cartao-modelo', {},
        h('span.etiquetas-modelo', {},
          h(`span.etiqueta${m.pronto ? '.pronto' : '.meu'}`, { texto: m.pronto ? 'Pré-feito' : 'Meu plano' }),
          etiquetasDe(m).map((tg) => h('span.etiqueta', { texto: tg }))),
        menuAcoes([
          m.pronto ? { rotulo: 'Ver / editar o original', ic: 'editar', href: `#/modelo/${m.id}` } : { rotulo: 'Duplicar', ic: 'copiar', acao: copiar },
          {
            rotulo: 'Excluir', ic: 'lixeira', perigo: true, acao: async () => {
              if (!confirm(`Excluir o modelo "${m.titulo}"? Os planos já criados a partir dele não são afetados.${m.pronto ? '\n\nModelos pré-feitos excluídos não voltam.' : ''}`)) return;
              await api('DELETE', `/api/modelos/${m.id}`);
              aviso('Modelo excluído.');
              telaModelos();
            },
          },
        ], { rotulo: `Ações para ${m.titulo}` })),
      h('h3.titulo-cartao-modelo', {}, h('a', { href: `#/modelo/${m.id}`, texto: titulo })),
      descricao ? h('p.descricao-modelo', { texto: descricao, title: descricao }) : null,
      h('div.kcal-modelo', {},
        h('strong', { texto: `${fmtNum(t.kcal, 0)} kcal` }),
        h('small', { texto: `${m.refeicoes.length} refeições · ${itens} itens` })),
      h('span.barra-macros-modelo', { 'aria-hidden': 'true' }, MACROS_CARTAO.map(([k, , f]) => h(`i.${k}`, { style: `width:${pct(k, f)}%` }))),
      h('ul.legenda-macros-modelo', {}, MACROS_CARTAO.map(([k, nome, f]) => h(`li.${k}`, {},
        h('span', { texto: nome }), h('b', { texto: `${fmtNum(t[k], 0)} g` }), h('small', { texto: `${pct(k, f)}%` })))),
      h('div.rodape-cartao-modelo', {},
        m.pronto
          ? h('button.btn.primario', { type: 'button', texto: 'Usar como base', title: 'Cria uma cópia em Meus planos para você personalizar', onclick: copiar })
          : h('a.btn.primario', { href: `#/modelo/${m.id}`, texto: 'Editar' }),
        m.pronto ? h('a.btn', { href: `#/modelo/${m.id}`, texto: 'Ver refeições' }) : h('button.btn', { type: 'button', texto: 'Duplicar', onclick: copiar })));
  };

  const lista = h('div.grade-modelos-plano');
  const busca = h('input', { type: 'search', placeholder: 'Buscar modelo (ex.: vegano, gestante, 1.600)…', value: estadoModelos.busca, 'aria-label': 'Buscar modelo' });
  const abas = h('div.segmentado.abas-modelos', { role: 'tablist', 'aria-label': 'Categoria' });
  const chips = h('div.chips-etiquetas', { role: 'group', 'aria-label': 'Filtrar por etiqueta' });

  const desenhar = () => {
    const q = estadoModelos.busca.trim().toLowerCase().replace(/\./g, '');
    const daAba = estadoModelos.aba === 'meus' ? meus : prontos;
    // etiquetas (Emagrecimento, Vegano, Gestante…) de quem está na aba: filtro rápido em chips
    const tagsAba = ETIQUETAS_MODELO.map(([tg]) => tg).filter((tg) => daAba.some((m) => etiquetasDe(m).includes(tg)));
    if (!tagsAba.includes(estadoModelos.etiqueta)) estadoModelos.etiqueta = null;
    const atuais = daAba
      .filter((m) => !estadoModelos.etiqueta || etiquetasDe(m).includes(estadoModelos.etiqueta))
      .filter((m) => !q || `${m.titulo} ${m.descricao || ''} ${etiquetasDe(m).join(' ')}`.toLowerCase().replace(/\./g, '').includes(q));
    abas.replaceChildren(
      ...[['meus', 'Meus planos', meus.length], ['prontos', 'Planos pré-feitos', prontos.length]].map(([k, t, n]) => h('button', {
        type: 'button', role: 'tab', 'aria-selected': String(estadoModelos.aba === k),
        onclick: () => { estadoModelos.aba = k; desenhar(); },
      }, t, h('span.contagem-modelos', { texto: String(n) }))));
    chips.hidden = tagsAba.length < 2;
    chips.replaceChildren(...tagsAba.map((tg) => h(`button.chip-filtro${estadoModelos.etiqueta === tg ? '.ativo' : ''}`, {
      type: 'button', 'aria-pressed': String(estadoModelos.etiqueta === tg), texto: tg,
      onclick: () => { estadoModelos.etiqueta = estadoModelos.etiqueta === tg ? null : tg; desenhar(); },
    })));
    lista.replaceChildren(...(atuais.length ? atuais.map(cartaoModelo) : [
      h('div.cartao.vazio-exames', {},
        h('div.vazio-icone', { texto: '📚' }),
        h('h3', { texto: q || estadoModelos.etiqueta ? 'Nenhum modelo encontrado' : estadoModelos.aba === 'meus' ? 'Você ainda não tem planos próprios' : 'Nenhum plano pré-feito' }),
        h('p', {
          texto: q || estadoModelos.etiqueta ? 'Tente outra palavra ou tire o filtro.' : estadoModelos.aba === 'meus'
            ? 'Use "Usar como base" num plano pré-feito, crie um modelo novo ou use "Salvar como modelo" dentro do plano de um paciente.'
            : 'Os planos pré-feitos excluídos não voltam.',
        })),
    ]));
  };
  busca.addEventListener('input', () => { estadoModelos.busca = busca.value; desenhar(); });

  if (telaMudou(vez)) return; // a pessoa já foi para outra tela
  app.replaceChildren(
    h('section.cabecalho', {},
      h('div', {},
        h('h1', { texto: 'Modelos de plano' }),
        h('p.sub', { texto: 'Seus modelos e um pacote de planos pré-feitos por objetivo e condição. Ao criar um plano para um paciente, escolha um deles.' })),
      h('button.btn.primario', {
        texto: '+ Novo modelo', onclick: async () => {
          const m = await api('POST', '/api/modelos', { titulo: 'Novo modelo', refeicoes: refeicoesEmBranco() });
          estadoModelos.aba = 'meus';
          irPara(`#/modelo/${m.id}`);
        },
      })),
    h('div.barra-modelos', {}, abas, busca),
    chips,
    lista,
  );
  desenhar();
}

// ---------- Editor ----------

const prescricaoInconsistente = (meta) => !(meta.meta_kcal > 0) || Object.values(meta.macros_g).some((g) => g < 0);

const refeicoesEmBranco = () => REFEICOES_INICIAIS.map(([nome, horario]) => ({ nome, horario, obs: '', itens: [] }));

async function telaPlano(pacienteId, planoId) {
  if (!planoId) return telaNovoPlano(pacienteId);
  const vez = vezDaTela;

  const [paciente, plano, energia, gestacao] = await Promise.all([
    api('GET', `/api/pacientes/${pacienteId}`),
    api('GET', `/api/planos/${planoId}`),
    api('GET', `/api/pacientes/${pacienteId}/doc/energia`),
    api('GET', `/api/pacientes/${pacienteId}/doc/gestacao`).catch(() => ({})),
    carregarTaco(),
  ]);
  if (telaMudou(vez)) return; // a pessoa já foi para outra tela
  editorPlano({
    plano, meta: energia.dados?.resultado, pacienteId,
    perfil: { sexo: paciente.sexo, idade: idadeEm(paciente.data_nascimento, hojeIso()), gestante: !!gestacao.dados?.ativa },
    urlSalvar: `/api/planos/${plano.id}`,
    voltar: `#/paciente/${pacienteId}/plano`, rotuloVoltar: `${paciente.nome} · Planos alimentares`,
  });
}

async function telaModelo(modeloId) {
  const vez = vezDaTela;
  const [modelo] = await Promise.all([api('GET', `/api/modelos/${modeloId}`), carregarTaco()]);
  if (telaMudou(vez)) return; // a pessoa já foi para outra tela
  editorPlano({
    plano: modelo, meta: null, modelo: true,
    urlSalvar: `/api/modelos/${modelo.id}`,
    voltar: '#/modelos', rotuloVoltar: 'Modelos de plano',
  });
}

// Editor compartilhado: plano de um paciente ou modelo (modelo não tem data, paciente nem meta)
function editorPlano({ plano, meta, pacienteId, perfil = null, modelo = false, urlSalvar, voltar, rotuloVoltar }) {
  // ----- cardápio por dia: plano.refeicoes é sempre o dia que está na tela -----
  if (!Array.isArray(plano.dias)) plano.dias = [];
  let diaAtivo = 0;
  const variaPorDia = () => !modelo && plano.dias.length >= 2;
  if (variaPorDia()) plano.refeicoes = plano.dias[0].refeicoes;
  const usarRefeicoes = (novas) => { plano.refeicoes = novas; if (variaPorDia()) plano.dias[diaAtivo].refeicoes = novas; };

  // ----- salvamento automático -----
  const status = h('span.status-salvo', { texto: `✓ Salvo em ${dataBR(plano.atualizado_em.slice(0, 10))}` });
  let timer, pendente = false;
  const salvar = async () => {
    clearTimeout(timer);
    pendente = false;
    try {
      // a coluna refeicoes guarda o 1º dia (portal, lista de compras e quem não conhece os dias)
      const corpo = modelo ? plano : { ...plano, refeicoes: variaPorDia() ? plano.dias[0].refeicoes : plano.refeicoes, dias: variaPorDia() ? plano.dias : [] };
      const r = await api('PUT', urlSalvar, corpo);
      status.textContent = `✓ Salvo às ${r.atualizado_em.slice(11, 16)}`;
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
    timer = setTimeout(salvar, 1200);
    atualizarTotais();
  };
  window.addEventListener('hashchange', () => { if (pendente) salvar(); }, { once: true });

  // ----- cabeçalho do plano -----
  const campoTitulo = h('input.titulo-plano', { value: plano.titulo });
  campoTitulo.addEventListener('input', () => { plano.titulo = campoTitulo.value.trim() || 'Plano alimentar'; mudou(); });
  const campoData = h('input', { type: 'date', value: plano.data || '' });
  campoData.addEventListener('change', () => { if (campoData.value) { plano.data = campoData.value; mudou(); } });
  const campoDescricao = h('input.descricao-modelo', { value: plano.descricao || '', placeholder: 'Descrição curta do modelo (para quem é, objetivo…)' });
  campoDescricao.addEventListener('input', () => { plano.descricao = campoDescricao.value; mudou(); });
  const campoObs = h('textarea', { rows: 2, placeholder: 'Orientações gerais (hidratação, temperos, horários, dicas…)' });
  campoObs.value = plano.observacoes || '';
  campoObs.addEventListener('input', () => { plano.observacoes = campoObs.value; mudou(); });

  // ----- metas / totais -----
  const painelMetas = h('div.metas-plano');
  const microsEl = h('div.micros-plano');
  const estadoMicros = { aberto: false }; // o painel de micronutrientes continua aberto entre um redesenho e outro
  const totaisRefeicao = new Map(); // ref -> elemento de totais
  const kcalOpcoes = new Set(); // atualizam o kcal das abas "Opção N" a cada mudança

  function atualizarTotais() {
    const t = totalPlano(plano.refeicoes);
    painelMetas.replaceChildren(...MACROS.map(([k, nome, un, cor]) => {
      const bruto = meta && (k === 'kcal' ? meta.meta_kcal : meta.macros_g[k]);
      const alvo = bruto > 0 ? bruto : null; // meta zerada/negativa (prescrição inconsistente) não vira alvo
      const pct = alvo ? (t[k] / alvo) * 100 : null;
      const desvio = pct == null ? null : Math.abs(pct - 100);
      const estado = desvio == null ? '' : desvio <= 5 ? 'ok' : desvio <= 10 ? 'perto' : 'longe';
      return h(`div.meta-macro.${estado}`, { style: `--cor:${cor}` },
        h('div.meta-macro-topo', {}, h('span', { texto: nome }),
          h('b', { texto: `${fmtNum(t[k], 0)}${alvo ? ` / ${fmtNum(alvo, 0)}` : ''} ${un}` })),
        h('div.trilho', {}, h('div.preenchido', { style: `width:${Math.min(pct ?? 0, 100)}%` })),
        h('small', { texto: pct == null ? 'sem meta definida' : `${fmtNum(pct, 0)}% da meta` }));
    }));
    const media = variaPorDia() ? mediaDosDias(plano.dias) : null;
    microsEl.replaceChildren(...[
      media ? h('span.media-semana', { title: 'Média de todos os dias do cardápio' }, `Média dos ${plano.dias.length} dias: `,
        h('b', { texto: `${fmtNum(media.kcal, 0)} kcal · P ${fmtNum(media.p, 0)} · C ${fmtNum(media.c, 0)} · G ${fmtNum(media.g, 0)}` })) : null,
      t.incompleto ? h('span.cor-baixo', { title: 'Há alimentos sem valores completos na TACO ou itens manuais sem números', texto: '⚠ alguns itens sem dados completos' }) : null,
      ativo('micronutrientes') ? painelMicronutrientes(t, perfil, estadoMicros) : null,
    ].filter(Boolean));
    const alvoDia = metaValida(meta);
    for (const [ref, el] of totaisRefeicao) {
      const r = totalRefeicao(ref);
      const alvo = alvoDia && ref.pct > 0 ? (alvoDia.meta_kcal * ref.pct) / 100 : null;
      el.textContent = `${fmtNum(r.kcal, 0)}${alvo ? ` / ${fmtNum(alvo, 0)}` : ''} kcal · P ${fmtNum(r.p, 0)} · C ${fmtNum(r.c, 0)} · G ${fmtNum(r.g, 0)}`;
      const desvio = alvo ? Math.abs(r.kcal / alvo - 1) : null;
      el.className = `totais-refeicao${desvio == null ? '' : desvio <= 0.1 ? ' ok' : ' longe'}`;
      el.title = alvo ? `Meta da refeição: ${fmtNum(ref.pct, 0)}% do dia (${fmtNum(alvo, 0)} kcal)` : '';
    }
    for (const f of kcalOpcoes) f();
  }

  // ----- refeições -----
  const listaRefeicoes = h('div.refeicoes');

  // ----- abas dos dias (cardápio semanal) -----
  const barraDias = h('div.barra-dias');
  function desenharDias() {
    if (modelo) return barraDias.replaceChildren();
    if (!variaPorDia()) {
      barraDias.replaceChildren(h('button.btn.btn-mini', { type: 'button', onclick: () => escolherDias(plano.refeicoes, criarDias) }, '📅 Variar o cardápio por dia'),
        h('small.sub', { texto: 'Todos os dias iguais.' }));
      return;
    }
    const trocar = (j) => { diaAtivo = j; plano.refeicoes = plano.dias[j].refeicoes; desenharDias(); desenharRefeicoes(); };
    barraDias.replaceChildren(
      h('div.abas-dias', { role: 'tablist', 'aria-label': 'Dias do cardápio' }, plano.dias.map((d, j) => h(`button.aba-dia${j === diaAtivo ? '.ativa' : ''}`, {
        type: 'button', role: 'tab', 'aria-selected': String(j === diaAtivo), texto: d.nome, onclick: () => trocar(j),
      }))),
      menuAcoes([
        { rotulo: 'Renomear este dia', ic: 'editar', acao: () => { const n = prompt('Nome do dia:', plano.dias[diaAtivo].nome); if (n?.trim()) { plano.dias[diaAtivo].nome = n.trim().slice(0, 40); desenharDias(); mudou(); } } },
        ...plano.dias.map((d, j) => (j === diaAtivo ? null : { rotulo: `Copiar o cardápio de "${d.nome}" para este dia`, ic: 'copiar', acao: () => {
          if (!confirm(`Substituir as refeições de "${plano.dias[diaAtivo].nome}" pelas de "${d.nome}"?`)) return;
          usarRefeicoes(structuredClone(d.refeicoes)); desenharRefeicoes(); mudou();
        } })),
        plano.dias.length < 7 ? { rotulo: 'Adicionar um dia (cópia deste)', ic: 'mais', acao: () => {
          plano.dias.push({ nome: `Dia ${plano.dias.length + 1}`, refeicoes: structuredClone(plano.refeicoes) }); trocar(plano.dias.length - 1); mudou();
        } } : null,
        plano.dias.length > 2 ? { rotulo: 'Remover este dia', ic: 'lixeira', perigo: true, acao: () => {
          if (!confirm(`Remover o dia "${plano.dias[diaAtivo].nome}"?`)) return;
          plano.dias.splice(diaAtivo, 1); trocar(0); mudou();
        } } : null,
        { rotulo: 'Voltar a todos os dias iguais (fica este dia)', ic: 'reativar', perigo: true, acao: () => {
          if (!confirm(`Todos os dias passam a ter o cardápio de "${plano.dias[diaAtivo].nome}". Os outros dias são descartados. Continuar?`)) return;
          const fica = plano.dias[diaAtivo].refeicoes; plano.dias = []; diaAtivo = 0; plano.refeicoes = fica; desenharDias(); desenharRefeicoes(); mudou();
        } },
      ].filter(Boolean), { rotulo: 'Ações do dia' }));
  }
  const criarDias = (nomes) => {
    plano.dias = nomes.map((nome) => ({ nome, refeicoes: structuredClone(plano.refeicoes) }));
    diaAtivo = 0; plano.refeicoes = plano.dias[0].refeicoes;
    desenharDias(); desenharRefeicoes(); mudou();
    aviso('Cada dia começou com uma cópia do cardápio. Ajuste o que muda em cada um.');
  };

  function desenharRefeicoes() {
    totaisRefeicao.clear();
    kcalOpcoes.clear();
    listaRefeicoes.replaceChildren(...plano.refeicoes.map((ref, i) => cartaoRefeicao(ref, i)),
      h('button.btn.adicionar-refeicao', {
        texto: '+ Adicionar refeição', onclick: () => {
          plano.refeicoes.push({ nome: 'Nova refeição', horario: '', obs: '', itens: [] });
          desenharRefeicoes(); mudou();
        },
      }));
    atualizarTotais();
  }

  function cartaoRefeicao(ref, i) {
    const hora = h('input.hora-refeicao', { type: 'time', value: ref.horario || '' });
    hora.addEventListener('change', () => { ref.horario = hora.value; mudou(); });
    const nome = h('input.nome-refeicao', { value: ref.nome });
    nome.addEventListener('input', () => { ref.nome = nome.value; mudou(); });
    const totais = h('span.totais-refeicao');
    totaisRefeicao.set(ref, totais);

    const mover = (d) => {
      const j = i + d;
      if (j < 0 || j >= plano.refeicoes.length) return;
      [plano.refeicoes[i], plano.refeicoes[j]] = [plano.refeicoes[j], plano.refeicoes[i]];
      desenharRefeicoes(); mudou();
    };

    // opções da refeição: a aba ativa decide onde os alimentos entram (0 = a própria refeição; N = ref.opcoes[N-1])
    let opAtiva = 0;
    const alvo = () => (opAtiva === 0 ? ref : ref.opcoes[opAtiva - 1]);
    const corpo = h('div.itens-refeicao');
    const inserir = (it) => { alvo().itens.push(it); desenharItens(); mudou(); setTimeout(() => corpo.querySelector('.linha-item:last-child .qtd-item')?.select(), 0); };
    const desenharItens = () => {
      const itens = alvo().itens;
      corpo.replaceChildren(...(itens.length
        ? [h('div.cabecalho-itens', {}, ['Alimento', 'Qtd (g)', null, 'kcal', 'P', 'C', 'G', ''].map((t) => (t === null ? cabecalhoMedida() : h('span', { texto: t })))),
          ...itens.map((it, k) => linhaItem(alvo(), it, k, desenharItens))]
        : [h('p.sub.mini.vazio-refeicao', { texto: opAtiva ? 'Esta opção ainda não tem alimentos — busque abaixo.' : 'Nenhum alimento ainda — busque abaixo.' })]));
    };

    const barraOpcoes = h('div.opcoes-refeicao');
    const novaOpcao = (copiar) => {
      if (opcoesDa(ref).length >= MAX_OPCOES) return aviso(`Até ${MAX_OPCOES} opções por refeição.`);
      ref.opcoes = [...(ref.opcoes || []), { nome: '', itens: copiar ? structuredClone(alvo().itens) : [] }];
      opAtiva = ref.opcoes.length;
      desenharOpcoes(); desenharItens(); mudou();
    };
    const removerOpcao = () => {
      const n = alvo().itens.length;
      const nomeOp = opcoesDa(ref)[opAtiva].nome?.trim() || `Opção ${opAtiva + 1}`;
      if (n && !confirm(`Remover "${nomeOp}" e seus ${n} alimento(s)?`)) return;
      if (opAtiva === 0) {
        // a 2ª opção passa a ser a principal (a que entra nos totais do dia)
        const [prox, ...resto] = ref.opcoes;
        ref.itens = prox.itens; ref.opcao_nome = prox.nome || ''; ref.opcoes = resto;
      } else ref.opcoes.splice(opAtiva - 1, 1);
      if (!ref.opcoes.length) { delete ref.opcoes; delete ref.opcao_nome; }
      opAtiva = 0;
      desenharOpcoes(); desenharItens(); mudou();
    };
    function desenharOpcoes() {
      kcalOpcoes.delete(barraOpcoes.atualizar);
      const ops = opcoesDa(ref);
      // com uma opção só, o "+ Opção" fica no topo da refeição (sem linha a mais no cartão)
      botaoOpcaoTopo.hidden = ops.length >= 2;
      if (ops.length < 2) {
        barraOpcoes.hidden = true;
        barraOpcoes.replaceChildren();
        return;
      }
      barraOpcoes.hidden = false;
      // a aba mostra o nome dado pela nutri (Frango, Vegetariana…) ou "Opção N"; duplo clique na aba ativa renomeia
      const abas = ops.map((o, j) => {
        const kcal = h('small');
        const b = h(`button.aba-opcao${j === opAtiva ? '.ativa' : ''}`, {
          type: 'button', role: 'tab', 'aria-selected': String(j === opAtiva),
          onclick: () => { if (j !== opAtiva) { opAtiva = j; desenharOpcoes(); desenharItens(); } },
          ondblclick: () => { if (j === opAtiva) renomearOpcao(); },
        }, h('b', { texto: o.nome?.trim() || `Opção ${j + 1}` }), kcal);
        b.kcal = kcal;
        return b;
      });
      // troca a aba ativa por um campo de nome: Enter ou sair do campo salva, Esc desiste; vazio volta a "Opção N"
      const renomearOpcao = () => {
        const campo = h('input.nome-opcao-aba', {
          value: ops[opAtiva].nome || '', maxlength: 40, placeholder: `Opção ${opAtiva + 1}`,
          'aria-label': `Nome da Opção ${opAtiva + 1}`, title: 'Ex.: Frango, Peixe, Vegetariana, Prática. Enter salva, Esc cancela',
        });
        let fechado = false;
        const fechar = (salvar) => {
          if (fechado) return;
          fechado = true;
          if (salvar) {
            const v = campo.value.trim();
            if (v !== (ops[opAtiva].nome || '').trim()) { if (opAtiva === 0) ref.opcao_nome = v; else alvo().nome = v; mudou(); }
          }
          desenharOpcoes();
        };
        campo.addEventListener('keydown', (e) => {
          if (e.key !== 'Enter' && e.key !== 'Escape') return;
          e.preventDefault(); e.stopPropagation();
          fechar(e.key === 'Enter');
        });
        campo.addEventListener('blur', () => fechar(true));
        abas[opAtiva].replaceWith(campo);
        campo.focus(); campo.select();
      };
      // kcal de cada opção e a diferença para a 1ª (acima de 15% fica em destaque)
      barraOpcoes.atualizar = () => opcoesDa(ref).forEach((o, j) => {
        if (!abas[j]) return;
        const k = somarNutr(o.itens.map(nutrItem)).kcal;
        const k1 = totalRefeicao(ref).kcal;
        const dif = j > 0 && k1 > 0 && k > 0 ? (k / k1 - 1) * 100 : null;
        abas[j].kcal.textContent = `${fmtNum(k, 0)} kcal${dif == null ? '' : ` (${dif >= 0 ? '+' : '−'}${fmtNum(Math.abs(dif), 0)}%)`}`;
        abas[j].kcal.className = dif != null && Math.abs(dif) > 15 ? 'cor-alto' : '';
        abas[j].title = [o.nome?.trim() ? `Opção ${j + 1}` : '', j === 0 ? 'Entra nos totais do dia (as outras aparecem para o paciente como alternativas)' : '',
          dif != null && Math.abs(dif) > 15 ? 'Calorias bem diferentes da 1ª opção' : '',
          j === opAtiva ? 'Duplo clique para renomear' : ''].filter(Boolean).join(' · ');
      });
      kcalOpcoes.add(barraOpcoes.atualizar);
      // uma linha só: abas + "+ Opção" à esquerda; renomear e o menu da opção ativa à direita
      barraOpcoes.className = 'opcoes-refeicao';
      barraOpcoes.replaceChildren(
        h('div.abas-opcoes', { role: 'tablist', 'aria-label': `Opções de ${ref.nome}` }, ...abas,
          ops.length < MAX_OPCOES ? h('button.btn-opcao', { type: 'button', title: 'Nova opção vazia', onclick: () => novaOpcao(false) }, '+ Opção') : null),
        h('div.acoes-opcao', {},
          h('button.icone-btn', { type: 'button', title: 'Renomear esta opção (ex.: Frango, Vegetariana)', 'aria-label': 'Renomear esta opção', onclick: renomearOpcao }, icone('editar', 16)),
          menuAcoes([
            ops.length < MAX_OPCOES ? { rotulo: 'Duplicar esta opção', ic: 'copiar', acao: () => novaOpcao(true) } : null,
            { rotulo: 'Remover esta opção', ic: 'lixeira', perigo: true, acao: removerOpcao },
          ], { rotulo: 'Ações desta opção' })));
      barraOpcoes.atualizar();
    }
    const botaoOpcaoTopo = h('button.btn-opcao', {
      type: 'button', title: 'Outra opção para esta refeição (o paciente escolhe uma). Ex.: almoço com frango ou com peixe',
      onclick: () => novaOpcao(true),
    }, '+ Opção');
    desenharOpcoes();
    desenharItens();

    // observação da refeição: aparece quando tem texto ou quando pedida no menu ⋯ (sem linha vazia em todo cartão)
    const obs = h('input.obs-refeicao', { value: ref.obs || '', placeholder: 'Observação da refeição (ex.: pode trocar a fruta por outra da estação)', hidden: !ref.obs?.trim() });
    obs.addEventListener('input', () => { ref.obs = obs.value; mudou(); });
    obs.addEventListener('blur', () => { if (!obs.value.trim()) obs.hidden = true; });

    // modelos de refeição: salvam/carregam a opção ativa (a aba aberta)
    const nomeDaOpcao = () => (opcoesDa(ref).length > 1 ? opcoesDa(ref)[opAtiva].nome?.trim() || `Opção ${opAtiva + 1}` : '');
    const salvarModelo = () => salvarModeloRefeicao(alvo().itens, [ref.nome, nomeDaOpcao()].filter(Boolean).join(' – ')).catch((e) => aviso(e.message));
    const carregarModelo = () => carregarModeloRefeicao(alvo().itens.length > 0, (itens, substituir) => {
      if (substituir) alvo().itens.length = 0;
      alvo().itens.push(...itens);
      desenharItens(); mudou();
    }).catch((e) => aviso(e.message));
    const menuRefeicao = menuAcoes([
      ativo('modelos') ? { rotulo: 'Salvar como modelo', ic: 'livro', acao: salvarModelo } : null,
      ativo('modelos') ? { rotulo: 'Carregar modelo', ic: 'modelos', acao: carregarModelo } : null,
      { rotulo: 'Observação da refeição', ic: 'nota', acao: () => { obs.hidden = false; obs.focus(); } },
      i > 0 ? { rotulo: 'Mover para cima', ic: 'chevronEsq', acao: () => mover(-1) } : null,
      i < plano.refeicoes.length - 1 ? { rotulo: 'Mover para baixo', ic: 'chevronDir', acao: () => mover(1) } : null,
      {
        rotulo: 'Remover refeição', ic: 'lixeira', perigo: true, acao: () => {
          const n = opcoesDa(ref).reduce((s, o) => s + o.itens.length, 0);
          if (n && !confirm(`Remover "${ref.nome}" e seus ${n} alimento(s)${ref.opcoes?.length ? `, com as ${ref.opcoes.length + 1} opções` : ''}?`)) return;
          plano.refeicoes.splice(i, 1); desenharRefeicoes(); mudou();
        },
      },
    ], { rotulo: `Ações de ${ref.nome}` });

    return h('section.cartao.cartao-refeicao', {},
      h('header.topo-refeicao', {},
        hora, nome, totais,
        h('div.acoes-refeicao', {}, botaoOpcaoTopo, menuRefeicao)),
      barraOpcoes,
      corpo,
      h('div.linha-busca-refeicao', {},
        buscaAlimento(inserir),
        ativo('receitas') ? h('button.btn.btn-mini', { type: 'button', title: 'Inserir uma receita da biblioteca', onclick: () => escolherReceita(inserir).catch((e) => aviso(e.message)) }, icone('receita', 16), 'Receita') : null,
        ativo('modelos') ? h('button.btn.btn-mini', { type: 'button', title: 'Puxar um modelo de refeição salvo para esta refeição', onclick: carregarModelo }, icone('livro', 16), 'Carregar modelo') : null),
      obs);
  }

  function linhaItem(ref, it, k, redesenhar) {
    const n = () => nutrItem(it);
    const celulas = { kcal: h('span.num-item'), p: h('span.num-item'), c: h('span.num-item'), g: h('span.num-item') };
    const atualizarLinha = () => {
      const r = n();
      for (const x of ['kcal', 'p', 'c', 'g']) celulas[x].textContent = fmtNum(r[x], x === 'kcal' ? 0 : 1);
    };

    const qtd = h('input.qtd-item', { inputmode: 'decimal', value: it.qtd ?? '' });
    qtd.addEventListener('input', () => { const v = lerNumero(qtd.value); it.qtd = v == null || Number.isNaN(v) ? 0 : v; atualizarLinha(); mudou(); });
    const medida = h('input.medida-item', { value: it.medida || '', placeholder: 'ex.: 4 col. sopa' });
    // passar o mouse na medida mostra os gramas de cada unidade, pela própria linha ("2 fatias = 50 g → cerca de 25 g cada")
    const dicaMedida = () => { medida.title = gramasPorMedida(it.medida, it.qtd) || 'Medida caseira que vai para o paciente (ex.: 4 col. sopa, 2 fatias)'; };
    medida.addEventListener('input', () => { it.medida = medida.value; dicaMedida(); mudou(); });
    qtd.addEventListener('input', dicaMedida);
    dicaMedida();

    let nomeEl;
    const alimento = it.alimento_id ? TACO.porId.get(it.alimento_id) : null;
    if (it.por100) {
      const campoNome = h('input.nome-exibicao', { value: it.nome || '', title: 'Nome que aparece para o paciente' });
      campoNome.addEventListener('input', () => { it.nome = campoNome.value; mudou(); });
      nomeEl = h('div.nome-item', {}, campoNome, h('small', { texto: `🥣 Receita · ${fmtNum(it.por100.kcal, 0)} kcal/100 g` }));
    } else if (it.manual) {
      // item fora da TACO: nome e valores da porção digitados
      const campoNome = h('input', { value: it.nome || '', placeholder: 'Nome do alimento' });
      campoNome.addEventListener('input', () => { it.nome = campoNome.value; mudou(); });
      nomeEl = h('div.nome-item', {}, campoNome, h('small.cor-baixo', { texto: it.aviso || 'Valores digitados para esta porção' }));
      for (const x of ['kcal', 'p', 'c', 'g']) {
        const inp = h('input.num-manual', { inputmode: 'decimal', value: it.manual[x] ?? '', placeholder: x === 'kcal' ? 'kcal' : x.toUpperCase() });
        inp.addEventListener('input', () => { const v = lerNumero(inp.value); it.manual[x] = v == null || Number.isNaN(v) ? '' : v; mudou(); });
        celulas[x] = inp;
      }
    } else {
      // nome que vai para o paciente: editável; os valores continuam vindo da TACO pelo alimento_id
      const original = alimento?.nome || it.nome;
      // item antigo com o nome oficial da TACO: passa a mostrar o nome popular (não conta como nome editado)
      if (alimento?.taco && chaveNomeTaco(it.nome) === alimento.taco) it.nome = original;
      const campoNome = h('input.nome-exibicao', { value: it.nome || original, title: 'Nome que aparece para o paciente (os valores continuam os da TACO)' });
      const info = h('small');
      const restaurar = h('button.restaurar-nome', { type: 'button', title: 'Voltar ao nome padrão', texto: '↺' });
      const atualizarInfo = () => {
        const editado = it.nome !== original;
        const base = alimento ? `${fmtNum(alimento.kcal, 0)} kcal/100 g · ${TACO.catNome.get(alimento.cat)}` : 'Alimento não encontrado na TACO';
        info.textContent = editado ? `TACO: ${alimento?.taco || original} · ${fmtNum(alimento?.kcal, 0)} kcal/100 g` : base;
        restaurar.hidden = !editado;
      };
      campoNome.addEventListener('input', () => { it.nome = campoNome.value.trim() || original; atualizarInfo(); mudou(); });
      restaurar.addEventListener('click', () => { it.nome = original; campoNome.value = original; atualizarInfo(); mudou(); });
      atualizarInfo();
      nomeEl = h('div.nome-item', {}, h('div.linha-nome', {}, campoNome, restaurar), info);
    }

    const subs = h('textarea.subs-item', { rows: 1, placeholder: 'Substituições (ex.: ou 1 pão francês sem miolo; ou 3 col. sopa de tapioca)' });
    subs.value = it.subs || '';
    subs.addEventListener('input', () => { it.subs = subs.value; mudou(); });
    const linhaSubs = h('div.linha-subs', { hidden: !it.subs }, h('span', { texto: '⇄' }), subs);

    const linha = h('div.linha-item', {},
      nomeEl, qtd, medida, celulas.kcal, celulas.p, celulas.c, celulas.g,
      h('div.acoes-item', {},
        h('button.icone-btn', { title: 'Substituições', texto: '⇄', onclick: () => { linhaSubs.hidden = !linhaSubs.hidden; if (!linhaSubs.hidden) subs.focus(); } }),
        it.alimento_id && ativo('equivalentes') ? h('button.icone-btn', {
          title: 'Sugerir equivalentes (mesmas calorias)', texto: '≈',
          onclick: () => escolherEquivalente(it, (texto) => {
            it.subs = it.subs?.trim() ? `${it.subs.trim()}; ${texto}` : texto;
            subs.value = it.subs; linhaSubs.hidden = false; mudou();
          }),
        }) : null,
        h('button.icone-btn.perigo', { title: 'Remover', texto: '✕', onclick: () => { ref.itens.splice(k, 1); redesenhar(); mudou(); } })),
      linhaSubs);
    if (!it.manual) atualizarLinha();
    return linha;
  }

  function buscaAlimento(aoEscolher) {
    const campo = h('input', { type: 'search', placeholder: '🔎 Adicionar alimento (ex.: arroz integral, banana, frango grelhado)…', autocomplete: 'off' });
    const lista = h('div.resultados-busca', { hidden: true });
    let resultados = [], sel = 0;

    const escolher = (a) => {
      if (a === 'manual') {
        aoEscolher({ nome: campo.value.trim(), qtd: 100, medida: '', subs: '', manual: { kcal: '', p: '', c: '', g: '' } });
      } else if (a.kcal == null) {
        // amostra em reavaliação na TACO: entra como item manual com o nome preenchido
        aoEscolher({ nome: a.nome, qtd: 100, medida: '', subs: '', manual: { kcal: '', p: '', c: '', g: '' }, aviso: 'Sem valores na TACO: digite os da porção' });
      } else {
        aoEscolher({ alimento_id: a.id, nome: a.nome, qtd: 100, medida: '', subs: '' });
      }
      campo.value = '';
      lista.hidden = true;
    };
    const desenhar = () => {
      lista.replaceChildren(...resultados.map((a, i) => h(`button.resultado${i === sel ? '.sel' : ''}`, {
        type: 'button', onmousedown: (e) => { e.preventDefault(); escolher(a); },
      }, h('span', {}, nomeComTaco(a)), h('small', { texto: a.kcal != null ? `${fmtNum(a.kcal, 0)} kcal/100 g · ${TACO.catNome.get(a.cat)}` : 'sem valores na TACO' }))),
      h(`button.resultado.manual${sel === resultados.length ? '.sel' : ''}`, {
        type: 'button', onmousedown: (e) => { e.preventDefault(); escolher('manual'); },
      }, h('span', { texto: `✎ Adicionar "${campo.value.trim()}" com valores manuais` }), h('small', { texto: 'para alimentos que não estão na TACO' })));
      lista.hidden = false;
    };
    campo.addEventListener('input', () => {
      if (!campo.value.trim()) { lista.hidden = true; return; }
      resultados = TACO.buscar(campo.value);
      sel = 0;
      desenhar();
    });
    campo.addEventListener('keydown', (e) => {
      if (lista.hidden) return;
      if (e.key === 'ArrowDown') { sel = Math.min(sel + 1, resultados.length); desenhar(); e.preventDefault(); }
      if (e.key === 'ArrowUp') { sel = Math.max(sel - 1, 0); desenhar(); e.preventDefault(); }
      if (e.key === 'Enter') { e.preventDefault(); escolher(sel === resultados.length ? 'manual' : resultados[sel]); }
      if (e.key === 'Escape') lista.hidden = true;
    });
    campo.addEventListener('blur', () => setTimeout(() => (lista.hidden = true), 150));
    return h('div.busca-alimento', {}, campo, lista);
  }

  const excluir = h('button.btn.perigo', {
    texto: modelo ? 'Excluir modelo' : 'Excluir plano', onclick: async () => {
      if (!confirm(`Excluir ${modelo ? 'o modelo' : 'o plano'} "${plano.titulo}"?`)) return;
      pendente = false;
      clearTimeout(timer);
      await api('DELETE', urlSalvar);
      aviso(modelo ? 'Modelo excluído.' : 'Plano excluído.');
      irPara(voltar);
    },
  });

  app.replaceChildren(
    h('section.cabecalho', {},
      h('div.cabecalho-plano', {},
        h('a.voltar', { href: voltar, texto: `← ${rotuloVoltar}` }),
        modelo ? h('span.selo-modelo', { texto: '📚 Modelo de plano' }) : null,
        campoTitulo,
        modelo ? campoDescricao : null),
      modelo
        ? h('div.acoes', {}, excluir)
        : h('div.acoes', {},
          h('label.data-plano', {}, 'Data', campoData),
          h('a.btn', {
            href: `#/paciente/${pacienteId}/plano/${plano.id}/pdf`, texto: '📄 PDF',
            onclick: async (e) => { // garante que a última alteração entre no PDF
              e.preventDefault();
              if (pendente) await salvar();
              irPara(`#/paciente/${pacienteId}/plano/${plano.id}/pdf`);
            },
          }),
          !ativo('lista_compras') ? null : h('a.btn', {
            href: `#/paciente/${pacienteId}/plano/${plano.id}/compras`,
            onclick: async (e) => { e.preventDefault(); if (pendente) await salvar(); irPara(`#/paciente/${pacienteId}/plano/${plano.id}/compras`); },
          }, icone('carrinho', 17), 'Lista de compras'),
          // ações menos usadas ficam no ⋯ (a barra do topo fica só com o que se usa toda hora)
          menuAcoes([
            ativo('modelos') ? {
              rotulo: 'Salvar o plano como modelo', ic: 'livro', acao: async () => {
                const nome = prompt('Nome do modelo de plano:', plano.titulo === 'Plano alimentar' ? '' : plano.titulo);
                if (!nome?.trim()) return;
                await api('POST', '/api/modelos', {
                  titulo: nome.trim(), observacoes: plano.observacoes,
                  refeicoes: plano.refeicoes, descricao: `Criado a partir de um plano em ${dataBR(hojeIso())}.`,
                }).then(() => aviso(`Modelo "${nome.trim()}" salvo.`), (e) => aviso(e.message));
              },
            } : null,
            { rotulo: 'Excluir plano', ic: 'lixeira', perigo: true, acao: () => excluir.click() },
          ], { rotulo: 'Mais ações do plano' }))),
    h('div.cartao.painel-metas-plano', {},
      modelo ? h('p.sub.mini', { texto: 'Modelo: os totais são calculados pela TACO. A comparação com a meta aparece quando o modelo é usado num paciente.' })
        : !meta ? h('p.sub.mini', {}, 'Sem prescrição energética para comparar. ', h('a', { href: `#/paciente/${pacienteId}/energia`, texto: 'Definir no Gasto energético' }))
        : prescricaoInconsistente(meta) ? h('p.nota-grupo.sem-margem', {}, '⚠ A prescrição energética está inconsistente: proteína + gordura passam da meta calórica e o carboidrato ficou negativo. ',
          h('a', { href: `#/paciente/${pacienteId}/energia`, texto: 'Revisar no Gasto energético' })) : null,
      painelMetas, microsEl,
      h('div.acoes-metas-plano', {},
        ativo('equivalentes') ? h('button.btn.btn-mini', {
          type: 'button', title: 'Preenche as substituições vazias com 2 equivalentes da TACO (mesmas calorias)',
          onclick: () => {
            const n = sugerirSubstituicoes(plano.refeicoes);
            if (!n) return aviso('Todos os alimentos da TACO deste dia já têm substituições.');
            desenharRefeicoes(); mudou();
            aviso(`Substituições sugeridas para ${n} alimento(s)${variaPorDia() ? ' deste dia' : ''}. Revise antes de entregar.`);
          },
        }, '⇄ Sugerir substituições') : null,
        !modelo && metaValida(meta) ? h('button.btn.btn-mini', {
          type: 'button', title: 'Divide a meta do dia entre as refeições e ajusta as quantidades',
          onclick: () => distribuirPorMetas(plano, metaValida(meta), (novas) => { usarRefeicoes(novas); desenharRefeicoes(); mudou(); }),
        }, '⚖️ Distribuir por metas') : null)),
    barraDias,
    listaRefeicoes,
    h('section.cartao', {},
      h('div.topo-bloco', {}, h('h2', { texto: '📝 Orientações gerais' }),
        h('button.btn.btn-mini', { type: 'button', onclick: () => escolherOrientacoes((t) => anexarTexto(campoObs, t)) }, icone('livro', 16), 'Inserir da biblioteca')),
      campoObs),
    h('div.barra-salvar', {}, status, h('span.espaco'),
      h('button.btn', { onclick: salvar, texto: 'Salvar agora' }),
      h('a.btn.primario', { href: voltar, texto: 'Concluir' })),
  );
  desenharDias();
  desenharRefeicoes();
}

// ---------- Medidas caseiras ----------
// (i) da coluna "Medida caseira": volume de referência de cada medida. Em gramas depende do alimento (1 xícara de
// arroz cozido não pesa o mesmo que 1 xícara de leite), então os gramas por medida saem da própria linha do plano.
const MEDIDAS_REFERENCIA = [
  ['1 xícara (chá)', '240 mL'], ['1 copo americano', '190 mL'], ['1 colher (sopa)', '15 mL'],
  ['1 colher (sobremesa)', '10 mL'], ['1 colher (chá)', '5 mL'],
];
function cabecalhoMedida() {
  return h('span.cab-medida', {}, 'Medida caseira',
    h('span.info-medida', { tabindex: '0', 'aria-label': 'Equivalência das medidas caseiras' }, 'i',
      h('span.balao-info', { role: 'tooltip' },
        h('b', { texto: 'Medidas caseiras (volume)' }),
        ...MEDIDAS_REFERENCIA.map(([m, v]) => h('span.linha-balao', {}, h('span', { texto: m }), h('span', { texto: `≈ ${v}` }))),
        h('small', { texto: 'Em gramas, depende do alimento: 1 xícara de arroz cozido não pesa o mesmo que 1 xícara de leite. Passe o mouse na medida de cada alimento para ver quantos gramas dá cada unidade naquela linha.' }))));
}

// "2 fatias" com 50 g → "2 fatias = 50 g → cerca de 25 g cada". Aceita 1/2, 1 1/2, ½ e decimais com vírgula.
const FRACOES = { '½': 1 / 2, '¼': 1 / 4, '¾': 3 / 4, '⅓': 1 / 3, '⅔': 2 / 3 };
function gramasPorMedida(medida, qtd) {
  const s = String(medida || '').trim();
  if (!s || !(Number(qtd) > 0)) return '';
  let n = null, m;
  if ((m = s.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)/))) n = Number(m[1]) + Number(m[2]) / Number(m[3]);
  else if ((m = s.match(/^(\d+)\s*\/\s*(\d+)/))) n = Number(m[1]) / Number(m[2]);
  else if ((m = s.match(/^(\d+)?\s*([½¼¾⅓⅔])/))) n = (Number(m[1]) || 0) + FRACOES[m[2]];
  else if ((m = s.match(/^\d+(?:[.,]\d+)?/))) n = Number(m[0].replace(',', '.'));
  if (!n || !Number.isFinite(n)) return '';
  const g = (x) => `${fmtNum(x, x < 10 ? 1 : 0)} g`;
  if (n === 1) return `${s} = ${g(Number(qtd))}`;
  return n > 1 ? `${s} = ${g(Number(qtd))} → cerca de ${g(qtd / n)} cada` : `${s} = ${g(Number(qtd))} → a medida inteira dá cerca de ${g(qtd / n)}`;
}

// ---------- Modelos de refeição ----------
// Uma opção de refeição salva (os itens, como no plano) para carregar em outros planos: biblioteca da conta
// em /api/modelos-refeicao. Diferente dos modelos de plano, que guardam o dia inteiro.
async function salvarModeloRefeicao(itens, sugestao) {
  if (!itens.length) return aviso('Adicione alimentos à refeição antes de salvá-la como modelo.');
  const titulo = prompt('Nome do modelo de refeição (ex.: Café da manhã low carb):', sugestao || '');
  if (!titulo?.trim()) return;
  await api('POST', '/api/modelos-refeicao', { titulo: titulo.trim(), itens });
  aviso(`Modelo "${titulo.trim()}" salvo. Para usar, clique em "Carregar modelo" em qualquer refeição.`);
}

async function carregarModeloRefeicao(temItens, aoEscolher) {
  let [lista] = await Promise.all([api('GET', '/api/modelos-refeicao'), carregarTaco()]);
  const busca = h('input', { type: 'search', placeholder: 'Buscar modelo…', 'aria-label': 'Buscar modelo de refeição' });
  const modo = h('select', { 'aria-label': 'O que fazer com os alimentos que já estão na refeição' },
    h('option', { value: 'somar', texto: 'Somar aos alimentos que já estão na refeição' }),
    h('option', { value: 'trocar', texto: 'Substituir os alimentos da refeição' }));
  const itensEl = h('div.lista-escolha-receita');
  const desenhar = () => {
    const q = semAcento(busca.value.trim());
    const filtrados = lista.filter((m) => !q || semAcento(m.titulo).includes(q));
    itensEl.replaceChildren(...(filtrados.length ? filtrados.map((m) => h('div.item-modelo-refeicao', {},
      h('button.item-escolha-receita', {
        type: 'button', onclick: () => { aoEscolher(structuredClone(m.itens), temItens && modo.value === 'trocar'); fechar(); aviso(`Modelo "${m.titulo}" carregado.`); },
      }, h('b', { texto: m.titulo }),
      h('small', { texto: `${m.itens.length} alimento(s) · ${fmtNum(somarNutr(m.itens.map(nutrItem)).kcal, 0)} kcal` }),
      h('small.nomes-modelo', { texto: m.itens.map((it) => nomeAmigavel(it.nome)).join(', ') })),
      h('button.icone-btn.perigo', {
        type: 'button', title: `Excluir o modelo "${m.titulo}"`, 'aria-label': `Excluir o modelo ${m.titulo}`,
        onclick: async () => {
          if (!confirm(`Excluir o modelo de refeição "${m.titulo}"? Os planos que já usaram este modelo não mudam.`)) return;
          try { await api('DELETE', `/api/modelos-refeicao/${m.id}`); } catch (e) { return aviso(e.message); }
          lista = lista.filter((x) => x !== m); desenhar();
        },
      }, icone('lixeira', 16))))
      : [h('p.sub', { texto: lista.length ? 'Nenhum modelo encontrado.' : 'Nenhum modelo de refeição salvo ainda. Monte uma refeição e use o menu ⋯ › "Salvar como modelo".' })]));
  };
  busca.addEventListener('input', desenhar);
  desenhar();
  const fechar = abrirGaveta(h('div', {},
    h('p.sub.mini', { texto: 'Modelos de refeição' }),
    h('h2.titulo-detalhe', { texto: 'Carregar modelo na refeição' }),
    h('div.campos', {}, h('label.largo', {}, 'Buscar', busca), temItens ? h('label.largo', {}, 'Alimentos que já estão na refeição', modo) : null),
    itensEl));
  busca.focus();
}

// ---------- Distribuir a meta do dia entre as refeições ----------

// prescrição utilizável (meta positiva e nenhum macro negativo)
const metaValida = (meta) => (meta && meta.meta_kcal > 0 && meta.macros_g && Object.values(meta.macros_g).every((g) => g >= 0) ? meta : null);

// % sugerido pelo nome da refeição; o que não for reconhecido divide o restante
const PCT_REFEICAO = [[/caf[ée]/i, 20], [/almo[çc]o/i, 30], [/jantar/i, 25], [/ceia/i, 5], [/lanche|cola[çc][ãa]o|merenda/i, 10], [/pr[ée].?treino|p[óo]s.?treino/i, 10]];
function pctSugeridos(refeicoes) {
  const base = refeicoes.map((r) => PCT_REFEICAO.find(([re]) => re.test(r.nome))?.[1] ?? null);
  const conhecidos = base.filter((x) => x != null).reduce((s, x) => s + x, 0);
  const faltam = base.filter((x) => x == null).length;
  const resto = faltam ? Math.max(100 - conhecidos, faltam * 5) / faltam : 0;
  const brutos = base.map((x) => x ?? resto);
  const soma = brutos.reduce((s, x) => s + x, 0) || 1;
  const pcts = brutos.map((x) => Math.round((x / soma) * 100));
  // arredondamento: a diferença vai para a maior refeição, para fechar 100%
  const dif = 100 - pcts.reduce((s, x) => s + x, 0);
  if (dif) pcts[pcts.indexOf(Math.max(...pcts))] += dif;
  return pcts;
}

function distribuirPorMetas(plano, meta, aplicar) {
  const refeicoes = plano.refeicoes;
  if (!refeicoes.length) return aviso('Adicione as refeições antes de distribuir.');
  const sugeridos = pctSugeridos(refeicoes);
  const pcts = refeicoes.map((r, i) => (r.pct > 0 ? r.pct : sugeridos[i]));
  const soma = h('p.soma-pct');
  const linhas = h('tbody');
  const cbAjustar = h('input', { type: 'checkbox', checked: true });

  const aplicarBtn = h('button.btn.primario', {
    type: 'button', texto: 'Aplicar',
    onclick: () => {
      const ajustar = cbAjustar.checked;
      let vazias = 0;
      const novas = refeicoes.map((r, i) => {
        const pct = Number(pcts[i]) || 0;
        const alvo = (meta.meta_kcal * pct) / 100;
        const atual = totalRefeicao(r).kcal;
        if (ajustar && alvo > 0 && !(atual > 0)) vazias++;
        if (!ajustar || !(atual > 0) || !(alvo > 0)) return { ...r, pct };
        const escalada = escalarRefeicoes([r], alvo / atual)[0];
        // cada opção vai para a mesma meta da refeição (pelo kcal dela, não pelo fator da 1ª)
        if (r.opcoes?.length) {
          escalada.opcoes = r.opcoes.map((o) => {
            const k = somarNutr(o.itens.map(nutrItem)).kcal;
            return k > 0 ? { ...o, itens: escalarItens(o.itens, alvo / k) } : o;
          });
        }
        return { ...escalada, pct };
      });
      aplicar(novas);
      fechar();
      aviso(ajustar ? `Quantidades ajustadas à meta de cada refeição${vazias ? ` (${vazias} refeição(ões) vazia(s) ficaram só com a meta)` : ''}. Confira as medidas caseiras.` : 'Metas por refeição definidas.');
    },
  });

  const desenhar = () => {
    const total = pcts.reduce((s, x) => s + (Number(x) || 0), 0);
    soma.textContent = `Total: ${fmtNum(total, 0)}%${Math.round(total) !== 100 ? ' (precisa somar 100%)' : ''}`;
    soma.className = `soma-pct ${Math.round(total) === 100 ? 'cor-ideal' : 'cor-alto'}`;
    [...linhas.children].forEach((tr, i) => {
      const p = (Number(pcts[i]) || 0) / 100;
      const atual = totalRefeicao(refeicoes[i]).kcal;
      tr.querySelector('[data-kcal]').textContent = `${fmtNum(meta.meta_kcal * p, 0)} kcal`;
      tr.querySelector('[data-macros]').textContent = `P ${fmtNum(meta.macros_g.p * p, 0)} · C ${fmtNum(meta.macros_g.c * p, 0)} · G ${fmtNum(meta.macros_g.g * p, 0)}`;
      tr.querySelector('[data-atual]').textContent = atual ? `${fmtNum(atual, 0)} kcal` : 'vazia';
    });
    aplicarBtn.disabled = Math.round(total) !== 100;
  };
  linhas.replaceChildren(...refeicoes.map((r, i) => {
    const inp = h('input.pct-refeicao', { inputmode: 'decimal', value: String(pcts[i]), 'aria-label': `% de ${r.nome}` });
    inp.addEventListener('input', () => { pcts[i] = lerNumero(inp.value) || 0; desenhar(); });
    return h('tr', {}, h('td', {}, h('b', { texto: r.nome }), ' ', h('small.sub', { texto: r.horario || '' })),
      h('td', {}, h('label.mini-campo', {}, inp, h('span', { texto: '%' }))),
      h('td', { 'data-kcal': true }), h('td.sub', { 'data-macros': true }), h('td.sub', { 'data-atual': true }));
  }));

  const fechar = abrirGaveta(h('div.form-distribuir', {},
    h('p.sub.mini', { texto: `Meta do dia: ${fmtNum(meta.meta_kcal, 0)} kcal · P ${fmtNum(meta.macros_g.p, 0)} g · C ${fmtNum(meta.macros_g.c, 0)} g · G ${fmtNum(meta.macros_g.g, 0)} g` }),
    h('h2.titulo-detalhe', { texto: 'Distribuir por metas' }),
    h('p.sub', { texto: 'Quanto da meta do dia vai para cada refeição. A meta de cada uma passa a aparecer no topo dela.' }),
    h('div.tabela-rolagem', {}, h('table.tabela-distribuir', {},
      h('thead', {}, h('tr', {}, ['Refeição', '% do dia', 'Meta', 'Macros (g)', 'Agora'].map((t) => h('th', { texto: t })))), linhas)),
    soma,
    h('div.acoes', {}, h('button.btn.btn-mini', {
      type: 'button', texto: 'Voltar às sugestões',
      onclick: () => { sugeridos.forEach((x, i) => { pcts[i] = x; linhas.children[i].querySelector('input').value = String(x); }); desenhar(); },
    })),
    h('label.opcao-pdf.margem-topo', {}, cbAjustar, 'Ajustar as quantidades de cada refeição para bater a meta de calorias dela (arredonda para 5 g; os macros seguem os alimentos escolhidos)'),
    h('div.acoes.fim.margem-topo', {}, h('button.btn', { type: 'button', 'data-fechar': true, texto: 'Cancelar' }), aplicarBtn)));
  desenhar();
}

// ---------- Cardápio por dia ----------

// média diária de todos os dias do cardápio
function mediaDosDias(dias) {
  const t = somarNutr(dias.map((d) => totalPlano(d.refeicoes)));
  return Object.fromEntries(NUTRIENTES.map((k) => [k, t[k] / dias.length]));
}

const MODELOS_DIAS = [
  ['Segunda a domingo (7 dias)', ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo']],
  ['Dia de treino e dia de descanso', ['Dia de treino', 'Dia de descanso']],
  ['Dias de semana e fim de semana', ['Segunda a sexta', 'Fim de semana']],
  ['Dias alternados (A e B)', ['Dia A', 'Dia B']],
];

function escolherDias(_refeicoes, aoEscolher) {
  const nomes = h('input', { placeholder: 'Ex.: Segunda, Quarta, Sexta' });
  const fechar = abrirGaveta(h('div.form-dias', {},
    h('p.sub.mini', { texto: 'Cardápio por dia' }),
    h('h2.titulo-detalhe', { texto: 'Variar o cardápio por dia' }),
    h('p.sub', { texto: 'Cada dia começa com uma cópia do cardápio atual; depois você ajusta só o que muda. O PDF mostra todos os dias e o painel mostra a média.' }),
    h('div.lista-escolha-receita', {}, MODELOS_DIAS.map(([rotulo, dias]) => h('button.item-escolha-receita', {
      type: 'button', onclick: () => { fechar(); aoEscolher(dias); },
    }, h('b', { texto: rotulo }), h('small', { texto: dias.join(' · ') })))),
    h('div.campos.margem-topo', {}, h('label.largo', {}, 'Ou escreva os nomes (2 a 7, separados por vírgula)', nomes)),
    h('div.acoes.fim', {}, h('button.btn', { type: 'button', 'data-fechar': true, texto: 'Cancelar' }),
      h('button.btn.primario', {
        type: 'button', texto: 'Criar dias', onclick: () => {
          const lista = [...new Set(nomes.value.split(',').map((x) => x.trim()).filter(Boolean))].slice(0, 7);
          if (lista.length < 2) return aviso('Escreva pelo menos 2 nomes de dia.');
          fechar(); aoEscolher(lista);
        },
      }))));
}

// ---------- Equivalentes (substituições com as mesmas calorias) ----------

// fração das calorias que vem de proteína, carboidrato e gordura
const perfilMacros = (a) => { const t = a.p * 4 + a.c * 4 + a.g * 9 || 1; return [(a.p * 4) / t, (a.c * 4) / t, (a.g * 9) / t]; };
function grupoMacro(a) {
  const [p, c, g] = perfilMacros(a);
  return p >= 0.4 ? 'proteina' : g >= 0.55 ? 'gordura' : c >= 0.55 ? 'carboidrato' : 'misto';
}
const PREPAROS = /\b(cru|crua|cozid[oa]|grelhad[oa]|assad[oa]|frit[oa]|refogad[oa])\b/i;
const preparoDe = (nome) => (nome.match(PREPAROS)?.[1] || '').toLowerCase().slice(0, 4);

// alimentos da TACO do mesmo grupo, na quantidade que dá as mesmas calorias, do perfil de macros mais parecido
function equivalentesDe(it, n = 14) {
  const a = TACO.porId.get(it.alimento_id);
  const kcalAlvo = nutrItem(it).kcal;
  if (!a || !(a.kcal > 0) || !(kcalAlvo > 0) || [a.p, a.c, a.g].some((x) => x == null)) return [];
  const pa = perfilMacros(a), ga = grupoMacro(a), prepA = preparoDe(a.nome);
  return TACO.alimentos
    .filter((b) => b.id !== a.id && b.kcal > 0 && b.p != null && b.c != null && b.g != null && (b.cat === a.cat || grupoMacro(b) === ga))
    .map((b) => {
      const pb = perfilMacros(b);
      const dist = Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]) + (b.cat === a.cat ? 0 : 0.12) + (prepA && preparoDe(b.nome) !== prepA ? 0.04 : 0);
      // arredonda de 5 em 5 g; porções pequenas (abaixo de 50 g) de 1 em 1 g, para não distorcer as calorias
      const bruto = (kcalAlvo / b.kcal) * 100;
      const qtd = bruto < 50 ? Math.max(1, Math.round(bruto)) : Math.round(bruto / 5) * 5;
      return { b, qtd, dist, n: { kcal: (b.kcal * qtd) / 100, p: (b.p * qtd) / 100, c: (b.c * qtd) / 100, g: (b.g * qtd) / 100 } };
    })
    .filter((x) => x.qtd <= 600)
    .sort((x, y) => x.dist - y.dist)
    .slice(0, n);
}
const textoEquivalente = (e) => `ou ${fmtNum(e.qtd, 0)} g de ${nomeAmigavel(e.b.nome).toLowerCase()}`;

function escolherEquivalente(it, aoEscolher) {
  const lista = equivalentesDe(it, 40);
  const base = nutrItem(it);
  const busca = h('input', { type: 'search', placeholder: 'Filtrar (ex.: batata, pão)…', 'aria-label': 'Filtrar equivalentes' });
  const itens = h('div.lista-escolha-receita');
  const desenhar = () => {
    const q = semAcento(busca.value.trim());
    const vis = lista.filter((e) => !q || e.b.busca.includes(q)).slice(0, 14);
    itens.replaceChildren(...(vis.length ? vis.map((e) => h('button.item-escolha-receita', {
      type: 'button', onclick: () => { aoEscolher(textoEquivalente(e)); aviso('Substituição adicionada.'); },
    }, h('b', { texto: `${fmtNum(e.qtd, 0)} g · ${e.b.nome}` }),
    h('small', { texto: `${fmtNum(e.n.kcal, 0)} kcal · P ${fmtNum(e.n.p, 1)} (${sinal(e.n.p - base.p)}) · C ${fmtNum(e.n.c, 1)} (${sinal(e.n.c - base.c)}) · G ${fmtNum(e.n.g, 1)} (${sinal(e.n.g - base.g)})` })))
      : [h('p.sub', { texto: lista.length ? 'Nada com esse nome entre os equivalentes.' : 'Sem equivalentes para este alimento (faltam dados na TACO).' })]));
  };
  busca.addEventListener('input', desenhar);
  desenhar();
  abrirGaveta(h('div', {},
    h('p.sub.mini', { texto: 'Equivalentes pela TACO' }),
    h('h2.titulo-detalhe', { texto: `${fmtNum(Number(it.qtd) || 0, 0)} g de ${it.nome}` }),
    h('p.sub', { texto: `${fmtNum(base.kcal, 0)} kcal · P ${fmtNum(base.p, 1)} g · C ${fmtNum(base.c, 1)} g · G ${fmtNum(base.g, 1)} g. Cada opção tem as mesmas calorias; clique para colocar nas substituições (pode escolher várias).` }),
    h('div.campos', {}, h('label.largo', {}, 'Filtrar', busca)), itens));
  busca.focus();
}
const sinal = (d) => `${d >= 0 ? '+' : '−'}${fmtNum(Math.abs(d), 1)}`;

// preenche as substituições vazias com 2 equivalentes; devolve quantos alimentos receberam
function sugerirSubstituicoes(refeicoes) {
  let n = 0;
  for (const ref of refeicoes) {
    for (const it of opcoesDa(ref).flatMap((o) => o.itens)) {
      if (!it.alimento_id || it.subs?.trim()) continue;
      const eq = equivalentesDe(it, 2);
      if (!eq.length) continue;
      it.subs = eq.map(textoEquivalente).join('; ');
      n++;
    }
  }
  return n;
}

// ---------- Micronutrientes × recomendação (DRI do IOM / NASEM) ----------
// RDA/AI por sexo e idade; sódio é limite máximo (CDRR). Gestante tem valores próprios.
function recomendacoes({ sexo, idade, gestante } = {}) {
  if (idade == null || !['M', 'F'].includes(sexo)) return null;
  const F = sexo === 'F', i = idade;
  const faixa = (tab) => tab.find(([ate]) => i <= ate)[1];
  if (F && gestante && i >= 14) {
    const jovem = i <= 18;
    return {
      fib: [28, 'min'], ca: [jovem ? 1300 : 1000, 'min'], fe: [27, 'min'], k: [jovem ? 2600 : 2900, 'min'],
      mg: [jovem ? 400 : i <= 30 ? 350 : 360, 'min'], zn: [jovem ? 12 : 11, 'min'], vc: [jovem ? 80 : 85, 'min'], na: [2300, 'max'],
    };
  }
  return {
    fib: [i <= 3 ? 19 : i <= 8 ? 25 : F ? (i <= 18 ? 26 : i <= 50 ? 25 : 21) : (i <= 13 ? 31 : i <= 50 ? 38 : 30), 'min'],
    ca: [faixa([[3, 700], [8, 1000], [18, 1300], [50, 1000], [70, F ? 1200 : 1000], [Infinity, 1200]]), 'min'],
    fe: [i <= 3 ? 7 : i <= 8 ? 10 : i <= 13 ? 8 : F ? (i <= 18 ? 15 : i <= 50 ? 18 : 8) : (i <= 18 ? 11 : 8), 'min'],
    k: [i <= 3 ? 2000 : i <= 8 ? 2300 : F ? (i <= 18 ? 2300 : 2600) : (i <= 13 ? 2500 : i <= 18 ? 3000 : 3400), 'min'],
    mg: [i <= 3 ? 80 : i <= 8 ? 130 : i <= 13 ? 240 : F ? (i <= 18 ? 360 : i <= 30 ? 310 : 320) : (i <= 18 ? 410 : i <= 30 ? 400 : 420), 'min'],
    zn: [i <= 3 ? 3 : i <= 8 ? 5 : i <= 13 ? 8 : F ? (i <= 18 ? 9 : 8) : 11, 'min'],
    vc: [i <= 3 ? 15 : i <= 8 ? 25 : i <= 13 ? 45 : F ? (i <= 18 ? 65 : 75) : (i <= 18 ? 75 : 90), 'min'],
    na: [i <= 3 ? 1200 : i <= 8 ? 1500 : i <= 13 ? 1800 : 2300, 'max'],
  };
}
const MICROS = [['fib', 'Fibras', 'g', 1], ['ca', 'Cálcio', 'mg', 0], ['fe', 'Ferro', 'mg', 1], ['mg', 'Magnésio', 'mg', 0],
  ['zn', 'Zinco', 'mg', 1], ['k', 'Potássio', 'mg', 0], ['vc', 'Vitamina C', 'mg', 0], ['na', 'Sódio', 'mg', 0]];

function painelMicronutrientes(t, perfil, estado) {
  const rec = perfil ? recomendacoes(perfil) : null;
  const linhas = MICROS.map(([k, nome, un, casas]) => {
    const valor = t[k] || 0;
    const [alvo, tipo] = rec?.[k] || [];
    const pct = alvo ? (valor / alvo) * 100 : null;
    const estadoK = pct == null ? '' : tipo === 'max' ? (pct <= 100 ? 'ok' : 'longe') : pct >= 100 ? 'ok' : pct >= 70 ? 'perto' : 'longe';
    return h(`div.linha-micro.${estadoK}`, {},
      h('span.nome-micro', { texto: nome }),
      h('div.trilho', {}, h('div.preenchido', { style: `width:${Math.min(pct ?? 0, 100)}%` })),
      h('span.valor-micro', { texto: `${fmtNum(valor, casas)}${alvo ? ` / ${fmtNum(alvo, casas)}` : ''} ${un}` }),
      h('small.pct-micro', { texto: pct == null ? '' : tipo === 'max' ? (pct <= 100 ? 'dentro do limite' : `${fmtNum(pct - 100, 0)}% acima do limite`) : `${fmtNum(pct, 0)}%` }));
  });
  const det = h('details.painel-micros', { open: estado.aberto },
    h('summary', {}, 'Micronutrientes ', h('small.sub', { texto: rec ? (perfil.gestante ? '× recomendação para gestante (DRI)' : `× recomendação para ${perfil.sexo === 'F' ? 'mulher' : 'homem'} de ${perfil.idade} anos (DRI)`) : '(sem sexo/idade no cadastro: só os valores)' })),
    h('div.lista-micros', {}, linhas),
    h('p.sub.mini', { texto: 'Valores da TACO; alimentos sem o dado contam como zero (a TACO não tem vitamina C, potássio etc. para todos). Sódio: limite máximo. Fonte das metas: Dietary Reference Intakes (IOM/NASEM).' }));
  det.addEventListener('toggle', () => { estado.aberto = det.open; });
  return det;
}
