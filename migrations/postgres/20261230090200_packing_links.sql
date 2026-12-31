CREATE TABLE packing_slip_sources (
 slip_id text PRIMARY KEY REFERENCES packing_slips(id),
 allocation_id text NOT NULL REFERENCES purchase_early_request_allocations(id),
 po_line_id text NOT NULL REFERENCES incoming_shipment_lines(id),
 order_line_id text NOT NULL REFERENCES sales_order_lines(id),
 qty double precision NOT NULL CHECK(qty>0),
 received_before double precision NOT NULL CHECK(received_before>=0),
 created_by text, created_at text NOT NULL, snapshot text NOT NULL,
 UNIQUE(slip_id,allocation_id),
 CHECK ((snapshot::jsonb->>'poLine'=po_line_id AND snapshot::jsonb->>'orderLineId'=order_line_id
 AND (snapshot::jsonb->>'qty')::double precision=qty AND (snapshot::jsonb->>'receivedBefore')::double precision=received_before) IS TRUE)
);
CREATE INDEX idx_slip_sources_allocation ON packing_slip_sources(allocation_id);
CREATE TABLE packing_slip_trips (
 slip_id text PRIMARY KEY REFERENCES packing_slips(id),
 delivery_id text NOT NULL REFERENCES deliveries(id),
 created_by text, created_at text NOT NULL
);
CREATE INDEX idx_slip_trips_delivery ON packing_slip_trips(delivery_id);
CREATE TABLE early_request_children (
 child_id text PRIMARY KEY REFERENCES purchase_early_requests(id),
 parent_id text NOT NULL REFERENCES purchase_early_requests(id),
 group_key text NOT NULL, proof text NOT NULL, CHECK(parent_id<>child_id), UNIQUE(parent_id,group_key)
);
ALTER TABLE packing_slip_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE packing_slip_trips ENABLE ROW LEVEL SECURITY;
ALTER TABLE early_request_children ENABLE ROW LEVEL SECURITY;
-- Install in the same transaction as the initial copy. CREATE TRIGGER
-- fences concurrent inserts until commit. Never disable for code rollback.
CREATE FUNCTION bridge_packing_writer() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d jsonb:=NEW.data::jsonb; k text; parent text; payload text;
BEGIN
 IF NEW.action='packing-early-plan' THEN
   IF NOT EXISTS (SELECT 1 FROM packing_slips s JOIN sales_order_lines l ON s.order_id=l.order_id
    JOIN purchase_early_request_allocations a ON a.id=NEW.entity_id
    WHERE s.id=NEW.id AND l.id=d->>'orderLineId' AND a.purchase_line_id=d->>'poLine')
    THEN RAISE EXCEPTION 'Inconsistent packing source'; END IF;
   INSERT INTO packing_slip_sources (slip_id, allocation_id, po_line_id, order_line_id, qty, received_before, created_by, created_at, snapshot) VALUES (NEW.id,NEW.entity_id,d->>'poLine',d->>'orderLineId',
     (d->>'qty')::double precision,(d->>'receivedBefore')::double precision,NEW.actor_id,NEW.created_at,NEW.data)
     ON CONFLICT (slip_id) DO NOTHING;
   IF NOT EXISTS (SELECT 1 FROM packing_slip_sources WHERE slip_id=NEW.id AND allocation_id=NEW.entity_id AND snapshot::jsonb=d)
    THEN RAISE EXCEPTION 'Conflicting source'; END IF;
 ELSIF NEW.action='packing-trip' THEN
   IF NOT EXISTS (SELECT 1 FROM packing_slips s JOIN deliveries t ON s.order_id=t.order_id
     WHERE s.id=NEW.entity_id AND t.id=d->>'deliveryId') THEN RAISE EXCEPTION 'Inconsistent trip'; END IF;
   INSERT INTO packing_slip_trips (slip_id, delivery_id, created_by, created_at) VALUES (NEW.entity_id,d->>'deliveryId',NEW.actor_id,NEW.created_at)
     ON CONFLICT (slip_id) DO NOTHING;
   IF NOT EXISTS (SELECT 1 FROM packing_slip_trips WHERE slip_id=NEW.entity_id AND delivery_id=d->>'deliveryId')
     THEN RAISE EXCEPTION 'Conflicting trip'; END IF;
 ELSIF NEW.action='early-request-split-child' THEN
   parent:=d->>'parentId';
   SELECT a.data INTO STRICT payload FROM audit_logs a WHERE a.action='early-request-split' AND a.entity_id=parent
    AND (a.data::jsonb->'childIds') @> jsonb_build_array(NEW.entity_id);
   INSERT INTO early_request_children (child_id, parent_id, group_key, proof) VALUES(NEW.entity_id,parent,d->>'key',payload)
     ON CONFLICT (child_id) DO NOTHING;
   IF NOT EXISTS (SELECT 1 FROM early_request_children WHERE child_id=NEW.entity_id AND parent_id=parent AND group_key=d->>'key' AND early_request_children.proof::jsonb=payload::jsonb)
     THEN RAISE EXCEPTION 'Conflicting split'; END IF;
 ELSE
   FOR k IN SELECT jsonb_array_elements_text(d->'childIds') LOOP
     IF k<>NEW.entity_id AND NOT EXISTS (SELECT 1 FROM audit_logs a WHERE a.action='early-request-split-child'
       AND a.entity_id=k AND a.data::jsonb->>'parentId'=NEW.entity_id)
       THEN RAISE EXCEPTION 'Missing child'; END IF;
   END LOOP;
 END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER packing_writer AFTER INSERT ON audit_logs FOR EACH ROW
 WHEN (NEW.action IN ('packing-early-plan','packing-trip')) EXECUTE FUNCTION bridge_packing_writer();
CREATE CONSTRAINT TRIGGER split_writer AFTER INSERT ON audit_logs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 WHEN (NEW.action IN ('early-request-split-child','early-request-split')) EXECUTE FUNCTION bridge_packing_writer();
INSERT INTO packing_slip_sources (slip_id, allocation_id, po_line_id, order_line_id, qty, received_before, created_by, created_at, snapshot)
 SELECT id,entity_id,data::jsonb->>'poLine',data::jsonb->>'orderLineId',
 (data::jsonb->>'qty')::double precision,(data::jsonb->>'receivedBefore')::double precision,
 actor_id,created_at,data FROM audit_logs WHERE action='packing-early-plan';
INSERT INTO packing_slip_trips (slip_id, delivery_id, created_by, created_at)
 SELECT DISTINCT ON(entity_id) entity_id,data::jsonb->>'deliveryId',actor_id,created_at FROM audit_logs WHERE action='packing-trip' ORDER BY entity_id,created_at,id;
INSERT INTO early_request_children (child_id, parent_id, group_key, proof)
 SELECT c.entity_id,c.data::jsonb->>'parentId',c.data::jsonb->>'key',
 (SELECT p.data FROM audit_logs p WHERE p.action='early-request-split' AND p.entity_id=c.data::jsonb->>'parentId'
 AND (p.data::jsonb->'childIds') @> jsonb_build_array(c.entity_id))
 FROM audit_logs c WHERE c.action='early-request-split-child';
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
