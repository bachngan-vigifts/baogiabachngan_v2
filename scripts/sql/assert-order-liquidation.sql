-- Read-only release gate. Run the migration only through DUYỆT MIGRATION.
DO $$ BEGIN
 IF to_regclass('public.order_liquidation_requests') IS NULL THEN
  RAISE EXCEPTION 'Apply 20261201090000_order_liquidation_review.sql before deploying order liquidation';
 END IF;
 IF (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='order_liquidation_requests' AND column_name IN ('id','order_id','client_key','payload_hash','status','originals_received','services_completed','photo_file_key','snapshot_hash','snapshot','requested_by','requested_at','reviewed_by','reviewed_at','review_note','revision'))<>16 THEN RAISE EXCEPTION 'Incomplete order liquidation columns'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='public.order_liquidation_requests'::regclass AND relrowsecurity) THEN RAISE EXCEPTION 'Order liquidation requires RLS'; END IF;
 IF (SELECT count(*) FROM pg_constraint WHERE conrelid='public.order_liquidation_requests'::regclass AND convalidated AND conname IN ('chk_order_liquidation_status','chk_order_liquidation_evidence','chk_order_liquidation_review'))<>3 THEN RAISE EXCEPTION 'Missing order liquidation checks'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_index WHERE indrelid='public.order_liquidation_requests'::regclass AND indexrelid=to_regclass('public.uq_order_liquidation_active') AND indisunique AND indisvalid AND indpred IS NOT NULL) OR NOT EXISTS(SELECT 1 FROM pg_index WHERE indrelid='public.order_liquidation_requests'::regclass AND indexrelid=to_regclass('public.uq_order_liquidation_intent') AND indisunique AND indisvalid) THEN RAISE EXCEPTION 'Missing order liquidation idempotency indexes'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.order_liquidation_requests'::regclass AND confrelid='public.sales_orders'::regclass AND contype='f' AND convalidated AND confdeltype='a') THEN RAISE EXCEPTION 'Order liquidation history must prevent deleting its order'; END IF;
END $$;
