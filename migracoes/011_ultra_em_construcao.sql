-- Plano Ultra em construção: sai da venda (não aparece no site nem no checkout).
-- As contas que já estão nele (ex.: o consultório de teste) continuam com a página própria e o portal.
-- Para lançar: painel admin › Planos › Ultra › Ativar.
UPDATE planos_assinatura SET ativo = 0 WHERE nome = 'Ultra';
