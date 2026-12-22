-- Đơn / HĐKT sinh từ báo giá Sale không quản lý tồn kho (docs/SALE-KHONG-QUAN-LY-TON.md):
-- không rà nguồn, không giữ hàng, xác nhận xuất không ghi sổ kho, trả hàng không nhập lại kho.
-- Thêm cột stock_mode (mặc định managed = như cũ) rồi chuyển các đơn Sale chưa có bút toán kho sang untracked.
-- Đơn Sale đã có bút toán kho thật giữ managed để sổ kho không lệch. Chạy lại an toàn (idempotent).
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';
ALTER TABLE public.sales_orders ADD COLUMN IF NOT EXISTS stock_mode text NOT NULL DEFAULT 'managed';
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_sales_orders_stock_mode') THEN
  ALTER TABLE public.sales_orders ADD CONSTRAINT chk_sales_orders_stock_mode CHECK (stock_mode IN ('managed','untracked'));
 END IF;
END $$;

CREATE TEMP TABLE sale_untracked_candidates ON COMMIT DROP AS
SELECT o.id, o.order_no, o.status
FROM public.sales_orders o
JOIN public.staff_quotations q ON q.id = o.quote_id
WHERE o.channel = 'crm' AND o.stock_mode = 'managed' AND o.status <> 'cancelled'
  AND coalesce(q.data::jsonb->>'template', '') = 'sale'
  AND NOT EXISTS (SELECT 1 FROM public.stock_moves m JOIN public.packing_slips s ON s.id = split_part(m.ref_id, '#', 1)
                  WHERE m.ref_type = 'packing_slip' AND s.order_id = o.id)
  AND NOT EXISTS (SELECT 1 FROM public.stock_moves m
                  WHERE m.ref_type = 'sales_order' AND (m.ref_id = o.id OR m.ref_id LIKE o.id || '#%'))
  AND NOT EXISTS (SELECT 1 FROM public.stock_moves m JOIN public.pos_returns r ON r.id = m.ref_id
                  WHERE m.ref_type = 'pos_return' AND r.order_id = o.id);

UPDATE public.order_stock_holds h SET status = 'released', closed_at = to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
WHERE h.status = 'active' AND h.order_id IN (SELECT id FROM sale_untracked_candidates);

UPDATE public.stock_holds h SET status = 'released', closed_at = to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
WHERE h.status = 'active' AND h.quote_id IN (SELECT q.id FROM public.staff_quotations q WHERE coalesce(q.data::jsonb->>'template', '') = 'sale');

UPDATE public.sales_orders o SET stock_mode = 'untracked', holds_stock = false
WHERE o.id IN (SELECT id FROM sale_untracked_candidates);

INSERT INTO public.audit_logs (id, actor_id, module, action, entity_type, entity_id, data, created_at)
SELECT gen_random_uuid()::text, NULL, 'sales', 'stock-mode-untracked', 'sales_orders', c.id,
  json_build_object('from', 'managed', 'to', 'untracked', 'reason', 'Migration 20261222090000: đơn Sale không quản lý tồn', 'status', c.status)::text,
  to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM sale_untracked_candidates c;
COMMIT;
