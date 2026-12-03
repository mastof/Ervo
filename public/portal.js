// Portal do paciente: entrar, criar a senha pelo convite, e acompanhar evolução, metas, plano, consultas e exames.
// Usa os cálculos de antropometria.js (IMC, % de gordura) e o catálogo de exames, os mesmos da ficha da nutricionista.

const raiz = document.getElementById('portal');
const abasEl = document.getElementById('portal-abas');
let EU = null, DADOS = null, abaAtual = 'inicio';

// ---------- utilidades ----------
function h(tag, attrs = {}, ...filhos) {
  const [nome, ...classes] = tag.split('.');
  const el = document.createElement(nome || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'texto') el.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const f of filhos.flat(Infinity)) if (f != null && f !== false) el.append(f instanceof Node ? f : String(f));
  return el;
}
const svg = (tag, attrs = {}) => { const el = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); return el; };
const dataBR = (iso) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');
const dataLonga = (iso) => { const [a, m, d] = iso.split('-').map(Number); return new Date(a, m - 1, d).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }); };
const hojeIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function aviso(msg) {
  const el = document.getElementById('portal-aviso');
  el.textContent = msg; el.hidden = false;
  clearTimeout(aviso.t); aviso.t = setTimeout(() => { el.hidden = true; }, 3500);
}
async function api(metodo, url, corpo) {
  const r = await fetch(url, { method: metodo, headers: corpo ? { 'Content-Type': 'application/json' } : {}, body: corpo ? JSON.stringify(corpo) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.erro || 'Não foi possível continuar.'), { status: r.status });
  return d;
}
const campoSenha = (nome, auto) => h('input', { type: 'password', name: nome, autocomplete: auto, required: true, minlength: 8 });

// ---------- telas sem login ----------
function telaEntrar(mensagem) {
  abasEl.hidden = true;
  document.getElementById('portal-btn-conta').hidden = true;
  const erro = h('p.portal-erro', { role: 'alert', hidden: true });
  const form = h('form', { novalidate: true },
    h('h1', { texto: 'Meu acompanhamento' }),
    h('p.portal-sub', { texto: 'Entre para ver a sua evolução, o seu plano alimentar e as suas consultas.' }),
    mensagem ? h('p.portal-ok', { texto: mensagem }) : null,
    h('label', {}, 'E-mail', h('input', { type: 'email', name: 'email', autocomplete: 'username', required: true })),
    h('label', {}, 'Senha', campoSenha('senha', 'current-password')),
    erro,
    h('button.btn.primario', { type: 'submit', texto: 'Entrar' }),
    h('p.portal-sub', {}, h('button.portal-link', { type: 'button', texto: 'Esqueci minha senha', onclick: () => telaEsqueci(form.elements.email.value) })),
    h('p.portal-sub', { texto: 'Ainda não tem acesso? Peça o convite à sua nutricionista.' }));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    erro.hidden = true;
    try { await api('POST', '/api/portal/entrar', { email: form.elements.email.value, senha: form.elements.senha.value }); iniciar(); } catch (err) { erro.textContent = err.message; erro.hidden = false; }
  });
  raiz.replaceChildren(h('section.portal-entrar', {}, form));
  form.elements.email.focus();
}

function telaEsqueci(email = '') {
  const msg = h('p.portal-ok', { hidden: true });
  const erro = h('p.portal-erro', { hidden: true });
  const form = h('form', { novalidate: true },
    h('h1', { texto: 'Esqueci minha senha' }),
    h('p.portal-sub', { texto: 'Informe o seu e-mail. Vamos enviar um link para criar uma senha nova.' }),
    h('label', {}, 'E-mail', h('input', { type: 'email', name: 'email', value: email, required: true })),
    msg, erro,
    h('button.btn.primario', { type: 'submit', texto: 'Enviar link' }),
    h('p.portal-sub', {}, h('button.portal-link', { type: 'button', texto: '← Voltar para entrar', onclick: () => telaEntrar() })));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    erro.hidden = true;
    try { msg.textContent = (await api('POST', '/api/portal/esqueci', { email: form.elements.email.value })).mensagem; msg.hidden = false; } catch (err) { erro.textContent = err.message; erro.hidden = false; }
  });
  raiz.replaceChildren(h('section.portal-entrar', {}, form));
  form.elements.email.focus();
}

async function telaCriarSenha(codigo) {
  // o código sai da barra de endereço (não fica no histórico nem em capturas de tela)
  history.replaceState(null, '', location.pathname);
  let info;
  try { info = await api('POST', '/api/portal/senha', { codigo }); } catch (e) { return telaEntrar(e.message); }
  const erro = h('p.portal-erro', { hidden: true });
  const form = h('form', { novalidate: true },
    h('h1', { texto: `Olá, ${info.nome}!` }),
    h('p.portal-sub', { texto: `Crie uma senha para o acesso ${info.email}. Use pelo menos 8 caracteres, com letras e números.` }),
    h('label', {}, 'Nova senha', campoSenha('senha', 'new-password')),
    h('label', {}, 'Repita a senha', campoSenha('repetir', 'new-password')),
    erro,
    h('button.btn.primario', { type: 'submit', texto: 'Criar senha e entrar' }));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    erro.hidden = true;
    if (form.elements.senha.value !== form.elements.repetir.value) { erro.textContent = 'As duas senhas não são iguais.'; erro.hidden = false; return; }
    try { await api('POST', '/api/portal/senha', { codigo, senha: form.elements.senha.value }); iniciar(); } catch (err) { erro.textContent = err.message; erro.hidden = false; }
  });
  raiz.replaceChildren(h('section.portal-entrar', {}, form));
  form.elements.senha.focus();
}

// ---------- cálculos sobre as avaliações ----------
function idadeHoje(nasc) { return nasc ? idadeEm(nasc, hojeIso()) : null; }
function serie(avaliacoes, fn) { return avaliacoes.map((a) => ({ data: a.data, v: fn(a) })).filter((p) => p.v != null && Number.isFinite(p.v)); }
// % de gordura das dobras/bioimpedância ou das massas informadas pela nutricionista (antropometria.js)
const gorduraDe = (a) => {
  return enriquecerAvaliacao({ ...a, medidas: a.medidas || {} }, EU.paciente).pctGordura;
};

// gráfico de linha simples (SVG), com a meta tracejada quando houver
function grafico(pontos, { unidade = '', casas = 1, meta = null } = {}) {
  if (pontos.length < 2) return h('p.portal-vazio', { texto: pontos.length ? 'Com a próxima avaliação aparece o gráfico.' : 'Ainda sem dados.' });
  // desenha na largura real do cartão (texto legível no celular, sem encolher)
  const L = Math.max(300, Math.min(700, (raiz.clientWidth || 640) - 34)), A = L < 480 ? 200 : 230, m = { e: 40, d: 12, t: 22, b: 28 };
  const vals = pontos.map((p) => p.v).concat(meta != null ? [meta] : []);
  let min = Math.min(...vals), max = Math.max(...vals);
  const folga = (max - min) * 0.15 || 1; min -= folga; max += folga;
  const t0 = new Date(pontos[0].data).getTime(), t1 = new Date(pontos[pontos.length - 1].data).getTime() || t0 + 1;
  const x = (d) => m.e + ((new Date(d).getTime() - t0) / (t1 - t0 || 1)) * (L - m.e - m.d);
  const y = (v) => m.t + (1 - (v - min) / (max - min)) * (A - m.t - m.b);
  const el = svg('svg', { viewBox: `0 0 ${L} ${A}`, class: 'portal-grafico', role: 'img', 'aria-label': `Gráfico de ${pontos.length} medições, de ${fmtNum(pontos[0].v, casas)} a ${fmtNum(pontos[pontos.length - 1].v, casas)} ${unidade}` });
  for (let i = 0; i <= 3; i++) {
    const v = min + ((max - min) * i) / 3;
    el.append(svg('line', { x1: m.e, x2: L - m.d, y1: y(v), y2: y(v), stroke: 'currentColor', opacity: '.08' }));
    const t = svg('text', { x: m.e - 6, y: y(v) + 4, 'text-anchor': 'end' }); t.textContent = fmtNum(v, casas); el.append(t);
  }
  if (meta != null) {
    el.append(svg('line', { x1: m.e, x2: L - m.d, y1: y(meta), y2: y(meta), class: 'meta' }));
    const t = svg('text', { x: L - m.d, y: y(meta) - 6, 'text-anchor': 'end' }); t.textContent = `meta ${fmtNum(meta, casas)} ${unidade}`; el.append(t);
  }
  const d = pontos.map((p, i) => `${i ? 'L' : 'M'}${x(p.data).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  el.append(svg('path', { d: `${d} L${x(pontos[pontos.length - 1].data)},${A - m.b} L${x(pontos[0].data)},${A - m.b} Z`, class: 'area' }));
  el.append(svg('path', { d, class: 'linha' }));
  pontos.forEach((p, i) => {
    el.append(svg('circle', { cx: x(p.data), cy: y(p.v), r: 4.5, class: 'ponto' }));
    if (i === 0 || i === pontos.length - 1) {
      const t = svg('text', { x: x(p.data), y: y(p.v) - 10, 'text-anchor': i === 0 ? 'start' : 'end', class: 'valor' }); t.textContent = `${fmtNum(p.v, casas)} ${unidade}`; el.append(t);
    }
  });
  for (const [p, ancora] of [[pontos[0], 'start'], [pontos[pontos.length - 1], 'end']]) {
    const t = svg('text', { x: x(p.data), y: A - 8, 'text-anchor': ancora }); t.textContent = dataBR(p.data); el.append(t);
  }
  return el;
}

// ---------- abas ----------
function kpi(rotulo, valor, sub) { return h('div.portal-kpi', {}, h('span', { texto: rotulo }), h('b', { texto: valor }), sub || null); }
function variacaoDesde(delta, unidade, descerEhBom = true) {
  if (delta == null || Math.abs(delta) < 0.05) return h('small', { texto: 'sem variação' });
  const bom = descerEhBom ? delta < 0 : delta > 0;
  return h('small', {}, h(`span.${bom ? 'desceu' : 'subiu'}`, { texto: `${delta > 0 ? '+' : '−'}${fmtNum(Math.abs(delta), 1)} ${unidade}` }), ' desde o início');
}

function cartaoProximaConsulta() {
  const prox = (DADOS.consultas || []).filter((c) => c.data >= hojeIso() && ['agendada', 'confirmada'].includes(c.status)).sort((a, b) => (a.data + a.hora).localeCompare(b.data + b.hora))[0];
  if (!prox) return null;
  const [, mes, dia] = prox.data.split('-');
  const nomeMes = new Date(2000, Number(mes) - 1, 1).toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
  return h('section.portal-cartao', {},
    h('h2', { texto: 'Próxima consulta' }),
    h('div.portal-consulta', {},
      h('div.portal-data', {}, h('b', { texto: String(Number(dia)) }), h('small', { texto: nomeMes })),
      h('div', {}, h('b', { texto: dataLonga(prox.data).replace(/^./, (c) => c.toUpperCase()) }), h('small', { texto: `às ${prox.hora}${prox.tipo === 'online' ? ' · online' : ''}` })),
      prox.status === 'confirmada'
        ? h('span.portal-selo', { texto: '✓ Confirmada' })
        : h('button.btn.primario', {
          type: 'button', texto: 'Confirmar presença',
          onclick: async () => { try { await api('POST', `/api/portal/consultas/${prox.id}/confirmar`); prox.status = 'confirmada'; aviso('Presença confirmada. Até lá!'); desenhar(); } catch (e) { aviso(e.message); } },
        })));
}

function abaInicio() {
  const avs = DADOS.avaliacoes || [];
  const pesos = serie(avs, (a) => a.peso);
  const ult = avs[avs.length - 1];
  const imc = ult?.peso ? calcImc(ult.peso, ult.altura) : null;
  const classe = imc ? classificarImc(imc, idadeHoje(EU.paciente.data_nascimento)) : null;
  const gorduras = EU.compartilhar.composicao ? serie(avs, gorduraDe) : [];
  const cintura = EU.compartilhar.medidas ? serie(avs, (a) => a.medidas?.c_cintura) : [];
  const metaPeso = DADOS.metas?.peso;

  const kpis = [
    pesos.length ? kpi('Peso atual', `${fmtNum(pesos[pesos.length - 1].v, 1)} kg`, variacaoDesde(pesos.length > 1 ? pesos[pesos.length - 1].v - pesos[0].v : null, 'kg', !metaPeso || metaPeso < pesos[0].v)) : null,
    imc ? kpi('IMC', fmtNum(imc, 1), h('small', { texto: classe?.rotulo || '' })) : null,
    gorduras.length ? kpi('% de gordura', `${fmtNum(gorduras[gorduras.length - 1].v, 1)}%`, variacaoDesde(gorduras.length > 1 ? gorduras[gorduras.length - 1].v - gorduras[0].v : null, 'p.p.')) : null,
    cintura.length ? kpi('Cintura', `${fmtNum(cintura[cintura.length - 1].v, 1)} cm`, variacaoDesde(cintura.length > 1 ? cintura[cintura.length - 1].v - cintura[0].v : null, 'cm')) : null,
  ].filter(Boolean);

  // progresso da meta de peso: do primeiro peso até a meta
  let meta = null;
  if (metaPeso && pesos.length) {
    const ini = pesos[0].v, atual = pesos[pesos.length - 1].v;
    const pct = Math.max(0, Math.min(100, ((ini - atual) / (ini - metaPeso || 1)) * 100));
    meta = h('section.portal-cartao', {},
      h('h2', { texto: 'Minha meta' }),
      h('p', { style: 'margin:0' }, h('b', { texto: `${fmtNum(metaPeso, 1)} kg` }), DADOS.metas.prazo ? ` até ${dataBR(DADOS.metas.prazo)}` : ''),
      h('div.portal-meta-barra', { role: 'progressbar', 'aria-valuenow': Math.round(pct), 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i', { style: `width:${pct}%` })),
      h('div.portal-meta-linha', {}, h('span', { texto: `Início: ${fmtNum(ini, 1)} kg` }), h('b', { texto: `${Math.round(pct)}%` }), h('span', { texto: `Faltam ${fmtNum(Math.max(0, Math.abs(atual - metaPeso)), 1)} kg` })));
  }

  return [
    h('h1', { texto: `Olá, ${EU.paciente.primeiro_nome}!` }),
    h('p.portal-sub', { texto: ult ? `Última avaliação em ${dataBR(ult.data)}.` : 'Aqui você acompanha o seu tratamento nutricional.' }),
    kpis.length ? h('div.portal-grade', {}, kpis) : null,
    cartaoProximaConsulta(),
    meta,
    EU.compartilhar.evolucao && pesos.length > 1 ? h('section.portal-cartao', {}, h('h2', { texto: 'Evolução do peso' }), grafico(pesos, { unidade: 'kg', meta: metaPeso })) : null,
    contato(),
  ];
}

function abaEvolucao() {
  const avs = DADOS.avaliacoes || [];
  if (!avs.length) return [h('h1', { texto: 'Evolução' }), h('p.portal-vazio', { texto: 'Ainda não há avaliações registradas.' })];
  const c = EU.compartilhar;
  const linhas = [...avs].reverse();
  return [
    h('h1', { texto: 'Minha evolução' }),
    h('p.portal-sub', { texto: `${avs.length} avaliação(ões) desde ${dataBR(avs[0].data)}.` }),
    c.evolucao ? h('section.portal-cartao', {}, h('h2', { texto: 'Peso (kg)' }), grafico(serie(avs, (a) => a.peso), { unidade: 'kg', meta: DADOS.metas?.peso })) : null,
    c.evolucao ? h('section.portal-cartao', {}, h('h2', { texto: 'IMC' }), grafico(serie(avs, (a) => (a.peso ? calcImc(a.peso, a.altura) : null)), { casas: 1 })) : null,
    c.composicao ? h('section.portal-cartao', {}, h('h2', { texto: '% de gordura' }), grafico(serie(avs, gorduraDe), { unidade: '%', meta: DADOS.metas?.gordura })) : null,
    c.medidas ? h('section.portal-cartao', {}, h('h2', { texto: 'Cintura (cm)' }), grafico(serie(avs, (a) => a.medidas?.c_cintura), { unidade: 'cm', meta: DADOS.metas?.cintura })) : null,
    h('section.portal-cartao', {},
      h('h2', { texto: 'Histórico' }),
      h('div.portal-rolagem', {}, h('table.portal-tabela', {},
        h('thead', {}, h('tr', {}, h('th', { texto: 'Data' }), c.evolucao ? [h('th', { texto: 'Peso' }), h('th', { texto: 'IMC' })] : null, c.composicao ? h('th', { texto: '% gord.' }) : null, c.medidas ? [h('th', { texto: 'Cintura' }), h('th', { texto: 'Quadril' })] : null)),
        h('tbody', {}, linhas.map((a) => h('tr', {},
          h('td', { texto: dataBR(a.data) }),
          c.evolucao ? [h('td', { texto: a.peso ? `${fmtNum(a.peso, 1)} kg` : '—' }), h('td', { texto: a.peso ? fmtNum(calcImc(a.peso, a.altura), 1) : '—' })] : null,
          c.composicao ? h('td', { texto: gorduraDe(a) != null ? `${fmtNum(gorduraDe(a), 1)}%` : '—' }) : null,
          c.medidas ? [h('td', { texto: a.medidas?.c_cintura ? `${fmtNum(a.medidas.c_cintura, 1)} cm` : '—' }), h('td', { texto: a.medidas?.c_quadril ? `${fmtNum(a.medidas.c_quadril, 1)} cm` : '—' })] : null)))))),
  ];
}

function abaPlano() {
  const p = DADOS.plano;
  if (!p) return [h('h1', { texto: 'Plano alimentar' }), h('p.portal-vazio', { texto: 'Seu plano alimentar aparece aqui quando a nutricionista liberar.' })];
  return [
    h('h1', { texto: p.titulo }),
    h('p.portal-sub', {}, `Plano de ${dataBR(p.data)}. `, h('button.portal-link.portal-sem-impressao', { type: 'button', texto: 'Imprimir / salvar em PDF', onclick: () => window.print() })),
    (p.dias?.length >= 2 ? p.dias : [{ nome: null, refeicoes: p.refeicoes }]).map((dia) => [dia.nome ? h('h2.portal-dia', { texto: dia.nome }) : null,
    dia.refeicoes.map((r) => {
      // opções da refeição (Opção 1, Opção 2…): a pessoa escolhe uma; sem opções, a lista de sempre
      const ops = [{ nome: r.opcao_nome || '', itens: r.itens || [] }, ...(Array.isArray(r.opcoes) ? r.opcoes : [])].filter((o) => o.itens?.length);
      const lista = (itens) => h('ul.portal-itens', {}, itens.map((it) => h('li', {},
        h('span', {}, h('b', { texto: it.nome || 'Item' }), it.medida || it.qtd ? h('small', { texto: ` — ${[it.medida, it.qtd ? `${fmtNum(Number(it.qtd), 0)} g` : null].filter(Boolean).join(' · ')}` }) : null),
        it.subs ? h('span.subs', { texto: `⇄ ${it.subs}` }) : null)));
      return h('section.portal-cartao', {}, h('div.portal-refeicao', {},
        h('h3', {}, r.nome || 'Refeição', r.horario ? h('span', { texto: r.horario }) : null),
        ops.length > 1 ? h('p.portal-opcoes-aviso', { texto: `Escolha uma das ${ops.length} opções.` }) : null,
        ...(ops.length > 1
          ? ops.map((o, j) => h('div.portal-opcao', {}, h('h4', { texto: `Opção ${j + 1}${o.nome?.trim() ? ` — ${o.nome.trim()}` : ''}` }), lista(o.itens)))
          : [lista(ops[0]?.itens || [])]),
        r.obs ? h('p.portal-obs', { texto: r.obs }) : null));
    })]),
    p.observacoes ? h('section.portal-cartao', {}, h('h2', { texto: 'Orientações' }), h('div.portal-obs', { texto: p.observacoes })) : null,
  ];
}

function abaConsultas() {
  const lista = DADOS.consultas || [];
  const hoje = hojeIso();
  const proximas = lista.filter((c) => c.data >= hoje && c.status !== 'cancelada').sort((a, b) => (a.data + a.hora).localeCompare(b.data + b.hora));
  const anteriores = lista.filter((c) => c.data < hoje);
  const ROT = { agendada: 'Agendada', confirmada: 'Confirmada', realizada: 'Realizada', faltou: 'Faltou', cancelada: 'Cancelada' };
  return [
    h('h1', { texto: 'Consultas' }),
    cartaoProximaConsulta() || h('p.portal-sub', { texto: 'Nenhuma consulta marcada. Fale com a sua nutricionista para agendar.' }),
    proximas.length > 1 ? h('section.portal-cartao', {}, h('h2', { texto: 'Próximas' }), h('ul.portal-lista', {}, proximas.slice(1).map((c) => h('li', {}, h('span', { texto: `${dataBR(c.data)} às ${c.hora}` }), h('small', { texto: ROT[c.status] }))))) : null,
    anteriores.length ? h('section.portal-cartao', {}, h('h2', { texto: 'Anteriores' }), h('ul.portal-lista', {}, anteriores.map((c) => h('li', {}, h('span', { texto: `${dataBR(c.data)} às ${c.hora}` }), h('small', { texto: ROT[c.status] }))))) : null,
    contato(),
  ];
}

function abaExames() {
  const exames = DADOS.exames || [];
  if (!exames.length) return [h('h1', { texto: 'Exames' }), h('p.portal-vazio', { texto: 'Nenhum exame registrado.' })];
  const ult = exames[exames.length - 1];
  const v = comCalculados(ult.valores);
  const grupos = CATALOGO_EXAMES.map((g) => ({ g, itens: g.itens.filter((it) => v[it.id] != null) })).filter((x) => x.itens.length);
  return [
    h('h1', { texto: 'Exames' }),
    h('p.portal-sub', { texto: `Resultados de ${dataBR(ult.data)}${ult.laboratorio ? ` · ${ult.laboratorio}` : ''}. Converse com a sua nutricionista sobre o que significam.` }),
    h('section.portal-cartao', {}, grupos.map(({ g, itens }) => h('div.portal-exame-grupo', {},
      h('h3', { texto: g.titulo }),
      itens.map((it) => {
        const faixa = faixaDe(it, EU.paciente.sexo);
        const st = statusDe(v[it.id], faixa);
        return h('div.portal-exame', {},
          h('span', { texto: it.nome }),
          h(`b.${st || ''}`, { texto: `${fmtNum(v[it.id])}${it.un ? ` ${it.un}` : ''}` }),
          faixa ? h('small', { texto: `Referência ideal: ${faixa.texto}${it.un ? ` ${it.un}` : ''}${st === 'ideal' ? ' · dentro' : st ? ' · fora' : ''}` }) : null);
      })))),
  ];
}

function contato() {
  const c = EU.consultorio;
  const zap = String(c.whatsapp || '').replace(/\D/g, '');
  if (!zap && !c.email) return null;
  return h('section.portal-cartao.portal-sem-impressao', {},
    h('h2', { texto: 'Falar com a nutricionista' }),
    h('div.acoes', {},
      zap ? h('a.btn', { href: `https://wa.me/${zap.length <= 11 ? `55${zap}` : zap}`, target: '_blank', rel: 'noopener' }, icone('whatsapp', 17), 'WhatsApp') : null,
      c.email ? h('a.btn', { href: `mailto:${c.email}` }, icone('email', 17), 'E-mail') : null));
}

function abaConta() {
  const erro = h('p.portal-erro', { hidden: true });
  const form = h('form.portal-cartao', { novalidate: true },
    h('h2', { texto: 'Trocar senha' }),
    h('div', { style: 'display:grid;gap:12px' },
      h('label', {}, 'Senha atual', campoSenha('atual', 'current-password')),
      h('label', {}, 'Nova senha', campoSenha('nova', 'new-password'))),
    erro,
    h('div.acoes', { style: 'margin-top:12px' }, h('button.btn.primario', { type: 'submit', texto: 'Salvar senha' })));
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); erro.hidden = true;
    try { await api('PUT', '/api/portal/senha', { atual: form.elements.atual.value, nova: form.elements.nova.value }); form.reset(); aviso('Senha trocada.'); } catch (err) { erro.textContent = err.message; erro.hidden = false; }
  });
  return [
    h('h1', { texto: 'Minha conta' }),
    h('p.portal-sub', { texto: EU.email }),
    form,
    h('section.portal-cartao', {}, h('button.btn', { type: 'button', texto: 'Sair', onclick: async () => { await api('POST', '/api/portal/sair').catch(() => {}); telaEntrar('Você saiu. Até logo!'); } })),
    h('p.portal-sub', { texto: 'Os seus dados são cuidados pela sua nutricionista. Para corrigir ou apagar alguma informação, fale com ela.' }),
  ];
}

const ABAS = [
  ['inicio', 'Início', 'inicio', () => true, abaInicio],
  ['evolucao', 'Evolução', 'evolucao', (c) => c.evolucao || c.medidas || c.composicao, abaEvolucao],
  ['plano', 'Plano', 'talheres', (c) => c.plano, abaPlano],
  ['consultas', 'Consultas', 'calendario', (c) => c.consultas, abaConsultas],
  ['exames', 'Exames', 'frasco', (c) => c.exames, abaExames],
];

function desenhar() {
  const abas = ABAS.filter(([, , , pode]) => pode(EU.compartilhar));
  if (abaAtual !== 'conta' && !abas.some(([id]) => id === abaAtual)) abaAtual = 'inicio';
  abasEl.replaceChildren(...abas.map(([id, rotulo, ic]) => h('button', {
    type: 'button', 'aria-current': id === abaAtual ? 'page' : null,
    onclick: () => { abaAtual = id; desenhar(); window.scrollTo(0, 0); },
  }, icone(ic, 20), rotulo)));
  abasEl.hidden = abas.length < 2;
  const fn = abaAtual === 'conta' ? abaConta : abas.find(([id]) => id === abaAtual)[4];
  raiz.replaceChildren(...fn().flat(Infinity).filter(Boolean));
}

// ---------- início ----------
// antes do login: nome, logo e cor do consultório do endereço acessado (ana.ervo.com.br)
async function marcaPublica() {
  try {
    const info = await fetch('/api/publico/consultorio', { cache: 'no-store' }).then((r) => r.json());
    const c = info.consultorio;
    if (!c) return;
    document.getElementById('portal-consultorio').textContent = c.nome;
    document.getElementById('portal-nutri').textContent = c.nutricionista || '';
    if (c.cor && /^#[0-9a-f]{6}$/i.test(c.cor)) document.body.style.setProperty('--cor-consultorio', c.cor);
    if (c.tem_logo) {
      const img = document.getElementById('portal-logo');
      img.src = `/api/publico/logo?v=${c.logo_versao || 1}`; img.hidden = false;
      document.getElementById('portal-marca-icone').hidden = true;
    }
  } catch { /* sem identidade: usa a padrão */ }
}

async function iniciar() {
  const codigo = location.hash.match(/^#codigo=([A-Za-z0-9_-]+)$/)?.[1];
  if (codigo) { marcaPublica(); return telaCriarSenha(codigo); }
  try {
    [EU, DADOS] = [await api('GET', '/api/portal/eu'), null];
    DADOS = await api('GET', '/api/portal/dados');
  } catch (e) {
    if (e.status === 401) { marcaPublica(); return telaEntrar(); }
    raiz.replaceChildren(h('p.portal-vazio', { texto: 'Não foi possível carregar agora. Tente de novo em instantes.' }));
    return;
  }
  // identidade do consultório
  const c = EU.consultorio;
  document.getElementById('portal-consultorio').textContent = c.nome || 'Meu acompanhamento';
  document.getElementById('portal-nutri').textContent = [c.nutricionista, c.crn ? `CRN ${c.crn}` : null].filter(Boolean).join(' · ');
  if (c.cor && /^#[0-9a-f]{6}$/i.test(c.cor)) document.body.style.setProperty('--cor-consultorio', c.cor);
  if (c.tem_logo) {
    const img = document.getElementById('portal-logo');
    img.src = `/api/portal/logo?v=${c.logo_versao || 1}`; img.hidden = false;
    document.getElementById('portal-marca-icone').hidden = true;
  }
  const btnConta = document.getElementById('portal-btn-conta');
  btnConta.hidden = false;
  btnConta.onclick = () => { abaAtual = 'conta'; desenhar(); };
  document.title = `${EU.paciente.primeiro_nome} · ${c.nome || 'Meu acompanhamento'}`;
  desenhar();
}

for (const el of document.querySelectorAll('[data-ic]')) el.append(icone(el.dataset.ic, 20));
iniciar();
