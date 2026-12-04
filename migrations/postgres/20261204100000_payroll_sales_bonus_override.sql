ALTER TABLE hr_payroll_inputs ADD COLUMN sales_bonus_override double precision;
ALTER TABLE hr_payroll_inputs ADD COLUMN sales_bonus_reason text NOT NULL DEFAULT '';
ALTER TABLE hr_payroll_inputs ADD CONSTRAINT chk_hr_sales_bonus_override CHECK
 (sales_bonus_override IS NULL OR (sales_bonus_override >= 0 AND sales_bonus_override <= 10000000000 AND sales_bonus_override = floor(sales_bonus_override)));
