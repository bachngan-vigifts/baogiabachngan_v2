-- Read-only release gate: bảng phân bổ nguồn theo dòng đơn, index và RLS phải có trước khi chạy API giai đoạn 1.
DO $$ BEGIN
 IF to_regclass('public.order_line_sources') IS NULL
  OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.order_line_sources'::regclass)
  OR (SELECT count(*) FROM pg_indexes WHERE schemaname='public' AND tablename='order_line_sources' AND indexname IN ('uq_order_line_sources_key','idx_order_line_sources_source','idx_order_line_sources_line','idx_order_line_sources_order'))<>4
  OR (SELECT count(*) FROM pg_constraint WHERE conrelid='public.order_line_sources'::regclass AND contype='c')<5 THEN
  RAISE EXCEPTION 'Run 20261223090000_order_line_sources.sql before releasing per-line source allocation';
 END IF;
END $$;
