-- NutriAção: esquema inicial no PostgreSQL (várias contas de nutricionistas no mesmo banco).
-- Cada tabela de dados tem conta_id; a política "isolamento" (Row Level Security) só libera as linhas da conta
-- definida na conexão (app.conta_id). O usuário do banco da aplicação NÃO pode ser superusuário.

-- conta da conexão atual; dá erro se não houver (melhor falhar do que mostrar dados de outra conta)
CREATE FUNCTION conta_atual() RETURNS integer LANGUAGE sql STABLE AS
  $$ SELECT current_setting('app.conta_id')::integer $$;

-- ---------- Contas, usuários e sessões (sem RLS: acessados só pelo módulo de autenticação) ----------
CREATE TABLE contas (
  id            serial PRIMARY KEY,
  nome          text NOT NULL,
  ativo         integer NOT NULL DEFAULT 1,
  criado_em     timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
CREATE TABLE usuarios (
  id            serial PRIMARY KEY,
  conta_id      integer NOT NULL REFERENCES contas(id) ON DELETE CASCADE,
  nome          text NOT NULL,
  email         text NOT NULL,
  senha_hash    text NOT NULL,
  papel         text NOT NULL CHECK (papel IN ('dono', 'nutricionista', 'secretaria')),
  ativo         integer NOT NULL DEFAULT 1,
  trocar_senha  integer NOT NULL DEFAULT 0,  -- 1 = senha provisória, pede para trocar no próximo acesso
  criado_em     timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  ultimo_acesso timestamp(0)
);
CREATE UNIQUE INDEX usuarios_email ON usuarios (lower(email));
CREATE INDEX usuarios_conta ON usuarios (conta_id);
CREATE TABLE sessoes (
  id            text PRIMARY KEY,               -- SHA-256 do token do cookie (o token em si não fica no banco)
  usuario_id    integer NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  criado_em     timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  expira_em     timestamp(0) NOT NULL,
  ip            text,
  agente        text
);
CREATE INDEX sessoes_usuario ON sessoes (usuario_id);

-- ---------- Dados do consultório (por conta) ----------
CREATE TABLE pacientes (
  id              serial PRIMARY KEY,
  conta_id        integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  nome            text NOT NULL,
  cpf             text,
  data_nascimento date,
  sexo            text,
  telefone        text,
  email           text,
  endereco        text,
  profissao       text,
  objetivo        text,
  patologias      text,
  alergias        text,
  medicamentos    text,
  observacoes     text,
  ativo           integer NOT NULL DEFAULT 1,
  wa_autoriza     integer NOT NULL DEFAULT 0,  -- consentimento para lembretes automáticos (LGPD)
  criado_em       timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  atualizado_em   timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  CONSTRAINT pacientes_cpf_unico UNIQUE (conta_id, cpf)
);
CREATE INDEX pacientes_conta ON pacientes (conta_id, lower(nome));

CREATE TABLE exames (
  id            serial PRIMARY KEY,
  conta_id      integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  paciente_id   integer NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE,
  data          date NOT NULL,
  laboratorio   text,
  observacoes   text,
  valores       text NOT NULL DEFAULT '{}',   -- JSON { marcador: número }
  criado_em     timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  atualizado_em timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
CREATE INDEX exames_paciente ON exames (paciente_id, data);

CREATE TABLE avaliacoes (
  id            serial PRIMARY KEY,
  conta_id      integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  paciente_id   integer NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE,
  data          date NOT NULL,
  peso          double precision NOT NULL,  -- kg
  altura        double precision NOT NULL,  -- cm
  observacoes   text,
  medidas       text NOT NULL DEFAULT '{}', -- JSON { c_cintura: cm, d_triceps: mm, b_gordura_pct: %… }
  protocolo     text,
  criado_em     timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  atualizado_em timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
CREATE INDEX avaliacoes_paciente ON avaliacoes (paciente_id, data);
CREATE INDEX avaliacoes_conta_data ON avaliacoes (conta_id, data);

-- um documento por paciente e tipo (anamnese, energia, metas), em JSON
CREATE TABLE documentos (
  conta_id      integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  paciente_id   integer NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE,
  tipo          text NOT NULL,
  dados         text NOT NULL DEFAULT '{}',
  atualizado_em timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  PRIMARY KEY (paciente_id, tipo)
);

CREATE TABLE planos (
  id            serial PRIMARY KEY,
  conta_id      integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  paciente_id   integer NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE,
  titulo        text NOT NULL,
  data          date NOT NULL,
  observacoes   text,
  refeicoes     text NOT NULL DEFAULT '[]',
  criado_em     timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  atualizado_em timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
CREATE INDEX planos_paciente ON planos (paciente_id, data);

CREATE TABLE atendimentos (
  id              serial PRIMARY KEY,
  conta_id        integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  paciente_id     integer NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE,
  data            date NOT NULL,
  queixas         text,
  adesao          integer,
  conduta         text,
  proximos_passos text,
  observacoes     text,
  criado_em       timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  atualizado_em   timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
CREATE INDEX atendimentos_paciente ON atendimentos (paciente_id, data);

CREATE TABLE modelos_plano (
  id            serial PRIMARY KEY,
  conta_id      integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  titulo        text NOT NULL,
  descricao     text,
  observacoes   text,
  refeicoes     text NOT NULL DEFAULT '[]',
  pronto        integer NOT NULL DEFAULT 0,  -- 1 = pré-feito (veio com o sistema)
  criado_em     timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  atualizado_em timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
CREATE INDEX modelos_conta ON modelos_plano (conta_id);

CREATE TABLE consultas (
  id            serial PRIMARY KEY,
  conta_id      integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  paciente_id   integer NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE,
  data          date NOT NULL,
  hora          text NOT NULL,                     -- HH:MM
  duracao       integer NOT NULL DEFAULT 60,
  tipo          text NOT NULL DEFAULT 'retorno',   -- primeira | retorno | online
  status        text NOT NULL DEFAULT 'agendada',  -- agendada | confirmada | realizada | faltou | cancelada
  valor         double precision,
  observacoes   text,
  criado_em     timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  atualizado_em timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
CREATE INDEX consultas_data ON consultas (conta_id, data, hora);
CREATE INDEX consultas_paciente ON consultas (paciente_id, data);

CREATE TABLE pagamentos (
  id            serial PRIMARY KEY,
  conta_id      integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  paciente_id   integer NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE,
  data          date NOT NULL,
  valor         double precision NOT NULL,
  forma         text,
  status        text NOT NULL DEFAULT 'pago',  -- pago | pendente
  descricao     text,
  consulta_id   integer REFERENCES consultas(id) ON DELETE SET NULL,
  criado_em     timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  atualizado_em timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
CREATE INDEX pagamentos_data ON pagamentos (conta_id, data);
CREATE INDEX pagamentos_paciente ON pagamentos (paciente_id, data);
CREATE INDEX pagamentos_consulta ON pagamentos (consulta_id);

CREATE TABLE despesas_fixas (
  id            serial PRIMARY KEY,
  conta_id      integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  descricao     text NOT NULL,
  categoria     text NOT NULL DEFAULT 'Outros',
  valor         double precision NOT NULL,
  dia           integer NOT NULL DEFAULT 10,
  forma         text,
  inicio        text NOT NULL,   -- YYYY-MM
  fim           text,            -- YYYY-MM (encerrada)
  criado_em     timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
CREATE TABLE despesas (
  id            serial PRIMARY KEY,
  conta_id      integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  data          date NOT NULL,
  descricao     text NOT NULL,
  categoria     text NOT NULL DEFAULT 'Outros',
  valor         double precision NOT NULL,
  status        text NOT NULL DEFAULT 'pago',
  pago_em       date,
  forma         text,
  observacoes   text,
  fixa_id       integer REFERENCES despesas_fixas(id) ON DELETE SET NULL,
  competencia   text,            -- YYYY-MM (das fixas)
  criado_em     timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  atualizado_em timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
CREATE INDEX despesas_data ON despesas (conta_id, data);
CREATE UNIQUE INDEX despesas_fixa_mes ON despesas (fixa_id, competencia) WHERE fixa_id IS NOT NULL;

CREATE TABLE prescricoes (
  id            serial PRIMARY KEY,
  conta_id      integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  paciente_id   integer NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE,
  data          date NOT NULL,
  titulo        text,
  itens         text NOT NULL DEFAULT '[]',
  observacoes   text,
  criado_em     timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  atualizado_em timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
CREATE INDEX prescricoes_paciente ON prescricoes (paciente_id, data);

CREATE TABLE pedidos (
  id            serial PRIMARY KEY,
  conta_id      integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  paciente_id   integer NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE,
  data          date NOT NULL,
  marcadores    text NOT NULL DEFAULT '[]',
  extras        text,
  observacoes   text,
  criado_em     timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  atualizado_em timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
CREATE INDEX pedidos_paciente ON pedidos (paciente_id, data);

CREATE TABLE fotos (
  id            serial PRIMARY KEY,
  conta_id      integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  paciente_id   integer NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE,
  data          date NOT NULL,
  posicao       text NOT NULL DEFAULT 'frente',
  legenda       text,
  mime          text NOT NULL,
  dados         bytea NOT NULL,
  criado_em     timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
CREATE INDEX fotos_paciente ON fotos (paciente_id, data);

CREATE TABLE orientacoes (
  id            serial PRIMARY KEY,
  conta_id      integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  titulo        text NOT NULL,
  categoria     text,
  texto         text NOT NULL,
  pronto        integer NOT NULL DEFAULT 0,
  criado_em     timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  atualizado_em timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
CREATE INDEX orientacoes_conta ON orientacoes (conta_id);

-- ajustes da conta: dados do consultório, logo, configurações, WhatsApp…
CREATE TABLE ajustes (
  conta_id      integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  chave         text NOT NULL,
  valor         text,
  PRIMARY KEY (conta_id, chave)
);

-- ---------- WhatsApp automático ----------
CREATE TABLE wa_fila (
  id            serial PRIMARY KEY,
  conta_id      integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  paciente_id   integer REFERENCES pacientes(id) ON DELETE CASCADE,
  consulta_id   integer REFERENCES consultas(id) ON DELETE SET NULL,
  tipo          text NOT NULL DEFAULT 'avulsa',    -- lembrete | resposta | avulsa | teste
  telefone      text NOT NULL,
  texto         text NOT NULL,
  status        text NOT NULL DEFAULT 'pendente',  -- pendente | enviado | erro | cancelado
  tentativas    integer NOT NULL DEFAULT 0,
  erro          text,
  criado_em     timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  enviado_em    timestamp(0)
);
CREATE INDEX wa_fila_status ON wa_fila (conta_id, status, id);
CREATE INDEX wa_fila_consulta ON wa_fila (consulta_id);
CREATE TABLE wa_recebidas (
  id            serial PRIMARY KEY,
  conta_id      integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  paciente_id   integer REFERENCES pacientes(id) ON DELETE SET NULL,
  consulta_id   integer REFERENCES consultas(id) ON DELETE SET NULL,
  telefone      text NOT NULL,
  texto         text,
  acao          text,              -- confirmou | remarcar | null
  resolvida     integer NOT NULL DEFAULT 0,
  recebido_em   timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
CREATE INDEX wa_recebidas_conta ON wa_recebidas (conta_id, id);
-- quais contas usam o WhatsApp automático (lido pelas tarefas em segundo plano, que passam por todas as contas)
CREATE TABLE wa_contas (
  conta_id      integer PRIMARY KEY REFERENCES contas(id) ON DELETE CASCADE,
  ativo         boolean NOT NULL DEFAULT false
);

-- ---------- Isolamento entre contas ----------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['pacientes', 'exames', 'avaliacoes', 'documentos', 'planos', 'atendimentos', 'modelos_plano',
    'consultas', 'pagamentos', 'despesas_fixas', 'despesas', 'prescricoes', 'pedidos', 'fotos', 'orientacoes', 'ajustes',
    'wa_fila', 'wa_recebidas']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY isolamento ON %I USING (conta_id = conta_atual()) WITH CHECK (conta_id = conta_atual())', t);
  END LOOP;
END $$;
