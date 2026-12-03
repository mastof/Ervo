// Conversas do WhatsApp do consultório e funil de secretária (do primeiro contato ao retorno).
// Sem IA: quem responde é a equipe; as respostas automáticas são só as regras fixas da tela Conexão e regras.

const ETAPAS_FUNIL = {
  novo: ['Novo contato', 'Escreveu e ainda não foi atendido.'],
  atendimento: ['Em atendimento', 'Conversando: dúvidas, valores, horários.'],
  agendada: ['Consulta marcada', 'Tem consulta na agenda. Anda sozinho.'],
  confirmada: ['Confirmada', 'Confirmou pelo lembrete ou na agenda.'],
  atendida: ['Atendida', 'Consultou nos últimos 30 dias: plano e dúvidas.'],
  retorno: ['Retorno a marcar', 'Faltou, cancelou, pediu para remarcar ou chegou a hora do retorno.'],
  arquivado: ['Arquivados', 'Não seguiu, engano ou outro assunto.'],
};
const ORIGEM_CONVERSA = { celular: 'Pelo celular', automatica: 'Resposta automática', lembrete: 'Lembrete', resposta: 'Resposta automática', campanha: 'Mensagem para lista', avulsa: 'Mensagem' };
const MIDIA_CONVERSA = { imagem: '📷 Foto', audio: '🎤 Áudio', video: '🎬 Vídeo', documento: '📄 Documento', outro: 'Mídia' };
let conversaAberta = null; // contato aberto na tela Conversas (o Funil abre por aqui)
let pollConversas = null;

function foneConversa(t) {
  const d = String(t || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `+${d}`;
}
const nomeConversa = (c) => c.paciente_nome || c.nome || foneConversa(c.telefone);
function diaConversa(ts) {
  const d = String(ts || '').slice(0, 10);
  const hoje = new Date();
  const iso = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  if (d === iso(hoje)) return 'Hoje';
  const ontem = new Date(hoje); ontem.setDate(hoje.getDate() - 1);
  if (d === iso(ontem)) return 'Ontem';
  return dataBR(d);
}
const horaConversa = (ts) => String(ts || '').slice(11, 16);
function quandoConversa(ts) {
  if (!ts) return '';
  const dia = diaConversa(ts);
  return dia === 'Hoje' ? horaConversa(ts) : dia;
}

// *negrito*, _itálico_, ~riscado~ e links, como no WhatsApp (sempre como texto: nada vira HTML)
function textoWhatsapp(texto) {
  const frag = document.createDocumentFragment();
  String(texto || '').split('\n').forEach((linha, i) => {
    if (i) frag.append(h('br'));
    for (const parte of linha.split(/(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~|https?:\/\/[^\s<>"]+)/g)) {
      if (!parte) continue;
      if (/^\*[^*]+\*$/.test(parte)) frag.append(h('strong', { texto: parte.slice(1, -1) }));
      else if (/^_[^_]+_$/.test(parte)) frag.append(h('em', { texto: parte.slice(1, -1) }));
      else if (/^~[^~]+~$/.test(parte)) frag.append(h('s', { texto: parte.slice(1, -1) }));
      else if (/^https?:\/\//.test(parte)) frag.append(h('a', { href: parte, target: '_blank', rel: 'noopener noreferrer', texto: parte }));
      else frag.append(parte);
    }
  });
  return frag;
}
// prévia de uma linha (lista e funil): sem os * _ ~ da formatação
const previaConversa = (texto) => String(texto || '').replace(/([*_~])([^*_~\n]+)\1/g, (_, _marca, miolo) => miolo).replace(/\s*\n\s*/g, ' ');
// marca a conversa como lida e atualiza o selo do menu na hora
const marcarLidaConversa = (id) => api('POST', `/api/whatsapp/conversas/${id}/lida`).then(() => document.dispatchEvent(new Event('conversas-lidas'))).catch(() => {});

function abasConversas(atual) {
  const abas = [['#/conversas', 'Conversas', 'mensagem'], ['#/funil', 'Funil', 'lista'], ['#/whatsapp', 'Conexão e regras', 'engrenagem']];
  return h('nav.abas', { 'aria-label': 'WhatsApp' }, abas.map(([href, t, ic]) => h(`a${href === atual ? '.ativa' : ''}`, { href }, icone(ic, 16, 'ic-texto'), t)));
}
const avisoDesligado = () => h('div.aviso-config', {}, icone('alerta', 18),
  h('span', {}, h('b', { texto: 'O WhatsApp do consultório está desligado. ' }),
    ehAdmin() ? 'Ligue e conecte o número em ' : 'A responsável pela conta liga em ', h('a', { href: '#/whatsapp', texto: 'Conexão e regras' }), '.'));

// lista de pacientes para "Nova conversa" e "Vincular a paciente" (busca por nome ou telefone)
function escolherPacienteConversa(titulo, aoEscolher) {
  const caixa = h('div.cv-escolher');
  const campo = h('input', { type: 'search', placeholder: 'Nome ou telefone do paciente', 'aria-label': 'Buscar paciente' });
  const resultado = h('ul.cv-escolher-lista');
  let pacientes = null;
  const desenhar = () => {
    const t = campo.value.trim().toLowerCase();
    const dig = t.replace(/\D/g, '');
    const achados = (pacientes || []).filter((p) => (p.nome || '').toLowerCase().includes(t) || (dig.length >= 3 && String(p.telefone || '').replace(/\D/g, '').includes(dig))).slice(0, 12);
    resultado.replaceChildren(...(pacientes == null ? [h('li.sub', { texto: 'Carregando…' })] : achados.length ? achados.map((p) => h('li', {},
      h('button', { type: 'button', onclick: () => { caixa.remove(); aoEscolher(p); } }, h('b', { texto: p.nome }), h('small', { texto: p.telefone ? foneConversa(p.telefone) : 'sem telefone' })))) : [h('li.sub', { texto: 'Nenhum paciente encontrado.' })]));
  };
  campo.addEventListener('input', desenhar);
  api('GET', '/api/pacientes?ativo=1').then((l) => { pacientes = l; desenhar(); }, (e) => aviso(e.message));
  caixa.append(h('div.cv-escolher-topo', {}, h('b', { texto: titulo }), h('button.btn.btn-mini', { type: 'button', texto: 'Fechar', onclick: () => caixa.remove() })), campo, resultado);
  desenhar();
  setTimeout(() => campo.focus(), 0);
  return caixa;
}

async function telaConversas() {
  const vez = vezDaTela;
  clearTimeout(pollConversas);
  let dados = await api('GET', '/api/whatsapp/conversas');
  if (telaMudou(vez)) return;
  let filtro = 'abertas';
  let busca = '';
  let aberto = null; // { contato, mensagens, ultimoId, el }

  const lista = h('ul.cv-lista', { 'aria-label': 'Conversas' });
  const painel = h('section.cv-painel');
  const layout = h('div.cv-layout');
  const campoBusca = h('input', { type: 'search', placeholder: 'Buscar nome ou número', 'aria-label': 'Buscar conversa' });
  campoBusca.addEventListener('input', () => { busca = campoBusca.value.trim().toLowerCase(); desenharLista(); });
  const filtros = h('div.segmentado.cv-filtros', { role: 'radiogroup', 'aria-label': 'Mostrar' });
  for (const [k, t] of [['abertas', 'Abertas'], ['nao_lidas', 'Não lidas'], ['arquivado', 'Arquivadas']]) {
    filtros.append(h('button', { type: 'button', role: 'radio', 'aria-checked': String(k === filtro), texto: t, onclick: (e) => {
      filtro = k;
      for (const b of filtros.children) b.setAttribute('aria-checked', String(b === e.currentTarget));
      desenharLista();
    } }));
  }
  const barraLista = h('div.cv-lista-topo', {},
    h('button.btn.primario.btn-mini', { type: 'button', onclick: () => {
      barraLista.after(escolherPacienteConversa('Nova conversa com paciente', async (p) => {
        try { const r = await api('POST', '/api/whatsapp/conversas', { paciente_id: p.id }); await recarregar(); abrir(r.id); } catch (e) { aviso(e.message); }
      }));
    } }, icone('mais', 15), 'Nova conversa'),
    campoBusca, filtros);

  function desenharLista() {
    const vis = dados.contatos.filter((c) => (filtro === 'arquivado' ? c.etapa === 'arquivado' : c.etapa !== 'arquivado')
      && (filtro !== 'nao_lidas' || c.nao_lidas > 0)
      && (!busca || nomeConversa(c).toLowerCase().includes(busca) || (c.nome || '').toLowerCase().includes(busca) || c.telefone.includes(busca.replace(/\D/g, '') || '§')));
    lista.replaceChildren(...(vis.length ? vis.map((c) => h(`li${aberto?.contato.id === c.id ? '.ativa' : ''}${c.nao_lidas ? '.nao-lida' : ''}`, {},
      h('button', { type: 'button', onclick: () => abrir(c.id) },
        h('span.cv-item-topo', {}, h('b', { texto: nomeConversa(c) }), h('small', { texto: quandoConversa(c.ultima_em) })),
        h('span.cv-item-baixo', {},
          h('span.cv-previa', { texto: `${c.ultima_direcao === 'saida' ? 'Você: ' : ''}${previaConversa(c.ultima_texto)}` }),
          c.nao_lidas ? h('span.cv-contador', { texto: String(c.nao_lidas), 'aria-label': `${c.nao_lidas} não lidas` }) : null),
        h('span.cv-etapa', { texto: ETAPAS_FUNIL[c.etapa]?.[0] || c.etapa }))))
      : [h('li.vazio', { texto: dados.contatos.length ? 'Nada aqui com esse filtro.' : 'Nenhuma conversa ainda. As mensagens que chegarem ao número do consultório aparecem aqui.' })]));
  }

  // fila parada (gateway fora do ar, WhatsApp desconectado): as mensagens esperam e saem quando voltar
  const faixaFalha = h('div.aviso-config', { role: 'status', hidden: true });
  function desenharFalha() {
    faixaFalha.hidden = !dados.falha_envio;
    if (dados.falha_envio) faixaFalha.replaceChildren(icone('alerta', 18), h('span', {}, h('b', { texto: `${dados.falha_envio} ` }),
      'As mensagens ficam esperando (🕓) e saem sozinhas quando a conexão voltar. Confira em ', h('a', { href: '#/whatsapp', texto: 'Conexão e regras' }), '.'));
  }

  async function recarregar() {
    dados = await api('GET', '/api/whatsapp/conversas');
    desenharFalha();
    if (aberto) {
      const novo = dados.contatos.find((c) => c.id === aberto.contato.id);
      if (novo) aberto.contato = { ...aberto.contato, ...novo };
    }
    desenharLista();
  }

  function bolha(m) {
    const saida = m.direcao === 'saida';
    const rotulo = saida ? (m.origem === 'equipe' ? (m.usuario_nome || '') : ORIGEM_CONVERSA[m.origem] || '') : '';
    const midia = m.tem_midia
      ? (m.midia_tipo === 'imagem' ? h('a.cv-midia', { href: `/api/whatsapp/midia/${m.id}`, target: '_blank', rel: 'noopener' }, h('img', { src: `/api/whatsapp/midia/${m.id}`, alt: 'Foto recebida', loading: 'lazy' }))
        : m.midia_tipo === 'audio' ? h('audio', { controls: true, preload: 'none', src: `/api/whatsapp/midia/${m.id}` })
          : m.midia_tipo === 'video' ? h('video', { controls: true, preload: 'none', src: `/api/whatsapp/midia/${m.id}` })
            : h('a.btn.btn-mini', { href: `/api/whatsapp/midia/${m.id}`, download: m.midia_nome || 'arquivo' }, icone('download', 14), m.midia_nome || 'Baixar arquivo'))
      : m.midia_tipo ? h('span.cv-sem-midia', { texto: `${MIDIA_CONVERSA[m.midia_tipo] || 'Mídia'} (abra no celular)` }) : null;
    const st = { pendente: '🕓', enviado: '✓', erro: '⚠', cancelado: '✕' }[m.status];
    return h(`div.cv-msg.${saida ? 'saida' : 'entrada'}${m.origem === 'automatica' || m.origem === 'resposta' ? '.auto' : ''}`, { 'data-id': m.id },
      rotulo ? h('span.cv-autor', { texto: rotulo }) : null,
      midia,
      m.texto ? h('span.cv-texto', {}, textoWhatsapp(m.texto)) : null,
      h('span.cv-meta', {}, horaConversa(m.criado_em), saida && st ? h('span.cv-status', { texto: ` ${st}`, title: { pendente: 'Enviando', enviado: 'Enviada', erro: 'Não enviada', cancelado: 'Cancelada' }[m.status] }) : null));
  }

  function desenharMensagens(area, mensagens) {
    area.replaceChildren();
    let dia = '';
    for (const m of mensagens) {
      const d = diaConversa(m.criado_em);
      if (d !== dia) { dia = d; area.append(h('div.cv-dia', { texto: d })); }
      area.append(bolha(m));
    }
    if (!mensagens.length) area.append(h('p.vazio', { texto: 'Nenhuma mensagem ainda. Escreva abaixo para começar.' }));
  }

  async function abrir(id) {
    conversaAberta = id;
    const [contato, mensagens] = await Promise.all([api('GET', `/api/whatsapp/conversas/${id}`), api('GET', `/api/whatsapp/conversas/${id}/mensagens`)]);
    if (telaMudou(vez)) return;
    if (contato.nao_lidas) { marcarLidaConversa(id); const c = dados.contatos.find((x) => x.id === id); if (c) c.nao_lidas = 0; }
    const resumo = dados.contatos.find((x) => x.id === id) || {};
    aberto = { contato: { ...resumo, ...contato }, mensagens, ultimoId: mensagens.at(-1)?.id || 0 };
    desenharPainel();
    desenharLista();
    layout.classList.add('com-conversa');
  }

  function desenharPainel() {
    const c = aberto.contato;
    const area = h('div.cv-mensagens', { role: 'log', 'aria-live': 'polite' });
    desenharMensagens(area, aberto.mensagens);
    aberto.area = area;

    const etapa = h('select', { 'aria-label': 'Etapa do funil' }, Object.entries(ETAPAS_FUNIL).map(([k, [t]]) => h('option', { value: k, texto: t })));
    etapa.value = c.etapa;
    etapa.addEventListener('change', async () => {
      try { await api('POST', `/api/whatsapp/conversas/${c.id}/etapa`, { etapa: etapa.value }); c.etapa = etapa.value; aviso(`Movido para ${ETAPAS_FUNIL[etapa.value][0]}.`); recarregar(); } catch (e) { aviso(e.message); }
    });
    const pausada = c.automacao_pausada;
    const ligacao = c.paciente_id
      ? h('span.cv-paciente', {}, icone('paciente', 14), h('a', { href: `#/paciente/${c.paciente_id}`, texto: c.paciente_nome || 'Ficha do paciente' }),
        h('button.btn-link', { type: 'button', texto: 'desvincular', title: 'Este número não é deste paciente', onclick: async () => { try { await api('POST', `/api/whatsapp/conversas/${c.id}/paciente`, { paciente_id: null }); await recarregar(); abrir(c.id); } catch (e) { aviso(e.message); } } }))
      : h('button.btn.btn-mini', { type: 'button', onclick: (e) => {
        e.currentTarget.after(escolherPacienteConversa('Vincular esta conversa a um paciente', async (p) => {
          try { await api('POST', `/api/whatsapp/conversas/${c.id}/paciente`, { paciente_id: p.id }); await recarregar(); abrir(c.id); aviso('Conversa ligada ao paciente.'); } catch (er) { aviso(er.message); }
        }));
      } }, icone('paciente', 14), 'Vincular a paciente');

    const nota = h('textarea.cv-nota', { rows: 2, placeholder: 'Anotação da equipe (o paciente não vê)', 'aria-label': 'Anotação da equipe' });
    nota.value = c.nota || '';
    nota.addEventListener('change', () => api('PUT', `/api/whatsapp/conversas/${c.id}/nota`, { nota: nota.value }).then(() => aviso('Anotação salva.'), (e) => aviso(e.message)));

    const campo = h('textarea.cv-campo', { rows: 2, placeholder: dados.ativo ? 'Escreva uma mensagem (Enter envia, Shift+Enter quebra a linha)' : 'WhatsApp desligado', 'aria-label': 'Mensagem', maxlength: 4000, disabled: !dados.ativo });
    const enviarMsg = async () => {
      const texto = campo.value.trim();
      if (!texto) return;
      campo.disabled = true;
      try {
        const m = await api('POST', `/api/whatsapp/conversas/${c.id}/enviar`, { texto });
        campo.value = '';
        // a resposta da equipe pausa as automáticas (e tira de "Novo contato"): redesenha o cabeçalho
        if (!pausada || c.etapa === 'novo') { await recarregar(); await abrir(c.id); painel.querySelector('textarea.cv-campo')?.focus(); return; }
        aberto.mensagens.push(m);
        aberto.ultimoId = Math.max(aberto.ultimoId, m.id);
        desenharMensagens(area, aberto.mensagens);
        area.scrollTop = area.scrollHeight;
        recarregar();
      } catch (e) { aviso(e.message); }
      campo.disabled = false;
      campo.focus();
    };
    campo.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); enviarMsg(); } });

    painel.replaceChildren(
      h('header.cv-cabeca', {},
        h('button.btn.btn-mini.cv-voltar', { type: 'button', 'aria-label': 'Voltar para a lista', onclick: () => { layout.classList.remove('com-conversa'); } }, '‹'),
        h('div.cv-quem', {}, h('b', { texto: nomeConversa(c) }), h('small', { texto: `${foneConversa(c.telefone)}${c.nome && c.paciente_nome && c.nome !== c.paciente_nome ? ` · no WhatsApp: ${c.nome}` : ''}` }), ligacao),
        h('div.cv-acoes', {},
          h('label.cv-etapa-campo', {}, h('span', { texto: 'Etapa' }), etapa),
          h('button.btn.btn-mini', {
            type: 'button', title: pausada ? `Pausadas até ${dataBR(String(c.automacao_pausada_ate).slice(0, 10))} ${horaConversa(c.automacao_pausada_ate)}` : 'As respostas automáticas podem responder este contato',
            onclick: async () => { try { await api('POST', `/api/whatsapp/conversas/${c.id}/automacao`, { pausar: !pausada }); await recarregar(); abrir(c.id); } catch (e) { aviso(e.message); } },
          }, icone(pausada ? 'reativar' : 'pausar', 14), pausada ? 'Retomar automáticas' : 'Pausar automáticas'),
          ehAdmin() ? h('button.btn.btn-mini.perigo', { type: 'button', 'aria-label': 'Apagar conversa', title: 'Apagar conversa e arquivos', onclick: async () => {
            if (!confirm('Apagar esta conversa do Ervo, com as fotos, áudios e arquivos recebidos? No celular nada muda.')) return;
            try { await api('DELETE', `/api/whatsapp/conversas/${c.id}`); conversaAberta = null; aberto = null; painel.replaceChildren(h('p.vazio', { texto: 'Conversa apagada.' })); layout.classList.remove('com-conversa'); recarregar(); } catch (e) { aviso(e.message); }
          } }, icone('lixeira', 14)) : null)),
      pausada ? h('p.cv-faixa', { texto: 'Respostas automáticas pausadas neste contato: a equipe está respondendo.' }) : null,
      area,
      nota,
      h('div.cv-escrever', {}, campo, h('button.btn.primario', { type: 'button', onclick: enviarMsg, disabled: !dados.ativo }, icone('whatsapp', 16), 'Enviar')));
    requestAnimationFrame(() => { area.scrollTop = area.scrollHeight; });
  }

  // atualiza sozinho (sem F5): lista, mensagens novas da conversa aberta e situação das que estavam saindo
  async function atualizar() {
    if (telaMudou(vez) || rotaAtual() !== '#/conversas') return;
    try {
      await recarregar();
      if (aberto) {
        const id = aberto.contato.id;
        const [novas, situacao] = await Promise.all([api('GET', `/api/whatsapp/conversas/${id}/mensagens?depois=${aberto.ultimoId}`), api('GET', `/api/whatsapp/conversas/${id}/status`)]);
        if (telaMudou(vez) || aberto?.contato.id !== id) return;
        const mapa = new Map(situacao.map((s) => [s.id, s.status]));
        let mudou = false;
        for (const m of aberto.mensagens) if (mapa.has(m.id) && mapa.get(m.id) !== m.status) { m.status = mapa.get(m.id); mudou = true; }
        const ids = new Set(aberto.mensagens.map((m) => m.id));
        const realmenteNovas = novas.filter((m) => !ids.has(m.id));
        if (realmenteNovas.length) {
          aberto.mensagens.push(...realmenteNovas);
          aberto.ultimoId = Math.max(aberto.ultimoId, ...realmenteNovas.map((m) => m.id));
          mudou = true;
          if (realmenteNovas.some((m) => m.direcao === 'entrada')) marcarLidaConversa(id);
        }
        if (mudou) {
          const area = aberto.area;
          const noFim = area.scrollHeight - area.scrollTop - area.clientHeight < 80;
          desenharMensagens(area, aberto.mensagens);
          if (noFim) area.scrollTop = area.scrollHeight;
        }
      }
    } catch { /* sem conexão: tenta de novo na próxima volta */ }
    pollConversas = setTimeout(atualizar, 4000);
  }

  painel.append(h('div.cv-vazio', {}, icone('mensagem', 28), h('p', { texto: 'Escolha uma conversa na lista.' })));
  desenharLista();
  desenharFalha();
  layout.append(h('aside.cv-coluna', {}, barraLista, lista), painel);
  app.replaceChildren(
    h('section.cabecalho', {}, h('div', {}, h('h1', { texto: 'Conversas' }), h('p.sub', { texto: 'As mensagens do WhatsApp do consultório, para a equipe responder.' }))),
    abasConversas('#/conversas'),
    dados.ativo ? null : avisoDesligado(),
    faixaFalha,
    layout);
  if (conversaAberta && dados.contatos.some((c) => c.id === conversaAberta)) await abrir(conversaAberta);
  pollConversas = setTimeout(atualizar, 4000);
}

async function telaFunil() {
  const vez = vezDaTela;
  clearTimeout(pollConversas);
  let dados = await api('GET', '/api/whatsapp/conversas');
  if (telaMudou(vez)) return;
  let busca = '';
  const quadro = h('div.funil-quadro');
  const campoBusca = h('input', { type: 'search', placeholder: 'Buscar nome ou número', 'aria-label': 'Buscar no funil' });
  campoBusca.addEventListener('input', () => { busca = campoBusca.value.trim().toLowerCase(); desenhar(); });

  const mover = async (id, etapa) => {
    try { await api('POST', `/api/whatsapp/conversas/${id}/etapa`, { etapa }); const c = dados.contatos.find((x) => x.id === id); if (c) c.etapa = etapa; desenhar(); } catch (e) { aviso(e.message); }
  };
  function cartao(c) {
    const mudar = h('select.funil-mover', { 'aria-label': `Mover ${nomeConversa(c)} para` }, Object.entries(ETAPAS_FUNIL).map(([k, [t]]) => h('option', { value: k, texto: t })));
    mudar.value = c.etapa;
    mudar.addEventListener('change', () => mover(c.id, mudar.value));
    mudar.addEventListener('click', (e) => e.stopPropagation());
    const el = h('article.funil-cartao', { draggable: 'true', tabindex: '0', 'aria-label': `Abrir conversa com ${nomeConversa(c)}` },
      h('div.funil-cartao-topo', {}, h('b', { texto: nomeConversa(c) }), c.nao_lidas ? h('span.cv-contador', { texto: String(c.nao_lidas) }) : null),
      c.proxima_consulta ? h('small.funil-consulta', {}, icone('calendario', 13), ` ${dataBR(c.proxima_consulta.slice(0, 10))} às ${c.proxima_consulta.slice(11, 16)}`) : null,
      c.ultima_texto ? h('p.funil-previa', { texto: previaConversa(c.ultima_texto) }) : null,
      h('div.funil-cartao-baixo', {}, h('small', { texto: c.ultima_em ? quandoConversa(c.ultima_em) : '' }), mudar));
    const abrirConversa = () => { conversaAberta = c.id; irPara('#/conversas'); };
    el.addEventListener('click', abrirConversa);
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target === el) abrirConversa(); });
    el.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/plain', String(c.id)); e.dataTransfer.effectAllowed = 'move'; el.classList.add('arrastando'); });
    el.addEventListener('dragend', () => el.classList.remove('arrastando'));
    return el;
  }
  function desenhar() {
    const vis = dados.contatos.filter((c) => !busca || nomeConversa(c).toLowerCase().includes(busca) || c.telefone.includes(busca.replace(/\D/g, '') || '§'));
    quadro.replaceChildren(...Object.entries(ETAPAS_FUNIL).map(([k, [titulo, desc]]) => {
      const itens = vis.filter((c) => c.etapa === k);
      const col = h(`section.funil-coluna.etapa-${k}`, { 'aria-label': titulo },
        h('header', {}, h('div', {}, h('b', { texto: titulo }), h('span.funil-total', { texto: String(itens.length) })), h('small', { texto: desc })),
        h('div.funil-cartoes', {}, itens.length ? itens.map(cartao) : h('p.funil-vazio', { texto: 'Nenhum contato' })));
      col.addEventListener('dragover', (e) => { e.preventDefault(); col.classList.add('alvo'); });
      col.addEventListener('dragleave', () => col.classList.remove('alvo'));
      col.addEventListener('drop', (e) => { e.preventDefault(); col.classList.remove('alvo'); const id = Number(e.dataTransfer.getData('text/plain')); if (id) mover(id, k); });
      return col;
    }));
  }
  async function atualizar() {
    if (telaMudou(vez) || rotaAtual() !== '#/funil') return;
    // não redesenha no meio de um arrasto
    if (!quadro.querySelector('.arrastando')) { try { dados = await api('GET', '/api/whatsapp/conversas'); if (!telaMudou(vez)) desenhar(); } catch { /* tenta de novo */ } }
    pollConversas = setTimeout(atualizar, 15000);
  }
  desenhar();
  app.replaceChildren(
    h('section.cabecalho', {}, h('div', {}, h('h1', { texto: 'Funil' }), h('p.sub', { texto: 'Do primeiro contato ao retorno. As colunas de consulta andam sozinhas pela agenda; as outras, pela conversa ou arrastando o cartão.' }))),
    abasConversas('#/funil'),
    dados.ativo ? null : avisoDesligado(),
    h('div.funil-barra', {}, campoBusca),
    quadro);
  pollConversas = setTimeout(atualizar, 15000);
}

// selo de mensagens não lidas no menu (a cada 30 s)
(() => {
  async function atualizarSeloConversas() {
    const selo = document.querySelector('[data-badge="conversas"]');
    if (!selo || selo.closest('li')?.hidden || selo.closest('a')?.hidden) return;
    try {
      const r = await fetch('/api/whatsapp/nao-lidas', { cache: 'no-store' });
      if (!r.ok) return;
      const { conversas } = await r.json();
      selo.textContent = String(conversas);
      selo.hidden = !conversas;
      selo.setAttribute('aria-label', `${conversas} ${conversas === 1 ? 'conversa não lida' : 'conversas não lidas'}`);
    } catch { /* sem conexão */ }
  }
  setInterval(atualizarSeloConversas, 30000);
  document.addEventListener('conversas-lidas', atualizarSeloConversas);
  setTimeout(atualizarSeloConversas, 2500);
})();
