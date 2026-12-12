-- Isolate sandbox and unconfirmed requests from operational trips. No data rewrite.
CREATE TABLE IF NOT EXISTS public.delivery_trip_booking_intents (
 id text PRIMARY KEY,
 env text NOT NULL CHECK (env IN ('sandbox','production')),
 state text NOT NULL DEFAULT 'prepared' CHECK (state IN ('prepared','pending','unknown','rejected','confirmed','applied')),
 plan text NOT NULL,
 snapshot text NOT NULL,
 result text NOT NULL DEFAULT '{}',
 trip_id text REFERENCES public.delivery_trips(id),
 created_by text NOT NULL REFERENCES public.staff_members(id),
 created_at text NOT NULL,
 updated_at text NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_trip_booking_intents_state ON public.delivery_trip_booking_intents(env,state);
--> statement-breakpoint
ALTER TABLE public.delivery_trip_booking_intents ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN REVOKE ALL ON public.delivery_trip_booking_intents FROM anon; END IF;
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN REVOKE ALL ON public.delivery_trip_booking_intents FROM authenticated; END IF;
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT ALL ON public.delivery_trip_booking_intents TO service_role; END IF;
END $$;

--> statement-breakpoint
-- Existing sandbox records must not reserve the production booking slot.
BEGIN;
DROP INDEX IF EXISTS public.uq_trip_bookings_active;
CREATE UNIQUE INDEX uq_trip_bookings_active ON public.delivery_trip_bookings(trip_id,env) WHERE active;
COMMIT;
