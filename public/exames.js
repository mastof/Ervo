// Exames laboratoriais: painel visual, detalhe com gráfico e formulário de lançamento.

const ROTULO_STATUS = { ideal: 'No ideal', baixo: 'Abaixo do ideal', alto: 'Acima do ideal' };
const SETA_STATUS = { ideal: '✓', baixo: '↓', alto: '↑' };
const preferenciasExames = new Map(); // por paciente: { selecionados:Set, ocultarVazios }

// Cria elementos: h('div.classe', { atributo }, filhos...)
function h(tag, attrs, ...filhos) {
  const [nome, ...classes] = tag.split('.');
  const el = document.createElement(nome);
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'texto') el.textContent = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const f of filhos.flat()) if (f != null && f !== false) el.append(f);
  return el;
}

function dataCurta(iso) {
  const [a, m, d] = iso.split('-');
  return `${d}/${m}/${a.slice(2)}`;
}

function valorComUnidade(v, item) {
  return `${fmtNum(v)}${item.un ? ' ' + item.un : ''}`;
}

function pilula(valor, item, sexo, tendencia) {
  const st = statusDe(valor, faixaDe(item, sexo));
  return h(`span.pilula.${st || 'neutro'}`, { title: st ? ROTULO_STATUS[st] : '' },
    fmtNum(valor),
    tendencia ? h('span.tendencia', { texto: tendencia }) : null);
}

function textoIdeal(item, sexo) {
  const f = faixaDe(item, sexo);
  if (f) return f.texto;
  if (item.ideal && typeof item.ideal === 'object') {
    return Object.entries(item.ideal).filter(([k]) => k !== 'padrao')
      .map(([k, v]) => `${k}: ${parseFaixa(v).texto}`).join(' · ');
  }
  return '—';
}

// Valor mais recente de cada marcador (exames em ordem cronológica)
function valoresMaisRecentes(exames) {
  const r = {};
  for (const ex of exames) {
    for (const [k, v] of Object.entries(ex.v)) if (v != null) r[k] = { valor: v, exame: ex };
  }
  return r;
}

// ---------- Painel na ficha ----------

async function painelExames(container, paciente) {
  const exames = (await api('GET', `/api/pacientes/${paciente.id}/exames`))
    .map((ex) => ({ ...ex, v: comCalculados(ex.valores) }));
  const sexo = paciente.sexo;

  if (!exames.length) {
    container.replaceChildren(h('div.cartao.vazio-exames', {},
      h('div.vazio-icone', { texto: '🧪' }),
      h('h3', { texto: 'Nenhum exame lançado ainda' }),
      h('p', { texto: 'Lance os resultados laboratoriais e o sistema mostra o que está no ideal, as razões calculadas e a evolução de cada marcador.' }),
      h('a.btn.primario', { href: `#/paciente/${paciente.id}/exames/novo`, texto: '+ Lançar primeiro exame' })));
    return;
  }

  let pref = preferenciasExames.get(paciente.id);
  if (!pref || [...pref.selecionados].some((id) => !exames.find((e) => e.id === id))) {
    pref = { selecionados: new Set(exames.slice(-3).map((e) => e.id)), ocultarVazios: true };
    preferenciasExames.set(paciente.id, pref);
  }

  const desenhar = () => {
    const visiveis = exames.filter((e) => pref.selecionados.has(e.id));
    container.replaceChildren(
      resumoExames(exames, sexo),
      ...(ativo('comparativo_exames') && exames.length > 1 ? [cartaoComparativo(paciente, exames, sexo)].filter(Boolean) : []),
      barraExames(paciente, exames, pref, desenhar),
      h('div.grupos-exames', {}, CATALOGO_EXAMES.map((g) => cartaoGrupo(g, visiveis, exames, sexo, pref.ocultarVazios)).filter(Boolean)),
    );
    if (!container.querySelector('.grupo-exame')) {
      container.append(h('p.vazio', { texto: 'Nenhum resultado nos exames selecionados.' }));
    }
  };
  desenhar();
}

function resumoExames(exames, sexo) {
  const recentes = valoresMaisRecentes(exames);
  const cont = { ideal: 0, baixo: 0, alto: 0 };
  const atencao = [];
  for (const g of CATALOGO_EXAMES) {
    for (const it of g.itens) {
      const r = recentes[it.id];
      if (!r) continue;
      const st = statusDe(r.valor, faixaDe(it, sexo));
      if (!st) continue;
      cont[st]++;
      if (st !== 'ideal') atencao.push({ it, st, valor: r.valor });
    }
  }
  const total = cont.ideal + cont.baixo + cont.alto;
  const ultimo = exames[exames.length - 1];
  const pct = total ? Math.round((cont.ideal / total) * 100) : 0;

  return h('section.resumo-exames', {},
    h('div.kpis', {},
      h('div.kpi', {},
        h('span.kpi-rotulo', { texto: 'Último exame' }),
        h('strong', { texto: dataBR(ultimo.data) }),
        h('span.kpi-sub', { texto: `${exames.length} exame${exames.length > 1 ? 's' : ''} no histórico` })),
      h('div.kpi', {},
        h('span.kpi-rotulo', { texto: 'Marcadores no ideal' }),
        h('div.anel-wrap', {}, anel(pct), h('strong', { texto: `${cont.ideal} de ${total}` }))),
      h('div.kpi.baixo', {},
        h('span.kpi-rotulo', { texto: 'Abaixo do ideal' }),
        h('strong.kpi-grande', { texto: `↓ ${cont.baixo}` })),
      h('div.kpi.alto', {},
        h('span.kpi-rotulo', { texto: 'Acima do ideal' }),
        h('strong.kpi-grande', { texto: `↑ ${cont.alto}` }))),
    atencao.length ? h('div.cartao.atencao', {},
      h('h2', { texto: '⚠️ Pontos de atenção' }),
      h('p.sub.mini', { texto: 'Considera o resultado mais recente de cada marcador. Clique para ver a interpretação.' }),
      h('div.chips', {}, atencao.map(({ it, st, valor }) =>
        h(`button.chip-atencao.${st}`, { onclick: () => abrirDetalhe(it, exames, sexo) },
          h('span', { texto: it.nome }),
          h('b', { texto: `${SETA_STATUS[st]} ${fmtNum(valor)}` }))))) : null,
    atencao.length && ativo('distancia_exames') ? distanciaDaFaixa(atencao, exames, sexo) : null,
  );
}

// Distância da faixa ideal (175 normalized-comparison): quanto cada marcador fora do ideal passou do limite
function distanciaDaFaixa(atencao, exames, sexo) {
  const linhas = atencao.map(({ it, st, valor }) => {
    const f = faixaDe(it, sexo);
    const limite = st === 'alto' ? f.max : f.min;
    const dist = limite ? (valor - limite) / Math.abs(limite) : 0;
    return { it, st, valor, limite, dist };
  }).sort((a, b) => Math.abs(b.dist) - Math.abs(a.dist));
  // escala "redonda" com a mesma unidade dos dois lados; cada lado ocupa só o espaço que precisa
  const maior = Math.max(...linhas.map((l) => Math.abs(l.dist)), 0.05);
  const passo = [0.05, 0.1, 0.2, 0.25, 0.5, 1].find((p) => maior / p <= 2.5) || 1;
  const lado = (lista) => (lista.length ? Math.max(passo, Math.ceil(Math.max(...lista.map((l) => Math.abs(l.dist))) / passo) * passo) : passo / 2);
  const esq = lado(linhas.filter((l) => l.dist < 0));
  const dir = lado(linhas.filter((l) => l.dist > 0));
  const marcas = [];
  for (let v = -Math.floor(esq / passo) * passo; v <= dir + 1e-9; v += passo) marcas.push(Math.round(v * 1000) / 1000);
  const x = (d) => ((d + esq) / (esq + dir)) * 100; // % da largura
  const zero = x(0);
  const larg = (d) => (Math.abs(d) / (esq + dir)) * 100;
  const pctTxt = (d) => `${d > 0 ? '+' : '−'}${fmtNum(Math.abs(d) * 100, 0)}%`;
  const comUn = (v, it) => `${fmtNum(v)}${it.un ? ` ${it.un}` : ''}`;

  const grade = () => h('span.grade-distancia', { 'aria-hidden': 'true' },
    marcas.map((m) => h(`i${m === 0 ? '.zero' : ''}`, { style: `left:${x(m)}%` })));

  const linha = (l, i) => h('li', {},
    h('button.linha-distancia', {
      type: 'button', onclick: () => abrirDetalhe(l.it, exames, sexo),
      'aria-label': `${l.it.nome}: ${comUn(l.valor, l.it)}, ${pctTxt(l.dist)} ${l.st === 'alto' ? 'acima' : 'abaixo'} do limite (ideal ${textoIdeal(l.it, sexo)})`,
    },
    h('span.nome-distancia', {}, h('b', { texto: l.it.nome }), h('small', { texto: `${comUn(l.valor, l.it)} · ideal ${textoIdeal(l.it, sexo)}` })),
    h('span.area-distancia', { 'aria-hidden': 'true' },
      grade(),
      h(`span.barra-distancia.${l.st}`, {
        style: l.dist >= 0
          ? `left:${zero}%; width:${larg(l.dist)}%; --i:${i}`
          : `right:${100 - zero}%; width:${larg(l.dist)}%; --i:${i}`,
      })),
    h(`b.pct-distancia.${l.st}`, { texto: pctTxt(l.dist) })));

  const grupo = (titulo, lista, st, inicio) => lista.length ? [
    h(`li.titulo-grupo-distancia.${st}`, { 'aria-hidden': 'true' }, h('span', { texto: `${titulo} · ${lista.length}` })),
    ...lista.map((l, k) => linha(l, inicio + k)),
  ] : [];
  const acima = linhas.filter((l) => l.st === 'alto');
  const abaixo = linhas.filter((l) => l.st === 'baixo');

  return h('div.cartao.distancia-faixa', {},
    h('h2', {}, icone('grafico', 18, 'ic-texto'), 'Distância da faixa ideal'),
    h('p.sub.mini', { texto: 'Quanto o resultado mais recente de cada marcador passou do limite da faixa ideal (em % do limite). Clique numa linha para ver a evolução.' }),
    h('div.cabecalho-distancia', { 'aria-hidden': 'true' },
      h('span'),
      h('span.escala-distancia', {}, marcas.map((m) => h(`small${m === 0 ? '.zero' : ''}`, { style: `left:${x(m)}%`, texto: m === 0 ? 'limite' : pctTxt(m) }))),
      h('span')),
    h('ul.lista-distancia', {},
      grupo('Acima do ideal', acima, 'alto', 0),
      grupo('Abaixo do ideal', abaixo, 'baixo', acima.length)),
    h('p.legenda-distancia', {},
      h('span', {}, h('i.alto'), 'acima do limite'),
      h('span', {}, h('i.baixo'), 'abaixo do limite'),
      h('span', {}, h('i.zero'), 'limite da faixa ideal')));
}

function anel(pct) {
  const r = 16, c = 2 * Math.PI * r;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 40 40');
  svg.setAttribute('class', 'anel');
  svg.innerHTML = `
    <circle cx="20" cy="20" r="${r}" fill="none" stroke="var(--borda)" stroke-width="5"/>
    <circle cx="20" cy="20" r="${r}" fill="none" stroke="var(--ok)" stroke-width="5" stroke-linecap="round"
      stroke-dasharray="${(pct / 100) * c} ${c}" transform="rotate(-90 20 20)"/>
    <text x="20" y="24" text-anchor="middle" font-size="10" font-weight="700" fill="currentColor">${pct}%</text>`;
  return svg;
}

function barraExames(paciente, exames, pref, redesenhar) {
  return h('section.barra-exames', {},
    h('span.sub.mini', { texto: 'Comparar exames:' }),
    h('div.chips', {}, [...exames].reverse().map((ex) => {
      const ativo = pref.selecionados.has(ex.id);
      return h(`div.chip-exame${ativo ? '.ativo' : ''}`, {},
        h('button', {
          title: ativo ? 'Ocultar da comparação' : 'Mostrar na comparação',
          onclick: () => {
            if (ativo && pref.selecionados.size === 1) return;
            ativo ? pref.selecionados.delete(ex.id) : pref.selecionados.add(ex.id);
            redesenhar();
          },
        }, h('span', { texto: (ativo ? '☑ ' : '☐ ') + dataBR(ex.data) }), ex.laboratorio ? h('small', { texto: ex.laboratorio }) : null),
        h('a.editar-exame', { href: `#/paciente/${paciente.id}/exames/${ex.id}/editar`, title: 'Editar exame', texto: '✎' }));
    })),
    h('label.alternar', {},
      h('input', {
        type: 'checkbox', checked: pref.ocultarVazios,
        onchange: (e) => { pref.ocultarVazios = e.target.checked; redesenhar(); },
      }),
      ' Ocultar marcadores sem resultado'),
  );
}

function cartaoGrupo(grupo, visiveis, todos, sexo, ocultarVazios) {
  const itens = ocultarVazios
    ? grupo.itens.filter((it) => visiveis.some((ex) => ex.v[it.id] != null))
    : grupo.itens;
  if (!itens.length) return null;

  const cont = { ideal: 0, baixo: 0, alto: 0 };
  const recentes = valoresMaisRecentes(visiveis);
  for (const it of grupo.itens) {
    const st = recentes[it.id] && statusDe(recentes[it.id].valor, faixaDe(it, sexo));
    if (st) cont[st]++;
  }

  const linhas = itens.map((it) => {
    let anterior = null;
    const celulas = visiveis.map((ex) => {
      const v = ex.v[it.id];
      if (v == null) return h('td.valor', {}, h('span.sem-valor', { texto: '·' }));
      const tend = anterior == null ? null : v > anterior ? '▲' : v < anterior ? '▼' : '=';
      anterior = v;
      return h('td.valor', {}, pilula(v, it, sexo, tend));
    });
    return h('tr', { onclick: () => abrirDetalhe(it, todos, sexo), title: 'Ver interpretação e evolução' },
      h('td.marcador', {},
        h('span', { texto: it.nome }),
        it.calc ? h('span.selo-calc', { title: 'Calculado: ' + it.formula, texto: 'ƒ' }) : null,
        it.nota ? h('span.info', { texto: 'ⓘ' }) : null,
        it.un ? h('small.un', { texto: it.un }) : null),
      h('td.ideal', { texto: textoIdeal(it, sexo) }),
      celulas);
  });

  return h('article.cartao.grupo-exame', {},
    h('header', {},
      h('h3', {}, h('span.icone-grupo', { texto: grupo.icone }), grupo.titulo),
      h('div.contagem', {},
        cont.ideal ? h('span.ponto.ideal', { title: 'No ideal', texto: cont.ideal }) : null,
        cont.baixo ? h('span.ponto.baixo', { title: 'Abaixo', texto: cont.baixo }) : null,
        cont.alto ? h('span.ponto.alto', { title: 'Acima', texto: cont.alto }) : null)),
    grupo.nota ? h('p.nota-grupo', { texto: grupo.nota }) : null,
    h('div.tabela-wrap', {},
      h('table.tabela-exame', {},
        h('thead', {}, h('tr', {},
          h('th', { texto: 'Marcador' }),
          h('th', { texto: 'Ideal' }),
          visiveis.map((ex) => h('th.valor', { texto: dataCurta(ex.data) })))),
        h('tbody', {}, linhas))));
}

// ---------- Detalhe (gaveta lateral) ----------

function abrirDetalhe(item, exames, sexo) {
  const gaveta = document.getElementById('gaveta');
  const serie = exames.filter((ex) => ex.v[item.id] != null).map((ex) => ({ data: ex.data, valor: ex.v[item.id] }));
  const faixa = faixaDe(item, sexo);
  const ultimo = serie[serie.length - 1];
  const st = ultimo && statusDe(ultimo.valor, faixa);

  gaveta.querySelector('[data-conteudo]').replaceChildren(h('div', {},
    h('p.sub.mini',{ texto: CATALOGO_EXAMES.find((g) => g.itens.includes(item)).titulo }),
    h('h2.titulo-detalhe', { texto: item.nome }),
    h('div.detalhe-topo', {},
      h('div', {}, h('span.kpi-rotulo', { texto: 'Faixa ideal' }), h('strong', { texto: textoIdeal(item, sexo) + (item.un && faixa ? ' ' + item.un : '') })),
      ultimo ? h('div', {}, h('span.kpi-rotulo', { texto: 'Último resultado' }),
        h(`strong.cor-${st || 'neutro'}`, { texto: valorComUnidade(ultimo.valor, item) + (st ? ` · ${ROTULO_STATUS[st]}` : '') })) : null),
    item.formula ? h('p.formula', {}, 'ƒ Calculado: ', h('b', { texto: item.formula })) : null,
    serie.length ? graficoEvolucao(serie, faixa, item) : h('p.sub', { texto: 'Sem resultados lançados para este marcador.' }),
    item.nota ? h('div.nota-detalhe', {}, h('h4', { texto: 'Interpretação' }), h('p', { texto: item.nota })) : null,
    serie.length > 1 ? h('table.tabela-historico', {},
      h('thead', {}, h('tr', {}, h('th', { texto: 'Data' }), h('th', { texto: 'Resultado' }))),
      h('tbody', {}, [...serie].reverse().map((s) =>
        h('tr', {}, h('td', { texto: dataBR(s.data) }), h('td', {}, pilula(s.valor, item, sexo)))))) : null,
  ));

  gaveta.hidden = false;
  const fechar = () => { gaveta.hidden = true; document.removeEventListener('keydown', esc); };
  const esc = (e) => e.key === 'Escape' && fechar();
  document.addEventListener('keydown', esc);
  gaveta.querySelectorAll('[data-fechar]').forEach((b) => (b.onclick = fechar));
}

function graficoEvolucao(serie, faixa, item) {
  const L = 460, A = 210, m = { e: 48, d: 36, t: 22, b: 34 };
  const vals = serie.map((s) => s.valor);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  // os limites da faixa ideal sempre ficam visíveis na escala
  for (const lim of [faixa?.min, faixa?.max]) {
    if (lim == null) continue;
    lo = Math.min(lo, lim);
    hi = Math.max(hi, lim);
  }
  if (lo === hi) { lo -= Math.abs(lo) * 0.2 || 1; hi += Math.abs(hi) * 0.2 || 1; }
  const pad = (hi - lo) * 0.15;
  lo = lo >= 0 ? Math.max(0, lo - pad) : lo - pad;
  hi += pad;

  const x = (i) => serie.length === 1 ? (m.e + L - m.d) / 2 : m.e + (i * (L - m.e - m.d)) / (serie.length - 1);
  const y = (v) => m.t + (1 - (v - lo) / (hi - lo)) * (A - m.t - m.b);

  let s = '';
  // faixa ideal
  if (faixa) {
    const y1 = y(faixa.max ?? hi), y2 = y(faixa.min ?? lo);
    s += `<rect x="${m.e}" y="${y1}" width="${L - m.e - m.d}" height="${y2 - y1}" fill="var(--ok)" opacity=".12"/>`;
    for (const lim of [faixa.min, faixa.max]) {
      if (lim == null) continue;
      s += `<line x1="${m.e}" x2="${L - m.d}" y1="${y(lim)}" y2="${y(lim)}" stroke="var(--ok)" stroke-dasharray="4 4" opacity=".7"/>`;
      s += `<text x="${m.e - 6}" y="${y(lim) + 4}" text-anchor="end" font-size="11" fill="var(--ok)">${fmtNum(lim)}</text>`;
    }
  }
  s += `<line x1="${m.e}" x2="${L - m.d}" y1="${A - m.b}" y2="${A - m.b}" stroke="var(--borda)"/>`;
  if (serie.length > 1) {
    s += `<polyline fill="none" stroke="var(--texto)" stroke-width="2" opacity=".55" points="${serie.map((p, i) => `${x(i)},${y(p.valor)}`).join(' ')}"/>`;
  }
  serie.forEach((p, i) => {
    const st = statusDe(p.valor, faixa) || 'neutro';
    s += `<circle cx="${x(i)}" cy="${y(p.valor)}" r="6" fill="var(--st-${st})" stroke="var(--cartao)" stroke-width="2"/>`;
    s += `<text x="${x(i)}" y="${y(p.valor) - 11}" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">${fmtNum(p.valor)}</text>`;
    s += `<text x="${x(i)}" y="${A - m.b + 18}" text-anchor="middle" font-size="11" fill="var(--suave)">${dataCurta(p.data)}</text>`;
  });

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${L} ${A}`);
  svg.setAttribute('class', 'grafico');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `Evolução de ${item.nome}`);
  svg.innerHTML = s;
  return h('div.grafico-wrap', {}, h('h4', { texto: item.tituloGrafico || 'Evolução' }), svg,
    faixa ? h('p.legenda', {}, h('span.legenda-faixa'), ' Faixa ideal') : null);
}

// ---------- Formulário de lançamento ----------

// Aceita "5,7", "5.7", "5.200" (milhar) e "1.234,5" ("0.900" é decimal: milhar não começa com zero)
function lerNumero(txt) {
  let t = String(txt).trim().replace(/\s/g, '');
  if (!t) return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

async function telaFormExame(pacienteId, exameId) {
  const vez = vezDaTela;
  const [p, ex] = await Promise.all([
    api('GET', `/api/pacientes/${pacienteId}`),
    exameId ? api('GET', `/api/exames/${exameId}`) : null,
  ]);
  const sexo = p.sexo;
  const voltar = `#/paciente/${pacienteId}/exames`;
  const hoje = new Date();
  const hojeIso = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;

  const entradas = {}; // id -> { input, status, item }
  const saidasCalc = {}; // id -> { saida, item }
  const contadores = []; // { grupo, el }

  const erro = h('p.erro', { hidden: true });
  const campoData = h('input', { type: 'date', required: true, value: ex?.data || hojeIso });
  const campoLab = h('input', { placeholder: 'Ex.: Fleury, Hermes Pardini…', value: ex?.laboratorio || '' });
  const campoObs = h('textarea', { rows: 2, placeholder: 'Observações sobre a coleta (jejum, fase do ciclo, medicação…)' });
  campoObs.value = ex?.observacoes || '';
  const busca = h('input.busca-marcador', { type: 'search', placeholder: '🔎 Encontrar marcador… (ex.: ferritina, TSH)' });

  const grupos = CATALOGO_EXAMES.map((g) => {
    const cont = h('span.contagem-preenchidos');
    contadores.push({ g, el: cont });
    const linhas = g.itens.map((it) => {
      if (it.calc) {
        const saida = h('output.saida-calc', { texto: '—' });
        saidasCalc[it.id] = { saida, item: it };
        return h('div.linha-campo.calc', { 'data-nome': it.nome.toLowerCase() },
          h('label', {}, h('span', { texto: it.nome }), h('small', { texto: 'ƒ ' + it.formula })),
          saida,
          h('span.ideal-dica', { texto: textoIdeal(it, sexo) }));
      }
      const input = h('input', { inputmode: 'decimal', autocomplete: 'off', placeholder: it.un || '' });
      if (ex?.valores[it.id] != null) input.value = String(ex.valores[it.id]).replace('.', ',');
      const status = h('span.status-campo');
      entradas[it.id] = { input, status, item: it };
      input.addEventListener('input', atualizar);
      return h('div.linha-campo', { 'data-nome': it.nome.toLowerCase() },
        h('label', {}, h('span', { texto: it.nome }), it.un ? h('small', { texto: it.un }) : null),
        h('div.entrada', {}, input, status),
        h('span.ideal-dica', { texto: textoIdeal(it, sexo) }));
    });
    return h('details.cartao.grupo-form', { open: true },
      h('summary', {}, h('span.icone-grupo', { texto: g.icone }), h('b', { texto: g.titulo }), cont),
      g.nota ? h('p.nota-grupo', { texto: g.nota }) : null,
      h('div.linhas-campos', {}, linhas));
  });

  busca.addEventListener('input', () => {
    const q = busca.value.trim().toLowerCase();
    for (const d of grupos) {
      let algum = false;
      for (const l of d.querySelectorAll('.linha-campo')) {
        const ok = !q || l.dataset.nome.includes(q);
        l.hidden = !ok;
        algum ||= ok;
      }
      d.hidden = !algum;
      if (q && algum) d.open = true;
    }
  });

  function lerValores() {
    const v = {};
    for (const [id, { input }] of Object.entries(entradas)) {
      const n = lerNumero(input.value);
      if (n != null && !Number.isNaN(n)) v[id] = n;
    }
    return v;
  }

  function atualizar() {
    for (const { input, status, item } of Object.values(entradas)) {
      const n = lerNumero(input.value);
      input.classList.toggle('invalido', Number.isNaN(n));
      const st = n == null || Number.isNaN(n) ? null : statusDe(n, faixaDe(item, sexo));
      status.className = `status-campo ${st || ''}`;
      status.textContent = n == null ? '' : Number.isNaN(n) ? '?' : st ? SETA_STATUS[st] : '•';
      status.title = st ? ROTULO_STATUS[st] : '';
    }
    const calc = comCalculados(lerValores());
    for (const [id, { saida, item }] of Object.entries(saidasCalc)) {
      const v = calc[id];
      const st = statusDe(v, faixaDe(item, sexo));
      saida.className = `saida-calc ${st || ''}`;
      saida.textContent = v == null ? '—' : `${fmtNum(v)}${st ? ' ' + SETA_STATUS[st] : ''}`;
    }
    for (const { g, el } of contadores) {
      const n = g.itens.filter((it) => !it.calc && entradas[it.id].input.value.trim()).length;
      el.textContent = n ? `${n} preenchido${n > 1 ? 's' : ''}` : '';
    }
  }

  const form = h('form.form-exame', { novalidate: true },
    h('div.cartao.dados-exame', {},
      h('div.campos', {},
        h('label', {}, 'Data da coleta *', campoData),
        h('label', {}, 'Laboratório', campoLab),
        h('label.largo', {}, 'Observações', campoObs))),
    h('div.legenda-status', {},
      h('span', {}, h('span.status-campo.ideal', { texto: '✓' }), ' no ideal'),
      h('span', {}, h('span.status-campo.baixo', { texto: '↓' }), ' abaixo'),
      h('span', {}, h('span.status-campo.alto', { texto: '↑' }), ' acima'),
      h('span', { texto: 'Preencha só o que o paciente fez. Decimais com vírgula. Razões (ƒ) são calculadas sozinhas.' })),
    busca,
    grupos,
    erro,
    h('div.barra-salvar', {},
      exameId ? h('button.btn.perigo', { type: 'button', onclick: excluir, texto: 'Excluir exame' }) : null,
      h('span.espaco'),
      h('a.btn', { href: voltar, texto: 'Cancelar' }),
      h('button.btn.primario', { type: 'submit', texto: 'Salvar exame' })));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    erro.hidden = true;
    const invalidos = Object.values(entradas).filter(({ input }) => Number.isNaN(lerNumero(input.value)));
    if (invalidos.length) {
      erro.textContent = `Valor inválido em: ${invalidos.map((x) => x.item.nome).join(', ')}.`;
      erro.hidden = false;
      invalidos[0].input.focus();
      return;
    }
    const corpo = { data: campoData.value, laboratorio: campoLab.value, observacoes: campoObs.value, valores: lerValores() };
    try {
      if (exameId) await api('PUT', `/api/exames/${exameId}`, corpo);
      else await api('POST', `/api/pacientes/${pacienteId}/exames`, corpo);
      preferenciasExames.delete(Number(pacienteId));
      aviso('Exame salvo.');
      irPara(voltar);
    } catch (err) {
      erro.textContent = err.message;
      erro.hidden = false;
    }
  });

  async function excluir() {
    if (!confirm(`Excluir o exame de ${dataBR(ex.data)}?`)) return;
    await api('DELETE', `/api/exames/${exameId}`);
    preferenciasExames.delete(Number(pacienteId));
    aviso('Exame excluído.');
    irPara(voltar);
  }

  if (telaMudou(vez)) return; // a pessoa já foi para outra tela
  app.replaceChildren(
    h('section.cabecalho', {},
      h('div', {},
        h('a.voltar', { href: voltar, texto: `← ${p.nome}` }),
        h('h1', { texto: exameId ? `Editar exame de ${dataBR(ex.data)}` : 'Lançar exame laboratorial' }))),
    form);
  atualizar();
  campoData.focus();
}

// ---------- Comparativo de marcadores e alertas de tendência ----------

const CORES_COMPARATIVO = ['#2f80ed', '#eb5757', '#27a160', '#f2994a', '#9b51e0'];
const comparativoSelecao = new Map(); // por paciente: Set de ids de marcadores

// quanto o valor passa da faixa ideal (0 = dentro)
function foraDaFaixa(v, f) {
  if (!f) return 0;
  if (f.max != null && v > f.max) return v - f.max;
  if (f.min != null && v < f.min) return f.min - v;
  return 0;
}

// "Glicose subiu nas últimas 3 coletas": 3 resultados seguidos na mesma direção, com variação de pelo menos 5%
function tendenciasExames(exames, sexo) {
  const alertas = [];
  for (const g of CATALOGO_EXAMES) {
    for (const it of g.itens) {
      const serie = exames.filter((ex) => ex.v[it.id] != null).map((ex) => ex.v[it.id]);
      if (serie.length < 3) continue;
      const [a, b, c] = serie.slice(-3);
      const subiu = a < b && b < c, caiu = a > b && b > c;
      if (!subiu && !caiu) continue;
      if (Math.abs(c - a) / (Math.abs(a) || 1) < 0.05) continue;
      const f = faixaDe(it, sexo);
      const st = statusDe(c, f);
      const dA = foraDaFaixa(a, f), dC = foraDaFaixa(c, f);
      // aproximando-se do único limite da faixa, mesmo ainda dentro dela
      const rumoAoLimite = !!f && dC === 0 && ((subiu && f.max != null && f.min == null) || (caiu && f.min != null && f.max == null));
      const sentido = dC > dA || rumoAoLimite ? 'piora' : dC < dA ? 'melhora' : 'neutro';
      const complemento = st && st !== 'ideal' ? (sentido === 'melhora' ? ', voltando para a faixa ideal' : ' e está fora da faixa ideal')
        : rumoAoLimite ? ', se aproximando do limite' : dA > 0 ? ' e voltou para a faixa ideal' : '';
      alertas.push({
        it, sentido, st,
        texto: `${it.nome}: ${subiu ? 'subiu' : 'caiu'} nas últimas 3 coletas${complemento}`,
        valores: `${[a, b, c].map((x) => fmtNum(x)).join(' → ')}${it.un ? ` ${it.un}` : ''}`,
      });
    }
  }
  const ordem = { piora: 0, neutro: 1, melhora: 2 };
  return alertas.sort((x, y) => ordem[x.sentido] - ordem[y.sentido] || (x.st === 'ideal') - (y.st === 'ideal'));
}

function cartaoComparativo(paciente, exames, sexo) {
  const comSerie = CATALOGO_EXAMES.flatMap((g) => g.itens).filter((it) => exames.filter((ex) => ex.v[it.id] != null).length >= 2);
  if (!comSerie.length) return null;
  const alertas = tendenciasExames(exames, sexo);
  let sel = comparativoSelecao.get(paciente.id);
  if (!sel || ![...sel].every((id) => comSerie.some((it) => it.id === id))) {
    const inicial = alertas.filter((a) => a.sentido === 'piora').map((a) => a.it.id);
    sel = new Set((inicial.length ? inicial : comSerie.map((it) => it.id)).slice(0, 3));
    comparativoSelecao.set(paciente.id, sel);
  }

  const grafico = h('div.grafico-comparativo');
  const chips = h('div.chips-marcadores');
  const desenhar = () => {
    const ordem = [...sel];
    chips.replaceChildren(...comSerie.map((it) => {
      const i = ordem.indexOf(it.id);
      return h(`button.chip-filtro${i >= 0 ? '.ativo' : ''}`, {
        type: 'button', 'aria-pressed': String(i >= 0), style: i >= 0 ? `--cor-chip:${CORES_COMPARATIVO[i]}` : null,
        onclick: () => {
          if (sel.has(it.id)) sel.delete(it.id);
          else if (sel.size >= CORES_COMPARATIVO.length) return aviso(`Compare até ${CORES_COMPARATIVO.length} marcadores por vez.`);
          else sel.add(it.id);
          desenhar();
        },
      }, it.nome);
    }));
    const itens = ordem.map((id) => comSerie.find((it) => it.id === id));
    grafico.replaceChildren(itens.length ? graficoComparativo(itens, exames, sexo) : h('p.sub', { texto: 'Escolha os marcadores abaixo.' }));
  };
  desenhar();

  return h('section.cartao.comparativo-exames', {},
    h('h2', { texto: '📊 Comparativo e tendências' }),
    alertas.length ? h('ul.alertas-tendencia', {}, alertas.map((a) => h(`li.tendencia-${a.sentido}`, {},
      h('button.link-tendencia', { type: 'button', onclick: () => abrirDetalhe(a.it, exames, sexo) },
        h('span.icone-tendencia', { texto: a.sentido === 'piora' ? '⚠' : a.sentido === 'melhora' ? '✓' : '•' }),
        h('b', { texto: a.texto }), h('small', { texto: a.valores })))))
      : h('p.sub.mini', { texto: 'Nenhum marcador mudou na mesma direção nas últimas 3 coletas.' }),
    h('p.sub.mini.margem-topo', { texto: 'Variação de cada marcador em relação ao primeiro resultado (assim unidades diferentes cabem na mesma escala). Passe o mouse nos pontos para ver os valores.' }),
    grafico, chips);
}

function graficoComparativo(itens, exames, sexo) {
  const datas = exames.filter((ex) => itens.some((it) => ex.v[it.id] != null)).map((ex) => ex.data);
  const series = itens.map((it, k) => {
    const pts = exames.filter((ex) => ex.v[it.id] != null).map((ex) => ({ data: ex.data, valor: ex.v[it.id] }));
    const base = pts[0].valor || 1;
    return { it, cor: CORES_COMPARATIVO[k], pts: pts.map((p) => ({ ...p, pct: ((p.valor - base) / Math.abs(base)) * 100 })) };
  });
  const L = 640, A = 240, m = { e: 48, d: 34, t: 16, b: 34 };
  const todos = series.flatMap((s) => s.pts.map((p) => p.pct));
  let lo = Math.min(0, ...todos), hi = Math.max(0, ...todos);
  if (hi - lo < 10) { hi += 5; lo -= 5; }
  const pad = (hi - lo) * 0.1;
  const topo = hi, fundo = lo;
  lo -= pad; hi += pad;
  const x = (d) => { const i = datas.indexOf(d); return datas.length === 1 ? (m.e + L - m.d) / 2 : m.e + (i * (L - m.e - m.d)) / (datas.length - 1); };
  const y = (v) => m.t + (1 - (v - lo) / (hi - lo)) * (A - m.t - m.b);
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

  let s = `<line x1="${m.e}" x2="${L - m.d}" y1="${y(0)}" y2="${y(0)}" stroke="var(--borda)" stroke-dasharray="4 4"/>`;
  s += `<text x="${m.e - 6}" y="${y(0) + 4}" text-anchor="end" font-size="11" fill="var(--suave)">0%</text>`;
  for (const v of [topo, fundo]) {
    if (Math.abs(v) < 1) continue;
    s += `<text x="${m.e - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="var(--suave)">${v > 0 ? '+' : ''}${fmtNum(v, 0)}%</text>`;
  }
  for (const d of datas) s += `<text x="${x(d)}" y="${A - m.b + 18}" text-anchor="middle" font-size="11" fill="var(--suave)">${dataCurta(d)}</text>`;
  for (const se of series) {
    if (se.pts.length > 1) s += `<polyline fill="none" stroke="${se.cor}" stroke-width="2.5" points="${se.pts.map((p) => `${x(p.data)},${y(p.pct)}`).join(' ')}"/>`;
    for (const p of se.pts) {
      const st = statusDe(p.valor, faixaDe(se.it, sexo));
      const titulo = `${se.it.nome} · ${dataCurta(p.data)}: ${fmtNum(p.valor)}${se.it.un ? ` ${se.it.un}` : ''}${st ? ` (${ROTULO_STATUS[st]})` : ''}`;
      const borda = st && st !== 'ideal' ? `var(--st-${st})` : 'var(--cartao)';
      s += `<circle cx="${x(p.data)}" cy="${y(p.pct)}" r="5" fill="${se.cor}" stroke="${borda}" stroke-width="2"><title>${esc(titulo)}</title></circle>`;
    }
  }
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${L} ${A}`);
  svg.setAttribute('class', 'grafico');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `Comparativo: ${itens.map((it) => it.nome).join(', ')}`);
  svg.innerHTML = s;
  return h('div', {}, svg, h('div.legenda-comparativo', {}, series.map((se) => {
    const ult = se.pts[se.pts.length - 1];
    return h('span', { style: `--cor:${se.cor}` }, h('i'), se.it.nome,
      h('small', { texto: ` ${fmtNum(se.pts[0].valor)} → ${fmtNum(ult.valor)}${se.it.un ? ` ${se.it.un}` : ''}` }));
  })));
}
