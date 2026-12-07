-- MANUAL MAINTENANCE ONLY. Do not add to migrations/ or deployment workflows.
-- Sửa giá nhập đã lưu từ chứng từ Sapo theo cách đọc mới (src/modules/integrations/domain/sapo-docs.ts › netUnitPrice):
--   đơn giá CHƯA VAT, đã trừ chiết khấu dòng (applied_discount.amount) và chiết khấu đơn phân bổ (excluded_discount_allocation).
-- Trước đây product_movements.unit_price lấy `price` niêm yết (bỏ chiết khấu; dòng "giá gồm thuế" còn gồm VAT).
--
-- Phạm vi:
--   1. product_movements có ref_key 'sapo:<kind>:<sapoId>:<lineNo>' khớp dòng trong sapo_inventory_docs.data (doc bị cắt bớt dòng thì bỏ qua).
--   2. sales_line_costs (giá vốn dòng đơn) nguồn 'purchase' / 'purchase_later', CHƯA xác nhận (confidence <> 'confirmed'),
--      khớp đúng một lần nhập (cùng mã, cùng thời điểm cost_at, cùng giá cũ) → đổi sang giá mới, tăng revision, ghi lịch sử (reason 'recover').
--      Bản Manager đã xác nhận / nhập tay KHÔNG đổi.
-- Chạy lại an toàn: dòng đã đúng giá thì không đổi.
-- Chạy trong SQL Editor sau khi xem phần XEM TRƯỚC; đổi ROLLBACK cuối file thành COMMIT khi số liệu đúng.
BEGIN;

CREATE TEMP TABLE sapo_net_price ON COMMIT DROP AS
WITH li AS (
  SELECT d.id AS doc_id, e.ord AS line_no, e.it,
    nullif(e.it->>'quantity','')::numeric AS qty,
    coalesce(nullif(e.it->>'price','')::numeric, nullif(e.it->>'cost_price','')::numeric, nullif(e.it->>'unit_price','')::numeric) AS listed,
    nullif(e.it->>'excluded_tax_price','')::numeric AS ex_tax,
    coalesce(e.it->>'tax_included','') = 'true' AS ti
  FROM sapo_inventory_docs d
  CROSS JOIN LATERAL jsonb_array_elements(coalesce(d.data::jsonb->'line_items', d.data::jsonb->'items', '[]'::jsonb)) WITH ORDINALITY e(it, ord)
  WHERE jsonb_typeof(coalesce(d.data::jsonb->'line_items', d.data::jsonb->'items')) = 'array'
), r AS (
  SELECT li.*, CASE WHEN ti AND ex_tax IS NOT NULL AND listed > 0 THEN ex_tax / listed ELSE 1 END AS ratio FROM li
), parts AS (
  SELECT r.*,
    CASE WHEN jsonb_typeof(it->'applied_discount') = 'object' THEN coalesce(nullif(it->'applied_discount'->>'amount','')::numeric, 0) * ratio ELSE 0 END AS dsc,
    coalesce(nullif(it->>'excluded_discount_allocation','')::numeric, coalesce(nullif(it->>'discount_allocation','')::numeric, 0) * ratio) AS alc
  FROM r
)
SELECT 'sapo:' || doc_id || ':' || line_no AS ref_key,
  CASE WHEN listed IS NULL THEN NULL
       WHEN NOT (qty > 0) THEN listed
       WHEN dsc = 0 AND alc = 0 AND ex_tax IS NULL THEN listed
       ELSE round(greatest(0, coalesce(ex_tax, listed) * qty - dsc - alc) / qty, 2) END AS new_price
FROM parts;
CREATE UNIQUE INDEX ON sapo_net_price(ref_key);

CREATE TEMP TABLE sapo_moves_fix ON COMMIT DROP AS
SELECT m.id, m.sku, m.kind, m.qty, m.occurred_at, m.unit_price AS old_price, n.new_price::double precision AS new_price
FROM product_movements m JOIN sapo_net_price n ON n.ref_key = m.ref_key
WHERE n.new_price IS NOT NULL AND m.unit_price IS DISTINCT FROM n.new_price::double precision;

-- Giá vốn dòng đơn: chỉ khi cùng (mã, thời điểm, giá cũ) cho ra đúng MỘT giá mới.
CREATE TEMP TABLE sapo_snap_fix ON COMMIT DROP AS
WITH candidates AS (
  SELECT sku, occurred_at, old_price, min(new_price) AS new_price, count(DISTINCT new_price) AS variants
  FROM sapo_moves_fix WHERE kind = 'purchase' GROUP BY 1, 2, 3
)
SELECT s.order_line_id, s.order_id, s.sku, s.unit_cost AS old_cost, c.new_price AS new_cost, s.source, s.confidence
FROM sales_line_costs s JOIN candidates c ON c.sku = s.sku AND c.occurred_at = s.cost_at AND c.old_price = s.unit_cost
WHERE c.variants = 1 AND s.source IN ('purchase', 'purchase_later') AND s.confidence <> 'confirmed';

-- XEM TRƯỚC
SELECT 'movements' AS part, count(*) AS rows, round(sum(old_price * qty)::numeric) AS value_old, round(sum(new_price * qty)::numeric) AS value_new FROM sapo_moves_fix
UNION ALL
SELECT 'line_costs', count(*), round(sum(f.old_cost * l.qty)::numeric), round(sum(f.new_cost * l.qty)::numeric)
FROM sapo_snap_fix f JOIN sales_order_lines l ON l.id = f.order_line_id;

UPDATE product_movements m SET unit_price = f.new_price FROM sapo_moves_fix f WHERE m.id = f.id;

INSERT INTO sales_line_cost_history (id, order_line_id, order_id, sku, unit_cost, previous_unit_cost, source, confidence, reason, note, actor_id, at)
SELECT gen_random_uuid()::text, f.order_line_id, f.order_id, f.sku, f.new_cost, f.old_cost, f.source, f.confidence, 'recover',
  'Sửa giá nhập Sapo: trừ chiết khấu, giá chưa VAT', NULL, to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM sapo_snap_fix f;

UPDATE sales_line_costs s SET unit_cost = f.new_cost, revision = s.revision + 1,
  note = trim(both ' ' FROM s.note || ' Sửa giá nhập Sapo (chiết khấu).')
FROM sapo_snap_fix f WHERE s.order_line_id = f.order_line_id AND s.unit_cost = f.old_cost;

-- Kiểm tra sau khi sửa: phải còn 0 dòng lệch.
SELECT count(*) AS still_wrong FROM product_movements m JOIN sapo_net_price n ON n.ref_key = m.ref_key
WHERE n.new_price IS NOT NULL AND m.unit_price IS DISTINCT FROM n.new_price::double precision;

ROLLBACK; -- đổi thành COMMIT sau khi xem phần XEM TRƯỚC
