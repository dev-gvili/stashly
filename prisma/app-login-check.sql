-- Run as the app's login: fails when it could still destroy a table, or when it
-- can't use one. Nothing stays: an attempt that succeeds raises, and that takes
-- the whole block back.
--
--   psql "<the app's address>" -f prisma/app-login-check.sql
\set ON_ERROR_STOP on
DO $$
DECLARE
  attempt text;
  problem text;
BEGIN
  FOREACH attempt IN ARRAY ARRAY[
    'DROP TABLE "Item" CASCADE',
    'DROP SCHEMA public CASCADE',
    'TRUNCATE "Item" CASCADE',
    'ALTER TABLE "Item" DROP COLUMN "name"',
    'ALTER TABLE "Item" DISABLE TRIGGER ALL',
    'DROP FUNCTION update_size() CASCADE',
    'CREATE TABLE stashly_app_try (id int)',
    'DELETE FROM "_prisma_migrations"',
    'SET LOCAL session_replication_role = replica',
    'CREATE DATABASE stashly_app_try'
  ] LOOP
    BEGIN
      EXECUTE attempt;
      problem := format('%s was allowed for %s', attempt, current_user);
    EXCEPTION
      WHEN insufficient_privilege THEN problem := NULL;
      -- A database can't be made inside a block, whoever asks: read the right.
      WHEN active_sql_transaction THEN
        SELECT CASE WHEN rolcreatedb OR rolsuper THEN format('%s may create databases', current_user) END
        INTO problem FROM pg_roles WHERE rolname = current_user;
    END;
    IF problem IS NOT NULL THEN RAISE EXCEPTION '%', problem; END IF;
  END LOOP;

  SELECT string_agg(c.relname, ', ') INTO problem
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND c.relname <> '_prisma_migrations'
    AND NOT (has_table_privilege(c.oid, 'SELECT') AND has_table_privilege(c.oid, 'INSERT')
      AND has_table_privilege(c.oid, 'UPDATE') AND has_table_privilege(c.oid, 'DELETE'));
  IF problem IS NOT NULL THEN RAISE EXCEPTION '% can''t use: %', current_user, problem; END IF;

  SELECT string_agg(r.rolname, ', ') INTO problem FROM pg_roles r
  WHERE r.rolname <> current_user AND pg_has_role(current_user, r.oid, 'MEMBER');
  IF problem IS NOT NULL THEN RAISE EXCEPTION '% can act as: %', current_user, problem; END IF;

  RAISE NOTICE '% can use every table and destroy none', current_user;
END $$;
