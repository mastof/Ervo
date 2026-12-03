-- Conversas do WhatsApp e funil de secretária (do primeiro contato ao retorno).
-- Cada número que conversa com o consultório vira um contato (wa_contatos), que pode estar ligado a um paciente e
-- anda pelas etapas do funil. As mensagens dos dois lados ficam em wa_mensagens (texto e, quando houver, o arquivo
-- de mídia guardado em data/whatsapp/midia, servido só com login). Sem IA: só regras fixas que a conta configura.
--
-- Conector por conta: 'qr' (Baileys, sem navegador), gateways 'evolution' | 'zapi' | 'uazapi' | 'waha' e 'meta'
-- (API oficial). Gateways e Meta avisam as mensagens em /api/whatsapp/entrada/<token>; aqui fica só o sha256 do
-- token, para achar a conta sem login (igual a documentos_links).

ALTER TABLE wa_contas
  ADD COLUMN conector text NOT NULL DEFAULT 'qr'
    CHECK (conector IN ('qr', 'evolution', 'zapi', 'uazapi', 'waha', 'meta')),
  ADD COLUMN entrada_hash text;
CREATE UNIQUE INDEX wa_contas_entrada ON wa_contas (entrada_hash) WHERE entrada_hash IS NOT NULL;

-- outros tipos de envio na fila: 'conversa' (a equipe respondeu pela tela Conversas) e 'automatica' (regra fixa)
COMMENT ON COLUMN wa_fila.tipo IS 'lembrete | resposta | avulsa | teste | campanha | alerta | conversa | automatica';

CREATE TABLE wa_contatos (
  id                     serial PRIMARY KEY,
  conta_id               integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  telefone               text NOT NULL,                -- só dígitos, com DDI
  nome                   text,                         -- nome do perfil no WhatsApp
  paciente_id            integer REFERENCES pacientes(id) ON DELETE SET NULL,
  etapa                  text NOT NULL DEFAULT 'novo'
    CHECK (etapa IN ('novo', 'atendimento', 'agendada', 'confirmada', 'atendida', 'retorno', 'arquivado')),
  etapa_auto             text,                         -- última etapa calculada pela agenda (só muda a etapa quando ela muda)
  etapa_em               timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  nota                   text,
  nao_lidas              integer NOT NULL DEFAULT 0,
  ultima_em              timestamp(0),
  ultima_texto           text,
  ultima_direcao         text,
  automacao_pausada_ate  timestamp(0),                 -- a equipe respondeu: regras automáticas param por um tempo
  boas_vindas_em         timestamp(0),
  fora_horario_em        timestamp(0),
  ultima_auto_em         timestamp(0),
  criado_em              timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  UNIQUE (conta_id, telefone)
);
CREATE INDEX wa_contatos_lista ON wa_contatos (conta_id, ultima_em DESC NULLS LAST);
CREATE INDEX wa_contatos_paciente ON wa_contatos (conta_id, paciente_id);
ALTER TABLE wa_contatos ENABLE ROW LEVEL SECURITY;
ALTER TABLE wa_contatos FORCE ROW LEVEL SECURITY;
-- número sem paciente: a equipe toda vê (é o "novo contato" da secretária). Ligado a paciente: segue o paciente
-- (modo clínica: a nutricionista só vê os próprios).
CREATE POLICY isolamento ON wa_contatos
  USING (conta_id = conta_atual() AND (paciente_id IS NULL OR ver_todos_pacientes() OR paciente_id IN (SELECT id FROM pacientes)))
  WITH CHECK (conta_id = conta_atual() AND (paciente_id IS NULL OR ver_todos_pacientes() OR paciente_id IN (SELECT id FROM pacientes)));

CREATE TABLE wa_mensagens (
  id             serial PRIMARY KEY,
  conta_id       integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  contato_id     integer NOT NULL REFERENCES wa_contatos(id) ON DELETE CASCADE,
  direcao        text NOT NULL CHECK (direcao IN ('entrada', 'saida')),
  -- paciente | equipe (tela Conversas) | celular (escrita no próprio aparelho) | automatica | lembrete | resposta | campanha | avulsa
  origem         text NOT NULL,
  usuario_id     integer REFERENCES usuarios(id) ON DELETE SET NULL,
  texto          text,
  midia_tipo     text CHECK (midia_tipo IN ('imagem', 'audio', 'video', 'documento', 'outro')),
  midia_mime     text,
  midia_arquivo  text,                                 -- nome do arquivo em data/whatsapp/midia/conta<ID>/
  midia_nome     text,
  midia_bytes    integer,
  wa_id          text,
  fila_id        integer REFERENCES wa_fila(id) ON DELETE SET NULL,
  status         text NOT NULL DEFAULT 'ok' CHECK (status IN ('ok', 'pendente', 'enviado', 'erro', 'cancelado')),
  criado_em      timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
CREATE INDEX wa_mensagens_contato ON wa_mensagens (conta_id, contato_id, id);
CREATE INDEX wa_mensagens_fila ON wa_mensagens (fila_id) WHERE fila_id IS NOT NULL;
CREATE UNIQUE INDEX wa_mensagens_waid ON wa_mensagens (conta_id, wa_id) WHERE wa_id IS NOT NULL;
ALTER TABLE wa_mensagens ENABLE ROW LEVEL SECURITY;
ALTER TABLE wa_mensagens FORCE ROW LEVEL SECURITY;
CREATE POLICY isolamento ON wa_mensagens
  USING (conta_id = conta_atual() AND (ver_todos_pacientes() OR contato_id IN (SELECT id FROM wa_contatos)))
  WITH CHECK (conta_id = conta_atual() AND (ver_todos_pacientes() OR contato_id IN (SELECT id FROM wa_contatos)));
