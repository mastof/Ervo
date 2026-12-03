-- Programa de afiliados (divulgação do Ervo). Afiliados são cadastrados pelo admin da plataforma; cada um tem um
-- código (link ervo.com.br/?ref=codigo) e, se quiser, um cupom próprio. A conta indicada guarda quem indicou
-- (primeiro toque: link guardado em cookie por 60 dias, ou o cupom do afiliado). A comissão é uma % de cada
-- pagamento da conta indicada, por N meses desde o 1º pagamento (ou enquanto pagar), descontando estornos e
-- contestações; fica liberada 30 dias depois do pagamento. O admin paga por Pix e registra no painel.
-- Nível da plataforma (como contas e assinatura_pagamentos): sem RLS por conta.

CREATE TABLE afiliados (
  id          serial PRIMARY KEY,
  nome        text NOT NULL,
  email       text,
  telefone    text,
  pix         text,                              -- chave Pix para o repasse (o painel mostra mascarada)
  codigo      text NOT NULL,                     -- do link ?ref= ([a-z0-9-], 3 a 40)
  pct         double precision NOT NULL DEFAULT 20 CHECK (pct >= 0 AND pct <= 100),
  meses       integer CHECK (meses IS NULL OR meses > 0), -- comissão por N meses desde o 1º pagamento (null = sempre)
  ativo       integer NOT NULL DEFAULT 1,        -- 0: o link para de valer e não gera comissão nova
  observacoes text,
  token_hash  text,                              -- sha256 do link secreto do painel do afiliado
  token_em    timestamp(0),
  cliques     integer NOT NULL DEFAULT 0,        -- visitantes novos que chegaram pelo link
  criado_em   timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
CREATE UNIQUE INDEX afiliados_codigo ON afiliados (lower(codigo));
CREATE UNIQUE INDEX afiliados_token ON afiliados (token_hash) WHERE token_hash IS NOT NULL;

ALTER TABLE contas
  ADD COLUMN afiliado_id     integer REFERENCES afiliados(id) ON DELETE SET NULL,
  ADD COLUMN afiliado_origem text,               -- 'link', 'cupom' ou 'admin'
  ADD COLUMN afiliado_em     timestamp(0);       -- desde quando conta (pagamentos anteriores não geram comissão)
CREATE INDEX contas_afiliado ON contas (afiliado_id) WHERE afiliado_id IS NOT NULL;

-- cupom de um afiliado: quem usa vira indicação dele
ALTER TABLE cupons ADD COLUMN afiliado_id integer REFERENCES afiliados(id) ON DELETE SET NULL;

-- valor devolvido por estorno/contestação (gravado pelo stripe.js; também vale para pagamentos sem dias, como a
-- diferença ao subir de plano). A comissão usa valor − estornado.
ALTER TABLE assinatura_pagamentos ADD COLUMN IF NOT EXISTS valor_estornado double precision NOT NULL DEFAULT 0;

CREATE TABLE afiliado_comissoes (
  id           serial PRIMARY KEY,
  afiliado_id  integer NOT NULL REFERENCES afiliados(id) ON DELETE CASCADE,
  conta_id     integer NOT NULL REFERENCES contas(id) ON DELETE CASCADE,
  pagamento_id integer NOT NULL UNIQUE REFERENCES assinatura_pagamentos(id) ON DELETE CASCADE,
  data         date NOT NULL,                    -- data do pagamento
  base         double precision NOT NULL,        -- valor efetivo do pagamento (já sem estorno), recalculado
  pct          double precision NOT NULL,        -- % do afiliado quando a comissão nasceu
  valor        double precision NOT NULL,        -- base × pct, recalculado se houver estorno
  libera_em    date NOT NULL,                    -- disponível para saque a partir daqui (data + 30)
  criado_em    timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
CREATE INDEX afiliado_comissoes_afiliado ON afiliado_comissoes (afiliado_id, data);

CREATE TABLE afiliado_repasses (
  id          serial PRIMARY KEY,
  afiliado_id integer NOT NULL REFERENCES afiliados(id) ON DELETE CASCADE,
  data        date NOT NULL,
  valor       double precision NOT NULL CHECK (valor > 0),
  observacoes text,                              -- ex.: id do Pix
  admin_id    integer REFERENCES admins(id) ON DELETE SET NULL,
  criado_em   timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
CREATE INDEX afiliado_repasses_afiliado ON afiliado_repasses (afiliado_id, data);
