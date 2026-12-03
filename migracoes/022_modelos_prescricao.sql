-- Prescrições-modelo: kits de suplementos que a nutricionista aplica de uma vez numa prescrição.
--   pronto = 1: modelo que vem com o Ervo (só a estrutura: suplemento, como tomar e duração; a DOSE fica em branco,
--               de propósito: a conduta e a dose são sempre da nutricionista).
--   pronto = 0: modelo salvo pela própria clínica ("Salvar como modelo"), com o que ela preencheu.
-- Biblioteca da conta inteira (como os modelos de plano alimentar): isolada por conta_id com RLS.
CREATE TABLE modelos_prescricao (
  id             serial PRIMARY KEY,
  conta_id       integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  titulo         text NOT NULL,
  categoria      text,
  itens          text NOT NULL DEFAULT '[]',   -- JSON: [{ nome, dose, posologia, duracao, obs }]
  observacoes    text,
  pronto         integer NOT NULL DEFAULT 0,
  criado_em      timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  atualizado_em  timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
CREATE INDEX modelos_prescricao_conta ON modelos_prescricao (conta_id);
ALTER TABLE modelos_prescricao ENABLE ROW LEVEL SECURITY;
ALTER TABLE modelos_prescricao FORCE ROW LEVEL SECURITY;
CREATE POLICY isolamento ON modelos_prescricao USING (conta_id = conta_atual()) WITH CHECK (conta_id = conta_atual());
