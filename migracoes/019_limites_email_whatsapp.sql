-- Achados da auditoria de endpoints (out/2026).

-- 1) Convite do portal por e-mail com limite contado no banco (vale entre reinícios e com mais de uma instância):
--    no máximo 1 por paciente a cada 10 min e 30 por consultório por dia. Lido/gravado pelo módulo do portal
--    com o conta_id explícito (como pacientes_acesso), por isso sem RLS.
CREATE TABLE emails_enviados (
  id          serial PRIMARY KEY,
  conta_id    integer NOT NULL REFERENCES contas(id) ON DELETE CASCADE,
  paciente_id integer REFERENCES pacientes(id) ON DELETE CASCADE,
  tipo        text NOT NULL,                 -- 'convite_portal'
  criado_em   timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
CREATE INDEX emails_enviados_conta ON emails_enviados (conta_id, tipo, criado_em);
CREATE INDEX emails_enviados_paciente ON emails_enviados (paciente_id, tipo, criado_em);

-- 2) WhatsApp no modo clínica: a fila e as mensagens recebidas seguem a visibilidade do paciente (padrão da 007).
--    Linhas sem paciente (alertas, testes, números desconhecidos) só para quem vê todos (responsável e secretária).
--    Processos sem usuário (fila, webhook) continuam vendo tudo da conta: ver_todos_pacientes() é "on" por padrão.
DROP POLICY isolamento ON wa_fila;
CREATE POLICY isolamento ON wa_fila
  USING (conta_id = conta_atual() AND (ver_todos_pacientes() OR (paciente_id IS NOT NULL AND paciente_id IN (SELECT id FROM pacientes))))
  WITH CHECK (conta_id = conta_atual() AND (ver_todos_pacientes() OR (paciente_id IS NOT NULL AND paciente_id IN (SELECT id FROM pacientes))));

DROP POLICY isolamento ON wa_recebidas;
CREATE POLICY isolamento ON wa_recebidas
  USING (conta_id = conta_atual() AND (ver_todos_pacientes() OR (paciente_id IS NOT NULL AND paciente_id IN (SELECT id FROM pacientes))))
  WITH CHECK (conta_id = conta_atual() AND (ver_todos_pacientes() OR (paciente_id IS NOT NULL AND paciente_id IN (SELECT id FROM pacientes))));
