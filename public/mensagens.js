// Modelos de mensagem ao paciente: textos editáveis em Configurações › Modelos de mensagem.
// Hoje viram atalhos de WhatsApp (abre a conversa com o texto pronto, a nutricionista revisa e envia);
// com a integração do WhatsApp, os mesmos modelos serão usados no envio automático.
// Variáveis entre chaves: {nome} {nome_completo} {nutricionista} {data} {hora} {valor} {documento} {link} {validade} {confirmacao}

const MODELOS_MENSAGEM = [
  { chave: 'lembrete', titulo: 'Lembrete de consulta', vars: ['nome', 'nutricionista', 'data', 'hora'],
    padrao: 'Olá, {nome}! Aqui é {nutricionista}. Passando para lembrar da sua consulta {data}, às {hora}. Pode confirmar sua presença? 😊' },
  { chave: 'pos_consulta', titulo: 'Depois da consulta', vars: ['nome', 'nutricionista'],
    padrao: 'Olá, {nome}! Foi ótimo te ver hoje. Qualquer dúvida sobre o plano, é só me chamar por aqui. Até o próximo encontro! 💚\n{nutricionista}' },
  { chave: 'falta', titulo: 'Falta na consulta', vars: ['nome', 'nutricionista', 'data', 'hora'],
    padrao: 'Olá, {nome}! Aqui é {nutricionista}. Senti sua falta na consulta {data}, às {hora}. Vamos remarcar? Me diga o melhor dia e horário para você.' },
  { chave: 'aniversario', titulo: 'Aniversário', vars: ['nome', 'nutricionista'],
    padrao: 'Feliz aniversário, {nome}! 🎉 Desejo um novo ano cheio de saúde e conquistas. Um abraço, {nutricionista}.' },
  { chave: 'documento', titulo: 'Envio de documento', vars: ['nome', 'nutricionista', 'documento', 'link', 'validade', 'confirmacao'],
    padrao: 'Olá, {nome}! Aqui é {nutricionista}. Enviei seu {documento}: {link}\nPara abrir, confirme {confirmacao}. O link vale {validade} dias.' },
  { chave: 'cobranca', titulo: 'Lembrete de pagamento', vars: ['nome', 'nutricionista', 'valor'],
    padrao: 'Olá, {nome}! Aqui é {nutricionista}. Consta em aberto o valor de {valor} referente ao acompanhamento nutricional. Se já tiver pago, por favor desconsidere. Obrigada!' },
];
const ROTULO_VARIAVEL = {
  nome: 'primeiro nome do paciente', nome_completo: 'nome completo', nutricionista: 'seu nome', data: 'data da consulta', hora: 'horário',
  valor: 'valor em aberto', documento: 'nome do documento', link: 'link do documento', validade: 'dias de validade do link',
  confirmacao: 'o que o paciente confirma para abrir',
};

let modelosMensagemCache = null;
async function carregarModelosMensagem(forcar) {
  if (!modelosMensagemCache || forcar) {
    try { modelosMensagemCache = await api('GET', '/api/modelos-mensagem'); } catch { modelosMensagemCache = modelosMensagemCache || {}; }
  }
  return modelosMensagemCache;
}
const textoModelo = (chave) => (modelosMensagemCache?.[chave]) || MODELOS_MENSAGEM.find((m) => m.chave === chave)?.padrao || '';

// troca as {variáveis}; a frase com uma variável sem valor sai inteira ("Para abrir, confirme {confirmacao}." some
// quando não há confirmação), em vez de ficar pela metade
function preencherMensagem(chave, vars) {
  const vazio = (k) => vars[k] == null || vars[k] === '';
  const frases = textoModelo(chave).match(/[^.!?\n]*(?:[.!?]+[^\S\n]*|\n|$)/g) || [];
  return frases.filter((f) => ![...f.matchAll(/\{(\w+)\}/g)].some(([, k]) => k in vars && vazio(k)))
    .join('').replace(/\{(\w+)\}/g, (todo, k) => (k in vars ? String(vars[k]) : todo)).replace(/[ \t]+\n/g, '\n').trim();
}

const varsPaciente = (p, eu) => ({ nome: primeiroNome(p?.nome), nome_completo: (p?.nome || '').trim(), nutricionista: eu });

// ---------- Configurações › Modelos de mensagem ----------

async function cartaoModelosMensagem() {
  const salvos = { ...(await carregarModelosMensagem(true)) };
  const exemplo = { nome: 'Ana', nome_completo: 'Ana Souza', nutricionista: 'Dra. Maria', data: 'amanhã (terça, 14/10)', hora: '15:00', valor: 'R$ 180,00',
    documento: 'plano alimentar', link: 'https://ervo.com.br/d/…', validade: '30', confirmacao: 'a sua data de nascimento' };
  const status = h('small.sub');
  let timer;
  const gravar = () => {
    clearTimeout(timer);
    status.textContent = 'Salvando…';
    timer = setTimeout(async () => {
      try {
        modelosMensagemCache = await api('PUT', '/api/modelos-mensagem', salvos);
        status.textContent = '✓ Salvo';
      } catch (e) { status.textContent = `⚠ ${e.message}`; }
    }, 700);
  };
  const itens = MODELOS_MENSAGEM.map((m) => {
    const area = h('textarea', { rows: 4, 'aria-label': m.titulo });
    area.value = salvos[m.chave] || m.padrao;
    const previa = h('p.previa-mensagem');
    const restaurar = h('button.btn.btn-mini', { type: 'button', texto: 'Voltar ao padrão', hidden: !salvos[m.chave] });
    const mostrar = () => {
      const t = area.value.trim() || m.padrao;
      previa.textContent = t.replace(/\{(\w+)\}/g, (todo, k) => exemplo[k] ?? todo);
    };
    area.addEventListener('input', () => {
      const t = area.value.trim();
      if (t && t !== m.padrao) salvos[m.chave] = t; else delete salvos[m.chave];
      restaurar.hidden = !salvos[m.chave];
      mostrar(); gravar();
    });
    restaurar.onclick = () => { area.value = m.padrao; delete salvos[m.chave]; restaurar.hidden = true; mostrar(); gravar(); };
    mostrar();
    return h('details.item-modelo-mensagem', {},
      h('summary', {}, h('b', { texto: m.titulo }), salvos[m.chave] ? h('span.etiqueta', { texto: 'Personalizado' }) : null),
      h('div.corpo-modelo-mensagem', {},
        area,
        h('div.vars-mensagem', {}, h('small.sub', { texto: 'Variáveis:' }),
          m.vars.map((k) => h('button.chip-filtro', {
            type: 'button', title: ROTULO_VARIAVEL[k], texto: `{${k}}`,
            onclick: () => {
              const ini = area.selectionStart ?? area.value.length;
              area.setRangeText(`{${k}}`, ini, area.selectionEnd ?? ini, 'end');
              area.dispatchEvent(new Event('input')); area.focus();
            },
          }))),
        h('div.previa-modelo-mensagem', {}, h('small.sub', { texto: 'Como fica:' }), previa),
        h('div.acoes', {}, restaurar)));
  });
  return h('section.cartao.cartao-modelos-mensagem', {},
    h('div.topo-bloco', {}, h('h2', { texto: '💬 Modelos de mensagem' }), status),
    h('p.sub', { texto: 'Textos prontos para falar com o paciente pelo WhatsApp. Hoje o Ervo abre a conversa com o texto pronto para você revisar e enviar; quando a integração do WhatsApp estiver ligada, os mesmos modelos serão enviados sozinhos.' }),
    h('div.lista-modelos-mensagem', {}, itens));
}
