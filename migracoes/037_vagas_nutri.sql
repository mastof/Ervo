-- Plano Clínica: vagas de nutricionista. O plano já inclui algumas (nutris_inclusas, contando a responsável pela conta);
-- cada vaga a mais custa preco_nutri_extra por mês (contas.nutris_extras = vagas contratadas, só aumenta com pagamento,
-- ou de graça na fase BETA). Secretária não paga: tem só um teto (secretarias_max).
-- Planos sem nutris_inclusas seguem com o limite único de acessos (max_usuarios), como antes.
ALTER TABLE planos_assinatura ADD COLUMN IF NOT EXISTS nutris_inclusas integer;
ALTER TABLE planos_assinatura ADD COLUMN IF NOT EXISTS preco_nutri_extra numeric(10,2);
ALTER TABLE planos_assinatura ADD COLUMN IF NOT EXISTS secretarias_max integer;
ALTER TABLE contas ADD COLUMN IF NOT EXISTS nutris_extras integer NOT NULL DEFAULT 0;

-- regras do Clínica definidas em 16/10/2026: R$ 129,90/mês, 2 nutricionistas (a responsável + 1), +R$ 29,90 por
-- nutricionista a mais, até 2 secretárias. max_usuarios vira o que vem incluído (2 nutris + 2 secretárias).
UPDATE planos_assinatura SET preco = 129.90, nutris_inclusas = 2, preco_nutri_extra = 29.90, secretarias_max = 2, max_usuarios = 4
  WHERE nome = 'Clínica' AND dias <= 31 AND nutris_inclusas IS NULL;
