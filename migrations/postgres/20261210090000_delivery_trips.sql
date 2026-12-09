-- Xếp xe (docs/KE-HOACH-GIAO-HANG.md, bước 2): chuyến xe thuê đối tác ngoài + điểm dừng tham chiếu chứng từ gốc. Chỉ thêm bảng mới.
-- Chạy tay trước khi triển khai API. Chạy lại không đổi gì.
CREATE TABLE IF NOT EXISTS public.delivery_trips (
 id text PRIMARY KEY,
 trip_no text NOT NULL,
 plan_date text NOT NULL CONSTRAINT chk_delivery_trips_date CHECK (plan_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
 partner text NOT NULL,
 vehicle text NOT NULL DEFAULT '',
 driver_name text NOT NULL DEFAULT '',
 driver_phone text NOT NULL DEFAULT '',
 cost double precision NOT NULL DEFAULT 0 CONSTRAINT chk_delivery_trips_cost CHECK (cost >= 0 AND cost <= 1000000000 AND cost = trunc(cost)),
 status text NOT NULL DEFAULT 'planned' CONSTRAINT chk_delivery_trips_status CHECK (status IN ('planned','done','cancelled')),
 note text NOT NULL DEFAULT '',
 created_by text NOT NULL REFERENCES public.staff_members(id),
 created_at text NOT NULL,
 updated_by text NOT NULL REFERENCES public.staff_members(id),
 updated_at text NOT NULL,
 revision integer NOT NULL DEFAULT 1
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS uq_delivery_trips_no ON public.delivery_trips(trip_no);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_delivery_trips_date ON public.delivery_trips(plan_date, status);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS public.delivery_trip_stops (
 id text PRIMARY KEY,
 trip_id text NOT NULL REFERENCES public.delivery_trips(id) ON DELETE CASCADE,
 seq integer NOT NULL,
 kind text NOT NULL CONSTRAINT chk_delivery_trip_stops_kind CHECK (kind IN ('delivery','supplier_order','early_pickup','workshop_slip')),
 ref_id text NOT NULL,
 -- Chuyến giao khách: ngày hẹn / bên chở / phí trước khi xếp xe – bỏ khỏi chuyến hoặc huỷ chuyến thì trả lại đúng như cũ.
 promised_date text NOT NULL DEFAULT '',
 prev_carrier text NOT NULL DEFAULT '',
 prev_fee double precision NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS uq_delivery_trip_stops_ref ON public.delivery_trip_stops(kind, ref_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_delivery_trip_stops_trip ON public.delivery_trip_stops(trip_id, seq);
--> statement-breakpoint
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['delivery_trips','delivery_trip_stops'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', t);
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN EXECUTE format('REVOKE ALL ON public.%I FROM anon', t); END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN EXECUTE format('REVOKE ALL ON public.%I FROM authenticated', t); END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON public.%I TO service_role', t); END IF;
 END LOOP;
END $$;
--> statement-breakpoint
-- Quyền mới "Xếp xe": mặc định cho Sale Admin (Manager luôn có). Manager chỉnh thêm ở trang Phân quyền.
INSERT INTO "staff_position_permissions" ("position_id", "permission")
  SELECT v.position_id, v.permission FROM (VALUES ('sale-admin', 'deliveries.plan')) AS v(position_id, permission)
  JOIN "staff_positions" s ON s."id" = v.position_id ON CONFLICT DO NOTHING;
