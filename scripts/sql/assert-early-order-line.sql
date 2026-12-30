DO $$
BEGIN
 IF to_regclass('sales_order_lines') IS NULL OR to_regclass('idx_purchase_early_lines_sku') IS NULL
 OR EXISTS (SELECT 1 FROM purchase_early_request_lines GROUP BY request_id,sku HAVING count(*)>1)
 THEN RAISE EXCEPTION 'Check prerequisites for early order line migration'; END IF;
END $$;
