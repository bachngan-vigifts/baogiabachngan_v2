-- Read-only gate: run 20261208090000_pos_service_fee_costs.sql manually before deploying the API (profit page reads Manager-approved POS service fee costs).
DO $$ BEGIN
 IF to_regclass('public.pos_service_fee_costs') IS NULL THEN RAISE EXCEPTION 'Run 20261208090000_pos_service_fee_costs.sql manually before deploying this API (missing pos_service_fee_costs)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('public.pos_service_fee_costs') AND relrowsecurity) THEN RAISE EXCEPTION 'pos_service_fee_costs requires RLS'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conname='chk_pos_service_fee_costs_cost' AND conrelid=to_regclass('public.pos_service_fee_costs')) THEN RAISE EXCEPTION 'pos_service_fee_costs is missing chk_pos_service_fee_costs_cost'; END IF;
END $$;
