CREATE TABLE sepay_web_refunds (
  debit_id text PRIMARY KEY REFERENCES sepay_transactions(id),
  receipt_id text NOT NULL REFERENCES sepay_transactions(id),
  web_order_id text NOT NULL REFERENCES web_store_orders(id),
  amount bigint NOT NULL CHECK (amount > 0),
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 500),
  created_by text NOT NULL REFERENCES staff_members(id),
  created_at text NOT NULL,
  CHECK (receipt_id <> debit_id)
);
CREATE INDEX idx_sepay_web_refunds_receipt ON sepay_web_refunds(receipt_id);
ALTER TABLE sepay_web_refunds ENABLE ROW LEVEL SECURITY;
