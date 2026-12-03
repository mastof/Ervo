-- Confirmação do e-mail no cadastro: código de 6 dígitos enviado antes de criar a conta do consultório.
-- Tabela do módulo de autenticação (como sessoes e redefinicoes_senha): ainda não existe conta, então não tem RLS.
CREATE TABLE verificacoes_email (
  id          serial PRIMARY KEY,
  email       text NOT NULL,                 -- sempre em minúsculas
  codigo_hash text NOT NULL,                 -- SHA-256 do código (o código em si não fica no banco)
  tentativas  integer NOT NULL DEFAULT 0,    -- erros de digitação; com 5 o código deixa de valer
  criado_em   timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  expira_em   timestamp(0) NOT NULL,
  usado_em    timestamp(0),
  ip          text
);
CREATE INDEX verificacoes_email_email ON verificacoes_email (email, criado_em DESC);
