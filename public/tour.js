// "Conhecer o sistema": tour guiado que navega pelas telas e destaca cada parte, em capítulos.
// Pula sozinho o que estiver desligado em Configurações ou que a pessoa não pode ver (ex.: dados clínicos para a secretária).
// Substitui o tour curto antigo (componentes.js); a função continua se chamando iniciarTour.

const CHAVE_TOUR = 'nutriacao-tour';
const CHAVE_TOUR_PASSO = 'nutriacao-tour-passo';

// "já viu o tour" fica no servidor, por pessoa (usuarios.tour_visto): ele abre sozinho só no primeiro acesso dela,
// e não de novo em outro navegador ou aparelho. O localStorage segue guardando o passo onde parou.
function marcarTourVisto() {
  if (!SESSAO?.usuario || SESSAO.usuario.tour_visto) return;
  SESSAO.usuario.tour_visto = true;
  api('POST', '/api/auth/tour-visto').catch(() => { SESSAO.usuario.tour_visto = false; });
}

// Cada passo: rota (hash ou função com o paciente de exemplo), alvo (seletores em ordem de preferência),
// requer (chave de ativo()), so (função extra de permissão), precisaPaciente.
const CAPITULOS_TOUR = [
  {
    id: 'geral', titulo: 'Visão geral', ic: 'inicio', resumo: 'Menu, busca, atalhos e avisos',
    passos: [
      { rota: '#/', alvo: ['.u040-rail', '.nav-inferior'], titulo: 'Menu', texto: 'Tudo do consultório fica aqui: Início, Agenda, Pacientes, Financeiro, Modelos e as configurações. A seta na borda recolhe o menu para ganhar espaço.' },
      { rota: '#/', alvo: ['#busca-topo .u027-go'], titulo: 'Busca rápida', texto: 'Toque na lupa para achar um paciente pelo nome, CPF ou telefone, ou digitar uma ação, como "novo paciente". Atalho: Ctrl + K.' },
      { rota: '#/', alvo: ['.acoes-inicio'], titulo: 'Atalhos do dia a dia', texto: 'Novo paciente, agenda, lista de pacientes, financeiro e modelos de plano a um clique.' },
      { rota: '#/', alvo: ['#btn-avisos'], requer: 'sino', titulo: 'Avisos', texto: 'O sino junta o que pede atenção: consultas do dia, aniversários, pacientes sem avaliação e pedidos de remarcação pelo WhatsApp.' },
      { rota: '#/', alvo: ['#btn-tema'], titulo: 'Tema claro ou escuro', texto: 'Alterne entre o tema claro e o escuro. A escolha fica guardada neste computador.' },
      { rota: '#/', alvo: ['.u040-me', '#usuario-wrap'], titulo: 'Sua conta', texto: 'Seu nome, sua senha e o botão de sair. Quem é responsável pela conta também cuida da equipe por aqui.' },
    ],
  },
  {
    id: 'pacientes', titulo: 'Pacientes', ic: 'pacientes', resumo: 'Lista, busca e cadastro',
    passos: [
      { rota: '#/pacientes', alvo: ['#app .filtros'], titulo: 'Encontrar um paciente', texto: 'Busque por nome, CPF, telefone ou e-mail e filtre entre ativos e inativos. Pacientes inativos saem da lista, mas o histórico fica guardado.' },
      { rota: '#/pacientes', alvo: ['#app .tabela-wrap'], titulo: 'Lista de pacientes', texto: 'Clique em um paciente para abrir a ficha completa, com todas as consultas, avaliações e planos.' },
      { rota: '#/pacientes', alvo: ['#app .cabecalho .btn.primario'], titulo: 'Novo paciente', texto: 'Cadastro com dados pessoais e clínicos: objetivo, patologias, alergias e medicamentos. O CPF é conferido e não se repete.' },
    ],
  },
  {
    id: 'ficha', titulo: 'Ficha do paciente', ic: 'cadastro', resumo: 'As abas, uma por uma', precisaPaciente: true,
    passos: [
      { rota: (p) => `#/paciente/${p.id}`, alvo: ['#app nav.abas'], titulo: 'A ficha em abas', texto: 'Cada paciente tem uma ficha com abas, da anamnese aos documentos. As abas que você não usa podem ser escondidas em Configurações.' },
      { rota: (p) => `#/paciente/${p.id}`, alvo: ['#app .acoes-ficha .btn-mais', '#app [data-acoes-cadastro]'], so: () => podeClinico(), titulo: 'Relatório em PDF', texto: 'No menu "Mais ações" (⋯), gere o relatório de acompanhamento com a sua logo e o seu CRN: evolução, composição corporal, metas, risco e exames fora do ideal.' },
      { rota: (p) => `#/paciente/${p.id}/anamnese`, alvo: ['#app [data-painel-anamnese]'], requer: 'aba_anamnese', titulo: 'Anamnese', texto: 'Rotina, sono, hidratação, intestino (escala de Bristol), sintomas, recordatório 24 h e frequência alimentar. Salva sozinha enquanto você escreve.' },
      { rota: (p) => `#/paciente/${p.id}/antropometria`, alvo: ['#app [data-painel-antropometria]'], requer: 'aba_antropometria', titulo: 'Antropometria', texto: 'Peso, altura, circunferências e dobras. O sistema calcula IMC, % de gordura (4 protocolos), massa magra e risco cardiometabólico, com gráficos de evolução.' },
      { rota: (p) => `#/paciente/${p.id}/antropometria`, alvo: ['#app [data-acoes-antropometria]'], requer: 'aba_antropometria', titulo: 'Nova avaliação e metas', texto: 'Registre uma avaliação nova a cada consulta e defina metas de peso, gordura e cintura, com o progresso até o prazo.' },
      { rota: (p) => `#/paciente/${p.id}/exames`, alvo: ['#app [data-painel-exames]'], requer: 'aba_exames', titulo: 'Exames laboratoriais', texto: 'Mais de 100 marcadores com faixa ideal e cores. Razões como HOMA-IR e TG/HDL saem calculadas. Clique em um marcador para ver a interpretação e o gráfico.' },
      { rota: (p) => `#/paciente/${p.id}/energia`, alvo: ['#app [data-painel-energia]'], requer: 'aba_energia', titulo: 'Gasto energético', texto: 'Compare as fórmulas de taxa metabólica, escolha o fator de atividade e o objetivo e distribua os macronutrientes. A meta vai para o plano alimentar.' },
      { rota: (p) => `#/paciente/${p.id}/plano`, alvo: ['#app [data-painel-plano]'], requer: 'aba_plano', titulo: 'Plano alimentar', texto: 'Monte o plano com os alimentos da TACO ou parta de um modelo. Medidas caseiras, substituições, PDF para o paciente e lista de compras.' },
      { rota: (p) => `#/paciente/${p.id}/evolucao`, alvo: ['#app [data-painel-evolucao]'], requer: 'aba_evolucao', titulo: 'Evolução', texto: 'Registre cada atendimento (queixas, adesão, conduta) e veja a linha do tempo com avaliações, exames e planos.' },
      { rota: (p) => `#/paciente/${p.id}/evolucao`, alvo: ['#app [data-acoes-evolucao]'], requer: 'aba_evolucao', titulo: 'Atendimento e retorno', texto: 'Daqui você registra o atendimento do dia, agenda o retorno e gera o relatório em PDF.' },
      { rota: (p) => `#/paciente/${p.id}/documentos`, alvo: ['#app [data-painel-documentos]'], requer: 'aba_documentos', titulo: 'Documentos', texto: 'Prescrição de suplementos, pedido de exames, consultas e recibos do paciente, todos com PDF.' },
    ],
  },
  {
    id: 'agenda', titulo: 'Agenda', ic: 'calendario', resumo: 'Consultas e lembretes', requer: 'agenda',
    passos: [
      { rota: '#/agenda', alvo: ['#app .barra-agenda', '#app .cabecalho'], titulo: 'Agenda', texto: 'Veja as consultas por mês, semana ou dia e ande entre as datas pelas setas. Cada consulta mostra o status: agendada, confirmada, realizada ou falta.' },
      { rota: '#/agenda', alvo: ['#app .cabecalho .btn.primario', '#app .cabecalho'], titulo: 'Nova consulta', texto: 'Marque uma consulta por aqui ou clicando num horário livre. Cada consulta tem atalhos de WhatsApp com a mensagem pronta para confirmar ou lembrar o paciente.' },
    ],
  },
  {
    id: 'financeiro', titulo: 'Financeiro', ic: 'dinheiro', resumo: 'Pagamentos, despesas e recibos', requer: 'financeiro',
    passos: [
      { rota: '#/financeiro', alvo: ['#app .barra-agenda', '#app .cabecalho'], titulo: 'Financeiro do mês', texto: 'Escolha o mês pelas setas e alterne entre Visão geral (resultado do mês e pendências), Receitas e Despesas.' },
      { rota: '#/financeiro', alvo: ['#app .cabecalho .acoes', '#app .cabecalho'], titulo: 'Receitas e despesas', texto: 'Lance o que recebeu das consultas (Pix, cartão, dinheiro…) e as despesas do consultório. Cada receita gera recibo em PDF, e o mês pode ser exportado em planilha.' },
    ],
  },
  {
    id: 'biblioteca', titulo: 'Biblioteca', ic: 'modelos', resumo: 'Modelos de plano e orientações',
    passos: [
      { rota: '#/modelos', alvo: ['#app .barra-modelos', '#app .cabecalho'], requer: 'modelos', titulo: 'Modelos de plano', texto: 'Planos prontos para usar como ponto de partida e os seus próprios modelos. Ao criar um plano, dá para ajustar as porções à meta do paciente.' },
      { rota: '#/orientacoes', alvo: ['#app .barra-modelos', '#app .cabecalho'], requer: 'orientacoes', titulo: 'Orientações', texto: 'Textos prontos (hidratação, temperos, comer fora…) para inserir no plano alimentar e no relatório.' },
    ],
  },
  {
    id: 'whatsapp', titulo: 'Conversas do WhatsApp', ic: 'whatsapp', resumo: 'Conversas, funil e lembretes', requer: 'whatsapp', so: () => ehAdmin() && WHATSAPP_AUTOMATICO,
    passos: [
      { rota: '#/whatsapp', alvo: ['#app .grade-config > :first-child', '#app .cabecalho'], titulo: 'Conectar o WhatsApp', texto: 'Escolha como conectar o número do consultório: QR code no celular, um gateway ou a API oficial da Meta.' },
      { rota: '#/conversas', alvo: ['#app .cv-layout', '#app'], titulo: 'Conversas', texto: 'As mensagens dos pacientes chegam aqui para a equipe responder. Ninguém é respondido por inteligência artificial.' },
      { rota: '#/funil', alvo: ['#app .funil-quadro', '#app'], titulo: 'Funil', texto: 'Cada contato anda do primeiro contato ao retorno. As colunas de consulta seguem a agenda sozinhas.' },
      { rota: '#/whatsapp', alvo: ['#app .grade-config', '#app'], titulo: 'Lembretes automáticos', texto: 'Os lembretes de consulta saem sozinhos. As respostas dos pacientes, como pedidos para remarcar, aparecem aqui e no sino de avisos.' },
    ],
  },
  {
    id: 'consultorio', titulo: 'Seu consultório', ic: 'consultorio', resumo: 'PDFs, equipe, ajustes e dados',
    passos: [
      { rota: '#/consultorio', alvo: ['#app [data-secao="consultorio"]', '#app .cabecalho'], so: () => ehAdmin(), titulo: 'Dados do consultório', texto: 'Logo, cor, nome, CRN e contatos que aparecem no cabeçalho e na assinatura de todos os PDFs.' },
      { rota: '#/minha-pagina', alvo: ['#app [data-secao="pagina"]', '#app .cabecalho'], so: () => ehAdmin() && !!SESSAO.conta?.recursos?.site, titulo: 'Página do consultório (em construção)', texto: 'Em teste: no plano Clínica, o consultório ganha um site próprio com apresentação, serviços, botão de agendar pelo WhatsApp e a Área do paciente.' },
      { rota: '#/equipe', alvo: ['#app .cabecalho'], so: () => ehAdmin(), titulo: 'Equipe e acessos', texto: 'Crie acessos para a secretária, que cuida da agenda e do financeiro sem ver dados clínicos, e para outras nutricionistas.' },
      { rota: '#/configuracoes', alvo: ['#app [data-secao="sistema"]', '#app .cabecalho'], so: () => ehAdmin(), titulo: 'Configurações', texto: 'Tudo da conta numa página só: ligue e desligue módulos, abas da ficha e recursos, e abra as outras partes (dados do consultório, exportar dados) quando precisar.' },
      { rota: '#/backup', alvo: ['#app [data-secao="dados"]', '#app .cabecalho'], so: () => ehAdmin(), titulo: 'Exportar dados', texto: 'Com a assinatura ativa, baixe uma cópia de todos os dados da conta quando quiser. As cópias de segurança são feitas no servidor todos os dias.' },
    ],
  },
];

// passos que valem para quem está usando agora (respeita configurações e permissões)
function passosDoTour(paciente) {
  const lista = [];
  CAPITULOS_TOUR.forEach((cap, c) => {
    if (cap.requer && !ativo(cap.requer)) return;
    if (cap.so && !cap.so()) return;
    if (cap.precisaPaciente && !paciente) {
      lista.push({ cap: c, rota: '#/pacientes', alvo: ['#app .cabecalho .btn.primario'], titulo: 'Ficha do paciente',
        texto: 'Assim que você cadastrar o primeiro paciente, a ficha mostra as abas de anamnese, antropometria, exames, gasto energético, plano alimentar, evolução e documentos. Rode o tour de novo depois para ver cada uma.' });
      return;
    }
    for (const p of cap.passos) {
      if (p.requer && !ativo(p.requer)) continue;
      if (p.so && !p.so()) continue;
      lista.push({ ...p, cap: c, rota: typeof p.rota === 'function' ? p.rota(paciente) : p.rota });
    }
  });
  // fim do tour: a responsável pela conta vai para Configurações, para deixar o sistema do jeito dela (e o tour
  // fecha deixando-a lá). Quem não acessa Configurações (secretária, nutricionista da equipe) volta ao Início.
  lista.push(ehAdmin()
    ? { cap: -1, final: true, rota: '#/configuracoes', alvo: ['#app [data-secao="sistema"] .grupo-essencial', '#app .config-nav', '#app .cabecalho'],
      titulo: 'Agora vamos deixar do seu jeitinho?',
      texto: 'Ligue só o que faz parte do seu atendimento, escolha o tema e confira os dados do consultório que saem nos PDFs. Nada é apagado ao desligar. Para rever o tour, use "Conhecer o sistema" no Início.' }
    : { cap: -1, rota: '#/', alvo: [], titulo: 'Pronto!', texto: 'Você conheceu o Ervo. Reabra este tour quando quiser pelo botão "Conhecer o sistema" no Início.' });
  return lista;
}

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

const visivel = (el) => el && el.isConnected && el.getClientRects().length && !el.closest('[hidden]');
const acharAlvo = (seletores, velhos) => {
  for (const s of seletores) {
    const el = [...document.querySelectorAll(s)].find((e) => visivel(e) && !velhos.some((v) => v.contains(e)));
    if (el) return el;
  }
  return null;
};

// espera a tela nova desenhar e o elemento aparecer. As telas carregam dados antes de trocar o
// conteúdo do #app, então durante a espera a tela anterior ainda está lá: "velhos" são esses
// elementos, que não podem ser destacados (sumiriam logo em seguida e o destaque ficaria no vazio).
async function esperarAlvo(seletores, velhos = [], limite = 4000) {
  const inicio = Date.now();
  while (Date.now() - inicio < limite) {
    const el = acharAlvo(seletores, velhos);
    if (el) {
      await esperar(150); // a tela pode se redesenhar logo depois de abrir
      if (visivel(el)) return el;
      continue;
    }
    await esperar(120);
  }
  return acharAlvo(seletores, []);
}

let tourAbrindo = false; // enquanto busca o paciente de exemplo: um segundo clique não abre outro tour

async function iniciarTour() {
  if (tourAbrindo || document.querySelector('.tour')) return;
  const origem = document.activeElement;
  let paciente = null;
  if (podeClinico() || ativo('aba_documentos')) {
    tourAbrindo = true;
    try { paciente = (await api('GET', '/api/pacientes?ativo=1'))[0] || null; } catch { paciente = null; }
    tourAbrindo = false;
  }
  const passos = passosDoTour(paciente);
  const capitulosUsados = [...new Set(passos.map((p) => p.cap).filter((c) => c >= 0))];
  let i = 0;
  let geracao = 0; // descarta navegações antigas quando a pessoa clica rápido

  // ----- estrutura -----
  const destaque = h('div.tour-destaque', { 'aria-hidden': 'true' });
  const capitulo = h('span.tour-capitulo');
  const contador = h('span.tour-contador');
  const titulo = h('h3', { id: 'tour-titulo' });
  const texto = h('p');
  const barra = h('div.tour-barra', {}, h('span'));
  const voltar = h('button.btn', { type: 'button', texto: 'Voltar' });
  const proximo = h('button.btn.primario', { type: 'button' });
  const caixa = h('div.tour-caixa', { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'tour-titulo', tabindex: '-1' },
    h('div.tour-topo', {}, capitulo, contador), barra, titulo, texto,
    h('div.tour-acoes', {}, h('button.btn.btn-pular', { type: 'button', texto: 'Sair', onclick: () => fim(false) }), h('span.espaco'), voltar, proximo));
  const camada = h('div.tour', {}, destaque, caixa);

  // ----- posição da caixa ao lado do destaque, sempre dentro da tela -----
  let alvoAtual = null;
  function posicionar(alvo) {
    const margem = 12, cw = Math.min(380, innerWidth - 2 * margem);
    caixa.style.width = `${cw}px`;
    const ch = caixa.offsetHeight;
    if (!alvo) {
      destaque.style.opacity = '0';
      caixa.style.left = `${(innerWidth - cw) / 2}px`;
      caixa.style.top = `${Math.max(margem, (innerHeight - ch) / 2)}px`;
      return;
    }
    const r = alvo.getBoundingClientRect();
    const m = 6;
    const vis = { left: Math.max(r.left, 0), top: Math.max(r.top, 0), right: Math.min(r.right, innerWidth), bottom: Math.min(r.bottom, innerHeight) };
    Object.assign(destaque.style, { opacity: '1', left: `${vis.left - m}px`, top: `${vis.top - m}px`, width: `${vis.right - vis.left + 2 * m}px`, height: `${vis.bottom - vis.top + 2 * m}px` });
    const cabe = { direita: vis.right + 16 + cw <= innerWidth - margem, esquerda: vis.left - 16 - cw >= margem, abaixo: vis.bottom + 14 + ch <= innerHeight - margem, acima: vis.top - 14 - ch >= margem };
    let x, y;
    if (cabe.direita) { x = vis.right + 16; y = vis.top; }
    else if (cabe.esquerda) { x = vis.left - 16 - cw; y = vis.top; }
    else if (cabe.abaixo) { x = vis.left; y = vis.bottom + 14; }
    else if (cabe.acima) { x = vis.left; y = vis.top - 14 - ch; }
    else { x = innerWidth - cw - margem; y = innerHeight - ch - margem; } // alvo grande: caixa no canto
    caixa.style.left = `${Math.min(Math.max(margem, x), innerWidth - cw - margem)}px`;
    caixa.style.top = `${Math.min(Math.max(margem, y), innerHeight - ch - margem)}px`;
  }

  // ----- mostrar um passo -----
  async function ir(n) {
    i = n;
    const minha = ++geracao;
    const p = passos[i];
    guardar(chaveDoUsuario(CHAVE_TOUR_PASSO), String(i));
    const cap = CAPITULOS_TOUR[p.cap];
    capitulo.textContent = cap ? cap.titulo : 'Fim do tour';
    const doCap = passos.filter((x) => x.cap === p.cap);
    contador.textContent = cap ? `${doCap.indexOf(p) + 1} de ${doCap.length}` : '';
    barra.firstChild.style.width = `${((i + 1) / passos.length) * 100}%`;
    titulo.textContent = p.titulo;
    texto.textContent = p.alvo.length ? 'Abrindo…' : p.texto;
    voltar.hidden = i === 0;
    proximo.textContent = i === passos.length - 1 ? (p.final ? 'Vamos lá' : 'Concluir') : 'Próximo';
    caixa.classList.add('carregando');

    const trocouTela = (rotaAtual() || '#/') !== p.rota;
    const velhos = trocouTela ? [...document.getElementById('app').children] : [];
    if (trocouTela) irPara(p.rota);
    const alvo = p.alvo.length ? await esperarAlvo(p.alvo, velhos) : null;
    if (minha !== geracao) return; // a pessoa já foi para outro passo
    caixa.classList.remove('carregando');
    if (alvo) {
      alvo.scrollIntoView({ block: 'center', inline: 'nearest' });
      await esperar(60);
    }
    alvoAtual = alvo;
    texto.textContent = p.texto;
    posicionar(alvo);
    caixa.classList.remove('passo'); void caixa.offsetWidth; caixa.classList.add('passo');
    proximo.focus();
  }

  function fim(concluiu) {
    geracao++;
    camada.remove();
    clearInterval(vigia);
    document.removeEventListener('keydown', teclas, true);
    removeEventListener('resize', aoRedimensionar);
    guardar(chaveDoUsuario(CHAVE_TOUR), 'visto');
    marcarTourVisto();
    guardar(chaveDoUsuario(CHAVE_TOUR_PASSO), concluiu ? '' : String(i));
    // concluiu: fica na tela do último passo (Configurações para a responsável, Início para os demais)
    const destino = passos[passos.length - 1].rota;
    if (concluiu && (rotaAtual() || '#/') !== destino) irPara(destino);
    origem?.focus?.();
  }

  const teclas = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); fim(false); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); proximo.click(); }
    else if (e.key === 'ArrowLeft' && i > 0) { e.preventDefault(); voltar.click(); }
    else if (e.key === 'Tab') { // foco preso na caixa do tour
      const f = [...caixa.querySelectorAll('button:not([hidden])')].filter((b) => b.getClientRects().length);
      const k = f.indexOf(document.activeElement);
      e.preventDefault();
      f[(k + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
    }
  };
  const aoRedimensionar = () => posicionar(alvoAtual);
  // se a tela se redesenhar com o tour aberto (ex.: dados que chegam depois), acha o elemento de novo
  const vigia = setInterval(() => {
    if (!alvoAtual || alvoAtual.isConnected || caixa.classList.contains('carregando')) return;
    const novo = acharAlvo(passos[i].alvo, []);
    alvoAtual = novo;
    posicionar(novo);
  }, 400);

  voltar.onclick = () => { if (i > 0) ir(i - 1); };
  proximo.onclick = () => { if (i === passos.length - 1) fim(true); else ir(i + 1); };
  document.addEventListener('keydown', teclas, true);
  addEventListener('resize', aoRedimensionar);
  document.body.append(camada);

  // abertura: tour completo ou continuar de onde parou
  let salvo = null;
  try { salvo = Number(localStorage.getItem(chaveDoUsuario(CHAVE_TOUR_PASSO))); } catch { /* sem armazenamento */ }
  const podeContinuar = Number.isInteger(salvo) && salvo > 0 && salvo < passos.length - 1;
  destaque.style.opacity = '0';
  capitulo.textContent = 'Conhecer o sistema';
  contador.textContent = `${capitulosUsados.length} capítulos`;
  barra.firstChild.style.width = '0%';
  titulo.textContent = 'Boas-vindas ao Ervo';
  texto.textContent = `Vamos passar por cada parte do sistema, abrindo as telas de verdade${paciente ? ` (a ficha usa o cadastro de ${paciente.nome.split(' ')[0]} como exemplo)` : ''}. Leva uns 3 minutos e dá para sair a qualquer momento.`;
  voltar.hidden = true;
  proximo.textContent = podeContinuar ? 'Continuar de onde parei' : 'Começar o tour';
  proximo.onclick = () => { proximo.onclick = () => { if (i === passos.length - 1) fim(true); else ir(i + 1); }; ir(podeContinuar ? salvo : 0); };
  posicionar(null);
  proximo.focus();
}
