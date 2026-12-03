// Questionários validados com pontuação automática. As aplicações ficam no documento "questionarios" do paciente
// e aparecem na Anamnese e na linha do tempo da Evolução.
// Só instrumentos de uso livre na prática clínica; os que exigem licença (PSQI, TFEQ, ECAP…) podem ser montados
// pela nutricionista como formulário próprio em Modelos › Anamnese, se ela tiver a licença.

const NIVEL_Q = { ok: 'Dentro do esperado', atencao: 'Atenção', alerta: 'Rastreamento positivo' };

const QUESTIONARIOS = [
  {
    id: 'bristol', nome: 'Escala de Bristol (fezes)', curto: 'Bristol',
    descricao: 'Formato das fezes na maior parte das vezes, nos últimos 7 dias, e frequência das evacuações.',
    fonte: 'Lewis & Heaton, 1997 (Bristol Stool Form Scale).',
    perguntas: [
      { id: 'tipo', texto: 'Qual tipo se parece mais com as fezes na maior parte das vezes?', tipo: 'escolha', opcoes: [
        [1, 'Tipo 1 — caroços duros e separados (difícil de evacuar)'],
        [2, 'Tipo 2 — formato de salsicha, mas com caroços'],
        [3, 'Tipo 3 — salsicha com rachaduras na superfície'],
        [4, 'Tipo 4 — salsicha ou cobra, lisa e macia'],
        [5, 'Tipo 5 — pedaços macios com bordas definidas'],
        [6, 'Tipo 6 — pedaços fofos e pastosos, bordas irregulares'],
        [7, 'Tipo 7 — aquosa, sem pedaços sólidos'],
      ] },
      { id: 'vezes', texto: 'Evacuações por semana', tipo: 'numero', min: 0, max: 50 },
      { id: 'esforco', texto: 'Precisa fazer força ou tem sensação de evacuação incompleta?', tipo: 'simnao' },
    ],
    pontuar: (r) => {
      const t = Number(r.tipo);
      if (!t) return null;
      const freq = r.vezes != null && r.vezes !== '' ? Number(r.vezes) : null;
      const constip = t <= 2 || (freq != null && freq < 3) || r.esforco === true;
      const nivel = t >= 6 ? 'alerta' : constip ? 'alerta' : t === 5 ? 'atencao' : 'ok';
      const texto = t <= 2 ? 'Fezes de trânsito lento: sugere constipação'
        : t >= 6 ? 'Fezes amolecidas/aquosas: sugere trânsito acelerado ou diarreia'
          : t === 5 ? 'Limítrofe: pode faltar fibra' : 'Formato normal';
      return { pontos: t, rotulo: `Tipo ${t}`, nivel, texto: `${texto}${freq != null ? ` · ${fmtNum(freq, 0)}x/semana${freq < 3 ? ' (menos de 3: constipação)' : ''}` : ''}${r.esforco ? ' · com esforço' : ''}.` };
    },
  },
  {
    id: 'scoff', nome: 'SCOFF (rastreamento de transtorno alimentar)', curto: 'SCOFF',
    descricao: 'Cinco perguntas de sim ou não. Não é diagnóstico: um resultado positivo indica avaliar melhor e, se for o caso, encaminhar.',
    fonte: 'Morgan, Reid & Lacey, BMJ 1999; versão em português validada no Brasil.',
    perguntas: [
      { id: 's', texto: 'Você provoca vômito porque se sente desconfortavelmente cheio(a)?', tipo: 'simnao' },
      { id: 'c', texto: 'Você se preocupa por ter perdido o controle sobre o quanto come?', tipo: 'simnao' },
      { id: 'o', texto: 'Você perdeu recentemente mais de 6 kg em um período de 3 meses?', tipo: 'simnao' },
      { id: 'f', texto: 'Você se acha gordo(a) mesmo quando os outros dizem que você está magro(a)?', tipo: 'simnao' },
      { id: 'f2', texto: 'Você diria que a comida domina a sua vida?', tipo: 'simnao' },
    ],
    pontuar: (r) => {
      const ids = ['s', 'c', 'o', 'f', 'f2'];
      if (ids.some((k) => typeof r[k] !== 'boolean')) return null;
      const n = ids.filter((k) => r[k]).length;
      return { pontos: n, rotulo: `${n} de 5`, nivel: n >= 2 ? 'alerta' : n === 1 ? 'atencao' : 'ok',
        texto: n >= 2 ? 'Positivo (2 ou mais "sim"): investigar transtorno alimentar e considerar encaminhamento.' : 'Negativo (menos de 2 "sim").' };
    },
  },
  {
    id: 'sarcf', nome: 'SARC-F / SARC-CalF (risco de sarcopenia)', curto: 'SARC-F',
    descricao: 'Para idosos. Cinco perguntas sobre força e mobilidade; a circunferência da panturrilha (opcional) aumenta a precisão (SARC-CalF).',
    fonte: 'Malmstrom & Morley, 2013; SARC-CalF: Barbosa-Silva et al., 2016 (validado no Brasil).',
    perguntas: [
      { id: 'forca', texto: 'Qual a dificuldade para levantar e carregar 4,5 kg?', tipo: 'escolha', opcoes: [[0, 'Nenhuma'], [1, 'Alguma'], [2, 'Muita ou não consegue']] },
      { id: 'andar', texto: 'Qual a dificuldade para atravessar um cômodo andando?', tipo: 'escolha', opcoes: [[0, 'Nenhuma'], [1, 'Alguma'], [2, 'Muita, usa apoio ou não consegue']] },
      { id: 'levantar', texto: 'Qual a dificuldade para levantar de uma cadeira ou cama?', tipo: 'escolha', opcoes: [[0, 'Nenhuma'], [1, 'Alguma'], [2, 'Muita ou não consegue sem ajuda']] },
      { id: 'escada', texto: 'Qual a dificuldade para subir um lance de escada de 10 degraus?', tipo: 'escolha', opcoes: [[0, 'Nenhuma'], [1, 'Alguma'], [2, 'Muita ou não consegue']] },
      { id: 'quedas', texto: 'Quantas vezes caiu no último ano?', tipo: 'escolha', opcoes: [[0, 'Nenhuma'], [1, '1 a 3 quedas'], [2, '4 ou mais']] },
      { id: 'panturrilha', texto: 'Circunferência da panturrilha (cm) — opcional', tipo: 'numero', min: 15, max: 70, opcional: true },
    ],
    pontuar: (r, { sexo } = {}) => {
      const ids = ['forca', 'andar', 'levantar', 'escada', 'quedas'];
      if (ids.some((k) => r[k] == null || r[k] === '')) return null;
      const sarcf = ids.reduce((s, k) => s + Number(r[k]), 0);
      const pant = Number(r.panturrilha) > 0 ? Number(r.panturrilha) : null;
      if (pant && ['M', 'F'].includes(sexo)) {
        const baixa = pant <= (sexo === 'M' ? 34 : 33);
        const total = sarcf + (baixa ? 10 : 0);
        return { pontos: total, rotulo: `SARC-CalF ${total}`, nivel: total >= 11 ? 'alerta' : 'ok',
          texto: `${total >= 11 ? 'Positivo (11 ou mais): risco de sarcopenia — avaliar força de preensão e massa muscular.' : 'Negativo (menos de 11).'} SARC-F ${sarcf}; panturrilha ${fmtNum(pant, 1)} cm${baixa ? ' (reduzida)' : ''}.` };
      }
      return { pontos: sarcf, rotulo: `SARC-F ${sarcf}`, nivel: sarcf >= 4 ? 'alerta' : 'ok',
        texto: sarcf >= 4 ? 'Positivo (4 ou mais): risco de sarcopenia — avaliar força de preensão e massa muscular.' : 'Negativo (menos de 4). Informe a panturrilha para o SARC-CalF, mais sensível.' };
    },
  },
  {
    id: 'fome', nome: 'Fome e saciedade (escala de 0 a 10)', curto: 'Fome/saciedade',
    descricao: 'Escala visual analógica adaptada para notas de 0 a 10. Útil para acompanhar a resposta ao plano entre consultas.',
    fonte: 'Flint et al., 2000 (escalas visuais analógicas de apetite), adaptada.',
    perguntas: [
      { id: 'fome', texto: 'Fome ao longo do dia (0 = nenhuma, 10 = extrema)', tipo: 'escala' },
      { id: 'saciedade', texto: 'Saciedade depois das refeições (0 = nenhuma, 10 = totalmente satisfeito)', tipo: 'escala' },
      { id: 'doce', texto: 'Vontade de comer doces (0 = nenhuma, 10 = muito forte)', tipo: 'escala' },
      { id: 'beliscar', texto: 'Vontade de beliscar entre as refeições (0 = nenhuma, 10 = muito forte)', tipo: 'escala' },
    ],
    pontuar: (r) => {
      const ids = ['fome', 'saciedade', 'doce', 'beliscar'];
      if (ids.some((k) => r[k] == null || r[k] === '')) return null;
      const [fome, sac, doce, bel] = ids.map((k) => Number(r[k]));
      const alto = fome >= 7 || sac <= 3 || doce >= 7 || bel >= 7;
      return { pontos: fome, rotulo: `Fome ${fome} · Saciedade ${sac}`, nivel: alto ? 'atencao' : 'ok',
        texto: `Fome ${fome}/10, saciedade ${sac}/10, doces ${doce}/10, beliscar ${bel}/10.${alto ? ' Rever distribuição das refeições, fibras e proteína.' : ''}` };
    },
  },
];
const questionarioPorId = (id) => QUESTIONARIOS.find((q) => q.id === id);

const idAplicacao = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function lerQuestionarios(pacienteId) {
  const doc = await api('GET', `/api/pacientes/${pacienteId}/doc/questionarios`);
  return { versao: doc.versao ?? null, aplicacoes: Array.isArray(doc.dados?.aplicacoes) ? doc.dados.aplicacoes : [] };
}

// Cartão na aba Anamnese: último resultado de cada questionário e o histórico
async function cartaoQuestionarios(paciente) {
  const cartao = h('section.cartao.cartao-questionarios', {}, h('p.sub', { texto: 'Carregando questionários…' }));
  const desenhar = async () => {
    const { aplicacoes } = await lerQuestionarios(paciente.id);
    const ordenadas = [...aplicacoes].sort((a, b) => b.data.localeCompare(a.data) || b.id.localeCompare(a.id));
    cartao.replaceChildren(
      h('div.topo-bloco', {},
        h('div', {}, h('h2', { texto: '📋 Questionários' }), h('p.sub.mini', { texto: 'Instrumentos validados com pontuação automática.' })),
        h('button.btn.btn-mini', { type: 'button', onclick: () => aplicarQuestionario(paciente, null, desenhar) }, icone('mais', 15), 'Aplicar questionário')),
      ordenadas.length ? h('ul.lista-questionarios', {}, ordenadas.map((a) => {
        const q = questionarioPorId(a.q);
        if (!q) return null;
        return h(`li.nivel-${a.resultado?.nivel || 'ok'}`, {},
          h('button.link-tendencia', { type: 'button', onclick: () => aplicarQuestionario(paciente, a, desenhar) },
            h('span.icone-tendencia', { texto: a.resultado?.nivel === 'alerta' ? '⚠' : a.resultado?.nivel === 'atencao' ? '•' : '✓' }),
            h('b', { texto: `${q.curto}: ${a.resultado?.rotulo || '—'}` }),
            h('small', { texto: `${dataBR(a.data)} · ${a.resultado?.texto || ''}` })));
      })) : h('p.sub.mini', { texto: 'Nenhum questionário aplicado ainda: Bristol, SCOFF, SARC-F e fome/saciedade.' }));
  };
  desenhar().catch((e) => cartao.replaceChildren(h('p.erro', { texto: e.message })));
  return cartao;
}

// Gaveta: escolhe o questionário (ou abre uma aplicação existente), responde e salva
function aplicarQuestionario(paciente, aplicacao, aoSalvar) {
  if (!aplicacao) {
    const fechar = abrirGaveta(h('div', {},
      h('p.sub.mini', { texto: paciente.nome }),
      h('h2.titulo-detalhe', { texto: 'Aplicar questionário' }),
      h('div.lista-escolha-receita', {}, QUESTIONARIOS.map((q) => h('button.item-escolha-receita', {
        type: 'button', onclick: () => { fechar(); formQuestionario(paciente, q, null, aoSalvar); },
      }, h('b', { texto: q.nome }), h('small', { texto: q.descricao })))),
      h('p.sub.mini.margem-topo', { texto: 'Precisa de outro instrumento (PSQI, TFEQ, ECAP…)? Eles exigem licença de uso: se você tiver, monte-o como seção própria em Modelos › Anamnese.' })));
    return;
  }
  formQuestionario(paciente, questionarioPorId(aplicacao.q), aplicacao, aoSalvar);
}

function formQuestionario(paciente, q, aplicacao, aoSalvar) {
  const resp = { ...(aplicacao?.respostas || {}) };
  const campoData = h('input', { type: 'date', value: aplicacao?.data || hojeIso() });
  const resultado = h('div.resultado-questionario', { 'aria-live': 'polite' });
  const erro = h('p.erro', { hidden: true });
  const atualizar = () => {
    const r = q.pontuar(resp, { sexo: paciente.sexo });
    resultado.className = `resultado-questionario${r ? ` nivel-${r.nivel}` : ''}`;
    resultado.replaceChildren(...(r ? [h('b', { texto: `${r.rotulo} · ${NIVEL_Q[r.nivel]}` }), h('p', { texto: r.texto })]
      : [h('small.sub', { texto: 'Responda as perguntas para ver o resultado.' })]));
  };

  const pergunta = (p) => {
    let campo;
    if (p.tipo === 'escolha') {
      campo = h('div.opcoes-questao', { role: 'radiogroup' }, p.opcoes.map(([valor, rotulo]) => {
        const rd = h('input', { type: 'radio', name: `q-${p.id}`, value: String(valor), checked: String(resp[p.id]) === String(valor) });
        rd.addEventListener('change', () => { resp[p.id] = valor; atualizar(); });
        return h('label.opcao-questao', {}, rd, rotulo);
      }));
    } else if (p.tipo === 'simnao') {
      campo = h('div.opcoes-questao.simnao', { role: 'radiogroup' }, [[true, 'Sim'], [false, 'Não']].map(([valor, rotulo]) => {
        const rd = h('input', { type: 'radio', name: `q-${p.id}`, checked: resp[p.id] === valor });
        rd.addEventListener('change', () => { resp[p.id] = valor; atualizar(); });
        return h('label.opcao-questao', {}, rd, rotulo);
      }));
    } else if (p.tipo === 'escala') {
      campo = h('div.escala-questao', { role: 'radiogroup', 'aria-label': p.texto });
      const desenharEscala = () => campo.replaceChildren(...Array.from({ length: 11 }, (_, n) => h(`button.nota-escala${resp[p.id] === n ? '.ativa' : ''}`, {
        type: 'button', role: 'radio', 'aria-checked': String(resp[p.id] === n), texto: String(n),
        onclick: () => { resp[p.id] = n; desenharEscala(); atualizar(); },
      })));
      desenharEscala();
    } else {
      const inp = h('input', { inputmode: 'decimal', value: resp[p.id] ?? '', 'aria-label': p.texto });
      inp.addEventListener('input', () => { const n = lerNumero(inp.value); resp[p.id] = n == null || Number.isNaN(n) ? '' : n; atualizar(); });
      campo = h('span.mini-campo', {}, inp);
    }
    return h('div.pergunta-questao', {}, h('p', { texto: p.texto }), campo);
  };

  const form = h('form.form-questionario', { novalidate: true },
    h('p.sub.mini', { texto: paciente.nome }),
    h('h2.titulo-detalhe', { texto: q.nome }),
    h('p.sub', { texto: q.descricao }),
    h('div.campos', {}, h('label', {}, 'Data', campoData)),
    q.perguntas.map(pergunta),
    resultado,
    h('p.sub.mini', { texto: `Referência: ${q.fonte}` }),
    erro,
    h('div.acoes.fim', {},
      aplicacao ? h('button.btn.perigo', {
        type: 'button', texto: 'Excluir', onclick: async () => {
          if (!confirm('Excluir esta aplicação do questionário?')) return;
          try { await gravarAplicacao(paciente.id, (lista) => lista.filter((x) => x.id !== aplicacao.id)); fechar(); aviso('Questionário excluído.'); aoSalvar?.(); } catch (e) { aviso(e.message); }
        },
      }) : null,
      h('span.espaco'),
      h('button.btn', { type: 'button', 'data-fechar': true, texto: 'Cancelar' }),
      h('button.btn.primario', { type: 'submit', texto: 'Salvar' })));
  const fechar = abrirGaveta(form);
  atualizar();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    erro.hidden = true;
    const r = q.pontuar(resp, { sexo: paciente.sexo });
    if (!r) { erro.textContent = 'Responda todas as perguntas obrigatórias.'; erro.hidden = false; return; }
    const item = { id: aplicacao?.id || idAplicacao(), q: q.id, data: campoData.value || hojeIso(), respostas: resp, resultado: r };
    try {
      await gravarAplicacao(paciente.id, (lista) => [...lista.filter((x) => x.id !== item.id), item]);
      fechar(); aviso('Questionário salvo.'); aoSalvar?.();
    } catch (err) { erro.textContent = err.message; erro.hidden = false; }
  });
}

// lê, altera e grava com a versão (se outra pessoa salvou no meio, tenta de novo uma vez com a versão nova)
async function gravarAplicacao(pacienteId, alterar) {
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    const { versao, aplicacoes } = await lerQuestionarios(pacienteId);
    try {
      return await api('PUT', `/api/pacientes/${pacienteId}/doc/questionarios`, { dados: { aplicacoes: alterar(aplicacoes).slice(-300) }, versao });
    } catch (e) {
      if (!e.dados?.conflito || tentativa) throw e;
    }
  }
}
