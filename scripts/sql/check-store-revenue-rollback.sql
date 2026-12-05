-- Read-only preflight before reverting to an API that ignores payroll reconciliation flags.
DO $$
BEGIN
  IF EXISTS (SELECT FROM hr_payroll_months WHERE bn_reconciled OR lock_reconciled) THEN
    RAISE EXCEPTION 'Dừng rollback API: có doanh số lương đã đối soát. Giữ API đọc được cờ và sửa tiến.';
  END IF;
END $$;
