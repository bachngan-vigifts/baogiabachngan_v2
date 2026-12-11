-- Read-only gate: run 20261209100000_address_areas.sql manually before deploying the API (delivery address standardisation).
DO $$ BEGIN
 IF to_regclass('public.address_areas') IS NULL THEN RAISE EXCEPTION 'Run 20261209100000_address_areas.sql manually before deploying this API (missing address_areas)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('public.address_areas') AND relrowsecurity) THEN RAISE EXCEPTION 'address_areas requires RLS'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conname='chk_address_areas_ward' AND conrelid=to_regclass('public.address_areas')) THEN RAISE EXCEPTION 'address_areas is missing chk_address_areas_ward'; END IF;
END $$;
