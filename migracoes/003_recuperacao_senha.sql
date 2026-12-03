-- Recuperação de senha por e-mail: um link de uso único, válido por pouco tempo.
-- Só o SHA-256 do código fica no banco (quem lê o banco não consegue usar o link).
CREATE TABLE redefinicoes_senha (
  id            text PRIMARY KEY,
  usuario_id    integer NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  criado_em     timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  expira_em     timestamp(0) NOT NULL,
  usado_em      timestamp(0),
  ip            text
);
CREATE INDEX redefinicoes_usuario ON redefinicoes_senha (usuario_id);
