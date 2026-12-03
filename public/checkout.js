// Checkout (checkout.html, endereço /assinar): cria a conta do consultório com teste grátis,
// no plano escolhido e com cupom validado pelo sistema. Nenhum pagamento é cobrado aqui.
(() => {
  const $ = (id) => document.getElementById(id);
  const brl = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const periodo = (dias) => (dias >= 360 ? 'ano' : dias >= 170 ? 'semestre' : dias >= 85 ? 'trimestre' : dias >= 28 ? 'mês' : `${dias} dias`);
  const dataBR = (d) => d.toLocaleDateString('pt-BR');
  const meses = (dias) => Math.max(1, Math.round(dias / 30.4)); // 365 dias = 12 meses, 180 = 6

  let planos = [];
  let cupom = null; // { codigo, beneficio, tipo, valor }
  let diasTeste = 14;

  const planoAtual = () => planos.find((p) => String(p.id) === document.querySelector('input[name="co-plano"]:checked')?.value) || null;

  // ---------- mensagens de erro por campo ----------
  const erro = (id, msg) => {
    const campo = $(id), alvo = $(`erro-${id}`);
    if (alvo) alvo.textContent = msg || '';
    if (campo && campo.type !== 'checkbox') campo.setAttribute('aria-invalid', msg ? 'true' : 'false');
    return !msg;
  };
  const alerta = (msg, html) => {
    const a = $('co-alerta');
    a.hidden = !msg;
    a.textContent = msg || '';
    if (html) a.append(' ', html);
  };

  // ---------- resumo ----------
  function atualizar() {
    const p = planoAtual();
    const extraDias = cupom?.tipo === 'dias' ? Math.round(cupom.valor) : 0;
    const totalTeste = diasTeste + extraDias;
    const primeira = new Date();
    primeira.setDate(primeira.getDate() + totalTeste);
    $('res-teste').textContent = `${totalTeste} dias grátis`;
    $('res-data').textContent = dataBR(primeira);

    if (!p) {
      $('res-plano').textContent = 'Escolha um plano';
      ['res-periodo'].forEach((id) => { $(id).textContent = ''; });
      ['res-preco', 'res-subtotal', 'res-total'].forEach((id) => { $(id).textContent = '—'; });
      $('linha-desconto').hidden = true;
      return;
    }
    let desconto = 0;
    if (cupom?.tipo === 'percentual') desconto = Math.round(p.preco * cupom.valor) / 100;
    if (cupom?.tipo === 'valor') desconto = Math.min(p.preco, Number(cupom.valor));
    $('res-plano').textContent = `Plano ${p.nome}`;
    $('res-periodo').textContent = p.dias > 31 ? `Cobrança por ${periodo(p.dias)} · equivale a ${brl(p.preco / meses(p.dias))}/mês` : 'Cobrança mensal';
    $('res-preco').textContent = brl(p.preco);
    $('res-subtotal').textContent = brl(p.preco);
    $('linha-desconto').hidden = !desconto;
    $('res-desconto').textContent = `− ${brl(desconto)}`;
    $('res-total').textContent = brl(Math.max(0, p.preco - desconto));
  }

  // ---------- planos (vêm do sistema) ----------
  async function carregar() {
    try {
      const [rPlanos, rConfig] = await Promise.all([
        fetch('/api/auth/planos', { cache: 'no-store' }),
        fetch('/api/auth/config', { cache: 'no-store' }),
      ]);
      const config = rConfig.ok ? await rConfig.json() : {};
      if (config.cadastro_aberto === false) {
        $('co-area').hidden = true;
        $('co-bloqueio').hidden = false;
        return;
      }
      if (config.dias_teste != null) {
        diasTeste = Number(config.dias_teste);
        document.querySelectorAll('[data-dias-teste]').forEach((n) => { n.textContent = diasTeste; });
      }
      planos = rPlanos.ok ? await rPlanos.json() : [];
    } catch {
      planos = [];
    }

    const caixa = $('co-planos');
    caixa.classList.remove('carregando');
    if (!planos.length) {
      caixa.textContent = 'Não foi possível carregar os planos agora. Recarregue a página em instantes.';
      return;
    }
    const mensal = planos.reduce((a, b) => (b.dias < a.dias ? b : a));
    const precoMensal = mensal.preco / meses(mensal.dias);
    caixa.replaceChildren(...planos.map((p) => {
      const label = document.createElement('label');
      label.className = 'co-plano';
      const input = document.createElement('input');
      Object.assign(input, { type: 'radio', name: 'co-plano', value: String(p.id), id: `co-plano-${p.id}` });
      input.addEventListener('change', atualizar);
      const info = document.createElement('span');
      const b = document.createElement('b'); b.textContent = p.nome;
      const small = document.createElement('small');
      small.textContent = (p.max_usuarios ? `Até ${p.max_usuarios} ${p.max_usuarios === 1 ? 'acesso' : 'acessos'}` : 'Acessos ilimitados')
        + (p.recursos?.site || p.recursos?.portal ? ` · ${[p.recursos.site && 'página própria', p.recursos.portal && 'área do paciente'].filter(Boolean).join(' e ')}` : '');
      info.append(b, small);
      const preco = document.createElement('em');
      preco.textContent = `${brl(p.preco)}/${periodo(p.dias)}`;
      label.append(input, info, preco);
      const economia = p.dias > mensal.dias && precoMensal > 0 ? Math.floor((1 - p.preco / meses(p.dias) / precoMensal) * 100) : 0;
      if (economia > 0) {
        const e = document.createElement('span');
        e.className = 'co-economia';
        e.textContent = `economia de ${economia}%`;
        label.append(e);
      }
      return label;
    }));

    // plano vindo da página de apresentação: /assinar#plano-3
    const escolhido = /^#plano-(\d+)$/.exec(location.hash)?.[1];
    if (location.hash) history.replaceState(null, '', location.pathname + location.search); // plano lido: tira o # do endereço
    const alvo = (escolhido && $(`co-plano-${escolhido}`)) || caixa.querySelector('input');
    alvo.checked = true;

    // cupom vindo de um link (entrar.html já usa ?cupom=CODIGO; aqui aceitamos o mesmo)
    const cupomLink = new URLSearchParams(location.search).get('cupom');
    if (cupomLink) { $('co-cupom').value = cupomLink.toUpperCase(); aplicarCupom(); }
    atualizar();
  }

  // ---------- cupom (validado pelo sistema) ----------
  async function aplicarCupom() {
    const codigo = $('co-cupom').value.trim();
    if (!codigo) return erro('co-cupom', 'Digite o código do cupom.');
    $('co-aplicar').disabled = true;
    try {
      const r = await fetch(`/api/auth/cupom/${encodeURIComponent(codigo)}`, { cache: 'no-store' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return erro('co-cupom', d.erro || 'Cupom inválido.');
      cupom = d;
      erro('co-cupom', '');
      $('cupom-codigo').textContent = d.codigo;
      $('cupom-desc').textContent = d.beneficio;
      $('cupom-ativo').hidden = false;
      document.querySelector('.cupom-linha').hidden = true;
      atualizar();
    } catch {
      erro('co-cupom', 'Não foi possível conferir o cupom agora. Tente de novo.');
    } finally {
      $('co-aplicar').disabled = false;
    }
  }
  $('co-aplicar').addEventListener('click', aplicarCupom);
  $('co-cupom').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); aplicarCupom(); } });
  $('co-cupom').addEventListener('input', () => erro('co-cupom', ''));
  $('co-remover').addEventListener('click', () => {
    cupom = null;
    $('co-cupom').value = '';
    $('cupom-ativo').hidden = true;
    document.querySelector('.cupom-linha').hidden = false;
    atualizar();
    $('co-cupom').focus();
  });

  // ---------- campos ----------
  ['co-consultorio', 'co-nome', 'co-email', 'co-senha', 'co-repetir'].forEach((id) => $(id).addEventListener('input', () => { erro(id, ''); alerta(''); }));
  $('co-termos').addEventListener('change', () => erro('co-termos', ''));
  document.querySelectorAll('[data-ver]').forEach((b) => b.addEventListener('click', () => {
    const campo = $(b.dataset.ver);
    const ver = campo.type === 'password';
    campo.type = ver ? 'text' : 'password';
    b.textContent = ver ? 'Ocultar' : 'Mostrar';
    b.setAttribute('aria-pressed', String(ver));
  }));

  // ---------- criar a conta ----------
  // o e-mail é confirmado no próprio campo (pop-up com o código, email-confirmado.js); o código vai junto ao criar a conta
  const confEmail = confirmacaoEmail($('co-email'));
  $('co-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    alerta('');
    const v = (id) => $(id).value.trim();
    const senha = $('co-senha').value;
    const ok = [
      erro('co-consultorio', !v('co-consultorio') ? 'Digite o nome do consultório.' : ''),
      erro('co-nome', v('co-nome').split(/\s+/).filter(Boolean).length < 2 ? 'Digite seu nome e sobrenome.' : ''),
      erro('co-email', !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v('co-email')) ? 'Digite um e-mail válido, como voce@email.com.' : ''),
      erro('co-senha', senha.length < 8 ? 'A senha precisa ter pelo menos 8 caracteres.' : !/[a-zA-Z]/.test(senha) || !/\d/.test(senha) ? 'Use letras e números na senha.' : ''),
      erro('co-repetir', $('co-repetir').value !== senha ? 'As senhas não são iguais.' : ''),
      erro('co-termos', !$('co-termos').checked ? 'Aceite os termos para continuar.' : ''),
    ];
    if (!planoAtual()) { alerta('Escolha um plano para continuar.'); return; }
    if (ok.includes(false)) {
      (document.querySelector('[aria-invalid="true"]') || $('co-termos')).focus();
      return;
    }
    if (!confEmail.exigir()) { alerta('Confirme o seu e-mail com o código antes de criar a conta.'); return; }

    const dados = {
      consultorio: v('co-consultorio'), nome: v('co-nome'), email: v('co-email'), senha,
      aceite: true, cupom: cupom?.codigo || '', plano_id: planoAtual().id,
    };
    const botao = $('co-finalizar');
    botao.disabled = true;
    botao.textContent = 'Criando sua conta…';
    try {
      const d = await postarJson('/api/auth/criar-conta', { ...dados, codigo: confEmail.codigo() });
      if (d.ok) {
        // conta criada e sessão aberta: vai para o sistema (no endereço próprio do consultório, se houver)
        $('co-area').hidden = true;
        $('co-sucesso').hidden = false;
        $('co-sucesso').focus();
        setTimeout(() => location.replace(d.redirecionar || '/sistema'), 1500);
        return;
      }
      if (d.precisa_codigo) confEmail.invalidar(d.erro); // código venceu ou já foi usado: ✕ e confirma de novo
      erroCadastro(d);
    } catch {
      alerta('Sem conexão com o servidor. Confira a internet e tente de novo.');
    } finally {
      botao.disabled = false;
      botao.textContent = 'Criar conta e começar o teste';
    }
  });

  const postarJson = async (url, corpo) => {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
    return { ok: r.ok, status: r.status, ...(await r.json().catch(() => ({}))) };
  };
  const erroCadastro = (d) => {
    if (d.status === 409) {
      const link = document.createElement('a');
      link.href = '/entrar.html';
      link.textContent = 'Entrar';
      alerta(d.erro || 'Já existe uma conta com este e-mail.', link);
    } else {
      alerta(d.erro || 'Não foi possível criar a conta agora. Tente de novo.');
    }
  };

  carregar();
})();
