-- Read-only release gate: sales_orders.approved_at must exist before releasing approval-date recording.
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='sales_orders' AND column_name='approved_at') THEN
  RAISE EXCEPTION 'Run 20261201100000_sales_order_approved_at.sql before releasing order approval dates';
 END IF;
END $$;
