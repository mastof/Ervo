-- Reestrutura os planos de venda em Básico, Plus e Clínica.
--   Básico = sistema completo, 1 acesso, PDFs com a marca Ervo.
--   Plus   = + 1 secretária (2 acessos), PDF com a cor do consultório e sem a marca Ervo.
--   Clínica = o antigo "Ultra" renomeado; continua DESATIVADO (em breve), com página própria e portal.
-- Os planos antigos (Mensal/Semestral/Anual) saem de venda, mas as linhas ficam: contas que já os usam
-- continuam com o seu plano_id (a tabela é global, sem RLS, então roda sem app.conta_id).

-- 1) tira de venda os planos antigos (sem apagar: preserva o vínculo das contas existentes)
UPDATE planos_assinatura SET ativo = 0 WHERE nome IN ('Mensal', 'Semestral', 'Anual');

-- 2) renomeia Ultra -> Clínica, mantendo ativo = 0 (em construção) e os recursos {site, portal}
UPDATE planos_assinatura SET nome = 'Clínica',
  descricao = 'Tudo do Plus + página própria do consultório e portal do paciente. Até 5 acessos.'
  WHERE nome = 'Ultra';

-- 3) cria Básico e Plus, cada um com período mensal e anual (anual = 10x o mês, 2 meses grátis)
--    recursos em JSON: pdf_cor (cor própria no PDF) e pdf_sem_marca (esconde "Gerado pelo Ervo").
INSERT INTO planos_assinatura (nome, preco, dias, max_usuarios, descricao, ativo, ordem, recursos) VALUES
  ('Básico', 49.90, 30, 1, 'Sistema completo para o seu consultório. 1 acesso.', 1, 1, '{}'),
  ('Básico', 499.00, 365, 1, 'Sistema completo para o seu consultório. 1 acesso. 2 meses grátis no plano anual.', 1, 1, '{}'),
  ('Plus', 89.90, 30, 2, 'Tudo do Básico + 1 secretária, PDF com a sua cor e sem a marca do Ervo. 2 acessos.', 1, 2, '{"pdf_cor": true, "pdf_sem_marca": true}'),
  ('Plus', 899.00, 365, 2, 'Tudo do Básico + 1 secretária, PDF com a sua cor e sem a marca do Ervo. 2 acessos. 2 meses grátis no plano anual.', 1, 2, '{"pdf_cor": true, "pdf_sem_marca": true}');
