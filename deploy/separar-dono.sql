-- =====================================================================
--  Ervo - separa o DONO das tabelas do USUÁRIO do app (rodar uma vez, como postgres)
--      sudo -u postgres psql -v ON_ERROR_STOP=1 -v app=nutriacao -d nutriacao -f deploy/separar-dono.sql
--
--  Antes: o usuário do app (nutriacao) era dono de tudo. Dono pode "ALTER TABLE ... NO FORCE ROW LEVEL SECURITY"
--  e desligar o isolamento entre consultórios; se um dia houver uma brecha de SQL, isso seria a porta.
--  Depois: tudo pertence a ervo_dono (sem login); o app só lê e grava dados (SELECT/INSERT/UPDATE/DELETE),
--  não cria nem altera tabelas, e a RLS continua valendo para ele (NOBYPASSRLS).
--  As migrações passam a rodar pelo deploy/atualizar.sh como postgres com SET ROLE ervo_dono (src/migrar.js).
--
--  Para desfazer: sudo -u postgres psql -d nutriacao -c "REASSIGN OWNED BY ervo_dono TO nutriacao"
-- =====================================================================
\set ON_ERROR_STOP 1
BEGIN;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ervo_dono') THEN
    CREATE ROLE ervo_dono NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
END $$;

-- tudo o que o app tinha (tabelas, sequências, funções, tipos) passa para o dono; o banco também (o dono do banco
-- pode criar tabelas no schema public, que pertence a pg_database_owner)
REASSIGN OWNED BY :"app" TO ervo_dono;
ALTER DATABASE :"DBNAME" OWNER TO ervo_dono;

-- o app continua entrando e usando os dados, sem ser dono de nada
GRANT CONNECT, TEMPORARY ON DATABASE :"DBNAME" TO :"app";
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM :"app";
GRANT USAGE ON SCHEMA public TO :"app";
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO :"app";
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO :"app";
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO :"app";
-- e o que as próximas migrações criarem já nasce com as mesmas permissões
ALTER DEFAULT PRIVILEGES FOR ROLE ervo_dono IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO :"app";
ALTER DEFAULT PRIVILEGES FOR ROLE ervo_dono IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO :"app";
ALTER DEFAULT PRIVILEGES FOR ROLE ervo_dono IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO :"app";
-- postgres (migrações e backup) precisa poder virar o dono
GRANT ervo_dono TO postgres;
COMMIT;

-- conferência
SELECT 'tabelas do app (deve ser 0)' AS item, count(*)::text AS valor FROM pg_tables WHERE schemaname = 'public' AND tableowner = :'app'
UNION ALL SELECT 'tabelas do ervo_dono', count(*)::text FROM pg_tables WHERE schemaname = 'public' AND tableowner = 'ervo_dono'
UNION ALL SELECT 'app é superusuário/bypassrls (deve ser f)', (rolsuper OR rolbypassrls)::text FROM pg_roles WHERE rolname = :'app';
