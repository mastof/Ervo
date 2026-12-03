// Gasto energético: TMB por várias fórmulas, GET com fator de atividade, meta calórica e macronutrientes.

// FAO/OMS (1985), só com peso — [idade até, coeficiente, constante]
const FAO_OMS = {
  M: [[3, 60.9, -54], [10, 22.7, 495], [18, 17.5, 651], [30, 15.3, 679], [60, 11.6, 879], [Infinity, 13.5, 487]],
  F: [[3, 61.0, -51], [10, 22.5, 499], [18, 12.2, 746], [30, 14.7, 496], [60, 8.7, 829], [Infinity, 10.5, 596]],
};

const FORMULAS_TMB = {
  mifflin: {
    nome: 'Mifflin-St Jeor (1990)', precisa: ['sexo', 'idade', 'altura'],
    calc: ({ peso, altura, idade, sexo }) => 10 * peso + 6.25 * altura - 5 * idade + (sexo === 'M' ? 5 : -161),
  },
  harris: {
    nome: 'Harris-Benedict (1919)', precisa: ['sexo', 'idade', 'altura'],
    calc: ({ peso, altura, idade, sexo }) => (sexo === 'M'
      ? 66.47 + 13.75 * peso + 5.003 * altura - 6.755 * idade
      : 655.1 + 9.563 * peso + 1.85 * altura - 4.676 * idade),
  },
  cunningham: {
    nome: 'Cunningham (1980)', precisa: ['mlg'], nota: 'usa a massa livre de gordura',
    calc: ({ mlg }) => 500 + 22 * mlg,
  },
  fao: {
    nome: 'FAO/OMS (1985)', precisa: ['sexo', 'idade'],
    calc: ({ peso, idade, sexo }) => { const [, a, b] = FAO_OMS[sexo].find(([ate]) => idade < ate); return a * peso + b; },
  },
};

const FATORES_ATIVIDADE = [
  [1.2, 'Sedentário', 'pouco ou nenhum exercício'],
  [1.375, 'Levemente ativo', 'exercício leve 1–3 dias/semana'],
  [1.55, 'Moderadamente ativo', 'exercício 3–5 dias/semana'],
  [1.725, 'Muito ativo', 'exercício intenso 6–7 dias/semana'],
  [1.9, 'Extremamente ativo', 'treino intenso diário ou trabalho físico pesado'],
];

const PADRAO_ENERGIA = { formula: 'mifflin', peso_ref: 'atual', fa: 1.375, ajuste: 0, kcal_kg: 25, ptn_gkg: 1.6, gord_pct: 30 };

// Calcula tudo a partir das configurações e dos dados do paciente
function calcularEnergia(cfg, base) {
  const peso = cfg.peso_ref === 'meta' && base.metaPeso ? base.metaPeso
    : cfg.peso_ref === 'manual' && cfg.peso_manual > 0 ? cfg.peso_manual : base.peso;
  const entrada = { ...base, peso };
  const tmbs = {};
  for (const [id, f] of Object.entries(FORMULAS_TMB)) {
    const falta = f.precisa.filter((k) => entrada[k] == null || (k === 'sexo' && !['M', 'F'].includes(entrada.sexo)));
    tmbs[id] = falta.length ? { falta } : { valor: f.calc(entrada) };
  }
  let tmb = null, get = null;
  if (cfg.formula === 'bolso') {
    get = (cfg.kcal_kg || 0) * peso;
  } else {
    tmb = tmbs[cfg.formula]?.valor ?? null;
    get = tmb != null ? tmb * cfg.fa : null;
  }
  const meta = get != null ? get + (Number(cfg.ajuste) || 0) : null;
  let macros = null;
  if (meta != null) {
    const pG = (cfg.ptn_gkg || 0) * peso;
    const gKcal = meta * (cfg.gord_pct || 0) / 100;
    const cKcal = meta - pG * 4 - gKcal;
    macros = {
      p: { g: pG, kcal: pG * 4 },
      g: { g: gKcal / 9, kcal: gKcal },
      c: { g: cKcal / 4, kcal: cKcal },
    };
  }
  return { peso, tmbs, tmb, get, meta, macros };
}

async function dadosBaseEnergia(paciente) {
  const [avaliacoes, metas] = await Promise.all([
    api('GET', `/api/pacientes/${paciente.id}/avaliacoes`),
    api('GET', `/api/pacientes/${paciente.id}/doc/metas`),
  ]);
  const a = avaliacoes[avaliacoes.length - 1];
  if (!a) return null;
  const idade = idadeEm(paciente.data_nascimento, hojeIso());
  // % de gordura e massa livre de gordura: das dobras/bioimpedância ou das massas informadas na avaliação
  const e = enriquecerAvaliacao(a, paciente);
  return {
    avaliacao: a, peso: a.peso, altura: a.altura, idade, sexo: paciente.sexo,
    pctGordura: e.pctGordura, mlg: e.massaMagra,
    metaPeso: metas.dados?.peso ?? null,
  };
}

function hojeIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ---------- Painel ----------

async function painelEnergia(container, paciente) {
  const [base, doc, gestacao] = await Promise.all([dadosBaseEnergia(paciente), api('GET', `/api/pacientes/${paciente.id}/doc/energia`),
    paciente.sexo === 'F' && ativo('publicos_especiais') ? lerGestacao(paciente.id) : null]);

  if (!base) {
    container.replaceChildren(h('div.cartao.vazio-exames', {},
      h('div.vazio-icone', { texto: '🔥' }),
      h('h3', { texto: 'Falta uma avaliação antropométrica' }),
      h('p', { texto: 'O cálculo usa peso e altura da avaliação mais recente. Registre uma avaliação na aba Antropometria.' }),
      h('a.btn.primario', { href: `#/paciente/${paciente.id}/antropometria`, texto: 'Ir para Antropometria' })));
    return;
  }

  const cfg = { ...PADRAO_ENERGIA, ...(doc.dados?.config || {}) };
  if (cfg.peso_ref === 'meta' && !base.metaPeso) cfg.peso_ref = 'atual';
  const status = h('span.status-salvo');
  let timer;

  let versao = doc.versao ?? null; // edição simultânea: o servidor recusa se outra pessoa salvou antes
  let fila = Promise.resolve();
  const salvar = () => (fila = fila.then(salvarAgora));
  const salvarAgora = async () => {
    const r = calcularEnergia(cfg, base);
    const dados = {
      config: cfg,
      resultado: r.meta != null ? {
        tmb: r.tmb, get: r.get, meta_kcal: r.meta, peso_usado: r.peso,
        macros_g: { p: r.macros.p.g, g: r.macros.g.g, c: r.macros.c.g },
        formula: cfg.formula === 'bolso' ? `Regra de bolso (${cfg.kcal_kg} kcal/kg)` : FORMULAS_TMB[cfg.formula].nome,
      } : null,
    };
    try {
      const s = await api('PUT', `/api/pacientes/${paciente.id}/doc/energia`, { dados, versao });
      versao = s.versao;
      status.textContent = `✓ Prescrição salva às ${s.atualizado_em.slice(11, 16)}`;
      status.className = 'status-salvo';
    } catch (e) {
      status.textContent = `⚠ ${e.message}`;
      status.className = 'status-salvo erro';
      if (e.dados?.conflito) status.append(' ', h('button.btn.btn-mini', { type: 'button', texto: 'Recarregar', onclick: () => painelEnergia(container, paciente) }));
    }
  };
  const mudou = () => {
    status.textContent = '● Salvando…';
    status.className = 'status-salvo pendente';
    clearTimeout(timer);
    timer = setTimeout(salvar, 900);
    desenhar();
  };
  status.textContent = doc.atualizado_em ? `✓ Prescrição salva em ${dataBR(doc.atualizado_em.slice(0, 10))}` : 'Ainda não salva — revise e clique em "Salvar prescrição"';
  if (!doc.atualizado_em) status.className = 'status-salvo pendente';

  const numero = (chave, attrs = {}) => {
    const el = h('input', { inputmode: 'decimal', autocomplete: 'off', ...attrs });
    el.value = cfg[chave] != null ? String(cfg[chave]).replace('.', ',') : '';
    el.addEventListener('input', () => {
      const n = lerNumero(el.value);
      cfg[chave] = n == null || Number.isNaN(n) ? null : n;
      mudou();
    });
    return el;
  };

  // controles fixos (não são recriados a cada cálculo, para não perder o foco)
  const selPeso = h('select', {},
    h('option', { value: 'atual', texto: `Peso atual — ${fmtKg(base.peso)}` }),
    base.metaPeso ? h('option', { value: 'meta', texto: `Peso da meta — ${fmtKg(base.metaPeso)}` }) : null,
    h('option', { value: 'manual', texto: 'Outro peso…' }));
  selPeso.value = cfg.peso_ref;
  const pesoManual = numero('peso_manual', { placeholder: 'kg' });
  const campoManual = h('label', { hidden: cfg.peso_ref !== 'manual' }, 'Peso (kg)', pesoManual);
  selPeso.addEventListener('change', () => { cfg.peso_ref = selPeso.value; campoManual.hidden = cfg.peso_ref !== 'manual'; mudou(); });

  const selFa = h('select', {}, FATORES_ATIVIDADE.map(([v, n, d]) => h('option', { value: v, texto: `${fmtNum(v, 3)} — ${n} (${d})` })));
  selFa.value = String(cfg.fa);
  selFa.addEventListener('change', () => { cfg.fa = Number(selFa.value); mudou(); });

  const selObjetivo = h('select', {},
    [[-1000, 'Perder peso — déficit de 1000 kcal'], [-750, 'Perder peso — déficit de 750 kcal'], [-500, 'Perder peso — déficit de 500 kcal'],
      [-300, 'Perder peso — déficit de 300 kcal'], [0, 'Manter o peso'], [300, 'Ganhar massa — superávit de 300 kcal'],
      [500, 'Ganhar massa — superávit de 500 kcal'], ['outro', 'Outro ajuste…']].map(([v, t]) => h('option', { value: v, texto: t })));
  const ajusteManual = numero('ajuste', { placeholder: 'kcal (negativo = déficit)' });
  const campoAjuste = h('label', {}, 'Ajuste (kcal)', ajusteManual);
  const padrao = [-1000, -750, -500, -300, 0, 300, 500];
  selObjetivo.value = padrao.includes(cfg.ajuste) ? String(cfg.ajuste) : 'outro';
  campoAjuste.hidden = selObjetivo.value !== 'outro';
  selObjetivo.addEventListener('change', () => {
    campoAjuste.hidden = selObjetivo.value !== 'outro';
    if (selObjetivo.value !== 'outro') cfg.ajuste = Number(selObjetivo.value);
    ajusteManual.value = String(cfg.ajuste);
    mudou();
  });

  const campoKcalKg = numero('kcal_kg');
  const campoPtn = numero('ptn_gkg');
  const campoGord = numero('gord_pct');

  const tabelaTmb = h('div');
  const fluxo = h('div');
  const macrosEl = h('div');
  const atletaEl = h('div');

  // soma kcal ao objetivo (adicional da gestação) e mostra no campo "Outro ajuste"
  const somarAjuste = (kcal) => {
    cfg.ajuste = (Number(cfg.ajuste) || 0) + kcal;
    selObjetivo.value = 'outro'; campoAjuste.hidden = false;
    ajusteManual.value = String(cfg.ajuste);
    mudou();
    aviso(`+${kcal} kcal somadas ao objetivo.`);
  };
  const gest = gestacao?.dados?.ativa ? gestacao.dados : null;
  const triGest = gest ? trimestreDe(semanasGestacao(gest.dum, hojeIso())) : null;
  const cartaoGestEnergia = gest ? h('section.cartao.cartao-gestacao-energia', {},
    h('h2', { texto: '🤰 Gestante' }),
    h('p', {}, `${triGest}º trimestre. Adicional recomendado (IOM): `, h('b', { texto: ADICIONAL_GESTACAO[triGest] ? `+${ADICIONAL_GESTACAO[triGest]} kcal/dia` : 'nenhum no 1º trimestre' }), '.'),
    ADICIONAL_GESTACAO[triGest] ? h('button.btn.btn-mini', { type: 'button', onclick: () => somarAjuste(ADICIONAL_GESTACAO[triGest]) }, `Somar +${ADICIONAL_GESTACAO[triGest]} kcal ao objetivo`) : null,
    h('p.sub.mini', { texto: 'Some uma vez por trimestre. Proteína na gestação: cerca de 1,1 g/kg/dia (DRI) — mais no 2º e 3º trimestres.' })) : null;

  function desenhar() {
    const r = calcularEnergia(cfg, base);
    if (ativo('publicos_especiais')) {
      atletaEl.replaceChildren(...conteudoAtleta(cfg, r, {
        aoMudar: mudou,
        usarProteina: (v) => { cfg.ptn_gkg = v; campoPtn.value = String(v).replace('.', ','); mudou(); },
      }).filter(Boolean));
    }
    campoKcalKg.closest('label').hidden = cfg.formula !== 'bolso';
    selFa.closest('label').hidden = cfg.formula === 'bolso';

    // comparação das fórmulas
    const opcoes = [...Object.entries(FORMULAS_TMB).map(([id, f]) => {
      const t = r.tmbs[id];
      const motivo = t.falta && (t.falta.includes('mlg') ? 'precisa de dobras cutâneas (% de gordura)'
        : t.falta.includes('sexo') ? 'precisa do sexo no cadastro' : t.falta.includes('idade') ? 'precisa da data de nascimento' : 'dados insuficientes');
      return h(`label.opcao-formula${cfg.formula === id ? '.ativa' : ''}${t.falta ? '.indisponivel' : ''}`, {},
        h('input', {
          type: 'radio', name: 'formula', value: id, checked: cfg.formula === id, disabled: !!t.falta,
          onchange: () => { cfg.formula = id; mudou(); },
        }),
        h('span.formula-nome', {}, h('b', { texto: f.nome }), h('small', { texto: motivo || f.nota || '' })),
        h('strong.formula-valor', { texto: t.valor != null ? `${fmtNum(t.valor, 0)} kcal` : '—' }));
    }),
    h(`label.opcao-formula${cfg.formula === 'bolso' ? '.ativa' : ''}`, {},
      h('input', { type: 'radio', name: 'formula', value: 'bolso', checked: cfg.formula === 'bolso', onchange: () => { cfg.formula = 'bolso'; mudou(); } }),
      h('span.formula-nome', {}, h('b', { texto: 'Regra de bolso' }), h('small', { texto: 'kcal por kg de peso — já é o gasto total' })),
      h('strong.formula-valor', { texto: `${fmtNum((cfg.kcal_kg || 0) * r.peso, 0)} kcal` }))];
    const valores = Object.values(r.tmbs).filter((t) => t.valor != null).map((t) => t.valor);
    tabelaTmb.replaceChildren(h('div.lista-formulas', {}, opcoes),
      valores.length > 1 ? h('p.sub.mini', { texto: `Variação entre as fórmulas: ${fmtNum(Math.min(...valores), 0)} a ${fmtNum(Math.max(...valores), 0)} kcal.` }) : null);

    // fluxo TMB → GET → meta
    const passo = (rotulo, valor, sub, destaque) => h(`div.passo-energia${destaque ? '.destaque' : ''}`, {},
      h('span.kpi-rotulo', { texto: rotulo }),
      h('strong', { texto: valor != null ? `${fmtNum(valor, 0)}` : '—' }), h('small', { texto: valor != null ? 'kcal/dia' : '' }),
      h('span.kpi-sub', { texto: sub }));
    fluxo.replaceChildren(h('div.fluxo-energia', {},
      cfg.formula !== 'bolso' ? passo('Taxa metabólica basal', r.tmb, FORMULAS_TMB[cfg.formula]?.nome || '') : null,
      cfg.formula !== 'bolso' ? h('span.seta-fluxo', { texto: `× ${fmtNum(cfg.fa, 3)}` }) : null,
      passo('Gasto energético total', r.get, cfg.formula === 'bolso' ? `${fmtNum(cfg.kcal_kg, 1)} kcal × ${fmtKg(r.peso)}` : 'TMB × fator de atividade'),
      h('span.seta-fluxo', { texto: cfg.ajuste ? `${cfg.ajuste > 0 ? '+' : '−'} ${fmtNum(Math.abs(cfg.ajuste), 0)}` : '=' }),
      passo('Meta calórica', r.meta, cfg.ajuste < 0 ? 'para perda de peso' : cfg.ajuste > 0 ? 'para ganho de massa' : 'manutenção', true)));

    // macronutrientes
    if (!r.macros) { macrosEl.replaceChildren(); return; }
    const m = r.macros;
    const total = r.meta;
    const linha = (nome, cor, x, extra) => h('tr', {},
      h('td', {}, h('span.bolinha-macro', { style: `background:${cor}` }), nome),
      h('td', { texto: `${fmtNum(x.g, 0)} g` }),
      h('td', { texto: `${fmtNum(x.kcal, 0)} kcal` }),
      h('td', { texto: `${fmtNum(total ? (x.kcal / total) * 100 : 0, 0)}%` }),
      h('td', { texto: `${fmtNum(x.g / r.peso, 1)} g/kg` }),
      h('td.sub', { texto: extra || '' }));
    const pct = (x) => Math.max(0, total ? (x.kcal / total) * 100 : 0);
    macrosEl.replaceChildren(
      h('div.barra-macros', {},
        h('div', { style: `width:${pct(m.p)}%;background:#2f80ed`, title: 'Proteína' }, `P ${fmtNum(pct(m.p), 0)}%`),
        h('div', { style: `width:${pct(m.c)}%;background:#27a160`, title: 'Carboidrato' }, `C ${fmtNum(pct(m.c), 0)}%`),
        h('div', { style: `width:${pct(m.g)}%;background:#f2994a`, title: 'Gordura' }, `G ${fmtNum(pct(m.g), 0)}%`)),
      h('table.tabela-macros', {},
        h('thead', {}, h('tr', {}, ['Macronutriente', 'Gramas', 'Calorias', '% do VET', 'Por kg', ''].map((t) => h('th', { texto: t })))),
        h('tbody', {},
          linha('Proteína', '#2f80ed', m.p, 'definida em g/kg'),
          linha('Carboidrato', '#27a160', m.c, 'o restante das calorias'),
          linha('Gordura', '#f2994a', m.g, 'definida em % do VET'))),
      m.c.g < 0 ? h('p.erro', { texto: 'Proteína + gordura ultrapassam a meta calórica: reduza uma delas.' })
        : m.c.g < 100 ? h('p.nota-grupo.sem-margem', { texto: `Carboidrato abaixo de 100 g/dia (${fmtNum(m.c.g, 0)} g) — confira se é intencional.` }) : null);
  }

  container.replaceChildren(
    h('div.grade-energia', {},
      h('div.coluna-energia', {},
        h('section.cartao', {},
          h('h2', { texto: '📋 Dados usados' }),
          h('div.dados-base', {},
            h('span', {}, h('small', { texto: 'Peso' }), h('b', { texto: fmtKg(base.peso) })),
            h('span', {}, h('small', { texto: 'Altura' }), h('b', { texto: `${fmtNum(base.altura, 0)} cm` })),
            h('span', {}, h('small', { texto: 'Idade' }), h('b', { texto: base.idade != null ? `${base.idade} anos` : '—' })),
            h('span', {}, h('small', { texto: 'Sexo' }), h('b', { texto: SEXO[base.sexo] || '—' })),
            h('span', {}, h('small', { texto: '% gordura' }), h('b', { texto: base.pctGordura != null ? `${fmtNum(base.pctGordura, 1)}%` : '—' })),
            h('span', {}, h('small', { texto: 'Massa magra' }), h('b', { texto: base.mlg != null ? fmtKg(base.mlg) : '—' }))),
          h('p.sub.mini', { texto: `Da avaliação de ${dataBR(base.avaliacao.data)}.` }),
          h('div.campos', {}, h('label.largo', {}, 'Peso usado no cálculo', selPeso), campoManual)),
        h('section.cartao', {},
          h('h2', { texto: '⚙️ Taxa metabólica basal' }),
          tabelaTmb,
          h('div.campos', {}, h('label.largo', {}, 'kcal por kg (regra de bolso)', campoKcalKg))),
        h('section.cartao', {},
          h('h2', { texto: '🏃 Atividade e objetivo' }),
          h('div.campos', {},
            h('label.largo', {}, 'Fator de atividade', selFa),
            h('label.largo', {}, 'Objetivo', selObjetivo),
            campoAjuste))),
      h('div.coluna-energia', {},
        h('section.cartao', {}, h('h2', { texto: '🔥 Resultado' }), fluxo),
        h('section.cartao', {},
          h('h2', { texto: '🥩 Distribuição de macronutrientes' }),
          h('div.campos', {},
            h('label', {}, 'Proteína (g/kg)', campoPtn),
            h('label', {}, 'Gordura (% das calorias)', campoGord)),
          macrosEl),
        cartaoGestEnergia,
        ativo('publicos_especiais') ? h('details.cartao.cartao-atleta', { open: !!cfg.atleta?.modalidade },
          h('summary', {}, h('h2', { texto: '🏅 Atleta ou praticante de exercício' })), atletaEl) : null)),
    h('div.barra-salvar', {}, status, h('span.espaco'),
      h('button.btn', { onclick: async () => { clearTimeout(timer); await salvar(); aviso('Prescrição salva.'); }, texto: 'Salvar prescrição' }),
      h('a.btn.primario', { href: `#/paciente/${paciente.id}/plano`, texto: 'Ir para o plano alimentar →' })),
  );
  desenhar();
}
