-- Contatos do site ("Entre em contato" da página inicial: nome, e-mail e mensagem), respondidos por e-mail no painel de
-- administração (src/tickets.js). Nível da plataforma, como contas: sem RLS; só o painel admin lê estas tabelas.
CREATE TABLE tickets (
  id            serial PRIMARY KEY,
  nome          text NOT NULL,
  email         text NOT NULL,
  situacao      text NOT NULL DEFAULT 'aberto' CHECK (situacao IN ('aberto', 'respondido', 'fechado')),
  conta_id      integer REFERENCES contas(id) ON DELETE SET NULL, -- quem já é cliente (achado pelo e-mail)
  ip            text,
  criado_em     timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  atualizado_em timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  fechado_em    timestamp(0)
);
CREATE INDEX tickets_situacao ON tickets (situacao, atualizado_em DESC);
CREATE INDEX tickets_email ON tickets (lower(email));

CREATE TABLE ticket_mensagens (
  id         serial PRIMARY KEY,
  ticket_id  integer NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  autor      text NOT NULL CHECK (autor IN ('pessoa', 'suporte')),
  admin_id   integer REFERENCES admins(id) ON DELETE SET NULL,
  admin_nome text,
  texto      text NOT NULL,
  email_ok   boolean,                                       -- resposta do suporte: o e-mail saiu (true) ou falhou (false)
  criado_em  timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0)
);
CREATE INDEX ticket_mensagens_ticket ON ticket_mensagens (ticket_id, id);
