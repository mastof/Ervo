// Ditado por voz (fala → texto) nos campos da consulta e da evolução.
// Usa o reconhecimento de voz do próprio navegador (Chrome/Edge). No Chrome o áudio é processado pelos
// servidores do Google: por isso começa DESLIGADO e só a responsável liga, em Configurações, ciente do aviso.

const ReconhecimentoVoz = window.SpeechRecognition || window.webkitSpeechRecognition || null;
const ditadoSuportado = () => !!ReconhecimentoVoz;
// opt-in: só vale quando ligado explicitamente (ao contrário dos outros itens, que começam ligados)
const ditadoLigado = () => CONFIG.ditado_voz === true && podeClinico() && ditadoSuportado();

let ditadoAtual = null; // um microfone por vez

// Envolve o campo (textarea/input) com o botão de microfone; se o ditado estiver desligado, devolve o campo sozinho
function comDitado(campo) {
  if (!ditadoLigado()) return campo;
  const botao = h('button.btn-ditado', { type: 'button', title: 'Ditar por voz (BETA: use como auxílio e confira o texto)', 'aria-label': 'Ditar por voz (BETA)', 'aria-pressed': 'false' }, icone('microfone', 17));
  botao.addEventListener('click', () => (ditadoAtual?.campo === campo ? pararDitado() : iniciarDitado(campo, botao)));
  return h('div.campo-com-ditado', {}, campo, botao);
}

function iniciarDitado(campo, botao) {
  pararDitado();
  const rec = new ReconhecimentoVoz();
  rec.lang = 'pt-BR';
  rec.continuous = true;
  rec.interimResults = true;
  // o texto ditado entra onde estava o cursor; o provisório aparece entre colchetes até firmar
  const inicio = campo.value.slice(0, campo.selectionStart ?? campo.value.length);
  const fim = campo.value.slice(campo.selectionEnd ?? campo.value.length);
  let firmado = '';
  const juntar = (provisorio) => {
    const sep = inicio && !/\s$/.test(inicio) ? ' ' : '';
    campo.value = inicio + sep + firmado + (provisorio ? `[${provisorio}]` : '') + fim;
  };
  rec.onresult = (e) => {
    let provisorio = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const t = e.results[i][0].transcript;
      if (e.results[i].isFinal) firmado += pontuarDitado(t, firmado);
      else provisorio += t;
    }
    juntar(provisorio.trim());
  };
  rec.onerror = (e) => {
    const motivos = { 'not-allowed': 'O navegador não liberou o microfone.', 'no-speech': 'Não ouvi nada. Tente de novo.', network: 'Sem conexão com o serviço de voz do navegador.' };
    aviso(motivos[e.error] || 'O ditado parou.');
  };
  rec.onend = () => {
    juntar('');
    campo.dispatchEvent(new Event('input', { bubbles: true })); // avisa o salvamento da tela
    if (ditadoAtual?.rec === rec) ditadoAtual = null;
    botao.classList.remove('gravando');
    botao.setAttribute('aria-pressed', 'false');
  };
  try { rec.start(); } catch { aviso('Não foi possível iniciar o ditado.'); return; }
  ditadoAtual = { rec, campo };
  botao.classList.add('gravando');
  botao.setAttribute('aria-pressed', 'true');
  // trocar de tela encerra a gravação
  window.addEventListener('hashchange', pararDitado, { once: true });
}

function pararDitado() {
  if (!ditadoAtual) return;
  try { ditadoAtual.rec.stop(); } catch { /* já parou */ }
}

// "vírgula", "ponto", "nova linha" ditados viram pontuação; primeira letra de frase em maiúscula
function pontuarDitado(t, anterior) {
  let s = ` ${t.trim()} `
    .replace(/\s+(v[íi]rgula)\s+/gi, ', ')
    .replace(/\s+(ponto final|ponto)\s+/gi, '. ')
    .replace(/\s+(dois pontos)\s+/gi, ': ')
    .replace(/\s+(nova linha|pr[óo]xima linha|par[áa]grafo)\s+/gi, '\n')
    .replace(/\s+(interroga[çc][ãa]o)\s+/gi, '? ')
    .trim();
  const comecaFrase = !anterior || /[.!?\n]\s*$/.test(anterior);
  if (comecaFrase) s = s.charAt(0).toUpperCase() + s.slice(1);
  return (anterior && !/[\s\n]$/.test(anterior) && !/^[,.:?\n]/.test(s) ? ' ' : '') + s;
}

// Cartão de Configurações: liga o ditado com o aviso de privacidade (só a responsável)
function cartaoDitadoConfig(salvarConfig) {
  if (!ehAdmin()) return null;
  const cb = h('input', { type: 'checkbox', checked: CONFIG.ditado_voz === true, role: 'switch', 'aria-checked': String(CONFIG.ditado_voz === true) });
  cb.addEventListener('change', () => {
    if (cb.checked && !confirm('Ligar o ditado por voz?\n\nNo Google Chrome, o áudio ditado é enviado aos servidores do Google para virar texto. '
      + 'Evite ditar nomes completos, CPF e outros dados que identifiquem o paciente. Ao ligar, você confirma que leu este aviso.')) { cb.checked = false; return; }
    CONFIG.ditado_voz = cb.checked;
    cb.setAttribute('aria-checked', String(cb.checked));
    salvarConfig();
  });
  return h('section.cartao.grupo-config.margem-topo', {},
    h('h2', {}, '🎙 ', 'Ditado por voz', h('span.selo-construcao.selo-beta', { texto: 'BETA' }),
      dicaInfo('Ainda em teste. Use o ditado só como auxílio para agilizar as anotações, e não como forma principal de registro: confira sempre o texto antes de salvar.')),
    h('div.lista-config', {},
      h('label.linha-config', {},
        h('span.texto-config', {}, h('b', { texto: 'Ditar anotações da consulta e da evolução' }),
          h('small', { texto: 'Aparece um botão de microfone nos campos de texto do prontuário. Diga "vírgula", "ponto" e "nova linha" para pontuar.' })),
        h('span.chave-config', {}, cb))),
    h('p.aviso-privacidade', {}, h('b', { texto: 'Privacidade (LGPD): ' }),
      'o reconhecimento de voz é do navegador. No Chrome, o áudio vai para os servidores do Google para ser transcrito; o Ervo não grava nem guarda o áudio. ',
      'Evite ditar dados que identifiquem o paciente. Começa desligado.'),
    !ditadoSuportado() ? h('p.sub.mini.cor-baixo', { texto: 'Este navegador não tem reconhecimento de voz. Use o Chrome ou o Edge no computador.' }) : null);
}
