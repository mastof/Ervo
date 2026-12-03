-- Valor devolvido de cada pagamento (estorno, contestação aberta = tudo; contestação ganha volta a 0), gravado pelo
-- webhook da Stripe (src/stripe.js › acertarEstorno), inclusive nos pagamentos sem dias (diferença de plano, vagas).
-- A comissão de afiliados usa valor − valor_estornado. A migração 040 (afiliados) cria a mesma coluna: as duas usam
-- IF NOT EXISTS para não depender da ordem dos deploys.
ALTER TABLE assinatura_pagamentos ADD COLUMN IF NOT EXISTS valor_estornado double precision NOT NULL DEFAULT 0;
