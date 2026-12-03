// Arquivos anexados aos tickets (áudio, imagem, PDF). O tipo é descoberto pelos PRIMEIROS BYTES do arquivo, nunca pelo
// nome nem pelo Content-Type do navegador: um ".mp3" que na verdade é HTML não passa. O nome é limpo (só letras,
// números, espaço, ponto, hífen, sublinhado e parênteses) e ganha a extensão certa do tipo encontrado.

// tipo → extensões aceitas no nome (a primeira é a que entra quando o nome não tem nenhuma delas)
export const TIPOS_ANEXO = {
  'application/pdf': ['pdf'],
  'image/png': ['png'],
  'image/jpeg': ['jpg', 'jpeg'],
  'image/webp': ['webp'],
  'image/heic': ['heic', 'heif'],
  'image/avif': ['avif'],
  'audio/mpeg': ['mp3'],
  'audio/mp4': ['m4a', 'mp4', 'aac'],
  'audio/ogg': ['ogg', 'opus', 'oga'],
  'audio/wav': ['wav'],
  'audio/webm': ['webm', 'weba'],
  'audio/amr': ['amr'],
  'audio/3gpp': ['3gp', '3gpp'],
};
// o navegador do painel mostra estes direto (os outros são baixados)
export const MOSTRA_IMAGEM = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/avif']);

export function tipoDoArquivo(b) {
  if (!Buffer.isBuffer(b) || b.length < 12) return null;
  const txt = (i, n) => b.toString('latin1', i, i + n);
  if (txt(0, 5) === '%PDF-') return 'application/pdf';
  if (b[0] === 0x89 && txt(1, 3) === 'PNG') return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (txt(0, 4) === 'RIFF' && txt(8, 4) === 'WEBP') return 'image/webp';
  if (txt(0, 4) === 'RIFF' && txt(8, 4) === 'WAVE') return 'audio/wav';
  if (txt(0, 4) === 'OggS') return 'audio/ogg';
  if (txt(0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'audio/mpeg';
  if (txt(0, 5) === '#!AMR') return 'audio/amr';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'audio/webm'; // também o que o gravador do navegador gera
  if (txt(4, 4) === 'ftyp') {
    const marca = txt(8, 4);
    if (['heic', 'heix', 'heim', 'heis', 'hevc', 'mif1', 'msf1'].includes(marca)) return 'image/heic';
    if (marca === 'avif' || marca === 'avis') return 'image/avif';
    if (marca.startsWith('3g')) return 'audio/3gpp';
    return 'audio/mp4'; // M4A, gravação do iPhone/Safari (iso5/mp42/isom…)
  }
  return null;
}

export function nomeSeguro(original, tipo) {
  const exts = TIPOS_ANEXO[tipo] || ['bin'];
  let nome = String(original || '').split(/[\\/]/).pop().normalize('NFC').replace(/[^\p{L}\p{N} ._()-]+/gu, '_').replace(/\s+/g, ' ').replace(/^[ ._-]+/, '').trim();
  const ext = (nome.match(/\.([a-z0-9]{1,5})$/i)?.[1] || '').toLowerCase();
  if (!exts.includes(ext)) nome = `${nome.replace(/\.[a-z0-9]{1,5}$/i, '') || 'arquivo'}.${exts[0]}`;
  if (nome.length > 100) nome = `${nome.slice(0, 90).trim()}.${exts.includes(ext) ? ext : exts[0]}`;
  return nome.startsWith('.') ? `arquivo${nome}` : nome;
}
