// Página de entrada: login e criação de conta.
for (const el of document.querySelectorAll('[data-ic]')) el.append(icone(el.dataset.ic, el.closest('.entrar-logo') ? 24 : 18));

(async () => {
  // já está logado? vai direto para o sistema
  try { if ((await fetch('/api/auth/eu', { cache: 'no-store' })).ok) { location.replace('/sistema'); return; } } catch { /* segue */ }

  const abas = document.getElementById('abas');
  const formEntrar = document.getElementById('form-entrar');
  const formCriar = document.getElementById('form-criar');

  // as abas (abas-entrar.js) cuidam da pílula e da troca animada; aqui fica o endereço e o foco no primeiro campo
  const mostrar = (criar, animar = false) => window.abasEntrar.selecionar(criar ? 1 : 0, { animar });
  abas.addEventListener('trocaraba', (e) => {
    const criar = e.detail.indice === 1;
    history.replaceState(null, '', location.pathname + location.search); // sem "#criar" no endereço
    if (!e.detail.porTeclado) (criar ? formCriar : formEntrar).querySelector('input').focus({ preventScroll: true }); // pelas setas o foco fica na aba
  });

  // cupom: pelo link (?cupom=CODIGO) ou digitado; mostra o benefício antes de criar a conta
  const campoCupom = formCriar.elements.cupom;
  const infoCupom = document.getElementById('cupom-info');
  let espera = null;
  const conferirCupom = async () => {
    const c = campoCupom.value.trim();
    if (!c) { infoCupom.textContent = ''; return; }
    try {
      const r = await fetch(`/api/auth/cupom/${encodeURIComponent(c)}`);
      const d = await r.json();
      infoCupom.textContent = r.ok ? `✓ ${d.beneficio}` : d.erro;
      infoCupom.classList.toggle('cupom-ok', r.ok);
    } catch { infoCupom.textContent = ''; }
  };
  campoCupom.addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(conferirCupom, 450); });
  const cupomLink = new URLSearchParams(location.search).get('cupom');
  if (cupomLink) { campoCupom.value = cupomLink.toUpperCase(); document.getElementById('cupom-cadastro').open = true; conferirCupom(); }

  try {
    const cfg = await fetch('/api/auth/config').then((r) => r.json());
    abas.hidden = !cfg.cadastro_aberto;
    // fase BETA (gratuito sem prazo): o site não mostra a palavra "BETA" (pedido do usuário); fora dela, o teste de N dias
    // versão gratuita (sem COBRANCA=1): tudo liberado, então não há teste nem cupom
    if (cfg.gratuito) {
      const i = document.getElementById('info-teste'); i.textContent = 'Gratuito, com todos os recursos e sem cartão.'; i.hidden = false;
      document.getElementById('cupom-cadastro').hidden = true;
    } else if (cfg.beta || cfg.dias_teste) { const i = document.getElementById('info-teste'); i.textContent = cfg.beta ? 'Teste grátis, sem cartão.' : `Teste grátis por ${cfg.dias_teste} dias, sem cartão.`; i.hidden = false; }
    if (cfg.cadastro_aberto && (location.hash === '#criar' || cupomLink)) mostrar(true);
    if (location.hash === '#criar') history.replaceState(null, '', location.pathname + location.search); // link de fora: abre o cadastro e tira o # da barra
  } catch { /* sem cadastro */ }

  // no lugar das abas do topo: "Não tem conta? Criar conta" e "Já tem conta? Entrar" no fim de cada formulário
  if (!abas.hidden) {
    const troca = (texto, rotulo, criar) => {
      const p = document.createElement('p');
      p.className = 'entrar-troca';
      const a = Object.assign(document.createElement('a'), { href: criar ? '#criar' : '#', textContent: rotulo });
      a.addEventListener('click', (e) => { e.preventDefault(); mostrar(criar, true); });
      p.append(`${texto} `, a);
      return p;
    };
    formEntrar.append(troca('Não tem conta?', 'Criar conta', true));
    formCriar.append(troca('Já tem conta?', 'Entrar', false));
  }

  const falta = (form, msg) => { const erro = form.querySelector('.erro'); erro.textContent = msg; erro.hidden = false; return null; };
  const postar = async (url, corpo) => {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
    return { ok: r.ok, status: r.status, ...(await r.json().catch(() => ({}))) };
  };
  // o e-mail é confirmado no próprio campo (pop-up com o código, email-confirmado.js); o código vai junto ao criar a conta
  const confEmail = confirmacaoEmail(formCriar.elements.email);
  formCriar.addEventListener('submit', async (e) => {
    e.preventDefault();
    const erro = formCriar.querySelector('.erro');
    const botao = formCriar.querySelector('button[type="submit"]');
    erro.hidden = true;
    const el = formCriar.elements;
    if (!el.consultorio.value.trim() || !el.nome.value.trim() || !el.email.value.trim()) return falta(formCriar, 'Preencha todos os campos.');
    if (!confEmail.exigir()) return falta(formCriar, 'Confirme o seu e-mail com o código antes de criar a conta.');
    if (!el.aceite.checked) return falta(formCriar, 'É preciso aceitar os termos de uso e a política de privacidade.');
    const dados = { consultorio: el.consultorio.value, nome: el.nome.value, email: el.email.value, senha: el.senha.value, cupom: el.cupom.value, endereco: el.endereco?.value || undefined, aceite: true, codigo: confEmail.codigo() };
    botao.disabled = true;
    const texto = botao.textContent;
    botao.textContent = 'Criando sua conta…';
    try {
      const r = await postar('/api/auth/criar-conta', dados);
      if (r.ok) { location.replace(r.redirecionar || '/sistema'); return; } // endereço próprio do consultório, se houver
      if (r.precisa_codigo) confEmail.invalidar(r.erro); // código venceu ou já foi usado: ✕ e confirma de novo
      falta(formCriar, r.erro || 'Não foi possível criar a conta.');
    } catch {
      falta(formCriar, 'Sem conexão com o servidor. Tente de novo.');
    } finally {
      botao.disabled = false;
      botao.textContent = texto;
    }
  });
})();
