// Transcrição da consulta com o Whisper (no servidor do Ervo).
// O navegador grava o microfone, reduz para 16 kHz mono e corta em trechos de 30–60 s nas pausas da fala.
// Cada trecho vai ao servidor, que devolve só o texto (o áudio não é guardado). Trechos de silêncio nem são enviados.

const TAXA_WHISPER = 16000;
let estadoTranscricao = null; // { disponivel, em }

async function transcricaoDisponivel() {
  if (!ativo('transcricao') || !podeClinico()) return false;
  if (estadoTranscricao && Date.now() - estadoTranscricao.em < 60_000) return estadoTranscricao.disponivel;
  let disponivel = false;
  try { disponivel = !!(await api('GET', '/api/transcricao')).disponivel; } catch { /* servidor sem transcrição */ }
  estadoTranscricao = { disponivel, em: Date.now() };
  return disponivel;
}

// WAV PCM 16 bits mono
function wavDe(pcm) {
  const b = new ArrayBuffer(44 + pcm.length * 2);
  const v = new DataView(b);
  const txt = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  txt(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); txt(8, 'WAVE');
  txt(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, TAXA_WHISPER, true); v.setUint32(28, TAXA_WHISPER * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  txt(36, 'data'); v.setUint32(40, pcm.length * 2, true);
  new Int16Array(b, 44).set(pcm);
  return new Blob([b], { type: 'audio/wav' });
}

class GravadorConsulta {
  constructor({ aoTrecho, aoNivel }) {
    this.aoTrecho = aoTrecho;
    this.aoNivel = aoNivel;
    this.pausado = false;
    this.zerar();
  }

  zerar() {
    this.partes = []; this.amostras = 0; this.niveis = [];
    this.quadro = { soma: 0, n: 0 };
  }

  async iniciar() {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    this.ctx = new AudioContext();
    await this.ctx.audioWorklet.addModule('/gravador-worklet.js');
    this.razao = this.ctx.sampleRate / TAXA_WHISPER;
    this.sobra = new Float32Array(0);
    const fonte = this.ctx.createMediaStreamSource(this.stream);
    this.no = new AudioWorkletNode(this.ctx, 'captura-consulta');
    this.no.port.onmessage = (e) => this.receber(e.data);
    // ligado a uma saída muda: alguns navegadores só processam nós conectados ao destino
    const mudo = this.ctx.createGain();
    mudo.gain.value = 0;
    fonte.connect(this.no).connect(mudo).connect(this.ctx.destination);
  }

  pausar(p) {
    this.pausado = p;
    if (p) this.cortar(true);
  }

  // reduz para 16 kHz (média das amostras de cada intervalo) e acumula em Int16
  receber(entrada) {
    if (this.pausado) return;
    const buf = this.sobra.length ? (() => { const x = new Float32Array(this.sobra.length + entrada.length); x.set(this.sobra); x.set(entrada, this.sobra.length); return x; })() : entrada;
    const n = Math.floor(buf.length / this.razao);
    const saida = new Int16Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.floor(i * this.razao), b = Math.max(a + 1, Math.floor((i + 1) * this.razao));
      let s = 0;
      for (let k = a; k < b; k++) s += buf[k];
      const v = Math.max(-1, Math.min(1, s / (b - a)));
      saida[i] = v * 0x7fff;
      // nível a cada 100 ms (1.600 amostras), para achar as pausas da fala
      this.quadro.soma += v * v;
      if (++this.quadro.n === TAXA_WHISPER / 10) {
        const rms = Math.sqrt(this.quadro.soma / this.quadro.n);
        this.niveis.push(rms);
        this.aoNivel?.(rms);
        this.quadro = { soma: 0, n: 0 };
      }
    }
    this.sobra = buf.slice(Math.floor(n * this.razao));
    this.partes.push(saida);
    this.amostras += n;

    // corta numa pausa (300 ms seguidos de silêncio) depois de 30 s, para não partir palavras; à força em 60 s
    const seg = this.amostras / TAXA_WHISPER;
    if (seg >= 30) {
      const lim = this.limiar();
      const pausa = this.niveis.length >= 3 && this.niveis.slice(-3).every((x) => x < lim);
      if (pausa || seg >= 60) this.cortar();
    }
  }

  limiar() {
    const ord = [...this.niveis].sort((a, b) => a - b);
    const mediana = ord[Math.floor(ord.length / 2)] || 0;
    // pausa de verdade fica bem abaixo do volume típico da fala (respiração entre frases ≈ ruído de fundo)
    return Math.max(0.004, mediana * 0.25);
  }

  cortar(final = false) {
    if (!this.amostras || (final && this.amostras < TAXA_WHISPER)) { this.zerar(); return; }
    const pcm = new Int16Array(this.amostras);
    let o = 0;
    for (const p of this.partes) { pcm.set(p, o); o += p.length; }
    // trecho praticamente sem fala não vai para o servidor (e evita o Whisper "inventar" frases no silêncio)
    const lim = Math.max(0.012, this.limiar());
    const comVoz = this.niveis.filter((x) => x > lim).length / (this.niveis.length || 1);
    this.zerar();
    if (comVoz >= 0.04) this.aoTrecho(wavDe(pcm));
  }

  async parar() {
    this.cortar(true);
    try { this.no?.port.close(); } catch { /* já fechado */ }
    this.stream?.getTracks().forEach((t) => t.stop());
    await this.ctx?.close().catch(() => {});
    this.stream = null; this.ctx = null;
  }
}

// Fila de envio: um trecho por vez, na ordem da gravação, com novas tentativas se o servidor estiver ocupado
class FilaTranscricao {
  constructor({ aoTexto, aoEstado }) {
    this.itens = []; this.ocupado = false; this.erros = 0;
    this.aoTexto = aoTexto; this.aoEstado = aoEstado;
  }
  get pendentes() { return this.itens.length + (this.ocupado ? 1 : 0); }
  adicionar(wav) { this.itens.push(wav); this.aoEstado?.(); this.processar(); }
  async processar() {
    if (this.ocupado || !this.itens.length) return;
    this.ocupado = true;
    const wav = this.itens.shift();
    this.aoEstado?.();
    for (let tentativa = 0; tentativa < 4; tentativa++) {
      try {
        const r = await fetch('/api/transcricao/trecho', { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav });
        const j = await r.json().catch(() => ({}));
        if (r.ok) { if (j.texto) this.aoTexto(j.texto); break; }
        if (![429, 502, 503].includes(r.status) || tentativa === 3) { this.erros++; aviso(j.erro || 'Um trecho não pôde ser transcrito.'); break; }
      } catch {
        if (tentativa === 3) { this.erros++; aviso('Sem conexão: um trecho não foi transcrito.'); break; }
      }
      await new Promise((ok) => setTimeout(ok, 2000 * (tentativa + 1)));
    }
    this.ocupado = false;
    this.aoEstado?.();
    this.processar();
  }
}

const tempoGravado = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// Painel da tela da consulta. destinos: [[rótulo, textarea], …] para inserir o texto no prontuário.
function painelTranscricao(pacienteId, destinos) {
  const cartao = h('section.cartao.cartao-transcricao', { hidden: true });
  transcricaoDisponivel().then((ok) => { if (ok) montar(); else cartao.remove(); });
  return cartao;

  function montar() {
    // o texto fica só neste navegador (sessão) até ser inserido no prontuário ou descartado
    const chave = chaveDoUsuario(`transcricao:${pacienteId}`);
    const lerSalvo = () => { try { return sessionStorage.getItem(chave) || ''; } catch { return ''; } };
    const guardar = () => { try { if (texto.value.trim()) sessionStorage.setItem(chave, texto.value); else sessionStorage.removeItem(chave); } catch { /* sem armazenamento */ } };

    const texto = h('textarea.texto-transcricao', { rows: 7, placeholder: 'O texto da conversa aparece aqui enquanto você grava. Você pode corrigir antes de inserir no prontuário.', 'aria-label': 'Texto transcrito' });
    texto.value = lerSalvo();
    texto.addEventListener('input', guardar);
    const status = h('span.status-transcricao', { 'aria-live': 'polite' });
    const tempo = h('span.tempo-gravacao', { texto: '00:00' });
    const nivel = h('span.nivel-gravacao', {}, h('i'));
    const botoes = h('div.acoes.controles-gravacao');
    const acoesTexto = h('div.acoes-transcricao');

    let gravador = null, inicio = 0, acumulado = 0, relogio = null, estado = 'parado';
    const fila = new FilaTranscricao({
      aoTexto: (t) => {
        texto.value = `${texto.value.trimEnd()}${texto.value.trim() ? ' ' : ''}${t}`;
        texto.scrollTop = texto.scrollHeight;
        guardar(); desenhar();
      },
      aoEstado: () => desenhar(),
    });

    const segundos = () => acumulado + (estado === 'gravando' ? (Date.now() - inicio) / 1000 : 0);
    const iniciarRelogio = () => { clearInterval(relogio); relogio = setInterval(() => { tempo.textContent = tempoGravado(segundos()); }, 500); };

    const gravar = async () => {
      if (!confirm('O paciente autorizou gravar a consulta para transcrição?\n\nO áudio vai em trechos para o servidor do Ervo, é transformado em texto e apagado em seguida. Nada de áudio fica guardado.')) return;
      gravador = new GravadorConsulta({
        aoTrecho: (wav) => fila.adicionar(wav),
        aoNivel: (rms) => { nivel.firstChild.style.width = `${Math.min(100, rms * 600)}%`; },
      });
      try {
        await gravador.iniciar();
      } catch (e) {
        gravador = null;
        aviso(e.name === 'NotAllowedError' ? 'O navegador não liberou o microfone. Clique no cadeado da barra de endereço e permita o microfone.'
          : e.name === 'NotFoundError' ? 'Nenhum microfone encontrado neste computador.' : 'Não foi possível começar a gravação.');
        return;
      }
      estado = 'gravando'; inicio = Date.now(); acumulado = 0;
      iniciarRelogio();
      // sair da tela encerra a gravação (os trechos já gravados continuam sendo transcritos)
      window.addEventListener('hashchange', encerrar, { once: true });
      desenhar();
    };
    const pausar = () => {
      if (estado === 'gravando') { acumulado = segundos(); estado = 'pausado'; gravador.pausar(true); nivel.firstChild.style.width = '0'; }
      else if (estado === 'pausado') { inicio = Date.now(); estado = 'gravando'; gravador.pausar(false); }
      desenhar();
    };
    async function encerrar() {
      if (!gravador) return;
      acumulado = segundos();
      estado = 'parado';
      clearInterval(relogio);
      const g = gravador; gravador = null;
      await g.parar();
      nivel.firstChild.style.width = '0';
      desenhar();
    }

    const inserir = (rotulo, destino) => {
      const sel = texto.value.slice(texto.selectionStart, texto.selectionEnd).trim();
      const trecho = sel || texto.value.trim();
      if (!trecho) return aviso('Não há texto transcrito para inserir.');
      destino.value = `${destino.value.trimEnd()}${destino.value.trim() ? '\n' : ''}${trecho}`;
      destino.dispatchEvent(new Event('input', { bubbles: true })); // salva a consulta
      aviso(`${sel ? 'Trecho selecionado inserido' : 'Texto inserido'} em ${rotulo}.`);
    };

    function desenhar() {
      cartao.classList.toggle('gravando', estado === 'gravando');
      botoes.replaceChildren(...(estado === 'parado'
        ? [h('button.btn.primario.btn-gravar', { type: 'button', onclick: gravar }, h('span.ponto-gravar'), texto.value.trim() ? 'Gravar mais' : 'Gravar consulta')]
        : [h('button.btn', { type: 'button', onclick: pausar, texto: estado === 'pausado' ? 'Continuar' : 'Pausar' }),
          h('button.btn.perigo', { type: 'button', onclick: encerrar, texto: 'Encerrar gravação' })]),
        estado !== 'parado' || acumulado ? tempo : null,
        estado !== 'parado' ? nivel : null);
      const n = fila.pendentes;
      status.textContent = estado === 'gravando' ? `● Gravando${n ? ` · transcrevendo ${n} trecho(s)` : ''}`
        : estado === 'pausado' ? `Pausado${n ? ` · transcrevendo ${n} trecho(s)` : ''}`
          : n ? `Transcrevendo ${n} trecho(s)…` : texto.value.trim() ? 'Transcrição pronta: revise e insira no prontuário.' : '';
      texto.hidden = !texto.value.trim() && estado === 'parado' && !n;
      acoesTexto.hidden = !texto.value.trim();
    }

    acoesTexto.replaceChildren(
      h('span.sub.mini', { texto: 'Inserir (o trecho selecionado ou tudo) em:' }),
      ...destinos.map(([rotulo, destino]) => h('button.btn.btn-mini', { type: 'button', onclick: () => inserir(rotulo, destino), texto: rotulo })),
      h('span.espaco'),
      h('button.btn.btn-mini', { type: 'button', onclick: async () => { await navigator.clipboard.writeText(texto.value).catch(() => {}); aviso('Texto copiado.'); } }, icone('copiar', 15), 'Copiar'),
      h('button.btn.btn-mini.perigo', {
        type: 'button', texto: 'Descartar',
        onclick: () => { if (!confirm('Apagar o texto transcrito? O que já foi inserido no prontuário continua lá.')) return; texto.value = ''; guardar(); acumulado = 0; tempo.textContent = '00:00'; desenhar(); },
      }));

    cartao.replaceChildren(
      h('div.topo-bloco', {}, h('h2', { texto: '🎙 Transcrição da consulta' }), status),
      h('p.sub.mini', { texto: 'Grava a conversa e transforma em texto no servidor do Ervo (Whisper). O áudio não fica guardado. Peça a autorização do paciente antes de gravar.' }),
      botoes, texto, acoesTexto);
    cartao.hidden = false;
    desenhar();
  }
}
