-- Read-only gate: run 20261209090000_delivered_revenue_web_overrides.sql manually before deploying the API (delivered revenue reads web delivered dates and Manager overrides).
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='web_store_orders' AND column_name='delivered_at') THEN RAISE EXCEPTION 'Run 20261209090000_delivered_revenue_web_overrides.sql manually before deploying this API (missing web_store_orders.delivered_at)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='web_store_orders' AND column_name='delivered_at_source') THEN RAISE EXCEPTION 'web_store_orders is missing delivered_at_source'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='web_order_delivered_at' AND tgrelid='public.web_store_orders'::regclass AND NOT tgisinternal) THEN RAISE EXCEPTION 'web_store_orders is missing trigger web_order_delivered_at'; END IF;
 IF to_regclass('public.delivered_revenue_overrides') IS NULL THEN RAISE EXCEPTION 'Run 20261209090000_delivered_revenue_web_overrides.sql manually before deploying this API (missing delivered_revenue_overrides)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('public.delivered_revenue_overrides') AND relrowsecurity) THEN RAISE EXCEPTION 'delivered_revenue_overrides requires RLS'; END IF;
 IF to_regclass('public.uq_delivered_revenue_overrides_active') IS NULL THEN RAISE EXCEPTION 'delivered_revenue_overrides is missing uq_delivered_revenue_overrides_active'; END IF;
END $$;
