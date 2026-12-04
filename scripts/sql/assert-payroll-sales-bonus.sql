-- Read-only deployment gate. Apply the reviewed migration separately.
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='hr_payroll_inputs' AND column_name='sales_bonus_override' AND data_type='double precision')
 OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='hr_payroll_inputs' AND column_name='sales_bonus_reason' AND is_nullable='NO')
 OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('public.hr_payroll_inputs') AND conname='chk_hr_sales_bonus_override' AND convalidated)
 THEN RAISE EXCEPTION 'Apply reviewed 20261204100000_payroll_sales_bonus_override.sql before API deployment'; END IF;
END $$;
