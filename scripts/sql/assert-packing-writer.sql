-- Run as the actual API writer in a read-only transaction, never as the migration owner.
DO $writer$
DECLARE t regclass; writer oid:=current_user::regrole;
BEGIN
 IF EXISTS (SELECT FROM pg_roles WHERE oid=writer AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))
   OR current_user IN ('anon','authenticated','service_role')
   OR has_schema_privilege(current_schema(),'CREATE')
 THEN RAISE EXCEPTION 'Unsafe packing role'; END IF;
 IF NOT has_table_privilege('audit_logs','INSERT') OR NOT has_table_privilege('audit_logs','SELECT')
 THEN RAISE EXCEPTION 'Missing audit bridge access'; END IF;
 FOREACH t IN ARRAY ARRAY['packing_slips'::regclass,'deliveries'::regclass,'sales_order_lines'::regclass,
   'purchase_early_request_lines'::regclass,'purchase_early_request_allocations'::regclass,'purchase_early_requests'::regclass,'incoming_shipment_lines'::regclass]
 LOOP
   IF NOT has_table_privilege(t,'SELECT') THEN RAISE EXCEPTION 'Missing source read access'; END IF;
 END LOOP;
 FOREACH t IN ARRAY ARRAY['packing_slip_sources'::regclass,'packing_slip_trips'::regclass,'early_request_children'::regclass]
 LOOP
   IF NOT row_security_active(t) OR NOT has_table_privilege(t,'INSERT') OR NOT has_table_privilege(t,'SELECT')
     OR has_table_privilege(t,'DELETE,TRUNCATE,TRIGGER,REFERENCES') OR has_any_column_privilege(t,'UPDATE')
     OR EXISTS(SELECT FROM pg_roles WHERE rolname IN ('anon','authenticated') AND
       (has_table_privilege(oid,t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       OR has_any_column_privilege(oid,t,'SELECT,INSERT,UPDATE,REFERENCES')))
     OR EXISTS(SELECT FROM pg_policy WHERE polrelid=t AND (0=ANY(polroles) OR polcmd NOT IN ('r','a') OR NOT polpermissive))
     OR NOT EXISTS(SELECT FROM pg_policy WHERE polrelid=t AND writer=ANY(polroles) AND polcmd='r' AND pg_get_expr(polqual,t)='true')
     OR NOT EXISTS(SELECT FROM pg_policy WHERE polrelid=t AND writer=ANY(polroles) AND polcmd='a' AND pg_get_expr(polwithcheck,t)='true')
   THEN RAISE EXCEPTION 'Invalid packing ACL or RLS'; END IF;
 END LOOP;
END $writer$;
