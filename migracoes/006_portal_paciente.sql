-- Portal do paciente: o paciente entra pelo site e acompanha a própria evolução.
-- Sem RLS (o login procura pelo e-mail em todas as contas, como em "usuarios"): toda consulta do lado da
-- nutricionista filtra por conta_id e, do lado do paciente, por paciente_id do próprio acesso.
CREATE TABLE pacientes_acesso (
  id              serial PRIMARY KEY,
  conta_id        integer NOT NULL REFERENCES contas(id) ON DELETE CASCADE,
  paciente_id     integer NOT NULL UNIQUE REFERENCES pacientes(id) ON DELETE CASCADE,
  email           text NOT NULL,
  senha_hash      text,                       -- null até o paciente criar a senha pelo convite
  ativo           integer NOT NULL DEFAULT 1,
  compartilhar    text NOT NULL DEFAULT '{}', -- JSON { evolucao, medidas, composicao, metas, plano, consultas, exames }
  codigo_hash     text UNIQUE,                -- SHA-256 do código do convite / "esqueci a senha" (uso único)
  codigo_expira   timestamp(0),
  criado_em       timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  ultimo_acesso   timestamp(0)
);
CREATE UNIQUE INDEX pacientes_acesso_email ON pacientes_acesso (lower(email));
CREATE INDEX pacientes_acesso_conta ON pacientes_acesso (conta_id);

CREATE TABLE paciente_sessoes (
  id            text PRIMARY KEY,               -- SHA-256 do token do cookie
  acesso_id     integer NOT NULL REFERENCES pacientes_acesso(id) ON DELETE CASCADE,
  criado_em     timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  expira_em     timestamp(0) NOT NULL,
  ip            text,
  agente        text
);
CREATE INDEX paciente_sessoes_acesso ON paciente_sessoes (acesso_id);
