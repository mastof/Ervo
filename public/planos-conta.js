// Tela "Planos" (#/planos, menu da clínica, só a responsável): situação da assinatura, escolha do plano
// (Básico/Plus, mensal ou anual), cupom e o pagamento online pela Stripe (src/stripe.js): cartão com renovação
// automática ou Pix por período, na página da própria Stripe. Quem paga no cartão gerencia cartão e faturas no
// Portal da Stripe e troca de plano aqui. Sem a Stripe ligada no servidor, a área de pagamento mostra "em breve".
// A volta da Stripe (?pagamento=ok) só avisa e espera: quem ativa o plano é o webhook, no servidor.

const estadoPlanosConta = { periodo: null, escolhido: null, cupom: null, nutris: null };
// Clínica fora de venda: o card mostra estes valores como simulador (os mesmos da migração 037)
const CLINICA_EM_BREVE = { nome: 'Clínica', preco: 129.9, dias: 30, nutris_inclusas: 2, preco_nutri_extra: 29.9, secretarias_max: 2, recursos: { site: true, portal: true, pdf_cor: true, pdf_sem_marca: true } };
const WHATSAPP_MES = 29.9; // adicional do WhatsApp automático (em breve)
// cards no mesmo molde dos planos da página inicial (public/site.js): ícone, nome, descrição, preço, "ou R$/ano",
// os diferenciais com estrela e o que vem em todo plano com o check
const ICONES_PLANO = { 'Básico': 'paciente', Plus: 'consultorio', 'Clínica': 'familia' };
const RECURSOS_PLANO = ['Anamnese, antropometria e exames', 'Plano alimentar com a TACO e modelos', 'Agenda de consultas', 'Relatórios em PDF com a sua marca', 'Financeiro do consultório'];
const EXTRAS_PLANO = { pdf_cor: 'PDF com a cor do seu consultório', pdf_sem_marca: 'PDF sem a marca do Ervo', site: 'Página própria do consultório (seunome.ervo.com.br)', portal: 'Área do paciente: evolução, plano e consultas' };
const DESCRICAO_CLINICA = 'Para consultórios com mais nutricionistas: página própria do consultório e área do paciente.';
let cssPagamento = null;
const carregarCssPagamento = () => (cssPagamento ??= new Promise((ok) => {
  const l = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: 'pagamento.css' });
  l.onload = ok; l.onerror = ok; document.head.append(l);
}));

async function telaPlanosConta() {
  const vez = vezDaTela;
  const [d] = await Promise.all([api('GET', '/api/assinatura'), carregarCssPagamento()]);
  if (telaMudou(vez)) return; // a pessoa já foi para outra tela
  if (d.situacao) SESSAO.assinatura = { ...SESSAO.assinatura, ...d.situacao };

  const brl = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const dataCurtaBR = (iso) => (iso ? new Date(`${String(iso).slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR') : '—');
  const anual = (p) => p.dias >= 360;
  const atual = d.plano_atual;
  if (!estadoPlanosConta.periodo) estadoPlanosConta.periodo = atual && atual.dias >= 360 ? 'anual' : 'mensal';

  // um cartão por nome de plano (Básico, Plus…), com a versão mensal e a anual
  const grupos = [];
  for (const p of d.planos) {
    let g = grupos.find((x) => x.nome === p.nome);
    if (!g) grupos.push(g = { nome: p.nome, mensal: null, anual: null });
    g[anual(p) ? 'anual' : 'mensal'] = p;
  }
  const temAnual = grupos.some((g) => g.anual);
  const daVez = (g) => g[estadoPlanosConta.periodo] || g.mensal || g.anual;
  if (!estadoPlanosConta.escolhido || !d.planos.some((p) => p.id === estadoPlanosConta.escolhido)) {
    estadoPlanosConta.escolhido = atual && d.planos.some((p) => p.id === atual.id) ? atual.id : daVez(grupos[0])?.id;
  }
  const escolhido = () => d.planos.find((p) => p.id === estadoPlanosConta.escolhido);
  const podeMarcar = d.pode_escolher || d.pode_pagar || d.pode_trocar;

  const sit = d.situacao;
  const rotuloSituacao = { teste: 'Teste grátis', ativa: 'Ativa', cortesia: sit.gratuito ? 'Gratuita' : 'Cortesia', carencia: 'Vencida (tolerância)', vencida: 'Vencida', cancelada: 'Cancelada', bloqueada: 'Bloqueada' }[sit.situacao] || sit.rotulo;
  const prazo = sit.beta ? 'Sem prazo: uso gratuito' : sit.vence_em ? `${sit.em_teste ? 'Teste até' : 'Pago até'} ${dataCurtaBR(sit.vence_em)}${sit.dias_restantes >= 0 ? ` · ${sit.dias_restantes === 0 ? 'termina hoje' : `${sit.dias_restantes} ${sit.dias_restantes === 1 ? 'dia' : 'dias'}`}` : ''}` : '';


  // ---------- cartões dos planos ----------
  const grade = h('div.pl-grade', { role: 'radiogroup', 'aria-label': 'Planos' });
  const temClinica = d.planos.some((p) => p.nutris_inclusas != null);
  const extrasDe = (p) => Object.entries(EXTRAS_PLANO).filter(([k]) => p.recursos?.[k]).map(([, t]) => t);
  // "Mais popular": o plano com mais diferenciais, como na página inicial (só entre os que não são o Clínica)
  const qtdExtras = (g) => extrasDe(g.mensal || g.anual).length;
  const normais = grupos.filter((g) => (g.mensal || g.anual).nutris_inclusas == null);
  const popular = normais.length > 1 ? normais.reduce((a, b) => (qtdExtras(b) > qtdExtras(a) ? b : a)) : null;
  const desenharGrade = () => {
    grade.replaceChildren(...grupos.map((g) => {
      const p = daVez(g);
      if (p.nutris_inclusas != null) return cardClinica(g, p);
      const acessos = p.max_usuarios ? `Até ${p.max_usuarios} ${p.max_usuarios === 1 ? 'acesso' : 'acessos'}${p.max_usuarios === 2 ? ' (você + secretária)' : ''}` : 'Acessos ilimitados para a equipe';
      return cardPlano({
        g, p, nome: g.nome, icone: ICONES_PLANO[g.nome] || 'paciente', descricao: p.descricao || 'Todos os recursos do Ervo.',
        valor: p.preco, popular: g === popular && qtdExtras(g) > 0,
        lista: [[acessos, false], ...extrasDe(p).map((t) => [t, true]), ...RECURSOS_PLANO.map((t) => [t, false])],
      });
    }),
    temClinica ? null : cardClinica(null, CLINICA_EM_BREVE));
  };

  // Card no molde dos planos da página inicial. O card inteiro escolhe o plano; o botão faz o mesmo e leva ao resumo.
  // valor: o preço do período escolhido (mensal ou anual); a linha de baixo mostra o outro período, como no site.
  function cardPlano({ g, p, nome, icone: ic, descricao, valor, lista, meio = [], popular = false, simulador = false }) {
    const ehAtual = !simulador && atual && (g?.mensal?.id === atual.id || g?.anual?.id === atual.id);
    const marcado = !simulador && p.id === estadoPlanosConta.escolhido;
    const pode = !simulador && podeMarcar;
    const escolher = (rolar) => {
      if (!pode) return;
      estadoPlanosConta.escolhido = p.id; desenharGrade(); desenharResumo(); desenharPagamento();
      if (rolar) document.querySelector('.pl-fim')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    const [inteiro, centavos] = brl(valor).replace('R$', '').trim().split(',');
    const mensal = g?.mensal, anualP = g?.anual;
    const outra = anual(p)
      ? h('p.pl-cobranca', {}, `equivale a ${brl(valor / 12)}/mês`, mensal ? h('span.pl-economia', { texto: '2 meses grátis' }) : null)
      : anualP ? h('p.pl-cobranca', {}, `ou ${brl(anualP.preco * (valor / p.preco))}/ano`, h('span.pl-economia', { texto: '2 meses grátis' }))
        : h('p.pl-cobranca', { texto: 'Cobrado todo mês' });
    const selo = ehAtual ? 'Plano atual' : simulador ? 'Em breve' : popular ? 'Mais popular' : null;
    const textoBotao = simulador ? 'Em breve' : ehAtual ? 'Plano atual' : marcado ? 'Plano escolhido' : 'Escolher plano';
    const botao = h(`button.btn.pl-cta${popular || marcado ? '.cheio' : ''}`, { type: 'button', texto: textoBotao, disabled: !pode || ehAtual,
      onclick: (e) => { e.stopPropagation(); escolher(true); } });
    const card = h(`div.pl-plano${popular ? '.pl-destaque' : ''}${marcado ? '.marcado' : ''}${simulador ? '.pl-breve' : ''}`, {
      role: simulador ? null : 'radio', 'aria-checked': simulador ? null : String(marcado), 'aria-label': `Plano ${nome}${simulador ? ', em breve' : ''}`,
      tabindex: pode ? 0 : null,
      onclick: () => escolher(false),
      onkeydown: (e) => { if (e.target === card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); escolher(false); } },
    },
    selo ? h(`span.pl-selo-topo${simulador ? '.breve' : ehAtual ? '.atual' : ''}`, { texto: selo }) : null,
    h('div.pl-cabeca', {},
      h('span.pl-icone', { 'aria-hidden': 'true' }, icone(ic, 22)),
      h('b.pl-nome', { texto: nome }),
      h('p.pl-desc', { texto: descricao })),
    h('div.pl-preco', {},
      h('span.pl-rs', { texto: 'R$' }),
      h('b', { texto: centavos && centavos !== '00' ? `${inteiro},${centavos}` : inteiro }),
      h('span.pl-periodo-txt', { texto: anual(p) ? '/ano' : '/mês' })),
    outra,
    ...meio,
    h('ul.pl-lista', {}, lista.map(([t, extra]) => h(`li${extra ? '.extra' : ''}`, { texto: t }))),
    botao);
    return card;
  }

  // ---------- card do Clínica: só os preços; o número de nutricionistas e o WhatsApp ficam no checkout ----------
  function cardClinica(g, p) {
    const simulador = !g;
    const inclusas = p.nutris_inclusas || 2;
    return cardPlano({
      g, p, simulador, nome: g?.nome || 'Clínica', icone: ICONES_PLANO['Clínica'], descricao: p.descricao || DESCRICAO_CLINICA,
      valor: p.preco,
      lista: [
        [`${inclusas} nutricionistas incluídas (você conta)`, false],
        [p.secretarias_max != null ? `Até ${p.secretarias_max} secretárias, sem custo` : 'Secretárias sem custo', false],
        ...Object.entries(EXTRAS_PLANO).filter(([k]) => p.recursos?.[k]).map(([, t]) => [t, true]),
        ...RECURSOS_PLANO.map((t) => [t, false])],
      meio: [h('p.pl-vaga-extra', { texto: `+ ${brl(Number(p.preco_nutri_extra || 0))}/mês por nutricionista adicional` })],
    });
  }

  // ---------- adicionais do checkout: nutricionistas a mais (planos com vagas, o Clínica) e WhatsApp (em breve) ----------
  // Quem já está no Clínica ajusta as vagas aqui (/api/assinatura/vagas, com prévia); quem escolhe o Clínica leva o N no
  // pagamento ({ vagas }). No anual, a vaga tem o mesmo desconto do plano anual.
  const grupoDe = (p) => grupos.find((g) => g.mensal?.id === p.id || g.anual?.id === p.id);
  const vagasDo = (p) => {
    if (!p || p.nutris_inclusas == null) return null;
    const g = grupoDe(p);
    const inclusas = p.nutris_inclusas;
    const extraMes = Number(p.preco_nutri_extra || 0);
    const ehAtual = atual && g && (g.mensal?.id === atual.id || g.anual?.id === atual.id);
    const v = ehAtual ? d.vagas : null;
    const contratadas = v ? inclusas + (v.proximas ?? v.extras) : inclusas;
    if (estadoPlanosConta.nutris == null || estadoPlanosConta.nutris < inclusas) estadoPlanosConta.nutris = contratadas;
    const nutris = estadoPlanosConta.nutris;
    const fatorAnual = anual(p) && g?.mensal ? p.preco / (g.mensal.preco * 12) : 1;
    const precoVaga = anual(p) ? (v?.preco_periodo ?? extraMes * 12 * fatorAnual) : extraMes;
    return { inclusas, v, contratadas, nutris, extras: nutris - inclusas, precoVaga };
  };
  const adicionais = h('div.pl-adicionais');
  const desenharAdicionais = () => {
    const p = escolhido();
    const vg = vagasDo(p);
    const partes = [h('h3.pl-sub', { texto: 'Adicionais' })];
    if (vg) {
      const mudar = (delta) => () => {
        estadoPlanosConta.nutris = Math.max(vg.inclusas, Math.min(vg.inclusas + 50, vg.nutris + delta));
        desenharResumo(); desenharPagamento();
      };
      const stepper = h('div.pl-stepper', { role: 'group', 'aria-label': 'Nutricionistas' },
        h('button', { type: 'button', 'aria-label': 'Uma nutricionista a menos', texto: '−', disabled: vg.nutris <= vg.inclusas, onclick: mudar(-1) }),
        h('output', { 'aria-live': 'polite', texto: String(vg.nutris) }),
        h('button', { type: 'button', 'aria-label': 'Uma nutricionista a mais', texto: '+', disabled: vg.nutris >= vg.inclusas + 50, onclick: mudar(1) }));
      partes.push(h('div.pl-opcao.pl-opcao-nutris', {},
        h('span.pl-opcao-texto', {}, h('b', { texto: 'Nutricionistas' }),
          h('small', { texto: `${vg.inclusas} incluídas (você conta) · ${d.beta ? 'nutricionista a mais sem custo por enquanto' : `+${brl(vg.precoVaga)}${anual(p) ? '/ano' : '/mês'} por nutricionista a mais`}` })),
        stepper));
      // quem já está no Clínica: o N muda as vagas contratadas (fora do BETA, com prévia e confirmação na Stripe)
      if (vg.v && vg.nutris !== vg.contratadas) {
        if (d.beta) partes.push(h('p.pl-clinica-nota', { texto: 'Por enquanto as vagas a mais são liberadas sem custo: é só adicionar a pessoa em Equipe.' }));
        else if (vg.v.pode_contratar) {
          const salvar = h('button.btn.primario.btn-mini', { type: 'button', texto: `Atualizar para ${vg.nutris} nutricionistas` });
          salvar.addEventListener('click', async () => {
            salvar.disabled = true;
            let previa = '';
            try { previa = (await api('POST', '/api/assinatura/vagas', { quantidade: vg.extras, previa: true })).mensagem || ''; } catch (err) { aviso(err.message); salvar.disabled = false; return; }
            salvar.disabled = false;
            if (!confirm(`Ficar com ${vg.nutris} nutricionistas (${vg.extras} a mais que as incluídas)?\n\n${previa}`)) return;
            abrirStripe('/api/assinatura/vagas', { quantidade: vg.extras }, salvar);
          });
          partes.push(salvar);
        } else partes.push(h('p.pl-clinica-nota', { texto: sit.situacao === 'cortesia' ? 'Conta cortesia: as vagas são combinadas com o suporte.' : 'Para contratar vagas, o pagamento online precisa estar liberado.' }));
      }
    }
    // WhatsApp automático: ainda não contratável (o serviço está desligado no servidor)
    partes.push(h('div.pl-opcao.pl-addon.em-breve', { 'aria-disabled': 'true' },
      h('span.pl-chave', { role: 'switch', 'aria-checked': 'false', 'aria-disabled': 'true', 'aria-label': 'WhatsApp automático, em breve' }),
      h('span.pl-opcao-texto', {}, h('b', {}, 'WhatsApp automático ', h('span.pl-selo.breve', { texto: 'Em breve' })), h('small', { texto: 'Lembretes de consulta e respostas automáticas' })),
      h('span.pl-addon-preco', {}, h('b', { texto: `+${brl(WHATSAPP_MES)}` }), h('small', { texto: '/mês' }))));
    adicionais.replaceChildren(...partes);
  };

  // ---------- período ----------
  const botaoPeriodo = (k, t) => h('button', {
    type: 'button', role: 'radio', 'aria-checked': String(estadoPlanosConta.periodo === k),
    onclick: () => {
      estadoPlanosConta.periodo = k;
      const nome = escolhido()?.nome;
      const g = grupos.find((x) => x.nome === nome);
      if (g && podeMarcar) estadoPlanosConta.escolhido = daVez(g).id;
      periodo.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.k === estadoPlanosConta.periodo)));
      desenharGrade(); desenharResumo(); desenharPagamento();
    },
    'data-k': k,
  }, t);
  const periodo = h('div.segmentado.pl-periodo', { role: 'radiogroup', 'aria-label': 'Período de cobrança' },
    botaoPeriodo('mensal', 'Mensal'), temAnual ? botaoPeriodo('anual', 'Anual · 2 meses grátis') : null);

  // ---------- cupom ----------
  const campoCupom = h('input', { id: 'pl-cupom', maxlength: 40, placeholder: 'Digite o cupom', autocomplete: 'off', spellcheck: 'false', style: 'text-transform:uppercase' });
  const msgCupom = h('small.pl-msg', { 'aria-live': 'polite' });
  const aplicar = h('button.btn', { type: 'button', texto: 'Aplicar', disabled: !(d.pode_escolher || d.pode_pagar) });
  aplicar.addEventListener('click', async () => {
    const c = campoCupom.value.trim();
    if (!c) { msgCupom.textContent = 'Digite o código do cupom.'; return; }
    aplicar.disabled = true;
    try {
      const r = await fetch(`/api/auth/cupom/${encodeURIComponent(c)}`, { cache: 'no-store' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { estadoPlanosConta.cupom = null; msgCupom.className = 'pl-msg erro'; msgCupom.textContent = j.erro || 'Cupom inválido.'; }
      else { estadoPlanosConta.cupom = j; msgCupom.className = 'pl-msg ok'; msgCupom.textContent = `✓ ${j.beneficio}`; }
    } catch { msgCupom.textContent = 'Sem conexão. Tente de novo.'; }
    aplicar.disabled = false;
    desenharResumo();
  });
  campoCupom.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); aplicar.click(); } });
  if (estadoPlanosConta.cupom) { campoCupom.value = estadoPlanosConta.cupom.codigo; msgCupom.className = 'pl-msg ok'; msgCupom.textContent = `✓ ${estadoPlanosConta.cupom.beneficio}`; }

  // ---------- resumo + pagamento ----------
  const resumo = h('dl.pl-resumo');
  const desenharResumo = () => {
    const p = escolhido();
    desenharAdicionais();
    if (!p) { resumo.replaceChildren(); return; }
    const vg = vagasDo(p);
    // fase BETA: o servidor cobra só o plano (vaga sem custo enquanto ela durar): a tela não pode somar as vagas
    const valorVagas = vg && vg.extras > 0 && !d.beta ? vg.extras * vg.precoVaga : 0;
    const cu = estadoPlanosConta.cupom || d.cupom;
    let desconto = 0;
    if (cu?.tipo === 'percentual') desconto = Math.round(p.preco * cu.valor) / 100;
    if (cu?.tipo === 'valor') desconto = Math.min(p.preco, Number(cu.valor));
    const linha = (t, v, cls = '') => h(`div${cls}`, {}, h('dt', { texto: t }), h('dd', { texto: v }));
    // no meio de um período pago no Pix: subir agora custa só a diferença (o resto do resumo é o próximo período)
    const dif = d.diferencas?.[p.id];
    if (dif && d.formas?.pix) {
      resumo.replaceChildren(
        linha('Plano', `${p.nome} · ${anual(p) ? 'anual' : 'mensal'}`),
        linha('Subir agora', dif.gratis ? 'sem cobrança' : brl(dif.valor), '.total'),
        linha('Pelo período', `${dif.dias} dia${dif.dias === 1 ? '' : 's'} que faltam (até ${dataCurtaBR(sit.vence_em)})`),
        linha('Depois', `${brl(p.preco)}${anual(p) ? '/ano' : '/mês'} ao renovar`));
      return;
    }
    resumo.replaceChildren(
      linha('Plano', `${p.nome} · ${anual(p) ? 'anual' : 'mensal'}`),
      linha('Valor', `${brl(p.preco)}${anual(p) ? '/ano' : '/mês'}`),
      vg && vg.extras > 0 ? linha(`${vg.extras} nutricionista${vg.extras === 1 ? '' : 's'} a mais`, d.beta ? 'sem custo por enquanto' : `+ ${brl(valorVagas)}${anual(p) ? '/ano' : '/mês'}`) : null,
      desconto ? linha(`Cupom ${cu.codigo}`, `− ${brl(desconto)}`, '.desconto') : (cu?.tipo === 'dias' ? linha(`Cupom ${cu.codigo}`, cu.beneficio) : null),
      linha('Primeira cobrança', brl(Math.max(0, p.preco - desconto) + valorVagas), '.total'),
      linha('Quando', d.pagamento_online
        ? (sit.em_teste && sit.vence_em ? `Cartão: no fim do teste, em ${dataCurtaBR(sit.vence_em)} · Pix: ao pagar` : 'Ao pagar (cartão ou Pix)')
        : (sit.em_teste && sit.vence_em ? `Depois do teste, em ${dataCurtaBR(sit.vence_em)}` : 'Ao confirmar o pagamento')));
  };

  const textoConfirmar = d.pagamento_online ? 'Usar no teste, pagar depois' : 'Confirmar plano';
  const confirmar = h(`button.btn${d.pagamento_online ? '' : '.primario'}.pl-confirmar`, { type: 'button', texto: textoConfirmar, disabled: !d.pode_escolher, hidden: d.pagamento_online && !(d.pode_escolher && sit.em_teste) });
  confirmar.addEventListener('click', async () => {
    const p = escolhido();
    if (!p || confirmar.disabled) return;
    confirmar.disabled = true;
    confirmar.textContent = 'Salvando…';
    try {
      const novo = await api('POST', '/api/assinatura/plano', { plano_id: p.id, cupom: estadoPlanosConta.cupom?.codigo || '' });
      if (novo.situacao) SESSAO.assinatura = { ...SESSAO.assinatura, ...novo.situacao };
      estadoPlanosConta.cupom = null;
      aviso(`Plano ${p.nome} (${anual(p) ? 'anual' : 'mensal'}) escolhido.`);
      telaPlanosConta();
    } catch (e) {
      aviso(e.message);
      confirmar.disabled = false;
      confirmar.textContent = textoConfirmar;
    }
  });

  const suporte = typeof contatoSuporte === 'function' ? contatoSuporte() : null;
  const pagamento = h('section.cartao.pl-pagamento');
  // abre a página da Stripe (pagamento ou portal); o endereço vem do servidor
  const abrirStripe = async (rota, corpo, botao) => {
    const texto = botao.textContent;
    botao.disabled = true; botao.textContent = 'Abrindo a Stripe…';
    try {
      const r = await api('POST', rota, corpo);
      if (r.url && /^https?:\/\//.test(r.url)) { location.href = r.url; return; }
      if (r.situacao) { aviso(r.aviso || 'Plano trocado.'); telaPlanosConta(); return; }
    } catch (e) { aviso(e.message); }
    botao.disabled = false; botao.textContent = texto;
  };
  const STATUS_CARTAO = {
    trialing: 'Cartão cadastrado. A primeira cobrança é no fim do teste grátis.',
    active: 'Renovação automática no cartão.',
    past_due: 'O último pagamento no cartão foi recusado. Atualize o cartão para não perder o acesso.',
    unpaid: 'Pagamento pendente no cartão. Atualize o cartão para não perder o acesso.',
    incomplete: 'Confirmando o cartão com a Stripe…',
  };
  function desenharPagamento() {
    const p = escolhido();
    // sem pagamento online (sem chaves, ou a Stripe ainda analisando a conta): "em breve", menos para quem já paga no cartão.
    // Na fase BETA o pagamento fica liberado para quem quiser (decisão do usuário em 16/10/2026)
    if (!d.pagamento_online && !d.cartao && !d.portal) {
      pagamento.replaceChildren(h('h2', { texto: 'Pagamento' }),
        h('div.pl-formas', { 'aria-label': 'Formas de pagamento' }, ['PIX', 'Cartão de crédito'].map((t) => h('span', { texto: t }))),
        // o aviso "gratuito para testes" já está no topo da tela: aqui só o que muda no pagamento
        h('p.pl-breve', { texto: 'O pagamento online ainda está sendo liberado.' }),
        suporte ? h('p.sub.mini', {}, 'Dúvidas: ', suporte) : null);
      return;
    }
    const partes = [h('h2', { texto: 'Pagamento' })];
    if (d.cartao) {
      // já paga no cartão: situação, portal (cartão, faturas, cancelar) e troca de plano
      partes.push(h(`p.pl-status-cartao${['past_due', 'unpaid'].includes(d.cartao.status) ? '.erro' : ''}`, {
        texto: d.cartao.cancela_no_fim ? `Renovação cancelada: a conta segue até ${dataCurtaBR(sit.vence_em)} e depois não é cobrada.` : STATUS_CARTAO[d.cartao.status] || 'Assinatura no cartão.' }));
      const portal = h('button.btn', { type: 'button', texto: 'Cartão, faturas e cancelamento' });
      portal.addEventListener('click', () => abrirStripe('/api/assinatura/portal', {}, portal));
      partes.push(portal);
      if (d.pode_trocar && p && p.id !== atual?.id) {
        const trocarPlano = h('button.btn.primario', { type: 'button', texto: `Trocar para ${p.nome} ${anual(p) ? 'anual' : 'mensal'}` });
        trocarPlano.addEventListener('click', async () => {
          // antes de confirmar, quanto se paga AGORA (subir: só a diferença; descer: nada, vale na renovação)
          trocarPlano.disabled = true;
          let previa = '';
          try { previa = (await api('POST', '/api/assinatura/previa', { plano_id: p.id })).mensagem || ''; } catch (e) { aviso(e.message); trocarPlano.disabled = false; return; }
          trocarPlano.disabled = false;
          if (!confirm(`Trocar para o plano ${p.nome} (${anual(p) ? 'anual' : 'mensal'})?

${previa}`)) return;
          abrirStripe('/api/assinatura/trocar', { plano_id: p.id }, trocarPlano);
        });
        partes.push(trocarPlano);
      }
    } else if (d.pode_pagar && d.pagamento_online && p) {
      const cupom = estadoPlanosConta.cupom?.codigo || '';
      // card do Clínica: nutricionistas além das incluídas vão no mesmo pagamento (o servidor valida e, no BETA, não cobra)
      const vagas = p.nutris_inclusas != null ? Math.max(0, (estadoPlanosConta.nutris ?? p.nutris_inclusas) - p.nutris_inclusas) : undefined;
      const cartao = h('button.btn.primario.pl-pagar', { type: 'button' }, h('b', { texto: 'Assinar com cartão' }),
        h('small', { texto: d.primeira_cobranca_cartao ? `Renova sozinho. Primeira cobrança em ${dataCurtaBR(d.primeira_cobranca_cartao)}, quando acabar o que já vale.` : 'Renova sozinho a cada período. A primeira cobrança é ao assinar.' }));
      cartao.addEventListener('click', () => abrirStripe('/api/assinatura/pagar', { plano_id: p.id, forma: 'cartao', cupom, vagas }, cartao));
      const pix = h('button.btn.pl-pagar', { type: 'button' }, h('b', { texto: 'Pagar com Pix' }),
        h('small', { texto: `Paga ${anual(p) ? '1 ano' : `${p.dias} dias`} de uma vez. Para renovar, paga de novo (avisamos antes de vencer).` }));
      pix.addEventListener('click', () => abrirStripe('/api/assinatura/pagar', { plano_id: p.id, forma: 'pix', cupom, vagas }, pix));
      // no meio de um período pago no Pix, subir para um plano mais caro paga só a diferença dos dias que faltam
      const dif = d.diferencas?.[p.id];
      if (dif && d.formas?.pix) {
        const subir = h('button.btn.primario.pl-pagar.pl-subir', { type: 'button' }, h('b', { texto: `Subir agora para ${p.nome}` }),
          h('small', { texto: dif.gratis ? 'Sem cobrança: a diferença dá menos de R$ 0,50.' : `Paga só a diferença: ${brl(dif.valor)} por ${dif.dias} dia${dif.dias === 1 ? '' : 's'}. O vencimento continua em ${dataCurtaBR(sit.vence_em)}.` }));
        subir.addEventListener('click', () => {
          if (!confirm(dif.gratis ? `Trocar para o plano ${p.nome} agora, sem cobrança?` : `Subir para o plano ${p.nome} agora?

Você paga ${brl(dif.valor)} no Pix: só a diferença dos ${dif.dias} dias que faltam. O vencimento não muda.`)) return;
          abrirStripe('/api/assinatura/subir', { plano_id: p.id }, subir);
        });
        partes.push(h('div.pl-botoes-pagar', {}, subir));
      }
      partes.push(h('div.pl-botoes-pagar', {}, d.formas?.cartao ? cartao : null, d.formas?.pix ? pix : null),
        h('p.sub.mini', { texto: 'O pagamento é feito na página segura da Stripe. O Ervo não vê nem guarda os dados do seu cartão.' }));
    } else if (sit.situacao === 'cortesia') {
      partes.push(h('p.pl-breve', { texto: 'Sua conta é cortesia: não há o que pagar.' }));
    }
    if (d.portal && !d.cartao) {
      const faturas = h('button.btn.btn-mini', { type: 'button', texto: 'Ver recibos dos pagamentos' });
      faturas.addEventListener('click', () => abrirStripe('/api/assinatura/portal', {}, faturas));
      partes.push(faturas);
    }
    if (suporte) partes.push(h('p.sub.mini', {}, 'Dúvidas: ', suporte));
    pagamento.replaceChildren(...partes);
  }

  // volta da página da Stripe: avisa e espera o webhook confirmar (a situação só muda pelo servidor)
  const retorno = new URLSearchParams(location.search).get('pagamento');
  if (retorno) {
    history.replaceState(null, '', `${location.pathname}${location.hash}`);
    if (retorno === 'cancelado') aviso('Pagamento não concluído. Nada foi cobrado.');
    else {
      aviso('Pagamento enviado. Assim que a Stripe confirmar, o plano é ativado aqui (alguns segundos).');
      const antes = JSON.stringify([sit.vence_em, sit.situacao, d.cartao]);
      let tentativas = 0;
      const espera = setInterval(async () => {
        tentativas++;
        const r = await api('GET', '/api/assinatura').catch(() => null);
        if (r && JSON.stringify([r.situacao.vence_em, r.situacao.situacao, r.cartao]) !== antes) {
          clearInterval(espera);
          aviso('Pagamento confirmado. Obrigado!');
          if (rotaAtual() === '#/planos') telaPlanosConta();
        } else if (tentativas >= 20 || rotaAtual() !== '#/planos') clearInterval(espera);
      }, 3000);
    }
  }

  app.replaceChildren(
    h('section.cabecalho', {}, h('div', {},
      h('h1', { texto: 'Planos' }),
      h('p.sub', { texto: 'Escolha o plano do seu consultório. Dá para trocar durante o teste grátis.' }))),
    // aviso da fase BETA (a palavra BETA não aparece mais, pedido do usuário em 16/10/2026): gratuito e sem vencimento;
    // com o pagamento online liberado, quem quiser já pode assinar
    (d.beta || !d.pagamento_online) && !d.cartao && sit.situacao !== 'cortesia'
      ? h('p.pl-beta', {}, h('span', {}, h('b', { texto: 'Gratuito para testes.' }),
        d.pagamento_online ? ' Por enquanto a sua conta não vence. Se quiser, você já pode assinar no cartão ou no Pix.'
          : ' Os pagamentos online ainda estão sendo liberados: por enquanto, nada é cobrado.'))
      : null,
    h('section.cartao.pl-situacao', {},
      h('div', {},
        h('span.sub.mini', { texto: 'Seu plano' }),
        h('b.pl-atual', { texto: atual ? `${atual.nome} · ${atual.dias >= 360 ? 'anual' : 'mensal'}` : 'Nenhum plano escolhido' })),
      h(`span.selo-situacao.${sit.situacao === 'ativa' || sit.situacao === 'cortesia' || sit.situacao === 'teste' ? 'ativo' : 'inativo'}`, { texto: rotuloSituacao }),
      prazo ? h('span.sub', { texto: prazo }) : null,
      d.cupom ? h('span.sub', { texto: `Cupom ${d.cupom.codigo}: ${d.cupom.beneficio}` }) : null,
      // plano já pago que entra depois do período atual (Pix) ou na primeira cobrança do cartão
      d.plano_proximo ? h('span.sub.pl-proximo', { texto: `Depois: ${d.plano_proximo.nome}${d.plano_proximo.em ? ` a partir de ${dataCurtaBR(d.plano_proximo.em)}` : ' na primeira cobrança do cartão'}` }) : null),
    podeMarcar ? null : h('p.aviso-construcao', { texto: sit.situacao === 'cortesia' ? 'Sua conta é cortesia: todos os recursos estão liberados, sem cobrança.' : 'Com a assinatura já paga, a troca de plano é feita com o suporte. O pagamento online chega em breve.' }),
    periodo,
    grade,
    // checkout: à esquerda o resumo do pedido (com o cupom dentro, recolhido), à direita o pagamento
    h('div.pl-fim', {},
      h('section.cartao.pl-cupom', {},
        h('h2', { texto: 'Resumo do pedido' }),
        adicionais,
        h('h3.pl-sub', { texto: 'Valores' }),
        resumo,
        h('details.pl-cupom-abre', { open: estadoPlanosConta.cupom ? true : undefined },
          h('summary', { texto: 'Tem um cupom de desconto?' }),
          h('div.pl-linha-cupom', {}, h('label', { for: 'pl-cupom', class: 'sub mini', texto: 'Código do cupom' }), h('div.pl-cupom-campo', {}, campoCupom, aplicar), msgCupom)),
        confirmar),
      pagamento),
  );
  desenharGrade();
  desenharResumo();
  desenharPagamento();
}
