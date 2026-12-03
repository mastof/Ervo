// Conta do usuário: menu no topo, "Minha conta" (nome e senha) e "Equipe" (subcontas da secretária e de outras nutricionistas).

const PAPEIS_ROTULO = { dono: 'Nutricionista responsável', nutricionista: 'Nutricionista', secretaria: 'Secretária / recepção' };

async function sair() {
  try { localStorage.removeItem(chaveDoUsuario('nutriacao-buscas')); localStorage.removeItem('nutriacao-buscas'); } catch { /* sem armazenamento */ }
  let destino = '/entrar.html';
  try {
    const r = await fetch('/api/auth/sair', { method: 'POST' });
    destino = (await r.json()).ir_para || destino; // página principal do Ervo (fora do endereço do consultório)
  } catch { /* sai mesmo assim */ }
  location.href = destino;
}

// o menu é refeito quando o perfil muda; os ouvintes do documento são registrados uma vez só e agem no menu atual
let menuUsuarioAtual = null;
function iniciarMenuUsuario() {
  const wrap = document.getElementById('usuario-wrap');
  if (!wrap || !SESSAO) return;
  const { usuario, conta } = SESSAO;
  const botao = h('button.topo-btn.btn-usuario', {
    type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', title: `${usuario.nome} · ${conta.nome}`, 'aria-label': `Conta de ${usuario.nome}`,
  }, h('span.avatar-usuario', { texto: iniciais(usuario.nome), 'aria-hidden': 'true' }));
  const painel = h('div.popover-usuario', { role: 'menu', hidden: true },
    h('div.cabeca-usuario', {},
      h('span.avatar-usuario.grande', { texto: iniciais(usuario.nome), 'aria-hidden': 'true' }),
      h('div', {}, h('b', { texto: usuario.nome }), h('small', { texto: usuario.email }), h('span.selo-papel', { texto: PAPEIS_ROTULO[usuario.papel] }))),
    h('p.conta-atual', {}, icone('consultorio', 16), h('span', { texto: conta.nome })),
    h('a', { href: '#/conta', role: 'menuitem' }, icone('paciente', 17), 'Minha conta'),
    ehAdmin() ? h('a', { href: '#/equipe', role: 'menuitem' }, icone('familia', 17), 'Equipe e acessos') : null,
    h('button', { type: 'button', role: 'menuitem', onclick: sair }, icone('chevronDir', 17), 'Sair'));
  const fechar = () => { painel.hidden = true; botao.setAttribute('aria-expanded', 'false'); };
  botao.addEventListener('click', (e) => {
    e.stopPropagation();
    painel.hidden = !painel.hidden;
    botao.setAttribute('aria-expanded', String(!painel.hidden));
  });
  painel.addEventListener('click', (e) => { if (e.target.closest('a, button')) fechar(); });
  if (!menuUsuarioAtual) {
    document.addEventListener('click', (e) => { if (!wrap.contains(e.target)) menuUsuarioAtual.fechar(); });
    document.addEventListener('keydown', (e) => {
      const m = menuUsuarioAtual;
      if (e.key === 'Escape' && !m.painel.hidden) { m.fechar(); m.botao.focus(); }
    });
  }
  menuUsuarioAtual = { painel, botao, fechar };
  wrap.replaceChildren(botao, painel);
  mostrarFaixaAssinatura();
  window.menuLateralUsuario?.(SESSAO);
}

// ---------- Assinatura ----------

const contatoSuporte = () => {
  const s = SESSAO?.suporte || {};
  const zap = s.whatsapp ? `https://wa.me/${String(s.whatsapp).replace(/\D/g, '')}?text=${encodeURIComponent(`Olá! Quero assinar/renovar o Ervo (conta: ${SESSAO.conta.nome}).`)}` : null;
  return zap ? h('a', { href: zap, target: '_blank', rel: 'noopener', texto: 'Falar com o suporte' })
    : s.email ? h('a', { href: `mailto:${s.email}`, texto: s.email }) : null;
};
const textoPrazo = (dias) => (dias === 0 ? 'termina hoje' : dias === 1 ? 'termina amanhã' : `termina em ${dias} dias`);

// cupom oferecido na faixa do teste grátis (última semana). Antes de mostrar, confere se ele ainda vale
// (pode ter vencido ou esgotado no painel): sem isso a faixa só fala do prazo.
const CUPOM_FAIXA = 'PRIMEIRACOMPRA';
let estadoCupomFaixa; // undefined: ainda não conferido · null: não vale · { beneficio }: vale
const cupomFaixaValido = () => estadoCupomFaixa;
let conferindoCupomFaixa = false;
async function carregarCupomFaixa() {
  if (conferindoCupomFaixa) return;
  conferindoCupomFaixa = true;
  try {
    const r = await fetch(`/api/auth/cupom/${encodeURIComponent(CUPOM_FAIXA)}`, { cache: 'no-store' });
    estadoCupomFaixa = r.ok ? await r.json() : null;
  } catch { estadoCupomFaixa = null; }
  mostrarFaixaAssinatura();
}

// faixa no topo: teste grátis (última semana), vencendo, carência ou vencida (somente leitura)
function mostrarFaixaAssinatura(forcarVencida = false) {
  const lugar = document.getElementById('faixa-assinatura');
  const a = SESSAO?.assinatura;
  if (!lugar || !a) return;
  if (forcarVencida) { a.somente_leitura = true; if (!['vencida', 'cancelada'].includes(a.situacao)) a.situacao = 'vencida'; }
  let classe = '', texto = null;
  if (a.somente_leitura) {
    classe = 'alto';
    texto = h('span', {}, h('b', { texto: a.situacao === 'cancelada' ? 'Assinatura cancelada. ' : 'Assinatura vencida. ' }), 'Você pode consultar os dados, mas não registrar nada novo nem exportar até renovar.');
  } else if (a.situacao === 'carencia') {
    classe = 'alto';
    texto = h('span', {}, h('b', { texto: 'Sua assinatura venceu. ' }), `Tudo continua funcionando por mais ${a.carencia_dias} dia(s); depois o sistema fica só para consulta.`);
  } else if (a.situacao === 'teste' && a.dias_restantes != null && a.dias_restantes <= 7) { // fase BETA: sem prazo, sem faixa
    // teste grátis: a faixa só aparece na última semana, convidando a assinar com o cupom da primeira compra
    classe = a.dias_restantes <= 3 ? 'alto' : '';
    const cupom = cupomFaixaValido();
    texto = h('span', {}, h('b', { texto: 'Teste grátis: ' }), `${textoPrazo(a.dias_restantes)}. `,
      cupom ? ['Assine com o cupom ', h('b.cupom-faixa', { texto: CUPOM_FAIXA }), ` e ganhe ${cupom.beneficio.replace(/ na primeira cobrança$/, '')} na primeira cobrança. `] : null,
      ehAdmin() ? h('a', { href: '#/planos', texto: 'Ver planos' }) : null);
    if (cupom === undefined) carregarCupomFaixa(); // ainda não conferiu se o cupom vale: confere e redesenha
  } else if (a.situacao === 'ativa' && a.dias_restantes <= 7) {
    texto = h('span', {}, h('b', { texto: 'Assinatura: ' }), `o período pago ${textoPrazo(a.dias_restantes)}.`);
  }
  if (!texto) { lugar.replaceChildren(); return; }
  // só a responsável vê o aviso de teste/vencimento próximo; vencida aparece para todos (explica o bloqueio)
  if (!ehAdmin() && !a.somente_leitura) { lugar.replaceChildren(); return; }
  // teste grátis e vencimento próximo podem ser fechados (voltam quando a contagem de dias muda, no dia seguinte);
  // vencida e carência não têm X: explicam por que o sistema está limitado
  const fechavel = !a.somente_leitura && (a.situacao === 'teste' || a.situacao === 'ativa');
  const chaveFechada = chaveDoUsuario('faixa-assinatura-fechada');
  const marca = `${a.situacao}:${a.dias_restantes}`;
  if (fechavel) { try { if (localStorage.getItem(chaveFechada) === marca) { lugar.replaceChildren(); return; } } catch { /* sem armazenamento */ } }
  lugar.replaceChildren(h(`div.faixa-assinatura${classe ? `.${classe}` : ''}`, { role: 'status' },
    icone(a.somente_leitura || classe ? 'alerta' : 'relogio', 18), texto, h('span.espaco'),
    ehAdmin() ? contatoSuporte() : h('span', { texto: 'Avise a nutricionista responsável.' }),
    fechavel ? h('button.fechar-faixa', {
      type: 'button', 'aria-label': 'Fechar aviso', title: 'Fechar aviso',
      onclick: () => { try { localStorage.setItem(chaveFechada, marca); } catch { /* fecha só agora */ } lugar.replaceChildren(); },
    }, icone('fechar', 16)) : null));
}

function cartaoAssinatura() {
  const a = SESSAO.assinatura;
  if (!a) return null;
  const linha = (r, v) => h('p', {}, h('span.sub', { texto: `${r}: ` }), h('b', { texto: v }));
  // versão gratuita do Ervo (código aberto): nada a assinar
  if (a.gratuito) return h('section.cartao', {}, h('h2', { texto: 'Assinatura' }), linha('Situação', 'Gratuita'),
    h('p.sub.mini', { texto: 'Esta instalação do Ervo é gratuita: todos os recursos liberados, sem prazo e sem limite de equipe.' }));
  return h('section.cartao', {},
    h('h2', { texto: 'Assinatura' }),
    linha('Situação', a.situacao === 'carencia' ? 'Vencida (período de tolerância)' : { teste: 'Teste grátis', ativa: 'Ativa', cortesia: 'Cortesia', vencida: 'Vencida', cancelada: 'Cancelada' }[a.situacao] || a.situacao),
    a.plano ? linha('Plano', a.plano) : null,
    a.beta ? linha('Teste', 'gratuito, sem prazo') : null,
    a.vence_em ? linha(a.em_teste ? 'Teste até' : 'Pago até', `${dataBR(a.vence_em)}${a.dias_restantes >= 0 ? ` (${textoPrazo(a.dias_restantes)})` : ''}`) : null,
    ehAdmin() ? h('a.btn.btn-mini', { href: '#/planos', texto: 'Ver planos' }) : h('p.sub.mini', { texto: 'A nutricionista responsável pela conta escolhe o plano em Planos.' }));
}

// campo de senha com botão de mostrar/ocultar
function campoSenha(nome, rotulo, auto = 'current-password') {
  const input = h('input', { type: 'password', name: nome, autocomplete: auto, required: true, minlength: 8, maxlength: 200 });
  const ver = h('button.icone-btn.ver-senha', { type: 'button', 'aria-label': 'Mostrar senha', title: 'Mostrar senha' }, icone('olho', 16));
  ver.addEventListener('click', () => {
    const mostrar = input.type === 'password';
    input.type = mostrar ? 'text' : 'password';
    ver.setAttribute('aria-label', mostrar ? 'Ocultar senha' : 'Mostrar senha');
  });
  return h('label', {}, rotulo, h('span.campo-senha', {}, input, ver));
}

// ---------- Minha conta ----------

async function telaMinhaConta() {
  const vez = vezDaTela;
  const { usuario, conta } = SESSAO;
  const provisoria = usuario.trocar_senha;

  const formPerfil = h('form.cartao', { novalidate: true },
    h('h2', { texto: 'Dados' }),
    h('div.campos', {},
      h('label', {}, 'Seu nome', h('input', { name: 'nome', value: usuario.nome, required: true, maxlength: 120 })),
      h('label', {}, 'E-mail de acesso', h('input', { value: usuario.email, disabled: true })),
      ehAdmin() ? h('label.largo', {}, 'Nome do consultório', h('input', { name: 'consultorio', value: conta.nome, maxlength: 120 })) : null,
      h('p.sub.mini.largo', { texto: `Função: ${PAPEIS_ROTULO[usuario.papel]}` })),
    h('div.acoes.fim', {}, h('button.btn.primario', { type: 'submit', texto: 'Salvar dados' })));
  formPerfil.addEventListener('submit', async (e) => {
    e.preventDefault();
    const dados = { nome: formPerfil.elements.nome.value, consultorio: formPerfil.elements.consultorio?.value };
    try {
      await api('PUT', '/api/auth/perfil', dados);
      SESSAO.usuario.nome = dados.nome.trim();
      if (dados.consultorio) SESSAO.conta.nome = dados.consultorio.trim();
      iniciarMenuUsuario();
      aviso('Dados salvos.');
    } catch (err) { aviso(err.message); }
  });

  const erro = h('p.erro', { hidden: true });
  const formSenha = h('form.cartao', { novalidate: true },
    h('h2', { texto: provisoria ? 'Crie a sua senha' : 'Trocar senha' }),
    h('div.campos', {},
      campoSenha('atual', provisoria ? 'Senha provisória' : 'Senha atual'),
      h('div.largo', {}, criarMedidorSenha({ nome: 'nova', rotulo: 'Nova senha' })),
      campoSenha('repetir', 'Repita a nova senha', 'new-password'),
      h('p.sub.mini.largo', { texto: 'Pelo menos 8 caracteres, com letras e números. Ao trocar, os outros aparelhos conectados com a sua conta saem.' })),
    erro,
    h('div.acoes.fim', {}, h('button.btn.primario', { type: 'submit', texto: 'Trocar senha' })));
  formSenha.addEventListener('submit', async (e) => {
    e.preventDefault();
    erro.hidden = true;
    const el = formSenha.elements;
    if (el.nova.value !== el.repetir.value) { erro.textContent = 'As duas senhas novas não são iguais.'; erro.hidden = false; return; }
    try {
      await api('POST', '/api/auth/senha', { atual: el.atual.value, nova: el.nova.value });
      formSenha.reset();
      aviso('Senha trocada.');
      if (provisoria) { SESSAO.usuario.trocar_senha = false; irPara('#/'); }
    } catch (err) { erro.textContent = err.message; erro.hidden = false; }
  });

  if (telaMudou(vez)) return; // a pessoa já foi para outra tela
  app.replaceChildren(
    h('section.cabecalho', {},
      h('div', {}, h('h1', { texto: 'Minha conta' }), h('p.sub', { texto: conta.nome }))),
    provisoria ? h('div.aviso-config.margem-baixo', {}, icone('alerta', 18), h('span', {}, h('b', { texto: 'Bem-vinda! ' }), 'Você entrou com uma senha provisória. Crie a sua senha para continuar.')) : null,
    h('div.grade-config', {}, provisoria ? null : formPerfil, formSenha, provisoria || !ehAdmin() ? null : cartaoAssinatura()),
    h('div.acoes.margem-topo', {}, h('button.btn', { type: 'button', onclick: sair }, 'Sair desta conta')),
  );
  if (provisoria) formSenha.elements.atual.focus();
}

// ---------- Equipe (só a responsável pela conta) ----------

function mostrarSenhaProvisoria(nome, email, senha) {
  const texto = `Acesso ao Ervo\nEndereço: ${location.origin}\nE-mail: ${email}\nSenha provisória: ${senha}\n(no primeiro acesso o sistema pede para criar uma senha nova)`;
  const conteudo = h('div.senha-gerada', {},
    h('p.sub.mini', { texto: 'Acesso criado' }),
    h('h2.titulo-detalhe', { texto: nome }),
    h('p', { texto: 'Anote ou envie para a pessoa. Por segurança, esta senha não aparece de novo — se perder, gere outra.' }),
    h('div.caixa-senha', {}, h('span', { texto: 'E-mail' }), h('b', { texto: email }), h('span', { texto: 'Senha provisória' }), h('code', { texto: senha })),
    h('div.acoes', {},
      h('button.btn.primario', { type: 'button', onclick: async () => {
        // sem HTTPS o navegador não oferece a área de transferência: avisa em vez de dizer que copiou
        try { await navigator.clipboard.writeText(texto); aviso('Dados de acesso copiados.'); } catch { aviso('Não foi possível copiar. Anote os dados acima.'); }
      } }, icone('copiar', 16), 'Copiar dados de acesso'),
      h('button.btn', { type: 'button', 'data-fechar': true, texto: 'Fechar' })));
  abrirGaveta(conteudo);
}

// Financeiro da secretária: a responsável escolhe as partes. O servidor confere a cada pedido (vale na hora).
const PARTES_FINANCEIRO_EQUIPE = [
  ['receitas', 'Receitas', 'Pagamentos dos pacientes, valores a receber e recibos.'],
  ['despesas', 'Despesas', 'Contas da clínica: despesas avulsas e fixas.'],
  ['resumo', 'Resumo do mês', 'Totais, resultado (lucro) e o gráfico dos últimos 12 meses.'],
  ['exportar', 'Exportar planilha', 'Baixar o mês em planilha, só com as partes acima que ela vê.'],
];
function formFinanceiroMembro(membro, aoSalvar) {
  const escolha = { ...membro.financeiro };
  const linhas = PARTES_FINANCEIRO_EQUIPE.map(([k, rotulo, descricao]) => {
    const cb = h('input', { type: 'checkbox', checked: !!escolha[k], role: 'switch', 'aria-checked': String(!!escolha[k]) });
    cb.addEventListener('change', () => { escolha[k] = cb.checked; cb.setAttribute('aria-checked', String(cb.checked)); });
    return h('label.linha-config', {}, h('span.texto-config', {}, h('b', { texto: rotulo }), h('small', { texto: descricao })), h('span.chave-config', {}, cb));
  });
  const erro = h('p.erro', { hidden: true });
  const form = h('form', { novalidate: true },
    h('p.sub.mini', { texto: 'Acesso ao financeiro' }),
    h('h2.titulo-detalhe', { texto: membro.nome }),
    h('p.sub', { texto: 'Escolha o que ela vê no financeiro. Vale na hora; se ela estiver com o sistema aberto, a tela se ajusta ao recarregar.' }),
    h('div.lista-config', {}, linhas),
    erro,
    h('div.acoes.fim', {},
      h('span.espaco'),
      h('button.btn', { type: 'button', 'data-fechar': true, texto: 'Cancelar' }),
      h('button.btn.primario', { type: 'submit', texto: 'Salvar' })));
  const fechar = abrirGaveta(form);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    erro.hidden = true;
    try {
      await api('PUT', `/api/equipe/${membro.id}`, { financeiro: escolha });
      fechar();
      await aoSalvar();
      aviso(`Financeiro de ${membro.nome} atualizado.`);
    } catch (err) { erro.textContent = err.message; erro.hidden = false; }
  });
}

function formMembro(membro, papeis, aoSalvar) {
  const campoNome = h('input', { name: 'nome', value: membro?.nome || '', required: true, maxlength: 120 });
  const campoEmail = h('input', { name: 'email', type: 'email', value: membro?.email || '', required: true, disabled: !!membro, autocomplete: 'off' });
  let papel = membro?.papel || 'secretaria';
  const seg = h('div.segmentado', { role: 'radiogroup', 'aria-label': 'Função' });
  const desenharPapel = () => seg.replaceChildren(...['secretaria', 'nutricionista'].map((k) => h('button', {
    type: 'button', role: 'radio', 'aria-checked': String(papel === k), texto: papeis[k], onclick: () => { papel = k; desenharPapel(); explicar(); },
  })));
  const explicacao = h('p.sub.mini');
  const explicar = () => {
    explicacao.textContent = papel === 'secretaria'
      ? 'Agenda, cadastro dos pacientes (sem informações clínicas), WhatsApp e a parte do financeiro que você liberar (no começo, só receitas e recibos). Não vê anamnese, avaliações, exames, planos, evolução nem prescrições.'
      : 'Acesso clínico completo aos pacientes. Não vê o financeiro e não gerencia a equipe, as configurações nem os dados do consultório.';
  };
  desenharPapel(); explicar();
  const erro = h('p.erro', { hidden: true });
  const form = h('form', { novalidate: true },
    h('p.sub.mini', { texto: membro ? 'Editar acesso' : 'Novo acesso' }),
    h('h2.titulo-detalhe', { texto: membro ? membro.nome : 'Adicionar pessoa à equipe' }),
    h('div.campos', {},
      h('label.largo', {}, 'Nome', campoNome),
      h('label.largo', {}, 'E-mail (usado para entrar)', campoEmail),
      h('div.largo.campo-status', {}, h('span.rotulo-campo', { texto: 'Função' }), seg, explicacao)),
    erro,
    h('div.acoes.fim', {},
      h('span.espaco'),
      h('button.btn', { type: 'button', 'data-fechar': true, texto: 'Cancelar' }),
      h('button.btn.primario', { type: 'submit', texto: membro ? 'Salvar' : 'Criar acesso' })));
  const fechar = abrirGaveta(form);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    erro.hidden = true;
    try {
      const r = membro
        ? await api('PUT', `/api/equipe/${membro.id}`, { nome: campoNome.value, papel })
        : await api('POST', '/api/equipe', { nome: campoNome.value, email: campoEmail.value, papel });
      fechar();
      await aoSalvar();
      if (r?.senha_provisoria) mostrarSenhaProvisoria(r.nome, r.email, r.senha_provisoria);
      else aviso('Acesso atualizado.');
    } catch (err) { erro.textContent = err.message; erro.hidden = false; }
  });
  campoNome.focus();
}

// quantas pessoas ainda cabem no plano (src/vagas.js). No Clínica: vagas de nutricionista (a responsável conta) e de
// secretária separadas, e a vaga extra de nutricionista é contratada em Planos. Nos outros planos: um limite único.
function cartaoVagas(v) {
  if (!v) return null;
  const moeda = (n) => Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const barra = (rotulo, usado, max, extra) => {
    const cheio = max != null && usado >= max;
    return h(`div.vaga-linha${cheio ? '.cheia' : ''}`, {},
      h('div.vaga-topo', {}, h('b', { texto: rotulo }), h('span', { texto: max == null ? `${usado} (sem limite)` : `${usado} de ${max}` })),
      max != null ? h('div.vaga-barra', { role: 'progressbar', 'aria-label': rotulo, 'aria-valuemin': 0, 'aria-valuemax': max, 'aria-valuenow': usado },
        h('span', { style: `width:${Math.min(100, Math.round((usado / Math.max(1, max)) * 100))}%` })) : null,
      extra ? h('small', { texto: extra }) : null);
  };
  if (!v.por_vaga) {
    return h('section.cartao.vagas-equipe', {},
      barra(`Acessos do plano${v.plano ? ` ${v.plano}` : ''}`, v.nutris + v.secretarias, v.acessos_max,
        v.acessos_max != null && v.nutris + v.secretarias >= v.acessos_max ? 'Para adicionar mais pessoas, mude de plano.' : null),
      h('a.btn.btn-mini', { href: '#/planos', texto: v.plano ? 'Ver planos' : 'Escolher um plano' }));
  }
  const extras = v.nutris_extras ? ` (${v.nutris_inclusas} do plano + ${v.nutris_extras} ${v.nutris_extras === 1 ? 'extra' : 'extras'})` : '';
  return h('section.cartao.vagas-equipe', {},
    barra('Nutricionistas', v.nutris, v.nutris_max, `A responsável pela conta conta como uma${extras}.`),
    barra('Secretárias', v.secretarias, v.secretarias_max, 'Sem custo.'),
    h('div.vaga-acao', {},
      h('a.btn.btn-mini', { href: '#/planos' }, icone('mais', 15), `Adicionar vaga de nutricionista · +${moeda(v.preco_nutri_extra || 0)}/mês`),
      v.beta ? h('small.vaga-beta', { texto: 'Por enquanto, vagas extras de nutricionista sem cobrança.' }) : null));
}

async function telaEquipe() {
  const vez = vezDaTela;
  const { usuarios, papeis, vagas } = await api('GET', '/api/equipe');
  const recarregar = () => telaEquipe();
  const quando = (t) => (t ? `${dataBR(t.slice(0, 10))} ${t.slice(11, 16)}` : 'nunca entrou');

  const linhas = usuarios.map((u) => {
    const eu = u.id === SESSAO.usuario.id;
    const acoes = u.papel === 'dono' ? null : menuAcoes([
      { rotulo: 'Editar nome e função', ic: 'editar', acao: () => formMembro(u, papeis, recarregar) },
      u.papel === 'secretaria' ? { rotulo: 'Acesso ao financeiro', ic: 'dinheiro', acao: () => formFinanceiroMembro(u, recarregar) } : null,
      { rotulo: 'Gerar nova senha provisória', ic: 'atualizar', acao: async () => {
        if (!confirm(`Gerar uma nova senha para ${u.nome}? A senha atual deixa de funcionar e a pessoa sai dos aparelhos conectados.`)) return;
        const r = await api('POST', `/api/equipe/${u.id}/redefinir-senha`);
        await recarregar();
        mostrarSenhaProvisoria(u.nome, u.email, r.senha_provisoria);
      } },
      { rotulo: u.ativo ? 'Suspender acesso' : 'Reativar acesso', ic: u.ativo ? 'pausar' : 'reativar', acao: async () => {
        await api('PUT', `/api/equipe/${u.id}`, { ativo: !u.ativo });
        aviso(u.ativo ? `Acesso de ${u.nome} suspenso.` : `Acesso de ${u.nome} reativado.`);
        recarregar();
      } },
      { rotulo: 'Remover da equipe', ic: 'lixeira', perigo: true, acao: async () => {
        if (!confirm(`Remover o acesso de ${u.nome}? Os dados dos pacientes não são apagados.`)) return;
        await api('DELETE', `/api/equipe/${u.id}`);
        aviso('Acesso removido.');
        recarregar();
      } },
    ].filter(Boolean), { rotulo: `Ações para ${u.nome}` });
    // o que a secretária vê no financeiro, para a responsável conferir sem abrir o menu
    const partesFin = PARTES_FINANCEIRO_EQUIPE.filter(([k]) => u.financeiro?.[k]).map(([, rotulo]) => rotulo);
    const resumoFin = u.papel === 'secretaria' ? h('small.financeiro-membro', { texto: `Financeiro: ${partesFin.length ? partesFin.join(', ') : 'sem acesso'}` }) : null;
    return h(`li${u.ativo ? '' : '.suspenso'}`, {},
      h('span.avatar-usuario', { texto: iniciais(u.nome), 'aria-hidden': 'true' }),
      h('div', {},
        h('b', { texto: `${u.nome}${eu ? ' (você)' : ''}` }),
        h('small', { texto: `${u.email} · último acesso: ${quando(u.ultimo_acesso)}` }), resumoFin),
      h(`span.selo-papel.${u.papel}`, { texto: papeis[u.papel] }),
      !u.ativo ? h('span.selo-status.alto', { texto: 'Suspenso' }) : u.trocar_senha ? h('span.selo-status.baixo', { texto: 'Senha provisória' }) : h('span'),
      acoes || h('span'));
  });

  if (telaMudou(vez)) return; // a pessoa já foi para outra tela
  app.replaceChildren(
    h('section.cabecalho', {},
      h('div', {}, h('h1', { texto: 'Equipe e acessos' }), h('p.sub', { texto: 'Cada pessoa entra com o próprio e-mail e senha. O que ela vê depende da função.' })),
      h('div.acoes', {}, h('button.btn.primario', { type: 'button', onclick: () => formMembro(null, papeis, recarregar) }, icone('mais', 17), 'Adicionar pessoa'))),
    cartaoVagas(vagas),
    h('section.cartao', {}, h('ul.lista-equipe', {}, linhas)),
    h('section.cartao.margem-topo.funcoes-equipe', {},
      h('h2', { texto: 'O que cada função acessa' }),
      h('table.tabela-funcoes', {},
        h('thead', {}, h('tr', {}, h('th', { texto: '' }), ...['Responsável', 'Nutricionista', 'Secretária'].map((t) => h('th', { texto: t })))),
        h('tbody', {}, [
          ['Agenda, cadastro e WhatsApp', 1, 1, 1],
          ['Financeiro e recibos', 1, 0, 'Você escolhe'],
          ['Informações clínicas, anamnese, avaliações, exames', 1, 1, 0],
          ['Planos, evolução, prescrições e relatórios', 1, 1, 0],
          ['Excluir pacientes', 1, 1, 0],
          ['Equipe, configurações, dados do consultório, exportar dados', 1, 0, 0],
        ].map(([t, ...v]) => h('tr', {}, h('td', { texto: t }), ...v.map((x) => (typeof x === 'string'
          ? h('td.parcial', { texto: x })
          : h(`td.${x ? 'sim' : 'nao'}`, { texto: x ? '✓' : '—', 'aria-label': x ? 'sim' : 'não' })))))))),
  );
}
