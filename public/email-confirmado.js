// Confirmação do e-mail direto no campo (cadastro em entrar.html e checkout.html):
// ao digitar um e-mail válido, abre um pop-up com "Confirmar e-mail" → envia o código → a pessoa digita os 6 dígitos
// (campoCodigoEmail, de codigo-email.js) → o campo ganha ✓. Se o e-mail for trocado depois, o campo ganha ✗ e pede
// para confirmar de novo. O código confirmado vai junto no POST /api/auth/criar-conta (o servidor confere de novo e gasta).
//   const conf = confirmacaoEmail(input)
//   conf.codigo()      → código confirmado para o e-mail que está no campo (ou null)
//   conf.exigir()      → true se já confirmado; senão abre o pop-up e devolve false
//   conf.invalidar(m)  → o servidor recusou o código (venceu/usado): volta ao ✗ e pede para confirmar de novo
function confirmacaoEmail(input) {
  const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
  const norm = (v) => String(v || '').trim().toLowerCase();
  const postar = async (url, corpo) => {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
    return { ok: r.ok, status: r.status, ...(await r.json().catch(() => ({}))) };
  };
  const el = (tag, cls, texto) => { const e = document.createElement(tag); if (cls) e.className = cls; if (texto != null) e.textContent = texto; return e; };

  // marca ✓/✗ dentro do campo e aviso logo abaixo
  const campo = el('span', 'uce-campo');
  input.replaceWith(campo);
  campo.append(input);
  const marca = el('span', 'uce-marca');
  marca.setAttribute('aria-hidden', 'true');
  campo.append(marca);
  const aviso = el('small', 'uce-aviso');
  aviso.setAttribute('aria-live', 'polite');
  const rotulo = input.closest('label') || campo;
  rotulo.after(aviso);

  // pop-up preso logo abaixo do campo (flutua por cima dos campos seguintes)
  const ancora = el('div', 'uce-ancora');
  aviso.after(ancora);
  const pop = el('div', 'uce-pop');
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Confirmar e-mail');
  pop.hidden = true;
  ancora.append(pop);

  let confirmado = null; // { email, codigo }
  let espera = 0;
  let fechadoPara = null; // a pessoa fechou o pop-up para este e-mail: não reabre sozinho enquanto ela digita

  function pintar() {
    const v = norm(input.value);
    const ok = confirmado && confirmado.email === v;
    const trocado = confirmado && !ok && v;
    campo.classList.toggle('is-ok', !!ok);
    campo.classList.toggle('is-x', !!trocado || campo.dataset.recusado === v);
    marca.textContent = ok ? '✓' : (trocado || campo.dataset.recusado === v) ? '✕' : '';
    input.setAttribute('aria-invalid', trocado ? 'true' : 'false');
    if (ok) mostrarAviso('E-mail confirmado.', 'ok');
    else if (trocado) mostrarAviso('Você trocou o e-mail. Confirme o novo e-mail para continuar.', 'x');
    else if (campo.dataset.recusado === v && v) mostrarAviso(campo.dataset.motivo || 'Confirme o e-mail de novo.', 'x');
    else mostrarAviso('', '');
  }
  function mostrarAviso(texto, tipo) {
    aviso.textContent = texto;
    aviso.className = `uce-aviso${tipo ? ` is-${tipo}` : ''}`;
  }

  // alinha o pop-up com o campo (em formulários de duas colunas a âncora ocupa a linha inteira)
  function posicionar() {
    if (pop.hidden) return;
    const r = input.getBoundingClientRect(), a = ancora.getBoundingClientRect();
    const largura = Math.min(Math.max(r.width, 320), a.width || r.width);
    const esquerda = Math.min(Math.max(0, r.left - a.left), Math.max(0, (a.width || largura) - largura));
    pop.style.left = `${esquerda}px`;
    pop.style.width = `${largura}px`;
  }
  addEventListener('resize', posicionar);

  function fechar() {
    pop.hidden = true;
    pop.replaceChildren();
    document.removeEventListener('pointerdown', foraDoPop, true);
  }
  function foraDoPop(e) {
    if (pop.contains(e.target) || campo.contains(e.target)) return;
    fechadoPara = norm(input.value);
    fechar();
  }

  // 1º passo: explica e oferece o botão
  function abrir() {
    const email = input.value.trim();
    if (!EMAIL.test(email)) return;
    pop.replaceChildren();
    const icone = el('span', 'uce-ic');
    icone.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m3.5 7 8.5 6.2L20.5 7"/></svg>';
    const titulo = el('p', 'uce-t', 'Confirme o seu e-mail');
    const texto = el('p', 'uce-s', 'Vamos enviar um código de 6 dígitos para ');
    texto.append(el('b', null, email));
    const msg = el('p', 'uce-msg');
    msg.setAttribute('aria-live', 'polite');
    const botao = el('button', 'uce-btn', 'Confirmar e-mail');
    botao.type = 'button';
    const depois = el('button', 'uce-link', 'Agora não');
    depois.type = 'button';
    depois.addEventListener('click', () => { fechadoPara = norm(input.value); fechar(); input.focus(); });
    botao.addEventListener('click', async () => {
      botao.disabled = true;
      botao.textContent = 'Enviando o código…';
      msg.textContent = '';
      let r;
      try { r = await postar('/api/auth/codigo-cadastro', { email }); } catch { r = { erro: 'Sem conexão com o servidor. Tente de novo.' }; }
      if (norm(input.value) !== norm(email)) return; // trocou o e-mail enquanto enviava
      // 429 com "aguardar": já existe um código pedido há pouco e ele continua valendo
      if (r.ok || (r.status === 429 && r.aguardar)) { passoCodigo(email, r.ok ? r.reenviar_em : r.aguardar); return; }
      botao.disabled = false;
      botao.textContent = 'Confirmar e-mail';
      msg.textContent = r.erro || 'Não foi possível enviar o código agora.';
      if (r.status === 409) { const a = el('a', null, ' Entrar'); a.href = '/entrar.html'; msg.append(a); }
    });
    pop.append(icone, titulo, texto, botao, msg, depois);
    pop.hidden = false;
    posicionar();
    document.addEventListener('pointerdown', foraDoPop, true);
  }

  // 2º passo: as 6 caixas do código
  function passoCodigo(email, aguardar) {
    guardarRascunho(email);
    const caixa = campoCodigoEmail({
      email,
      reenviarEm: aguardar || 60,
      textoOk: 'E-mail confirmado!',
      textoVoltar: 'Trocar o e-mail',
      conferir: (codigo) => postar('/api/auth/conferir-codigo', { email, codigo }),
      reenviar: () => postar('/api/auth/codigo-cadastro', { email }),
      voltar: () => { fechar(); input.focus(); input.select(); },
      aoConfirmar: async (codigo) => {
        confirmado = { email: norm(email), codigo };
        delete campo.dataset.recusado;
        pintar();
        setTimeout(() => { if (!pop.hidden) fechar(); }, 900);
        return null;
      },
    });
    pop.replaceChildren(caixa);
    caixa.focar();
  }

  // ---- botão "Validar" do e-mail: continua o cadastro na aba que ele abrir (codigo.html → esta página) ----
  // Ao enviar o código, guarda um rascunho do formulário NESTE navegador (sem senha nem código), por 15 min, a validade do código. O codigo.html acha o
  // rascunho, deixa o código no sessionStorage da própria aba e volta para cá: o formulário é restaurado e o código conferido.
  const RASCUNHO = 'ervo-cadastro-rascunho';
  const form = input.form || input.closest('form');
  const chaveDe = (c) => c.name || c.id;
  const guardavel = (c) => !!chaveDe(c) && !['password', 'file', 'hidden', 'submit', 'button'].includes(c.type);
  function guardarRascunho(email) {
    if (!form) return;
    const campos = {};
    for (const c of form.elements) {
      if (!guardavel(c)) continue;
      if (c.type === 'radio') { if (c.checked) campos[chaveDe(c)] = c.value; } else if (c.type === 'checkbox') campos[chaveDe(c)] = c.checked; else campos[chaveDe(c)] = c.value;
    }
    // o cadastro de entrar.html tira o "#criar" da barra: volta com ele para abrir a aba certa
    const pagina = location.pathname + location.search + (form.id === 'form-criar' ? '#criar' : '');
    try { localStorage.setItem(RASCUNHO, JSON.stringify({ email: norm(email), pagina, campos, em: Date.now() })); } catch { /* sem armazenamento: só o código */ }
  }
  // o que for preenchido depois de pedir o código também vai para o rascunho
  let esperaRascunho = 0;
  form?.addEventListener('input', () => {
    clearTimeout(esperaRascunho);
    esperaRascunho = setTimeout(() => {
      try { const r = JSON.parse(localStorage.getItem(RASCUNHO) || 'null'); if (r && r.email === norm(input.value)) guardarRascunho(input.value); } catch { /* sem armazenamento */ }
    }, 400);
  });
  function restaurar(campos) {
    for (const c of form.elements) {
      const k = chaveDe(c);
      if (!guardavel(c) || c === input || !(k in campos)) continue;
      if (c.type === 'radio') {
        if (c.value === campos[k] && !c.checked) { c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); }
      } else if (c.type === 'checkbox') {
        if (c.checked !== !!campos[k]) { c.checked = !!campos[k]; c.dispatchEvent(new Event('change', { bubbles: true })); }
      } else if (!c.value && campos[k]) { c.value = campos[k]; c.dispatchEvent(new Event('input', { bubbles: true })); }
    }
  }
  async function retomarValidacao() {
    let pend = null;
    try { pend = JSON.parse(sessionStorage.getItem('ervo-validar') || 'null'); sessionStorage.removeItem('ervo-validar'); } catch { return; }
    if (!pend || !/^\d{6}$/.test(pend.codigo || '') || !EMAIL.test(pend.email || '') || !form) return;
    let rascunho = null;
    try { rascunho = JSON.parse(localStorage.getItem(RASCUNHO) || 'null'); } catch { /* sem armazenamento */ }
    if (rascunho && rascunho.email === pend.email) {
      restaurar(rascunho.campos || {});
      setTimeout(() => restaurar(rascunho.campos || {}), 900); // campos que a página desenha depois (os planos do checkout)
    }
    input.value = pend.email;
    fechadoPara = pend.email; // não abre o "Confirmar e-mail" enquanto confere
    mostrarAviso('Conferindo o código…', '');
    let r;
    try { r = await postar('/api/auth/conferir-codigo', { email: pend.email, codigo: pend.codigo }); } catch { r = { erro: 'Sem conexão com o servidor. Confirme o e-mail de novo.' }; }
    if (norm(input.value) !== pend.email) return;
    if (r.ok) {
      confirmado = { email: pend.email, codigo: pend.codigo };
      try { localStorage.removeItem(RASCUNHO); } catch { /* sem armazenamento */ } // já usado: não fica no navegador
      pintar();
      mostrarAviso('E-mail confirmado. Agora é só criar a senha e concluir.', 'ok');
      const senha = [...form.querySelectorAll('input[type="password"]')].find((c) => !c.value);
      const vazio = senha || [...form.elements].find((c) => c.required && guardavel(c) && !c.value);
      (vazio || input).focus();
    } else {
      campo.dataset.recusado = pend.email;
      campo.dataset.motivo = r.erro || 'O código venceu. Confirme o e-mail de novo.';
      fechadoPara = null;
      pintar();
    }
  }

  input.addEventListener('input', () => {
    pintar();
    clearTimeout(espera);
    const v = norm(input.value);
    // trocou o e-mail com o pop-up aberto: o que estava nele era do e-mail anterior
    if (!pop.hidden) fechar();
    if (EMAIL.test(v) && !(confirmado && confirmado.email === v) && fechadoPara !== v) espera = setTimeout(abrir, 900);
  });
  input.addEventListener('blur', () => {
    clearTimeout(espera);
    const v = norm(input.value);
    if (pop.hidden && EMAIL.test(v) && !(confirmado && confirmado.email === v) && fechadoPara !== v) setTimeout(() => { if (pop.hidden) abrir(); }, 120);
  });
  pop.addEventListener('keydown', (e) => { if (e.key === 'Escape') { fechadoPara = norm(input.value); fechar(); input.focus(); } });

  retomarValidacao();

  return {
    codigo: () => (confirmado && confirmado.email === norm(input.value) ? confirmado.codigo : null),
    exigir() {
      if (this.codigo()) return true;
      fechadoPara = null;
      if (EMAIL.test(norm(input.value))) { abrir(); pop.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } else input.focus();
      return false;
    },
    invalidar(motivo) {
      const v = norm(input.value);
      confirmado = null;
      campo.dataset.recusado = v;
      campo.dataset.motivo = motivo || 'O código venceu. Confirme o e-mail de novo.';
      pintar();
      fechadoPara = null;
      abrir();
    },
  };
}
