-- Migration 014: Grants for tables added in migration 013

DO $grants$
DECLARE t text;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', t);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO postgres', t);
  END LOOP;
END;
$grants$;
