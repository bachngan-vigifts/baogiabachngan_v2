-- Manager đối soát thủ công doanh số cửa hàng (nhóm lương bn / lock) theo tháng. Số tự tính vẫn giữ để đối chiếu.
CREATE TABLE sales_store_revenue_overrides (
 month text NOT NULL,
 store_group text NOT NULL,
 amount double precision NOT NULL,
 auto_amount double precision NOT NULL,
 reason text NOT NULL,
 updated_by text NOT NULL REFERENCES staff_members(id),
 updated_at text NOT NULL,
 PRIMARY KEY (month, store_group),
 CONSTRAINT chk_store_revenue_override_month CHECK (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
 CONSTRAINT chk_store_revenue_override_group CHECK (store_group IN ('bn','lock')),
 CONSTRAINT chk_store_revenue_override_amount CHECK (amount >= 0 AND amount <= 100000000000 AND amount = floor(amount)),
 CONSTRAINT chk_store_revenue_override_reason CHECK (length(btrim(reason)) BETWEEN 3 AND 2000)
);
CREATE INDEX idx_store_revenue_override_editor ON sales_store_revenue_overrides (updated_by);
ALTER TABLE sales_store_revenue_overrides ENABLE ROW LEVEL SECURITY;
