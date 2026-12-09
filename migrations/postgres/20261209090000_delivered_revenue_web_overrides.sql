-- Doanh số theo ngày giao, bản 2 (docs/policies/delivered-revenue.md). Chỉ thêm cột, trigger và bảng mới; không sửa tiền, tồn kho hay trạng thái đơn.
-- 1) web_store_orders.delivered_at: lần đầu đơn web chuyển sang "completed" (GHN đã giao hoặc cửa hàng hoàn tất), do trigger ghi cho mọi đường cập nhật.
--    Đơn đã hoàn tất trước migration lấy updated_at làm ngày ước tính (delivered_at_source = 'backfill') để báo cáo đánh dấu cần đối chiếu.
-- 2) delivered_revenue_overrides: Manager chuyển một lần ghi nhận sang tháng khác, bắt buộc lý do, huỷ được và giữ lịch sử.
-- Chạy tay trước khi triển khai API. Chạy lại không đổi gì.
ALTER TABLE public.web_store_orders ADD COLUMN IF NOT EXISTS delivered_at text;
--> statement-breakpoint
ALTER TABLE public.web_store_orders ADD COLUMN IF NOT EXISTS delivered_at_source text NOT NULL DEFAULT '';
--> statement-breakpoint
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conname='chk_web_store_orders_delivered_at_source' AND conrelid='public.web_store_orders'::regclass) THEN
  ALTER TABLE public.web_store_orders ADD CONSTRAINT chk_web_store_orders_delivered_at_source CHECK (delivered_at_source IN ('','status','backfill'));
 END IF;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.stamp_web_order_delivered_at() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
 IF NEW.status = 'completed' AND NEW.delivered_at IS NULL AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'completed') THEN
  NEW.delivered_at := to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  NEW.delivered_at_source := 'status';
 END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS web_order_delivered_at ON public.web_store_orders;
--> statement-breakpoint
CREATE TRIGGER web_order_delivered_at BEFORE INSERT OR UPDATE OF status ON public.web_store_orders FOR EACH ROW EXECUTE FUNCTION public.stamp_web_order_delivered_at();
--> statement-breakpoint
UPDATE public.web_store_orders SET delivered_at = updated_at, delivered_at_source = 'backfill' WHERE status = 'completed' AND delivered_at IS NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS public.delivered_revenue_overrides (
 id text PRIMARY KEY,
 kind text NOT NULL CONSTRAINT chk_delivered_revenue_overrides_kind CHECK (kind IN ('delivery','counter','return','web')),
 ref_id text NOT NULL,
 order_id text NOT NULL,
 order_no text NOT NULL DEFAULT '',
 original_date text NOT NULL,
 target_month text NOT NULL CONSTRAINT chk_delivered_revenue_overrides_month CHECK (target_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
 reason text NOT NULL CONSTRAINT chk_delivered_revenue_overrides_reason CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
 created_by text NOT NULL REFERENCES public.staff_members(id),
 created_at text NOT NULL,
 voided_at text,
 voided_by text REFERENCES public.staff_members(id),
 void_reason text NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS uq_delivered_revenue_overrides_active ON public.delivered_revenue_overrides(kind, ref_id) WHERE voided_at IS NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_delivered_revenue_overrides_order ON public.delivered_revenue_overrides(order_id);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE public.delivered_revenue_overrides ENABLE ROW LEVEL SECURITY;
 REVOKE ALL ON public.delivered_revenue_overrides FROM PUBLIC;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN REVOKE ALL ON public.delivered_revenue_overrides FROM anon; END IF;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN REVOKE ALL ON public.delivered_revenue_overrides FROM authenticated; END IF;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT SELECT,INSERT,UPDATE ON public.delivered_revenue_overrides TO service_role; END IF;
 REVOKE EXECUTE ON FUNCTION public.stamp_web_order_delivered_at() FROM PUBLIC;
END $$;
