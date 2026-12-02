-- Ngày duyệt đơn hàng / HĐKT: thời điểm đơn chuyển sang "đã duyệt" (draft → confirmed, hoặc tạo thẳng ở trạng thái đã duyệt).
-- Chỉ thêm cột, không ghi dữ liệu: đơn duyệt trước khi có cột giữ NULL (chưa biết ngày duyệt), không suy đoán từ dữ liệu khác.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
ALTER TABLE public.sales_orders ADD COLUMN IF NOT EXISTS approved_at text;
COMMENT ON COLUMN public.sales_orders.approved_at IS 'Thời điểm đơn / HĐKT được duyệt (ISO, UTC). NULL = duyệt trước 12/2026, chưa ghi nhận.';
COMMIT;
