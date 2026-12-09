-- Read-only gate: run 20261210090000_delivery_trips.sql manually before deploying the API (trip planning page).
DO $$ BEGIN
 IF to_regclass('public.delivery_trips') IS NULL OR to_regclass('public.delivery_trip_stops') IS NULL THEN RAISE EXCEPTION 'Run 20261210090000_delivery_trips.sql manually before deploying this API (missing delivery_trips / delivery_trip_stops)'; END IF;
 IF EXISTS(SELECT 1 FROM pg_class WHERE oid IN (to_regclass('public.delivery_trips'),to_regclass('public.delivery_trip_stops')) AND NOT relrowsecurity) THEN RAISE EXCEPTION 'delivery trip tables require RLS'; END IF;
 IF to_regclass('public.uq_delivery_trip_stops_ref') IS NULL THEN RAISE EXCEPTION 'delivery_trip_stops is missing uq_delivery_trip_stops_ref'; END IF;
END $$;
