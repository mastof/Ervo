-- Pagamento online pela Stripe (src/stripe.js): cartão como assinatura recorrente e Pix avulso por período.
-- A conta só muda de situação pelo webhook da Stripe (assinado), nunca pela volta do navegador.
ALTER TABLE contas
  ADD COLUMN stripe_cliente     text,                       -- cus_… (cliente na Stripe)
  ADD COLUMN stripe_assinatura  text,                       -- sub_… (cartão com renovação automática; null = sem)
  ADD COLUMN stripe_status      text,                       -- status da assinatura (trialing, active, past_due, canceled…)
  ADD COLUMN stripe_cancela_fim integer NOT NULL DEFAULT 0; -- 1 = cancelada para o fim do período já pago
CREATE UNIQUE INDEX contas_stripe_cliente ON contas (stripe_cliente) WHERE stripe_cliente IS NOT NULL;

ALTER TABLE planos_assinatura
  ADD COLUMN stripe_preco       text,                       -- price_… recorrente criado para este plano
  ADD COLUMN stripe_preco_chave text;                       -- "valor|dias" de quando o preço foi criado (mudou = cria outro)

-- cada pagamento da Stripe entra uma vez só (a Stripe reenvia eventos)
CREATE UNIQUE INDEX assinatura_pagamentos_stripe ON assinatura_pagamentos (referencia) WHERE referencia LIKE 'stripe:%';

-- eventos do webhook já tratados (idempotência)
CREATE TABLE stripe_eventos (
  id          text PRIMARY KEY,                             -- evt_…
  tipo        text NOT NULL,
  recebido_em timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);

-- lembretes de vencimento já enviados (o Pix não renova sozinho): um por conta, vencimento e antecedência
CREATE TABLE lembretes_vencimento (
  conta_id   integer NOT NULL REFERENCES contas(id) ON DELETE CASCADE,
  vence_em   date NOT NULL,
  dias_antes integer NOT NULL,
  enviado_em timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  PRIMARY KEY (conta_id, vence_em, dias_antes)
);
