// Chaves da plataforma (tabela `plataforma`, migração 035). Hoje: a fase BETA.
// Ficam na memória porque o situacaoDa (src/assinatura.js) é síncrono e roda em toda requisição; são relidas a cada
// minuto e logo depois que o painel admin troca. Antes da migração existir, ficam desligadas.
import { pool } from './db.js';

// FASE_BETA=0|1 no ambiente força o valor: os testes automáticos de pagamento, cupom e conta vencida rodam com
// FASE_BETA=0. Em produção ela não existe e vale o que está no banco (painel admin › Painel › Fase BETA).
const FORCADO = ['0', '1'].includes(process.env.FASE_BETA) ? process.env.FASE_BETA === '1' : null;
let beta = FORCADO ?? false;
export const faseBeta = () => beta;

// Versão de código aberto: o Ervo é 100% gratuito por padrão. Toda conta funciona como cortesia (todos os
// recursos, sem prazo, sem limite de equipe) e a tela Planos some do menu. Os planos, cupons e a Stripe continuam
// no código: quem quiser cobrar põe COBRANCA=1 no .env (e as chaves STRIPE_*, veja deploy/STRIPE.md).
export const modoGratuito = () => process.env.COBRANCA !== '1';

export async function carregarPlataforma() {
  if (FORCADO !== null) return { beta };
  try {
    const { rows } = await pool.query(`SELECT valor FROM plataforma WHERE chave = 'fase_beta'`);
    beta = rows[0]?.valor === '1';
  } catch { /* tabela ainda não criada (o servidor importa antes de migrar): tenta de novo depois */ }
  return { beta };
}

export async function definirFaseBeta(ligada) {
  await pool.query(`INSERT INTO plataforma (chave, valor) VALUES ('fase_beta', $1)
    ON CONFLICT (chave) DO UPDATE SET valor = EXCLUDED.valor, atualizado_em = LOCALTIMESTAMP(0)`, [ligada ? '1' : '0']);
  return carregarPlataforma();
}

carregarPlataforma();
setTimeout(carregarPlataforma, 5000).unref(); // logo depois das migrações, na subida do servidor
setInterval(carregarPlataforma, 60000).unref();
