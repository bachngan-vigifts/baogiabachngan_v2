-- Read-only deployment gate. Apply the reviewed migration separately.
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='warehouses' AND column_name='sapo_location' AND data_type='text' AND is_nullable='NO')
 THEN RAISE EXCEPTION 'Apply reviewed 20261205090000_warehouse_sapo_location.sql before API deployment'; END IF;
END $$;
