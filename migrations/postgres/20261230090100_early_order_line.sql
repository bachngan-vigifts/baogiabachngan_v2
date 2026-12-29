ALTER TABLE purchase_early_request_lines
  ADD COLUMN order_line_id text REFERENCES sales_order_lines(id),
  ADD COLUMN owner_snapshot jsonb,
  ADD CONSTRAINT chk_early_line_owner CHECK ((order_line_id IS NULL) = (owner_snapshot IS NULL));
CREATE UNIQUE INDEX uq_early_sku_owner ON purchase_early_request_lines(request_id,sku,coalesce(order_line_id,''));
CREATE INDEX idx_early_order_line ON purchase_early_request_lines(order_line_id) WHERE order_line_id IS NOT NULL;
DROP INDEX idx_purchase_early_lines_sku;
