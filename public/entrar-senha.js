// Recuperação de senha na página de entrada: "#esqueci" pede o link por e-mail; "#redefinir=<código>" cria a senha nova.
(() => {
  const cartaoEntrar = document.getElementById('cartao-entrar');
  const formCriar = document.getElementById('form-criar');
  const abas = document.getElementById('abas');
  const formEsqueci = document.getElementById('form-esqueci');
  const formRedefinir = document.getElementById('form-redefinir');
  let codigo = null;
  let abasVisiveis = null;

  // mostra só uma das telas: 'entrar', 'esqueci' ou 'redefinir'
  function tela(qual) {
    if (abasVisiveis === null) abasVisiveis = !abas.hidden;
    cartaoEntrar.hidden = qual !== 'entrar';
    formCriar.hidden = true;
    formEsqueci.hidden = qual !== 'esqueci';
    formRedefinir.hidden = qual !== 'redefinir';
    abas.hidden = qual === 'entrar' ? !abasVisiveis : true;
    if (qual === 'entrar') {
      document.getElementById('aba-entrar')?.setAttribute('aria-selected', 'true');
      document.getElementById('aba-criar')?.setAttribute('aria-selected', 'false');
    }
    const alvo = { entrar: cartaoEntrar, esqueci: formEsqueci, redefinir: formRedefinir }[qual];
    alvo.querySelector('input')?.focus();
  }

  const erroDe = (form, msg) => { const e = form.querySelector('.erro'); e.textContent = msg || ''; e.hidden = !msg; };

  async function abrirRedefinir() {
    tela('redefinir');
    const quem = formRedefinir.querySelector('[data-para-quem]');
    const botao = formRedefinir.querySelector('button[type="submit"]');
    botao.disabled = true;
    try {
      const r = await fetch('/api/auth/redefinir', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ codigo }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.erro || 'Link inválido.');
      quem.textContent = `Acesso: ${d.email}`;
      botao.disabled = false;
    } catch (e) {
      quem.textContent = '';
      erroDe(formRedefinir, e.message);
      for (const el of formRedefinir.querySelectorAll('input')) el.disabled = true;
    }
  }

  function roteiro() {
    const h = location.hash;
    if (h.startsWith('#redefinir=')) {
      codigo = h.slice('#redefinir='.length);
      // tira o código da barra de endereço (não fica no histórico nem em capturas de tela)
      history.replaceState(null, '', location.pathname + location.search);
      abrirRedefinir();
    } else if (h === '#esqueci') {
      tela('esqueci');
      history.replaceState(null, '', location.pathname + location.search); // sem "#esqueci" no endereço
    }
  }

  window.addEventListener('hashchange', roteiro);
  for (const a of document.querySelectorAll('[data-voltar-entrar]')) {
    a.addEventListener('click', (e) => { e.preventDefault(); history.replaceState(null, '', location.pathname + location.search); tela('entrar'); });
  }

  formEsqueci.addEventListener('submit', async (e) => {
    e.preventDefault();
    erroDe(formEsqueci);
    const ok = formEsqueci.querySelector('.aviso-sucesso');
    ok.hidden = true;
    const email = formEsqueci.elements.email.value.trim();
    if (!email) return erroDe(formEsqueci, 'Informe o seu e-mail.');
    const botao = formEsqueci.querySelector('button[type="submit"]');
    botao.disabled = true;
    try {
      const r = await fetch('/api/auth/esqueci', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.erro || 'Não foi possível enviar agora.');
      ok.textContent = d.mensagem;
      ok.hidden = false;
      botao.textContent = 'Enviar de novo';
    } catch (err) { erroDe(formEsqueci, err.message); }
    // espera um pouco antes de liberar outro envio
    setTimeout(() => { botao.disabled = false; }, 20000);
  });

  formRedefinir.addEventListener('submit', async (e) => {
    e.preventDefault();
    erroDe(formRedefinir);
    const el = formRedefinir.elements;
    if (el.senha.value !== el.repetir.value) return erroDe(formRedefinir, 'As duas senhas não são iguais.');
    const botao = formRedefinir.querySelector('button[type="submit"]');
    botao.disabled = true;
    try {
      const r = await fetch('/api/auth/redefinir', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ codigo, senha: el.senha.value }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.erro || 'Não foi possível salvar.');
      codigo = null;
      history.replaceState(null, '', location.pathname + location.search);
      tela('entrar');
      const campoEmail = document.querySelector('#form-entrar [name="email"]');
      if (campoEmail) { campoEmail.value = d.email; document.querySelector('#form-entrar [name="senha"]')?.focus(); }
      const aviso = document.createElement('p');
      aviso.className = 'aviso-sucesso';
      aviso.setAttribute('role', 'status');
      aviso.textContent = 'Senha nova salva. Entre com ela.';
      cartaoEntrar.before(aviso);
      setTimeout(() => aviso.remove(), 8000);
    } catch (err) {
      erroDe(formRedefinir, err.message);
      botao.disabled = false;
    }
  });

  roteiro();
})();
