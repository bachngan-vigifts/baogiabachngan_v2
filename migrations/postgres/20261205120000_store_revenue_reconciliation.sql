ALTER TABLE hr_payroll_months
  ADD COLUMN bn_reconciled boolean NOT NULL DEFAULT false,
  ADD COLUMN lock_reconciled boolean NOT NULL DEFAULT false;
