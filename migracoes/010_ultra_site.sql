-- Plano Ultra: recursos por plano (página própria do consultório e portal do paciente) e a página pública.

-- recursos que o plano libera, em JSON: { "site": true, "portal": true }. Planos sem recursos = '{}'.
ALTER TABLE planos_assinatura ADD COLUMN recursos text NOT NULL DEFAULT '{}';

INSERT INTO planos_assinatura (nome, preco, dias, max_usuarios, descricao, ordem, recursos) VALUES
  ('Ultra', 129.90, 30, 5, 'Tudo do NutriAção + página própria do consultório e portal do paciente. Até 5 acessos.', 4,
   '{"site": true, "portal": true}');

-- página pública do consultório (<slug>.dominio). Um registro por conta; o conteúdo fica em JSON
-- (título, apresentação, serviços, endereço, horários…) para crescer sem migração nova.
CREATE TABLE sites_consultorio (
  conta_id       integer PRIMARY KEY REFERENCES contas(id) ON DELETE CASCADE,
  publicado      integer NOT NULL DEFAULT 0,
  dados          text NOT NULL DEFAULT '{}',
  atualizado_em  timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
ALTER TABLE sites_consultorio ENABLE ROW LEVEL SECURITY;
ALTER TABLE sites_consultorio FORCE ROW LEVEL SECURITY;
CREATE POLICY isolamento ON sites_consultorio USING (conta_id = conta_atual()) WITH CHECK (conta_id = conta_atual());
