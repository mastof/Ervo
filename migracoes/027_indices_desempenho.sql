-- Índices que faltavam para consultas frequentes (auditoria de desempenho, out/2026). Baratos e sem efeito no
-- comportamento: só deixam o PostgreSQL achar as linhas sem ler a tabela inteira quando as contas crescerem.
-- tela inicial: exames do mês da conta
CREATE INDEX IF NOT EXISTS exames_conta_data ON exames (conta_id, data);
-- tela inicial: últimos pacientes cadastrados e novos no mês
CREATE INDEX IF NOT EXISTS pacientes_conta_criado ON pacientes (conta_id, criado_em DESC);
-- tela inicial: metas dos pacientes (documentos do tipo 'metas' da conta)
CREATE INDEX IF NOT EXISTS documentos_conta_tipo ON documentos (conta_id, tipo);
-- limpeza das sessões vencidas (a cada 6 horas)
CREATE INDEX IF NOT EXISTS sessoes_expira ON sessoes (expira_em);
-- teto absoluto das sessões (90 dias desde o login) e limpeza por idade
CREATE INDEX IF NOT EXISTS sessoes_criado ON sessoes (criado_em);
