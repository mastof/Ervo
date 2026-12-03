-- Imagens da Página do consultório (construtor em blocos): foto do destaque, do "Sobre" e da galeria.
-- O navegador já envia a imagem reduzida (até 1600 px, WebP/JPEG); o servidor confere a assinatura do arquivo.
-- Os blocos (sites_consultorio.dados) guardam só o id. Isolada por conta com RLS, como o resto.
CREATE TABLE site_imagens (
  id         serial PRIMARY KEY,
  conta_id   integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  tipo       text NOT NULL,              -- image/png | image/jpeg | image/webp
  dados      bytea NOT NULL,
  largura    integer,
  altura     integer,
  criado_em  timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
CREATE INDEX site_imagens_conta ON site_imagens (conta_id);
ALTER TABLE site_imagens ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_imagens FORCE ROW LEVEL SECURITY;
CREATE POLICY isolamento ON site_imagens USING (conta_id = conta_atual()) WITH CHECK (conta_id = conta_atual());
