-- Read-only. Never rewrite historic quantities or keys to pass the gate.
DO $$
BEGIN
 IF NOT EXISTS (
  SELECT 1 FROM pg_constraint
  WHERE conrelid='public.order_stock_holds'::regclass AND contype='c' AND convalidated
    AND regexp_replace(pg_get_expr(conbin,conrelid), '[()[:space:]]', '', 'g')
        IN ('qty>=0','qty>=0::doubleprecision')
 ) THEN RAISE EXCEPTION 'Missing validated non-negative hold quantity check';
 END IF;
 IF NOT EXISTS (
  SELECT 1 FROM pg_index
  WHERE indrelid='public.order_stock_holds'::regclass AND indisunique AND indisvalid AND indisready
    AND indnkeyatts=2 AND pg_get_indexdef(indexrelid,1,true)='order_line_id'
    AND pg_get_indexdef(indexrelid,2,true)='client_key'
    AND pg_get_expr(indpred,indrelid)='(client_key IS NOT NULL)'
 ) THEN RAISE EXCEPTION 'Missing unique line and non-null hold key index';
 END IF;
 IF EXISTS (SELECT 1 FROM public.order_stock_holds WHERE qty<0)
 OR EXISTS (SELECT 1 FROM public.order_stock_holds WHERE client_key IS NOT NULL
            GROUP BY order_line_id,client_key HAVING count(*)>1)
 THEN RAISE EXCEPTION 'Invalid order hold data. Review before release.';
 END IF;
END $$;
