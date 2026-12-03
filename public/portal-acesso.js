// Acesso do paciente ao portal (lado da nutricionista): convite, o que compartilhar, desativar.

async function formAcessoPortal(paciente) {
  const info = await api('GET', `/api/pacientes/${paciente.id}/portal`);
  let acesso = info.acesso;
  const marcados = { ...(acesso?.compartilhar || info.padrao) };

  const campoEmail = h('input', { type: 'email', value: acesso?.email || info.email_paciente || '', placeholder: 'email@do-paciente.com', autocomplete: 'off' });
  const caixas = h('div.lista-config', {}, Object.entries(info.opcoes).map(([k, rotulo]) => {
    const cb = h('input', { type: 'checkbox', checked: !!marcados[k], role: 'switch', 'aria-checked': String(!!marcados[k]) });
    cb.addEventListener('change', () => { marcados[k] = cb.checked; cb.setAttribute('aria-checked', String(cb.checked)); if (acesso) salvarCompartilhar(); });
    return h('label.linha-config', {}, h('span.texto-config', {}, h('b', { texto: rotulo }), k === 'exames' ? h('small', { texto: 'Mostra os valores e as faixas de referência.' }) : null), h('span.chave-config', {}, cb));
  }));
  const status = h('div.status-portal');
  const resultado = h('div.resultado-convite', { hidden: true });
  const erro = h('p.erro', { hidden: true });

  let espera = null;
  const salvarCompartilhar = () => {
    clearTimeout(espera);
    espera = setTimeout(async () => {
      try { acesso = (await api('PUT', `/api/pacientes/${paciente.id}/portal`, { compartilhar: marcados })).acesso; aviso('Compartilhamento atualizado.'); } catch (e) { aviso(e.message); }
    }, 400);
  };

  const desenharStatus = () => {
    if (!acesso) { status.replaceChildren(h('p.sub', { texto: 'Este paciente ainda não tem acesso ao portal.' })); return; }
    const quando = (t) => `${dataBR(t.slice(0, 10))} às ${t.slice(11, 16)}`;
    status.replaceChildren(
      h('div.linha-status-portal', {},
        h(`span.selo-status.${!acesso.ativo ? 'alto' : acesso.senha_criada ? 'ideal' : 'baixo'}`, {
          texto: !acesso.ativo ? 'Acesso desativado' : acesso.senha_criada ? 'Acesso ativo' : 'Convite enviado — aguardando a senha',
        }),
        h('small', { texto: acesso.ultimo_acesso ? `Último acesso: ${quando(acesso.ultimo_acesso)}` : acesso.convite_valido_ate ? `Convite vale até ${quando(acesso.convite_valido_ate)}` : '' })),
      h('div.acoes', {},
        h('button.btn.btn-mini', {
          type: 'button', texto: acesso.ativo ? 'Desativar acesso' : 'Reativar acesso',
          onclick: async () => {
            try { acesso = (await api('PUT', `/api/pacientes/${paciente.id}/portal`, { ativo: !acesso.ativo })).acesso; desenharStatus(); aviso(acesso.ativo ? 'Acesso reativado.' : 'Acesso desativado: o paciente saiu do portal.'); } catch (e) { aviso(e.message); }
          },
        }),
        h('button.btn.btn-mini.perigo', {
          type: 'button', texto: 'Remover acesso',
          onclick: async () => {
            if (!confirm(`Remover o acesso de ${paciente.nome} ao portal? Os dados do paciente não são apagados.`)) return;
            try { await api('DELETE', `/api/pacientes/${paciente.id}/portal`); acesso = null; desenharStatus(); resultado.hidden = true; aviso('Acesso removido.'); } catch (e) { aviso(e.message); }
          },
        })));
  };

  const gerarConvite = async (comEmail) => {
    erro.hidden = true;
    try {
      const r = await api('POST', `/api/pacientes/${paciente.id}/portal/convite`, { email: campoEmail.value, compartilhar: marcados, enviar_email: comEmail });
      acesso = r.acesso;
      desenharStatus();
      const msg = `Olá, ${primeiroNome(paciente.nome)}! Liberei um acesso para você acompanhar sua evolução, seu plano alimentar e suas consultas pelo celular. Crie sua senha neste link (vale por ${r.valido_dias} dias): ${r.link}`;
      resultado.replaceChildren(
        h('p', {}, h('b', { texto: comEmail ? (r.email_enviado ? 'Convite enviado por e-mail. ' : `${r.email_motivo || 'Não foi possível enviar o e-mail agora.'} `) : 'Convite criado. ' }),
          `Você também pode mandar o link (vale por ${r.valido_dias} dias):`),
        h('code.link-convite', { texto: r.link }),
        h('div.acoes', {},
          h('button.btn.btn-mini', { type: 'button', onclick: async () => { await navigator.clipboard.writeText(r.link).catch(() => {}); aviso('Link copiado.'); } }, icone('copiar', 15), 'Copiar link'),
          paciente.telefone ? h('button.btn.btn-mini', { type: 'button', 'data-whatsapp': true, onclick: () => abrirWhatsApp(paciente.telefone, msg) }, icone('whatsapp', 15), 'Enviar pelo WhatsApp') : null));
      resultado.hidden = false;
    } catch (e) { erro.textContent = e.message; erro.hidden = false; }
  };

  desenharStatus();
  // o portal do paciente faz parte do plano Ultra: sem ele, explica e deixa só desativar/remover acessos antigos
  // o portal (e o plano Ultra) estão em construção: o plano não está à venda por enquanto
  if (info.recurso === false) {
    abrirGaveta(h('div.form-portal', {},
      h('p.sub.mini', {}, 'Portal do paciente ', h('span.selo-construcao', { texto: 'Em construção' })),
      h('h2.titulo-detalhe', { texto: 'Em construção: em breve no plano Ultra' }),
      h('p', { texto: 'Com o portal, o paciente vai acompanhar pelo celular a evolução do peso e das medidas, as metas, o plano alimentar e as consultas — e confirmar a presença sozinho.' }),
      h('p.sub', { texto: 'Estamos testando esta área. Avisaremos quando ela estiver disponível.' }),
      acesso ? [h('h3.titulo-secao-portal', { texto: 'Acesso já existente' }), status] : null));
    return;
  }
  abrirGaveta(h('div.form-portal', {},
    h('p.sub.mini', {}, 'Portal do paciente ', h('span.selo-construcao', { texto: 'Em teste', title: 'Área em construção: versão de teste' })),
    h('h2.titulo-detalhe', { texto: paciente.nome }),
    h('p.sub', { texto: 'O paciente entra pelo site com e-mail e senha e vê só o que você marcar abaixo. Anamnese, anotações dos atendimentos e informações clínicas do cadastro nunca aparecem.' }),
    status,
    h('div.campos.margem-topo', {}, h('label.largo', {}, 'E-mail do paciente (usado para entrar)', campoEmail)),
    h('h3.titulo-secao-portal', { texto: 'O que o paciente vê' }),
    caixas,
    erro,
    resultado,
    h('div.acoes.fim.margem-topo', {},
      h('button.btn', { type: 'button', onclick: () => gerarConvite(false) }, icone('copiar', 16), acesso ? 'Novo link de acesso' : 'Gerar link'),
      h('button.btn.primario', { type: 'button', onclick: () => gerarConvite(true) }, icone('email', 16), acesso ? 'Reenviar convite por e-mail' : 'Enviar convite por e-mail')),
    h('p.sub.mini', { texto: 'Portal: ', }, h('a', { href: '/portal.html', target: '_blank', rel: 'noopener', texto: `${location.origin}/portal.html` }))));
}

// ---------- Endereço próprio do consultório (Configurações › Página do consultório) ----------
// Carrega sozinho (não atrasa a tela); só a responsável pela conta altera.
// Em construção (true): mostra o endereço, mas o link e os botões ficam desativados. Liberado a pedido do usuário.
const ENDERECO_EM_CONSTRUCAO = false;
function cartaoEnderecoConsultorio() {
  const cartao = h('section.cartao.cartao-endereco.margem-baixo', {}, h('p.sub', { texto: 'Carregando o endereço…' }));
  (async () => {
    let e;
    try { e = await api('GET', '/api/endereco'); } catch { cartao.remove(); return; }
    if (!e.subdominios) { cartao.remove(); return; }
    const input = h('input', { value: e.slug, maxlength: 40, spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Endereço' });
    const info = h('small.sub', { 'aria-live': 'polite' });
    const salvar = h('button.btn.primario', { type: 'button', texto: 'Salvar endereço', hidden: true });
    input.addEventListener('input', () => {
      input.value = input.value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 40);
      salvar.hidden = input.value === e.slug;
      info.textContent = salvar.hidden ? '' : `Novo endereço: ${input.value}.${e.dominio}`;
    });
    salvar.addEventListener('click', async () => {
      if (!confirm(`Mudar o endereço para ${input.value}.${e.dominio}?\n\nO endereço antigo (${e.slug}.${e.dominio}) deixa de funcionar: avise a equipe e reenvie os convites do portal aos pacientes. Todos precisarão entrar de novo.`)) return;
      try {
        const r = await api('PUT', '/api/endereco', { slug: input.value });
        aviso('Endereço alterado. Abrindo o novo endereço…');
        setTimeout(() => { location.href = `${r.endereco}/entrar.html`; }, 1200);
      } catch (err) { info.textContent = err.message; info.className = 'sub endereco-ruim'; }
    });
    if (ENDERECO_EM_CONSTRUCAO) {
      const desativado = { type: 'button', disabled: true, 'aria-disabled': 'true', title: 'Em construção' };
      cartao.replaceChildren(
        h('h2', {}, icone('consultorio', 18, 'ic-texto'), 'Endereço do consultório', h('span.selo-construcao', { texto: 'Em construção!' })),
        h('p.sub', { texto: 'É por este endereço que a sua equipe entra no sistema e os seus pacientes acessam o portal. Esta parte ainda está em construção: por enquanto, o link e os botões ficam desativados.' }),
        h('div.linha-endereco', {},
          h('span.link-endereco.desativado', { 'aria-disabled': 'true', texto: e.endereco.replace(/^https?:\/\//, '') }),
          h('button.btn.btn-mini', desativado, icone('copiar', 15), 'Copiar'),
          h('button.btn.btn-mini', desativado, icone('olho', 15), 'Portal do paciente')),
        ehAdmin() ? h('div.acoes.margem-topo', {}, h('button.btn.btn-mini', desativado, 'Mudar o endereço')) : null);
      return;
    }
    cartao.replaceChildren(
      h('h2', {}, icone('consultorio', 18, 'ic-texto'), 'Endereço do consultório'),
      h('p.sub', { texto: 'É por este endereço que a sua equipe entra no sistema e os seus pacientes acessam o portal.' }),
      h('div.linha-endereco', {},
        h('a.link-endereco', { href: e.endereco, target: '_blank', rel: 'noopener', texto: e.endereco.replace(/^https?:\/\//, '') }),
        h('button.btn.btn-mini', { type: 'button', onclick: async () => { await navigator.clipboard.writeText(e.endereco).catch(() => {}); aviso('Endereço copiado.'); } }, icone('copiar', 15), 'Copiar'),
        h('a.btn.btn-mini', { href: `${e.endereco}/portal.html`, target: '_blank', rel: 'noopener' }, icone('olho', 15), 'Portal do paciente')),
      ehAdmin() ? h('details.margem-topo', {},
        h('summary', { texto: 'Mudar o endereço' }),
        h('div.campos.margem-topo', {}, h('label.largo', {}, 'Novo endereço', h('span.endereco-dominio', {}, input, h('span', { texto: `.${e.dominio}` })))),
        info, h('div.acoes.margem-topo', {}, salvar)) : null);
  })();
  return cartao;
}
