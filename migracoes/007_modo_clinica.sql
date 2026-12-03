-- Modo clínica: numa conta com várias nutricionistas, cada nutricionista vê só os PRÓPRIOS pacientes.
-- A responsável (dono) e a secretária continuam vendo todos. Ligado por conta (contas.pac_por_nutri).
-- Enquanto desligado (padrão), o comportamento é o de antes: todos da conta veem todos os pacientes.

ALTER TABLE contas ADD COLUMN pac_por_nutri integer NOT NULL DEFAULT 0;

-- nutricionista responsável por cada paciente
ALTER TABLE pacientes ADD COLUMN nutricionista_id integer REFERENCES usuarios(id) ON DELETE SET NULL;
CREATE INDEX pacientes_nutri ON pacientes (conta_id, nutricionista_id);

-- pacientes que já existem passam a pertencer à responsável da conta, para nada sumir quando o modo for ligado.
-- A migração roda sem app.conta_id definido; desligamos o FORCE só para este UPDATE (o dono da tabela ignora a
-- RLS sem FORCE) e religamos em seguida — tudo dentro da transação da migração.
ALTER TABLE pacientes NO FORCE ROW LEVEL SECURITY;
UPDATE pacientes p SET nutricionista_id =
  (SELECT u.id FROM usuarios u WHERE u.conta_id = p.conta_id AND u.papel = 'dono' ORDER BY u.id LIMIT 1)
  WHERE nutricionista_id IS NULL;
ALTER TABLE pacientes FORCE ROW LEVEL SECURITY;

-- contexto da conexão: quem é o usuário e se ele vê todos os pacientes.
-- Default = vê todos (neutro para tarefas em 2º plano, scripts, painel admin e portal do paciente,
-- que não definem app.usuario_id/app.ver_todos_pac).
CREATE FUNCTION usuario_atual() RETURNS integer LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('app.usuario_id', true), '')::integer $$;
CREATE FUNCTION ver_todos_pacientes() RETURNS boolean LANGUAGE sql STABLE AS
  $$ SELECT coalesce(current_setting('app.ver_todos_pac', true), 'on') <> 'off' $$;

-- pacientes: além da conta, filtra pela nutricionista quando o usuário não vê todos
DROP POLICY isolamento ON pacientes;
CREATE POLICY isolamento ON pacientes
  USING (conta_id = conta_atual() AND (ver_todos_pacientes() OR nutricionista_id = usuario_atual()))
  WITH CHECK (conta_id = conta_atual());

-- tabelas ligadas ao paciente: visíveis só se o paciente for visível.
-- A policy de pacientes é a única fonte de verdade — aqui só amarramos a ela via paciente_id.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['exames', 'avaliacoes', 'documentos', 'planos', 'atendimentos',
    'consultas', 'pagamentos', 'prescricoes', 'pedidos', 'fotos']
  LOOP
    EXECUTE format('DROP POLICY isolamento ON %I', t);
    EXECUTE format($f$CREATE POLICY isolamento ON %I
      USING (conta_id = conta_atual() AND (ver_todos_pacientes() OR paciente_id IN (SELECT id FROM pacientes)))
      WITH CHECK (conta_id = conta_atual() AND (ver_todos_pacientes() OR paciente_id IN (SELECT id FROM pacientes)))$f$, t);
  END LOOP;
END $$;
