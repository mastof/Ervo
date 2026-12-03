-- Pagamento online mais seguro (src/stripe.js e src/planos-conta.js):
--  * o plano só muda quando o pagamento cobre. Com um período pago em andamento, o plano escolhido espera em
--    plano_proximo: no Pix entra em plano_proximo_em (dia seguinte ao fim do período pago); no cartão, quando a
--    primeira fatura do plano novo for paga (plano_proximo_em fica vazio);
--  * uma sessão de pagamento aberta por conta (a anterior é expirada na Stripe);
--  * estorno e contestação recuam os dias do pagamento (dias_estornados) e a contestação ganha devolve.
ALTER TABLE contas
  ADD COLUMN plano_proximo    integer REFERENCES planos_assinatura(id) ON DELETE SET NULL,
  ADD COLUMN plano_proximo_em date,
  ADD COLUMN stripe_checkout  text;                         -- cs_… da última sessão de pagamento aberta

ALTER TABLE assinatura_pagamentos
  ADD COLUMN dias_estornados integer NOT NULL DEFAULT 0;    -- dias tirados por estorno/contestação (0 = nenhum)
