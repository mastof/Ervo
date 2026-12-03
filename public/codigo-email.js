// Lucian UX/UI Prompt #026 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#026
// Campo de código de 6 dígitos para confirmar o e-mail no cadastro (entrar.html e checkout.html).
// Cada dígito sobe ao entrar na caixa; com os 6, as caixas ondulam enquanto o servidor confere:
// verde se estiver certo (e a conta é criada), tremida e caixas vazias se estiver errado.
//   campoCodigoEmail({ email, conferir, aoConfirmar, reenviar, voltar, reenviarEm, textoOk?, textoVoltar? })
//   conferir(codigo) → { ok } | { erro, vencido }      aoConfirmar(codigo) → { erro } | nada (segue para o sistema)
//   reenviar() → { erro?, aguardar? }                  voltar() → volta ao formulário para corrigir o e-mail
function campoCodigoEmail({ email, conferir, aoConfirmar, reenviar, voltar, reenviarEm = 60, textoOk = 'E-mail confirmado. Criando sua conta…', textoVoltar = 'Corrigir o e-mail' }) {
  const root = document.createElement('div');
  root.className = 'u026';
  root.innerHTML = `<span class="u026-ic" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m3.5 7 8.5 6.2L20.5 7"/></svg></span>
  <p class="u026-t">Digite o código de confirmação</p>
  <p class="u026-s">O código de 6 dígitos enviado para <b></b></p>
  <div class="u026-row">
    <span class="u026-c" style="--i:0"></span><span class="u026-c" style="--i:1"></span><span class="u026-c" style="--i:2"></span>
    <i class="sep" aria-hidden="true"></i>
    <span class="u026-c" style="--i:3"></span><span class="u026-c" style="--i:4"></span><span class="u026-c" style="--i:5"></span>
    <input class="u026-real" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="20" aria-label="Código de 6 dígitos enviado por e-mail">
  </div>
  <p class="u026-msg"></p>
  <div class="u026-acoes">
    <button type="button" class="u026-link" data-reenviar disabled>Reenviar código</button>
    <button type="button" class="u026-link" data-voltar>Corrigir o e-mail</button>
  </div>
  <span class="u026-live" aria-live="polite"></span>`;
  root.querySelector('.u026-s b').textContent = email; // dado do usuário: só como texto
  root.querySelector('[data-voltar]').textContent = textoVoltar;

  const input = root.querySelector('.u026-real');
  const cells = [...root.querySelectorAll('.u026-c')];
  const msg = root.querySelector('.u026-msg');
  const live = root.querySelector('.u026-live');
  const btnReenviar = root.querySelector('[data-reenviar]');
  const rm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const say = (t) => { msg.textContent = t; live.textContent = t; };
  let prev = '', left = reenviarEm, tick = 0, ocupado = false, erroNaTela = false; // o erro fica até a pessoa voltar a digitar
  const later = (fn, ms) => setTimeout(() => { if (root.isConnected) fn(); }, ms);
  const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));

  function paint() {
    const v = input.value;
    cells.forEach((c, i) => {
      const ch = v[i] || '';
      if (ch !== (prev[i] || '')) c.innerHTML = ch ? `<span>${ch}</span>` : ''; // só dígitos (filtrados no input)
      c.classList.toggle('has', !!ch);
      c.classList.toggle('cur', document.activeElement === input && i === Math.min(v.length, 5));
    });
    prev = v;
  }
  function contagem() {
    if (root.classList.contains('is-bad') || root.classList.contains('is-check') || root.classList.contains('is-ok')) return;
    btnReenviar.disabled = left > 0;
    if (erroNaTela) return;
    say(left ? `Reenviar código em ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'Não chegou? Confira o spam ou peça outro código.');
  }
  function iniciarContagem(seg) {
    clearInterval(tick);
    left = seg;
    contagem();
    tick = setInterval(() => {
      if (!root.isConnected) { clearInterval(tick); return; }
      left = Math.max(0, left - 1);
      contagem();
    }, 1000);
  }
  function falhou(texto, vencido) {
    root.classList.add('is-bad');
    erroNaTela = true;
    say(texto);
    later(() => {
      root.classList.remove('is-bad');
      input.value = ''; paint();
      if (vencido) { left = 0; btnReenviar.disabled = false; say(texto); } else { input.focus(); contagem(); }
    }, rm ? 600 : 900);
  }

  async function verify() {
    if (ocupado) return;
    ocupado = true;
    const codigo = input.value;
    root.classList.add('is-check');
    say('Conferindo…');
    let r;
    try { [r] = await Promise.all([conferir(codigo), espera(rm ? 60 : 640)]); } catch { r = { erro: 'Sem conexão com o servidor. Tente de novo.' }; }
    root.classList.remove('is-check');
    if (r?.ok) {
      root.classList.add('is-ok');
      clearInterval(tick);
      input.blur(); input.disabled = true;
      say(textoOk);
      btnReenviar.hidden = true; root.querySelector('[data-voltar]').hidden = true;
      const fim = await aoConfirmar(codigo).catch(() => ({ erro: 'Sem conexão com o servidor. Tente de novo.' }));
      if (fim?.erro) { // não criou (ex.: endereço em uso): volta para o formulário mostrar o erro
        root.classList.remove('is-ok'); input.disabled = false; btnReenviar.hidden = false; root.querySelector('[data-voltar]').hidden = false;
        erroNaTela = true; say(fim.erro);
        iniciarContagem(left); // volta a contar para o reenvio (o erro continua na tela)
      }
    } else {
      falhou(r?.erro || 'Esse código não confere. Tente de novo.', r?.vencido);
    }
    ocupado = false;
  }

  input.addEventListener('input', () => {
    input.value = input.value.replace(/\D/g, '').slice(0, 6);
    if (root.classList.contains('is-ok')) root.classList.remove('is-ok');
    if (erroNaTela && input.value) { erroNaTela = false; contagem(); }
    paint();
    if (input.value.length === 6) verify();
  });
  // colar o código inteiro: aceita "123 456", "123-456" ou o texto do e-mail ("Código: 123456"); pega os 6 primeiros dígitos
  const preencher = (texto) => {
    const digitos = String(texto || '').replace(/\D/g, '').slice(0, 6);
    if (digitos.length < 6 || ocupado || root.classList.contains('is-ok') || input.disabled) return false;
    input.value = digitos;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  };
  input.addEventListener('paste', (e) => {
    const texto = e.clipboardData?.getData('text');
    if (texto && preencher(texto)) e.preventDefault();
  });
  // botão "Copiar código" do e-mail: a página codigo.html manda o código para esta aba (mesmo navegador) e preenche sozinho
  let canal = null;
  try {
    canal = new BroadcastChannel('ervo-codigo');
    canal.onmessage = (ev) => {
      if (!root.isConnected) { canal.close(); return; }
      if (ev.data?.tipo === 'codigo' && preencher(ev.data.codigo)) canal.postMessage({ tipo: 'recebido' });
    };
  } catch { /* navegador sem BroadcastChannel: o código ainda pode ser colado */ }
  input.addEventListener('focus', paint);
  input.addEventListener('blur', paint);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); }); // dentro de um <form>: Enter não envia o cadastro
  btnReenviar.addEventListener('click', async () => {
    btnReenviar.disabled = true;
    say('Enviando um código novo…');
    const r = await reenviar().catch(() => ({ erro: 'Sem conexão com o servidor. Tente de novo.' }));
    if (r?.erro) { say(r.erro); if (r.aguardar) iniciarContagem(r.aguardar); else btnReenviar.disabled = false; return; }
    input.value = ''; paint(); input.focus();
    erroNaTela = false;
    iniciarContagem(reenviarEm);
    live.textContent = `Enviamos um código novo para ${email}.`;
  });
  root.querySelector('[data-voltar]').addEventListener('click', () => { clearInterval(tick); voltar?.(); });

  iniciarContagem(reenviarEm);
  paint();
  root.focar = () => input.focus();
  return root;
}
