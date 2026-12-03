-- Modelos de refeição: uma opção de refeição salva ("Salvar como modelo") para carregar em outro plano
-- ("Carregar modelo"), por exemplo "Café da manhã low carb" ou "Almoço com peixe".
-- Diferente dos modelos de plano (modelos_plano), que guardam o dia inteiro.
-- Biblioteca da conta inteira, como os modelos de plano: isolada por conta_id com RLS.
CREATE TABLE modelos_refeicao (
  id             serial PRIMARY KEY,
  conta_id       integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  titulo         text NOT NULL,
  itens          text NOT NULL DEFAULT '[]',   -- JSON: itens do plano [{ alimento_id, nome, qtd, medida, subs, manual?, receita_id?, por100? }]
  criado_em      timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  atualizado_em  timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
CREATE INDEX modelos_refeicao_conta ON modelos_refeicao (conta_id);
ALTER TABLE modelos_refeicao ENABLE ROW LEVEL SECURITY;
ALTER TABLE modelos_refeicao FORCE ROW LEVEL SECURITY;
CREATE POLICY isolamento ON modelos_refeicao USING (conta_id = conta_atual()) WITH CHECK (conta_id = conta_atual());
