-- Chuẩn hoá địa chỉ giao hàng (kế hoạch giao hàng): phường / xã hiện hành do nhân viên xác nhận cho một địa chỉ. Chỉ thêm bảng mới.
-- Địa chỉ CRM tự đọc được không lưu ở đây (tính lại từ danh mục GSO trong code); bảng chỉ giữ lần người dùng chọn tay khi đọc sai / không đọc được.
-- address_key = địa chỉ đã bỏ dấu, chữ thường, gộp khoảng trắng (cùng địa chỉ ở đơn khác dùng lại). Chạy tay trước khi triển khai API. Chạy lại không đổi gì.
CREATE TABLE IF NOT EXISTS public.address_areas (
 address_key text PRIMARY KEY CONSTRAINT chk_address_areas_key CHECK (length(address_key) BETWEEN 1 AND 2000),
 address text NOT NULL,
 province_code text NOT NULL CONSTRAINT chk_address_areas_province CHECK (province_code ~ '^[0-9]{2}$'),
 ward_code text NOT NULL CONSTRAINT chk_address_areas_ward CHECK (ward_code ~ '^[0-9]{5}$'),
 updated_by text NOT NULL REFERENCES public.staff_members(id),
 updated_at text NOT NULL,
 revision integer NOT NULL DEFAULT 1
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE public.address_areas ENABLE ROW LEVEL SECURITY;
 REVOKE ALL ON public.address_areas FROM PUBLIC;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN REVOKE ALL ON public.address_areas FROM anon; END IF;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN REVOKE ALL ON public.address_areas FROM authenticated; END IF;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT SELECT,INSERT,UPDATE ON public.address_areas TO service_role; END IF;
END $$;
