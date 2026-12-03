-- Plano restrito: só aparece (e só pode ser pago) pelas contas escolhidas no painel admin. Serve para planos de
-- teste (ex.: "Teste" de R$ 1,00) e ofertas fechadas, sem que apareçam na página de preços, no cadastro ou
-- para as outras contas. Lista de ids de contas em JSON; '[]' = plano aberto para todos (como antes).
ALTER TABLE planos_assinatura ADD COLUMN so_contas text NOT NULL DEFAULT '[]';
