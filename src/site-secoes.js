// Seções prontas da "Página do consultório": um bloco de cada vez, já montado (layout, fundo, textura, movimento,
// formas e ícones soltos), para a nutricionista pôr na página e trocar os textos. Ficam em prateleiras e o editor
// mostra a prévia na própria página antes de usar (‹ › passa para a próxima da prateleira).
// Diferente dos modelos (site-modelos.js), que trocam a página inteira, a seção entra junto com o que já existe.
// Mesmas regras dos modelos: nada inventado sobre a pessoa; o que só ela sabe vem [entre colchetes]. Sem nomes,
// perfis (@) ou marcas de terceiros. Cada bloco passa pelo filtro da página (limpar) antes de ir para o editor.

const forma = (tipoForma, x, y, l, a, extra = {}) => ({ tipo: 'forma', forma: tipoForma, x, y, l, a, nivel: 'fundo', celular: 'ocultar', opacidade: 100,
  preenchimento: { tipo: 'cor', cor1: 'marca', cor2: 'acento', angulo: 135 }, ...extra });
const texto = (t, x, y, l, extra = {}) => ({ tipo: 'texto', texto: t, x, y, l, a: 10, nivel: 'frente', ...extra });
const icone = (nome, x, y, l, extra = {}) => ({ tipo: 'icone', icone: nome, x, y, l, a: l, nivel: 'frente', cor: 'marca', traco: 1.8, ...extra });
const botao = (t, x, y, l, extra = {}) => ({ tipo: 'botao', texto: t, acao: 'whatsapp', estilo: 'cheio', tamanho: 16, raio: 12, x, y, l, a: 4, nivel: 'frente', ...extra });

const PERGUNTAS = [
  { pergunta: 'Como é a primeira consulta?', resposta: 'Conversamos sobre sua rotina, alimentação, sono e objetivos, e fazemos a avaliação. Depois você recebe o plano alimentar. [Ajuste: duração e o que levar.]' },
  { pergunta: 'Atende online?', resposta: '[Sim / Não. Explique como funciona a consulta online.]' },
  { pergunta: 'Aceita convênio?', resposta: '[Diga quais convênios aceita, ou se emite recibo para reembolso.]' },
];
const DEPOIMENTOS = [
  { texto: '[Escreva aqui um depoimento autorizado pelo paciente.]', autor: '[Nome ou iniciais]' },
  { texto: '[Outro depoimento autorizado. Publique só com a permissão do paciente.]', autor: '[Nome ou iniciais]' },
];
const PASSOS = [
  { titulo: 'Agende', descricao: 'Toque em "Agendar pelo WhatsApp" e escolha o melhor horário.' },
  { titulo: 'Primeira consulta', descricao: 'Conversamos sobre sua rotina, seus objetivos e fazemos a avaliação.' },
  { titulo: 'Plano e acompanhamento', descricao: 'Você recebe o plano e conta com os retornos para ajustar o caminho.' },
];
const SOBRE = '[Conte sua formação, há quanto tempo atende e como é o seu jeito de acompanhar cada paciente.]\n\n[Fale das áreas em que mais atua e do que o paciente pode esperar do acompanhamento.]';
const plano = (nome, periodo, inclui, extra = {}) => ({ nome, preco: '[R$ 000]', periodo, descricao: '', inclui, selo: '', botao: '', destaque: false, ...extra });

export const PRATELEIRAS_SECOES = [
  ['abertura', 'Abertura'], ['sobre', 'Sobre você'], ['servicos', 'Serviços e planos'], ['como', 'Como funciona'],
  ['confianca', 'Confiança'], ['duvidas', 'Dúvidas e para quem é'], ['chamada', 'Chamadas'], ['contato', 'Contato e fotos'],
];

export const SECOES_PRONTAS = [
  // ---------- abertura ----------
  { id: 'abertura-foto', prateleira: 'abertura', nome: 'Foto com forma orgânica', descricao: 'Frase grande à esquerda e a sua foto sobre uma forma na cor do visual.',
    bloco: { tipo: 'destaque', variante: 'imagem', titulo: 'Uma alimentação que *cabe na sua vida*', subtitulo: '[Como você atende e para quem, em uma frase.]', selo: '',
      mostrar_whatsapp: true, mostrar_portal: true, imagem: null, estilo: { espaco: 'g', entrada: 'subir' },
      camadas: [forma('anel', 84, 6, 12, 12, { preenchimento: { tipo: 'cor', cor1: 'acento' }, borda: 3, opacidade: 50 })] } },
  { id: 'abertura-centro-pontos', prateleira: 'abertura', nome: 'Centralizada com pontinhos', descricao: 'Tudo no meio, sobre um fundo suave com textura de pontos.',
    bloco: { tipo: 'destaque', variante: 'centro', titulo: 'Nutrição *gentil*, do jeito que a sua rotina pede', subtitulo: '[Uma frase sobre como é o seu acompanhamento.]', selo: '',
      mostrar_whatsapp: true, mostrar_portal: true, imagem: null, estilo: { espaco: 'gg', fundo: 'suave', textura: 'pontos', entrada: 'surgir' } } },
  { id: 'abertura-degrade', prateleira: 'abertura', nome: 'Degradê com anéis', descricao: 'Fundo em degradê da cor principal para a de destaque, textos claros e anéis soltos.',
    bloco: { tipo: 'destaque', variante: 'centro', titulo: 'Comer bem *é cuidar de você*', subtitulo: '[Atendimento presencial e/ou online. Ajuste.]', selo: '',
      mostrar_whatsapp: true, mostrar_portal: true, imagem: null, estilo: { espaco: 'gg', tinta: 'clara', entrada: 'zoom' },
      fundo: { tipo: 'gradiente', cor1: 'marca', cor2: 'acento', angulo: 125 },
      camadas: [forma('anel', -6, -18, 30, 30, { preenchimento: { tipo: 'cor', cor1: '#ffffff' }, borda: 3, opacidade: 25 }),
        forma('anel', 80, 48, 26, 26, { preenchimento: { tipo: 'cor', cor1: '#ffffff' }, borda: 2, opacidade: 20 })] } },
  { id: 'abertura-icones', prateleira: 'abertura', nome: 'Livre com ícones flutuando', descricao: 'Seção livre: título, texto, botão e ícones de alimentos que flutuam devagar.',
    bloco: { tipo: 'livre', variante: 'livre', estilo: { altura: 'g' },
      camadas: [
        forma('blob1', 58, 8, 36, 40, { opacidade: 14 }),
        texto('Coma melhor *sem complicar*', 7, 22, 48, { tamanho: 56, peso: '800', fonte: 'titulo', linha: 1.08, entrada: 'subir', texto_entrada: 'palavras' }),
        texto('[Uma frase sobre o seu acompanhamento: para quem é e como funciona.]', 7, 50, 42, { tamanho: 19, peso: '400', linha: 1.5, entrada: 'subir', atraso: 200 }),
        botao('Agendar pelo WhatsApp', 7, 68, 20, { entrada: 'subir', atraso: 350 }),
        // enfeite: no celular os ícones somem (empilhados entre os textos, só atrapalhariam a leitura)
        icone('apple', 66, 18, 8, { continuo: 'flutuar', entrada: 'zoom', atraso: 200, celular: 'ocultar' }),
        icone('carrot', 82, 30, 7, { continuo: 'flutuar', cor: 'acento', entrada: 'zoom', atraso: 350, celular: 'ocultar' }),
        icone('salad', 70, 50, 9, { continuo: 'balancar', entrada: 'zoom', atraso: 500, celular: 'ocultar' }),
        icone('glass-water', 86, 58, 6, { cor: 'acento', entrada: 'zoom', atraso: 650, passar: 'crescer', celular: 'ocultar' }),
      ] } },
  { id: 'abertura-cartao', prateleira: 'abertura', nome: 'Com cartão e grade', descricao: 'Frase à esquerda e o cartão com o seu nome e CRN, sobre uma grade discreta.',
    bloco: { tipo: 'destaque', variante: 'cartao', titulo: 'Acompanhamento nutricional *de perto*', subtitulo: '[Para quem é e o que a pessoa ganha com o acompanhamento.]', selo: '',
      mostrar_whatsapp: true, mostrar_portal: true, imagem: null, estilo: { espaco: 'g', textura: 'grade', entrada: 'esquerda' } } },

  // ---------- sobre você ----------
  { id: 'sobre-foto-anel', prateleira: 'sobre', nome: 'Foto e texto', descricao: 'Sua foto à esquerda, a história à direita e um anel de enfeite.',
    bloco: { tipo: 'sobre', variante: 'imagem-esquerda', titulo: 'Prazer, eu sou [seu nome]', texto: SOBRE, imagem: null, estilo: { entrada: 'subir' },
      camadas: [forma('anel', -4, 58, 16, 16, { preenchimento: { tipo: 'cor', cor1: 'acento' }, borda: 3, opacidade: 45 })] } },
  { id: 'sobre-texto', prateleira: 'sobre', nome: 'Só texto, centralizado', descricao: 'Para quem prefere sem foto: texto estreito e no meio.',
    bloco: { tipo: 'sobre', variante: 'texto', titulo: 'Quem vai cuidar de você', texto: SOBRE, imagem: null, estilo: { largura: 'estreita', alinhamento: 'centro', entrada: 'surgir' } } },
  { id: 'sobre-formacao', prateleira: 'sobre', nome: 'Formação com foto', descricao: 'Linha do tempo da formação ao lado de uma foto.',
    bloco: { tipo: 'formacao', variante: 'com-foto', titulo: 'Formação', introducao: '', imagem: null, estilo: { entrada: 'subir' },
      itens: [{ ano: '[Ano]', titulo: 'Graduação em Nutrição', local: '[Instituição]' }, { ano: '[Ano]', titulo: '[Especialização ou pós-graduação]', local: '[Instituição]' },
        { ano: '[Ano]', titulo: '[Curso ou certificação]', local: '[Instituição]' }] } },
  { id: 'sobre-equipe', prateleira: 'sobre', nome: 'Equipe em cartões', descricao: 'As pessoas do consultório, com foto, função e registro.',
    bloco: { tipo: 'equipe', variante: 'cartoes', titulo: 'Equipe', introducao: '', estilo: { colunas: '3', entrada: 'subir' },
      itens: [{ nome: '[Nome]', cargo: 'Nutricionista', registro: '[CRN]', texto: '', imagem: null }, { nome: '[Nome]', cargo: 'Nutricionista', registro: '[CRN]', texto: '', imagem: null },
        { nome: '[Nome]', cargo: '[Função]', registro: '', texto: '', imagem: null }] } },

  // ---------- serviços e planos ----------
  { id: 'servicos-cartoes', prateleira: 'servicos', nome: 'Serviços em cartões', descricao: 'Três cartões por linha, que sobem quando aparecem.',
    bloco: { tipo: 'servicos', variante: 'grade', titulo: 'Como posso *ajudar*', introducao: '', estilo: { colunas: '3', entrada: 'subir' },
      itens: [{ titulo: 'Consulta nutricional', descricao: 'Avaliação completa, conversa sobre a sua rotina e um plano alimentar feito para você.' },
        { titulo: 'Reeducação alimentar', descricao: 'Mudanças possíveis e sem terrorismo, no seu ritmo, para durar.' },
        { titulo: 'Atendimento online', descricao: 'A mesma consulta, de onde você estiver, com o plano no seu celular.' }] } },
  { id: 'servicos-lista', prateleira: 'servicos', nome: 'Serviços em lista', descricao: 'Lista limpa, boa para quem atende várias áreas.',
    bloco: { tipo: 'servicos', variante: 'lista', titulo: 'Áreas de atuação', introducao: '', estilo: { largura: 'media', entrada: 'surgir' },
      itens: [{ titulo: 'Emagrecimento saudável', descricao: 'Perda de peso com saúde, sem dietas da moda e com acompanhamento de perto.' },
        { titulo: 'Saúde intestinal', descricao: 'Cuidado com o intestino e com o bem-estar no dia a dia.' },
        { titulo: 'Gestação e amamentação', descricao: 'Alimentação segura para a mãe e o bebê, da gestação à amamentação.' },
        { titulo: 'Diabetes, colesterol e pressão', descricao: 'Plano alimentar que ajuda a controlar os exames, com acompanhamento.' }] } },
  { id: 'servicos-incluso', prateleira: 'servicos', nome: 'O que está incluso', descricao: 'Itens com ícone, em grade, sobre textura de linhas.',
    bloco: { tipo: 'incluso', variante: 'grade', titulo: 'O que está incluso', introducao: '', estilo: { colunas: '3', textura: 'linhas', entrada: 'subir' },
      itens: [{ titulo: 'Avaliação completa', texto: 'Hábitos, rotina, exames e medidas.', icone: 'check' },
        { titulo: 'Plano alimentar individual', texto: 'Feito para a sua rotina e os seus gostos.', icone: 'prato' },
        { titulo: 'Retornos para ajustes', texto: 'O plano acompanha a sua evolução.', icone: 'relogio' }] } },
  { id: 'planos-tres', prateleira: 'servicos', nome: 'Três planos', descricao: 'Cartões de preço com o do meio em destaque.',
    bloco: { tipo: 'planos', variante: 'cartoes', titulo: 'Planos e valores', introducao: '', observacao: '[Formas de pagamento e se emite recibo para reembolso.]', estilo: { colunas: '3', entrada: 'subir' },
      itens: [plano('Consulta', 'por consulta', 'Avaliação completa\nPlano alimentar individual'),
        plano('Trimestral', 'por 3 meses', 'Retornos mensais\nPlano ajustado a cada retorno\nSuporte entre as consultas', { selo: 'Mais escolhido', destaque: true }),
        plano('Semestral', 'por 6 meses', 'Tudo do trimestral\nAvaliações de evolução')] } },
  { id: 'planos-lista', prateleira: 'servicos', nome: 'Planos em lista', descricao: 'Um plano por linha, mais discreto.',
    bloco: { tipo: 'planos', variante: 'lista', titulo: 'Valores', introducao: '', observacao: '[Formas de pagamento.]', estilo: { largura: 'media', entrada: 'surgir' },
      itens: [plano('Consulta avulsa', 'por consulta', 'Avaliação completa\nPlano alimentar individual'), plano('Acompanhamento', 'por 3 meses', 'Consultas de retorno\nSuporte entre as consultas')] } },

  // ---------- como funciona ----------
  { id: 'como-linha', prateleira: 'como', nome: 'Passos em linha', descricao: 'Do agendamento ao acompanhamento, ligados por uma linha.',
    bloco: { tipo: 'passos', variante: 'linha', titulo: 'Como funciona', introducao: '', itens: PASSOS, estilo: { entrada: 'subir' } } },
  { id: 'como-cartoes', prateleira: 'como', nome: 'Passos em cartões', descricao: 'Três cartões numerados, centralizados, em fundo suave.',
    bloco: { tipo: 'passos', variante: 'cartoes', titulo: 'Como *funciona*', introducao: '', itens: PASSOS, estilo: { colunas: '3', alinhamento: 'centro', fundo: 'suave', entrada: 'zoom' } } },
  { id: 'como-metodo', prateleira: 'como', nome: 'Método em faixa', descricao: 'Os pilares do seu trabalho numa faixa na cor principal.',
    bloco: { tipo: 'metodo', variante: 'faixa', selo: '[Nome do método, se tiver]', titulo: 'Três pilares para *mudanças que duram*', introducao: '', estilo: { colunas: '3', entrada: 'subir' },
      itens: [{ titulo: 'Escuta', texto: 'Entender sua rotina, sua história com a comida e o que já tentou.' },
        { titulo: 'Plano possível', texto: 'Um plano que respeita seus horários, seus gostos e o seu orçamento.' },
        { titulo: 'Constância', texto: 'Retornos para ajustar o caminho e reconhecer cada avanço.' }] } },
  { id: 'como-comparativo', prateleira: 'como', nome: 'Com e sem acompanhamento', descricao: 'Duas colunas lado a lado.',
    bloco: { tipo: 'comparativo', variante: 'colunas', titulo: 'Por que ter acompanhamento', coluna_a: 'Por conta própria', coluna_b: 'Com acompanhamento', estilo: { entrada: 'surgir' },
      itens: [{ a: 'Dietas prontas e restritivas', b: 'Plano feito para a sua rotina' }, { a: 'Sem saber se está no caminho', b: 'Retornos com ajustes' },
        { a: 'Informação desencontrada', b: 'Orientação baseada em evidências' }] } },

  // ---------- confiança ----------
  { id: 'confianca-numeros', prateleira: 'confianca', nome: 'Números que contam', descricao: 'Faixa de números que contam do zero quando aparecem. Use só números de verdade.',
    bloco: { tipo: 'numeros', variante: 'faixa', titulo: '', estilo: { contar: 'sim' },
      itens: [{ valor: '[00]', rotulo: 'anos de experiência' }, { valor: '[000]', rotulo: 'pacientes acompanhados' }, { valor: '[00]', rotulo: 'especializações e cursos' }] } },
  { id: 'confianca-citacoes', prateleira: 'confianca', nome: 'Depoimentos grandes', descricao: 'Citações grandes, com uma aspa de enfeite atrás.',
    bloco: { tipo: 'depoimentos', variante: 'destaque', titulo: 'O que dizem os *pacientes*', itens: DEPOIMENTOS, estilo: { entrada: 'surgir' },
      camadas: [texto('“', 4, 0, 12, { tamanho: 180, fonte: 'serifa', peso: '700', cor: 'acento', opacidade: 35, nivel: 'fundo', celular: 'ocultar' })] } },
  { id: 'confianca-cartoes', prateleira: 'confianca', nome: 'Depoimentos em cartões', descricao: 'Dois cartões por linha.',
    bloco: { tipo: 'depoimentos', variante: 'grade', titulo: 'Quem já começou', itens: DEPOIMENTOS, estilo: { colunas: '2', entrada: 'subir' } } },
  { id: 'confianca-frase', prateleira: 'confianca', nome: 'Frase de impacto', descricao: 'Uma frase grande numa faixa escura, com textura de granulado.',
    bloco: { tipo: 'frase', variante: 'faixa', texto: 'Saúde é feita de *escolhas possíveis*, repetidas todos os dias.', autor: '', estilo: { textura: 'granulado', entrada: 'desfoque' } } },

  // ---------- dúvidas e para quem é ----------
  { id: 'duvidas-perguntas', prateleira: 'duvidas', nome: 'Perguntas frequentes', descricao: 'Lista que abre e fecha, estreita e no meio.',
    bloco: { tipo: 'perguntas', variante: 'lista', titulo: 'Perguntas frequentes', itens: PERGUNTAS, estilo: { largura: 'estreita', entrada: 'surgir' } } },
  { id: 'duvidas-paraquem', prateleira: 'duvidas', nome: 'Para quem é, com chamada', descricao: 'Cartões com ícone e uma caixa convidando a agendar.',
    bloco: { tipo: 'paraquem', variante: 'cartoes', titulo: 'Para quem é', introducao: '', chamada: 'Se você se reconheceu em algum desses pontos, vamos conversar.', botao: 'Quero agendar', estilo: { colunas: '3', entrada: 'subir' },
      itens: [{ titulo: 'Quer emagrecer sem sofrimento', texto: '', icone: 'balanca' }, { titulo: 'Tem uma rotina corrida', texto: '', icone: 'relogio' },
        { titulo: 'Quer mais disposição', texto: '', icone: 'raio' }] } },
  { id: 'duvidas-identifica', prateleira: 'duvidas', nome: 'Você se identifica?', descricao: 'Lista de situações, para a pessoa se reconhecer.',
    bloco: { tipo: 'paraquem', variante: 'lista', titulo: 'Você se identifica?', introducao: '', chamada: 'Existe um caminho mais simples. Vamos encontrar o seu.', botao: 'Agendar avaliação', estilo: { entrada: 'surgir' },
      itens: [{ titulo: 'Cansaço que não passa', texto: '', icone: 'lua' }, { titulo: 'Dificuldade para manter o peso', texto: '', icone: 'balanca' },
        { titulo: 'Pouco tempo para cozinhar', texto: '', icone: 'relogio' }, { titulo: 'Já tentou várias dietas', texto: '', icone: 'ideia' }] } },

  // ---------- chamadas ----------
  { id: 'chamada-faixa', prateleira: 'chamada', nome: 'Faixa de chamada', descricao: 'Caixa na cor principal com o botão do WhatsApp.',
    bloco: { tipo: 'chamada', variante: 'faixa', titulo: 'Vamos começar?', texto: 'Agende sua primeira consulta pelo WhatsApp.', botao: '', acao: 'whatsapp', estilo: { entrada: 'zoom' } } },
  { id: 'chamada-degrade', prateleira: 'chamada', nome: 'Degradê com formas', descricao: 'Seção livre em degradê, com anéis e o botão em destaque.',
    bloco: { tipo: 'livre', variante: 'livre', estilo: { altura: 'p' }, fundo: { tipo: 'gradiente', cor1: 'marca', cor2: 'acento', angulo: 120 },
      camadas: [
        forma('anel', 70, -30, 34, 34, { preenchimento: { tipo: 'cor', cor1: '#ffffff' }, borda: 3, opacidade: 35 }),
        forma('circulo', 88, 62, 9, 9, { preenchimento: { tipo: 'cor', cor1: '#ffffff' }, opacidade: 25, continuo: 'pulsar' }),
        texto('Pronto para dar o primeiro passo?', 8, 22, 54, { tamanho: 42, peso: '800', fonte: 'titulo', cor: '#ffffff', linha: 1.1, entrada: 'subir' }),
        texto('Agende sua consulta pelo WhatsApp.', 8, 52, 46, { tamanho: 18, peso: '400', cor: '#ffffff', linha: 1.5, entrada: 'subir', atraso: 150 }),
        botao('Agendar consulta', 8, 72, 17, { estilo: 'claro', raio: 10, entrada: 'subir', atraso: 300, passar: 'levantar' }),
      ] } },
  { id: 'chamada-icones', prateleira: 'chamada', nome: 'Agenda e conversa', descricao: 'Seção livre clara: ícones de agenda e mensagem, título e dois botões.',
    bloco: { tipo: 'livre', variante: 'livre', estilo: { altura: 'p', fundo: 'suave' },
      camadas: [
        icone('calendar-heart', 10, 20, 8, { fundo: { tipo: 'cor', cor1: 'superficie', cor2: 'acento', angulo: 135 }, margem: 16, raio: 50, entrada: 'zoom' }),
        icone('message-circle', 20, 34, 6, { cor: 'acento', fundo: { tipo: 'cor', cor1: 'superficie', cor2: 'acento', angulo: 135 }, margem: 12, raio: 50, entrada: 'zoom', atraso: 150 }),
        texto('Escolha o melhor horário para você', 34, 20, 52, { tamanho: 36, peso: '700', fonte: 'titulo', linha: 1.15, entrada: 'subir' }),
        botao('Agendar pelo WhatsApp', 34, 54, 21, { entrada: 'subir', atraso: 150 }),
        botao('Área do paciente', 57, 54, 17, { acao: 'portal', estilo: 'contorno', entrada: 'subir', atraso: 250 }),
      ] } },

  // ---------- contato e fotos ----------
  { id: 'contato-colunas', prateleira: 'contato', nome: 'Contato e horários', descricao: 'Horários, endereço com mapa, contatos e a Área do paciente.',
    bloco: { tipo: 'contato', variante: 'colunas', titulo: 'Atendimento', horarios: '', endereco: '', mostrar_contatos: true, mostrar_portal: true, estilo: { entrada: 'surgir' } } },
  { id: 'contato-locais', prateleira: 'contato', nome: 'Presencial e online', descricao: 'Dois cartões: o consultório e a consulta online.',
    bloco: { tipo: 'locais', variante: 'cartoes', titulo: 'Onde atendo', introducao: '', estilo: { colunas: '2', entrada: 'subir' },
      itens: [{ nome: 'Consultório', endereco: '[Rua, número – bairro – cidade/UF]', texto: '[Dias e horários do atendimento presencial.]', modalidade: 'presencial', imagem: null },
        { nome: 'Online', endereco: '', texto: 'Consulta por videochamada, de onde você estiver, com o plano no celular.', modalidade: 'online', imagem: null }] } },
  { id: 'fotos-movimento', prateleira: 'contato', nome: 'Fotos em movimento', descricao: 'As fotos passam sozinhas pela tela (param ao passar o mouse).',
    bloco: { tipo: 'galeria', variante: 'movimento', titulo: 'Conheça o consultório', imagens: [], estilo: {} } },
  { id: 'fotos-grade', prateleira: 'contato', nome: 'Fotos em grade', descricao: 'Grade de fotos que surgem ao rolar.',
    bloco: { tipo: 'galeria', variante: 'grade', titulo: 'Do consultório e da cozinha', imagens: [], estilo: { entrada: 'surgir' } } },
];
