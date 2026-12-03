// Públicos especiais: gestante (ganho de peso pelo IOM 2009), idoso (panturrilha + SARC-F) e atleta (referências por kg).
// Os cartões entram na aba Antropometria (gestante e idoso) e no Gasto energético (atleta e adicional da gestação).

// ---------- Gestante ----------
// IOM (2009): ganho total e ritmo semanal no 2º e 3º trimestres conforme o IMC pré-gestacional
const IOM_GESTACAO = [
  { ate: 18.5, nome: 'Baixo peso', total: [12.5, 18], semana: [0.44, 0.58] },
  { ate: 25, nome: 'Eutrofia', total: [11.5, 16], semana: [0.35, 0.50] },
  { ate: 30, nome: 'Sobrepeso', total: [7, 11.5], semana: [0.23, 0.33] },
  { ate: Infinity, nome: 'Obesidade', total: [5, 9], semana: [0.17, 0.27] },
];
const ADICIONAL_GESTACAO = { 1: 0, 2: 340, 3: 452 }; // kcal/dia (IOM)

const diasEntreIso = (a, b) => Math.round((new Date(`${b}T12:00:00`) - new Date(`${a}T12:00:00`)) / 86400000);
const somarDiasIso = (iso, n) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const semanasGestacao = (dum, data) => diasEntreIso(dum, data) / 7;
const trimestreDe = (sem) => (sem < 14 ? 1 : sem < 28 ? 2 : 3);
// faixa de ganho esperada até a semana: 0,5–2 kg no 1º trimestre, depois o ritmo semanal do IOM
function faixaGanho(sem, faixa) {
  if (sem <= 13) return [0.5 * (sem / 13), 2 * (sem / 13)];
  return [0.5 + (sem - 13) * faixa.semana[0], 2 + (sem - 13) * faixa.semana[1]];
}

async function lerGestacao(pacienteId) {
  const doc = await api('GET', `/api/pacientes/${pacienteId}/doc/gestacao`).catch(() => ({}));
  return { versao: doc.versao ?? null, dados: doc.dados || {} };
}

function cartaoGestacao(paciente, avaliacoes) {
  const cartao = h('section.cartao.cartao-gestacao');
  const desenhar = async () => {
    const { versao, dados } = await lerGestacao(paciente.id);
    if (!dados.ativa) {
      cartao.className = 'cartao cartao-gestacao fechado';
      cartao.replaceChildren(h('div.topo-bloco', {},
        h('span.sub', { texto: '🤰 Gestante? Acompanhe o ganho de peso semana a semana (IOM 2009).' }),
        h('button.btn.btn-mini', { type: 'button', onclick: () => editar({}, versao) }, 'Acompanhar gestação')));
      return;
    }
    cartao.className = 'cartao cartao-gestacao';
    const hoje = hojeIso();
    const sem = semanasGestacao(dados.dum, hoje);
    const tri = trimestreDe(sem);
    const altura = [...avaliacoes].reverse().find((a) => a.altura)?.altura;
    const imcPre = altura && dados.peso_pre ? dados.peso_pre / (altura / 100) ** 2 : null;
    const faixa = imcPre ? IOM_GESTACAO.find((f) => imcPre < f.ate) : null;
    const pontos = avaliacoes.filter((a) => a.data >= dados.dum && dados.peso_pre)
      .map((a) => ({ sem: semanasGestacao(dados.dum, a.data), ganho: a.peso - dados.peso_pre, data: a.data }))
      .filter((p) => p.sem >= 0 && p.sem <= 42);
    const ult = pontos[pontos.length - 1];
    let situacao = null;
    if (ult && faixa) {
      const [lo, hi] = faixaGanho(ult.sem, faixa);
      situacao = ult.ganho < lo ? ['baixo', `abaixo do esperado (${fmtNum(lo, 1)} a ${fmtNum(hi, 1)} kg nesta semana)`]
        : ult.ganho > hi ? ['alto', `acima do esperado (${fmtNum(lo, 1)} a ${fmtNum(hi, 1)} kg nesta semana)`]
          : ['ideal', `dentro do esperado (${fmtNum(lo, 1)} a ${fmtNum(hi, 1)} kg)`];
    }
    cartao.replaceChildren(
      h('div.topo-bloco', {},
        h('h2', { texto: '🤰 Gestação' }),
        h('div.acoes', {},
          h('button.btn.btn-mini', { type: 'button', onclick: () => editar(dados, versao), texto: 'Editar' }),
          h('button.btn.btn-mini', { type: 'button', texto: 'Encerrar acompanhamento', onclick: async () => {
            if (!confirm('Encerrar o acompanhamento da gestação? Os dados ficam guardados.')) return;
            const r = await api('PUT', `/api/pacientes/${paciente.id}/doc/gestacao`, { dados: { ...dados, ativa: false }, versao });
            etiquetasMudaram(paciente, r.etiquetas); // a etiqueta "gestante" sai
            desenhar();
          } }))),
      h('div.kpis.kpis-gestacao', {},
        h('div.kpi', {}, h('span.kpi-rotulo', { texto: 'Idade gestacional' }), h('strong', { texto: sem >= 0 ? `${Math.floor(sem)} sem ${Math.round((sem % 1) * 7)} d` : '—' }),
          h('span.kpi-sub', { texto: `${tri}º trimestre · parto previsto ${dataBR(somarDiasIso(dados.dum, 280))}` })),
        h('div.kpi', {}, h('span.kpi-rotulo', { texto: 'IMC pré-gestacional' }), h('strong', { texto: imcPre ? fmtNum(imcPre, 1) : '—' }),
          h('span.kpi-sub', { texto: faixa ? `${faixa.nome}: ganho total de ${fmtNum(faixa.total[0], 1)} a ${fmtNum(faixa.total[1], 1)} kg` : 'Falta altura (avaliação) ou peso pré-gestacional' })),
        h('div.kpi', {}, h('span.kpi-rotulo', { texto: 'Ganho até agora' }), h(`strong${situacao ? `.cor-${situacao[0]}` : ''}`, { texto: ult ? `${ult.ganho >= 0 ? '+' : ''}${fmtNum(ult.ganho, 1)} kg` : '—' }),
          h('span.kpi-sub', { texto: ult ? `${situacao ? situacao[1] : ''} · avaliação de ${dataBR(ult.data)}` : 'Registre avaliações durante a gestação' })),
        h('div.kpi', {}, h('span.kpi-rotulo', { texto: 'Adicional de energia' }), h('strong', { texto: ADICIONAL_GESTACAO[tri] ? `+${ADICIONAL_GESTACAO[tri]} kcal/dia` : 'sem adicional' }),
          h('span.kpi-sub', { texto: 'IOM: 2º tri +340, 3º tri +452 (aplique no Gasto energético)' }))),
      faixa ? graficoGestacao(pontos, faixa) : null,
      h('p.sub.mini', { texto: 'Faixas: Institute of Medicine (IOM, 2009) — 0,5 a 2 kg no 1º trimestre e depois o ganho semanal recomendado para o IMC pré-gestacional. Para gestação gemelar as faixas são outras.' }));
  };

  const editar = (dados, versao) => {
    const dum = h('input', { type: 'date', value: dados.dum || '' });
    const pesoPre = h('input', { inputmode: 'decimal', value: dados.peso_pre != null ? fmtNum(dados.peso_pre, 1) : '' });
    const erro = h('p.erro', { hidden: true });
    const form = h('form', { novalidate: true },
      h('p.sub.mini', { texto: paciente.nome }),
      h('h2.titulo-detalhe', { texto: 'Acompanhamento da gestação' }),
      h('div.campos', {},
        h('label', {}, 'Data da última menstruação (DUM)', dum),
        h('label', {}, 'Peso pré-gestacional (kg)', pesoPre)),
      h('p.sub.mini', { texto: 'Sem a DUM, use a data que dá a idade gestacional do ultrassom (conte as semanas para trás).' }),
      erro,
      h('div.acoes.fim', {}, h('button.btn', { type: 'button', 'data-fechar': true, texto: 'Cancelar' }), h('button.btn.primario', { type: 'submit', texto: 'Salvar' })));
    const fechar = abrirGaveta(form);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const p = lerNumero(pesoPre.value);
      const sem = dum.value ? semanasGestacao(dum.value, hojeIso()) : null;
      if (!dum.value || sem < 0 || sem > 44) { erro.textContent = 'Informe uma DUM dos últimos 10 meses.'; erro.hidden = false; return; }
      if (!(p > 25 && p < 300)) { erro.textContent = 'Informe o peso pré-gestacional em kg.'; erro.hidden = false; return; }
      try {
        const r = await api('PUT', `/api/pacientes/${paciente.id}/doc/gestacao`, { dados: { ativa: true, dum: dum.value, peso_pre: p }, versao });
        const ganhou = !paciente.etiquetas?.includes('gestante') && r.etiquetas?.includes('gestante');
        etiquetasMudaram(paciente, r.etiquetas); // o servidor põe a etiqueta "gestante"
        fechar(); aviso('Gestação salva.', ganhou ? { sub: 'A paciente ganhou a etiqueta "gestante".' } : {}); desenhar();
      } catch (err) { erro.textContent = err.message; erro.hidden = false; }
    });
  };

  desenhar().catch((e) => cartao.replaceChildren(h('p.erro', { texto: e.message })));
  return cartao;
}

function graficoGestacao(pontos, faixa) {
  const L = 560, A = 220, m = { e: 40, d: 16, t: 14, b: 30 };
  const maxG = Math.max(faixa.total[1] + 2, ...pontos.map((p) => p.ganho + 1));
  const minG = Math.min(-2, ...pontos.map((p) => p.ganho - 1));
  const x = (s) => m.e + (s / 42) * (L - m.e - m.d);
  const y = (g) => m.t + (1 - (g - minG) / (maxG - minG)) * (A - m.t - m.b);
  const semanas = Array.from({ length: 43 }, (_, s) => s);
  const baixo = semanas.map((s) => `${x(s)},${y(faixaGanho(s, faixa)[0])}`);
  const alto = semanas.map((s) => `${x(s)},${y(faixaGanho(s, faixa)[1])}`).reverse();
  let svg = `<polygon points="${[...baixo, ...alto].join(' ')}" fill="var(--ok)" opacity=".14"/>`;
  svg += `<line x1="${m.e}" x2="${L - m.d}" y1="${y(0)}" y2="${y(0)}" stroke="var(--borda)"/>`;
  for (const s of [0, 13, 27, 40]) svg += `<text x="${x(s)}" y="${A - m.b + 18}" text-anchor="middle" font-size="11" fill="var(--suave)">${s} sem</text>`;
  for (const g of [0, Math.round(faixa.total[1])]) svg += `<text x="${m.e - 6}" y="${y(g) + 4}" text-anchor="end" font-size="11" fill="var(--suave)">${g} kg</text>`;
  if (pontos.length > 1) svg += `<polyline fill="none" stroke="var(--texto)" stroke-width="2" opacity=".55" points="${pontos.map((p) => `${x(p.sem)},${y(p.ganho)}`).join(' ')}"/>`;
  for (const p of pontos) {
    const [lo, hi] = faixaGanho(p.sem, faixa);
    const st = p.ganho < lo ? 'baixo' : p.ganho > hi ? 'alto' : 'ideal';
    svg += `<circle cx="${x(p.sem)}" cy="${y(p.ganho)}" r="5" fill="var(--st-${st})" stroke="var(--cartao)" stroke-width="2"><title>${fmtNum(p.sem, 1)} sem: ${fmtNum(p.ganho, 1)} kg</title></circle>`;
  }
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  el.setAttribute('viewBox', `0 0 ${L} ${A}`);
  el.setAttribute('class', 'grafico');
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', 'Ganho de peso na gestação comparado com a faixa recomendada');
  el.innerHTML = svg;
  return h('div.grafico-wrap', {}, el, h('p.legenda', {}, h('span.legenda-faixa'), ' Faixa de ganho recomendada (IOM)'));
}

// ---------- Idoso (60+) ----------
function cartaoIdoso(paciente, avaliacoes) {
  const cartao = h('section.cartao.cartao-idoso');
  const desenhar = async () => {
    const { aplicacoes } = await lerQuestionarios(paciente.id).catch(() => ({ aplicacoes: [] }));
    const sarc = [...aplicacoes].filter((a) => a.q === 'sarcf').sort((a, b) => b.data.localeCompare(a.data))[0];
    const comPant = [...avaliacoes].reverse().find((a) => a.medidas?.c_panturrilha);
    const pant = comPant?.medidas.c_panturrilha;
    const corte = paciente.sexo === 'M' ? 34 : 33;
    cartao.replaceChildren(
      h('div.topo-bloco', {}, h('h2', { texto: '👵 Pessoa idosa (60+)' }),
        ativo('questionarios') ? h('button.btn.btn-mini', { type: 'button', onclick: () => formQuestionario(paciente, questionarioPorId('sarcf'), null, desenhar) }, 'Aplicar SARC-F') : null),
      h('div.kpis', {},
        h('div.kpi', {}, h('span.kpi-rotulo', { texto: 'Panturrilha' }),
          h(`strong${pant ? (pant <= corte ? '.cor-baixo' : '.cor-ideal') : ''}`, { texto: pant ? `${fmtNum(pant, 1)} cm` : '—' }),
          h('span.kpi-sub', { texto: pant ? (pant <= corte ? `reduzida (≤ ${corte} cm): sinal de perda muscular` : `adequada (> ${corte} cm)`) : 'Meça a panturrilha na avaliação (circunferências)' })),
        h('div.kpi', {}, h('span.kpi-rotulo', { texto: 'SARC-F' }),
          h(`strong${sarc ? `.cor-${sarc.resultado.nivel === 'alerta' ? 'alto' : 'ideal'}` : ''}`, { texto: sarc ? sarc.resultado.rotulo : '—' }),
          h('span.kpi-sub', { texto: sarc ? `${dataBR(sarc.data)} · ${sarc.resultado.nivel === 'alerta' ? 'risco de sarcopenia' : 'sem risco'}` : 'Ainda não aplicado' }))),
      h('p.sub.mini', { texto: `O IMC desta ficha já usa a classificação para idosos (Lipschitz). Panturrilha: ponto de corte de ${corte} cm (${paciente.sexo === 'M' ? 'homens' : 'mulheres'}, SARC-CalF, população brasileira).` }));
  };
  desenhar();
  return cartao;
}

// Antropometria: cartões conforme o paciente (chamado pelo app.js depois do painel)
async function cartoesPublicos(container, paciente) {
  if (!ativo('publicos_especiais')) return;
  const avaliacoes = await api('GET', `/api/pacientes/${paciente.id}/avaliacoes`);
  if (!container.isConnected) return;
  const idade = idadeEm(paciente.data_nascimento, hojeIso());
  const cartoes = [];
  if (paciente.sexo === 'F' && (idade == null || (idade >= 10 && idade <= 55))) cartoes.push(cartaoGestacao(paciente, avaliacoes));
  if (idade != null && idade >= 60) cartoes.push(cartaoIdoso(paciente, avaliacoes));
  if (cartoes.length) container.prepend(h('div.cartoes-publicos', {}, cartoes));
}

// ---------- Atleta / praticante de exercício (Gasto energético) ----------
const MODALIDADES_ATLETA = {
  forca: { nome: 'Força / hipertrofia', ptn: [1.6, 2.2] },
  endurance: { nome: 'Endurance (corrida, ciclismo, natação)', ptn: [1.2, 1.6] },
  intermitente: { nome: 'Intermitente e coletivos (futebol, lutas, crossfit)', ptn: [1.4, 1.8] },
  definicao: { nome: 'Definição (em déficit calórico)', ptn: [2.0, 2.4] },
};
const VOLUMES_TREINO = {
  leve: { nome: 'Leve (baixa intensidade ou técnica)', cho: [3, 5] },
  moderado: { nome: 'Moderado (~1 h/dia)', cho: [5, 7] },
  alto: { nome: 'Alto (1 a 3 h/dia, moderado a intenso)', cho: [6, 10] },
  muito_alto: { nome: 'Muito alto (4 a 5 h/dia)', cho: [8, 12] },
};

// conteúdo redesenhado a cada cálculo; cfg.atleta guarda a modalidade e o volume
function conteudoAtleta(cfg, r, { aoMudar, usarProteina }) {
  const at = cfg.atleta || {};
  const selMod = h('select', { 'aria-label': 'Modalidade' }, h('option', { value: '', texto: 'Escolha a modalidade…' }),
    Object.entries(MODALIDADES_ATLETA).map(([id, m]) => h('option', { value: id, texto: m.nome, selected: at.modalidade === id || null })));
  const selVol = h('select', { 'aria-label': 'Volume de treino' }, h('option', { value: '', texto: 'Volume de treino…' }),
    Object.entries(VOLUMES_TREINO).map(([id, v]) => h('option', { value: id, texto: v.nome, selected: at.volume === id || null })));
  const mudar = () => { cfg.atleta = { modalidade: selMod.value || null, volume: selVol.value || null }; aoMudar(); };
  selMod.addEventListener('change', mudar);
  selVol.addEventListener('change', mudar);
  const mod = MODALIDADES_ATLETA[at.modalidade], vol = VOLUMES_TREINO[at.volume];
  const linhas = [];
  if (r.macros && r.peso) {
    const ptnKg = r.macros.p.g / r.peso, choKg = r.macros.c.g / r.peso, gPct = r.meta ? (r.macros.g.kcal / r.meta) * 100 : 0;
    const linha = (nome, atual, faixa, un) => {
      const st = !faixa ? '' : atual < faixa[0] ? 'baixo' : atual > faixa[1] ? 'alto' : 'ideal';
      return h('tr', {}, h('td', { texto: nome }), h(`td.cor-${st || 'neutro'}`, { texto: `${fmtNum(atual, 1)} ${un}` }),
        h('td', { texto: faixa ? `${fmtNum(faixa[0], 1)} a ${fmtNum(faixa[1], 1)} ${un}` : '—' }),
        h('td.sub', { texto: !st ? '' : st === 'ideal' ? 'dentro' : st === 'baixo' ? 'abaixo' : 'acima' }));
    };
    linhas.push(linha('Proteína', ptnKg, mod?.ptn, 'g/kg'), linha('Carboidrato', choKg, vol?.cho, 'g/kg'), linha('Gordura', gPct, [20, 35], '% VET'));
  }
  return [
    h('div.campos', {}, h('label', {}, 'Modalidade', selMod), h('label', {}, 'Volume de treino', selVol)),
    linhas.length && (mod || vol) ? h('table.tabela-macros', {},
      h('thead', {}, h('tr', {}, ['', 'Prescrição atual', 'Referência', ''].map((t) => h('th', { texto: t })))), h('tbody', {}, linhas)) : null,
    mod ? h('div.acoes.margem-topo', {}, h('button.btn.btn-mini', {
      type: 'button', onclick: () => usarProteina(Math.round(((mod.ptn[0] + mod.ptn[1]) / 2) * 10) / 10),
    }, `Usar proteína de ${fmtNum((mod.ptn[0] + mod.ptn[1]) / 2, 1)} g/kg`)) : null,
    h('p.sub.mini', { texto: 'Referências: ISSN (2017) para proteína; ACSM/AND/Dietitians of Canada (2016) para carboidrato e gordura. O carboidrato é o que sobra da meta: ajuste a meta ou a gordura para entrar na faixa.' }),
  ];
}
