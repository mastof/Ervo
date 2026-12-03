// Conectores do WhatsApp: como cada conta liga o número dela ao Ervo.
//
//   qr        Baileys (não oficial): lê o QR code como o WhatsApp Web, sem navegador. A sessão fica em
//             data/whatsapp/sessoes/conta<ID>. O pacote só é carregado quando alguma conta usa este modo.
//   evolution, zapi, uazapi, waha   gateways não oficiais que a conta contrata ou hospeda: o Ervo manda por HTTP
//             e recebe pelo endereço /api/whatsapp/entrada/<token>.
//   meta      API oficial (WhatsApp Cloud API): envio pelo graph.facebook.com, recebimento pelo mesmo endereço,
//             com a assinatura X-Hub-Signature-256 conferida sobre o corpo cru.
//
// Nada aqui guarda no banco: quem chama (whatsapp.js) recebe as mensagens já normalizadas em aoReceber().
import fs from 'node:fs';
import path from 'node:path';
import dns from 'node:dns/promises';
import net from 'node:net';
import crypto from 'node:crypto';
import QRCode from 'qrcode';

export const CONECTORES = ['qr', 'evolution', 'zapi', 'uazapi', 'waha', 'meta'];
export const MAX_MIDIA = 16 * 1024 * 1024; // maior arquivo recebido que o Ervo guarda
const GRAPH = 'https://graph.facebook.com/v21.0';

const soDigitos = (t) => String(t || '').replace(/\D/g, '');
const erro = (tipo, msg) => Object.assign(new Error(msg), { tipo });
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));

// ---------- endereço de gateway: só HTTPS público (o servidor não pode virar ponte para a rede interna) ----------
function ipPrivado(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith('::ffff:')) return ipPrivado(v.slice(7));
  return v === '::' || v === '::1' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe8') || v.startsWith('fe9')
    || v.startsWith('fea') || v.startsWith('feb') || v.startsWith('ff');
}
const permitirLocal = () => process.env.WA_GATEWAY_LOCAL === '1'; // só para testes no computador

export function validarUrlGateway(texto) {
  let u;
  try { u = new URL(String(texto || '').trim()); } catch { return { erro: 'Endereço inválido. Use o endereço completo, começando com https://' }; }
  if (u.username || u.password) return { erro: 'O endereço não pode ter usuário ou senha.' };
  if (u.protocol !== 'https:' && !(permitirLocal() && u.protocol === 'http:')) return { erro: 'Use um endereço com https://' };
  return { url: `${u.origin}${u.pathname.replace(/\/+$/, '')}` };
}
async function conferirDestino(urlTexto) {
  const u = new URL(urlTexto);
  if (permitirLocal()) return;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const ips = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true, verbatim: true })).map((x) => x.address);
  if (!ips.length || ips.some(ipPrivado)) throw erro('falha', 'O endereço do gateway aponta para uma rede interna.');
}
async function chamar(url, { metodo = 'POST', cabecalhos = {}, corpo, tempo = 15000, conferir = true } = {}) {
  if (conferir) await conferirDestino(url);
  let r;
  try {
    r = await fetch(url, {
      method: metodo, redirect: 'manual', signal: AbortSignal.timeout(tempo),
      headers: { Accept: 'application/json', ...(corpo ? { 'Content-Type': 'application/json' } : {}), ...cabecalhos },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
  } catch (e) {
    throw erro('desconectado', /timeout|aborted/i.test(e.message) ? 'O gateway não respondeu a tempo.' : 'Não foi possível falar com o gateway.');
  }
  const dados = await r.json().catch(() => ({}));
  if (r.status >= 300 && r.status < 400) throw erro('falha', 'O gateway respondeu com um redirecionamento (não seguido por segurança).');
  return { ok: r.ok, status: r.status, dados };
}

// ---------- texto e tipo de uma mensagem do protocolo do WhatsApp (Baileys e Evolution usam o mesmo formato) ----------
function lerConteudo(c) {
  if (!c) return { texto: '', tipo: null, campo: null };
  const texto = c.conversation || c.extendedTextMessage?.text || c.imageMessage?.caption || c.videoMessage?.caption
    || c.documentMessage?.caption || c.documentWithCaptionMessage?.message?.documentMessage?.caption
    || c.buttonsResponseMessage?.selectedDisplayText || c.templateButtonReplyMessage?.selectedDisplayText
    || c.listResponseMessage?.title || '';
  const campos = [['imageMessage', 'imagem'], ['audioMessage', 'audio'], ['videoMessage', 'video'], ['documentMessage', 'documento'], ['stickerMessage', 'outro']];
  for (const [campo, tipo] of campos) if (c[campo]) return { texto, tipo, campo, info: c[campo] };
  if (c.documentWithCaptionMessage?.message?.documentMessage) return { texto, tipo: 'documento', campo: 'documentMessage', info: c.documentWithCaptionMessage.message.documentMessage };
  // reação, edição, apagada, enquete etc.: não é conversa
  if (!texto) return { texto: '', tipo: null, campo: null };
  return { texto, tipo: null, campo: null };
}
const jidNumero = (jid) => { const s = String(jid || ''); return /@(s\.whatsapp\.net|c\.us)$/.test(s) ? soDigitos(s.split('@')[0].split(':')[0]) : null; };
const naoEConversa = (jid) => /@g\.us$|@broadcast$|@newsletter$|^status@/i.test(String(jid || ''));

export function criarConectores({ raiz, aoReceber, aoMudar }) {
  const PASTA_SESSOES = path.join(raiz, 'data', 'whatsapp', 'sessoes');
  const pastaSessao = (contaId) => path.join(PASTA_SESSOES, `conta${Number(contaId)}`);

  // ================= QR (Baileys) =================
  let modulo = null;
  const carregar = async () => (modulo ||= await import('baileys'));
  const silencioso = { level: 'silent', child() { return silencioso; }, trace() {}, debug() {}, info() {}, warn() {}, error() {} };
  const sessoes = new Map(); // contaId → { sock, status, qr, erro, numero, parando, tentativas }

  async function abrirQr(contaId) {
    const atual = sessoes.get(contaId);
    if (atual?.sock && !atual.parando) return atual;
    const B = await carregar();
    const pasta = pastaSessao(contaId);
    fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
    const { state, saveCreds } = await B.useMultiFileAuthState(pasta);
    const s = atual || { tentativas: 0 };
    Object.assign(s, { status: 'INITIALIZING', qr: null, erro: null, parando: false });
    sessoes.set(contaId, s);
    const sock = B.default({
      auth: state, logger: silencioso, browser: B.Browsers.ubuntu('Ervo'),
      markOnlineOnConnect: false, syncFullHistory: false, shouldSyncHistoryMessage: () => false,
      generateHighQualityLinkPreview: false, getMessage: async () => undefined,
    });
    s.sock = sock;
    sock.ev.on('creds.update', saveCreds);
    sock.ev.on('connection.update', async (u) => {
      if (s.sock !== sock) return; // evento de um socket antigo
      if (u.qr) {
        s.status = 'QRCODE';
        try { s.qr = await QRCode.toDataURL(u.qr, { margin: 1, width: 280 }); } catch { s.qr = null; }
      }
      if (u.connection === 'open') {
        Object.assign(s, { status: 'CONNECTED', qr: null, erro: null, tentativas: 0, numero: jidNumero(sock.user?.id) });
        aoMudar(contaId, { conectado: true });
      }
      if (u.connection === 'close') {
        const codigo = u.lastDisconnect?.error?.output?.statusCode;
        s.sock = null;
        if (s.parando) { s.status = 'CLOSED'; return; }
        if (codigo === B.DisconnectReason.loggedOut || codigo === B.DisconnectReason.badSession) {
          // o celular desvinculou o Ervo (ou a sessão estragou): apaga e pede QR de novo
          fs.rmSync(pasta, { recursive: true, force: true });
          Object.assign(s, { status: 'CLOSED', qr: null, erro: 'O número foi desvinculado no celular. Conecte de novo pelo QR code.' });
          aoMudar(contaId, { conectado: false });
          return;
        }
        if (codigo === B.DisconnectReason.connectionReplaced) {
          Object.assign(s, { status: 'CLOSED', erro: 'Este número foi aberto em outro lugar. Clique em Conectar para voltar.' });
          return;
        }
        // QR não lido a tempo: para de gerar código até a pessoa pedir de novo
        if (!state.creds.registered && s.tentativas >= 1 && codigo !== B.DisconnectReason.restartRequired) {
          Object.assign(s, { status: 'CLOSED', qr: null, erro: 'O QR code expirou. Clique em Conectar para gerar outro.' });
          return;
        }
        s.tentativas += 1;
        s.status = 'INITIALIZING';
        const espera = codigo === B.DisconnectReason.restartRequired ? 500 : Math.min(60000, 2000 * s.tentativas);
        setTimeout(() => { if (!s.parando) abrirQr(contaId).catch((e) => { s.status = 'CLOSED'; s.erro = 'Falha ao reconectar.'; console.error(`WhatsApp QR (conta ${contaId}):`, e.message); }); }, espera).unref();
      }
    });
    sock.ev.on('messages.upsert', ({ messages, type }) => {
      if (type !== 'notify') return;
      for (const m of messages) receberBaileys(contaId, sock, B, m).catch((e) => console.error(`WhatsApp QR (receber, conta ${contaId}):`, e.message));
    });
    return s;
  }

  async function receberBaileys(contaId, sock, B, m) {
    const k = m.key || {};
    const jid = k.remoteJid;
    if (!jid || naoEConversa(jid)) return;
    // contas migradas para "@lid" não mostram o número: usa o alternativo ou o mapa LID → número
    let numero = jidNumero(jid) || jidNumero(k.remoteJidAlt) || jidNumero(k.senderPn);
    if (!numero && /@lid$/.test(jid)) numero = jidNumero(await sock.signalRepository?.lidMapping?.getPNForLID?.(jid).catch(() => null));
    if (!numero) return;
    const c = B.normalizeMessageContent(m.message);
    const { texto, tipo, info } = lerConteudo(c);
    if (!texto && !tipo) return;
    let midia = null;
    if (tipo && tipo !== 'outro' && Number(info?.fileLength || 0) <= MAX_MIDIA) {
      try {
        const buffer = await B.downloadMediaMessage(m, 'buffer', {}, { logger: silencioso, reuploadRequest: sock.updateMediaMessage });
        if (buffer.length <= MAX_MIDIA) midia = { buffer, mime: String(info?.mimetype || '').split(';')[0], nome: info?.fileName || null };
      } catch { /* mídia expirada ou indisponível: fica só o aviso */ }
    }
    await aoReceber(contaId, { telefone: numero, nome: k.fromMe ? null : (m.pushName || null), texto: String(texto).slice(0, 4000), tipo, midia, waId: k.id || null, deMim: !!k.fromMe });
  }

  function fecharQr(contaId) {
    const s = sessoes.get(contaId);
    if (!s) return;
    s.parando = true;
    try { s.sock?.end?.(undefined); } catch { /* já fechado */ }
    s.sock = null;
    s.status = 'CLOSED';
  }
  async function apagarQr(contaId) {
    const s = sessoes.get(contaId);
    if (s?.sock) { s.parando = true; try { await s.sock.logout(); } catch { /* sem conexão */ } }
    fecharQr(contaId);
    sessoes.delete(contaId);
    fs.rmSync(pastaSessao(contaId), { recursive: true, force: true });
  }

  async function enviarQr(contaId, telefone, texto, digitando) {
    const s = sessoes.get(contaId);
    if (!s?.sock || s.status !== 'CONNECTED') throw erro('desconectado', 'O WhatsApp não está conectado.');
    let jid;
    try {
      const [r] = await s.sock.onWhatsApp(soDigitos(telefone));
      if (!r?.exists) throw erro('nao_existe', 'Este número não tem WhatsApp.');
      jid = r.jid;
    } catch (e) { if (e.tipo) throw e; throw erro('desconectado', 'O WhatsApp não respondeu.'); }
    if (digitando) {
      // "digitando…" por um tempo proporcional ao texto (até 4 s), como uma pessoa
      try { await s.sock.sendPresenceUpdate('composing', jid); await esperar(Math.min(4000, 600 + String(texto).length * 30)); await s.sock.sendPresenceUpdate('paused', jid); } catch { /* só enfeite */ }
    }
    const msg = await s.sock.sendMessage(jid, { text: String(texto) });
    return { waId: msg?.key?.id || null };
  }

  // ================= gateways e Meta =================
  async function enviarGateway(cfg, telefone, texto) {
    const numero = soDigitos(telefone);
    const t = String(texto);
    let r;
    if (cfg.conector === 'evolution') {
      const g = cfg.evolution || {};
      if (!g.url || !g.chave || !g.instancia) throw erro('desconectado', 'Evolution API incompleta (endereço, chave e instância).');
      r = await chamar(`${g.url}/message/sendText/${encodeURIComponent(g.instancia)}`, { cabecalhos: { apikey: g.chave }, corpo: { number: numero, text: t } });
      if (r.ok) return { waId: r.dados?.key?.id || null };
    } else if (cfg.conector === 'zapi') {
      const g = cfg.zapi || {};
      if (!g.instancia || !g.token) throw erro('desconectado', 'Z-API incompleta (instância e token).');
      r = await chamar(`https://api.z-api.io/instances/${encodeURIComponent(g.instancia)}/token/${encodeURIComponent(g.token)}/send-text`,
        { cabecalhos: g.client_token ? { 'Client-Token': g.client_token } : {}, corpo: { phone: numero, message: t }, conferir: false });
      if (r.ok) return { waId: r.dados?.messageId || r.dados?.id || null };
    } else if (cfg.conector === 'uazapi') {
      const g = cfg.uazapi || {};
      if (!g.url || !g.token) throw erro('desconectado', 'UAZAPI incompleta (endereço e token).');
      r = await chamar(`${g.url}/send/text`, { cabecalhos: { token: g.token }, corpo: { number: numero, text: t } });
      if (r.ok) return { waId: r.dados?.messageid || r.dados?.id || null };
    } else if (cfg.conector === 'waha') {
      const g = cfg.waha || {};
      if (!g.url) throw erro('desconectado', 'WAHA incompleto (endereço).');
      r = await chamar(`${g.url}/api/sendText`, { cabecalhos: g.chave ? { 'X-Api-Key': g.chave } : {}, corpo: { session: g.sessao || 'default', chatId: `${numero}@c.us`, text: t } });
      if (r.ok) return { waId: typeof r.dados?.id === 'string' ? r.dados.id : r.dados?.id?._serialized || null };
    } else if (cfg.conector === 'meta') {
      const g = cfg.meta || {};
      if (!g.phone_id || !g.token) throw erro('desconectado', 'API oficial incompleta (Phone Number ID e token).');
      r = await chamar(`${GRAPH}/${encodeURIComponent(g.phone_id)}/messages`, {
        cabecalhos: { Authorization: `Bearer ${g.token}` }, conferir: false,
        corpo: { messaging_product: 'whatsapp', recipient_type: 'individual', to: numero, type: 'text', text: { preview_url: false, body: t } },
      });
      if (r.ok) return { waId: r.dados?.messages?.[0]?.id || null };
      // 131026: número sem WhatsApp; 131047: passou das 24 h sem o paciente escrever (só modelo aprovado pela Meta)
      const cod = r.dados?.error?.code;
      if (cod === 131026) throw erro('nao_existe', 'Este número não tem WhatsApp.');
      if (cod === 131047) throw erro('falha', 'Passaram 24 h desde a última mensagem do paciente: a API oficial só deixa enviar um modelo aprovado pela Meta.');
    } else throw erro('falha', 'Conector desconhecido.');
    if (r.status === 401 || r.status === 403) throw erro('falha', 'O gateway recusou a chave de acesso. Confira os dados da conexão.');
    if (r.status === 404 || r.status >= 500) throw erro('desconectado', `O gateway respondeu ${r.status}.`);
    throw erro('falha', `O gateway respondeu ${r.status}.`);
  }

  // mídia da API oficial: pede o endereço temporário pelo id e baixa com o mesmo token
  async function baixarMidiaMeta(g, id) {
    try {
      const info = await chamar(`${GRAPH}/${encodeURIComponent(id)}`, { metodo: 'GET', cabecalhos: { Authorization: `Bearer ${g.token}` }, conferir: false });
      if (!info.ok || !info.dados?.url || Number(info.dados.file_size || 0) > MAX_MIDIA) return null;
      const u = new URL(info.dados.url);
      if (u.protocol !== 'https:' || !/(^|\.)(fbcdn\.net|facebook\.com|whatsapp\.net|fbsbx\.com)$/.test(u.hostname)) return null;
      const r = await fetch(u, { headers: { Authorization: `Bearer ${g.token}` }, redirect: 'manual', signal: AbortSignal.timeout(30000) });
      if (!r.ok) return null;
      const buffer = Buffer.from(await r.arrayBuffer());
      return buffer.length <= MAX_MIDIA ? { buffer, mime: String(info.dados.mime_type || '').split(';')[0] } : null;
    } catch { return null; }
  }

  // Lê um aviso de mensagem que chegou em /api/whatsapp/entrada/<token>.
  // Devolve { status, corpo, tipo?, mensagens: [...] }; o token da URL já foi conferido por quem chama.
  async function lerEntrada(cfg, { metodo, query, cabecalhos, bruto, token }) {
    const ok = { status: 200, corpo: { ok: true }, mensagens: [] };
    if (cfg.conector === 'meta') {
      if (metodo === 'GET') {
        // verificação do webhook no painel da Meta: o "Verify token" é o mesmo token do endereço
        const desafio = query.get('hub.challenge') || '';
        if (query.get('hub.mode') === 'subscribe' && query.get('hub.verify_token') === token && /^[\w-]{1,200}$/.test(desafio)) return { status: 200, corpo: desafio, tipo: 'text/plain', mensagens: [] };
        return { status: 403, corpo: { erro: 'Token de verificação inválido.' }, mensagens: [] };
      }
      const segredo = cfg.meta?.app_secret;
      const assinatura = String(cabecalhos['x-hub-signature-256'] || '');
      const esperado = segredo ? `sha256=${crypto.createHmac('sha256', segredo).update(bruto).digest('hex')}` : '';
      if (!segredo || assinatura.length !== esperado.length || !crypto.timingSafeEqual(Buffer.from(assinatura), Buffer.from(esperado))) {
        return { status: 401, corpo: { erro: 'Assinatura inválida.' }, mensagens: [] };
      }
    } else if (metodo !== 'POST') return { status: 405, corpo: { erro: 'Método não permitido.' }, mensagens: [] };

    let b;
    try { b = JSON.parse(bruto.toString('utf8') || '{}'); } catch { return { status: 400, corpo: { erro: 'JSON inválido.' }, mensagens: [] }; }
    if (!b || typeof b !== 'object') return ok;
    const msgs = [];
    const add = (m) => { if (m.telefone && (m.texto || m.tipo)) msgs.push({ texto: '', tipo: null, midia: null, nome: null, waId: null, deMim: false, ...m, texto: String(m.texto || '').slice(0, 4000) }); };

    if (cfg.conector === 'meta') {
      for (const entry of Array.isArray(b.entry) ? b.entry : []) {
        for (const ch of entry.changes || []) {
          const v = ch.value || {};
          for (const msg of v.messages || []) {
            const tel = soDigitos(msg.from);
            const nome = (v.contacts || []).find((x) => soDigitos(x.wa_id) === tel)?.profile?.name || null;
            const tipoMeta = { image: 'imagem', audio: 'audio', voice: 'audio', video: 'video', document: 'documento', sticker: 'outro' }[msg.type] || null;
            const bloco = tipoMeta ? msg[msg.type] : null;
            const texto = msg.text?.body || msg.button?.text || msg.interactive?.button_reply?.title || msg.interactive?.list_reply?.title || bloco?.caption || '';
            let midia = null;
            if (bloco?.id && tipoMeta !== 'outro') {
              const baixada = await baixarMidiaMeta(cfg.meta, bloco.id);
              if (baixada) midia = { ...baixada, nome: bloco.filename || null };
            }
            add({ telefone: tel, nome, texto, tipo: tipoMeta, midia, waId: msg.id || null });
          }
        }
      }
      return { ...ok, mensagens: msgs };
    }

    if (cfg.conector === 'waha') {
      // { event: 'message' | 'message.any', payload: { id, from, fromMe, body, hasMedia, _data: { notifyName } } }
      const p = b.payload || {};
      if (!/^message(\.any)?$/.test(String(b.event || '')) || naoEConversa(p.from) || (b.event === 'message.any' && !p.fromMe)) return ok;
      const tel = jidNumero(p.from) || (p.fromMe ? jidNumero(p.to) : null);
      if (p.fromMe) { const outro = jidNumero(p.to); if (outro) add({ telefone: outro, texto: p.body, tipo: p.hasMedia ? 'outro' : null, waId: typeof p.id === 'string' ? p.id : null, deMim: true }); return { ...ok, mensagens: msgs }; }
      add({ telefone: tel, nome: p._data?.notifyName || p._data?.pushName || null, texto: p.body, tipo: p.hasMedia ? 'outro' : null, waId: typeof p.id === 'string' ? p.id : p.id?._serialized || null });
      return { ...ok, mensagens: msgs };
    }

    if (cfg.conector === 'evolution') {
      // { event: 'messages.upsert', data: { key: { remoteJid, remoteJidAlt?, fromMe, id }, pushName, message, messageType } }
      if (!/messages[._]upsert/i.test(String(b.event || ''))) return ok;
      for (const d of Array.isArray(b.data) ? b.data : [b.data || {}]) {
        const k = d.key || {};
        if (naoEConversa(k.remoteJid)) continue;
        const tel = jidNumero(k.remoteJid) || jidNumero(k.remoteJidAlt) || jidNumero(k.senderPn);
        const { texto, tipo } = lerConteudo(d.message);
        add({ telefone: tel, nome: k.fromMe ? null : d.pushName || null, texto, tipo, waId: k.id || null, deMim: !!k.fromMe });
      }
      return { ...ok, mensagens: msgs };
    }

    if (cfg.conector === 'zapi') {
      // { type: 'ReceivedCallback', phone, fromMe, isGroup, isNewsletter, senderName, messageId, text: { message }, image|audio|video|document }
      if (b.type && b.type !== 'ReceivedCallback') return ok;
      if (b.isGroup || b.isNewsletter || b.broadcast || /-group$|@g\.us$/.test(String(b.phone || ''))) return ok;
      const tipo = b.image ? 'imagem' : b.audio ? 'audio' : b.video ? 'video' : b.document ? 'documento' : b.sticker ? 'outro' : null;
      const texto = b.text?.message || b.image?.caption || b.video?.caption || b.document?.caption || b.buttonsResponseMessage?.message || '';
      add({ telefone: soDigitos(b.phone), nome: b.fromMe ? null : b.senderName || b.chatName || null, texto, tipo, waId: b.messageId || null, deMim: !!b.fromMe });
      return { ...ok, mensagens: msgs };
    }

    if (cfg.conector === 'uazapi') {
      // { EventType: 'messages', message: { chatid, sender, fromMe, isGroup, text, messageType, messageid, senderName } }
      const m = b.message || {};
      if (b.EventType && b.EventType !== 'messages') return ok;
      if (m.isGroup || naoEConversa(m.chatid)) return ok;
      const tipoU = String(m.messageType || m.mediaType || '').toLowerCase();
      const tipo = /image/.test(tipoU) ? 'imagem' : /audio|ptt/.test(tipoU) ? 'audio' : /video/.test(tipoU) ? 'video' : /document/.test(tipoU) ? 'documento' : /sticker/.test(tipoU) ? 'outro' : null;
      add({ telefone: jidNumero(m.chatid) || soDigitos(m.sender), nome: m.fromMe ? null : m.senderName || null, texto: m.text || m.content?.text || '', tipo, waId: m.messageid || m.id || null, deMim: !!m.fromMe });
      return { ...ok, mensagens: msgs };
    }
    return ok;
  }

  // ================= interface única =================
  return {
    validarUrlGateway,

    async estado(contaId, cfg) {
      if (cfg.conector === 'qr') {
        const s = sessoes.get(contaId);
        if (!s) return { status: 'CLOSED', qrcode: null };
        return { status: s.status, qrcode: s.status === 'QRCODE' ? s.qr : null, erro: s.erro || null, numero: s.numero || null };
      }
      const pronto = cfg.conector === 'meta' ? !!(cfg.meta?.phone_id && cfg.meta?.token && cfg.meta?.app_secret)
        : cfg.conector === 'zapi' ? !!(cfg.zapi?.instancia && cfg.zapi?.token)
          : cfg.conector === 'waha' ? !!cfg.waha?.url
            : !!(cfg[cfg.conector]?.url && (cfg[cfg.conector]?.chave || cfg[cfg.conector]?.token));
      return { status: pronto ? 'GATEWAY' : 'INCOMPLETO', qrcode: null };
    },

    async conectar(contaId, cfg) {
      if (cfg.conector !== 'qr') return this.estado(contaId, cfg);
      const s = sessoes.get(contaId);
      if (s && s.sock && s.status === 'CONNECTED') return { status: 'CONNECTED', qrcode: null };
      if (s) { s.tentativas = 0; s.erro = null; }
      await abrirQr(contaId);
      // espera um pouco pelo primeiro QR (ou pela reconexão de quem já estava vinculado)
      for (let i = 0; i < 12; i++) { const a = sessoes.get(contaId); if (a && a.status !== 'INITIALIZING') break; await esperar(500); }
      return this.estado(contaId, cfg);
    },
    fechar: (contaId) => fecharQr(contaId),
    apagar: (contaId) => apagarQr(contaId),
    temSessaoSalva: (contaId) => fs.existsSync(path.join(pastaSessao(contaId), 'creds.json')),
    sessoesAbertas: () => [...sessoes.entries()].filter(([, s]) => s.sock).map(([id]) => id),

    async enviarTexto(contaId, cfg, telefone, texto, { digitando = false } = {}) {
      if (cfg.conector === 'qr') return enviarQr(contaId, telefone, texto, digitando);
      return enviarGateway(cfg, telefone, texto);
    },
    lerEntrada,
  };
}
