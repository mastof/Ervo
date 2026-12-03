-- Cobrança das vagas de nutricionista (plano Clínica; regra das vagas na migração 037 e em src/vagas.js).
--  - stripe_preco_vaga: preço recorrente da vaga na Stripe, por plano (mesma recorrência do plano), com metadata
--    tipo=vaga. Criado na primeira vez e de novo quando o valor muda (como stripe_preco do plano).
--  - vagas_proximas / vagas_proximas_em: redução de vagas pedida no meio de um período pago. As vagas contratadas
--    continuam até o fim dele; no dia vagas_proximas_em, nutris_extras passa a vagas_proximas (aplicarPlanosAgendados).
ALTER TABLE planos_assinatura ADD COLUMN IF NOT EXISTS stripe_preco_vaga text;
ALTER TABLE planos_assinatura ADD COLUMN IF NOT EXISTS stripe_preco_vaga_chave text;
ALTER TABLE contas ADD COLUMN IF NOT EXISTS vagas_proximas integer;
ALTER TABLE contas ADD COLUMN IF NOT EXISTS vagas_proximas_em date;

-- conta que passa para um plano SEM vagas de nutricionista perde as vagas contratadas (senão, ao voltar para o
-- Clínica, elas viriam de graça). Vale para qualquer troca: tela Planos, webhook, plano agendado e painel admin.
CREATE OR REPLACE FUNCTION contas_zerar_vagas() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.plano_id IS DISTINCT FROM OLD.plano_id
     AND (NEW.plano_id IS NULL OR (SELECT nutris_inclusas FROM planos_assinatura WHERE id = NEW.plano_id) IS NULL) THEN
    NEW.nutris_extras := 0;
    NEW.vagas_proximas := NULL;
    NEW.vagas_proximas_em := NULL;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS contas_zerar_vagas ON contas;
CREATE TRIGGER contas_zerar_vagas BEFORE UPDATE OF plano_id ON contas FOR EACH ROW EXECUTE FUNCTION contas_zerar_vagas();
