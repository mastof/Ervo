// Dados do consultório (ajustes.consultorio): o que sai no cabeçalho e na assinatura dos PDFs. Logo em ajustes.logo.
// Usado pelo painel admin (src/admin.js) para o suporte ajustar logo, CRN e contatos pela nutricionista.
// O server.js ainda tem cópias de CAMPOS_CONSULTORIO e tipoDeImagem: mantenha as duas iguais até ele passar a importar daqui.

export const CAMPOS_CONSULTORIO = [
  'nome_consultorio', 'nutricionista', 'crn', 'especializacao', 'telefone', 'whatsapp',
  'email', 'endereco', 'instagram', 'site', 'cor',
];

// confere a assinatura real do arquivo (não só o tipo declarado), para não guardar bytes arbitrários como imagem.
// Devolve 'png' | 'jpg' | 'webp' ou null.
export function tipoDeImagem(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png'; // \x89PNG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg'; // JPEG SOI
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}
export const MIME_IMAGEM = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

// junta os campos enviados com os que já existem: só mexe no que veio (texto vazio apaga o campo)
export function juntarConsultorio(atual, enviados) {
  const novo = { ...atual };
  for (const c of CAMPOS_CONSULTORIO) {
    if (typeof enviados?.[c] !== 'string') continue;
    const v = enviados[c].trim().slice(0, 300);
    if (v) novo[c] = v; else delete novo[c];
  }
  return novo;
}
