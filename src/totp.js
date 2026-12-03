// Códigos de 6 dígitos de app autenticador (Google Authenticator, Authy, Microsoft Authenticator): RFC 6238,
// HMAC-SHA1, períodos de 30 s. Aceita o período anterior e o seguinte (relógio do celular um pouco fora).
import crypto from 'node:crypto';
import QRCode from 'qrcode';

const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const PERIODO = 30;

export function novoSegredo() {
  const bytes = crypto.randomBytes(20); // 160 bits, o tamanho recomendado para SHA1
  let bits = '', s = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  for (let i = 0; i + 5 <= bits.length; i += 5) s += ALFABETO[parseInt(bits.slice(i, i + 5), 2)];
  return s;
}

function decodificar(base32) {
  let bits = '';
  for (const c of base32.replace(/=+$/, '').toUpperCase()) {
    const v = ALFABETO.indexOf(c);
    if (v < 0) throw new Error('segredo TOTP inválido');
    bits += v.toString(2).padStart(5, '0');
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

function codigoDoPasso(chave, passo) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(passo));
  const hmac = crypto.createHmac('sha1', chave).update(msg).digest();
  const o = hmac[hmac.length - 1] & 0xf;
  return String((hmac.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}

// devolve o passo aceito (para impedir reuso) ou null. `ultimoPasso`: o último já usado por este admin.
export function conferirCodigo(segredo, codigo, ultimoPasso = null) {
  const c = String(codigo || '').replace(/\s+/g, '');
  if (!segredo || !/^\d{6}$/.test(c)) return null;
  const chave = decodificar(segredo);
  const agora = Math.floor(Date.now() / 1000 / PERIODO);
  for (const passo of [agora, agora - 1, agora + 1]) {
    if (ultimoPasso != null && passo <= Number(ultimoPasso)) continue;
    if (crypto.timingSafeEqual(Buffer.from(codigoDoPasso(chave, passo)), Buffer.from(c))) return passo;
  }
  return null;
}

// endereço otpauth:// (o que o QR carrega) e o QR em SVG, para a tela de cadastro do 2FA
export async function dadosCadastro(segredo, email, emissor = 'Ervo Admin') {
  const url = `otpauth://totp/${encodeURIComponent(`${emissor}:${email}`)}?secret=${segredo}&issuer=${encodeURIComponent(emissor)}&algorithm=SHA1&digits=6&period=${PERIODO}`;
  const svg = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
  return { url, svg, segredo: segredo.replace(/(.{4})/g, '$1 ').trim() };
}

export const codigoAtual = (segredo, deslocamento = 0) => codigoDoPasso(decodificar(segredo), Math.floor(Date.now() / 1000 / PERIODO) + deslocamento); // só para testes
