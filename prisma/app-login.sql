-- The login the app runs with: it reads and writes rows, and it owns nothing, so
-- Postgres itself refuses it every DROP, TRUNCATE, ALTER and migration. Run it as
-- a superuser, on a database that has its migrations. Safe to run again.
--
--   psql "<superuser address>" -v password='…' -f prisma/app-login.sql
--
-- Why, what the switch changes and how to undo it: docs/database-safety.md
\set ON_ERROR_STOP on

SELECT tableowner AS owner, current_database() AS database
FROM pg_tables WHERE schemaname = 'public' AND tablename = '_prisma_migrations' \gset

SELECT 'CREATE ROLE stashly_app'
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stashly_app') \gexec
ALTER ROLE stashly_app WITH LOGIN PASSWORD :'password';

BEGIN;
-- TEMPORARY: copying a folder builds its list in a temporary table.
GRANT CONNECT, TEMPORARY ON DATABASE :"database" TO stashly_app;
GRANT USAGE ON SCHEMA public TO stashly_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO stashly_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO stashly_app;
-- The record of which migrations ran is read-only for it.
REVOKE INSERT, UPDATE, DELETE ON "_prisma_migrations" FROM stashly_app;
-- The same for the tables a later migration makes.
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner" IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO stashly_app;
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner" IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO stashly_app;
COMMIT;
