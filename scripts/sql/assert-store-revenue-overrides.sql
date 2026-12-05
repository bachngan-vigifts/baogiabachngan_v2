-- Read-only deployment gate. Apply the reviewed migration separately.
DO $$ BEGIN
 IF to_regclass('public.sales_store_revenue_overrides') IS NULL
  OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='sales_store_revenue_overrides' AND column_name='auto_amount')
 THEN RAISE EXCEPTION 'Apply reviewed 20261205150000_store_revenue_overrides.sql before API deployment'; END IF;
END $$;
