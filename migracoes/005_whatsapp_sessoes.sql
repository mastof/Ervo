-- WhatsApp com várias contas: lembra quais contas já conectaram o número (para religar só essas depois de um
-- reinício do servidor) e quando isso mudou. As sessões das demais contas não são abertas.
ALTER TABLE wa_contas
  ADD COLUMN conectado boolean NOT NULL DEFAULT false,
  ADD COLUMN atualizado_em timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0);
