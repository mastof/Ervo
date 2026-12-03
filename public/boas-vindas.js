// "Deixe-nos te conhecer melhor": assistente do primeiro acesso da responsável numa conta nova (o app.js abre antes
// da primeira tela) e "Refazer" em Configurações › Sistema. Seis etapas, uma pergunta por vez, e um resumo.
// Nada é gravado até o fim (POST /api/boas-vindas), menos a logo, que sobe na hora (como em Dados do consultório).
// Etapa pulada não vai no envio: fica como está. Carregado sob demanda por abrirBoasVindas() (config.js), com
// boas-vindas.css. Sempre claro, como a tela de entrar.

// foco → ferramentas com a etiqueta "Recomendado" e as que já começam desligadas. "Outro" e os demais: tudo ligado.
// Os nomes dos focos vêm do servidor (src/focos.js), que também é quem confere a escolha.
const FOCOS_BV = [
  { id: 'individual', ic: 'paciente', desc: 'Atendimento sem equipe, do agendamento ao plano.', rec: ['agenda', 'financeiro', 'aba_plano', 'aba_energia', 'aba_exames'] },
  { id: 'equipe', ic: 'familia', desc: 'Mais nutricionistas e secretária na mesma conta.', rec: ['agenda', 'financeiro', 'aba_plano', 'aba_exames', 'prescricoes'], equipe: 'nutris' },
  { id: 'esportiva', ic: 'raio', desc: 'Atletas e praticantes: composição corporal e macros.', rec: ['aba_energia', 'bioimpedancia', 'aba_plano', 'prescricoes', 'publicos_especiais'], desliga: ['curvas_oms'] },
  { id: 'materno', ic: 'crescimento', desc: 'Gestantes, bebês e crianças, com as curvas da OMS.', rec: ['curvas_oms', 'publicos_especiais', 'aba_plano', 'aba_exames'] },
  { id: 'metabolica', ic: 'balanca', desc: 'Perda de peso, diabetes, colesterol e pressão.', rec: ['aba_energia', 'aba_exames', 'aba_plano', 'bioimpedancia', 'receitas', 'lista_compras'] },
  { id: 'outro', ic: 'mais', desc: 'Conte qual é o seu foco.', rec: [] },
];
const EQUIPES_BV = [
  { id: 'so', nome: 'Só eu', desc: 'Um acesso, o seu.', ic: 'paciente', acessos: 1 },
  { id: 'secretaria', nome: 'Eu e uma secretária', desc: 'Ela cuida da agenda e do financeiro, sem ver dados clínicos.', ic: 'calendario', acessos: 2 },
  { id: 'nutris', nome: 'Com outras nutricionistas', desc: 'Cada nutricionista vê só os próprios pacientes.', ic: 'familia', acessos: 3 },
];
// chaves de Configurações (config.js › GRUPOS_CONFIG) que mais mudam de um foco para outro
const FERRAMENTAS_BV = [
  ['agenda', 'Agenda', 'Consultas, retornos e lembretes'],
  ['financeiro', 'Financeiro', 'Receitas, despesas e recibos'],
  ['aba_plano', 'Plano alimentar', 'TACO, modelos prontos e PDF'],
  ['aba_energia', 'Gasto energético', 'Fórmulas, meta calórica e macros'],
  ['aba_exames', 'Exames laboratoriais', 'Faixas ideais e comparação entre datas'],
  ['bioimpedancia', 'Bioimpedância', 'Campos da balança na avaliação'],
  ['prescricoes', 'Prescrição de suplementos', 'Receituário com modelos prontos'],
  ['receitas', 'Receitas culinárias', 'Receitas com os valores da TACO'],
  ['lista_compras', 'Lista de compras', 'Gerada a partir do plano alimentar'],
  ['curvas_oms', 'Curvas de crescimento (OMS)', 'Escore-z e percentil para menores de 18 anos'],
  ['publicos_especiais', 'Gestantes, idosos e atletas', 'Ganho de peso na gestação, SARC-F e referências por kg'],
];
const CORES_BV = ['#1f8a5b', '#17a495', '#2563a8', '#7a4fb3', '#c2416b', '#c76a1a'];
const MODALIDADES_BV = { presencial: 'Presencial', online: 'Online', ambos: 'Presencial e online' };
const PASSOS_BV = [
  ['foco', 'Seu foco', 'Como você atende'],
  ['consultorio', 'Consultório', 'Nome, CRN e contato'],
  ['marca', 'Sua marca', 'Logo e cor dos PDFs'],
  ['atendimento', 'Atendimento', 'Dias, horários e valor'],
  ['equipe', 'Equipe', 'Quem usa com você'],
  ['ferramentas', 'Ferramentas', 'O que aparece no menu'],
];

// devolve true se gravou; false se a pessoa fechou (refazer) ou deixou para depois (primeiro acesso)
async function assistenteBoasVindas({ refazer = false } = {}) {
  // plano atual e equipe: a etapa Equipe só deixa seguir com o que o plano cobre (o servidor também confere ao criar)
  const [dados, assinaturaInicial, equipeAtual] = await Promise.all([
    api('GET', '/api/boas-vindas'), api('GET', '/api/assinatura').catch(() => null), api('GET', '/api/equipe').catch(() => null)]);
  const cons = { ...dados.consultorio };
  let podeCor = !!cons.pode_cor;
  const focoDe = (id) => FOCOS_BV.find((f) => f.id === id);
  const estado = {
    foco: focoDe(dados.foco) ? dados.foco : null,
    equipe: dados.modo_clinica ? 'nutris' : 'so', equipeTocada: refazer,
    cor: podeCor ? cons.cor || null : null,
    ferramentas: new Map(), ferramentasTocadas: false,
    pulados: new Set(),
  };
  // ferramentas: parte do que já está em Configurações (conta nova: tudo ligado) e desliga o que o foco não usa
  const aplicarFoco = () => {
    estado.ferramentas = new Map(FERRAMENTAS_BV.map(([k]) => [k, dados.configuracoes[k] !== false]));
    for (const k of focoDe(estado.foco)?.desliga || []) estado.ferramentas.set(k, false);
  };
  aplicarFoco();

  const passo = (id, titulo, lead, ...conteudo) => h('section.bv-passo', { 'data-passo': id, hidden: true },
    h('span.bv-contador'), h('h1', { tabindex: '-1', texto: titulo }), lead ? h('p.bv-lead', { texto: lead }) : null, ...conteudo);
  const erroDe = () => h('p.bv-erro', { role: 'alert', hidden: true });
  const opcao = (id, nome, desc, ic, aoEscolher) => h('button.bv-opcao', {
    type: 'button', role: 'radio', 'aria-checked': 'false', 'data-id': id, onclick: aoEscolher,
  }, h('span.bv-ic', {}, icone(ic, 22)), h('span', {}, h('b', { texto: nome }), h('small', { texto: desc })));
  const marcar = (grupo, id) => { for (const b of grupo.children) b.setAttribute('aria-checked', String(b.dataset.id === id)); };

  // ---------- 1. Foco ----------
  const campoOutro = h('input', { maxlength: 120, placeholder: 'Ex.: nutrição oncológica, vegetarianos, gestantes…', value: dados.foco_outro || '' });
  const rotuloOutro = h('label.bv-campo.largo', { hidden: estado.foco !== 'outro' }, h('span', { texto: 'Conte em poucas palavras' }), campoOutro);
  const erroFoco = erroDe();
  const opcoesFoco = h('div.bv-opcoes', { role: 'radiogroup', 'aria-label': 'Foco do atendimento' },
    FOCOS_BV.map((f) => opcao(f.id, dados.focos[f.id], f.desc, f.ic, () => escolherFoco(f.id))));
  function escolherFoco(id) {
    estado.foco = id;
    marcar(opcoesFoco, id);
    erroFoco.hidden = true;
    rotuloOutro.hidden = id !== 'outro';
    if (id === 'outro') campoOutro.focus();
    if (!estado.equipeTocada) estado.equipe = focoDe(id).equipe || (dados.modo_clinica ? 'nutris' : 'so');
    if (!estado.ferramentasTocadas) aplicarFoco();
  }
  marcar(opcoesFoco, estado.foco);
  campoOutro.addEventListener('input', () => { erroFoco.hidden = true; });

  // ---------- 2. Consultório ----------
  const crn = /^CRN[-\s]?(\d{1,2})\b\s*[-–:]?\s*(.*)$/i.exec(cons.crn || '');
  const regiaoCrn = h('select', { 'aria-label': 'Região do CRN' }, h('option', { value: '', texto: 'Região' }),
    Array.from({ length: 11 }, (_, i) => h('option', { value: `CRN-${i + 1}`, texto: `CRN-${i + 1}` })));
  regiaoCrn.value = crn ? `CRN-${Number(crn[1])}` : '';
  const campos = {
    nome_consultorio: h('input', { autocomplete: 'organization', maxlength: 120, placeholder: 'Ex.: Consultório Ana Souza', value: cons.nome_consultorio || SESSAO.conta.nome || '' }),
    nutricionista: h('input', { autocomplete: 'name', maxlength: 120, placeholder: 'Como assina os PDFs', value: cons.nutricionista || SESSAO.usuario.nome || '' }),
    crn: h('input', { maxlength: 20, placeholder: '12345', 'aria-label': 'Número do CRN', value: crn ? crn[2] : cons.crn || '' }),
    endereco: h('input', { autocomplete: 'address-level2', maxlength: 200, placeholder: 'Ex.: Campinas/SP', value: cons.endereco || '' }),
    whatsapp: h('input', { inputmode: 'tel', autocomplete: 'tel', maxlength: 30, placeholder: '(11) 98765-4321', value: cons.whatsapp || '' }),
    especializacao: h('input', { maxlength: 120, placeholder: 'Ex.: Nutrição clínica e esportiva', value: cons.especializacao || '' }),
  };
  const valoresConsultorio = () => {
    const v = Object.fromEntries(Object.entries(campos).map(([k, el]) => [k, el.value.trim()]));
    v.crn = v.crn && regiaoCrn.value ? `${regiaoCrn.value} ${v.crn}` : v.crn;
    return v;
  };
  const erroConsultorio = erroDe();
  const campo = (rotulo, el, largo = false, opcional = false) => h(`label.bv-campo${largo ? '.largo' : ''}`, {},
    h('span', {}, rotulo, opcional ? h('em', { texto: ' (opcional)' }) : null), el);

  // ---------- 3. Marca: logo (sobe na hora) e cor (plano com o recurso) ----------
  const statusLogo = h('small.bv-status-logo', { 'aria-live': 'polite' });
  const arquivo = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: true });
  const zonaLogo = h('button.bv-zona-logo', { type: 'button', onclick: () => arquivo.click() });
  const desenharLogo = () => zonaLogo.replaceChildren(...(cons.tem_logo
    ? [h('img', { src: `/api/consultorio/logo?v=${cons.logo_versao}`, alt: 'Logo atual' }), h('small', { texto: 'Clique para trocar' })]
    : [h('b', { texto: 'Clique para enviar a logo' }), h('small', { texto: 'PNG, JPG ou WebP' })]));
  arquivo.addEventListener('change', async () => {
    const f = arquivo.files[0];
    arquivo.value = '';
    if (!f) return;
    statusLogo.textContent = 'Enviando…';
    try {
      const recortada = await recortarLogo(f);
      const r = await fetch('/api/consultorio/logo', { method: 'PUT', headers: { 'Content-Type': recortada.type || f.type }, body: recortada });
      const d = await r.json();
      if (!r.ok) throw new Error(d.erro || 'Não foi possível enviar a logo.');
      Object.assign(cons, d);
      consultorioCache = null;
      statusLogo.textContent = 'Logo enviada.';
      desenharLogo();
      desenharPrevia();
    } catch (e) { statusLogo.textContent = e.message; }
  });
  const cores = [...new Set([COR_PADRAO, ...CORES_BV, ...(cons.cor ? [cons.cor] : [])])];
  const grupoCores = h('div.bv-cores', { role: 'radiogroup', 'aria-label': 'Cor dos títulos nos PDFs' },
    cores.map((c, i) => h('button.bv-cor', {
      type: 'button', role: 'radio', 'aria-checked': 'false', 'data-id': c, style: `background:${c}`,
      'aria-label': i === 0 ? 'Dourado do Ervo (padrão)' : `Cor ${i}`, 'aria-disabled': podeCor ? null : 'true',
      onclick: () => { if (!podeCor) return; estado.cor = c; marcar(grupoCores, c); desenharPrevia(); },
    })));
  marcar(grupoCores, estado.cor || COR_PADRAO);
  const notaCor = h('small.bv-nota', { texto: 'Cor própria nos PDFs no plano Plus. No seu plano, os títulos saem no dourado do Ervo.', hidden: podeCor });
  const liberarCor = () => {
    for (const b of grupoCores.children) if (podeCor) b.removeAttribute('aria-disabled'); else b.setAttribute('aria-disabled', 'true');
    notaCor.hidden = podeCor;
  };
  // a mesma prévia de Dados do consultório (pdf.js): o topo de uma folha de verdade, reduzido
  const previa = previaReduzida();
  const caixaPrevia = h('div.bv-previa', { 'aria-label': 'Prévia do cabeçalho do PDF' }, previa.el);
  function desenharPrevia() {
    previa.mostrar(folhaPreviaCabecalho({ ...cons, ...valoresConsultorio() }, podeCor && estado.cor ? estado.cor : COR_PADRAO));
  }
  desenharLogo();

  // ---------- 4. Atendimento (o mesmo editor de Configurações › Atendimento) ----------
  const atendimento = editorAtendimento(dados.atendimento);
  const erroAtendimento = erroDe();

  // ---------- 5. Equipe: só segue com o que o plano cobre; dentro do plano, cadastra a pessoa ali mesmo ----------
  let assinatura = assinaturaInicial; // { plano_atual: { nome, max_usuarios, dias }, planos, pode_escolher } (null: sem a informação)
  let planoTrocado = false;
  const membros = (equipeAtual?.usuarios || []).filter((u) => u.ativo && u.papel !== 'dono');
  const criados = []; // acessos criados no assistente (a senha provisória aparece só aqui)
  const ROTULO_PAPEL = { secretaria: 'Secretária', nutricionista: 'Nutricionista' };
  const limite = () => (assinatura?.plano_atual ? assinatura.plano_atual.max_usuarios : null); // null: sem limite
  const cabe = (acessos) => limite() == null || limite() >= acessos;
  const vagas = () => (limite() == null ? Infinity : limite() - 1 - membros.length - criados.length);
  const periodo = (dias) => (dias === 30 ? 'mês' : dias === 365 ? 'ano' : `${dias} dias`);
  const reais = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  // o plano que cobre a opção: o mais barato com acessos suficientes, de preferência no mesmo período do atual
  const planoQueCobre = (acessos) => (assinatura?.planos || [])
    .filter((p) => p.max_usuarios == null || p.max_usuarios >= acessos)
    .sort((a, b) => (a.dias === assinatura.plano_atual?.dias ? 0 : 1) - (b.dias === assinatura.plano_atual?.dias ? 0 : 1) || a.preco - b.preco)[0];
  const opcaoEquipe = () => EQUIPES_BV.find((e) => e.id === estado.equipe);

  const painelEquipe = h('div.bv-equipe', { 'aria-live': 'polite' });
  const erroEquipe = erroDe();
  const nomeEq = h('input', { maxlength: 120, autocomplete: 'off', placeholder: 'Nome e sobrenome' });
  const emailEq = h('input', { type: 'email', maxlength: 160, autocomplete: 'off', placeholder: 'email@exemplo.com' });
  const criarEq = h('button.bv-btn-mini', { type: 'button', texto: 'Criar acesso', onclick: () => criarAcesso() });
  for (const el of [nomeEq, emailEq]) el.addEventListener('input', () => { erroEquipe.hidden = true; });
  const subformPreenchido = () => !!(nomeEq.value.trim() || emailEq.value.trim());
  async function criarAcesso() {
    const nome = nomeEq.value.trim(), email = emailEq.value.trim();
    if (!nome || !email) { erroEquipe.textContent = 'Preencha o nome e o e-mail.'; erroEquipe.hidden = false; return; }
    criarEq.disabled = true;
    try {
      const papel = estado.equipe === 'secretaria' ? 'secretaria' : 'nutricionista';
      const r = await api('POST', '/api/equipe', { nome, email, papel });
      criados.push({ nome: r.nome, email: r.email, papel, senha: r.senha_provisoria });
      nomeEq.value = ''; emailEq.value = '';
      desenharEquipe();
    } catch (e) { erroEquipe.textContent = e.message; erroEquipe.hidden = false; } finally { criarEq.disabled = false; }
  }
  async function trocarPlano(plano, botao) {
    botao.disabled = true;
    try {
      assinatura = await api('POST', '/api/assinatura/plano', { plano_id: plano.id });
      planoTrocado = true;
      podeCor = !!assinatura.planos.find((p) => p.id === assinatura.plano_atual?.id)?.recursos?.pdf_cor;
      liberarCor();
      desenharEquipe();
    } catch (e) { erroEquipe.textContent = e.message; erroEquipe.hidden = false; botao.disabled = false; }
  }
  const credenciais = (c) => {
    const copiar = h('button.bv-btn-mini', {
      type: 'button', texto: 'Copiar',
      onclick: async () => {
        try { await navigator.clipboard.writeText(`E-mail: ${c.email}\nSenha provisória: ${c.senha}`); copiar.textContent = 'Copiado'; } catch { copiar.textContent = 'Copie à mão'; }
      },
    });
    return h('div.bv-credenciais', {},
      h('b', { texto: `Acesso criado: ${c.nome} (${ROTULO_PAPEL[c.papel]})` }),
      h('dl', {},
        h('div', {}, h('dt', { texto: 'E-mail' }), h('dd', { texto: c.email })),
        h('div', {}, h('dt', { texto: 'Senha provisória' }), h('dd', {}, h('code', { texto: c.senha })))),
      h('small', { texto: 'Anote e entregue: esta senha aparece só agora. No primeiro acesso, a pessoa cria uma senha nova.' }), copiar);
  };

  const opcoesEquipe = h('div.bv-opcoes', { role: 'radiogroup', 'aria-label': 'Quem usa o Ervo com você' },
    EQUIPES_BV.map((e) => opcao(e.id, e.nome, e.desc, e.ic, () => { estado.equipe = e.id; estado.equipeTocada = true; erroEquipe.hidden = true; desenharEquipe(); })));
  function desenharEquipe() {
    marcar(opcoesEquipe, estado.equipe);
    const o = opcaoEquipe();
    const atualNome = assinatura?.plano_atual?.nome;
    const quem = o.id === 'secretaria' ? 'a secretária' : 'uma nutricionista';
    const partes = [];
    if (o.id === 'so') {
      partes.push(h('p.bv-aviso', { texto: membros.length ? 'Quem já está na sua equipe continua com acesso. Dá para mudar em Equipe.' : 'Só o seu acesso. Dá para chamar alguém depois, em Equipe.' }));
    } else if (!cabe(o.acessos)) {
      // fora do plano: não segue. No teste grátis dá para testar o plano que cobre; senão, explica o caminho.
      const melhor = planoQueCobre(o.acessos);
      const tem = `O seu plano${atualNome ? ` (${atualNome})` : ''} tem ${limite()} ${limite() === 1 ? 'acesso' : 'acessos'}.`;
      if (!melhor) {
        partes.push(h('div.bv-bloqueio', {}, h('b', { texto: 'Ainda não disponível' }),
          h('p', { texto: `${tem} Para mais de uma nutricionista, o plano Clínica chega em breve. Por enquanto, escolha outra opção.` })));
      } else if (assinatura.pode_escolher) {
        const botao = h('button.bv-btn-mini.bv-destaque', { type: 'button', texto: `Testar o ${melhor.nome}` });
        botao.addEventListener('click', () => trocarPlano(melhor, botao));
        partes.push(h('div.bv-bloqueio', {}, h('b', { texto: `Precisa do plano ${melhor.nome}` }),
          h('p', { texto: `${tem} Para ter ${quem}, é o ${melhor.nome}. O seu teste grátis continua, agora no ${melhor.nome} (${reais(melhor.preco)} por ${periodo(melhor.dias)} depois do teste). Dá para voltar em Planos.` }),
          botao));
      } else {
        partes.push(h('div.bv-bloqueio', {}, h('b', { texto: `Precisa do plano ${melhor.nome}` }),
          h('p', { texto: `${tem} Para ter ${quem}, é o ${melhor.nome}. A troca de uma assinatura já paga é com o suporte; por enquanto, escolha outra opção.` })));
      }
    } else {
      if (planoTrocado) partes.push(h('p.bv-ok', { texto: `Pronto: o seu teste agora é no plano ${atualNome}.` }));
      if (o.id === 'nutris') partes.push(h('p.bv-aviso', { texto: 'Ligamos o modo clínica: cada nutricionista vê só os próprios pacientes.' }));
      if (membros.length) partes.push(h('p.bv-aviso', { texto: `Já na equipe: ${membros.map((u) => `${u.nome} (${ROTULO_PAPEL[u.papel] || u.papel})`).join(', ')}.` }));
      partes.push(...criados.map(credenciais));
      if (vagas() > 0) {
        partes.push(h('div.bv-subform', {},
          h('b', { texto: criados.length ? 'Cadastrar mais alguém' : `Cadastre ${quem}` }),
          h('div.bv-campos', {},
            h('label.bv-campo', {}, h('span', { texto: 'Nome' }), nomeEq),
            h('label.bv-campo', {}, h('span', { texto: 'E-mail' }), emailEq)),
          h('div.bv-subform-acoes', {}, criarEq, h('small', { texto: 'Ou deixe em branco e cadastre depois, em Equipe.' }))));
      } else if (!criados.length) {
        partes.push(h('p.bv-aviso', { texto: 'Todos os acessos do seu plano já estão em uso.' }));
      }
    }
    painelEquipe.replaceChildren(...partes, erroEquipe);
  }

  // ---------- 6. Ferramentas ----------
  const listaFerramentas = h('div.bv-ferramentas');
  function desenharFerramentas() {
    const rec = new Set(focoDe(estado.foco)?.rec || []);
    listaFerramentas.replaceChildren(...FERRAMENTAS_BV.map(([k, nome, desc]) => h('button.bv-ferramenta', {
      type: 'button', role: 'switch', 'aria-checked': String(estado.ferramentas.get(k)),
      onclick: (e) => {
        estado.ferramentasTocadas = true;
        estado.ferramentas.set(k, !estado.ferramentas.get(k));
        e.currentTarget.setAttribute('aria-checked', String(estado.ferramentas.get(k)));
      },
    }, h('span', {}, h('b', {}, nome, rec.has(k) ? h('span.bv-rec', { texto: 'Recomendado' }) : null), h('small', { texto: desc })),
    h('span.bv-chave', { 'aria-hidden': 'true' }))));
  }

  // ---------- Resumo ----------
  const tituloPronto = h('h1', { tabindex: '-1', texto: 'Seu Ervo está pronto' });
  const resumo = h('dl.bv-resumo');
  const erroFinal = erroDe();
  const moedaBV = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  function desenharResumo() {
    const v = valoresConsultorio();
    const nome = v.nutricionista.split(/\s+/)[0];
    tituloPronto.textContent = nome ? `Tudo pronto, ${nome}!` : 'Seu Ervo está pronto';
    const pulou = (id) => estado.pulados.has(id);
    const a = atendimento.valor();
    const dias = DIAS_ATENDIMENTO.filter(([d]) => a.dias.includes(d)).map(([, t]) => t).join(', ') || 'nenhum dia';
    const ligadas = FERRAMENTAS_BV.filter(([k]) => estado.ferramentas.get(k)).map(([, n]) => n);
    const linhas = [
      ['Foco', estado.foco === 'outro' ? campoOutro.value.trim() : dados.focos[estado.foco]],
      ['Consultório', pulou('consultorio') ? 'Fica como está' : [v.nome_consultorio, v.crn].filter(Boolean).join(' · ') || '—'],
      ['Atendimento', pulou('atendimento') ? 'Fica como está'
        : `${MODALIDADES_BV[a.modalidade]} · ${a.duracao} min · ${dias}, das ${a.inicio} às ${a.fim}${a.valor != null ? ` · ${moedaBV(a.valor)}` : ''}`],
      ['Equipe', pulou('equipe') ? 'Fica como está' : [opcaoEquipe().nome, ...criados.map((c) => `acesso criado para ${c.nome}`)].join(' · ')],
      ['Ferramentas', pulou('ferramentas') ? 'Ficam como estão' : ligadas.length === FERRAMENTAS_BV.length ? 'Todas ligadas' : ligadas.join(', ') || 'Nenhuma ligada'],
    ];
    resumo.replaceChildren(...linhas.map(([t, d]) => h('div', {}, h('dt', { texto: t }), h('dd', { texto: d }))));
  }

  const secoes = [
    passo('foco', 'Qual é o foco do seu atendimento?', 'Assim já deixamos à mão as ferramentas que você mais vai usar.', opcoesFoco, rotuloOutro, erroFoco),
    passo('consultorio', 'Seu consultório', 'Esses dados aparecem no cabeçalho e na assinatura dos PDFs.',
      h('div.bv-campos', {},
        campo('Nome do consultório', campos.nome_consultorio, true),
        campo('Seu nome', campos.nutricionista),
        h('div.bv-campo', {}, h('span', { texto: 'CRN' }), h('div.bv-linha-crn', {}, regiaoCrn, campos.crn)),
        campo('Cidade / UF ou endereço', campos.endereco),
        campo('WhatsApp do consultório', campos.whatsapp),
        campo('Especialização', campos.especializacao, true, true)),
      erroConsultorio),
    passo('marca', 'Sua marca nos PDFs', 'Envie a logo e escolha a cor dos títulos. A prévia mostra o cabeçalho do relatório.',
      h('div.bv-marca', {},
        h('div.bv-envio-logo', {}, zonaLogo, arquivo, statusLogo,
          h('div.bv-grupo', {}, h('span.bv-rotulo', { texto: 'Cor' }), grupoCores,
            notaCor)),
        caixaPrevia)),
    passo('atendimento', 'Como você atende', 'A agenda usa isso para mostrar o seu horário e já sugerir a duração e o valor da consulta.',
      atendimento.el, erroAtendimento),
    passo('equipe', 'Quem usa o Ervo com você?', 'Cada pessoa tem o próprio acesso. A secretária cuida da agenda e do financeiro sem ver dados clínicos.',
      opcoesEquipe, painelEquipe),
    passo('ferramentas', 'O que você quer usar', 'Já deixamos ligado o que combina com o seu foco. O que ficar desligado some do menu, e nada é apagado.',
      listaFerramentas),
    h('section.bv-passo', { 'data-passo': 'pronto', hidden: true },
      h('span.bv-contador', { texto: 'Tudo pronto' }), tituloPronto,
      h('p.bv-lead', { texto: 'Confira o resumo. Dá para mudar qualquer item depois, em Configurações.' }), resumo, erroFinal),
  ];
  for (const el of Object.values(campos)) el.addEventListener('input', () => { erroConsultorio.hidden = true; });
  regiaoCrn.addEventListener('change', () => { erroConsultorio.hidden = true; });

  const validar = {
    foco: () => (!estado.foco ? 'Escolha uma opção para continuar.'
      : estado.foco === 'outro' && !campoOutro.value.trim() ? 'Conte em poucas palavras qual é o seu foco.' : null),
    consultorio: () => (!campos.nutricionista.value.trim() ? 'Preencha o seu nome (ele assina os PDFs).'
      : campos.crn.value.trim() && !regiaoCrn.value ? 'Escolha a região do CRN.' : null),
    atendimento: () => atendimento.erro(),
    equipe: () => (cabe(opcaoEquipe().acessos) ? null : 'Esta opção não está no seu plano. Escolha outra ou mude de plano acima.'),
  };
  const erros = { foco: erroFoco, consultorio: erroConsultorio, atendimento: erroAtendimento, equipe: erroEquipe };

  // ---------- montagem: cartão das etapas à esquerda, uma pergunta por vez à direita ----------
  const listaEtapas = h('ol.bv-lista-etapas', {}, PASSOS_BV.map(([, t, s]) => h('li', {}, h('span', {}, t, h('small', { texto: s })))));
  const barra = h('i');
  const voltar = h('button.bv-btn.bv-voltar', { type: 'button', texto: 'Voltar' });
  const pular = h('button.bv-btn.bv-pular', { type: 'button', texto: 'Pular esta etapa' });
  const seguir = h('button.bv-btn.bv-principal', { type: 'submit', texto: 'Continuar' });
  const depois = h('button.bv-depois', { type: 'button', texto: refazer ? 'Fechar sem salvar' : 'Fazer depois' });
  const form = h('form.bv-form', { novalidate: true }, ...secoes, h('div.bv-acoes', {}, voltar, pular, h('span.bv-espaco'), seguir));
  const raiz = h('div.bv-tela', { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'bv-titulo' },
    h('div.bv-palco', {},
      h('aside.bv-etapas', { 'aria-label': 'Etapas' },
        h('div.bv-logo', {}, h('span.bv-selo', {}, icone('folha', 22)), 'Ervo'),
        h('h2', { id: 'bv-titulo' }, h('span', { texto: 'Deixe-nos te' }), ' conhecer melhor'),
        h('p', { texto: 'Em 2 minutos o Ervo fica com a cara do seu consultório. Dá para mudar tudo depois em Configurações.' }),
        listaEtapas),
      h('div.bv-formulario', {}, h('div.bv-topo', {}, h('div.bv-progresso', { 'aria-hidden': 'true' }, barra), depois), form)));

  let atual = 0;
  function mostrar(i) {
    atual = i;
    const fim = i === secoes.length - 1;
    secoes.forEach((s, k) => { s.hidden = k !== i; });
    if (!fim) secoes[i].querySelector('.bv-contador').textContent = `Etapa ${i + 1} de ${PASSOS_BV.length}`;
    barra.style.width = `${(i / PASSOS_BV.length) * 100}%`;
    [...listaEtapas.children].forEach((li, k) => { li.className = k < i ? 'feita' : k === i ? 'atual' : ''; });
    voltar.hidden = i === 0;
    pular.hidden = i === 0 || fim;
    seguir.textContent = fim ? (refazer ? 'Salvar' : 'Entrar no Ervo') : i === PASSOS_BV.length - 1 ? 'Concluir' : 'Continuar';
    const id = secoes[i].dataset.passo;
    if (id === 'marca') desenharPrevia();
    if (id === 'equipe') desenharEquipe();
    if (id === 'ferramentas') desenharFerramentas();
    if (fim) desenharResumo();
    raiz.scrollTo({ top: 0 });
    secoes[i].querySelector('h1').focus({ preventScroll: true });
  }

  // o resto da página fica inerte (teclado e leitor de tela só no assistente) até fechar
  const inertes = [...document.body.children].filter((el) => !el.inert);
  return new Promise((concluir) => {
    const fechar = (gravou) => {
      raiz.remove();
      for (const el of inertes) el.inert = false;
      document.documentElement.classList.remove('com-boas-vindas');
      concluir(gravou);
    };
    async function gravar() {
      const corpo = { foco: estado.foco, foco_outro: estado.foco === 'outro' ? campoOutro.value.trim() : null };
      if (!estado.pulados.has('consultorio')) corpo.consultorio = valoresConsultorio();
      if (!estado.pulados.has('marca') && podeCor && estado.cor) corpo.consultorio = { ...corpo.consultorio, cor: estado.cor };
      if (!estado.pulados.has('atendimento')) corpo.atendimento = atendimento.valor();
      if (!estado.pulados.has('equipe')) corpo.equipe = estado.equipe;
      if (!estado.pulados.has('ferramentas')) corpo.configuracoes = Object.fromEntries(estado.ferramentas);
      seguir.disabled = true;
      seguir.textContent = 'Salvando…';
      try {
        const r = await api('POST', '/api/boas-vindas', corpo);
        CONFIG = r.configuracoes;
        aplicarConfig();
        SESSAO.conta.modo_clinica = r.modo_clinica;
        consultorioCache = null;
        atendimentoAgenda = null;
        if (planoTrocado) await carregarSessao(); // plano novo: recursos e aviso do teste em dia
        fechar(true);
      } catch (e) {
        erroFinal.textContent = e.message;
        erroFinal.hidden = false;
        seguir.disabled = false;
        seguir.textContent = refazer ? 'Salvar' : 'Entrar no Ervo';
      }
    }
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (atual === secoes.length - 1) { gravar(); return; }
      const id = secoes[atual].dataset.passo;
      // cadastro preenchido e ainda não criado: cria o acesso e fica na etapa, para a pessoa ver a senha provisória
      if (id === 'equipe' && opcaoEquipe().id !== 'so' && cabe(opcaoEquipe().acessos) && subformPreenchido()) { criarAcesso(); return; }
      const msg = validar[id]?.();
      if (msg) { erros[id].textContent = msg; erros[id].hidden = false; return; }
      estado.pulados.delete(id);
      mostrar(atual + 1);
    });
    voltar.addEventListener('click', () => mostrar(Math.max(0, atual - 1)));
    pular.addEventListener('click', () => {
      const id = secoes[atual].dataset.passo;
      estado.pulados.add(id);
      if (erros[id]) erros[id].hidden = true;
      mostrar(atual + 1);
    });
    depois.addEventListener('click', async () => {
      if (refazer) { fechar(false); return; }
      if (!confirm('Configurar depois? O Ervo fica no padrão (tudo ligado) e você ajusta em Configurações, onde dá para abrir este passo a passo de novo.')) return;
      try { await api('POST', '/api/boas-vindas', { pular: true }); } catch { /* volta a aparecer no próximo acesso */ }
      fechar(false);
    });

    for (const el of inertes) el.inert = true;
    document.documentElement.classList.add('com-boas-vindas');
    document.body.append(raiz);
    mostrar(0);
  });
}
