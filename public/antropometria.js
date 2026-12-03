// Avaliação antropométrica: peso, altura, IMC, circunferências, dobras cutâneas e % de gordura.

// ---------- Referências ----------

// Faixas de IMC: OMS para adultos (18–59 anos) e Lipschitz (1994) para idosos (60+), como no SISVAN.
const FAIXAS_IMC = {
  adulto: {
    ref: 'OMS (adultos)',
    ideal: { min: 18.5, max: 24.9 },
    faixas: [
      { ate: 18.5, rotulo: 'Baixo peso', cor: '#e0a526' },
      { ate: 25, rotulo: 'Eutrofia', cor: '#2f8f5b' },
      { ate: 30, rotulo: 'Sobrepeso', cor: '#f0b429' },
      { ate: 35, rotulo: 'Obesidade grau I', cor: '#e8743b' },
      { ate: 40, rotulo: 'Obesidade grau II', cor: '#d9482b' },
      { ate: Infinity, rotulo: 'Obesidade grau III', cor: '#a8281c' },
    ],
    escala: [15, 45],
  },
  idoso: {
    ref: 'Lipschitz (idosos ≥ 60 anos)',
    ideal: { min: 22, max: 27 },
    faixas: [
      { ate: 22, rotulo: 'Baixo peso', cor: '#e0a526' },
      { ate: 27.0001, rotulo: 'Eutrofia', cor: '#2f8f5b' },
      { ate: Infinity, rotulo: 'Sobrepeso', cor: '#e8743b' },
    ],
    escala: [16, 36],
  },
};

const CIRCUNFERENCIAS = [
  ['pescoco', 'Pescoço'], ['torax', 'Tórax'], ['braco_relaxado', 'Braço relaxado'], ['braco_contraido', 'Braço contraído'],
  ['antebraco', 'Antebraço'], ['cintura', 'Cintura'], ['abdomen', 'Abdômen'], ['quadril', 'Quadril'],
  ['coxa_proximal', 'Coxa proximal'], ['coxa_medial', 'Coxa medial'], ['panturrilha', 'Panturrilha'],
].map(([id, nome]) => ({ id, chave: 'c_' + id, nome }));

const DOBRAS = [
  ['triceps', 'Tricipital'], ['biceps', 'Bicipital'], ['subescapular', 'Subescapular'], ['peitoral', 'Peitoral'],
  ['axilar_media', 'Axilar média'], ['suprailiaca', 'Suprailíaca'], ['abdominal', 'Abdominal'], ['coxa', 'Coxa'],
  ['panturrilha', 'Panturrilha medial'],
].map(([id, nome]) => ({ id, chave: 'd_' + id, nome }));

const siri = (dc) => 495 / dc - 450;

// Durnin & Womersley (1974): coeficientes c e m por sexo e faixa etária — DC = c − m·log10(Σ4)
const DURNIN = {
  M: [[20, 1.1620, 0.0630], [30, 1.1631, 0.0632], [40, 1.1422, 0.0544], [50, 1.1620, 0.0700], [Infinity, 1.1715, 0.0779]],
  F: [[20, 1.1549, 0.0678], [30, 1.1599, 0.0717], [40, 1.1423, 0.0632], [50, 1.1333, 0.0612], [Infinity, 1.1339, 0.0645]],
};

const PROTOCOLOS_GORDURA = {
  jp3: {
    nome: 'Jackson & Pollock – 3 dobras',
    dobras: (sexo) => (sexo === 'M' ? ['peitoral', 'abdominal', 'coxa'] : ['triceps', 'suprailiaca', 'coxa']),
    pct: (S, idade, sexo) => siri(sexo === 'M'
      ? 1.10938 - 0.0008267 * S + 0.0000016 * S * S - 0.0002574 * idade
      : 1.0994921 - 0.0009929 * S + 0.0000023 * S * S - 0.0001392 * idade),
  },
  jp7: {
    nome: 'Jackson & Pollock – 7 dobras',
    dobras: () => ['peitoral', 'axilar_media', 'triceps', 'subescapular', 'abdominal', 'suprailiaca', 'coxa'],
    pct: (S, idade, sexo) => siri(sexo === 'M'
      ? 1.112 - 0.00043499 * S + 0.00000055 * S * S - 0.00028826 * idade
      : 1.097 - 0.00046971 * S + 0.00000056 * S * S - 0.00012828 * idade),
  },
  durnin: {
    nome: 'Durnin & Womersley – 4 dobras',
    dobras: () => ['biceps', 'triceps', 'subescapular', 'suprailiaca'],
    pct: (S, idade, sexo) => {
      const [, c, m] = DURNIN[sexo].find(([ate]) => idade < ate);
      return siri(c - m * Math.log10(S));
    },
  },
  faulkner: {
    nome: 'Faulkner – 4 dobras',
    semSexo: true,
    dobras: () => ['triceps', 'subescapular', 'suprailiaca', 'abdominal'],
    pct: (S) => 0.153 * S + 5.783,
  },
};

// Classificação do % de gordura — Lohman (1992)
const FAIXAS_GORDURA = {
  M: [
    { ate: 6, rotulo: 'Risco (muito baixo)', cor: '#e0a526' },
    { ate: 15, rotulo: 'Abaixo da média', cor: '#2f8f5b' },
    { ate: 16, rotulo: 'Média', cor: '#2f8f5b' },
    { ate: 25, rotulo: 'Acima da média', cor: '#f0b429' },
    { ate: Infinity, rotulo: 'Risco (obesidade)', cor: '#c0392b' },
  ],
  F: [
    { ate: 9, rotulo: 'Risco (muito baixo)', cor: '#e0a526' },
    { ate: 23, rotulo: 'Abaixo da média', cor: '#2f8f5b' },
    { ate: 24, rotulo: 'Média', cor: '#2f8f5b' },
    { ate: 32, rotulo: 'Acima da média', cor: '#f0b429' },
    { ate: Infinity, rotulo: 'Risco (obesidade)', cor: '#c0392b' },
  ],
};
const FAIXA_GORDURA_SEM_RISCO = { M: { min: 6, max: 25, maxEx: true }, F: { min: 9, max: 32, maxEx: true } };

// ---------- Cálculos ----------

function idadeEm(dataNasc, dataRef) {
  if (!dataNasc) return null;
  const [a, m, d] = dataNasc.split('-').map(Number);
  const [ra, rm, rd] = dataRef.split('-').map(Number);
  let anos = ra - a;
  if (rm < m || (rm === m && rd < d)) anos--;
  return anos;
}

function calcImc(peso, alturaCm) {
  if (!peso || !alturaCm) return null;
  const m = alturaCm / 100;
  return peso / (m * m);
}

function tabelaImc(idade) {
  if (idade != null && idade < 18) return null;
  return idade != null && idade >= 60 ? FAIXAS_IMC.idoso : FAIXAS_IMC.adulto;
}

function classificarImc(imc, idade) {
  const t = tabelaImc(idade);
  if (imc == null || !t) return null;
  return t.faixas.find((f) => imc < f.ate);
}

// Bioimpedância (campos b_*): valores informados pela balança/aparelho
const BIOIMPEDANCIA = [
  ['gordura_pct', '% de gordura', '%'], ['massa_magra', 'Massa magra', 'kg'], ['massa_muscular', 'Massa muscular esquelética', 'kg'],
  ['agua', 'Água corporal', '%'], ['gordura_visceral', 'Gordura visceral', 'nível'], ['massa_ossea', 'Massa óssea', 'kg'],
  ['tmb', 'Taxa metabólica basal', 'kcal'], ['idade_metabolica', 'Idade metabólica', 'anos'],
].map(([id, nome, un]) => ({ id, chave: 'b_' + id, nome, un }));
// quanto maior, melhor (para colorir a variação): massa magra, muscular, água, TMB
const BIA_SOBE_BOM = ['massa_magra', 'massa_muscular', 'agua', 'tmb', 'massa_ossea'];

// % de gordura: pelas dobras (protocolo) e, se não houver, pela bioimpedância
// { pct, soma } | { pct, fonte: 'bia' } | { erro } | { faltando: [...] } | null
function calcGordura(medidas, protocolo, sexo, idade) {
  const g = calcGorduraDobras(medidas, protocolo, sexo, idade);
  if (g?.pct != null) return g;
  const bia = medidas?.b_gordura_pct;
  return bia ? { pct: bia, fonte: 'bia' } : g;
}

// Massa magra e massa gorda (kg): informadas à mão na avaliação (medidas.m_magra / m_gorda; uma só completa a outra
// pelo peso) ou calculadas pelo % de gordura (peso × %). { magra, gorda, manual } | null
function calcMassas(peso, medidas, pctGordura) {
  const mm = medidas?.m_magra, mg = medidas?.m_gorda;
  if (peso > 0 && (mm != null || mg != null)) {
    const gorda = mg ?? Math.max(peso - mm, 0);
    return { gorda, magra: mm ?? Math.max(peso - mg, 0), manual: true };
  }
  if (peso > 0 && pctGordura != null) {
    const gorda = (peso * pctGordura) / 100;
    return { gorda, magra: peso - gorda, manual: false };
  }
  return null;
}

// Avaliação pronta para telas e PDFs: idade, IMC, % de gordura e massas. Com massas manuais e sem % pelas dobras
// ou bioimpedância, o % sai das massas (massa gorda ÷ peso).
function enriquecerAvaliacao(a, paciente) {
  const idade = idadeEm(paciente.data_nascimento, a.data);
  const imc = calcImc(a.peso, a.altura);
  let gordura = calcGordura(a.medidas, a.protocolo, paciente.sexo, idade);
  const massas = calcMassas(a.peso, a.medidas, gordura?.pct ?? null);
  if (gordura?.pct == null && massas?.manual && a.peso > 0) gordura = { pct: (massas.gorda / a.peso) * 100, fonte: 'massas' };
  return {
    ...a, idade, imc, classe: classificarImc(imc, idade), pctGordura: gordura?.pct ?? null, gordura,
    massaMagra: massas?.magra ?? null, massaGorda: massas?.gorda ?? null, massasManuais: !!massas?.manual,
  };
}

function calcGorduraDobras(medidas, protocolo, sexo, idade) {
  const p = PROTOCOLOS_GORDURA[protocolo];
  if (!p) return null;
  const sexoOk = sexo === 'M' || sexo === 'F';
  if (!p.semSexo && !sexoOk) return { erro: 'Defina o sexo (masculino/feminino) no cadastro para este protocolo.' };
  if (!p.semSexo && idade == null) return { erro: 'Informe a data de nascimento no cadastro para este protocolo.' };
  const lista = p.dobras(sexo);
  const faltando = lista.filter((d) => medidas['d_' + d] == null);
  if (faltando.length === lista.length) return null;
  if (faltando.length) return { faltando };
  const soma = lista.reduce((s, d) => s + medidas['d_' + d], 0);
  const pct = p.pct(soma, idade, sexo);
  return Number.isFinite(pct) ? { pct, soma } : null;
}

function classificarGordura(pct, sexo) {
  const t = FAIXAS_GORDURA[sexo];
  return pct != null && t ? t.find((f) => pct < f.ate) : null;
}

// Indicadores de risco cardiometabólico (OMS)
function riscosCircunferencia(medidas, alturaCm, sexo) {
  const r = [];
  const cint = medidas.c_cintura, quad = medidas.c_quadril;
  const VERDE = '#2f8f5b', AMARELO = '#f0b429', VERMELHO = '#c0392b', CINZA = '#8a9a90';
  if (cint) {
    const [a, b] = sexo === 'M' ? [94, 102] : sexo === 'F' ? [80, 88] : [];
    const c = a == null ? { rotulo: 'Defina o sexo', cor: CINZA }
      : cint >= b ? { rotulo: 'Risco muito aumentado', cor: VERMELHO }
      : cint >= a ? { rotulo: 'Risco aumentado', cor: AMARELO } : { rotulo: 'Sem risco aumentado', cor: VERDE };
    r.push({ nome: 'Circunferência da cintura', valor: `${fmtNum(cint, 1)} cm`, ref: a ? `Risco ≥ ${a} · muito ≥ ${b} cm` : '', ...c });
  }
  if (cint && quad) {
    const rcq = cint / quad;
    const lim = sexo === 'M' ? 0.9 : sexo === 'F' ? 0.85 : null;
    const c = lim == null ? { rotulo: 'Defina o sexo', cor: CINZA }
      : rcq >= lim ? { rotulo: 'Risco aumentado', cor: VERMELHO } : { rotulo: 'Adequada', cor: VERDE };
    r.push({ nome: 'Relação cintura/quadril (RCQ)', valor: fmtNum(rcq, 2), ref: lim ? `Risco ≥ ${fmtNum(lim, 2)}` : '', ...c });
  }
  if (cint && alturaCm) {
    const rce = cint / alturaCm;
    r.push({
      nome: 'Relação cintura/estatura (RCEst)', valor: fmtNum(rce, 2), ref: 'Risco ≥ 0,50',
      ...(rce >= 0.5 ? { rotulo: 'Risco aumentado', cor: VERMELHO } : { rotulo: 'Adequada', cor: VERDE }),
    });
  }
  return r;
}

// ---------- Utilidades de UI ----------

function fmtKg(n) { return `${fmtNum(n, 1)} kg`; }

function variacao(dif, unidade = 'kg') {
  if (dif == null || Math.abs(dif) < 0.05) return h('span.variacao.igual', { texto: '= sem variação' });
  return h(`span.variacao.${dif > 0 ? 'subiu' : 'desceu'}`, { texto: `${dif > 0 ? '▲ ' : '▼ '}${fmtNum(Math.abs(dif), 1)} ${unidade}` });
}

// texto escuro sobre cores claras (amarelo, âmbar) e branco sobre as escuras — contraste mínimo de 4,5:1
function textoSobre(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return (lum + 0.05) / 0.05 > 1.05 / (lum + 0.05) ? '#1f1a0e' : '#ffffff';
}

function selo(classe, alternativo = '—') {
  return classe
    ? h('span.selo-classe', { style: `background:${classe.cor};color:${/^#[0-9a-f]{6}$/i.test(classe.cor) ? textoSobre(classe.cor) : '#fff'}`, texto: classe.rotulo })
    : h('span.sub', { texto: alternativo });
}

function abrirGaveta(conteudo) {
  const gaveta = document.getElementById('gaveta');
  gaveta.querySelector('[data-conteudo]').replaceChildren(conteudo);
  gaveta.hidden = false;
  const fechar = () => { gaveta.hidden = true; document.removeEventListener('keydown', esc); };
  const esc = (e) => e.key === 'Escape' && fechar();
  document.addEventListener('keydown', esc);
  gaveta.querySelectorAll('[data-fechar]').forEach((b) => (b.onclick = fechar));
  return fechar;
}

// ---------- Painel ----------

async function painelAntropometria(container, paciente) {
  const sexo = paciente.sexo;
  const [lista, docMetas] = await Promise.all([
    api('GET', `/api/pacientes/${paciente.id}/avaliacoes`),
    api('GET', `/api/pacientes/${paciente.id}/doc/metas`),
  ]);
  const metas = docMetas.dados || {};
  const avaliacoes = lista.map((a) => enriquecerAvaliacao(a, paciente));

  if (!avaliacoes.length) {
    container.replaceChildren(h('div.cartao.vazio-exames', {},
      h('div.vazio-icone', { texto: '📏' }),
      h('h3', { texto: 'Nenhuma avaliação antropométrica ainda' }),
      h('p', { texto: 'Registre peso, altura, circunferências e dobras: o sistema calcula IMC, % de gordura, indicadores de risco e acompanha a evolução.' }),
      h('button.btn.primario', { onclick: () => formAvaliacao(container, paciente, null), texto: '+ Registrar primeira avaliação' })));
    return;
  }

  const atual = avaliacoes[avaliacoes.length - 1];
  container.dataset.ultimaAltura = String(atual.altura).replace('.', ',');
  container.dataset.ultimoProtocolo = [...avaliacoes].reverse().find((a) => a.protocolo)?.protocolo || '';
  const anterior = avaliacoes[avaliacoes.length - 2];
  const primeira = avaliacoes[0];
  const tabela = tabelaImc(atual.idade);
  const alturaM = atual.altura / 100;
  const pesoMin = tabela && tabela.ideal.min * alturaM * alturaM;
  const pesoMax = tabela && tabela.ideal.max * alturaM * alturaM;

  let distancia = null;
  if (tabela) {
    if (atual.peso > pesoMax) distancia = `${fmtKg(atual.peso - pesoMax)} acima da faixa`;
    else if (atual.peso < pesoMin) distancia = `${fmtKg(pesoMin - atual.peso)} abaixo da faixa`;
    else distancia = 'Dentro da faixa ✓';
  }

  const comGordura = avaliacoes.filter((a) => a.pctGordura != null);
  const comMassas = avaliacoes.filter((a) => a.massaGorda != null);
  const comCintura = avaliacoes.filter((a) => a.medidas.c_cintura);
  // gráficos de evolução (cada um só aparece com 2 ou mais medições): peso, % de gordura, circunferências, massas, IMC
  const graficos = [];
  const serie = (lista, valor) => lista.map((a) => ({ data: a.data, valor: valor(a) }));
  if (avaliacoes.length > 1) {
    graficos.push(graficoEvolucao(serie(avaliacoes, (a) => a.peso),
      tabela && { min: pesoMin, max: pesoMax }, { nome: 'Peso', tituloGrafico: 'Evolução do peso (kg)' }));
  }
  if (comGordura.length > 1) {
    graficos.push(graficoEvolucao(serie(comGordura, (a) => a.pctGordura),
      FAIXA_GORDURA_SEM_RISCO[sexo], { nome: '% de gordura', tituloGrafico: 'Evolução do % de gordura' }));
  }
  if (comCintura.length > 1) {
    const lim = sexo === 'M' ? 94 : sexo === 'F' ? 80 : null;
    graficos.push(graficoEvolucao(serie(comCintura, (a) => a.medidas.c_cintura),
      lim && { max: lim, maxEx: true }, { nome: 'Cintura', tituloGrafico: 'Evolução da cintura (cm)' }));
  }
  // outras circunferências: sem faixa ideal, o que importa é a tendência
  for (const [id, de] of [['braco_relaxado', 'do'], ['panturrilha', 'da'], ['coxa_medial', 'da'], ['quadril', 'do']]) {
    const c = CIRCUNFERENCIAS.find((x) => x.id === id);
    const com = avaliacoes.filter((a) => a.medidas[c.chave]);
    if (com.length > 1) graficos.push(graficoEvolucao(serie(com, (a) => a.medidas[c.chave]), null, { nome: c.nome, tituloGrafico: `Evolução ${de} ${c.nome.toLowerCase()} (cm)` }));
  }
  if (comMassas.length > 1) {
    // massas em kg: sem faixa ideal (dependem do objetivo), o importante é a tendência
    graficos.push(graficoEvolucao(serie(comMassas, (a) => a.massaMagra), null, { nome: 'Massa magra', tituloGrafico: 'Evolução da massa magra (kg)' }));
    graficos.push(graficoEvolucao(serie(comMassas, (a) => a.massaGorda), null, { nome: 'Massa gorda', tituloGrafico: 'Evolução da massa gorda (kg)' }));
  }
  if (avaliacoes.length > 1) {
    graficos.push(graficoEvolucao(serie(avaliacoes, (a) => a.imc),
      tabela && tabela.ideal, { nome: 'IMC', tituloGrafico: 'Evolução do IMC' }));
  }

  container.replaceChildren(
    h('div.kpis', {},
      h('div.kpi', {},
        h('span.kpi-rotulo', { texto: 'Peso atual' }),
        h('strong.kpi-grande', { texto: fmtKg(atual.peso) }),
        anterior ? h('span.kpi-sub', {}, variacao(atual.peso - anterior.peso), ' desde a anterior') : h('span.kpi-sub', { texto: dataBR(atual.data) })),
      h('div.kpi', { style: `border-top-color:${atual.classe?.cor || 'var(--st-neutro)'}` },
        h('span.kpi-rotulo', { texto: 'IMC atual' }),
        h('strong.kpi-grande', { texto: fmtNum(atual.imc, 1) }),
        selo(atual.classe, 'Usar curvas OMS por idade')),
      h('div.kpi', {},
        h('span.kpi-rotulo', { texto: 'Peso adequado p/ altura' }),
        h('strong', { texto: tabela ? `${fmtNum(pesoMin, 1)} – ${fmtNum(pesoMax, 1)} kg` : '—' }),
        h('span.kpi-sub', { texto: distancia || 'Menor de 18 anos' })),
      h('div.kpi', {},
        h('span.kpi-rotulo', { texto: 'Desde o início' }),
        avaliacoes.length > 1 ? variacao(atual.peso - primeira.peso) : h('strong', { texto: '—' }),
        h('span.kpi-sub', { texto: `${avaliacoes.length} avaliaç${avaliacoes.length > 1 ? 'ões' : 'ão'} · desde ${dataBR(primeira.data)}` }))),

    ativo('metas') ? cartaoMetas(metas, avaliacoes, () => formMetas(container, paciente)) : null,

    tabela ? reguaImc(atual.imc, tabela) : ativo('curvas_oms') ? await cartaoCurvas(paciente, avaliacoes) : null,

    h('div.duas-colunas', {},
      cartaoComposicao(comGordura[comGordura.length - 1], sexo, comGordura.length > 1 ? comGordura[comGordura.length - 2] : null),
      cartaoRiscos(comCintura[comCintura.length - 1], sexo)),

    ativo('bioimpedancia') ? cartaoBioimpedancia(avaliacoes) : null,

    comMassas.length ? h('section.cartao', {},
      h('h2', { texto: '📊 Peso, massa magra e massa gorda por avaliação' }),
      graficoComposicao(comMassas),
      h('p.sub.mini', { texto: `Cada barra é o peso total da avaliação, dividido em massa magra e massa gorda (${comMassas.some((a) => a.massasManuais) ? 'informadas na avaliação ou calculadas pelo % de gordura' : 'calculadas pelo % de gordura'}).` })) : null,

    cartaoMedidas(avaliacoes),

    graficos.length ? h('div.graficos-antropo', {}, graficos.map((g) => h('div.cartao', {}, g))) : null,

    ativo('fotos') ? secaoFotos(paciente) : null,

    h('div.cartao.tabela-wrap', {},
      h('table.tabela.tabela-antropo', {},
        h('thead', {}, h('tr', {},
          ['Data', 'Peso', 'IMC', 'Cintura', '% Gordura', 'Variação', ''].map((t) => h('th', { texto: t })))),
        h('tbody', {}, [...avaliacoes].reverse().map((a, i, lista) => {
          const prox = lista[i + 1]; // avaliação anterior no tempo
          return h('tr', { title: a.observacoes || '' },
            h('td', {}, h('b', { texto: dataBR(a.data) }), a.observacoes ? h('div.detalhe', { texto: a.observacoes }) : null),
            h('td', {}, fmtKg(a.peso), h('div.detalhe', { texto: `${fmtNum(a.altura / 100, 2)} m` })),
            h('td', {}, h('b', { texto: fmtNum(a.imc, 1) }), h('div', {}, selo(a.classe, ''))),
            h('td', { texto: a.medidas.c_cintura ? `${fmtNum(a.medidas.c_cintura, 1)} cm` : '—' }),
            h('td', {}, a.pctGordura != null ? h('b', { texto: `${fmtNum(a.pctGordura, 1)}%` }) : '—'),
            h('td', {}, prox ? variacao(a.peso - prox.peso) : h('span.sub', { texto: '—' })),
            h('td.acoes-linha', {},
              h('button.icone-btn', { title: 'Editar', onclick: () => formAvaliacao(container, paciente, a), texto: '✎' }),
              h('button.icone-btn.perigo', {
                title: 'Excluir', texto: '🗑',
                onclick: async () => {
                  if (!confirm(`Excluir a avaliação de ${dataBR(a.data)}?`)) return;
                  await api('DELETE', `/api/avaliacoes/${a.id}`);
                  aviso('Avaliação excluída.');
                  painelAntropometria(container, paciente);
                },
              })));
        })))),
    h('p.rodape-ficha', { texto: `Referências: IMC ${tabela ? tabela.ref : 'curvas OMS (menores de 18 anos)'} · % de gordura classificado por Lohman (1992), densidade convertida pela equação de Siri · cintura, RCQ e RCEst conforme OMS.` }),
  );
}

// ---------- Gráfico de composição (barras empilhadas) ----------

// avaliacoes: com peso e pctGordura. cores: { magra, gorda } (o PDF usa a cor da marca)
function graficoComposicao(avaliacoes, cores = { magra: 'var(--primaria)', gorda: '#e8743b' }) {
  const L = 720, A = 270, m = { e: 44, d: 16, t: 26, b: 52 };
  const dados = avaliacoes.map((a) => ({ data: a.data, peso: a.peso, mg: a.massaGorda ?? (a.peso * a.pctGordura) / 100, pct: a.pctGordura ?? (a.massaGorda / a.peso) * 100 }));
  const max = Math.max(...dados.map((d) => d.peso)) * 1.12;
  const y = (v) => m.t + (1 - v / max) * (A - m.t - m.b);
  const passo = (L - m.e - m.d) / dados.length;
  const larg = Math.min(70, passo * 0.56);

  let s = '';
  // linhas de grade
  const tick = max > 120 ? 40 : max > 60 ? 20 : 10;
  for (let v = 0; v <= max; v += tick) {
    s += `<line x1="${m.e}" x2="${L - m.d}" y1="${y(v)}" y2="${y(v)}" stroke="var(--borda)" ${v ? 'stroke-dasharray="3 4"' : ''}/>`;
    s += `<text x="${m.e - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="var(--suave)">${v}</text>`;
  }
  dados.forEach((d, i) => {
    const cx = m.e + passo * (i + 0.5), x = cx - larg / 2;
    const magra = d.peso - d.mg;
    const yTopo = y(d.peso), yMeio = y(magra), yBase = y(0);
    s += `<rect x="${x}" y="${yMeio}" width="${larg}" height="${yBase - yMeio}" fill="${cores.magra}" rx="3"/>`;
    s += `<rect x="${x}" y="${yTopo}" width="${larg}" height="${yMeio - yTopo}" fill="${cores.gorda}" rx="3"/>`;
    if (yBase - yMeio > 18) s += `<text x="${cx}" y="${(yMeio + yBase) / 2 + 4}" text-anchor="middle" font-size="11" font-weight="600" fill="#fff">${fmtNum(magra, 1)}</text>`;
    if (yMeio - yTopo > 16) s += `<text x="${cx}" y="${(yTopo + yMeio) / 2 + 4}" text-anchor="middle" font-size="11" font-weight="600" fill="#fff">${fmtNum(d.mg, 1)}</text>`;
    s += `<text x="${cx}" y="${yTopo - 7}" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">${fmtNum(d.peso, 1)} kg</text>`;
    s += `<text x="${cx}" y="${A - m.b + 17}" text-anchor="middle" font-size="11" fill="var(--suave)">${dataCurta(d.data)}</text>`;
    s += `<text x="${cx}" y="${A - m.b + 32}" text-anchor="middle" font-size="10.5" fill="var(--suave)">${fmtNum(d.pct, 1)}% gord.</text>`;
  });
  // legenda
  s += `<rect x="${m.e}" y="${A - 12}" width="11" height="11" rx="2" fill="${cores.magra}"/><text x="${m.e + 16}" y="${A - 3}" font-size="11" fill="currentColor">Massa magra (kg)</text>`;
  s += `<rect x="${m.e + 140}" y="${A - 12}" width="11" height="11" rx="2" fill="${cores.gorda}"/><text x="${m.e + 156}" y="${A - 3}" font-size="11" fill="currentColor">Massa gorda (kg)</text>`;

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${L} ${A}`);
  svg.setAttribute('class', 'grafico grafico-composicao');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Peso, massa magra e massa gorda por avaliação');
  svg.innerHTML = s;
  return svg;
}

// ---------- Metas ----------

// Progresso de inicial → meta (serve para perder ou ganhar)
function progressoMeta(inicial, atual, meta) {
  if (inicial == null || atual == null || meta == null) return null;
  if (inicial === meta) return atual === meta ? 1 : 0;
  return Math.min(Math.max((inicial - atual) / (inicial - meta), 0), 1);
}

function cartaoMetas(metas, avaliacoes, editar) {
  const itens = [
    { chave: 'peso', nome: 'Peso', un: 'kg', casas: 1, valor: (a) => a.peso },
    { chave: 'gordura', nome: '% de gordura', un: '%', casas: 1, valor: (a) => a.pctGordura },
    { chave: 'cintura', nome: 'Cintura', un: 'cm', casas: 1, valor: (a) => a.medidas.c_cintura ?? null },
  ].filter((i) => metas[i.chave] != null);

  if (!itens.length) {
    return h('div.cartao.metas-vazio', {},
      h('span', { texto: '🎯 Nenhuma meta definida para este paciente.' }),
      h('button.btn', { onclick: editar, texto: 'Definir metas' }));
  }

  const semanas = metas.prazo ? diasAte(metas.prazo) / 7 : null;
  const aneis = []; // anéis de progresso (099)
  const barras = itens.map((i) => {
    const comValor = avaliacoes.filter((a) => i.valor(a) != null);
    const inicial = comValor[0] && i.valor(comValor[0]);
    const atual = comValor.length ? i.valor(comValor[comValor.length - 1]) : null;
    const meta = metas[i.chave];
    const p = progressoMeta(inicial, atual, meta);
    const falta = atual != null ? meta - atual : null;
    const atingida = p === 1 || (falta != null && Math.abs(falta) < 0.05);
    const ritmo = !atingida && semanas > 0 && falta != null ? falta / semanas : null;
    aneis.push({ rotulo: i.nome, pct: p ?? 0, cor: CORES_ANEIS[i.chave] });
    return h(`div.meta-item${atingida ? '.atingida' : ''}`, { style: `--cor-meta:${CORES_ANEIS[i.chave]}` },
      h('div.meta-item-topo', {},
        h('b', {}, h('i.ponto-meta'), i.nome),
        h('span', { texto: atual != null ? `${fmtNum(atual, i.casas)} → ${fmtNum(meta, i.casas)} ${i.un}` : `meta ${fmtNum(meta, i.casas)} ${i.un}` })),
      h('div.trilho', {}, h('div.preenchido', { style: `width:${(p ?? 0) * 100}%` })),
      h('small', {
        texto: atual == null ? 'sem medida registrada ainda'
          : atingida ? '🎉 Meta atingida!'
          : `${fmtNum(Math.round((p ?? 0) * 100), 0)}% do caminho · faltam ${fmtNum(Math.abs(falta), i.casas)} ${i.un}`
            + (ritmo != null ? ` · ${fmtNum(Math.abs(ritmo), 2)} ${i.un}/semana até o prazo` : ''),
      }));
  });

  return h('div.cartao.cartao-metas', {},
    h('div.metas-topo', {},
      h('h2', { texto: '🎯 Metas' }),
      h('span.sub.mini', {
        texto: metas.prazo ? `Prazo: ${dataBR(metas.prazo)}${diasAte(metas.prazo) >= 0 ? ` (em ${diasAte(metas.prazo)} dias)` : ' (vencido)'}` : 'Sem prazo definido',
      }),
      h('button.btn.btn-mini', { onclick: editar, texto: 'Editar' })),
    h('div.metas-com-aneis', {}, aneisMetas(aneis, 120), h('div.metas-grade', {}, barras)),
    metas.obs ? h('p.sub.mini', { texto: metas.obs }) : null);
}

function diasAte(iso) {
  const [a, m, d] = iso.split('-').map(Number);
  const hoje = new Date();
  return Math.round((new Date(a, m - 1, d) - new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate())) / 86400000);
}

async function formMetas(container, paciente) {
  const doc = await api('GET', `/api/pacientes/${paciente.id}/doc/metas`);
  const m = doc.dados || {};
  const numero = (v, ph) => h('input', { inputmode: 'decimal', placeholder: ph, value: v != null ? String(v).replace('.', ',') : '' });
  const peso = numero(m.peso, 'kg');
  const gordura = numero(m.gordura, '%');
  const cintura = numero(m.cintura, 'cm');
  const prazo = h('input', { type: 'date', value: m.prazo || '' });
  const obs = h('textarea', { rows: 2, placeholder: 'Ex.: perder 1 a 2 kg por mês, priorizando manter massa magra' });
  obs.value = m.obs || '';
  const erro = h('p.erro', { hidden: true });

  const form = h('form', { novalidate: true },
    h('p.sub.mini', { texto: paciente.nome }),
    h('h2.titulo-detalhe', { texto: 'Metas do paciente' }),
    h('p.sub.mini', { texto: 'Preencha só o que for acompanhar. O progresso é medido da primeira avaliação até a meta.' }),
    h('div.campos', {},
      h('label', {}, 'Peso (kg)', peso),
      h('label', {}, '% de gordura', gordura),
      h('label', {}, 'Cintura (cm)', cintura),
      h('label', {}, 'Prazo', prazo),
      h('label.largo', {}, 'Observações', obs)),
    erro,
    h('div.acoes.fim', {},
      h('button.btn', { type: 'button', 'data-fechar': true, texto: 'Cancelar' }),
      h('button.btn.primario', { type: 'submit', texto: 'Salvar metas' })));

  const fechar = abrirGaveta(form);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const lido = (el) => { const n = lerNumero(el.value); return n == null ? null : n; };
    const dados = { peso: lido(peso), gordura: lido(gordura), cintura: lido(cintura), prazo: prazo.value || null, obs: obs.value.trim() || null };
    if ([dados.peso, dados.gordura, dados.cintura].some((n) => Number.isNaN(n) || (n != null && n <= 0))) {
      erro.textContent = 'Confira os números digitados.';
      erro.hidden = false;
      return;
    }
    for (const k of Object.keys(dados)) if (dados[k] == null) delete dados[k];
    try {
      await api('PUT', `/api/pacientes/${paciente.id}/doc/metas`, { dados, versao: doc.versao ?? null });
    } catch (e) {
      erro.textContent = e.message;
      erro.hidden = false;
      return;
    }
    fechar();
    aviso('Metas salvas.');
    painelAntropometria(container, paciente);
  });
  peso.focus();
}

function reguaImc(imc, tabela) {
  const [lo, hi] = tabela.escala;
  const pos = (v) => `${((Math.min(Math.max(v, lo), hi) - lo) / (hi - lo)) * 100}%`;
  let inicio = lo;
  const segmentos = tabela.faixas.map((f) => {
    const fim = Math.min(f.ate, hi);
    const el = h('div.segmento', { style: `left:${pos(inicio)};width:calc(${pos(fim)} - ${pos(inicio)});background:${f.cor}`, title: f.rotulo },
      h('span', { texto: f.rotulo }));
    inicio = fim;
    return el;
  });
  const marcos = tabela.faixas.slice(0, -1).map((f) =>
    h('span.marco', { style: `left:${pos(f.ate)}`, texto: fmtNum(Math.round(f.ate * 10) / 10, 1) }));

  return h('div.cartao.regua-wrap', {},
    h('h2', { texto: 'Classificação do IMC' }),
    h('div.regua', {},
      segmentos,
      h('div.ponteiro', { style: `left:${pos(imc)}` }, h('b', { texto: fmtNum(imc, 1) }))),
    h('div.marcos', {}, marcos));
}

function cartaoComposicao(a, sexo, anterior) {
  const titulo = h('h2', { texto: '🧈 Composição corporal' });
  if (!a) {
    return h('div.cartao', {}, titulo,
      h('p.sub', { texto: 'Registre as dobras cutâneas de um protocolo para calcular o % de gordura, a massa gorda e a massa magra.' }));
  }
  const classe = classificarGordura(a.pctGordura, sexo);
  const mg = a.massaGorda ?? (a.peso * a.pctGordura) / 100;
  const mm = a.massaMagra ?? a.peso - mg;
  const pctBarra = Math.min(Math.max(a.pctGordura, 0), 100);
  return h('div.cartao', {}, titulo,
    h('div.composicao-topo', {},
      h('div', {},
        h('strong.kpi-grande', { texto: `${fmtNum(a.pctGordura, 1)}%` }),
        h('span.kpi-sub', { texto: ' de gordura' })),
      h('div.composicao-lado', {},
        classe ? selo(classe) : h('span.sub', { texto: 'Classificação requer sexo M/F' }),
        anterior ? h('span.kpi-sub', {}, variacao(a.pctGordura - anterior.pctGordura, 'p.p.'), ' desde a anterior') : null)),
    h('div.barra-composicao', {},
      h('div.parte-gorda', { style: `width:${pctBarra}%` }, h('span', { texto: `Gorda ${fmtKg(mg)}` })),
      h('div.parte-magra', { style: `width:${100 - pctBarra}%` }, h('span', { texto: `Magra ${fmtKg(mm)}` }))),
    h('p.sub.mini', {
      texto: [
        a.gordura?.fonte === 'bia' ? 'Bioimpedância'
          : a.gordura?.fonte === 'massas' ? '% calculado pelas massas informadas'
            : `${PROTOCOLOS_GORDURA[a.protocolo]?.nome || 'Dobras'} · Σ dobras ${fmtNum(a.gordura.soma, 1)} mm`,
        a.massasManuais && a.gordura?.fonte !== 'massas' ? 'massas informadas manualmente' : null,
        dataBR(a.data),
      ].filter(Boolean).join(' · '),
    }));
}

// Cartão da bioimpedância: última medição, com a variação em relação à anterior
function cartaoBioimpedancia(avaliacoes) {
  const com = avaliacoes.filter((a) => BIOIMPEDANCIA.some((b) => a.medidas[b.chave] != null));
  if (!com.length) return null;
  const ult = com[com.length - 1], ant = com[com.length - 2];
  return h('section.cartao.cartao-bia', {},
    h('div.topo-bloco', {}, h('h2', {}, icone('balanca', 18, 'ic-texto'), 'Bioimpedância'), h('span.sub.mini', { texto: `${dataBR(ult.data)}${ant ? ` · comparado com ${dataBR(ant.data)}` : ''}` })),
    h('div.grade-bia', {}, BIOIMPEDANCIA.filter((b) => ult.medidas[b.chave] != null).map((b) => {
      const v = ult.medidas[b.chave];
      const d = ant?.medidas[b.chave] != null ? v - ant.medidas[b.chave] : null;
      const bom = d == null || Math.abs(d) < 0.05 ? null : (d > 0) === BIA_SOBE_BOM.includes(b.id);
      return h('div.item-bia', {},
        h('span.kpi-rotulo', { texto: b.nome }),
        h('strong', { texto: `${fmtNum(v, b.un === 'kcal' || b.un === 'anos' || b.un === 'nível' ? 0 : 1)} ${b.un}` }),
        d != null && Math.abs(d) >= 0.05 ? h(`span.variacao.${bom ? 'desceu' : 'subiu'}`, { texto: `${d > 0 ? '▲ +' : '▼ −'}${fmtNum(Math.abs(d), 1)}` }) : null);
    })),
    h('p.sub.mini', { texto: 'Valores informados pelo aparelho. Compare sempre no mesmo aparelho e nas mesmas condições (jejum, hidratação, horário).' }));
}

function cartaoRiscos(a, sexo) {
  const titulo = h('h2', { texto: '❤️ Risco cardiometabólico' });
  if (!a) {
    return h('div.cartao', {}, titulo,
      h('p.sub', { texto: 'Registre a circunferência da cintura (e do quadril) para avaliar o risco cardiometabólico.' }));
  }
  return h('div.cartao', {}, titulo,
    h('div.lista-riscos', {}, riscosCircunferencia(a.medidas, a.altura, sexo).map((r) =>
      h('div.risco', {},
        h('div', {}, h('b', { texto: r.nome }), h('div.detalhe', { texto: r.ref })),
        h('div.risco-valor', {}, h('strong', { texto: r.valor }), selo(r))))),
    h('p.sub.mini', { texto: `Medidas de ${dataBR(a.data)}` }));
}

// Tabela com as medidas das últimas 3 avaliações que tenham medidas
function cartaoMedidas(avaliacoes) {
  const com = avaliacoes.filter((a) => Object.keys(a.medidas).length).slice(-3);
  if (!com.length) return null;

  const tabelaDe = (titulo, lista, un) => {
    const usadas = lista.filter((m) => com.some((a) => a.medidas[m.chave] != null));
    if (!usadas.length) return null;
    const linhas = usadas.map((m) => {
      const vals = com.map((a) => a.medidas[m.chave]);
      const preenchidos = vals.filter((v) => v != null);
      const dif = preenchidos.length > 1 ? preenchidos[preenchidos.length - 1] - preenchidos[preenchidos.length - 2] : null;
      return h('tr', {},
        h('td.marcador', { texto: m.nome }),
        vals.map((v) => h('td.valor', { texto: v != null ? fmtNum(v, 1) : '·' })),
        h('td.valor', {}, dif != null ? variacao(dif, un) : ''));
    });
    if (lista === DOBRAS) {
      const somas = com.map((a) => DOBRAS.reduce((s, d) => s + (a.medidas[d.chave] || 0), 0));
      linhas.push(h('tr.linha-soma', {}, h('td', { texto: 'Σ dobras registradas' }),
        somas.map((s) => h('td.valor', { texto: s ? fmtNum(s, 1) : '·' })), h('td')));
    }
    return h('div.cartao.grupo-exame', {},
      h('header', {}, h('h3', { texto: `${titulo} (${un})` })),
      h('div.tabela-wrap', {}, h('table.tabela-exame', {},
        h('thead', {}, h('tr', {}, h('th', { texto: 'Medida' }), com.map((a) => h('th.valor', { texto: dataCurta(a.data) })), h('th.valor', { texto: 'Variação' }))),
        h('tbody', {}, linhas))));
  };

  const cartoes = [tabelaDe('📐 Circunferências', CIRCUNFERENCIAS, 'cm'), tabelaDe('🤏 Dobras cutâneas', DOBRAS, 'mm')].filter(Boolean);
  return cartoes.length ? h('div.duas-colunas', {}, cartoes) : null;
}

// ---------- Formulário (gaveta) ----------

function formAvaliacao(container, paciente, avaliacao) {
  const sexo = paciente.sexo;
  const hoje = new Date();
  const hojeIso = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
  const virgula = (n) => (n == null ? '' : String(n).replace('.', ','));

  const campoData = h('input', { type: 'date', required: true, value: avaliacao?.data || hojeIso });
  const campoPeso = h('input', { inputmode: 'decimal', placeholder: 'Ex.: 68,4', autocomplete: 'off' });
  const campoAltura = h('input', { inputmode: 'decimal', placeholder: 'Ex.: 165', autocomplete: 'off' });
  const campoObs = h('textarea', { rows: 2, placeholder: 'Ex.: pesagem em jejum, roupa leve…' });
  campoPeso.value = avaliacao ? virgula(avaliacao.peso) : '';
  campoAltura.value = avaliacao ? virgula(avaliacao.altura) : (container.dataset.ultimaAltura || '');
  campoObs.value = avaliacao?.observacoes || '';

  const campoProtocolo = h('select', {},
    h('option', { value: '', texto: 'Não calcular % de gordura' }),
    Object.entries(PROTOCOLOS_GORDURA).map(([id, p]) => h('option', { value: id, texto: p.nome })));
  campoProtocolo.value = avaliacao ? (avaliacao.protocolo || '') : (container.dataset.ultimoProtocolo || 'jp3');

  const camposMedida = {};
  const grade = (lista, un) => h('div.grade-medidas', {}, lista.map((m) => {
    const input = h('input', { inputmode: 'decimal', autocomplete: 'off', placeholder: m.un || un });
    input.value = virgula(avaliacao?.medidas[m.chave]);
    input.addEventListener('input', atualizar);
    camposMedida[m.chave] = input;
    return h('label', { 'data-dobra': m.chave.startsWith('d_') ? m.id : null }, m.nome, input);
  }));

  const previa = h('div.previa-imc');
  const erro = h('p.erro', { hidden: true });

  const lerAltura = () => {
    const n = lerNumero(campoAltura.value);
    return n != null && !Number.isNaN(n) && n < 3 ? n * 100 : n; // aceita metros
  };
  const lerMedidas = () => {
    const r = {};
    for (const [k, input] of Object.entries(camposMedida)) {
      const n = lerNumero(input.value);
      if (n != null && !Number.isNaN(n) && n > 0) r[k] = n;
    }
    return r;
  };

  const blocoDobras = h('div', {});
  const avisoProtocolo = h('p.sub.mini.aviso-protocolo');

  // ----- massa magra e massa gorda: automático (peso × % de gordura) ou manual (kg informados) -----
  let modoMassas = avaliacao && (avaliacao.medidas.m_magra != null || avaliacao.medidas.m_gorda != null) ? 'manual' : 'auto';
  let pctAtual = null; // % de gordura que o formulário calcula agora (dobras ou bioimpedância)
  const campoMagra = h('input', { inputmode: 'decimal', autocomplete: 'off', placeholder: 'kg', 'aria-label': 'Massa magra (kg)' });
  const campoGorda = h('input', { inputmode: 'decimal', autocomplete: 'off', placeholder: 'kg', 'aria-label': 'Massa gorda (kg)' });
  campoMagra.value = virgula(avaliacao?.medidas.m_magra);
  campoGorda.value = virgula(avaliacao?.medidas.m_gorda);
  const lerMassa = (inp) => { const n = lerNumero(inp.value); return n != null && !Number.isNaN(n) && n > 0 ? n : null; };
  const massasManuais = () => {
    const r = {};
    if (lerMassa(campoMagra) != null) r.m_magra = lerMassa(campoMagra);
    if (lerMassa(campoGorda) != null) r.m_gorda = lerMassa(campoGorda);
    return r;
  };
  const seletorMassas = h('div.segmentado.modo-massas', { role: 'radiogroup', 'aria-label': 'Como obter a massa magra e a massa gorda' });
  const textoAuto = h('p.sub.mini');
  const avisoSoma = h('p.aviso-config', { hidden: true });
  const blocoManual = h('div', {},
    h('div.campos', {}, h('label', {}, 'Massa magra (kg)', campoMagra), h('label', {}, 'Massa gorda (kg)', campoGorda)),
    avisoSoma,
    h('p.sub.mini', { texto: 'Preencha uma ou as duas. Com só uma, a outra é o peso menos ela.' }));
  function desenharMassas() {
    seletorMassas.replaceChildren(...[['auto', 'Automático'], ['manual', 'Manual']].map(([k, t]) => h('button', {
      type: 'button', role: 'radio', 'aria-checked': String(modoMassas === k), texto: t,
      onclick: () => { modoMassas = k; desenharMassas(); if (k === 'manual') campoMagra.focus(); },
    })));
    const peso = lerNumero(campoPeso.value);
    textoAuto.hidden = modoMassas !== 'auto';
    blocoManual.hidden = modoMassas !== 'manual';
    if (modoMassas === 'auto') {
      const m = calcMassas(peso, {}, pctAtual);
      textoAuto.textContent = m
        ? `Pelo % de gordura (${fmtNum(pctAtual, 1)}%): massa magra ${fmtKg(m.magra)} · massa gorda ${fmtKg(m.gorda)}.`
        : 'Calculadas pelo peso e pelo % de gordura (dobras do protocolo ou bioimpedância). Sem esses dados, escolha "Manual".';
      return;
    }
    const mm = lerMassa(campoMagra), mg = lerMassa(campoGorda);
    campoGorda.placeholder = mm != null && peso > mm ? `${fmtNum(peso - mm, 1)} pelo peso` : 'kg';
    campoMagra.placeholder = mg != null && peso > mg ? `${fmtNum(peso - mg, 1)} pelo peso` : 'kg';
    const soma = (mm ?? 0) + (mg ?? 0);
    const problema = peso > 0 && ((mm != null && mg != null && Math.abs(soma - peso) > 1) || mm > peso || mg > peso);
    avisoSoma.hidden = !problema;
    if (problema) avisoSoma.textContent = mm != null && mg != null
      ? `A soma das massas (${fmtKg(soma)}) não bate com o peso (${fmtKg(peso)}). Confira os valores.`
      : `A massa informada é maior que o peso (${fmtKg(peso)}).`;
  }
  [campoMagra, campoGorda].forEach((c) => c.addEventListener('input', desenharMassas));

  function atualizar() {
    const peso = lerNumero(campoPeso.value);
    const altura = lerAltura();
    const idade = idadeEm(paciente.data_nascimento, campoData.value || hojeIso);
    const medidas = lerMedidas();
    const imc = peso > 0 && altura > 0 ? calcImc(peso, altura) : null;

    // destaca as dobras exigidas pelo protocolo
    const p = PROTOCOLOS_GORDURA[campoProtocolo.value];
    const exigidas = p && (p.semSexo || sexo === 'M' || sexo === 'F') ? p.dobras(sexo) : [];
    for (const l of blocoDobras.querySelectorAll('[data-dobra]')) l.classList.toggle('exigida', exigidas.includes(l.dataset.dobra));
    avisoProtocolo.textContent = p
      ? (exigidas.length ? `Dobras usadas: ${exigidas.map((d) => DOBRAS.find((x) => x.id === d).nome).join(', ')} (destacadas).` : 'Defina o sexo do paciente no cadastro para usar este protocolo.')
      : '';

    const itens = [];
    if (imc != null) {
      itens.push(h('div.previa-item', {}, h('span.kpi-rotulo', { texto: 'IMC' }), h('strong', { texto: fmtNum(imc, 1) }), selo(classificarImc(imc, idade), 'Curvas OMS (< 18 anos)')));
    }
    const g = calcGordura(medidas, campoProtocolo.value, sexo, idade);
    pctAtual = g?.pct ?? null;
    desenharMassas();
    if (g?.pct != null) {
      itens.push(h('div.previa-item', {}, h('span.kpi-rotulo', { texto: '% Gordura' }), h('strong', { texto: `${fmtNum(g.pct, 1)}%` }), selo(classificarGordura(g.pct, sexo), '')));
    } else if (g?.faltando) {
      itens.push(h('div.previa-item', {}, h('span.kpi-rotulo', { texto: '% Gordura' }),
        h('span.sub.mini', { texto: `Faltam: ${g.faltando.map((d) => DOBRAS.find((x) => x.id === d).nome).join(', ')}` })));
    } else if (g?.erro) {
      itens.push(h('div.previa-item', {}, h('span.kpi-rotulo', { texto: '% Gordura' }), h('span.sub.mini', { texto: g.erro })));
    }
    for (const r of riscosCircunferencia(medidas, altura, sexo)) {
      const curto = r.nome.match(/\((.+)\)/)?.[1] || 'Cintura';
      itens.push(h('div.previa-item', {}, h('span.kpi-rotulo', { texto: curto }), h('strong', { texto: r.valor }), selo(r)));
    }
    previa.replaceChildren(...(itens.length ? itens : [h('span.sub', { texto: 'Informe peso e altura para calcular o IMC.' })]));
  }

  blocoDobras.append(h('label.campo-protocolo', {}, 'Protocolo para % de gordura', campoProtocolo), avisoProtocolo, grade(DOBRAS, 'mm'));
  [campoPeso, campoAltura, campoData].forEach((c) => c.addEventListener('input', atualizar));
  campoProtocolo.addEventListener('change', atualizar);

  const form = h('form.form-avaliacao', { novalidate: true },
    h('p.sub.mini', { texto: paciente.nome }),
    h('h2.titulo-detalhe', { texto: avaliacao ? `Editar avaliação de ${dataBR(avaliacao.data)}` : 'Nova avaliação antropométrica' }),
    h('div.campos', {},
      h('label.largo', {}, 'Data da avaliação *', campoData),
      h('label', {}, 'Peso (kg) *', campoPeso),
      h('label', {}, 'Altura (cm) *', campoAltura)),
    previa,
    h('details.secao-medidas', { open: !avaliacao || Object.keys(avaliacao.medidas).some((k) => k.startsWith('c_')) },
      h('summary', { texto: '📐 Circunferências (cm)' }),
      grade(CIRCUNFERENCIAS, 'cm')),
    h('details.secao-medidas', { open: !avaliacao || !!avaliacao.protocolo || Object.keys(avaliacao.medidas).some((k) => k.startsWith('d_')) },
      h('summary', { texto: '🤏 Dobras cutâneas (mm)' }),
      blocoDobras),
    h('details.secao-medidas', { open: modoMassas === 'manual' },
      h('summary', { texto: '⚖️ Massa magra e massa gorda (kg)' }),
      h('div.corpo-massas', {}, seletorMassas, textoAuto, blocoManual)),
    !ativo('bioimpedancia') ? null : h('details.secao-medidas', { open: !!avaliacao && Object.keys(avaliacao.medidas).some((k) => k.startsWith('b_')) },
      h('summary', {}, icone('balanca', 18, 'ic-texto'), 'Bioimpedância (opcional)'),
      h('p.sub.mini', { texto: 'Copie os valores do relatório da balança/aparelho. Sem dobras, o % de gordura da bioimpedância é usado na composição corporal e nas metas.' }),
      grade(BIOIMPEDANCIA, '')),
    h('label.campo-obs', {}, 'Observações', campoObs),
    erro,
    h('div.acoes.fim', {},
      h('button.btn', { type: 'button', 'data-fechar': true, texto: 'Cancelar' }),
      h('button.btn.primario', { type: 'submit', texto: 'Salvar avaliação' })));

  const fechar = abrirGaveta(form);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    erro.hidden = true;
    const corpo = {
      data: campoData.value, peso: lerNumero(campoPeso.value), altura: lerAltura(), observacoes: campoObs.value,
      // no modo manual vão as massas digitadas; no automático, nada (a tela calcula pelo % de gordura)
      medidas: { ...lerMedidas(), ...(modoMassas === 'manual' ? massasManuais() : {}) }, protocolo: campoProtocolo.value || null,
    };
    const pesoInf = corpo.peso;
    if (modoMassas === 'manual' && Object.values(massasManuais()).some((v) => pesoInf > 0 && v > pesoInf)) {
      erro.textContent = 'A massa magra ou a massa gorda está maior que o peso.';
      erro.hidden = false;
      return;
    }
    try {
      if (avaliacao) await api('PUT', `/api/avaliacoes/${avaliacao.id}`, corpo);
      else await api('POST', `/api/pacientes/${paciente.id}/avaliacoes`, corpo);
      fechar();
      aviso('Avaliação salva.');
      if (rotaAtual() === `#/paciente/${paciente.id}/antropometria`) painelAntropometria(container, paciente);
      else irPara(`#/paciente/${paciente.id}/antropometria`);
    } catch (err) {
      erro.textContent = err.message;
      erro.hidden = false;
    }
  });

  atualizar();
  (avaliacao ? campoPeso : campoAltura.value ? campoPeso : campoAltura).focus();
}
