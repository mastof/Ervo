-- Foco de atendimento escolhido no cadastro (aparece no painel admin, para conhecer quem usa o Ervo).
--   foco: uma das opções de src/focos.js; foco_outro: o texto livre quando a nutricionista escolhe "Outro".
-- Contas criadas antes ficam sem foco (NULL).
ALTER TABLE contas ADD COLUMN foco text, ADD COLUMN foco_outro text;
