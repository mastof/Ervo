// Curvas de crescimento da OMS (0–19 anos): IMC/idade e estatura/idade, escore-z, percentil e classificação.
// Dados: tabelas LMS oficiais (OMS 2006 para 0–5 anos; OMS 2007 para 5–19 anos) em oms-crescimento.json.

let OMS = null;
async function carregarOms() {
  if (!OMS) OMS = await fetch('/oms-crescimento.json').then((r) => r.json());
  return OMS;
}

const sexoOms = (s) => (s === 'M' ? 1 : s === 'F' ? 2 : null);

function idadeEmMeses(nascimento, dataRef) {
  if (!nascimento) return null;
  const dias = (deIso(dataRef) - deIso(nascimento)) / 86400000;
  return dias / 30.4375;
}

// LMS interpolado linearmente entre meses
function lmsEm(indicador, sexo, meses) {
  const t = OMS?.[indicador]?.[sexo];
  if (!t || meses == null || meses < 0 || meses > 228) return null;
  const i = Math.min(Math.floor(meses), 227), f = meses - i;
  const [, L1, M1, S1] = t[i], [, L2, M2, S2] = t[i + 1];
  return { L: L1 + (L2 - L1) * f, M: M1 + (M2 - M1) * f, S: S1 + (S2 - S1) * f };
}

const valorNoZ = ({ L, M, S }, z) => (L === 0 ? M * Math.exp(S * z) : M * (1 + L * S * z) ** (1 / L));

// escore-z pelo método LMS; para IMC, além de ±3 usa o ajuste da OMS (distância em unidades de DP entre 2 e 3)
function escoreZ(indicador, sexo, meses, valor) {
  const lms = lmsEm(indicador, sexo, meses);
  if (!lms || !(valor > 0)) return null;
  const { L, M, S } = lms;
  let z = L === 0 ? Math.log(valor / M) / S : ((valor / M) ** L - 1) / (L * S);
  if (indicador === 'imc' && Math.abs(z) > 3) {
    const sd3 = valorNoZ(lms, 3 * Math.sign(z)), sd2 = valorNoZ(lms, 2 * Math.sign(z));
    z = Math.sign(z) * 3 + (valor - sd3) / Math.abs(sd3 - sd2);
  }
  return z;
}

// percentil a partir do z (aproximação da normal acumulada)
function percentil(z) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp(-z * z / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return (z > 0 ? 1 - p : p) * 100;
}

const COR_CURVA = { magreza: '#e0a526', eutrofia: '#2f8f5b', risco: '#f0b429', sobrepeso: '#e8743b', obesidade: '#d9482b', grave: '#a8281c' };

// Classificação (OMS / SISVAN)
function classificarZ(indicador, z, meses) {
  if (z == null) return null;
  if (indicador === 'estatura') {
    if (z < -3) return { rotulo: 'Muito baixa estatura', cor: '#d9482b' };
    if (z < -2) return { rotulo: 'Baixa estatura', cor: '#e0a526' };
    return { rotulo: 'Estatura adequada', cor: COR_CURVA.eutrofia };
  }
  if (z < -3) return { rotulo: 'Magreza acentuada', cor: '#d9482b' };
  if (z < -2) return { rotulo: 'Magreza', cor: COR_CURVA.magreza };
  if (z <= 1) return { rotulo: 'Eutrofia', cor: COR_CURVA.eutrofia };
  if (meses < 60) {
    if (z <= 2) return { rotulo: 'Risco de sobrepeso', cor: COR_CURVA.risco };
    if (z <= 3) return { rotulo: 'Sobrepeso', cor: COR_CURVA.sobrepeso };
    return { rotulo: 'Obesidade', cor: COR_CURVA.obesidade };
  }
  if (z <= 2) return { rotulo: 'Sobrepeso', cor: COR_CURVA.risco };
  if (z <= 3) return { rotulo: 'Obesidade', cor: COR_CURVA.obesidade };
  return { rotulo: 'Obesidade grave', cor: COR_CURVA.grave };
}

// Gráfico: curvas de z = −3 a +3 na faixa de idade do paciente, com os pontos das avaliações
function graficoCurva(indicador, sexo, pontos, titulo, unidade) {
  const L = 520, A = 260, m = { e: 44, d: 44, t: 14, b: 32 };
  const idades = pontos.map((p) => p.meses);
  let ini = Math.max(0, Math.floor(Math.min(...idades) - 18)), fim = Math.min(228, Math.ceil(Math.max(...idades) + 18));
  if (fim - ini < 36) { const meio = (ini + fim) / 2; ini = Math.max(0, Math.round(meio - 18)); fim = Math.min(228, ini + 36); }
  const zs = [-3, -2, -1, 0, 1, 2, 3];
  const amostras = [];
  for (let mes = ini; mes <= fim; mes += Math.max(1, Math.round((fim - ini) / 60))) amostras.push(mes);
  if (amostras[amostras.length - 1] !== fim) amostras.push(fim);
  const curvas = Object.fromEntries(zs.map((z) => [z, amostras.map((mes) => [mes, valorNoZ(lmsEm(indicador, sexo, mes), z)])]));
  const todos = [...Object.values(curvas).flat().map(([, v]) => v), ...pontos.map((p) => p.valor)];
  const lo = Math.min(...todos) * 0.97, hi = Math.max(...todos) * 1.03;
  const x = (mes) => m.e + ((mes - ini) / (fim - ini)) * (L - m.e - m.d);
  const y = (v) => m.t + (1 - (v - lo) / (hi - lo)) * (A - m.t - m.b);
  const caminho = (z) => curvas[z].map(([mes, v], i) => `${i ? 'L' : 'M'}${x(mes).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const faixa = (z1, z2) => `${caminho(z2)}L${curvas[z1].slice().reverse().map(([mes, v]) => `${x(mes).toFixed(1)},${y(v).toFixed(1)}`).join('L')}Z`;

  let s = '';
  // faixas: eutrofia/adequada em verde, extremos em âmbar/vermelho
  s += `<path d="${faixa(-2, indicador === 'estatura' ? 3 : 1)}" fill="#2f8f5b" opacity=".13"/>`;
  if (indicador === 'imc') s += `<path d="${faixa(1, 2)}" fill="#f0b429" opacity=".14"/><path d="${faixa(2, 3)}" fill="#e8743b" opacity=".12"/>`;
  s += `<path d="${faixa(-3, -2)}" fill="#e0a526" opacity=".14"/>`;
  for (const z of zs) {
    s += `<path d="${caminho(z)}" fill="none" stroke="${z === 0 ? 'var(--st-ideal)' : 'var(--suave)'}" stroke-width="${z === 0 ? 2 : 1}" opacity="${z === 0 ? 0.9 : 0.45}" ${Math.abs(z) === 1 ? 'stroke-dasharray="4 4"' : ''}/>`;
    const [mesF, vF] = curvas[z][curvas[z].length - 1];
    s += `<text x="${x(mesF) + 4}" y="${y(vF) + 4}" font-size="10" fill="var(--suave)">${z > 0 ? '+' : ''}${z}</text>`;
  }
  // eixo x em anos
  for (let mes = Math.ceil(ini / 12) * 12; mes <= fim; mes += 12) {
    s += `<line x1="${x(mes)}" x2="${x(mes)}" y1="${m.t}" y2="${A - m.b}" stroke="var(--borda-suave)"/>`;
    s += `<text x="${x(mes)}" y="${A - m.b + 16}" text-anchor="middle" font-size="11" fill="var(--suave)">${mes / 12} ${mes === 12 ? 'ano' : 'anos'}</text>`;
  }
  // eixo y
  for (let i = 0; i <= 4; i++) {
    const v = lo + ((hi - lo) * i) / 4;
    s += `<text x="${m.e - 6}" y="${y(v) + 4}" text-anchor="end" font-size="10" fill="var(--suave)">${fmtNum(v, unidade === 'cm' ? 0 : 1)}</text>`;
  }
  // pontos do paciente
  if (pontos.length > 1) s += `<polyline fill="none" stroke="var(--texto)" stroke-width="1.6" opacity=".6" points="${pontos.map((p) => `${x(p.meses)},${y(p.valor)}`).join(' ')}"/>`;
  for (const p of pontos) s += `<circle cx="${x(p.meses)}" cy="${y(p.valor)}" r="5" fill="${p.classe?.cor || 'var(--texto)'}" stroke="var(--cartao)" stroke-width="2"><title>${dataBR(p.data)}: ${fmtNum(p.valor, 1)} ${unidade} · z ${fmtNum(p.z, 2)}</title></circle>`;

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${L} ${A}`);
  svg.setAttribute('class', 'grafico grafico-curva');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `${titulo}: ${pontos.map((p) => `${dataBR(p.data)} z ${fmtNum(p.z, 1)}`).join('; ')}`);
  svg.innerHTML = s;
  return h('div.grafico-wrap', {}, h('h4', { texto: titulo }), svg);
}

// Cartão para pacientes de 0 a 19 anos
async function cartaoCurvas(paciente, avaliacoes) {
  const sexo = sexoOms(paciente.sexo);
  if (!sexo || !paciente.data_nascimento) {
    return h('p.nota-grupo', { texto: 'Paciente menor de 19 anos: para as curvas de crescimento da OMS, informe o sexo (masculino/feminino) e a data de nascimento no cadastro.' });
  }
  await carregarOms();
  const linhas = avaliacoes.map((a) => {
    const meses = idadeEmMeses(paciente.data_nascimento, a.data);
    if (meses == null || meses > 228) return null;
    const imc = calcImc(a.peso, a.altura);
    const zImc = escoreZ('imc', sexo, meses, imc), zEst = escoreZ('estatura', sexo, meses, a.altura);
    return { a, meses, imc, zImc, zEst, cImc: classificarZ('imc', zImc, meses), cEst: classificarZ('estatura', zEst, meses) };
  }).filter(Boolean);
  if (!linhas.length) return null;
  const ult = linhas[linhas.length - 1];
  const anos = Math.floor(ult.meses / 12), mesesResto = Math.floor(ult.meses % 12);

  const kpi = (rotulo, valor, z, classe, un) => h('div.kpi-curva', {},
    h('span.kpi-rotulo', { texto: rotulo }),
    h('strong', { texto: `${fmtNum(valor, 1)} ${un}` }),
    h('span.z-curva', { texto: `escore-z ${z >= 0 ? '+' : ''}${fmtNum(z, 2)} · percentil ${fmtNum(percentil(z), percentil(z) < 3 || percentil(z) > 97 ? 1 : 0)}` }),
    classe ? h('span.selo-classe', { style: `background:${classe.cor};color:${textoSobre(classe.cor)}`, texto: classe.rotulo }) : null);

  return h('section.cartao.cartao-curvas', {},
    h('div.topo-bloco', {},
      h('h2', {}, icone('crescimento', 18, 'ic-texto'), 'Curvas de crescimento (OMS)'),
      h('span.sub.mini', { texto: `${anos} ano${anos === 1 ? '' : 's'} e ${mesesResto} ${mesesResto === 1 ? 'mês' : 'meses'} em ${dataBR(ult.a.data)}` })),
    h('div.kpis-curvas', {},
      kpi('IMC para idade', ult.imc, ult.zImc, ult.cImc, 'kg/m²'),
      kpi('Estatura para idade', ult.a.altura, ult.zEst, ult.cEst, 'cm')),
    h('div.graficos-antropo', {},
      h('div', {}, graficoCurva('imc', sexo, linhas.map((l) => ({ meses: l.meses, valor: l.imc, z: l.zImc, classe: l.cImc, data: l.a.data })), 'IMC para idade (kg/m²)', 'kg/m²')),
      h('div', {}, graficoCurva('estatura', sexo, linhas.map((l) => ({ meses: l.meses, valor: l.a.altura, z: l.zEst, classe: l.cEst, data: l.a.data })), 'Estatura para idade (cm)', 'cm'))),
    h('p.sub.mini', { texto: `Linhas: escores-z de −3 a +3 (mediana em verde). ${ult.meses < 60 ? 'OMS 2006 (0–5 anos)' : 'OMS 2007 (5–19 anos)'}; classificação conforme OMS/SISVAN. Para menores de 2 anos, a medida é o comprimento (deitado).` }));
}
