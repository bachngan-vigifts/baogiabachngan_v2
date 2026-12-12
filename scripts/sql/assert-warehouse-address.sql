-- Read-only deployment gate. Apply the reviewed 20261210120000_warehouse_address.sql separately.
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='warehouses' AND column_name='address' AND data_type='text' AND is_nullable='NO')
 THEN RAISE EXCEPTION 'Apply reviewed 20261210120000_warehouse_address.sql before API deployment'; END IF;
END $$;
