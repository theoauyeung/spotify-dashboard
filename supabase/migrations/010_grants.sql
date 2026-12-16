-- Migration 010: Grants for tables added in migration 009

DO $grants$
DECLARE t text;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', t);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO postgres', t);
  END LOOP;
END;
$grants$;
