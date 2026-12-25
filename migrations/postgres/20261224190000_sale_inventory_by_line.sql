-- Additive. Existing orders retain whole-order behaviour. No backfill.
ALTER TABLE sales_orders ADD COLUMN line_inventory boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE sales_order_lines ADD COLUMN inventory_policy text CHECK (inventory_policy IN ('managed','untracked','review')),
 ADD COLUMN inventory_brand text,
 -- Preserve the original blank quote SKU after Manager links a stock item.
 ADD COLUMN inventory_manual boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE sales_orders ADD CONSTRAINT sale_line_inventory_scope CHECK (NOT line_inventory OR
 (channel='crm' AND quote_type='B2B' AND quote_id IS NOT NULL AND sapo_order_id IS NULL AND sapo_order_code IS NULL));
