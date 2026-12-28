-- 0002_staff_auth.sql
-- Staff authentication table for Supabase-backed admin/branch portal access.
--
-- Security posture:
--   * Row Level Security (RLS) is ENABLED on `public.staff_users`.
--   * No policies are granted to `anon` or `authenticated`, and all table
--     privileges are explicitly revoked from `anon` and `authenticated`.
--   * Passwords are stored exclusively as salted scrypt hashes
--     (`scrypt:<saltHex>:<hashHex>`) produced by `server/auth.ts`.
--   * Migration is idempotent (safe to re-run).

CREATE TABLE IF NOT EXISTS public.staff_users (
  id text PRIMARY KEY,
  email text NOT NULL UNIQUE,
  name text NOT NULL,
  role text NOT NULL CHECK (role IN (
    'SUPER_ADMIN',
    'LOCATION_MANAGER',
    'OPERATIONS_STAFF',
    'MAINTENANCE_STAFF'
  )),
  location_id text NULL REFERENCES public.locations(id) ON DELETE RESTRICT,
  password_hash text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  last_login_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT staff_users_email_nonempty CHECK (btrim(email) <> ''),
  CONSTRAINT staff_users_name_nonempty CHECK (btrim(name) <> ''),
  CONSTRAINT staff_users_password_hash_format CHECK (password_hash ~ '^scrypt:[0-9a-f]+:[0-9a-f]+$')
);

CREATE UNIQUE INDEX IF NOT EXISTS staff_users_email_lower_idx
  ON public.staff_users (lower(email));

CREATE INDEX IF NOT EXISTS staff_users_location_id_idx
  ON public.staff_users (location_id);

ALTER TABLE public.staff_users ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.staff_users FROM %I', r);
    END IF;
  END LOOP;
END $$;
