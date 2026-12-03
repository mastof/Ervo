// Transcrição da consulta com o Whisper (whisper.cpp rodando no próprio servidor, sem nuvem de terceiros).
// O navegador grava e manda o áudio em trechos curtos (WAV 16 kHz mono); cada trecho é repassado ao
// whisper-server local e só o TEXTO volta. O áudio fica apenas na memória durante o pedido: nada é gravado em disco.
//   GET  /api/transcricao         → { disponivel }
//   POST /api/transcricao/trecho  → corpo audio/wav  →  { texto }
// Configuração (.env): WHISPER_URL=http://127.0.0.1:8178  (veja deploy/README-VPS.md)

const WHISPER_URL = (process.env.WHISPER_URL || '').replace(/\/+$/, '');
const LIMITE_TRECHO = 6 * 1024 * 1024; // ~3 min de WAV 16 kHz mono 16 bits
const TEMPO_MAXIMO = 180_000;          // ms por trecho (CPU lenta + fila)
const POR_USUARIO = 2;                 // trechos em andamento ao mesmo tempo, por pessoa

// vocabulário da área: ajuda o Whisper a escrever certo os termos da consulta
const PROMPT = process.env.WHISPER_PROMPT || 'Consulta de nutrição em português do Brasil. Anamnese, recordatório alimentar, '
  + 'IMC, circunferência da cintura, percentual de gordura, bioimpedância, glicemia, hemoglobina glicada, colesterol, '
  + 'triglicerídeos, ferritina, vitamina D, carboidrato, proteína, gordura, fibras, whey protein, creatina, '
  + 'intestino, constipação, refluxo, ansiedade, compulsão, café da manhã, almoço, lanche, jantar, ceia.';

// frases que o Whisper "inventa" em trechos de silêncio ou ruído
const ALUCINACOES = [
  /legendas? (pela|por) (a )?comunidade amara\.org\.?/gi, /amara\.org/gi, /obrigad[oa] por assistir[.!]?/gi,
  /inscreva-se no canal[.!]?/gi, /legendas? de [\p{L} ]{1,30}\.?$/giu,
  /\[(m[úu]sica|sil[êe]ncio|risos|aplausos|inaud[íi]vel)\]/gi, /\((m[úu]sica|sil[êe]ncio|risos)\)/gi,
];
function limparTexto(t) {
  let s = String(t || '');
  for (const re of ALUCINACOES) s = s.replace(re, ' ');
  return s.replace(/\s+/g, ' ').trim();
}

let ultimoTeste = { em: 0, ok: false };
export async function disponivel() {
  if (!WHISPER_URL) return false;
  if (Date.now() - ultimoTeste.em < 30_000) return ultimoTeste.ok;
  let ok = false;
  try {
    const r = await fetch(`${WHISPER_URL}/`, { signal: AbortSignal.timeout(2500) });
    ok = r.status < 500;
  } catch { ok = false; }
  ultimoTeste = { em: Date.now(), ok };
  return ok;
}

// WAV PCM de verdade (RIFF/WAVE, 16 bits, mono) — não repassa bytes arbitrários ao whisper
function wavValido(b) {
  if (b.length < 44 || b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE') return false;
  const formato = b.readUInt16LE(20), canais = b.readUInt16LE(22), taxa = b.readUInt32LE(24), bits = b.readUInt16LE(34);
  return formato === 1 && canais === 1 && bits === 16 && taxa >= 8000 && taxa <= 48000;
}

const emAndamento = new Map(); // usuario_id → quantos trechos

export async function apiTranscricao(req, res, partes, { enviar, lerBinario, usuario }) {
  if (partes.length === 2 && req.method === 'GET') return enviar(res, 200, { disponivel: await disponivel() });
  if (!(partes.length === 3 && partes[2] === 'trecho')) return enviar(res, 404, { erro: 'Rota não encontrada.' });
  if (req.method !== 'POST') return enviar(res, 405, { erro: 'Método não permitido.' });
  if (!WHISPER_URL) return enviar(res, 503, { erro: 'A transcrição não está configurada neste servidor.' });

  const atual = emAndamento.get(usuario.id) || 0;
  if (atual >= POR_USUARIO) return enviar(res, 429, { erro: 'Aguarde: ainda há trechos sendo transcritos.' });
  let audio;
  try { audio = await lerBinario(req, LIMITE_TRECHO); } catch { return enviar(res, 413, { erro: 'Trecho de áudio grande demais.' }); }
  if (!wavValido(audio)) return enviar(res, 400, { erro: 'Áudio inválido.' });

  emAndamento.set(usuario.id, atual + 1);
  try {
    const form = new FormData();
    form.append('file', new Blob([audio], { type: 'audio/wav' }), 'trecho.wav');
    form.append('language', 'pt');
    form.append('response_format', 'json');
    form.append('temperature', '0');
    form.append('temperature_inc', '0.2');
    form.append('prompt', PROMPT);
    const r = await fetch(`${WHISPER_URL}/inference`, { method: 'POST', body: form, signal: AbortSignal.timeout(TEMPO_MAXIMO) });
    if (!r.ok) throw new Error(`whisper ${r.status}`);
    const j = await r.json();
    if (j.error) throw new Error(`whisper: ${j.error}`);
    return enviar(res, 200, { texto: limparTexto(j.text) });
  } catch (e) {
    console.error('Transcrição:', e.message);
    ultimoTeste = { em: 0, ok: false };
    return enviar(res, 502, { erro: 'O serviço de transcrição não respondeu. Tente de novo em instantes.' });
  } finally {
    const n = (emAndamento.get(usuario.id) || 1) - 1;
    if (n > 0) emAndamento.set(usuario.id, n); else emAndamento.delete(usuario.id);
    audio = null; // o áudio não fica guardado em lugar nenhum
  }
}
