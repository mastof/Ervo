-- Acesso ao financeiro por pessoa da equipe.
--   Responsável (dono): vê tudo, sempre.
--   Nutricionista da equipe: não acessa o financeiro.
--   Secretária: a responsável escolhe as partes, pessoa por pessoa. NULL = padrão (só Receitas).
-- Guarda só as partes ligadas/desligadas, em JSON: {"receitas": true, "despesas": false, "resumo": false, "exportar": false}.
ALTER TABLE usuarios ADD COLUMN acesso_financeiro text;
