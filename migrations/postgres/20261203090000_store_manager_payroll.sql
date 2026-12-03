-- New approved month inputs only. No existing salary/profile data is changed.
CREATE TABLE IF NOT EXISTS hr_store_manager_months (
 member_id text NOT NULL REFERENCES staff_members(id),
 month text NOT NULL,
 register_id text NOT NULL,
 assessment text NOT NULL,
 revision integer NOT NULL DEFAULT 1,
 approved_by text NOT NULL REFERENCES staff_members(id),
 approved_at text NOT NULL,
 PRIMARY KEY(member_id,month),
 CONSTRAINT chk_hr_store_manager_month CHECK(month ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
 CONSTRAINT chk_hr_store_manager_revision CHECK(revision>0)
);
ALTER TABLE hr_store_manager_months ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hr_store_manager_months FROM PUBLIC;
