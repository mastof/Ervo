// Rotas do endereço próprio de cada consultório.
// Sem login: /api/publico/consultorio, /api/publico/logo, /api/tls/permitido, /api/auth/endereco, /api/auth/continuar
// Com login (dentro da conta): /api/endereco (ver e, para a responsável, trocar o endereço)
import { pool, comConta, query } from './db.js';
import {
  DOMINIO, subdominiosLigados, validarSlug, slugLivre, slugUnico, sugerirSlug,
  enderecoDaConta, enderecoPrincipal, contaDoHost, dominioPermitido, usarTransferencia, esquecerSlug,
} from './dominios.js';
import { bloqueado, registrarFalha, ipDe } from './auth.js';
import { temRecurso } from './assinatura.js';

// quem chama direto da própria máquina (o Caddy perguntando), e não um visitante passando pelo Caddy
const chamadaLocal = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) && !req.headers['x-forwarded-for'];
// limite de chamadas por IP (evita varrer quais endereços existem)
function excedeu(req, rotulo, limite) {
  const chave = `${rotulo}:${ipDe(req)}`;
  if (bloqueado(chave, limite, 15)) return true;
  registrarFalha(chave, 15);
  return false;
}

// rotas públicas; devolve null quando a rota não é deste módulo
export async function apiDominiosPublica(req, res, url, partes, { enviar, dadosConsultorio, lerLogo, criarSessao }) {
  const rota = `${req.method} /${partes.join('/')}`;

  // o Caddy pergunta antes de emitir o certificado de um subdomínio (só endereços que existem)
  if (rota === 'GET /api/tls/permitido') {
    if (!chamadaLocal(req)) { res.writeHead(404); return res.end(); } // só o Caddy, de dentro do servidor
    const ok = await dominioPermitido(url.searchParams.get('domain'));
    res.writeHead(ok ? 200 : 404); return res.end();
  }

  // identidade do consultório do endereço acessado (para as páginas de entrar e do portal)
  if (rota === 'GET /api/publico/consultorio') {
    if (excedeu(req, 'publico', 300)) return enviar(res, 429, { erro: 'Muitas solicitações. Aguarde alguns minutos.' });
    const conta = await contaDoHost(req);
    if (!conta) return enviar(res, 200, { subdominios: subdominiosLigados(), dominio: DOMINIO, principal: enderecoPrincipal() });
    if (conta.inexistente || !conta.ativo) return enviar(res, 404, { inexistente: true, principal: enderecoPrincipal() });
    const d = await comConta(conta.id, () => dadosConsultorio());
    const plano = (await pool.query('SELECT c.cortesia, pl.recursos FROM contas c LEFT JOIN planos_assinatura pl ON pl.id = c.plano_id WHERE c.id = $1', [conta.id])).rows[0];
    return enviar(res, 200, {
      subdominios: true, dominio: DOMINIO, principal: enderecoPrincipal(),
      consultorio: { nome: d.nome_consultorio || conta.nome, nutricionista: d.nutricionista || null, cor: d.cor || null, tem_logo: !!d.tem_logo, logo_versao: d.logo_versao || null, slug: conta.slug, portal: temRecurso(plano, 'portal') },
    });
  }
  if (rota === 'GET /api/publico/logo') {
    if (excedeu(req, 'logo', 300)) { res.writeHead(429); return res.end(); } // sem login: limite por endereço IP
    const conta = await contaDoHost(req);
    if (!conta || conta.inexistente || !conta.ativo) { res.writeHead(404); return res.end(); }
    return comConta(conta.id, () => lerLogo(req, res));
  }

  // cadastro: sugere/confere o endereço (só no endereço principal)
  if (rota === 'GET /api/auth/endereco') {
    if (!subdominiosLigados()) return enviar(res, 200, { subdominios: false });
    if (excedeu(req, 'endereco', 120)) return enviar(res, 429, { erro: 'Muitas consultas. Aguarde alguns minutos.' });
    const nome = url.searchParams.get('nome');
    if (nome != null) return enviar(res, 200, { sugestao: await slugUnico(nome) });
    const slug = String(url.searchParams.get('slug') || '').toLowerCase();
    const erro = validarSlug(slug);
    if (erro) return enviar(res, 200, { livre: false, erro });
    const livre = await slugLivre(slug);
    return enviar(res, 200, livre ? { livre: true } : { livre: false, erro: 'Este endereço já está em uso.', sugestao: await slugUnico(slug) });
  }

  // chegada no endereço do consultório depois do login no endereço principal (código de 1 minuto, uso único)
  if (rota === 'GET /api/auth/continuar') {
    const conta = await contaDoHost(req);
    const usuarioId = await usarTransferencia(url.searchParams.get('t'), req);
    const u = usuarioId && (await pool.query(`SELECT u.id, u.conta_id, c.slug FROM usuarios u JOIN contas c ON c.id = u.conta_id
      WHERE u.id = $1 AND u.ativo = 1 AND c.ativo = 1`, [usuarioId])).rows[0];
    if (!u || !conta || conta.inexistente || conta.id !== u.conta_id) {
      if (usuarioId) console.warn(`[passagem] recusada: usuário inativo ou de outra conta (host ${req.headers.host})`);
      res.writeHead(302, { Location: '/entrar.html' }); return res.end();
    }
    await criarSessao(res, u.id, req);
    res.writeHead(302, { Location: '/sistema' }); // a raiz do endereço do consultório é o site; o sistema fica em /sistema
    return res.end();
  }

  return null;
}

// com login, dentro da conta: ver o endereço; a responsável troca
export async function apiEndereco(req, res, { enviar, lerJson, usuario }) {
  const contaId = (await query('SELECT conta_atual() AS id')).rows[0].id;
  const atual = (await pool.query('SELECT slug, nome FROM contas WHERE id = $1', [contaId])).rows[0];
  const saida = (slug) => ({ subdominios: subdominiosLigados(), dominio: DOMINIO, slug, endereco: enderecoDaConta(slug), sugestao: sugerirSlug(atual.nome) });
  if (req.method === 'GET') return enviar(res, 200, saida(atual.slug));
  if (req.method === 'PUT') {
    if (!usuario?.permissoes?.admin) return enviar(res, 403, { erro: 'Só a nutricionista responsável pela conta muda o endereço.' });
    const slug = String((await lerJson(req)).slug || '').toLowerCase();
    const erro = validarSlug(slug);
    if (erro) return enviar(res, 400, { erro });
    if (slug === atual.slug) return enviar(res, 200, saida(slug));
    if (!(await slugLivre(slug, contaId))) return enviar(res, 409, { erro: 'Este endereço já está em uso. Escolha outro.' });
    try {
      await pool.query('UPDATE contas SET slug = $1 WHERE id = $2', [slug, contaId]);
    } catch (e) {
      if (e.code === '23505') return enviar(res, 409, { erro: 'Este endereço já está em uso. Escolha outro.' });
      throw e;
    }
    esquecerSlug(atual.slug); esquecerSlug(slug);
    return enviar(res, 200, saida(slug));
  }
  return enviar(res, 405, { erro: 'Método não permitido.' });
}
