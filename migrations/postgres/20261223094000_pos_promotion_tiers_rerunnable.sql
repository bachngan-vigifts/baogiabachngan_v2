-- Bản chạy lại an toàn của 20261223072000_pos_promotion_tiers.sql: bước "Migration trước khi triển khai API" chạy lại file
-- ở mọi lần deploy, nên ràng buộc phải được kiểm trước khi thêm. Không đổi dữ liệu đã chuyển (chỉ điền dòng còn trống).
ALTER TABLE public.pos_promotion_programs ADD COLUMN IF NOT EXISTS programs jsonb;

UPDATE public.pos_promotion_programs
SET programs=jsonb_build_array(jsonb_build_object(
  'id','legacy-' || register_id,
  'title',title,
  'enabled',enabled,
  'threshold',threshold,
  'gifts',jsonb_build_array(jsonb_build_object('sku',gift_sku,'qty',gift_qty))
))
WHERE programs IS NULL;

DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_pos_promotion_programs_json') THEN
  ALTER TABLE public.pos_promotion_programs
    ADD CONSTRAINT chk_pos_promotion_programs_json
    CHECK (programs IS NULL OR jsonb_typeof(programs)='array');
 END IF;
END $$;
