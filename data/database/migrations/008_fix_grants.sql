-- Re-grant permissions on all public tables (covers listen_artist_credits added in 007)
DO $$
DECLARE
  t text;
BEGIN
  FOR t IN
    SELECT tablename FROM pg_tables WHERE schemaname = 'public'
  LOOP
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', t);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO postgres', t);
  END LOOP;
END;
$$;
