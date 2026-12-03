/* Lucian UX/UI Prompt #036 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#036 */
// Campo de senha nova com medidor de força: a barra de 4 partes enche e muda de vermelho para verde, cada regra
// cumprida vira um ✓ e o olho mostra/oculta a senha. As três primeiras regras são as que o servidor exige.
// Uso: criarMedidorSenha({ nome, rotulo, autocomplete }) devolve o elemento; ou, no HTML,
// <div data-medidor-senha data-nome="senha" data-rotulo="Senha"></div> (montado sozinho ao carregar).
(function () {
  const REGRAS = [
    ['len', '8+ caracteres', (v) => v.length >= 8],
    ['letra', 'Uma letra', (v) => /[a-zA-Z]/.test(v)], // como o servidor (src/auth.js): letra acentuada sozinha não conta
    ['num', 'Um número', (v) => /\d/.test(v)],
    ['extra', 'Maiúscula ou símbolo', (v) => /[A-ZÀ-Ý]/.test(v) || /[^A-Za-zÀ-ÿ0-9]/.test(v)],
  ];
  const LV = [['Digite uma senha', 'var(--ux-line-2)'], ['Fraca', 'var(--st-alto)'], ['Razoável', '#F07A3E'], ['Boa', 'var(--st-baixo)'], ['Forte', 'var(--ux-mint)']];
  let seq = 0;

  function criarMedidorSenha({ nome = 'senha', rotulo = 'Nova senha', autocomplete = 'new-password' } = {}) {
    const uid = `u036-${++seq}`;
    const root = document.createElement('div');
    root.className = 'u036';
    root.innerHTML = `<label class="u036-lab" for="${uid}"></label>
      <div class="u036-box">
        <input class="u036-in" id="${uid}" type="password" required minlength="8" maxlength="200" aria-describedby="${uid}-r">
        <button class="u036-eye" type="button" aria-label="Mostrar senha" aria-pressed="false">
          <svg viewBox="0 0 24 24" aria-hidden="true"><g class="u036-lid"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/></g><circle class="u036-pupil" cx="12" cy="12" r="3"/><path class="u036-slash" d="M4 4l16 16"/></svg>
        </button>
      </div>
      <div class="u036-meter" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
      <p class="u036-lv"><span>Força</span><b class="u036-word" aria-live="polite"></b></p>
      <ul class="u036-rules" id="${uid}-r">${REGRAS.map(([k, t]) => `<li class="u036-r" data-r="${k}"><i aria-hidden="true"><svg viewBox="0 0 20 20"><path d="M5.5 10.5l3 3 6-6.5"/></svg></i>${t}</li>`).join('')}</ul>`;
    root.querySelector('.u036-lab').textContent = rotulo;
    const input = root.querySelector('.u036-in');
    input.name = nome;
    input.autocomplete = autocomplete;
    const eye = root.querySelector('.u036-eye');
    const segs = root.querySelectorAll('.u036-meter i');
    const word = root.querySelector('.u036-word');
    const rules = [...root.querySelectorAll('.u036-r')];

    function update() {
      const v = input.value;
      let n = 0;
      rules.forEach((r) => { const ok = REGRAS.find(([k]) => k === r.dataset.r)[2](v); r.classList.toggle('ok', ok); if (ok) n++; });
      const lv = v ? Math.max(1, n) : 0;
      root.style.setProperty('--lv', LV[lv][1]);
      segs.forEach((s, i) => s.classList.toggle('on', i < lv));
      word.textContent = LV[lv][0];
    }
    input.addEventListener('input', update);
    // formulário limpo (form.reset()) também zera o medidor
    document.addEventListener('reset', (e) => { if (e.target.contains(input)) setTimeout(update); });
    eye.addEventListener('click', () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      root.classList.toggle('is-show', show);
      eye.setAttribute('aria-pressed', String(show));
      eye.setAttribute('aria-label', show ? 'Ocultar senha' : 'Mostrar senha');
    });
    update();
    return root;
  }

  const montar = () => {
    for (const lugar of document.querySelectorAll('[data-medidor-senha]')) {
      lugar.replaceWith(criarMedidorSenha({ nome: lugar.dataset.nome, rotulo: lugar.dataset.rotulo, autocomplete: lugar.dataset.autocomplete }));
    }
  };
  montar(); // o script fica no fim da página: os lugares já existem
  window.criarMedidorSenha = criarMedidorSenha;
}());
