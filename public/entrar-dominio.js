// Endereço próprio do consultório na página de entrada:
// - no endereço do consultório (ana.ervo.com.br): mostra o nome/logo/cor dele e esconde o cadastro;
// - no endereço principal: o cadastro pede o endereço (sugerido a partir do nome do consultório).
(async () => {
  let info;
  try { info = await fetch('/api/publico/consultorio', { cache: 'no-store' }).then((r) => r.json()); } catch { return; }

  // "Conhecer o Ervo" leva sempre à página principal do Ervo (no endereço de um consultório, "/" seria a entrada dele)
  const saiba = document.querySelector('.entrar-saiba');
  if (saiba && info.principal) saiba.href = `${info.principal}/`;

  if (info.consultorio) {
    const c = info.consultorio;
    document.title = `Entrar · ${c.nome}`;
    if (c.cor && /^#[0-9a-f]{6}$/i.test(c.cor)) document.documentElement.style.setProperty('--cor-consultorio', c.cor);
    for (const logo of document.querySelectorAll('.entrar-logo')) {
      logo.replaceChildren();
      if (c.tem_logo) logo.append(Object.assign(document.createElement('img'), { src: `/api/publico/logo?v=${c.logo_versao || 1}`, alt: '', className: 'logo-consultorio-entrar' }));
      logo.append(document.createTextNode(c.nome));
    }
    const frase = document.querySelector('.entrar-frase');
    if (frase) frase.textContent = `Área da equipe de ${c.nome}. Pacientes acompanham a evolução pelo portal.`;
    // cadastro de consultório novo só no endereço principal
    document.getElementById('abas')?.setAttribute('hidden', '');
    document.getElementById('abas')?.classList.add('so-endereco-principal');
    // área do paciente só quando o consultório tem o portal (plano Ultra)
    if (c.portal) {
      const portal = document.createElement('p');
      portal.className = 'sub mini link-portal-entrar';
      portal.append('É paciente? ', Object.assign(document.createElement('a'), { href: '/portal.html', textContent: 'Entre na área do paciente' }));
      document.querySelector('.entrar-cartao')?.append(portal);
    }
    return;
  }
  if (info.inexistente) {
    document.querySelector('.entrar-cartao')?.replaceChildren(Object.assign(document.createElement('div'), {
      className: 'endereco-inexistente',
      innerHTML: '',
    }));
    const caixa = document.querySelector('.endereco-inexistente');
    caixa.append(Object.assign(document.createElement('h1'), { textContent: 'Endereço não encontrado' }),
      Object.assign(document.createElement('p'), { textContent: 'Não existe consultório neste endereço. Confira o link com a sua nutricionista.' }),
      Object.assign(document.createElement('a'), { href: info.principal, className: 'btn primario', textContent: 'Ir para o Ervo' }));
    return;
  }

  // endereço principal: campo do endereço no cadastro
  if (!info.subdominios) return;
  const campo = document.querySelector('[data-endereco]');
  const input = campo?.querySelector('input');
  const dica = campo?.querySelector('[data-endereco-info]');
  const nomeConsultorio = document.querySelector('#form-criar [name="consultorio"]');
  if (!campo || !input || !nomeConsultorio) return;
  campo.hidden = false;
  campo.querySelector('[data-dominio]').textContent = `.${info.dominio}`;
  let editado = false, espera = null, ultimo = '';
  const conferir = async () => {
    const valor = input.value.trim().toLowerCase();
    if (!valor || valor === ultimo) return;
    ultimo = valor;
    try {
      const r = await fetch(`/api/auth/endereco?slug=${encodeURIComponent(valor)}`).then((x) => x.json());
      if (input.value.trim().toLowerCase() !== valor) return;
      dica.textContent = r.livre ? `✓ ${valor}.${info.dominio} está disponível.` : (r.erro || 'Este endereço já está em uso.');
      dica.classList.toggle('endereco-ok', !!r.livre);
      dica.classList.toggle('endereco-ruim', !r.livre);
      if (!r.livre && r.sugestao && !editado) { input.value = r.sugestao; ultimo = ''; conferir(); }
    } catch { /* sem conferência */ }
  };
  const normalizar = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/-{2,}/g, '-').slice(0, 40);
  input.addEventListener('input', () => {
    editado = true;
    const pos = input.selectionStart;
    input.value = normalizar(input.value);
    input.setSelectionRange(pos, pos);
    clearTimeout(espera); espera = setTimeout(conferir, 350);
  });
  nomeConsultorio.addEventListener('input', () => {
    if (editado) return;
    clearTimeout(espera);
    espera = setTimeout(async () => {
      try {
        const r = await fetch(`/api/auth/endereco?nome=${encodeURIComponent(nomeConsultorio.value)}`).then((x) => x.json());
        if (!editado && r.sugestao) { input.value = r.sugestao; ultimo = ''; conferir(); }
      } catch { /* segue */ }
    }, 400);
  });
})();
