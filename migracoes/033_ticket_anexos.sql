-- Continuação do ticket pelo botão do e-mail de resposta (sem login) e arquivos anexados pela pessoa (áudio, imagem,
-- PDF). Nível da plataforma, como tickets: sem RLS; tudo some junto com o ticket (guarda de 365 dias, src/tickets.js).

-- link de "Responder ao ticket": cada resposta do suporte gera um. Só o hash do código fica guardado.
CREATE TABLE ticket_links (
  id         serial PRIMARY KEY,
  ticket_id  integer NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  hash       text NOT NULL UNIQUE,                          -- SHA-256 do código que vai no link
  usos       integer NOT NULL DEFAULT 0,                    -- mensagens enviadas por este link
  criado_em  timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  expira_em  timestamp(0) NOT NULL
);
CREATE INDEX ticket_links_ticket ON ticket_links (ticket_id);

-- arquivos: o tipo é o conferido pelos primeiros bytes (nunca o que o navegador diz)
CREATE TABLE ticket_anexos (
  id          serial PRIMARY KEY,
  ticket_id   integer NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  mensagem_id integer REFERENCES ticket_mensagens(id) ON DELETE CASCADE, -- NULL = enviado, mensagem ainda não saiu
  nome        text NOT NULL,
  tipo        text NOT NULL,
  tamanho     integer NOT NULL,
  dados       bytea NOT NULL,
  criado_em   timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
CREATE INDEX ticket_anexos_ticket ON ticket_anexos (ticket_id);
CREATE INDEX ticket_anexos_mensagem ON ticket_anexos (mensagem_id);
