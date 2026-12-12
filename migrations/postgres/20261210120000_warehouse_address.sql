-- Địa chỉ kho cho trang Xếp xe: chọn nhanh điểm xuất phát / điểm về, hiện "Chở về: <kho> – <địa chỉ>", báo giá Lalamove.
-- Chỉ thêm cột, không đổi dữ liệu. Rỗng = chưa nhập.
ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS address text NOT NULL DEFAULT '';
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_warehouses_address_len') THEN
  ALTER TABLE warehouses ADD CONSTRAINT chk_warehouses_address_len CHECK (char_length(address) <= 300);
 END IF;
END $$;
