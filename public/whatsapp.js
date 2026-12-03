// WhatsApp do consultório: conexão do número (QR code, gateways ou API oficial), respostas automáticas por regra
// (sem IA), lembretes de consulta, alertas, fila de envio e respostas. As conversas ficam em conversas.js.
// Tela "Conexão e regras" (03/12/2026): painel de status no topo e uma seção por vez (Conexão, Respostas automáticas,
// Lembretes, Alertas, Histórico). Trocar de seção só mostra/esconde: o que foi digitado nas outras continua lá.

const STATUS_WA = {
  CONNECTED: { rotulo: 'Conectado', classe: 'ideal' },
  QRCODE: { rotulo: 'Aguardando leitura do QR code', classe: 'baixo' },
  INITIALIZING: { rotulo: 'Iniciando…', classe: 'baixo' },
  CLOSED: { rotulo: 'Desconectado', classe: 'alto' },
  GATEWAY: { rotulo: 'Dados da conexão preenchidos', classe: 'ideal' },
  INCOMPLETO: { rotulo: 'Faltam dados da conexão', classe: 'alto' },
  DESLIGADO: { rotulo: 'Desligado', classe: 'neutro' },
  SUSPENSO: { rotulo: 'Pausado: assinatura não está em dia', classe: 'alto' },
};
// campos de cada conector na tela: [chave, rótulo, secreto?, dica]
const CAMPOS_WA = {
  evolution: [['url', 'Endereço da Evolution API', false, 'https://sua-evolution.exemplo.com'], ['instancia', 'Nome da instância', false, ''], ['chave', 'API key', true, '']],
  zapi: [['instancia', 'ID da instância', false, ''], ['token', 'Token da instância', true, ''], ['client_token', 'Client-Token (segurança da conta)', true, 'Opcional']],
  uazapi: [['url', 'Endereço da UAZAPI', false, 'https://sua-instancia.uazapi.com'], ['token', 'Token da instância', true, '']],
  waha: [['url', 'Endereço do WAHA', false, 'https://seu-waha.exemplo.com'], ['sessao', 'Sessão', false, 'default'], ['chave', 'X-Api-Key', true, 'Opcional']],
  meta: [['phone_id', 'Phone Number ID', false, ''], ['token', 'Token de acesso permanente', true, ''], ['app_secret', 'App Secret (confere a assinatura)', true, '']],
};
const DICA_CONECTOR_WA = {
  qr: 'Lê o QR code com o celular do consultório, como o WhatsApp Web. Não oficial: o WhatsApp pode bloquear números que usam automação.',
  evolution: 'Gateway não oficial que você hospeda ou contrata. Cadastre o endereço de entrada abaixo como webhook (evento MESSAGES_UPSERT).',
  zapi: 'Serviço pago, não oficial. No painel da Z-API, cole o endereço de entrada abaixo em "Ao receber".',
  uazapi: 'Serviço não oficial. No painel da UAZAPI, cadastre o endereço de entrada abaixo como webhook de mensagens.',
  waha: 'Gateway não oficial que você hospeda. Cadastre o endereço de entrada abaixo como webhook (eventos message e message.any).',
  meta: 'API oficial da Meta: número verificado no Gerenciador do WhatsApp. No app da Meta, cadastre o endereço de entrada e o token de verificação abaixo e assine o campo "messages". A Meta cobra as conversas que o consultório inicia (como os lembretes) e só deixa responder livremente até 24 h depois da última mensagem do paciente.',
};
// resumo de uma linha em cada cartão de "Como conectar"
const RESUMO_CONECTOR_WA = {
  qr: 'Celular do consultório, como no WhatsApp Web.',
  evolution: 'Gateway que você hospeda ou contrata.',
  zapi: 'Serviço pago de terceiros.',
  uazapi: 'Serviço de terceiros.',
  waha: 'Gateway que você hospeda.',
  meta: 'Número verificado na Meta. Cobra as conversas que o consultório inicia.',
};
const DIAS_SEMANA_WA = [[1, 'Seg'], [2, 'Ter'], [3, 'Qua'], [4, 'Qui'], [5, 'Sex'], [6, 'Sáb'], [0, 'Dom']];
const STATUS_FILA = { pendente: ['Na fila', 'baixo'], enviado: ['Enviada', 'ideal'], erro: ['Erro', 'alto'], cancelado: ['Cancelada', 'cancelada'] };
const TIPOS_FILA = { lembrete: 'Lembrete', resposta: 'Resposta automática', avulsa: 'Mensagem', campanha: 'Mensagem para lista', teste: 'Teste', alerta: 'Alerta para a nutricionista', conversa: 'Resposta da equipe', automatica: 'Resposta automática' };
const SECOES_WA = [['conexao', 'Conexão', 'whatsapp'], ['automaticas', 'Respostas automáticas', 'mensagem'], ['lembretes', 'Lembretes', 'calendario'], ['alertas', 'Alertas', 'sino'], ['historico', 'Histórico', 'lista']];

let pollWhatsApp = null;
let secaoWhatsApp = null; // seção aberta; volta ao padrão quando a pessoa sai da tela
window.addEventListener('hashchange', () => { if (rotaAtual() !== '#/whatsapp') secaoWhatsApp = null; });

async function telaWhatsApp() {
  const vez = vezDaTela;
  clearTimeout(pollWhatsApp);
  const [estado, fila, recebidas, pacientes, auto] = await Promise.all([
    api('GET', '/api/whatsapp/estado'), api('GET', '/api/whatsapp/fila'), api('GET', '/api/whatsapp/recebidas'), api('GET', '/api/pacientes?ativo=1'),
    api('GET', '/api/whatsapp/automaticas'),
  ]);
  const cfg = { ...estado.config };
  const st = STATUS_WA[estado.conexao.status] || { rotulo: estado.conexao.status, classe: 'neutro' };
  const autorizados = pacientes.filter((p) => p.wa_autoriza).length;
  const pendentes = recebidas.filter((r) => r.acao === 'remarcar' && !r.resolvida);
  // quem chega pelo aviso "pediu para remarcar" cai direto no Histórico
  if (!secaoWhatsApp) secaoWhatsApp = pendentes.length ? 'historico' : 'conexao';
  const salvarCfg = async (parcial, msg = 'Configuração salva.') => {
    // se o servidor recusar, mostra o motivo e mantém o que foi digitado na tela
    try { await api('PUT', '/api/whatsapp/config', parcial); } catch (e) { aviso(e.message); return; }
    aviso(msg);
    telaWhatsApp();
  };
  // botões que só chamam o servidor e redesenham: mostra o erro em vez de falhar em silêncio
  const tentar = (fn) => async () => { try { await fn(); } catch (e) { aviso(e.message); } telaWhatsApp(); };

  // enquanto conecta, atualiza sozinho (QR code muda a cada ~20 s)
  if (cfg.ativo && cfg.conector === 'qr' && ['QRCODE', 'INITIALIZING'].includes(estado.conexao.status)) {
    pollWhatsApp = setTimeout(() => { if (rotaAtual() === '#/whatsapp') telaWhatsApp(); }, 4000);
  }

  const chave = (rotulo, descricao, marcado, aoMudar) => {
    const cb = h('input', { type: 'checkbox', checked: marcado, role: 'switch', 'aria-checked': String(marcado) });
    cb.addEventListener('change', () => { cb.setAttribute('aria-checked', String(cb.checked)); aoMudar(cb.checked); });
    return h('label.linha-config', {}, h('span.texto-config', {}, h('b', { texto: rotulo }), descricao ? h('small', { texto: descricao }) : null), h('span.chave-config', {}, cb));
  };
  // chave que também apaga (visualmente) o bloco que ela controla
  const chaveDoBloco = (bloco, rotulo, descricao, marcado, aoMudar) => {
    bloco.classList.toggle('desligado', !marcado);
    return chave(rotulo, descricao, marcado, (v) => { bloco.classList.toggle('desligado', !v); aoMudar(v); });
  };
  // botões {nome}, {data}… que inserem a variável no último campo de texto usado
  const botoesVariaveis = (vars, campoAlvo) => h('div.variaveis-wa', {}, h('small', { texto: 'Inserir:' }), vars.map((v) => h('button.chip', {
    type: 'button', texto: v, onclick: () => {
      const campo = campoAlvo();
      if (!campo) return;
      const i = campo.selectionStart ?? campo.value.length;
      campo.setRangeText(v, i, campo.selectionEnd ?? i, 'end');
      campo.focus();
      campo.dispatchEvent(new Event('input'));
    },
  })));

  // ======================= painel de status (topo) =======================
  const ligado = !!cfg.ativo;
  const stPainel = ligado ? st : STATUS_WA.DESLIGADO;
  const oficial = cfg.conector === 'meta';
  const chaveLigar = h('input', { type: 'checkbox', checked: ligado, role: 'switch', 'aria-checked': String(ligado), 'aria-label': 'WhatsApp do consultório ligado' });
  chaveLigar.addEventListener('change', () => salvarCfg({ ativo: chaveLigar.checked }, chaveLigar.checked ? 'WhatsApp ligado.' : 'WhatsApp desligado.'));
  const resumo = (rotulo, valor, ok) => h(`span.resumo-wa${ok ? '.ok' : ''}`, {}, h('i'), rotulo, ' ', h('b', { texto: valor }));
  const painel = h(`section.cartao.painel-wa.${stPainel.classe}`, {},
    h('div.marca-painel-wa', {}, icone('whatsapp', 26), h('span.ponto-wa')),
    h('div.texto-painel-wa', {},
      h('small', { texto: 'WhatsApp do consultório' }),
      h('strong', { texto: stPainel.rotulo }),
      h('span.sub', { texto: [estado.conexao.numero ? `+${estado.conexao.numero}` : null, `via ${estado.conectores[cfg.conector] || cfg.conector}`].filter(Boolean).join(' · ') })),
    h('label.ligar-painel-wa', {}, h('span', { texto: ligado ? 'Ligado' : 'Desligado' }), h('span.chave-config', {}, chaveLigar)),
    h('div.resumos-wa', {},
      resumo('Respostas automáticas', auto.ativo ? 'ligadas' : 'desligadas', auto.ativo),
      resumo('Lembretes', cfg.lembrete_ativo ? 'ligados' : 'desligados', cfg.lembrete_ativo),
      resumo('Autorizaram lembretes', `${autorizados} de ${pacientes.length}`, autorizados > 0),
      estado.limite_dia ? h('span.resumo-wa', { title: 'Lembretes, mensagens e testes enviados hoje. Respostas e alertas não contam. Acima do limite, o restante sai amanhã (proteção contra bloqueio do número).' },
        h('i'), 'Envios hoje ', h('b', { texto: `${estado.enviadas_hoje}/${estado.limite_dia}` })) : null),
    h(`p.nota-painel-wa${oficial ? '.oficial' : ''}`, {},
      icone(oficial ? 'escudo' : 'alerta', 16),
      oficial
        ? h('span', {}, h('b', { texto: 'API oficial da Meta. ' }), 'Envie lembretes só para quem autorizou e sem dados de saúde na mensagem.')
        : h('span', {}, h('b', { texto: `Conexão não oficial (${estado.conectores[cfg.conector]}). ` }),
          'Use um número só do consultório: o WhatsApp pode bloquear números que usam automação. Envie apenas para quem autorizou e sem dados de saúde na mensagem.')));

  // ======================= Conexão =======================
  const dc = estado.dados_conexao; // só para a responsável (segredos chegam mascarados: ••••1234)
  let conEscolhido = cfg.conector;
  const camposConector = h('div.campos.campos-conector');
  const valores = {};
  const copiar = (texto) => h('button.btn.btn-mini', { type: 'button', onclick: () => navigator.clipboard?.writeText(texto).then(() => aviso('Copiado.'), () => aviso('Não deu para copiar: selecione e copie.')) }, icone('copiar', 14), 'Copiar');
  const desenharCampos = () => {
    const con = conEscolhido;
    camposConector.replaceChildren(h('p.dica-wa.largo', {}, icone('alerta', 16), h('span', { texto: DICA_CONECTOR_WA[con] })));
    for (const [k, rotulo, secreto, dica] of CAMPOS_WA[con] || []) {
      const campo = h('input', { type: secreto ? 'password' : 'text', autocomplete: 'off', spellcheck: 'false', placeholder: secreto && dc?.[con]?.[k] ? `${dc[con][k]} (salvo — deixe assim para manter)` : dica });
      if (!secreto) campo.value = dc?.[con]?.[k] || '';
      valores[`${con}.${k}`] = campo;
      camposConector.append(h('label.largo', {}, rotulo, campo));
    }
    if (con !== 'qr' && con === cfg.conector && dc?.endereco_entrada) {
      camposConector.append(h('div.largo.entrada-wa', {}, h('span.rotulo-campo', { texto: 'Endereço de entrada (webhook) — trate como senha' }), h('code', { texto: dc.endereco_entrada }), copiar(dc.endereco_entrada)));
      // append(null) escreveria "null" na tela
      if (dc.token_verificacao) camposConector.append(h('div.largo.entrada-wa', {}, h('span.rotulo-campo', { texto: 'Token de verificação (Verify token)' }), h('code', { texto: dc.token_verificacao }), copiar(dc.token_verificacao)));
    } else if (con !== 'qr' && con !== cfg.conector) {
      camposConector.append(h('p.sub.mini.largo', { texto: 'O endereço de entrada (webhook) aparece aqui depois de salvar.' }));
    }
  };
  const cartoesConector = dc ? h('div.conectores-wa', { role: 'radiogroup', 'aria-label': 'Como conectar' }, Object.entries(estado.conectores).map(([k, t]) => {
    const r = h('input', { type: 'radio', name: 'conector-wa', value: k, checked: k === conEscolhido });
    r.addEventListener('change', () => { if (r.checked) { conEscolhido = k; desenharCampos(); } });
    return h('label.conector-wa', {}, r,
      h('span.topo-conector-wa', {}, h('b', { texto: t }), h(`span.selo-conector-wa${k === 'meta' ? '.oficial' : ''}`, { texto: k === 'meta' ? 'Oficial' : 'Não oficial' })),
      h('small', { texto: RESUMO_CONECTOR_WA[k] || '' }),
      k === cfg.conector ? h('span.em-uso-wa', { texto: 'Em uso' }) : null);
  })) : null;
  if (dc) desenharCampos();
  const salvarConexao = async (extra = {}) => {
    const con = conEscolhido;
    if (cfg.conector === 'qr' && con !== 'qr' && estado.conexao.status === 'CONNECTED'
      && !confirm('Trocar de conexão desvincula o número lido pelo QR code. Continuar?')) return;
    const dados = {};
    for (const [k, , secreto] of CAMPOS_WA[con] || []) {
      const v = valores[`${con}.${k}`].value.trim();
      if (secreto && !v) continue; // vazio = mantém o que estava salvo
      dados[k] = v;
    }
    try { await api('PUT', '/api/whatsapp/conexao', { conector: con, [con]: dados, ...extra }); aviso('Conexão salva.'); } catch (e) { aviso(e.message); return; }
    telaWhatsApp();
  };
  const ehQr = cfg.conector === 'qr';
  const btnAtualizar = h('button.btn', { type: 'button', onclick: () => telaWhatsApp() }, icone('atualizar', 16), 'Atualizar');

  // situação do número: desligado, QR code na tela, conectado ou dados do gateway
  let situacao;
  if (!ligado) {
    situacao = h('div.situacao-wa.vazia', {}, icone('whatsapp', 22),
      h('div', {}, h('b', { texto: 'O WhatsApp está desligado.' }),
        h('small', { texto: estado.pode_administrar ? 'Ligue no topo da página para conectar o número e usar as conversas.' : 'A responsável pela conta liga e conecta o número.' })));
  } else if (ehQr && estado.conexao.status === 'QRCODE' && estado.conexao.qrcode) {
    situacao = h('div.situacao-wa.qr', {},
      h('figure.qr-wa', {}, h('img', { src: estado.conexao.qrcode, alt: 'QR code para conectar o WhatsApp' })),
      h('div.passos-qr-wa', {},
        h('b', { texto: 'Conecte o celular do consultório' }),
        h('ol', {},
          h('li', { texto: 'Abra o WhatsApp no celular.' }),
          h('li', {}, 'Toque em ', h('b', { texto: 'Configurações › Dispositivos conectados' }), '.'),
          h('li', {}, 'Toque em ', h('b', { texto: 'Conectar um dispositivo' }), ' e aponte para este código.')),
        h('small.sub', { texto: 'O código muda a cada 20 segundos e esta tela atualiza sozinha.' }),
        h('div.acoes', {},
          h('button.btn', { type: 'button', onclick: tentar(() => api('POST', '/api/whatsapp/conectar')) }, icone('atualizar', 16), 'Gerar novo QR code'))));
  } else if (ehQr && estado.conexao.status === 'CONNECTED') {
    situacao = h('div.situacao-wa.ok', {}, h('span.marca-ok-wa', {}, icone('check', 22)),
      h('div', {}, h('b', { texto: 'Número conectado' }),
        h('small', { texto: estado.conexao.numero ? `+${estado.conexao.numero} · lido pelo QR code` : 'Lido pelo QR code' })),
      h('div.acoes', {},
        h('button.btn.perigo', {
          type: 'button', onclick: async () => { if (!confirm('Desconectar este número do Ervo? O aparelho é desvinculado e, para voltar, será preciso ler o QR code de novo. Os lembretes param até lá.')) return; await tentar(() => api('POST', '/api/whatsapp/desconectar'))(); },
        }, 'Desconectar número'),
        btnAtualizar));
  } else if (ehQr) {
    situacao = h(`div.situacao-wa.${st.classe}`, {}, icone('whatsapp', 22),
      h('div', {}, h('b', { texto: st.rotulo }),
        h('small', { texto: estado.conexao.erro || (estado.conexao.status === 'INITIALIZING' ? 'Preparando o QR code…' : 'Toque em Conectar para mostrar o QR code.') })),
      h('div.acoes', {},
        estado.conexao.status !== 'SUSPENSO' ? h('button.btn.primario', { type: 'button', onclick: tentar(() => api('POST', '/api/whatsapp/conectar')) }, icone('whatsapp', 16), 'Conectar') : null,
        btnAtualizar));
  } else {
    situacao = h(`div.situacao-wa.${st.classe}`, {}, icone(st.classe === 'ideal' ? 'check' : 'alerta', 22),
      h('div', {}, h('b', { texto: st.rotulo }),
        h('small', { texto: estado.conexao.erro || (estado.conexao.numero ? `+${estado.conexao.numero} · via ${estado.conectores[cfg.conector]}` : `Via ${estado.conectores[cfg.conector]}.`) })),
      h('div.acoes', {}, btnAtualizar));
  }

  // mensagem de teste (dentro de Conexão: é o jeito de conferir se a conexão funciona)
  const telTeste = h('input', { inputmode: 'tel', placeholder: '(00) 00000-0000', maxlength: 15, 'aria-label': 'Telefone' });
  telTeste.addEventListener('input', () => { telTeste.value = mascaraTelefone(telTeste.value); });
  const textoTeste = h('input', { value: 'Teste do Ervo: mensagem automática funcionando! ✅', 'aria-label': 'Texto' });
  const teste = h('div.bloco-wa.teste-wa', {},
    h('h3', { texto: 'Mensagem de teste' }),
    h('p.sub.mini', { texto: 'Mande uma mensagem para um número seu e confira se a conexão está funcionando.' }),
    h('div.linha-teste-wa', {},
      h('label', {}, 'Telefone', telTeste), h('label', {}, 'Texto', textoTeste),
      h('button.btn', {
        type: 'button', onclick: async () => {
          try { await api('POST', '/api/whatsapp/enviar', { telefone: telTeste.value, texto: textoTeste.value }); aviso('Mensagem colocada na fila. Sai em alguns segundos.'); telaWhatsApp(); } catch (e) { aviso(e.message); }
        },
      }, icone('whatsapp', 16), 'Enviar teste')));

  const conexao = h('section.cartao.grupo-config.secao-wa', { 'data-secao': 'conexao' },
    h('h2', {}, icone('whatsapp', 18, 'ic-texto'), 'Conexão'),
    situacao,
    dc ? h('h3.margem-topo', { texto: 'Como conectar' }) : h('p.sub.mini.margem-topo', { texto: `Conexão: ${estado.conectores[cfg.conector]}.` }),
    cartoesConector,
    dc ? camposConector : null,
    dc ? h('div.acoes.fim', {},
      !ehQr && dc.endereco_entrada ? h('button.btn', { type: 'button', onclick: () => { if (confirm('Gerar um endereço de entrada novo? O antigo para de funcionar e você precisa cadastrar o novo no gateway.')) salvarConexao({ novo_endereco: true }); } }, 'Gerar novo endereço') : null,
      h('button.btn.primario', { type: 'button', onclick: () => salvarConexao() }, 'Salvar conexão')) : null,
    teste);

  // ======================= Respostas automáticas (regras fixas, sem IA) =======================
  const regra = { ...auto, boas_vindas: { ...auto.boas_vindas }, fora_horario: { ...auto.fora_horario, dias: [...auto.fora_horario.dias] }, palavras: auto.palavras.map((p) => ({ ...p })) };
  let ultimoCampoAuto = null; // definido depois de criar a mensagem de boas-vindas
  const txtBoas = h('textarea', { rows: 3, 'aria-label': 'Mensagem de boas-vindas' }); txtBoas.value = regra.boas_vindas.texto; ultimoCampoAuto = txtBoas;
  const txtFora = h('textarea', { rows: 3, 'aria-label': 'Mensagem fora do horário' }); txtFora.value = regra.fora_horario.texto;
  const iniFora = h('input', { type: 'time', value: regra.fora_horario.ini, 'aria-label': 'Início do atendimento' });
  const fimFora = h('input', { type: 'time', value: regra.fora_horario.fim, 'aria-label': 'Fim do atendimento' });
  const pausa = h('select', { 'aria-label': 'Pausa depois que a equipe responde' }, [[2, '2 horas'], [6, '6 horas'], [12, '12 horas'], [24, '1 dia'], [72, '3 dias']].map(([v, t]) => h('option', { value: v, texto: t })));
  pausa.value = String(regra.pausa_horas);
  const dias = h('div.dias-wa', { role: 'group', 'aria-label': 'Dias de atendimento' }, DIAS_SEMANA_WA.map(([d, t]) => {
    const cb = h('input', { type: 'checkbox', checked: regra.fora_horario.dias.includes(d) });
    cb.addEventListener('change', () => { regra.fora_horario.dias = cb.checked ? [...regra.fora_horario.dias, d] : regra.fora_horario.dias.filter((x) => x !== d); });
    return h('label.dia-wa', {}, cb, h('span', { texto: t }));
  }));
  const listaPalavras = h('div.palavras-wa');
  const desenharPalavras = () => {
    if (!regra.palavras.length) {
      listaPalavras.replaceChildren(h('p.vazio-wa', { texto: 'Nenhuma palavra-chave ainda. Exemplo: quem escrever "endereço" recebe o endereço do consultório.' }));
      return;
    }
    listaPalavras.replaceChildren(...regra.palavras.map((p, i) => {
      const quando = h('input', { value: p.palavras, placeholder: 'endereço, onde fica, localização', 'aria-label': 'Palavras que disparam' });
      const resp = h('textarea', { rows: 3, 'aria-label': 'Resposta' }); resp.value = p.resposta;
      const liga = h('input', { type: 'checkbox', checked: p.ativo !== false, role: 'switch', 'aria-label': 'Regra ligada' });
      const cartao = h(`div.palavra-wa${p.ativo === false ? '.desligado' : ''}`, {},
        h('div.topo-palavra-wa', {},
          h('b', { texto: `Regra ${i + 1}` }),
          h('label.ligar-palavra-wa', {}, h('span.chave-config', {}, liga), h('span', { texto: p.ativo === false ? 'Desligada' : 'Ligada' })),
          h('button.btn.btn-mini.btn-icone', { type: 'button', 'aria-label': `Remover regra ${i + 1}`, title: 'Remover regra', onclick: () => { regra.palavras.splice(i, 1); desenharPalavras(); } }, icone('lixeira', 15))),
        h('label', {}, 'Quando a mensagem tiver', quando, h('small', { texto: 'Separe as palavras por vírgula.' })),
        h('label', {}, 'Responder', resp));
      quando.addEventListener('input', () => { p.palavras = quando.value; });
      resp.addEventListener('input', () => { p.resposta = resp.value; });
      liga.addEventListener('change', () => { p.ativo = liga.checked; cartao.classList.toggle('desligado', !liga.checked); liga.closest('label').lastChild.textContent = liga.checked ? 'Ligada' : 'Desligada'; });
      return cartao;
    }));
  };
  desenharPalavras();
  const blocoBoas = h('div.bloco-wa');
  blocoBoas.append(
    chaveDoBloco(blocoBoas, 'Boas-vindas', 'Para quem escreve pela primeira vez.', regra.boas_vindas.ativo, (v) => { regra.boas_vindas.ativo = v; }),
    h('label.campo-bloco-wa', {}, 'Mensagem de boas-vindas', txtBoas));
  const blocoFora = h('div.bloco-wa');
  blocoFora.append(
    chaveDoBloco(blocoFora, 'Fora do horário', 'No máximo uma vez a cada 6 horas por contato.', regra.fora_horario.ativo, (v) => { regra.fora_horario.ativo = v; }),
    h('div.campo-bloco-wa', {}, h('span.rotulo-campo', { texto: 'Dias de atendimento' }), dias),
    h('div.horario-wa', {}, h('label', {}, 'Atendimento das', iniFora), h('label', {}, 'Até', fimFora)),
    h('label.campo-bloco-wa', {}, 'Mensagem fora do horário', txtFora));
  const blocosAuto = h('div.blocos-wa', {}, blocoBoas, blocoFora,
    h('div.bloco-wa', {}, h('label.campo-bloco-wa', {}, 'Quando a equipe responde, as automáticas param naquele contato por', pausa)),
    h('div.bloco-wa', {},
      h('div.topo-bloco-wa', {}, h('div', {}, h('h3', { texto: 'Palavras-chave' }), h('small.sub', { texto: 'Nada de orientação de saúde aqui: isso é com a nutricionista.' })),
        h('button.btn.btn-mini', { type: 'button', onclick: () => { if (regra.palavras.length >= 20) return aviso('No máximo 20 regras.'); regra.palavras.push({ palavras: '', resposta: '', ativo: true }); desenharPalavras(); listaPalavras.querySelector('.palavra-wa:last-child input:not([type])')?.focus(); } }, icone('mais', 15), 'Nova palavra-chave')),
      listaPalavras));
  const automaticas = h('section.cartao.grupo-config.secao-wa', { 'data-secao': 'automaticas' },
    h('h2', {}, icone('mensagem', 18, 'ic-texto'), 'Respostas automáticas'),
    h('p.sub.mini', { texto: 'Só regras fixas, sem inteligência artificial: o Ervo nunca responde ao paciente além do que uma secretária responderia. Uma resposta por mensagem, nesta ordem: palavra-chave, fora do horário, boas-vindas. Lembretes (1, 2 e SAIR) continuam como antes.' }),
    h('div.lista-config.mestre-wa', {}, chaveDoBloco(blocosAuto, 'Responder sozinho', 'Liga as regras abaixo para quem escreve ao consultório.', regra.ativo, (v) => { regra.ativo = v; })),
    botoesVariaveis(['{nome}', '{consultorio}', '{nutricionista}', '{endereco}'], () => ultimoCampoAuto),
    blocosAuto,
    h('div.acoes.fim', {},
      h('button.btn.primario', {
        type: 'button', texto: 'Salvar respostas automáticas', onclick: async () => {
          const corpo = {
            ...regra, pausa_horas: Number(pausa.value),
            boas_vindas: { ...regra.boas_vindas, texto: txtBoas.value },
            fora_horario: { ...regra.fora_horario, ini: iniFora.value, fim: fimFora.value, texto: txtFora.value },
          };
          try { await api('PUT', '/api/whatsapp/automaticas', corpo); aviso('Respostas automáticas salvas.'); } catch (e) { aviso(e.message); return; }
          telaWhatsApp();
        },
      })));
  automaticas.addEventListener('focusin', (e) => { if (e.target.matches('textarea')) ultimoCampoAuto = e.target; });

  // ======================= Lembretes =======================
  const campoAntecedencia = h('select', {}, [[2, '2 horas antes'], [12, '12 horas antes'], [24, '24 horas antes'], [48, '48 horas antes']].map(([v, t]) => h('option', { value: v, texto: t })));
  campoAntecedencia.value = String(cfg.antecedencia_h);
  const campoIni = h('input', { type: 'time', value: cfg.janela_ini });
  const campoFim = h('input', { type: 'time', value: cfg.janela_fim });
  const campoIntervalo = h('select', {}, [[15, '15–30 s'], [25, '25–50 s'], [45, '45–90 s'], [90, '1,5–3 min']].map(([v, t]) => h('option', { value: v, texto: t })));
  campoIntervalo.value = String(cfg.intervalo_s);
  const modelo = h('textarea', { rows: 5 }); modelo.value = cfg.modelo_lembrete;
  const respSim = h('textarea', { rows: 2 }); respSim.value = cfg.resposta_confirmou;
  const respRem = h('textarea', { rows: 2 }); respRem.value = cfg.resposta_remarcar;
  let ultimoCampoLembrete = modelo;
  // prévia em forma de conversa: lembrete → paciente responde 1 → confirmação
  const previa = h('p.previa-wa.balao-wa.consultorio');
  const previaSim = h('p.balao-wa.consultorio');
  const atualizarPrevia = async () => {
    const eu = await nomeDoConsultorio();
    const amanha = somarDias(new Date(), 1);
    const trocar = (t) => t.replaceAll('{nome}', 'Maria').replaceAll('{nutricionista}', eu).replaceAll('{consultorio}', eu)
      .replaceAll('{data}', amanha.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })).replaceAll('{hora}', '14:00');
    previa.textContent = trocar(modelo.value);
    previaSim.textContent = trocar(respSim.value);
  };
  for (const c of [modelo, respSim, respRem]) {
    c.addEventListener('input', atualizarPrevia);
    c.addEventListener('focus', () => { ultimoCampoLembrete = c; });
  }
  atualizarPrevia();

  const lembretes = h('section.cartao.grupo-config.secao-wa', { 'data-secao': 'lembretes' },
    h('h2', {}, icone('calendario', 18, 'ic-texto'), 'Lembretes de consulta'),
    h('div.lista-config', {},
      chave('Enviar lembretes sozinho', 'Para consultas "Agendadas" de pacientes que autorizaram no cadastro.', cfg.lembrete_ativo, (v) => salvarCfg({ lembrete_ativo: v })),
      chave('Responder confirmações', 'Quando o paciente responde 1 ou 2, confirma a consulta e responde automaticamente.', cfg.responder_auto, (v) => salvarCfg({ responder_auto: v }))),
    h('p.sub.mini', {}, h('b', { texto: `${autorizados} de ${pacientes.length}` }), ' pacientes ativos autorizaram receber lembretes. Marque em ', h('i', { texto: 'Editar paciente › Autoriza receber lembretes' }), '.'),
    h('div.lembrete-wa.margem-topo', {},
      h('div.campos', {},
        h('label', {}, 'Quando enviar', campoAntecedencia),
        h('label', {}, 'Intervalo entre mensagens', campoIntervalo),
        h('label', {}, 'Enviar a partir de', campoIni),
        h('label', {}, 'Até', campoFim),
        h('label.largo', {}, 'Mensagem do lembrete', modelo),
        h('div.largo', {}, botoesVariaveis(estado.variaveis, () => ultimoCampoLembrete)),
        h('label.largo', {}, 'Resposta quando confirma (1)', respSim),
        h('label.largo', {}, 'Resposta quando pede para remarcar (2)', respRem)),
      h('div.celular-wa', { 'aria-label': 'Prévia no WhatsApp do paciente' },
        h('div.topo-celular-wa', {}, h('span.avatar-celular-wa', {}, icone('whatsapp', 16)), h('span', {}, h('b', { texto: 'Prévia' }), h('small', { texto: 'como a paciente Maria recebe' }))),
        h('div.chat-celular-wa', {}, previa, h('p.balao-wa.paciente', { texto: '1' }), previaSim))),
    h('div.acoes.fim', {}, h('button.btn.primario', {
      type: 'button', texto: 'Salvar lembretes',
      onclick: () => salvarCfg({
        antecedencia_h: Number(campoAntecedencia.value), intervalo_s: Number(campoIntervalo.value), janela_ini: campoIni.value, janela_fim: campoFim.value,
        modelo_lembrete: modelo.value, resposta_confirmou: respSim.value, resposta_remarcar: respRem.value,
      }, 'Lembretes salvos.'),
    })));

  // ======================= Alertas no WhatsApp da nutricionista =======================
  const telAlertas = h('input', { inputmode: 'tel', placeholder: '(00) 00000-0000', maxlength: 15, value: cfg.numero_alertas ? mascaraTelefone(cfg.numero_alertas.replace(/^55(?=\d{10,11}$)/, '')) : '' });
  telAlertas.addEventListener('input', () => { telAlertas.value = mascaraTelefone(telAlertas.value); });
  const opcoesAlerta = { alertar_remarcar: cfg.alertar_remarcar, alertar_confirmou: cfg.alertar_confirmou, alertar_mensagens: cfg.alertar_mensagens, alertar_desconhecidos: cfg.alertar_desconhecidos };
  const chaveAlerta = (k, rotulo, desc) => chave(rotulo, desc, !!opcoesAlerta[k], (v) => { opcoesAlerta[k] = v; });
  const alertas = h('section.cartao.grupo-config.secao-wa', { 'data-secao': 'alertas' },
    h('h2', {}, icone('sino', 18, 'ic-texto'), 'Alertas no seu WhatsApp'),
    h('p.sub.mini', { texto: 'Receba no seu número pessoal um aviso quando um paciente responder ou escrever para o número do consultório. Use um número diferente do conectado.' }),
    h('div.linha-teste-wa', {},
      h('label', {}, 'Seu número (com DDD)', telAlertas),
      h('button.btn', {
        type: 'button', onclick: async () => {
          if (!telAlertas.value.trim()) return aviso('Informe o seu número primeiro.');
          try { await api('POST', '/api/whatsapp/enviar', { telefone: telAlertas.value, texto: '🔔 *Ervo* — teste de alerta. Daqui em diante os avisos dos pacientes chegam aqui.' }); aviso('Alerta de teste na fila.'); telaWhatsApp(); } catch (e) { aviso(e.message); }
        },
      }, icone('whatsapp', 16), 'Enviar alerta de teste')),
    h('h3.margem-topo', { texto: 'Avisar quando' }),
    h('div.lista-config', {},
      chaveAlerta('alertar_remarcar', 'Pedido para remarcar', 'Quando o paciente responde 2 ao lembrete.'),
      chaveAlerta('alertar_confirmou', 'Consulta confirmada', 'Quando o paciente responde 1 ao lembrete.'),
      chaveAlerta('alertar_mensagens', 'Outras mensagens de pacientes', 'Qualquer outra mensagem de um paciente cadastrado (no máximo 1 aviso a cada 10 minutos por paciente).'),
      chaveAlerta('alertar_desconhecidos', 'Mensagens de números sem cadastro', 'Possíveis pacientes novos.')),
    h('p.sub.mini', { texto: 'O aviso traz o nome, o telefone, o trecho da mensagem e um link para responder do seu próprio WhatsApp.' }),
    h('div.acoes.fim', {},
      h('button.btn.primario', { type: 'button', texto: 'Salvar alertas', onclick: () => salvarCfg({ numero_alertas: telAlertas.value, ...opcoesAlerta }, 'Alertas salvos.') })));

  // ======================= Histórico: respostas recebidas e envios =======================
  const respostas = h('section.cartao.grupo-config', {},
    h('h2', {}, icone('mensagem', 18, 'ic-texto'), 'Respostas aos lembretes', pendentes.length ? h('span.contador-aba', { texto: String(pendentes.length) }) : null),
    recebidas.length ? h('ul.lista-wa', {}, recebidas.slice(0, 30).map((r) => h(`li${r.acao === 'remarcar' && !r.resolvida ? '.destaque' : ''}`, {},
      h('div', {},
        h('b', { texto: r.nome || `+${r.telefone}` }),
        h('small', { texto: `${dataBR(r.recebido_em.slice(0, 10))} ${r.recebido_em.slice(11, 16)}${r.data ? ` · consulta ${dataBR(r.data)} ${r.hora}` : ''}` }),
        h('span.texto-wa', { texto: r.texto || '' })),
      r.acao === 'confirmou' ? h('span.selo-status.ideal', { texto: 'Confirmou' }) : null,
      r.acao === 'remarcar' ? (r.resolvida ? h('span.selo-status', { texto: 'Remarcar · resolvido' }) : h('div.acoes', {},
        h('span.selo-status.alto', { texto: 'Quer remarcar' }),
        h('button.btn.btn-mini', { type: 'button', texto: 'Resolvido', onclick: tentar(() => api('POST', `/api/whatsapp/recebidas/${r.id}/resolver`)) }))) : null)))
      : h('p.vazio-wa', { texto: 'Nenhuma resposta recebida ainda. Quando um paciente responder 1 ou 2 a um lembrete, aparece aqui.' }));
  const envios = h('section.cartao.grupo-config', {},
    h('h2', {}, icone('lista', 18, 'ic-texto'), 'Envios'),
    h('div.numeros-wa', {},
      Object.entries(STATUS_FILA).map(([k, [t, classe]]) => h(`div.numero-wa.${classe}`, {}, h('b', { texto: String(estado.contagem[k] || 0) }), h('small', { texto: t }))),
      estado.limite_dia ? h('div.numero-wa', { title: 'Lembretes, mensagens e testes enviados hoje. Respostas e alertas não contam. Acima do limite, o restante sai amanhã (proteção contra bloqueio do número).' },
        h('b', { texto: `${estado.enviadas_hoje}/${estado.limite_dia}` }), h('small', { texto: 'Hoje (limite)' })) : null),
    h('p.sub.mini', { texto: 'Contagem dos últimos 30 dias.' }),
    fila.length ? h('ul.lista-wa', {}, fila.map((f) => h('li', {},
      h('div', {},
        h('b', { texto: `${f.nome || `+${f.telefone}`} · ${TIPOS_FILA[f.tipo] || f.tipo}` }),
        h('small', { texto: `${f.enviado_em ? `enviada ${dataBR(f.enviado_em.slice(0, 10))} ${f.enviado_em.slice(11, 16)}` : `criada ${dataBR(f.criado_em.slice(0, 10))} ${f.criado_em.slice(11, 16)}`}${f.erro ? ` · ${f.erro}` : ''}` }),
        h('span.texto-wa', { texto: f.texto })),
      h(`span.selo-status.${STATUS_FILA[f.status][1]}`, { texto: STATUS_FILA[f.status][0] }),
      f.status === 'pendente' ? h('button.btn.btn-mini', { type: 'button', texto: 'Cancelar', onclick: tentar(() => api('POST', `/api/whatsapp/fila/${f.id}/cancelar`)) }) : null,
      f.status === 'erro' || f.status === 'cancelado' ? h('button.btn.btn-mini', { type: 'button', texto: 'Tentar de novo', onclick: tentar(() => api('POST', `/api/whatsapp/fila/${f.id}/reenviar`)) }) : null)))
      : h('p.vazio-wa', { texto: 'Nenhuma mensagem enviada ainda.' }));
  const historico = h('div.secao-wa.historico-wa', { 'data-secao': 'historico' }, respostas, envios);

  // só a responsável pela conta liga, conecta o número e muda as regras; o restante da equipe acompanha
  if (!estado.pode_administrar) {
    for (const cartao of [painel, conexao, automaticas, lembretes, alertas]) {
      for (const el of cartao.querySelectorAll('input, select, textarea')) el.disabled = true;
      for (const b of cartao.querySelectorAll('button')) if (!/Atualizar/.test(b.textContent)) b.remove();
    }
    conexao.querySelector('h2').after(h('p.sub.mini', { texto: 'Somente a nutricionista responsável pela conta altera a conexão e as regras.' }));
    teste.remove(); // sem botão de enviar, o bloco de teste não serve para nada
  }

  // ======================= menu de seções =======================
  const dicaSecao = {
    conexao: stPainel.rotulo,
    automaticas: auto.ativo ? 'Ligadas' : 'Desligadas',
    lembretes: cfg.lembrete_ativo ? 'Ligados' : 'Desligados',
    alertas: estado.pode_administrar ? (cfg.numero_alertas ? 'Com o seu número' : 'Sem número') : 'Só a responsável',
    historico: pendentes.length ? `${pendentes.length} para remarcar` : `${estado.contagem.pendente || 0} na fila`,
  };
  const secoes = [conexao, automaticas, lembretes, alertas, historico];
  const botoesSecao = SECOES_WA.map(([id, t, ic]) => h('button.secao-btn-wa', {
    type: 'button', 'data-secao': id, onclick: () => abrirSecao(id),
  }, icone(ic, 18), h('span', {}, h('b', { texto: t }), h('small', { texto: dicaSecao[id] })),
  id === 'historico' && pendentes.length ? h('span.contador-aba', { texto: String(pendentes.length) }) : null));
  function abrirSecao(id) {
    secaoWhatsApp = id;
    for (const s of secoes) s.hidden = s.dataset.secao !== id;
    for (const b of botoesSecao) {
      const sim = b.dataset.secao === id;
      b.classList.toggle('ativa', sim); b.setAttribute('aria-current', sim ? 'true' : 'false');
      // no celular o menu é uma faixa rolável: traz a seção aberta para a vista
      const nav = b.parentElement;
      if (sim && nav && nav.scrollWidth > nav.clientWidth) nav.scrollTo({ left: b.offsetLeft - nav.offsetLeft - 8, behavior: 'smooth' });
    }
  }
  abrirSecao(SECOES_WA.some(([id]) => id === secaoWhatsApp) ? secaoWhatsApp : 'conexao');
  if (pendentes.length) {
    painel.querySelector('.nota-painel-wa').before(h('button.pendentes-painel-wa', { type: 'button', 'data-livre': '', onclick: () => abrirSecao('historico') },
      icone('alerta', 16), `${pendentes.length} ${pendentes.length === 1 ? 'paciente quer' : 'pacientes querem'} remarcar`, h('b', { texto: 'Ver' })));
  }

  if (telaMudou(vez)) return; // a pessoa já foi para outra tela
  app.replaceChildren(
    h('section.cabecalho', {},
      h('div', {},
        h('h1', { texto: 'Conversas' }),
        h('p.sub', { texto: 'Conexão do número, respostas automáticas e lembretes de consulta.' }))),
    abasConversas('#/whatsapp'),
    painel,
    h('div.layout-wa', {},
      h('nav.secoes-wa', { 'aria-label': 'Seções de Conexão e regras' }, botoesSecao),
      h('div.grade-config.conteudo-wa', {}, ...secoes)),
  );
  abrirSecao(secaoWhatsApp); // de novo, já na tela: no celular rola o menu até a seção aberta
}
