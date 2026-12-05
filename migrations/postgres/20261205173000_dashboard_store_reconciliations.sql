CREATE TABLE dashboard_store_reconciliations (
  register_id text NOT NULL REFERENCES pos_registers(id),
  month text NOT NULL CHECK (month ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
  revenue bigint NOT NULL CHECK (revenue BETWEEN 0 AND 10000000000000),
  source text NOT NULL CHECK (length(trim(source)) > 0),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (register_id, month)
);
ALTER TABLE dashboard_store_reconciliations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON dashboard_store_reconciliations FROM PUBLIC;
