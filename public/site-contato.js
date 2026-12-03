// Página de apresentação: "Entre em contato". Abre a janela com o formulário (nome, e-mail, mensagem e captcha) e manda
// para /api/contato, que guarda a mensagem para o painel de administração; a resposta do suporte vai para o e-mail da
// pessoa (src/tickets.js). Botões: qualquer [data-contato]. Link direto: #fale-conosco
(() => {
  const janela = document.getElementById('contato-dialogo');
  const form = document.getElementById('contato-form');
  if (!janela || !form) return;
  const ok = janela.querySelector('.contato-ok');
  const erro = form.querySelector('.contato-erro');
  const botao = form.querySelector('button[type="submit"]');
  const contador = form.querySelector('.contato-conta');
  const mensagem = form.elements.mensagem;
  const imagem = form.querySelector('.contato-captcha-img');
  const outra = form.querySelector('.contato-captcha-outra');
  let origem = null;
  const contar = () => { contador.textContent = `${mensagem.value.length} / ${mensagem.maxLength}`; };
  mensagem.addEventListener('input', contar);
  contar();

  // captcha: a imagem vem do servidor como data:image/svg+xml (só caminhos desenhados, sem o número em texto)
  const mostrarDesafio = (d) => {
    form.elements.desafio.value = d.id;
    imagem.src = d.imagem;
    form.elements.captcha.value = '';
  };
  const carregarDesafio = async () => {
    outra.disabled = true;
    outra.classList.add('girando');
    try {
      const r = await fetch('/api/contato/desafio', { cache: 'no-store' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.id) throw new Error(d.erro || 'Não foi possível carregar a imagem. Tente de novo em instantes.');
      mostrarDesafio(d);
    } catch (e) {
      mostrarErro(e.message || 'Sem conexão com o Ervo. Confira a internet e tente de novo.');
    } finally {
      outra.disabled = false;
      setTimeout(() => outra.classList.remove('girando'), 500);
    }
  };
  outra.addEventListener('click', () => { carregarDesafio(); form.elements.captcha.focus(); });
  // só números no campo do captcha
  form.elements.captcha.addEventListener('input', (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 5); });

  const abrir = () => {
    origem = document.activeElement;
    if (typeof janela.showModal === 'function') { if (!janela.open) janela.showModal(); } else janela.setAttribute('open', '');
    if (ok.hidden && !form.elements.desafio.value) carregarDesafio();
    (ok.hidden ? form.elements.nome : ok.querySelector('h2')).focus();
  };
  const fechar = () => { if (typeof janela.close === 'function') janela.close(); else { janela.removeAttribute('open'); depoisDeFechar(); } };
  // depois de um envio bem-sucedido, a próxima abertura começa com o formulário limpo; antes disso, o que foi digitado fica
  const depoisDeFechar = () => {
    if (!ok.hidden) { form.reset(); form.elements.desafio.value = ''; ok.hidden = true; form.hidden = false; contar(); }
    origem?.focus?.();
    if (location.hash === '#fale-conosco') history.replaceState(null, '', location.pathname + location.search);
  };
  janela.addEventListener('close', depoisDeFechar);
  // clique fora da caixa (no fundo escurecido) fecha
  janela.addEventListener('click', (e) => { if (e.target === janela) fechar(); });
  janela.querySelectorAll('[data-fechar]').forEach((b) => b.addEventListener('click', fechar));
  document.querySelectorAll('[data-contato]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); abrir(); }));
  const pelaUrl = () => { if (location.hash === '#fale-conosco') abrir(); };
  addEventListener('hashchange', pelaUrl);

  const limparErros = () => {
    erro.hidden = true;
    form.querySelectorAll('[aria-invalid]').forEach((c) => c.removeAttribute('aria-invalid'));
  };
  function mostrarErro(texto, campo) {
    erro.textContent = texto;
    erro.hidden = false;
    const c = campo && form.elements[campo];
    if (c) { c.setAttribute('aria-invalid', 'true'); c.focus(); }
  }
  form.addEventListener('input', (e) => e.target.removeAttribute?.('aria-invalid'));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    limparErros();
    const dados = Object.fromEntries(new FormData(form));
    const texto = (k) => String(dados[k] || '').trim();
    // a mesma conferência é refeita no servidor; aqui só poupa a viagem
    const falta = texto('nome').length < 2 ? ['nome', 'Informe o seu nome.']
      : !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(texto('email')) ? ['email', 'Confira o e-mail: é para ele que a resposta vai.']
        : texto('mensagem').length < 10 ? ['mensagem', 'Escreva a sua mensagem (pelo menos algumas palavras).']
          : texto('captcha').length !== 5 ? ['captcha', 'Digite os 5 números da imagem.'] : null;
    if (falta) return mostrarErro(falta[1], falta[0]);
    botao.disabled = true;
    form.setAttribute('aria-busy', 'true');
    try {
      const r = await fetch('/api/contato', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dados) });
      const d = await r.json().catch(() => ({}));
      // captcha errado ou vencido: o servidor já manda a imagem nova
      if (d.desafio?.id) mostrarDesafio(d.desafio);
      if (!r.ok) return mostrarErro(d.erro || 'Não foi possível enviar agora. Tente de novo em instantes.', d.campo);
      ok.querySelector('.contato-email').textContent = texto('email');
      form.hidden = true;
      ok.hidden = false;
      ok.querySelector('h2').focus();
    } catch {
      mostrarErro('Sem conexão com o Ervo. Confira a internet e tente de novo.');
    } finally {
      botao.disabled = false;
      form.removeAttribute('aria-busy');
    }
  });
  pelaUrl();
})();
