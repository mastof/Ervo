// Etiquetas de pacientes, listas inteligentes e mensagem pelo WhatsApp para uma lista.
// Etiquetas não são dado clínico: toda a equipe vê (por isso o aviso para não usar diagnósticos).

let etiquetasConhecidas = null; // cache das etiquetas usadas no consultório (para sugerir)
async function carregarEtiquetas(forcar) {
  if (!etiquetasConhecidas || forcar) etiquetasConhecidas = await api('GET', '/api/etiquetas').catch(() => []);
  return etiquetasConhecidas;
}

const chipEtiqueta = (t, aoRemover) => h('span.chip-etiqueta', {}, t,
  aoRemover ? h('button', { type: 'button', 'aria-label': `Remover etiqueta ${t}`, title: 'Remover', texto: '×', onclick: (e) => { e.stopPropagation(); aoRemover(); } }) : null);

// Editor na ficha do paciente (cabeçalho)
function editorEtiquetas(p) {
  const caixa = h('div.etiquetas-ficha');
  const salvar = async (lista) => {
    try {
      const r = await api('PUT', `/api/pacientes/${p.id}/etiquetas`, { etiquetas: lista });
      p.etiquetas = r.etiquetas;
      etiquetasConhecidas = null;
      desenhar();
    } catch (e) { aviso(e.message); }
  };
  const desenhar = () => {
    const lista = p.etiquetas || [];
    const idLista = `etq-${p.id}`;
    const campo = h('input.campo-etiqueta', { list: idLista, placeholder: 'Nova etiqueta e Enter', maxlength: 30, hidden: true, 'aria-label': 'Nova etiqueta (aperte Enter para salvar)' });
    // a dica fica visível enquanto o campo está aberto (o placeholder some assim que a pessoa começa a digitar)
    const dica = h('small.dica-enter', { texto: '(aperte ENTER para salvar)', hidden: true, 'aria-hidden': 'true' });
    const datalist = h('datalist', { id: idLista });
    carregarEtiquetas().then((ts) => datalist.replaceChildren(...ts.filter((t) => !lista.includes(t)).map((t) => h('option', { value: t }))));
    const adicionar = () => {
      const t = campo.value.trim().toLowerCase();
      campo.value = '';
      if (!t || lista.includes(t)) return;
      if (lista.length >= 12) return aviso('No máximo 12 etiquetas por paciente.');
      salvar([...lista, t]);
    };
    campo.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); adicionar(); }
      if (e.key === 'Escape') { campo.hidden = true; dica.hidden = true; }
    });
    campo.addEventListener('change', () => { if (campo.value.trim() && etiquetasConhecidas?.includes(campo.value.trim().toLowerCase())) adicionar(); });
    const botao = h('button.chip-outro', { type: 'button', texto: lista.length ? '+' : '+ Etiqueta', title: 'Adicionar etiqueta (toda a equipe vê: não use diagnósticos)',
      onclick: () => { campo.hidden = false; dica.hidden = false; campo.focus(); } });
    caixa.replaceChildren(...lista.map((t) => chipEtiqueta(t, () => salvar(lista.filter((x) => x !== t)))), botao, campo, dica, datalist);
  };
  desenhar();
  caixa.dataset.paciente = p.id;
  caixa.redesenhar = desenhar; // etiquetasMudaram() chama quando a etiqueta muda fora do editor
  return caixa;
}

// etiqueta posta pelo próprio sistema (ex.: "gestante" ao acompanhar a gestação): atualiza o paciente e os chips da ficha
function etiquetasMudaram(p, etiquetas) {
  if (!Array.isArray(etiquetas)) return;
  p.etiquetas = etiquetas;
  etiquetasConhecidas = null;
  document.querySelector(`.etiquetas-ficha[data-paciente="${p.id}"]`)?.redesenhar?.();
}

// ---------- Listas inteligentes ----------
const LISTAS_PACIENTES = [
  ['', 'Todos'],
  ['sumidos', 'Sumidos (60+ dias sem consulta)'],
  ['sem_retorno', 'Sem retorno agendado'],
  ['aniversariantes', 'Aniversariantes do mês'],
];
function filtrarLista(pacientes, lista) {
  if (!lista) return pacientes;
  if (lista.startsWith('etq:')) { const t = lista.slice(4); return pacientes.filter((p) => p.etiquetas?.includes(t)); }
  const hoje = hojeIso();
  if (lista === 'sumidos') return pacientes.filter((p) => !p.proxima_consulta && (!p.ultima_consulta || diasEntreIso(p.ultima_consulta, hoje) >= 60));
  if (lista === 'sem_retorno') return pacientes.filter((p) => !p.proxima_consulta);
  if (lista === 'aniversariantes') { const mes = hoje.slice(5, 7); return pacientes.filter((p) => p.data_nascimento?.slice(5, 7) === mes); }
  return pacientes;
}

// Etiquetar (ou tirar a etiqueta de) vários pacientes selecionados
function etiquetarEmLote(pacientes, aoTerminar) {
  const campo = h('input', { list: 'etq-lote', maxlength: 30, placeholder: 'Ex.: retorno mensal', 'aria-label': 'Etiqueta' });
  const datalist = h('datalist', { id: 'etq-lote' });
  carregarEtiquetas().then((ts) => datalist.replaceChildren(...ts.map((t) => h('option', { value: t }))));
  const aplicar = async (remover) => {
    const t = campo.value.trim().toLowerCase();
    if (!t) return aviso('Escreva a etiqueta.');
    let n = 0;
    for (const p of pacientes) {
      const atual = p.etiquetas || [];
      const nova = remover ? atual.filter((x) => x !== t) : atual.includes(t) ? atual : [...atual, t].slice(0, 12);
      if (nova.length === atual.length && nova.every((x, i) => x === atual[i])) continue;
      await api('PUT', `/api/pacientes/${p.id}/etiquetas`, { etiquetas: nova });
      n++;
    }
    etiquetasConhecidas = null;
    fechar();
    aviso(`${n} paciente(s) ${remover ? 'sem' : 'com'} a etiqueta "${t}".`);
    aoTerminar?.();
  };
  const fechar = abrirGaveta(h('div', {},
    h('p.sub.mini', { texto: `${pacientes.length} paciente(s) selecionado(s)` }),
    h('h2.titulo-detalhe', { texto: 'Etiquetar' }),
    h('div.campos', {}, h('label.largo', {}, 'Etiqueta', campo)), datalist,
    h('p.sub.mini', { texto: 'Toda a equipe, inclusive a secretária, vê as etiquetas: não use diagnósticos.' }),
    h('div.acoes.fim', {},
      h('button.btn', { type: 'button', onclick: () => aplicar(true), texto: 'Tirar etiqueta' }),
      h('button.btn.primario', { type: 'button', onclick: () => aplicar(false), texto: 'Colocar etiqueta' }))));
  campo.focus();
}

// ---------- Mensagem pelo WhatsApp para uma lista ----------
function mensagemParaLista(pacientes) {
  const aptos = pacientes.filter((p) => p.ativo && p.wa_autoriza && String(p.telefone || '').replace(/\D/g, '').length >= 10);
  const fora = pacientes.length - aptos.length;
  const texto = h('textarea', { rows: 6, maxlength: 1000 });
  texto.value = 'Olá, {nome}! Tudo bem? Faz um tempinho que não nos vemos. Que tal agendarmos seu retorno? É só responder esta mensagem. 😊';
  const previa = h('div.previa-mensagem');
  const contador = h('small.sub');
  const atualizar = () => {
    const nome = (aptos[0]?.nome || 'Maria').split(/\s+/)[0];
    previa.textContent = `${texto.value.replace(/\{nome\}/gi, nome)}${/\bSAIR\b/.test(texto.value) ? '' : '\n\nPara não receber mais mensagens, responda SAIR.'}`;
    contador.textContent = `${texto.value.length}/1000`;
  };
  texto.addEventListener('input', atualizar);
  atualizar();
  const erro = h('p.erro', { hidden: true });
  const enviarBtn = h('button.btn.primario', { type: 'button', disabled: !aptos.length, texto: `Enviar para ${aptos.length} paciente(s)` });
  enviarBtn.addEventListener('click', async () => {
    if (!confirm(`Enviar esta mensagem para ${aptos.length} paciente(s) pelo WhatsApp?`)) return;
    erro.hidden = true;
    enviarBtn.disabled = true;
    try {
      const r = await api('POST', '/api/whatsapp/massa', { paciente_ids: aptos.map((p) => p.id), texto: texto.value });
      fechar();
      const restam = Math.max(0, r.limite_dia - r.enviadas_hoje);
      aviso(`${r.enfileiradas} mensagem(ns) na fila${r.enfileiradas > restam ? `: hoje cabem mais ${restam}; o resto sai amanhã (limite de ${r.limite_dia}/dia)` : ''}. Elas saem aos poucos, no horário permitido.`);
    } catch (e) { erro.textContent = e.message; erro.hidden = false; enviarBtn.disabled = false; }
  });
  const fechar = abrirGaveta(h('div.form-massa', {},
    h('p.sub.mini', { texto: `${pacientes.length} paciente(s) selecionado(s)` }),
    h('h2.titulo-detalhe', { texto: 'Mensagem pelo WhatsApp' }),
    fora ? h('p.aviso-config', { texto: `${fora} não vão receber: inativos, sem telefone ou que não autorizaram mensagens no cadastro.` }) : null,
    h('div.campos', {}, h('label.largo', {}, 'Mensagem ({nome} vira o primeiro nome do paciente)', texto)), contador,
    h('span.kpi-rotulo.margem-topo', { texto: 'Prévia' }), previa,
    h('p.sub.mini', { texto: 'As mensagens entram na fila do WhatsApp automático: saem uma por vez, com intervalo, só no horário permitido e dentro do limite diário — para o número não ser bloqueado. Toda mensagem leva a opção de responder SAIR.' }),
    erro,
    h('div.acoes.fim', {}, h('button.btn', { type: 'button', 'data-fechar': true, texto: 'Cancelar' }), enviarBtn)));
}
