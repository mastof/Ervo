// Envio de e-mails (recuperação de senha, avisos de segurança).
// Produção: configure SMTP_* no .env (Brevo, Amazon SES, Resend, Gmail com senha de app…).
// Sem SMTP configurado, os e-mails são gravados em data/emails/ (para testar no computador).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';

const PASTA = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'emails');
const porta = Number(process.env.SMTP_PORT) || 587;
const transporte = process.env.SMTP_HOST
  ? nodemailer.createTransport({
    host: process.env.SMTP_HOST, port: porta, secure: porta === 465, requireTLS: porta !== 465 && porta !== 25,
    auth: process.env.SMTP_USUARIO ? { user: process.env.SMTP_USUARIO, pass: process.env.SMTP_SENHA } : undefined,
    connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 30000,
    disableFileAccess: true, disableUrlAccess: true,
  })
  : null;
const REMETENTE = process.env.SMTP_REMETENTE || 'Ervo <nao-responda@localhost>';
// em produção (cookie seguro = HTTPS) sem SMTP, códigos e links de senha iriam parar em arquivos no servidor
if (!transporte && process.env.COOKIE_SECURE === '1') {
  console.error('[email] ATENÇÃO: produção sem SMTP_HOST. Os e-mails (códigos de cadastro, links de senha) estão indo para data/emails em vez de serem enviados.');
}

// Endereço público do sistema para os links dos e-mails. Nunca vem do cabeçalho Host da requisição
// (alguém poderia forjar o Host e receber o link de redefinição no próprio site).
export function enderecoPublico() {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, '');
  return `http://localhost:${Number(process.env.PORT) || 3000}`;
}

const escapar = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// "Chrome no Windows (computador)" a partir do User-Agent — só para o quadro "Detalhes da atividade"
export function descreverAparelho(ua) {
  const s = String(ua || '');
  if (!s) return null;
  const nav = /Edg\//.test(s) ? 'Edge' : /OPR\/|Opera/.test(s) ? 'Opera' : /Firefox\//.test(s) ? 'Firefox'
    : /SamsungBrowser/.test(s) ? 'Samsung Internet' : /Chrome\//.test(s) ? 'Chrome' : /Safari\//.test(s) ? 'Safari' : null;
  const so = /Windows/.test(s) ? 'Windows' : /Android/.test(s) ? 'Android' : /iPhone|iPad|iPod/.test(s) ? 'iOS'
    : /Mac OS X|Macintosh/.test(s) ? 'macOS' : /Linux/.test(s) ? 'Linux' : null;
  const tipo = /iPad|Tablet/.test(s) ? 'tablet' : /Mobi|iPhone|Android/.test(s) ? 'celular' : 'computador';
  if (!nav && !so) return null;
  return `${[nav, so].filter(Boolean).join(' no ')} (${tipo})`;
}

// Modelo no estilo dos e-mails de verificação: marca centralizada, título em destaque, código ou botão no meio
// e "Detalhes da atividade" no fim. Só tabelas e estilos embutidos: funciona em qualquer leitor de e-mail.
const VERDE = '#1f8a5b';
const TINTA = '#3c4a43';

// código num bloco único: os dígitos ficam espaçados (letter-spacing), mas selecionar/copiar dá "123456" sem espaços.
// Embaixo, "Validar": e-mail não roda programa, então o botão abre uma página do Ervo que copia o código
// e o entrega à aba do cadastro, que confere sozinha (o código vai depois do "#": não chega ao servidor nem aos registros).
function blocosCodigo(codigo) {
  const limpo = String(codigo).replace(/\s+/g, '');
  const url = `${enderecoPublico()}/codigo.html#${encodeURIComponent(limpo)}`;
  return `<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:26px auto 14px"><tr>
<td align="center" valign="middle" style="padding:14px 18px 14px 28px;background:#ffffff;border:2px solid #cfe6d8;border-radius:12px;font-family:'Segoe UI',Helvetica,Arial,sans-serif;font-size:34px;line-height:1.2;font-weight:700;letter-spacing:10px;color:#1d2b24;-webkit-user-select:all;user-select:all">${escapar(limpo)}</td>
</tr></table>
<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:0 auto 10px"><tr><td align="center" style="background:${VERDE};border-radius:999px">
<a href="${escapar(url)}" style="display:inline-block;padding:12px 28px;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none">Validar</a></td></tr></table>
<p style="margin:0 0 26px;text-align:center;font-size:13px;color:#6b7a72">Use o código ou clique no botão.</p>`;
}
function montarHtml({ titulo, paragrafos, botao, codigo, detalhes, rodape }) {
  const p = (t, extra = '') => `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:${TINTA};${extra}">${t}</p>`;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"></head>
<body style="margin:0;padding:0;background:#f5fbf6;font-family:'Segoe UI',Helvetica,Arial,sans-serif;color:${TINTA}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5fbf6"><tr><td align="center" style="padding:36px 16px 28px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td align="center" style="padding:0 0 34px;font-size:46px;line-height:1;font-weight:700;letter-spacing:-1.5px;color:${VERDE}">Ervo</td></tr>
<tr><td align="center" style="padding:0 8px 30px;font-size:22px;line-height:1.35;color:${VERDE}">${escapar(titulo)}</td></tr>
<tr><td style="padding:0 6px">
${paragrafos.map((t) => p(escapar(t))).join('\n')}
${codigo ? blocosCodigo(codigo) : ''}
${botao ? `<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:26px auto 22px"><tr><td align="center" style="background:${VERDE};border-radius:999px">
<a href="${escapar(botao.url)}" style="display:inline-block;padding:13px 30px;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none">${escapar(botao.texto)}</a></td></tr></table>
${p(`Se o botão não funcionar, copie e cole este endereço no navegador:<br><span style="word-break:break-all;color:${VERDE}">${escapar(botao.url)}</span>`, 'font-size:13px;color:#6b7a72')}` : ''}
${rodape ? p(escapar(rodape)) : ''}
${detalhes?.length ? `<p style="margin:30px 0 4px;font-size:15px;font-weight:700;color:#2b3631">Detalhes da atividade:</p>
${detalhes.map(([rotulo, valor]) => `<p style="margin:0;font-size:15px;line-height:1.6;color:${TINTA}">${escapar(rotulo)}: ${escapar(valor)}</p>`).join('\n')}` : ''}
</td></tr>
<tr><td align="center" style="padding:36px 6px 0;font-size:12px;line-height:1.5;color:#8a978f">Mensagem automática do Ervo. Não responda este e-mail.</td></tr>
</table></td></tr></table></body></html>`;
}

// detalhes: [[rótulo, valor], …] (horário, IP, aparelho…), valores vazios ficam de fora. codigo: código para digitar na tela.
export async function enviarEmail({ para, assunto, titulo, paragrafos, botao = null, codigo = null, detalhes = null, rodape = null }) {
  const det = (detalhes || []).filter(([, v]) => v != null && v !== '');
  const texto = [titulo, '', ...paragrafos, ...(codigo ? ['', `Código: ${codigo}`] : []), ...(botao ? ['', `${botao.texto}: ${botao.url}`] : []),
    ...(rodape ? ['', rodape] : []), ...(det.length ? ['', 'Detalhes da atividade:', ...det.map(([r, v]) => `${r}: ${v}`)] : []),
    '', 'Mensagem automática do Ervo. Não responda este e-mail.'].join('\n');
  const html = montarHtml({ titulo, paragrafos, botao, codigo, detalhes: det, rodape });
  if (!transporte) {
    fs.mkdirSync(PASTA, { recursive: true });
    const nome = `${new Date().toISOString().replace(/[:.]/g, '-')}-${para.replace(/[^a-z0-9@._-]/gi, '_')}.html`;
    fs.writeFileSync(path.join(PASTA, nome), `<!-- Para: ${escapar(para)} | Assunto: ${escapar(assunto)} -->\n${html}`);
    console.log(`E-mail (sem SMTP configurado) gravado em data/emails/${nome}`);
    return { simulado: true };
  }
  await transporte.sendMail({ from: REMETENTE, to: para, subject: assunto, text: texto, html });
  return { simulado: false };
}
