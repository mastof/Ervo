-- Endurecimentos da auditoria de segurança (portal do paciente e endereços próprios).

-- 1) E-mail do portal único por CONSULTÓRIO (antes era único no sistema todo: o aviso "já usado" revelava
--    que a pessoa era paciente de outro consultório, e impedia a mesma pessoa de ter portal em dois).
DROP INDEX IF EXISTS pacientes_acesso_email;
CREATE UNIQUE INDEX pacientes_acesso_conta_email ON pacientes_acesso (conta_id, lower(email));
CREATE INDEX pacientes_acesso_email_busca ON pacientes_acesso (lower(email));

-- 2) Passagem de sessão para o endereço do consultório só vale no mesmo navegador/IP que fez o login
--    (impede alguém de usar o próprio código para deixar outra pessoa logada na conta dele).
ALTER TABLE transferencias_sessao
  ADD COLUMN origem text NOT NULL DEFAULT '';
