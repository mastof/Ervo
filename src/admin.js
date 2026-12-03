// Painel de administração da plataforma (dono do Ervo): contas, assinaturas, pagamentos, cupons e planos.
// Login separado do das nutricionistas (cookie próprio, sessão curta). Não acessa dados clínicos: das contas só
// vê dados cadastrais, equipe, contagens e assinatura.
import crypto from 'node:crypto';
import { pool, query, transacao, comConta } from './db.js';
import {
  hashSenha, conferirSenha, HASH_FALSO, validarSenha, senhaProvisoria, emailValido, limparEmail,
  sha, lerCookie, ipDe, pedirRedefinicao,
} from './auth.js';
import { tentarLogin, tentarSenhaAtual } from './limite-login.js';
import { novoSegredo, conferirCodigo, dadosCadastro } from './totp.js';
import { situacaoDa, SITUACOES, somarDiasIso, buscarCupom, aplicarCupom, descreverCupom, valorComCupom, DIAS_CARENCIA, lerRecursos, temRecurso, lerRegrasCupom, regrasCupomParaGravar } from './assinatura.js';
import { rotuloDoFoco } from './focos.js';
import { apiTicketsAdmin } from './tickets.js';
import { apiAfiliadosAdmin } from './afiliados.js';
import { faseBeta, definirFaseBeta } from './plataforma.js';
import { DIAS_TESTE } from './assinatura.js';
import * as stripe from './stripe.js';
import { CAMPOS_CONSULTORIO, juntarConsultorio, tipoDeImagem, MIME_IMAGEM } from './consultorio.js';

const COOKIE = 'nutri_admin';
const HORAS_SESSAO = 12;
const seguro = process.env.COOKIE_SECURE === '1';
const cookieAdmin = (valor, maxAge) => `${COOKIE}=${valor}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${seguro ? '; Secure' : ''}`;
// opcional: só aceita o painel a partir destes IPs (separados por vírgula)
const IPS_PERMITIDOS = String(process.env.ADMIN_IPS || '').split(',').map((s) => s.trim()).filter(Boolean);
export const ipLiberadoPainel = (req) => !IPS_PERMITIDOS.length || IPS_PERMITIDOS.includes(ipDe(req));

// O painel não fica num endereço óbvio (/admin.html): só existe no caminho secreto ADMIN_CAMINHO do .env
// (ex.: /painel-3f9c1a7b2e). Sem ele (ou com valor inválido) o painel fica desligado — tudo responde 404.
const CAMINHO_PAINEL = (() => {
  const c = String(process.env.ADMIN_CAMINHO || '').trim().replace(/\/+$/, '');
  return /^\/[a-z0-9][a-z0-9-]{9,63}$/i.test(c) ? c : null;
})();
if (!CAMINHO_PAINEL) {
  console.warn(`Painel de administração DESLIGADO: defina ADMIN_CAMINHO no .env (ex.: ADMIN_CAMINHO=/painel-${crypto.randomBytes(5).toString('hex')}).`);
}
export const caminhoPainel = () => CAMINHO_PAINEL;

const hojeIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dataValida = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T12:00:00Z`));
const num = (v) => { const n = typeof v === 'string' ? Number(v.replace(',', '.')) : Number(v); return Number.isFinite(n) ? n : null; };
const txt = (v, max = 300) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

async function adminDaRequisicao(req) {
  const token = lerCookie(req, COOKIE);
  if (!token || token.length > 100) return null;
  const { rows } = await pool.query(`SELECT a.id, a.nome, a.email, a.trocar_senha, a.totp_segredo IS NOT NULL AS tem_2fa, s.id AS sessao FROM admin_sessoes s
    JOIN admins a ON a.id = s.admin_id WHERE s.id = $1 AND s.expira_em > LOCALTIMESTAMP(0) AND a.ativo = 1`, [sha(token)]);
  return rows[0] || null;
}

async function registrar(admin, acao, contaId, detalhes, req) {
  await pool.query('INSERT INTO admin_log (admin_id, admin_nome, acao, conta_id, detalhes, ip) VALUES ($1, $2, $3, $4, $5, $6)',
    [admin?.id ?? null, admin?.nome ?? null, acao, contaId ?? null, detalhes ? String(detalhes).slice(0, 1000) : null, ipDe(req).slice(0, 60)]);
}

// contagem de pacientes por conta: cada conta é lida com o próprio app.conta_id (as tabelas têm RLS)
async function pacientesPorConta(ids) {
  const mapa = new Map();
  if (!ids.length) return mapa;
  const cliente = await pool.connect();
  try {
    for (const id of ids) {
      await cliente.query(`SELECT set_config('app.conta_id', $1, false), set_config('app.ver_todos_pac', 'on', false)`, [String(id)]); // a RLS nega por padrão (038)
      const r = await cliente.query('SELECT COUNT(*) AS n, COUNT(*) FILTER (WHERE ativo = 1) AS ativos FROM pacientes');
      mapa.set(id, r.rows[0]);
    }
  } finally {
    try { await cliente.query('RESET app.conta_id; RESET app.ver_todos_pac'); cliente.release(); } catch (e) { cliente.release(e); }
  }
  return mapa;
}

const SQL_CONTAS = `
  SELECT c.*, pl.nome AS plano_nome, pl.preco AS plano_preco, pl.dias AS plano_dias, pl.max_usuarios,
    cu.codigo AS cupom_codigo,
    (SELECT u.nome FROM usuarios u WHERE u.conta_id = c.id AND u.papel = 'dono' ORDER BY u.id LIMIT 1) AS responsavel,
    (SELECT u.email FROM usuarios u WHERE u.conta_id = c.id AND u.papel = 'dono' ORDER BY u.id LIMIT 1) AS email,
    (SELECT COUNT(*) FROM usuarios u WHERE u.conta_id = c.id AND u.ativo = 1) AS usuarios,
    (SELECT MAX(u.ultimo_acesso) FROM usuarios u WHERE u.conta_id = c.id) AS ultimo_acesso,
    (SELECT COUNT(*) FROM assinatura_pagamentos p WHERE p.conta_id = c.id) AS pagamentos,
    (SELECT COALESCE(SUM(p.valor), 0) FROM assinatura_pagamentos p WHERE p.conta_id = c.id) AS total_pago
  FROM contas c LEFT JOIN planos_assinatura pl ON pl.id = c.plano_id LEFT JOIN cupons cu ON cu.id = c.cupom_id`;

// foco_rotulo: o foco escolhido no cadastro, com o texto livre quando foi "Outro" (src/focos.js)
const comSituacao = (c) => ({ ...c, assinatura: situacaoDa(c), foco_rotulo: rotuloDoFoco(c.foco, c.foco_outro) });

// ---------- Painel ----------
async function painel() {
  const contas = (await pool.query(SQL_CONTAS)).rows.map(comSituacao);
  const por = (s) => contas.filter((c) => c.assinatura.situacao === s);
  // receita recorrente mensal estimada: contas pagantes ativas, preço do plano convertido para 30 dias
  const mrr = contas.filter((c) => ['ativa', 'carencia'].includes(c.assinatura.situacao) && c.plano_preco)
    .reduce((s, c) => s + (c.plano_preco * 30) / (c.plano_dias || 30), 0);
  const mes = hojeIso().slice(0, 7);
  const receita = (await pool.query(`SELECT to_char(data, 'YYYY-MM') AS mes, SUM(valor) AS total, COUNT(*) AS n FROM assinatura_pagamentos
    WHERE data >= (date_trunc('month', CURRENT_DATE) - interval '11 months')::date GROUP BY mes ORDER BY mes`)).rows;
  const novas = (await pool.query(`SELECT to_char(criado_em, 'YYYY-MM') AS mes, COUNT(*) AS n FROM contas
    WHERE criado_em >= date_trunc('month', LOCALTIMESTAMP) - interval '11 months' GROUP BY mes ORDER BY mes`)).rows;
  const vencendo = contas.filter((c) => ['ativa', 'teste'].includes(c.assinatura.situacao) && c.assinatura.dias_restantes != null && c.assinatura.dias_restantes <= 7)
    .sort((a, b) => a.assinatura.dias_restantes - b.assinatura.dias_restantes);
  return {
    totais: {
      contas: contas.length, ativas: por('ativa').length, teste: por('teste').length, cortesia: por('cortesia').length,
      carencia: por('carencia').length, vencidas: por('vencida').length, canceladas: por('cancelada').length, bloqueadas: por('bloqueada').length,
      mrr: Math.round(mrr * 100) / 100, receita_mes: receita.find((r) => r.mes === mes)?.total || 0,
      usuarios: contas.reduce((s, c) => s + c.usuarios, 0),
    },
    receita_12m: receita, novas_12m: novas,
    vencendo: vencendo.map(resumoConta),
    em_carencia: por('carencia').map(resumoConta),
    recentes: [...contas].sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em))).slice(0, 6).map(resumoConta),
  };
}
const resumoConta = (c) => ({ id: c.id, nome: c.nome, responsavel: c.responsavel, email: c.email, plano_nome: c.plano_nome, criado_em: c.criado_em, assinatura: c.assinatura });

// ---------- Rotas ----------
export async function apiAdmin(req, res, partes, { enviar, lerJson, whatsapp = null }) {
  // fecha a sessão de WhatsApp de uma conta sem derrubar o painel se a função não existir/falhar
  const encerrarWhatsapp = async (contaId, opts) => { try { await whatsapp?.encerrarConta?.(contaId, opts); } catch (e) { console.error('WhatsApp (encerrar conta):', e.message); } };
  const ip = ipDe(req);
  if (IPS_PERMITIDOS.length && !IPS_PERMITIDOS.includes(ip)) return enviar(res, 403, { erro: 'Acesso ao painel não permitido deste endereço.' });
  const [, , recurso, id, sub, subId] = partes; // /api/admin/<recurso>/<id>/<sub>/<subId>

  // ----- login (sem sessão) -----
  if (recurso === 'entrar' && req.method === 'POST') {
    const b = await lerJson(req);
    const email = limparEmail(b.email);
    // bloqueio progressivo (src/limite-login.js), contado antes do scrypt; código do 2FA errado conta igual a senha errada
    const tentativa = tentarLogin('admin', ip, email);
    if (tentativa.bloqueio) return enviar(res, 429, tentativa.bloqueio);
    const a = (await pool.query('SELECT * FROM admins WHERE lower(email) = $1', [email])).rows[0];
    const ok = await conferirSenha(String(b.senha || ''), a?.senha_hash || HASH_FALSO);
    if (!a || !ok || !a.ativo) {
      const r = tentativa.falhou();
      await registrar(null, 'login_falhou', null, email, req);
      return r.bloqueio ? enviar(res, 429, r.bloqueio) : enviar(res, 401, { erro: 'E-mail ou senha incorretos.', ...r });
    }
    // verificação em duas etapas: com o 2FA cadastrado, a senha sozinha não abre o painel
    if (a.totp_segredo) {
      // senha certa sem código: pede o código (esta tentativa não conta; cada código errado conta)
      if (!String(b.codigo || '').trim()) { tentativa.devolver(); return enviar(res, 200, { precisa_codigo: true }); }
      const passo = conferirCodigo(a.totp_segredo, b.codigo, a.totp_ultimo_passo);
      if (passo == null) {
        const r = tentativa.falhou();
        await registrar(null, 'login_2fa_falhou', null, email, req);
        return r.bloqueio ? enviar(res, 429, r.bloqueio) : enviar(res, 401, { erro: 'Código do app autenticador incorreto ou vencido.', precisa_codigo: true, ...r });
      }
      await pool.query('UPDATE admins SET totp_ultimo_passo = $1 WHERE id = $2', [passo, a.id]); // o mesmo código não entra duas vezes
    }
    tentativa.ok();
    const token = crypto.randomBytes(32).toString('base64url');
    await pool.query(`INSERT INTO admin_sessoes (id, admin_id, expira_em, ip, agente) VALUES ($1, $2, LOCALTIMESTAMP(0) + make_interval(hours => $3), $4, $5)`,
      [sha(token), a.id, HORAS_SESSAO, ip.slice(0, 60), String(req.headers['user-agent'] || '').slice(0, 300)]);
    await pool.query('UPDATE admins SET ultimo_acesso = LOCALTIMESTAMP(0) WHERE id = $1', [a.id]);
    await registrar(a, 'login', null, null, req);
    res.setHeader('Set-Cookie', cookieAdmin(token, HORAS_SESSAO * 3600));
    return enviar(res, 200, { admin: { id: a.id, nome: a.nome, email: a.email, trocar_senha: !!a.trocar_senha, configurar_2fa: !a.totp_segredo } });
  }
  if (recurso === 'sair' && req.method === 'POST') {
    const token = lerCookie(req, COOKIE);
    if (token) await pool.query('DELETE FROM admin_sessoes WHERE id = $1', [sha(token)]);
    res.setHeader('Set-Cookie', cookieAdmin('', 0));
    return enviar(res, 200, { ok: true });
  }

  const admin = await adminDaRequisicao(req);
  if (!admin) return enviar(res, 401, { erro: 'Entre no painel de administração.', login: true });

  if (recurso === 'eu' && req.method === 'GET') {
    return enviar(res, 200, { admin: { id: admin.id, nome: admin.nome, email: admin.email, trocar_senha: !!admin.trocar_senha, configurar_2fa: !admin.tem_2fa }, situacoes: SITUACOES, carencia: DIAS_CARENCIA });
  }
  if (recurso === 'senha' && req.method === 'POST') {
    const b = await lerJson(req);
    const tentativa = tentarSenhaAtual(`a${admin.id}`, ip);
    if (tentativa.bloqueio) return enviar(res, 429, tentativa.bloqueio);
    const atual = (await pool.query('SELECT senha_hash FROM admins WHERE id = $1', [admin.id])).rows[0];
    if (!(await conferirSenha(String(b.atual || ''), atual.senha_hash))) {
      const r = tentativa.falhou();
      return r.bloqueio ? enviar(res, 429, r.bloqueio) : enviar(res, 400, { erro: 'A senha atual não confere.' });
    }
    tentativa.ok();
    const erro = validarSenha(b.nova);
    if (erro) return enviar(res, 400, { erro });
    if (String(b.nova).length < 12) return enviar(res, 400, { erro: 'No painel de administração, use pelo menos 12 caracteres.' });
    await pool.query('UPDATE admins SET senha_hash = $1, trocar_senha = 0 WHERE id = $2', [await hashSenha(b.nova), admin.id]);
    await pool.query('DELETE FROM admin_sessoes WHERE admin_id = $1 AND id <> $2', [admin.id, admin.sessao]);
    await registrar(admin, 'trocou_senha', null, null, req);
    return enviar(res, 200, { ok: true });
  }
  if (admin.trocar_senha) return enviar(res, 403, { erro: 'Troque a senha provisória para continuar.', trocar_senha: true });

  // ----- 2FA obrigatório: sem ele cadastrado, o painel só deixa cadastrar -----
  if (recurso === '2fa' && !admin.tem_2fa) {
    if (req.method === 'GET') {
      // gera (ou reaproveita) a chave pendente e devolve o QR para o app autenticador
      let pendente = (await pool.query('SELECT totp_pendente FROM admins WHERE id = $1', [admin.id])).rows[0]?.totp_pendente;
      if (!pendente) { pendente = novoSegredo(); await pool.query('UPDATE admins SET totp_pendente = $1 WHERE id = $2', [pendente, admin.id]); }
      return enviar(res, 200, await dadosCadastro(pendente, admin.email));
    }
    if (req.method === 'POST') {
      const b = await lerJson(req);
      const tentativa = tentarSenhaAtual(`a2fa${admin.id}`, ip);
      if (tentativa.bloqueio) return enviar(res, 429, tentativa.bloqueio);
      const pendente = (await pool.query('SELECT totp_pendente FROM admins WHERE id = $1', [admin.id])).rows[0]?.totp_pendente;
      const passo = conferirCodigo(pendente, b.codigo);
      if (passo == null) {
        const r = tentativa.falhou();
        return r.bloqueio ? enviar(res, 429, r.bloqueio) : enviar(res, 400, { erro: 'Código incorreto. Confira se o app mostra "Ervo Admin" e digite o código atual.' });
      }
      tentativa.ok();
      await pool.query('UPDATE admins SET totp_segredo = totp_pendente, totp_pendente = NULL, totp_ultimo_passo = $1 WHERE id = $2', [passo, admin.id]);
      await pool.query('DELETE FROM admin_sessoes WHERE admin_id = $1 AND id <> $2', [admin.id, admin.sessao]); // sessões antigas (sem 2FA) caem
      await registrar(admin, 'ativou_2fa', null, null, req);
      return enviar(res, 200, { ok: true });
    }
  }
  if (!admin.tem_2fa) return enviar(res, 403, { erro: 'Ative a verificação em duas etapas para continuar.', configurar_2fa: true });

  // ----- painel -----
  if (recurso === 'painel' && req.method === 'GET') return enviar(res, 200, await painel());

  // ----- WhatsApp no servidor (carregado à parte: pode demorar se o WPPConnect estiver lento) -----
  if (recurso === 'whatsapp-servidor' && req.method === 'GET') {
    try { return enviar(res, 200, (await whatsapp?.resumoServidor?.()) || { indisponivel: true }); }
    catch (e) { return enviar(res, 200, { indisponivel: true, erro: e.message }); }
  }

  // ----- contas -----
  if (recurso === 'contas') {
    if (!id && req.method === 'GET') {
      const contas = (await pool.query(`${SQL_CONTAS} ORDER BY c.criado_em DESC`)).rows.map(comSituacao);
      const pac = await pacientesPorConta(contas.map((c) => c.id));
      return enviar(res, 200, contas.map((c) => ({ ...c, pacientes: pac.get(c.id)?.n ?? 0 })));
    }
    const contaId = Number(id);
    const conta = contaId ? (await pool.query(`${SQL_CONTAS} WHERE c.id = $1`, [contaId])).rows[0] : null;
    if (!conta) return enviar(res, 404, { erro: 'Conta não encontrada.' });

    if (!sub && req.method === 'GET') {
      const [usuarios, pagamentos, cupons, log, pac] = await Promise.all([
        pool.query('SELECT id, nome, email, papel, ativo, trocar_senha, criado_em, ultimo_acesso FROM usuarios WHERE conta_id = $1 ORDER BY papel = \'dono\' DESC, lower(nome)', [contaId]),
        pool.query(`SELECT p.*, pl.nome AS plano_nome, cu.codigo AS cupom_codigo, a.nome AS admin_nome FROM assinatura_pagamentos p
          LEFT JOIN planos_assinatura pl ON pl.id = p.plano_id LEFT JOIN cupons cu ON cu.id = p.cupom_id LEFT JOIN admins a ON a.id = p.admin_id
          WHERE p.conta_id = $1 ORDER BY p.data DESC, p.id DESC`, [contaId]),
        pool.query('SELECT cu.codigo, cu.tipo, cu.valor, u.usado_em FROM cupom_usos u JOIN cupons cu ON cu.id = u.cupom_id WHERE u.conta_id = $1 ORDER BY u.usado_em', [contaId]),
        pool.query('SELECT acao, detalhes, admin_nome, em FROM admin_log WHERE conta_id = $1 ORDER BY id DESC LIMIT 30', [contaId]),
        pacientesPorConta([contaId]),
      ]);
      const cupomAtual = conta.cupom_id ? (await pool.query('SELECT * FROM cupons WHERE id = $1', [conta.cupom_id])).rows[0] : null;
      const primeira = !pagamentos.rows.length;
      return enviar(res, 200, {
        ...comSituacao(conta), pacientes: pac.get(contaId)?.n ?? 0, pacientes_ativos: pac.get(contaId)?.ativos ?? 0,
        usuarios_lista: usuarios.rows, pagamentos_lista: pagamentos.rows, cupons_usados: cupons.rows, log: log.rows,
        cupom_atual: cupomAtual ? { codigo: cupomAtual.codigo, beneficio: descreverCupom(cupomAtual), vale_agora: primeira } : null,
        valor_sugerido: conta.plano_preco != null ? valorComCupom(conta.plano_preco, cupomAtual, primeira) : null,
      });
    }

    // alterar plano, cortesia, bloqueio, cancelamento, datas e anotações
    if (!sub && req.method === 'PUT') {
      const b = await lerJson(req);
      const mudancas = [];
      const novo = {
        nome: txt(b.nome, 120) ?? conta.nome,
        plano_id: b.plano_id === undefined ? conta.plano_id : (b.plano_id ? Number(b.plano_id) : null),
        cortesia: b.cortesia === undefined ? conta.cortesia : (b.cortesia ? 1 : 0),
        ativo: b.ativo === undefined ? conta.ativo : (b.ativo ? 1 : 0),
        teste_ate: b.teste_ate === undefined ? conta.teste_ate : (b.teste_ate === null ? null : dataValida(b.teste_ate) ? b.teste_ate : conta.teste_ate),
        pago_ate: b.pago_ate === undefined ? conta.pago_ate : (b.pago_ate === null ? null : dataValida(b.pago_ate) ? b.pago_ate : conta.pago_ate),
        obs_admin: b.obs_admin === undefined ? conta.obs_admin : txt(b.obs_admin, 4000),
        cancelar: b.cancelada === undefined ? null : !!b.cancelada,
      };
      for (const k of ['nome', 'plano_id', 'cortesia', 'ativo', 'teste_ate', 'pago_ate']) if (String(novo[k]) !== String(conta[k])) mudancas.push(`${k}: ${conta[k] ?? '—'} → ${novo[k] ?? '—'}`);
      if (novo.obs_admin !== conta.obs_admin) mudancas.push('anotações');
      await pool.query(`UPDATE contas SET nome = $1, plano_id = $2, cortesia = $3, ativo = $4, teste_ate = $5, pago_ate = $6, obs_admin = $7,
        cancelada_em = CASE WHEN $8::boolean IS NULL THEN cancelada_em WHEN $8 THEN COALESCE(cancelada_em, LOCALTIMESTAMP(0)) ELSE NULL END WHERE id = $9`,
      [novo.nome, novo.plano_id, novo.cortesia, novo.ativo, novo.teste_ate, novo.pago_ate, novo.obs_admin, novo.cancelar, contaId]);
      if (novo.cancelar !== null && novo.cancelar !== !!conta.cancelada_em) mudancas.push(novo.cancelar ? 'cancelada' : 'cancelamento desfeito');
      // bloqueio vale na hora: derruba as sessões da equipe
      if (!novo.ativo && conta.ativo) await pool.query('DELETE FROM sessoes WHERE usuario_id IN (SELECT id FROM usuarios WHERE conta_id = $1)', [contaId]);
      // conta bloqueada ou cancelada não deve seguir com WhatsApp ativo (o número continua vinculado).
      // Sem await: fechar a sessão pode levar ~20 s; não travamos a resposta do painel (a conferência de 5 min cobre).
      if ((!novo.ativo && conta.ativo) || (novo.cancelar === true && !conta.cancelada_em)) encerrarWhatsapp(contaId);
      if (mudancas.length) await registrar(admin, 'alterou_conta', contaId, mudancas.join('; '), req);
      return enviar(res, 200, { ok: true });
    }

    // registrar pagamento: soma os dias a partir do vencimento atual (ou de hoje, se já venceu)
    if (sub === 'pagamentos' && req.method === 'POST') {
      const b = await lerJson(req);
      const plano = b.plano_id ? (await pool.query('SELECT * FROM planos_assinatura WHERE id = $1', [Number(b.plano_id)])).rows[0] : null;
      const valor = num(b.valor);
      const dias = Math.round(num(b.dias) ?? plano?.dias ?? 0);
      const data = dataValida(b.data) ? b.data : hojeIso();
      if (valor == null || valor < 0 || valor > 1e7) return enviar(res, 400, { erro: 'Informe um valor recebido válido.' });
      if (!(dias > 0 && dias <= 3660)) return enviar(res, 400, { erro: 'Informe quantos dias o pagamento cobre.' });
      const primeira = !conta.pagamentos;
      const pago = await transacao(async () => {
        const base = [conta.pago_ate, hojeIso()].filter(Boolean).sort().pop();
        const novoPagoAte = somarDiasIso(base, dias);
        const r = await query(`INSERT INTO assinatura_pagamentos (conta_id, data, valor, plano_id, dias, cupom_id, forma, referencia, observacoes, admin_id)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
        [contaId, data, valor, plano?.id ?? conta.plano_id, dias, primeira ? conta.cupom_id : null, txt(b.forma, 40), txt(b.referencia, 120), txt(b.observacoes, 500), admin.id]);
        await query(`UPDATE contas SET pago_ate = $1, plano_id = COALESCE($2, plano_id), cancelada_em = NULL WHERE id = $3`, [novoPagoAte, plano?.id ?? null, contaId]);
        return { ...r.rows[0], pago_ate: novoPagoAte };
      });
      await registrar(admin, 'pagamento', contaId, `R$ ${valor.toFixed(2)} · ${dias} dias · pago até ${pago.pago_ate}`, req);
      return enviar(res, 201, pago);
    }
    // estornar/remover um pagamento lançado errado: tira os dias que ele tinha somado
    if (sub === 'pagamentos' && subId && req.method === 'DELETE') {
      const p = (await pool.query('SELECT * FROM assinatura_pagamentos WHERE id = $1 AND conta_id = $2', [Number(subId), contaId])).rows[0];
      if (!p) return enviar(res, 404, { erro: 'Pagamento não encontrado.' });
      await transacao(async () => {
        await query('DELETE FROM assinatura_pagamentos WHERE id = $1', [p.id]);
        const restantes = (await query('SELECT COUNT(*) AS n FROM assinatura_pagamentos WHERE conta_id = $1', [contaId])).rows[0].n;
        await query('UPDATE contas SET pago_ate = $1 WHERE id = $2', [restantes && conta.pago_ate ? somarDiasIso(conta.pago_ate, -p.dias) : null, contaId]);
      });
      await registrar(admin, 'estornou_pagamento', contaId, `R$ ${Number(p.valor).toFixed(2)} de ${p.data} (-${p.dias} dias)`, req);
      res.writeHead(204);
      return res.end();
    }

    // dias de cortesia: estende o teste (se ainda não pagou) ou o período pago
    if (sub === 'dias' && req.method === 'POST') {
      const b = await lerJson(req);
      const dias = Math.round(num(b.dias) ?? 0);
      if (!dias || Math.abs(dias) > 3660) return enviar(res, 400, { erro: 'Informe os dias (pode ser negativo para tirar).' });
      const s = situacaoDa(conta);
      const campo = s.em_teste ? 'teste_ate' : 'pago_ate';
      const base = dias > 0 ? [conta[campo], hojeIso()].filter(Boolean).sort().pop() : (conta[campo] || hojeIso());
      await pool.query(`UPDATE contas SET ${campo} = $1 WHERE id = $2`, [somarDiasIso(base, dias), contaId]);
      await registrar(admin, 'ajustou_dias', contaId, `${dias > 0 ? '+' : ''}${dias} dias (${campo === 'teste_ate' ? 'teste' : 'período pago'})${txt(b.motivo) ? ` · ${txt(b.motivo)}` : ''}`, req);
      return enviar(res, 200, { ok: true });
    }

    if (sub === 'cupom' && req.method === 'POST') {
      const b = await lerJson(req);
      const { cupom, erro } = await buscarCupom(b.codigo, contaId);
      if (erro) return enviar(res, 400, { erro });
      const aplicado = await transacao(() => aplicarCupom(cupom, contaId));
      if (!aplicado) return enviar(res, 400, { erro: 'Este cupom já atingiu o limite de usos ou já foi usado nesta conta.' });
      await registrar(admin, 'aplicou_cupom', contaId, cupom.codigo, req);
      return enviar(res, 200, { beneficio: descreverCupom(cupom) });
    }

    // equipe da conta: suspender/reativar e gerar senha provisória (suporte)
    if (sub === 'usuarios' && subId) {
      const u = (await pool.query('SELECT * FROM usuarios WHERE id = $1 AND conta_id = $2', [Number(subId), contaId])).rows[0];
      if (!u) return enviar(res, 404, { erro: 'Usuário não encontrado.' });
      if (req.method === 'PUT') {
        const b = await lerJson(req);
        const ativo = b.ativo ? 1 : 0;
        await pool.query('UPDATE usuarios SET ativo = $1 WHERE id = $2', [ativo, u.id]);
        if (!ativo) await pool.query('DELETE FROM sessoes WHERE usuario_id = $1', [u.id]);
        await registrar(admin, ativo ? 'reativou_usuario' : 'suspendeu_usuario', contaId, u.email, req);
        return enviar(res, 200, { ok: true });
      }
      if (req.method === 'POST' && partes[6] === 'redefinir-senha') {
        // o suporte nunca vê nem escolhe a senha: o próprio usuário recebe o link de "criar senha nova" no e-mail dele
        // (a senha atual continua valendo até ele usar o link; a dona da conta é avisada quando for outra pessoa)
        if (!u.ativo) return enviar(res, 409, { erro: 'Este acesso está desativado. A nutricionista responsável reativa em Equipe.' });
        await pedirRedefinicao(u.email, ip, req.headers['user-agent'], { peloSuporte: true });
        await registrar(admin, 'enviou_link_senha', contaId, u.email, req);
        return enviar(res, 200, { email: u.email, link_enviado: true });
      }
    }

    // dados do consultório (nome, CRN, contatos, cor dos PDFs) e logo: o suporte ajusta pela nutricionista.
    // Não são dados clínicos. Ficam em ajustes (RLS), então são lidos e gravados com o app.conta_id da conta.
    if (sub === 'consultorio' || sub === 'logo') {
      const lerAjuste = (chave) => comConta(contaId, async () => (await query('SELECT valor FROM ajustes WHERE chave = $1', [chave])).rows[0]?.valor ?? null);
      const gravarAjuste = (chave, valor) => comConta(contaId, () => query(
        'INSERT INTO ajustes (chave, valor) VALUES ($1, $2) ON CONFLICT (conta_id, chave) DO UPDATE SET valor = excluded.valor', [chave, valor]));
      // logo vai em data URL: o painel mostra num <img>, que não manda o cabeçalho X-Painel
      const resposta = async () => {
        const logo = JSON.parse((await lerAjuste('logo')) || 'null');
        const recursos = conta.plano_id ? (await pool.query('SELECT recursos FROM planos_assinatura WHERE id = $1', [conta.plano_id])).rows[0]?.recursos : null;
        return {
          dados: JSON.parse((await lerAjuste('consultorio')) || '{}'),
          logo: logo ? `data:${logo.tipo};base64,${logo.base64}` : null,
          pode_cor: temRecurso({ cortesia: conta.cortesia, recursos }, 'pdf_cor'),
        };
      };
      if (sub === 'consultorio' && req.method === 'GET') return enviar(res, 200, await resposta());
      if (sub === 'consultorio' && req.method === 'PUT') {
        const atual = JSON.parse((await lerAjuste('consultorio')) || '{}');
        const novo = juntarConsultorio(atual, await lerJson(req));
        // a cor fica guardada mesmo sem o recurso do plano; o PDF só usa com o recurso (pdf_cor)
        if (novo.cor && !/^#[0-9a-f]{6}$/i.test(novo.cor)) return enviar(res, 400, { erro: 'Cor inválida.' });
        const mudou = CAMPOS_CONSULTORIO.filter((c) => (atual[c] || '') !== (novo[c] || ''));
        if (mudou.length) {
          await gravarAjuste('consultorio', JSON.stringify(novo));
          await registrar(admin, 'alterou_consultorio', contaId, mudou.map((c) => `${c}: ${atual[c] || '—'} → ${novo[c] || '—'}`).join('; '), req);
        }
        return enviar(res, 200, await resposta());
      }
      if (sub === 'logo' && req.method === 'PUT') {
        // { base64 } da imagem; o tipo gravado vem da assinatura real do arquivo
        const buf = Buffer.from(String((await lerJson(req)).base64 || ''), 'base64');
        const det = tipoDeImagem(buf);
        if (!det) return enviar(res, 400, { erro: 'Envie uma imagem PNG, JPG ou WebP válida.' });
        await gravarAjuste('logo', JSON.stringify({ tipo: MIME_IMAGEM[det], base64: buf.toString('base64'), versao: Date.now() }));
        await registrar(admin, 'trocou_logo', contaId, `${det.toUpperCase()}, ${Math.round(buf.length / 1024)} KB`, req);
        return enviar(res, 200, await resposta());
      }
      if (sub === 'logo' && req.method === 'DELETE') {
        await comConta(contaId, () => query(`DELETE FROM ajustes WHERE chave = 'logo'`));
        await registrar(admin, 'removeu_logo', contaId, null, req);
        return enviar(res, 200, await resposta());
      }
    }

    // excluir conta (e todos os dados dela): exige digitar o nome da conta
    if (!sub && req.method === 'DELETE') {
      const b = await lerJson(req);
      if (String(b.confirmacao || '').trim() !== conta.nome) return enviar(res, 400, { erro: 'Digite o nome exato da conta para confirmar.' });
      await encerrarWhatsapp(contaId, { apagar: true }); // desvincula o número e apaga a sessão antes de remover a conta
      await pool.query('DELETE FROM contas WHERE id = $1', [contaId]);
      await registrar(admin, 'excluiu_conta', contaId, `${conta.nome} (${conta.email})`, req);
      res.writeHead(204);
      return res.end();
    }
    return enviar(res, 405, { erro: 'Método não permitido.' });
  }

  // ----- pagamentos de todas as contas -----
  if (recurso === 'pagamentos' && req.method === 'GET') {
    const url = new URL(req.url, 'http://x');
    const de = dataValida(url.searchParams.get('de')) ? url.searchParams.get('de') : `${hojeIso().slice(0, 7)}-01`;
    const ate = dataValida(url.searchParams.get('ate')) ? url.searchParams.get('ate') : hojeIso();
    const { rows } = await pool.query(`SELECT p.*, c.nome AS conta_nome, pl.nome AS plano_nome, cu.codigo AS cupom_codigo, a.nome AS admin_nome
      FROM assinatura_pagamentos p JOIN contas c ON c.id = p.conta_id LEFT JOIN planos_assinatura pl ON pl.id = p.plano_id
      LEFT JOIN cupons cu ON cu.id = p.cupom_id LEFT JOIN admins a ON a.id = p.admin_id
      WHERE p.data BETWEEN $1 AND $2 ORDER BY p.data DESC, p.id DESC`, [de, ate]);
    return enviar(res, 200, { de, ate, pagamentos: rows, total: rows.reduce((s, p) => s + p.valor, 0) });
  }

  // ----- cupons -----
  if (recurso === 'cupons') {
    const limpar = (b, atual = {}) => ({
      codigo: txt(b.codigo, 40)?.toUpperCase().replace(/\s+/g, '') ?? atual.codigo,
      descricao: b.descricao === undefined ? atual.descricao ?? null : txt(b.descricao, 200),
      tipo: ['percentual', 'valor', 'dias'].includes(b.tipo) ? b.tipo : atual.tipo,
      valor: num(b.valor) ?? atual.valor,
      validade: b.validade === undefined ? atual.validade ?? null : (dataValida(b.validade) ? b.validade : null),
      max_usos: b.max_usos === undefined ? atual.max_usos ?? null : (num(b.max_usos) > 0 ? Math.round(num(b.max_usos)) : null),
      ativo: b.ativo === undefined ? atual.ativo ?? 1 : (b.ativo ? 1 : 0),
      // regras de uso (primeira compra, só no cadastro, planos, início): dias grátis = sempre primeira compra
      regras: b.regras === undefined ? atual.regras ?? '{}' : regrasCupomParaGravar(b.regras, ['percentual', 'valor', 'dias'].includes(b.tipo) ? b.tipo : atual.tipo),
      // cupom de afiliado (src/afiliados.js): quem usar vira indicação dele; vazio = cupom da casa
      afiliado_id: b.afiliado_id === undefined ? atual.afiliado_id ?? null : (Number(b.afiliado_id) > 0 ? Math.round(Number(b.afiliado_id)) : null),
    });
    const validar = (c) => {
      if (!c.codigo || !/^[A-Z0-9_-]{3,40}$/.test(c.codigo)) return 'Código com 3 a 40 letras, números, - ou _.';
      if (!c.tipo) return 'Escolha o tipo do cupom.';
      if (!(c.valor > 0)) return 'Informe o valor do cupom.';
      if (c.tipo === 'percentual' && c.valor > 100) return 'O desconto não pode passar de 100%.';
      const r = lerRegrasCupom(c);
      if (r.inicio && c.validade && r.inicio > c.validade) return 'A data de início não pode ser depois da validade.';
      if (c.tipo === 'dias' && r.planos.length) return 'Cupom de dias grátis não tem regra de plano (vale antes de escolher o plano).';
      return null;
    };
    if (!id && req.method === 'GET') {
      return enviar(res, 200, (await pool.query(`SELECT c.*, a.nome AS afiliado_nome FROM cupons c LEFT JOIN afiliados a ON a.id = c.afiliado_id
        ORDER BY c.ativo DESC, c.criado_em DESC`)).rows.map((c) => ({ ...c, beneficio: descreverCupom(c), regras: lerRegrasCupom(c) })));
    }
    if (!id && req.method === 'POST') {
      const c = limpar(await lerJson(req));
      const erro = validar(c);
      if (erro) return enviar(res, 400, { erro });
      try {
        const r = await pool.query(`INSERT INTO cupons (codigo, descricao, tipo, valor, validade, max_usos, ativo, regras, afiliado_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
          [c.codigo, c.descricao, c.tipo, c.valor, c.validade, c.max_usos, c.ativo, c.regras, c.afiliado_id]);
        await registrar(admin, 'criou_cupom', null, `${c.codigo} · ${descreverCupom(c)}${c.afiliado_id ? ` · afiliado #${c.afiliado_id}` : ''}`, req);
        return enviar(res, 201, r.rows[0]);
      } catch (e) {
        if (e.code === '23505') return enviar(res, 409, { erro: 'Já existe um cupom com este código.' });
        if (e.code === '23503') return enviar(res, 400, { erro: 'Afiliado não encontrado.' });
        throw e;
      }
    }
    const atual = (await pool.query('SELECT * FROM cupons WHERE id = $1', [Number(id)])).rows[0];
    if (!atual) return enviar(res, 404, { erro: 'Cupom não encontrado.' });
    if (req.method === 'PUT') {
      const c = limpar(await lerJson(req), atual);
      const erro = validar(c);
      if (erro) return enviar(res, 400, { erro });
      try {
        await pool.query('UPDATE cupons SET codigo = $1, descricao = $2, tipo = $3, valor = $4, validade = $5, max_usos = $6, ativo = $7, regras = $8, afiliado_id = $9 WHERE id = $10',
          [c.codigo, c.descricao, c.tipo, c.valor, c.validade, c.max_usos, c.ativo, c.regras, c.afiliado_id, atual.id]);
      } catch (e) {
        if (e.code === '23505') return enviar(res, 409, { erro: 'Já existe um cupom com este código.' });
        if (e.code === '23503') return enviar(res, 400, { erro: 'Afiliado não encontrado.' });
        throw e;
      }
      await registrar(admin, 'alterou_cupom', null, `${c.codigo}${c.afiliado_id !== (atual.afiliado_id ?? null) ? ` · afiliado ${c.afiliado_id ? `#${c.afiliado_id}` : 'removido'}` : ''}`, req);
      return enviar(res, 200, { ok: true });
    }
    if (req.method === 'DELETE') {
      if (atual.usos) return enviar(res, 400, { erro: 'Este cupom já foi usado; desative em vez de excluir.' });
      await pool.query('DELETE FROM cupons WHERE id = $1', [atual.id]);
      await registrar(admin, 'excluiu_cupom', null, atual.codigo, req);
      res.writeHead(204);
      return res.end();
    }
  }

  // ----- planos -----
  if (recurso === 'planos') {
    const limpar = (b, a = {}) => ({
      nome: txt(b.nome, 60) ?? a.nome, preco: num(b.preco) ?? a.preco, dias: Math.round(num(b.dias) ?? a.dias ?? 30),
      max_usuarios: b.max_usuarios === undefined ? a.max_usuarios ?? null : (num(b.max_usuarios) > 0 ? Math.round(num(b.max_usuarios)) : null),
      descricao: b.descricao === undefined ? a.descricao ?? null : txt(b.descricao, 300),
      ativo: b.ativo === undefined ? a.ativo ?? 1 : (b.ativo ? 1 : 0), ordem: Math.round(num(b.ordem) ?? a.ordem ?? 0),
      // recursos do plano (página própria, portal do paciente): { site: bool, portal: bool }
      recursos: JSON.stringify(lerRecursos(b.recursos === undefined ? a.recursos : b.recursos)),
      // vagas de nutricionista (Clínica, src/vagas.js): vazio = plano sem vagas, vale o "máximo de acessos"
      nutris_inclusas: b.nutris_inclusas === undefined ? a.nutris_inclusas ?? null : (num(b.nutris_inclusas) > 0 ? Math.round(num(b.nutris_inclusas)) : null),
      preco_nutri_extra: b.preco_nutri_extra === undefined ? a.preco_nutri_extra ?? null : (num(b.preco_nutri_extra) > 0 ? Math.round(num(b.preco_nutri_extra) * 100) / 100 : null),
      secretarias_max: b.secretarias_max === undefined ? a.secretarias_max ?? null : (num(b.secretarias_max) >= 0 && b.secretarias_max !== '' && b.secretarias_max !== null ? Math.round(num(b.secretarias_max)) : null),
    });
    const validar = (p) => (!p.nome ? 'Dê um nome ao plano.' : !(p.preco >= 0) ? 'Preço inválido.' : !(p.dias > 0) ? 'Duração inválida.'
      : p.nutris_inclusas && !p.preco_nutri_extra ? 'Informe o preço da vaga extra de nutricionista (ou deixe as vagas incluídas em branco).' : null);
    // plano restrito: "só para as contas" vem como endereços (slugs) separados por vírgula; grava os ids em JSON
    const contasRestritas = async (b, a = {}) => {
      if (b.so_contas === undefined) return { ids: a.so_contas ?? '[]' };
      const slugs = [...new Set(String(b.so_contas || '').toLowerCase().split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean))].slice(0, 50);
      if (!slugs.length) return { ids: '[]' };
      const achadas = (await pool.query('SELECT id, slug FROM contas WHERE slug = ANY($1::text[])', [slugs])).rows;
      const faltam = slugs.filter((s) => !achadas.some((c) => c.slug === s));
      if (faltam.length) return { erro: `Conta não encontrada: ${faltam.join(', ')}` };
      return { ids: JSON.stringify(achadas.map((c) => c.id).sort((x, y) => x - y)) };
    };
    const slugsDe = async (planos) => {
      const ids = [...new Set(planos.flatMap((p) => JSON.parse(p.so_contas || '[]')))];
      const nomes = new Map(ids.length ? (await pool.query('SELECT id, slug FROM contas WHERE id = ANY($1::int[])', [ids])).rows.map((c) => [c.id, c.slug]) : []);
      return planos.map((p) => ({ ...p, so_contas: JSON.parse(p.so_contas || '[]').map((i) => nomes.get(i) || `#${i}`) }));
    };
    if (!id && req.method === 'GET') {
      const { rows } = await pool.query(`SELECT pl.*, (SELECT COUNT(*) FROM contas c WHERE c.plano_id = pl.id) AS contas FROM planos_assinatura pl ORDER BY ordem, id`);
      return enviar(res, 200, (await slugsDe(rows)).map((p) => ({ ...p, recursos: lerRecursos(p.recursos) })));
    }
    if (!id && req.method === 'POST') {
      const b = await lerJson(req);
      const p = limpar(b);
      const restritas = await contasRestritas(b);
      const erro = validar(p) || restritas.erro;
      if (erro) return enviar(res, 400, { erro });
      const r = await pool.query(`INSERT INTO planos_assinatura (nome, preco, dias, max_usuarios, descricao, ativo, ordem, recursos, so_contas, nutris_inclusas, preco_nutri_extra, secretarias_max)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *`,
        [p.nome, p.preco, p.dias, p.max_usuarios, p.descricao, p.ativo, p.ordem, p.recursos, restritas.ids, p.nutris_inclusas, p.preco_nutri_extra, p.secretarias_max]);
      await registrar(admin, 'criou_plano', null, `${p.nome} · R$ ${p.preco} / ${p.dias} dias${restritas.ids !== '[]' ? ' (restrito)' : ''}`, req);
      return enviar(res, 201, r.rows[0]);
    }
    const atual = (await pool.query('SELECT * FROM planos_assinatura WHERE id = $1', [Number(id)])).rows[0];
    if (!atual) return enviar(res, 404, { erro: 'Plano não encontrado.' });
    if (req.method === 'PUT') {
      const b = await lerJson(req);
      const p = limpar(b, atual);
      const restritas = await contasRestritas(b, atual);
      const erro = validar(p) || restritas.erro;
      if (erro) return enviar(res, 400, { erro });
      await pool.query(`UPDATE planos_assinatura SET nome = $1, preco = $2, dias = $3, max_usuarios = $4, descricao = $5, ativo = $6, ordem = $7, recursos = $8, so_contas = $9,
        nutris_inclusas = $10, preco_nutri_extra = $11, secretarias_max = $12 WHERE id = $13`,
        [p.nome, p.preco, p.dias, p.max_usuarios, p.descricao, p.ativo, p.ordem, p.recursos, restritas.ids, p.nutris_inclusas, p.preco_nutri_extra, p.secretarias_max, atual.id]);
      await registrar(admin, 'alterou_plano', null, `${p.nome} · R$ ${p.preco} / ${p.dias} dias${p.ativo ? '' : ' (inativo)'}${restritas.ids !== '[]' ? ' (restrito)' : ''}`, req);
      return enviar(res, 200, { ok: true });
    }
  }

  // ----- administradores -----
  if (recurso === 'admins') {
    if (!id && req.method === 'GET') {
      return enviar(res, 200, (await pool.query('SELECT id, nome, email, ativo, trocar_senha, criado_em, ultimo_acesso FROM admins ORDER BY id')).rows);
    }
    if (!id && req.method === 'POST') {
      const b = await lerJson(req);
      const nome = txt(b.nome, 120), email = limparEmail(b.email);
      if (!nome || !emailValido(email)) return enviar(res, 400, { erro: 'Informe nome e e-mail válidos.' });
      const senha = senhaProvisoria() + senhaProvisoria().slice(0, 4);
      try {
        await pool.query('INSERT INTO admins (nome, email, senha_hash, trocar_senha) VALUES ($1, $2, $3, 1)', [nome, email, await hashSenha(senha)]);
      } catch (e) {
        if (e.code === '23505') return enviar(res, 409, { erro: 'Já existe um administrador com este e-mail.' });
        throw e;
      }
      await registrar(admin, 'criou_admin', null, email, req);
      return enviar(res, 201, { nome, email, senha_provisoria: senha });
    }
    const alvo = (await pool.query('SELECT * FROM admins WHERE id = $1', [Number(id)])).rows[0];
    if (!alvo) return enviar(res, 404, { erro: 'Administrador não encontrado.' });
    if (req.method === 'PUT') {
      if (alvo.id === admin.id) return enviar(res, 400, { erro: 'Você não pode suspender o seu próprio acesso.' });
      const b = await lerJson(req);
      await pool.query('UPDATE admins SET ativo = $1 WHERE id = $2', [b.ativo ? 1 : 0, alvo.id]);
      if (!b.ativo) await pool.query('DELETE FROM admin_sessoes WHERE admin_id = $1', [alvo.id]);
      await registrar(admin, b.ativo ? 'reativou_admin' : 'suspendeu_admin', null, alvo.email, req);
      return enviar(res, 200, { ok: true });
    }
  }

  // ----- registro de ações -----

  // ----- testar pagamento (modo de TESTE da Stripe; não cria conta nem mexe em pagamentos: src/stripe.js) -----
  if (recurso === 'stripe-teste') {
    if (!req.method || req.method === 'GET') {
      const ligado = stripe.testeLigado();
      return enviar(res, 200, {
        ligado, formas: ligado ? await stripe.formasAtivasTeste().catch(() => null) : null,
        webhook_url: `${stripe.enderecoBase()}/api/stripe/webhook-teste`,
        planos: (await pool.query('SELECT id, nome, preco, dias, ativo FROM planos_assinatura WHERE ativo = 1 ORDER BY ordem, id')).rows,
        log: (await pool.query('SELECT id, tipo, resumo, ok, recebido_em FROM stripe_teste_log ORDER BY recebido_em DESC LIMIT 40')).rows,
      });
    }
    if (!stripe.testeLigado()) return enviar(res, 409, { erro: 'Coloque as chaves de TESTE da Stripe no .env do servidor (STRIPE_TEST_SECRET_KEY e STRIPE_TEST_WEBHOOK_SECRET) e reinicie.' });
    // a Stripe devolve para o próprio painel (mesma origem do pedido; o caminho vem da página e só pode ser local)
    const b = req.method === 'POST' ? await lerJson(req) : {};
    const caminho = typeof b.voltar === 'string' && /^\/(?!\/)[\w\-./]*$/.test(b.voltar) ? b.voltar : '/';
    const retorno = `${req.headers.origin || stripe.enderecoBase()}${caminho}${caminho.includes('?') ? '&' : '?'}secao=stripe-teste`;
    try {
      if (id === 'pagar' && req.method === 'POST') {
        const plano = (await pool.query('SELECT * FROM planos_assinatura WHERE id = $1', [Number(b.plano_id) || 0])).rows[0];
        if (!plano) return enviar(res, 400, { erro: 'Escolha um plano.' });
        if (!['cartao', 'pix'].includes(b.forma)) return enviar(res, 400, { erro: 'Escolha cartão ou Pix.' });
        let cupom = null;
        if (String(b.cupom || '').trim()) {
          const r = await buscarCupom(b.cupom, null, { planoId: plano.id });
          if (r.erro) return enviar(res, 400, { erro: `Cupom: ${r.erro}` });
          cupom = r.cupom; // só para calcular o desconto: o uso NÃO é registrado (é teste)
        }
        const url = await stripe.criarPagamentoTeste({ plano, forma: b.forma, cupom, email: admin.email, retorno, emTesteGratis: !!b.teste_gratis });
        await registrar(admin, 'testou_pagamento', null, `${plano.nome} · ${b.forma}${cupom ? ` · ${cupom.codigo}` : ''}`, req);
        return enviar(res, 200, { url });
      }
      if (id === 'portal' && req.method === 'POST') return enviar(res, 200, { url: await stripe.criarPortalTeste(retorno) });
      if (id === 'log' && req.method === 'DELETE') { await pool.query('DELETE FROM stripe_teste_log'); return enviar(res, 200, { ok: true }); }
    } catch (e) {
      if (e.amigavel) return enviar(res, 400, { erro: e.message });
      console.error(`Stripe (teste, ${id}): ${e.message}`);
      return enviar(res, 502, { erro: `A Stripe (modo de teste) recusou: ${e.message}` });
    }
    return enviar(res, 405, { erro: 'Método não permitido.' });
  }

  // fase BETA da plataforma: enquanto ligada, conta que nunca pagou não vence e não se abre pagamento novo.
  // Encerrar dá DIAS_TESTE (14) dias a partir de hoje a toda conta que nunca pagou: o teste "volta a contar".
  if (recurso === 'plataforma' && !id) {
    const semPagamento = async () => (await pool.query('SELECT COUNT(*)::int AS n FROM contas WHERE pago_ate IS NULL AND cortesia = 0 AND ativo = 1 AND cancelada_em IS NULL')).rows[0].n;
    if (req.method === 'GET') return enviar(res, 200, { beta: faseBeta(), contas_sem_pagamento: await semPagamento(), dias_teste: DIAS_TESTE });
    if (req.method === 'POST') {
      const b = await lerJson(req);
      if (typeof b.beta !== 'boolean') return enviar(res, 400, { erro: 'Informe se a fase BETA fica ligada ou não.' });
      let afetadas = 0;
      if (!b.beta && faseBeta()) {
        afetadas = (await pool.query(`UPDATE contas SET teste_ate = GREATEST(COALESCE(teste_ate, $2::date), $2::date + $1::int)
          WHERE pago_ate IS NULL AND cortesia = 0 AND ativo = 1 AND cancelada_em IS NULL`, [DIAS_TESTE, hojeIso()])).rowCount;
      }
      await definirFaseBeta(b.beta);
      await registrar(admin, b.beta ? 'beta_ligado' : 'beta_encerrado', null, b.beta ? null : `${afetadas} conta(s) com ${DIAS_TESTE} dias de teste a partir de hoje`, req);
      return enviar(res, 200, { beta: faseBeta(), contas_sem_pagamento: await semPagamento(), dias_teste: DIAS_TESTE, afetadas });
    }
  }

  // contatos do "Entre em contato" do site: ler, responder (vai por e-mail), encerrar, excluir (src/tickets.js)
  if (recurso === 'tickets') return apiTicketsAdmin(req, res, { id, sub, subId }, { admin, enviar, lerJson, registrar });
  // programa de afiliados: cadastro, contas indicadas, comissões e repasses por Pix (src/afiliados.js)
  if (recurso === 'afiliados') return apiAfiliadosAdmin(req, res, { id, sub, subId }, { admin, enviar, lerJson, registrar });

  if (recurso === 'log' && req.method === 'GET') {
    const { rows } = await pool.query(`SELECT l.*, c.nome AS conta_nome FROM admin_log l LEFT JOIN contas c ON c.id = l.conta_id ORDER BY l.id DESC LIMIT 300`);
    return enviar(res, 200, rows);
  }

  return enviar(res, 404, { erro: 'Não encontrado.' });
}

// limpeza de sessões vencidas do painel
setInterval(() => { pool.query('DELETE FROM admin_sessoes WHERE expira_em < LOCALTIMESTAMP(0)').catch(() => {}); }, 3600000).unref();
