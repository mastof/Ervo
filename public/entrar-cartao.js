/* Lucian UX/UI Prompt #062 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#062 */
// Cartão de login: botão vira carregamento, senha errada sacode o cartão e diz quantas tentativas restam,
// a certa vira um ✓ e passa para a tela de boas-vindas antes de abrir o sistema.
(function () {
  const root = document.getElementById('cartao-entrar');
  if (!root) return;
  const form = root.querySelector('.u062-login'), hi = root.querySelector('.u062-hi');
  const emailF = root.querySelector('.u062-f'), email = emailF.querySelector('input');
  const pwF = root.querySelector('.u062-pw'), pw = pwF.querySelector('input'), err = pwF.querySelector('.u062-err span');
  const eye = root.querySelector('.u062-eye'), caps = root.querySelector('.u062-caps'), go = root.querySelector('.u062-go');
  const back = hi.querySelector('button'), av = hi.querySelector('.u062-av'), hiTitulo = hi.querySelector('h3'), hiSub = hi.querySelector('p');
  const uid = `u062${Math.random().toString(36).slice(2, 7)}`;
  root.querySelectorAll('.u062-login .u062-f').forEach((f, i) => {
    const inp = f.querySelector('input'); inp.id = uid + i; f.querySelector('label').htmlFor = inp.id;
  });
  err.id = `${uid}e`; pw.setAttribute('aria-describedby', err.id);
  let busy = false, t = 0;

  const limparErro = () => { pwF.classList.remove('bad', 'info'); pw.removeAttribute('aria-invalid'); email.removeAttribute('aria-invalid'); };
  const sacudir = () => { root.classList.remove('shake'); void root.offsetWidth; root.classList.add('shake'); };
  const mostrarErro = (texto, campo = pw) => {
    err.textContent = texto;
    pwF.classList.remove('info');
    pwF.classList.add('bad');
    campo.setAttribute('aria-invalid', 'true');
    sacudir();
    campo.select?.();
    campo.focus({ preventScroll: true });
  };

  eye.addEventListener('click', () => {
    const on = eye.getAttribute('aria-pressed') !== 'true';
    eye.setAttribute('aria-pressed', String(on));
    eye.setAttribute('aria-label', on ? 'Ocultar senha' : 'Mostrar senha');
    pw.type = on ? 'text' : 'password';
  });
  pw.addEventListener('keyup', (e) => { if (e.getModifierState) caps.classList.toggle('on', e.getModifierState('CapsLock')); });
  pw.addEventListener('input', limparErro);
  email.addEventListener('input', limparErro);

  // "Esqueceu a senha?": abre o pedido de link por e-mail (entrar-senha.js), já com o e-mail digitado
  root.querySelector('.u062-row a').addEventListener('click', (e) => {
    e.preventDefault();
    limparErro();
    const campo = document.querySelector('#form-esqueci [name="email"]');
    if (campo && email.value.trim()) campo.value = email.value.trim();
    location.hash = '#esqueci';
  });

  const iniciais = (nome) => (nome || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('');
  const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    limparErro();
    if (!email.value.trim()) return mostrarErro('Informe o seu e-mail.', email);
    if (!pw.value) return mostrarErro('Digite a senha.');
    busy = true;
    go.classList.add('busy');
    go.setAttribute('aria-label', 'Conferindo');
    let r, dados;
    try {
      // tempo mínimo para o carregamento não piscar quando o servidor responde na hora
      [r] = await Promise.all([
        fetch('/api/auth/entrar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email.value, senha: pw.value }) }),
        espera(600),
      ]);
      dados = await r.json().catch(() => ({}));
    } catch {
      r = null;
    }
    if (!root.isConnected) return;
    go.classList.remove('busy');
    if (r?.ok) {
      go.classList.add('ok');
      go.setAttribute('aria-label', 'Entrou');
      const nome = dados.usuario?.nome || '';
      av.textContent = iniciais(nome);
      hiTitulo.textContent = `Olá, ${nome.split(/\s+/)[0] || 'bem-vinda'}`;
      hiSub.textContent = `${dados.conta?.nome || ''} · abrindo o sistema…`;
      t = setTimeout(() => {
        if (!root.isConnected) return;
        root.classList.add('is-in');
        form.inert = true; hi.setAttribute('aria-hidden', 'false'); back.tabIndex = 0;
        back.focus({ preventScroll: true });
        t = setTimeout(() => location.replace(dados.redirecionar || '/sistema'), 1400); // endereço do consultório, se houver
      }, 650);
      return;
    }
    busy = false;
    go.removeAttribute('aria-label');
    if (!r) return mostrarErro('Sem conexão com o servidor. Tente de novo.');
    // bloqueio progressivo (src/limite-login.js): espera de alguns minutos → "Esqueceu a senha?" → bloqueio com contato
    destacarEsqueci(!!dados.esqueci);
    if (r.status === 429) {
      if (dados.banido) {
        const s = dados.suporte || {};
        const contato = [s.whatsapp && `WhatsApp ${s.whatsapp}`, s.email].filter(Boolean).join(' · ');
        return mostrarErro(`${dados.erro}${contato ? ` Suporte: ${contato}.` : ''}`);
      }
      return mostrarErro(dados.erro || 'Por excesso de tentativas, aguarde alguns minutos antes de tentar novamente.');
    }
    const restam = dados.tentativas_restantes;
    if (restam == null) return mostrarErro(dados.erro || 'Não foi possível entrar.');
    let texto = `E-mail ou senha incorretos · ${restam === 1 ? 'resta 1 tentativa' : `restam ${restam} tentativas`}`;
    if (dados.ultima) texto = 'E-mail ou senha incorretos. Atenção: mais um erro bloqueia o acesso por segurança. Esqueceu a senha?';
    else if (dados.esqueci) texto += '. Esqueceu a senha?';
    mostrarErro(texto);
  });

  // "Esqueceu a senha?" fica em destaque depois de vários erros
  function destacarEsqueci(sim) { root.querySelector('.u062-row a')?.classList.toggle('destaque', sim); }
  root.addEventListener('animationend', (e) => { if (e.target === root) root.classList.remove('shake'); });

  // "Entrar com outra conta": cancela a abertura, encerra a sessão recém-criada e volta ao formulário
  back.addEventListener('click', async () => {
    clearTimeout(t);
    try { await fetch('/api/auth/sair', { method: 'POST' }); } catch { /* volta mesmo assim */ }
    root.classList.remove('is-in');
    form.inert = false; hi.setAttribute('aria-hidden', 'true'); back.tabIndex = -1;
    go.classList.remove('ok'); go.removeAttribute('aria-label');
    busy = false; pw.value = ''; email.value = ''; limparErro();
    email.focus({ preventScroll: true });
  });
}());
