-- Isolamento (RLS) que NEGA por padrão. Antes, sem app.ver_todos_pac definido (ou vazio, depois de um RESET), a
-- conexão via todos os pacientes da conta e responsavel_atual() valia "sim" sem usuário. Agora só vê tudo quem pede
-- explicitamente: comConta (src/db.js) sempre define app.ver_todos_pac ('on' para tarefas do sistema e para quem vê
-- todos; 'off' para a nutricionista no modo clínica). Qualquer outro caminho cai no mais restrito.
CREATE OR REPLACE FUNCTION ver_todos_pacientes() RETURNS boolean LANGUAGE sql STABLE AS
  $$ SELECT coalesce(current_setting('app.ver_todos_pac', true), '') = 'on' $$;

-- sem usuário definido, só conta como "responsável" o contexto do sistema que pediu para ver todos
CREATE OR REPLACE FUNCTION responsavel_atual() RETURNS boolean LANGUAGE sql STABLE AS
  $$ SELECT (usuario_atual() IS NULL AND ver_todos_pacientes())
       OR EXISTS (SELECT 1 FROM usuarios WHERE id = usuario_atual() AND papel = 'dono' AND conta_id = conta_atual()) $$;
