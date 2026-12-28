-- 0001_initial_tenthouse_schema.sql
-- Tent House Rental Platform — Initial PostgreSQL Schema (Supabase-ready)
--
-- Security posture (Supabase best practices):
--   * Row Level Security (RLS) is ENABLED on EVERY table in the `public` schema.
--   * No policies are granted to `anon` or `authenticated`, and table privileges
--     are explicitly revoked from `anon` and `authenticated` on all 12 tables.
--   * All reads and mutations flow through the trusted backend server via
--     DATABASE_URL (Transaction Pooler port 6543 compatible; no named prepared
--     statements required).
--   * No SECURITY DEFINER functions are created in `public`.
--
-- Operational notes:
--   * Migration is idempotent (safe to re-run): uses IF NOT EXISTS and
--     guarded constraint/privilege statements.
--   * `inventory_movements`, `booking_status_history`, and `audit_logs` are
--     append-only by application contract.
--   * All monetary columns are integer INR values; timestamps are timestamptz
--     so availability windows are timezone-safe across Asia/Kolkata (+05:30).

-- ---------------------------------------------------------------------------
-- 1. Metadata & site profile
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.app_meta (
  key text PRIMARY KEY,
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.site_profile (
  id text PRIMARY KEY DEFAULT 'default',
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  data jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- 2. Locations & catalog
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.locations (
  id text PRIMARY KEY,
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  badge text NOT NULL,
  city text NOT NULL,
  address text NOT NULL,
  phone text NOT NULL,
  email text NOT NULL,
  hours text NOT NULL,
  time_zone text NOT NULL DEFAULT 'Asia/Kolkata',
  supports_pickup boolean NOT NULL DEFAULT true,
  supports_delivery boolean NOT NULL DEFAULT true,
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT locations_fulfilment_check CHECK (supports_pickup OR supports_delivery)
);

CREATE UNIQUE INDEX IF NOT EXISTS locations_code_upper_idx
  ON public.locations (upper(code));

CREATE TABLE IF NOT EXISTS public.rental_categories (
  id text PRIMARY KEY,
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  short_desc text NOT NULL DEFAULT '',
  image text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS rental_categories_code_upper_idx
  ON public.rental_categories (upper(code));

CREATE TABLE IF NOT EXISTS public.rental_items (
  id text PRIMARY KEY,
  code text NOT NULL UNIQUE,
  category_id text NOT NULL REFERENCES public.rental_categories(id) ON DELETE RESTRICT,
  name text NOT NULL,
  short_desc text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  image text NOT NULL DEFAULT '',
  unit text NOT NULL CHECK (unit IN ('pcs', 'sets', 'units', 'sqft')),
  daily_rate integer NOT NULL CHECK (daily_rate >= 0),
  hourly_rate integer NOT NULL CHECK (hourly_rate >= 0),
  material text NOT NULL DEFAULT '',
  popular boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS rental_items_code_upper_idx
  ON public.rental_items (upper(code));

CREATE INDEX IF NOT EXISTS rental_items_category_id_idx
  ON public.rental_items (category_id);

-- ---------------------------------------------------------------------------
-- 3. Per-branch inventory & append-only movement ledger
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.location_inventory (
  location_id text NOT NULL REFERENCES public.locations(id) ON DELETE RESTRICT,
  item_id text NOT NULL REFERENCES public.rental_items(id) ON DELETE RESTRICT,
  on_hand_qty integer NOT NULL CHECK (on_hand_qty >= 0),
  maintenance_qty integer NOT NULL DEFAULT 0 CHECK (maintenance_qty >= 0),
  admin_block_qty integer NOT NULL DEFAULT 0 CHECK (admin_block_qty >= 0),
  version integer NOT NULL DEFAULT 0 CHECK (version >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (location_id, item_id),
  CONSTRAINT location_inventory_alloc_check CHECK (maintenance_qty + admin_block_qty <= on_hand_qty)
);

CREATE INDEX IF NOT EXISTS location_inventory_item_id_idx
  ON public.location_inventory (item_id);

CREATE TABLE IF NOT EXISTS public.inventory_movements (
  id text PRIMARY KEY,
  location_id text NOT NULL REFERENCES public.locations(id) ON DELETE RESTRICT,
  item_id text NOT NULL REFERENCES public.rental_items(id) ON DELETE RESTRICT,
  movement_type text NOT NULL,
  qty_delta integer NOT NULL CHECK (qty_delta <> 0),
  reason text NOT NULL,
  reference_type text,
  reference_id text,
  actor text NOT NULL DEFAULT 'System',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS inventory_movements_loc_item_created_idx
  ON public.inventory_movements (location_id, item_id, created_at DESC);

CREATE INDEX IF NOT EXISTS inventory_movements_item_id_idx
  ON public.inventory_movements (item_id);

-- ---------------------------------------------------------------------------
-- 4. Bookings, line items & append-only status history
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.bookings (
  id text PRIMARY KEY,
  booking_number text NOT NULL UNIQUE,
  location_id text NOT NULL REFERENCES public.locations(id) ON DELETE RESTRICT,
  customer_name text NOT NULL,
  customer_email text NOT NULL DEFAULT '',
  customer_phone text NOT NULL,
  rental_mode text NOT NULL CHECK (rental_mode IN ('FULL_DAY', 'TIMED')),
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  display_from text NOT NULL,
  display_to text NOT NULL,
  status text NOT NULL CHECK (status IN (
    'PENDING_APPROVAL',
    'AWAITING_CUSTOMER_ACCEPTANCE',
    'APPROVED',
    'CONFIRMED',
    'IN_PROGRESS',
    'RETURN_PENDING',
    'COMPLETED',
    'REJECTED',
    'CANCELLED',
    'EXPIRED'
  )),
  payment_status text NOT NULL CHECK (payment_status IN (
    'NOT_DUE',
    'PENDING',
    'PARTIALLY_PAID',
    'PAID',
    'FAILED',
    'REFUND_PENDING',
    'PARTIALLY_REFUNDED',
    'REFUNDED'
  )),
  fulfilment_status text NOT NULL CHECK (fulfilment_status IN (
    'NOT_READY',
    'PREPARING',
    'READY',
    'DISPATCHED',
    'HANDED_OVER',
    'IN_RENTAL',
    'RETURN_REQUESTED',
    'RETURN_INSPECTED',
    'COMPLETED'
  )),
  outbound_method text NOT NULL CHECK (outbound_method IN ('PICKUP', 'DELIVERY')),
  return_method text NOT NULL CHECK (return_method IN ('CUSTOMER_RETURN', 'SHOP_COLLECTION')),
  delivery_address text,
  subtotal integer NOT NULL CHECK (subtotal >= 0),
  delivery_fee integer NOT NULL DEFAULT 0 CHECK (delivery_fee >= 0),
  estimated_total integer NOT NULL CHECK (estimated_total >= 0),
  approval_due_at text,
  customer_note text,
  admin_note text,
  revised_reason text,
  reject_reason text,
  idempotency_key text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bookings_window_check CHECK (end_at > start_at),
  CONSTRAINT bookings_delivery_address_check CHECK (
    outbound_method <> 'DELIVERY' OR (delivery_address IS NOT NULL AND btrim(delivery_address) <> '')
  ),
  CONSTRAINT bookings_total_check CHECK (estimated_total = subtotal + delivery_fee)
);

CREATE INDEX IF NOT EXISTS bookings_loc_status_created_idx
  ON public.bookings (location_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS bookings_start_end_idx
  ON public.bookings (start_at, end_at);

CREATE INDEX IF NOT EXISTS bookings_active_window_idx
  ON public.bookings (location_id, start_at, end_at)
  WHERE status IN (
    'PENDING_APPROVAL',
    'AWAITING_CUSTOMER_ACCEPTANCE',
    'APPROVED',
    'CONFIRMED',
    'IN_PROGRESS',
    'RETURN_PENDING'
  );

CREATE TABLE IF NOT EXISTS public.booking_items (
  id text PRIMARY KEY,
  booking_id text NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  item_id text NOT NULL REFERENCES public.rental_items(id) ON DELETE RESTRICT,
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_rate_snapshot integer NOT NULL CHECK (unit_rate_snapshot >= 0),
  line_total_snapshot integer NOT NULL CHECK (line_total_snapshot >= 0),
  UNIQUE (booking_id, item_id)
);

CREATE INDEX IF NOT EXISTS booking_items_item_id_idx
  ON public.booking_items (item_id);

CREATE TABLE IF NOT EXISTS public.booking_status_history (
  id text PRIMARY KEY,
  booking_id text NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  from_status text,
  to_status text NOT NULL,
  actor text NOT NULL,
  label text NOT NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS booking_status_history_booking_created_idx
  ON public.booking_status_history (booking_id, created_at ASC);

-- ---------------------------------------------------------------------------
-- 5. Maintenance tasks & append-only audit logs
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.maintenance_tasks (
  id text PRIMARY KEY,
  location_id text NOT NULL REFERENCES public.locations(id) ON DELETE RESTRICT,
  item_id text NOT NULL REFERENCES public.rental_items(id) ON DELETE RESTRICT,
  quantity integer NOT NULL CHECK (quantity > 0),
  issue_type text NOT NULL CHECK (issue_type IN ('FRAME_DAMAGE', 'FABRIC_STAIN', 'CLEANING', 'MISSING_PART')),
  description text NOT NULL DEFAULT '',
  status text NOT NULL CHECK (status IN ('OPEN', 'IN_REPAIR', 'COMPLETED')),
  reported_by text NOT NULL,
  expected_completion text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS maintenance_tasks_loc_status_idx
  ON public.maintenance_tasks (location_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS maintenance_tasks_item_id_idx
  ON public.maintenance_tasks (item_id);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id text PRIMARY KEY,
  timestamp text NOT NULL,
  actor text NOT NULL,
  role text NOT NULL,
  location_id text NOT NULL,
  action text NOT NULL,
  entity text NOT NULL,
  details text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS audit_logs_created_at_idx
  ON public.audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS audit_logs_location_id_idx
  ON public.audit_logs (location_id);

-- ---------------------------------------------------------------------------
-- 6. Row Level Security & explicit privilege revocation (Supabase hardening)
-- ---------------------------------------------------------------------------

ALTER TABLE public.app_meta ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_profile ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rental_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rental_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.location_inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.maintenance_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.app_meta FROM %I', r);
      EXECUTE format('REVOKE ALL ON TABLE public.site_profile FROM %I', r);
      EXECUTE format('REVOKE ALL ON TABLE public.locations FROM %I', r);
      EXECUTE format('REVOKE ALL ON TABLE public.rental_categories FROM %I', r);
      EXECUTE format('REVOKE ALL ON TABLE public.rental_items FROM %I', r);
      EXECUTE format('REVOKE ALL ON TABLE public.location_inventory FROM %I', r);
      EXECUTE format('REVOKE ALL ON TABLE public.inventory_movements FROM %I', r);
      EXECUTE format('REVOKE ALL ON TABLE public.bookings FROM %I', r);
      EXECUTE format('REVOKE ALL ON TABLE public.booking_items FROM %I', r);
      EXECUTE format('REVOKE ALL ON TABLE public.booking_status_history FROM %I', r);
      EXECUTE format('REVOKE ALL ON TABLE public.maintenance_tasks FROM %I', r);
      EXECUTE format('REVOKE ALL ON TABLE public.audit_logs FROM %I', r);
    END IF;
  END LOOP;
END $$;
