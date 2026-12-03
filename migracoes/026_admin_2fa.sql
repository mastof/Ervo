-- Verificação em duas etapas (TOTP, app autenticador) obrigatória no painel de administração.
-- totp_segredo: chave do app (base32). totp_pendente: chave gerada no cadastro, antes de confirmar o primeiro código.
-- totp_ultimo_passo: último período de 30 s aceito (o mesmo código não serve duas vezes).
-- Para zerar o 2FA de um admin que perdeu o celular: node scripts/criar-admin.js email "Nome" (pelo SSH).
ALTER TABLE admins ADD COLUMN IF NOT EXISTS totp_segredo text;
ALTER TABLE admins ADD COLUMN IF NOT EXISTS totp_pendente text;
ALTER TABLE admins ADD COLUMN IF NOT EXISTS totp_ultimo_passo bigint;
