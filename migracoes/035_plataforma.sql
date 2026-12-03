-- Chaves da plataforma (valem para todas as contas), lidas por src/plataforma.js.
-- fase_beta = '1': enquanto ligada, conta que nunca pagou não vence o teste (src/assinatura.js › situacaoDa) e não
-- se abre pagamento novo. Ao encerrar o BETA (painel admin), toda conta que nunca pagou ganha 14 dias a partir daquele
-- dia. Começa ligada: o pagamento online ainda está em liberação na Stripe.
CREATE TABLE plataforma (
  chave         text PRIMARY KEY,
  valor         text NOT NULL,
  atualizado_em timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
INSERT INTO plataforma (chave, valor) VALUES ('fase_beta', '1');
