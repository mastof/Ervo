// Página própria do consultório (plano Clínica): <slug>.dominio mostra a apresentação do consultório para
// quem não está logado, com o botão de agendar pelo WhatsApp e a entrada da Área do paciente (portal).
// A página é montada em BLOCOS empilhados (destaque, sobre, serviços, depoimentos…), escolhidos e ordenados
// pela responsável em "Página do consultório"; o modelo (tema) só muda o visual.
// Com login (dentro da conta):  GET/PUT /api/site              (ver e, para a responsável, editar e publicar)
//                               POST    /api/site/imagens      (enviar imagem; o navegador já manda reduzida)
//                               GET     /api/site/imagens/:id  (prévia)
// Sem login:                    GET /api/publico/site          (conteúdo da página do endereço acessado)
//                               GET /api/publico/site/imagem/:id
import fs from 'node:fs';
import { pool, comConta, query } from './db.js';
import { contaDoHost, enderecoDaConta } from './dominios.js';
import { situacaoDa, temRecurso } from './assinatura.js';
import { bloqueado, registrarFalha, ipDe } from './auth.js';
import { MODELOS_PAGINA, paginaInicial } from './site-modelos.js';
import { PRATELEIRAS_SECOES, SECOES_PRONTAS } from './site-secoes.js';

// conta com o que decide se a página pode estar no ar (plano, cortesia, vencimento)
async function contaComPlano(contaId) {
  const { rows } = await pool.query(`SELECT c.id, c.nome, c.slug, c.ativo, c.cortesia, c.teste_ate, c.pago_ate, c.cancelada_em, pl.recursos
    FROM contas c LEFT JOIN planos_assinatura pl ON pl.id = c.plano_id WHERE c.id = $1`, [contaId]);
  return rows[0] || null;
}
// a conta pode ter a página no ar: plano com o recurso e conta funcionando (vencida/cancelada/bloqueada sai do ar)
const podeTerPagina = (conta) => !!conta && temRecurso(conta, 'site') && !['bloqueada', 'cancelada', 'vencida'].includes(situacaoDa(conta).situacao);

const lerSite = async () => {
  const r = (await query('SELECT publicado, dados, atualizado_em FROM sites_consultorio')).rows[0]; // RLS: só a da conta
  let dados = {};
  try { dados = JSON.parse(r?.dados || '{}'); } catch { dados = {}; }
  return { publicado: !!r?.publicado, dados, atualizado_em: r?.atualizado_em || null };
};

// visuais da página (pagina.css, html[data-tema]): mudam cores, formas e letras; o conteúdo é o mesmo.
// Os modelos de página inteira (src/site-modelos.js) usam estes visuais com blocos e textos prontos.
const TEMAS_PAGINA = ['salvia', 'terracota', 'essencial', 'frescor', 'botanica', 'mare', 'classico'];
// visuais que saíram (páginas salvas antes continuam com um visual parecido)
const TEMAS_ANTIGOS = { elegante: 'salvia', pastel: 'salvia', vibrante: 'frescor', menta: 'frescor', coral: 'frescor', minimalista: 'essencial', clara: 'mare', onda: 'mare', organico: 'botanica' };

// ---------- blocos ----------
// Cada tipo: variantes de layout aceitas e os campos (texto com limite, sim/não, imagem, listas curtas).
// Tudo o que não estiver aqui é descartado; a página pública só desenha o que passou por este filtro.
const MAX_BLOCOS = 24;
// ícones que um item pode ter ("Para quem é", "O que está incluso"); desenhados em public/pagina.js › ICONES_ITEM
const ICONES_ITEM = ['folha', 'coracao', 'balanca', 'prato', 'gota', 'raio', 'lua', 'pessoa', 'corrida', 'ideia', 'check', 'estrela', 'relogio', 'casa', 'video', 'grafico', 'maca', 'mensagem'];
const TIPOS_BLOCO = {
  destaque: { variantes: ['cartao', 'centro', 'imagem'], textos: { titulo: 120, subtitulo: 240, selo: 60 }, sims: ['mostrar_whatsapp', 'mostrar_portal'], imagem: true },
  sobre: { variantes: ['texto', 'imagem-esquerda', 'imagem-direita'], textos: { titulo: 80, texto: 2000 }, imagem: true },
  servicos: { variantes: ['grade', 'lista'], textos: { titulo: 80, introducao: 300 }, lista: { max: 12, campos: { titulo: 60, descricao: 240 }, chave: 'titulo' } },
  depoimentos: { variantes: ['grade', 'destaque'], textos: { titulo: 80 }, lista: { max: 12, campos: { texto: 400, autor: 60 }, chave: 'texto' } },
  perguntas: { variantes: ['lista'], textos: { titulo: 80 }, lista: { max: 15, campos: { pergunta: 160, resposta: 800 }, chave: 'pergunta' } },
  numeros: { variantes: ['faixa'], textos: { titulo: 80 }, lista: { max: 6, campos: { valor: 20, rotulo: 60 }, chave: 'valor' } },
  galeria: { variantes: ['grade', 'faixa', 'movimento'], textos: { titulo: 80 }, imagens: 12 },
  texto: { variantes: ['normal', 'destacado'], textos: { titulo: 80, texto: 3000 } },
  chamada: { variantes: ['faixa'], textos: { titulo: 120, texto: 300, botao: 40 }, escolhas: { acao: ['whatsapp', 'portal'] } },
  contato: { variantes: ['colunas'], textos: { titulo: 80, horarios: 300, endereco: 200 }, sims: ['mostrar_contatos', 'mostrar_portal'] },
  passos: { variantes: ['cartoes', 'linha'], textos: { titulo: 80, introducao: 300 }, lista: { max: 6, campos: { titulo: 60, descricao: 240 }, chave: 'titulo' } },
  livre: { variantes: ['livre'], textos: {} }, // seção em branco: tudo nela são camadas livres
  // listas com sim/não, escolha ou foto por item (lista.sims, lista.escolhas, lista.imagem)
  planos: { variantes: ['cartoes', 'lista'], textos: { titulo: 80, introducao: 300, observacao: 200 },
    lista: { max: 4, campos: { nome: 60, preco: 30, periodo: 40, descricao: 200, inclui: 600, selo: 30, botao: 40 }, sims: ['destaque'], chave: 'nome' } },
  metodo: { variantes: ['faixa', 'cartoes'], textos: { selo: 60, titulo: 80, introducao: 400 }, lista: { max: 6, campos: { titulo: 60, texto: 300 }, chave: 'titulo' } },
  paraquem: { variantes: ['cartoes', 'lista'], textos: { titulo: 80, introducao: 300, chamada: 200, botao: 40 },
    lista: { max: 9, campos: { titulo: 80, texto: 240 }, escolhas: { icone: ICONES_ITEM }, chave: 'titulo' } },
  incluso: { variantes: ['grade', 'lista'], textos: { titulo: 80, introducao: 300 }, lista: { max: 12, campos: { titulo: 80, texto: 200 }, escolhas: { icone: ICONES_ITEM }, chave: 'titulo' } },
  comparativo: { variantes: ['colunas'], textos: { titulo: 80, coluna_a: 40, coluna_b: 40 }, lista: { max: 10, campos: { a: 140, b: 140 }, chave: 'b' } },
  formacao: { variantes: ['linha', 'com-foto'], textos: { titulo: 80, introducao: 300 }, imagem: true, lista: { max: 12, campos: { ano: 20, titulo: 120, local: 120 }, chave: 'titulo' } },
  equipe: { variantes: ['cartoes', 'lista'], textos: { titulo: 80, introducao: 300 }, lista: { max: 8, campos: { nome: 60, cargo: 60, registro: 30, texto: 300 }, imagem: true, chave: 'nome' } },
  locais: { variantes: ['cartoes'], textos: { titulo: 80, introducao: 300 },
    lista: { max: 4, campos: { nome: 60, endereco: 200, texto: 240 }, escolhas: { modalidade: ['presencial', 'online'] }, imagem: true, chave: 'nome' } },
  frase: { variantes: ['faixa', 'simples'], textos: { texto: 300, autor: 60 } },
};
// Movimento (blocos e camadas): só nomes de uma lista fechada; o desenho é CSS do pagina.css e o pagina.js liga
// quando a parte aparece na tela. Quem pede "reduzir movimento" no aparelho vê tudo parado.
const MOVIMENTOS_ENTRADA = ['subir', 'surgir', 'zoom', 'esquerda', 'direita', 'desfoque'];
const MOVIMENTOS_PASSAR = ['levantar', 'crescer', 'brilho', 'girar']; // ao passar o mouse
const MOVIMENTOS_CONTINUO = ['flutuar', 'pulsar', 'balancar', 'girar']; // sem parar (devagar)
const MOVIMENTOS_TEXTO = ['palavras', 'letras']; // texto que entra aos pedaços
// Ícones das camadas: a biblioteca Lucide (licença ISC, em public/icones). A camada guarda só o nome; o desenho vem
// sempre daqui (nunca do que o navegador mandou) e o pagina.js ainda monta o SVG só com elementos e atributos de desenho.
const ICONES_CAMADA = (() => {
  try {
    const j = JSON.parse(fs.readFileSync(new URL('../public/icones/lucide.json', import.meta.url), 'utf8'));
    return new Map(j.icons.map(([nome, , svg]) => [nome, svg]));
  } catch { return new Map(); }
})();
// Pares de fonte da página (arquivos próprios em public/fontes; mesmos ids de FONTES_PAR em pagina.js e pagina-editor.js)
const FONTES_PAGINA = ['elegante', 'editorial', 'sofisticado', 'amigavel', 'moderno', 'atual', 'arrojado', 'revista', 'legivel', 'manuscrito', 'leve', 'geometrico', 'retro'];
// Como a *palavra* destacada do título aparece
const REALCES = ['cor', 'grifo', 'sublinhado', 'circulo'];
// Tamanhos e aparência de cada bloco, sempre em degraus (nunca em px: a página tem de funcionar no celular).
// O construtor "encaixa" as alças de arrastar nesses degraus. Valor fora da lista = padrão do bloco (não é gravado).
const ESTILO_BLOCO = {
  largura: ['estreita', 'media', 'cheia'], // largura do conteúdo
  espaco: ['p', 'm', 'g', 'gg'], // espaço em cima e embaixo (a altura do bloco)
  alinhamento: ['esquerda', 'centro'],
  fundo: ['claro', 'suave', 'marca', 'escuro'], // sem valor: alterna claro/suave sozinho
  titulo: ['p', 'm', 'g'], // tamanho do título
  colunas: ['1', '2', '3', '4'], // itens por linha (serviços, depoimentos, passos, galeria, números)
  imagem: ['p', 'm', 'g'], // tamanho da foto (destaque com foto, sobre)
  altura: ['p', 'm', 'g', 'gg'], // altura mínima do bloco (a "Seção livre" usa para o tamanho da área)
  tinta: ['clara', 'escura'], // cor dos textos do bloco (clara sobre foto de capa ou fundo escuro)
  entrada: MOVIMENTOS_ENTRADA, // como o bloco aparece ao rolar a página (pagina.js; nada para quem pede menos movimento)
  textura: ['pontos', 'grade', 'linhas', 'granulado'], // desenho discreto por cima do fundo
  contar: ['sim'], // números: contam do zero quando aparecem
};
function limparEstilo(e) {
  const estilo = {};
  if (e && typeof e === 'object') for (const [k, ops] of Object.entries(ESTILO_BLOCO)) if (ops.includes(String(e[k]))) estilo[k] = String(e[k]);
  return estilo;
}
const txt = (v, n) => String(v ?? '').replace(/\r\n?/g, '\n').trim().slice(0, n);
const idImagem = (v) => (Number.isInteger(Number(v)) && Number(v) > 0 && Number(v) < 2 ** 31 ? Number(v) : null);
const novoId = () => Math.random().toString(36).slice(2, 10);
const idValido = (v) => (/^[a-z0-9]{4,12}$/.test(String(v || '')) ? String(v) : null);

// ---------- camadas livres (o editor no estilo Figma/Canva) ----------
// Cada bloco pode ter camadas soltas: texto, foto, forma, botão e galeria, na frente ou atrás do conteúdo.
// Posição (x, y) e tamanho (l, a) em % do bloco, então acompanham a largura da tela; letras, bordas e cantos
// escalam com a largura do bloco (desenho pensado em 1200 px). Tudo passa por aqui: números com limite,
// cores só #rrggbb, listas fechadas, texto puro e link só http(s). O que não estiver na lista some.
const MAX_CAMADAS_BLOCO = 40;
const MAX_CAMADAS_PAGINA = 200;
// cor: #rrggbb ou uma cor do visual da página (acompanha o tema escolhido)
const CORES_TEMA = ['marca', 'acento', 'tinta', 'fundo', 'superficie', 'suave'];
const cor = (v, padrao = null) => (/^#[0-9a-f]{6}$/i.test(String(v || '')) ? String(v).toLowerCase() : CORES_TEMA.includes(v) ? v : padrao);
const numero = (v, min, max, padrao) => { const n = Number(v); return v !== null && v !== '' && Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n * 10) / 10)) : padrao; };
const escolha = (v, ops, padrao = ops[0]) => (ops.includes(v) ? v : padrao);
const FORMAS = ['retangulo', 'circulo', 'blob1', 'blob2', 'blob3', 'onda', 'onda2', 'arco', 'triangulo', 'estrela', 'linha', 'anel'];
const FONTES = ['padrao', 'titulo', 'serifa', 'arredondada', 'mono'];
const linkSeguro = (v) => { const l = txt(v, 300); return /^https?:\/\/[^\s<>"'`]+$/i.test(l) ? l : ''; };
function limparPreenchimento(p, padrao = 'cor') {
  return { tipo: escolha(p?.tipo, ['cor', 'gradiente', 'nenhum'], padrao), cor1: cor(p?.cor1, 'marca'), cor2: cor(p?.cor2, '#0b8fd8'), angulo: numero(p?.angulo, 0, 360, 135) };
}
function limparCamada(c) {
  const tipo = escolha(c?.tipo, ['texto', 'imagem', 'forma', 'botao', 'galeria', 'icone'], null);
  if (!tipo) return null;
  const camada = {
    id: idValido(c.id) || novoId(), tipo, nome: txt(c.nome, 40),
    x: numero(c.x, -50, 150, 10), y: numero(c.y, -50, 150, 10), l: numero(c.l, 1, 200, 30), a: numero(c.a, 1, 300, 20),
    rot: numero(c.rot, -180, 180, 0), opacidade: numero(c.opacidade, 0, 100, 100),
    nivel: escolha(c.nivel, ['frente', 'fundo']), celular: escolha(c.celular, ['mostrar', 'ocultar']),
    oculto: c.oculto === true, travado: c.travado === true,
  };
  // movimento (opcional: sem valor, a camada fica parada)
  if (MOVIMENTOS_ENTRADA.includes(c.entrada)) { camada.entrada = c.entrada; camada.atraso = numero(c.atraso, 0, 3000, 0); }
  if (MOVIMENTOS_PASSAR.includes(c.passar)) camada.passar = c.passar;
  if (MOVIMENTOS_CONTINUO.includes(c.continuo)) camada.continuo = c.continuo;
  if (tipo === 'texto' && MOVIMENTOS_TEXTO.includes(c.texto_entrada)) camada.texto_entrada = c.texto_entrada;
  if (tipo === 'texto') {
    Object.assign(camada, {
      texto: txt(c.texto, 2000), tamanho: numero(c.tamanho, 8, 160, 24), peso: escolha(String(c.peso), ['400', '500', '600', '700', '800'], '600'),
      fonte: escolha(c.fonte, FONTES), cor: cor(c.cor), alinhar: escolha(c.alinhar, ['esquerda', 'centro', 'direita']),
      linha: numero(c.linha, 0.8, 3, 1.3), espacamento: numero(c.espacamento, -5, 30, 0), maiusculas: c.maiusculas === true,
      fundo: limparPreenchimento(c.fundo, 'nenhum'), raio: numero(c.raio, 0, 100, 0), margem: numero(c.margem, 0, 80, 0),
    });
  } else if (tipo === 'imagem') {
    Object.assign(camada, { imagem: idImagem(c.imagem), ajuste: escolha(c.ajuste, ['cobrir', 'conter']), raio: numero(c.raio, 0, 50, 12),
      borda: numero(c.borda, 0, 30, 0), borda_cor: cor(c.borda_cor, '#ffffff'), sombra: c.sombra === true });
  } else if (tipo === 'forma') {
    Object.assign(camada, { forma: escolha(c.forma, FORMAS), preenchimento: limparPreenchimento(c.preenchimento), borda: numero(c.borda, 0, 30, 0),
      borda_cor: cor(c.borda_cor, '#ffffff'), raio: numero(c.raio, 0, 50, 0), desfoque: numero(c.desfoque, 0, 60, 0) });
  } else if (tipo === 'botao') {
    Object.assign(camada, { texto: txt(c.texto, 40), acao: escolha(c.acao, ['whatsapp', 'portal', 'link']), link: linkSeguro(c.link),
      estilo: escolha(c.estilo, ['cheio', 'contorno', 'claro']), tamanho: numero(c.tamanho, 10, 40, 16), cor: cor(c.cor), raio: numero(c.raio, 0, 40, 12) });
  } else if (tipo === 'galeria') {
    Object.assign(camada, { imagens: [...new Set((Array.isArray(c.imagens) ? c.imagens : []).map(idImagem).filter(Boolean))].slice(0, 12),
      colunas: numero(c.colunas, 1, 4, 3), espaco: numero(c.espaco, 0, 40, 8), raio: numero(c.raio, 0, 40, 8) });
  } else if (tipo === 'icone') {
    const nome = String(c.icone || '');
    if (!ICONES_CAMADA.has(nome)) return null; // ícone que não existe na biblioteca: a camada some
    Object.assign(camada, { icone: nome, svg: ICONES_CAMADA.get(nome), cor: cor(c.cor), traco: numero(c.traco, 0.5, 3, 1.8),
      fundo: limparPreenchimento(c.fundo, 'nenhum'), raio: numero(c.raio, 0, 50, 50), margem: numero(c.margem, 0, 40, 0) });
  }
  return camada;
}
// fundo do bloco: cor, degradê ou foto de capa (com escurecimento para o texto ficar legível)
function limparFundo(f) {
  const tipo = escolha(f?.tipo, ['nenhum', 'cor', 'gradiente', 'imagem']);
  if (tipo === 'nenhum') return null;
  return { tipo, cor1: cor(f?.cor1, '#2f8f5b'), cor2: cor(f?.cor2, '#0b8fd8'), angulo: numero(f?.angulo, 0, 360, 135),
    imagem: idImagem(f?.imagem), escurecer: numero(f?.escurecer, 0, 90, 35), foco: escolha(f?.foco, ['centro', 'topo', 'base']) };
}

function limparBloco(b) {
  const tipo = TIPOS_BLOCO[b?.tipo];
  if (!tipo) return null;
  const bloco = {
    id: /^[a-z0-9]{4,12}$/.test(String(b.id || '')) ? b.id : Math.random().toString(36).slice(2, 10),
    tipo: b.tipo,
    variante: tipo.variantes.includes(b.variante) ? b.variante : tipo.variantes[0],
    oculto: b.oculto === true,
    estilo: limparEstilo(b.estilo),
    camadas: (Array.isArray(b.camadas) ? b.camadas : []).slice(0, 100).map(limparCamada).filter(Boolean).slice(0, MAX_CAMADAS_BLOCO),
  };
  const fundo = limparFundo(b.fundo);
  if (fundo) bloco.fundo = fundo;
  for (const [k, n] of Object.entries(tipo.textos || {})) bloco[k] = txt(b[k], n);
  for (const k of tipo.sims || []) bloco[k] = b[k] !== false;
  for (const [k, ops] of Object.entries(tipo.escolhas || {})) bloco[k] = ops.includes(b[k]) ? b[k] : ops[0];
  if (tipo.imagem) bloco.imagem = idImagem(b.imagem);
  if (tipo.imagens) bloco.imagens = [...new Set((Array.isArray(b.imagens) ? b.imagens : []).map(idImagem).filter(Boolean))].slice(0, tipo.imagens);
  if (tipo.lista) {
    bloco.itens = (Array.isArray(b.itens) ? b.itens : []).slice(0, tipo.lista.max)
      .map((it) => {
        const item = Object.fromEntries(Object.entries(tipo.lista.campos).map(([k, n]) => [k, txt(it?.[k], n)]));
        for (const k of tipo.lista.sims || []) item[k] = it?.[k] === true;
        for (const [k, ops] of Object.entries(tipo.lista.escolhas || {})) item[k] = ops.includes(it?.[k]) ? it[k] : ops[0];
        if (tipo.lista.imagem) item.imagem = idImagem(it?.imagem);
        return item;
      })
      .filter((it) => it[tipo.lista.chave]);
  }
  return bloco;
}

// páginas salvas antes dos blocos (campos soltos): viram a mesma página, agora em blocos
function blocosDoFormatoAntigo(b) {
  const t = (k, n) => txt(b?.[k], n);
  const blocos = [{ tipo: 'destaque', variante: 'cartao', titulo: t('titulo', 120), subtitulo: t('atendimento', 240), mostrar_whatsapp: b?.mostrar_whatsapp !== false, mostrar_portal: true }];
  if (t('apresentacao', 2000)) blocos.push({ tipo: 'sobre', variante: 'texto', titulo: 'Sobre', texto: t('apresentacao', 2000) });
  if (Array.isArray(b?.servicos) && b.servicos.length) blocos.push({ tipo: 'servicos', variante: 'grade', titulo: 'Serviços', itens: b.servicos });
  blocos.push({ tipo: 'contato', variante: 'colunas', titulo: 'Atendimento', horarios: t('horarios', 300), endereco: t('endereco', 200), mostrar_contatos: true, mostrar_portal: true });
  return blocos;
}
// página nova: um começo pronto para a nutricionista só ajustar os textos
const BLOCOS_INICIAIS = [
  { tipo: 'destaque', variante: 'cartao', titulo: '', subtitulo: '', mostrar_whatsapp: true, mostrar_portal: true },
  { tipo: 'sobre', variante: 'texto', titulo: 'Sobre', texto: '' },
  { tipo: 'servicos', variante: 'grade', titulo: 'Serviços', itens: [] },
  { tipo: 'contato', variante: 'colunas', titulo: 'Atendimento', mostrar_contatos: true, mostrar_portal: true },
];

function limpar(b) {
  const origem = Array.isArray(b?.blocos) ? b.blocos : (b && Object.keys(b).length ? blocosDoFormatoAntigo(b) : BLOCOS_INICIAIS);
  // descarta os tipos inválidos e só depois corta (uma lista enorme não chega a ser processada: até 100)
  const blocos = origem.slice(0, 100).map(limparBloco).filter(Boolean).slice(0, MAX_BLOCOS);
  const ids = new Set();
  for (const bl of blocos) { while (ids.has(bl.id)) bl.id = novoId(); ids.add(bl.id); }
  // camadas: ids únicos na página inteira e um teto total (o que passar some dos últimos blocos)
  let total = 0;
  for (const bl of blocos) {
    bl.camadas = bl.camadas.slice(0, Math.max(0, MAX_CAMADAS_PAGINA - total));
    total += bl.camadas.length;
    for (const c of bl.camadas) { while (ids.has(c.id)) c.id = novoId(); ids.add(c.id); }
  }
  const pagina = {
    tema: TEMAS_PAGINA.includes(b?.tema) ? b.tema : TEMAS_ANTIGOS[b?.tema] || 'classico',
    mensagem_whatsapp: txt(b?.mensagem_whatsapp, 200),
    blocos,
  };
  // cores próprias (paleta escolhida no editor): as seis juntas, só #rrggbb; senão vale a do visual
  const cs = b?.cores;
  if (cs && typeof cs === 'object' && CORES_TEMA.every((k) => /^#[0-9a-f]{6}$/i.test(String(cs[k] || '')))) {
    pagina.cores = Object.fromEntries(CORES_TEMA.map((k) => [k, String(cs[k]).toLowerCase()]));
    if (/^[a-z0-9-]{1,24}$/.test(String(b.paleta || ''))) pagina.paleta = String(b.paleta);
  }
  if (FONTES_PAGINA.includes(b?.fontes)) pagina.fontes = b.fontes;
  if (REALCES.includes(b?.realce) && b.realce !== 'cor') pagina.realce = b.realce;
  return pagina;
}
// Modelo padrão do Ervo: enquanto o consultório não tem a página própria no ar (não publicou, ou o plano não inclui),
// o endereço dele mostra este começo, montado só com o que já está cadastrado (Dados do consultório e Atendimento).
// Nada inventado: título = nome do consultório, etiqueta = especialização, contatos, horários e Área do paciente.
const NOMES_DIA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const MODALIDADE_TEXTO = { presencial: 'Atendimento presencial', online: 'Atendimento online', ambos: 'Atendimento presencial e online' };
function textoHorarios(a) {
  if (!a || !Array.isArray(a.dias) || !a.dias.length) return '';
  const ordem = [1, 2, 3, 4, 5, 6, 0].filter((d) => a.dias.includes(d)); // a semana começa na segunda
  const seguidos = ordem.length > 2 && ordem.every((d, i) => i === 0 || [1, 2, 3, 4, 5, 6, 0].indexOf(d) === [1, 2, 3, 4, 5, 6, 0].indexOf(ordem[i - 1]) + 1);
  const nomes = ordem.map((d) => NOMES_DIA[d]);
  const dias = seguidos ? `${nomes[0]} a ${nomes[nomes.length - 1]}` : nomes.length > 1 ? `${nomes.slice(0, -1).join(', ')} e ${nomes[nomes.length - 1]}` : nomes[0];
  const horas = /^\d\d:\d\d$/.test(a.inicio) && /^\d\d:\d\d$/.test(a.fim) ? `, das ${a.inicio.replace(':00', 'h').replace(':', 'h')} às ${a.fim.replace(':00', 'h').replace(':', 'h')}` : '';
  return `${dias[0].toUpperCase()}${dias.slice(1)}${horas}`;
}
function paginaPadrao(atendimento) {
  const a = atendimento && typeof atendimento === 'object' ? atendimento : null;
  return limpar({
    tema: 'mare',
    blocos: [
      // PRIVACIDADE: o modelo padrão aparece para quem nunca publicou a página; os contatos e o endereço dos "Dados do
      // consultório" foram preenchidos para os PDFs, então só vão para a internet quando a pessoa publicar a página dela
      { tipo: 'destaque', variante: 'cartao', titulo: '', subtitulo: (a && MODALIDADE_TEXTO[a.modalidade]) ? `${MODALIDADE_TEXTO[a.modalidade]}.` : '', mostrar_whatsapp: false, mostrar_portal: true },
      { tipo: 'contato', variante: 'colunas', titulo: 'Atendimento', horarios: textoHorarios(a), endereco: '', mostrar_contatos: false, mostrar_portal: true },
    ],
  });
}
const lerAtendimento = async () => { try { return JSON.parse((await query(`SELECT valor FROM ajustes WHERE chave = 'atendimento'`)).rows[0]?.valor || 'null'); } catch { return null; } };

// ids de imagem usados nos blocos (para servir só imagens da página e limpar as que sobraram)
const imagensUsadas = (dados) => new Set(dados.blocos.flatMap((bl) => [bl.imagem, ...(bl.imagens || []), bl.fundo?.imagem, ...(bl.itens || []).map((it) => it.imagem),
  ...(bl.camadas || []).flatMap((c) => [c.imagem, ...(c.imagens || [])])]).filter(Boolean));
// há algo para mostrar? (publicar uma página vazia não faz sentido)
const temConteudo = (dados) => dados.blocos.some((bl) => !bl.oculto && (bl.titulo || bl.texto || bl.subtitulo || bl.itens?.length || bl.imagens?.length || bl.imagem || bl.camadas?.some((c) => !c.oculto)));

// identidade do consultório que aparece na página (vem de "Dados do consultório")
const identidade = (cons, conta) => ({
  nome: cons.nome_consultorio || conta.nome, nutricionista: cons.nutricionista || null, crn: cons.crn || null,
  especializacao: cons.especializacao || null, cor: cons.cor || null, tem_logo: !!cons.tem_logo, logo_versao: cons.logo_versao || null,
  whatsapp: cons.whatsapp || null, telefone: cons.telefone || null, email: cons.email || null,
  instagram: cons.instagram || null, site: cons.site || null, endereco: cons.endereco || null,
});

// o que vai para a internet quando a página NÃO foi publicada (modelo padrão): só o nome, a especialidade e a logo.
// Endereço, telefone, WhatsApp, e-mail, CRN, Instagram e site só saem na página que a pessoa publicou.
const identidadeSemPublicar = (cons, conta) => {
  const c = identidade(cons, conta);
  return { nome: c.nome, nutricionista: c.nutricionista, crn: null, especializacao: c.especializacao, cor: c.cor, tem_logo: c.tem_logo, logo_versao: c.logo_versao,
    whatsapp: null, telefone: null, email: null, instagram: null, site: null, endereco: null };
};

// ---------- imagens ----------
const MAX_IMAGENS = 60; // por conta (galeria cheia, fotos dos blocos, capas e fotos soltas nas camadas, com folga)
async function enviarImagem(res, id, cache) {
  const r = (await query('SELECT tipo, dados FROM site_imagens WHERE id = $1', [id])).rows[0]; // RLS: só da conta
  if (!r) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': r.tipo, 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff' });
  return res.end(r.dados);
}

// ---------- sem login ----------

// a raiz de <slug>.dominio mostra o site do consultório (para visitante e para a equipe logada; o sistema fica em
// /sistema): a página própria publicada ou, sem ela, o modelo padrão. Conta bloqueada ou cancelada fica sem site.
const temSite = (conta) => !!conta && !!conta.ativo && !['bloqueada', 'cancelada'].includes(situacaoDa(conta).situacao);
export async function siteNaRaiz(req) {
  const host = await contaDoHost(req);
  if (!host || host.inexistente || !host.ativo) return false;
  return temSite(await contaComPlano(host.id));
}

// o que um visitante vê no endereço do consultório (sem login), para o servidor escrever no HTML as meta tags
// (título, descrição, Open Graph, schema) e montar o sitemap: robôs e prévias de link não rodam JavaScript.
// null quando o endereço não tem site.
export async function paginaPublicaDoHost(req, dadosConsultorio) {
  const host = await contaDoHost(req);
  if (!host || host.inexistente || !host.ativo) return null;
  const conta = await contaComPlano(host.id);
  if (!temSite(conta)) return null;
  return comConta(conta.id, async () => {
    const site = await lerSite();
    const padrao = !(site.publicado && podeTerPagina(conta));
    const atendimento = await lerAtendimento();
    const cons = await dadosConsultorio();
    return {
      endereco: enderecoDaConta(conta.slug), // https://<slug>.dominio (sem barra no fim)
      consultorio: padrao ? identidadeSemPublicar(cons, conta) : identidade(cons, conta),
      pagina: padrao ? paginaPadrao(atendimento) : limpar(site.dados),
      horarios: textoHorarios(atendimento),
      atualizado_em: padrao ? null : site.atualizado_em,
      padrao, // modelo padrão: fica fora do Google (noindex, robots e sitemap) até a pessoa publicar a página
    };
  });
}

// imagem de uma página publicada (só do consultório do endereço acessado e só se a página usa a imagem)
export async function apiImagemPublica(req, res, id, { enviar }) {
  const chave = `site-img:${ipDe(req)}`;
  if (bloqueado(chave, 600, 15)) return enviar(res, 429, { erro: 'Muitas solicitações. Aguarde alguns minutos.' });
  registrarFalha(chave, 15);
  const host = await contaDoHost(req);
  const n = idImagem(id);
  if (!n || !host || host.inexistente || !host.ativo) { res.writeHead(404); return res.end(); }
  const conta = await contaComPlano(host.id);
  if (!podeTerPagina(conta)) { res.writeHead(404); return res.end(); }
  return comConta(conta.id, async () => {
    const site = await lerSite();
    if (!site.publicado || !imagensUsadas(limpar(site.dados)).has(n)) { res.writeHead(404); return res.end(); }
    return enviarImagem(res, n, 'public, max-age=86400');
  });
}

export async function apiSitePublico(req, res, url, { enviar, dadosConsultorio, usuarioDaRequisicao }) {
  const chave = `site:${ipDe(req)}`;
  if (bloqueado(chave, 300, 15)) return enviar(res, 429, { erro: 'Muitas solicitações. Aguarde alguns minutos.' });
  registrarFalha(chave, 15);

  // prévia: a equipe logada vê a própria página antes de publicar (no endereço do consultório ou no principal)
  const previa = url.searchParams.get('previa') === '1';
  const usuario = previa ? await usuarioDaRequisicao(req).catch(() => null) : null;
  const host = await contaDoHost(req);
  let contaId = host && !host.inexistente && host.ativo ? host.id : null;
  if (previa && usuario && (!contaId || contaId === usuario.conta_id)) contaId = usuario.conta_id;
  else if (previa) return enviar(res, 401, { erro: 'Entre no sistema para ver a prévia da página.' });
  if (!contaId) return enviar(res, 404, { erro: 'Página não encontrada.' });

  const conta = await contaComPlano(contaId);
  const pode = podeTerPagina(conta);
  if (!usuario && !temSite(conta)) return enviar(res, 404, { erro: 'Página não encontrada.' });
  return comConta(conta.id, async () => {
    const site = await lerSite();
    const cons = await dadosConsultorio();
    // visitante: a página própria se estiver no ar; senão, o modelo padrão do Ervo (só com o que está cadastrado)
    const padrao = !usuario && !(site.publicado && pode);
    // equipe logada desta conta abrindo o endereço: o topo mostra "Abrir o sistema" (/sistema)
    const daEquipe = !usuario && (await usuarioDaRequisicao(req).catch(() => null))?.conta_id === conta.id;
    return enviar(res, 200, {
      // prévia (equipe logada) e página publicada: identidade completa; modelo padrão para visitante: só nome e logo
      consultorio: padrao ? identidadeSemPublicar(cons, conta) : identidade(cons, conta),
      pagina: padrao ? paginaPadrao(await lerAtendimento()) : limpar(site.dados),
      portal: temRecurso(conta, 'portal'),
      previa: !!usuario, publicado: site.publicado, disponivel: pode, padrao, equipe: !!usuario || daEquipe,
    });
  });
}

// ---------- com login (já dentro da conta) ----------

export async function apiSite(req, res, partes, { enviar, lerJson, lerBinario, tipoDeImagem, dadosConsultorio, usuario }) {
  const conta = await contaComPlano(usuario.conta_id);
  const recurso = temRecurso(conta, 'site');
  const admin = !!usuario.permissoes?.admin;

  // modelos de página inteira (src/site-modelos.js), já passados pelo mesmo filtro da página
  if (partes[2] === 'modelos' && partes.length === 3) {
    if (req.method !== 'GET') return enviar(res, 405, { erro: 'Método não permitido.' });
    return enviar(res, 200, MODELOS_PAGINA.map(({ id, nome, descricao, tema, blocos }) => ({ id, nome, descricao, ...limpar({ tema, blocos }) })));
  }
  // seções prontas (src/site-secoes.js): um bloco de cada vez, também pelo filtro da página
  if (partes[2] === 'secoes' && partes.length === 3) {
    if (req.method !== 'GET') return enviar(res, 405, { erro: 'Método não permitido.' });
    return enviar(res, 200, {
      prateleiras: PRATELEIRAS_SECOES.map(([id, nome]) => ({ id, nome })),
      secoes: SECOES_PRONTAS.map(({ id, prateleira, nome, descricao, bloco }) => ({ id, prateleira, nome, descricao, bloco: limparBloco(bloco) })).filter((s) => s.bloco),
    });
  }

  // imagens da página
  if (partes[2] === 'imagens') {
    if (req.method === 'GET' && partes[3] && partes.length === 4) return enviarImagem(res, idImagem(partes[3]) || 0, 'private, max-age=3600');
    if (req.method === 'POST' && partes.length === 3) {
      if (!admin) return enviar(res, 403, { erro: 'Só a nutricionista responsável edita a página do consultório.' });
      if (!recurso) return enviar(res, 402, { erro: 'A página própria do consultório faz parte do plano Clínica.', recurso: 'site' });
      if ((await query('SELECT count(*)::int AS n FROM site_imagens')).rows[0].n >= MAX_IMAGENS) {
        return enviar(res, 400, { erro: `Limite de ${MAX_IMAGENS} imagens na página. Tire algumas que não usa e salve a página para liberar espaço.` });
      }
      const buf = await lerBinario(req, 3 * 1024 * 1024);
      const det = tipoDeImagem(buf); // assinatura real do arquivo, não o cabeçalho
      if (!det) return enviar(res, 400, { erro: 'Envie uma imagem PNG, JPG ou WebP.' });
      const tipo = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }[det];
      const largura = Number(req.headers['x-largura']) || null;
      const altura = Number(req.headers['x-altura']) || null;
      const { rows } = await query('INSERT INTO site_imagens (tipo, dados, largura, altura) VALUES ($1, $2, $3, $4) RETURNING id',
        [tipo, buf, largura && largura < 10000 ? largura : null, altura && altura < 10000 ? altura : null]);
      return enviar(res, 201, { id: rows[0].id });
    }
    return enviar(res, 405, { erro: 'Método não permitido.' });
  }
  if (partes.length !== 2) return enviar(res, 404, { erro: 'Rota não encontrada.' });

  if (req.method === 'GET') {
    const site = await lerSite();
    const cons = await dadosConsultorio();
    // nunca salvou: o editor abre com a página completa, já com o que o consultório cadastrou (site-modelos.js)
    let dados;
    if (site.atualizado_em) dados = limpar(site.dados);
    else {
      const atendimento = await lerAtendimento();
      dados = limpar(paginaInicial(identidade(cons, conta), atendimento, textoHorarios(atendimento)));
    }
    return enviar(res, 200, {
      recurso, pode_editar: admin, publicado: site.publicado, no_ar: site.publicado && podeTerPagina(conta),
      dados, atualizado_em: site.atualizado_em,
      endereco: conta.slug ? enderecoDaConta(conta.slug) : null,
      consultorio: identidade(cons, conta),
    });
  }

  if (req.method === 'PUT') {
    if (!admin) return enviar(res, 403, { erro: 'Só a nutricionista responsável edita a página do consultório.' });
    if (!recurso) return enviar(res, 402, { erro: 'A página própria do consultório faz parte do plano Clínica.', recurso: 'site' });
    const b = await lerJson(req);
    const dados = limpar(b.dados);
    const publicado = b.publicado ? 1 : 0;
    if (publicado && !temConteudo(dados)) return enviar(res, 400, { erro: 'Escreva pelo menos o título do destaque ou um texto antes de publicar.' });
    // só imagens desta conta (RLS) entram nos blocos; ids de outra conta somem aqui
    const usadas = [...imagensUsadas(dados)];
    const existentes = new Set(usadas.length ? (await query('SELECT id FROM site_imagens WHERE id = ANY($1::int[])', [usadas])).rows.map((r) => r.id) : []);
    for (const bl of dados.blocos) {
      if (bl.imagem && !existentes.has(bl.imagem)) bl.imagem = null;
      if (bl.imagens) bl.imagens = bl.imagens.filter((i) => existentes.has(i));
      if (bl.fundo?.imagem && !existentes.has(bl.fundo.imagem)) bl.fundo.imagem = null;
      for (const it of bl.itens || []) if (it.imagem && !existentes.has(it.imagem)) it.imagem = null;
      for (const c of bl.camadas || []) {
        if (c.imagem && !existentes.has(c.imagem)) c.imagem = null;
        if (c.imagens) c.imagens = c.imagens.filter((i) => existentes.has(i));
      }
    }
    await query(`INSERT INTO sites_consultorio (conta_id, publicado, dados) VALUES (conta_atual(), $1, $2)
      ON CONFLICT (conta_id) DO UPDATE SET publicado = excluded.publicado, dados = excluded.dados, atualizado_em = LOCALTIMESTAMP(0)`,
    [publicado, JSON.stringify(dados)]);
    // imagens que nenhum bloco usa mais (enviadas há mais de 1 hora: dá tempo de terminar a edição)
    await query(`DELETE FROM site_imagens WHERE criado_em < LOCALTIMESTAMP(0) - interval '1 hour' AND NOT (id = ANY($1::int[]))`, [[...existentes]]);
    return enviar(res, 200, { ok: true, publicado: !!publicado, no_ar: !!publicado && podeTerPagina(conta), dados });
  }

  return enviar(res, 405, { erro: 'Método não permitido.' });
}
