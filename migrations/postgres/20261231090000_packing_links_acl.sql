-- Same ACL pattern as other CRM tables: the API reaches these tables through the
-- database owner; PostgREST roles get nothing. 20261230090200 created the tables
-- without revoking Supabase's default grants.
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['packing_slip_sources','packing_slip_trips','early_request_children'] LOOP
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', t);
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN EXECUTE format('REVOKE ALL ON public.%I FROM anon', t); END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN EXECUTE format('REVOKE ALL ON public.%I FROM authenticated', t); END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN EXECUTE format('GRANT SELECT,INSERT ON public.%I TO service_role', t); END IF;
 END LOOP;
END $$;
