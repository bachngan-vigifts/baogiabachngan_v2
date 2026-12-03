-- Read-only deploy gate: the application must never silently omit CHT approvals.
DO $gate$
BEGIN
 IF to_regclass('public.hr_store_manager_months') IS NULL THEN
  RAISE EXCEPTION 'Cần DUYỆT MIGRATION 20261203090000_store_manager_payroll.sql trước khi triển khai API.';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='public.hr_store_manager_months'::regclass AND relrowsecurity) THEN
  RAISE EXCEPTION 'hr_store_manager_months phải bật RLS.';
 END IF;
 IF (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='hr_store_manager_months' AND column_name IN ('member_id','month','register_id','assessment','approved_by','approved_at') AND data_type='text' AND is_nullable='NO')<>6 OR NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='hr_store_manager_months' AND column_name='revision' AND data_type='integer' AND is_nullable='NO') THEN
  RAISE EXCEPTION 'Schema hr_store_manager_months chưa đầy đủ.';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.hr_store_manager_months'::regclass AND contype='p' AND pg_get_constraintdef(oid)='PRIMARY KEY (member_id, month)') THEN
  RAISE EXCEPTION 'Thiếu khóa tháng/người cho thưởng CHT.';
 END IF;
END $gate$;
SELECT 'store_manager_payroll_ready' AS result;
