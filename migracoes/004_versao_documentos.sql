-- Edição simultânea: cada documento (anamnese, gasto energético, metas) ganha um número de versão.
-- Quem salva informa a versão que abriu; se outra pessoa salvou antes, o servidor avisa em vez de sobrescrever.
ALTER TABLE documentos
  ADD COLUMN versao integer NOT NULL DEFAULT 1,
  ADD COLUMN atualizado_por text;
