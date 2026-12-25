-- Intent only. NULL preserves legacy behaviour. No backfill, queue or change to sale_line_inventory_scope.
ALTER TABLE sales_orders ADD COLUMN sale_sapo_choice boolean
  CONSTRAINT sale_sapo_choice_scope CHECK (sale_sapo_choice IS NULL OR line_inventory);
