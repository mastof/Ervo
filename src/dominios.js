// Endereço próprio de cada consultório: <slug>.<domínio> (ex.: anasouza.ervo.com.br).
// O domínio vem de APP_URL (https://ervo.com.br → ervo.com.br). Em desenvolvimento, com
// APP_URL=http://localhost:3000, os endereços ficam <slug>.localhost:3000 (Chrome/Edge resolvem sozinhos).
// SUBDOMINIOS=0 desliga tudo (cada um entra pelo endereço principal, como antes).
import crypto from 'node:crypto';
import { pool } from './db.js';

const base = (() => { try { return new URL(process.env.APP_URL || `http://localhost:${Number(process.env.PORT) || 3000}`); } catch { return new URL('http://localhost:3000'); } })();
export const DOMINIO = base.hostname.toLowerCase();
const PROTOCOLO = base.protocol;
const PORTA = base.port ? `:${base.port}` : '';
const ehIp = /^\d+\.\d+\.\d+\.\d+$|^\[/.test(DOMINIO);
export const subdominiosLigados = () => process.env.SUBDOMINIOS !== '0' && !ehIp;

// nomes que não podem ser endereço de consultório (serviços do próprio site e confusões comuns)
const RESERVADOS = new Set(['www', 'app', 'api', 'admin', 'administracao', 'painel', 'portal', 'paciente', 'pacientes', 'entrar', 'login',
  'cadastro', 'conta', 'contas', 'mail', 'email', 'smtp', 'imap', 'pop', 'ftp', 'ns1', 'ns2', 'dns', 'cdn', 'static', 'assets', 'blog',
  'ajuda', 'suporte', 'help', 'status', 'teste', 'demo', 'dev', 'staging', 'nutriacao', 'ervo', 'seguranca', 'pagamento', 'pagamentos', 'site',
  // usados pelo e-mail da Stripe (bounce.ervo.com.br) e reservados para outros serviços de e-mail/cobrança
  'bounce', 'stripe', 'faturas', 'cobranca']);

export function validarSlug(s) {
  if (typeof s !== 'string' || !s) return 'Escolha o endereço do consultório.';
  if (s.length < 3) return 'O endereço precisa ter pelo menos 3 caracteres.';
  if (s.length > 40) return 'O endereço pode ter no máximo 40 caracteres.';
  if (!/^[a-z0-9][a-z0-9-]*[a-z0-9]$/.test(s)) return 'Use só letras minúsculas sem acento, números e hífen (sem começar ou terminar com hífen).';
  if (s.includes('--')) return 'Não use dois hífens seguidos.';
  if (RESERVADOS.has(s)) return 'Este endereço é reservado. Escolha outro.';
  return null;
}

// "Consultório Ana Souza" → "consultorio-ana-souza"; tira prefixos comuns para ficar curto ("ana-souza")
export function sugerirSlug(nome) {
  let s = String(nome || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/&/g, ' e ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  // tira prefixos comuns, um atrás do outro ("consultorio-dra-ana-souza" → "ana-souza"), sem deixar curto demais
  for (let antes = ''; antes !== s;) {
    antes = s;
    const curto = s.replace(/^(consultorio|clinica|nutricionista|nutri|dra?|espaco|de|da|do|dos|das)-/, '');
    if (curto.length >= 3) s = curto;
  }
  s = s.slice(0, 40).replace(/-+$/, '');
  return s.length >= 3 && !RESERVADOS.has(s) ? s : `consultorio-${s || 'nutri'}`.slice(0, 40).replace(/-+$/, '');
}

export async function slugLivre(slug, excetoContaId = null) {
  const { rows } = await pool.query('SELECT 1 FROM contas WHERE slug = $1 AND id IS DISTINCT FROM $2', [slug, excetoContaId]);
  return !rows.length;
}
// garante um slug livre a partir do nome: ana-souza, ana-souza-2, ana-souza-3…
export async function slugUnico(nome, excetoContaId = null) {
  const raiz = sugerirSlug(nome);
  for (let i = 1; i < 200; i++) {
    const s = i === 1 ? raiz : `${raiz.slice(0, 36)}-${i}`;
    if (!validarSlug(s) && await slugLivre(s, excetoContaId)) return s;
  }
  return `consultorio-${crypto.randomBytes(4).toString('hex')}`;
}

// contas antigas (antes dos subdomínios) ganham um endereço a partir do nome
export async function preencherSlugs() {
  const { rows } = await pool.query('SELECT id, nome FROM contas WHERE slug IS NULL ORDER BY id');
  for (const c of rows) await pool.query('UPDATE contas SET slug = $1 WHERE id = $2', [await slugUnico(c.nome, c.id), c.id]);
  return rows.length;
}

export const enderecoPrincipal = () => `${PROTOCOLO}//${DOMINIO}${PORTA}`;
export const enderecoDaConta = (slug) => (slug && subdominiosLigados() ? `${PROTOCOLO}//${slug}.${DOMINIO}${PORTA}` : enderecoPrincipal());

// slug do endereço acessado ("ana.ervo.com.br" → "ana"); null no endereço principal, em www e em IPs
export function slugDoHost(host) {
  if (!subdominiosLigados()) return null;
  const h = String(host || '').toLowerCase().replace(/:\d+$/, '');
  if (h === DOMINIO || !h.endsWith(`.${DOMINIO}`)) return null;
  const s = h.slice(0, -(DOMINIO.length + 1));
  return s && s !== 'www' && !s.includes('.') ? s : null;
}

// consultório do endereço acessado: null = endereço principal; { inexistente: true } = subdomínio sem consultório
const cache = new Map(); // slug → { ate, conta }
const MAX_CACHE_HOST = 2000;
export function esquecerSlug(slug) { if (slug) cache.delete(slug); }
export async function contaDoHost(req) {
  const slug = slugDoHost(req.headers.host);
  if (!slug) return null;
  const c = cache.get(slug);
  if (c && c.ate > Date.now()) return c.conta;
  const { rows } = await pool.query('SELECT id, nome, slug, ativo FROM contas WHERE slug = $1', [slug]);
  const conta = rows[0] || { inexistente: true, slug };
  // teto de tamanho: endereços inventados (aleatorio123.ervo.com.br…) não fazem a memória crescer sem fim;
  // o Map guarda a ordem de inserção, então sai o mais antigo
  cache.delete(slug);
  cache.set(slug, { ate: Date.now() + 60000, conta });
  if (cache.size > MAX_CACHE_HOST) cache.delete(cache.keys().next().value);
  return conta;
}

// Caddy pergunta antes de emitir o certificado HTTPS de um endereço (on-demand TLS): só os que existem
export async function dominioPermitido(dominio) {
  const d = String(dominio || '').toLowerCase();
  if (d === DOMINIO || d === `www.${DOMINIO}`) return true;
  if (d === `painel.${DOMINIO}`) return true; // endereço próprio do painel da plataforma
  const slug = slugDoHost(d);
  if (!slug) return false;
  const { rows } = await pool.query('SELECT 1 FROM contas WHERE slug = $1 AND ativo = 1', [slug]);
  return rows.length > 0;
}

// ---------- passagem da sessão para o endereço do consultório ----------
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
// o código só vale no mesmo navegador e IP que fizeram o login (sem isso, alguém poderia mandar o próprio
// código para outra pessoa e deixá-la logada na conta dele)
const ipOrigem = (req) => (process.env.TRUST_PROXY === '1' ? String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() || req.socket.remoteAddress : req.socket.remoteAddress) || '';
function origemDe(req) {
  return sha(`${ipOrigem(req)}|${req.headers['user-agent'] || ''}`);
}
// resumo para o log (IP + 8 caracteres do hash do navegador): compara a criação com a chegada sem guardar o código
const resumoOrigem = (req) => `ip ${ipOrigem(req)} navegador ${sha(String(req.headers['user-agent'] || '')).slice(0, 8)}`;
export async function criarTransferencia(usuarioId, req) {
  const token = crypto.randomBytes(32).toString('base64url');
  await pool.query(`INSERT INTO transferencias_sessao (id, usuario_id, expira_em, origem) VALUES ($1, $2, LOCALTIMESTAMP(0) + interval '60 seconds', $3)`,
    [sha(token), usuarioId, origemDe(req)]);
  console.log(`[passagem] criada para o usuário ${usuarioId}: ${resumoOrigem(req)}`);
  return token;
}
export async function usarTransferencia(token, req) {
  if (!/^[A-Za-z0-9_-]{30,80}$/.test(String(token || ''))) return null;
  // apaga na hora (uso único), mesmo que a origem não confira
  const { rows } = await pool.query('DELETE FROM transferencias_sessao WHERE id = $1 RETURNING usuario_id, origem, expira_em > LOCALTIMESTAMP(0) AS valido', [sha(token)]);
  const t = rows[0];
  // motivo da recusa no log do servidor (sem o código), para diagnosticar quem cai de volta no login
  const recusar = (motivo) => { console.warn(`[passagem] recusada: ${motivo} (host ${req.headers.host}, ${resumoOrigem(req)})`); return null; };
  if (!t) return recusar('código inexistente ou já usado');
  if (!t.valido) return recusar('código vencido');
  if (!t.origem || t.origem.length !== 64) return recusar('sem origem');
  return crypto.timingSafeEqual(Buffer.from(t.origem), Buffer.from(origemDe(req))) ? t.usuario_id : recusar('IP ou navegador diferente do login');
}
setInterval(() => { pool.query('DELETE FROM transferencias_sessao WHERE expira_em < LOCALTIMESTAMP(0)').catch(() => {}); }, 3600000).unref();
