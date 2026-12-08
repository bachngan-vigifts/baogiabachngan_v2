-- Giá vốn phí dịch vụ đơn POS / web (in, khắc, gói quà…) do Manager duyệt (Phân tích lợi nhuận). Chỉ thêm bảng mới.
-- Không có dòng → phí dịch vụ của đơn chưa tính vào lợi nhuận ("chờ Manager duyệt"). Chạy tay trước khi triển khai API. Chạy lại không đổi gì.
CREATE TABLE IF NOT EXISTS public.pos_service_fee_costs (
 order_id text PRIMARY KEY REFERENCES public.sales_orders(id) ON DELETE CASCADE,
 cost double precision NOT NULL CONSTRAINT chk_pos_service_fee_costs_cost CHECK (cost >= 0 AND cost <= 1000000000000 AND cost = trunc(cost)),
 note text NOT NULL DEFAULT '',
 approved_by text NOT NULL REFERENCES public.staff_members(id),
 approved_at text NOT NULL,
 revision integer NOT NULL DEFAULT 1
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE public.pos_service_fee_costs ENABLE ROW LEVEL SECURITY;
 REVOKE ALL ON public.pos_service_fee_costs FROM PUBLIC;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN REVOKE ALL ON public.pos_service_fee_costs FROM anon; END IF;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN REVOKE ALL ON public.pos_service_fee_costs FROM authenticated; END IF;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT SELECT,INSERT,UPDATE,DELETE ON public.pos_service_fee_costs TO service_role; END IF;
END $$;
