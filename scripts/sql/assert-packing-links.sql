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
 -- ON CONFLICT needs an immediate, live, valid unique arbiter. Match the
 -- deparsed definitions as well as the relation OIDs checked above.
 IF EXISTS (
   SELECT FROM (VALUES
    ('early_request_children','early_request_children_check',$def$CHECK ((parent_id <> child_id))$def$),
    ('early_request_children','early_request_children_pkey',$def$PRIMARY KEY (child_id)$def$),
    ('early_request_children','early_request_children_parent_id_group_key_key',$def$UNIQUE (parent_id, group_key)$def$),
    ('early_request_children','early_request_children_child_id_fkey',$def$FOREIGN KEY (child_id) REFERENCES purchase_early_requests(id)$def$),
    ('early_request_children','early_request_children_parent_id_fkey',$def$FOREIGN KEY (parent_id) REFERENCES purchase_early_requests(id)$def$),
    ('packing_slip_sources','packing_slip_sources_qty_check',$def$CHECK ((qty > (0)::double precision))$def$),
    ('packing_slip_sources','packing_slip_sources_received_before_check',$def$CHECK ((received_before >= (0)::double precision))$def$),
    ('packing_slip_sources','packing_slip_sources_check',$def$CHECK ((((((snapshot)::jsonb ->> 'poLine'::text) = po_line_id) AND (((snapshot)::jsonb ->> 'orderLineId'::text) = order_line_id) AND ((((snapshot)::jsonb ->> 'qty'::text))::double precision = qty) AND ((((snapshot)::jsonb ->> 'receivedBefore'::text))::double precision = received_before)) IS TRUE))$def$),
    ('packing_slip_sources','packing_slip_sources_pkey',$def$PRIMARY KEY (slip_id)$def$),
    ('packing_slip_sources','packing_slip_sources_slip_id_allocation_id_key',$def$UNIQUE (slip_id, allocation_id)$def$),
    ('packing_slip_sources','packing_slip_sources_slip_id_fkey',$def$FOREIGN KEY (slip_id) REFERENCES packing_slips(id)$def$),
    ('packing_slip_sources','packing_slip_sources_allocation_id_fkey',$def$FOREIGN KEY (allocation_id) REFERENCES purchase_early_request_allocations(id)$def$),
    ('packing_slip_sources','packing_slip_sources_po_line_id_fkey',$def$FOREIGN KEY (po_line_id) REFERENCES incoming_shipment_lines(id)$def$),
    ('packing_slip_sources','packing_slip_sources_order_line_id_fkey',$def$FOREIGN KEY (order_line_id) REFERENCES sales_order_lines(id)$def$),
    ('packing_slip_trips','packing_slip_trips_pkey',$def$PRIMARY KEY (slip_id)$def$),
    ('packing_slip_trips','packing_slip_trips_slip_id_fkey',$def$FOREIGN KEY (slip_id) REFERENCES packing_slips(id)$def$),
    ('packing_slip_trips','packing_slip_trips_delivery_id_fkey',$def$FOREIGN KEY (delivery_id) REFERENCES deliveries(id)$def$),
    ('purchase_early_request_lines','purchase_early_request_lines_order_line_id_fkey',$def$FOREIGN KEY (order_line_id) REFERENCES sales_order_lines(id)$def$),
    ('purchase_early_request_lines','chk_early_line_owner',$def$CHECK (((order_line_id IS NULL) = (owner_snapshot IS NULL)))$def$)
   ) required(t,k,definition)
   WHERE NOT EXISTS (
    SELECT FROM pg_constraint c LEFT JOIN pg_index i ON i.indexrelid=c.conindid
    WHERE c.conrelid=t::regclass AND c.conname=k AND c.convalidated
     AND NOT c.condeferrable AND NOT c.condeferred
     AND CASE WHEN c.conrelid=t::regclass AND c.conname=k THEN pg_get_constraintdef(c.oid,false)=definition ELSE false END
     AND (c.contype NOT IN ('p','u') OR
       (i.indrelid=c.conrelid AND i.indisvalid AND i.indisready AND i.indislive
        AND i.indisunique AND i.indimmediate AND i.indisprimary=(c.contype='p')
        AND i.indpred IS NULL AND i.indexprs IS NULL AND i.indnkeyatts=cardinality(c.conkey)))))
 THEN RAISE EXCEPTION 'Invalid packing constraint definition'; END IF;
 IF EXISTS (
   SELECT FROM (VALUES
    ('packing_slip_sources','idx_slip_sources_allocation',false,$def$btree (allocation_id)$def$),
    ('packing_slip_trips','idx_slip_trips_delivery',false,$def$btree (delivery_id)$def$),
    ('purchase_early_request_lines','uq_early_sku_owner',true,$def$btree (request_id, sku, COALESCE(order_line_id, ''::text))$def$),
    ('purchase_early_request_lines','idx_early_order_line',false,$def$btree (order_line_id) WHERE (order_line_id IS NOT NULL)$def$)
   ) required(t,k,uniq,definition)
   WHERE NOT EXISTS (
    SELECT FROM pg_index i WHERE i.indrelid=t::regclass AND i.indexrelid=to_regclass(k)
     AND i.indisvalid AND i.indisready AND i.indislive AND i.indimmediate
     AND i.indisunique=uniq AND CASE WHEN i.indrelid=t::regclass AND i.indexrelid=to_regclass(k) THEN split_part(pg_get_indexdef(i.indexrelid),' USING ',2)=definition ELSE false END))
 THEN RAISE EXCEPTION 'Invalid packing index definition'; END IF;
 -- Pin the invoker body and both WHEN predicates. Ignore the schema prefix of audit_logs.
 IF NOT EXISTS (SELECT FROM pg_proc WHERE oid='bridge_packing_writer()'::regprocedure
    AND NOT prosecdef AND proconfig IS NULL AND prolang=(SELECT oid FROM pg_language WHERE lanname='plpgsql')
    AND encode(sha256(convert_to(prosrc,'UTF8')),'hex')='f2112cb5837b61215f4f06b325d88ee440539eb55eee7b49338f9defe0df421b')
 OR EXISTS (SELECT FROM pg_trigger WHERE tgrelid='audit_logs'::regclass
    AND tgname IN ('packing_writer','split_writer') AND CASE WHEN tgrelid='audit_logs'::regclass THEN split_part(pg_get_triggerdef(oid,false),' FOR EACH ROW ',2) END
     <> CASE tgname
      WHEN 'packing_writer' THEN $predicate$WHEN ((new.action = ANY (ARRAY['packing-early-plan'::text, 'packing-trip'::text]))) EXECUTE FUNCTION bridge_packing_writer()$predicate$
      ELSE $predicate$WHEN ((new.action = ANY (ARRAY['early-request-split-child'::text, 'early-request-split'::text]))) EXECUTE FUNCTION bridge_packing_writer()$predicate$
     END)
 THEN RAISE EXCEPTION 'Unexpected packing bridge behavior'; END IF;
END $ready$;

-- Check the physical layout too, even though every writer names its columns.
DO $layout$
DECLARE spec record;
BEGIN
 FOR spec IN SELECT * FROM (VALUES
   ('packing_slip_sources'::regclass, ARRAY['slip_id','allocation_id','po_line_id','order_line_id','qty','received_before','created_by','created_at','snapshot']),
   ('packing_slip_trips'::regclass, ARRAY['slip_id','delivery_id','created_by','created_at']),
   ('early_request_children'::regclass, ARRAY['child_id','parent_id','group_key','proof'])
 ) AS expected(rel, names) LOOP
   IF (SELECT array_agg(attname::text ORDER BY attnum) FROM pg_attribute
       WHERE attrelid=spec.rel AND attnum>0 AND NOT attisdropped) IS DISTINCT FROM spec.names
   OR EXISTS (SELECT FROM pg_attribute WHERE attrelid=spec.rel AND attnum>0 AND NOT attisdropped
       AND (atttypid <> CASE WHEN attname IN ('qty','received_before') THEN 'float8'::regtype ELSE 'text'::regtype END
         OR atttypmod<>-1 OR attnotnull<>(attname<>'created_by') OR atthasdef
         OR attidentity<>'' OR attgenerated<>'')) THEN
     RAISE EXCEPTION 'Invalid packing column layout for %',spec.rel;
   END IF;
 END LOOP;
 IF (SELECT count(*) FROM pg_attribute WHERE attrelid='purchase_early_request_lines'::regclass
     AND attname IN ('order_line_id','owner_snapshot') AND NOT attisdropped
     AND atttypid=CASE WHEN attname='owner_snapshot' THEN 'jsonb'::regtype ELSE 'text'::regtype END AND atttypmod=-1 AND NOT attnotnull AND NOT atthasdef
     AND attidentity='' AND attgenerated='')<>2 THEN
   RAISE EXCEPTION 'Invalid early ownership column layout';
 END IF;
END $layout$;
