// Pagamento online pela Stripe (src/stripe.js + src/planos-conta.js), de ponta a ponta, SEM a Stripe de verdade:
// este teste sobe um simulador da API da Stripe (porta 12111) que só registra os pedidos e responde objetos falsos,
// e assina os eventos do webhook com o mesmo segredo do servidor.
// Servidor ligado em 127.0.0.1:3000 com subdomínios e estas variáveis (nenhuma chave real):
//   STRIPE_SECRET_KEY=sk_test_simulador STRIPE_WEBHOOK_SECRET=whsec_teste_local STRIPE_API_BASE=http://127.0.0.1:12111
//   STRIPE_LEMBRETES=0 STRIPE_CAPACIDADES_SEG=0 FASE_BETA=0 (a fase BETA bloqueia pagamento novo)
// Também confere o plano restrito (so_contas, migração 032): só a conta liberada vê e paga.
// Cria as próprias contas e apaga tudo no fim.
import http from 'node:http';
import crypto from 'node:crypto';
process.loadEnvFile(new URL('../../.env', import.meta.url));
process.env.STRIPE_SECRET_KEY ||= 'sk_test_simulador';
process.env.STRIPE_WEBHOOK_SECRET ||= 'whsec_teste_local';
process.env.STRIPE_API_BASE ||= 'http://127.0.0.1:12111';
process.env.STRIPE_LEMBRETES = '0';
const { pool } = await import('../../src/db.js');
const { hashSenha } = await import('../../src/auth.js');
const { enviarLembretes, assinaturaValida, aplicarPlanosAgendados } = await import('../../src/stripe.js');

let falhas = 0;
const ok = (c, m) => { console.log(`${c ? 'OK    ' : 'FALHOU'} ${m}`); if (!c) falhas++; };
const PORTA = 3000;

// ---------- simulador da API da Stripe ----------
const pedidos = [];
// capacidades da conta Stripe (o servidor de teste roda com STRIPE_CAPACIDADES_SEG=0: pergunta a cada pedido)
let capacidades = { card_payments: 'active', pix_payments: 'active' };
const estadoSub = {}; // sub_… → { status: 'trialing'|'active', recusar: true (cartão recusa a diferença) }
const faturaDoIntent = {}; // pi_… → in_… (pagamento de fatura do cartão)
const precosSim = {}; // price_… → { id, object, metadata } (o metadata tipo=vaga separa o item das vagas)
const itensSub = {}; // sub_… → itens da assinatura [{ id, price, quantity }] (começa só com o do plano)
const itensDe = (s) => (itensSub[s] ??= [{ id: 'si_teste', price: { id: 'price_plano', metadata: {} }, quantity: 1 }]);
// aplica items[i][id|price|quantity|deleted] de um POST /v1/subscriptions/:id
function aplicarItens(s, dados) {
  for (let i = 0; dados[`items[${i}][id]`] || dados[`items[${i}][price]`]; i++) {
    const g = (k) => dados[`items[${i}][${k}]`];
    const lista = itensDe(s);
    const it = g('id') ? lista.find((x) => x.id === g('id')) : null;
    if (g('deleted') === 'true') { if (it) lista.splice(lista.indexOf(it), 1); continue; }
    const preco = g('price') ? precosSim[g('price')] || { id: g('price'), metadata: {} } : null;
    if (it) { if (preco) it.price = preco; if (g('quantity')) it.quantity = Number(g('quantity')); } else lista.push({ id: `si_${++seq}`, price: preco, quantity: Number(g('quantity') || 1) });
  }
}
let seq = 0;
const simulador = http.createServer((req, res) => {
  let corpo = '';
  req.on('data', (c) => { corpo += c; });
  req.on('end', () => {
    const dados = Object.fromEntries(new URLSearchParams(corpo));
    pedidos.push({ metodo: req.method, caminho: req.url, dados, auth: req.headers.authorization || '', versao: req.headers['stripe-version'] || '' });
    // como a Stripe na versão endive: payment_method_types no Checkout é erro 400
    if (req.url === '/v1/checkout/sessions' && Object.keys(dados).some((k) => k.startsWith('payment_method_types'))) {
      res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ error: { message: 'Received unknown parameter: payment_method_types' } }));
    }
    const id = (p) => `${p}_${++seq}`;
    const responder = (o, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (!/^Bearer sk_test_/.test(req.headers.authorization || '')) return responder({ error: { message: 'chave inválida' } }, 401);
    if (req.url === '/v1/account') return responder({ id: 'acct_teste', object: 'account', capabilities: capacidades });
    if (req.url === '/v1/customers') return responder({ id: id('cus'), object: 'customer' });
    if (req.url === '/v1/prices') { const p = { id: id('price'), object: 'price', unit_amount: Number(dados.unit_amount), metadata: dados['metadata[tipo]'] ? { tipo: dados['metadata[tipo]'] } : {} }; precosSim[p.id] = p; return responder(p); }
    if (req.url === '/v1/coupons') return responder({ id: id('cupom'), object: 'coupon' });
    if (req.url === '/v1/checkout/sessions' && dados['line_items[0][price]'] === 'price_sumiu') return responder({ error: { code: 'resource_missing', message: "No such price: 'price_sumiu'" } }, 400);
    if (req.url === '/v1/checkout/sessions') { const s = id('cs'); return responder({ id: s, object: 'checkout.session', url: `https://checkout.stripe.com/c/pay/${s}` }); }
    if (req.url === '/v1/billing_portal/sessions') return responder({ id: id('bps'), url: 'https://billing.stripe.com/p/session/teste' });
    // prévia da troca no cartão: a Stripe calcularia a diferença proporcional (aqui, um valor fixo)
    if (req.url === '/v1/invoices/create_preview') return responder({ object: 'invoice', amount_due: 1234 });
    const expira = req.url.match(/^\/v1\/checkout\/sessions\/([\w-]+)\/expire$/);
    if (expira) return responder({ id: expira[1], object: 'checkout.session', status: 'expired' });
    // de qual fatura é um pagamento do cartão (estorno/contestação chegam pelo payment_intent)
    if (req.url.startsWith('/v1/invoice_payments')) {
      const pi = new URL(req.url, 'http://x').searchParams.get('payment[payment_intent]');
      return responder({ object: 'list', data: faturaDoIntent[pi] ? [{ object: 'invoice_payment', invoice: faturaDoIntent[pi] }] : [] });
    }
    const sub = req.url.match(/^\/v1\/subscriptions\/([\w-]+)$/);
    if (sub) {
      const e = estadoSub[sub[1]] || {};
      if (req.method === 'DELETE') return responder({ id: sub[1], object: 'subscription', status: 'canceled' });
      const base = () => ({ id: sub[1], object: 'subscription', status: e.status || 'active', items: { data: structuredClone(itensDe(sub[1])) } });
      // cartão que recusa a diferença: a troca fica pendente (pending_if_incomplete) e os itens não mudam
      if (req.method === 'POST' && dados.payment_behavior === 'pending_if_incomplete' && e.recusar) return responder({ ...base(), pending_update: { expires_at: 1 } });
      if (req.method === 'POST') aplicarItens(sub[1], dados);
      return responder(base());
    }
    return responder({ error: { message: 'rota do simulador não existe' } }, 404);
  });
});
await new Promise((r) => simulador.listen(12111, '127.0.0.1', r));
const ultimo = (caminho) => pedidos.filter((p) => p.caminho === caminho).at(-1)?.dados || {};

// ---------- HTTP para o Ervo ----------
function req(host, metodo, caminho, { corpo, cookie, cabecalhos = {}, cru } = {}) {
  return new Promise((resolve) => {
    const dados = cru ?? (corpo !== undefined ? Buffer.from(JSON.stringify(corpo)) : null);
    const r = http.request({ host: '127.0.0.1', port: PORTA, agent: false, method: metodo, path: caminho, headers: {
      Host: host, ...(dados ? { 'Content-Type': 'application/json', 'Content-Length': dados.length } : {}),
      ...(metodo !== 'GET' && !cabecalhos['Stripe-Signature'] ? { Origin: `http://${host}` } : {}), ...(cookie ? { Cookie: cookie } : {}), ...cabecalhos,
    } }, (res) => {
      const partes = []; res.on('data', (c) => partes.push(c));
      res.on('end', () => { const t = Buffer.concat(partes).toString('utf8'); let j = null; try { j = JSON.parse(t); } catch { /* texto */ } resolve({ status: res.statusCode, dados: j, cookie: res.headers['set-cookie']?.[0]?.split(';')[0] }); });
    });
    r.on('error', (e) => resolve({ status: 0, erro: e.code }));
    if (dados) r.write(dados); r.end();
  });
}
const contas = [];
const planosCriados = [];
const t = Date.now().toString(36);
async function criarConta(rotulo, { testeDias = 10, papel2 = null } = {}) {
  const slug = `stripe-${rotulo}-${t}`;
  const { rows } = await pool.query(`INSERT INTO contas (nome, slug, teste_ate, plano_id) VALUES ($1, $2, CURRENT_DATE + $3::int,
    (SELECT id FROM planos_assinatura WHERE ativo = 1 ORDER BY ordem, id LIMIT 1)) RETURNING id`, [`Teste Stripe ${rotulo}`, slug, testeDias]);
  const id = rows[0].id;
  contas.push(id);
  const host = `${slug}.localhost:${PORTA}`;
  const entrar = async (papel, email) => {
    await pool.query(`INSERT INTO usuarios (conta_id, nome, email, senha_hash, papel) VALUES ($1, $2, $3, $4, $5)`, [id, `${papel} ${rotulo}`, email, await hashSenha('senhaTeste1'), papel]);
    const r = await req(host, 'POST', '/api/auth/entrar', { corpo: { email, senha: 'senhaTeste1' } });
    if (r.status !== 200 || !r.cookie) throw new Error(`login ${rotulo}/${papel}: ${r.status}`);
    return { id, host, cookie: r.cookie, email };
  };
  const dona = await entrar('dono', `${slug}@stripe.test`);
  if (papel2) dona.outro = await entrar(papel2, `${papel2}-${slug}@stripe.test`);
  return dona;
}
const api = (c, metodo, caminho, corpo) => req(c.host, metodo, caminho, { cookie: c.cookie, corpo });
const conta = async (id) => (await pool.query('SELECT * FROM contas WHERE id = $1', [id])).rows[0];
const isoBR = (ms) => new Date(ms).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const somar = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// evento assinado como a Stripe faz (t=…,v1=HMAC-SHA256("t.corpo"))
let evSeq = 0;
function assinar(corpo, { segredo = process.env.STRIPE_WEBHOOK_SECRET, quando = Math.floor(Date.now() / 1000) } = {}) {
  return `t=${quando},v1=${crypto.createHmac('sha256', segredo).update(`${quando}.${corpo}`).digest('hex')}`;
}
async function evento(tipo, objeto, opcoes = {}) {
  const id = opcoes.id || `evt_teste_${t}_${++evSeq}`;
  const corpo = JSON.stringify({ id, object: 'event', type: tipo, data: { object: objeto } });
  const assinatura = opcoes.assinatura ?? assinar(corpo, opcoes);
  const r = await req(`localhost:${PORTA}`, 'POST', '/api/stripe/webhook', { cru: Buffer.from(corpo), cabecalhos: { 'Stripe-Signature': assinatura, 'Content-Type': 'application/json' } });
  return { ...r, id };
}

// os ids de preço que o simulador inventa não podem ficar guardados nos planos (nem os de antes, nem os desta rodada)
const esquecerPrecos = () => pool.query('UPDATE planos_assinatura SET stripe_preco = NULL, stripe_preco_chave = NULL, stripe_preco_vaga = NULL, stripe_preco_vaga_chave = NULL');
try {
  await esquecerPrecos();
  const planos = (await pool.query('SELECT * FROM planos_assinatura WHERE ativo = 1 ORDER BY ordem, dias, id')).rows;
  // a conta A tem 2 acessos (dona + secretária): planos em que a equipe cabe; um em que não cabe
  const cabe2 = planos.filter((p) => !p.max_usuarios || p.max_usuarios >= 2);
  const mensal = cabe2.find((p) => p.dias < 360);
  const anual = cabe2.find((p) => p.dias >= 360);
  const outro = cabe2.find((p) => p.id !== mensal.id);
  const pequeno = planos.find((p) => p.max_usuarios === 1);
  const A = await criarConta('a', { papel2: 'secretaria' });
  const hoje = isoBR(Date.now());

  // ---------- abrir o pagamento ----------
  let r = await api(A, 'GET', '/api/assinatura');
  ok(r.status === 200 && r.dados.pagamento_online === true && r.dados.pode_pagar === true && !r.dados.cartao, 'com as chaves no servidor, o pagamento online aparece e a conta pode pagar');
  r = await api(A.outro, 'POST', '/api/assinatura/pagar', { plano_id: mensal.id, forma: 'cartao' });
  ok(r.status === 403, `só a responsável paga (secretária recebe ${r.status})`);
  r = await api(A, 'POST', '/api/assinatura/pagar', { plano_id: 999999, forma: 'cartao' });
  ok(r.status === 400, 'plano que não existe é recusado');
  r = await api(A, 'POST', '/api/assinatura/pagar', { plano_id: mensal.id, forma: 'boleto' });
  ok(r.status === 400, 'forma de pagamento fora da lista é recusada');
  if (pequeno) {
    r = await api(A, 'POST', '/api/assinatura/pagar', { plano_id: pequeno.id, forma: 'cartao' });
    ok(r.status === 409, `plano em que a equipe não cabe é recusado (${pequeno.nome}, ${r.status})`);
  }
  r = await req(A.host, 'POST', '/api/assinatura/pagar', { corpo: { plano_id: mensal.id, forma: 'cartao' } });
  ok(r.status === 401, 'sem login, não abre pagamento');

  r = await api(A, 'POST', '/api/assinatura/pagar', { plano_id: mensal.id, forma: 'cartao', preco: 1 });
  const sc = ultimo('/v1/checkout/sessions'), pr = ultimo('/v1/prices'), cl = ultimo('/v1/customers');
  const fimTeste = Math.floor(Date.parse(`${somar(somar(hoje, 10), 1)}T00:00:00-03:00`) / 1000);
  ok(r.status === 200 && /^https:\/\/checkout\.stripe\.com\//.test(r.dados.url), 'cartão: devolve o endereço do Checkout da Stripe');
  ok(cl.email === A.email && cl['metadata[conta_id]'] === String(A.id), 'cliente criado na Stripe com o e-mail da responsável e o id da conta');
  ok(pr.currency === 'brl' && pr.unit_amount === String(Math.round(mensal.preco * 100)) && pr['recurring[interval]'] === 'month' && pr['recurring[interval_count]'] === '1',
    `preço recorrente sai do servidor (${pr.unit_amount} centavos/mês), não do pedido`);
  ok(sc.mode === 'subscription' && sc['allowed_payment_method_types[0]'] === 'card' && sc['subscription_data[trial_end]'] === String(fimTeste)
    && sc['subscription_data[metadata][conta_id]'] === String(A.id) && sc.locale === 'pt-BR' && /\/sistema\?pagamento=ok#\/planos$/.test(sc.success_url),
  'cartão: assinatura que só cobra no fim do teste grátis (trial_end), com a conta nos metadados');
  ok(pedidos.length > 0 && pedidos.every((p) => p.versao === '2026-09-30.endive'), 'toda chamada à Stripe vai com a versão da API fixa (Stripe-Version: 2026-09-30.endive)');
  const precosAntes = pedidos.filter((p) => p.caminho === '/v1/prices').length;
  r = await api(A, 'POST', '/api/assinatura/pagar', { plano_id: mensal.id, forma: 'cartao' });
  ok(r.status === 200 && pedidos.filter((p) => p.caminho === '/v1/prices').length === precosAntes && pedidos.filter((p) => p.caminho === '/v1/customers').length === 1,
    'o preço e o cliente da Stripe são reaproveitados (não cria de novo a cada clique)');

  // preço guardado que não existe mais na Stripe (outra conta Stripe, preço apagado): o servidor cria outro e segue
  await pool.query(`UPDATE planos_assinatura SET stripe_preco = 'price_sumiu', stripe_preco_chave = $1 WHERE id = $2`, [`test|${Number(mensal.preco).toFixed(2)}|${mensal.dias}`, mensal.id]);
  r = await api(A, 'POST', '/api/assinatura/pagar', { plano_id: mensal.id, forma: 'cartao' });
  const recriado = (await pool.query('SELECT stripe_preco FROM planos_assinatura WHERE id = $1', [mensal.id])).rows[0].stripe_preco;
  ok(r.status === 200 && /^price_\d+$/.test(recriado), `preço que sumiu da Stripe é recriado (${recriado})`);

  r = await api(A, 'POST', '/api/assinatura/pagar', { plano_id: anual.id, forma: 'pix' });
  const sp = ultimo('/v1/checkout/sessions');
  ok(r.status === 200 && sp.mode === 'payment' && sp['allowed_payment_method_types[0]'] === 'pix' && sp['line_items[0][price_data][unit_amount]'] === String(Math.round(anual.preco * 100))
    && sp['metadata[dias]'] === String(anual.dias) && sp['metadata[forma]'] === 'pix', `Pix: pagamento avulso de ${anual.dias} dias com o valor do plano`);

  // ---------- webhook: assinatura ----------
  const pixPago = { id: 'cs_pix_1', object: 'checkout.session', mode: 'payment', payment_status: 'paid', amount_total: Math.round(anual.preco * 100), payment_intent: `pi_${t}_1`,
    customer: 'cus_1', metadata: { conta_id: String(A.id), plano_id: String(anual.id), forma: 'pix', dias: String(anual.dias), cupom_id: '' } };
  r = await evento('checkout.session.completed', pixPago, { assinatura: '' });
  ok(r.status === 400, 'webhook sem assinatura é recusado');
  r = await evento('checkout.session.completed', pixPago, { segredo: 'whsec_outro' });
  ok(r.status === 400, 'webhook assinado com outro segredo é recusado');
  r = await evento('checkout.session.completed', pixPago, { quando: Math.floor(Date.now() / 1000) - 600 });
  ok(r.status === 400, 'webhook com assinatura velha (10 min) é recusado');
  ok((await conta(A.id)).pago_ate === null, 'nada mudou na conta com os webhooks recusados');
  ok(assinaturaValida(Buffer.from('{}'), assinar('{}')) && !assinaturaValida(Buffer.from('{ }'), assinar('{}')), 'assinatura vale só para o corpo exato (um espaço a mais invalida)');

  // ---------- Pix pago ----------
  r = await evento('checkout.session.completed', pixPago);
  let c = await conta(A.id);
  const esperado = somar(somar(hoje, 10), anual.dias);
  ok(r.status === 200 && c.pago_ate === esperado && c.plano_id === anual.id, `Pix pago: soma ${anual.dias} dias depois do teste grátis (pago até ${c.pago_ate})`);
  const pags = (await pool.query('SELECT * FROM assinatura_pagamentos WHERE conta_id = $1', [A.id])).rows;
  ok(pags.length === 1 && pags[0].referencia === `stripe:pi_${t}_1` && pags[0].forma === 'Pix (Stripe)' && Math.abs(pags[0].valor - anual.preco) < 0.01, 'pagamento registrado (aparece no painel admin)');
  const repetido = await evento('checkout.session.completed', pixPago, { id: r.id });
  ok(repetido.status === 200 && repetido.dados?.repetido === true, 'o mesmo evento de novo é ignorado (a Stripe reenvia)');
  await evento('checkout.session.async_payment_succeeded', pixPago);
  c = await conta(A.id);
  ok(c.pago_ate === esperado && (await pool.query('SELECT 1 FROM assinatura_pagamentos WHERE conta_id = $1', [A.id])).rowCount === 1, 'o mesmo pagamento por outro evento não soma dias de novo');
  r = await api(A, 'GET', '/api/assinatura');
  ok(r.dados.situacao.situacao === 'ativa' && r.dados.portal === true && r.dados.pode_pagar === true, 'conta ativa; pode pagar o próximo período e ver os recibos no portal');

  // ---------- cartão: assinatura ----------
  const sub = `sub_${t}`;
  await evento('checkout.session.completed', { id: 'cs_cartao_1', object: 'checkout.session', mode: 'subscription', subscription: sub, customer: c.stripe_cliente,
    metadata: { conta_id: String(A.id), plano_id: String(mensal.id), forma: 'cartao' } });
  await evento('customer.subscription.created', { id: sub, object: 'subscription', status: 'trialing', customer: c.stripe_cliente, cancel_at_period_end: false, metadata: { conta_id: String(A.id), plano_id: String(mensal.id) } });
  c = await conta(A.id);
  r = await api(A, 'GET', '/api/assinatura');
  ok(c.stripe_assinatura === sub && c.stripe_status === 'trialing' && r.dados.cartao?.status === 'trialing' && r.dados.pode_pagar === false && r.dados.pode_trocar === true,
    'assinatura no cartão ligada à conta: não abre outro pagamento, troca de plano por "trocar"');
  r = await api(A, 'POST', '/api/assinatura/pagar', { plano_id: mensal.id, forma: 'pix' });
  ok(r.status === 409, 'com renovação automática no cartão, não abre um Pix por cima');
  const antes = (await conta(A.id)).pago_ate;
  await evento('invoice.paid', { id: `in_${t}_0`, object: 'invoice', customer: c.stripe_cliente, amount_paid: 0, lines: { data: [{ period: { start: 1, end: 2 } }] } });
  ok((await conta(A.id)).pago_ate === antes, 'fatura zerada (início do teste) não conta como pagamento');
  const fimPeriodo = Math.floor(Date.parse(`${somar(esperado, 30)}T15:00:00Z`) / 1000);
  await evento('invoice.paid', { id: `in_${t}_1`, object: 'invoice', customer: c.stripe_cliente, amount_paid: Math.round(mensal.preco * 100),
    parent: { subscription_details: { subscription: sub, metadata: { conta_id: String(A.id), plano_id: String(mensal.id) } } },
    lines: { data: [{ period: { start: fimPeriodo - 30 * 86400, end: fimPeriodo } }] } });
  c = await conta(A.id);
  ok(c.pago_ate === isoBR(fimPeriodo * 1000) && c.stripe_status === 'active' && c.plano_id === mensal.id, `fatura do cartão paga: pago até o fim do período da Stripe (${c.pago_ate})`);
  await evento('invoice.payment_failed', { id: `in_${t}_2`, object: 'invoice', customer: c.stripe_cliente });
  r = await api(A, 'GET', '/api/assinatura');
  ok(r.dados.cartao?.status === 'past_due', 'cartão recusado: a tela avisa para atualizar o cartão');

  r = await api(A, 'POST', '/api/assinatura/trocar', { plano_id: outro.id });
  const postsSub = pedidos.filter((p) => p.metodo === 'POST' && p.caminho === `/v1/subscriptions/${sub}`).map((p) => p.dados);
  const troca = postsSub.filter((d) => d['items[0][id]']).at(-1) || {};
  const metaTroca = postsSub.at(-1) || {};
  ok(r.status === 200 && troca['items[0][id]'] === 'si_teste' && /^price_/.test(troca['items[0][price]']) && troca.proration_behavior === 'always_invoice'
    && troca.payment_behavior === 'pending_if_incomplete' && metaTroca['metadata[plano_id]'] === String(outro.id) && (await conta(A.id)).plano_id === outro.id,
  `troca de plano no cartão ativo: cobra a diferença na hora e só então muda o plano (${outro.nome})`);
  r = await api(A.outro, 'POST', '/api/assinatura/trocar', { plano_id: mensal.id });
  ok(r.status === 403, 'secretária não troca o plano');
  r = await api(A, 'POST', '/api/assinatura/portal', {});
  ok(r.status === 200 && /^https:\/\/billing\.stripe\.com\//.test(r.dados.url) && ultimo('/v1/billing_portal/sessions').customer === c.stripe_cliente, 'portal da Stripe aberto para o cliente da conta');

  await evento('customer.subscription.deleted', { id: sub, object: 'subscription', status: 'canceled', customer: c.stripe_cliente, metadata: { conta_id: String(A.id) } });
  c = await conta(A.id);
  r = await api(A, 'GET', '/api/assinatura');
  ok(!c.stripe_assinatura && c.pago_ate === isoBR(fimPeriodo * 1000) && r.dados.pode_pagar === true && !r.dados.cartao, 'assinatura cancelada: a conta segue até o pago_ate e pode pagar de novo');
  r = await evento('invoice.paid', { id: `in_${t}_x`, object: 'invoice', customer: 'cus_de_ninguem', amount_paid: 100, lines: { data: [{ period: { start: 1, end: 2 } }] } });
  ok(r.status === 200, 'evento de cliente que não é de nenhuma conta é aceito e ignorado');

  // ---------- pagamento seguro: o plano só muda quando pago; desconto de 1ª cobrança uma vez; estorno e contestação ----------
  const C = await criarConta('c'); // só a dona, 10 dias de teste grátis
  const p1 = mensal, p2 = outro;
  const pixDe = (n, plano, centavos, extra = {}) => ({ id: `cs_pix_c${n}`, object: 'checkout.session', mode: 'payment', payment_status: 'paid', amount_total: centavos,
    payment_intent: `pi_${t}_c${n}`, customer: 'cus_c', metadata: { conta_id: String(C.id), plano_id: String(plano.id), forma: 'pix', dias: '30', cupom_id: '', preco: Number(plano.preco).toFixed(2), ...extra } });
  await evento('checkout.session.completed', pixDe(1, p1, Math.round(p1.preco * 100)));
  c = await conta(C.id);
  const pagoC1 = c.pago_ate;
  ok(c.plano_id === p1.id && pagoC1 === somar(somar(hoje, 10), 30), 'Pix no teste grátis: o plano pago vale já');
  await evento('checkout.session.completed', pixDe(2, p2, Math.round(p2.preco * 100)));
  c = await conta(C.id);
  ok(c.plano_id === p1.id && c.plano_proximo === p2.id && c.plano_proximo_em === somar(pagoC1, 1) && c.pago_ate === somar(pagoC1, 30),
    `Pix de outro plano com período pago em andamento: o plano novo espera até ${c.plano_proximo_em}, não vale já`);
  r = await api(C, 'GET', '/api/assinatura');
  ok(r.dados.plano_proximo?.id === p2.id && r.dados.plano_proximo?.em === somar(pagoC1, 1), 'a tela Planos mostra o plano que entra depois');
  await aplicarPlanosAgendados();
  ok((await conta(C.id)).plano_id === p1.id, 'antes da data, o plano agendado não entra');
  await pool.query('UPDATE contas SET plano_proximo_em = CURRENT_DATE WHERE id = $1', [C.id]);
  await aplicarPlanosAgendados();
  c = await conta(C.id);
  ok(c.plano_id === p2.id && !c.plano_proximo && !c.plano_proximo_em, 'na data, o plano agendado entra sozinho');

  // o achado: com o período pago no Pix, abrir o cartão de outro plano não dá esse plano de graça até a 1ª cobrança
  const subC1 = `sub_${t}_c1`;
  await evento('checkout.session.completed', { id: 'cs_cartao_c1', object: 'checkout.session', mode: 'subscription', subscription: subC1, customer: 'cus_c',
    metadata: { conta_id: String(C.id), plano_id: String(p1.id), forma: 'cartao' } });
  c = await conta(C.id);
  ok(c.stripe_assinatura === subC1 && c.plano_id === p2.id && c.plano_proximo === p1.id && !c.plano_proximo_em, 'cartão aberto durante um período pago: o plano novo espera a 1ª fatura paga');
  await evento('customer.subscription.updated', { id: subC1, object: 'subscription', status: 'trialing', customer: 'cus_c', metadata: { conta_id: String(C.id), plano_id: String(p1.id) } });
  ok((await conta(C.id)).plano_id === p2.id, 'evento da assinatura não troca o plano (só pagamento troca)');
  await evento('customer.subscription.deleted', { id: subC1, object: 'subscription', status: 'canceled', customer: 'cus_c', metadata: { conta_id: String(C.id) } });
  c = await conta(C.id);
  ok(!c.stripe_assinatura && c.plano_id === p2.id && !c.plano_proximo, 'cancelou antes da 1ª cobrança: o plano que esperava cai e o plano pago continua');

  // uma sessão de pagamento aberta por conta
  pedidos.length = 0;
  await api(C, 'POST', '/api/assinatura/pagar', { plano_id: p1.id, forma: 'pix' });
  const primeiraSessao = (await conta(C.id)).stripe_checkout;
  r = await api(C, 'POST', '/api/assinatura/pagar', { plano_id: p1.id, forma: 'pix' });
  ok(r.status === 200 && !!primeiraSessao && pedidos.some((p) => p.caminho === `/v1/checkout/sessions/${primeiraSessao}/expire`) && (await conta(C.id)).stripe_checkout !== primeiraSessao,
    'abrir outro pagamento expira a sessão anterior na Stripe (uma aberta por conta)');

  // desconto de primeira cobrança num Pix de quem já pagou (várias sessões abertas): só os dias proporcionais
  const antesC = (await conta(C.id)).pago_ate;
  await evento('checkout.session.completed', pixDe(3, p2, Math.round(p2.preco * 10), { cupom_id: '999999' })); // 90% de desconto
  c = await conta(C.id);
  const pg3 = (await pool.query('SELECT * FROM assinatura_pagamentos WHERE referencia = $1', [`stripe:pi_${t}_c3`])).rows[0];
  ok(pg3?.dias === 3 && pg3.cupom_id === null && /proporcional/.test(pg3.observacoes || '') && c.pago_ate === somar(antesC, 3),
    `desconto de 1ª cobrança numa conta que já pagou: entram só ${pg3?.dias} de 30 dias (proporcional ao valor pago)`);

  // duas assinaturas no cartão: fica a mais nova, sem o desconto de primeira cobrança
  const subC2 = `sub_${t}_c2`, subC3 = `sub_${t}_c3`;
  await evento('checkout.session.completed', { id: 'cs_cartao_c2', object: 'checkout.session', mode: 'subscription', subscription: subC2, customer: 'cus_c',
    metadata: { conta_id: String(C.id), plano_id: String(p2.id), forma: 'cartao' } });
  pedidos.length = 0;
  await evento('checkout.session.completed', { id: 'cs_cartao_c3', object: 'checkout.session', mode: 'subscription', subscription: subC3, customer: 'cus_c',
    total_details: { amount_discount: 500 }, metadata: { conta_id: String(C.id), plano_id: String(p2.id), forma: 'cartao' } });
  c = await conta(C.id);
  ok(c.stripe_assinatura === subC3 && pedidos.some((p) => p.metodo === 'DELETE' && p.caminho === `/v1/subscriptions/${subC2}`), 'segunda assinatura no cartão: a anterior é cancelada (uma por conta)');
  ok(pedidos.some((p) => p.metodo === 'POST' && p.caminho === `/v1/subscriptions/${subC3}` && p.dados.discounts === ''), 'o desconto de 1ª cobrança sai da assinatura nova de quem já pagou');

  // estorno do Pix (30 dias): metade e depois o resto
  const pagoAntesEstorno = (await conta(C.id)).pago_ate;
  const valorC1 = Math.round(p1.preco * 100);
  const diasEstornados = async (ref) => (await pool.query('SELECT dias_estornados FROM assinatura_pagamentos WHERE referencia = $1', [ref])).rows[0]?.dias_estornados;
  await evento('charge.refunded', { id: `ch_${t}_c1`, object: 'charge', amount: valorC1, amount_refunded: Math.round(valorC1 / 2), payment_intent: `pi_${t}_c1` });
  ok((await diasEstornados(`stripe:pi_${t}_c1`)) === 15 && (await conta(C.id)).pago_ate === somar(pagoAntesEstorno, -15), 'estorno de metade do Pix: tira metade dos dias (15)');
  await evento('charge.refunded', { id: `ch_${t}_c1`, object: 'charge', amount: valorC1, amount_refunded: valorC1, payment_intent: `pi_${t}_c1` });
  ok((await diasEstornados(`stripe:pi_${t}_c1`)) === 30 && (await conta(C.id)).pago_ate === somar(pagoAntesEstorno, -30), 'estorno total: tira o resto (30 no total), sem descontar duas vezes');
  const valorEstornado = async (ref) => (await pool.query('SELECT valor, valor_estornado FROM assinatura_pagamentos WHERE referencia = $1', [ref])).rows[0];
  let ve = await valorEstornado(`stripe:pi_${t}_c1`);
  ok(ve && ve.valor_estornado === ve.valor, `estorno total: valor_estornado = valor do pagamento (${ve?.valor_estornado})`);

  // fatura do cartão: o plano vem do preço cobrado (não do metadata, que pode estar velho); contestação e contestação ganha
  await pool.query('UPDATE planos_assinatura SET stripe_preco = $1 WHERE id = $2', [`price_${t}_p1`, p1.id]);
  c = await conta(C.id);
  const fimC = Math.floor(Date.parse(`${somar(c.pago_ate, 30)}T15:00:00Z`) / 1000);
  faturaDoIntent[`pi_${t}_inv`] = `in_${t}_c1`;
  await evento('invoice.paid', { id: `in_${t}_c1`, object: 'invoice', customer: 'cus_c', amount_paid: Math.round(p1.preco * 100),
    parent: { subscription_details: { subscription: subC3, metadata: { conta_id: String(C.id), plano_id: String(p2.id) } } },
    lines: { data: [{ amount: Math.round(p1.preco * 100), pricing: { price_details: { price: `price_${t}_p1` } }, period: { start: fimC - 30 * 86400, end: fimC } }] } });
  c = await conta(C.id);
  ok(c.plano_id === p1.id && c.pago_ate === isoBR(fimC * 1000) && !c.plano_proximo, 'fatura paga: o plano é o do preço cobrado, e o plano que esperava sai');
  const pagoAntesContestacao = c.pago_ate;
  pedidos.length = 0;
  await evento('charge.dispute.created', { id: `dp_${t}_1`, object: 'dispute', amount: Math.round(p1.preco * 100), payment_intent: `pi_${t}_inv`, status: 'needs_response' });
  c = await conta(C.id);
  ok(c.pago_ate === somar(pagoAntesContestacao, -30) && pedidos.some((p) => p.metodo === 'DELETE' && p.caminho === `/v1/subscriptions/${subC3}`),
    'contestação da fatura do cartão: tira os 30 dias e cancela a renovação');
  await evento('charge.dispute.closed', { id: `dp_${t}_1`, object: 'dispute', amount: Math.round(p1.preco * 100), payment_intent: `pi_${t}_inv`, status: 'won' });
  ok((await conta(C.id)).pago_ate === pagoAntesContestacao, 'contestação ganha: os dias voltam');
  ve = await valorEstornado(`stripe:in_${t}_c1`);
  ok(ve && ve.valor_estornado === 0, 'contestação ganha: valor_estornado volta a 0');

  // troca no cartão: recusada pelo cartão não troca; em teste na Stripe com período pago, espera a 1ª fatura
  await evento('customer.subscription.updated', { id: subC3, object: 'subscription', status: 'active', customer: 'cus_c', metadata: { conta_id: String(C.id) } });
  estadoSub[subC3] = { status: 'active', recusar: true };
  r = await api(C, 'POST', '/api/assinatura/trocar', { plano_id: p2.id });
  ok(r.status === 402 && (await conta(C.id)).plano_id === p1.id, `cartão recusa a diferença: a troca não acontece (${r.status})`);
  estadoSub[subC3] = { status: 'trialing' };
  await pool.query('UPDATE contas SET pago_ate = CURRENT_DATE + 20 WHERE id = $1', [C.id]);
  r = await api(C, 'POST', '/api/assinatura/trocar', { plano_id: p2.id });
  c = await conta(C.id);
  ok(r.status === 200 && c.plano_id === p1.id && c.plano_proximo === p2.id && /primeira cobrança/.test(r.dados?.aviso || ''), 'em teste na Stripe com período pago: a troca espera a 1ª fatura');

  // ---------- conta vencida consegue pagar ----------
  const B = await criarConta('b', { testeDias: -10 }); // só a dona: qualquer plano cabe
  r = await api(B, 'GET', '/api/assinatura');
  const vencida = r.dados?.situacao?.somente_leitura === true;
  r = await api(B, 'POST', '/api/assinatura/pagar', { plano_id: mensal.id, forma: 'cartao' });
  ok(vencida && r.status === 200 && !('subscription_data[trial_end]' in ultimo('/v1/checkout/sessions')), 'conta vencida (somente leitura) consegue pagar; sem teste, o cartão cobra na hora');

  // ---------- conta Stripe ainda em análise: só aparece o que já foi liberado ----------
  capacidades = { card_payments: 'active', pix_payments: 'pending' };
  r = await api(B, 'GET', '/api/assinatura');
  ok(r.dados.pagamento_online === true && r.dados.formas.cartao === true && r.dados.formas.pix === false, 'Pix em análise na Stripe: só o cartão aparece');
  r = await api(B, 'POST', '/api/assinatura/pagar', { plano_id: mensal.id, forma: 'pix' });
  ok(r.status === 409, `Pix em análise: o servidor não abre o pagamento (${r.status})`);
  capacidades = { card_payments: 'pending', pix_payments: 'pending' };
  r = await api(B, 'GET', '/api/assinatura');
  const emAnalise = r.dados.pagamento_online === false && r.dados.formas.cartao === false;
  r = await api(B, 'POST', '/api/assinatura/pagar', { plano_id: mensal.id, forma: 'cartao' });
  ok(emAnalise && r.status === 409 && /liberando/.test(r.dados?.erro || ''), 'conta Stripe toda em análise: "em breve" e nenhum pagamento é aberto');
  capacidades = { card_payments: 'active', pix_payments: 'active' };

  // ---------- lembrete de vencimento (Pix) ----------
  await pool.query(`UPDATE contas SET pago_ate = CURRENT_DATE + 3, teste_ate = CURRENT_DATE - 30, stripe_assinatura = NULL WHERE id = $1`, [B.id]);
  const n1 = await enviarLembretes({ apenas: [B.id] });
  const n2 = await enviarLembretes({ apenas: [B.id] });
  ok(n1 === 1 && n2 === 0, `lembrete 3 dias antes do vencimento: enviado uma vez só (${n1}, depois ${n2})`);

  // ---------- plano restrito (so_contas): só a conta liberada vê e paga ----------
  const R1 = await criarConta('rest1');
  const R2 = await criarConta('rest2');
  const restrito = (await pool.query(`INSERT INTO planos_assinatura (nome, preco, dias, max_usuarios, ativo, ordem, recursos, so_contas)
    VALUES ($1, 1, 30, 5, 1, -1, '{"site": true}', $2) RETURNING *`, [`Teste ${t}`, JSON.stringify([R1.id])])).rows[0];
  planosCriados.push(restrito.id);
  r = await req(`localhost:${PORTA}`, 'GET', '/api/auth/planos');
  ok(r.status === 200 && !r.dados.some((p) => p.id === restrito.id), 'plano restrito não aparece na página de preços');
  r = await api(R1, 'GET', '/api/assinatura');
  ok(r.dados.planos.some((p) => p.id === restrito.id), 'a conta liberada vê o plano restrito');
  r = await api(R2, 'GET', '/api/assinatura');
  ok(!r.dados.planos.some((p) => p.id === restrito.id), 'outra conta não vê o plano restrito');
  r = await api(R2, 'POST', '/api/assinatura/pagar', { plano_id: restrito.id, forma: 'cartao' });
  ok(r.status === 400, `outra conta não paga o plano restrito (${r.status})`);
  r = await api(R2, 'POST', '/api/assinatura/plano', { plano_id: restrito.id });
  ok(r.status === 400, `outra conta não escolhe o plano restrito (${r.status})`);
  pedidos.length = 0;
  r = await api(R1, 'POST', '/api/assinatura/pagar', { plano_id: restrito.id, forma: 'cartao' });
  const sesR = pedidos.find((p) => p.caminho === '/v1/checkout/sessions');
  ok(r.status === 200 && sesR?.dados['metadata[plano_id]'] === String(restrito.id), `a conta liberada paga o plano restrito (R$ 1,00) no cartão (${r.status})`);
  const precoR = pedidos.find((p) => p.caminho === '/v1/prices' && p.metodo === 'POST');
  ok(precoR?.dados.unit_amount === '100', `preço do plano restrito criado na Stripe: 100 centavos (${precoR?.dados.unit_amount})`);

  r = await api(R2, 'POST', '/api/assinatura/subir', { plano_id: restrito.id });
  ok(r.status === 400, `outra conta não sobe para o plano restrito pagando a diferença (${r.status})`);

  // ---------- subir de plano pagando só a diferença (descer não cobra) ----------
  const mensais = planos.filter((p) => p.dias < 360).sort((a, b) => a.preco - b.preco); // contas D e F só com a dona: qualquer plano cabe
  const barato = mensais[0], caro = mensais.at(-1);
  if (caro && barato && Number(caro.preco) > Number(barato.preco) && caro.nome !== barato.nome) {
    // Pix: período pago no plano barato, faltando 20 dias (contando hoje)
    const D = await criarConta('d');
    await pool.query('UPDATE contas SET plano_id = $1, teste_ate = CURRENT_DATE - 30, pago_ate = CURRENT_DATE + 19 WHERE id = $2', [barato.id, D.id]);
    const esperadoDif = Math.ceil((caro.preco / caro.dias - barato.preco / barato.dias) * 20 * 100 - 1e-6) / 100;
    r = await api(D, 'GET', '/api/assinatura');
    const difD = r.dados.diferencas?.[caro.id];
    ok(difD?.valor === esperadoDif && difD?.dias === 20 && !r.dados.diferencas?.[barato.id],
      `Pix: subir de ${barato.nome} para ${caro.nome} faltando 20 dias custa só a diferença (${difD?.valor}; esperado ${esperadoDif})`);
    r = await api(D, 'POST', '/api/assinatura/previa', { plano_id: caro.id });
    ok(r.status === 200 && r.dados.cobra_agora === esperadoDif && /Você paga agora/.test(r.dados.mensagem || ''), 'a prévia mostra "Você paga agora" com o mesmo valor do servidor');
    pedidos.length = 0;
    r = await api(D, 'POST', '/api/assinatura/subir', { plano_id: caro.id });
    const sd = pedidos.find((p) => p.caminho === '/v1/checkout/sessions')?.dados || {};
    ok(r.status === 200 && sd['line_items[0][price_data][unit_amount]'] === String(Math.round(esperadoDif * 100)) && sd['metadata[forma]'] === 'pix_diferenca'
      && sd['allowed_payment_method_types[0]'] === 'pix' && !sd['discounts[0][coupon]'], 'Pix só da diferença aberto com o valor do servidor, sem cupom');
    const pagoD = (await conta(D.id)).pago_ate;
    await evento('checkout.session.completed', { id: 'cs_dif_d', object: 'checkout.session', mode: 'payment', payment_status: 'paid', amount_total: Math.round(esperadoDif * 100),
      payment_intent: `pi_${t}_d1`, metadata: { conta_id: String(D.id), plano_id: String(caro.id), forma: 'pix_diferenca', dias_restantes: '20' } });
    c = await conta(D.id);
    const pgD = (await pool.query('SELECT dias, valor FROM assinatura_pagamentos WHERE referencia = $1', [`stripe:pi_${t}_d1`])).rows[0];
    ok(c.plano_id === caro.id && c.pago_ate === pagoD && pgD?.dias === 0 && Math.abs(pgD.valor - esperadoDif) < 0.01, 'diferença paga: o plano novo vale já e o vencimento não muda');
    r = await api(D, 'POST', '/api/assinatura/subir', { plano_id: barato.id });
    ok(r.status === 409, 'descer não usa "pagar a diferença" (409)');

    // cartão ativo: prévia de subir vem da Stripe; descer não cobra nada e vale na renovação
    const F = await criarConta('f');
    const subF = `sub_${t}_f`;
    await pool.query(`UPDATE contas SET plano_id = $1, teste_ate = CURRENT_DATE - 30, pago_ate = CURRENT_DATE + 15, stripe_cliente = 'cus_f', stripe_assinatura = $2,
      stripe_status = 'active' WHERE id = $3`, [barato.id, subF, F.id]);
    estadoSub[subF] = { status: 'active' };
    r = await api(F, 'POST', '/api/assinatura/previa', { plano_id: caro.id });
    ok(r.status === 200 && r.dados.cobra_agora === 12.34 && /Você paga agora R\$ 12,34/.test(r.dados.mensagem || ''), 'cartão, subir: a prévia mostra o valor que a Stripe calcula');
    r = await api(F, 'POST', '/api/assinatura/trocar', { plano_id: caro.id });
    ok(r.status === 200 && (await conta(F.id)).plano_id === caro.id, 'cartão, subir: cobra a diferença e o plano vale já');
    r = await api(F, 'POST', '/api/assinatura/previa', { plano_id: barato.id });
    ok(r.status === 200 && r.dados.cobra_agora === 0 && /próxima renovação/.test(r.dados.mensagem || ''), 'cartão, descer: a prévia diz que nada é cobrado agora');
    pedidos.length = 0;
    r = await api(F, 'POST', '/api/assinatura/trocar', { plano_id: barato.id });
    const descer = pedidos.filter((p) => p.metodo === 'POST' && p.caminho === `/v1/subscriptions/${subF}`).at(-1)?.dados || {};
    c = await conta(F.id);
    ok(r.status === 200 && descer.proration_behavior === 'none' && !descer.payment_behavior && c.plano_id === caro.id && c.plano_proximo === barato.id && /renovação/.test(r.dados.aviso || ''),
      'cartão, descer: nada cobrado nem creditado; o plano menor vale na renovação');
  } else ok(true, 'subir pagando a diferença: não há dois planos mensais de preços diferentes no banco (testes pulados)');

  // ---------- vagas de nutricionista a mais (plano Clínica: 2 incluídas, +R$ 29,90/mês por vaga) ----------
  const clin = (await pool.query(`INSERT INTO planos_assinatura (nome, preco, dias, max_usuarios, ativo, ordem, recursos, nutris_inclusas, preco_nutri_extra, secretarias_max)
    VALUES ($1, 129.90, 30, 4, 1, -1, '{}', 2, 29.90, 2) RETURNING *`, [`Clínica ${t}`])).rows[0];
  // anual = 10 mensalidades: a vaga anual sai com o mesmo desconto (29,90 × 12 × 1299/1558,80 = 299,00)
  const clinAnual = (await pool.query(`INSERT INTO planos_assinatura (nome, preco, dias, max_usuarios, ativo, ordem, recursos, nutris_inclusas, preco_nutri_extra, secretarias_max)
    VALUES ($1, 1299.00, 365, 4, 1, -1, '{}', 2, 29.90, 2) RETURNING *`, [`Clínica ${t}`])).rows[0];
  planosCriados.push(clin.id, clinAnual.id);
  const metaDe = (dados) => Object.fromEntries(Object.entries(dados).filter(([k]) => k.startsWith('metadata[')).map(([k, v]) => [k.slice(9, -1), v]));
  const diasAte = (iso) => Math.round((Date.parse(`${iso}T12:00:00Z`) - Date.parse(`${hoje}T12:00:00Z`)) / 86400000) + 1;

  // --- Pix ---
  const G = await criarConta('g');
  await pool.query('UPDATE contas SET plano_id = $1 WHERE id = $2', [clin.id, G.id]);
  r = await api(G, 'GET', '/api/assinatura');
  ok(r.status === 200 && r.dados.vagas?.inclusas === 2 && r.dados.vagas.extras === 0 && r.dados.vagas.preco_periodo === 29.9 && r.dados.vagas.pode_contratar, 'Clínica: a tela mostra 2 vagas incluídas e R$ 29,90 por vaga a mais');
  r = await api(G, 'POST', '/api/assinatura/vagas', { quantidade: 1, previa: true });
  ok(r.status === 200 && r.dados.cobra_agora === 0 && /primeira cobrança/.test(r.dados.mensagem || ''), 'vagas no teste grátis: a prévia diz que entram na primeira cobrança');
  r = await api(G, 'POST', '/api/assinatura/vagas', { quantidade: 1 });
  ok(r.status === 200 && (await conta(G.id)).nutris_extras === 1, 'vagas no teste grátis: valem já, sem cobrança');
  r = await api(G, 'POST', '/api/assinatura/vagas', { quantidade: 51 });
  ok(r.status === 400, 'vagas: quantidade fora de 0 a 50 é recusada');
  pedidos.length = 0;
  r = await api(G, 'POST', '/api/assinatura/pagar', { plano_id: clin.id, forma: 'pix' });
  let sv = ultimo('/v1/checkout/sessions');
  ok(r.status === 200 && sv['line_items[0][price_data][unit_amount]'] === '15980' && sv['metadata[vagas]'] === '1' && sv['metadata[preco_vagas]'] === '29.90',
    `Pix do Clínica com 1 vaga: R$ 129,90 + R$ 29,90 (${sv['line_items[0][price_data][unit_amount]']})`);
  await evento('checkout.session.completed', { id: `cs_g_${t}`, object: 'checkout.session', mode: 'payment', payment_status: 'paid', amount_total: 15980, payment_intent: `pi_g_${t}_1`, metadata: metaDe(sv) });
  c = await conta(G.id);
  ok(c.pago_ate === somar(somar(hoje, 10), 30) && c.nutris_extras === 1, `Pix com vaga pago: 30 dias e a vaga segue (${c.pago_ate}, ${c.nutris_extras})`);
  // mais 2 vagas no meio do período: Pix só das vagas novas, proporcional aos dias que faltam
  const diasG = diasAte(c.pago_ate);
  const esperadoVagas = Math.ceil(2 * (29.9 / 30) * diasG * 100 - 1e-6) / 100;
  r = await api(G, 'POST', '/api/assinatura/vagas', { quantidade: 3, previa: true });
  ok(r.status === 200 && r.dados.cobra_agora === esperadoVagas, `vagas no meio do período (Pix): prévia de ${esperadoVagas} por 2 vagas × ${diasG} dias (${r.dados.cobra_agora})`);
  pedidos.length = 0;
  r = await api(G, 'POST', '/api/assinatura/vagas', { quantidade: 3 });
  sv = ultimo('/v1/checkout/sessions');
  ok(r.status === 200 && /^https:\/\/checkout\.stripe\.com\//.test(r.dados.url || '') && sv['metadata[forma]'] === 'pix_vagas' && sv['metadata[vagas]'] === '3'
    && sv['line_items[0][price_data][unit_amount]'] === String(Math.round(esperadoVagas * 100)), 'vagas no meio do período (Pix): abre um Pix só das vagas novas');
  ok((await conta(G.id)).nutris_extras === 1, 'as vagas novas só valem depois do Pix pago');
  await evento('checkout.session.completed', { id: `cs_g_${t}_2`, object: 'checkout.session', mode: 'payment', payment_status: 'paid', amount_total: Math.round(esperadoVagas * 100), payment_intent: `pi_g_${t}_2`, metadata: metaDe(sv) });
  c = await conta(G.id);
  const pagVagas = (await pool.query('SELECT dias, valor FROM assinatura_pagamentos WHERE referencia = $1', [`stripe:pi_g_${t}_2`])).rows[0];
  ok(c.nutris_extras === 3 && c.pago_ate === somar(somar(hoje, 10), 30) && pagVagas?.dias === 0, 'Pix das vagas pago: 3 vagas, o vencimento não muda e o pagamento entra com 0 dias');
  // estorno de um pagamento sem dias: não mexe no vencimento, mas o valor devolvido fica marcado (comissão de afiliados)
  await evento('charge.refunded', { id: `ch_g_${t}_2`, object: 'charge', amount: Math.round(esperadoVagas * 100), amount_refunded: Math.round(esperadoVagas * 100), payment_intent: `pi_g_${t}_2` });
  const estVagas = (await pool.query('SELECT valor, valor_estornado, dias_estornados FROM assinatura_pagamentos WHERE referencia = $1', [`stripe:pi_g_${t}_2`])).rows[0];
  ok(estVagas.valor_estornado === estVagas.valor && estVagas.dias_estornados === 0 && (await conta(G.id)).pago_ate === c.pago_ate, 'estorno do Pix das vagas (0 dias): valor_estornado marcado, vencimento igual');
  // diminuir: as pagas seguem até o fim do período; a renovação já vem com menos
  r = await api(G, 'POST', '/api/assinatura/vagas', { quantidade: 1 });
  c = await conta(G.id);
  ok(r.status === 200 && c.nutris_extras === 3 && c.vagas_proximas === 1 && c.vagas_proximas_em === somar(c.pago_ate, 1), 'diminuir vagas: nada devolvido, as 3 seguem até o vencimento e depois fica 1');
  pedidos.length = 0;
  await api(G, 'POST', '/api/assinatura/pagar', { plano_id: clin.id, forma: 'pix' });
  sv = ultimo('/v1/checkout/sessions');
  ok(sv['line_items[0][price_data][unit_amount]'] === '15980' && sv['metadata[vagas]'] === '1', 'renovação no Pix depois de diminuir: cobra só a vaga que fica');
  await pool.query('UPDATE contas SET vagas_proximas_em = $1 WHERE id = $2', [hoje, G.id]);
  await aplicarPlanosAgendados();
  c = await conta(G.id);
  ok(c.nutris_extras === 1 && c.vagas_proximas === null, 'no dia marcado, a conta passa a ter só a vaga que ficou');
  // não reduz abaixo das nutricionistas ativas (a dona + 2 = 3 = 2 incluídas + 1)
  for (const n of [1, 2]) await pool.query(`INSERT INTO usuarios (conta_id, nome, email, senha_hash, papel) VALUES ($1, $2, $3, 'x', 'nutricionista')`, [G.id, `Nutri ${n}`, `nutri${n}-g-${t}@stripe.test`]);
  r = await api(G, 'POST', '/api/assinatura/vagas', { quantidade: 0 });
  ok(r.status === 409 && /Suspenda alguém/.test(r.dados.erro || '') && (await conta(G.id)).nutris_extras === 1, 'não dá para reduzir vagas abaixo das nutricionistas ativas');
  // plano sem vaga: as vagas contratadas zeram (o gatilho da migração 039), e não voltam ao voltar para o Clínica
  await pool.query('UPDATE contas SET plano_id = $1 WHERE id = $2', [mensal.id, G.id]);
  await pool.query('UPDATE contas SET plano_id = $1 WHERE id = $2', [clin.id, G.id]);
  ok((await conta(G.id)).nutris_extras === 0, 'trocar para um plano sem vaga zera as vagas contratadas');
  const B2 = await criarConta('g2');
  r = await api(B2, 'POST', '/api/assinatura/vagas', { quantidade: 1 });
  ok(r.status === 409, 'plano sem vagas de nutricionista: a rota recusa');

  // --- cartão ---
  const H = await criarConta('h');
  await pool.query('UPDATE contas SET plano_id = $1 WHERE id = $2', [clin.id, H.id]);
  await api(H, 'POST', '/api/assinatura/vagas', { quantidade: 1 });
  pedidos.length = 0;
  r = await api(H, 'POST', '/api/assinatura/pagar', { plano_id: clin.id, forma: 'cartao' });
  sv = ultimo('/v1/checkout/sessions');
  const precoVaga = sv['line_items[1][price]'];
  ok(r.status === 200 && sv.mode === 'subscription' && /^price_/.test(precoVaga || '') && sv['line_items[1][quantity]'] === '1' && precosSim[precoVaga]?.metadata.tipo === 'vaga'
    && precosSim[precoVaga]?.unit_amount === 2990, 'cartão do Clínica com 1 vaga: a assinatura leva o item das vagas (R$ 29,90, tipo=vaga)');
  const subH = `sub_h_${t}`;
  itensSub[subH] = [{ id: 'si_teste', price: { id: sv['line_items[0][price]'], metadata: {} }, quantity: 1 }, { id: 'si_vaga', price: precosSim[precoVaga], quantity: 1 }];
  estadoSub[subH] = { status: 'trialing' };
  await evento('checkout.session.completed', { id: `cs_h_${t}`, object: 'checkout.session', mode: 'subscription', subscription: subH, customer: `cus_h_${t}`, metadata: { conta_id: String(H.id), plano_id: String(clin.id), forma: 'cartao' } });
  await evento('customer.subscription.updated', { id: subH, object: 'subscription', status: 'trialing', customer: `cus_h_${t}`, metadata: { conta_id: String(H.id) } });
  pedidos.length = 0;
  r = await api(H, 'POST', '/api/assinatura/vagas', { quantidade: 2 });
  let postSub = pedidos.filter((p) => p.metodo === 'POST' && p.caminho === `/v1/subscriptions/${subH}`).at(-1)?.dados || {};
  ok(r.status === 200 && postSub['items[0][id]'] === 'si_vaga' && postSub['items[0][quantity]'] === '2' && postSub.proration_behavior === 'none' && (await conta(H.id)).nutris_extras === 2,
    'cartão no teste grátis: a vaga nova vale já, sem cobrança (vai na primeira fatura)');
  // assinatura ativa com período pago: cobra a diferença na hora
  estadoSub[subH] = { status: 'active' };
  await pool.query(`UPDATE contas SET stripe_status = 'active', pago_ate = $1, stripe_cliente = $2 WHERE id = $3`, [somar(hoje, 20), `cus_h_${t}`, H.id]);
  r = await api(H, 'POST', '/api/assinatura/vagas', { quantidade: 3, previa: true });
  ok(r.status === 200 && r.dados.cobra_agora === 12.34, 'cartão ativo: a prévia das vagas mostra o valor que a Stripe calcula');
  pedidos.length = 0;
  r = await api(H, 'POST', '/api/assinatura/vagas', { quantidade: 3 });
  postSub = pedidos.filter((p) => p.metodo === 'POST' && p.caminho === `/v1/subscriptions/${subH}`).at(-1)?.dados || {};
  ok(r.status === 200 && postSub['items[0][quantity]'] === '3' && postSub.proration_behavior === 'always_invoice' && postSub.payment_behavior === 'pending_if_incomplete'
    && (await conta(H.id)).nutris_extras === 3, 'cartão ativo: cobra a diferença das vagas na hora e elas valem já');
  estadoSub[subH].recusar = true;
  r = await api(H, 'POST', '/api/assinatura/vagas', { quantidade: 4 });
  ok(r.status === 402 && (await conta(H.id)).nutris_extras === 3 && itensDe(subH).find((x) => x.id === 'si_vaga').quantity === 3, 'cartão recusado: nada muda (nem a conta, nem a Stripe)');
  estadoSub[subH].recusar = false;
  r = await api(H, 'POST', '/api/assinatura/vagas', { quantidade: 1 });
  c = await conta(H.id);
  ok(r.status === 200 && c.nutris_extras === 3 && c.vagas_proximas === 1 && itensDe(subH).find((x) => x.id === 'si_vaga').quantity === 1, 'cartão, diminuir: a Stripe já cobra menos na renovação e as vagas pagas seguem até lá');
  // renovação paga: a linha das vagas (maior que a do plano) não pode virar o "plano pago"
  await pool.query('UPDATE contas SET vagas_proximas_em = $1 WHERE id = $2', [hoje, H.id]);
  const precoPlanoClin = (await pool.query('SELECT stripe_preco FROM planos_assinatura WHERE id = $1', [clin.id])).rows[0].stripe_preco;
  const fimH = Math.floor(Date.parse(`${somar(hoje, 30)}T15:00:00Z`) / 1000);
  await evento('invoice.paid', { id: `in_h_${t}`, object: 'invoice', customer: `cus_h_${t}`, amount_paid: 12990 + 14950,
    parent: { subscription_details: { subscription: subH, metadata: { conta_id: String(H.id), plano_id: String(mensal.id) } } },
    lines: { data: [
      { amount: 12990, period: { start: fimH - 30 * 86400, end: fimH }, pricing: { price_details: { price: precoPlanoClin } } },
      { amount: 14950, period: { start: fimH - 30 * 86400, end: fimH }, pricing: { price_details: { price: precoVaga } } },
    ] } });
  c = await conta(H.id);
  ok(c.plano_id === clin.id && c.nutris_extras === 1 && c.vagas_proximas === null, `fatura com as vagas: o plano pago é o do item do plano e as vagas passam a 1 (plano ${c.plano_id}, vagas ${c.nutris_extras})`);
  // trocar para o anual: o item das vagas troca para o preço anual da vaga (R$ 299,00)
  pedidos.length = 0;
  r = await api(H, 'POST', '/api/assinatura/trocar', { plano_id: clinAnual.id });
  postSub = pedidos.filter((p) => p.metodo === 'POST' && p.caminho === `/v1/subscriptions/${subH}` && p.dados['items[0][id]']).at(-1)?.dados || {};
  ok(r.status === 200 && postSub['items[0][id]'] === 'si_teste' && postSub['items[1][id]'] === 'si_vaga' && postSub['items[1][quantity]'] === '1'
    && precosSim[postSub['items[1][price]']]?.unit_amount === 29900 && (await conta(H.id)).plano_id === clinAnual.id, 'trocar para o anual: a vaga vai junto, a R$ 299,00 por ano');
  // trocar para um plano sem vaga: o item das vagas sai da assinatura
  pedidos.length = 0;
  r = await api(H, 'POST', '/api/assinatura/trocar', { plano_id: mensal.id });
  postSub = pedidos.filter((p) => p.metodo === 'POST' && p.caminho === `/v1/subscriptions/${subH}` && p.dados['items[0][id]']).at(-1)?.dados || {};
  ok(r.status === 200 && postSub['items[1][id]'] === 'si_vaga' && postSub['items[1][deleted]'] === 'true', 'trocar para um plano sem vaga: o item das vagas sai da assinatura');

  // --- { vagas } no pagamento: quem vem de outro plano escolhe as nutricionistas no card do Clínica ---
  const V = await criarConta('v');
  // cupom guardado na conta (vale só para a 1ª cobrança): depois do pagamento ele sai da conta
  const cupomV = (await pool.query(`INSERT INTO cupons (codigo, tipo, valor, ativo) VALUES ($1, 'dias', 5, 0) RETURNING id`, [`CUPOMV${t}`.toUpperCase()])).rows[0].id;
  await pool.query('UPDATE contas SET cupom_id = $1 WHERE id = $2', [cupomV, V.id]);
  r = await api(V, 'POST', '/api/assinatura/pagar', { plano_id: clin.id, forma: 'pix', vagas: 99 });
  ok(r.status === 400, 'vagas fora de 0 a 50 no pagamento: 400');
  pedidos.length = 0;
  r = await api(V, 'POST', '/api/assinatura/pagar', { plano_id: clin.id, forma: 'pix', vagas: 2 });
  sv = ultimo('/v1/checkout/sessions');
  ok(r.status === 200 && sv['line_items[0][price_data][unit_amount]'] === '18970' && sv['metadata[vagas]'] === '2', 'Pix do Clínica vindo de outro plano com 2 vagas: R$ 129,90 + 2 × R$ 29,90');
  await evento('checkout.session.completed', { id: `cs_v_${t}`, object: 'checkout.session', mode: 'payment', payment_status: 'paid', amount_total: 18970, payment_intent: `pi_v_${t}`, metadata: metaDe(sv) });
  c = await conta(V.id);
  ok(c.plano_id === clin.id && c.nutris_extras === 2 && !!c.pago_ate, `Pix pago: plano Clínica com as 2 vagas (${c.plano_id}, ${c.nutris_extras})`);
  ok(c.cupom_id === null, 'depois do 1º pagamento, o cupom guardado sai da conta (não aparece mais como desconto)');
  await pool.query('DELETE FROM cupons WHERE id = $1', [cupomV]);
  const W = await criarConta('w');
  pedidos.length = 0;
  r = await api(W, 'POST', '/api/assinatura/pagar', { plano_id: clin.id, forma: 'cartao', vagas: 1 });
  sv = ultimo('/v1/checkout/sessions');
  ok(r.status === 200 && sv['line_items[1][quantity]'] === '1' && sv['metadata[vagas]'] === '1', 'cartão do Clínica vindo de outro plano com 1 vaga: item das vagas e metadata');
  await evento('checkout.session.completed', { id: `cs_w_${t}`, object: 'checkout.session', mode: 'subscription', subscription: `sub_w_${t}`, customer: `cus_w_${t}`, metadata: metaDe(sv) });
  c = await conta(W.id);
  ok(c.plano_id === clin.id && c.nutris_extras === 1, 'cartão no teste grátis: o plano e a vaga escolhida valem já (a 1ª fatura cobra)');

  // ---------- tentativas de cupom: 10 por conta em 15 min ----------
  const E = await criarConta('e');
  const tentativas = [];
  for (let i = 0; i < 11; i++) tentativas.push((await api(E, 'POST', '/api/assinatura/plano', { plano_id: mensal.id, cupom: `NAOEXISTE${t}${i}` })).status);
  ok(tentativas.slice(0, 10).every((s) => s === 400) && tentativas[10] === 429, `tentativas de cupom: 10 erradas, a 11ª é barrada (${tentativas.join(' ')})`);
} catch (e) {
  falhas++;
  console.error('ERRO', e);
} finally {
  for (const id of contas) await pool.query('DELETE FROM contas WHERE id = $1', [id]);
  for (const id of planosCriados) await pool.query('DELETE FROM planos_assinatura WHERE id = $1', [id]);
  await esquecerPrecos();
  await pool.query(`DELETE FROM stripe_eventos WHERE id LIKE $1`, [`evt_teste_${t}_%`]);
  simulador.close();
  await pool.end();
}
console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
process.exit(falhas ? 1 : 0);
