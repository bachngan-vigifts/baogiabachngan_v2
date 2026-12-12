-- Read-only gate: run 20261210130000_delivery_trip_bookings.sql manually before deploying the API (Lalamove booking).
DO $$ BEGIN
 IF to_regclass('public.delivery_trip_bookings') IS NULL THEN RAISE EXCEPTION 'Run 20261210130000_delivery_trip_bookings.sql manually before deploying this API (missing delivery_trip_bookings)'; END IF;
 IF EXISTS(SELECT 1 FROM pg_class WHERE oid = to_regclass('public.delivery_trip_bookings') AND NOT relrowsecurity) THEN RAISE EXCEPTION 'delivery_trip_bookings requires RLS'; END IF;
 IF to_regclass('public.uq_trip_bookings_active') IS NULL OR to_regclass('public.uq_trip_bookings_order') IS NULL THEN RAISE EXCEPTION 'delivery_trip_bookings is missing its unique indexes'; END IF;
END $$;
