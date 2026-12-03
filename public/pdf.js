// PDFs: dados do consultório (cabeçalho), relatório de acompanhamento e plano alimentar.
// O PDF é gerado pelo próprio navegador (Imprimir › Salvar como PDF), a partir de folhas A4 em HTML.

const COR_PADRAO = '#a07a2c'; // dourado da logo

let consultorioCache = null;
async function dadosConsultorio(forcar) {
  if (!consultorioCache || forcar) consultorioCache = await api('GET', '/api/consultorio');
  return consultorioCache;
}

// ---------- Logo: recorta a margem branca/transparente antes de salvar ----------

async function recortarLogo(arquivo) {
  const url = URL.createObjectURL(arquivo);
  try {
    const img = await new Promise((ok, falha) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => falha(new Error('Não foi possível ler a imagem.'));
      i.src = url;
    });
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
    let x0 = width, y0 = height, x1 = -1, y1 = -1;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        const fundo = data[i + 3] < 16 || (data[i] > 240 && data[i + 1] > 240 && data[i + 2] > 240);
        if (!fundo) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      }
    }
    if (x1 < 0) return arquivo; // imagem toda branca: mantém como está
    const m = Math.round(Math.max(x1 - x0, y1 - y0) * 0.03);
    x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m);
    x1 = Math.min(width - 1, x1 + m); y1 = Math.min(height - 1, y1 + m);
    const escala = Math.min(1, 900 / Math.max(x1 - x0, y1 - y0));
    const out = document.createElement('canvas');
    out.width = Math.round((x1 - x0 + 1) * escala);
    out.height = Math.round((y1 - y0 + 1) * escala);
    out.getContext('2d').drawImage(c, x0, y0, x1 - x0 + 1, y1 - y0 + 1, 0, 0, out.width, out.height);
    return (await new Promise((ok) => out.toBlob(ok, 'image/png'))) || arquivo; // toBlob devolve null se falhar
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ---------- Cabeçalho e rodapé das folhas ----------

function cabecalhoPdf(cfg, { compacto = false } = {}) {
  const logo = cfg.tem_logo ? h('img.logo-pdf', { src: `/api/consultorio/logo?v=${cfg.logo_versao}`, alt: 'Logo' }) : null;
  const contatos = [
    cfg.telefone && ['☎', cfg.telefone],
    cfg.whatsapp && ['WhatsApp', cfg.whatsapp],
    cfg.email && ['✉', cfg.email],
    cfg.endereco && ['⌂', cfg.endereco],
    cfg.instagram && ['@', cfg.instagram.replace(/^@/, '')],
    cfg.site && ['⊕', cfg.site],
  ].filter(Boolean);
  const profissional = h('div.profissional-pdf', {},
    cfg.nome_consultorio ? h('div.nome-consultorio-pdf', { texto: cfg.nome_consultorio }) : null,
    h('div', {},
      h('span', { texto: cfg.nutricionista || '[Nome da nutricionista]' }),
      ' · ',
      h('b.crn-pdf', { texto: cfg.crn || 'CRN não informado' })),
    cfg.especializacao ? h('div.especializacao-pdf', { texto: cfg.especializacao }) : null);

  if (compacto) {
    return h('header.cabecalho-pdf.compacto', {},
      h('div.marca-pdf', {}, logo, profissional));
  }
  return h('header.cabecalho-pdf', {},
    h('div.marca-pdf', {}, logo, profissional),
    contatos.length ? h('div.contatos-pdf', {}, contatos.map(([i, t]) => h('div', {}, h('span.icone-contato', { texto: i }), t))) : null);
}

// Prévia do cabeçalho (Dados do consultório e "Deixe-nos te conhecer melhor"): o topo de uma folha no tamanho real do
// PDF (210 mm), reduzido para caber no espaço. Espremido numa caixa estreita, o cabeçalho quebrava e se sobrepunha,
// e a prévia não mostrava como o PDF sai de verdade.
const LARGURA_FOLHA_PX = (210 * 96) / 25.4;
function folhaPreviaCabecalho(cfg, cor) {
  const folha = h('div.folha-pdf.previa', {}, cabecalhoPdf(cfg),
    h('div.titulo-documento', {}, h('h1', { texto: 'Relatório de acompanhamento nutricional' }), h('span', { texto: `Emitido em ${hojeBR()}` })));
  folha.style.setProperty('--marca', cor);
  return folha;
}
// caixa que reduz a folha à largura disponível (e acompanha quando a tela muda de tamanho)
function previaReduzida() {
  const caixa = h('div.folha-reduzida');
  const ajustar = () => {
    const folha = caixa.firstElementChild;
    if (folha && caixa.clientWidth) folha.style.zoom = String(Math.min(1, caixa.clientWidth / LARGURA_FOLHA_PX));
  };
  new ResizeObserver(ajustar).observe(caixa);
  return { el: caixa, mostrar: (folha) => { caixa.replaceChildren(folha); ajustar(); } };
}

// Assinatura (180 approval-signoff): "Revisado e aprovado" com nome, CRN e data
function assinaturaPdf(cfg, nota, { aprovado = false } = {}) {
  return h('footer.rodape-pdf', {},
    h('div.nota-pdf', {}, nota || '', cfg.sem_marca ? null : h('span.gerado-por', { texto: 'Gerado pelo Ervo' })),
    h('div.assinatura-pdf', {},
      aprovado ? h('small.aprovado-pdf', { texto: `Revisado e aprovado em ${hojeBR()}` }) : null,
      h('div.linha-assinatura', { texto: cfg.nutricionista || '[Nome da nutricionista]' }),
      h('small', { texto: `Nutricionista${cfg.crn ? ` · ${cfg.crn}` : ' · [CRN]'}` })));
}

// Período do relatório (030): data de corte em ISO, ou null para "tudo"
function cortePeriodo(meses) {
  if (!meses) return null;
  const d = new Date();
  d.setMonth(d.getMonth() - meses);
  return isoData(d); // data local (toISOString é UTC: depois das 21h em Brasília viraria o dia seguinte)
}

function secaoPdf(icone, titulo, ...conteudo) {
  return h('section.secao-pdf', {}, h('h3', {}, h('span.icone-secao', { texto: icone }), titulo), conteudo);
}

const hojeBR = () => new Date().toLocaleDateString('pt-BR');

// Tela de pré-visualização: opções à esquerda (não imprime) e a folha à direita
// envio: { pacienteId, tipo, titulo } liga o "Enviar ao paciente" (link seguro, public/envio-documento.js)
function telaPreviaPdf({ voltar, voltarTexto, titulo, nomeArquivo, opcoes, desenhar, cfg, envio = null }) {
  const folha = h('div.folha-pdf');
  folha.style.setProperty('--marca', (cfg.pode_cor && cfg.cor) ? cfg.cor : COR_PADRAO);
  const redesenhar = () => folha.replaceChildren(...[desenhar()].flat());

  const imprimir = () => {
    const anterior = document.title;
    document.title = nomeArquivo; // vira o nome sugerido do arquivo PDF
    window.print();
    setTimeout(() => (document.title = anterior), 500);
  };

  app.replaceChildren(
    h('div.previa-pdf', {},
      h('aside.opcoes-pdf.cartao', {},
        h('a.voltar', { href: voltar, texto: `← ${voltarTexto}` }),
        h('h2.titulo-detalhe', { texto: titulo }),
        !cfg.crn || !cfg.nutricionista ? h('p.aviso-config', {}, '⚠ Preencha nome e CRN em ', h('a', { href: '#/consultorio', texto: 'Dados do consultório' }), '.') : null,
        opcoes(redesenhar),
        h('button.btn.primario.botao-imprimir', { onclick: imprimir, texto: '🖨️ Gerar PDF / imprimir' }),
        envio && podeClinico() ? h('button.btn.botao-enviar-doc', { type: 'button', onclick: () => abrirEnvioDocumento({ ...envio, folha }) }, icone('mensagem', 16), 'Enviar ao paciente') : null,
        h('p.sub.mini', { texto: 'Na janela que abrir, escolha "Salvar como PDF" como destino. Margens: padrão. Ative "Gráficos de plano de fundo" para manter as cores.' })),
      h('div.area-folha', {}, folha)));
  redesenhar();
}

function caixaOpcao(rotulo, estado, chave, aoMudar) {
  const cb = h('input', { type: 'checkbox', checked: !!estado[chave] });
  cb.addEventListener('change', () => { estado[chave] = cb.checked; aoMudar(); });
  return h('label.opcao-pdf', {}, cb, rotulo);
}

// ---------- Relatório de acompanhamento ----------

async function telaRelatorioPdf(pacienteId) {
  const vez = vezDaTela;
  const [p, avaliacoesBrutas, todosExames, docMetas, atendimentos, cfg] = await Promise.all([
    api('GET', `/api/pacientes/${pacienteId}`),
    api('GET', `/api/pacientes/${pacienteId}/avaliacoes`),
    api('GET', `/api/pacientes/${pacienteId}/exames`),
    api('GET', `/api/pacientes/${pacienteId}/doc/metas`),
    api('GET', `/api/pacientes/${pacienteId}/atendimentos`),
    dadosConsultorio(true),
  ]);
  const sexo = p.sexo;
  const todasAvaliacoes = avaliacoesBrutas.map((a) => enriquecerAvaliacao(a, p));
  const metas = docMetas.dados || {};
  const ultimoAtend = atendimentos[atendimentos.length - 1];
  const inicio = [todasAvaliacoes[0]?.data, todosExames[0]?.data, atendimentos[0]?.data].filter(Boolean).sort()[0];

  const estado = {
    periodo: 0, // meses (0 = todo o acompanhamento)
    evolucao: todasAvaliacoes.length > 0,
    composicao: todasAvaliacoes.some((a) => a.pctGordura != null) || Object.keys(metas).length > 0,
    graficoComposicao: todasAvaliacoes.filter((a) => a.pctGordura != null).length > 1,
    riscos: todasAvaliacoes.some((a) => a.medidas.c_cintura),
    exames: todosExames.length > 0,
    orientacoes: true,
    texto: [ultimoAtend?.conduta, ultimoAtend?.proximos_passos].filter(Boolean).join('\n\n'),
  };

  const desenhar = () => {
    // o período limita avaliações e exames; as metas seguem medindo desde a primeira avaliação
    const corte = cortePeriodo(estado.periodo);
    const avaliacoes = todasAvaliacoes.filter((a) => !corte || a.data >= corte);
    const exames = todosExames.filter((e) => !corte || e.data >= corte);
    const blocos = [];
    blocos.push(cabecalhoPdf(cfg));
    blocos.push(h('div.titulo-documento', {},
      h('h1', { texto: 'Relatório de acompanhamento nutricional' }),
      h('span', { texto: `${corte ? `Período: ${dataBR(corte)} a ${hojeBR()} · ` : ''}Emitido em ${hojeBR()}` })));

    const anos = idade(p.data_nascimento);
    blocos.push(secaoPdf('👤', 'Dados do paciente', h('div.grade-pdf.g4', {},
      h('div.caixa-pdf.s2', {}, h('small', { texto: 'Nome' }), p.nome),
      h('div.caixa-pdf', {}, h('small', { texto: 'Idade · sexo' }), [anos != null ? `${anos} anos` : '—', SEXO[p.sexo]].filter(Boolean).join(' · ')),
      h('div.caixa-pdf', {}, h('small', { texto: 'Nascimento' }), p.data_nascimento ? dataBR(p.data_nascimento) : '—'),
      h('div.caixa-pdf.s2', {}, h('small', { texto: 'Objetivo' }), p.objetivo || '—'),
      h('div.caixa-pdf', {}, h('small', { texto: 'Acompanhamento' }), inicio ? `desde ${dataBR(inicio)}` : '—'),
      h('div.caixa-pdf', {}, h('small', { texto: 'Consultas' }), `${atendimentos.length} atendimento(s)`))));

    if (estado.evolucao && avaliacoes.length) {
      const prim = avaliacoes[0], ult = avaliacoes[avaliacoes.length - 1];
      const comG = avaliacoes.filter((a) => a.pctGordura != null);
      const comC = avaliacoes.filter((a) => a.medidas.c_cintura);
      const card = (rotulo, valor, dif, un) => h('div.caixa-pdf.numero-pdf', {},
        h('small', { texto: rotulo }), h('b', { texto: valor }),
        dif != null && Math.abs(dif) >= 0.05 ? h('span.variacao-pdf', { texto: `${dif > 0 ? '▲ ' : '▼ '}${fmtNum(Math.abs(dif), 1)} ${un} ${corte ? 'no período' : 'desde o início'}` }) : h('span.variacao-pdf', { texto: avaliacoes.length > 1 ? 'sem variação' : dataBR(ult.data) }));
      const tabela = tabelaImc(ult.idade);
      const altM = ult.altura / 100;
      blocos.push(secaoPdf('📈', 'Sua evolução',
        h('div.grade-pdf.g4', {},
          card('Peso', fmtKg(ult.peso), avaliacoes.length > 1 ? ult.peso - prim.peso : null, 'kg'),
          card('IMC', `${fmtNum(ult.imc, 1)}${ult.classe ? ` · ${ult.classe.rotulo}` : ''}`, avaliacoes.length > 1 ? ult.imc - prim.imc : null, ''),
          comG.length ? card('% de gordura', `${fmtNum(comG[comG.length - 1].pctGordura, 1)}%`, comG.length > 1 ? comG[comG.length - 1].pctGordura - comG[0].pctGordura : null, 'p.p.') : null,
          comC.length ? card('Cintura', `${fmtNum(comC[comC.length - 1].medidas.c_cintura, 1)} cm`, comC.length > 1 ? comC[comC.length - 1].medidas.c_cintura - comC[0].medidas.c_cintura : null, 'cm') : null),
        avaliacoes.length > 1 ? h('div.grafico-pdf', {}, graficoEvolucao(avaliacoes.map((a) => ({ data: a.data, valor: a.peso })),
          tabela && { min: tabela.ideal.min * altM * altM, max: tabela.ideal.max * altM * altM },
          { nome: 'Peso', tituloGrafico: 'Peso (kg) por avaliação · faixa verde = peso adequado para a altura' })) : null));
    }

    if (estado.composicao) {
      const comG = avaliacoes.filter((a) => a.pctGordura != null);
      const g = comG[comG.length - 1];
      const itensMeta = [
        ['peso', 'Peso', 'kg', (a) => a.peso],
        ['gordura', '% de gordura', '%', (a) => a.pctGordura],
        ['cintura', 'Cintura', 'cm', (a) => a.medidas.c_cintura ?? null],
      ].filter(([k]) => metas[k] != null);
      const partes = [];
      if (g) {
        const mg = g.massaGorda ?? (g.peso * g.pctGordura) / 100; // massas informadas na avaliação ou pelo %
        const mm = g.massaMagra ?? g.peso - mg;
        const pctBarra = Math.min(Math.max(g.pctGordura, 0), 100);
        partes.push(h('div.caixa-pdf', {},
          h('small', { texto: `Composição corporal · ${dataBR(g.data)}` }),
          h('div.barra-comp-pdf', {},
            h('div.gorda', { style: `width:${pctBarra}%` }, `Massa gorda ${fmtKg(mg)}`),
            h('div.magra', { style: `width:${100 - pctBarra}%` }, `Massa magra ${fmtKg(mm)}`)),
          h('small', { texto: `${fmtNum(g.pctGordura, 1)}% de gordura${classificarGordura(g.pctGordura, sexo) ? ` · ${classificarGordura(g.pctGordura, sexo).rotulo}` : ''}` })));
      }
      if (itensMeta.length) {
        partes.push(h('div.caixa-pdf', {},
          h('small', { texto: `Metas${metas.prazo ? ` · prazo ${dataBR(metas.prazo)}` : ''}` }),
          itensMeta.map(([k, nome, un, valor]) => {
            const com = todasAvaliacoes.filter((a) => valor(a) != null);
            const ini = com[0] && valor(com[0]);
            const atual = com.length ? valor(com[com.length - 1]) : null;
            const pr = progressoMeta(ini, atual, metas[k]);
            return h('div.meta-pdf', {},
              h('div', {}, h('span', { texto: `${nome}: ${atual != null ? fmtNum(atual, 1) : '—'} → ${fmtNum(metas[k], 1)} ${un}` }), h('b', { texto: pr != null ? `${Math.round(pr * 100)}%` : '' })),
              h('div.trilho-pdf', {}, h('div', { style: `width:${(pr ?? 0) * 100}%` })));
          })));
      }
      if (partes.length) {
        blocos.push(secaoPdf('🎯', 'Composição corporal e metas',
          h(`div.grade-pdf.${partes.length > 1 ? 'g2' : 'g1'}`, {}, partes),
          estado.graficoComposicao && comG.length > 1 ? h('div.grafico-pdf', {},
            h('h4', { texto: 'Peso, massa magra e massa gorda (kg) por avaliação' }),
            graficoComposicao(comG, { magra: 'var(--marca)', gorda: '#d4875a' })) : null));
      }
    }

    if (estado.riscos) {
      const c = [...avaliacoes].reverse().find((a) => a.medidas.c_cintura);
      if (c) {
        const riscos = riscosCircunferencia(c.medidas, c.altura, sexo);
        blocos.push(secaoPdf('❤️', `Risco cardiometabólico · ${dataBR(c.data)}`, h('table.tabela-pdf', {},
          h('thead', {}, h('tr', {}, ['Indicador', 'Valor', 'Referência', 'Situação'].map((t) => h('th', { texto: t })))),
          h('tbody', {}, riscos.map((r) => h('tr', {},
            h('td', { texto: r.nome }), h('td', { texto: r.valor }), h('td', { texto: r.ref }),
            h('td', {}, h('b', { style: `color:${r.cor}`, texto: r.rotulo }))))))));
      }
    }

    if (estado.exames && exames.length) {
      const ult = exames[exames.length - 1];
      const ant = exames.length > 1 ? exames[exames.length - 2] : null;
      const vU = comCalculados(ult.valores), vA = ant ? comCalculados(ant.valores) : {};
      let total = 0, ideal = 0;
      const fora = [];
      for (const g of CATALOGO_EXAMES) for (const it of g.itens) {
        const st = statusDe(vU[it.id], faixaDe(it, sexo));
        if (!st) continue;
        total++;
        if (st === 'ideal') ideal++; else fora.push({ it, st });
      }
      blocos.push(secaoPdf('🧪', `Exames laboratoriais · ${dataBR(ult.data)} · ${ideal} de ${total} no ideal`,
        fora.length ? h('table.tabela-pdf', {},
          h('thead', {}, h('tr', {}, ['Marcador', ant ? `Anterior (${dataBR(ant.data)})` : 'Anterior', 'Atual', 'Ideal'].map((t) => h('th', { texto: t })))),
          h('tbody', {}, fora.map(({ it, st }) => h('tr', {},
            h('td', { texto: it.nome }),
            h('td', { texto: vA[it.id] != null ? fmtNum(vA[it.id]) : '—' }),
            h('td', {}, h('b', { style: `color:${st === 'alto' ? '#b23a2a' : '#9a6a00'}`, texto: `${fmtNum(vU[it.id])} ${st === 'alto' ? '↑' : '↓'}` })),
            h('td', { texto: `${textoIdeal(it, sexo)}${it.un ? ` ${it.un}` : ''}` })))))
          : h('p.ok-pdf', { texto: '✓ Todos os marcadores com referência estão dentro do ideal.' })));
    }

    if (estado.orientacoes && estado.texto.trim()) {
      blocos.push(secaoPdf('💬', 'Orientações', h('div.texto-pdf', { texto: estado.texto.trim() })));
    }

    blocos.push(assinaturaPdf(cfg, 'Documento confidencial com dados de saúde (LGPD). Uso exclusivo do paciente e da nutricionista.', { aprovado: true }));
    return blocos;
  };

  const texto = h('textarea', { rows: 6, placeholder: 'Recomendações para o paciente…' });
  texto.value = estado.texto;

  if (telaMudou(vez)) return; // a pessoa já foi para outra tela
  telaPreviaPdf({
    voltar: `#/paciente/${pacienteId}`, voltarTexto: p.nome, titulo: 'Relatório em PDF', cfg,
    nomeArquivo: `Relatório - ${p.nome} - ${hojeIso()}`,
    envio: { pacienteId, tipo: 'relatorio', titulo: 'Relatório de acompanhamento' },
    desenhar,
    opcoes: (redesenhar) => {
      texto.oninput = () => { estado.texto = texto.value; redesenhar(); };
      // período (030) como controle segmentado (047)
      const periodos = [[3, '3 meses'], [6, '6 meses'], [12, '12 meses'], [0, 'Tudo']];
      const segmentado = h('div.segmentado', { role: 'radiogroup', 'aria-label': 'Período do relatório' }, periodos.map(([m, t]) => {
        const b = h('button', { type: 'button', role: 'radio', 'aria-checked': String(estado.periodo === m), texto: t });
        b.addEventListener('click', () => {
          estado.periodo = m;
          for (const x of segmentado.children) x.setAttribute('aria-checked', String(x === b));
          redesenhar();
        });
        return b;
      }));
      return h('div.grupo-opcoes-pdf', {},
        h('span.kpi-rotulo', { texto: 'Período' }),
        segmentado,
        h('span.kpi-rotulo.margem-topo', { texto: 'Seções' }),
        h('label.opcao-pdf.fixa', {}, h('input', { type: 'checkbox', checked: true, disabled: true }), 'Dados do paciente'),
        caixaOpcao('Evolução (peso, IMC, gordura, cintura)', estado, 'evolucao', redesenhar),
        caixaOpcao('Composição corporal e metas', estado, 'composicao', redesenhar),
        caixaOpcao('↳ Gráfico de massa magra × gorda', estado, 'graficoComposicao', redesenhar),
        caixaOpcao('Risco cardiometabólico', estado, 'riscos', redesenhar),
        caixaOpcao('Exames fora do ideal', estado, 'exames', redesenhar),
        caixaOpcao('Orientações', estado, 'orientacoes', redesenhar),
        h('label.campo-texto-pdf', {}, 'Texto das orientações', texto),
        h('button.btn.btn-mini', { type: 'button', onclick: () => escolherOrientacoes((t) => { anexarTexto(texto, t); estado.orientacoes = true; }) }, icone('livro', 16), 'Inserir da biblioteca'),
        ultimoAtend ? h('small.sub', { texto: `Preenchido com a conduta do atendimento de ${dataBR(ultimoAtend.data)}. Edite à vontade — não altera o prontuário.` }) : null);
    },
  });
}

// ---------- Plano alimentar ----------

async function telaPlanoPdf(pacienteId, planoId) {
  const vez = vezDaTela;
  const [p, plano, energia, cfg] = await Promise.all([
    api('GET', `/api/pacientes/${pacienteId}`),
    api('GET', `/api/planos/${planoId}`),
    api('GET', `/api/pacientes/${pacienteId}/doc/energia`),
    dadosConsultorio(true),
    carregarTaco(),
  ]);
  const resultado = energia.dados?.resultado;
  // prescrição com macro negativo (proteína + gordura acima da meta) não vai para o PDF do paciente
  const meta = resultado && resultado.meta_kcal > 0 && Object.values(resultado.macros_g).every((g) => g >= 0) ? resultado : null;
  const estado = { gramas: true, metaDia: !!meta, kcalRefeicao: false, subs: true, diaPorPagina: true, nomes: 'popular' };
  // nome dos alimentos: popular (o que ficou no plano), o oficial da TACO ou os dois; a escolha fica lembrada neste navegador
  const CHAVE_NOMES = typeof chaveDoUsuario === 'function' ? chaveDoUsuario('pdf-nomes-taco') : 'pdf-nomes-taco';
  try { const v = localStorage.getItem(CHAVE_NOMES); if (['popular', 'taco', 'os2'].includes(v)) estado.nomes = v; } catch { /* sem armazenamento */ }
  const nomeNoPdf = (it) => {
    const a = it.alimento_id ? TACO.porId.get(it.alimento_id) : null;
    if (!a) return nomeAmigavel(it.nome); // receita e item manual: sempre o nome digitado
    // planos antigos guardam o nome oficial em it.nome: o nomeAmigavel já devolve o popular nesse caso
    const popular = nomeAmigavel(it.nome || a.nome);
    // o oficial NÃO passa pelo nomeAmigavel (ele trocaria pelo popular): só a limpeza dos sufixos técnicos
    const oficial = String(a.taco || a.nome || '').replace(/\/\d+\s*minutos?/i, '').replace(/\s{2,}/g, ' ').trim();
    if (estado.nomes === 'taco') return oficial;
    if (estado.nomes === 'os2' && semAcento(oficial) !== semAcento(popular)) return `${popular} (${oficial})`;
    return popular;
  };

  const quantidade = (it) => {
    const g = `${fmtNum(Number(it.qtd) || 0, 0)} g`;
    // se a medida já traz a unidade (ex.: "1 copo (200 ml)"), não repete os gramas
    const jaTemUnidade = /\d\s*(g|kg|ml|l)\b/i.test(it.medida || '');
    if (it.medida) return estado.gramas && !jaTemUnidade ? `${it.medida} (${g})` : it.medida;
    return g;
  };

  const desenhar = () => {
    const blocos = [cabecalhoPdf(cfg, { compacto: true })];
    blocos.push(h('div.titulo-documento', {},
      h('h1', { texto: plano.titulo }),
      h('span', { texto: `${p.nome} · ${dataBR(plano.data)}` })));

    if (estado.metaDia && meta) {
      blocos.push(h('div.grade-pdf.g4.meta-dia-pdf', {},
        h('div.caixa-pdf', {}, h('small', { texto: 'Energia' }), h('b', { texto: `${fmtNum(meta.meta_kcal, 0)} kcal` })),
        h('div.caixa-pdf', {}, h('small', { texto: 'Proteína' }), h('b', { texto: `${fmtNum(meta.macros_g.p, 0)} g` })),
        h('div.caixa-pdf', {}, h('small', { texto: 'Carboidrato' }), h('b', { texto: `${fmtNum(meta.macros_g.c, 0)} g` })),
        h('div.caixa-pdf', {}, h('small', { texto: 'Gordura' }), h('b', { texto: `${fmtNum(meta.macros_g.g, 0)} g` }))));
    }

    // cardápio com dias diferentes: um bloco por dia (cada dia pode começar numa página nova)
    const dias = plano.dias?.length >= 2 ? plano.dias : [{ nome: null, refeicoes: plano.refeicoes }];
    dias.forEach((dia, d) => {
      if (dia.nome) blocos.push(h(`h2.dia-pdf${estado.diaPorPagina && d > 0 ? '.nova-pagina' : ''}`, { texto: dia.nome }));
      for (const ref of dia.refeicoes) {
        // opções da refeição (Opção 1, Opção 2…): uma tabela por opção; sem opções, a tabela de sempre
        const ops = opcoesDa(ref).filter((o) => o.itens.length);
        if (!ops.length) continue;
        const varias = ops.length > 1;
        const t = totalRefeicao(ref);
        const temSubs = estado.subs && ops.some((o) => o.itens.some((i) => i.subs));
        const tabela = (itens) => h('table.tabela-pdf.tabela-refeicao', {},
          h('thead', {}, h('tr', {}, h('th.col-alimento', { texto: 'Alimento' }), h('th.col-qtd', { texto: 'Quantidade' }), h('th', { texto: temSubs ? 'Substituições' : '' }))),
          h('tbody', {}, itens.map((it) => h('tr', {},
            h('td', { texto: nomeNoPdf(it) }),
            h('td', { texto: quantidade(it) }),
            h('td.subs-pdf', { texto: temSubs ? (it.subs || '—') : '' })))));
        blocos.push(h('section.secao-pdf.refeicao-pdf', {},
          h('h3', {},
            h('span.hora-pdf', { texto: ref.horario || '' }), ref.nome,
            varias ? h('span.opcoes-ref-pdf', { texto: ` · escolha 1 de ${ops.length} opções` }) : null,
            estado.kcalRefeicao && !varias ? h('span.kcal-ref-pdf', { texto: `${fmtNum(t.kcal, 0)} kcal` }) : null),
          ...(varias ? ops.map((o, j) => h('div.opcao-pdf-refeicao', {},
            h('h4', {}, `Opção ${j + 1}${o.nome?.trim() ? ` — ${o.nome.trim()}` : ''}`,
              estado.kcalRefeicao ? h('span.kcal-ref-pdf', { texto: `${fmtNum(somarNutr(o.itens.map(nutrItem)).kcal, 0)} kcal` }) : null),
            tabela(o.itens))) : [tabela(ops[0].itens)]),
          ref.obs ? h('p.obs-ref-pdf', { texto: ref.obs }) : null));
      }
    });

    if (plano.observacoes?.trim()) {
      blocos.push(secaoPdf('📝', 'Orientações gerais', h('div.texto-pdf', { texto: plano.observacoes.trim() })));
    }
    blocos.push(assinaturaPdf(cfg, 'Plano individual — não compartilhe nem siga sem acompanhamento profissional.'));
    return blocos;
  };

  if (telaMudou(vez)) return; // a pessoa já foi para outra tela
  telaPreviaPdf({
    voltar: `#/paciente/${pacienteId}/plano/${planoId}`, voltarTexto: plano.titulo, titulo: 'Plano alimentar em PDF', cfg,
    nomeArquivo: `Plano alimentar - ${p.nome} - ${plano.data}`,
    envio: { pacienteId, tipo: 'plano', titulo: plano.titulo || 'Plano alimentar' },
    desenhar,
    opcoes: (redesenhar) => h('div.grupo-opcoes-pdf', {},
      h('span.kpi-rotulo', { texto: 'Mostrar' }),
      caixaOpcao('Gramas junto da medida caseira', estado, 'gramas', redesenhar),
      meta ? caixaOpcao('Meta do dia (calorias e macros)', estado, 'metaDia', redesenhar)
        : h('small.sub', { texto: resultado ? 'A prescrição energética está inconsistente (macro negativo): a meta do dia não aparece.' : 'Sem prescrição energética: a meta do dia não aparece.' }),
      caixaOpcao('Calorias de cada refeição', estado, 'kcalRefeicao', redesenhar),
      caixaOpcao('Substituições', estado, 'subs', redesenhar),
      plano.dias?.length >= 2 ? caixaOpcao('Cada dia numa página', estado, 'diaPorPagina', redesenhar) : null,
      h('span.kpi-rotulo.margem-topo', { texto: 'Nome dos alimentos' }),
      ...[['popular', 'Nome popular', 'Ex.: Arroz branco, cozido'], ['taco', 'Nome da TACO', 'Ex.: Arroz, tipo 1, cozido'], ['os2', 'Os dois', 'Ex.: Arroz branco, cozido (Arroz, tipo 1, cozido)']]
        .map(([v, rotulo, dica]) => {
          const r = h('input', { type: 'radio', name: 'pdf-nomes', value: v, checked: estado.nomes === v });
          r.addEventListener('change', () => {
            estado.nomes = v;
            try { localStorage.setItem(CHAVE_NOMES, v); } catch { /* sem armazenamento */ }
            redesenhar();
          });
          return h('label.opcao-pdf', { title: dica }, r, rotulo);
        })),
  });
}

// "Frango, peito, sem pele, grelhado" -> "Frango, peito, sem pele, grelhado" (só remove sufixos técnicos da TACO)
// planos antigos guardam o nome oficial da TACO: no lugar dele vai o nome popular (taco.json, campo "taco")
function nomeAmigavel(nome) {
  const popular = typeof TACO !== 'undefined' && TACO?.popularDe?.get(chaveNomeTaco(nome));
  return (popular || nome || '').replace(/\/\d+\s*minutos?/i, '').replace(/\s{2,}/g, ' ').trim();
}

// ---------- Tela: dados do consultório ----------

// alvo/embutido: a tela também é desenhada como seção da página única de Configurações (sem o próprio título)
async function telaConsultorio(alvo = app, { embutido = false } = {}) {
  const vez = vezDaTela;
  const cfg = await dadosConsultorio(true);
  const campos = {};
  const campo = (chave, rotulo, attrs = {}, largo = false) => {
    const el = h('input', { value: cfg[chave] || '', ...attrs });
    campos[chave] = el;
    return h(`label${largo ? '.largo' : ''}`, {}, rotulo, el);
  };
  // cor personalizada é recurso do plano Plus; no Básico fica travada no dourado padrão do Ervo.
  const podeCor = !!cfg.pode_cor;
  const cor = h('input', { type: 'color', value: cfg.cor || COR_PADRAO });
  if (podeCor) campos.cor = cor; else cor.disabled = true;
  const previa = previaReduzida();
  const desenharPrevia = () => {
    const atual = { ...cfg };
    for (const [k, el] of Object.entries(campos)) atual[k] = el.value.trim();
    previa.mostrar(folhaPreviaCabecalho(atual, (podeCor && atual.cor) ? atual.cor : COR_PADRAO));
  };

  const arquivo = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: true });
  arquivo.addEventListener('change', async () => {
    const f = arquivo.files[0];
    arquivo.value = '';
    if (!f) return;
    try {
      const recortada = await recortarLogo(f);
      const r = await fetch('/api/consultorio/logo', { method: 'PUT', headers: { 'Content-Type': recortada.type || f.type }, body: recortada });
      const d = await r.json();
      if (!r.ok) throw new Error(d.erro);
      aviso('Logo atualizada.');
      telaConsultorio(alvo, { embutido });
    } catch (e) { aviso(e.message); }
  });

  if (telaMudou(vez)) return; // a pessoa já foi para outra tela
  alvo.replaceChildren(
    embutido ? null : h('section.cabecalho', {}, h('div', {},
      h('h1', { texto: 'Dados do consultório' }),
      h('p.sub', { texto: 'Aparecem no cabeçalho e na assinatura dos PDFs (relatório e plano alimentar).' }))),
    // (o cartão "Endereço do consultório" foi para a Página do consultório, que é onde ele faz sentido)
    h('div.grade-consultorio', {},
      h('section.cartao', {},
        h('h2', { texto: '🏷️ Identificação' }),
        h('div.campos', {},
          campo('nutricionista', 'Nome da nutricionista *', { placeholder: 'Como deve aparecer na assinatura' }),
          campo('crn', 'CRN *', { placeholder: 'CRN-3 12345' }),
          campo('nome_consultorio', 'Nome do consultório (opcional)', { placeholder: 'Se a logo já tem o nome, deixe em branco' }, true),
          campo('especializacao', 'Especialização / título (opcional)', { placeholder: 'Ex.: Nutrição clínica e esportiva' }, true)),
        h('h2.subtitulo-config', { texto: '📞 Contato' }),
        h('div.campos', {},
          campo('telefone', 'Telefone', { placeholder: '(00) 0000-0000' }),
          campo('whatsapp', 'WhatsApp', { placeholder: '(00) 00000-0000' }),
          campo('email', 'E-mail', { type: 'email' }),
          campo('instagram', 'Instagram', { placeholder: '@seuperfil' }),
          campo('site', 'Site', { placeholder: 'www.seusite.com.br' }),
          campo('endereco', 'Endereço', { placeholder: 'Rua, nº – bairro – cidade/UF' }, true)),
        h('div.acoes.fim', {}, h('button.btn.primario', {
          texto: 'Salvar dados', onclick: async () => {
            const corpo = Object.fromEntries(Object.entries(campos).map(([k, el]) => [k, el.value]));
            consultorioCache = await api('PUT', '/api/consultorio', corpo);
            aviso('Dados do consultório salvos.');
          },
        }))),
      h('section.cartao', {},
        h('h2', { texto: '🎨 Logo e cor' }),
        h('div.logo-atual', {},
          cfg.tem_logo ? h('img', { src: `/api/consultorio/logo?v=${cfg.logo_versao}`, alt: 'Logo atual' }) : h('span.sub', { texto: 'Nenhuma logo enviada' })),
        h('div.acoes', {},
          h('button.btn', { onclick: () => arquivo.click(), texto: cfg.tem_logo ? 'Trocar logo…' : 'Enviar logo…' }),
          cfg.tem_logo ? h('button.btn.perigo', {
            texto: 'Remover', onclick: async () => {
              if (!confirm('Remover a logo dos PDFs?')) return;
              consultorioCache = await api('DELETE', '/api/consultorio/logo');
              telaConsultorio(alvo, { embutido });
            },
          }) : null,
          arquivo),
        h('p.sub.mini', { texto: 'PNG, JPG ou WebP. As margens brancas são recortadas automaticamente.' }),
        podeCor
          ? h('label.campo-cor', {}, 'Cor dos títulos e detalhes', cor)
          : h('label.campo-cor.bloqueado', {}, 'Cor dos títulos e detalhes', cor,
            h('small.sub', { texto: 'Disponível no plano Plus. No Básico, os PDFs usam o dourado do Ervo.' }))),
      // largura inteira: o cabeçalho tem logo, nome e contatos lado a lado, como no PDF
      h('section.cartao.cartao-previa', {},
        h('h2', { texto: '👁️ Prévia do cabeçalho' }),
        h('p.sub.mini', { texto: 'O topo dos PDFs, como vai sair. Muda enquanto você digita.' }),
        h('div.previa-cabecalho', {}, previa.el))),
  );
  for (const el of Object.values(campos)) el.addEventListener('input', desenharPrevia);
  desenharPrevia();
}
