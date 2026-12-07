-- 158: the http extension leaves the public schema.
--
-- With http in public, the website's API let anyone (signed in or not) call
-- http_get, http_post and the rest: the database would fetch any address on
-- a stranger's behalf. Supabase owns those functions, so their access can't
-- be revoked, and the extension can't be moved with SET SCHEMA. It is
-- reinstalled in the extensions schema, which the API does not expose.
--
-- Only our ten payment and email functions call http, and they all run with
-- search_path public, extensions, so their unqualified http(...) calls find it
-- there. Nothing else in the database depends on it.
--
-- A plain PostgreSQL (the test clusters) has no http extension; nothing happens.
-- Safe to re-run.

DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
     WHERE e.extname = 'http' AND n.nspname = 'public'
  ) THEN
    DROP EXTENSION http;
    CREATE EXTENSION http WITH SCHEMA extensions;
  END IF;
END $$;
