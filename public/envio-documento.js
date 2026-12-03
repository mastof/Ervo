// Enviar ao paciente a folha da prévia do PDF (plano, consulta, relatório…) por LINK SEGURO (src/envios.js).
// O que vai é exatamente o que está na tela (nome dos alimentos, opções, cores): a folha é copiada com as imagens
// embutidas. O paciente abre o link, confirma a data de nascimento (ou o fim do telefone) e pode salvar em PDF.
// Canais: e-mail (o Ervo envia só o link), WhatsApp (abre a conversa com o modelo "Envio de documento"; com a
// integração, vai sozinho) e copiar o link.

const TIPOS_IMAGEM_ENVIO = /^image\/(png|jpeg|webp|gif|svg\+xml)$/;

async function imagemEmDataUri(url) {
  const r = await fetch(url, { credentials: 'same-origin', cache: 'force-cache' });
  if (!r.ok) throw new Error('imagem');
  const blob = await r.blob();
  if (!TIPOS_IMAGEM_ENVIO.test(blob.type)) throw new Error('tipo');
  return new Promise((ok, falha) => {
    const leitor = new FileReader();
    leitor.onload = () => ok(String(leitor.result));
    leitor.onerror = () => falha(new Error('leitura'));
    leitor.readAsDataURL(blob);
  });
}

// a folha como ela está, com logo, fotos e gráficos embutidos (o paciente não tem login para buscar as imagens)
async function retratoDaFolha(folha) {
  const copia = folha.cloneNode(true);
  copia.style.removeProperty('zoom');
  // canvas não copia o desenho: vira imagem
  const telas = folha.querySelectorAll('canvas');
  copia.querySelectorAll('canvas').forEach((c, i) => {
    try { c.replaceWith(h('img', { src: telas[i].toDataURL('image/png'), alt: '', style: c.getAttribute('style') || '' })); } catch { c.remove(); }
  });
  await Promise.all([...copia.querySelectorAll('img')].map(async (img) => {
    const src = img.getAttribute('src') || '';
    if (src.startsWith('data:image/')) return;
    try { img.setAttribute('src', await imagemEmDataUri(new URL(src, location.href).href)); } catch { img.remove(); }
  }));
  return copia.outerHTML;
}

const CANAIS_ENVIO = [['email', 'E-mail'], ['whatsapp', 'WhatsApp'], ['link', 'Só o link']];
const ROTULO_CANAL = { email: 'por e-mail', whatsapp: 'pelo WhatsApp', link: 'link copiado' };
const NOME_TIPO_DOC = { plano: 'plano alimentar', consulta: 'resumo da consulta', relatorio: 'relatório de acompanhamento' };

async function abrirEnvioDocumento({ pacienteId, tipo, titulo, folha }) {
  let dados, eu;
  try { [dados, eu] = await Promise.all([api('GET', `/api/pacientes/${pacienteId}/envios`), nomeDoConsultorio()]); } catch (e) { return aviso(e.message); }
  const pac = dados.paciente;
  const temWhats = ativo('whatsapp');
  let canal = pac.email ? 'email' : temWhats && pac.telefone ? 'whatsapp' : 'link';
  const textoConfirmacao = { nascimento: 'a sua data de nascimento', telefone: 'os 4 últimos dígitos do seu telefone' }[pac.confirmacao] || '';

  const campoEmail = h('input', { type: 'email', value: pac.email, placeholder: 'email@paciente.com', 'aria-label': 'E-mail do paciente', autocomplete: 'off' });
  const campoTel = h('input', { type: 'tel', value: pac.telefone, placeholder: '(11) 99999-9999', 'aria-label': 'WhatsApp do paciente' });
  const linhaEmail = h('label.campo-envio', {}, 'E-mail do paciente', campoEmail);
  const linhaTel = h('label.campo-envio', {}, 'WhatsApp do paciente', campoTel);
  const segmentos = h('div.segmentado.canais-envio', { role: 'radiogroup', 'aria-label': 'Como enviar' });
  const desenharCanais = () => {
    segmentos.replaceChildren(...CANAIS_ENVIO.filter(([k]) => k !== 'whatsapp' || temWhats).map(([k, t]) => h('button', {
      type: 'button', role: 'radio', 'aria-checked': String(canal === k), texto: t, onclick: () => { canal = k; desenharCanais(); },
    })));
    linhaEmail.hidden = canal !== 'email';
    linhaTel.hidden = canal !== 'whatsapp';
    botao.textContent = canal === 'email' ? 'Enviar por e-mail' : canal === 'whatsapp' ? 'Criar link e abrir o WhatsApp' : 'Criar link';
  };

  const seguranca = pac.confirmacao
    ? h('p.nota-envio', {}, icone('escudo', 15), `Para abrir, o paciente confirma ${textoConfirmacao}. O link vale ${dados.dias_validade} dias e você pode desativá-lo a qualquer momento.`)
    : h('p.aviso-config', {}, '⚠ Este paciente não tem data de nascimento nem telefone no cadastro: qualquer pessoa com o link conseguirá abrir. ',
      h('a', { href: `#/paciente/${pacienteId}/cadastro`, texto: 'Completar o cadastro' }), ' antes de enviar é mais seguro.');

  const resultado = h('div.resultado-envio', { hidden: true });
  const erro = h('p.erro', { role: 'alert', hidden: true });
  const historico = h('div.historico-envios');
  const botao = h('button.btn.primario', { type: 'button' });

  const desenharHistorico = () => {
    if (!dados.envios.length) return historico.replaceChildren();
    historico.replaceChildren(h('h3', { texto: 'Enviados a este paciente' }), h('ul', {}, dados.envios.map((e) => h('li', {},
      h('span', {},
        h('b', { texto: e.titulo }),
        h('small', { texto: `${dataBR(String(e.criado_em).slice(0, 10))} · ${ROTULO_CANAL[e.canal] || e.canal}${e.visto_em ? ` · aberto ${e.vezes_visto}×` : ' · ainda não aberto'}${e.ativo ? '' : e.revogado_em ? ' · desativado' : ' · expirado'}` })),
      e.ativo ? h('button.btn.btn-mini', {
        type: 'button', texto: 'Desativar link',
        onclick: async (ev) => {
          if (!confirm('Desativar este link? O paciente não conseguirá mais abrir o documento por ele.')) return;
          ev.currentTarget.disabled = true;
          try {
            const r = await api('DELETE', `/api/envios/${e.id}`);
            Object.assign(e, r); desenharHistorico(); aviso('Link desativado.');
          } catch (err) { aviso(err.message); ev.currentTarget.disabled = false; }
        },
      }) : null))));
  };

  const mostrarResultado = (link, envio) => {
    const msg = preencherMensagem('documento', {
      ...varsPaciente(pac, eu), documento: NOME_TIPO_DOC[tipo] || titulo.toLowerCase(), link,
      validade: String(dados.dias_validade), confirmacao: textoConfirmacao || null,
    });
    const campoLink = h('input', { value: link, readonly: true, 'aria-label': 'Link do documento' });
    campoLink.addEventListener('focus', () => campoLink.select());
    const whats = canal === 'whatsapp' ? linkWhatsApp(campoTel.value || pac.telefone, msg) : null;
    resultado.replaceChildren(
      h('p.ok-envio', {}, icone('check', 16), envio.canal === 'email' ? `Enviado para ${envio.enviado_para}.` : 'Link criado.'),
      h('div.linha-link-envio', {}, campoLink, botaoCopiar(link, 'Link')),
      whats ? h('a.btn.primario', { href: whats, target: '_blank', rel: 'noopener', 'data-whatsapp': true }, icone('whatsapp', 16), 'Abrir no WhatsApp') : null,
      canal === 'whatsapp' && !whats ? h('p.aviso-config', { texto: 'Informe um telefone para abrir o WhatsApp, ou copie o link.' }) : null,
      canal !== 'email' ? h('details.msg-envio', {}, h('summary', { texto: 'Mensagem pronta' }), h('p', { texto: msg }), botaoCopiar(msg, 'Mensagem')) : null);
    resultado.hidden = false;
  };

  botao.onclick = async () => {
    erro.hidden = true;
    if (canal === 'email' && !campoEmail.value.trim()) { erro.textContent = 'Informe o e-mail do paciente.'; erro.hidden = false; return campoEmail.focus(); }
    botao.disabled = true;
    const antes = botao.textContent;
    botao.textContent = 'Preparando…';
    try {
      const html = await retratoDaFolha(folha);
      const r = await api('POST', `/api/pacientes/${pacienteId}/envios`, { tipo, titulo, html, canal, email: campoEmail.value.trim(), telefone: campoTel.value.trim() });
      dados.envios.unshift(r.envio);
      desenharHistorico();
      mostrarResultado(r.link, r.envio);
    } catch (e) {
      erro.textContent = e.message; erro.hidden = false;
    } finally {
      botao.disabled = false; botao.textContent = antes;
    }
  };

  desenharCanais();
  desenharHistorico();
  abrirGaveta(h('div.envio-documento', {},
    h('p.sub.mini', { texto: 'Enviar ao paciente' }),
    h('h2.titulo-detalhe', { texto: titulo }),
    h('p.sub', { texto: `Vai exatamente como está na prévia, para ${pac.nome}.` }),
    segmentos, linhaEmail, linhaTel, seguranca, erro,
    h('div.acoes', {}, h('button.btn', { type: 'button', 'data-fechar': true, texto: 'Fechar' }), botao),
    resultado,
    historico));
}
