-- Documentos enviados ao paciente (plano alimentar, resumo da consulta, relatório) por link seguro.
-- A nutricionista envia exatamente a folha que vê na prévia: o navegador manda o HTML da folha com as imagens já
-- embutidas, e o paciente abre em /d/<token> (sem login, sem scripts do documento, CSP em sandbox).
-- O link vale 30 dias e pode ser revogado. O token só existe no link; aqui fica o hash.
-- Canal: 'email' agora; 'whatsapp' abre o WhatsApp com o link (e, com a integração, envia sozinho); 'link' só copia.
CREATE TABLE documentos_enviados (
  id            serial PRIMARY KEY,
  conta_id      integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  paciente_id   integer NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE,
  tipo          text NOT NULL CHECK (tipo IN ('plano', 'consulta', 'relatorio', 'outro')),
  titulo        text NOT NULL,
  html          text NOT NULL,
  canal         text NOT NULL DEFAULT 'link' CHECK (canal IN ('link', 'email', 'whatsapp')),
  enviado_para  text,
  criado_por    integer REFERENCES usuarios(id) ON DELETE SET NULL,
  criado_em     timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  expira_em     timestamp(0) NOT NULL,
  revogado_em   timestamp(0),
  visto_em      timestamp(0),
  vezes_visto   integer NOT NULL DEFAULT 0
);
CREATE INDEX documentos_enviados_paciente ON documentos_enviados (conta_id, paciente_id, criado_em DESC);
ALTER TABLE documentos_enviados ENABLE ROW LEVEL SECURITY;
ALTER TABLE documentos_enviados FORCE ROW LEVEL SECURITY;
-- igual às outras tabelas do paciente: visível só se o paciente for visível (modo clínica)
CREATE POLICY isolamento ON documentos_enviados
  USING (conta_id = conta_atual() AND (ver_todos_pacientes() OR paciente_id IN (SELECT id FROM pacientes)))
  WITH CHECK (conta_id = conta_atual() AND (ver_todos_pacientes() OR paciente_id IN (SELECT id FROM pacientes)));

-- índice público do link: só hash → conta/documento (sem dado do paciente). A rota pública acha a conta aqui e lê o
-- documento dentro de comConta, como as tarefas do sistema.
CREATE TABLE documentos_links (
  token_hash    text PRIMARY KEY,
  conta_id      integer NOT NULL REFERENCES contas(id) ON DELETE CASCADE,
  documento_id  integer NOT NULL REFERENCES documentos_enviados(id) ON DELETE CASCADE
);
CREATE INDEX documentos_links_documento ON documentos_links (documento_id);
