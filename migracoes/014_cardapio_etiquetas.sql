-- Cardápio semanal e etiquetas de pacientes.

-- 1) Plano com dias diferentes (segunda a domingo, treino × descanso…): JSON [{ nome, refeicoes:[…] }].
--    Vazio = todos os dias iguais. A coluna refeicoes continua sendo o 1º dia, para quem só lê ela (portal, lista de compras antiga).
ALTER TABLE planos ADD COLUMN dias text NOT NULL DEFAULT '[]';

-- 2) Etiquetas livres por paciente ("gestante", "retorno mensal", "indicação da Dra. X"…) para filtrar listas e mandar mensagens
ALTER TABLE pacientes ADD COLUMN etiquetas text[] NOT NULL DEFAULT '{}';
CREATE INDEX pacientes_etiquetas ON pacientes USING gin (etiquetas);
