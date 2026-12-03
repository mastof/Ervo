// Página de apresentação (site.html): planos vindos do sistema, contatos do suporte e botões de copiar.
(() => {
  const brl = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const el = (tag, attrs = {}, ...filhos) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'texto') e.textContent = v;
      else if (k === 'classe') e.className = v;
      else e.setAttribute(k, v);
    }
    e.append(...filhos.filter((f) => f != null));
    return e;
  };
  const icone = (id) => {
    const span = el('span', { classe: 'icone' });
    span.innerHTML = `<svg><use href="#${id}"/></svg>`;
    return span;
  };
  const periodo = (dias) => (dias >= 360 ? 'ano' : dias >= 170 ? 'semestre' : dias >= 85 ? 'trimestre' : dias >= 28 ? 'mês' : `${dias} dias`);

  // tudo o que vem em qualquer plano (o que muda entre eles é o período e o número de acessos)
  const RECURSOS = [
    'Anamnese, antropometria e exames',
    'Plano alimentar com a TACO e modelos',
    'Agenda de consultas',
    'Relatórios em PDF com a sua marca',
    'Financeiro do consultório',
  ];

  // recursos que só alguns planos têm (Plus: pdf_cor/pdf_sem_marca; Clínica: site/portal)
  const EXTRAS = {
    pdf_cor: 'PDF com a cor do seu consultório',
    pdf_sem_marca: 'PDF sem a marca do Ervo',
    site: 'Página própria do consultório (seunome.ervo.com.br)',
    portal: 'Área do paciente: evolução, plano e consultas',
  };
  const extras = (p) => Object.entries(EXTRAS).filter(([k]) => p.recursos?.[k]).map(([, t]) => t);

  // plano Clínica (antigo Ultra) ainda em construção (fora de venda): cartão "Em breve", sem preço nem botão.
  // Quando o Clínica for ativado no painel, ele vem de /api/auth/planos e este cartão deixa de aparecer.
  const cartaoClinicaEmBreve = () => el('article', { classe: 'plano em-breve', 'aria-label': 'Plano Clínica, em breve' },
    el('span', { classe: 'selo-plano', texto: 'Em breve' }),
    el('header', {},
      icone('i-grupo'),
      el('h3', { texto: 'Clínica' }),
      el('p', { texto: 'Para consultórios com mais nutricionistas: página própria do consultório e área do paciente.' })),
    el('div', { classe: 'preco' }, el('b', { classe: 'breve', texto: 'Em breve' })),
    el('p', { classe: 'cobranca', texto: 'Em construção. O preço sai no lançamento.' }),
    el('ul', {}, ...Object.values(EXTRAS).map((t) => el('li', { classe: 'extra', texto: t })), ...RECURSOS.map((t) => el('li', { texto: t }))),
    el('span', { classe: 'btn desativado', 'aria-disabled': 'true', texto: 'Em breve' }));

  // versão gratuita (código aberto, sem COBRANCA=1 no servidor): um cartão só, sem preço
  const cartaoGratuito = () => el('article', { classe: 'plano destaque', 'aria-label': 'Ervo gratuito' },
    el('span', { classe: 'selo-plano', texto: 'Código aberto' }),
    el('header', {},
      icone('i-casa'),
      el('h3', { texto: 'Gratuito' }),
      el('p', { texto: 'Todos os recursos, para o consultório inteiro, sem mensalidade.' })),
    el('div', { classe: 'preco' }, el('span', { classe: 'rs', texto: 'R$' }), el('b', { texto: '0' })),
    el('p', { classe: 'cobranca', texto: 'Sem prazo, sem cartão e sem limite de equipe' }),
    el('ul', {}, el('li', { texto: 'Acessos ilimitados para a equipe' }), ...Object.values(EXTRAS).map((t) => el('li', { classe: 'extra', texto: t })), ...RECURSOS.map((t) => el('li', { texto: t }))),
    el('a', { classe: 'btn cheio', href: '/entrar.html#criar', texto: 'Criar conta grátis' }));

  // versão gratuita: tira da página o teste de 14 dias, as formas de pagamento e as perguntas sobre cobrança.
  // O HTML continua o mesmo da versão paga; só o texto visível muda (sempre como texto, nada vira HTML).
  function textosGratuitos() {
    const trocas = [
      ['Começar teste grátis', 'Criar conta grátis'],
      ['14 dias grátis', '100% gratuito'],
      ['Sem cartão para testar', 'Sem cartão'],
      ['Cancele quando quiser', 'Sem limite de equipe'],
      ['Com a assinatura ativa, você exporta', 'Você exporta'],
      ['Com a assinatura ativa, você também baixa', 'Você também baixa'],
      ['Crie sua conta e teste por 14 dias, sem cartão.', 'Crie sua conta e comece agora, sem pagar nada.'],
      ['Testar grátis', 'Criar conta grátis'],
      ['Em breve, no plano Clínica:', 'Em breve:'],
      ['uma conversa sobre os planos', 'uma conversa sobre o Ervo'],
    ];
    const andar = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let no = andar.nextNode(); no; no = andar.nextNode()) {
      let t = no.nodeValue;
      for (const [de, para] of trocas) if (t.includes(de)) t = t.split(de).join(para);
      if (t !== no.nodeValue) no.nodeValue = t;
    }
    const titulo = document.querySelector('#planos h2');
    if (titulo) titulo.replaceChildren('Grátis e de ', el('em', { classe: 'ac', texto: 'código aberto' }), '.');
    const lead = document.querySelector('#planos .lead');
    if (lead) lead.textContent = 'Todos os recursos para o consultório inteiro, sem mensalidade, sem prazo e sem limite de equipe.';
    for (const p of document.querySelectorAll('#planos .pagamento')) p.hidden = true;
    const duvidas = document.querySelector('#perguntas h2 em');
    if (duvidas?.textContent === 'testar') duvidas.textContent = 'começar';
    // perguntas sobre o fim do teste e sobre o pagamento não valem aqui; as que ficam são renumeradas
    let n = 0;
    for (const q of document.querySelectorAll('.u044-it')) {
      if (/teste de 14 dias|Como funciona o pagamento/.test(q.querySelector('.u044-t')?.textContent || '')) { q.hidden = true; continue; }
      const num = q.querySelector('.u044-n');
      if (num) num.textContent = String(++n).padStart(2, '0');
    }
  }

  async function carregarPlanos() {
    const lista = document.getElementById('planos-lista');
    try {
      const cfg = await fetch('/api/auth/config', { cache: 'no-store' }).then((r) => r.json()).catch(() => ({}));
      if (cfg.gratuito) { lista.replaceChildren(cartaoGratuito()); textosGratuitos(); return; }
      const r = await fetch('/api/auth/planos', { cache: 'no-store' });
      if (!r.ok) throw new Error();
      const planos = await r.json();
      if (!planos.length) throw new Error();

      // agrupa por tier (nome): cada tier pode ter período mensal e anual. O card mostra o mensal em destaque
      // e o anual como linha "ou R$X/ano". O botão leva ao "Criar conta"; o plano é escolhido depois, em Planos, dentro do sistema.
      const tiers = [];
      const porNome = new Map();
      for (const p of planos) {
        if (!porNome.has(p.nome)) { const t = { nome: p.nome, descricao: p.descricao, max_usuarios: p.max_usuarios, recursos: p.recursos, mensal: null, anual: null }; porNome.set(p.nome, t); tiers.push(t); }
        const t = porNome.get(p.nome);
        if (p.dias >= 360) t.anual = p; else t.mensal = p;
      }

      // destaque: o tier com mais recursos extras (o "melhor"); com um só tier, sem destaque.
      const qtd = (t) => Object.values(t.recursos || {}).filter(Boolean).length;
      const melhor = tiers.length > 1 ? tiers.reduce((best, t, i) => (qtd(t) > qtd(tiers[best]) ? i : best), 0) : -1;

      lista.replaceChildren(...tiers.map((t, i) => {
        const base = t.mensal || t.anual;
        const destaque = i === melhor && qtd(t) > 0;
        const acessos = t.max_usuarios
          ? `Até ${t.max_usuarios} ${t.max_usuarios === 1 ? 'acesso' : 'acessos'}${t.max_usuarios > 1 ? ' (você + secretária)' : ''}`
          : 'Acessos ilimitados para a equipe';
        const cobranca = t.anual
          ? el('p', { classe: 'cobranca' }, `ou ${brl(t.anual.preco)}/ano`, el('span', { classe: 'economia', texto: '2 meses grátis' }))
          : el('p', { classe: 'cobranca', texto: 'Cobrado todo mês' });
        const [inteiro, centavos] = brl(base.preco).replace('R$', '').trim().split(',');
        return el('article', { classe: `plano${destaque ? ' destaque' : ''}` },
          destaque ? el('span', { classe: 'selo-plano', texto: 'Mais popular' }) : null,
          el('header', {},
            icone(i === 0 ? 'i-pessoa' : 'i-casa'),
            el('h3', { texto: t.nome }),
            el('p', { texto: t.descricao || 'Todos os recursos do Ervo.' })),
          el('div', { classe: 'preco' },
            el('span', { classe: 'rs', texto: 'R$' }),
            el('b', { texto: centavos && centavos !== '00' ? `${inteiro},${centavos}` : inteiro }),
            el('span', { classe: 'mes', texto: `/${periodo(base.dias)}` })),
          cobranca,
          el('ul', {}, el('li', { texto: acessos }), ...extras(t).map((x) => el('li', { classe: 'extra', texto: x })), ...RECURSOS.map((x) => el('li', { texto: x }))),
          el('a', { classe: `btn${destaque ? ' cheio' : ''}`, href: '/entrar.html#criar', texto: 'Começar teste grátis' }));
      }), planos.some((p) => p.recursos?.site) ? null : cartaoClinicaEmBreve());
    } catch {
      lista.replaceChildren(el('p', { classe: 'vazio-planos', texto: 'Não foi possível carregar os planos agora. Recarregue a página em instantes.' }));
    }
  }

  // contatos do suporte configurados no sistema (SUPORTE_WHATSAPP / SUPORTE_EMAIL)
  async function carregarContatos() {
    try {
      const cfg = await fetch('/api/auth/config', { cache: 'no-store' }).then((r) => r.json());
      // o rodapé pode não ter mais as linhas de contato (agora é o botão "Entre em contato"); sem elas, segue em frente
      const { whatsapp, email } = cfg.suporte || {};
      const zap = document.getElementById('contato-whats'), mail = document.getElementById('contato-email');
      if (whatsapp && zap) zap.textContent = whatsapp;
      if (email && mail) mail.textContent = email;
      if (cfg.dias_teste) {
        // inclui a pergunta frequente e a chamada final, que também citam "teste de 14 dias"
        document.querySelectorAll('.vantagens span, .garantia-planos span, .cabeca h2 em, .u044-t, .final > p').forEach((n) => {
          if (/14 dias/.test(n.textContent)) n.textContent = n.textContent.replace('14 dias', `${cfg.dias_teste} dias`);
        });
      }
    } catch { /* mantém o texto padrão */ }
  }

  document.querySelectorAll('[data-copiar]').forEach((botao) => {
    botao.addEventListener('click', () => {
      const alvo = document.getElementById(botao.dataset.copiar);
      const selecionar = () => { const r = document.createRange(); r.selectNodeContents(alvo); const s = getSelection(); s.removeAllRanges(); s.addRange(r); };
      const ok = () => { botao.textContent = 'Copiado'; setTimeout(() => (botao.textContent = 'Copiar'), 1600); };
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(alvo.textContent.trim()).then(ok, () => { selecionar(); botao.textContent = 'Selecionado'; });
      else { selecionar(); botao.textContent = 'Selecionado'; }
    });
  });

  carregarPlanos();
  carregarContatos();
})();
