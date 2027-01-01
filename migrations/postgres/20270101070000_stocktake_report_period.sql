-- No data rewrite. NULL denotes a historical sheet with no explicit reporting period.
ALTER TABLE inventory_stocktake_states
  ADD COLUMN IF NOT EXISTS report_period text
  CHECK (report_period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');
