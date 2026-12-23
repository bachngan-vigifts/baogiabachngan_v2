-- Read-only release gate: sales_orders.stock_mode và ràng buộc của nó phải có trước khi chạy API đơn Sale không quản lý tồn.
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='sales_orders' AND column_name='stock_mode')
  OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.sales_orders'::regclass AND conname='chk_sales_orders_stock_mode') THEN
  RAISE EXCEPTION 'Run 20261222090000_sale_untracked_stock.sql before releasing Sale orders without stock management';
 END IF;
END $$;
