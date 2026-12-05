CREATE TABLE sepay_web_refunds (
  id text PRIMARY KEY,
  voided_at text,
  voided_by text REFERENCES staff_members(id),
  void_reason text,
  debit_id text NOT NULL REFERENCES sepay_transactions(id),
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
CREATE UNIQUE INDEX uq_sepay_web_refund_active ON sepay_web_refunds(debit_id) WHERE voided_at IS NULL;
