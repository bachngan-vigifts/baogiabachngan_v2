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
INSERT INTO packing_slip_sources
 SELECT id,entity_id,data::jsonb->>'poLine',data::jsonb->>'orderLineId',
 (data::jsonb->>'qty')::double precision,(data::jsonb->>'receivedBefore')::double precision,
 actor_id,created_at,data FROM audit_logs WHERE action='packing-early-plan';
INSERT INTO packing_slip_trips
 SELECT entity_id,data::jsonb->>'deliveryId',actor_id,created_at FROM audit_logs WHERE action='packing-trip';
INSERT INTO early_request_children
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
