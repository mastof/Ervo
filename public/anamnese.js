// Anamnese nutricional: formulário estruturado salvo como documento JSON do paciente.

const FREQ_SEMANAL = ['Nunca', 'Raramente', '1–2x/semana', '3–4x/semana', 'Diariamente'];
const FREQ_QFA = ['Nunca', '< 1x/sem', '1–2x/sem', '3–4x/sem', '5–6x/sem', '1x/dia', '2+x/dia'];
const REFEICOES_PADRAO = ['Café da manhã', 'Lanche da manhã', 'Almoço', 'Lanche da tarde', 'Jantar', 'Ceia', 'Outro'];

// O modelo padrão. Cada consultório pode editá-lo em Modelos › Anamnese (títulos, rótulos, opções, ordem, campos
// ocultos e perguntas próprias): as edições ficam em /api/anamnese-modelo e entram em secoesDaAnamnese. Os ids das
// seções e dos campos nunca mudam (as respostas guardadas nas fichas são por id).
const SECOES_ANAMNESE = [
  {
    id: 'motivo', titulo: '🎯 Motivo e histórico', campos: [
      { id: 'queixa', rotulo: 'Queixa principal / motivo da consulta', tipo: 'area' },
      { id: 'expectativas', rotulo: 'Expectativas com o acompanhamento', tipo: 'area' },
      { id: 'historico_peso', rotulo: 'Histórico de peso (maior/menor peso, quando ganhou ou perdeu)', tipo: 'area' },
      { id: 'dietas_anteriores', rotulo: 'Dietas e tratamentos anteriores', tipo: 'area' },
    ],
  },
  {
    id: 'rotina', titulo: '🕒 Rotina e hábitos', campos: [
      { id: 'refeicoes_dia', rotulo: 'Refeições por dia', tipo: 'numero' },
      { id: 'quem_prepara', rotulo: 'Quem prepara as refeições', tipo: 'select', opcoes: ['O próprio paciente', 'Familiar', 'Cozinheira / empregada', 'Compra pronta / delivery', 'Come fora'] },
      { id: 'come_fora', rotulo: 'Come fora de casa', tipo: 'select', opcoes: FREQ_SEMANAL },
      { id: 'mastigacao', rotulo: 'Mastigação', tipo: 'select', opcoes: ['Rápida', 'Normal', 'Lenta'] },
      { id: 'acorda', rotulo: 'Acorda às', tipo: 'hora' },
      { id: 'dorme', rotulo: 'Dorme às', tipo: 'hora' },
      { id: 'horas_sono', rotulo: 'Horas de sono', tipo: 'numero' },
      { id: 'qualidade_sono', rotulo: 'Qualidade do sono', tipo: 'select', opcoes: ['Boa', 'Regular', 'Ruim'] },
      { id: 'agua', rotulo: 'Água (litros/dia)', tipo: 'numero' },
      { id: 'atividade', rotulo: 'Atividade física (tipo)', tipo: 'texto', placeholder: 'Ex.: musculação, caminhada' },
      { id: 'atividade_freq', rotulo: 'Vezes por semana', tipo: 'numero' },
      { id: 'atividade_duracao', rotulo: 'Duração (min)', tipo: 'numero' },
      { id: 'tabagismo', rotulo: 'Tabagismo', tipo: 'select', opcoes: ['Não fuma', 'Ex-fumante', 'Fumante'] },
      { id: 'alcool', rotulo: 'Bebida alcoólica', tipo: 'select', opcoes: ['Não bebe', 'Raramente', '1–2x/semana', '3+ x/semana', 'Diariamente'] },
    ],
  },
  {
    id: 'intestino', titulo: '🚽 Função intestinal e hidratação', campos: [
      { id: 'evacuacao', rotulo: 'Frequência evacuatória', tipo: 'select', opcoes: ['Mais de 1x/dia', '1x/dia', 'A cada 2 dias', '2–3x/semana', 'Menos de 2x/semana'] },
      {
        id: 'bristol', rotulo: 'Fezes (Escala de Bristol)', tipo: 'select', opcoes: [
          'Tipo 1 – caroços duros separados', 'Tipo 2 – salsicha encaroçada', 'Tipo 3 – salsicha com rachaduras',
          'Tipo 4 – salsicha lisa e macia', 'Tipo 5 – pedaços macios', 'Tipo 6 – pastosa', 'Tipo 7 – líquida'],
      },
      { id: 'urina', rotulo: 'Cor da urina', tipo: 'select', opcoes: ['Clara', 'Amarelo-clara', 'Amarelo-escura', 'Âmbar / muito escura'] },
      { id: 'obs_intestino', rotulo: 'Observações (gases, dor, uso de laxantes…)', tipo: 'area', largo: true },
    ],
  },
  {
    id: 'sintomas', titulo: '🩺 Sintomas', campos: [
      {
        id: 'sintomas', tipo: 'checks', largo: true, opcoes: [
          'Azia / refluxo', 'Estufamento', 'Gases', 'Constipação', 'Diarreia', 'Náusea', 'Cansaço / fadiga', 'Sonolência após refeições',
          'Ansiedade', 'Irritabilidade', 'Dor de cabeça', 'Insônia', 'Queda de cabelo', 'Unhas fracas', 'Pele seca', 'Acne',
          'Câimbras', 'Retenção de líquidos', 'TPM intensa', 'Baixa imunidade', 'Dificuldade de concentração'],
      },
    ],
  },
  {
    id: 'comportamento', titulo: '🧠 Comportamento alimentar', campos: [
      {
        id: 'comportamento', tipo: 'checks', largo: true, opcoes: [
          'Fome emocional', 'Compulsão alimentar', 'Belisca entre refeições', 'Fome noturna', 'Pula refeições',
          'Come muito rápido', 'Come diante de telas', 'Vontade de doce', 'Sente culpa ao comer', 'Restrição seguida de exagero'],
      },
      { id: 'obs_comportamento', rotulo: 'Observações', tipo: 'area', largo: true },
    ],
  },
  {
    id: 'preferencias', titulo: '🥗 Preferências e restrições', campos: [
      { id: 'restricoes', rotulo: 'Padrão alimentar', tipo: 'checks', largo: true, opcoes: ['Onívoro', 'Vegetariano', 'Vegano', 'Sem glúten', 'Sem lactose', 'Low carb', 'Religioso / cultural'] },
      { id: 'preferidos', rotulo: 'Alimentos preferidos', tipo: 'area' },
      { id: 'aversoes', rotulo: 'Aversões (não come de jeito nenhum)', tipo: 'area' },
      { id: 'intolerancias', rotulo: 'Desconfortos percebidos com alimentos', tipo: 'area', largo: true },
    ],
  },
  {
    id: 'familiar', titulo: '👪 Histórico familiar', campos: [
      {
        id: 'familiar', tipo: 'checks', largo: true, opcoes: [
          'Diabetes', 'Hipertensão', 'Dislipidemia', 'Obesidade', 'Doença cardiovascular', 'AVC', 'Câncer',
          'Doença da tireoide', 'Doença renal', 'Doença celíaca', 'Transtorno alimentar', 'Osteoporose'],
      },
      { id: 'obs_familiar', rotulo: 'Detalhes (quem, qual)', tipo: 'area', largo: true },
    ],
  },
  { id: 'recordatorio', titulo: '🍽️ Recordatório 24 horas', campos: [{ id: 'recordatorio', tipo: 'recordatorio', largo: true, opcoes: REFEICOES_PADRAO }] },
  {
    id: 'frequencia', titulo: '📊 Frequência alimentar', campos: [{
      id: 'qfa', tipo: 'qfa', largo: true, grupos: [
        'Frutas', 'Verduras e legumes', 'Feijão / leguminosas', 'Cereais integrais', 'Pães, massas e arroz branco',
        'Carne vermelha', 'Frango / peixe', 'Ovos', 'Leite e derivados', 'Embutidos (presunto, salsicha…)',
        'Frituras', 'Doces e sobremesas', 'Refrigerante / suco industrializado', 'Ultraprocessados / fast-food',
        'Oleaginosas (castanhas, amendoim)', 'Café'],
    }],
  },
  { id: 'observacoes', titulo: '📝 Observações gerais', campos: [{ id: 'observacoes', tipo: 'area', largo: true }] },
];

// ---------- Campos ----------

function campoAnamnese(campo, valor, aoMudar) {
  const rotulo = campo.rotulo ? h('span.rotulo-campo', { texto: campo.rotulo }) : null;
  const classe = `label.campo-anamnese${campo.largo ? '.largo' : ''}`;
  let el, ler;

  switch (campo.tipo) {
    case 'area':
      el = h('textarea', { rows: 3 });
      el.value = valor || '';
      ler = () => el.value.trim();
      break;
    case 'numero':
      el = h('input', { inputmode: 'decimal', autocomplete: 'off', value: valor ?? '' });
      ler = () => { const n = lerNumero(el.value); return n == null || Number.isNaN(n) ? null : n; };
      break;
    case 'hora':
      el = h('input', { type: 'time', value: valor || '' });
      ler = () => el.value;
      break;
    case 'select':
      // resposta guardada que não está mais nas opções (o modelo mudou): continua aparecendo, para não se perder ao salvar
      el = h('select', {}, h('option', { value: '', texto: '—' }), [...campo.opcoes, ...(valor && !campo.opcoes.includes(valor) ? [valor] : [])].map((o) => h('option', { value: o, texto: o })));
      el.value = valor || '';
      ler = () => el.value;
      break;
    case 'checks': {
      const marcados = new Set(valor || []);
      const chip = (o, marcado) => h('label.chip-check', {}, h('input', { type: 'checkbox', value: o, checked: marcado }), h('span', { texto: o }));
      // itens digitados em "Outro" voltam como chips já marcados
      const extras = [...marcados].filter((o) => !campo.opcoes.includes(o));
      el = h('div.grupo-checks', {}, campo.opcoes.map((o) => chip(o, marcados.has(o))), extras.map((o) => chip(o, true)));

      // "+ Outro": abre um campo para descrever; Enter adiciona como chip marcado (029 tag-input)
      const campoOutro = h('input.campo-outro', { type: 'text', placeholder: 'Descreva e tecle Enter', 'aria-label': `Outro (${campo.rotulo || 'descreva'})`, hidden: true });
      const botaoOutro = h('button.chip-outro', { type: 'button', 'aria-expanded': 'false', texto: '+ Outro' });
      // dica visível enquanto o campo está aberto (o placeholder some assim que a pessoa começa a digitar)
      const dicaOutro = h('small.dica-enter', { texto: '(aperte ENTER para salvar)', hidden: true, 'aria-hidden': 'true' });
      const adicionar = () => {
        for (const t of campoOutro.value.split(/[,;]/).map((s) => s.trim()).filter(Boolean)) {
          const existente = [...el.querySelectorAll('input[type="checkbox"]')].find((c) => c.value.toLowerCase() === t.toLowerCase());
          if (existente) existente.checked = true;
          else el.insertBefore(chip(t.charAt(0).toUpperCase() + t.slice(1), true), botaoOutro);
        }
        campoOutro.value = '';
        aoMudar();
      };
      botaoOutro.addEventListener('click', () => {
        campoOutro.hidden = false;
        dicaOutro.hidden = false;
        botaoOutro.setAttribute('aria-expanded', 'true');
        campoOutro.focus();
      });
      campoOutro.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); adicionar(); }
        if (e.key === 'Escape') { campoOutro.value = ''; campoOutro.hidden = true; dicaOutro.hidden = true; botaoOutro.setAttribute('aria-expanded', 'false'); botaoOutro.focus(); }
      });
      campoOutro.addEventListener('blur', () => { if (campoOutro.value.trim()) adicionar(); });
      el.append(botaoOutro, campoOutro, dicaOutro);

      ler = () => [...el.querySelectorAll('input[type="checkbox"]:checked')].map((c) => c.value);
      el.addEventListener('change', (e) => { if (e.target !== campoOutro) aoMudar(); });
      return { el: h(`div.campo-anamnese${campo.largo ? '.largo' : ''}`, {}, rotulo, el), ler };
    }
    case 'recordatorio':
      return campoRecordatorio(valor || [], aoMudar, campo.opcoes?.length ? campo.opcoes : REFEICOES_PADRAO);
    case 'qfa':
      return campoQfa(campo, valor || {}, aoMudar);
    default:
      el = h('input', { value: valor || '', placeholder: campo.placeholder || '' });
      ler = () => el.value.trim();
  }
  el.addEventListener('input', aoMudar);
  el.addEventListener('change', aoMudar);
  return { el: h(classe, {}, rotulo, el), ler };
}

function campoRecordatorio(linhas, aoMudar, refeicoes = REFEICOES_PADRAO) {
  const corpo = h('div.recordatorio');
  const linhaEl = (l = {}) => {
    const hora = h('input', { type: 'time', value: l.horario || '' });
    const nomes = l.refeicao && !refeicoes.includes(l.refeicao) ? [...refeicoes, l.refeicao] : refeicoes; // refeição que saiu do modelo continua
    const ref = h('select', {}, nomes.map((r) => h('option', { value: r, texto: r })));
    ref.value = l.refeicao || refeicoes[corpo.children.length] || refeicoes.at(-1);
    const alimentos = h('textarea', { rows: 2, placeholder: 'Alimentos e quantidades (ex.: 2 fatias de pão integral, 1 ovo mexido, café sem açúcar)' });
    alimentos.value = l.alimentos || '';

    // alimentos da TACO com quantidade: viram o consumo calculado
    const itens = (l.itens || []).map((i) => ({ ...i }));
    const listaItens = h('div.itens-recordatorio');
    const kcalLinha = h('span.kcal-linha');
    const desenharItens = () => {
      listaItens.replaceChildren(...itens.map((it, k) => {
        const qtd = h('input.qtd-item', { inputmode: 'decimal', value: String(it.qtd ?? ''), 'aria-label': `Quantidade em gramas de ${it.nome}` });
        qtd.addEventListener('input', () => { it.qtd = lerNumero(qtd.value) || 0; atualizarTotais(); aoMudar(); });
        return h('div.item-recordatorio', {},
          h('span', { texto: it.nome }), h('label.qtd-rec', {}, qtd, h('small', { texto: 'g' })),
          h('button.icone-btn', { type: 'button', 'aria-label': `Remover ${it.nome}`, onclick: () => { itens.splice(k, 1); desenharItens(); atualizarTotais(); aoMudar(); } }, icone('fechar', 14)));
      }));
      atualizarKcal();
    };
    const atualizarKcal = () => {
      const t = TACO && itens.length ? somarNutr(itens.filter((i) => i.qtd > 0).map(nutrItem)) : null;
      kcalLinha.textContent = t ? `${fmtNum(t.kcal, 0)} kcal` : '';
    };
    const busca = buscaTaco((a) => { itens.push({ alimento_id: a.id, nome: a.nome, qtd: 100 }); desenharItens(); atualizarTotais(); aoMudar(); listaItens.lastElementChild?.querySelector('input')?.select(); },
      { placeholder: '+ Alimento da TACO para calcular (opcional)' });
    const linha = h('div.linha-recordatorio', {}, hora, ref, alimentos,
      h('button.icone-btn.perigo', { type: 'button', title: 'Remover', texto: '✕', onclick: () => { linha.remove(); atualizarTotais(); aoMudar(); } }),
      ativo('recordatorio_calculado') ? h('div.calculo-recordatorio', {}, listaItens, busca, kcalLinha) : null);
    linha.ler = () => ({ horario: hora.value, refeicao: ref.value, alimentos: alimentos.value.trim(), itens: itens.filter((i) => i.qtd > 0) });
    linha.itens = itens;
    linha.addEventListener('input', aoMudar);
    linha.addEventListener('change', aoMudar);
    linha.atualizarKcal = atualizarKcal;
    desenharItens();
    return linha;
  };

  // total do dia × prescrição energética
  const totais = h('div.totais-recordatorio', { hidden: true });
  let meta = null;
  function atualizarTotais() {
    for (const l of corpo.children) l.atualizarKcal?.();
    const todos = [...corpo.children].flatMap((l) => l.itens || []).filter((i) => i.qtd > 0);
    if (!TACO || !todos.length) { totais.hidden = true; return; }
    const t = somarNutr(todos.map(nutrItem));
    const pct = (g, f) => (t.kcal ? Math.round(((g * f) / t.kcal) * 100) : 0);
    totais.hidden = false;
    totais.replaceChildren(
      h('div', {}, h('span.kpi-rotulo', { texto: 'Consumo estimado (TACO)' }), h('strong', { texto: `${fmtNum(t.kcal, 0)} kcal` })),
      h('div.macros-rec', {},
        h('span', { texto: `Proteína ${fmtNum(t.p, 0)} g (${pct(t.p, 4)}%)` }),
        h('span', { texto: `Carboidrato ${fmtNum(t.c, 0)} g (${pct(t.c, 4)}%)` }),
        h('span', { texto: `Gordura ${fmtNum(t.g, 0)} g (${pct(t.g, 9)}%)` }),
        h('span', { texto: `Fibras ${fmtNum(t.fib, 0)} g` })),
      meta ? h(`div.comparacao-meta.${Math.abs(t.kcal / meta - 1) <= 0.1 ? 'perto' : 'longe'}`, {},
        h('span.kpi-rotulo', { texto: 'Prescrição' }), h('strong', { texto: `${fmtNum(meta, 0)} kcal` }),
        h('small', { texto: `consumo atual = ${fmtNum((t.kcal / meta) * 100, 0)}% da meta (${t.kcal > meta ? '+' : '−'}${fmtNum(Math.abs(t.kcal - meta), 0)} kcal)` })) : null,
      t.incompleto ? h('small.sub', { texto: 'Alguns alimentos não têm todos os valores na TACO.' }) : null);
  }

  for (const l of linhas) corpo.append(linhaEl(l));
  const el = h('div.campo-anamnese.largo', {},
    h('p.sub.mini', { texto: 'O que o paciente comeu e bebeu nas últimas 24 horas. Para calcular calorias e macros, adicione os alimentos da TACO com as quantidades.' }),
    corpo,
    h('button.btn', { type: 'button', texto: '+ Adicionar refeição', onclick: () => { corpo.append(linhaEl()); aoMudar(); } }),
    totais);
  if (!linhas.length) corpo.append(linhaEl());
  carregarTaco().then(atualizarTotais);
  // meta prescrita (Gasto energético), se houver
  const pacienteId = rotaAtual().match(/^#\/paciente\/(\d+)/)?.[1];
  if (pacienteId) api('GET', `/api/pacientes/${pacienteId}/doc/energia`).then((d) => { meta = d.dados?.resultado?.meta_kcal > 0 ? d.dados.resultado.meta_kcal : null; atualizarTotais(); }).catch(() => {});
  return {
    el,
    ler: () => [...corpo.children].map((l) => l.ler()).filter((l) => l.alimentos || l.itens.length),
  };
}

function campoQfa(campo, valor, aoMudar) {
  const escolhas = { ...valor };
  const linhas = campo.grupos.map((g) => {
    const botoes = FREQ_QFA.map((f, i) => h('button', {
      type: 'button', texto: f, 'data-nivel': i,
      onclick: (e) => {
        escolhas[g] = escolhas[g] === f ? undefined : f;
        for (const b of e.target.parentElement.children) b.classList.toggle('ativo', b.textContent === escolhas[g]);
        aoMudar();
      },
    }));
    for (const b of botoes) b.classList.toggle('ativo', b.textContent === escolhas[g]);
    return h('div.linha-qfa', {}, h('span', { texto: g }), h('div.opcoes-qfa', {}, botoes));
  });
  return {
    el: h('div.campo-anamnese.largo', {}, h('div.qfa', {}, linhas)),
    ler: () => Object.fromEntries(Object.entries(escolhas).filter(([, v]) => v)),
  };
}

// ---------- Painel ----------

// pergunta própria (x_…) no formato dos campos da ficha
const campoProprioAnamnese = (c) => ({
  id: c.id, rotulo: c.rotulo, largo: c.tipo === 'area', propria: true, tipoOriginal: c.tipo,
  tipo: c.tipo === 'simnao' || c.tipo === 'escala' ? 'select' : c.tipo,
  opcoes: c.tipo === 'simnao' ? ['Sim', 'Não'] : c.tipo === 'escala' ? Array.from({ length: 11 }, (_, n) => String(n)) : c.opcoes || [],
});
// campos de uma seção padrão com as edições do consultório: rótulos e opções trocados, perguntas próprias dentro dela
// e a ordem escolhida (o que não está na ordem salva vem depois, na ordem padrão)
function camposDaSecaoAnamnese(s, modelo) {
  const ajustes = modelo?.ajustes || {};
  const ed = modelo?.secoes?.[s.id] || {};
  const comAjuste = (c) => {
    const a = ajustes[c.id] || {};
    return { ...c, ...(a.rotulo ? { rotulo: a.rotulo } : {}), ...(a.opcoes?.length && c.opcoes ? { opcoes: a.opcoes } : {}), ...(a.grupos?.length && c.grupos ? { grupos: a.grupos } : {}) };
  };
  const todos = new Map([...s.campos.map((c) => [c.id, comAjuste(c)]), ...(ed.campos || []).map((c) => [c.id, campoProprioAnamnese(c)])]);
  return [...new Set([...(ed.ordem || []).filter((id) => todos.has(id)), ...todos.keys()])].map((id) => todos.get(id));
}
// seções do consultório: as padrão (com as edições, sem os campos ocultos) e as próprias, na ordem do modelo
function secoesDaAnamnese(modelo) {
  const ocultos = new Set(modelo?.ocultos || []);
  const padrao = SECOES_ANAMNESE.map((s) => ({ id: s.id, titulo: modelo?.secoes?.[s.id]?.titulo || s.titulo, campos: camposDaSecaoAnamnese(s, modelo).filter((c) => !ocultos.has(c.id)) }));
  const extras = (modelo?.extras || []).map((s) => ({ id: s.id, titulo: s.titulo, propria: true, campos: (s.campos || []).map(campoProprioAnamnese) }));
  const ordem = modelo?.ordem || [];
  const posicao = (x, i) => (ordem.includes(x.id) ? ordem.indexOf(x.id) : ordem.length + i);
  return [...padrao, ...extras].map((x, i) => [x, posicao(x, i)]).sort((a, b) => a[1] - b[1]).map(([x]) => x).filter((x) => x.campos.length);
}

async function painelAnamnese(container, paciente) {
  const [doc, modelo] = await Promise.all([
    api('GET', `/api/pacientes/${paciente.id}/doc/anamnese`),
    api('GET', '/api/anamnese-modelo').catch(() => null),
  ]);
  const dados = doc.dados || {};
  const SECOES = secoesDaAnamnese(modelo);
  const leitores = {};
  let alterado = false;
  let versao = doc.versao ?? null; // versão aberta: se outra pessoa salvar antes, o servidor avisa
  let fila = Promise.resolve(); // um salvamento por vez (a versão de um vale para o próximo)
  let emConflito = false;

  const status = h('span.status-salvo');
  let timer;
  // salvamento automático 1,2 s depois da última alteração
  const marcarAlterado = () => {
    alterado = true;
    status.textContent = '● Alterações pendentes…';
    status.className = 'status-salvo pendente';
    clearTimeout(timer);
    timer = setTimeout(() => salvar(true), 1200);
  };
  const marcarSalvo = (quando) => {
    alterado = false;
    status.textContent = quando ? `✓ Salva em ${dataBR(quando.slice(0, 10))} às ${quando.slice(11, 16)}` : 'Ainda não preenchida';
    status.className = 'status-salvo';
  };

  // cada seção é uma caixa recolhível (a altura anima no shell.js); abre a primeira e as que já têm dados
  const preenchido = (v) => v !== '' && v != null && !(Array.isArray(v) && !v.length) && !(typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length);
  const contagens = [];
  const secoes = SECOES.map((s, i) => {
    const n = s.campos.filter((c) => preenchido(dados[c.id])).length;
    const contagem = h('span.contagem-secao', { texto: n ? `${n} preenchido${n > 1 ? 's' : ''}` : '' });
    contagens.push({ s, contagem });
    return h('details.cartao.secao-anamnese', { open: i === 0 || n > 0 },
      h('summary', {}, h('h2', { texto: s.titulo }), contagem),
      h('div.campos-anamnese', {}, s.campos.map((c) => {
        const r = campoAnamnese(c, dados[c.id], marcarAlterado);
        leitores[c.id] = r.ler;
        return r.el;
      })));
  });
  const atualizarContagens = () => {
    for (const { s, contagem } of contagens) {
      const n = s.campos.filter((c) => preenchido(leitores[c.id]?.())).length;
      contagem.textContent = n ? `${n} preenchido${n > 1 ? 's' : ''}` : '';
    }
  };

  const salvar = (automatico) => (fila = fila.then(() => salvarAgora(automatico)));
  const salvarAgora = async (automatico) => {
    clearTimeout(timer);
    if (emConflito) return;
    // campos que não estão na tela (ocultos no modelo, ou de uma seção própria removida) continuam guardados
    const novo = Object.fromEntries(Object.entries(dados).filter(([id]) => !(id in leitores)));
    for (const [id, ler] of Object.entries(leitores)) {
      const v = ler();
      if (v !== '' && v != null && !(Array.isArray(v) && !v.length) && !(typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length)) novo[id] = v;
    }
    try {
      const r = await api('PUT', `/api/pacientes/${paciente.id}/doc/anamnese`, { dados: novo, versao });
      versao = r.versao;
      if (!container.isConnected) return;
      marcarSalvo(r.atualizado_em);
      atualizarContagens();
      destaques.replaceChildren(...resumoDestaques(r.dados));
      if (!automatico) aviso('Anamnese salva.');
    } catch (e) {
      if (e.dados?.conflito) {
        // outra pessoa salvou esta anamnese: não sobrescreve; oferece recarregar (o que foi digitado aqui fica na tela)
        emConflito = true;
        status.replaceChildren(`⚠ ${e.message} `, h('button.btn.btn-mini', { type: 'button', texto: 'Recarregar', onclick: () => { if (!alterado || confirm('Recarregar descarta o que você digitou desde o último salvamento. Continuar?')) painelAnamnese(container, paciente); } }));
        status.className = 'status-salvo erro';
        return;
      }
      status.textContent = `⚠ Não foi possível salvar: ${e.message}`;
      status.className = 'status-salvo erro';
    }
  };

  const destaques = h('div.destaques-anamnese', {}, ...resumoDestaques(dados));
  marcarSalvo(doc.atualizado_em);

  container.replaceChildren(
    destaques,
    h('div.anamnese', {}, secoes),
    h('div.barra-salvar', {}, status, h('span.espaco'), h('button.btn.primario', { onclick: () => salvar(false), texto: 'Salvar agora' })),
  );

  // ao sair da tela com algo pendente, salva na hora (o PUT termina mesmo após a troca de tela)
  window.addEventListener('hashchange', () => { if (alterado) salvar(true); }, { once: true });
}

function resumoDestaques(d) {
  if (!d || !Object.keys(d).length) {
    return [h('p.sub', { texto: 'Preencha a anamnese abaixo. Sintomas e comportamentos marcados aparecem aqui como destaques.' })];
  }
  const grupos = [
    ['Sintomas', d.sintomas, 'alto'],
    ['Comportamento', d.comportamento, 'baixo'],
    ['Padrão alimentar', d.restricoes, 'neutro'],
    ['Histórico familiar', d.familiar, 'neutro'],
  ].filter(([, v]) => v?.length);
  const extras = [
    d.agua != null && `💧 ${fmtNum(d.agua, 1)} L de água/dia`,
    d.horas_sono != null && `😴 ${fmtNum(d.horas_sono, 1)} h de sono${d.qualidade_sono ? ` (${d.qualidade_sono.toLowerCase()})` : ''}`,
    d.atividade && `🏃 ${d.atividade}${d.atividade_freq ? ` ${d.atividade_freq}x/sem` : ''}`,
    d.evacuacao && `🚽 ${d.evacuacao}`,
  ].filter(Boolean);
  return [
    extras.length ? h('div.chips', {}, extras.map((t) => h('span.chip-info', { texto: t }))) : null,
    ...grupos.map(([t, lista, st]) => h('div.grupo-destaque', {},
      h('span.kpi-rotulo', { texto: t }),
      h('div.chips', {}, lista.map((x) => h(`span.pilula.${st}`, { texto: x }))))),
  ].filter(Boolean);
}
