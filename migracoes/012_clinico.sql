-- Atendimento clínico: prontuário por consulta e receitas culinárias.

-- 1) Prontuário por consulta: o atendimento passa a guardar as medidas do dia, a anamnese rápida
--    e o plano alimentar entregue (a avaliação completa continua na aba Antropometria).
ALTER TABLE atendimentos
  ADD COLUMN anamnese  text,
  ADD COLUMN medidas   text NOT NULL DEFAULT '{}',  -- JSON { peso, cintura, quadril, gordura_pct, pa }
  ADD COLUMN plano_id  integer REFERENCES planos(id) ON DELETE SET NULL;

-- 2) Receitas culinárias da conta: ingredientes da TACO (ou manuais) e rendimento em porções
CREATE TABLE receitas (
  id            serial PRIMARY KEY,
  conta_id      integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  titulo        text NOT NULL,
  categoria     text,
  porcoes       double precision NOT NULL DEFAULT 1,
  medida_porcao text,                          -- ex.: "1 fatia", "1 concha"
  ingredientes  text NOT NULL DEFAULT '[]',    -- JSON [{ alimento_id, nome, qtd, medida, manual }]
  preparo       text,
  criado_em     timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  atualizado_em timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
CREATE INDEX receitas_conta ON receitas (conta_id);

ALTER TABLE receitas ENABLE ROW LEVEL SECURITY;
ALTER TABLE receitas FORCE ROW LEVEL SECURITY;
CREATE POLICY isolamento ON receitas USING (conta_id = conta_atual()) WITH CHECK (conta_id = conta_atual());
