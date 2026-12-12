-- Read-only release gate: cancel-request table, its unique indexes, checks and RLS must exist.
DO $$ BEGIN
 IF to_regclass('public.order_cancel_requests') IS NULL
  OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.order_cancel_requests'::regclass)
  OR (SELECT count(*) FROM pg_indexes WHERE schemaname='public' AND tablename='order_cancel_requests' AND indexname IN ('uq_cancel_request_key','uq_cancel_request_open'))<>2
  OR (SELECT count(*) FROM pg_constraint WHERE conrelid='public.order_cancel_requests'::regclass AND contype='c' AND convalidated)<6 THEN
  RAISE EXCEPTION 'Run 20261211090000_order_cancel_requests.sql before releasing manager-approved cancellations';
 END IF;
END $$;
