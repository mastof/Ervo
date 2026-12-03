-- O sistema passou a se chamar Ervo: troca o nome antigo nos textos guardados no banco que aparecem para os clientes
-- (descrição dos planos). O registro de ações do painel (admin_log) é histórico e fica como estava.
UPDATE planos_assinatura SET descricao = replace(replace(descricao, 'NutriAção', 'Ervo'), 'NutriAcao', 'Ervo')
  WHERE descricao ~ 'NutriA(ção|cao)';
