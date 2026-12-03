-- Checkout de teste no painel (Testar pagamento): o modo de teste da Stripe roda de ponta a ponta (checkout e
-- webhook de verdade, com as chaves de TESTE), mas não cria conta nem mexe em contas/pagamentos de produção.
-- O webhook de teste confere a assinatura, entende o evento e só anota aqui o que faria com uma conta.
-- Nível da plataforma (como contas): sem dados de consultório, sem RLS.
CREATE TABLE stripe_teste_log (
  id          text PRIMARY KEY,                -- evt_… (o mesmo evento chega uma vez só)
  tipo        text NOT NULL,
  resumo      text NOT NULL,                   -- o que o Ervo faria com a conta, em português
  ok          integer NOT NULL DEFAULT 1,      -- 0 = o Ervo não entenderia este evento / algo faltou
  recebido_em timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
CREATE INDEX stripe_teste_log_recebido ON stripe_teste_log (recebido_em DESC);
