// Configurações: liga e desliga partes do sistema conforme o jeito de trabalhar de cada nutricionista.
// Tudo começa ligado; o que for desligado some do menu, das abas, dos cartões e dos atalhos.

// essencial: fica à vista em Configurações › Sistema; os demais grupos ficam em "Avançado" (com busca)
const GRUPOS_CONFIG = [
  {
    titulo: 'Módulos', ic: 'consultorio', descricao: 'Itens do menu lateral.', essencial: true,
    itens: [
      ['agenda', 'Agenda', 'Consultas da semana, próximas consultas e lembretes.'],
      ['financeiro', 'Financeiro', 'Receitas, despesas, recibos e registro de pagamentos.'],
      ['modelos', 'Modelos › Planos alimentares', 'Biblioteca de planos alimentares prontos e seus.'],
      ['orientacoes', 'Modelos › Orientações', 'Textos prontos para planos e relatórios.'],
      ['receitas', 'Modelos › Receitas', 'Receitas com valores da TACO por porção, para usar nos planos.'],
    ],
  },
  {
    titulo: 'Abas da ficha do paciente', ic: 'cadastro', descricao: 'O Cadastro fica sempre visível.',
    itens: [
      ['aba_anamnese', 'Anamnese', 'Rotina, sintomas, recordatório e frequência alimentar.'],
      ['aba_antropometria', 'Antropometria', 'Peso, IMC, medidas, dobras e composição corporal.'],
      ['aba_exames', 'Exames laboratoriais', 'Marcadores com faixas ideais e evolução.'],
      ['aba_energia', 'Gasto energético', 'Taxa metabólica, fator de atividade e macronutrientes.'],
      ['aba_plano', 'Plano alimentar', 'Planos com a TACO, PDF e lista de compras.'],
      ['aba_evolucao', 'Evolução', 'Atendimentos e linha do tempo.'],
      ['aba_documentos', 'Documentos', 'Prescrições, pedidos de exames, consultas e recibos do paciente.'],
    ],
  },
  {
    titulo: 'Recursos clínicos', ic: 'estetoscopio', descricao: 'Partes dentro das abas.',
    itens: [
      ['metas', 'Metas', 'Metas de peso, % de gordura e cintura com progresso (anéis).'],
      ['bioimpedancia', 'Bioimpedância', 'Campos da balança de bioimpedância na avaliação.'],
      ['fotos', 'Fotos de evolução', 'Fotos por data e comparação antes × depois.'],
      ['curvas_oms', 'Curvas de crescimento (OMS)', 'Escore-z e percentil para menores de 18 anos.'],
      ['recordatorio_calculado', 'Recordatório calculado', 'Somar calorias do recordatório 24 h pela TACO.'],
      ['distancia_exames', 'Distância da faixa ideal', 'Gráfico dos marcadores fora do ideal na aba Exames.'],
      ['comparativo_exames', 'Comparativo de exames', 'Vários marcadores no mesmo gráfico e alertas de tendência.'],
      ['micronutrientes', 'Micronutrientes × recomendação', 'No plano: fibras, cálcio, ferro, magnésio, zinco, potássio, vitamina C e sódio comparados com a DRI.'],
      ['equivalentes', 'Substituições por equivalentes', 'No plano: sugere trocas da TACO com as mesmas calorias.'],
      ['questionarios', 'Questionários validados', 'Bristol, SCOFF, SARC-F e fome/saciedade, com pontuação automática.'],
      ['publicos_especiais', 'Gestantes, idosos e atletas', 'Ganho de peso na gestação (IOM), panturrilha e SARC-F no idoso, referências por kg para atletas.'],
    ],
  },
  {
    titulo: 'Documentos e plano', ic: 'pdf', descricao: '',
    itens: [
      ['prescricoes', 'Prescrição de suplementos', 'Receituário de suplementos com PDF.'],
      ['pedidos_exames', 'Pedido de exames', 'Solicitação de exames com PDF.'],
      ['lista_compras', 'Lista de compras', 'Gerada a partir do plano alimentar.'],
    ],
  },
  {
    titulo: 'Início', ic: 'inicio', descricao: 'Cartões da tela inicial.',
    itens: [
      ['inicio_consultas', 'Próximas consultas', 'Consultas dos próximos 7 dias (precisa da Agenda).'],
      ['inicio_grafico', 'Avaliações por mês', 'Gráfico dos últimos 6 meses.'],
      ['inicio_metas', 'Metas em andamento', 'Pacientes ativos com metas.'],
      ['inicio_pendentes', 'Avaliação pendente', 'Pacientes sem avaliação há mais de 60 dias.'],
      ['inicio_aniversariantes', 'Aniversariantes do mês', ''],
    ],
  },
  {
    titulo: 'Comunicação e ajuda', ic: 'mensagem', descricao: '',
    itens: [
      ['whatsapp', 'Atalhos de WhatsApp', 'Botões e mensagens prontas para o WhatsApp.'],
      ['sino', 'Sino de avisos', 'Aniversários, consultas do dia e pendências.'],
      ['tour', 'Tour de apresentação', 'Botão "Conhecer o sistema" no Início.'],
      ['portal_paciente', 'Portal do paciente', 'O paciente entra pelo site e acompanha a evolução, o plano e as consultas.'],
    ],
  },
];

// abas da ficha → chave de configuração; rotas de módulos → chave
// Conversas, Funil e Conexão do WhatsApp (#/conversas, #/funil, #/whatsapp). Com false, as telas somem do menu,
// da busca rápida e do tour.
const WHATSAPP_AUTOMATICO = true;
const ROTA_WHATSAPP = /^#\/(whatsapp|conversas|funil)(\/|$)/;

const CONFIG_DA_ABA = { anamnese: 'aba_anamnese', antropometria: 'aba_antropometria', exames: 'aba_exames', energia: 'aba_energia', plano: 'aba_plano', evolucao: 'aba_evolucao', documentos: 'aba_documentos' };

let CONFIG = {};
// usuário logado: { usuario: { nome, papel, … }, conta: { nome }, permissoes: { clinico, admin } }
let SESSAO = null;
// preferências guardadas no navegador ficam separadas por conta e por usuário
// (no mesmo computador, a secretária e a nutricionista — ou duas contas — não veem as da outra)
const chaveDoUsuario = (k) => (SESSAO?.usuario ? `${k}:${SESSAO.conta.id}:${SESSAO.usuario.id}` : k);
const podeClinico = () => !!SESSAO?.permissoes.clinico;
const ehAdmin = () => !!SESSAO?.permissoes.admin;
// exportar (arquivo completo, CSV de pacientes e do financeiro) só com mensalidade paga em dia ou cortesia.
// No teste grátis e em conta vencida/cancelada os botões avisam; o arquivo completo o servidor também recusa.
const podeExportar = () => !!SESSAO?.assinatura?.pode_exportar;
// financeiro por pessoa: { receitas, despesas, resumo, exportar }. Responsável: tudo; nutricionista da equipe: nada;
// secretária: o que a responsável liberar em Equipe (padrão: só receitas). O servidor confere de novo.
const acessoFinanceiro = () => SESSAO?.permissoes?.financeiro || {};
const veFinanceiro = () => { const f = acessoFinanceiro(); return !!(f.receitas || f.despesas || f.resumo); };
// pagamentos de pacientes e recibos (ficha, agenda, documentos): módulo ligado E parte "receitas" liberada
const veReceitas = () => ativo('financeiro') && !!acessoFinanceiro().receitas;
function avisoExportacaoBloqueada() {
  aviso('A exportação de dados fica disponível com a assinatura ativa.', { sub: 'Assine um plano em Minha conta para exportar.' });
}

// o que a secretária não vê (dados clínicos) — o servidor também bloqueia
const SO_CLINICO = new Set(['aba_anamnese', 'aba_antropometria', 'aba_exames', 'aba_energia', 'aba_plano', 'aba_evolucao', 'modelos', 'orientacoes', 'receitas', 'comparativo_exames', 'micronutrientes', 'equivalentes', 'questionarios', 'publicos_especiais',
  'metas', 'bioimpedancia', 'fotos', 'curvas_oms', 'recordatorio_calculado', 'distancia_exames', 'prescricoes', 'pedidos_exames', 'lista_compras',
  'inicio_grafico', 'inicio_metas', 'inicio_pendentes', 'dados_clinicos', 'relatorio', 'portal_paciente']);
const ativo = (chave) => CONFIG[chave] !== false && (podeClinico() || !SO_CLINICO.has(chave)) && (chave !== 'admin' || ehAdmin());

async function carregarSessao() {
  try {
    const r = await fetch('/api/auth/eu', { cache: 'no-store' });
    if (r.status === 401) { location.href = '/entrar.html'; return false; }
    SESSAO = await r.json();
  } catch { SESSAO = null; }
  if (!SESSAO?.usuario) { document.body.textContent = 'Não foi possível conectar ao servidor. Tente de novo em instantes.'; return false; }
  document.documentElement.dataset.papel = SESSAO.usuario.papel;
  return true;
}

async function carregarConfig() {
  try { CONFIG = await fetch('/api/configuracoes').then((r) => r.json()); } catch { CONFIG = {}; }
  aplicarConfig();
}

// "Deixe-nos te conhecer melhor": assistente do primeiro acesso da responsável numa conta nova (e "Refazer" em
// Configurações). boas-vindas.js/.css só carregam quando ele abre; a promessa termina quando a pessoa conclui ou pula.
async function boasVindasPendente() {
  if (!ehAdmin()) return false;
  try { return !!(await fetch('/api/boas-vindas/estado', { cache: 'no-store' }).then((r) => r.json())).pendente; } catch { return false; }
}
let carregandoBoasVindas = null;
function abrirBoasVindas(opcoes = {}) {
  const carregar = (el) => new Promise((ok, falha) => { el.onload = ok; el.onerror = falha; document.head.append(el); });
  carregandoBoasVindas ??= Promise.all([
    carregar(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: 'boas-vindas.css' })),
    carregar(Object.assign(document.createElement('script'), { src: 'boas-vindas.js' })),
  ]).catch(() => { carregandoBoasVindas = null; throw new Error('Não foi possível abrir a configuração guiada. Tente de novo.'); });
  return carregandoBoasVindas.then(() => assistenteBoasVindas(opcoes));
}

// Atendimento (modalidade, dias, horário, duração e valor da consulta): o mesmo editor no assistente e em
// Configurações › Atendimento. a = o que veio de /api/atendimento. Devolve { el, valor(), erro() }.
const DIAS_ATENDIMENTO = [[1, 'Seg'], [2, 'Ter'], [3, 'Qua'], [4, 'Qui'], [5, 'Sex'], [6, 'Sáb'], [0, 'Dom']];
function editorAtendimento(a) {
  const escolha = (rotulo, opcoes, iniciais, varios, aoMudar = null) => {
    const sel = new Set(iniciais);
    // marca no próprio botão (sem redesenhar), para o foco do teclado não se perder
    const botoes = opcoes.map(([v, t]) => h('button.chip-escolha', {
      type: 'button', 'aria-pressed': String(sel.has(v)), texto: t,
      onclick: () => {
        if (varios) { if (sel.has(v)) sel.delete(v); else sel.add(v); } else { sel.clear(); sel.add(v); }
        botoes.forEach((b, i) => b.setAttribute('aria-pressed', String(sel.has(opcoes[i][0]))));
        aoMudar?.();
      },
    }));
    const caixa = h('div.chips-escolha', { role: 'group', 'aria-label': rotulo }, botoes);
    return { el: h('div.grupo-escolha', {}, h('span.rotulo-escolha', { texto: rotulo }), caixa), valores: () => [...sel] };
  };
  const modalidade = escolha('Modalidade', [['presencial', 'Presencial'], ['online', 'Online'], ['ambos', 'Presencial e online']], [a.modalidade], false);
  // duração: as comuns em botões e "Outro" abre um campo de minutos (10 a 480, como o servidor aceita)
  const DURACOES = [30, 45, 60, 90];
  const duracaoPropria = !DURACOES.includes(Number(a.duracao));
  const minutosOutro = h('input', { type: 'number', min: 10, max: 480, step: 5, inputmode: 'numeric', 'aria-label': 'Duração em minutos', value: duracaoPropria ? a.duracao : '' });
  const campoOutro = h('label.duracao-outro', { hidden: !duracaoPropria }, minutosOutro, h('span', { texto: 'min' }));
  const duracao = escolha('Duração da consulta', [...DURACOES.map((m) => [m, `${m} min`]), ['outro', 'Outro']], [duracaoPropria ? 'outro' : Number(a.duracao)], false, () => {
    const outro = duracao.valores()[0] === 'outro';
    campoOutro.hidden = !outro;
    if (outro) minutosOutro.focus();
  });
  duracao.el.querySelector('.chips-escolha').append(campoOutro);
  const valorDuracao = () => (duracao.valores()[0] === 'outro' ? Math.round(Number(minutosOutro.value)) : duracao.valores()[0]);
  const dias = escolha('Dias de atendimento', DIAS_ATENDIMENTO, a.dias, true);
  const inicio = h('input', { type: 'time', value: a.inicio, step: 900 });
  const fim = h('input', { type: 'time', value: a.fim, step: 900 });
  const valor = h('input', { inputmode: 'decimal', placeholder: 'R$ 250,00', value: a.valor != null ? Number(a.valor).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : '' });
  const numeroValor = () => lerNumero(valor.value.replace(/^R\$\s*/, ''));
  return {
    el: h('div.editor-atendimento', {}, modalidade.el, duracao.el, dias.el,
      h('div.campos.campos-atendimento', {},
        h('label', {}, 'Das', inicio), h('label', {}, 'Até', fim),
        h('label.largo', {}, 'Valor da consulta (opcional)', valor))),
    valor: () => ({ modalidade: modalidade.valores()[0], duracao: valorDuracao(), dias: dias.valores(), inicio: inicio.value, fim: fim.value, valor: numeroValor() }),
    erro: () => {
      const d = valorDuracao();
      if (!Number.isFinite(d) || d < 10 || d > 480) return 'Informe a duração da consulta em minutos (de 10 a 480).';
      if (!inicio.value || !fim.value || inicio.value >= fim.value) return 'O horário final precisa ser depois do inicial.';
      const n = numeroValor();
      if (Number.isNaN(n) || n < 0) return 'Valor da consulta inválido.';
      return null;
    },
  };
}

// o que dá para aplicar só com classes/visibilidade (menu, sino, WhatsApp)
function aplicarConfig() {
  for (const k of ['agenda', 'financeiro']) {
    for (const a of document.querySelectorAll(`[data-menu="${k}"]`)) a.hidden = !ativo(k) || (k === 'financeiro' && !veFinanceiro());
  }
  for (const a of document.querySelectorAll('[data-menu="whatsapp"]')) (a.closest('li') || a).hidden = !WHATSAPP_AUTOMATICO;
  // "Modelos" reúne planos alimentares e orientações: aparece se um dos dois estiver ligado
  for (const a of document.querySelectorAll('[data-menu="modelos"]')) {
    a.hidden = !ativo('modelos') && !ativo('orientacoes') && !ativo('receitas');
    a.setAttribute('href', ativo('modelos') ? '#/modelos' : ativo('orientacoes') ? '#/orientacoes' : '#/receitas');
  }
  document.documentElement.classList.toggle('sem-whatsapp', !ativo('whatsapp'));
  document.documentElement.classList.toggle('sem-sino', !ativo('sino'));
  for (const el of document.querySelectorAll('[data-config]')) el.hidden = !ativo(el.dataset.config);
  // versão gratuita (sem COBRANCA=1 no servidor): não há plano para escolher
  if (SESSAO?.assinatura?.gratuito) for (const a of document.querySelectorAll('[data-menu="planos"]')) (a.closest('li') || a).hidden = true;
  for (const [aba, chave] of Object.entries(CONFIG_DA_ABA)) {
    for (const a of document.querySelectorAll(`.abas [data-aba="${aba}"]`)) a.hidden = !ativo(chave);
  }
}

// rota de um módulo desligado (ou fora do acesso do usuário) → Início
const ROTAS_ADMIN = /^#\/(configuracoes|equipe|backup|consultorio|atendimento|minha-pagina|mensagens|planos)$/;
const ROTAS_CLINICAS = /^#\/modelo\/|^#\/modelo-anamnese$|^#\/receitas?(\/|$)|^#\/paciente\/\d+\/(relatorio|plano\/|exames\/|prescricao\/|pedido\/|consulta\/)/;
function motivoBloqueio(hash) {
  if (ROTA_WHATSAPP.test(hash) && !WHATSAPP_AUTOMATICO) return 'As conversas do WhatsApp ainda não estão disponíveis.';
  if (ROTAS_ADMIN.test(hash) && !ehAdmin()) return 'Só a nutricionista responsável pela conta acessa esta parte.';
  if (ROTAS_CLINICAS.test(hash) && !podeClinico()) return 'Seu acesso não inclui dados clínicos.';
  if (semAcessoFinanceiro(hash)) return 'Seu acesso não inclui o financeiro.';
  if (!rotaPermitida(hash)) return podeClinico() ? 'Esta parte está desligada em Configurações.' : 'Seu acesso não inclui esta parte.';
  return null;
}
// Financeiro sem nenhuma parte liberada, ou recibo (que é das receitas) sem a parte de receitas
const semAcessoFinanceiro = (hash) => (/^#\/financeiro/.test(hash) && !veFinanceiro()) || (/^#\/recibo\//.test(hash) && !acessoFinanceiro().receitas);
function rotaPermitida(hash) {
  if (ROTA_WHATSAPP.test(hash) && !WHATSAPP_AUTOMATICO) return false;
  if (semAcessoFinanceiro(hash)) return false;
  if ((ROTAS_ADMIN.test(hash) && !ehAdmin()) || (ROTAS_CLINICAS.test(hash) && !podeClinico())) return false;
  const bloqueios = [
    [/^#\/agenda/, 'agenda'], [/^#\/financeiro|^#\/recibo\//, 'financeiro'], [/^#\/modelos?(\/|$)/, 'modelos'], [/^#\/orientacoes/, 'orientacoes'], [/^#\/receitas?(\/|$)/, 'receitas'], [ROTA_WHATSAPP, 'whatsapp'],
    [/\/prescricao\//, 'prescricoes'], [/\/pedido\//, 'pedidos_exames'], [/\/compras$/, 'lista_compras'],
  ];
  const b = bloqueios.find(([re]) => re.test(hash));
  if (b && !ativo(b[1])) return false;
  const aba = hash.match(/^#\/paciente\/\d+\/(\w+)$/)?.[1];
  return !(aba && CONFIG_DA_ABA[aba] && !ativo(CONFIG_DA_ABA[aba]));
}

// Configurações: UMA página com um menu de seções ao lado (Sistema, Dados do consultório, Atendimento, Página do
// consultório, Exportar dados) e uma seção por vez. Trocar de seção não recarrega a tela: só mostra outra parte e atualiza o
// endereço (sem criar histórico). As rotas antigas continuam valendo e abrem a seção certa (aviso de CRN, busca
// rápida, tour). Cada seção só carrega na primeira vez que é aberta.
const SECAO_DA_ROTA = { '#/configuracoes': 'sistema', '#/consultorio': 'consultorio', '#/atendimento': 'atendimento', '#/minha-pagina': 'pagina', '#/mensagens': 'mensagens', '#/backup': 'dados' };
const ehRotaConfig = (hash) => Object.hasOwn(SECAO_DA_ROTA, hash);
const ROTA_DA_SECAO = Object.fromEntries(Object.entries(SECAO_DA_ROTA).map(([rota, secao]) => [secao, rota]));

// avancadoAberto: no redesenho depois de "Ligar tudo", a área Avançado continua aberta
async function telaConfiguracoes(secaoAberta = SECAO_DA_ROTA[rotaAtual()] || 'sistema', { avancadoAberto = false } = {}) {
  const vez = vezDaTela;
  await carregarConfig();
  let pendente = null;
  const status = h('span.status-salvo', { texto: 'Salvo na hora' });

  const salvar = () => {
    clearTimeout(pendente);
    pendente = setTimeout(async () => {
      try {
        CONFIG = await api('PUT', '/api/configuracoes', CONFIG);
        aplicarConfig();
        status.textContent = 'Configurações salvas';
        status.className = 'status-salvo';
      } catch (e) {
        status.textContent = e.message;
        status.className = 'status-salvo erro';
      }
    }, 250);
  };

  const interruptor = ([chave, rotulo, descricao]) => {
    const cb = h('input', { type: 'checkbox', checked: ativo(chave), role: 'switch', 'aria-checked': String(ativo(chave)) });
    cb.addEventListener('change', () => {
      CONFIG[chave] = cb.checked;
      cb.setAttribute('aria-checked', String(cb.checked));
      salvar();
    });
    return h('label.linha-config', {},
      h('span.texto-config', {}, h('b', { texto: rotulo }), descricao ? h('small', { texto: descricao }) : null),
      h('span.chave-config', {}, cb));
  };

  // grupos de interruptores: "Módulos" (o essencial) fica à vista; o resto vai para "Avançado", com busca
  const cartaoGrupo = (g) => h(`section.cartao.grupo-config${g.essencial ? '.grupo-essencial' : ''}`, {},
    h('h2', {}, icone(g.ic, 18, 'ic-texto'), g.titulo), g.descricao ? h('p.sub.mini', { texto: g.descricao }) : null,
    h('div.lista-config', {}, g.itens.map(interruptor)));
  // "Módulos" em cartões com ícone: o cartão fica apagado quando o módulo está desligado
  const ICONE_MODULO = { agenda: 'calendario', financeiro: 'dinheiro', modelos: 'modelos', orientacoes: 'nota', receitas: 'receita' };
  const cartaoModulos = (g) => h('section.cartao.grupo-config.grupo-essencial', {},
    h('h2', {}, icone(g.ic, 18, 'ic-texto'), g.titulo),
    h('p.sub.mini', { texto: 'Aparecem no menu lateral. Desligar só esconde: nada é apagado.' }),
    h('div.modulos-config', {}, g.itens.map(([chave, rotulo, descricao]) => {
      const cb = h('input', { type: 'checkbox', checked: ativo(chave), role: 'switch', 'aria-checked': String(ativo(chave)) });
      const cartao = h(`label.modulo-config${ativo(chave) ? '' : '.desligado'}`, {},
        h('span.icone-modulo-config', {}, icone(ICONE_MODULO[chave] || g.ic, 20)),
        h('span.texto-config', {}, h('b', { texto: rotulo }), h('small', { texto: descricao })),
        h('span.chave-config', {}, cb));
      cb.addEventListener('change', () => {
        CONFIG[chave] = cb.checked;
        cb.setAttribute('aria-checked', String(cb.checked));
        cartao.classList.toggle('desligado', !cb.checked);
        salvar();
      });
      return cartao;
    })));
  const essenciais = GRUPOS_CONFIG.filter((g) => g.essencial);
  const avancados = GRUPOS_CONFIG.filter((g) => !g.essencial);
  // salva na hora e redesenha (se a pessoa ainda estiver nesta tela), na mesma seção e com o Avançado aberto
  const telaRedesenhar = () => {
    clearTimeout(pendente);
    api('PUT', '/api/configuracoes', CONFIG)
      .then((c) => {
        CONFIG = c; aplicarConfig();
        if (!ehRotaConfig(rotaAtual())) return;
        telaConfiguracoes(SECAO_DA_ROTA[rotaAtual()], { avancadoAberto: !!app.querySelector('details.avancado-config[open]') });
      })
      .catch((e) => aviso(e.message));
  };

  // modo clínica: só a responsável (dono); liga/desliga no servidor (mexe na visibilidade dos pacientes)
  const cartaoClinica = () => {
    if (!ehAdmin()) return null;
    const cb = h('input', { type: 'checkbox', checked: !!SESSAO.conta.modo_clinica, role: 'switch', 'aria-checked': String(!!SESSAO.conta.modo_clinica) });
    cb.addEventListener('change', async () => {
      cb.disabled = true;
      try {
        const r = await api('PUT', '/api/conta/modo-clinica', { ativo: cb.checked });
        SESSAO.conta.modo_clinica = r.ativo;
        cb.setAttribute('aria-checked', String(r.ativo));
        aviso(r.ativo ? 'Modo clínica ligado: cada nutricionista vê só os próprios pacientes.' : 'Modo clínica desligado: toda a equipe vê todos os pacientes.');
      } catch (e) { cb.checked = !cb.checked; aviso(e.message); }
      cb.disabled = false;
    });
    return h('section.cartao.grupo-config.margem-topo', {},
      h('h2', {}, icone('familia', 18, 'ic-texto'), 'Clínica com várias nutricionistas'),
      h('div.lista-config', {},
        h('label.linha-config', {},
          h('span.texto-config', {}, h('b', { texto: 'Cada nutricionista vê só os próprios pacientes' }),
            h('small', { texto: 'Para clínicas com mais de uma nutricionista. Você (responsável) e a secretária continuam vendo todos. Cada paciente passa a ter uma nutricionista responsável, escolhida no cadastro.' })),
          h('span.chave-config', {}, cb))),
      h('p.sub.mini', { texto: 'Ao ligar, os pacientes que já existem ficam com você como responsável; depois é só reatribuir cada um à nutricionista certa, editando o paciente.' }));
  };

  // refazer o "Deixe-nos te conhecer melhor" (o assistente do primeiro acesso)
  const cartaoBoasVindas = () => (!ehAdmin() ? null : h('section.cartao.grupo-config.margem-topo', {},
    h('h2', {}, icone('bussola', 18, 'ic-texto'), 'Configuração guiada'),
    h('div.lista-config', {},
      h('div.linha-config', {},
        h('span.texto-config', {}, h('b', { texto: 'Deixe-nos te conhecer melhor' }),
          h('small', { texto: 'Foco do atendimento, consultório, marca, horários, equipe e ferramentas, uma pergunta por vez.' })),
        h('button.btn.btn-mini', {
          type: 'button',
          onclick: async () => {
            try { if (await abrirBoasVindas({ refazer: true })) telaConfiguracoes('sistema'); } catch (e) { aviso(e.message); }
          },
        }, 'Refazer')))));

  // Atendimento: dias, horário, duração e valor (a agenda usa)
  const secaoAtendimento = async (corpo) => {
    const editor = editorAtendimento(await api('GET', '/api/atendimento'));
    const erro = h('p.erro', { role: 'alert', hidden: true });
    corpo.replaceChildren(h('section.cartao', {},
      h('p.sub', { texto: 'A agenda mostra o seu horário de atendimento, sombreia os dias sem atendimento e já sugere a duração e o valor ao marcar uma consulta.' }),
      editor.el, erro,
      h('div.acoes.fim', {}, h('button.btn.primario', {
        type: 'button', texto: 'Salvar atendimento',
        onclick: async () => {
          const msg = editor.erro();
          erro.textContent = msg || ''; erro.hidden = !msg;
          if (msg) return;
          try {
            atendimentoAgenda = await api('PUT', '/api/atendimento', editor.valor());
            aviso('Atendimento salvo.');
          } catch (e) { aviso(e.message); }
        },
      }))));
  };

  // Aparência: três cartões com uma miniatura do tema (claro, escuro, automático = metade de cada)
  const aparencia = h('section.cartao.grupo-config', {},
    h('h2', {}, icone('paleta', 18, 'ic-texto'), 'Aparência'),
    h('p.sub.mini', { texto: 'O Ervo começa no claro. Vale só para este computador ou navegador, como o menu recolhido.' }),
    (() => {
      const grupo = h('div.temas-config', { role: 'radiogroup', 'aria-label': 'Tema' });
      // sem escolha guardada = claro (o Ervo não segue mais o tema do computador por padrão)
      let atual = (() => { try { return localStorage.getItem('nutriacao-tema') || 'claro'; } catch { return 'claro'; } })();
      const miniatura = (k) => h(`span.miniatura-tema.${k}`, { 'aria-hidden': 'true' }, h('i'), h('span', {}, h('b'), h('b'), h('b')));
      const desenhar = () => grupo.replaceChildren(...[['claro', 'Claro'], ['escuro', 'Escuro'], ['auto', 'Automático']].map(([k, t]) => h('button.tema-config', {
        type: 'button', role: 'radio', 'aria-checked': String(atual === k),
        onclick: () => {
          atual = k;
          try { if (k === 'claro') localStorage.removeItem('nutriacao-tema'); else localStorage.setItem('nutriacao-tema', k); } catch { /* ok */ }
          const escuro = k === 'escuro' || (k === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
          if (escuro) document.documentElement.dataset.tema = 'escuro'; else delete document.documentElement.dataset.tema;
          desenhar();
          grupo.querySelector('[aria-checked="true"]')?.focus();
        },
      }, miniatura(k), h('span.nome-tema', {}, t, k === 'auto' ? h('small', { texto: 'igual ao computador' }) : null))));
      desenhar();
      return grupo;
    })());

  // ----- Avançado: o resto dos interruptores, recolhido, com busca e "ligar tudo" -----
  const semAcento = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const gradeAvancada = h('div.grade-config', {}, avancados.map(cartaoGrupo), cartaoDitadoConfig(salvar));
  const nadaAchado = h('p.vazio-mini', { texto: 'Nenhuma opção com esse nome.', hidden: true });
  const busca = h('input.busca-config', { type: 'search', placeholder: 'Buscar uma opção (ex.: bioimpedância, sino)…', 'aria-label': 'Buscar uma opção' });
  busca.addEventListener('input', () => {
    const q = semAcento(busca.value.trim());
    let algum = false;
    for (const cartao of gradeAvancada.children) {
      const linhas = [...cartao.querySelectorAll('.linha-config')];
      // achou pelo título do grupo: mostra o grupo inteiro
      const peloTitulo = !!q && semAcento(cartao.querySelector('h2')?.textContent || '').includes(q);
      let visiveis = 0;
      for (const l of linhas) { const ok = !q || peloTitulo || semAcento(l.textContent).includes(q); l.hidden = !ok; if (ok) visiveis++; }
      cartao.hidden = !visiveis;
      if (visiveis) algum = true;
    }
    nadaAchado.hidden = algum;
  });
  const ligarTudo = h('button.btn.btn-mini', {
    type: 'button',
    onclick: () => {
      if (!confirm('Ligar de novo todas as opções? Tudo volta a aparecer no menu, na ficha e no Início.')) return;
      for (const g of GRUPOS_CONFIG) for (const [k] of g.itens) CONFIG[k] = true;
      telaRedesenhar();
    },
  }, 'Ligar tudo (padrão)');
  const nAvancadas = avancados.reduce((s, g) => s + g.itens.length, 0) + 1; // + ditado por voz
  const avancado = h('details.avancado-config', { open: avancadoAberto },
    h('summary', {}, icone('engrenagem', 18, 'ic-texto'),
      h('span.titulo-avancado', {}, h('b', { texto: 'Avançado' }),
        h('small', { texto: `${nAvancadas} opções: abas da ficha, recursos clínicos, documentos, tela inicial, comunicação e ditado por voz` }))),
    h('div.corpo-avancado', {}, h('div.barra-avancado', {}, busca, ligarTudo), nadaAchado, gradeAvancada));
  avancado.addEventListener('toggle', () => { if (avancado.open) busca.focus({ preventScroll: true }); });

  // seções: [id, ícone, título, resumo, desenhar(corpo)]. "Página do consultório" só aparece com o recurso do plano.
  const secoes = [
    ['sistema', 'engrenagem', 'Sistema', 'Desligue o que não faz parte do seu atendimento. Nada é apagado: volta a aparecer quando você religar.',
      (corpo) => corpo.replaceChildren(
        essenciais.map(cartaoModulos),
        h('div.grade-config.margem-topo', {}, aparencia, cartaoClinica(), cartaoBoasVindas()),
        avancado), 'Menu, tema e modo clínica'],
    ['consultorio', 'consultorio', 'Dados do consultório', 'Nome, CRN, contatos, logo e cor que saem nos PDFs.',
      (corpo) => telaConsultorio(corpo, { embutido: true }), 'Nome, CRN, logo e cor'],
    ['atendimento', 'calendario', 'Atendimento', 'Dias, horário, duração e valor da consulta.', secaoAtendimento, 'Dias, horário e valor'],
    ['mensagens', 'whatsapp', 'Modelos de mensagem', 'Lembrete, pós-consulta, falta, aniversário e envio de documento.',
      async (corpo) => corpo.replaceChildren(await cartaoModelosMensagem()), 'Lembrete, falta, aniversário'],
    SESSAO.conta?.recursos?.site ? ['pagina', 'mensagem', 'Página do consultório', 'Site próprio e área do paciente (em teste).',
      (corpo) => telaMinhaPagina(corpo, { embutido: true }), 'Site e área do paciente'] : null,
    ['dados', 'download', 'Exportar dados', 'Cópia de todos os dados da conta.',
      (corpo) => telaBackup(corpo, { embutido: true }), 'Cópia dos dados da conta'],
  ].filter(Boolean);
  // link para uma seção que esta conta não tem (ex.: #/minha-pagina sem o plano Clínica): abre "Sistema"
  const inicial = secoes.some(([s]) => s === secaoAberta) ? secaoAberta : 'sistema';

  // ----- menu de seções ao lado + uma seção por vez (cada uma carrega só na primeira vez) -----
  const nav = h('nav.config-nav', { 'aria-label': 'Partes das configurações' });
  const conteudo = h('div.config-conteudo');
  const paineis = new Map();
  for (const [id, ic, titulo, resumo, desenhar, dica] of secoes) {
    const corpo = h('div.corpo-painel-config');
    const painel = h('section.painel-config', { 'data-secao': id, hidden: true, 'aria-label': titulo },
      h('header.topo-painel-config', {},
        h('span.icone-painel-config', {}, icone(ic, 22)),
        h('div', {}, h('h2', { texto: titulo }), h('p.sub', { texto: resumo })),
        id === 'sistema' ? h('span.selo-salvo-config', {}, icone('check', 14), status) : null),
      corpo);
    paineis.set(id, { painel, corpo, desenhar, desenhado: false });
    conteudo.append(painel);
    nav.append(h('button.config-nav-item', { type: 'button', 'data-nav-secao': id, onclick: () => mostrar(id) },
      icone(ic, 18), h('span', {}, h('b', { texto: titulo }), dica ? h('small', { texto: dica }) : null)));
  }
  async function mostrar(id, { trocarEndereco = true } = {}) {
    for (const b of nav.children) {
      if (b.dataset.navSecao === id) {
        b.setAttribute('aria-current', 'page');
        // no celular o menu é uma faixa rolável: traz a seção aberta para a vista
        if (nav.scrollWidth > nav.clientWidth) nav.scrollTo({ left: b.offsetLeft - nav.offsetLeft - 8, behavior: 'smooth' });
      } else b.removeAttribute('aria-current');
    }
    for (const [s, p] of paineis) p.painel.hidden = s !== id;
    // atualiza o endereço sem recarregar a tela nem criar histórico (o F5 volta nesta mesma seção)
    if (trocarEndereco && rotaAtual() !== ROTA_DA_SECAO[id]) substituirRota(ROTA_DA_SECAO[id]);
    if (conteudo.getBoundingClientRect().top < 0) conteudo.scrollIntoView({ block: 'start' });
    const p = paineis.get(id);
    if (p.desenhado) return;
    p.desenhado = true;
    try { await p.desenhar(p.corpo); } catch (e) { p.desenhado = false; p.corpo.replaceChildren(h('p.aviso-config', { texto: e.message })); }
  }

  if (telaMudou(vez)) return; // a pessoa já foi para outra tela
  app.replaceChildren(
    h('section.cabecalho', {}, h('div', {},
      h('h1', { texto: 'Configurações' }),
      h('p.sub', { texto: 'Ajuste o Ervo ao jeito do seu consultório.' }))),
    h('div.config-layout', {}, nav, conteudo));
  await mostrar(inicial, { trocarEndereco: false });
}
