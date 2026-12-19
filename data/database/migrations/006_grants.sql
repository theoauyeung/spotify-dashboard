-- Grant all privileges on public tables to service_role and postgres
-- Required for PostgREST to allow service_role key full access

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

-- Grant usage on sequences
DO $$
DECLARE
  s text;
BEGIN
  FOR s IN
    SELECT sequence_name FROM information_schema.sequences WHERE sequence_schema = 'public'
  LOOP
    EXECUTE format('GRANT ALL ON SEQUENCE public.%I TO service_role', s);
    EXECUTE format('GRANT ALL ON SEQUENCE public.%I TO postgres', s);
  END LOOP;
END;
$$;

-- Grant execute on all functions
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO postgres;
