// "Planos" dentro do sistema (menu da clínica): a responsável vê o plano e a situação da assinatura, escolhe
// Básico/Plus, mensal/anual, aplica um cupom e paga online pela Stripe (src/stripe.js): cartão com renovação
// automática ou Pix por período. Sem as chaves da Stripe no servidor, a escolha vale para o teste grátis e a
// cobrança é registrada no painel admin, como antes.
//   GET  /api/assinatura          → situação, plano atual, planos à venda, cupom aplicado, pagamento online
//   POST /api/assinatura/plano    → { plano_id, cupom? } escolhe sem pagar (teste grátis)
//   POST /api/assinatura/pagar    → { plano_id, forma: 'cartao'|'pix', cupom? } → { url } da página da Stripe
//   POST /api/assinatura/portal   → { url } do Portal do cliente da Stripe (cartão, faturas, cancelar)
//   POST /api/assinatura/trocar   → { plano_id } troca o plano de quem paga no cartão (subir cobra só a diferença já)
//   POST /api/assinatura/subir    → { plano_id } Pix só da diferença para subir no meio do período pago → { url }
//   POST /api/assinatura/previa   → { plano_id } quanto se paga agora ao trocar (texto da confirmação)
//   POST /api/assinatura/vagas    → { quantidade, previa? } vagas de nutricionista a mais no plano Clínica (total contratado)
// Tudo só para a responsável pela conta. Quem muda a situação depois do pagamento é o webhook (src/stripe.js).
import { pool, query } from './db.js';
import { situacaoDa, buscarCupom, aplicarCupom, descreverCupom, lerRecursos, cupomValeParaPlano, somarDiasIso, ehCortesia } from './assinatura.js';
import { bloqueado, registrarFalha, ipDe } from './auth.js';
import * as stripe from './stripe.js';
import { faseBeta } from './plataforma.js';

export const webhookStripe = stripe.webhook;

const SUPORTE = { whatsapp: process.env.SUPORTE_WHATSAPP || null, email: process.env.SUPORTE_EMAIL || null };
// enquanto não há pagamento online, só troca de plano quem ainda não pagou nada (teste, carência ou teste vencido)
const PODE_ESCOLHER = new Set(['teste', 'carencia', 'vencida']);
// plano aberto (so_contas vazio) ou restrito com esta conta na lista ($1 = id da conta)
const PLANO_DA_CONTA = "(so_contas = '[]' OR so_contas::jsonb @> to_jsonb($1::int))";

async function lerConta(contaId) {
  const { rows } = await pool.query(`SELECT c.id, c.nome, c.ativo, c.cortesia, c.teste_ate, c.pago_ate, c.cancelada_em, c.plano_id, c.cupom_id,
      c.stripe_cliente, c.stripe_assinatura, c.stripe_status, c.stripe_cancela_fim, c.stripe_checkout, c.plano_proximo, c.plano_proximo_em, pp.nome AS proximo_nome,
      pl.nome AS plano_nome, pl.preco AS plano_preco, pl.dias AS plano_dias, pl.max_usuarios AS plano_max, pl.recursos,
      c.nutris_extras, c.vagas_proximas, c.vagas_proximas_em, pl.nutris_inclusas AS plano_nutris_inclusas, pl.preco_nutri_extra AS plano_preco_nutri_extra, pl.secretarias_max AS plano_secretarias_max,
      cu.codigo AS cupom_codigo, cu.tipo AS cupom_tipo, cu.valor AS cupom_valor
    FROM contas c LEFT JOIN planos_assinatura pl ON pl.id = c.plano_id LEFT JOIN planos_assinatura pp ON pp.id = c.plano_proximo LEFT JOIN cupons cu ON cu.id = c.cupom_id
    WHERE c.id = $1`, [contaId]);
  return rows[0];
}

async function resposta(contaId) {
  const c = await lerConta(contaId);
  const sit = situacaoDa(c);
  const planos = (await pool.query(`SELECT id, nome, preco, dias, max_usuarios, descricao, recursos, nutris_inclusas, preco_nutri_extra, secretarias_max
    FROM planos_assinatura WHERE ativo = 1 AND ${PLANO_DA_CONTA} ORDER BY ordem, dias, id`, [contaId])).rows.map((p) => ({ ...p, recursos: lerRecursos(p.recursos) }));
  const pagou = !!c.pago_ate; // sem pagamento online, quem já pagou troca de plano com o suporte
  // pagamento online: chaves no servidor e a Stripe já liberou cartão e/ou Pix nesta conta (análise concluída)
  const formas = await stripe.formasAtivas();
  const online = stripe.stripeLigado() && (formas.cartao || formas.pix);
  const noCartao = !!c.stripe_assinatura;
  return {
    situacao: sit,
    plano_atual: c.plano_id ? { id: c.plano_id, nome: c.plano_nome, preco: c.plano_preco, dias: c.plano_dias, max_usuarios: c.plano_max } : null,
    // plano já pago que entra depois: em = data (Pix pago durante outro período) ou null (na primeira cobrança do cartão)
    plano_proximo: c.plano_proximo ? { id: c.plano_proximo, nome: c.proximo_nome, em: c.plano_proximo_em } : null,
    // cupom guardado só aparece enquanto ainda vale (desconto é da PRIMEIRA cobrança): depois do primeiro pagamento a
    // tela não mostra mais nem calcula o desconto (antes o 99TESTE "voltava" em todo plano escolhido)
    cupom: c.cupom_id && !(await pool.query('SELECT 1 FROM assinatura_pagamentos WHERE conta_id = $1 LIMIT 1', [contaId])).rowCount
      ? { codigo: c.cupom_codigo, tipo: c.cupom_tipo, valor: c.cupom_valor, beneficio: descreverCupom({ tipo: c.cupom_tipo, valor: c.cupom_valor }) } : null,
    planos,
    pode_escolher: !ehCortesia(c) && !pagou && !noCartao && PODE_ESCOLHER.has(sit.situacao),
    pagamento_online: online,
    formas: { cartao: online && formas.cartao, pix: online && formas.pix },
    // pagar: quem não tem a renovação automática no cartão (Pix renova pagando de novo); trocar: quem tem
    // fase BETA: gratuito para testes, sem pagamento novo (quem já paga segue normal)
    beta: faseBeta(),
    // fase BETA (decisão do usuário em 16/10/2026): continua gratuita e sem vencimento, mas quem quiser já pode pagar
    pode_pagar: online && !ehCortesia(c) && !!c.ativo && !noCartao,
    pode_trocar: stripe.stripeLigado() && noCartao && ['trialing', 'active', 'past_due'].includes(c.stripe_status),
    // assinar no cartão agora: a primeira cobrança é no fim do que já vale (teste grátis ou período pago), como em
    // stripe.criarPagamento (a Stripe pede pelo menos 48 h); null = cobra ao assinar
    primeira_cobranca_cartao: (() => { const ate = [c.teste_ate, c.pago_ate].filter(Boolean).sort().pop(); return ate && ate > somarDiasIso(hojeBR(), 2) ? ate : null; })(),
    cartao: noCartao ? { status: c.stripe_status, cancela_no_fim: !!c.stripe_cancela_fim } : null,
    portal: stripe.stripeLigado() && !!c.stripe_cliente, // já pagou alguma vez: faturas e recibos no Portal da Stripe
    // Pix no meio do período pago: quanto custa SUBIR para cada plano mais caro agora (só a diferença dos dias que faltam)
    diferencas: online && formas.pix && !noCartao && !ehCortesia(c) ? Object.fromEntries(planos.map((p) => [p.id, diferencaPix(c, p)]).filter(([, v]) => v)) : {},
    vagas: await resumoVagas(c, { online, formas }),
    suporte: SUPORTE,
  };
}

// ---------- vagas de nutricionista a mais (plano Clínica; regra das vagas em src/vagas.js) ----------
// contas.nutris_extras = vagas PAGAS (valem agora); vagas_proximas = o que vale a partir de vagas_proximas_em (redução
// pedida no meio do período pago). Só mudam com pagamento, na fase BETA (que nem precisa delas) ou pelo admin.
const planoDaConta = (c) => ({ id: c.plano_id, nome: c.plano_nome, preco: c.plano_preco, dias: c.plano_dias,
  nutris_inclusas: c.plano_nutris_inclusas, preco_nutri_extra: c.plano_preco_nutri_extra });
// vagas cobradas na próxima cobrança do `plano` (pagar/renovar/trocar): as da conta, só se ela já está num plano com vaga
const vagasACobrar = (c, plano) => (plano.nutris_inclusas != null && c.plano_nutris_inclusas != null ? (c.vagas_proximas ?? c.nutris_extras ?? 0) : 0);
// vagas cobradas num pagamento/troca: as pedidas na tela (card do plano) ou as da conta. Na fase BETA a vaga é
// liberada sem custo (o usuário ligou só o pagamento do plano), então nada de vaga é cobrado.
const vagasCobradas = (c, plano, pedidas = null) => (faseBeta() || plano.nutris_inclusas == null ? 0 : pedidas ?? vagasACobrar(c, plano));
// { vagas } opcional no corpo: total de vagas a mais (0 a 50). undefined = não veio; null = inválido
const lerVagasPedidas = (b) => (b.vagas === undefined || b.vagas === null || b.vagas === '' ? undefined
  : Number.isInteger(Number(b.vagas)) && Number(b.vagas) >= 0 && Number(b.vagas) <= 50 ? Number(b.vagas) : null);
async function equipeAtiva(contaId) {
  return (await pool.query(`SELECT COUNT(*)::int AS n, COUNT(*) FILTER (WHERE papel IN ('dono', 'nutricionista'))::int AS nutris,
    COUNT(*) FILTER (WHERE papel = 'secretaria')::int AS secretarias FROM usuarios WHERE conta_id = $1 AND ativo = 1`, [contaId])).rows[0];
}
async function resumoVagas(c, { online, formas }) {
  if (c.plano_nutris_inclusas == null) return null;
  const eq = await equipeAtiva(c.id);
  const plano = planoDaConta(c);
  return {
    inclusas: c.plano_nutris_inclusas, extras: c.nutris_extras || 0, nutris: eq.nutris,
    proximas: c.vagas_proximas, proximas_em: c.vagas_proximas_em,
    secretarias: eq.secretarias, secretarias_max: c.plano_secretarias_max,
    preco_mes: c.plano_preco_nutri_extra != null ? Number(c.plano_preco_nutri_extra) : null,
    preco_periodo: await stripe.valorVaga(plano), periodo: Number(c.plano_dias) >= 360 ? 'ano' : 'mês',
    // fase BETA: vaga liberada sem custo (não se contrata); cortesia: combina com o suporte
    // no cartão: pela Stripe; no Pix com período pago: um Pix das vagas novas; sem período pago: valem já e vão na 1ª cobrança
    pode_contratar: !faseBeta() && !ehCortesia(c) && !!c.ativo
      && (c.stripe_assinatura ? stripe.stripeLigado() : c.pago_ate && c.pago_ate >= hojeBR() ? !!(online && formas?.pix) : true),
  };
}

// Pix das vagas novas no meio do período pago: (vagas a mais) × preço por dia da vaga × dias que faltam (contando
// hoje, até o fim do período atual), arredondado para cima em centavos. Abaixo de R$ 0,50, sai sem cobrança.
async function vagasPix(c, plano, aMais) {
  const hoje = hojeBR();
  const fim = c.plano_proximo_em && c.plano_proximo_em > hoje ? somarDiasIso(c.plano_proximo_em, -1) : c.pago_ate;
  const dias = diasEntre(hoje, fim) + 1;
  const porDia = (await stripe.valorVaga(plano)) / Math.max(1, Number(plano.dias));
  const valor = Math.ceil(aMais * porDia * dias * 100 - 1e-6) / 100;
  return { valor, dias, ate: fim, gratis: valor < 0.5 };
}
// endereço de volta da Stripe: o mesmo pelo qual a pessoa entrou (endereço próprio do consultório ou o principal)
const origemDe = (req) => {
  const host = String(req.headers.host || '');
  return /^[a-z0-9.-]+(:\d+)?$/i.test(host) ? `${/^(localhost|127\.0\.0\.1)(:\d+)?$|\.localhost(:\d+)?$/i.test(host) ? 'http' : 'https'}://${host}` : stripe.enderecoBase();
};
// o plano novo precisa caber a equipe que já existe. Plano com vagas de nutricionista (Clínica): nutricionistas até as
// incluídas + as vagas a mais que seguem com a conta (extras), secretárias até o teto; na fase BETA a vaga de
// nutricionista não conta. Os outros planos: um limite único de acessos.
async function cabeEquipe(plano, contaId, extras = 0) {
  const eq = await equipeAtiva(contaId);
  if (plano.nutris_inclusas != null) {
    const max = plano.nutris_inclusas + extras;
    if (eq.nutris > max && !faseBeta()) {
      return `O plano ${plano.nome} tem ${max} ${max === 1 ? 'vaga' : 'vagas'} de nutricionista e a sua conta tem ${eq.nutris} ativas. Suspenda alguém em Equipe ou contrate mais vagas depois de trocar.`;
    }
    if (plano.secretarias_max != null && eq.secretarias > plano.secretarias_max) {
      return `O plano ${plano.nome} permite até ${plano.secretarias_max} ${plano.secretarias_max === 1 ? 'secretária ativa' : 'secretárias ativas'} e a sua conta tem ${eq.secretarias}. Suspenda alguém em Equipe ou escolha outro plano.`;
    }
    return null;
  }
  if (!plano.max_usuarios) return null;
  return eq.n > plano.max_usuarios
    ? `O plano ${plano.nome} permite até ${plano.max_usuarios} ${plano.max_usuarios === 1 ? 'acesso' : 'acessos'} e a sua conta tem ${eq.n} ativos. Suspenda alguém em Equipe ou escolha outro plano.`
    : null;
}
const ERRO_STRIPE = 'Não foi possível falar com a Stripe agora. Tente de novo em instantes.';
// tentativas de cupom (por conta e por IP): sem isso, dava para testar códigos em sequência até achar um que existe
function limiteCupom(req, contaId) {
  const chaves = [[`cupom:conta:${contaId}`, 10], [`cupom:ip:${ipDe(req)}`, 30]]; // 15 min; o IP pode ser de muitas contas
  return { esgotado: chaves.some(([k, n]) => bloqueado(k, n, 15)), errou: () => chaves.forEach(([k]) => registrarFalha(k, 15)) };
}
const ERRO_CUPOM_LIMITE = 'Muitas tentativas de cupom. Aguarde alguns minutos e tente de novo.';

// ---------- subir de plano pagando só a diferença ----------
// subir ou descer: pelo preço por dia; trocar mensal ↔ anual conta como subir (no cartão, a Stripe cobra já a diferença)
const precoPorDia = (p) => Number(p.preco) / Math.max(1, Number(p.dias));
const intervaloDe = (dias) => (Number(dias) >= 360 ? 'ano' : 'mes');
const estaSubindo = (atual, novo) => !atual?.preco || intervaloDe(atual.dias) !== intervaloDe(novo.dias) || precoPorDia(novo) > precoPorDia(atual) + 1e-9;
const hojeBR = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const diasEntre = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
const reais = (v) => `R$ ${Number(v).toFixed(2).replace('.', ',')}`;
const dataBR = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');
// Pix: quanto custa SUBIR no meio de um período pago = (preço por dia do novo − do atual) × dias que faltam (contando
// hoje, até o fim do período atual; um período seguinte já comprado com outro plano não entra), arredondado para cima
// em centavos. O pago_ate não muda. Abaixo de R$ 0,50 (mínimo da Stripe) a troca sai sem cobrança (gratis).
// null = não se aplica: sem período pago, assinatura no cartão, mesmo plano, mesmo nome (só mensal ↔ anual) ou mais barato.
export function diferencaPix(c, novo) {
  const hoje = hojeBR();
  if (!c.pago_ate || c.pago_ate < hoje || c.stripe_assinatura || !c.plano_preco || !c.plano_dias) return null;
  if (novo.id === c.plano_id || novo.nome === c.plano_nome) return null;
  const fim = c.plano_proximo_em && c.plano_proximo_em > hoje ? somarDiasIso(c.plano_proximo_em, -1) : c.pago_ate;
  const dias = diasEntre(hoje, fim) + 1;
  const porDia = precoPorDia(novo) - precoPorDia({ preco: c.plano_preco, dias: c.plano_dias });
  if (dias < 1 || porDia <= 1e-9) return null;
  const valor = Math.ceil(porDia * dias * 100 - 1e-6) / 100;
  return { valor, dias, ate: fim, gratis: valor < 0.5 };
}

// texto da confirmação na tela Planos: quanto se paga AGORA ao trocar para `plano` (o mesmo cálculo de /subir e /trocar)
async function previaDaTroca(c, plano, vagas = vagasCobradas(c, plano)) {
  if (c.stripe_assinatura) {
    if (!estaSubindo(c.plano_id ? { preco: c.plano_preco, dias: c.plano_dias } : null, plano)) {
      return { cobra_agora: 0, mensagem: `Sem cobrança agora: o plano ${plano.nome} vale a partir da próxima renovação do cartão${c.pago_ate ? ` (${dataBR(somarDiasIso(c.pago_ate, 1))})` : ''}.` };
    }
    try {
      const p = await stripe.previaTrocaCartao(c, plano, { vagas });
      if (p.status === 'trialing') {
        return { cobra_agora: 0, mensagem: c.pago_ate && c.pago_ate >= hojeBR() ? `Sem cobrança agora: o plano ${plano.nome} entra na primeira cobrança do cartão.` : `Sem cobrança: no teste grátis o plano ${plano.nome} vale já.` };
      }
      return { cobra_agora: p.centavos / 100, mensagem: p.centavos > 0 ? `Você paga agora ${reais(p.centavos / 100)} no cartão: só a diferença proporcional até a próxima renovação.` : `Sem cobrança agora: o plano ${plano.nome} vale já.` };
    } catch (e) {
      // sem a prévia da Stripe (chave sem permissão, Stripe fora): estimativa pela mesma conta do Pix
      console.error(`Stripe (prévia da troca, conta ${c.id}): ${e.message}`);
      const est = diferencaPix({ ...c, stripe_assinatura: null, plano_nome: null }, plano);
      return { cobra_agora: est?.valor ?? null, estimativa: true,
        mensagem: est ? `Você paga agora cerca de ${reais(est.valor)} no cartão (diferença proporcional a ${est.dias} dias).` : 'A Stripe cobra agora só a diferença proporcional até a próxima renovação.' };
    }
  }
  const dif = diferencaPix(c, plano);
  if (!dif) return { cobra_agora: null, mensagem: null };
  return { cobra_agora: dif.gratis ? 0 : dif.valor, dias: dif.dias,
    mensagem: dif.gratis ? `A diferença dá menos de R$ 0,50: a troca para ${plano.nome} sai sem cobrança.`
      : `Você paga agora ${reais(dif.valor)} no Pix (diferença proporcional a ${dif.dias} dias). O vencimento continua em ${dataBR(c.pago_ate)}.` };
}

export async function apiAssinatura(req, res, partes, { enviar, lerJson, usuario }) {
  if (!partes[2] && req.method === 'GET') return enviar(res, 200, await resposta(usuario.conta_id));

  if (partes[2] === 'plano' && req.method === 'POST') {
    if (!usuario.permissoes?.admin) return enviar(res, 403, { erro: 'Só a nutricionista responsável pela conta escolhe o plano.' });
    const atual = await resposta(usuario.conta_id);
    if (!atual.pode_escolher) {
      return enviar(res, 409, { erro: atual.cartao ? 'Com a assinatura no cartão, troque o plano em "Trocar de plano".'
        : atual.pagamento_online ? 'Com a assinatura já paga, escolha o plano e pague o próximo período (cartão ou Pix).' : 'Para trocar de plano com a assinatura já paga, fale com o suporte.' });
    }
    const b = await lerJson(req);
    const plano = atual.planos.find((p) => p.id === Number(b.plano_id));
    if (!plano) return enviar(res, 400, { erro: 'Escolha um dos planos disponíveis.' });
    // o plano novo precisa caber a equipe que já existe (as vagas a mais seguem só entre planos com vaga)
    const c0 = await lerConta(usuario.conta_id);
    const naoCabe = await cabeEquipe(plano, usuario.conta_id, vagasACobrar(c0, plano));
    if (naoCabe) return enviar(res, 409, { erro: naoCabe });
    // cupom: conferido e aplicado antes de trocar o plano (se for inválido, nada muda)
    const codigo = String(b.cupom || '').trim();
    if (codigo) {
      const limite = limiteCupom(req, usuario.conta_id);
      if (limite.esgotado) return enviar(res, 429, { erro: ERRO_CUPOM_LIMITE });
      const { cupom, erro } = await buscarCupom(codigo, usuario.conta_id, { planoId: plano.id });
      if (erro) { limite.errou(); return enviar(res, 400, { erro }); }
      if (!(await aplicarCupom(cupom, usuario.conta_id))) { limite.errou(); return enviar(res, 400, { erro: 'Este cupom não pode mais ser usado nesta conta.' }); }
    }
    await query('UPDATE contas SET plano_id = $1 WHERE id = $2', [plano.id, usuario.conta_id]);
    return enviar(res, 200, await resposta(usuario.conta_id));
  }

  // ---------- pagamento online (Stripe) ----------
  if (['pagar', 'portal', 'trocar', 'subir', 'previa'].includes(partes[2]) && req.method === 'POST') {
    if (!usuario.permissoes?.admin) return enviar(res, 403, { erro: 'Só a nutricionista responsável pela conta cuida do pagamento.' });
    if (!stripe.stripeLigado()) return enviar(res, 409, { erro: 'O pagamento online ainda não está ligado. Fale com o suporte para pagar.' });
    // cada clique abre uma sessão na Stripe: até 12 a cada 10 minutos por conta
    const chave = `stripe:${usuario.conta_id}`;
    if (bloqueado(chave, 12, 10)) return enviar(res, 429, { erro: 'Muitas tentativas seguidas. Aguarde alguns minutos.' });
    registrarFalha(chave, 10);
    const atual = await resposta(usuario.conta_id);
    const conta = await lerConta(usuario.conta_id);
    try {
      if (partes[2] === 'portal') {
        if (!conta.stripe_cliente) return enviar(res, 409, { erro: 'Ainda não há pagamentos online nesta conta.' });
        return enviar(res, 200, { url: await stripe.criarPortal(conta, origemDe(req)) });
      }
      const b = await lerJson(req);
      const plano = (await pool.query(`SELECT * FROM planos_assinatura WHERE id = $2 AND ativo = 1 AND ${PLANO_DA_CONTA}`, [usuario.conta_id, Number(b.plano_id) || 0])).rows[0];
      if (!plano) return enviar(res, 400, { erro: 'Escolha um dos planos disponíveis.' });
      if (partes[2] === 'pagar' && !['cartao', 'pix'].includes(b.forma)) return enviar(res, 400, { erro: 'Escolha cartão ou Pix.' });
      const pedidas = lerVagasPedidas(b);
      if (pedidas === null) return enviar(res, 400, { erro: 'Informe quantas vagas de nutricionista a mais (de 0 a 50).' });
      const vagas = vagasCobradas(conta, plano, pedidas);
      const semVaga = await cabeEquipe(plano, usuario.conta_id, pedidas ?? vagasACobrar(conta, plano));
      if (semVaga) return enviar(res, 409, { erro: semVaga });

      // quanto se paga agora ao trocar para este plano (texto da confirmação na tela)
      if (partes[2] === 'previa') return enviar(res, 200, await previaDaTroca(conta, plano, vagas));

      // Pix no meio do período pago: sobe pagando só a diferença dos dias que faltam (o vencimento não muda)
      if (partes[2] === 'subir') {
        if (conta.stripe_assinatura) return enviar(res, 409, { erro: 'Quem paga no cartão troca o plano em "Trocar de plano".' });
        if (!atual.formas?.pix) return enviar(res, 409, { erro: 'O Pix ainda está sendo liberado pela Stripe. Volte em breve.' });
        const dif = diferencaPix(conta, plano);
        if (!dif) return enviar(res, 409, { erro: 'Pagar só a diferença vale para subir a um plano mais caro no meio de um período já pago no Pix.' });
        if (dif.gratis) {
          await query(`UPDATE contas SET plano_id = $1, plano_proximo = CASE WHEN plano_proximo = $1 THEN NULL ELSE plano_proximo END,
            plano_proximo_em = CASE WHEN plano_proximo = $1 THEN NULL ELSE plano_proximo_em END WHERE id = $2`, [plano.id, usuario.conta_id]);
          return enviar(res, 200, { ...(await resposta(usuario.conta_id)), aviso: `Plano trocado para ${plano.nome}, sem cobrança (a diferença dava menos de R$ 0,50).` });
        }
        return enviar(res, 200, { url: await stripe.criarPagamento({ conta, plano, forma: 'pix', email: usuario.email, cupom: null, origem: origemDe(req), diferenca: dif }) });
      }

      if (partes[2] === 'trocar') {
        if (!atual.pode_trocar) return enviar(res, 409, { erro: 'A troca por aqui é para quem paga no cartão. Para pagar com Pix, escolha o plano e pague.' });
        // o plano novo só vale quando estiver pago (src/stripe.js › trocarPlanoCartao): subir cobra só a diferença já;
        // descer não cobra nada e vale na próxima renovação
        const subindo = estaSubindo(conta.plano_id ? { preco: conta.plano_preco, dias: conta.plano_dias } : null, plano);
        const r = await stripe.trocarPlanoCartao(conta, plano, { subindo, vagas });
        if (r.recusado) return enviar(res, 402, { erro: 'O cartão não aprovou a cobrança da diferença, então nada mudou. Confira o cartão em "Cartão, faturas e cancelamento" e tente de novo.' });
        if (r.agora || plano.id === conta.plano_id) {
          await query('UPDATE contas SET plano_id = $1, plano_proximo = NULL, plano_proximo_em = NULL WHERE id = $2', [plano.id, usuario.conta_id]);
          // vagas pedidas na troca que já vale (paga agora, ou sem cobrança no teste): valem já
          if (pedidas !== undefined && vagas === pedidas && plano.nutris_inclusas != null) await query('UPDATE contas SET nutris_extras = $1, vagas_proximas = NULL, vagas_proximas_em = NULL WHERE id = $2', [vagas, usuario.conta_id]);
          return enviar(res, 200, await resposta(usuario.conta_id));
        }
        await query('UPDATE contas SET plano_proximo = $1, plano_proximo_em = NULL WHERE id = $2', [plano.id, usuario.conta_id]);
        return enviar(res, 200, { ...(await resposta(usuario.conta_id)),
          aviso: subindo ? `O plano ${plano.nome} entra na primeira cobrança do cartão, quando acabar o período que já está pago.`
            : `O plano ${plano.nome} vale a partir da próxima renovação do cartão. Nada é cobrado agora.` });
      }

      // pagar
      if (!atual.pagamento_online && !ehCortesia(conta)) return enviar(res, 409, { erro: 'A Stripe ainda está liberando os pagamentos online. Volte em breve.' });
      if (atual.pode_pagar && !atual.formas[b.forma]) {
        return enviar(res, 409, { erro: b.forma === 'pix' ? 'O Pix ainda está sendo liberado pela Stripe. Tente o cartão, ou volte em breve.' : 'O cartão ainda está sendo liberado pela Stripe. Tente o Pix, ou volte em breve.' });
      }
      if (!atual.pode_pagar) {
        return enviar(res, 409, { erro: ehCortesia(conta) ? 'Sua conta é cortesia: não há o que pagar.' : 'Esta conta já paga no cartão com renovação automática. Para trocar de plano, use "Trocar de plano".' });
      }
      const codigo = String(b.cupom || '').trim();
      if (codigo) {
        const limite = limiteCupom(req, usuario.conta_id);
        if (limite.esgotado) return enviar(res, 429, { erro: ERRO_CUPOM_LIMITE });
        const { cupom, erro } = await buscarCupom(codigo, usuario.conta_id, { planoId: plano.id });
        if (erro) { limite.errou(); return enviar(res, 400, { erro }); }
        if (!(await aplicarCupom(cupom, usuario.conta_id))) { limite.errou(); return enviar(res, 400, { erro: 'Este cupom não pode mais ser usado nesta conta.' }); }
      }
      // desconto do cupom só na primeira cobrança da conta
      const contaAtualizada = await lerConta(usuario.conta_id);
      const primeira = !(await pool.query('SELECT 1 FROM assinatura_pagamentos WHERE conta_id = $1 LIMIT 1', [usuario.conta_id])).rowCount;
      const guardado = primeira && contaAtualizada.cupom_id ? (await pool.query('SELECT * FROM cupons WHERE id = $1', [contaAtualizada.cupom_id])).rows[0] : null;
      // regra de planos do cupom: um desconto guardado no cadastro só vale se for para este plano
      const cupom = guardado && cupomValeParaPlano(guardado, plano.id) ? guardado : null;
      const url = await stripe.criarPagamento({ conta: contaAtualizada, plano, forma: b.forma, email: usuario.email, cupom, origem: origemDe(req), vagas: vagasCobradas(contaAtualizada, plano, pedidas) });
      return enviar(res, 200, { url });
    } catch (e) {
      if (e.amigavel) return enviar(res, 400, { erro: e.message });
      console.error(`Stripe (${partes[2]}, conta ${usuario.conta_id}): ${e.message}`);
      return enviar(res, 502, { erro: ERRO_STRIPE });
    }
  }

  // ---------- vagas de nutricionista a mais (plano Clínica) ----------
  // quantidade = total de vagas a mais que a conta quer. Aumentar cobra só o proporcional até a renovação (cartão: a
  // Stripe na hora; Pix com período pago: um Pix das vagas novas); sem período pago, valem já e vão na 1ª cobrança.
  // Diminuir não cobra nem devolve: as vagas pagas seguem até o fim do período. previa: true só devolve o texto.
  if (partes[2] === 'vagas' && req.method === 'POST') {
    if (!usuario.permissoes?.admin) return enviar(res, 403, { erro: 'Só a nutricionista responsável pela conta contrata vagas.' });
    if (faseBeta()) return enviar(res, 409, { erro: 'Por enquanto as vagas de nutricionista são liberadas sem custo: é só adicionar a pessoa em Equipe.' });
    const b = await lerJson(req);
    const quantidade = Number(b.quantidade);
    if (!Number.isInteger(quantidade) || quantidade < 0 || quantidade > 50) return enviar(res, 400, { erro: 'Informe quantas vagas a mais (de 0 a 50).' });
    if (!b.previa) {
      const chave = `stripe:${usuario.conta_id}`;
      if (bloqueado(chave, 12, 10)) return enviar(res, 429, { erro: 'Muitas tentativas seguidas. Aguarde alguns minutos.' });
      registrarFalha(chave, 10);
    }
    const c = await lerConta(usuario.conta_id);
    if (ehCortesia(c)) return enviar(res, 409, { erro: 'Sua conta é cortesia: as vagas são combinadas com o suporte.' });
    if (c.plano_nutris_inclusas == null) return enviar(res, 409, { erro: 'O seu plano não tem vagas de nutricionista a mais: elas são do plano Clínica.' });
    const plano = (await pool.query('SELECT * FROM planos_assinatura WHERE id = $1', [c.plano_id])).rows[0];
    const preco = await stripe.valorVaga(plano);
    if (preco == null) return enviar(res, 409, { erro: 'O plano ainda não tem o preço da vaga. Fale com o suporte.' });
    const pagas = c.nutris_extras || 0;
    const eq = await equipeAtiva(c.id);
    if (quantidade < pagas && eq.nutris > c.plano_nutris_inclusas + quantidade) {
      return enviar(res, 409, { erro: `A conta tem ${eq.nutris} nutricionistas ativas e, com ${quantidade} ${quantidade === 1 ? 'vaga' : 'vagas'} a mais, cabem ${c.plano_nutris_inclusas + quantidade}. Suspenda alguém em Equipe antes de reduzir.` });
    }
    const tot = (n) => `${n} ${n === 1 ? 'vaga' : 'vagas'} a mais`;
    const periodo = Number(plano.dias) >= 360 ? 'ano' : 'mês';
    const pagoRodando = !!(c.pago_ate && c.pago_ate >= hojeBR());
    const noCartao = !!c.stripe_assinatura;
    if (noCartao && !stripe.stripeLigado()) return enviar(res, 409, { erro: 'O pagamento online ainda não está ligado. Fale com o suporte.' });
    const pronto = async (aviso) => enviar(res, 200, { ...(await resposta(usuario.conta_id)), aviso });
    const previa = (cobra, mensagem) => enviar(res, 200, { cobra_agora: cobra, mensagem });
    const valerJa = (n) => query('UPDATE contas SET nutris_extras = $1, vagas_proximas = NULL, vagas_proximas_em = NULL WHERE id = $2', [n, c.id]);
    try {
      if (quantidade === pagas && c.vagas_proximas == null) return b.previa ? previa(0, 'Nada muda.') : pronto('Nada mudou.');

      // DIMINUIR: sem cobrança nem devolução; com período pago, as vagas pagas seguem até o fim dele
      if (quantidade < pagas) {
        const msg = pagoRodando ? `Sem cobrança nem devolução: você fica com ${tot(pagas)} até ${dataBR(c.pago_ate)} e passa a ${tot(quantidade)} na renovação.`
          : `Pronto: ${quantidade ? tot(quantidade) : 'sem vagas a mais'}.`;
        if (b.previa) return previa(0, msg);
        if (noCartao) await stripe.mudarVagasCartao(c, plano, quantidade, { aumentando: false });
        if (pagoRodando) await query('UPDATE contas SET vagas_proximas = $1, vagas_proximas_em = $2 WHERE id = $3', [quantidade, somarDiasIso(c.pago_ate, 1), c.id]);
        else await valerJa(quantidade);
        return pronto(msg);
      }
      // de volta às vagas que já estão pagas: só desfaz a redução pedida antes
      if (quantidade === pagas) {
        if (b.previa) return previa(0, `Sem cobrança: você continua com ${tot(pagas)}.`);
        if (noCartao) await stripe.mudarVagasCartao(c, plano, pagas, { aumentando: false });
        await valerJa(pagas);
        return pronto(`Pronto: você continua com ${tot(pagas)}.`);
      }

      // AUMENTAR
      const aMais = quantidade - pagas;
      const novas = `${aMais} ${aMais === 1 ? 'vaga nova' : 'vagas novas'}`;
      // sem período pago (teste grátis, também no cartão): valem já e entram na primeira cobrança
      if (!pagoRodando && !(noCartao && c.stripe_status !== 'trialing')) {
        const msg = `Sem cobrança agora: as vagas entram na primeira cobrança (${reais(preco)} por vaga a cada ${periodo}).`;
        if (b.previa) return previa(0, msg);
        if (noCartao) await stripe.mudarVagasCartao(c, plano, quantidade, { aumentando: false });
        await valerJa(quantidade);
        return pronto(`Pronto: ${tot(quantidade)}. ${msg}`);
      }
      if (noCartao) {
        // cartão que só começa depois de um período pago no Pix: a primeira fatura é que traria as vagas
        if (c.stripe_status === 'trialing') return enviar(res, 409, { erro: 'O cartão começa a cobrar quando acabar o período já pago no Pix. Contrate as vagas depois disso, ou fale com o suporte.' });
        if (b.previa) {
          try {
            const p = await stripe.previaVagasCartao(c, plano, quantidade);
            return previa(p.centavos / 100, p.centavos > 0 ? `Você paga agora ${reais(p.centavos / 100)} no cartão pelas ${novas} até a renovação. Depois, ${reais(preco)} por vaga a cada ${periodo}.`
              : `Sem cobrança agora. Depois, ${reais(preco)} por vaga a cada ${periodo}.`);
          } catch (e) {
            console.error(`Stripe (prévia das vagas, conta ${c.id}): ${e.message}`);
            return previa(null, `A Stripe cobra agora só o proporcional das ${novas} até a renovação. Depois, ${reais(preco)} por vaga a cada ${periodo}.`);
          }
        }
        // uma redução pedida antes volta primeiro ao que está pago (senão a Stripe cobraria de novo vagas já pagas)
        if (c.vagas_proximas != null) await stripe.mudarVagasCartao(c, plano, pagas, { aumentando: false });
        const r = await stripe.mudarVagasCartao(c, plano, quantidade, { aumentando: true });
        if (r.recusado) return enviar(res, 402, { erro: 'O cartão não aprovou a cobrança das vagas, então nada mudou. Confira o cartão em "Cartão, faturas e cancelamento" e tente de novo.' });
        await valerJa(quantidade);
        return pronto(`Pronto: ${tot(quantidade)}. O proporcional até a renovação foi cobrado no cartão.`);
      }
      // Pix com período pago: um Pix só das vagas novas até o fim do período (a renovação já vem com elas)
      const formas = await stripe.formasAtivas();
      if (!stripe.stripeLigado() || !formas.pix) return enviar(res, 409, { erro: 'O Pix ainda está sendo liberado pela Stripe. Volte em breve.' });
      const dif = await vagasPix(c, plano, aMais);
      const msg = dif.gratis ? 'A diferença dá menos de R$ 0,50: as vagas novas saem sem cobrança até a renovação.'
        : `Você paga agora ${reais(dif.valor)} no Pix pelas ${novas} até ${dataBR(dif.ate)} (${dif.dias} dias). Na renovação, ${reais(preco)} por vaga a cada ${periodo}.`;
      if (b.previa) return previa(dif.gratis ? 0 : dif.valor, msg);
      if (dif.gratis) { await valerJa(quantidade); return pronto(`Pronto: ${tot(quantidade)}. ${msg}`); }
      return enviar(res, 200, { url: await stripe.criarPagamento({ conta: c, plano, forma: 'pix', email: usuario.email, cupom: null, origem: origemDe(req), vagasPix: { quantidade, valor: dif.valor, dias: dif.dias } }) });
    } catch (e) {
      if (e.amigavel) return enviar(res, 400, { erro: e.message });
      console.error(`Stripe (vagas, conta ${usuario.conta_id}): ${e.message}`);
      return enviar(res, 502, { erro: ERRO_STRIPE });
    }
  }

  return enviar(res, 405, { erro: 'Método não permitido.' });
}
