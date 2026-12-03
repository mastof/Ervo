// Tela "Página do consultório" (#/minha-pagina e Configurações › Página do consultório) e o EDITOR VISUAL da página.
// A tela mostra o endereço, se a página está no ar e o botão "Abrir o editor". O editor abre em tela cheia:
//   em cima: tamanho de tela (computador, tablet, celular), desfazer/refazer, prévia, salvar e publicar;
//   à esquerda: Adicionar (elementos, formas e blocos, de clicar ou arrastar), Camadas (a árvore da página, como no
//               Figma: blocos e, dentro de cada um, as camadas, com ordem, ocultar e travar) e Modelos (páginas prontas);
//   no meio: a própria página (pagina.html?previa=1&editor=1), onde se seleciona, arrasta, redimensiona, gira e edita
//            o texto no lugar (pagina-construtor.js, dentro dela);
//   à direita: propriedades da camada selecionada, do bloco (layout, conteúdo, fundo, tamanho) ou da página (visual).
// O rascunho mora aqui; a página só pede mudanças (postMessage) e se redesenha com o que voltar.
// A identidade (logo, cor, nome, CRN, contatos) vem de "Dados do consultório".

// visuais da página (mesmas chaves do TEMAS_PAGINA de src/site-consultorio.js e dos [data-tema] de pagina.css)
// cores: [fundo, cor principal, destaque] para a miniatura; paleta: as cores do visual que as camadas podem usar
const TEMAS_PAGINA = [
  { id: 'salvia', nome: 'Sálvia', descricao: 'Editorial e calmo: creme, verde-sálvia e títulos com serifa.', cores: ['#f6f4ee', '#5f7f6b', '#c98b6b'],
    paleta: { marca: '#5f7f6b', acento: '#c98b6b', tinta: '#23272b', fundo: '#f6f4ee', superficie: '#ffffff', suave: '#ece9e0' } },
  { id: 'terracota', nome: 'Terracota', descricao: 'Acolhedor: seções claras e escuras, tons de terra.', cores: ['#fbf5ef', '#b5654a', '#2f2b22'],
    paleta: { marca: '#b5654a', acento: '#e3b98f', tinta: '#2b2620', fundo: '#fbf5ef', superficie: '#ffffff', suave: '#f2e6da' } },
  { id: 'essencial', nome: 'Essencial', descricao: 'Clínico e sofisticado: muito branco, letras finas, dourado.', cores: ['#ffffff', '#1f2e38', '#b0925a'],
    paleta: { marca: '#1f2e38', acento: '#b0925a', tinta: '#1b1f24', fundo: '#ffffff', superficie: '#ffffff', suave: '#f4f2ee' } },
  { id: 'frescor', nome: 'Frescor', descricao: 'Alegre: coral, amarelo e formas arredondadas.', cores: ['#ffffff', '#e5486b', '#ffb547'],
    paleta: { marca: '#e5486b', acento: '#ffb547', tinta: '#1f2a44', fundo: '#ffffff', superficie: '#ffffff', suave: '#fff3f0' } },
  { id: 'botanica', nome: 'Botânica', descricao: 'Natural: verde-folha, areia e serifa clássica.', cores: ['#eeeae0', '#4e7a5e', '#c9a27a'],
    paleta: { marca: '#4e7a5e', acento: '#c9a27a', tinta: '#2d2d2d', fundo: '#eeeae0', superficie: '#fbf9f4', suave: '#f6f2ea' } },
  { id: 'mare', nome: 'Maré', descricao: 'Saúde moderna: azul-petróleo e verde-água.', cores: ['#f5f9f9', '#0e6f86', '#1bc0a4'],
    paleta: { marca: '#0e6f86', acento: '#1bc0a4', tinta: '#11212b', fundo: '#f5f9f9', superficie: '#ffffff', suave: '#e4f3f1' } },
  { id: 'classico', nome: 'Clássico', descricao: 'Simples, na cor do consultório.', cores: ['#fbfcfa', '#2f8f5b', '#e3efe7'],
    paleta: { marca: '#2f8f5b', acento: '#2f8f5b', tinta: '#17241d', fundo: '#fbfcfa', superficie: '#ffffff', suave: '#eef5f0' } },
];

// ícones que um item pode ter (mesma lista do ICONES_ITEM de src/site-consultorio.js; desenhos em pagina.js)
const ICONES_ITEM_PAGINA = ['folha', 'coracao', 'balanca', 'prato', 'gota', 'raio', 'lua', 'pessoa', 'corrida', 'ideia', 'check', 'estrela', 'relogio', 'casa', 'video', 'grafico', 'maca', 'mensagem'];

// tipos de bloco (mesmos tipos, variantes e limites do TIPOS_BLOCO de src/site-consultorio.js)
const BLOCOS_PAGINA = {
  destaque: { nome: 'Destaque', icone: 'alvo', descricao: 'A primeira coisa que o paciente vê: frase principal e botões.',
    variantes: { imagem: 'Com foto', cartao: 'Com cartão', centro: 'Centralizado' },
    limites: { titulo: 120, subtitulo: 240, selo: 60 },
    novo: () => ({ titulo: '', subtitulo: '', selo: '', mostrar_whatsapp: true, mostrar_portal: true, imagem: null }) },
  sobre: { nome: 'Sobre', icone: 'paciente', descricao: 'Sua história, formação e como você atende.',
    variantes: { 'imagem-esquerda': 'Foto à esquerda', 'imagem-direita': 'Foto à direita', texto: 'Só texto' },
    limites: { titulo: 80, texto: 2000 }, novo: () => ({ titulo: 'Sobre mim', texto: '', imagem: null }) },
  servicos: { nome: 'Serviços', icone: 'lista', descricao: 'Os tipos de consulta e acompanhamento que você oferece.',
    variantes: { grade: 'Cartões', lista: 'Lista' }, novo: () => ({ titulo: 'Serviços', introducao: '', itens: [{ titulo: 'Consulta nutricional', descricao: '' }] }),
    limites: { titulo: 80, introducao: 300, 'item.titulo': 60, 'item.descricao': 240 },
    lista: { max: 12, rotulo: 'serviço', novoItem: () => ({ titulo: 'Novo serviço', descricao: '' }) } },
  planos: { nome: 'Planos e valores', icone: 'dinheiro', descricao: 'Consultas e pacotes com preço, o que inclui e um botão.',
    variantes: { cartoes: 'Cartões', lista: 'Lista' },
    limites: { titulo: 80, introducao: 300, observacao: 200, 'item.nome': 60, 'item.preco': 30, 'item.periodo': 40, 'item.descricao': 200, 'item.inclui': 600, 'item.selo': 30, 'item.botao': 40 },
    novo: () => ({ titulo: 'Planos e valores', introducao: '', observacao: '', itens: [
      { nome: 'Consulta', preco: '[R$ 000]', periodo: 'por consulta', descricao: '', inclui: 'Consulta completa\nPlano alimentar individual', selo: '', botao: '', destaque: false },
      { nome: 'Acompanhamento', preco: '[R$ 000]', periodo: 'por 3 meses', descricao: '', inclui: 'Consultas de retorno\nPlano ajustado a cada retorno\nSuporte entre as consultas', selo: 'Mais escolhido', botao: '', destaque: true }] }),
    lista: { max: 4, rotulo: 'plano', novoItem: () => ({ nome: 'Novo plano', preco: '[R$ 000]', periodo: '', descricao: '', inclui: '', selo: '', botao: '', destaque: false }) } },
  passos: { nome: 'Como funciona', icone: 'camadas', descricao: 'Passo a passo: do agendamento ao acompanhamento.',
    variantes: { cartoes: 'Cartões', linha: 'Linha' }, novo: () => ({ titulo: 'Como funciona', introducao: '', itens: [{ titulo: 'Agende', descricao: '' }, { titulo: 'Primeira consulta', descricao: '' }, { titulo: 'Acompanhamento', descricao: '' }] }),
    limites: { titulo: 80, introducao: 300, 'item.titulo': 60, 'item.descricao': 240 },
    lista: { max: 6, rotulo: 'passo', novoItem: () => ({ titulo: 'Novo passo', descricao: '' }) } },
  metodo: { nome: 'Método', icone: 'bussola', descricao: 'Os pilares do seu jeito de trabalhar, numerados.',
    variantes: { faixa: 'Faixa na cor', cartoes: 'Cartões' }, limites: { selo: 60, titulo: 80, introducao: 400, 'item.titulo': 60, 'item.texto': 300 },
    novo: () => ({ selo: '', titulo: 'Como eu trabalho', introducao: '', itens: [{ titulo: 'Escuta', texto: '' }, { titulo: 'Plano possível', texto: '' }, { titulo: 'Acompanhamento', texto: '' }] }),
    lista: { max: 6, rotulo: 'pilar', novoItem: () => ({ titulo: 'Novo pilar', texto: '' }) } },
  paraquem: { nome: 'Para quem é', icone: 'familia', descricao: 'Quem você atende ou o que resolve, com ícones e uma chamada.',
    variantes: { cartoes: 'Cartões', lista: 'Lista' }, limites: { titulo: 80, introducao: 300, chamada: 200, botao: 40, 'item.titulo': 80, 'item.texto': 240 },
    novo: () => ({ titulo: 'Para quem é o acompanhamento', introducao: '', chamada: '', botao: '', itens: [
      { titulo: 'Quer emagrecer com saúde', texto: '', icone: 'balanca' }, { titulo: 'Tem uma rotina corrida', texto: '', icone: 'relogio' }, { titulo: 'Quer mais energia no dia a dia', texto: '', icone: 'raio' }] }),
    lista: { max: 9, rotulo: 'item', novoItem: (n) => ({ titulo: 'Novo item', texto: '', icone: ICONES_ITEM_PAGINA[n % ICONES_ITEM_PAGINA.length] }) } },
  incluso: { nome: 'O que está incluso', icone: 'check', descricao: 'O que o paciente recebe no acompanhamento.',
    variantes: { grade: 'Cartões', lista: 'Lista' }, limites: { titulo: 80, introducao: 300, 'item.titulo': 80, 'item.texto': 200 },
    novo: () => ({ titulo: 'O que está incluso', introducao: '', itens: [
      { titulo: 'Plano alimentar individual', texto: '', icone: 'prato' }, { titulo: 'Retornos para ajustes', texto: '', icone: 'relogio' }, { titulo: 'Suporte entre as consultas', texto: '', icone: 'mensagem' }] }),
    lista: { max: 12, rotulo: 'item', novoItem: (n) => ({ titulo: 'Novo item', texto: '', icone: ICONES_ITEM_PAGINA[(n + 3) % ICONES_ITEM_PAGINA.length] }) } },
  depoimentos: { nome: 'Depoimentos', icone: 'mensagem', descricao: 'O que os pacientes dizem sobre o acompanhamento.',
    variantes: { grade: 'Cartões', destaque: 'Citações grandes' }, novo: () => ({ titulo: 'O que dizem os pacientes', itens: [] }),
    limites: { titulo: 80, 'item.texto': 400, 'item.autor': 60 },
    lista: { max: 12, rotulo: 'depoimento', novoItem: () => ({ texto: '[Depoimento autorizado pelo paciente]', autor: '' }) },
    dica: 'Publique só depoimentos autorizados pelo paciente e confira as regras do Código de Ética do Nutricionista sobre divulgação.' },
  comparativo: { nome: 'Comparativo', icone: 'balanca', descricao: 'Duas colunas: como é sem e com o seu acompanhamento.',
    variantes: { colunas: 'Colunas' }, limites: { titulo: 80, coluna_a: 40, coluna_b: 40, 'item.a': 140, 'item.b': 140 },
    novo: () => ({ titulo: 'Por que ter acompanhamento', coluna_a: 'Por conta própria', coluna_b: 'Com acompanhamento', itens: [
      { a: 'Dietas prontas e restritivas', b: 'Plano feito para a sua rotina' }, { a: 'Sem saber se está no caminho', b: 'Retornos com ajustes' }] }),
    lista: { max: 10, rotulo: 'linha', novoItem: () => ({ a: '', b: 'Nova linha' }) } },
  perguntas: { nome: 'Perguntas frequentes', icone: 'livro', descricao: 'Respostas para as dúvidas mais comuns antes de agendar.',
    variantes: { lista: 'Lista que abre e fecha' }, novo: () => ({ titulo: 'Perguntas frequentes', itens: [{ pergunta: 'Atende online?', resposta: '' }] }),
    limites: { titulo: 80, 'item.pergunta': 160, 'item.resposta': 800 },
    lista: { max: 15, rotulo: 'pergunta', novoItem: () => ({ pergunta: 'Nova pergunta', resposta: '' }) } },
  numeros: { nome: 'Números', icone: 'grafico', descricao: 'Destaques em números: anos de experiência, pacientes…',
    variantes: { faixa: 'Faixa' }, novo: () => ({ titulo: '', itens: [{ valor: '[00]', rotulo: 'anos de experiência' }] }),
    limites: { titulo: 80, 'item.valor': 20, 'item.rotulo': 60 },
    lista: { max: 6, rotulo: 'número', novoItem: () => ({ valor: '[00]', rotulo: 'legenda' }) } },
  formacao: { nome: 'Formação', icone: 'estetoscopio', descricao: 'Graduação, especializações e cursos, em linha do tempo.',
    variantes: { linha: 'Linha do tempo', 'com-foto': 'Com foto' }, limites: { titulo: 80, introducao: 300, 'item.ano': 20, 'item.titulo': 120, 'item.local': 120 },
    novo: () => ({ titulo: 'Formação', introducao: '', imagem: null, itens: [{ ano: '[Ano]', titulo: 'Graduação em Nutrição', local: '[Instituição]' }] }),
    lista: { max: 12, rotulo: 'item', novoItem: () => ({ ano: '', titulo: 'Novo curso', local: '' }) } },
  equipe: { nome: 'Equipe', icone: 'pacientes', descricao: 'As pessoas do consultório, com foto e função.',
    variantes: { cartoes: 'Cartões', lista: 'Lista' }, limites: { titulo: 80, introducao: 300, 'item.nome': 60, 'item.cargo': 60, 'item.registro': 30, 'item.texto': 300 },
    novo: () => ({ titulo: 'Equipe', introducao: '', itens: [{ nome: '[Nome]', cargo: 'Nutricionista', registro: '', texto: '', imagem: null }] }),
    lista: { max: 8, rotulo: 'pessoa', novoItem: () => ({ nome: 'Novo nome', cargo: '', registro: '', texto: '', imagem: null }) } },
  galeria: { nome: 'Galeria', icone: 'camera', descricao: 'Fotos do consultório, da equipe ou de pratos.',
    variantes: { grade: 'Grade', faixa: 'Faixa que desliza', movimento: 'Em movimento' }, limites: { titulo: 80 }, novo: () => ({ titulo: 'Conheça o consultório', imagens: [] }) },
  texto: { nome: 'Texto', icone: 'nota', descricao: 'Um título e um texto livre.',
    variantes: { normal: 'Normal', destacado: 'Com fundo destacado' }, limites: { titulo: 80, texto: 3000 }, novo: () => ({ titulo: 'Título', texto: '' }) },
  frase: { nome: 'Frase de impacto', icone: 'chama', descricao: 'Uma frase grande que resume o seu trabalho.',
    variantes: { faixa: 'Faixa escura', simples: 'Simples' }, limites: { texto: 300, autor: 60 }, novo: () => ({ texto: 'Comer bem é *cuidar de você* todos os dias.', autor: '' }) },
  chamada: { nome: 'Chamada', icone: 'whatsapp', descricao: 'Faixa convidando a agendar ou a entrar no portal.',
    variantes: { faixa: 'Faixa' }, limites: { titulo: 120, texto: 300, botao: 40 }, novo: () => ({ titulo: 'Vamos começar?', texto: '', botao: '', acao: 'whatsapp' }) },
  locais: { nome: 'Locais e modalidades', icone: 'consultorio', descricao: 'Onde você atende: endereços e o atendimento online.',
    variantes: { cartoes: 'Cartões' }, limites: { titulo: 80, introducao: 300, 'item.nome': 60, 'item.endereco': 200, 'item.texto': 240 },
    novo: () => ({ titulo: 'Onde atendo', introducao: '', itens: [{ nome: 'Consultório', endereco: '', texto: '', modalidade: 'presencial', imagem: null },
      { nome: 'Online', endereco: '', texto: 'Por videochamada, de onde você estiver.', modalidade: 'online', imagem: null }] }),
    lista: { max: 4, rotulo: 'local', novoItem: () => ({ nome: 'Novo local', endereco: '', texto: '', modalidade: 'presencial', imagem: null }) } },
  contato: { nome: 'Contato e local', icone: 'telefone', descricao: 'Horários, endereço com mapa, contatos e a Área do paciente.',
    variantes: { colunas: 'Colunas' }, limites: { titulo: 80, horarios: 300, endereco: 200 }, novo: () => ({ titulo: 'Atendimento', horarios: '', endereco: '', mostrar_contatos: true, mostrar_portal: true }) },
  livre: { nome: 'Seção livre', icone: 'paleta', descricao: 'Área em branco para montar do seu jeito: textos, fotos, botões e formas soltos.',
    variantes: { livre: 'Livre' }, limites: {}, novo: () => ({ estilo: { altura: 'm' }, camadas: [] }) },
};
const MAX_BLOCOS_PAGINA = 24;
// quais tipos têm "itens por linha" e quais têm foto com tamanho
const TIPOS_COM_COLUNAS = ['servicos', 'depoimentos', 'passos', 'galeria', 'numeros', 'planos', 'metodo', 'paraquem', 'incluso', 'equipe', 'locais'];
const TIPOS_COM_FOTO = ['destaque', 'sobre', 'formacao'];
// tamanhos e aparência (degraus do ESTILO_BLOCO de src/site-consultorio.js; null = padrão do bloco)
const ESTILOS_PAGINA = [
  ['largura', 'Largura do conteúdo', [[null, 'Padrão'], ['estreita', 'Estreita'], ['media', 'Média'], ['cheia', 'Larga']], (b) => b.tipo !== 'livre'],
  ['espaco', 'Espaço em cima e embaixo', [['p', 'P'], [null, 'M'], ['g', 'G'], ['gg', 'GG']], (b) => b.tipo !== 'livre'],
  ['altura', 'Altura mínima', [[null, 'Auto'], ['p', 'P'], ['m', 'M'], ['g', 'G'], ['gg', 'GG']], (b) => b.tipo !== 'livre'],
  ['altura', 'Altura da seção', [['p', 'P'], [null, 'M'], ['g', 'G'], ['gg', 'GG']], (b) => b.tipo === 'livre'],
  ['alinhamento', 'Alinhamento', [[null, 'Padrão'], ['esquerda', 'Esquerda'], ['centro', 'Centro']], (b) => b.tipo !== 'livre'],
  ['titulo', 'Tamanho do título', [['p', 'P'], [null, 'M'], ['g', 'G']], (b) => b.tipo !== 'livre'],
  ['colunas', 'Itens por linha', [[null, 'Auto'], ['1', '1'], ['2', '2'], ['3', '3'], ['4', '4']], (b) => TIPOS_COM_COLUNAS.includes(b.tipo)],
  ['imagem', 'Tamanho da foto', [['p', 'P'], [null, 'M'], ['g', 'G']], (b) => TIPOS_COM_FOTO.includes(b.tipo) && !['texto', 'cartao', 'centro', 'linha'].includes(b.variante)],
];
// textos de exemplo [entre colchetes] que ainda não foram trocados
const PENDENTE_PAGINA = /\[[^\]\n]{2,80}\]/g;

// ---------- camadas livres (mesmos limites e listas do limparCamada de src/site-consultorio.js) ----------
const MAX_CAMADAS_BLOCO = 40;
const MAX_CAMADAS_PAGINA = 200;
const ALTURAS_PAGINA = { p: 30, m: 45, g: 60, gg: 80 }; // altura mínima do bloco em % da largura (até 1200 px)
// blocos que viram camadas quando são soltos DENTRO de outro bloco; e os que dá para "converter em seção livre"
const TIPOS_QUE_ENTRAM = ['galeria', 'texto', 'chamada', 'frase', 'livre'];
const TIPOS_CONVERSIVEIS = ['destaque', 'sobre', 'texto', 'frase', 'chamada', 'galeria', 'servicos', 'passos', 'numeros', 'depoimentos', 'perguntas', 'planos', 'metodo', 'paraquem', 'incluso', 'comparativo', 'formacao', 'equipe', 'locais'];
// cores do visual (acompanham o tema) e algumas fixas para as camadas
const CORES_TEMA_PAGINA = [['marca', 'Cor principal'], ['acento', 'Cor de destaque'], ['tinta', 'Cor do texto'], ['fundo', 'Fundo da página'], ['superficie', 'Cartões'], ['suave', 'Fundo suave']];
const CORES_SOLTAS_PAGINA = ['#ffffff', '#111827', '#f97316', '#facc15', '#22c55e', '#0ea5e9', '#6366f1', '#ec4899'];
const FONTES_PAGINA = [['padrao', 'Padrão'], ['titulo', 'Títulos'], ['serifa', 'Serifa'], ['arredondada', 'Redonda'], ['mono', 'Mono']];
const FORMAS_PAGINA = [['circulo', 'Círculo'], ['retangulo', 'Retângulo'], ['blob1', 'Orgânica'], ['blob2', 'Orgânica 2'], ['blob3', 'Gota'], ['arco', 'Arco'],
  ['anel', 'Anel'], ['onda', 'Onda'], ['onda2', 'Faixa em onda'], ['triangulo', 'Triângulo'], ['estrela', 'Estrela'], ['linha', 'Linha']];
const NOMES_CAMADA_PAGINA = { texto: 'Texto', imagem: 'Foto', forma: 'Forma', botao: 'Botão', galeria: 'Galeria', icone: 'Ícone' };
const GLIFOS_CAMADA_PAGINA = { texto: 'T', imagem: '▣', forma: '◆', botao: '▭', galeria: '▦', icone: '✦' };
// ícone solto: o desenho vem da biblioteca (pagina-recursos.js › carregarIconesSite); o servidor confere pelo nome
const camadaIconePagina = (nome, svg) => ({ tipo: 'icone', nome: '', icone: nome, svg, cor: null, traco: 1.8, l: 7, a: 7, raio: 50, margem: 0, fundo: { tipo: 'nenhum', cor1: 'marca', cor2: 'acento', angulo: 135 } });
// elementos soltos (Adicionar › Elementos): clicar põe no bloco selecionado; arrastar põe onde soltar
const ELEMENTOS_PAGINA = [
  { id: 'titulo', nome: 'Título', glifo: 'T', camada: () => ({ tipo: 'texto', nome: 'Título', texto: 'Seu título aqui', tamanho: 44, peso: '700', fonte: 'titulo', linha: 1.15, l: 42 }) },
  { id: 'subtitulo', nome: 'Subtítulo', glifo: 'Tt', camada: () => ({ tipo: 'texto', nome: 'Subtítulo', texto: 'Um subtítulo', tamanho: 24, peso: '600', l: 36 }) },
  { id: 'texto', nome: 'Texto', glifo: '¶', camada: () => ({ tipo: 'texto', nome: 'Texto', texto: 'Escreva aqui. Clique duas vezes para editar.', tamanho: 17, peso: '400', linha: 1.6, l: 34 }) },
  { id: 'etiqueta', nome: 'Etiqueta', glifo: '#', camada: () => ({ tipo: 'texto', nome: 'Etiqueta', texto: 'Novidade', tamanho: 13, peso: '700', maiusculas: true, espacamento: 8, alinhar: 'centro', cor: '#ffffff', fundo: { tipo: 'cor', cor1: 'marca', cor2: 'acento', angulo: 135 }, margem: 8, raio: 99, l: 12 }) },
  { id: 'foto', nome: 'Foto', icone: 'camera', camada: () => ({ tipo: 'imagem', nome: 'Foto', l: 26, a: 30, raio: 12 }) },
  { id: 'galeria', nome: 'Galeria', icone: 'modelos', camada: () => ({ tipo: 'galeria', nome: 'Galeria', imagens: [], l: 44, colunas: 3, espaco: 8, raio: 8 }) },
  { id: 'botao', nome: 'Botão', icone: 'whatsapp', camada: () => ({ tipo: 'botao', nome: 'Botão', texto: 'Agendar consulta', acao: 'whatsapp', estilo: 'cheio', tamanho: 16, raio: 12, l: 18 }) },
  { id: 'icone', nome: 'Ícone', glifo: '✦', icone_padrao: 'leaf' }, // abre a galeria de ícones (pagina-editor.js › adicionarIcone)
];
const novaFormaPagina = (forma) => ({ tipo: 'forma', nome: FORMAS_PAGINA.find(([f]) => f === forma)?.[1] || 'Forma', forma, nivel: 'fundo', opacidade: 90,
  preenchimento: { tipo: 'cor', cor1: 'marca', cor2: 'acento', angulo: 135 },
  ...(forma === 'onda' || forma === 'onda2' ? { l: 200, a: 14, x: -50 } // a onda passa das bordas: cobre a largura toda em qualquer tela
    : forma === 'linha' ? { l: 22, a: 3, borda: 4 } : forma === 'retangulo' ? { l: 22, a: 14, raio: 8 } : { l: 18, a: 18 }) });
const copiaJson = (x) => JSON.parse(JSON.stringify(x));
const arred1 = (n) => Math.round(n * 10) / 10;
// nome que aparece na lista de camadas
const nomeCamadaPagina = (c) => c.nome || (c.tipo === 'texto' ? String(c.texto || 'Texto').replace(/\*/g, '').slice(0, 30) : c.tipo === 'forma' ? FORMAS_PAGINA.find(([f]) => f === c.forma)?.[1] || 'Forma'
  : c.tipo === 'icone' ? `Ícone ${c.icone || ''}`.trim() : NOMES_CAMADA_PAGINA[c.tipo] || 'Camada');
// altura aproximada (px) de uma camada num palco de largura sw: texto pelas linhas; o resto pela medida
function alturaCamadaPx(c, sw = 1200) {
  const k = sw / 1200;
  if (c.tipo === 'texto') {
    const larg = (c.l || 30) * 12, tam = c.tamanho || 24;
    const porLinha = Math.max(1, Math.floor(larg / (tam * 0.53)));
    const linhas = String(c.texto || ' ').split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / porLinha)), 0);
    return (linhas * tam * (c.linha || 1.3) + 2 * (c.margem || 0)) * k;
  }
  if (c.tipo === 'botao') return (c.tamanho || 16) * 2.75 * k;
  if (c.tipo === 'galeria') {
    const cols = c.colunas || 3, n = Math.max(cols, c.imagens?.length || 0), gap = (c.espaco ?? 8) * k;
    const cel = ((c.l || 40) / 100 * sw - (cols - 1) * gap) / cols;
    const linhas = Math.ceil(n / cols);
    return linhas * cel + (linhas - 1) * gap;
  }
  return (c.a || 20) / 100 * sw;
}
// o menor degrau de altura (p, m, g, gg) que comporta uma altura em px de desenho (palco de 1200 px)
const degrauAlturaPagina = (px) => Object.entries(ALTURAS_PAGINA).find(([, v]) => v * 12 >= px)?.[0] || 'gg';

// Conteúdo de um bloco como camadas livres, desenhado num palco de 1200 px (posição e medidas em px: _px, _py, _pw,
// _ph; _h é a altura estimada). Usado em "Converter em seção livre" e ao soltar um bloco dentro de outro.
function camadasDoBloco(b) {
  const M = 80, LARG = 1040, out = [];
  let y = 60;
  const add = (c, px, py, pw, ph = null) => {
    const cam = { ...c, _px: px, _py: py, _pw: pw, _ph: ph };
    cam._h = ph ?? alturaCamadaPx({ ...c, l: pw / 12 }, 1200);
    out.push(cam);
    return cam._h;
  };
  const titulo = (t, px, pw, tam = 36, extra = {}) => { if (t) y += add({ tipo: 'texto', nome: 'Título', texto: t, tamanho: tam, peso: '700', fonte: 'titulo', linha: 1.2, ...extra }, px, y, pw) + 16; };
  const texto = (t, px, pw, tam = 17, extra = {}) => { if (t) y += add({ tipo: 'texto', nome: 'Texto', texto: t, tamanho: tam, peso: '400', linha: 1.6, ...extra }, px, y, pw) + 16; };
  const botao = (t, acao, estilo, px, pw) => add({ tipo: 'botao', nome: 'Botão', texto: t, acao, estilo, tamanho: 16, raio: 12 }, px, y, pw);
  const t = BLOCOS_PAGINA[b.tipo];
  switch (b.tipo) {
    case 'texto': titulo(b.titulo, M, 760); texto(b.texto, M, 760); break;
    case 'frase': titulo(b.texto, 200, 800, 34, { alinhar: 'centro', peso: '500' }); texto(b.autor, 200, 800, 16, { alinhar: 'centro', peso: '600' }); break;
    case 'sobre': {
      const comFoto = b.variante !== 'texto', dir = b.variante === 'imagem-direita';
      const y0 = y, tx = comFoto && !dir ? M + 480 : M;
      if (comFoto) add({ tipo: 'imagem', nome: 'Foto', imagem: b.imagem || null, raio: 4 }, dir ? M + LARG - 420 : M, y0, 420, 420);
      titulo(b.titulo, tx, 560); texto(b.texto, tx, 560);
      if (comFoto) y = Math.max(y, y0 + 440);
      break;
    }
    case 'destaque': {
      const y0 = y, comFoto = b.variante === 'imagem', centro = b.variante === 'centro';
      const pw = comFoto ? 600 : 760, px = centro ? (1200 - pw) / 2 : M, al = centro ? { alinhar: 'centro' } : {};
      if (b.selo) y += add({ tipo: 'texto', nome: 'Etiqueta', texto: b.selo, tamanho: 14, peso: '700', cor: 'marca', maiusculas: true, espacamento: 8, ...al }, px, y, pw) + 12;
      titulo(b.titulo || '[Sua frase principal]', px, pw, 52, al);
      texto(b.subtitulo, px, pw, 19, al);
      let bx = centro ? 600 - (b.mostrar_portal ? 245 : 125) : M;
      if (b.mostrar_whatsapp !== false) { botao('Agendar pelo WhatsApp', 'whatsapp', 'cheio', bx, 250); bx += 265; }
      if (b.mostrar_portal) botao('Área do paciente', 'portal', 'contorno', bx, 220);
      y += 70;
      if (comFoto) {
        add({ ...novaFormaPagina('blob1'), opacidade: 90 }, 730, y0 - 20, 400, 420);
        add({ tipo: 'imagem', nome: 'Foto', imagem: b.imagem || null, raio: 6 }, 770, y0, 320, 400);
        y = Math.max(y, y0 + 420);
      }
      break;
    }
    case 'chamada': {
      const y0 = y;
      add({ ...novaFormaPagina('retangulo'), nome: 'Fundo da chamada', raio: 3, opacidade: 100 }, M, y0, LARG, 200);
      const fundo = out.at(-1);
      y = y0 + 44;
      titulo(b.titulo || 'Vamos conversar?', M + 48, 620, 32, { cor: '#ffffff' });
      texto(b.texto, M + 48, 620, 17, { cor: '#ffffff' });
      add({ tipo: 'botao', nome: 'Botão', texto: b.botao || (b.acao === 'portal' ? 'Entrar na Área do paciente' : 'Agendar pelo WhatsApp'), acao: b.acao === 'portal' ? 'portal' : 'whatsapp', estilo: 'claro', tamanho: 16, raio: 12 }, M + LARG - 320, y0 + 72, 270);
      fundo._ph = fundo._h = Math.max(200, y - y0 + 28); // o fundo acompanha o texto
      y = y0 + fundo._h + 30;
      break;
    }
    case 'galeria': {
      titulo(b.titulo, M, 760);
      y += add({ tipo: 'galeria', nome: 'Galeria', imagens: [...(b.imagens || [])], colunas: 3, espaco: 12, raio: 10 }, M, y, LARG) + 20;
      break;
    }
    case 'livre': {
      const H = (ALTURAS_PAGINA[b.estilo?.altura] || 45) * 12;
      for (const c of b.camadas || []) add(copiaJson(c), c.x * 12, c.y / 100 * H, c.l * 12, ['texto', 'botao', 'galeria'].includes(c.tipo) ? null : c.a * 12);
      y = H;
      break;
    }
    default: {
      if (!t?.lista) return null;
      // listas: título, introdução e um cartão por item (o primeiro campo vira o título do cartão; os outros, o texto)
      titulo(b.titulo || t.nome, M, 760);
      texto(b.introducao, M, 760);
      const campos = Object.keys(t.limites || {}).filter((k) => k.startsWith('item.')).map((k) => k.slice(5));
      const [c1, ...resto] = campos;
      const itens = b.itens || [];
      const cols = Math.min(3, Math.max(1, itens.length)), gap = 24, cw = (LARG - gap * (cols - 1)) / cols;
      const partes = itens.map((it) => {
        const corpo = resto.map((k) => it[k]).filter((v) => typeof v === 'string' && v.trim()).join('\n');
        const hT = alturaCamadaPx({ tipo: 'texto', texto: it[c1] || '', tamanho: 20, l: (cw - 48) / 12, linha: 1.25 }, 1200);
        const hC = corpo ? alturaCamadaPx({ tipo: 'texto', texto: corpo, tamanho: 16, l: (cw - 48) / 12, linha: 1.55 }, 1200) : 0;
        return { it, corpo, hT, hC };
      });
      const hCartao = Math.max(90, ...partes.map((p) => 48 + p.hT + (p.corpo ? 10 + p.hC : 0)));
      partes.forEach((p, i) => {
        const px = M + (i % cols) * (cw + gap), py = y + Math.floor(i / cols) * (hCartao + gap);
        add({ ...novaFormaPagina('retangulo'), nome: 'Cartão', raio: 4, opacidade: 100, preenchimento: { tipo: 'cor', cor1: 'superficie', cor2: 'acento', angulo: 135 } }, px, py, cw, hCartao);
        add({ tipo: 'texto', nome: 'Título do cartão', texto: p.it[c1] || '', tamanho: 20, peso: '700', linha: 1.25 }, px + 24, py + 24, cw - 48);
        if (p.corpo) add({ tipo: 'texto', nome: 'Texto do cartão', texto: p.corpo, tamanho: 16, peso: '400', linha: 1.55 }, px + 24, py + 24 + p.hT + 10, cw - 48);
      });
      y += Math.ceil(itens.length / cols) * (hCartao + gap);
    }
  }
  return out.length ? { camadas: out, altura: y } : null;
}
// de px de desenho (palco de 1200 px) para a camada de verdade: x, l e a em % da largura; y em % da altura H
const camadaDoDesenho = (c, dx, dy, H) => {
  const { _px, _py, _pw, _ph, _h, ...resto } = c;
  const cam = { rot: 0, opacidade: 100, nivel: 'frente', celular: 'mostrar', oculto: false, travado: false, nome: '', ...resto,
    id: Math.random().toString(36).slice(2, 10), x: arred1((_px + dx) / 12), y: arred1((_py + dy) / H * 100), l: arred1(_pw / 12) };
  cam.a = arred1((_ph ?? _h) / 12);
  return cam;
};

// reduz a foto no navegador (até 1600 px, WebP; JPEG se o navegador não fizer WebP) antes de enviar
async function enviarImagemPagina(arquivo) {
  if (!/^image\/(png|jpe?g|webp|heic|heif|gif|bmp)$/i.test(arquivo.type)) throw new Error('Escolha uma imagem (JPG, PNG ou WebP).');
  if (arquivo.size > 25 * 1024 * 1024) throw new Error('Imagem muito grande (máximo 25 MB).');
  const bmp = await createImageBitmap(arquivo).catch(() => { throw new Error('Não foi possível abrir esta imagem.'); });
  const escala = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const largura = Math.round(bmp.width * escala), altura = Math.round(bmp.height * escala);
  const tela = Object.assign(document.createElement('canvas'), { width: largura, height: altura });
  tela.getContext('2d').drawImage(bmp, 0, 0, largura, altura);
  bmp.close?.();
  let blob = await new Promise((ok) => tela.toBlob(ok, 'image/webp', 0.84));
  if (!blob || blob.type !== 'image/webp') blob = await new Promise((ok) => tela.toBlob(ok, 'image/jpeg', 0.85));
  const r = await fetch('/api/site/imagens', { method: 'POST', body: blob, headers: { 'Content-Type': blob.type, 'X-Largura': String(largura), 'X-Altura': String(altura) } });
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(dados.erro || 'Não foi possível enviar a imagem.');
  return { id: dados.id, largura, altura };
}

// ---------- a tela "Página do consultório" ----------
// alvo/embutido: também é desenhada como seção da página única de Configurações (sem o próprio título)
async function telaMinhaPagina(alvo = app, { embutido = false } = {}) {
  const vez = vezDaTela;
  const [s, planos] = await Promise.all([
    api('GET', '/api/site'),
    fetch('/api/auth/planos', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : [])).catch(() => []),
  ]);
  if (telaMudou(vez)) return; // a pessoa já foi para outra tela

  const cabecalho = embutido ? null : h('section.cabecalho', {}, h('div', {},
    h('h1', {}, 'Página do consultório ', h('span.selo-construcao', { texto: 'Em construção · teste' })),
    h('p.sub', { texto: 'O site do consultório, montado num editor visual: escolha um modelo, arraste os blocos e edite os textos na própria página.' })));

  if (!s.recurso) {
    const ultra = planos.find((p) => p.recursos?.site); // só aparece quando o plano estiver à venda
    alvo.replaceChildren(cabecalho, h('section.cartao.pagina-ultra', {},
      h('span.selo-ultra', { texto: ultra ? 'Plano Clínica' : 'Plano Clínica · em breve' }),
      h('h2', { texto: 'Tenha a página do seu consultório' }),
      h('ul.lista-ultra', {},
        h('li', { texto: `Endereço próprio${s.endereco ? `: ${s.endereco.replace(/^https?:\/\//, '')}` : ''}` }),
        h('li', { texto: 'Modelos prontos e um editor visual: arraste, edite e ajuste o tamanho de cada parte' }),
        h('li', { texto: 'Botão "Agendar pelo WhatsApp" com a mensagem pronta' }),
        h('li', { texto: 'Área do paciente: cada paciente acompanha a evolução, o plano e as consultas' })),
      ultra ? h('p.preco-ultra', {}, h('b', { texto: ultra.preco.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) }), ultra.dias >= 28 && ultra.dias <= 31 ? '/mês' : ` / ${ultra.dias} dias`) : null,
      ultra ? h('p.sub', {}, ehAdmin() ? ['Para mudar para o plano Clínica: ', contatoSuporte() || 'fale com o suporte do Ervo.'] : 'Peça à nutricionista responsável pela conta.')
        : h('p.sub', { texto: 'Estamos terminando esta parte. Assim que o plano Clínica for lançado, ele aparece aqui.' })));
    return;
  }

  const endereco = s.endereco ? s.endereco.replace(/^https?:\/\//, '') : null;
  const situacao = s.publicado ? (s.no_ar === false ? 'Publicada, mas fora do ar (assinatura)' : 'No ar') : (s.atualizado_em ? 'Rascunho (não publicada)' : 'Ainda não montada');
  const abrir = h('button.btn.primario', { type: 'button' }, icone('editar', 18), s.atualizado_em ? 'Abrir o editor' : 'Montar a página');
  abrir.addEventListener('click', async () => {
    abrir.disabled = true;
    try { await abrirEditorPagina(s); } catch (e) { aviso(e.message); }
    abrir.disabled = false;
    if (ehRotaConfig(rotaAtual()) || rotaAtual() === '#/minha-pagina') telaMinhaPagina(alvo, { embutido }); // atualiza a situação
  });
  alvo.replaceChildren(
    cabecalho,
    h('p.aviso-construcao', { texto: 'Esta parte do plano Clínica ainda está em construção. Funciona para testes, mas pode mudar antes do lançamento.' }),
    cartaoEnderecoConsultorio(), // endereço próprio do consultório (vem de portal-acesso.js)
    h('section.cartao.endereco-pagina', {},
      h('div', {},
        h('span.sub.mini', { texto: 'Endereço da página' }),
        endereco ? h('a.link-endereco', { href: s.endereco, target: '_blank', rel: 'noopener', texto: endereco }) : h('b', { texto: 'O endereço próprio ainda não está ligado neste servidor.' }),
        h('p.sub', {}, h('span', { class: `selo-pagina ${s.publicado ? 'no-ar' : 'rascunho'}`, texto: situacao }),
          s.publicado ? '' : ' · enquanto isso, o endereço mostra a página padrão do Ervo, com os dados do consultório.')),
      h('div.acoes', {},
        s.pode_editar ? abrir : h('p.sub', { texto: 'Só a nutricionista responsável pela conta edita e publica a página.' }),
        h('a.btn', { href: '/pagina.html?previa=1', target: '_blank', rel: 'noopener' }, icone('olho', 16), 'Ver prévia'),
        h('a.btn', { href: '#/consultorio' }, icone('paleta', 16), 'Logo, cor e contatos'),
        // tirar do ar fica aqui (no editor simples não aparece): a página continua salva e volta com "Publicar"
        s.pode_editar && s.publicado ? h('button.btn', { type: 'button', texto: 'Tirar do ar', onclick: async (e) => {
          if (!confirm('Tirar a página do ar? O endereço volta a mostrar a página padrão do Ervo. A sua página continua salva e volta quando você publicar de novo.')) return;
          const botao = e.currentTarget; // depois do await, e.currentTarget já não existe
          botao.disabled = true;
          try { await api('PUT', '/api/site', { publicado: false, dados: s.dados }); aviso('Página fora do ar. Ela continua salva no editor.'); telaMinhaPagina(alvo, { embutido }); } catch (err) { aviso(err.message); botao.disabled = false; }
        } }) : null)),
  );
}

// carrega o CSS do editor uma vez (só quando ele abre), as fontes da página (para as amostras do painel) e os
// recursos de pagina-recursos.js (paletas, fontes, ícones, movimento e a revisão)
let cssEditorPagina = null;
const carregarCssEditorPagina = () => (cssEditorPagina ??= Promise.all([
  ...['pagina-editor.css', 'fontes/fontes.css'].map((href) => new Promise((ok) => {
    const l = Object.assign(document.createElement('link'), { rel: 'stylesheet', href });
    l.onload = ok; l.onerror = ok; document.head.append(l);
  })),
  new Promise((ok, falhou) => {
    if (typeof revisarPaginaSite === 'function') { ok(); return; }
    const s = Object.assign(document.createElement('script'), { src: 'pagina-recursos.js' });
    s.onload = ok; s.onerror = () => { cssEditorPagina = null; falhou(new Error('Não foi possível abrir o editor. Recarregue a página e tente de novo.')); };
    document.head.append(s);
  }),
]));

// ---------- o editor visual (tela cheia) ----------
async function abrirEditorPagina(s) {
  await carregarCssEditorPagina();
  const c = s.consultorio;
  const pagina = JSON.parse(JSON.stringify(s.dados)); // rascunho: { tema, mensagem_whatsapp, blocos }
  // modo simples (padrão): o essencial para quem não é designer; o avançado mostra camadas, formas, giro, medidas exatas…
  const lerPref = (k, padrao) => { try { const v = localStorage.getItem(chaveDoUsuario(k)); return v == null ? padrao : v; } catch { return padrao; } };
  const gravarPref = (k, v) => { try { localStorage.setItem(chaveDoUsuario(k), v); } catch { /* sem armazenamento */ } };
  const estado = { publicado: s.publicado, noAr: s.no_ar, sujo: false, selecionado: null, camada: null, inserirDepois: undefined,
    // a página já chega montada (src/site-modelos.js › paginaInicial): começa no guia, não na escolha de modelo
    abaEsq: 'adicionar', abaDir: 'pagina', dispositivo: 'computador', abertos: new Set(),
    avancado: lerPref('editor-pagina-avancado', '0') === '1', guiaFechado: lerPref('editor-pagina-guia', '0') === '1' };
  const historico = [], futuro = [];
  let ultimaChave = null, ultimaVez = 0;
  let areaCamada = null; // camada copiada (Ctrl+C / Ctrl+V)
  const novoId = () => Math.random().toString(36).slice(2, 10);
  const blocoPorId = (id) => pagina.blocos.find((b) => b.id === id);
  const indiceDe = (id) => pagina.blocos.findIndex((b) => b.id === id);
  const camadaDe = (blocoId, camadaId) => { const b = blocoPorId(blocoId); const cam = b?.camadas?.find((x) => x.id === camadaId); return cam ? [b, cam] : [b, null]; };
  const totalCamadas = () => pagina.blocos.reduce((n, b) => n + (b.camadas?.length || 0), 0);
  const novaCamadaId = () => { let id; do id = novoId(); while (pagina.blocos.some((b) => b.id === id || b.camadas?.some((x) => x.id === id))); return id; };
  const temaAtual = () => TEMAS_PAGINA.find((t) => t.id === pagina.tema) || TEMAS_PAGINA.at(-1);
  // cor (ou nome de cor do visual) como CSS, para as amostras do painel
  const corAmostra = (v) => {
    if (/^#[0-9a-f]{6}$/i.test(v || '')) return v;
    if (pagina.cores?.[v]) return pagina.cores[v]; // paleta escolhida vale mais que o visual e que a cor do consultório
    if (v === 'marca' && c.cor && /^#[0-9a-f]{6}$/i.test(c.cor)) return c.cor;
    return temaAtual().paleta[v] || '#cccccc';
  };
  // campos da página inteira (o resto são os blocos); desfazer, salvar e modelos trocam todos juntos
  const CHAVES_PAGINA = ['tema', 'mensagem_whatsapp', 'blocos', 'cores', 'paleta', 'fontes', 'realce'];
  const trocarPagina = (p) => { for (const k of CHAVES_PAGINA) { if (p[k] !== undefined) pagina[k] = p[k]; else delete pagina[k]; } };
  const ctxRevisao = () => ({ cor: corAmostra, temZap: !!(c.whatsapp || c.telefone) });

  // ---------- palco (a página dentro de um iframe) ----------
  const palco = h('iframe.ed-iframe', { title: 'Página em edição', src: '/pagina.html?previa=1&editor=1' });
  const moldura = h('div.ed-moldura', { 'data-dispositivo': 'computador' }, palco);
  const paraPalco = (msg) => palco.contentWindow?.postMessage(msg, location.origin);
  let timerPrevia = 0;
  const mandarPrevia = (rolarPara = null) => {
    clearTimeout(timerPrevia);
    timerPrevia = setTimeout(() => paraPalco({ tipo: 'ervo-previa', pagina: paginaComPrevia(), rolarPara }), rolarPara ? 0 : 60);
  };
  // prévia de uma seção pronta: aparece na página do palco, mas ainda não entra no rascunho (Usar / Cancelar)
  const ID_PREVIA = 'previa0';
  const paginaComPrevia = () => {
    const pv = estado.previa;
    if (!pv) return pagina;
    const s = pv.lista[pv.i];
    const pos = pv.depoisDe ? indiceDe(pv.depoisDe) + 1 : pagina.blocos.length;
    const blocos = [...pagina.blocos];
    blocos.splice(pos > 0 ? pos : pagina.blocos.length, 0, { ...copiaJson(s.bloco), id: ID_PREVIA });
    return { ...pagina, blocos };
  };
  const configPalco = () => paraPalco({ tipo: 'ervo-config', config: {
    nomes: Object.fromEntries(Object.entries(BLOCOS_PAGINA).map(([k, t]) => [k, t.nome])),
    limites: Object.fromEntries(Object.entries(BLOCOS_PAGINA).map(([k, t]) => [k, t.limites || {}])),
    colunas: TIPOS_COM_COLUNAS, foto: TIPOS_COM_FOTO, dentro: TIPOS_QUE_ENTRAM, icones: ICONES_ITEM_PAGINA,
    simples: !estado.avancado,
  } });

  // ---------- mudanças (com desfazer) ----------
  // chave: mudanças seguidas com a mesma chave (digitar no mesmo campo, arrastar uma faixa) viram um passo só do desfazer
  const marcarSujo = () => { estado.sujo = true; desenharTopo(); };
  function mudar(fn, { chave = null, palco: redesenhar = true, paineis = true, rolarPara = null } = {}) {
    const antes = JSON.stringify(pagina);
    fn();
    if (JSON.stringify(pagina) === antes) return; // nada mudou (ex.: escolheu o que já estava escolhido): não vira passo do desfazer
    const agora = Date.now();
    if (!(chave && chave === ultimaChave && agora - ultimaVez < 1500)) {
      historico.push(antes);
      if (historico.length > 80) historico.shift();
      futuro.length = 0;
    }
    ultimaChave = chave; ultimaVez = agora;
    marcarSujo();
    if (redesenhar) mandarPrevia(rolarPara);
    if (paineis) desenharPaineis();
  }
  const conferirSelecao = () => {
    if (estado.selecionado && !blocoPorId(estado.selecionado)) estado.selecionado = null;
    if (estado.camada && !camadaDe(estado.selecionado, estado.camada)[1]) estado.camada = null;
  };
  const restaurar = (json) => {
    trocarPagina(JSON.parse(json));
    conferirSelecao();
    ultimaChave = null;
    marcarSujo(); mandarPrevia(); desenharPaineis();
    paraPalco({ tipo: 'ervo-selecionar', id: estado.selecionado, camada: estado.camada });
  };
  const desfazer = () => { if (!historico.length) return; futuro.push(JSON.stringify(pagina)); restaurar(historico.pop()); };
  const refazer = () => { if (!futuro.length) return; historico.push(JSON.stringify(pagina)); restaurar(futuro.pop()); };

  function selecionar(id, { camada = null, rolar = false, avisarPalco = true } = {}) {
    const b = id ? blocoPorId(id) : null;
    estado.selecionado = b ? id : null;
    estado.camada = b && camada && b.camadas?.some((x) => x.id === camada) ? camada : null;
    estado.abaDir = estado.camada ? 'camada' : estado.selecionado ? 'bloco' : 'pagina';
    if (estado.selecionado) estado.abertos.add(estado.selecionado);
    if (avisarPalco) paraPalco({ tipo: 'ervo-selecionar', id: estado.selecionado, camada: estado.camada, rolar });
    desenharPaineis();
  }

  // ---------- ações sobre blocos ----------
  const mover = (id, j) => { const i = indiceDe(id); if (i < 0 || j < 0 || j >= pagina.blocos.length || i === j) return; mudar(() => { const [b] = pagina.blocos.splice(i, 1); pagina.blocos.splice(j, 0, b); }, { rolarPara: id }); };
  const blocoNovo = (tipo) => { const t = BLOCOS_PAGINA[tipo]; return { id: novoId(), tipo, variante: Object.keys(t.variantes)[0], oculto: false, estilo: {}, ...copiaJson(t.novo()) }; };
  function inserirBloco(tipo, depoisDe, posicao = null) {
    if (pagina.blocos.length >= MAX_BLOCOS_PAGINA) { aviso(`A página pode ter até ${MAX_BLOCOS_PAGINA} blocos.`); return; }
    const b = blocoNovo(tipo);
    mudar(() => {
      let pos = posicao ?? (depoisDe ? indiceDe(depoisDe) + 1 : pagina.blocos.length);
      if (pos < 0 || pos > pagina.blocos.length) pos = pagina.blocos.length;
      pagina.blocos.splice(pos, 0, b);
    }, { rolarPara: b.id });
    estado.inserirDepois = undefined;
    selecionar(b.id);
  }
  // duplicar: a cópia ganha ids novos (do bloco e das camadas)
  const copiaDeBloco = (b) => { const x = copiaJson(b); x.id = novoId(); for (const cam of x.camadas || []) cam.id = novaCamadaId(); return x; };
  function acaoBloco(id, acao) {
    const b = blocoPorId(id);
    if (!b) return;
    const i = indiceDe(id);
    if (acao === 'subir') mover(id, i - 1);
    else if (acao === 'descer') mover(id, i + 1);
    else if (acao === 'ocultar') mudar(() => { b.oculto = !b.oculto; });
    else if (acao === 'configurar') { selecionar(id, { avisarPalco: false }); painelDir.querySelector('.ed-painel-corpo')?.focus(); }
    else if (acao === 'duplicar') {
      if (pagina.blocos.length >= MAX_BLOCOS_PAGINA) { aviso(`A página pode ter até ${MAX_BLOCOS_PAGINA} blocos.`); return; }
      if (totalCamadas() + (b.camadas?.length || 0) > MAX_CAMADAS_PAGINA) { aviso(`A página pode ter até ${MAX_CAMADAS_PAGINA} camadas.`); return; }
      const copia = copiaDeBloco(b);
      mudar(() => pagina.blocos.splice(i + 1, 0, copia), { rolarPara: copia.id });
      selecionar(copia.id);
    } else if (acao === 'excluir') {
      if (!confirm(`Excluir o bloco "${BLOCOS_PAGINA[b.tipo].nome}"${b.titulo ? ` (${b.titulo.replace(/\*/g, '')})` : ''}? Dá para desfazer.`)) return;
      mudar(() => pagina.blocos.splice(i, 1));
      selecionar(null);
    }
  }
  const valorEstilo = (b, chave, valor) => { b.estilo = { ...(b.estilo || {}) }; if (valor == null) delete b.estilo[chave]; else b.estilo[chave] = valor; };

  // ---------- camadas ----------
  function adicionarCamada(blocoId, base, pos = {}) {
    let b = blocoId ? blocoPorId(blocoId) : null;
    if (totalCamadas() >= MAX_CAMADAS_PAGINA) { aviso(`A página pode ter até ${MAX_CAMADAS_PAGINA} camadas.`); return null; }
    if (b && (b.camadas?.length || 0) >= MAX_CAMADAS_BLOCO) { aviso(`Cada bloco pode ter até ${MAX_CAMADAS_BLOCO} camadas.`); return null; }
    if (!b && pagina.blocos.length >= MAX_BLOCOS_PAGINA) { aviso(`A página pode ter até ${MAX_BLOCOS_PAGINA} blocos.`); return null; }
    const cam = { id: novaCamadaId(), x: 10, y: 10, l: 30, a: 20, rot: 0, opacidade: 100, nivel: 'frente', celular: 'mostrar', oculto: false, travado: false, nome: '', ...copiaJson(base) };
    const novo = b ? null : blocoNovo('livre');
    const destino = b || novo;
    mudar(() => {
      if (novo) { // fora de um bloco: numa seção livre nova
        const depois = pos.depoisDe !== undefined ? pos.depoisDe : estado.selecionado;
        const k = depois ? indiceDe(depois) + 1 : pagina.blocos.length;
        pagina.blocos.splice(k > 0 ? k : pagina.blocos.length, 0, novo);
      }
      const sw = pos.largura || 1200;
      const sh = novo ? ALTURAS_PAGINA.m * sw / 100 : pos.altura || 500;
      const hPct = alturaCamadaPx(cam, sw) / sh * 100;
      if (!novo && pos.x != null && pos.y != null) { // no ponto onde soltou (centralizado nele)
        cam.x = cam.l >= 100 ? arred1(50 - cam.l / 2) : arred1(Math.min(100 - cam.l, Math.max(0, pos.x - cam.l / 2))); // largura toda (onda): sempre no meio
        cam.y = arred1(Math.min(96, Math.max(0, pos.y - hPct / 2)));
      } else if (base.x == null) { // seção nova: no meio; bloco: em cascata a partir do canto
        const n = destino.camadas?.length || 0;
        cam.x = novo ? arred1(50 - cam.l / 2) : Math.min(60, 8 + n * 3);
        cam.y = novo ? arred1(Math.max(4, 50 - hPct / 2)) : Math.min(70, 10 + n * 4);
      } else if (!novo && pos.y != null) cam.y = arred1(Math.min(96, Math.max(0, pos.y - hPct / 2)));
      destino.camadas = [...(destino.camadas || []), cam];
    }, { rolarPara: novo ? novo.id : null });
    selecionar(destino.id, { camada: cam.id });
    return cam;
  }
  // mudanças pedidas pelo palco: só números e escolhas conhecidas
  const MUDANCAS_CAMADA = { x: [-50, 150], y: [-50, 150], l: [1, 200], a: [1, 300], rot: [-180, 180], tamanho: [8, 160], opacidade: [0, 100] };
  const limparMudancas = (m) => {
    const out = {};
    for (const [k, [min, max]] of Object.entries(MUDANCAS_CAMADA)) if (Number.isFinite(Number(m?.[k])) && m[k] !== null && m[k] !== '') out[k] = Math.min(max, Math.max(min, Number(m[k])));
    if (['esquerda', 'centro', 'direita'].includes(m?.alinhar)) out.alinhar = m.alinhar;
    if (['400', '500', '600', '700', '800'].includes(String(m?.peso))) out.peso = String(m.peso);
    return out;
  };
  function acaoCamada(blocoId, camadaId, acao) {
    const [b, cam] = camadaDe(blocoId, camadaId);
    if (!cam) return;
    const lista = b.camadas, i = lista.indexOf(cam);
    const mesmoNivel = (x) => (x.nivel === 'fundo') === (cam.nivel === 'fundo');
    switch (acao) {
      case 'frente': { const j = lista.findIndex((x, k) => k > i && mesmoNivel(x)); if (j > i) mudar(() => { lista.splice(i, 1); lista.splice(j, 0, cam); }); break; }
      case 'tras': { let j = -1; lista.forEach((x, k) => { if (k < i && mesmoNivel(x)) j = k; }); if (j >= 0) mudar(() => { lista.splice(i, 1); lista.splice(j, 0, cam); }); break; }
      case 'topo': mudar(() => { lista.splice(i, 1); lista.push(cam); }); break;
      case 'base': mudar(() => { lista.splice(i, 1); lista.unshift(cam); }); break;
      case 'nivel': mudar(() => { cam.nivel = cam.nivel === 'fundo' ? 'frente' : 'fundo'; }); break;
      case 'travar': mudar(() => { cam.travado = !cam.travado; }); break;
      case 'ocultar': mudar(() => { cam.oculto = !cam.oculto; }); break;
      case 'duplicar': {
        if (totalCamadas() >= MAX_CAMADAS_PAGINA || lista.length >= MAX_CAMADAS_BLOCO) { aviso('Limite de camadas atingido.'); break; }
        const copia = { ...copiaJson(cam), id: novaCamadaId(), x: arred1(Math.min(150, cam.x + 2)), y: arred1(Math.min(150, cam.y + 2)), travado: false };
        mudar(() => lista.splice(i + 1, 0, copia));
        selecionar(b.id, { camada: copia.id });
        break;
      }
      case 'excluir': mudar(() => lista.splice(i, 1)); selecionar(b.id); break;
      case 'copiar': areaCamada = copiaJson(cam); aviso('Camada copiada. Ctrl+V cola no bloco selecionado.'); break;
      case 'icone': if (cam.tipo === 'icone') trocarIcone(cam); break;
      case 'configurar': selecionar(b.id, { camada: cam.id, avisarPalco: false }); painelDir.querySelector('.ed-painel-corpo')?.focus(); break;
      default:
    }
  }
  // ícones: a galeria abre (busca em português) e o escolhido entra no bloco, ou onde foi solto (pos)
  async function adicionarIcone(blocoId, pos = {}) {
    let ic = null;
    try { ic = await escolherIconeSite(); } catch (e) { aviso(e.message); return; }
    if (ic) adicionarCamada(blocoId, camadaIconePagina(ic.nome, ic.svg), pos);
  }
  async function trocarIcone(cam) {
    let ic = null;
    try { ic = await escolherIconeSite(cam.icone); } catch (e) { aviso(e.message); return; }
    if (ic) mudar(() => { cam.icone = ic.nome; cam.svg = ic.svg; });
  }
  function colar(blocoId) {
    if (!areaCamada) return;
    const b = blocoPorId(blocoId || estado.selecionado);
    const mesmo = b && b.camadas?.some((x) => x.id === areaCamada.id);
    adicionarCamada(b?.id || null, { ...areaCamada, x: arred1(areaCamada.x + (mesmo ? 3 : 0)), y: arred1(areaCamada.y + (mesmo ? 3 : 0)) });
  }
  // levar a camada para outro bloco (arrastada para fora do bloco dela, ou pela árvore de camadas)
  function camadaParaBloco(deId, camadaId, paraId, mud = {}, { antesDe = null, nivel = null } = {}) {
    const [de, cam] = camadaDe(deId, camadaId);
    const para = blocoPorId(paraId);
    if (!cam || !para) return;
    if (de !== para && (para.camadas?.length || 0) >= MAX_CAMADAS_BLOCO) { aviso(`Cada bloco pode ter até ${MAX_CAMADAS_BLOCO} camadas.`); return; }
    mudar(() => {
      de.camadas.splice(de.camadas.indexOf(cam), 1);
      Object.assign(cam, mud);
      if (nivel) cam.nivel = nivel;
      para.camadas = para.camadas || [];
      const k = antesDe != null ? para.camadas.findIndex((x) => x.id === antesDe) : -1;
      if (k >= 0) para.camadas.splice(k, 0, cam); else para.camadas.push(cam);
    });
    estado.abertos.add(paraId);
    selecionar(paraId, { camada: cam.id });
  }

  // ---------- juntar blocos (soltar um bloco dentro de outro) e converter em seção livre ----------
  // r: { camadas (em px de desenho), altura } de camadasDoBloco; m: ponto onde soltou (x/y em % do palco do destino,
  // largura/altura do palco em px). O destino cresce (altura mínima) se precisar; as camadas dele ficam no lugar.
  function colocarDentro(destinoId, r, m) {
    const T = blocoPorId(destinoId);
    if (!T || !r) return false;
    if ((T.camadas?.length || 0) + r.camadas.length > MAX_CAMADAS_BLOCO || totalCamadas() + r.camadas.length > MAX_CAMADAS_PAGINA) {
      aviso(`Não cabe: cada bloco pode ter até ${MAX_CAMADAS_BLOCO} camadas.`); return false;
    }
    const k = (m.largura || 1200) / 1200;
    const altD = (m.altura || 500) / k; // altura atual do destino, em px de desenho
    const x0 = Math.min(...r.camadas.map((x) => x._px)), x1 = Math.max(...r.camadas.map((x) => x._px + x._pw));
    const y0 = Math.min(...r.camadas.map((x) => x._py));
    let dx = (m.x ?? 50) * 12 - (x1 - x0) / 2 - x0;
    dx = Math.max(20 - x0, Math.min(1180 - x1, dx));
    const dy = Math.max(10, (m.y ?? 10) / 100 * altD - 20) - y0;
    const fundo = Math.max(...r.camadas.map((x) => x._py + x._h)) + dy + 40;
    let H = altD, alt = null;
    if (fundo > altD) { alt = degrauAlturaPagina(fundo); H = Math.max(altD, ALTURAS_PAGINA[alt] * 12); }
    const novas = r.camadas.map((x) => camadaDoDesenho(x, dx, dy, H));
    mudar(() => {
      if (alt && (ALTURAS_PAGINA[T.estilo?.altura] || 0) < ALTURAS_PAGINA[alt]) {
        for (const x of T.camadas || []) x.y = arred1(x.y * altD / H);
        valorEstilo(T, 'altura', alt);
      }
      T.camadas = [...(T.camadas || []), ...novas];
      if (m.removerId) pagina.blocos.splice(indiceDe(m.removerId), 1);
    });
    estado.abertos.add(T.id);
    selecionar(T.id, { camada: novas[0]?.id });
    aviso('Pronto: agora é só arrastar as partes dentro do bloco.');
    return true;
  }
  function converterEmLivre(b) {
    const r = camadasDoBloco(b);
    if (!r) return;
    if ((b.camadas?.length || 0) + r.camadas.length > MAX_CAMADAS_BLOCO) { aviso(`Este bloco tem itens demais para virar camadas (até ${MAX_CAMADAS_BLOCO}).`); return; }
    if (!confirm(`Converter "${BLOCOS_PAGINA[b.tipo].nome}" em seção livre? Cada texto, foto e botão vira uma camada solta, que você arrasta para onde quiser. Dá para desfazer.`)) return;
    const alt = degrauAlturaPagina(r.altura + 50);
    const H = ALTURAS_PAGINA[alt] * 12;
    const novas = r.camadas.map((x) => camadaDoDesenho(x, 0, 0, H));
    mudar(() => {
      const livre = { id: b.id, tipo: 'livre', variante: 'livre', oculto: b.oculto, estilo: { altura: alt }, camadas: [...(b.camadas || []), ...novas] };
      for (const k of ['fundo', 'tinta']) if (b.estilo?.[k]) livre.estilo[k] = b.estilo[k];
      if (b.fundo) livre.fundo = b.fundo;
      pagina.blocos[indiceDe(b.id)] = livre;
    });
    selecionar(b.id);
    aviso('Convertido: clique em cada parte para mover, girar e mudar o tamanho.');
  }

  // ---------- fotos (palco ou painel escolhe; aqui envia) ----------
  async function receberArquivos(m) {
    const { id, campo, camada, indice } = m;
    const arquivos = [...(m.arquivos || [])];
    const b = id ? blocoPorId(id) : null;
    const cam = b && camada ? camadaDe(id, camada)[1] : null;
    let max = 1;
    if (campo === 'imagens') max = 12 - ((cam ? cam.imagens : b?.imagens)?.length || 0);
    if (campo === 'soltas') max = 12;
    const lista = arquivos.slice(0, Math.max(0, max));
    if (!lista.length) { aviso('A galeria já tem 12 fotos.'); return; }
    aviso(lista.length > 1 ? `Enviando ${lista.length} fotos…` : 'Enviando a foto…');
    const enviadas = [];
    for (const f of lista) {
      try { enviadas.push(await enviarImagemPagina(f)); } catch (e) { aviso(e.message); break; }
    }
    if (!enviadas.length) return;
    const ids = enviadas.map((x) => x.id);
    if (campo === 'soltas') { // fotos soltas na página: uma foto ou uma galeria, onde soltou
      const base = ids.length > 1 ? { ...ELEMENTOS_PAGINA.find((x) => x.id === 'galeria').camada(), imagens: ids }
        : { tipo: 'imagem', nome: 'Foto', imagem: ids[0], raio: 8, l: 28, a: arred1(28 * (enviadas[0].altura / enviadas[0].largura || 1)) };
      adicionarCamada(b?.id || null, base, m);
      return;
    }
    if (!b) return;
    mudar(() => {
      if (cam && campo === 'imagens') cam.imagens = [...(cam.imagens || []), ...ids].slice(0, 12);
      else if (cam) cam.imagem = ids[0];
      else if (campo === 'fundo') {
        b.fundo = { cor1: 'marca', cor2: 'acento', angulo: 135, escurecer: 35, foco: 'centro', ...(b.fundo || {}), tipo: 'imagem', imagem: ids[0] };
        if (!b.estilo?.tinta) valorEstilo(b, 'tinta', 'clara'); // texto claro sobre a foto
      } else if (campo === 'item-imagem') { if (b.itens?.[indice]) b.itens[indice].imagem = ids[0]; }
      else if (campo === 'imagens') b.imagens = [...(b.imagens || []), ...ids];
      else b.imagem = ids[0];
    });
    aviso(ids.length > 1 ? 'Fotos adicionadas.' : 'Foto adicionada.');
  }
  const escolherArquivos = (msg, varias = false) => {
    const f = h('input', { type: 'file', accept: 'image/*', ...(varias ? { multiple: true } : {}) });
    f.addEventListener('change', () => receberArquivos({ ...msg, arquivos: f.files }));
    f.click();
  };

  // modelo de página inteira: troca o visual e os blocos (a foto e as fotos da galeria que já estavam são mantidas)
  function aplicarModelo(m) {
    if (!confirm(`Usar o modelo "${m.nome}"? Os blocos e textos atuais são substituídos pelos do modelo (sua foto e a galeria ficam). Dá para desfazer.`)) return;
    const foto = pagina.blocos.find((b) => b.imagem)?.imagem || null;
    const galeria = pagina.blocos.find((b) => b.tipo === 'galeria' && b.imagens?.length)?.imagens || [];
    mudar(() => {
      pagina.tema = m.tema;
      for (const k of ['cores', 'paleta', 'fontes', 'realce']) delete pagina[k]; // o modelo traz o visual inteiro dele
      pagina.blocos = m.blocos.map((b) => {
        const novo = copiaDeBloco(b);
        if (foto && 'imagem' in novo && b.tipo !== 'formacao') novo.imagem = foto;
        if (novo.tipo === 'galeria' && galeria.length) novo.imagens = [...galeria];
        return novo;
      });
    });
    selecionar(null);
    aviso(`Modelo "${m.nome}" aplicado. Clique nos textos da página para trocar pelos seus.`);
  }

  // ---------- seções prontas (src/site-secoes.js): prévia na página, ‹ › para a próxima, e Usar ----------
  let secoesProntas = null; // { prateleiras, secoes } de /api/site/secoes (na primeira vez que a aba abre)
  const ondeEntra = () => (estado.inserirDepois !== undefined ? estado.inserirDepois : estado.selecionado || pagina.blocos.at(-1)?.id || null);
  function verPrevia(prateleira, i) {
    const lista = secoesProntas.secoes.filter((s) => s.prateleira === prateleira);
    if (!lista.length) return;
    estado.previa = { prateleira, lista, i: (i + lista.length) % lista.length, depoisDe: estado.previa?.depoisDe ?? ondeEntra() };
    mandarPrevia(ID_PREVIA);
    desenharEsquerda();
  }
  const fecharPrevia = () => { estado.previa = null; mandarPrevia(); desenharEsquerda(); };
  function usarSecao(s, depoisDe = ondeEntra()) {
    if (pagina.blocos.length >= MAX_BLOCOS_PAGINA) { aviso(`A página pode ter até ${MAX_BLOCOS_PAGINA} blocos.`); return; }
    if (totalCamadas() + (s.bloco.camadas?.length || 0) > MAX_CAMADAS_PAGINA) { aviso(`A página pode ter até ${MAX_CAMADAS_PAGINA} camadas.`); return; }
    const b = copiaDeBloco(s.bloco);
    estado.previa = null;
    mudar(() => {
      const k = depoisDe ? indiceDe(depoisDe) + 1 : pagina.blocos.length;
      pagina.blocos.splice(k > 0 ? k : pagina.blocos.length, 0, b);
    }, { rolarPara: b.id });
    estado.inserirDepois = undefined;
    selecionar(b.id);
    aviso(`Seção "${s.nome}" adicionada. Clique nos textos para trocar pelos seus.`);
  }
  function painelSecoesProntas(corpo) {
    corpo.append(h('p.ed-dica', { texto: 'Seções já montadas, nas cores e letras da sua página, com formas, ícones e movimento. Veja a prévia na página antes de usar; ‹ › passa para a próxima.' }));
    if (!secoesProntas) {
      corpo.append(h('p.sub', { texto: 'Carregando as seções…' }));
      api('GET', '/api/site/secoes').then((r) => { secoesProntas = r; if (estado.abaEsq === 'prontas') desenharEsquerda(); }).catch((e) => aviso(e.message));
      return;
    }
    const prat = estado.prateleira && secoesProntas.prateleiras.some((p) => p.id === estado.prateleira) ? estado.prateleira : secoesProntas.prateleiras[0]?.id;
    corpo.append(h('div.ed-prateleiras', { role: 'tablist', 'aria-label': 'Prateleiras' }, secoesProntas.prateleiras.map((p) => h('button.ed-prateleira', {
      type: 'button', role: 'tab', 'aria-selected': String(p.id === prat), texto: p.nome,
      onclick: () => { estado.prateleira = p.id; if (estado.previa) verPrevia(p.id, 0); else desenharEsquerda(); },
    }))));
    const pv = estado.previa;
    if (pv) {
      const s = pv.lista[pv.i];
      corpo.append(h('div.ed-previa-barra', { role: 'region', 'aria-label': 'Prévia da seção' },
        h('div', {}, h('b', { texto: `Prévia: ${s.nome}` }), h('small', { texto: `${pv.i + 1} de ${pv.lista.length} · ainda não entrou na página` })),
        h('div.acoes', {},
          h('button.btn.btn-mini', { type: 'button', title: 'Anterior', 'aria-label': 'Seção anterior', texto: '‹', onclick: () => verPrevia(pv.prateleira, pv.i - 1) }),
          h('button.btn.btn-mini', { type: 'button', title: 'Próxima', 'aria-label': 'Próxima seção', texto: '›', onclick: () => verPrevia(pv.prateleira, pv.i + 1) }),
          h('button.btn.btn-mini.primario', { type: 'button', texto: 'Usar esta', onclick: () => usarSecao(s, pv.depoisDe) }),
          h('button.btn.btn-mini', { type: 'button', texto: 'Cancelar', onclick: fecharPrevia }))));
    }
    const lista = secoesProntas.secoes.filter((s) => s.prateleira === prat);
    corpo.append(h('div.ed-secoes-prontas', {}, lista.map((s, i) => h(`div.ed-secao-pronta${pv && pv.prateleira === prat && pv.i === i ? '.atual' : ''}`, {},
      h('div', {}, h('b', { texto: s.nome }), h('small', { texto: s.descricao })),
      h('div.acoes', {},
        h('button.btn.btn-mini', { type: 'button', onclick: () => verPrevia(prat, i) }, icone('olho', 14), 'Prévia'),
        h('button.btn.btn-mini', { type: 'button', texto: 'Usar', disabled: pagina.blocos.length >= MAX_BLOCOS_PAGINA, onclick: () => usarSecao(s) }))))));
    const onde = ondeEntra();
    corpo.append(h('p.ed-dica', { texto: onde ? `Entra depois de "${BLOCOS_PAGINA[blocoPorId(onde)?.tipo]?.nome || 'seção'}". Para pôr em outro lugar, selecione antes a seção de cima.` : 'Entra no fim da página.' }));
  }

  // ---------- revisão de acabamento (regras do "Tirar slop", em pagina-recursos.js) ----------
  const NIVEIS_REVISAO = { alto: 'Importante', medio: 'Vale ajustar', baixo: 'Detalhe' };
  function corrigirRevisao(id, so = null) {
    let n = 0;
    mudar(() => { n = corrigirRevisaoSite(pagina, ctxRevisao(), id, so); });
    aviso(n ? `Corrigido${n > 1 ? ` (${n})` : ''}. Dá para desfazer.` : 'Nada para corrigir aqui.');
  }
  function painelRevisao(corpo) {
    const achados = revisarPaginaSite(pagina, ctxRevisao());
    corpo.append(h('p.ed-dica', { texto: 'Pontos que costumam deixar a página com cara de feita às pressas ou que atrapalham o paciente. Clique num item para ir até ele; quando dá, o editor corrige sozinho (e dá para desfazer).' }));
    if (!achados.length) { corpo.append(h('p.ed-tudo-pronto', { texto: '✓ Nada para revisar por aqui.' })); return; }
    const corrigiveis = achados.filter((a) => a.rotulo);
    if (corrigiveis.length > 1) {
      corpo.append(h('div.acoes', {}, h('button.btn.btn-mini.primario', { type: 'button', texto: `Corrigir o que dá (${corrigiveis.length})`, onclick: () => {
        let n = 0;
        mudar(() => { for (const a of corrigiveis) n += corrigirRevisaoSite(pagina, ctxRevisao(), a.id); });
        aviso(n ? `${n} ${n === 1 ? 'ajuste feito' : 'ajustes feitos'}. Dá para desfazer.` : 'Nada para corrigir.');
      } })));
    }
    corpo.append(h('div.ed-achados', {}, achados.map((a) => h(`section.ed-achado.ed-achado-${a.nivel}`, {},
      h('div.ed-achado-cab', {}, h('span.ed-achado-nivel', { texto: NIVEIS_REVISAO[a.nivel] }), h('b', { texto: a.titulo })),
      h('p.ed-dica', { texto: a.porque }),
      h('ul', {}, a.itens.slice(0, 6).map((x) => h('li', {}, x.bloco
        ? h('button', { type: 'button', texto: x.amostra, title: 'Ir até', onclick: () => selecionar(x.bloco, { camada: x.camada, rolar: true }) })
        : h('span', { texto: x.amostra })))),
      a.itens.length > 6 ? h('p.ed-dica', { texto: `e mais ${a.itens.length - 6}.` }) : null,
      a.rotulo ? h('button.btn.btn-mini', { type: 'button', texto: a.rotulo, onclick: () => corrigirRevisao(a.id) }) : null))));
  }

  // soltou algo do painel na página: elemento/forma (camada) ou bloco (entre blocos, ou dentro de um bloco)
  function soltarNaPagina(m) {
    const it = m.item || {};
    if (it.tipo === 'bloco') {
      if (!BLOCOS_PAGINA[it.bloco]) return;
      if (m.dentro && m.id && TIPOS_QUE_ENTRAM.includes(it.bloco)) { colocarDentro(m.id, camadasDoBloco(blocoNovo(it.bloco)), m); return; }
      inserirBloco(it.bloco, null, m.antesDe ? indiceDe(m.antesDe) : pagina.blocos.length);
      return;
    }
    if (it.tipo === 'elemento' && it.id === 'icone') { adicionarIcone(m.id || null, m); return; }
    const base = it.tipo === 'forma' ? (FORMAS_PAGINA.some(([f]) => f === it.forma) ? novaFormaPagina(it.forma) : null) : ELEMENTOS_PAGINA.find((e) => e.id === it.id)?.camada?.();
    if (base) adicionarCamada(m.id || null, base, m);
  }

  // ---------- conversa com o palco ----------
  const ouvir = (e) => {
    if (!document.body.contains(palco)) { removeEventListener('message', ouvir); return; }
    if (e.origin !== location.origin || e.source !== palco.contentWindow) return;
    const m = e.data || {};
    switch (m.tipo) {
      case 'ervo-previa-pronta': configPalco(); mandarPrevia(); paraPalco({ tipo: 'ervo-selecionar', id: estado.selecionado, camada: estado.camada }); break;
      case 'ervo-selecionar': selecionar(m.id, { camada: m.camada, avisarPalco: false }); break;
      case 'ervo-texto': {
        const b = blocoPorId(m.id);
        if (!b) break;
        const alvo = m.item != null ? b.itens?.[m.item] : b;
        if (!alvo || typeof m.valor !== 'string') break;
        mudar(() => { alvo[m.campo] = m.valor; }, { chave: `texto:${m.id}:${m.campo}:${m.item}`, palco: false, paineis: false });
        break;
      }
      case 'ervo-texto-fim': mandarPrevia(); desenharPaineis(); break;
      case 'ervo-estilo': { const b = blocoPorId(m.id); if (b) mudar(() => valorEstilo(b, m.chave, m.valor)); break; }
      case 'ervo-mover': {
        const i = indiceDe(m.id);
        if (i < 0) break;
        let j = m.antesDe ? indiceDe(m.antesDe) : pagina.blocos.length;
        if (j > i) j -= 1;
        mover(m.id, j);
        break;
      }
      case 'ervo-acao': acaoBloco(m.id, m.acao); break;
      case 'ervo-item': {
        const b = blocoPorId(m.id);
        const def = b && BLOCOS_PAGINA[b.tipo].lista;
        if (!def) break;
        const it = b.itens[m.indice];
        if (m.acao === 'adicionar') {
          if (b.itens.length >= def.max) { aviso(`Até ${def.max} itens neste bloco.`); break; }
          mudar(() => b.itens.push(def.novoItem(b.itens.length)));
        } else if (m.acao === 'remover') mudar(() => b.itens.splice(m.indice, 1));
        else if (m.acao === 'mover' && m.para >= 0 && m.para < b.itens.length) mudar(() => { const [x] = b.itens.splice(m.indice, 1); b.itens.splice(m.para, 0, x); });
        else if (m.acao === 'icone' && it && ICONES_ITEM_PAGINA.includes(m.valor)) mudar(() => { it.icone = m.valor; });
        else if (m.acao === 'destaque' && it) mudar(() => { it.destaque = !it.destaque; });
        else if (m.acao === 'modalidade' && it) mudar(() => { it.modalidade = it.modalidade === 'online' ? 'presencial' : 'online'; });
        else if (m.acao === 'tirar-foto' && it) mudar(() => { it.imagem = null; });
        break;
      }
      case 'ervo-galeria': {
        const b = blocoPorId(m.id);
        if (!b?.imagens) break;
        if (m.acao === 'remover') mudar(() => b.imagens.splice(m.indice, 1));
        else if (m.acao === 'mover' && m.para >= 0 && m.para < b.imagens.length) mudar(() => { const [x] = b.imagens.splice(m.indice, 1); b.imagens.splice(m.para, 0, x); });
        break;
      }
      case 'ervo-arquivos': receberArquivos(m); break;
      case 'ervo-inserir': estado.inserirDepois = m.depoisDe ?? null; estado.abaEsq = 'adicionar'; desenharPaineis(); painelEsq.querySelector('.ed-tipo-bloco')?.focus(); break;
      case 'ervo-camada': {
        const [, cam] = camadaDe(m.id, m.camada);
        if (!cam) break;
        const mud = limparMudancas(m.mudancas);
        mudar(() => Object.assign(cam, mud), { chave: m.chave ? `camada:${m.camada}:${m.chave}` : m.local ? `camada:${m.camada}:barra` : null, palco: !m.local, paineis: !m.local });
        break;
      }
      case 'ervo-camada-texto': {
        const [, cam] = camadaDe(m.id, m.camada);
        if (!cam || typeof m.valor !== 'string') break;
        mudar(() => { cam.texto = m.valor.slice(0, cam.tipo === 'botao' ? 40 : 2000); }, { chave: `ctexto:${m.camada}`, palco: false, paineis: false });
        break;
      }
      case 'ervo-camada-acao': acaoCamada(m.id, m.camada, m.acao); break;
      case 'ervo-camada-bloco': camadaParaBloco(m.id, m.camada, m.para, limparMudancas(m.mudancas)); break;
      case 'ervo-soltar': soltarNaPagina(m); break;
      case 'ervo-fundir': {
        const b = blocoPorId(m.id);
        if (b && b.id !== m.dentroDe && TIPOS_QUE_ENTRAM.includes(b.tipo)) colocarDentro(m.dentroDe, camadasDoBloco(b), { ...m, removerId: b.id });
        break;
      }
      case 'ervo-colar': colar(m.id); break;
      case 'ervo-desfazer': desfazer(); break;
      case 'ervo-refazer': refazer(); break;
      case 'ervo-salvar': salvar(estado.publicado); break;
      default:
    }
  };
  addEventListener('message', ouvir);

  // ---------- barra de cima ----------
  const topo = h('header.ed-topo');
  const sair = h('button.btn.ed-sair', { type: 'button', title: 'Sair do editor' }, icone('chevronEsq', 16), 'Sair');
  const dispositivos = h('div.ed-dispositivos', { role: 'radiogroup', 'aria-label': 'Tamanho da tela' });
  const botaoDesfazer = h('button.btn.btn-mini', { type: 'button', title: 'Desfazer (Ctrl+Z)', texto: '↶ Desfazer', onclick: desfazer });
  const botaoRefazer = h('button.btn.btn-mini', { type: 'button', title: 'Refazer (Ctrl+Shift+Z)', texto: '↷ Refazer', onclick: refazer });
  const situacao = h('span.ed-situacao');
  // "Salvar" só existe enquanto a página não está no ar: o rascunho é a própria página (salvar sem publicar uma página
  // que já está no ar a tiraria do ar). Publicada, o botão é só "Publicar alterações".
  const botaoRascunho = h('button.btn', { type: 'button', texto: 'Salvar', title: 'Guarda o que você fez; a página continua fora do ar até publicar', onclick: () => salvar(false) });
  // liga/desliga o modo avançado (camadas, formas, giro, medidas exatas); a escolha fica guardada neste navegador
  const botaoModo = h('button.btn.btn-mini.ed-modo', { type: 'button', role: 'switch', onclick: () => {
    estado.avancado = !estado.avancado; gravarPref('editor-pagina-avancado', estado.avancado ? '1' : '0');
    if (!estado.avancado && estado.abaEsq === 'camadas') estado.abaEsq = 'adicionar';
    configPalco(); mandarPrevia(); desenharPaineis();
  } });
  const botaoPublicar = h('button.btn.primario', { type: 'button', onclick: () => salvar(true) });
  const botaoTirar = h('button.btn.btn-mini', { type: 'button', texto: 'Tirar do ar', onclick: () => { if (confirm('Tirar a página do ar? O endereço volta a mostrar a página padrão do Ervo.')) salvar(false); } });
  // rótulo de um botão que o componentes.js anima ("Salvando…" → "Salvo ✓" → volta ao data-rotulo): troca os dois,
  // sem atropelar a animação em andamento
  const rotular = (b, texto) => {
    b.dataset.rotulo = texto;
    if (b.getAttribute('aria-busy') !== 'true' && !b.classList.contains('salvo')) b.textContent = texto;
  };
  function desenharTopo() {
    situacao.textContent = estado.sujo ? 'Alterações não salvas' : estado.publicado ? (estado.noAr === false ? 'Publicada (fora do ar: assinatura)' : 'No ar') : 'Rascunho';
    situacao.className = `ed-situacao ${estado.sujo ? 'sujo' : estado.publicado ? 'no-ar' : 'rascunho'}`;
    rotular(botaoPublicar, estado.publicado ? 'Publicar alterações' : 'Publicar');
    botaoRascunho.hidden = !!estado.publicado;
    botaoTirar.hidden = !estado.publicado || !estado.avancado; // no simples, "Tirar do ar" fica na tela da Página do consultório
    botaoModo.textContent = estado.avancado ? 'Modo avançado: ligado' : 'Modo avançado';
    botaoModo.setAttribute('aria-checked', String(estado.avancado));
    botaoModo.title = estado.avancado ? 'Voltar ao modo simples' : 'Mostra camadas, formas, giro e medidas exatas';
    botaoDesfazer.disabled = !historico.length;
    botaoRefazer.disabled = !futuro.length;
  }
  dispositivos.append(...[['computador', 'Computador', 'consultorio'], ['tablet', 'Tablet', 'cadastro'], ['celular', 'Celular', 'telefone']].map(([id, rotulo, ic]) => h('button.ed-dispositivo', {
    type: 'button', role: 'radio', 'aria-checked': String(id === estado.dispositivo), title: rotulo, 'aria-label': rotulo,
    onclick: (e) => {
      estado.dispositivo = id; moldura.dataset.dispositivo = id;
      for (const b of dispositivos.children) b.setAttribute('aria-checked', String(b === e.currentTarget));
      if (id === 'celular') aviso('No celular, textos, fotos e botões soltos ficam um embaixo do outro. Para mover as camadas, use a visão de computador.');
    },
  }, icone(ic, 18), h('span', { texto: rotulo }))));
  topo.append(sair, h('div.ed-titulo', {}, h('b', { texto: 'Página do consultório' }), situacao), dispositivos,
    h('div.ed-acoes-topo', {}, botaoModo, botaoDesfazer, botaoRefazer,
      h('a.btn.btn-mini', { href: '/pagina.html?previa=1', target: '_blank', rel: 'noopener', title: 'Abre em outra aba o que já foi salvo, como o paciente vê' }, icone('olho', 15), 'Ver como o paciente'),
      botaoTirar, botaoRascunho, botaoPublicar));

  // ---------- painéis ----------
  const painelEsq = h('aside.ed-esq', { 'aria-label': 'Adicionar, camadas e modelos' });
  const painelDir = h('aside.ed-dir', { 'aria-label': 'Propriedades' });
  const abas = (atual, opcoes, aoTrocar) => h('div.ed-abas', { role: 'tablist' }, opcoes.map(([id, rotulo]) => h('button.ed-aba', {
    type: 'button', role: 'tab', 'aria-selected': String(atual === id), texto: rotulo, onclick: () => aoTrocar(id),
  })));
  let modelos = null; // /api/site/modelos (carrega na primeira vez que a aba abre)
  const DND = { elemento: 'application/x-ervo-elemento', bloco: 'application/x-ervo-bloco', dentro: 'application/x-ervo-dentro' };
  // peça arrastável do painel: arrastar leva para a página (o palco decide onde entra); clicar adiciona
  const arrastavel = (el, tipoDnd, item, extras = []) => {
    el.draggable = true;
    el.addEventListener('dragstart', (e) => {
      e.dataTransfer.effectAllowed = 'copy';
      e.dataTransfer.setData(tipoDnd, JSON.stringify(item));
      for (const x of extras) e.dataTransfer.setData(x, '1');
      moldura.classList.add('ed-recebendo');
    });
    el.addEventListener('dragend', () => moldura.classList.remove('ed-recebendo'));
    return el;
  };
  // onde entra o que é clicado no painel (elementos: no bloco selecionado; sem bloco, numa seção livre nova)
  const blocoDoClique = () => estado.selecionado;

  // guia curto do modo simples (some quando a pessoa fecha)
  const guia = () => (estado.avancado || estado.guiaFechado ? null : h('section.ed-guia', { 'aria-label': 'Como montar a página' },
    h('div.ed-guia-cab', {}, h('b', { texto: 'Como montar a sua página' }),
      h('button.ed-guia-fechar', { type: 'button', 'aria-label': 'Fechar o guia', title: 'Fechar o guia', texto: '×', onclick: () => { estado.guiaFechado = true; gravarPref('editor-pagina-guia', '1'); desenharEsquerda(); } })),
    h('ol', {},
      h('li', {}, h('b', { texto: 'A página já vem montada' }), ' com os seus dados. Quer outro visual? Veja a aba Modelos.'),
      h('li', {}, h('b', { texto: 'Clique no que quiser trocar' }), ': textos se editam no lugar; clique numa foto para escolher a sua.'),
      h('li', {}, h('b', { texto: 'Publique' }), ' no botão verde lá em cima quando estiver do seu jeito.')),
    h('p.ed-dica', { texto: 'Textos [entre colchetes] são exemplos para você trocar.' })));

  function desenharEsquerda() {
    const corpo = h('div.ed-painel-corpo', { tabindex: '-1' });
    if (estado.abaEsq === 'adicionar' && !estado.avancado) {
      // modo simples: só seções prontas, com descrição; clicar põe depois da seção selecionada
      const onde = estado.selecionado ? `Entra logo depois da seção selecionada (${BLOCOS_PAGINA[blocoPorId(estado.selecionado)?.tipo]?.nome}).` : 'Entra no fim da página. Para pôr em outro lugar, selecione antes a seção de cima ou arraste para a página.';
      corpo.append(guia() || '',
        h('p.ed-dica', { texto: `Clique numa seção para adicionar. ${onde}` }),
        h('div.ed-tipos.ed-tipos-simples', {}, Object.entries(BLOCOS_PAGINA).filter(([id]) => id !== 'livre').map(([id, t]) => arrastavel(h('button.ed-tipo-bloco', {
          type: 'button', disabled: pagina.blocos.length >= MAX_BLOCOS_PAGINA,
          onclick: () => inserirBloco(id, estado.inserirDepois !== undefined ? estado.inserirDepois : estado.selecionado || pagina.blocos.at(-1)?.id || null),
        }, icone(t.icone, 22), h('b', { texto: t.nome }), h('small', { texto: t.descricao })), DND.bloco, { tipo: 'bloco', bloco: id }, TIPOS_QUE_ENTRAM.includes(id) ? [DND.dentro] : []))));
    } else if (estado.abaEsq === 'adicionar') {
      const ondeEl = estado.selecionado ? `No clique, entra no bloco selecionado (${BLOCOS_PAGINA[blocoPorId(estado.selecionado)?.tipo]?.nome}).` : 'No clique, entra numa seção livre nova.';
      corpo.append(
        h('h3.ed-subtitulo', { texto: 'Elementos' }),
        h('p.ed-dica', { texto: `Arraste para dentro de qualquer bloco, no lugar que quiser. ${ondeEl}` }),
        h('div.ed-elementos', {}, ELEMENTOS_PAGINA.map((x) => arrastavel(h('button.ed-elemento', {
          type: 'button', title: `${x.nome}: arraste para a página ou clique`, onclick: () => (x.id === 'icone' ? adicionarIcone(blocoDoClique()) : adicionarCamada(blocoDoClique(), x.camada())),
        }, x.glifo ? h('span.ed-glifo', { texto: x.glifo }) : icone(x.icone, 20), h('span', { texto: x.nome })), DND.elemento, { tipo: 'elemento', id: x.id }))),
        h('h3.ed-subtitulo', { texto: 'Formas' }),
        h('div.ed-formas', {}, FORMAS_PAGINA.map(([f, nome]) => arrastavel(h('button.ed-forma', {
          type: 'button', title: `${nome}: arraste para a página ou clique`, 'aria-label': nome, onclick: () => adicionarCamada(blocoDoClique(), novaFormaPagina(f)),
        }, h(`span.ed-forma-mini.ed-fm-${f}`, { 'aria-hidden': 'true' })), DND.elemento, { tipo: 'forma', forma: f }))));
      const ondeBloco = estado.inserirDepois !== undefined
        ? (estado.inserirDepois ? `No clique, entra depois de "${BLOCOS_PAGINA[blocoPorId(estado.inserirDepois)?.tipo]?.nome || 'bloco'}".` : 'No clique, entra no fim da página.')
        : estado.selecionado ? `No clique, entra depois do bloco selecionado.` : 'No clique, entra no fim da página.';
      corpo.append(h('h3.ed-subtitulo', { texto: 'Blocos' }),
        h('p.ed-dica', { texto: `Seções inteiras. Arraste entre os blocos da página (Galeria, Texto, Chamada e Frase também entram DENTRO de um bloco, soltos no meio dele). ${ondeBloco}` }),
        h('div.ed-tipos', {}, Object.entries(BLOCOS_PAGINA).map(([id, t]) => arrastavel(h('button.ed-tipo-bloco', {
          type: 'button', disabled: pagina.blocos.length >= MAX_BLOCOS_PAGINA,
          onclick: () => inserirBloco(id, estado.inserirDepois !== undefined ? estado.inserirDepois : estado.selecionado || pagina.blocos.at(-1)?.id || null),
        }, icone(t.icone, 20), h('b', { texto: t.nome }), h('small', { texto: t.descricao })), DND.bloco, { tipo: 'bloco', bloco: id }, TIPOS_QUE_ENTRAM.includes(id) ? [DND.dentro] : []))));
    } else if (estado.abaEsq === 'camadas') {
      corpo.append(h('p.ed-dica', { texto: estado.avancado
        ? 'A página, de cima para baixo. Dentro de cada bloco, as camadas: as de cima ficam na frente. Arraste pela alça ⠿ para mudar a ordem ou levar para outro bloco.'
        : 'As seções da página, de cima para baixo. Arraste pela alça ⠿ para mudar a ordem; clique numa seção para ir até ela.' }), arvoreCamadas());
    } else if (estado.abaEsq === 'prontas') {
      painelSecoesProntas(corpo);
    } else if (estado.abaEsq === 'revisao') {
      painelRevisao(corpo);
    } else {
      corpo.append(estado.avancado ? '' : guia() || '', h('p.ed-dica', { texto: 'Páginas inteiras prontas para começar. Escolher um modelo troca a página toda; depois é só trocar os textos [entre colchetes] e as fotos.' }));
      if (!modelos) {
        corpo.append(h('p.sub', { texto: 'Carregando os modelos…' }));
        api('GET', '/api/site/modelos').then((m) => { modelos = m; if (estado.abaEsq === 'modelos') desenharEsquerda(); }).catch((e) => aviso(e.message));
      } else {
        corpo.append(h('div.ed-modelos', {}, modelos.map((m) => {
          const tema = TEMAS_PAGINA.find((t) => t.id === m.tema) || TEMAS_PAGINA.at(-1);
          return h(`div.ed-modelo${pagina.tema === m.tema ? '.atual' : ''}`, {},
            h('span.ed-modelo-mini', { 'aria-hidden': 'true', style: `--m1:${tema.cores[0]};--m2:${tema.cores[1]};--m3:${tema.cores[2]}` }, h('i'), h('i'), h('i'), h('i')),
            h('div', {}, h('b', { texto: m.nome }), h('small', { texto: m.descricao })),
            h('button.btn.btn-mini', { type: 'button', texto: 'Usar este modelo', onclick: () => aplicarModelo(m) }));
        })));
      }
    }
    const rolagem = painelEsq.querySelector('.ed-painel-corpo')?.scrollTop || 0;
    const nRevisao = revisarPaginaSite(pagina, ctxRevisao()).length;
    const revisar = ['revisao', nRevisao ? `Revisar (${nRevisao})` : 'Revisar'];
    const nomesAbas = estado.avancado ? [['adicionar', 'Adicionar'], ['prontas', 'Prontas'], ['camadas', 'Camadas'], ['modelos', 'Modelos'], revisar]
      : [['adicionar', 'Adicionar'], ['prontas', 'Prontas'], ['camadas', 'Seções'], ['modelos', 'Modelos'], revisar];
    painelEsq.replaceChildren(abas(estado.abaEsq, nomesAbas, (id) => {
      if (estado.previa && id !== 'prontas') { estado.previa = null; mandarPrevia(); } // saiu das prontas: a prévia some
      estado.abaEsq = id; desenharEsquerda();
    }), corpo);
    corpo.scrollTop = rolagem;
  }

  // ---------- árvore de camadas (como no Figma): blocos e, dentro, as camadas ----------
  function arvoreCamadas() {
    const lista = h('ol.ed-arvore');
    let arrasto = null; // { bloco } ou { bloco, camada }
    const limparAlvos = () => lista.querySelectorAll('.alvo-cima,.alvo-baixo,.alvo-dentro').forEach((x) => x.classList.remove('alvo-cima', 'alvo-baixo', 'alvo-dentro'));
    const metade = (el, e) => (e.clientY < el.getBoundingClientRect().top + el.offsetHeight / 2 ? 'cima' : 'baixo');
    pagina.blocos.forEach((b, i) => {
      const t = BLOCOS_PAGINA[b.tipo];
      const aberto = estado.avancado && estado.abertos.has(b.id); // no modo simples a lista é só das seções
      const cams = b.camadas || [];
      const item = h(`li.ed-arvore-bloco${b.id === estado.selecionado && !estado.camada ? '.selecionado' : ''}${b.oculto ? '.oculto' : ''}`);
      const linha = h('div.ed-arvore-linha');
      const alca = h('span.ed-alca-lista', { title: 'Arraste para mudar a ordem', 'aria-hidden': 'true', texto: '⠿' });
      alca.addEventListener('pointerdown', () => { linha.draggable = true; });
      linha.addEventListener('dragstart', (e) => { arrasto = { bloco: b.id }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', b.id); });
      linha.addEventListener('dragend', () => { linha.draggable = false; arrasto = null; limparAlvos(); });
      linha.addEventListener('dragover', (e) => {
        if (!arrasto) return;
        e.preventDefault(); limparAlvos();
        if (arrasto.camada) linha.classList.add('alvo-dentro'); // camada sobre um bloco: vai para ele
        else linha.classList.add(`alvo-${metade(linha, e)}`);
      });
      linha.addEventListener('drop', (e) => {
        e.preventDefault();
        if (!arrasto) return;
        if (arrasto.camada) { if (arrasto.bloco !== b.id) camadaParaBloco(arrasto.bloco, arrasto.camada, b.id, {}, { nivel: 'frente' }); return; }
        const de = indiceDe(arrasto.bloco);
        let j = i + (metade(linha, e) === 'baixo' ? 1 : 0);
        if (de < j) j -= 1;
        mover(arrasto.bloco, j);
      });
      const resumoTexto = (b.titulo || '').replace(/\*/g, '') || (b.itens ? `${b.itens.length} ${b.itens.length === 1 ? 'item' : 'itens'}` : '');
      const sub = estado.avancado && cams.length ? `${cams.length} ${cams.length === 1 ? 'camada' : 'camadas'}` : resumoTexto;
      linha.append(alca,
        // (append do DOM escreveria "null": no modo simples entra um texto vazio)
        estado.avancado ? h('button.ed-arvore-seta', { type: 'button', 'aria-expanded': String(aberto), title: aberto ? 'Fechar' : 'Abrir as camadas', 'aria-label': `${aberto ? 'Fechar' : 'Abrir'} ${t.nome}`,
          onclick: () => { if (aberto) estado.abertos.delete(b.id); else estado.abertos.add(b.id); desenharEsquerda(); } }, aberto ? '▾' : '▸') : '',
        h('button.ed-estrutura-abrir', { type: 'button', onclick: () => selecionar(b.id, { rolar: true }) }, icone(t.icone, 16), h('span', {}, h('b', { texto: t.nome }), h('small', { texto: sub }))),
        h('button.icone-btn', { type: 'button', title: b.oculto ? 'Mostrar' : 'Ocultar', 'aria-label': b.oculto ? `Mostrar ${t.nome}` : `Ocultar ${t.nome}`, 'aria-pressed': String(!!b.oculto), onclick: () => acaoBloco(b.id, 'ocultar') }, icone('olho', 15)),
        h('button.icone-btn', { type: 'button', title: 'Excluir', 'aria-label': `Excluir ${t.nome}`, onclick: () => acaoBloco(b.id, 'excluir') }, icone('lixeira', 15)));
      item.append(linha);
      if (aberto) {
        const filhos = h('ol.ed-arvore-camadas');
        const linhaCamada = (cam) => {
          const sel = estado.selecionado === b.id && estado.camada === cam.id;
          const li = h(`li.ed-arvore-camada${sel ? '.selecionado' : ''}${cam.oculto ? '.oculto' : ''}`);
          const al = h('span.ed-alca-lista', { title: 'Arraste para mudar a ordem', 'aria-hidden': 'true', texto: '⠿' });
          al.addEventListener('pointerdown', () => { li.draggable = true; });
          li.addEventListener('dragstart', (e) => { e.stopPropagation(); arrasto = { bloco: b.id, camada: cam.id }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', cam.id); });
          li.addEventListener('dragend', () => { li.draggable = false; arrasto = null; limparAlvos(); });
          li.addEventListener('dragover', (e) => { if (!arrasto?.camada || arrasto.camada === cam.id) return; e.preventDefault(); e.stopPropagation(); limparAlvos(); li.classList.add(`alvo-${metade(li, e)}`); });
          li.addEventListener('drop', (e) => {
            e.preventDefault(); e.stopPropagation();
            if (!arrasto?.camada || arrasto.camada === cam.id) return;
            // em cima na lista = na frente: soltar "acima" põe depois dela na ordem; "abaixo", antes
            const acima = metade(li, e) === 'cima';
            const lst = b.camadas.filter((x) => x.id !== arrasto.camada);
            const k = lst.findIndex((x) => x.id === cam.id) + (acima ? 1 : 0);
            camadaParaBloco(arrasto.bloco, arrasto.camada, b.id, {}, { antesDe: lst[k]?.id ?? null, nivel: cam.nivel === 'fundo' ? 'fundo' : 'frente' });
          });
          const glifo = GLIFOS_CAMADA_PAGINA[cam.tipo] || '•';
          const nome = h('button.ed-arvore-nome', { type: 'button', title: 'Clique para selecionar; duplo clique para renomear', onclick: () => selecionar(b.id, { camada: cam.id, rolar: true }) },
            h('span.ed-glifo-mini', { 'aria-hidden': 'true', texto: glifo }), h('span', { texto: nomeCamadaPagina(cam) }));
          nome.addEventListener('dblclick', () => {
            const campo = h('input.ed-renomear', { value: cam.nome || nomeCamadaPagina(cam), maxlength: 40, 'aria-label': 'Nome da camada' });
            const fim = (ok) => { if (ok) mudar(() => { cam.nome = campo.value.trim().slice(0, 40); }, { palco: false }); else desenharEsquerda(); };
            campo.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') fim(true); if (ev.key === 'Escape') fim(false); });
            campo.addEventListener('blur', () => fim(true));
            nome.replaceWith(campo); campo.select();
          });
          li.append(al, nome,
            h('button.icone-btn', { type: 'button', title: cam.oculto ? 'Mostrar' : 'Ocultar', 'aria-pressed': String(!!cam.oculto), onclick: () => acaoCamada(b.id, cam.id, 'ocultar') }, icone('olho', 14)),
            h(`button.icone-btn${cam.travado ? '.ligado' : ''}`, { type: 'button', title: cam.travado ? 'Destravar' : 'Travar no lugar', 'aria-pressed': String(!!cam.travado), onclick: () => acaoCamada(b.id, cam.id, 'travar') }, h('span', { 'aria-hidden': 'true', texto: cam.travado ? '🔒' : '🔓' })));
          return li;
        };
        for (const cam of cams.filter((x) => x.nivel !== 'fundo').reverse()) filhos.append(linhaCamada(cam));
        filhos.append(h('li.ed-arvore-conteudo', { texto: b.tipo === 'livre' ? 'fundo da seção' : `conteúdo do bloco` }));
        for (const cam of cams.filter((x) => x.nivel === 'fundo').reverse()) filhos.append(linhaCamada(cam));
        if (!cams.length) filhos.append(h('li.ed-arvore-vazia', { texto: 'Sem camadas. Arraste elementos da aba Adicionar para este bloco.' }));
        item.append(filhos);
      }
      lista.append(item);
    });
    if (!pagina.blocos.length) lista.append(h('li.sub', { texto: 'A página está vazia. Use a aba Modelos ou Adicionar.' }));
    return lista;
  }

  // ---------- campos do painel da direita (ligados direto ao rascunho; digitar não redesenha o painel) ----------
  const campoTexto = (obj, chave, rotulo, max, { area = false, linhas = 3, placeholder = '', chaveMudanca } = {}) => {
    const el = h(area ? 'textarea' : 'input', { maxlength: max, placeholder, ...(area ? { rows: linhas } : {}) });
    el.value = obj[chave] || '';
    el.addEventListener('input', () => mudar(() => { obj[chave] = el.value; }, { chave: chaveMudanca || `painel:${chave}`, paineis: false }));
    return h('label.ed-campo', {}, h('span', { texto: rotulo }), el);
  };
  const campoSim = (obj, chave, rotulo, { padraoSim = true } = {}) => {
    const el = h('input', { type: 'checkbox', checked: padraoSim ? obj[chave] !== false : obj[chave] === true });
    el.addEventListener('change', () => mudar(() => { obj[chave] = el.checked; }, { paineis: false }));
    return h('label.ed-check', {}, el, h('span', { texto: rotulo }));
  };
  const segmentado = (rotulo, opcoes, atual, aoEscolher) => h('div.ed-grupo', {}, h('span.ed-rotulo-grupo', { texto: rotulo }),
    h('div.ed-segmentado', { role: 'radiogroup', 'aria-label': rotulo }, opcoes.map(([v, t]) => h('button', {
      type: 'button', role: 'radio', 'aria-checked': String((atual ?? null) === v), texto: t, onclick: () => aoEscolher(v),
    }))));
  // faixa: deslizar e número juntos (arrastar a faixa vira um passo só do desfazer)
  const faixa = (rotulo, obj, chave, { min, max, passo = 1, padrao = 0, sufixo = '' }) => {
    const valor = obj[chave] ?? padrao;
    const r = h('input', { type: 'range', min, max, step: passo, value: valor, 'aria-label': rotulo });
    const n = h('input', { type: 'number', min, max, step: passo, value: valor, 'aria-label': `${rotulo} (número)` });
    const definir = (v, fonte) => {
      const x = Math.min(max, Math.max(min, Number(v)));
      if (!Number.isFinite(x)) return;
      if (fonte !== r) r.value = x;
      if (fonte !== n) n.value = x;
      mudar(() => { obj[chave] = x; }, { chave: `faixa:${obj.id || ''}:${chave}`, paineis: false });
    };
    r.addEventListener('input', () => definir(r.value, r));
    n.addEventListener('change', () => definir(n.value, n));
    return h('div.ed-faixa', {}, h('span.ed-rotulo-grupo', { texto: rotulo }), r, h('span.ed-faixa-num', {}, n, sufixo ? h('small', { texto: sufixo }) : null));
  };
  // cor: as do visual (acompanham o tema), algumas fixas e o seletor livre; "Auto" deixa o visual decidir
  const campoCor = (rotulo, atual, aoEscolher, { automatica = false } = {}) => {
    const amostra = (valor, titulo) => h('button.ed-amostra', { type: 'button', title: titulo, 'aria-label': titulo, 'aria-pressed': String(atual === valor), style: `background:${corAmostra(valor)}`, onclick: () => aoEscolher(valor) });
    const livre = h('input.ed-cor-livre', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(atual || '') ? atual : corAmostra(atual || 'marca'), title: 'Outra cor', 'aria-label': `${rotulo}: outra cor` });
    livre.addEventListener('input', () => aoEscolher(livre.value.toLowerCase(), true));
    livre.addEventListener('change', () => desenharDireita());
    return h('div.ed-grupo', {}, h('span.ed-rotulo-grupo', { texto: rotulo }), h('div.ed-amostras', {},
      automatica ? h('button.ed-amostra.ed-amostra-auto', { type: 'button', title: 'Automática (a do visual)', 'aria-label': 'Cor automática', 'aria-pressed': String(atual == null), texto: 'A', onclick: () => aoEscolher(null) }) : null,
      CORES_TEMA_PAGINA.map(([v, t]) => amostra(v, `${t} (do visual)`)),
      h('span.ed-amostras-sep', { 'aria-hidden': 'true' }),
      CORES_SOLTAS_PAGINA.map((v) => amostra(v, v)), livre));
  };
  // preenchimento: nenhum, cor ou degradê (cor 1, cor 2 e direção)
  const campoPreenchimento = (rotulo, obj, chave, { nenhum = true } = {}) => {
    const p = obj[chave] || { tipo: 'nenhum' };
    const definir = (mud, opcoes = {}) => mudar(() => { obj[chave] = { tipo: 'cor', cor1: 'marca', cor2: 'acento', angulo: 135, ...(obj[chave] || {}), ...mud }; }, opcoes);
    const partes = [segmentado(rotulo, [...(nenhum ? [['nenhum', 'Nenhum']] : []), ['cor', 'Cor'], ['gradiente', 'Degradê']], p.tipo || 'nenhum', (v) => definir({ tipo: v }))];
    if (p.tipo === 'cor' || p.tipo === 'gradiente') {
      partes.push(campoCor(p.tipo === 'gradiente' ? 'Cor 1' : 'Cor', p.cor1, (v, livre) => definir({ cor1: v }, livre ? { chave: `cor1:${obj.id}`, paineis: false } : {})));
    }
    if (p.tipo === 'gradiente') {
      partes.push(campoCor('Cor 2', p.cor2, (v, livre) => definir({ cor2: v }, livre ? { chave: `cor2:${obj.id}`, paineis: false } : {})),
        faixa('Direção do degradê', obj[chave], 'angulo', { min: 0, max: 360, passo: 5, padrao: 135, sufixo: '°' }));
    }
    return h('div.ed-grupo-col', {}, partes);
  };
  const campoFoto = (b) => h('div.ed-grupo', {}, h('span.ed-rotulo-grupo', { texto: 'Foto' }),
    b.imagem ? h('img.ed-miniatura', { src: `/api/site/imagens/${b.imagem}`, alt: 'Foto atual' }) : h('p.sub.mini', { texto: 'Sem foto. Clique no lugar da foto na página, ou no botão abaixo.' }),
    h('div.acoes', {},
      h('button.btn.btn-mini', { type: 'button', onclick: () => escolherArquivos({ id: b.id, campo: 'imagem' }) }, icone('camera', 15), b.imagem ? 'Trocar foto' : 'Escolher foto'),
      b.imagem ? h('button.btn.btn-mini', { type: 'button', texto: 'Tirar foto', onclick: () => mudar(() => { b.imagem = null; }) }) : null));

  // fundo do bloco: o "pronto" do visual (claro, suave, na cor, escuro) ou um personalizado (cor, degradê, foto de capa)
  function secaoFundo(b) {
    const f = b.fundo || { tipo: 'nenhum' };
    const definir = (mud, opcoes = {}) => mudar(() => {
      b.fundo = { tipo: 'cor', cor1: 'marca', cor2: 'acento', angulo: 135, escurecer: 35, foco: 'centro', imagem: null, ...(b.fundo || {}), ...mud };
      if (b.fundo.tipo === 'nenhum') delete b.fundo;
      if (['cor', 'gradiente', 'imagem'].includes(mud.tipo) && !b.estilo?.tinta) valorEstilo(b, 'tinta', 'clara'); // a cor principal e a foto pedem texto claro (dá para trocar)
    }, opcoes);
    const partes = [h('h3', { texto: estado.avancado ? 'Fundo e cor dos textos' : 'Fundo' }),
      segmentado(estado.avancado ? 'Fundo pronto (do visual)' : 'Cor do fundo', [[null, 'Automático'], ['claro', 'Claro'], ['suave', 'Suave'], ['marca', 'Na cor'], ['escuro', 'Escuro']], b.estilo?.fundo ?? null, (v) => mudar(() => valorEstilo(b, 'fundo', v)))];
    if (estado.avancado) {
      partes.push(segmentado('Personalizado (vale mais que o pronto)', [['nenhum', 'Nenhum'], ['cor', 'Cor'], ['gradiente', 'Degradê'], ['imagem', 'Foto de capa']], f.tipo, (v) => {
        definir({ tipo: v });
        if (v === 'imagem' && !f.imagem) escolherArquivos({ id: b.id, campo: 'fundo' });
      }));
    } else {
      // simples: só a foto de fundo (cor e degradê personalizados ficam no modo avançado)
      if (f.tipo === 'cor' || f.tipo === 'gradiente') {
        partes.push(h('p.ed-dica', {}, 'Esta seção tem uma cor personalizada (ajuste no modo avançado). ',
          h('button.btn.btn-mini', { type: 'button', texto: 'Voltar à cor do visual', onclick: () => definir({ tipo: 'nenhum' }) })));
      }
      if (f.tipo !== 'imagem') {
        partes.push(h('div.acoes', {}, h('button.btn.btn-mini', { type: 'button', onclick: () => { definir({ tipo: 'imagem' }); if (!f.imagem) escolherArquivos({ id: b.id, campo: 'fundo' }); } },
          icone('camera', 15), 'Usar uma foto de fundo')));
      }
    }
    if (estado.avancado && (f.tipo === 'cor' || f.tipo === 'gradiente')) partes.push(campoCor(f.tipo === 'gradiente' ? 'Cor 1' : 'Cor', f.cor1, (v, livre) => definir({ cor1: v }, livre ? { chave: `fundo1:${b.id}`, paineis: false } : {})));
    if (estado.avancado && f.tipo === 'gradiente') {
      partes.push(campoCor('Cor 2', f.cor2, (v, livre) => definir({ cor2: v }, livre ? { chave: `fundo2:${b.id}`, paineis: false } : {})),
        faixa('Direção do degradê', b.fundo, 'angulo', { min: 0, max: 360, passo: 5, padrao: 135, sufixo: '°' }));
    }
    if (f.tipo === 'imagem') {
      partes.push(h('div.ed-grupo', {}, f.imagem ? h('img.ed-miniatura', { src: `/api/site/imagens/${f.imagem}`, alt: 'Foto de capa' }) : h('p.sub.mini', { texto: 'Escolha a foto de capa.' }),
        h('div.acoes', {}, h('button.btn.btn-mini', { type: 'button', onclick: () => escolherArquivos({ id: b.id, campo: 'fundo' }) }, icone('camera', 15), f.imagem ? 'Trocar a foto' : 'Escolher a foto'))),
      faixa('Escurecer a foto (para o texto aparecer)', b.fundo, 'escurecer', { min: 0, max: 90, passo: 5, padrao: 35, sufixo: '%' }),
      segmentado('Parte da foto que aparece', [['topo', 'Topo'], ['centro', 'Meio'], ['base', 'Base']], f.foco || 'centro', (v) => definir({ foco: v })),
      estado.avancado ? null : h('div.acoes', {}, h('button.btn.btn-mini', { type: 'button', texto: 'Tirar a foto de fundo', onclick: () => definir({ tipo: 'nenhum' }) })));
    }
    partes.push(segmentado('Cor dos textos', [[null, 'Automática'], ['clara', 'Clara'], ['escura', 'Escura']], b.estilo?.tinta ?? null, (v) => mudar(() => valorEstilo(b, 'tinta', v))));
    return h('section.ed-secao', {}, partes);
  }

  // ---------- cores e letras da página inteira (paletas e pares de fonte de pagina-recursos.js) ----------
  // Sem paleta, valem as cores do visual (e a cor do consultório como principal). Com paleta, as seis cores dela.
  function secaoCores() {
    const atual = pagina.cores ? pagina.paleta || 'propria' : null;
    const mini = (cs) => h('span.ed-paleta-mini', { 'aria-hidden': 'true' }, [cs.fundo, cs.marca, cs.acento, cs.tinta].map((x) => h('i', { style: `background:${x}` })));
    const opcao = (id, nome, cs, aoEscolher) => h('button.ed-paleta', { type: 'button', role: 'radio', 'aria-checked': String(atual === id), title: nome, onclick: aoEscolher }, mini(cs), h('small', { texto: nome }));
    const doVisual = temaAtual().paleta;
    const partes = [h('h3', { texto: 'Cores' }),
      h('p.ed-dica', { texto: 'Uma paleta muda as cores da página toda, por cima do visual. A cor principal é ajustada para o texto branco dos botões ler bem.' }),
      h('div.ed-paletas', { role: 'radiogroup', 'aria-label': 'Paleta' },
        opcao(null, 'Do visual', { ...doVisual, marca: c.cor && /^#[0-9a-f]{6}$/i.test(c.cor) ? c.cor : doVisual.marca }, () => mudar(() => { delete pagina.cores; delete pagina.paleta; })),
        PALETAS_SITE.map((p) => { const cs = coresDaPaletaSite(p); return opcao(p.id, p.nome, cs, () => mudar(() => { pagina.cores = cs; pagina.paleta = p.id; })); }))];
    if (pagina.cores && estado.avancado) {
      // ajuste fino de cada cor (a paleta vira "própria")
      for (const [k, rotulo] of CORES_TEMA_PAGINA) {
        const el = h('input.ed-cor-livre', { type: 'color', value: pagina.cores[k], 'aria-label': rotulo });
        el.addEventListener('input', () => mudar(() => { pagina.cores = { ...pagina.cores, [k]: el.value.toLowerCase() }; pagina.paleta = 'propria'; }, { chave: `cores:${k}`, paineis: false }));
        el.addEventListener('change', () => desenharDireita());
        partes.push(h('label.ed-cor-linha', {}, el, h('span', { texto: rotulo })));
      }
    } else if (pagina.cores) partes.push(h('p.ed-dica', { texto: 'No modo avançado dá para ajustar cada uma das seis cores.' }));
    return h('section.ed-secao', {}, partes);
  }
  function secaoLetras() {
    const opcao = (id, nome, titulo, texto) => h('button.ed-fonte-par', { type: 'button', role: 'radio', 'aria-checked': String((pagina.fontes || null) === id),
      onclick: () => mudar(() => { if (id) pagina.fontes = id; else delete pagina.fontes; }) },
    h('b', { texto: 'Título', style: titulo ? `font-family:${titulo}` : '' }), h('small', { texto: `${nome} · texto do parágrafo`, style: texto ? `font-family:${texto}` : '' }));
    return h('section.ed-secao', {}, h('h3', { texto: 'Letras' }),
      h('p.ed-dica', { texto: 'Par de fontes dos títulos e dos textos. "Do visual" usa as letras do modelo escolhido.' }),
      h('div.ed-fontes', { role: 'radiogroup', 'aria-label': 'Letras' }, opcao(null, 'Do visual', '', ''), FONTES_SITE.map((f) => opcao(f.id, f.nome, f.titulo, f.texto))),
      segmentado('Palavra destacada no título (*entre asteriscos*)', REALCES_SITE, pagina.realce || 'cor', (v) => mudar(() => { if (v && v !== 'cor') pagina.realce = v; else delete pagina.realce; })));
  }

  // propriedades da camada selecionada
  function painelCamada(b, cam, corpo) {
    const tipoNome = cam.tipo === 'forma' ? 'Forma' : NOMES_CAMADA_PAGINA[cam.tipo];
    const mudarCam = (fn, opcoes = {}) => mudar(fn, opcoes);
    corpo.append(h('div.ed-bloco-cab', {}, h('span.ed-glifo', { 'aria-hidden': 'true', texto: GLIFOS_CAMADA_PAGINA[cam.tipo] }),
      h('div', {}, h('b', { texto: `${tipoNome} · em ${BLOCOS_PAGINA[b.tipo].nome}` }),
        h('small', { texto: estado.avancado ? 'Arraste na página para mover; os pontos mudam o tamanho; a bolinha de cima gira.' : 'Arraste na página para mover; os pontos dos cantos mudam o tamanho.' }))),
    estado.avancado ? campoTexto(cam, 'nome', 'Nome da camada (só aparece aqui)', 40, { placeholder: nomeCamadaPagina(cam), chaveMudanca: `nome:${cam.id}` }) : '');
    // conteúdo de cada tipo
    const conteudo = [];
    if (cam.tipo === 'texto') {
      conteudo.push(campoTexto(cam, 'texto', 'Texto (*palavra* entre asteriscos fica na cor)', 2000, { area: true, linhas: 4, chaveMudanca: `ctexto:${cam.id}` }),
        faixa('Tamanho da letra', cam, 'tamanho', { min: 8, max: 160, padrao: 24, sufixo: 'px' }),
        segmentado('Peso', [['400', 'Normal'], ['500', 'Médio'], ['600', 'Semi'], ['700', 'Negrito'], ['800', 'Extra']], String(cam.peso || '600'), (v) => mudarCam(() => { cam.peso = v; })),
        segmentado('Fonte', FONTES_PAGINA, cam.fonte || 'padrao', (v) => mudarCam(() => { cam.fonte = v; })),
        campoCor('Cor', cam.cor ?? null, (v, livre) => mudarCam(() => { cam.cor = v; }, livre ? { chave: `cor:${cam.id}`, paineis: false } : {}), { automatica: true }),
        segmentado('Alinhamento', [['esquerda', 'Esquerda'], ['centro', 'Centro'], ['direita', 'Direita']], cam.alinhar || 'esquerda', (v) => mudarCam(() => { cam.alinhar = v; })),
        faixa('Altura da linha', cam, 'linha', { min: 0.8, max: 3, passo: 0.05, padrao: 1.3 }),
        faixa('Espaço entre letras', cam, 'espacamento', { min: -5, max: 30, padrao: 0 }),
        campoSim(cam, 'maiusculas', 'Tudo em maiúsculas', { padraoSim: false }),
        campoPreenchimento('Fundo do texto', cam, 'fundo'),
        faixa('Respiro em volta', cam, 'margem', { min: 0, max: 80, padrao: 0, sufixo: 'px' }),
        faixa('Cantos', cam, 'raio', { min: 0, max: 100, padrao: 0, sufixo: 'px' }));
    } else if (cam.tipo === 'imagem') {
      conteudo.push(h('div.ed-grupo', {}, cam.imagem ? h('img.ed-miniatura', { src: `/api/site/imagens/${cam.imagem}`, alt: 'Foto' }) : h('p.sub.mini', { texto: 'Sem foto ainda.' }),
        h('div.acoes', {}, h('button.btn.btn-mini', { type: 'button', onclick: () => escolherArquivos({ id: b.id, campo: 'imagem', camada: cam.id }) }, icone('camera', 15), cam.imagem ? 'Trocar a foto' : 'Escolher a foto'))),
      segmentado('Encaixe', [['cobrir', 'Preencher (corta)'], ['conter', 'Inteira']], cam.ajuste || 'cobrir', (v) => mudarCam(() => { cam.ajuste = v; })),
      faixa('Cantos arredondados', cam, 'raio', { min: 0, max: 50, padrao: 12, sufixo: '%' }),
      faixa('Borda', cam, 'borda', { min: 0, max: 30, padrao: 0, sufixo: 'px' }),
      campoCor('Cor da borda', cam.borda_cor || '#ffffff', (v, livre) => mudarCam(() => { cam.borda_cor = v || '#ffffff'; }, livre ? { chave: `bcor:${cam.id}`, paineis: false } : {})),
      campoSim(cam, 'sombra', 'Sombra', { padraoSim: false }));
    } else if (cam.tipo === 'forma') {
      conteudo.push(h('div.ed-grupo', {}, h('span.ed-rotulo-grupo', { texto: 'Forma' }), h('div.ed-formas.ed-formas-mini', {}, FORMAS_PAGINA.map(([f, nome]) => h('button.ed-forma', {
        type: 'button', title: nome, 'aria-label': nome, 'aria-pressed': String(cam.forma === f), onclick: () => mudarCam(() => { cam.forma = f; }),
      }, h(`span.ed-forma-mini.ed-fm-${f}`, { 'aria-hidden': 'true' }))))),
      campoPreenchimento('Preenchimento', cam, 'preenchimento'));
      if (['anel', 'linha'].includes(cam.forma)) conteudo.push(faixa('Espessura', cam, 'borda', { min: 0, max: 30, padrao: 0, sufixo: 'px' }));
      else if (!['triangulo', 'estrela', 'onda', 'onda2'].includes(cam.forma)) {
        conteudo.push(faixa('Borda', cam, 'borda', { min: 0, max: 30, padrao: 0, sufixo: 'px' }),
          campoCor('Cor da borda', cam.borda_cor || '#ffffff', (v, livre) => mudarCam(() => { cam.borda_cor = v || '#ffffff'; }, livre ? { chave: `bcor:${cam.id}`, paineis: false } : {})));
      }
      if (cam.forma === 'retangulo') conteudo.push(faixa('Cantos arredondados', cam, 'raio', { min: 0, max: 50, padrao: 0, sufixo: '%' }));
      conteudo.push(faixa('Desfoque', cam, 'desfoque', { min: 0, max: 60, padrao: 0, sufixo: 'px' }));
    } else if (cam.tipo === 'botao') {
      conteudo.push(campoTexto(cam, 'texto', 'Texto do botão', 40, { chaveMudanca: `ctexto:${cam.id}` }),
        segmentado('O botão leva para', [['whatsapp', 'WhatsApp'], ['portal', 'Área do paciente'], ['link', 'Um link']], cam.acao || 'whatsapp', (v) => mudarCam(() => { cam.acao = v; })));
      if (cam.acao === 'link') conteudo.push(campoTexto(cam, 'link', 'Endereço (começando com https://)', 300, { placeholder: 'https://', chaveMudanca: `link:${cam.id}` }));
      conteudo.push(segmentado('Estilo', [['cheio', 'Cheio'], ['contorno', 'Contorno'], ['claro', 'Branco']], cam.estilo || 'cheio', (v) => mudarCam(() => { cam.estilo = v; })),
        faixa('Tamanho da letra', cam, 'tamanho', { min: 10, max: 40, padrao: 16, sufixo: 'px' }),
        campoCor('Cor', cam.cor ?? null, (v, livre) => mudarCam(() => { cam.cor = v; }, livre ? { chave: `cor:${cam.id}`, paineis: false } : {}), { automatica: true }),
        faixa('Cantos', cam, 'raio', { min: 0, max: 40, padrao: 12, sufixo: 'px' }));
    } else if (cam.tipo === 'galeria') {
      const fotos = cam.imagens || [];
      conteudo.push(h('div.ed-grupo', {}, h('span.ed-rotulo-grupo', { texto: `Fotos (${fotos.length} de 12)` }),
        fotos.length ? h('div.ed-galeria-mini', {}, fotos.map((id, i) => h('span.ed-galeria-mini-item', {}, h('img', { src: `/api/site/imagens/${id}`, alt: '' }),
          h('button', { type: 'button', title: 'Tirar esta foto', 'aria-label': 'Tirar esta foto', texto: '×', onclick: () => mudarCam(() => { cam.imagens.splice(i, 1); }) })))) : null,
        fotos.length < 12 ? h('button.btn.btn-mini', { type: 'button', onclick: () => escolherArquivos({ id: b.id, campo: 'imagens', camada: cam.id }, true) }, icone('camera', 15), 'Adicionar fotos') : null),
      faixa('Fotos por linha', cam, 'colunas', { min: 1, max: 4, padrao: 3 }),
      faixa('Espaço entre as fotos', cam, 'espaco', { min: 0, max: 40, padrao: 8, sufixo: 'px' }),
      faixa('Cantos', cam, 'raio', { min: 0, max: 40, padrao: 8, sufixo: 'px' }));
    } else if (cam.tipo === 'icone') {
      const amostra = h('span.ed-icone-atual', { style: `color:${corAmostra(cam.cor || 'marca')}` }, svgIconeSite(cam.svg, cam.traco || 1.8, 40));
      conteudo.push(h('div.ed-grupo', {}, h('span.ed-rotulo-grupo', { texto: `Ícone: ${cam.icone}` }),
        h('div.acoes', {}, amostra, h('button.btn.btn-mini', { type: 'button', onclick: () => trocarIcone(cam) }, icone('folha', 15), 'Trocar o ícone'))),
      campoCor('Cor', cam.cor ?? null, (v, livre) => mudarCam(() => { cam.cor = v; }, livre ? { chave: `cor:${cam.id}`, paineis: false } : {}), { automatica: true }),
      faixa('Espessura do traço', cam, 'traco', { min: 0.5, max: 3, passo: 0.1, padrao: 1.8 }),
      campoPreenchimento('Fundo do ícone', cam, 'fundo'),
      faixa('Respiro em volta', cam, 'margem', { min: 0, max: 40, padrao: 0, sufixo: 'px' }),
      faixa('Cantos do fundo', cam, 'raio', { min: 0, max: 50, padrao: 50, sufixo: '%' }));
    }
    // movimento: como entra na tela, ao passar o mouse e sem parar (na página publicada; o editor mostra parado)
    const movimento = [
      segmentado('Ao aparecer na tela', ENTRADAS_SITE, cam.entrada ?? null, (v) => mudarCam(() => { if (v) cam.entrada = v; else { delete cam.entrada; delete cam.atraso; } })),
    ];
    if (cam.entrada) movimento.push(faixa('Esperar antes de entrar', cam, 'atraso', { min: 0, max: 3000, passo: 50, padrao: 0, sufixo: 'ms' }));
    if (cam.tipo === 'texto') movimento.push(segmentado('O texto entra', TEXTO_ENTRADA_SITE, cam.texto_entrada ?? null, (v) => mudarCam(() => { if (v) cam.texto_entrada = v; else delete cam.texto_entrada; })));
    movimento.push(segmentado('Ao passar o mouse', PASSAR_SITE, cam.passar ?? null, (v) => mudarCam(() => { if (v) cam.passar = v; else delete cam.passar; })),
      segmentado('Sem parar (devagar)', CONTINUO_SITE, cam.continuo ?? null, (v) => mudarCam(() => { if (v) cam.continuo = v; else delete cam.continuo; })),
      h('p.ed-dica', { texto: 'O movimento aparece na página publicada (e em "Ver como o paciente", depois de salvar). Quem pede "reduzir movimento" no celular vê tudo parado.' }));
    // modo simples: à vista só o essencial de cada tipo (pela ordem em que os campos foram montados acima);
    // o resto vai para "Mais ajustes", junto com posição e tamanho
    const nEssenciais = { texto: [0, 1, 4, 5], imagem: [0, 2], forma: [0, 1], botao: cam.acao === 'link' ? [0, 1, 2, 3] : [0, 1, 2], galeria: [0, 1], icone: [0, 1] }[cam.tipo] || conteudo.map((_, i) => i);
    const essenciais = estado.avancado ? conteudo : conteudo.filter((_, i) => nEssenciais.includes(i));
    const extras = estado.avancado ? [] : conteudo.filter((_, i) => !nEssenciais.includes(i));
    corpo.append(h('section.ed-secao', {}, h('h3', { texto: estado.avancado ? 'Conteúdo e aparência' : 'Conteúdo' }), ...essenciais),
      h('details.ed-secao.ed-mais', { open: !!(cam.entrada || cam.passar || cam.continuo || cam.texto_entrada) }, h('summary', { texto: 'Movimento' }), ...movimento));
    if (!estado.avancado) {
      corpo.append(h('div.acoes.ed-acoes-bloco', {},
        h('button.btn.btn-mini', { type: 'button', onclick: () => acaoCamada(b.id, cam.id, 'duplicar') }, icone('copiar', 15), 'Duplicar'),
        h('button.btn.btn-mini.perigo', { type: 'button', onclick: () => acaoCamada(b.id, cam.id, 'excluir') }, icone('lixeira', 15), 'Excluir')));
      const mais = h('details.ed-secao.ed-mais', {}, h('summary', { texto: 'Mais ajustes' }), ...extras);
      corpo.append(mais);
      corpo = mais; // posição e tamanho entram dentro de "Mais ajustes"
    }
    // posição, tamanho, giro e transparência
    const medida = (rotulo, chave, min, max, passo = 0.5) => {
      const n = h('input', { type: 'number', min, max, step: passo, value: cam[chave] ?? 0, 'aria-label': rotulo });
      n.addEventListener('change', () => { const v = Math.min(max, Math.max(min, Number(n.value))); if (Number.isFinite(v)) mudarCam(() => { cam[chave] = v; }); });
      return h('label.ed-medida', {}, h('span', { texto: rotulo }), n);
    };
    const alturaFixa = !['texto', 'botao', 'galeria'].includes(cam.tipo);
    corpo.append(h('section.ed-secao', {}, h('h3', { texto: 'Posição e tamanho' }),
      h('div.ed-medidas', {}, medida('X (%)', 'x', -50, 150), medida('Y (%)', 'y', -50, 150), medida('Largura (%)', 'l', 1, 200), alturaFixa ? medida('Altura', 'a', 1, 300) : null, medida('Giro (°)', 'rot', -180, 180, 1)),
      h('div.acoes', {},
        h('button.btn.btn-mini', { type: 'button', texto: 'Centralizar na horizontal', onclick: () => mudarCam(() => { cam.x = arred1(50 - cam.l / 2); }) }),
        cam.rot ? h('button.btn.btn-mini', { type: 'button', texto: 'Tirar o giro', onclick: () => mudarCam(() => { cam.rot = 0; }) }) : null),
      faixa('Opacidade', cam, 'opacidade', { min: 0, max: 100, padrao: 100, sufixo: '%' }),
      segmentado('Lugar', [['frente', 'Na frente do conteúdo'], ['fundo', 'Atrás do conteúdo']], cam.nivel || 'frente', (v) => mudarCam(() => { cam.nivel = v; })),
      segmentado('No celular', [['mostrar', 'Mostrar'], ['ocultar', 'Ocultar']], cam.celular || 'mostrar', (v) => mudarCam(() => { cam.celular = v; })),
      h('div.acoes', {},
        h('button.btn.btn-mini', { type: 'button', texto: '↑ Frente', title: 'Trazer para a frente', onclick: () => acaoCamada(b.id, cam.id, 'frente') }),
        h('button.btn.btn-mini', { type: 'button', texto: '↓ Trás', title: 'Enviar para trás', onclick: () => acaoCamada(b.id, cam.id, 'tras') }),
        h('button.btn.btn-mini', { type: 'button', texto: cam.travado ? 'Destravar' : 'Travar', onclick: () => acaoCamada(b.id, cam.id, 'travar') }),
        h('button.btn.btn-mini', { type: 'button', texto: cam.oculto ? 'Mostrar' : 'Ocultar', onclick: () => acaoCamada(b.id, cam.id, 'ocultar') }))));
    if (estado.avancado) {
      corpo.append(h('div.acoes.ed-acoes-bloco', {},
        h('button.btn.btn-mini', { type: 'button', onclick: () => acaoCamada(b.id, cam.id, 'duplicar') }, icone('copiar', 15), 'Duplicar'),
        h('button.btn.btn-mini', { type: 'button', texto: 'Copiar', title: 'Ctrl+C; Ctrl+V cola no bloco selecionado', onclick: () => acaoCamada(b.id, cam.id, 'copiar') }),
        h('button.btn.btn-mini.perigo', { type: 'button', onclick: () => acaoCamada(b.id, cam.id, 'excluir') }, icone('lixeira', 15), 'Excluir')));
    }
  }

  function desenharDireita() {
    const corpo = h('div.ed-painel-corpo', { tabindex: '-1' });
    const b = estado.selecionado ? blocoPorId(estado.selecionado) : null;
    const cam = b && estado.camada ? camadaDe(b.id, estado.camada)[1] : null;
    if (estado.abaDir === 'camada' && cam) painelCamada(b, cam, corpo);
    else if (estado.abaDir === 'bloco' && b) {
      const t = BLOCOS_PAGINA[b.tipo];
      const variantes = Object.entries(t.variantes);
      corpo.append(h('div.ed-bloco-cab', {}, icone(t.icone, 20), h('div', {}, h('b', { texto: t.nome }), h('small', { texto: t.descricao }))));
      if (variantes.length > 1) corpo.append(segmentado('Layout', variantes, b.variante, (v) => mudar(() => { b.variante = v; })));
      if (t.dica) corpo.append(h('p.ed-dica', { texto: t.dica }));
      // conteúdo que não se edita clicando na página: fotos, botões, para onde a chamada leva
      const conteudo = [];
      if (TIPOS_COM_FOTO.includes(b.tipo) && !(b.tipo === 'destaque' && b.variante !== 'imagem') && !(b.tipo === 'sobre' && b.variante === 'texto') && !(b.tipo === 'formacao' && b.variante !== 'com-foto')) conteudo.push(campoFoto(b));
      if (b.tipo === 'destaque') {
        conteudo.push(campoSim(b, 'mostrar_whatsapp', 'Botão "Agendar pelo WhatsApp"'), campoSim(b, 'mostrar_portal', 'Botão "Área do paciente"'));
        if (!c.whatsapp && !c.telefone) conteudo.push(h('p.ed-dica', {}, 'Cadastre o WhatsApp em Dados do consultório para o botão aparecer.'));
      }
      if (b.tipo === 'chamada') conteudo.push(segmentado('O botão leva para', [['whatsapp', 'WhatsApp'], ['portal', 'Área do paciente']], b.acao, (v) => mudar(() => { b.acao = v; })));
      if (b.tipo === 'contato') conteudo.push(campoSim(b, 'mostrar_contatos', 'Mostrar WhatsApp, telefone, e-mail e Instagram'), campoSim(b, 'mostrar_portal', 'Mostrar a caixa "Já é paciente?"'));
      if (b.tipo === 'galeria') {
        conteudo.push(h('div.ed-grupo', {}, h('span.ed-rotulo-grupo', { texto: `Fotos (${b.imagens.length} de 12)` }),
          h('p.sub.mini', { texto: 'Na página: "+ Adicionar fotos" e, em cada foto, as setas e o ×.' }),
          b.imagens.length < 12 ? h('button.btn.btn-mini', { type: 'button', onclick: () => escolherArquivos({ id: b.id, campo: 'imagens' }, true) }, icone('camera', 15), 'Adicionar fotos') : null));
      }
      if (['planos', 'paraquem', 'equipe', 'locais'].includes(b.tipo)) {
        conteudo.push(h('p.ed-dica', { texto: { planos: 'Na página, a estrela de cada plano marca o destacado. O botão abre o WhatsApp com o nome do plano.',
          paraquem: 'Clique no ícone de cada item para escolher outro.', equipe: 'Clique no lugar da foto de cada pessoa para escolher a foto.',
          locais: 'Em cada local, o botão de troca alterna entre presencial e online. Fotos são opcionais.' }[b.tipo] }));
      }
      if (b.tipo === 'incluso') conteudo.push(h('p.ed-dica', { texto: 'Clique no ícone de cada item para escolher outro.' }));
      if (conteudo.length) corpo.append(h('section.ed-secao', {}, h('h3', { texto: 'Conteúdo' }), ...conteudo));
      // textos: também dá para editar aqui (útil para quem prefere formulário, e no celular)
      const limites = t.limites || {};
      const textos = Object.entries(limites).filter(([k]) => !k.startsWith('item.')).map(([k, max]) => campoTexto(b, k, ROTULOS_CAMPO[k] || k, max,
        { area: max > 200, linhas: max > 1000 ? 6 : 3, chaveMudanca: `texto:${b.id}:${k}:null` }));
      if (textos.length) {
        corpo.append(h('details.ed-secao', {}, h('summary', { texto: 'Textos (também dá para clicar e editar na página)' }), ...textos,
          h('p.ed-dica', { texto: 'Dica: *palavra* entre asteriscos fica destacada na cor no título.' })));
      }
      corpo.append(secaoFundo(b));
      // movimento e textura do bloco (o editor mostra parado, a página publicada mexe)
      corpo.append(h('section.ed-secao', {}, h('h3', { texto: 'Movimento e textura' }),
        segmentado('Ao aparecer na tela', ENTRADAS_SITE, b.estilo?.entrada ?? null, (v) => mudar(() => valorEstilo(b, 'entrada', v))),
        segmentado('Textura por cima do fundo', TEXTURAS_SITE, b.estilo?.textura ?? null, (v) => mudar(() => valorEstilo(b, 'textura', v))),
        b.tipo === 'numeros' ? campoSim({ get contar() { return b.estilo?.contar === 'sim'; }, set contar(x) { valorEstilo(b, 'contar', x ? 'sim' : null); } }, 'contar', 'Os números contam do zero quando aparecem', { padraoSim: false }) : null,
        h('p.ed-dica', { texto: 'O movimento aparece na página publicada. Quem pede "reduzir movimento" no celular vê tudo parado.' })));
      // tamanho e aparência
      corpo.append(h('section.ed-secao', {}, h('h3', { texto: 'Tamanho e aparência' }),
        h('p.ed-dica', { texto: b.tipo === 'livre' ? 'Puxe a alça azul de baixo para mudar a altura da seção.' : 'Na página, puxe as alças azuis do bloco: embaixo muda o espaço, nos lados muda a largura e no canto da foto muda o tamanho dela.' }),
        ...ESTILOS_PAGINA.filter(([, , , vale]) => !vale || vale(b)).map(([chave, rotulo, opcoes]) => segmentado(rotulo, opcoes, b.estilo?.[chave] ?? null, (v) => mudar(() => valorEstilo(b, chave, v))))));
      // camadas do bloco (só no modo avançado; no simples, os elementos soltos se escolhem clicando na página)
      const cams = b.camadas || [];
      if (estado.avancado) corpo.append(h('section.ed-secao', {}, h('h3', { texto: `Camadas soltas (${cams.length})` }),
        h('p.ed-dica', { texto: 'Textos, fotos, botões e formas livres dentro deste bloco. Adicione pela aba Adicionar › Elementos (arrastando para cá) e organize pela aba Camadas.' }),
        cams.length ? h('ul.ed-lista-camadas', {}, [...cams].reverse().map((x) => h('li', {}, h('button', { type: 'button', texto: nomeCamadaPagina(x), onclick: () => selecionar(b.id, { camada: x.id }) })))) : null,
        TIPOS_CONVERSIVEIS.includes(b.tipo) ? h('button.btn.btn-mini', { type: 'button', title: 'Cada parte do bloco vira uma camada solta', onclick: () => converterEmLivre(b) }, icone('paleta', 15), 'Converter em seção livre') : null));
      corpo.append(h('div.acoes.ed-acoes-bloco', {},
        h('button.btn.btn-mini', { type: 'button', onclick: () => acaoBloco(b.id, 'duplicar') }, icone('copiar', 15), 'Duplicar'),
        h('button.btn.btn-mini', { type: 'button', onclick: () => acaoBloco(b.id, 'ocultar') }, icone('olho', 15), b.oculto ? 'Mostrar' : 'Ocultar'),
        h('button.btn.btn-mini.perigo', { type: 'button', onclick: () => acaoBloco(b.id, 'excluir') }, icone('lixeira', 15), 'Excluir')));
    } else {
      estado.abaDir = 'pagina';
      // textos de exemplo que ainda faltam trocar: primeiro, porque é o que mais falta para a página ficar pronta
      const faltam = pendentes();
      if (faltam.length) {
        corpo.append(h('section.ed-secao.ed-pendentes', {}, h('h3', { texto: `Falta trocar ${faltam.length} ${faltam.length === 1 ? 'texto de exemplo' : 'textos de exemplo'}` }),
          h('p.ed-dica', { texto: 'Clique para ir até cada um na página.' }),
          h('ul', {}, faltam.slice(0, 8).map((p) => h('li', {}, h('button', { type: 'button', texto: `${BLOCOS_PAGINA[p.tipo].nome}: ${p.texto}`, onclick: () => selecionar(p.id, { camada: p.camada, rolar: true }) })))),
          faltam.length > 8 ? h('p.ed-dica', { texto: `e mais ${faltam.length - 8}. Conforme você troca, a lista diminui.` }) : null));
      } else if (!estado.avancado && pagina.blocos.length) {
        corpo.append(h('p.ed-tudo-pronto', { texto: estado.publicado ? '✓ Nenhum texto de exemplo sobrando.' : '✓ Nenhum texto de exemplo sobrando. Quando quiser, clique em Publicar.' }));
      }
      // visual da página inteira
      corpo.append(h('section.ed-secao', {}, h('h3', { texto: 'Visual da página' }),
        h('p.ed-dica', { texto: estado.avancado ? 'Cores, formas e letras da página inteira. Os blocos e os textos continuam os mesmos.' : 'Cores e letras da página toda. Os textos e as fotos continuam os mesmos.' }),
        h('div.ed-temas', { role: 'radiogroup', 'aria-label': 'Visual da página' }, TEMAS_PAGINA.map((tema) => h('button.ed-tema', {
          type: 'button', role: 'radio', 'aria-checked': String(pagina.tema === tema.id), onclick: () => mudar(() => { pagina.tema = tema.id; }),
        }, h('span.ed-tema-mini', { 'aria-hidden': 'true', style: `--m1:${tema.cores[0]};--m2:${tema.cores[1]};--m3:${tema.cores[2]}` }, h('i'), h('i')),
        h('b', { texto: tema.nome }), h('small', { texto: tema.descricao }))))));
      corpo.append(secaoCores(), secaoLetras());
      corpo.append(h('section.ed-secao', {}, h('h3', { texto: 'WhatsApp' }),
        campoTexto(pagina, 'mensagem_whatsapp', 'Mensagem que já vem escrita ao tocar em "Agendar pelo WhatsApp"', 200, { placeholder: 'Olá! Gostaria de agendar uma consulta.', chaveMudanca: 'painel:whatsapp' })));
      corpo.append(h('section.ed-secao', {}, h('h3', { texto: 'Logo, cor e contatos' }),
        h('p.ed-dica', { texto: 'Vêm de Configurações › Dados do consultório (os mesmos dos PDFs). A cor do consultório, quando há, vira a cor principal do visual.' })));
      if (estado.avancado) corpo.append(h('section.ed-secao', {}, h('h3', { texto: 'Atalhos' }),
        h('p.ed-dica', { texto: 'Ctrl+Z desfaz · Ctrl+Shift+Z refaz · Ctrl+S salva. Numa camada: setas empurram (Shift: 10 px), Delete exclui, Ctrl+D duplica, Ctrl+C/V copia e cola, Ctrl+] e Ctrl+[ mudam a ordem, Alt ao arrastar desliga as guias.' })));
    }
    const [nCamada, nBloco, nPagina] = estado.avancado ? ['Camada', 'Bloco', 'Página'] : ['Elemento', 'Seção', 'Aparência'];
    const opcoes = cam ? [['camada', nCamada], ['bloco', nBloco], ['pagina', nPagina]] : [['bloco', nBloco], ['pagina', nPagina]];
    painelDir.replaceChildren(abas(estado.abaDir, opcoes, (id) => {
      if (id === 'bloco' && !estado.selecionado) { aviso(estado.avancado ? 'Clique num bloco da página para ver as propriedades dele.' : 'Clique numa seção da página para ver os ajustes dela.'); return; }
      estado.abaDir = id; desenharDireita();
    }), corpo);
  }
  const ROTULOS_CAMPO = { titulo: 'Título', subtitulo: 'Texto de apoio', selo: 'Etiqueta acima do título', texto: 'Texto', introducao: 'Introdução', botao: 'Texto do botão', horarios: 'Horários',
    endereco: 'Endereço (vazio: o de Dados do consultório)', observacao: 'Observação', chamada: 'Frase da caixa de chamada', coluna_a: 'Coluna da esquerda', coluna_b: 'Coluna da direita', autor: 'Autor' };

  // textos [entre colchetes] que vieram do modelo e ainda não foram trocados (blocos visíveis e camadas)
  function pendentes() {
    const achados = [];
    for (const b of pagina.blocos) {
      if (b.oculto) continue;
      const ver = (t, camada = null) => { for (const m of String(t || '').matchAll(PENDENTE_PAGINA)) achados.push({ id: b.id, tipo: b.tipo, texto: m[0], camada }); };
      for (const v of Object.values(b)) if (typeof v === 'string') ver(v);
      for (const it of b.itens || []) for (const v of Object.values(it)) ver(v);
      for (const cam of b.camadas || []) if (!cam.oculto) ver(cam.texto, cam.id);
    }
    return achados;
  }

  const desenharPaineis = () => { desenharEsquerda(); desenharDireita(); desenharTopo(); };

  // ---------- salvar / publicar ----------
  let salvando = false;
  async function salvar(publicar) {
    if (salvando) return;
    if (publicar) {
      const faltam = pendentes();
      if (faltam.length && !confirm(`Ainda há ${faltam.length} ${faltam.length === 1 ? 'texto de exemplo' : 'textos de exemplo'} entre colchetes, como ${faltam.slice(0, 3).map((p) => p.texto).join(', ')}.\n\nPublicar mesmo assim?`)) return;
      // pontos importantes da revisão (promessa de resultado, contraste, WhatsApp…): avisa uma vez antes de publicar
      const importantes = revisarPaginaSite(pagina, ctxRevisao()).filter((a) => a.nivel === 'alto' && a.id !== 'exemplo');
      if (importantes.length && !confirm(`A revisão encontrou ${importantes.length === 1 ? 'um ponto importante' : `${importantes.length} pontos importantes`}: ${importantes.map((a) => a.titulo).join('; ')}.\n\nVeja na aba Revisar. Publicar mesmo assim?`)) { estado.abaEsq = 'revisao'; desenharEsquerda(); return; }
    }
    salvando = true;
    for (const b of [botaoPublicar, botaoRascunho, botaoTirar]) b.disabled = true;
    try {
      const r = await api('PUT', '/api/site', { publicado: publicar, dados: pagina });
      estado.publicado = r.publicado; estado.noAr = r.no_ar;
      // o servidor devolve o que gravou (ids corrigidos, imagens de fora tiradas): o rascunho passa a ser esse
      trocarPagina(r.dados);
      conferirSelecao();
      estado.sujo = false;
      mandarPrevia(); desenharPaineis();
      aviso(publicar ? 'Página publicada.' : r.publicado ? 'Alterações salvas.' : 'Página salva como rascunho (fora do ar).');
    } catch (e) { aviso(e.message); }
    salvando = false;
    for (const b of [botaoPublicar, botaoRascunho, botaoTirar]) b.disabled = false;
  }

  // ---------- montagem ----------
  const tela = h('div.ed-tela', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Editor da página do consultório' },
    topo, h('div.ed-corpo', {}, painelEsq, h('div.ed-palco', {}, moldura), painelDir));
  // arquivo solto fora da página (nos painéis): não deixa o navegador abrir a imagem no lugar do editor
  for (const ev of ['dragover', 'drop']) tela.addEventListener(ev, (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault(); });
  const inertes = [...document.body.children].filter((el) => !el.inert);
  const teclas = (e) => {
    if (e.target.closest?.('input, textarea, [contenteditable]')) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) refazer(); else desfazer(); }
    else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); refazer(); }
    else if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); salvar(estado.publicado); }
    else if (mod && e.key.toLowerCase() === 'v' && areaCamada) { e.preventDefault(); colar(estado.selecionado); }
  };
  // fechar ou recarregar a aba com alterações não salvas: o navegador pergunta antes
  const aoSairDaAba = (e) => { if (estado.sujo) { e.preventDefault(); e.returnValue = ''; } };
  return new Promise((concluir) => {
    sair.addEventListener('click', () => {
      if (estado.sujo && !confirm('Sair sem salvar? As alterações feitas desde o último salvamento se perdem.')) return;
      removeEventListener('message', ouvir);
      removeEventListener('beforeunload', aoSairDaAba);
      document.removeEventListener('keydown', teclas);
      tela.remove();
      for (const el of inertes) el.inert = false;
      document.documentElement.classList.remove('com-editor-pagina');
      concluir();
    });
    for (const el of inertes) el.inert = true;
    document.documentElement.classList.add('com-editor-pagina');
    document.addEventListener('keydown', teclas);
    addEventListener('beforeunload', aoSairDaAba);
    document.body.append(tela);
    desenharPaineis();
    sair.focus();
  });
}
