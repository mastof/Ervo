// Pagamento online pela Stripe: cartão como assinatura recorrente (Stripe Billing) e Pix avulso por período.
// A nutricionista paga na página da própria Stripe (Checkout hospedado) e cuida do cartão e das faturas no Portal do
// cliente da Stripe: o Ervo não vê nem guarda dados de cartão, e o CSP das páginas não muda (é só um redirecionamento).
// Quem muda a conta (pago_ate, plano, situação) é SÓ o webhook assinado (POST /api/stripe/webhook), nunca a volta
// do navegador para o success_url (que qualquer um abre à mão).
//   Cartão: a Stripe renova sozinha. No teste grátis (ou com período já pago no Pix) só cobra quando ele acabar.
//   Pix: paga os dias do plano de uma vez (contas Stripe no Brasil não têm Pix Automático); antes de vencer, e-mail.
// Variáveis (só no .env do servidor, nunca no código): STRIPE_SECRET_KEY (sk_… ou chave restrita rk_…) e
// STRIPE_WEBHOOK_SECRET (whsec_…). Sem as duas, o pagamento online fica desligado e tudo segue como antes (cobrança
// registrada à mão no painel admin). STRIPE_API_BASE existe só para os testes (simulador local da API).
import crypto from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { pool } from './db.js';
import { somarDiasIso, valorComCupom } from './assinatura.js';
import { enviarEmail, enderecoPublico } from './email.js';

// ---------- modo de TESTE (painel › Testar pagamento) ----------
// Dentro de comModoTeste(fn) as chamadas usam STRIPE_TEST_SECRET_KEY / STRIPE_TEST_WEBHOOK_SECRET (só chaves de
// teste: uma chave live ali é ignorada). No modo de teste NADA é gravado em contas, planos ou pagamentos: preço e
// cliente de teste ficam na memória, e o webhook de teste só anota em stripe_teste_log o que faria.
const contextoTeste = new AsyncLocalStorage();
const emTeste = () => contextoTeste.getStore() === true;
export const comModoTeste = (fn) => contextoTeste.run(true, fn);
const CHAVE_TESTE = () => { const k = process.env.STRIPE_TEST_SECRET_KEY || ''; return /^(sk|rk)_test_\w+$/.test(k) ? k : ''; };
const SEGREDO_TESTE = () => { const s = process.env.STRIPE_TEST_WEBHOOK_SECRET || ''; return /^whsec_\w+$/.test(s) ? s : ''; };
export const testeLigado = () => !!(CHAVE_TESTE() && SEGREDO_TESTE());

const CHAVE = () => (emTeste() ? CHAVE_TESTE() : process.env.STRIPE_SECRET_KEY || '');
const SEGREDO_WEBHOOK = () => (emTeste() ? SEGREDO_TESTE() : process.env.STRIPE_WEBHOOK_SECRET || '');
const BASE = () => (process.env.STRIPE_API_BASE || 'https://api.stripe.com').replace(/\/$/, '');
const modo = () => (/_live_/.test(CHAVE()) ? 'live' : 'test');
// versão da API fixa em todas as chamadas (a Stripe recomenda não depender da versão padrão da conta). É a mesma
// do destino do webhook. Na endive, o Checkout usa allowed_payment_method_types (payment_method_types dá 400).
export const VERSAO_API = '2026-09-30.endive';
export const enderecoBase = () => enderecoPublico();
export const stripeLigado = () => /^(sk|rk)_(test|live)_\w+$/.test(CHAVE()) && /^whsec_\w+$/.test(SEGREDO_WEBHOOK());

// ---------- o que a conta Stripe já pode cobrar ----------
// Conta nova fica "em análise" (capabilities pending) até a Stripe aprovar: nesse tempo, criar o pagamento dá erro.
// Os botões de cartão e Pix só aparecem quando a capacidade de cada um está "active". A resposta fica guardada
// STRIPE_CAPACIDADES_SEG segundos (10 min); se a chave não puder ler a conta (chave restrita sem essa permissão),
// considera liberado, como antes.
const VALIDADE_CAPACIDADES = () => Math.max(0, Number(process.env.STRIPE_CAPACIDADES_SEG ?? 600)) * 1000;
// uma memória para o modo real e outra para o de teste (as capacidades de cada modo são diferentes)
const capacidadesPor = { real: { cartao: false, pix: false, em: 0 }, teste: { cartao: false, pix: false, em: 0 } };
const consultandoPor = { real: null, teste: null };
export async function formasAtivas() {
  const m = emTeste() ? 'teste' : 'real';
  if (!(emTeste() ? testeLigado() : stripeLigado())) return { cartao: false, pix: false };
  const atual = capacidadesPor[m];
  if (atual.em && Date.now() - atual.em < VALIDADE_CAPACIDADES()) return atual;
  consultandoPor[m] ??= (async () => {
    try {
      const conta = await chamar('GET', 'account');
      const c = conta.capabilities || {};
      capacidadesPor[m] = { cartao: c.card_payments === 'active', pix: c.pix_payments === 'active', em: Date.now() };
    } catch (e) {
      // sem permissão para ler a conta: não dá para saber, então não esconde nada
      if ([401, 403].includes(e.status)) capacidadesPor[m] = { cartao: true, pix: true, em: Date.now() };
      else if (!capacidadesPor[m].em) capacidadesPor[m] = { cartao: false, pix: false, em: Date.now() - VALIDADE_CAPACIDADES() + 60000 }; // tenta de novo em 1 min
      console.error(`Stripe${m === 'teste' ? ' (teste)' : ''} (capacidades da conta): ${e.message}`);
    } finally { consultandoPor[m] = null; }
    return capacidadesPor[m];
  })();
  return consultandoPor[m];
}

// datas no fuso do Brasil (o pago_ate é uma data, não um instante)
const isoNoBrasil = (ms) => new Date(ms).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const hojeIso = () => isoNoBrasil(Date.now());
// meia-noite (horário de Brasília) do dia seguinte: o teste vale até o fim do dia
const fimDoDia = (iso) => Math.floor(Date.parse(`${somarDiasIso(iso, 1)}T00:00:00-03:00`) / 1000);

// ---------- chamadas à API (form-urlencoded, com a notação de colchetes da Stripe) ----------
function formulario(obj, prefixo = '', saida = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const chave = prefixo ? `${prefixo}[${k}]` : k;
    if (Array.isArray(v)) v.forEach((x, i) => (x && typeof x === 'object' ? formulario(x, `${chave}[${i}]`, saida) : saida.append(`${chave}[${i}]`, String(x))));
    else if (typeof v === 'object') formulario(v, chave, saida);
    else saida.append(chave, String(v));
  }
  return saida;
}
async function chamar(metodo, caminho, corpo = null, { idempotencia } = {}) {
  const r = await fetch(`${BASE()}/v1/${caminho}`, {
    method: metodo,
    headers: { Authorization: `Bearer ${CHAVE()}`, 'Content-Type': 'application/x-www-form-urlencoded', 'Stripe-Version': VERSAO_API,
      ...(idempotencia ? { 'Idempotency-Key': `ervo-${modo()}-${idempotencia}` } : {}) },
    body: corpo ? formulario(corpo).toString() : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(j?.error?.message || `Stripe respondeu ${r.status}`);
    e.codigo = j?.error?.code; e.status = r.status;
    throw e;
  }
  return j;
}

// recorrência do preço a partir dos dias do plano (30 = mensal, 365 = anual, 180 = a cada 6 meses…)
const recorrencia = (dias) => (dias >= 360 && dias <= 366 ? { interval: 'year', interval_count: 1 }
  : dias % 30 === 0 && dias / 30 <= 12 ? { interval: 'month', interval_count: dias / 30 } : { interval: 'day', interval_count: Math.min(365, dias) });

// preço recorrente do plano na Stripe: criado na primeira vez e de novo quando o valor ou os dias mudam no painel
// no modo de teste o preço e o cliente ficam só na memória: o price_/cus_ de teste nunca toma o lugar do real
const precosTeste = new Map(); // plano_id → { id, chave }
let clienteTeste = null;

async function precoDoPlano(plano) {
  const chave = `${modo()}|${Number(plano.preco).toFixed(2)}|${plano.dias}`;
  if (emTeste()) { const p = precosTeste.get(plano.id); if (p && p.chave === chave) return p.id; }
  else if (plano.stripe_preco && plano.stripe_preco_chave === chave) return plano.stripe_preco;
  const preco = await chamar('POST', 'prices', {
    currency: 'brl', unit_amount: Math.round(Number(plano.preco) * 100), recurring: recorrencia(plano.dias),
    product_data: { name: `Ervo ${plano.nome}` }, metadata: { plano_id: String(plano.id) },
  }, { idempotencia: `preco-${plano.id}-${chave}` });
  if (emTeste()) precosTeste.set(plano.id, { id: preco.id, chave });
  else await pool.query('UPDATE planos_assinatura SET stripe_preco = $1, stripe_preco_chave = $2 WHERE id = $3', [preco.id, chave, plano.id]);
  return preco.id;
}

const esquecerPreco = async (plano) => {
  if (emTeste()) { precosTeste.delete(plano.id); return; }
  plano.stripe_preco = null; await pool.query('UPDATE planos_assinatura SET stripe_preco = NULL, stripe_preco_chave = NULL WHERE id = $1', [plano.id]);
};

// ---------- vagas de nutricionista (plano Clínica: regra em src/vagas.js) ----------
// valor da vaga no período do plano: o mensal (preco_nutri_extra) × meses, com o mesmo desconto que o plano tem sobre
// o mensal de mesmo nome (ex.: anual = 10 mensalidades → a vaga anual também). null = o plano não vende vaga.
export async function valorVaga(plano) {
  if (plano?.nutris_inclusas == null || plano.preco_nutri_extra == null) return null;
  const mensal = Number(plano.preco_nutri_extra);
  const meses = Number(plano.dias) >= 360 ? 12 : Math.max(1, Math.round(Number(plano.dias) / 30));
  if (meses === 1) return Math.round(mensal * 100) / 100;
  const base = (await pool.query('SELECT preco FROM planos_assinatura WHERE nome = $1 AND dias BETWEEN 28 AND 31 ORDER BY ativo DESC, id LIMIT 1', [plano.nome])).rows[0];
  const fator = base && Number(base.preco) > 0 ? Math.min(1, Number(plano.preco) / (Number(base.preco) * meses)) : 1;
  return Math.round(mensal * meses * fator * 100) / 100;
}

// preço recorrente da vaga na Stripe (mesma recorrência do plano). O metadata tipo=vaga separa o item das vagas do
// item do plano na assinatura e na fatura.
const precosVagaTeste = new Map(); // plano_id → { id, chave }
async function precoDaVaga(plano) {
  const valor = await valorVaga(plano);
  if (valor == null) throw new Error(`O plano ${plano.nome} não tem vaga de nutricionista.`);
  const chave = `${modo()}|${valor.toFixed(2)}|${plano.dias}`;
  if (emTeste()) { const p = precosVagaTeste.get(plano.id); if (p && p.chave === chave) return p.id; }
  else if (plano.stripe_preco_vaga && plano.stripe_preco_vaga_chave === chave) return plano.stripe_preco_vaga;
  const preco = await chamar('POST', 'prices', {
    currency: 'brl', unit_amount: Math.round(valor * 100), recurring: recorrencia(plano.dias),
    product_data: { name: `Ervo ${plano.nome} · vaga de nutricionista` }, metadata: { plano_id: String(plano.id), tipo: 'vaga' },
  }, { idempotencia: `preco-vaga-${plano.id}-${chave}` });
  if (emTeste()) precosVagaTeste.set(plano.id, { id: preco.id, chave });
  else await pool.query('UPDATE planos_assinatura SET stripe_preco_vaga = $1, stripe_preco_vaga_chave = $2 WHERE id = $3', [preco.id, chave, plano.id]);
  plano.stripe_preco_vaga = preco.id; plano.stripe_preco_vaga_chave = chave;
  return preco.id;
}
const esquecerPrecoVaga = async (plano) => {
  if (emTeste()) { precosVagaTeste.delete(plano.id); return; }
  plano.stripe_preco_vaga = null; await pool.query('UPDATE planos_assinatura SET stripe_preco_vaga = NULL, stripe_preco_vaga_chave = NULL WHERE id = $1', [plano.id]);
};
// itens da assinatura no cartão: o do plano e (no Clínica com vaga a mais) o das vagas
const ehItemVaga = (it) => it?.price?.metadata?.tipo === 'vaga';
const itemDoPlano = (sub) => sub.items?.data?.find((it) => !ehItemVaga(it));
const itemDasVagas = (sub) => sub.items?.data?.find(ehItemVaga);
// mudança do item das vagas para `quantidade` com o preço do `plano` (sem vaga no plano novo: o item sai)
async function itensDasVagas(sub, plano, quantidade) {
  const atual = itemDasVagas(sub);
  const vende = quantidade > 0 && (await valorVaga(plano)) != null;
  if (vende) return [{ ...(atual ? { id: atual.id } : {}), price: await precoDaVaga(plano), quantity: quantidade }];
  return atual ? [{ id: atual.id, deleted: true }] : [];
}

// cliente da conta na Stripe (um por conta; criado no primeiro pagamento)
async function clienteDaConta(conta, email, recriar = false) {
  if (emTeste()) {
    // um cliente de teste para o painel, na memória (nada vai para a tabela de contas)
    if (clienteTeste && !recriar) return clienteTeste;
    const c = await chamar('POST', 'customers', { email, name: 'Checkout de teste (painel Ervo)', metadata: { teste: '1' } },
      { idempotencia: `cliente-painel${recriar ? `-${Date.now()}` : ''}` });
    clienteTeste = c.id;
    return c.id;
  }
  if (conta.stripe_cliente && !recriar) return conta.stripe_cliente;
  const c = await chamar('POST', 'customers', { email, name: conta.nome, metadata: { conta_id: String(conta.id) } },
    { idempotencia: `cliente-${conta.id}${recriar ? `-${Date.now()}` : ''}` });
  await pool.query('UPDATE contas SET stripe_cliente = $1 WHERE id = $2', [c.id, conta.id]);
  conta.stripe_cliente = c.id;
  return c.id;
}

// desconto do cupom na primeira cobrança do cartão (cupom de dias já foi para o teste grátis)
async function cupomNaStripe(cupom, plano) {
  if (!cupom || cupom.tipo === 'dias') return null;
  const dados = cupom.tipo === 'percentual'
    ? { percent_off: Math.min(100, Number(cupom.valor)), duration: 'once', name: String(cupom.codigo).slice(0, 40) }
    : { amount_off: Math.round(Math.min(Number(cupom.valor), Number(plano.preco)) * 100), currency: 'brl', duration: 'once', name: String(cupom.codigo).slice(0, 40) };
  return (await chamar('POST', 'coupons', dados, { idempotencia: `cupom-${cupom.id}-${plano.id}` })).id;
}

// ---------- abrir o pagamento (devolve o endereço da página da Stripe) ----------
// conta: linha de contas; plano: linha de planos_assinatura; cupom: o da conta, se ainda vale (primeira cobrança)
// diferenca: { valor, dias } → Pix só da diferença para subir de plano no meio de um período pago (o valor sai do
// servidor, src/planos-conta.js › diferencaPix); sem cupom, e o pago_ate não muda
// vagas: vagas de nutricionista a mais cobradas junto com o plano (Clínica): item próprio no cartão, somadas no Pix
// vagasPix: { quantidade, valor, dias } → Pix só das vagas novas até o fim do período pago (quantidade = total depois)
export async function criarPagamento({ conta, plano, forma, email, cupom, origem, retorno = null, diferenca = null, vagas = 0, vagasPix = null }) {
  // retorno: para onde a Stripe devolve (o checkout de teste volta para o painel); sem ele, para a tela Planos
  const voltar = (s) => (retorno ? `${retorno}${retorno.includes('?') ? '&' : '?'}pagamento=${s}` : `${origem}/sistema?pagamento=${s}#/planos`);
  const meta = { conta_id: String(conta.id), plano_id: String(plano.id) };
  const abrir = async () => {
    const cliente = await clienteDaConta(conta, email);
    if (forma === 'cartao') {
      // teste grátis (ou período já pago no Pix) ainda valendo: a primeira cobrança é quando ele acabar.
      // A Stripe pede pelo menos 48 h; com menos que isso, cobra ao assinar.
      const ate = [conta.teste_ate, conta.pago_ate].filter(Boolean).sort().pop();
      const fim = ate ? fimDoDia(ate) : 0;
      const trial = fim > Date.now() / 1000 + 2 * 86400 ? fim : null;
      const desconto = await cupomNaStripe(cupom, plano);
      const linhaVagas = vagas > 0 ? [{ price: await precoDaVaga(plano), quantity: vagas }] : [];
      return chamar('POST', 'checkout/sessions', {
        mode: 'subscription', customer: cliente, client_reference_id: String(conta.id), locale: 'pt-BR',
        allowed_payment_method_types: ['card'], line_items: [{ price: await precoDoPlano(plano), quantity: 1 }, ...linhaVagas],
        subscription_data: { metadata: meta, ...(trial ? { trial_end: trial } : {}) },
        ...(desconto ? { discounts: [{ coupon: desconto }] } : {}),
        metadata: { ...meta, forma: 'cartao', ...(vagas > 0 ? { vagas: String(vagas) } : {}) }, success_url: voltar('ok'), cancel_url: voltar('cancelado'),
      });
    }
    if (diferenca) {
      return chamar('POST', 'checkout/sessions', {
        mode: 'payment', customer: cliente, client_reference_id: String(conta.id), locale: 'pt-BR', allowed_payment_method_types: ['pix'],
        line_items: [{ quantity: 1, price_data: { currency: 'brl', unit_amount: Math.round(diferenca.valor * 100), product_data: { name: `Ervo ${plano.nome} · diferença de ${diferenca.dias} dias` } } }],
        metadata: { ...meta, forma: 'pix_diferenca', dias_restantes: String(diferenca.dias) },
        payment_intent_data: { metadata: { ...meta, forma: 'pix_diferenca' } },
        success_url: voltar('ok'), cancel_url: voltar('cancelado'),
      });
    }
    if (vagasPix) {
      return chamar('POST', 'checkout/sessions', {
        mode: 'payment', customer: cliente, client_reference_id: String(conta.id), locale: 'pt-BR', allowed_payment_method_types: ['pix'],
        line_items: [{ quantity: 1, price_data: { currency: 'brl', unit_amount: Math.round(vagasPix.valor * 100), product_data: { name: `Ervo ${plano.nome} · vagas de nutricionista (${vagasPix.dias} dias)` } } }],
        metadata: { ...meta, forma: 'pix_vagas', vagas: String(vagasPix.quantidade), dias_restantes: String(vagasPix.dias) },
        payment_intent_data: { metadata: { ...meta, forma: 'pix_vagas' } },
        success_url: voltar('ok'), cancel_url: voltar('cancelado'),
      });
    }
    // Pix: os dias do plano pagos de uma vez (o valor sai do servidor, nunca do pedido); as vagas a mais vão juntas,
    // sem o desconto do cupom (o cupom é do plano)
    const valorPlano = valorComCupom(Number(plano.preco), cupom, true);
    const precoVagas = vagas > 0 ? Math.round(vagas * (await valorVaga(plano)) * 100) / 100 : 0;
    const valor = Math.round((valorPlano + precoVagas) * 100) / 100;
    if (valor < 0.5) throw Object.assign(new Error('Com este cupom não há valor a pagar. Fale com o suporte para liberar a conta.'), { amigavel: true });
    return chamar('POST', 'checkout/sessions', {
      mode: 'payment', customer: cliente, client_reference_id: String(conta.id), locale: 'pt-BR', allowed_payment_method_types: ['pix'],
      line_items: [{ quantity: 1, price_data: { currency: 'brl', unit_amount: Math.round(valor * 100), product_data: { name: `Ervo ${plano.nome} · ${plano.dias} dias${vagas > 0 ? ` · ${vagas} ${vagas === 1 ? 'vaga' : 'vagas'} de nutricionista` : ''}` } } }],
      // preco: o valor cheio de agora (o webhook confere o desconto com ele, mesmo que o preço mude no painel depois);
      // preco_vagas: o das vagas, que não tem desconto
      metadata: { ...meta, forma: 'pix', dias: String(plano.dias), cupom_id: cupom ? String(cupom.id) : '', preco: Number(plano.preco).toFixed(2),
        ...(vagas > 0 ? { vagas: String(vagas), preco_vagas: precoVagas.toFixed(2) } : {}) },
      payment_intent_data: { metadata: { ...meta, forma: 'pix', dias: String(plano.dias) } },
      success_url: voltar('ok'), cancel_url: voltar('cancelado'),
    });
  };
  // uma sessão aberta por conta: a anterior, se ainda estiver aberta, é expirada na Stripe. Várias sessões abertas ao
  // mesmo tempo dariam o desconto de primeira cobrança mais de uma vez (o webhook confere de novo, de todo jeito).
  if (!emTeste() && conta.stripe_checkout) {
    await chamar('POST', `checkout/sessions/${encodeURIComponent(conta.stripe_checkout)}/expire`).catch(() => { /* já paga, vencida ou expirada */ });
  }
  let sessao;
  try {
    sessao = await abrir();
  } catch (e) {
    // cliente que não existe mais (apagado na Stripe, ou chave trocada de teste para produção): cria outro e tenta de novo
    if (e.codigo === 'resource_missing' && /customer/i.test(e.message)) { await clienteDaConta(conta, email, true); sessao = await abrir(); }
    // preço guardado que não existe mais na Stripe (outra conta Stripe, preço apagado): cria de novo
    else if (e.codigo === 'resource_missing' && /price/i.test(e.message)) { await esquecerPreco(plano); await esquecerPrecoVaga(plano); sessao = await abrir(); }
    else throw e;
  }
  if (!emTeste()) await pool.query('UPDATE contas SET stripe_checkout = $1 WHERE id = $2', [sessao.id, conta.id]);
  return sessao.url;
}

// Portal do cliente da Stripe: trocar o cartão, ver e baixar faturas, cancelar a renovação
export async function criarPortal(conta, origem) {
  const s = await chamar('POST', 'billing_portal/sessions', { customer: conta.stripe_cliente, return_url: `${origem}/sistema#/planos`, locale: 'pt-BR' });
  return s.url;
}

// troca de plano de quem paga no cartão. O plano novo só vale quando estiver pago:
//  - em teste na Stripe (trialing) sem período pago: troca já, sem cobrança (como escolher o plano no teste grátis);
//  - em teste na Stripe cobrindo um período pago no Pix: o preço muda já, mas o plano só entra quando a primeira
//    fatura for paga (invoice.paid) → { agendado };
//  - assinatura ativa, SUBINDO (ou mudando mensal/anual): cobra só a diferença proporcional NA HORA (always_invoice).
//    Se o cartão recusar, a Stripe deixa a troca pendente e nada muda (pending_if_incomplete) → { recusado };
//  - assinatura ativa, DESCENDO: nada é cobrado nem creditado; o preço menor vale a partir da próxima renovação, e o
//    plano muda quando essa fatura for paga → { agendado }.
// Devolve { agora } quando o plano novo já vale.
// vagas: vagas de nutricionista a mais que seguem no plano novo (o item das vagas troca de preço junto; plano sem vaga:
// o item sai)
export async function trocarPlanoCartao(conta, plano, { subindo = true, vagas = 0 } = {}) {
  const sub = await chamar('GET', `subscriptions/${encodeURIComponent(conta.stripe_assinatura)}`);
  const item = itemDoPlano(sub);
  if (!item) throw new Error('Assinatura sem item na Stripe.');
  const emTesteNaStripe = sub.status === 'trialing';
  const meta = { metadata: { conta_id: String(conta.id), plano_id: String(plano.id) } };
  const caminho = `subscriptions/${encodeURIComponent(sub.id)}`;
  const mudar = async () => {
    const items = [{ id: item.id, price: await precoDoPlano(plano) }, ...(await itensDasVagas(sub, plano, vagas))];
    if (emTesteNaStripe || !subindo) return chamar('POST', caminho, { items, proration_behavior: 'none', ...meta });
    // com pending_if_incomplete a Stripe não aceita metadata no mesmo pedido: vai depois, só se a troca passou
    const s = await chamar('POST', caminho, { items, proration_behavior: 'always_invoice', payment_behavior: 'pending_if_incomplete' });
    if (!s.pending_update) await chamar('POST', caminho, meta);
    return s;
  };
  let s;
  try { s = await mudar(); } catch (e) {
    if (e.codigo !== 'resource_missing' || !/price/i.test(e.message)) throw e;
    await esquecerPreco(plano); await esquecerPrecoVaga(plano); s = await mudar();
  }
  if (!emTesteNaStripe) return !subindo ? { agendado: true } : s.pending_update ? { recusado: true } : { agora: true };
  return conta.pago_ate && conta.pago_ate >= hojeIso() ? { agendado: true } : { agora: true };
}

// prévia da troca no cartão: quanto a Stripe cobraria AGORA para subir (diferença proporcional, always_invoice).
// Devolve { centavos, status } ou lança erro (sem permissão na chave, Stripe fora): quem chama cai na estimativa.
export async function previaTrocaCartao(conta, plano, { vagas = 0 } = {}) {
  const sub = await chamar('GET', `subscriptions/${encodeURIComponent(conta.stripe_assinatura)}`);
  const item = itemDoPlano(sub);
  if (!item) throw new Error('Assinatura sem item na Stripe.');
  if (sub.status === 'trialing') return { centavos: 0, status: sub.status };
  const items = [{ id: item.id, price: await precoDoPlano(plano) }, ...(await itensDasVagas(sub, plano, vagas))];
  const r = await chamar('POST', 'invoices/create_preview', {
    customer: conta.stripe_cliente, subscription: sub.id,
    subscription_details: { items, proration_behavior: 'always_invoice', proration_date: Math.floor(Date.now() / 1000) },
  });
  return { centavos: Math.max(0, Number(r.amount_due ?? r.total ?? 0)), status: sub.status };
}

// vagas de nutricionista de quem paga no cartão: muda a quantidade do item das vagas para `quantidade` (total).
//  - em teste na Stripe (trialing): muda já, sem cobrança (a primeira fatura já vem com as vagas) → { agora };
//  - assinatura ativa, AUMENTANDO: cobra já a diferença proporcional até a renovação (always_invoice); se o cartão
//    recusar, nada muda (pending_if_incomplete) → { recusado } ou { agora };
//  - DIMINUINDO: nada é cobrado nem devolvido; a quantidade menor vale na próxima renovação → { agendado }
//    (as vagas continuam até o fim do período: contas.vagas_proximas).
export async function mudarVagasCartao(conta, plano, quantidade, { aumentando }) {
  const sub = await chamar('GET', `subscriptions/${encodeURIComponent(conta.stripe_assinatura)}`);
  const caminho = `subscriptions/${encodeURIComponent(sub.id)}`;
  const emTesteNaStripe = sub.status === 'trialing';
  const mudar = async () => {
    const items = await itensDasVagas(sub, plano, quantidade);
    if (!items.length) return {};
    if (emTesteNaStripe || !aumentando) return chamar('POST', caminho, { items, proration_behavior: 'none' });
    return chamar('POST', caminho, { items, proration_behavior: 'always_invoice', payment_behavior: 'pending_if_incomplete' });
  };
  let s;
  try { s = await mudar(); } catch (e) {
    if (e.codigo !== 'resource_missing' || !/price/i.test(e.message)) throw e;
    await esquecerPrecoVaga(plano); s = await mudar();
  }
  if (emTesteNaStripe) return { agora: true };
  if (!aumentando) return { agendado: true };
  return s.pending_update ? { recusado: true } : { agora: true };
}

// quanto a Stripe cobraria AGORA para ter `quantidade` vagas (diferença proporcional; em teste na Stripe, 0)
export async function previaVagasCartao(conta, plano, quantidade) {
  const sub = await chamar('GET', `subscriptions/${encodeURIComponent(conta.stripe_assinatura)}`);
  if (sub.status === 'trialing') return { centavos: 0, status: sub.status };
  const items = await itensDasVagas(sub, plano, quantidade);
  if (!items.length) return { centavos: 0, status: sub.status };
  const r = await chamar('POST', 'invoices/create_preview', {
    customer: conta.stripe_cliente, subscription: sub.id,
    subscription_details: { items, proration_behavior: 'always_invoice', proration_date: Math.floor(Date.now() / 1000) },
  });
  return { centavos: Math.max(0, Number(r.amount_due ?? r.total ?? 0)), status: sub.status };
}

// ---------- webhook ----------
// Stripe-Signature: t=<segundos>,v1=<HMAC-SHA256 de "t.corpo cru" com o segredo do webhook>. Até 5 minutos de diferença.
export function assinaturaValida(corpo, cabecalho, agoraMs = Date.now()) {
  const pares = String(cabecalho || '').split(',').map((p) => { const i = p.indexOf('='); return [p.slice(0, i).trim(), p.slice(i + 1).trim()]; });
  const t = Number(pares.find(([k]) => k === 't')?.[1]);
  const assinaturas = pares.filter(([k]) => k === 'v1').map(([, v]) => v);
  if (!Number.isFinite(t) || !assinaturas.length || Math.abs(agoraMs / 1000 - t) > 300) return false;
  const esperado = crypto.createHmac('sha256', SEGREDO_WEBHOOK()).update(`${t}.`).update(corpo).digest();
  return assinaturas.some((v) => { const b = Buffer.from(v, 'hex'); return b.length === esperado.length && crypto.timingSafeEqual(b, esperado); });
}

export async function webhook(req, res, { enviar, lerBinario }) {
  if (!SEGREDO_WEBHOOK()) return enviar(res, 404, { erro: 'Não encontrado.' });
  let corpo;
  try { corpo = await lerBinario(req, 1024 * 1024); } catch { return enviar(res, 413, { erro: 'Corpo grande demais.' }); }
  if (!assinaturaValida(corpo, req.headers['stripe-signature'])) return enviar(res, 400, { erro: 'Assinatura inválida.' });
  let ev;
  try { ev = JSON.parse(corpo.toString('utf8')); } catch { return enviar(res, 400, { erro: 'JSON inválido.' }); }
  if (!ev?.id || !ev.type) return enviar(res, 400, { erro: 'Evento inválido.' });
  // a Stripe reenvia eventos: cada um é tratado uma vez só
  const novo = await pool.query('INSERT INTO stripe_eventos (id, tipo) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING id', [String(ev.id).slice(0, 80), String(ev.type).slice(0, 80)]);
  if (!novo.rowCount) return enviar(res, 200, { ok: true, repetido: true });
  try {
    await tratarEvento(ev);
  } catch (e) {
    await pool.query('DELETE FROM stripe_eventos WHERE id = $1', [ev.id]).catch(() => {}); // a Stripe tenta de novo depois
    console.error(`Stripe webhook ${ev.type}: ${e.message}`);
    return enviar(res, 500, { erro: 'Falhou; a Stripe tenta de novo.' });
  }
  return enviar(res, 200, { ok: true });
}

// ---------- checkout e webhook de TESTE (painel › Testar pagamento) ----------
// Abre um checkout de verdade no modo de teste da Stripe, sem conta do Ervo: a "conta" é só um objeto na memória.
// emTesteGratis: simula quem ainda está no teste grátis (no cartão, a 1ª cobrança fica para o fim do teste).
export function criarPagamentoTeste({ plano, forma, cupom = null, email, retorno, emTesteGratis = false }) {
  return comModoTeste(() => criarPagamento({
    conta: { id: 'teste', nome: 'Checkout de teste', teste_ate: emTesteGratis ? somarDiasIso(hojeIso(), 14) : null, pago_ate: null },
    plano, forma, email, cupom, origem: enderecoPublico(), retorno,
  }));
}
// Portal do cliente de teste (testar troca de cartão e cancelamento)
export function criarPortalTeste(retorno) {
  return comModoTeste(async () => {
    if (!clienteTeste) throw Object.assign(new Error('Abra um pagamento de teste antes (o cliente de teste nasce nele).'), { amigavel: true });
    return (await chamar('POST', 'billing_portal/sessions', { customer: clienteTeste, return_url: retorno, locale: 'pt-BR' })).url;
  });
}
export const formasAtivasTeste = () => comModoTeste(() => formasAtivas());

// o que o Ervo faria com uma conta de verdade, em português (o mesmo caminho do tratarEvento, sem gravar nada)
function resumoDoEvento(ev) {
  const o = ev.data?.object || {};
  const reais = (c) => `R$ ${(Number(c || 0) / 100).toFixed(2).replace('.', ',')}`;
  switch (ev.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
      if (o.mode === 'subscription' && o.subscription) return { ok: true, resumo: `Cartão: assinatura ${o.subscription} criada. A conta ficaria ligada à renovação automática.` };
      if (o.mode === 'payment' && o.metadata?.forma === 'pix') {
        return o.payment_status === 'paid'
          ? { ok: true, resumo: `Pix pago (${reais(o.amount_total)}): a conta ficaria paga por mais ${Number(o.metadata.dias) || 30} dias.` }
          : { ok: true, resumo: `Pix gerado, esperando o pagamento (${o.payment_status || 'sem status'}). A conta muda quando chegar o "pagamento confirmado".` };
      }
      return { ok: false, resumo: `Checkout concluído, mas sem assinatura nem Pix reconhecível (modo ${o.mode}).` };
    case 'invoice.paid':
      if (!(o.amount_paid > 0)) return { ok: true, resumo: 'Fatura zerada (início do teste grátis no cartão): nada a registrar.' };
      return { ok: true, resumo: `Cartão cobrado (${reais(o.amount_paid)}): o pagamento entraria no histórico e a conta ficaria paga até o fim do período.` };
    case 'invoice.payment_failed':
      return { ok: true, resumo: 'Cobrança no cartão falhou: a conta ficaria com o aviso de pagamento pendente.' };
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
      return { ok: true, resumo: `Assinatura ${o.id} ${ev.type.endsWith('created') ? 'criada' : 'atualizada'}: status ${o.status}${o.cancel_at_period_end ? ', cancelada para o fim do período' : ''}.` };
    case 'customer.subscription.deleted':
      return { ok: true, resumo: 'Assinatura encerrada: a conta seguiria até o fim do período pago e depois venceria.' };
    case 'charge.refunded':
      return { ok: true, resumo: `Estorno de ${reais(o.amount_refunded)} de ${reais(o.amount)}: os dias desse pagamento sairiam do "pago até", na mesma proporção.` };
    case 'charge.dispute.created':
      return { ok: true, resumo: `Contestação (${reais(o.amount)}): todos os dias desse pagamento sairiam do "pago até" e a renovação no cartão seria cancelada.` };
    case 'charge.dispute.closed':
      return { ok: true, resumo: o.status === 'won' ? 'Contestação ganha: os dias voltariam para o "pago até".' : `Contestação encerrada (${o.status}): os dias continuariam fora.` };
    default:
      return { ok: true, resumo: `Evento ${ev.type}: o Ervo não usa este (pode tirar do webhook).` };
  }
}
export async function webhookTeste(req, res, { enviar, lerBinario }) {
  return comModoTeste(async () => {
    if (!testeLigado()) return enviar(res, 404, { erro: 'Não encontrado.' });
    let corpo;
    try { corpo = await lerBinario(req, 1024 * 1024); } catch { return enviar(res, 413, { erro: 'Corpo grande demais.' }); }
    if (!assinaturaValida(corpo, req.headers['stripe-signature'])) return enviar(res, 400, { erro: 'Assinatura inválida.' });
    let ev;
    try { ev = JSON.parse(corpo.toString('utf8')); } catch { return enviar(res, 400, { erro: 'JSON inválido.' }); }
    if (!ev?.id || !ev.type) return enviar(res, 400, { erro: 'Evento inválido.' });
    if (ev.livemode) return enviar(res, 400, { erro: 'Evento de produção no webhook de teste.' }); // nunca mistura
    const { ok, resumo } = resumoDoEvento(ev);
    await pool.query('INSERT INTO stripe_teste_log (id, tipo, resumo, ok) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING',
      [String(ev.id).slice(0, 80), String(ev.type).slice(0, 80), resumo.slice(0, 400), ok ? 1 : 0]);
    // o diário guarda só os 200 últimos
    await pool.query('DELETE FROM stripe_teste_log WHERE id NOT IN (SELECT id FROM stripe_teste_log ORDER BY recebido_em DESC LIMIT 200)');
    return enviar(res, 200, { ok: true });
  });
}

const contaPorCliente = async (cliente) => (cliente ? (await pool.query('SELECT id FROM contas WHERE stripe_cliente = $1', [cliente])).rows[0]?.id : null) || null;
async function transacao(fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const r = await fn((sql, p) => c.query(sql, p));
    await c.query('COMMIT');
    return r;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { c.release(); }
}
const reaisDe = (v) => `R$ ${Number(v || 0).toFixed(2).replace('.', ',')}`;

// avisos para os administradores ativos (estorno, contestação, desconto usado de novo): só conta e valores
async function avisarAdmins(assunto, paragrafos) {
  const { rows } = await pool.query('SELECT email FROM admins WHERE ativo = 1');
  for (const { email } of rows) {
    enviarEmail({ para: email, assunto, titulo: assunto, paragrafos: [...paragrafos, 'Veja os detalhes no painel de administração (Pagamentos) e no painel da Stripe.'] })
      .catch((e) => console.error('Aviso de pagamento ao admin:', e.message));
  }
}

// registra o pagamento do cartão (uma vez por referência), estende o pago_ate e põe o plano pago em vigor
async function registrarPagamento({ conta, valor, plano, dias, forma, referencia, ate, observacoes = null }) {
  return transacao(async (q) => {
    const ins = await q(`INSERT INTO assinatura_pagamentos (conta_id, data, valor, plano_id, dias, cupom_id, forma, referencia, observacoes)
      VALUES ($1, $2, $3, $4, $5, NULL, $6, $7, $8) ON CONFLICT DO NOTHING RETURNING id`,
    [conta, hojeIso(), valor, plano, dias, forma, referencia, observacoes ? `Pago online (Stripe) · ${observacoes}` : 'Pago online (Stripe)']);
    if (!ins.rowCount) return false; // já registrado (evento repetido)
    const atual = (await q('SELECT pago_ate FROM contas WHERE id = $1 FOR UPDATE', [conta])).rows[0];
    if (!atual) return false;
    const novo = [atual.pago_ate, ate].filter(Boolean).sort().pop();
    // o cupom guardado na conta vale só para a 1ª cobrança: depois de um pagamento, sai (a tela não mostra mais o desconto)
    await q(`UPDATE contas SET pago_ate = $1, plano_id = COALESCE($2, plano_id), plano_proximo = NULL, plano_proximo_em = NULL, cancelada_em = NULL,
      cupom_id = NULL WHERE id = $3`,
      [novo, plano, conta]);
    return true;
  });
}

// Pix pago: os dias contam depois do que já vale (teste grátis ou período pago). O desconto de primeira cobrança só
// vale se for MESMO o primeiro pagamento da conta (sessões abertas ao mesmo tempo dariam o desconto de novo): se não
// for, os dias saem proporcionais ao valor pago e o admin é avisado. Com um período pago em andamento, o plano novo
// espera em plano_proximo até o dia seguinte ao fim dele (aplicarPlanosAgendados).
async function registrarPix(o) {
  const conta = Number(o.metadata?.conta_id || o.client_reference_id) || null;
  if (!conta) return;
  const plano = Number(o.metadata?.plano_id) || null;
  const referencia = `stripe:${o.payment_intent || o.id}`;
  const valor = (o.amount_total || 0) / 100;
  const cupomId = Number(o.metadata?.cupom_id) || null;
  let aviso = null;
  await transacao(async (q) => {
    // a conta fica travada até o fim: dois Pix confirmados ao mesmo tempo passam um de cada vez
    const c = (await q('SELECT teste_ate, pago_ate, plano_id, nutris_extras FROM contas WHERE id = $1 FOR UPDATE', [conta])).rows[0];
    if (!c || (await q('SELECT 1 FROM assinatura_pagamentos WHERE referencia = $1', [referencia])).rowCount) return; // repetido
    let dias = Math.min(400, Math.max(1, Number(o.metadata?.dias) || 30));
    const cheio = Number(o.metadata?.preco) || Number((await q('SELECT preco FROM planos_assinatura WHERE id = $1', [plano])).rows[0]?.preco) || 0;
    const primeira = !(await q('SELECT 1 FROM assinatura_pagamentos WHERE conta_id = $1 LIMIT 1', [conta])).rowCount;
    const cupom = cupomId && primeira ? (await q('SELECT tipo, valor FROM cupons WHERE id = $1', [cupomId])).rows[0] || null : null;
    // vagas de nutricionista pagas junto (sem desconto)
    const vagas = o.metadata?.vagas != null ? Math.max(0, Math.floor(Number(o.metadata.vagas)) || 0) : null;
    const esperado = (cupom ? valorComCupom(cheio, cupom, true) : cheio) + (vagas ? Number(o.metadata?.preco_vagas) || 0 : 0);
    let obs = null;
    if (esperado > 0 && valor + 0.01 < esperado) {
      const proporcionais = Math.max(1, Math.floor((dias * valor) / esperado));
      obs = `desconto de primeira cobrança já usado: ${proporcionais} de ${dias} dias, proporcional ao valor pago`;
      aviso = { valor, esperado, dias, proporcionais };
      dias = proporcionais;
    }
    const hoje = hojeIso();
    const base = [c.teste_ate, c.pago_ate, hoje].filter(Boolean).sort().pop();
    const ate = somarDiasIso(base, dias);
    await q(`INSERT INTO assinatura_pagamentos (conta_id, data, valor, plano_id, dias, cupom_id, forma, referencia, observacoes)
      VALUES ($1, $2, $3, $4, $5, $6, 'Pix (Stripe)', $7, $8) ON CONFLICT DO NOTHING`,
    [conta, hoje, valor, plano, dias, cupom ? cupomId : null, referencia, obs ? `Pago online (Stripe) · ${obs}` : 'Pago online (Stripe)']);
    const agendarEm = c.pago_ate && c.pago_ate >= hoje && plano && plano !== c.plano_id ? somarDiasIso(c.pago_ate, 1) : null;
    if (agendarEm) {
      await q('UPDATE contas SET pago_ate = $1, plano_proximo = $2, plano_proximo_em = $3, cancelada_em = NULL, stripe_checkout = NULL, cupom_id = NULL WHERE id = $4', [ate, plano, agendarEm, conta]);
    } else {
      await q(`UPDATE contas SET pago_ate = $1, plano_id = COALESCE($2, plano_id), plano_proximo = NULL, plano_proximo_em = NULL, cancelada_em = NULL,
        stripe_checkout = NULL, cupom_id = NULL WHERE id = $3`, [ate, plano, conta]);
    }
    // vagas pagas para o período novo: menos do que as de agora, pago durante um período em andamento → as atuais
    // seguem até o fim dele (vagas_proximas); senão já valem
    if (vagas != null) {
      if (c.pago_ate && c.pago_ate >= hoje && vagas < (c.nutris_extras || 0)) {
        await q('UPDATE contas SET vagas_proximas = $1, vagas_proximas_em = $2 WHERE id = $3', [vagas, somarDiasIso(c.pago_ate, 1), conta]);
      } else {
        await q('UPDATE contas SET nutris_extras = $1, vagas_proximas = NULL, vagas_proximas_em = NULL WHERE id = $2', [vagas, conta]);
      }
    }
  });
  if (aviso) {
    await avisarAdmins(`Pix com desconto repetido (conta #${conta})`, [
      `A conta #${conta} pagou ${reaisDe(aviso.valor)} num Pix com o desconto de primeira cobrança, mas a conta já tinha pago antes (o esperado era ${reaisDe(aviso.esperado)}).`,
      `Em vez de ${aviso.dias} dias, entraram ${aviso.proporcionais} (proporcional ao valor pago).`,
    ]);
  }
}

// Pix da diferença para subir de plano no meio do período pago: o plano novo vale já e o pago_ate NÃO muda (o
// pagamento entra com 0 dias). Um plano agendado para o período seguinte, se houver, continua agendado.
async function registrarDiferenca(o) {
  const conta = Number(o.metadata?.conta_id || o.client_reference_id) || null;
  const plano = Number(o.metadata?.plano_id) || null;
  if (!conta || !plano) return;
  const referencia = `stripe:${o.payment_intent || o.id}`;
  const dias = Number(o.metadata?.dias_restantes) || 0;
  await transacao(async (q) => {
    if (!(await q('SELECT 1 FROM contas WHERE id = $1 FOR UPDATE', [conta])).rowCount) return;
    const ins = await q(`INSERT INTO assinatura_pagamentos (conta_id, data, valor, plano_id, dias, cupom_id, forma, referencia, observacoes)
      VALUES ($1, $2, $3, $4, 0, NULL, 'Pix (Stripe)', $5, $6) ON CONFLICT DO NOTHING RETURNING id`,
    [conta, hojeIso(), (o.amount_total || 0) / 100, plano, referencia, `Pago online (Stripe) · diferença para subir de plano (${dias} dias restantes)`]);
    if (!ins.rowCount) return; // repetido
    await q(`UPDATE contas SET plano_id = $1, stripe_checkout = NULL,
        plano_proximo = CASE WHEN plano_proximo = $1 THEN NULL ELSE plano_proximo END,
        plano_proximo_em = CASE WHEN plano_proximo = $1 THEN NULL ELSE plano_proximo_em END
      WHERE id = $2`, [plano, conta]);
  });
}

// Pix das vagas de nutricionista novas no meio do período pago: as vagas valem já (até o fim do período, que não
// muda; a renovação do Pix já vem com elas). Entra com 0 dias. Só vale se a conta continua no mesmo plano.
async function registrarVagasPix(o) {
  const conta = Number(o.metadata?.conta_id || o.client_reference_id) || null;
  const plano = Number(o.metadata?.plano_id) || null;
  const vagas = Math.max(0, Math.floor(Number(o.metadata?.vagas)) || 0);
  if (!conta || !plano || !vagas) return;
  const referencia = `stripe:${o.payment_intent || o.id}`;
  const dias = Number(o.metadata?.dias_restantes) || 0;
  await transacao(async (q) => {
    if (!(await q('SELECT 1 FROM contas WHERE id = $1 FOR UPDATE', [conta])).rowCount) return;
    const ins = await q(`INSERT INTO assinatura_pagamentos (conta_id, data, valor, plano_id, dias, cupom_id, forma, referencia, observacoes)
      VALUES ($1, $2, $3, $4, 0, NULL, 'Pix (Stripe)', $5, $6) ON CONFLICT DO NOTHING RETURNING id`,
    [conta, hojeIso(), (o.amount_total || 0) / 100, plano, referencia, `Pago online (Stripe) · vagas de nutricionista: ${vagas} no total (${dias} dias restantes)`]);
    if (!ins.rowCount) return; // repetido
    await q(`UPDATE contas SET nutris_extras = GREATEST(nutris_extras, $1), vagas_proximas = NULL, vagas_proximas_em = NULL, stripe_checkout = NULL
      WHERE id = $2 AND plano_id = $3`, [vagas, conta, plano]);
  });
}

// vagas de quem paga no cartão: a quantidade do item das vagas na assinatura, lida depois de uma fatura paga. Com uma
// redução pedida para a renovação (vagas_proximas_em ainda no futuro), as vagas atuais seguem até lá.
async function sincronizarVagasCartao(conta, subId) {
  if (!subId) return;
  const sub = await chamar('GET', `subscriptions/${encodeURIComponent(subId)}`);
  const qtd = itemDasVagas(sub)?.quantity || 0;
  await pool.query(`UPDATE contas SET
      nutris_extras = CASE WHEN vagas_proximas_em > $1 THEN GREATEST(nutris_extras, $2) ELSE $2 END,
      vagas_proximas = CASE WHEN vagas_proximas_em > $1 THEN vagas_proximas ELSE NULL END,
      vagas_proximas_em = CASE WHEN vagas_proximas_em > $1 THEN vagas_proximas_em ELSE NULL END
    WHERE id = $3 AND stripe_assinatura = $4 AND (SELECT nutris_inclusas FROM planos_assinatura WHERE id = contas.plano_id) IS NOT NULL`,
  [hojeIso(), qtd, conta, subId]);
}

// pagamento online pelo payment_intent: Pix guarda "stripe:pi_…"; fatura do cartão guarda "stripe:in_…"
async function pagamentoDoIntent(pi) {
  if (!pi) return null;
  const refs = [`stripe:${pi}`];
  try {
    const r = await chamar('GET', `invoice_payments?payment[type]=payment_intent&payment[payment_intent]=${encodeURIComponent(pi)}&limit=1`);
    const inv = r.data?.[0]?.invoice;
    if (inv) refs.push(`stripe:${typeof inv === 'string' ? inv : inv.id}`);
  } catch (e) { console.error(`Stripe (fatura do pagamento ${pi}): ${e.message}`); }
  return (await pool.query('SELECT id FROM assinatura_pagamentos WHERE referencia = ANY($1::text[]) LIMIT 1', [refs])).rows[0]?.id || null;
}

// estorno/contestação: deixa estornados `fracao` (0 a 1) dos dias do pagamento e acerta o pago_ate pela diferença
// (contestação ganha volta para 0 e devolve os dias)
async function acertarEstorno(pi, fracao, motivo) {
  const id = await pagamentoDoIntent(pi);
  if (!id) {
    await avisarAdmins(`${motivo} sem pagamento no Ervo`, [`A Stripe avisou ${motivo.toLowerCase()} de um pagamento (${pi || 'sem identificação'}) que não está registrado no Ervo. Confira no painel da Stripe.`]);
    return null;
  }
  let contaDoPagamento = null;
  const r = await transacao(async (q) => {
    const p = (await q('SELECT id, conta_id, dias, dias_estornados, valor, valor_estornado FROM assinatura_pagamentos WHERE id = $1 FOR UPDATE', [id])).rows[0];
    contaDoPagamento = p.conta_id;
    // valor devolvido (comissão de afiliados: base = valor − valor_estornado), também nos pagamentos sem dias
    // (diferença de plano, vagas); contestação ganha volta a 0
    const valorEstornado = Math.round(Number(p.valor || 0) * fracao * 100) / 100;
    if (Math.abs(valorEstornado - Number(p.valor_estornado || 0)) > 0.004) {
      await q('UPDATE assinatura_pagamentos SET valor_estornado = $1 WHERE id = $2', [valorEstornado, p.id]);
    }
    // diferença de plano (0 dias): não há dias a tirar; o admin decide se volta o plano
    if (!p.dias) return fracao > 0 ? { ...p, delta: 0, diferenca: true } : null;
    const alvo = Math.min(p.dias, Math.max(0, Math.round(p.dias * fracao)));
    const delta = alvo - p.dias_estornados; // > 0: tira dias; < 0: devolve
    if (!delta) return null;
    const c = (await q('SELECT pago_ate FROM contas WHERE id = $1 FOR UPDATE', [p.conta_id])).rows[0];
    if (c?.pago_ate) await q('UPDATE contas SET pago_ate = $1 WHERE id = $2', [somarDiasIso(c.pago_ate, -delta), p.conta_id]);
    await q(`UPDATE assinatura_pagamentos SET dias_estornados = $1, observacoes = left(concat_ws(' · ', observacoes, $2::text), 500) WHERE id = $3`,
      [alvo, `${motivo}: ${delta > 0 ? `${delta} dias tirados` : `${-delta} dias devolvidos`}`, p.id]);
    return { ...p, delta };
  });
  if (r?.diferenca) {
    await avisarAdmins(`${motivo} na conta #${r.conta_id}`, [
      `${motivo} do pagamento de ${reaisDe(r.valor)} da conta #${r.conta_id}, que era a diferença para subir de plano.`,
      'O plano da conta continua o novo: se for o caso, volte o plano dela no painel de administração.',
    ]);
  } else if (r) {
    await avisarAdmins(`${motivo} na conta #${r.conta_id}`, [
      `${motivo} de um pagamento de ${reaisDe(r.valor)} da conta #${r.conta_id}.`,
      r.delta > 0 ? `${r.delta} dias foram tirados do "pago até" da conta.` : `${-r.delta} dias voltaram para o "pago até" da conta.`,
    ]);
  }
  return contaDoPagamento;
}

async function tratarEvento(ev) {
  const o = ev.data?.object || {};
  switch (ev.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded': {
      const conta = Number(o.metadata?.conta_id || o.client_reference_id) || null;
      if (!conta) return;
      const plano = Number(o.metadata?.plano_id) || null;
      if (o.mode === 'subscription' && o.subscription) {
        const c = (await pool.query('SELECT pago_ate, stripe_assinatura FROM contas WHERE id = $1', [conta])).rows[0];
        if (!c) return;
        // uma assinatura por conta: a anterior ainda viva (duas sessões pagas ao mesmo tempo) é cancelada já, sem
        // cobrança; o período que já estava pago continua valendo
        if (c.stripe_assinatura && c.stripe_assinatura !== o.subscription) {
          await chamar('DELETE', `subscriptions/${encodeURIComponent(c.stripe_assinatura)}`).catch((e) => { if (e.codigo !== 'resource_missing') throw e; });
        }
        // desconto de primeira cobrança numa conta que já pagou: sai da assinatura nova antes da primeira fatura
        const pagou = (await pool.query('SELECT 1 FROM assinatura_pagamentos WHERE conta_id = $1 LIMIT 1', [conta])).rowCount;
        if (pagou && (o.total_details?.amount_discount > 0 || o.discounts?.length)) {
          await chamar('POST', `subscriptions/${encodeURIComponent(o.subscription)}`, { discounts: '' });
        }
        // plano: com um período pago em andamento (ex.: Pix), só entra quando a primeira fatura for paga (invoice.paid);
        // sem período pago (teste grátis ou vencida), já vale
        const pagoRodando = !!(c.pago_ate && c.pago_ate >= hojeIso());
        await pool.query(`UPDATE contas SET stripe_assinatura = $1, stripe_cliente = COALESCE(stripe_cliente, $2), stripe_checkout = NULL, cancelada_em = NULL,
            stripe_status = CASE WHEN stripe_assinatura IS NOT DISTINCT FROM $1 THEN COALESCE(stripe_status, 'incomplete') ELSE 'incomplete' END,
            plano_id = CASE WHEN $3::int IS NOT NULL AND NOT $5::boolean THEN $3::int ELSE plano_id END,
            plano_proximo = CASE WHEN $5::boolean AND $3::int IS DISTINCT FROM plano_id THEN $3::int ELSE NULL END,
            plano_proximo_em = NULL
          WHERE id = $4`, [o.subscription, o.customer || null, plano, conta, pagoRodando]);
        // vagas de nutricionista escolhidas no checkout: sem período pago (teste grátis) valem já, como no teste;
        // com período pago, entram com a primeira fatura paga (invoice.paid › sincronizarVagasCartao)
        if (!pagoRodando && o.metadata?.vagas != null) {
          await pool.query(`UPDATE contas SET nutris_extras = $1, vagas_proximas = NULL, vagas_proximas_em = NULL
            WHERE id = $2 AND (SELECT nutris_inclusas FROM planos_assinatura WHERE id = contas.plano_id) IS NOT NULL`, [Math.max(0, Math.min(50, Math.floor(Number(o.metadata.vagas)) || 0)), conta]);
        }
        return;
      }
      if (o.mode === 'payment' && o.payment_status === 'paid' && o.metadata?.forma === 'pix') await registrarPix(o);
      if (o.mode === 'payment' && o.payment_status === 'paid' && o.metadata?.forma === 'pix_diferenca') await registrarDiferenca(o);
      if (o.mode === 'payment' && o.payment_status === 'paid' && o.metadata?.forma === 'pix_vagas') await registrarVagasPix(o);
      return;
    }
    case 'invoice.paid': {
      // fatura da assinatura no cartão. Zerada (início do teste grátis) não é pagamento.
      if (!(o.amount_paid > 0)) return;
      const conta = await contaPorCliente(o.customer);
      if (!conta) return;
      const linhas = o.lines?.data || [];
      const fim = Math.max(0, ...linhas.map((l) => l.period?.end || 0));
      const inicio = Math.min(...linhas.map((l) => l.period?.start || fim));
      if (!fim) return;
      // plano pago: o do preço da linha de maior valor (na troca com diferença há uma linha negativa do plano antigo),
      // fora as linhas das vagas de nutricionista; sem preço conhecido, o metadata da assinatura
      const precoDaLinha = (l) => l.pricing?.price_details?.price || l.price?.id || l.plan?.id || null;
      const precosVaga = new Set((await pool.query('SELECT stripe_preco_vaga FROM planos_assinatura WHERE stripe_preco_vaga IS NOT NULL')).rows.map((r) => r.stripe_preco_vaga));
      const doPlano = linhas.filter((l) => !precosVaga.has(precoDaLinha(l)) && l.price?.metadata?.tipo !== 'vaga');
      const principal = [...doPlano].sort((a, b) => (b.amount || 0) - (a.amount || 0))[0] || {};
      const precoId = precoDaLinha(principal);
      const doPreco = precoId ? (await pool.query('SELECT id FROM planos_assinatura WHERE stripe_preco = $1', [precoId])).rows[0]?.id : null;
      const detalhes = o.subscription_details || o.parent?.subscription_details || {};
      const plano = doPreco || Number(detalhes.metadata?.plano_id) || null;
      // desconto de primeira cobrança numa conta que já tinha pago (assinatura cobrada na hora, junto com outro pagamento)
      const desconto = (o.total_discount_amounts || []).reduce((s, d) => s + (d.amount || 0), 0) / 100;
      const repetido = desconto > 0 && (await pool.query('SELECT 1 FROM assinatura_pagamentos WHERE conta_id = $1 AND referencia <> $2 LIMIT 1', [conta, `stripe:${o.id}`])).rowCount > 0;
      const novo = await registrarPagamento({ conta, valor: o.amount_paid / 100, plano, dias: Math.max(1, Math.round((fim - inicio) / 86400)),
        forma: 'Cartão (Stripe)', referencia: `stripe:${o.id}`, ate: isoNoBrasil(fim * 1000),
        observacoes: repetido ? `desconto de ${reaisDe(desconto)} aplicado numa conta que já tinha pago` : null });
      await pool.query(`UPDATE contas SET stripe_status = 'active' WHERE id = $1 AND stripe_assinatura IS NOT NULL`, [conta]);
      // vagas de nutricionista: só mudam com fatura paga
      await sincronizarVagasCartao(conta, detalhes.subscription || o.subscription || null);
      if (novo && repetido) {
        await avisarAdmins(`Desconto repetido no cartão (conta #${conta})`, [
          `A primeira fatura do cartão da conta #${conta} saiu com ${reaisDe(desconto)} de desconto, mas a conta já tinha pago antes.`,
          'Se quiser, cobre a diferença pelo painel da Stripe (item avulso na próxima fatura).',
        ]);
      }
      return;
    }
    case 'invoice.payment_failed': {
      const conta = await contaPorCliente(o.customer);
      if (conta) await pool.query(`UPDATE contas SET stripe_status = 'past_due' WHERE id = $1 AND stripe_assinatura IS NOT NULL`, [conta]);
      return;
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted': {
      const conta = Number(o.metadata?.conta_id) || await contaPorCliente(o.customer);
      if (!conta) return;
      const acabou = ev.type.endsWith('deleted') || ['canceled', 'incomplete_expired'].includes(o.status);
      if (acabou) {
        // sem renovação: a conta segue até o pago_ate e depois vence normalmente. O plano que esperava a primeira
        // fatura do cartão (sem data) cai; o agendado por um Pix já pago (com data) continua.
        await pool.query(`UPDATE contas SET stripe_assinatura = NULL, stripe_status = $1, stripe_cancela_fim = 0,
            plano_proximo = CASE WHEN plano_proximo_em IS NULL THEN NULL ELSE plano_proximo END
          WHERE id = $2 AND stripe_assinatura = $3`, [String(o.status || 'canceled').slice(0, 30), conta, o.id]);
      } else {
        // situação da assinatura só; o plano muda pelo pagamento (invoice.paid), nunca por aqui. Evento de uma
        // assinatura antiga (já trocada por outra) não volta a ligar a antiga.
        await pool.query(`UPDATE contas SET stripe_assinatura = $1, stripe_status = $2, stripe_cancela_fim = $3
          WHERE id = $4 AND (stripe_assinatura IS NULL OR stripe_assinatura = $1)`,
        [o.id, String(o.status || '').slice(0, 30), o.cancel_at_period_end || o.cancel_at ? 1 : 0, conta]);
      }
      return;
    }
    // estorno (total ou parcial): tira os dias na mesma proporção
    case 'charge.refunded':
      if (o.amount > 0) await acertarEstorno(o.payment_intent, Math.min(1, (o.amount_refunded || 0) / o.amount), 'Estorno');
      return;
    // contestação (chargeback): tira todos os dias do pagamento e cancela a renovação no cartão
    case 'charge.dispute.created': {
      const conta = await acertarEstorno(o.payment_intent, 1, 'Contestação');
      const sub = conta ? (await pool.query('SELECT stripe_assinatura FROM contas WHERE id = $1', [conta])).rows[0]?.stripe_assinatura : null;
      if (sub) await chamar('DELETE', `subscriptions/${encodeURIComponent(sub)}`).catch((e) => { if (e.codigo !== 'resource_missing') throw e; });
      return;
    }
    // contestação encerrada: ganha devolve os dias; perdida continua sem eles
    case 'charge.dispute.closed':
      if (o.status === 'won') await acertarEstorno(o.payment_intent, 0, 'Contestação ganha');
      return;
    default:
  }
}

// planos agendados por um Pix pago durante outro período pago: entram no dia seguinte ao fim dele. Reduções de vagas
// de nutricionista pedidas no meio do período também (depois do plano: um plano sem vaga já zerou as vagas)
export async function aplicarPlanosAgendados() {
  const planos = (await pool.query(`UPDATE contas SET plano_id = plano_proximo, plano_proximo = NULL, plano_proximo_em = NULL
    WHERE plano_proximo IS NOT NULL AND plano_proximo_em IS NOT NULL AND plano_proximo_em <= $1`, [hojeIso()])).rowCount;
  const vagas = (await pool.query(`UPDATE contas SET nutris_extras = vagas_proximas, vagas_proximas = NULL, vagas_proximas_em = NULL
    WHERE vagas_proximas IS NOT NULL AND vagas_proximas_em IS NOT NULL AND vagas_proximas_em <= $1`, [hojeIso()])).rowCount;
  return planos + vagas;
}
setTimeout(() => { aplicarPlanosAgendados().catch((e) => console.error(`Planos agendados: ${e.message}`)); }, 30000).unref();
setInterval(() => { aplicarPlanosAgendados().catch((e) => console.error(`Planos agendados: ${e.message}`)); }, 3600000).unref();

// ---------- lembrete de vencimento (Pix não renova sozinho) ----------
// 3 dias antes e no dia: e-mail para a responsável pela conta, com o botão para pagar. Uma vez por vencimento.
export async function enviarLembretes({ apenas = null } = {}) { // apenas: ids das contas (testes)
  if (!stripeLigado()) return 0;
  const { rows } = await pool.query(`SELECT c.id, c.nome, c.pago_ate, (c.pago_ate - CURRENT_DATE) AS faltam FROM contas c
    WHERE c.ativo = 1 AND c.cortesia = 0 AND c.cancelada_em IS NULL AND c.stripe_assinatura IS NULL AND c.pago_ate IS NOT NULL
      AND (c.teste_ate IS NULL OR c.teste_ate <= c.pago_ate) AND (c.pago_ate - CURRENT_DATE) IN (3, 0)
      AND ($1::int[] IS NULL OR c.id = ANY($1::int[]))`, [apenas]);
  let enviados = 0;
  for (const c of rows) {
    const marcado = await pool.query('INSERT INTO lembretes_vencimento (conta_id, vence_em, dias_antes) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING conta_id', [c.id, c.pago_ate, c.faltam]);
    if (!marcado.rowCount) continue;
    const donos = (await pool.query(`SELECT nome, email FROM usuarios WHERE conta_id = $1 AND papel = 'dono' AND ativo = 1`, [c.id])).rows;
    const quando = c.faltam === 0 ? 'hoje' : `em ${c.faltam} dias`;
    for (const d of donos) {
      await enviarEmail({
        para: d.email, assunto: `Sua assinatura do Ervo vence ${quando}`, titulo: `Sua assinatura vence ${quando}`,
        paragrafos: [`Olá, ${String(d.nome || '').split(' ')[0] || 'tudo bem'}! A assinatura de ${c.nome} está paga até ${c.pago_ate.split('-').reverse().join('/')}.`,
          'Para continuar registrando pacientes e consultas sem interrupção, pague o próximo período com Pix, ou ative a renovação automática no cartão, em Planos.'],
        botao: { texto: 'Abrir Planos', url: `${enderecoPublico()}/sistema#/planos` },
      }).then(() => { enviados++; }).catch((e) => console.error(`Lembrete de vencimento (conta ${c.id}): ${e.message}`));
    }
  }
  return enviados;
}
// uma vez por hora (o dia vira, e um servidor reiniciado não repete: a tabela guarda o que já foi).
// STRIPE_LEMBRETES=0 desliga (servidor de testes).
if (process.env.STRIPE_LEMBRETES !== '0') setTimeout(() => enviarLembretes().catch(() => {}), 60000).unref();
if (process.env.STRIPE_LEMBRETES !== '0') setInterval(() => { enviarLembretes().catch((e) => console.error(`Lembretes de vencimento: ${e.message}`)); }, 3600000).unref();
