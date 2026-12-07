-- Go-live hardening: the app talks to Supabase only with the server (service_role) key.
-- Tables created by schema.sql had no row level security, so the project's public (anon)
-- key could read them through the REST API, including password hashes and reset tokens.
-- Enabling RLS with no policies denies anon/authenticated; service_role bypasses RLS.
-- Idempotent: safe to run more than once, changes no data.
BEGIN;
SET LOCAL lock_timeout = '5s';
DO $$
DECLARE t record;
BEGIN
  IF to_regclass('public.platform_users') IS NULL THEN RAISE EXCEPTION 'Wrong or uninitialized database: public.platform_users is required.'; END IF;
  FOR t IN
    SELECT c.relname FROM pg_class c
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND c.relname = ANY (ARRAY[
      'platform_users','startup_profiles','investor_profiles','advisor_profiles','advisor_groups',
      'advisor_group_members','advisor_signals','signal_comments','signal_reactions','trainings',
      'training_enrollments','connections','notifications','password_reset_tokens','email_login_otps'])
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.relname);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t.relname);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO service_role', t.relname);
  END LOOP;
END $$;
COMMIT;
