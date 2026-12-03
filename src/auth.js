// Contas, login, sessões e equipe (subcontas).
// Papéis: dono (tudo, inclusive equipe e configurações), nutricionista (tudo menos administrar a conta)
// e secretaria (agenda, cadastro, financeiro e WhatsApp — sem dados clínicos).
import crypto from 'node:crypto';
import { pool, query, transacao, comConta } from './db.js';
import { faseBeta, modoGratuito } from './plataforma.js';
import { situacaoDa, DIAS_TESTE, buscarCupom, aplicarCupom, descreverCupom, lerRecursos, recursosDaConta } from './assinatura.js';
import { enviarEmail, enderecoPublico, descreverAparelho } from './email.js';
import { tentarLogin, tentarSenhaAtual, liberarEmail } from './limite-login.js';
import { situacaoVagas, conferirVaga } from './vagas.js';
import { contaDoHost, enderecoDaConta, enderecoPrincipal, subdominiosLigados, validarSlug, slugUnico, criarTransferencia } from './dominios.js';

export const PAPEIS = {
  dono: { rotulo: 'Nutricionista responsável', clinico: true, admin: true },
  nutricionista: { rotulo: 'Nutricionista', clinico: true, admin: false },
  secretaria: { rotulo: 'Secretária / recepção', clinico: false, admin: false },
};

// Financeiro por pessoa. receitas: pagamentos dos pacientes, a receber e recibos; despesas: avulsas e fixas;
// resumo: totais do mês, resultado e gráfico; exportar: planilha do mês.
// Responsável vê tudo; nutricionista da equipe não acessa; secretária: o que a responsável liberar (padrão: só receitas).
export const PARTES_FINANCEIRO = ['receitas', 'despesas', 'resumo', 'exportar'];
const PADRAO_SECRETARIA = { receitas: true, despesas: false, resumo: false, exportar: false };
export function acessoFinanceiroDe(u) {
  if (!u) return Object.fromEntries(PARTES_FINANCEIRO.map((k) => [k, false]));
  if (u.papel === 'dono') return Object.fromEntries(PARTES_FINANCEIRO.map((k) => [k, true]));
  if (u.papel !== 'secretaria') return Object.fromEntries(PARTES_FINANCEIRO.map((k) => [k, false]));
  let salvo = {};
  try { salvo = JSON.parse(u.acesso_financeiro || '{}') || {}; } catch { salvo = {}; }
  return Object.fromEntries(PARTES_FINANCEIRO.map((k) => [k, typeof salvo[k] === 'boolean' ? salvo[k] : PADRAO_SECRETARIA[k]]));
}
const COOKIE = 'nutri_sessao';
const DIAS_SESSAO = 30;
const seguro = process.env.COOKIE_SECURE === '1';

// ---------- senhas (scrypt, sem dependências) ----------
// N=2^16 segue a orientação atual (OWASP) para scrypt; o hash guarda os parâmetros, então senhas
// criadas com N antigo continuam validando. maxmem precisa ser > 128*N*r = 64 MiB; deixamos folga.
const N = 65536, R = 8, P = 1, TAM = 64;
const scryptBruto = (senha, sal, params = {}) => new Promise((ok, erro) => crypto.scrypt(senha, sal, TAM, { N, r: R, p: P, maxmem: 160 * 1024 * 1024, ...params }, (e, k) => (e ? erro(e) : ok(k))));
// no máximo 2 scrypt ao mesmo tempo: o pool de threads do Node (4) também lê os arquivos do site e resolve DNS —
// uma rajada de logins/senhas fica na fila em vez de travar tudo. Fila longa demais = recusa (sobrecarga)
const MAX_SCRYPT = 2, MAX_FILA_SCRYPT = 200;
let scryptEmUso = 0;
const filaScrypt = [];
async function scrypt(senha, sal, params) {
  if (scryptEmUso >= MAX_SCRYPT) {
    if (filaScrypt.length >= MAX_FILA_SCRYPT) throw Object.assign(new Error('Servidor ocupado. Tente de novo em instantes.'), { status: 503 });
    await new Promise((ok) => filaScrypt.push(ok));
  } else scryptEmUso++;
  try { return await scryptBruto(senha, sal, params); } finally {
    const proximo = filaScrypt.shift();
    if (proximo) proximo(); else scryptEmUso--;
  }
}
export async function hashSenha(senha) {
  const sal = crypto.randomBytes(16);
  return `scrypt$${N}$${R}$${P}$${sal.toString('base64')}$${(await scrypt(senha, sal)).toString('base64')}`;
}
export async function conferirSenha(senha, hash) {
  // usa os parâmetros gravados no próprio hash: senhas antigas (N menor) continuam validando
  const [alg, n, r, , sal, esperado] = String(hash).split('$');
  if (alg !== 'scrypt') return false;
  let obtido;
  try { obtido = await scrypt(senha, Buffer.from(sal, 'base64'), { N: Number(n) || N, r: Number(r) || R }); } catch { return false; }
  const alvo = Buffer.from(esperado, 'base64');
  return obtido.length === alvo.length && crypto.timingSafeEqual(obtido, alvo);
}
// hash falso: o login demora o mesmo tempo com e-mail inexistente (não revela quem tem conta)
export const HASH_FALSO = await hashSenha(crypto.randomBytes(12).toString('hex'));

export function validarSenha(s) {
  if (typeof s !== 'string' || s.length < 8) return 'A senha precisa ter pelo menos 8 caracteres.';
  if (s.length > 200) return 'Senha longa demais.';
  if (!/[a-zA-Z]/.test(s) || !/\d/.test(s)) return 'Use letras e números na senha.';
  return null;
}
export const senhaProvisoria = () => {
  const letras = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ';
  const b = crypto.randomBytes(10);
  return `${Array.from(b.subarray(0, 8), (x) => letras[x % letras.length]).join('')}${10 + (b[8] % 90)}`;
};
export const emailValido = (e) => typeof e === 'string' && e.length <= 200 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);
export const limparEmail = (e) => String(e || '').trim().toLowerCase();

// ---------- limite de tentativas (memória) ----------
const tentativas = new Map(); // chave → { n, ate }
export function bloqueado(chave, limite, janelaMin) {
  const agora = Date.now();
  const t = tentativas.get(chave);
  if (!t || t.ate < agora) return false;
  return t.n >= limite;
}
export function registrarFalha(chave, janelaMin) {
  const agora = Date.now();
  const t = tentativas.get(chave);
  if (!t || t.ate < agora) tentativas.set(chave, { n: 1, ate: agora + janelaMin * 60000 });
  else t.n += 1;
}
export const limparTentativas = (chave) => tentativas.delete(chave);
setInterval(() => { const agora = Date.now(); for (const [k, t] of tentativas) if (t.ate < agora) tentativas.delete(k); }, 600000).unref();

// ---------- sessões ----------
export const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
// Nº de proxies confiáveis à frente do app (TRUST_PROXY=1 = só o Caddy). Atrás deles, o IP real é o que
// o proxy confiável anexou: contamos da DIREITA para a esquerda. Pegar o valor mais à esquerda seria o
// cabeçalho cru do cliente — falsificável (burlaria o limite de tentativas e a allowlist do admin).
const PROXIES_CONFIAVEIS = process.env.TRUST_PROXY === '1' ? 1 : Math.max(0, Number(process.env.TRUST_PROXY) || 0);
export function ipDe(req) {
  if (PROXIES_CONFIAVEIS > 0) {
    const cadeia = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
    const ip = cadeia[cadeia.length - PROXIES_CONFIAVEIS];
    if (ip) return ip;
  }
  return req.socket.remoteAddress || '';
}
export function lerCookie(req, nome) {
  for (const parte of String(req.headers.cookie || '').split(';')) {
    const [k, ...v] = parte.trim().split('=');
    // cookie malformado ("%E0"…) não pode virar erro 500 em todas as rotas: vale como sem sessão
    if (k === nome) { try { return decodeURIComponent(v.join('=')); } catch { return null; } }
  }
  return null;
}
const cookieSessao = (valor, maxAge) => `${COOKIE}=${valor}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${seguro ? '; Secure' : ''}`;

export async function criarSessao(res, usuarioId, req) {
  const token = crypto.randomBytes(32).toString('base64url');
  await query(`INSERT INTO sessoes (id, usuario_id, expira_em, ip, agente) VALUES ($1, $2, LOCALTIMESTAMP(0) + make_interval(days => $3), $4, $5)`,
    [sha(token), usuarioId, DIAS_SESSAO, ipDe(req).slice(0, 60), String(req.headers['user-agent'] || '').slice(0, 300)]);
  await query('UPDATE usuarios SET ultimo_acesso = LOCALTIMESTAMP(0) WHERE id = $1', [usuarioId]);
  res.setHeader('Set-Cookie', cookieSessao(token, DIAS_SESSAO * 86400));
}

// Usuário da requisição (ou null). Renova a sessão quando falta menos da metade do prazo.
export async function usuarioDaRequisicao(req) {
  const token = lerCookie(req, COOKIE);
  if (!token || token.length > 100) return null;
  const { rows } = await pool.query(`
    SELECT u.id, u.conta_id, u.nome, u.email, u.papel, u.trocar_senha, u.acesso_financeiro, u.tour_visto, c.nome AS conta_nome, c.slug AS conta_slug, s.id AS sessao,
      s.expira_em < LOCALTIMESTAMP(0) + make_interval(days => $2) AS renovar,
      c.ativo, c.cortesia, c.teste_ate, c.pago_ate, c.cancelada_em, c.pac_por_nutri, pl.nome AS plano_nome, pl.max_usuarios, pl.recursos
    FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id JOIN contas c ON c.id = u.conta_id
      LEFT JOIN planos_assinatura pl ON pl.id = c.plano_id
    WHERE s.id = $1 AND s.expira_em > LOCALTIMESTAMP(0) AND u.ativo = 1 AND c.ativo = 1
      -- teto absoluto: a sessão se renova com o uso, mas 90 dias depois do login pede para entrar de novo
      AND s.criado_em > LOCALTIMESTAMP(0) - interval '90 days'`, [sha(token), DIAS_SESSAO / 2]);
  const u = rows[0];
  if (!u) return null;
  if (u.renovar) {
    await pool.query('UPDATE sessoes SET expira_em = LOCALTIMESTAMP(0) + make_interval(days => $2) WHERE id = $1', [u.sessao, DIAS_SESSAO]);
    await pool.query('UPDATE usuarios SET ultimo_acesso = LOCALTIMESTAMP(0) WHERE id = $1', [u.id]);
  }
  return { ...u, permissoes: PAPEIS[u.papel], assinatura: situacaoDa(u), financeiro: acessoFinanceiroDe(u) };
}

// dados da assinatura para a resposta de login/cadastro
async function contaComAssinatura(contaId) {
  const { rows } = await pool.query(`SELECT c.ativo, c.cortesia, c.teste_ate, c.pago_ate, c.cancelada_em, pl.nome AS plano_nome, pl.recursos
    FROM contas c LEFT JOIN planos_assinatura pl ON pl.id = c.plano_id WHERE c.id = $1`, [contaId]);
  return situacaoDa(rows[0]);
}
const SUPORTE = { whatsapp: process.env.SUPORTE_WHATSAPP || null, email: process.env.SUPORTE_EMAIL || null };

const publicoUsuario = (u) => ({
  usuario: { id: u.id, nome: u.nome, email: u.email, papel: u.papel, papel_rotulo: PAPEIS[u.papel].rotulo, trocar_senha: !!u.trocar_senha, tour_visto: !!u.tour_visto },
  conta: { id: u.conta_id, nome: u.conta_nome, modo_clinica: !!u.pac_por_nutri, endereco: u.conta_slug ? enderecoDaConta(u.conta_slug) : null, recursos: recursosDaConta(u) },
  // ve_proprios: nutricionista comum no modo clínica (só os próprios pacientes). Dono e secretária veem todos.
  permissoes: { clinico: PAPEIS[u.papel].clinico, admin: PAPEIS[u.papel].admin, ve_proprios: !!u.pac_por_nutri && u.papel === 'nutricionista', financeiro: acessoFinanceiroDe(u) },
  assinatura: u.assinatura || null,
  suporte: SUPORTE,
});

// ---------- e-mails de recuperação e aviso ----------
const MINUTOS_LINK = 60;

// ---------- Confirmação do e-mail no cadastro (código de 6 dígitos) ----------
const MINUTOS_CODIGO = 15;
const SEGUNDOS_REENVIO = 60;
const TENTATIVAS_CODIGO = 5;

// confere o código mais novo do e-mail sem gastá-lo; cada erro conta (com 5 erros o código deixa de valer)
async function conferirCodigoEmail(email, codigo) {
  // a tentativa é gasta ANTES de comparar, num UPDATE só: pedidos em paralelo não testam mais de 5 códigos
  const c = (await pool.query(`UPDATE verificacoes_email SET tentativas = tentativas + 1
    WHERE id = (SELECT id FROM verificacoes_email
      WHERE email = $1 AND usado_em IS NULL AND expira_em > LOCALTIMESTAMP(0) AND tentativas < $2
      ORDER BY criado_em DESC, id DESC LIMIT 1) AND tentativas < $2
    RETURNING id, codigo_hash, tentativas`, [email, TENTATIVAS_CODIGO])).rows[0];
  // sem código pendente responde igual a um código errado: não revela se alguém pediu código para este e-mail
  if (!c) return { erro: 'Código incorreto ou vencido. Confira ou peça um código novo.' };
  const certo = /^\d{6}$/.test(codigo) && crypto.timingSafeEqual(Buffer.from(sha(codigo)), Buffer.from(c.codigo_hash));
  if (certo) {
    // acerto não gasta tentativa (o cadastro confere o mesmo código de novo ao criar a conta)
    await pool.query('UPDATE verificacoes_email SET tentativas = tentativas - 1 WHERE id = $1', [c.id]);
    return { id: c.id };
  }
  const restam = TENTATIVAS_CODIGO - c.tentativas;
  return restam > 0
    ? { erro: 'Código incorreto ou vencido. Confira ou peça um código novo.' }
    : { erro: 'Código incorreto muitas vezes. Peça um código novo.', vencido: true };
}
const mascararEmail = (e) => e.replace(/^(.{1,2})[^@]*(@.*)$/, (_, a, b) => `${a}${'•'.repeat(4)}${b}`);
const quandoAgora = () => new Date().toLocaleString('pt-BR', { timeZone: process.env.APP_TIMEZONE || 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });

// "Detalhes da atividade" no fim dos e-mails de segurança (quem, quando, de onde e de qual aparelho)
const detalhesAtividade = ({ nome, email, conta, ip, agente }) => [
  ['Nome', nome], ['E-mail da conta', email], ['Consultório', conta], ['Horário', quandoAgora()],
  ['Endereço IP', ip], ['Aparelho', descreverAparelho(agente)],
];

// peloSuporte: pedido feito pelo painel admin (o suporte nunca vê a senha). O link vale 24 h e a responsável
// pela conta recebe um aviso quando o acesso é de outra pessoa da equipe.
export async function pedirRedefinicao(email, ip, agente, { peloSuporte = false } = {}) {
  const { rows } = await pool.query(`SELECT u.id, u.nome, u.email, u.papel, u.conta_id, c.slug, c.nome AS conta_nome FROM usuarios u JOIN contas c ON c.id = u.conta_id
    WHERE lower(u.email) = $1 AND u.ativo = 1 AND c.ativo = 1`, [limparEmail(email)]);
  const u = rows[0];
  if (!u) return;
  const minutos = peloSuporte ? 24 * 60 : MINUTOS_LINK;
  const codigo = crypto.randomBytes(32).toString('base64url');
  await pool.query('DELETE FROM redefinicoes_senha WHERE usuario_id = $1 AND usado_em IS NULL', [u.id]); // só o link mais novo vale
  await pool.query(`INSERT INTO redefinicoes_senha (id, usuario_id, expira_em, ip) VALUES ($1, $2, LOCALTIMESTAMP(0) + make_interval(mins => $3), $4)`,
    [sha(codigo), u.id, minutos, ip.slice(0, 60)]);
  // o código vai depois do "#": não aparece nos registros do servidor nem é repassado a outros sites
  await enviarEmail({
    para: u.email,
    assunto: 'Criar uma senha nova no Ervo',
    titulo: 'Criar uma senha nova',
    paragrafos: [`Olá, ${u.nome.split(/\s+/)[0]}!`,
      peloSuporte ? 'O suporte do Ervo enviou este link, a seu pedido, para você criar uma senha nova.' : 'Recebemos um pedido para criar uma senha nova para o seu acesso ao Ervo.',
      `O link abaixo vale por ${peloSuporte ? '24 horas' : `${MINUTOS_LINK} minutos`} e só pode ser usado uma vez.`],
    // link no endereço do próprio consultório (ana.ervo.com.br), quando houver
    botao: { texto: 'Criar senha nova', url: `${u.slug ? enderecoDaConta(u.slug) : enderecoPublico()}/entrar.html#redefinir=${codigo}` },
    rodape: 'Se não foi você que pediu, ignore este e-mail: a sua senha atual continua valendo.',
    detalhes: peloSuporte ? null : detalhesAtividade({ nome: u.nome, email: u.email, conta: u.conta_nome, ip, agente }),
  });
  if (peloSuporte && u.papel !== 'dono') {
    const dono = (await pool.query(`SELECT nome, email FROM usuarios WHERE conta_id = $1 AND papel = 'dono' AND ativo = 1`, [u.conta_id])).rows[0];
    if (dono) {
      enviarEmail({
        para: dono.email,
        assunto: 'Aviso: link de senha nova enviado a alguém da sua equipe',
        titulo: 'Link de senha nova enviado',
        paragrafos: [`Olá, ${dono.nome.split(/\s+/)[0]}!`,
          `O suporte do Ervo enviou um link para ${u.nome} (${u.email}) criar uma senha nova no consultório ${u.conta_nome}.`,
          'A senha atual dessa pessoa continua valendo até o link ser usado.'],
        rodape: 'Se você não reconhece este pedido, fale com o suporte do Ervo e suspenda o acesso em Equipe.',
      }).catch((e) => console.error('Aviso à responsável:', e.message));
    }
  }
}

function avisarSenhaTrocada(email, nome, ip, agente) {
  enviarEmail({
    para: email,
    assunto: 'Sua senha do Ervo foi alterada',
    titulo: 'Sua senha foi alterada',
    paragrafos: [`Olá, ${String(nome).split(/\s+/)[0]}!`, 'A senha do seu acesso ao Ervo acabou de ser alterada.',
      'Por segurança, todos os aparelhos conectados com a sua conta foram desconectados.'],
    rodape: 'Se não foi você, use "Esqueci minha senha" na página de entrada agora mesmo e avise a nutricionista responsável pela conta.',
    detalhes: detalhesAtividade({ nome, email, ip, agente }),
  }).catch((e) => console.error('Aviso de senha alterada:', e.message));
}

// ---------- rotas /api/auth/* (sem login) ----------
export async function apiAuth(req, res, partes, { enviar, lerJson, aoCriarConta }) {
  const acao = partes[2];
  const ip = ipDe(req);

  // no endereço de um consultório não há cadastro de consultório novo (só no endereço principal)
  const contaHost = await contaDoHost(req);
  if (acao === 'config' && req.method === 'GET') return enviar(res, 200, { cadastro_aberto: process.env.CADASTRO_ABERTO !== '0' && !contaHost, dias_teste: DIAS_TESTE, beta: faseBeta(), gratuito: modoGratuito(), suporte: SUPORTE });

  // planos à venda, para a página de apresentação e o checkout (só os ativos; nada interno)
  if (acao === 'planos' && req.method === 'GET') {
    const { rows } = await pool.query("SELECT id, nome, preco, dias, max_usuarios, descricao, recursos FROM planos_assinatura WHERE ativo = 1 AND so_contas = '[]' ORDER BY ordem, id"); // restritos (so_contas) ficam de fora
    for (const p of rows) p.recursos = lerRecursos(p.recursos);
    return enviar(res, 200, rows);
  }

  // confere um cupom na tela de cadastro (sem revelar mais do que o benefício)
  if (acao === 'cupom' && req.method === 'GET' && partes[3]) {
    if (bloqueado(`cupom:${ip}`, 20, 15)) return enviar(res, 429, { erro: 'Muitas tentativas. Aguarde alguns minutos.' });
    let codigo;
    try { codigo = decodeURIComponent(partes[3]); } catch { return enviar(res, 400, { erro: 'Cupom inválido.' }); }
    const { cupom, erro } = await buscarCupom(codigo, null, { contexto: 'cadastro' });
    if (erro) { registrarFalha(`cupom:${ip}`, 15); return enviar(res, 404, { erro }); }
    // tipo e valor permitem ao checkout mostrar o total com desconto
    return enviar(res, 200, { codigo: cupom.codigo, beneficio: descreverCupom(cupom), tipo: cupom.tipo, valor: cupom.valor });
  }

  if (acao === 'entrar' && req.method === 'POST') {
    const b = await lerJson(req);
    const email = limparEmail(b.email);
    // bloqueio progressivo (src/limite-login.js): a tentativa conta antes do scrypt
    const tentativa = tentarLogin('equipe', ip, email);
    if (tentativa.bloqueio) return enviar(res, 429, { ...tentativa.bloqueio, suporte: SUPORTE });
    // cortesia e recursos do plano: a resposta do login traz conta.recursos igual ao /api/auth/eu
    const { rows } = await pool.query(`SELECT u.*, c.nome AS conta_nome, c.ativo AS conta_ativa, c.pac_por_nutri, c.slug AS conta_slug,
      c.cortesia, pl.recursos FROM usuarios u JOIN contas c ON c.id = u.conta_id LEFT JOIN planos_assinatura pl ON pl.id = c.plano_id
      WHERE lower(u.email) = $1`, [email]);
    // no endereço de um consultório só entra a equipe dele (os outros recebem a mesma mensagem de erro)
    const u = rows[0] && (!contaHost || contaHost.id === rows[0].conta_id) ? rows[0] : null;
    const ok = await conferirSenha(String(b.senha || ''), u?.senha_hash || HASH_FALSO);
    const desativado = u && ok && (!u.ativo || !u.conta_ativa);
    if (desativado) { tentativa.ok(); return enviar(res, 401, { erro: 'Este acesso está desativado. Fale com a nutricionista responsável.', tentativas_restantes: null }); }
    if (!u || !ok) {
      // a tela mostra quantas tentativas restam, pergunta se esqueceu a senha e, no fim, o contato do suporte
      const r = tentativa.falhou();
      if (r.bloqueio) return enviar(res, 429, { ...r.bloqueio, suporte: SUPORTE });
      return enviar(res, 401, { erro: 'E-mail ou senha incorretos.', ...r });
    }
    tentativa.ok();
    const resposta = publicoUsuario({ ...u, assinatura: await contaComAssinatura(u.conta_id) });
    // entrou pelo endereço principal: segue para o endereço do consultório já logado (código de uso único, 1 min)
    if (!contaHost && subdominiosLigados() && u.conta_slug) {
      resposta.redirecionar = `${enderecoDaConta(u.conta_slug)}/api/auth/continuar?t=${await criarTransferencia(u.id, req)}`;
      return enviar(res, 200, resposta);
    }
    await criarSessao(res, u.id, req);
    return enviar(res, 200, resposta);
  }

  // confirmação do e-mail no cadastro: pede o código (vai por e-mail) e confere sem gastar (a tela mostra certo/errado)
  if (acao === 'codigo-cadastro' && req.method === 'POST') {
    if (process.env.CADASTRO_ABERTO === '0') return enviar(res, 403, { erro: 'Novos cadastros estão fechados.' });
    if (contaHost) return enviar(res, 403, { erro: 'O cadastro de consultório novo é feito no endereço principal do Ervo.' });
    if (bloqueado(`codigo-ip:${ip}`, 10, 60)) return enviar(res, 429, { erro: 'Muitos pedidos de código a partir deste endereço. Tente mais tarde.' });
    const email = limparEmail((await lerJson(req)).email);
    if (!emailValido(email)) return enviar(res, 400, { erro: 'E-mail inválido.' });
    // a resposta é sempre a mesma, tenha ou não conta com este e-mail (não dá para descobrir quem é cliente):
    // limites contados antes de qualquer consulta; quem já tem conta recebe um e-mail "você já tem acesso" no lugar do código
    const ultimo = (await pool.query(`SELECT EXTRACT(EPOCH FROM (LOCALTIMESTAMP(0) - criado_em))::int AS seg FROM verificacoes_email
      WHERE email = $1 ORDER BY criado_em DESC, id DESC LIMIT 1`, [email])).rows[0];
    if (ultimo && ultimo.seg < SEGUNDOS_REENVIO) {
      return enviar(res, 429, { erro: `Aguarde ${SEGUNDOS_REENVIO - ultimo.seg} segundos para pedir outro código.`, aguardar: SEGUNDOS_REENVIO - ultimo.seg });
    }
    if (bloqueado(`codigo:${email}`, 5, 60)) return enviar(res, 429, { erro: 'Você já pediu vários códigos para este e-mail. Aguarde um pouco e tente de novo.' });
    registrarFalha(`codigo-ip:${ip}`, 60);
    registrarFalha(`codigo:${email}`, 60);
    const existente = (await pool.query(`SELECT u.nome, c.slug FROM usuarios u JOIN contas c ON c.id = u.conta_id WHERE lower(u.email) = $1 LIMIT 1`, [email])).rows[0];
    const codigo = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    await pool.query(`DELETE FROM verificacoes_email WHERE criado_em < LOCALTIMESTAMP(0) - interval '2 days'`);
    await pool.query('UPDATE verificacoes_email SET usado_em = LOCALTIMESTAMP(0) WHERE email = $1 AND usado_em IS NULL', [email]); // só o mais novo vale
    // grava uma linha também para quem já tem conta (o código não é enviado): espera de reenvio e limites iguais nos dois casos
    await pool.query(`INSERT INTO verificacoes_email (email, codigo_hash, expira_em, ip) VALUES ($1, $2, LOCALTIMESTAMP(0) + make_interval(mins => $3), $4)`,
      [email, existente ? sha(crypto.randomBytes(16).toString('hex')) : sha(codigo), MINUTOS_CODIGO, ip.slice(0, 60)]);
    try {
      if (existente) {
        const entrar = `${existente.slug ? enderecoDaConta(existente.slug) : enderecoPublico()}/entrar.html`;
        await enviarEmail({
          para: email,
          assunto: 'Você já tem acesso ao Ervo',
          titulo: 'Você já tem uma conta',
          paragrafos: [`Olá, ${String(existente.nome || '').trim().split(/\s+/)[0] || 'tudo bem'}!`,
            'Alguém (talvez você) tentou criar uma conta no Ervo com este e-mail, mas ele já tem acesso. Não é preciso criar outra: é só entrar.',
            'Esqueceu a senha? Na tela de entrar, use "Esqueci minha senha".'],
          botao: { texto: 'Entrar no Ervo', url: entrar },
          rodape: 'Se não foi você, ignore este e-mail: nada foi alterado na sua conta.',
        });
      } else await enviarEmail({
        para: email,
        assunto: `${codigo} é o seu código do Ervo`,
        titulo: 'Confirme o seu e-mail',
        paragrafos: ['Para confirmar o seu e-mail e criar a conta do seu consultório no Ervo, use o código abaixo ou clique no botão "Validar".', `Ele vale por ${MINUTOS_CODIGO} minutos.`],
        codigo,
        rodape: 'Se não foi você que pediu, ignore este e-mail: nenhuma conta é criada sem o código.',
      });
    } catch (e) {
      console.error('E-mail do código de cadastro:', e.message);
      return enviar(res, 502, { erro: 'Não foi possível enviar o e-mail agora. Confira o endereço e tente de novo em instantes.' });
    }
    return enviar(res, 200, { ok: true, minutos: MINUTOS_CODIGO, reenviar_em: SEGUNDOS_REENVIO });
  }
  if (acao === 'conferir-codigo' && req.method === 'POST') {
    if (bloqueado(`conferir:${ip}`, 30, 15)) return enviar(res, 429, { erro: 'Muitas tentativas. Aguarde alguns minutos.' });
    const b = await lerJson(req);
    const email = limparEmail(b.email);
    if (!emailValido(email)) return enviar(res, 400, { erro: 'E-mail inválido.' });
    const r = await conferirCodigoEmail(email, String(b.codigo || ''));
    if (r.erro) { registrarFalha(`conferir:${ip}`, 15); return enviar(res, 400, { erro: r.erro, vencido: !!r.vencido }); }
    return enviar(res, 200, { ok: true });
  }

  if (acao === 'criar-conta' && req.method === 'POST') {
    if (process.env.CADASTRO_ABERTO === '0') return enviar(res, 403, { erro: 'Novos cadastros estão fechados.' });
    if (contaHost) return enviar(res, 403, { erro: 'O cadastro de consultório novo é feito no endereço principal do Ervo.' });
    if (bloqueado(`cadastro:${ip}`, 5, 60)) return enviar(res, 429, { erro: 'Muitos cadastros a partir deste endereço. Tente mais tarde.' });
    const b = await lerJson(req);
    const consultorio = String(b.consultorio || '').trim().slice(0, 120);
    const nome = String(b.nome || '').trim().slice(0, 120);
    const email = limparEmail(b.email);
    if (!consultorio || !nome) return enviar(res, 400, { erro: 'Preencha o nome do consultório e o seu nome.' });
    if (!emailValido(email)) return enviar(res, 400, { erro: 'E-mail inválido.' });
    const erroSenha = validarSenha(b.senha);
    if (erroSenha) return enviar(res, 400, { erro: erroSenha });
    if (!b.aceite) return enviar(res, 400, { erro: 'É preciso aceitar os termos de uso e a política de privacidade.' });
    // e-mail confirmado com o código (CADASTRO_CONFIRMAR_EMAIL=0 desliga, só para testes locais)
    let verificacao = null;
    if (process.env.CADASTRO_CONFIRMAR_EMAIL !== '0') {
      if (!/^\d{6}$/.test(String(b.codigo || ''))) return enviar(res, 400, { erro: 'Confirme o seu e-mail com o código que enviamos.', precisa_codigo: true });
      const r = await conferirCodigoEmail(email, String(b.codigo));
      if (r.erro) return enviar(res, 400, { erro: r.erro, precisa_codigo: true, vencido: !!r.vencido });
      verificacao = r.id;
    }
    let cupom = null;
    if (String(b.cupom || '').trim()) {
      const r = await buscarCupom(b.cupom, null, { contexto: 'cadastro' });
      if (r.erro) return enviar(res, 400, { erro: r.erro });
      cupom = r.cupom;
    }
    // endereço do consultório (ana-souza.ervo.com.br): o escolhido no cadastro ou um gerado do nome
    let slug = null;
    if (subdominiosLigados()) {
      const pedido = String(b.endereco || '').trim().toLowerCase();
      if (pedido) {
        const erroSlug = validarSlug(pedido);
        if (erroSlug) return enviar(res, 400, { erro: erroSlug });
        slug = pedido;
      } else slug = await slugUnico(consultorio);
    }
    const hash = await hashSenha(b.senha);
    let u;
    try {
      u = await transacao(async () => {
        // gasta o código junto com a criação da conta (um código vale para um cadastro só)
        if (verificacao && !(await query('UPDATE verificacoes_email SET usado_em = LOCALTIMESTAMP(0) WHERE id = $1 AND usado_em IS NULL', [verificacao])).rowCount) {
          throw Object.assign(new Error('código já usado'), { codigoUsado: true });
        }
        // conta nova: período de teste grátis no plano escolhido no checkout (se ativo) ou no primeiro plano ativo
        const planoEscolhido = Number.isInteger(Number(b.plano_id)) && Number(b.plano_id) > 0 ? Number(b.plano_id) : null;
        const conta = (await query(`INSERT INTO contas (nome, teste_ate, plano_id, slug)
          VALUES ($1, CURRENT_DATE + $2::int, COALESCE(
            (SELECT id FROM planos_assinatura WHERE id = $3 AND ativo = 1 AND so_contas = '[]'),
            (SELECT id FROM planos_assinatura WHERE ativo = 1 AND so_contas = '[]' ORDER BY ordem, id LIMIT 1)), $4)
          RETURNING id, nome, slug`, [consultorio, DIAS_TESTE, planoEscolhido, slug])).rows[0];
        if (cupom) await aplicarCupom(cupom, conta.id);
        // indicação de afiliado: link (cookie ervo_ref) ou cupom do afiliado (src/afiliados.js; import na hora: evita ciclo)
        const afiliado = await (await import('./afiliados.js')).afiliadoDoCadastro(req, cupom, email);
        if (afiliado) await query('UPDATE contas SET afiliado_id = $1, afiliado_origem = $2, afiliado_em = LOCALTIMESTAMP(0) WHERE id = $3', [afiliado.id, afiliado.origem, conta.id]);
        const usuario = (await query(`INSERT INTO usuarios (conta_id, nome, email, senha_hash, papel) VALUES ($1, $2, $3, $4, 'dono') RETURNING *`,
          [conta.id, nome, email, hash])).rows[0];
        return { ...usuario, conta_nome: conta.nome, conta_slug: conta.slug };
      });
    } catch (e) {
      if (e.codigoUsado) return enviar(res, 400, { erro: 'Este código já foi usado. Peça um novo.', precisa_codigo: true, vencido: true });
      if (e.code === '23505' && String(e.constraint).includes('slug')) return enviar(res, 409, { erro: 'Este endereço de consultório já está em uso. Escolha outro.' });
      if (e.code === '23505') return enviar(res, 409, { erro: 'Já existe uma conta com este e-mail. Use "Entrar".' });
      throw e;
    }
    registrarFalha(`cadastro:${ip}`, 60); // conta como tentativa para o limite por endereço
    await comConta(u.conta_id, () => aoCriarConta({ consultorio, nutricionista: nome, email }));
    const resposta = publicoUsuario({ ...u, assinatura: await contaComAssinatura(u.conta_id) });
    if (u.conta_slug && subdominiosLigados()) {
      resposta.redirecionar = `${enderecoDaConta(u.conta_slug)}/api/auth/continuar?t=${await criarTransferencia(u.id, req)}`;
      return enviar(res, 201, resposta);
    }
    await criarSessao(res, u.id, req);
    return enviar(res, 201, resposta);
  }

  // ---------- recuperação de senha por e-mail ----------
  // Pedido do link: a resposta é sempre a mesma (não revela se o e-mail tem conta) e o e-mail sai em segundo plano
  // (o tempo de resposta também não revela).
  if (acao === 'esqueci' && req.method === 'POST') {
    const b = await lerJson(req);
    const email = limparEmail(b.email);
    if (!emailValido(email)) return enviar(res, 400, { erro: 'Informe um e-mail válido.' });
    if (bloqueado(`esqueci-ip:${ip}`, 10, 60)) return enviar(res, 429, { erro: 'Muitos pedidos. Aguarde um pouco e tente de novo.' });
    registrarFalha(`esqueci-ip:${ip}`, 60);
    const resposta = { ok: true, mensagem: 'Se este e-mail tiver acesso ao Ervo, enviamos um link para criar uma senha nova. Confira também a caixa de spam.' };
    if (bloqueado(`esqueci:${email}`, 3, 60)) return enviar(res, 200, resposta); // no máximo 3 e-mails por hora para o mesmo endereço
    registrarFalha(`esqueci:${email}`, 60);
    pedirRedefinicao(email, ip, req.headers['user-agent']).catch((e) => console.error('Recuperação de senha:', e.message));
    return enviar(res, 200, resposta);
  }

  // Conferir o link (antes de mostrar o formulário) e definir a senha nova
  if (acao === 'redefinir' && req.method === 'POST') {
    if (bloqueado(`redefinir:${ip}`, 20, 15)) return enviar(res, 429, { erro: 'Muitas tentativas. Aguarde alguns minutos.' });
    const b = await lerJson(req);
    const codigo = String(b.codigo || '');
    const invalido = () => { registrarFalha(`redefinir:${ip}`, 15); return enviar(res, 400, { erro: 'Este link é inválido, já foi usado ou venceu. Peça um novo em "Esqueci minha senha".' }); };
    if (!/^[A-Za-z0-9_-]{30,80}$/.test(codigo)) return invalido();
    const buscar = (extra = '') => query(`SELECT r.id, r.usuario_id, u.email, u.nome FROM redefinicoes_senha r JOIN usuarios u ON u.id = r.usuario_id
      JOIN contas c ON c.id = u.conta_id
      WHERE r.id = $1 AND r.usado_em IS NULL AND r.expira_em > LOCALTIMESTAMP(0) AND u.ativo = 1 AND c.ativo = 1 ${extra}`, [sha(codigo)]);
    if (b.senha === undefined) {
      const r = (await buscar()).rows[0];
      if (!r) return invalido();
      return enviar(res, 200, { ok: true, email: mascararEmail(r.email) });
    }
    // confere o código ANTES do scrypt (caro de propósito): link inválido não custa nada ao servidor
    if (!(await buscar()).rows[0]) return invalido();
    const erroSenha = validarSenha(b.senha);
    if (erroSenha) return enviar(res, 400, { erro: erroSenha });
    const hash = await hashSenha(b.senha);
    const alvo = await transacao(async () => {
      const r = (await buscar('FOR UPDATE OF r')).rows[0];
      if (!r) return null;
      await query('UPDATE usuarios SET senha_hash = $1, trocar_senha = 0 WHERE id = $2', [hash, r.usuario_id]);
      await query('UPDATE redefinicoes_senha SET usado_em = LOCALTIMESTAMP(0) WHERE id = $1', [r.id]);
      await query('DELETE FROM redefinicoes_senha WHERE usuario_id = $1 AND usado_em IS NULL', [r.usuario_id]); // outros links deixam de valer
      await query('DELETE FROM sessoes WHERE usuario_id = $1', [r.usuario_id]); // sai de todos os aparelhos
      return r;
    });
    if (!alvo) return invalido();
    liberarEmail(alvo.email); // provou ser dono do e-mail: sai de qualquer bloqueio de login
    avisarSenhaTrocada(alvo.email, alvo.nome, ip, req.headers['user-agent']);
    return enviar(res, 200, { ok: true, email: alvo.email });
  }

  if (acao === 'sair' && req.method === 'POST') {
    const token = lerCookie(req, COOKIE);
    if (token) await pool.query('DELETE FROM sessoes WHERE id = $1', [sha(token)]);
    res.setHeader('Set-Cookie', cookieSessao('', 0));
    // a equipe do consultório sai para a página principal do Ervo (o paciente tem a própria saída, no portal)
    return enviar(res, 200, { ok: true, ir_para: `${enderecoPrincipal()}/` });
  }

  return null; // não é rota pública: segue para as rotas com login
}

// ---------- rotas com login: /api/auth/eu, /api/auth/senha, /api/equipe ----------
export async function apiConta(req, res, partes, usuario, { enviar, lerJson }) {
  if (partes[1] === 'auth' && partes[2] === 'eu' && req.method === 'GET') return enviar(res, 200, publicoUsuario(usuario));

  // tour de apresentação visto: guardado por pessoa, para não voltar em outro navegador ou aparelho
  if (partes[1] === 'auth' && partes[2] === 'tour-visto' && partes.length === 3 && req.method === 'POST') {
    await pool.query('UPDATE usuarios SET tour_visto = 1 WHERE id = $1', [usuario.id]);
    return enviar(res, 200, { ok: true });
  }

  if (partes[1] === 'auth' && partes[2] === 'senha' && req.method === 'POST') {
    const b = await lerJson(req);
    // limite por usuário: quem roubou o cookie não pode testar a senha atual sem fim
    const tentativa = tentarSenhaAtual(usuario.id, ipDe(req));
    if (tentativa.bloqueio) return enviar(res, 429, tentativa.bloqueio);
    const { rows } = await pool.query('SELECT senha_hash FROM usuarios WHERE id = $1', [usuario.id]);
    if (!(await conferirSenha(String(b.atual || ''), rows[0].senha_hash))) {
      const r = tentativa.falhou();
      return r.bloqueio ? enviar(res, 429, r.bloqueio) : enviar(res, 400, { erro: 'A senha atual não confere.' });
    }
    tentativa.ok();
    const erro = validarSenha(b.nova);
    if (erro) return enviar(res, 400, { erro });
    await pool.query('UPDATE usuarios SET senha_hash = $1, trocar_senha = 0 WHERE id = $2', [await hashSenha(b.nova), usuario.id]);
    // derruba as outras sessões deste usuário (fica só a atual)
    await pool.query('DELETE FROM sessoes WHERE usuario_id = $1 AND id <> $2', [usuario.id, usuario.sessao]);
    await pool.query('DELETE FROM redefinicoes_senha WHERE usuario_id = $1 AND usado_em IS NULL', [usuario.id]);
    if (!usuario.trocar_senha) avisarSenhaTrocada(usuario.email, usuario.nome, ipDe(req), req.headers['user-agent']); // a 1ª troca (senha provisória) não precisa de aviso
    return enviar(res, 200, { ok: true });
  }

  if (partes[1] === 'auth' && partes[2] === 'perfil' && req.method === 'PUT') {
    const b = await lerJson(req);
    const nome = String(b.nome || '').trim().slice(0, 120);
    if (!nome) return enviar(res, 400, { erro: 'Informe o seu nome.' });
    await pool.query('UPDATE usuarios SET nome = $1 WHERE id = $2', [nome, usuario.id]);
    if (usuario.permissoes.admin && typeof b.consultorio === 'string' && b.consultorio.trim()) {
      await pool.query('UPDATE contas SET nome = $1 WHERE id = $2', [b.consultorio.trim().slice(0, 120), usuario.conta_id]);
    }
    return enviar(res, 200, { ok: true });
  }

  if (partes[1] !== 'equipe') return enviar(res, 404, { erro: 'Não encontrado.' });
  if (!usuario.permissoes.admin) return enviar(res, 403, { erro: 'Só a nutricionista responsável pela conta gerencia a equipe.' });
  const id = partes[2] ? Number(partes[2]) : null;
  const daConta = async (uid) => (await pool.query('SELECT * FROM usuarios WHERE id = $1 AND conta_id = $2', [uid, usuario.conta_id])).rows[0];

  if (!id && req.method === 'GET') {
    const { rows } = await pool.query(`SELECT id, nome, email, papel, ativo, trocar_senha, criado_em, ultimo_acesso, acesso_financeiro FROM usuarios
      WHERE conta_id = $1 ORDER BY papel = 'dono' DESC, lower(nome)`, [usuario.conta_id]);
    // financeiro: o acesso efetivo de cada pessoa (a responsável escolhe o da secretária)
    const usuarios = rows.map(({ acesso_financeiro, ...r }) => ({ ...r, financeiro: acessoFinanceiroDe({ ...r, acesso_financeiro }) }));
    return enviar(res, 200, { usuarios, papeis: Object.fromEntries(Object.entries(PAPEIS).map(([k, v]) => [k, v.rotulo])), vagas: await situacaoVagas(usuario.conta_id) });
  }
  if (!id && req.method === 'POST') {
    const b = await lerJson(req);
    const nome = String(b.nome || '').trim().slice(0, 120);
    const email = limparEmail(b.email);
    if (!nome) return enviar(res, 400, { erro: 'Informe o nome.' });
    if (!emailValido(email)) return enviar(res, 400, { erro: 'E-mail inválido.' });
    if (!['nutricionista', 'secretaria'].includes(b.papel)) return enviar(res, 400, { erro: 'Escolha a função.' });
    // o e-mail é único no Ervo inteiro: limita as tentativas por conta para não virar um jeito de descobrir quem é cliente
    if (bloqueado(`equipe:${usuario.conta_id}`, 20, 60)) return enviar(res, 429, { erro: 'Muitas tentativas de adicionar acessos. Aguarde um pouco.' });
    registrarFalha(`equipe:${usuario.conta_id}`, 60);
    const senha = senhaProvisoria();
    const hash = await hashSenha(senha); // fora da transação: o scrypt é lento e não deve segurar a trava
    try {
      // limite do plano (src/vagas.js): conta travada até o INSERT
      const r = await transacao(async () => {
        const falta = await conferirVaga(usuario.conta_id, b.papel);
        if (falta) return { falta };
        return { linha: (await query(`INSERT INTO usuarios (conta_id, nome, email, senha_hash, papel, trocar_senha) VALUES ($1, $2, $3, $4, $5, 1)
          RETURNING id, nome, email, papel, ativo`, [usuario.conta_id, nome, email, hash, b.papel])).rows[0] };
      });
      if (r.falta) return enviar(res, 403, r.falta);
      return enviar(res, 201, { ...r.linha, senha_provisoria: senha });
    } catch (e) {
      if (e.code === '23505') return enviar(res, 409, { erro: 'Não é possível usar este e-mail para um novo acesso. Use outro e-mail.' });
      throw e;
    }
  }
  const alvo = id && await daConta(id);
  if (!alvo) return enviar(res, 404, { erro: 'Usuário não encontrado.' });
  if (alvo.papel === 'dono' && alvo.id !== usuario.id) return enviar(res, 403, { erro: 'Não é possível alterar a responsável pela conta.' });

  if (req.method === 'PUT' && !partes[3]) {
    if (alvo.id === usuario.id) return enviar(res, 400, { erro: 'Para alterar seus dados, use "Minha conta".' });
    const b = await lerJson(req);
    const nome = String(b.nome ?? alvo.nome).trim().slice(0, 120) || alvo.nome;
    const papel = ['nutricionista', 'secretaria'].includes(b.papel) ? b.papel : alvo.papel;
    const ativo = b.ativo === undefined ? alvo.ativo : (b.ativo ? 1 : 0);
    // reativar alguém, ou mudar a função (secretária ↔ nutricionista), ocupa uma vaga nova: confere com a conta travada
    const ocupaVaga = ativo && (!alvo.ativo || papel !== alvo.papel);
    // partes do financeiro liberadas (só fazem diferença para a secretária). Só aceita as partes conhecidas, true/false.
    let acessoFin = alvo.acesso_financeiro;
    if (b.financeiro && typeof b.financeiro === 'object') {
      const atual = acessoFinanceiroDe({ papel: 'secretaria', acesso_financeiro: alvo.acesso_financeiro });
      acessoFin = JSON.stringify(Object.fromEntries(PARTES_FINANCEIRO.map((k) => [k, typeof b.financeiro[k] === 'boolean' ? b.financeiro[k] : atual[k]])));
    }
    const falta = await transacao(async () => {
      if (ocupaVaga) {
        // quem está mudando de função libera a vaga antiga: conta como se estivesse suspenso durante a conferência
        if (alvo.ativo) await query('UPDATE usuarios SET ativo = 0 WHERE id = $1', [alvo.id]);
        const f = await conferirVaga(usuario.conta_id, papel);
        if (f) { if (alvo.ativo) await query('UPDATE usuarios SET ativo = 1 WHERE id = $1', [alvo.id]); return f; }
      }
      await query('UPDATE usuarios SET nome = $1, papel = $2, ativo = $3, acesso_financeiro = $4 WHERE id = $5', [nome, papel, ativo, acessoFin, alvo.id]);
      return null;
    });
    if (falta) return enviar(res, 403, falta);
    if (!ativo || papel !== alvo.papel) await pool.query('DELETE FROM sessoes WHERE usuario_id = $1', [alvo.id]); // vale na hora
    // (o financeiro vale na hora sem derrubar a sessão: o servidor relê o acesso a cada pedido)
    return enviar(res, 200, { ok: true });
  }
  if (req.method === 'POST' && partes[3] === 'redefinir-senha') {
    if (alvo.id === usuario.id) return enviar(res, 400, { erro: 'Para trocar a sua senha, use "Minha conta".' });
    const senha = senhaProvisoria();
    await pool.query('UPDATE usuarios SET senha_hash = $1, trocar_senha = 1 WHERE id = $2', [await hashSenha(senha), alvo.id]);
    await pool.query('DELETE FROM sessoes WHERE usuario_id = $1', [alvo.id]);
    return enviar(res, 200, { senha_provisoria: senha });
  }
  if (req.method === 'DELETE' && !partes[3]) {
    if (alvo.id === usuario.id) return enviar(res, 400, { erro: 'Você não pode remover o seu próprio acesso.' });
    await pool.query('DELETE FROM usuarios WHERE id = $1', [alvo.id]);
    res.writeHead(204);
    return res.end();
  }
  return enviar(res, 405, { erro: 'Método não permitido.' });
}

// limpeza diária de sessões vencidas
setInterval(() => { pool.query('DELETE FROM sessoes WHERE expira_em < LOCALTIMESTAMP(0)').catch(() => {}); }, 6 * 3600000).unref();
