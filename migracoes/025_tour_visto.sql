-- Tour de apresentação visto, por pessoa (antes ficava só no navegador: voltava em todo navegador ou aparelho novo).
-- Quem já entrou alguma vez já passou pelo tour (ele abre sozinho no primeiro acesso): fica marcado como visto.
ALTER TABLE usuarios ADD COLUMN tour_visto integer NOT NULL DEFAULT 0;
UPDATE usuarios SET tour_visto = 1 WHERE ultimo_acesso IS NOT NULL;
