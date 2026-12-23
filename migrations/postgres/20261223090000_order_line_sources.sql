-- Phân bổ nguồn theo dòng đơn bán (docs/PHAN-BO-NGUON-THEO-DONG.md, anh Thái chốt 23/12/2026).
-- Thêm bảng mới; chuyển liên kết cũ supplier_order_sources (loại 'order') chỉ khi rõ ràng: đơn còn hiệu lực, quản lý tồn,
-- có đúng một dòng cùng SKU, đơn mua chưa huỷ, không vượt sức chứa dòng mua và lượng dòng đơn. Trường hợp mơ hồ không đoán.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';
CREATE TABLE IF NOT EXISTS public.order_line_sources (
 id text PRIMARY KEY,
 order_id text NOT NULL REFERENCES public.sales_orders(id),
 order_line_id text NOT NULL REFERENCES public.sales_order_lines(id),
 sku text NOT NULL,
 kind text NOT NULL,
 source_line_id text NOT NULL,
 qty double precision NOT NULL,
 fulfilled_qty double precision NOT NULL DEFAULT 0,
 status text NOT NULL DEFAULT 'active',
 released_reason text NOT NULL DEFAULT '',
 released_by text REFERENCES public.staff_members(id),
 released_at text,
 fulfilled_at text,
 client_key text NOT NULL,
 created_by text NOT NULL REFERENCES public.staff_members(id),
 created_at text NOT NULL,
 CONSTRAINT chk_order_line_sources_kind CHECK (kind IN ('purchase','transfer')),
 CONSTRAINT chk_order_line_sources_status CHECK (status IN ('active','released','fulfilled')),
 CONSTRAINT chk_order_line_sources_qty CHECK (qty > 0 AND fulfilled_qty >= 0 AND fulfilled_qty <= qty),
 CONSTRAINT chk_order_line_sources_released CHECK ((status = 'released') = (released_at IS NOT NULL)),
 CONSTRAINT chk_order_line_sources_key CHECK (length(client_key) BETWEEN 8 AND 200)
);
CREATE INDEX IF NOT EXISTS idx_order_line_sources_order ON public.order_line_sources(order_id, status);
CREATE INDEX IF NOT EXISTS idx_order_line_sources_line ON public.order_line_sources(order_line_id, status);
CREATE INDEX IF NOT EXISTS idx_order_line_sources_source ON public.order_line_sources(kind, source_line_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS uq_order_line_sources_key ON public.order_line_sources(created_by, client_key);
ALTER TABLE public.order_line_sources ENABLE ROW LEVEL SECURITY;

WITH links AS (
  SELECT s.id AS source_id, s.line_id, s.sku, s.quantity - s.cancelled_quantity AS qty, o.id AS order_id, sh.created_by, s.created_at
  FROM public.supplier_order_sources s
  JOIN public.incoming_shipments sh ON sh.id = s.shipment_id AND sh.cancelled_at IS NULL
  JOIN public.staff_members st ON st.id = sh.created_by
  JOIN public.sales_orders o ON o.id = s.source_id AND o.status NOT IN ('cancelled','delivered') AND o.channel = 'crm' AND o.stock_mode = 'managed'
  WHERE s.source_type = 'order' AND s.quantity - s.cancelled_quantity > 0
), single_line AS (
  SELECT l.*, (SELECT ol.id FROM public.sales_order_lines ol WHERE ol.order_id = l.order_id AND ol.sku = l.sku) AS order_line_id
  FROM links l
  WHERE (SELECT count(*) FROM public.sales_order_lines ol WHERE ol.order_id = l.order_id AND ol.sku = l.sku) = 1
), fits AS (
  SELECT s.* FROM single_line s
  JOIN public.incoming_shipment_lines il ON il.id = s.line_id
  JOIN public.sales_order_lines ol ON ol.id = s.order_line_id
  WHERE (SELECT sum(x.qty) FROM single_line x WHERE x.line_id = s.line_id) <= il.quantity - il.credited_qty
    AND (SELECT sum(x.qty) FROM single_line x WHERE x.order_line_id = s.order_line_id) <= ol.qty - ol.delivered_qty
)
INSERT INTO public.order_line_sources (id, order_id, order_line_id, sku, kind, source_line_id, qty, client_key, created_by, created_at)
SELECT 'migr-' || f.source_id, f.order_id, f.order_line_id, f.sku, 'purchase', f.line_id, f.qty, 'migration:' || f.source_id, f.created_by, f.created_at
FROM fits f
ON CONFLICT (id) DO NOTHING;
COMMIT;
