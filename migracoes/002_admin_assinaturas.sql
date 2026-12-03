-- Administração da plataforma: administradores, planos, assinaturas das contas, cupons e registro de ações.
-- Nada aqui tem RLS: só o módulo de administração (src/admin.js) e o de autenticação acessam estas tabelas.
-- O painel de administração NÃO lê dados clínicos dos pacientes (só contagens e dados da assinatura).

CREATE TABLE admins (
  id            serial PRIMARY KEY,
  nome          text NOT NULL,
  email         text NOT NULL,
  senha_hash    text NOT NULL,
  ativo         integer NOT NULL DEFAULT 1,
  trocar_senha  integer NOT NULL DEFAULT 0,
  criado_em     timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  ultimo_acesso timestamp(0)
);
CREATE UNIQUE INDEX admins_email ON admins (lower(email));

CREATE TABLE admin_sessoes (
  id            text PRIMARY KEY,               -- SHA-256 do token do cookie
  admin_id      integer NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
  criado_em     timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  expira_em     timestamp(0) NOT NULL,
  ip            text,
  agente        text
);

CREATE TABLE planos_assinatura (
  id            serial PRIMARY KEY,
  nome          text NOT NULL,
  preco         double precision NOT NULL DEFAULT 0,  -- valor cobrado por período
  dias          integer NOT NULL DEFAULT 30,           -- duração do período pago
  max_usuarios  integer,                               -- null = sem limite
  descricao     text,
  ativo         integer NOT NULL DEFAULT 1,
  ordem         integer NOT NULL DEFAULT 0,
  criado_em     timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
INSERT INTO planos_assinatura (nome, preco, dias, max_usuarios, descricao, ordem) VALUES
  ('Mensal', 79.90, 30, 3, 'Cobrança todo mês. Até 3 acessos (nutricionista + equipe).', 1),
  ('Semestral', 419.40, 180, 3, '6 meses com 12% de desconto. Até 3 acessos.', 2),
  ('Anual', 766.80, 365, 5, '12 meses com 20% de desconto. Até 5 acessos.', 3);

CREATE TABLE cupons (
  id            serial PRIMARY KEY,
  codigo        text NOT NULL,
  descricao     text,
  tipo          text NOT NULL CHECK (tipo IN ('percentual', 'valor', 'dias')),
  valor         double precision NOT NULL,   -- % de desconto, R$ de desconto ou dias extras de teste
  validade      date,                        -- último dia para usar (null = sem prazo)
  max_usos      integer,                     -- null = ilimitado
  usos          integer NOT NULL DEFAULT 0,
  ativo         integer NOT NULL DEFAULT 1,
  criado_em     timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
CREATE UNIQUE INDEX cupons_codigo ON cupons (upper(codigo));

ALTER TABLE contas
  ADD COLUMN plano_id      integer REFERENCES planos_assinatura(id) ON DELETE SET NULL,
  ADD COLUMN cortesia      integer NOT NULL DEFAULT 0,   -- 1 = sem cobrança e sem vencimento
  ADD COLUMN teste_ate     date,                         -- fim do período de teste grátis
  ADD COLUMN pago_ate      date,                         -- até quando está pago
  ADD COLUMN cupom_id      integer REFERENCES cupons(id) ON DELETE SET NULL,
  ADD COLUMN obs_admin     text,                         -- anotações internas (a conta não vê)
  ADD COLUMN cancelada_em  timestamp(0);

-- contas que já existiam ganham o período de teste a partir de hoje
UPDATE contas SET teste_ate = CURRENT_DATE + 14, plano_id = (SELECT id FROM planos_assinatura ORDER BY ordem LIMIT 1) WHERE teste_ate IS NULL;

CREATE TABLE cupom_usos (
  cupom_id      integer NOT NULL REFERENCES cupons(id) ON DELETE CASCADE,
  conta_id      integer NOT NULL REFERENCES contas(id) ON DELETE CASCADE,
  usado_em      timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  PRIMARY KEY (cupom_id, conta_id)
);

-- pagamentos das assinaturas (registrados pelo administrador: Pix, boleto, cartão na maquininha…)
CREATE TABLE assinatura_pagamentos (
  id            serial PRIMARY KEY,
  conta_id      integer NOT NULL REFERENCES contas(id) ON DELETE CASCADE,
  data          date NOT NULL,
  valor         double precision NOT NULL,
  plano_id      integer REFERENCES planos_assinatura(id) ON DELETE SET NULL,
  dias          integer NOT NULL,             -- quantos dias este pagamento somou
  cupom_id      integer REFERENCES cupons(id) ON DELETE SET NULL,
  forma         text,
  referencia    text,                         -- id da transação, nº do comprovante…
  observacoes   text,
  admin_id      integer REFERENCES admins(id) ON DELETE SET NULL,
  criado_em     timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
CREATE INDEX assinatura_pagamentos_conta ON assinatura_pagamentos (conta_id, data);
CREATE INDEX assinatura_pagamentos_data ON assinatura_pagamentos (data);

-- tudo o que os administradores fazem fica registrado
CREATE TABLE admin_log (
  id            serial PRIMARY KEY,
  admin_id      integer REFERENCES admins(id) ON DELETE SET NULL,
  admin_nome    text,
  acao          text NOT NULL,
  conta_id      integer,
  detalhes      text,
  ip            text,
  em            timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
CREATE INDEX admin_log_em ON admin_log (em DESC);
