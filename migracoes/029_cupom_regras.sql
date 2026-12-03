-- Regras de uso dos cupons, escolhidas no painel na criação do cupom (JSON, para crescer sem migração nova):
--   primeira_compra: só para contas que ainda não pagaram nada (nenhuma linha em assinatura_pagamentos)
--   so_cadastro:     só na criação da conta (link de cadastro com ?cupom=)
--   planos:          [ids] só para esses planos (vazio = qualquer plano)
--   inicio:          'aaaa-mm-dd' a partir de quando vale (a validade já existe: coluna validade)
-- Cupom de DIAS grátis vale sempre só antes da primeira compra (regra fixa, não depende deste JSON) e não soma:
-- o teste passa a ir até a criação da conta + os dias do cupom (se for mais que o teste padrão).
ALTER TABLE cupons ADD COLUMN regras text NOT NULL DEFAULT '{}';
UPDATE cupons SET regras = '{"primeira_compra": true}' WHERE tipo = 'dias';
