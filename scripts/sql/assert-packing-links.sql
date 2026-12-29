DO $$
BEGIN
 IF EXISTS (SELECT 1 FROM packing_slip_sources b JOIN packing_slips s ON s.id=b.slip_id
 JOIN sales_order_lines l ON l.id=b.order_line_id JOIN purchase_early_request_allocations a ON a.id=b.allocation_id
 WHERE s.order_id<>l.order_id OR a.purchase_line_id<>b.po_line_id)
 OR EXISTS (SELECT 1 FROM packing_slip_trips b JOIN packing_slips s ON s.id=b.slip_id
 JOIN deliveries d ON d.id=b.delivery_id WHERE s.order_id<>d.order_id)
 THEN RAISE EXCEPTION 'Inconsistent packing provenance'; END IF;
END $$;
