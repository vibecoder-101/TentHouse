-- 0003_booking_counters.sql
-- Atomic per-branch, per-year sequential booking reference counter.
-- Produces readable IDs like VJA-2026-0001, GNT-2026-0001, HYD-2026-0001.
--
-- Security posture:
--   * Row Level Security (RLS) is ENABLED on `public.booking_counters`.
--   * All privileges are revoked from `anon` and `authenticated`.
--   * Migration is idempotent (safe to re-run).

CREATE TABLE IF NOT EXISTS public.booking_counters (
  location_code text NOT NULL,
  year integer NOT NULL,
  last_number integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (location_code, year),
  CONSTRAINT booking_counters_code_nonempty CHECK (btrim(location_code) <> ''),
  CONSTRAINT booking_counters_year_valid CHECK (year >= 2020 AND year <= 2100),
  CONSTRAINT booking_counters_number_nonneg CHECK (last_number >= 0)
);

ALTER TABLE public.booking_counters ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.booking_counters FROM %I', r);
    END IF;
  END LOOP;
END $$;
