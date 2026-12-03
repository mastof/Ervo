// Portal do paciente: login próprio (separado da equipe), convite enviado pela nutricionista e leitura SOMENTE
// dos dados do próprio paciente que a nutricionista escolheu compartilhar.
// Rotas do paciente: /api/portal/*            (sessão no cookie nutri_portal)
// Rotas da equipe:   /api/pacientes/:id/portal (dentro da conta, só quem tem acesso clínico)
import crypto from 'node:crypto';
import { pool, query, comConta, transacao } from './db.js';
import {
  hashSenha, conferirSenha, HASH_FALSO, validarSenha, emailValido, limparEmail,
  bloqueado, registrarFalha, sha, ipDe, lerCookie,
} from './auth.js';
import { enviarEmail, enderecoPublico } from './email.js';
import { situacaoDa, temRecurso } from './assinatura.js';
import { contaDoHost, enderecoDaConta } from './dominios.js';
import { tentarLogin, tentarSenhaAtual, liberarEmail } from './limite-login.js';

// endereço do portal no endereço próprio do consultório (ana.ervo.com.br/portal.html)
// o portal do paciente faz parte do plano Ultra (cortesia libera tudo)
const PORTAL_SEM_PLANO = { erro: 'O portal do paciente faz parte do plano Ultra.', recurso: 'portal' };
async function contaTemPortal(contaId) {
  const { rows } = await pool.query(`SELECT c.cortesia, pl.recursos FROM contas c LEFT JOIN planos_assinatura pl ON pl.id = c.plano_id WHERE c.id = $1`, [contaId]);
  return temRecurso(rows[0], 'portal');
}
const slugDaConta = async (contaId) => (await pool.query('SELECT slug FROM contas WHERE id = $1', [contaId])).rows[0]?.slug || null;

// convite por e-mail: conta em teste grátis só gera o link (sem e-mail pelo nosso remetente); no máximo 1 por paciente
// a cada 10 min e 30 por consultório por dia — protege a cota de e-mail (códigos de cadastro e senhas de todos)
const CONVITES_DIA = 30;
async function motivoSemEmailConvite(contaId, pacienteId) {
  const conta = (await pool.query('SELECT ativo, cortesia, teste_ate, pago_ate, cancelada_em FROM contas WHERE id = $1', [contaId])).rows[0];
  if (!conta || situacaoDa(conta).situacao === 'teste') return 'No teste grátis o convite não é enviado por e-mail: copie o link e mande ao paciente (por exemplo, pelo WhatsApp).';
  const { rows } = await pool.query(`SELECT
      count(*) FILTER (WHERE paciente_id = $2 AND criado_em > LOCALTIMESTAMP(0) - interval '10 minutes') AS paciente,
      count(*) FILTER (WHERE criado_em >= CURRENT_DATE) AS hoje
    FROM emails_enviados WHERE conta_id = $1 AND tipo = 'convite_portal'`, [contaId, pacienteId]);
  if (Number(rows[0].paciente) > 0) return 'Um convite foi enviado a este paciente há poucos minutos. Aguarde ou copie o link.';
  if (Number(rows[0].hoje) >= CONVITES_DIA) return `Limite de ${CONVITES_DIA} convites por e-mail por dia atingido. Copie o link e mande ao paciente.`;
  return null;
}

const COOKIE = 'nutri_portal';
const DIAS_SESSAO = 30;
const DIAS_CONVITE = 7;
const MINUTOS_REDEFINIR = 60;
const seguro = process.env.COOKIE_SECURE === '1';
const cookie = (valor, maxAge) => `${COOKIE}=${valor}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${seguro ? '; Secure' : ''}`;

// o que o paciente vê (a nutricionista escolhe por paciente); exames e anotações clínicas ficam de fora por padrão
export const COMPARTILHAR = {
  evolucao: { rotulo: 'Evolução do peso e do IMC', padrao: true },
  medidas: { rotulo: 'Circunferências (cintura, quadril…)', padrao: true },
  composicao: { rotulo: '% de gordura e composição corporal', padrao: true },
  metas: { rotulo: 'Metas e progresso', padrao: true },
  plano: { rotulo: 'Plano alimentar atual', padrao: true },
  consultas: { rotulo: 'Consultas (próximas e confirmação de presença)', padrao: true },
  exames: { rotulo: 'Exames laboratoriais', padrao: false },
};
const lerCompartilhar = (json) => {
  const salvo = (() => { try { return JSON.parse(json || '{}'); } catch { return {}; } })();
  return Object.fromEntries(Object.entries(COMPARTILHAR).map(([k, v]) => [k, typeof salvo[k] === 'boolean' ? salvo[k] : v.padrao]));
};
const limparCompartilhar = (b) => Object.fromEntries(Object.keys(COMPARTILHAR).map((k) => [k, !!b?.[k]]));
const novoCodigo = () => crypto.randomBytes(32).toString('base64url');
const primeiroNome = (n) => String(n || '').trim().split(/\s+/)[0];
// nome do paciente: a tabela de pacientes tem isolamento por conta, então a leitura entra na conta do acesso
const nomeDoPaciente = (a) => comConta(a.conta_id, async () => (await query('SELECT nome FROM pacientes WHERE id = $1', [a.paciente_id])).rows[0]?.nome || '');

// ---------- sessão do paciente ----------
async function acessoDaRequisicao(req) {
  const token = lerCookie(req, COOKIE);
  if (!token || token.length > 100) return null;
  const { rows } = await pool.query(`
    SELECT a.id, a.conta_id, a.paciente_id, a.email, a.compartilhar, s.id AS sessao,
      c.ativo, c.cortesia, c.teste_ate, c.pago_ate, c.cancelada_em, pl.recursos
    FROM paciente_sessoes s JOIN pacientes_acesso a ON a.id = s.acesso_id JOIN contas c ON c.id = a.conta_id
      LEFT JOIN planos_assinatura pl ON pl.id = c.plano_id
    WHERE s.id = $1 AND s.expira_em > LOCALTIMESTAMP(0) AND a.ativo = 1 AND a.senha_hash IS NOT NULL`, [sha(token)]);
  const a = rows[0];
  if (!a) return null;
  // consultório bloqueado ou cancelado: o portal fecha junto
  if (['bloqueada', 'cancelada'].includes(situacaoDa(a).situacao)) return null;
  // consultório sem o plano do portal (Ultra): fecha também para quem já estava logado
  if (!temRecurso(a, 'portal')) return null;
  return { ...a, compartilhar: lerCompartilhar(a.compartilhar) };
}
async function criarSessao(res, acessoId, req) {
  const token = crypto.randomBytes(32).toString('base64url');
  await pool.query(`INSERT INTO paciente_sessoes (id, acesso_id, expira_em, ip, agente) VALUES ($1, $2, LOCALTIMESTAMP(0) + make_interval(days => $3), $4, $5)`,
    [sha(token), acessoId, DIAS_SESSAO, ipDe(req).slice(0, 60), String(req.headers['user-agent'] || '').slice(0, 300)]);
  await pool.query('UPDATE pacientes_acesso SET ultimo_acesso = LOCALTIMESTAMP(0) WHERE id = $1', [acessoId]);
  res.setHeader('Set-Cookie', cookie(token, DIAS_SESSAO * 86400));
}

// ---------- e-mails ----------
// nomes digitados pelo consultório entram no corpo do e-mail só curtos e sem endereços (não vira "phishing" com o nosso remetente)
const textoCurto = (t, n = 60) => String(t || '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\b(https?:\/\/|www\.)\S*/gi, '').replace(/\S+\.(com|net|org|br|io|me|app|link|xyz)\b\S*/gi, '')
  .replace(/\s+/g, ' ').trim().slice(0, n);
async function emailConvite({ email, nome, consultorio, nutricionista, codigo, base }) {
  const quem = textoCurto(nutricionista) || 'Sua nutricionista';
  const onde = textoCurto(consultorio);
  await enviarEmail({
    para: email,
    assunto: 'Seu acesso ao acompanhamento nutricional', // fixo: nada digitado pelo consultório no assunto
    titulo: 'Seu acesso para acompanhar a evolução',
    paragrafos: [`Olá, ${primeiroNome(textoCurto(nome, 40))}!`,
      `${quem}${onde ? ` (${onde})` : ''} liberou um acesso para você acompanhar pelo celular ou computador a sua evolução, o seu plano alimentar e as suas consultas.`,
      `Clique no botão para criar a sua senha. O link vale por ${DIAS_CONVITE} dias.`],
    botao: { texto: 'Criar minha senha', url: `${base || enderecoPublico()}/portal.html#codigo=${codigo}` },
    rodape: 'Se você não esperava este e-mail, pode ignorá-lo.',
  });
}
async function emailRedefinir({ email, nome, codigo, base }) {
  await enviarEmail({
    para: email,
    assunto: 'Criar uma senha nova — acompanhamento nutricional',
    titulo: 'Criar uma senha nova',
    paragrafos: [`Olá, ${primeiroNome(nome)}!`, 'Recebemos um pedido para criar uma senha nova para o seu acesso de acompanhamento nutricional.',
      `O link vale por ${MINUTOS_REDEFINIR} minutos e só pode ser usado uma vez.`],
    botao: { texto: 'Criar senha nova', url: `${base || enderecoPublico()}/portal.html#codigo=${codigo}` },
    rodape: 'Se não foi você que pediu, ignore este e-mail: a sua senha atual continua valendo.',
  });
}

// ---------- rotas do paciente: /api/portal/* ----------
export async function apiPortal(req, res, partes, { enviar, lerJson, dadosConsultorio, lerLogo }) {
  const acao = partes[2];
  const ip = ipDe(req);
  // subdomínio sem consultório (ou de consultório desativado): o portal não funciona ali
  // (sem isto, o login cairia no modo "endereço principal", que procura em todos os consultórios)
  const hostPortal = await contaDoHost(req);
  if (hostPortal && (hostPortal.inexistente || !hostPortal.ativo)) return enviar(res, 404, { erro: 'Endereço não encontrado.' });

  if (acao === 'entrar' && req.method === 'POST') {
    const b = await lerJson(req);
    const email = limparEmail(b.email);
    // bloqueio progressivo (src/limite-login.js): a tentativa conta antes do scrypt
    const tentativa = tentarLogin('portal', ip, email);
    if (tentativa.bloqueio) return enviar(res, 429, tentativa.bloqueio);
    // a mesma pessoa pode ser paciente de mais de um consultório (um acesso em cada, com senhas próprias).
    // No endereço de um consultório, só os acessos dele; no endereço principal, vale o acesso cuja senha confere.
    const contaHost = await contaDoHost(req);
    const { rows } = await pool.query(`SELECT a.id, a.conta_id, a.senha_hash, a.ativo, c.ativo AS conta_ativo, c.cortesia, c.teste_ate, c.pago_ate, c.cancelada_em, pl.recursos
      FROM pacientes_acesso a JOIN contas c ON c.id = a.conta_id LEFT JOIN planos_assinatura pl ON pl.id = c.plano_id
      WHERE lower(a.email) = $1 AND ($2::int IS NULL OR a.conta_id = $2)`,
    [email, contaHost?.id ?? null]);
    let a = null;
    for (const r of rows) if (r.senha_hash && await conferirSenha(String(b.senha || ''), r.senha_hash)) { a = r; break; }
    // mesmo tempo de resposta sem acesso ou com acesso convidado ainda sem senha (não revela quem é paciente)
    if (!rows.some((r) => r.senha_hash)) await conferirSenha(String(b.senha || ''), HASH_FALSO);
    // consultório bloqueado/cancelado: o portal está fechado (não cria sessão à toa)
    const fechado = a && (!a.ativo || ['bloqueada', 'cancelada'].includes(situacaoDa({ ...a, ativo: a.conta_ativo }).situacao) || !temRecurso(a, 'portal'));
    if (fechado) { tentativa.ok(); return enviar(res, 401, { erro: 'Este acesso está desativado. Fale com a sua nutricionista.' }); }
    if (!a) {
      const r = tentativa.falhou();
      return r.bloqueio ? enviar(res, 429, r.bloqueio) : enviar(res, 401, { erro: 'E-mail ou senha incorretos.', ...r });
    }
    tentativa.ok();
    await criarSessao(res, a.id, req);
    return enviar(res, 200, { ok: true });
  }

  if (acao === 'sair' && req.method === 'POST') {
    const token = lerCookie(req, COOKIE);
    if (token) await pool.query('DELETE FROM paciente_sessoes WHERE id = $1', [sha(token)]);
    res.setHeader('Set-Cookie', cookie('', 0));
    return enviar(res, 200, { ok: true });
  }

  // esqueci a senha: resposta sempre igual (não revela quem tem acesso); e-mail em segundo plano
  if (acao === 'esqueci' && req.method === 'POST') {
    const email = limparEmail((await lerJson(req)).email);
    if (!emailValido(email)) return enviar(res, 400, { erro: 'Informe um e-mail válido.' });
    if (bloqueado(`portal-esqueci-ip:${ip}`, 10, 60)) return enviar(res, 429, { erro: 'Muitos pedidos. Aguarde um pouco e tente de novo.' });
    registrarFalha(`portal-esqueci-ip:${ip}`, 60);
    const resposta = { ok: true, mensagem: 'Se este e-mail tiver acesso, enviamos um link para criar uma senha nova. Confira também a caixa de spam.' };
    if (bloqueado(`portal-esqueci:${email}`, 3, 60)) return enviar(res, 200, resposta);
    registrarFalha(`portal-esqueci:${email}`, 60);
    (async () => {
      // no endereço de um consultório, só o acesso dele; no principal, um e-mail por consultório onde a pessoa tem acesso
      const contaHost = await contaDoHost(req);
      const { rows } = await pool.query('SELECT id, email, conta_id, paciente_id FROM pacientes_acesso WHERE lower(email) = $1 AND ativo = 1 AND ($2::int IS NULL OR conta_id = $2)',
        [email, contaHost?.id ?? null]);
      for (const acessoEmail of rows.slice(0, 5)) {
        if (!(await contaTemPortal(acessoEmail.conta_id))) continue; // consultório sem o portal: nada a enviar
        const nome = await nomeDoPaciente(acessoEmail);
        const base = enderecoDaConta(await slugDaConta(acessoEmail.conta_id));
        const codigo = novoCodigo();
        await pool.query(`UPDATE pacientes_acesso SET codigo_hash = $1, codigo_expira = LOCALTIMESTAMP(0) + make_interval(mins => $2) WHERE id = $3`,
          [sha(codigo), MINUTOS_REDEFINIR, acessoEmail.id]);
        await emailRedefinir({ email: acessoEmail.email, nome, codigo, base });
      }
    })().catch((e) => console.error('Portal (esqueci):', e.message));
    return enviar(res, 200, resposta);
  }

  // conferir o código do convite/redefinição e criar a senha (já entra logado)
  if (acao === 'senha' && req.method === 'POST') {
    if (bloqueado(`portal-codigo:${ip}`, 20, 15)) return enviar(res, 429, { erro: 'Muitas tentativas. Aguarde alguns minutos.' });
    const b = await lerJson(req);
    const codigo = String(b.codigo || '');
    const invalido = () => { registrarFalha(`portal-codigo:${ip}`, 15); return enviar(res, 400, { erro: 'Este link é inválido, já foi usado ou venceu. Peça um novo à sua nutricionista ou use "Esqueci minha senha".' }); };
    if (!/^[A-Za-z0-9_-]{30,80}$/.test(codigo)) return invalido();
    const buscar = (extra = '') => query(`SELECT id, email, conta_id, paciente_id FROM pacientes_acesso
      WHERE codigo_hash = $1 AND codigo_expira > LOCALTIMESTAMP(0) AND ativo = 1 ${extra}`, [sha(codigo)]);
    const previa = (await buscar()).rows[0];
    if (previa && !(await contaTemPortal(previa.conta_id))) return enviar(res, 401, { erro: 'Este acesso está desativado. Fale com a sua nutricionista.' });
    if (b.senha === undefined) {
      const r = previa;
      return r ? enviar(res, 200, { ok: true, nome: primeiroNome(await nomeDoPaciente(r)), email: r.email }) : invalido();
    }
    // confere o código ANTES do scrypt (que é caro de propósito): código inválido não custa nada ao servidor
    if (!previa) return invalido();
    const erro = validarSenha(b.senha);
    if (erro) return enviar(res, 400, { erro });
    const hash = await hashSenha(b.senha);
    const alvo = await transacao(async () => {
      const r = (await buscar('FOR UPDATE')).rows[0];
      if (!r) return null;
      await query('UPDATE pacientes_acesso SET senha_hash = $1, codigo_hash = NULL, codigo_expira = NULL WHERE id = $2', [hash, r.id]);
      await query('DELETE FROM paciente_sessoes WHERE acesso_id = $1', [r.id]); // sai dos outros aparelhos
      return r;
    });
    if (!alvo) return invalido();
    liberarEmail(alvo.email); // definiu a senha pelo link do e-mail: sai de qualquer bloqueio de login
    await criarSessao(res, alvo.id, req);
    return enviar(res, 200, { ok: true });
  }

  // daqui em diante: só com login do paciente
  const acesso = await acessoDaRequisicao(req);
  if (!acesso) return enviar(res, 401, { erro: 'Entre de novo para continuar.', login: true });
  // sessão de outro consultório não vale no endereço deste
  const contaHost = await contaDoHost(req);
  if (contaHost && contaHost.id !== acesso.conta_id) return enviar(res, 401, { erro: 'Entre de novo para continuar.', login: true });
  const c = acesso.compartilhar;

  return comConta(acesso.conta_id, async () => {
    const pid = acesso.paciente_id;

    if (acao === 'logo' && req.method === 'GET') return lerLogo(req, res);

    if (acao === 'eu' && req.method === 'GET') {
      const p = (await query('SELECT nome, sexo, data_nascimento FROM pacientes WHERE id = $1', [pid])).rows[0];
      const cons = await dadosConsultorio();
      return enviar(res, 200, {
        paciente: { nome: p.nome, primeiro_nome: primeiroNome(p.nome), sexo: p.sexo, data_nascimento: p.data_nascimento },
        email: acesso.email,
        consultorio: {
          nome: cons.nome_consultorio || null, nutricionista: cons.nutricionista || null, crn: cons.crn || null,
          whatsapp: cons.whatsapp || cons.telefone || null, email: cons.email || null, instagram: cons.instagram || null,
          cor: cons.cor || null, tem_logo: !!cons.tem_logo, logo_versao: cons.logo_versao || null,
        },
        compartilhar: c,
      });
    }

    if (acao === 'dados' && req.method === 'GET') {
      const saida = {};
      if (c.evolucao || c.medidas || c.composicao) {
        const avs = (await query('SELECT id, data, peso, altura, medidas, protocolo FROM avaliacoes WHERE paciente_id = $1 ORDER BY data, id', [pid])).rows;
        saida.avaliacoes = avs.map((a) => {
          const m = JSON.parse(a.medidas || '{}');
          const medidas = Object.fromEntries(Object.entries(m).filter(([k]) => (k.startsWith('c_') ? c.medidas : c.composicao)));
          return { data: a.data, peso: c.evolucao ? a.peso : null, altura: a.altura, protocolo: c.composicao ? a.protocolo : null, medidas };
        });
      }
      if (c.metas) {
        const d = (await query(`SELECT dados FROM documentos WHERE paciente_id = $1 AND tipo = 'metas'`, [pid])).rows[0];
        saida.metas = d ? JSON.parse(d.dados) : null;
      }
      if (c.plano) {
        const pl = (await query('SELECT titulo, data, observacoes, refeicoes, dias FROM planos WHERE paciente_id = $1 ORDER BY data DESC, id DESC LIMIT 1', [pid])).rows[0];
        // cardápio com dias diferentes vai inteiro (cada dia com o nome e as refeições)
        saida.plano = pl ? { ...pl, refeicoes: JSON.parse(pl.refeicoes || '[]'), dias: JSON.parse(pl.dias || '[]').map((d) => ({ nome: d.nome, refeicoes: d.refeicoes })) } : null;
      }
      if (c.consultas) {
        saida.consultas = (await query(`SELECT id, data, hora, duracao, tipo, status FROM consultas WHERE paciente_id = $1
          AND (data >= CURRENT_DATE - 365) ORDER BY data DESC, hora DESC LIMIT 30`, [pid])).rows;
      }
      if (c.exames) {
        saida.exames = (await query('SELECT data, laboratorio, valores FROM exames WHERE paciente_id = $1 ORDER BY data, id', [pid])).rows
          .map((e) => ({ ...e, valores: JSON.parse(e.valores || '{}') }));
      }
      return enviar(res, 200, saida);
    }

    // o paciente confirma a presença numa consulta agendada (só as dele, só as futuras)
    if (acao === 'consultas' && partes[4] === 'confirmar' && req.method === 'POST' && c.consultas) {
      const r = await query(`UPDATE consultas SET status = 'confirmada', atualizado_em = LOCALTIMESTAMP(0)
        WHERE id = $1 AND paciente_id = $2 AND status = 'agendada' AND data >= CURRENT_DATE`, [Number(partes[3]), pid]);
      return r.rowCount ? enviar(res, 200, { ok: true }) : enviar(res, 404, { erro: 'Consulta não encontrada ou já confirmada.' });
    }

    if (acao === 'senha' && req.method === 'PUT') {
      const b = await lerJson(req);
      const tentativa = tentarSenhaAtual(`p${acesso.id}`, ip);
      if (tentativa.bloqueio) return enviar(res, 429, tentativa.bloqueio);
      const atual = (await pool.query('SELECT senha_hash FROM pacientes_acesso WHERE id = $1', [acesso.id])).rows[0];
      if (!(await conferirSenha(String(b.atual || ''), atual.senha_hash))) {
        const r = tentativa.falhou();
        return r.bloqueio ? enviar(res, 429, r.bloqueio) : enviar(res, 400, { erro: 'A senha atual não confere.' });
      }
      tentativa.ok();
      const erro = validarSenha(b.nova);
      if (erro) return enviar(res, 400, { erro });
      await pool.query('UPDATE pacientes_acesso SET senha_hash = $1 WHERE id = $2', [await hashSenha(b.nova), acesso.id]);
      await pool.query('DELETE FROM paciente_sessoes WHERE acesso_id = $1 AND id <> $2', [acesso.id, acesso.sessao]);
      return enviar(res, 200, { ok: true });
    }

    return enviar(res, 404, { erro: 'Não encontrado.' });
  });
}

// ---------- rotas da equipe: /api/pacientes/:id/portal[/convite] (dentro da conta) ----------
export async function apiPortalNutri(req, res, partes, { enviar, lerJson, dadosConsultorio }) {
  const pacienteId = Number(partes[2]);
  const p = (await query('SELECT id, nome, email, telefone FROM pacientes WHERE id = $1', [pacienteId])).rows[0]; // RLS: só da conta
  if (!p) return enviar(res, 404, { erro: 'Paciente não encontrado.' });
  const contaId = (await query('SELECT conta_atual() AS id')).rows[0].id;
  const atual = (await pool.query('SELECT * FROM pacientes_acesso WHERE paciente_id = $1 AND conta_id = $2', [pacienteId, contaId])).rows[0];
  const publico = (a) => (a ? {
    email: a.email, ativo: !!a.ativo, senha_criada: !!a.senha_hash, ultimo_acesso: a.ultimo_acesso,
    convite_valido_ate: a.senha_hash ? null : a.codigo_expira, compartilhar: lerCompartilhar(a.compartilhar),
  } : null);
  const opcoes = Object.fromEntries(Object.entries(COMPARTILHAR).map(([k, v]) => [k, v.rotulo]));

  const temPortal = await contaTemPortal(contaId);
  if (!partes[4] && req.method === 'GET') {
    return enviar(res, 200, { acesso: publico(atual), opcoes, padrao: lerCompartilhar('{}'), email_paciente: p.email || null, recurso: temPortal });
  }
  // sem o plano: dá para ver, desativar e remover acessos antigos, mas não convidar nem reativar
  const reativando = req.method === 'PUT' && atual && !atual.ativo;
  if (!temPortal && ((partes[4] === 'convite' && req.method === 'POST') || reativando)) {
    if (reativando) { const corpo = await lerJson(req); if (corpo.ativo) return enviar(res, 402, PORTAL_SEM_PLANO); req.corpoLido = corpo; } else return enviar(res, 402, PORTAL_SEM_PLANO);
  }

  // criar o acesso (ou gerar novo convite): devolve o link e, se pedido, manda por e-mail
  if (partes[4] === 'convite' && req.method === 'POST') {
    const b = await lerJson(req);
    const email = limparEmail(b.email || atual?.email || p.email);
    if (!emailValido(email)) return enviar(res, 400, { erro: 'Informe o e-mail do paciente.' });
    const compartilhar = JSON.stringify(b.compartilhar ? limparCompartilhar(b.compartilhar) : lerCompartilhar(atual?.compartilhar));
    const codigo = novoCodigo();
    try {
      await pool.query(`INSERT INTO pacientes_acesso (conta_id, paciente_id, email, compartilhar, codigo_hash, codigo_expira)
        VALUES ($1, $2, $3, $4, $5, LOCALTIMESTAMP(0) + make_interval(days => $6))
        ON CONFLICT (paciente_id) DO UPDATE SET email = excluded.email, compartilhar = excluded.compartilhar, ativo = 1,
          codigo_hash = excluded.codigo_hash, codigo_expira = excluded.codigo_expira`,
      [contaId, pacienteId, email, compartilhar, sha(codigo), DIAS_CONVITE]);
    } catch (e) {
      if (e.code === '23505') return enviar(res, 409, { erro: 'Este e-mail já é usado no acesso de outro paciente deste consultório. Use outro e-mail.' });
      throw e;
    }
    if (atual && atual.email.toLowerCase() !== email) await pool.query('DELETE FROM paciente_sessoes WHERE acesso_id = $1', [atual.id]);
    const base = enderecoDaConta(await slugDaConta(contaId));
    const link = `${base}/portal.html#codigo=${codigo}`;
    let emailEnviado = false, emailMotivo = null;
    if (b.enviar_email) {
      emailMotivo = await motivoSemEmailConvite(contaId, pacienteId);
      if (!emailMotivo) {
        const cons = await dadosConsultorio();
        try {
          await emailConvite({ email, nome: p.nome, consultorio: cons.nome_consultorio, nutricionista: cons.nutricionista, codigo, base });
          emailEnviado = true;
          await pool.query(`INSERT INTO emails_enviados (conta_id, paciente_id, tipo) VALUES ($1, $2, 'convite_portal')`, [contaId, pacienteId]);
        } catch (e) { console.error('Portal (convite):', e.message); emailMotivo = 'Não foi possível enviar o e-mail agora.'; }
      }
    }
    const novo = (await pool.query('SELECT * FROM pacientes_acesso WHERE paciente_id = $1', [pacienteId])).rows[0];
    return enviar(res, 200, { acesso: publico(novo), link, email_enviado: emailEnviado, email_motivo: emailMotivo, valido_dias: DIAS_CONVITE });
  }

  if (!atual) return enviar(res, 404, { erro: 'Este paciente ainda não tem acesso.' });

  if (!partes[4] && req.method === 'PUT') {
    const b = req.corpoLido || await lerJson(req);
    const compartilhar = b.compartilhar ? JSON.stringify(limparCompartilhar(b.compartilhar)) : atual.compartilhar;
    const ativo = b.ativo === undefined ? atual.ativo : (b.ativo ? 1 : 0);
    await pool.query('UPDATE pacientes_acesso SET compartilhar = $1, ativo = $2 WHERE id = $3', [compartilhar, ativo, atual.id]);
    if (!ativo) await pool.query('DELETE FROM paciente_sessoes WHERE acesso_id = $1', [atual.id]); // vale na hora
    return enviar(res, 200, { acesso: publico({ ...atual, compartilhar, ativo }) });
  }

  if (!partes[4] && req.method === 'DELETE') {
    await pool.query('DELETE FROM pacientes_acesso WHERE id = $1', [atual.id]);
    res.writeHead(204);
    return res.end();
  }

  return enviar(res, 405, { erro: 'Método não permitido.' });
}

// limpeza de sessões vencidas
setInterval(() => { pool.query('DELETE FROM paciente_sessoes WHERE expira_em < LOCALTIMESTAMP(0)').catch(() => {}); }, 6 * 3600000).unref();
