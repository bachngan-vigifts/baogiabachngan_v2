DO $$
BEGIN
 IF EXISTS (SELECT 1 FROM packing_slip_sources b JOIN packing_slips s ON s.id=b.slip_id
 JOIN sales_order_lines l ON l.id=b.order_line_id JOIN purchase_early_request_allocations a ON a.id=b.allocation_id
 WHERE s.order_id<>l.order_id OR a.purchase_line_id<>b.po_line_id)
 OR EXISTS (SELECT 1 FROM packing_slip_trips b JOIN packing_slips s ON s.id=b.slip_id
 JOIN deliveries d ON d.id=b.delivery_id WHERE s.order_id<>d.order_id)
 THEN RAISE EXCEPTION 'Inconsistent packing provenance'; END IF;
END $$;
DO $$
BEGIN
 IF EXISTS (SELECT FROM audit_logs a WHERE action='packing-early-plan' AND NOT EXISTS
 (SELECT FROM packing_slip_sources s WHERE s.slip_id=a.id AND s.allocation_id=a.entity_id AND s.snapshot::jsonb=a.data::jsonb))
 OR EXISTS (SELECT FROM audit_logs a WHERE action='packing-trip' AND NOT EXISTS
 (SELECT FROM packing_slip_trips t WHERE t.slip_id=a.entity_id AND t.delivery_id=a.data::jsonb->>'deliveryId'))
 OR EXISTS (SELECT FROM audit_logs a WHERE action='early-request-split-child' AND NOT EXISTS
 (SELECT FROM early_request_children c WHERE c.child_id=a.entity_id AND c.parent_id=a.data::jsonb->>'parentId' AND c.group_key=a.data::jsonb->>'key'))
 OR EXISTS (SELECT FROM audit_logs a CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN a.action='early-request-split' THEN a.data::jsonb->'childIds' ELSE '[]'::jsonb END) AS v(child)
 WHERE v.child<>a.entity_id AND NOT EXISTS (SELECT FROM early_request_children c WHERE c.parent_id=a.entity_id AND c.child_id=v.child AND c.proof::jsonb=a.data::jsonb))
 THEN RAISE EXCEPTION 'Unmatched packing evidence'; END IF;
END $$;
DO $$
BEGIN
 IF (SELECT count(*) FROM pg_trigger
     WHERE tgrelid='audit_logs'::regclass AND tgfoid='bridge_packing_writer()'::regprocedure
      AND tgenabled IN ('O','A') AND tgtype=5
      AND ((tgname='packing_writer' AND NOT tgdeferrable)
        OR (tgname='split_writer' AND tgdeferrable AND tginitdeferred)))<>2
 THEN RAISE EXCEPTION 'Missing active packing writer bridge'; END IF;
END $$;
DO $coverage$
BEGIN
 IF EXISTS (SELECT FROM pg_proc WHERE oid='bridge_packing_writer()'::regprocedure AND prosecdef)
 OR EXISTS (SELECT FROM audit_logs WHERE action='packing-trip' GROUP BY entity_id HAVING count(DISTINCT data::jsonb->>'deliveryId')>1)
 OR EXISTS (SELECT FROM audit_logs WHERE action='early-request-split-child' GROUP BY entity_id HAVING count(*)>1)
 OR EXISTS (SELECT FROM packing_slip_sources GROUP BY slip_id HAVING count(*)>1)
 OR EXISTS (SELECT FROM packing_slip_trips GROUP BY slip_id HAVING count(*)>1)
 OR EXISTS (SELECT FROM early_request_children GROUP BY child_id HAVING count(*)>1)
 THEN RAISE EXCEPTION 'Unsafe bridge or ambiguous packing references'; END IF;
END $coverage$;

-- Post-migration gate. The separate assert-early-order-line.sql only checks prerequisites.
DO $ready$
DECLARE
 target regclass:='purchase_early_request_lines'::regclass;
BEGIN
 IF NOT EXISTS (SELECT FROM pg_attribute WHERE attrelid=target AND attname='owner_snapshot'
     AND atttypid='jsonb'::regtype AND NOT attisdropped AND NOT attnotnull)
 OR NOT EXISTS (SELECT FROM pg_constraint c JOIN pg_attribute a ON a.attrelid=c.conrelid
    JOIN pg_attribute b ON b.attrelid=c.confrelid
    WHERE c.conrelid=target AND c.contype='f' AND c.convalidated AND a.attname='order_line_id'
      AND NOT a.attisdropped AND NOT a.attnotnull AND a.atttypid='text'::regtype
      AND c.conkey=ARRAY[a.attnum] AND c.confkey=ARRAY[b.attnum]
      AND c.confrelid='sales_order_lines'::regclass AND b.attname='id')
 OR NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid=target AND conname='chk_early_line_owner'
    AND contype='c' AND convalidated)
 OR NOT EXISTS (SELECT FROM pg_index WHERE indrelid=target AND indexrelid=to_regclass('uq_early_sku_owner')
    AND indisunique AND indisvalid AND indisready)
 OR to_regclass('idx_purchase_early_lines_sku') IS NOT NULL
 THEN RAISE EXCEPTION 'Missing early ownership schema'; END IF;
 IF EXISTS (
   SELECT FROM (VALUES
    ('packing_slip_sources','slip_id','packing_slips'),
    ('packing_slip_sources','allocation_id','purchase_early_request_allocations'),
    ('packing_slip_sources','order_line_id','sales_order_lines'),
    ('packing_slip_sources','po_line_id','incoming_shipment_lines'),
    ('packing_slip_trips','slip_id','packing_slips'),
    ('packing_slip_trips','delivery_id','deliveries'),
    ('early_request_children','child_id','purchase_early_requests'),
    ('early_request_children','parent_id','purchase_early_requests')
   ) required(t,k,r)
   WHERE NOT EXISTS (SELECT FROM pg_constraint c JOIN pg_attribute a ON a.attrelid=c.conrelid
    JOIN pg_attribute b ON b.attrelid=c.confrelid WHERE c.conrelid=t::regclass AND a.attname=k
    AND a.attnotnull AND c.confrelid=r::regclass AND b.attname='id' AND c.contype='f'
    AND c.convalidated AND c.conkey=ARRAY[a.attnum] AND c.confkey=ARRAY[b.attnum]))
 THEN RAISE EXCEPTION 'Missing packing foreign keys'; END IF;
 -- Pin the invoker body and both WHEN predicates. Ignore the schema prefix of audit_logs.
 IF NOT EXISTS (SELECT FROM pg_proc WHERE oid='bridge_packing_writer()'::regprocedure
    AND NOT prosecdef AND proconfig IS NULL AND prolang=(SELECT oid FROM pg_language WHERE lanname='plpgsql')
    AND encode(sha256(convert_to(prosrc,'UTF8')),'hex')='0539179975b4df03321aa00f18850adfbaaada4eba5243d8d83e255ce9974ff5')
 OR EXISTS (SELECT FROM pg_trigger WHERE tgrelid='audit_logs'::regclass
    AND tgname IN ('packing_writer','split_writer') AND split_part(pg_get_triggerdef(oid,false),' FOR EACH ROW ',2)
     <> CASE tgname
      WHEN 'packing_writer' THEN $predicate$WHEN ((new.action = ANY (ARRAY['packing-early-plan'::text, 'packing-trip'::text]))) EXECUTE FUNCTION bridge_packing_writer()$predicate$
      ELSE $predicate$WHEN ((new.action = ANY (ARRAY['early-request-split-child'::text, 'early-request-split'::text]))) EXECUTE FUNCTION bridge_packing_writer()$predicate$
     END)
 THEN RAISE EXCEPTION 'Unexpected packing bridge behavior'; END IF;
END $ready$;
