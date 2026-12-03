-- Endereço próprio de cada consultório: <slug>.<domínio do NutriAção> (ex.: anasouza.nutriacao.com.br).
-- Os slugs das contas que já existem são gerados pelo servidor ao iniciar (src/dominios.js).
ALTER TABLE contas ADD COLUMN slug text;
CREATE UNIQUE INDEX contas_slug ON contas (slug);
ALTER TABLE contas ADD CONSTRAINT contas_slug_formato
  CHECK (slug IS NULL OR slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$');

-- Passagem da sessão do endereço principal para o endereço do consultório depois do login
-- (código de uso único, válido por 1 minuto; só o SHA-256 fica guardado).
CREATE TABLE transferencias_sessao (
  id          text PRIMARY KEY,
  usuario_id  integer NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  expira_em   timestamp(0) NOT NULL,
  criado_em   timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
