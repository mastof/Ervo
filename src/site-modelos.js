// Modelos de página inteira para a "Página do consultório": cada um é um visual (tema) + blocos com textos de
// exemplo e algumas camadas soltas (formas, textos), prontos para a nutricionista trocar pelo dela no construtor.
// Aplicar um modelo substitui a página (com confirmação no construtor, e dá para desfazer).
// Regras dos textos: nada inventado sobre a pessoa. O que só ela sabe (nome, formação, números, preços, depoimentos)
// vem [entre colchetes]; o construtor avisa antes de publicar se ainda sobrou algum.
// Os seis são desenhos próprios do Ervo, feitos a partir de várias referências de sites de nutrição (só a direção
// visual: layout, textos e formas são do Ervo). Cada bloco passa pelo mesmo filtro da página (limpar), então um
// modelo nunca grava campo inválido.

const destaque = (titulo, subtitulo, extra = {}) => ({ tipo: 'destaque', variante: 'imagem', titulo, subtitulo, selo: '', mostrar_whatsapp: true, mostrar_portal: true, imagem: null, estilo: { espaco: 'g' }, ...extra });
const sobre = (titulo, variante = 'imagem-esquerda', extra = {}) => ({ tipo: 'sobre', variante, titulo, texto: SOBRE, imagem: null, estilo: {}, ...extra });
const servicos = (titulo, introducao, itens, variante = 'grade', estilo = {}) => ({ tipo: 'servicos', variante, titulo, introducao, itens, estilo });
const contato = (estilo = {}) => ({ tipo: 'contato', variante: 'colunas', titulo: 'Atendimento', horarios: '', endereco: '', mostrar_contatos: true, mostrar_portal: true, estilo });
const chamada = (titulo, texto, estilo = {}) => ({ tipo: 'chamada', variante: 'faixa', titulo, texto, botao: '', acao: 'whatsapp', estilo });
const perguntas = (estilo = { largura: 'estreita' }) => ({ tipo: 'perguntas', variante: 'lista', titulo: 'Perguntas frequentes', itens: PERGUNTAS, estilo });
const depoimentos = (titulo, variante = 'grade', estilo = { colunas: '2' }) => ({ tipo: 'depoimentos', variante, titulo, itens: DEPOIMENTOS, estilo });
// camadas soltas dos modelos (posição e largura em % do palco de até 1200 px; altura em % da largura)
const forma = (tipoForma, x, y, l, a, extra = {}) => ({ tipo: 'forma', forma: tipoForma, x, y, l, a, nivel: 'fundo', celular: 'ocultar', opacidade: 100,
  preenchimento: { tipo: 'cor', cor1: 'marca', cor2: 'acento', angulo: 135 }, ...extra });
const textoSolto = (texto, x, y, l, extra = {}) => ({ tipo: 'texto', texto, x, y, l, a: 10, ...extra });

const SERVICOS = {
  consulta: { titulo: 'Consulta nutricional', descricao: 'Avaliação completa, conversa sobre a sua rotina e um plano alimentar feito para você.' },
  reeducacao: { titulo: 'Reeducação alimentar', descricao: 'Mudanças possíveis e sem terrorismo, no seu ritmo, para durar.' },
  emagrecimento: { titulo: 'Emagrecimento saudável', descricao: 'Perda de peso com saúde, sem dietas da moda e com acompanhamento de perto.' },
  esportiva: { titulo: 'Nutrição esportiva', descricao: 'Alimentação para treinar melhor, recuperar mais rápido e alcançar seus objetivos.' },
  intestinal: { titulo: 'Saúde intestinal', descricao: 'Cuidado com o intestino e com o bem-estar no dia a dia.' },
  gestacao: { titulo: 'Gestação e amamentação', descricao: 'Alimentação segura para a mãe e o bebê, da gestação à amamentação.' },
  infantil: { titulo: 'Nutrição infantil', descricao: 'Introdução alimentar e hábitos saudáveis desde cedo, com a família junto.' },
  online: { titulo: 'Atendimento online', descricao: 'A mesma consulta, de onde você estiver, com o plano no seu celular.' },
  doencas: { titulo: 'Diabetes, colesterol e pressão', descricao: 'Plano alimentar que ajuda a controlar os exames, com acompanhamento.' },
};
const PASSOS = [
  { titulo: 'Agende', descricao: 'Toque em "Agendar pelo WhatsApp" e escolha o melhor horário.' },
  { titulo: 'Primeira consulta', descricao: 'Conversamos sobre sua rotina, seus objetivos e fazemos a avaliação.' },
  { titulo: 'Plano e acompanhamento', descricao: 'Você recebe o plano e conta com os retornos para ajustar o caminho.' },
];
const PERGUNTAS = [
  { pergunta: 'Como é a primeira consulta?', resposta: 'Conversamos sobre sua rotina, alimentação, sono e objetivos, e fazemos a avaliação. Depois você recebe o plano alimentar. [Ajuste: duração e o que levar.]' },
  { pergunta: 'Atende online?', resposta: '[Sim / Não. Explique como funciona a consulta online.]' },
  { pergunta: 'Aceita convênio?', resposta: '[Diga quais convênios aceita, ou se emite recibo para reembolso.]' },
  { pergunta: 'De quanto em quanto tempo são os retornos?', resposta: '[Ex.: a cada 30 dias, ou conforme o seu objetivo.]' },
];
const SOBRE = '[Conte sua formação, há quanto tempo atende e como é o seu jeito de acompanhar cada paciente.]\n\n[Fale das áreas em que mais atua e do que o paciente pode esperar do acompanhamento.]';
const DEPOIMENTOS = [
  { texto: '[Escreva aqui um depoimento autorizado pelo paciente.]', autor: '[Nome ou iniciais]' },
  { texto: '[Outro depoimento autorizado. Publique só com a permissão do paciente.]', autor: '[Nome ou iniciais]' },
];
const NUMEROS = [{ valor: '[00]', rotulo: 'anos de experiência' }, { valor: '[000]+', rotulo: 'pacientes acompanhados' }, { valor: '[00]', rotulo: 'especializações e cursos' }];
const FORMACAO = [
  { ano: '[Ano]', titulo: 'Graduação em Nutrição', local: '[Instituição]' },
  { ano: '[Ano]', titulo: '[Especialização ou pós-graduação]', local: '[Instituição]' },
  { ano: '[Ano]', titulo: '[Curso ou certificação]', local: '[Instituição]' },
];
const LOCAIS = [
  { nome: 'Consultório', endereco: '[Rua, número – bairro – cidade/UF]', texto: '[Dias e horários do atendimento presencial.]', modalidade: 'presencial', imagem: null },
  { nome: 'Online', endereco: '', texto: 'Consulta por videochamada, de onde você estiver, com o plano no celular.', modalidade: 'online', imagem: null },
];
const plano = (nome, periodo, inclui, extra = {}) => ({ nome, preco: '[R$ 000]', periodo, descricao: '', inclui, selo: '', botao: '', destaque: false, ...extra });

export const MODELOS_PAGINA = [
  {
    id: 'salvia', nome: 'Sálvia', tema: 'salvia',
    descricao: 'Editorial e calmo: creme e verde-sálvia, títulos com serifa, foto em arco e um método em três pilares.',
    blocos: [
      destaque('Uma alimentação que *cabe na sua vida*', 'Acompanhamento nutricional sem dietas da moda: um plano possível, construído junto com você.'),
      sobre('Prazer, eu sou [seu nome]'),
      { tipo: 'metodo', variante: 'faixa', selo: 'Como eu trabalho', titulo: 'Três pilares para *mudanças que duram*', introducao: '', estilo: { colunas: '3' },
        itens: [{ titulo: 'Escuta', texto: 'Entender sua rotina, sua história com a comida e o que já tentou.' },
          { titulo: 'Plano possível', texto: 'Um plano que respeita seus horários, seus gostos e o seu orçamento.' },
          { titulo: 'Constância', texto: 'Retornos para ajustar o caminho e reconhecer cada avanço.' }],
        camadas: [forma('anel', 76, -24, 36, 36, { preenchimento: { tipo: 'cor', cor1: '#ffffff' }, borda: 2, opacidade: 30 }),
          forma('circulo', 91, 70, 4, 4, { preenchimento: { tipo: 'cor', cor1: 'acento' }, opacidade: 80 })] },
      servicos('Áreas de atuação', '', [SERVICOS.consulta, SERVICOS.emagrecimento, SERVICOS.intestinal, SERVICOS.gestacao, SERVICOS.doencas], 'lista'),
      { tipo: 'formacao', variante: 'linha', titulo: 'Formação', introducao: '', imagem: null, itens: FORMACAO, estilo: {} },
      depoimentos('O que dizem os *pacientes*'),
      { tipo: 'locais', variante: 'cartoes', titulo: 'Onde atendo', introducao: '', itens: LOCAIS, estilo: { colunas: '2' } },
      perguntas(),
      chamada('Vamos começar?', 'Agende sua primeira consulta e dê o primeiro passo hoje.'),
      contato(),
    ],
  },
  {
    id: 'terracota', nome: 'Terracota', tema: 'terracota',
    descricao: 'Acolhedor: seções claras e escuras, tons de terra, planos com o mais escolhido em destaque e fotos em movimento.',
    blocos: [
      destaque('Comer bem *sem culpa* e sem regras impossíveis', 'Nutrição acolhedora para quem quer cuidar da saúde e fazer as pazes com a comida.'),
      sobre('Quem vai cuidar de você', 'imagem-direita'),
      { tipo: 'paraquem', variante: 'cartoes', titulo: 'Para quem é', introducao: '', chamada: 'Se você se reconheceu em algum desses pontos, vamos conversar.', botao: 'Quero agendar', estilo: { colunas: '3' },
        itens: [{ titulo: 'Quer emagrecer sem sofrimento', texto: '', icone: 'balanca' }, { titulo: 'Vive no efeito sanfona', texto: '', icone: 'grafico' },
          { titulo: 'Tem uma rotina corrida', texto: '', icone: 'relogio' }, { titulo: 'Quer mais disposição', texto: '', icone: 'raio' },
          { titulo: 'Cuida de uma condição de saúde', texto: '', icone: 'coracao' }, { titulo: 'Está gestante ou amamentando', texto: '', icone: 'pessoa' }] },
      { tipo: 'incluso', variante: 'grade', titulo: 'O que está incluso', introducao: '', estilo: { colunas: '3' },
        itens: [{ titulo: 'Avaliação completa', texto: 'Hábitos, rotina, exames e medidas.', icone: 'check' },
          { titulo: 'Plano alimentar individual', texto: 'Feito para a sua rotina e os seus gostos.', icone: 'prato' },
          { titulo: 'Receitas e lista de compras', texto: 'Para facilitar o dia a dia na cozinha.', icone: 'maca' },
          { titulo: 'Suporte entre as consultas', texto: 'Dúvidas respondidas no caminho.', icone: 'mensagem' },
          { titulo: 'Retornos para ajustes', texto: 'O plano acompanha a sua evolução.', icone: 'relogio' },
          { titulo: 'Materiais de apoio', texto: 'Orientações para consultar quando precisar.', icone: 'ideia' }] },
      { tipo: 'frase', variante: 'faixa', texto: 'Saúde é feita de *escolhas possíveis*, repetidas todos os dias.', autor: '', estilo: {},
        camadas: [textoSolto('“', 6, 2, 12, { tamanho: 160, fonte: 'serifa', peso: '700', cor: 'acento', opacidade: 45, nivel: 'fundo', celular: 'ocultar' })] },
      { tipo: 'galeria', variante: 'movimento', titulo: 'Conheça o consultório', imagens: [], estilo: {} },
      { tipo: 'planos', variante: 'cartoes', titulo: 'Planos e valores', introducao: '', observacao: '[Formas de pagamento e se emite recibo para reembolso.]', estilo: { colunas: '3' },
        itens: [plano('Consulta', 'por consulta', 'Consulta completa\nPlano alimentar individual'),
          plano('Trimestral', 'por 3 meses', 'Consultas de retorno\nPlano ajustado a cada retorno\nSuporte entre as consultas', { selo: 'Mais escolhido', destaque: true }),
          plano('Semestral', 'por 6 meses', 'Tudo do trimestral\nMais tempo para consolidar os hábitos')] },
      depoimentos('O que dizem os *pacientes*', 'destaque', {}),
      perguntas(),
      chamada('Pronto para começar?', 'Agende sua primeira consulta pelo WhatsApp.'),
      contato(),
    ],
  },
  {
    id: 'essencial', nome: 'Essencial', tema: 'essencial',
    descricao: 'Clínico e sofisticado: letras finas e grandes, um dourado discreto, comparativo e linha do tempo da formação.',
    blocos: [
      destaque('Nutrição clínica com *precisão* e cuidado', 'Avaliação detalhada, plano individual e acompanhamento próximo, presencial ou online.'),
      { tipo: 'paraquem', variante: 'lista', titulo: 'Você se identifica?', introducao: '', chamada: 'Existe um caminho mais simples. Vamos encontrar o seu.', botao: 'Agendar avaliação', estilo: {},
        itens: [{ titulo: 'Cansaço que não passa', texto: '', icone: 'lua' }, { titulo: 'Exames alterados', texto: '', icone: 'grafico' },
          { titulo: 'Dificuldade para manter o peso', texto: '', icone: 'balanca' }, { titulo: 'Desconforto digestivo', texto: '', icone: 'gota' },
          { titulo: 'Pouco tempo para cozinhar', texto: '', icone: 'relogio' }, { titulo: 'Já tentou várias dietas', texto: '', icone: 'ideia' }] },
      { tipo: 'frase', variante: 'faixa', texto: 'Cada pessoa é única. *O plano também.*', autor: '', estilo: {},
        camadas: [forma('linha', 6, 49, 12, 1, { preenchimento: { tipo: 'cor', cor1: 'acento' }, borda: 1 }), forma('linha', 82, 49, 12, 1, { preenchimento: { tipo: 'cor', cor1: 'acento' }, borda: 1 })] },
      { tipo: 'comparativo', variante: 'colunas', titulo: 'Por que ter acompanhamento', coluna_a: 'Por conta própria', coluna_b: 'Com acompanhamento', estilo: {},
        itens: [{ a: 'Dietas prontas e restritivas', b: 'Plano feito para a sua rotina' }, { a: 'Sem saber se está no caminho', b: 'Retornos com ajustes' },
          { a: 'Informação desencontrada', b: 'Orientação baseada em evidências' }, { a: 'Resultados que não se mantêm', b: 'Hábitos que ficam' }] },
      { tipo: 'metodo', variante: 'cartoes', selo: '', titulo: 'Como funciona o acompanhamento', introducao: '', estilo: { colunas: '4' },
        itens: [{ titulo: 'Avaliação', texto: 'História, rotina, exames e composição corporal.' }, { titulo: 'Estratégia', texto: 'Objetivos claros e um plano para alcançá-los.' },
          { titulo: 'Ajustes', texto: 'Retornos para revisar e adaptar o plano.' }, { titulo: 'Autonomia', texto: 'Você aprende a fazer boas escolhas sozinho.' }] },
      sobre('Sobre mim'),
      { tipo: 'formacao', variante: 'linha', titulo: 'Formação', introducao: '', imagem: null, itens: FORMACAO, estilo: {} },
      { tipo: 'equipe', variante: 'lista', titulo: 'Equipe', introducao: '', estilo: { colunas: '2' },
        itens: [{ nome: '[Nome]', cargo: 'Nutricionista', registro: '[CRN]', texto: '[Breve apresentação.]', imagem: null },
          { nome: '[Nome]', cargo: '[Função]', registro: '', texto: '[Breve apresentação.]', imagem: null }] },
      { tipo: 'locais', variante: 'cartoes', titulo: 'Onde atendo', introducao: '', itens: LOCAIS, estilo: { colunas: '2' } },
      perguntas(),
      chamada('Agende sua avaliação', 'Atendimento presencial e online.'),
      contato(),
    ],
  },
  {
    id: 'frescor', nome: 'Frescor', tema: 'frescor',
    descricao: 'Alegre e jovem: topo em degradê com pontinhos, foto redonda sobre forma orgânica e onda separando as seções.',
    blocos: [
      destaque('Alimentação leve, *gostosa* e do seu jeito', 'Planos práticos para a sua rotina, com receitas simples e acompanhamento de perto.', {
        camadas: [forma('onda', -50, 92, 200, 6, { preenchimento: { tipo: 'cor', cor1: 'fundo' }, celular: 'mostrar' })] }),
      { tipo: 'passos', variante: 'cartoes', titulo: 'Como *funciona*', introducao: '', itens: PASSOS, estilo: { alinhamento: 'centro', colunas: '3' } },
      { tipo: 'paraquem', variante: 'cartoes', titulo: 'Para cada fase da vida', introducao: '', chamada: '', botao: '', estilo: { colunas: '4', alinhamento: 'centro' },
        itens: [{ titulo: 'Crianças', texto: 'Hábitos saudáveis desde cedo.', icone: 'pessoa' }, { titulo: 'Gestantes', texto: 'Cuidado com a mãe e o bebê.', icone: 'coracao' },
          { titulo: 'Esportistas', texto: 'Mais energia para treinar.', icone: 'corrida' }, { titulo: 'Adultos e idosos', texto: 'Saúde e disposição.', icone: 'folha' }] },
      servicos('Como posso *ajudar*', '', [SERVICOS.reeducacao, SERVICOS.emagrecimento, SERVICOS.esportiva, SERVICOS.infantil, SERVICOS.gestacao, SERVICOS.online], 'grade', { colunas: '3' }),
      { ...depoimentos('Quem já começou', 'destaque', {}),
        camadas: [forma('circulo', 30, 8, 40, 30, { preenchimento: { tipo: 'cor', cor1: 'suave' }, desfoque: 40 })] },
      { tipo: 'planos', variante: 'cartoes', titulo: 'Escolha o seu plano', introducao: '', observacao: '[Formas de pagamento.]', estilo: { colunas: '2', largura: 'media' },
        itens: [plano('Consulta', 'por consulta', 'Consulta completa\nPlano alimentar\nReceitas práticas'),
          plano('Acompanhamento', 'por 3 meses', 'Consultas de retorno\nPlano ajustado\nSuporte pelo WhatsApp', { selo: 'Mais escolhido', destaque: true })] },
      perguntas(),
      chamada('Bora começar?', 'Agende pelo WhatsApp em menos de um minuto.'),
      contato(),
    ],
  },
  {
    id: 'botanica', nome: 'Botânica', tema: 'botanica',
    descricao: 'Natural e sereno: areia e verde-folha, serifa de alto contraste, foto em forma de folha e galeria.',
    blocos: [
      destaque('Comida de verdade, *saúde* de verdade', 'Uma nutrição gentil, baseada em alimentos naturais e no respeito ao seu corpo.'),
      sobre('Olá, que bom ter você aqui', 'imagem-direita', {
        camadas: [forma('blob2', -3, 58, 14, 14, { opacidade: 18 }), forma('blob1', 90, 6, 9, 9, { preenchimento: { tipo: 'cor', cor1: 'acento' }, opacidade: 35 })] }),
      servicos('Atendimentos', '', [SERVICOS.consulta, SERVICOS.reeducacao, SERVICOS.intestinal, SERVICOS.gestacao, SERVICOS.online], 'lista'),
      { tipo: 'incluso', variante: 'lista', titulo: 'Em cada acompanhamento', introducao: '', estilo: {},
        itens: [{ titulo: 'Plano alimentar com comida de verdade', texto: '', icone: 'folha' }, { titulo: 'Receitas simples e da estação', texto: '', icone: 'maca' },
          { titulo: 'Lista de compras', texto: '', icone: 'check' }, { titulo: 'Retornos para ajustes', texto: '', icone: 'relogio' }] },
      { tipo: 'galeria', variante: 'grade', titulo: 'Do consultório e da cozinha', imagens: [], estilo: {} },
      depoimentos('Histórias de quem *mudou a rotina*'),
      { tipo: 'formacao', variante: 'linha', titulo: 'Formação', introducao: '', imagem: null, itens: FORMACAO, estilo: {} },
      { tipo: 'frase', variante: 'simples', texto: 'O que você come hoje é *cuidado* com quem você vai ser amanhã.', autor: '', estilo: {} },
      chamada('Vamos conversar?', 'Agende sua primeira consulta.'),
      contato(),
    ],
  },
  {
    id: 'mare', nome: 'Maré', tema: 'mare',
    descricao: 'Saúde moderna: azul-petróleo e verde-água, números, planos e uma seção livre de chamada com formas.',
    blocos: [
      destaque('Nutrição *moderna* para uma vida mais leve', 'Consultas presenciais e online, plano no celular e acompanhamento entre as consultas.'),
      { tipo: 'numeros', variante: 'faixa', titulo: '', itens: NUMEROS, estilo: {} },
      { tipo: 'incluso', variante: 'grade', titulo: 'Por que fazer *acompanhamento*', introducao: '', estilo: { colunas: '3' },
        itens: [{ titulo: 'Plano sob medida', texto: 'Nada de dieta pronta: tudo pensado para você.', icone: 'prato' },
          { titulo: 'Resultados que ficam', texto: 'Hábitos construídos no seu ritmo.', icone: 'grafico' },
          { titulo: 'Perto de você', texto: 'Suporte entre as consultas.', icone: 'mensagem' }] },
      { tipo: 'passos', variante: 'linha', titulo: 'Como funciona', introducao: '', itens: PASSOS, estilo: {} },
      { tipo: 'locais', variante: 'cartoes', titulo: 'Presencial ou online', introducao: '', itens: LOCAIS, estilo: { colunas: '2' } },
      { tipo: 'planos', variante: 'cartoes', titulo: 'Planos', introducao: '', observacao: '[Formas de pagamento e reembolso.]', estilo: { colunas: '3' },
        itens: [plano('Consulta', 'por consulta', 'Avaliação completa\nPlano alimentar'),
          plano('Trimestral', 'por 3 meses', 'Retornos mensais\nPlano ajustado\nSuporte entre as consultas', { selo: 'Mais escolhido', destaque: true }),
          plano('Semestral', 'por 6 meses', 'Tudo do trimestral\nAvaliações de evolução')] },
      depoimentos('O que dizem os *pacientes*'),
      { tipo: 'livre', variante: 'livre', estilo: { altura: 'p' },
        fundo: { tipo: 'gradiente', cor1: 'marca', cor2: 'acento', angulo: 120 },
        camadas: [
          forma('anel', 70, -30, 34, 34, { preenchimento: { tipo: 'cor', cor1: '#ffffff' }, borda: 3, opacidade: 35 }),
          forma('circulo', 88, 62, 9, 9, { preenchimento: { tipo: 'cor', cor1: '#ffffff' }, opacidade: 25 }),
          textoSolto('Pronto para dar o primeiro passo?', 8, 22, 54, { tamanho: 42, peso: '800', fonte: 'titulo', cor: '#ffffff', linha: 1.1, nivel: 'frente' }),
          textoSolto('Agende sua consulta pelo WhatsApp. Atendimento presencial e online.', 8, 52, 46, { tamanho: 18, peso: '400', cor: '#ffffff', linha: 1.5, nivel: 'frente' }),
          { tipo: 'botao', texto: 'Agendar consulta', acao: 'whatsapp', estilo: 'claro', tamanho: 16, raio: 10, x: 8, y: 72, l: 17, a: 4, nivel: 'frente' },
        ] },
      perguntas(),
      contato(),
    ],
  },
];

// ---------- página inicial (o que o editor mostra na primeira vez) ----------
// Uma página completa, com as seções mais usadas já na ordem, preenchida com o que o consultório já cadastrou
// (nome da nutricionista, CRN, especialização, endereço, horários e se atende presencial/online). O resto fica
// [entre colchetes] para ela trocar. c: identidade do consultório; a: ajustes de atendimento; horarios: texto pronto.
export function paginaInicial(c = {}, a = null, horarios = '') {
  const modalidade = ['presencial', 'online', 'ambos'].includes(a?.modalidade) ? a.modalidade : 'ambos';
  const presencial = modalidade !== 'online';
  const online = modalidade !== 'presencial';
  const comoAtende = { presencial: 'Atendimento presencial', online: 'Atendimento online, de onde você estiver', ambos: 'Atendimento presencial e online' }[modalidade];
  const locais = [];
  if (presencial) locais.push({ nome: 'Consultório', endereco: c.endereco || '[Rua, número – bairro – cidade/UF]', texto: horarios || '[Dias e horários do atendimento presencial.]', modalidade: 'presencial', imagem: null });
  if (online) locais.push({ nome: 'Online', endereco: '', texto: 'Consulta por videochamada, de onde você estiver, com o plano no celular.', modalidade: 'online', imagem: null });
  const perguntasDoConsultorio = PERGUNTAS.map((p) => (p.pergunta === 'Atende online?'
    ? { ...p, resposta: online ? 'Sim. A consulta online é por videochamada e você recebe o plano alimentar no celular. [Ajuste: como funciona a avaliação a distância.]' : 'Por enquanto o atendimento é só presencial. [Ajuste se mudar.]' }
    : p));
  return {
    tema: 'mare',
    blocos: [
      destaque('Nutrição que cabe na *sua rotina*', `${comoAtende}. Plano alimentar feito para você e acompanhamento de perto.`, { selo: c.especializacao || '' }),
      { tipo: 'numeros', variante: 'faixa', titulo: '', itens: NUMEROS, estilo: {} },
      sobre(c.nutricionista ? `Prazer, eu sou *${c.nutricionista}*` : 'Quem vai cuidar de você', 'imagem-esquerda'),
      servicos('Como posso te ajudar', '', [SERVICOS.consulta, SERVICOS.reeducacao, SERVICOS.emagrecimento, online ? SERVICOS.online : SERVICOS.doencas]),
      { tipo: 'paraquem', variante: 'cartoes', titulo: 'Para quem é', introducao: '', chamada: 'Se você se reconheceu em algum desses pontos, vamos conversar.', botao: 'Quero agendar', estilo: { colunas: '3' },
        itens: [{ titulo: 'Quer emagrecer sem sofrimento', texto: '', icone: 'balanca' }, { titulo: 'Vive no efeito sanfona', texto: '', icone: 'grafico' },
          { titulo: 'Tem uma rotina corrida', texto: '', icone: 'relogio' }, { titulo: 'Quer mais disposição', texto: '', icone: 'raio' },
          { titulo: 'Cuida de uma condição de saúde', texto: '', icone: 'coracao' }, { titulo: 'Quer comer melhor em família', texto: '', icone: 'casa' }] },
      { tipo: 'passos', variante: 'linha', titulo: 'Como funciona', introducao: '', itens: PASSOS, estilo: {} },
      { tipo: 'incluso', variante: 'grade', titulo: 'O que está incluso', introducao: '', estilo: { colunas: '3' },
        itens: [{ titulo: 'Avaliação completa', texto: 'Hábitos, rotina, exames e medidas.', icone: 'check' },
          { titulo: 'Plano alimentar individual', texto: 'Feito para a sua rotina e os seus gostos.', icone: 'prato' },
          { titulo: 'Receitas e lista de compras', texto: 'Para facilitar o dia a dia na cozinha.', icone: 'maca' },
          { titulo: 'Suporte entre as consultas', texto: 'Dúvidas respondidas no caminho.', icone: 'mensagem' },
          { titulo: 'Retornos para ajustes', texto: 'O plano acompanha a sua evolução.', icone: 'relogio' },
          { titulo: 'Materiais de apoio', texto: 'Orientações para consultar quando precisar.', icone: 'ideia' }] },
      { tipo: 'formacao', variante: 'linha', titulo: 'Formação', introducao: c.crn ? `Nutricionista · ${c.crn}` : '', imagem: null, itens: FORMACAO, estilo: {} },
      depoimentos('O que dizem os *pacientes*'),
      { tipo: 'planos', variante: 'cartoes', titulo: 'Planos e valores', introducao: '', observacao: '[Formas de pagamento e se emite recibo para reembolso.]', estilo: { colunas: '3' },
        itens: [plano('Consulta', 'por consulta', 'Avaliação completa\nPlano alimentar individual'),
          plano('Trimestral', 'por 3 meses', 'Retornos mensais\nPlano ajustado a cada retorno\nSuporte entre as consultas', { selo: 'Mais escolhido', destaque: true }),
          plano('Semestral', 'por 6 meses', 'Tudo do trimestral\nAvaliações de evolução')] },
      { tipo: 'locais', variante: 'cartoes', titulo: locais.length > 1 ? 'Presencial ou online' : 'Onde atendo', introducao: '', itens: locais, estilo: { colunas: String(Math.max(1, locais.length)) } },
      { ...perguntas(), itens: perguntasDoConsultorio },
      chamada('Vamos começar?', 'Agende sua primeira consulta pelo WhatsApp.'),
      { ...contato(), horarios, endereco: '' },
    ],
  };
}
