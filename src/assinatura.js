// Assinatura das contas: situação (teste, ativa, carência, vencida…), dias restantes e cupons.
import { query } from './db.js';
import { faseBeta, modoGratuito } from './plataforma.js';

export const DIAS_TESTE = Math.max(0, Number(process.env.DIAS_TESTE ?? 14));
export const DIAS_CARENCIA = Math.max(0, Number(process.env.DIAS_CARENCIA ?? 3));

export const SITUACOES = {
  teste: 'Em teste',
  ativa: 'Ativa',
  cortesia: 'Cortesia',
  carencia: 'Vencida (carência)',
  vencida: 'Vencida',
  cancelada: 'Cancelada',
  bloqueada: 'Bloqueada',
};

const hojeIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const diasEntre = (de, ate) => Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86400000);
export const somarDiasIso = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// Recursos que dependem do plano (coluna planos_assinatura.recursos, JSON).
// site/portal: plano Clínica (ex-Ultra). pdf_cor/pdf_sem_marca: plano Plus. Cortesia libera todos.
export const RECURSOS_PLANO = {
  site: 'Página própria do consultório',
  portal: 'Portal do paciente',
  pdf_cor: 'Cor personalizada nos PDFs',
  pdf_sem_marca: 'PDFs sem a marca do Ervo',
};
export function lerRecursos(json) {
  const r = (() => { try { return typeof json === 'string' ? JSON.parse(json || '{}') : (json || {}); } catch { return {}; } })();
  return Object.fromEntries(Object.keys(RECURSOS_PLANO).map((k) => [k, r[k] === true]));
}
// conta que não paga: cortesia dada no painel ou o Ervo inteiro no modo gratuito (src/plataforma.js)
export const ehCortesia = (conta) => !!conta && (!!conta.cortesia || modoGratuito());
// a conta tem o recurso? conta: { cortesia, recursos (JSON do plano) }. Cortesia (e o modo gratuito) libera tudo.
// Não olha vencimento: quem precisa fechar com a conta vencida/bloqueada confere situacaoDa() à parte.
export const temRecurso = (conta, chave) => !!conta && (ehCortesia(conta) || lerRecursos(conta.recursos)[chave] === true);
// todos os recursos com o valor efetivo da conta (cortesia libera todos): é o que o front usa para mostrar/esconder
export const recursosDaConta = (conta) => Object.fromEntries(Object.keys(RECURSOS_PLANO).map((k) => [k, temRecurso(conta, k)]));

// conta: { ativo, cortesia, teste_ate, pago_ate, cancelada_em, plano_nome?, recursos? }
export function situacaoDa(contaOriginal) {
  // modo gratuito: a conta é tratada como cortesia (sem prazo, tudo liberado); o rótulo diz "Gratuita"
  const gratuito = modoGratuito();
  const conta = gratuito ? { ...contaOriginal, cortesia: 1 } : contaOriginal;
  const hoje = hojeIso();
  const pago = conta.pago_ate || null, teste = conta.teste_ate || null;
  const vence = [pago, teste].filter(Boolean).sort().pop() || null;
  const emTeste = !pago || (teste && teste > pago);
  // fase BETA (src/plataforma.js): conta que nunca pagou fica em teste SEM prazo; ao encerrar o BETA, o painel dá os
  // 14 dias a partir daquele dia. Quem já pagou segue as regras de sempre.
  const beta = faseBeta() && !pago && !conta.cortesia;
  const dias = vence ? diasEntre(hoje, vence) : null;
  let situacao;
  if (!conta.ativo) situacao = 'bloqueada';
  else if (conta.cancelada_em) situacao = 'cancelada';
  else if (conta.cortesia) situacao = 'cortesia';
  else if (beta) situacao = 'teste';
  else if (dias == null || dias < -DIAS_CARENCIA) situacao = 'vencida';
  else if (dias < 0) situacao = 'carencia';
  else situacao = emTeste ? 'teste' : 'ativa';
  return {
    situacao, rotulo: gratuito && situacao === 'cortesia' ? 'Gratuita' : SITUACOES[situacao], gratuito, vence_em: conta.cortesia || beta ? null : vence, dias_restantes: conta.cortesia || beta ? null : dias,
    em_teste: !conta.cortesia && emTeste, beta, plano: conta.plano_nome || null,
    recursos: Object.fromEntries(Object.keys(RECURSOS_PLANO).map((k) => [k, temRecurso(conta, k)])),
    // vencida/cancelada: a conta continua vendo os dados, mas não grava nada novo
    somente_leitura: situacao === 'vencida' || situacao === 'cancelada',
    // exportar dados (arquivo completo e CSVs de pacientes/financeiro) só com mensalidade PAGA em dia (ou cortesia):
    // no teste grátis, e depois que ele ou a assinatura vencem, não exporta — dificulta usar o teste para sempre.
    // A carência conta como em dia só para quem já pagou (teste que acabou de vencer também cai em "carência").
    pode_exportar: situacao === 'cortesia' || (!emTeste && (situacao === 'ativa' || situacao === 'carencia')),
    carencia_dias: situacao === 'carencia' ? DIAS_CARENCIA + dias + 1 : null, // dias que ainda funciona, contando hoje
  };
}

// ---------- regras de uso (coluna cupons.regras, escolhidas no painel; migração 029) ----------
// primeira_compra: só contas que ainda não pagaram nada · so_cadastro: só na criação da conta ·
// planos: [ids] (vazio = qualquer) · inicio: 'aaaa-mm-dd'. Cupom de DIAS vale sempre só antes da 1ª compra.
export function lerRegrasCupom(c) {
  let r = {};
  try { r = typeof c?.regras === 'string' ? JSON.parse(c.regras || '{}') : (c?.regras || {}); } catch { r = {}; }
  const planos = Array.isArray(r.planos) ? [...new Set(r.planos.map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 20) : [];
  return {
    primeira_compra: c?.tipo === 'dias' || r.primeira_compra === true,
    so_cadastro: r.so_cadastro === true,
    planos,
    inicio: /^\d{4}-\d{2}-\d{2}$/.test(r.inicio || '') ? r.inicio : null,
  };
}
// o que o painel grava (a regra de dias = primeira compra é fixa e não precisa ser guardada)
export const regrasCupomParaGravar = (b, tipo) => {
  const r = lerRegrasCupom({ tipo, regras: b });
  return JSON.stringify({ primeira_compra: r.primeira_compra, so_cadastro: r.so_cadastro, planos: r.planos, inicio: r.inicio });
};
// "primeira compra" = a conta não tem nenhum pagamento registrado (o mesmo critério do /pagar e da Stripe)
const jaComprou = async (contaId) => !!(await query('SELECT 1 FROM assinatura_pagamentos WHERE conta_id = $1 LIMIT 1', [contaId])).rowCount;
// o cupom vale para este plano? (sem regra de planos, vale para todos)
export const cupomValeParaPlano = (cupom, planoId) => { const p = lerRegrasCupom(cupom).planos; return !p.length || p.includes(Number(planoId)); };

// Cupom pelo código (sem diferenciar maiúsculas). Devolve { cupom } ou { erro }.
// contexto: 'cadastro' (criando a conta) | 'conta' (já dentro do sistema) ; planoId: o plano escolhido, quando houver
export async function buscarCupom(codigo, contaId = null, { contexto = 'conta', planoId = null } = {}) {
  const c = String(codigo || '').trim();
  if (!c || c.length > 40) return { erro: 'Informe o código do cupom.' };
  const cupom = (await query('SELECT * FROM cupons WHERE upper(codigo) = upper($1)', [c])).rows[0];
  if (!cupom || !cupom.ativo) return { erro: 'Cupom inválido.' };
  const regras = lerRegrasCupom(cupom);
  if (regras.inicio && regras.inicio > hojeIso()) return { erro: 'Este cupom ainda não está valendo.' };
  if (cupom.validade && cupom.validade < hojeIso()) return { erro: 'Este cupom expirou.' };
  if (cupom.max_usos != null && cupom.usos >= cupom.max_usos) return { erro: 'Este cupom já atingiu o limite de usos.' };
  if (regras.so_cadastro && contexto !== 'cadastro') return { erro: 'Este cupom vale só na criação da conta.' };
  if (planoId != null && !cupomValeParaPlano(cupom, planoId)) return { erro: 'Este cupom não vale para o plano escolhido.' };
  if (contaId && (await query('SELECT 1 FROM cupom_usos WHERE cupom_id = $1 AND conta_id = $2', [cupom.id, contaId])).rowCount) {
    return { erro: 'Esta conta já usou este cupom.' };
  }
  if (contaId && regras.primeira_compra && await jaComprou(contaId)) {
    return { erro: cupom.tipo === 'dias' ? 'Cupons de dias grátis valem só antes da primeira assinatura.' : 'Este cupom vale só para a primeira assinatura.' };
  }
  // dias grátis numa conta que já existe: só enquanto o teste está valendo e só se aumentar o teste
  // (contados da criação da conta). Conta vencida não volta para o teste por cupom.
  if (contaId && cupom.tipo === 'dias') {
    const t = (await query(`SELECT teste_ate IS NOT NULL AND teste_ate < $2::date AS acabou,
        criado_em::date + $3::int <= COALESCE(teste_ate, criado_em::date) AS nao_aumenta FROM contas WHERE id = $1`,
      [contaId, hojeIso(), Math.round(Number(cupom.valor) || 0)])).rows[0];
    if (t?.acabou) return { erro: 'Cupons de dias grátis valem só durante o teste grátis.' };
    if (t?.nao_aumenta) return { erro: 'Este cupom não aumenta o seu teste grátis (os dias contam da criação da conta).' };
  }
  return { cupom };
}

export const descreverCupom = (c) => (c.tipo === 'dias'
  ? `${c.valor} dias de teste grátis (no lugar do teste padrão, contados da criação da conta)`
  : c.tipo === 'percentual' ? `${c.valor}% de desconto na primeira cobrança` : `R$ ${Number(c.valor).toFixed(2).replace('.', ',')} de desconto na primeira cobrança`);

// Aplica o cupom na conta (deve rodar dentro de uma transação). Dias: o teste vai até a criação da conta + os dias
// do cupom, se for mais longe do que já está (NÃO soma com o teste padrão nem com o período pago, e uma conta
// vencida não volta a ter teste). Descontos ficam guardados na conta para a primeira cobrança. Devolve true se
// aplicou, false se o cupom esgotou nesse meio-tempo (corrida) — nesse caso segue sem o benefício, em vez de falhar.
export async function aplicarCupom(cupom, contaId) {
  // reivindica um uso de forma atômica: o UPDATE condicional trava a linha e só incrementa se ainda houver
  // vaga, então dois cadastros simultâneos não estouram max_usos (fecha a corrida TOCTOU).
  const claim = await query(
    'UPDATE cupons SET usos = usos + 1 WHERE id = $1 AND ativo = 1 AND (max_usos IS NULL OR usos < max_usos) RETURNING id',
    [cupom.id]);
  if (!claim.rowCount) return false;
  try {
    await query('INSERT INTO cupom_usos (cupom_id, conta_id) VALUES ($1, $2)', [cupom.id, contaId]);
  } catch (e) {
    if (e.code === '23505') { await query('UPDATE cupons SET usos = usos - 1 WHERE id = $1', [cupom.id]); return false; } // já usado nesta conta
    throw e;
  }
  if (cupom.tipo === 'dias') {
    await query(`UPDATE contas SET teste_ate = GREATEST(COALESCE(teste_ate, criado_em::date), criado_em::date + $1::int) WHERE id = $2`, [Math.round(cupom.valor), contaId]);
  } else {
    await query('UPDATE contas SET cupom_id = $1 WHERE id = $2', [cupom.id, contaId]);
  }
  return true;
}

// valor da cobrança com o desconto do cupom (só na primeira cobrança da conta)
export function valorComCupom(preco, cupom, primeira) {
  if (!cupom || !primeira || cupom.tipo === 'dias') return preco;
  const v = cupom.tipo === 'percentual' ? preco * (1 - cupom.valor / 100) : preco - cupom.valor;
  return Math.max(0, Math.round(v * 100) / 100);
}
