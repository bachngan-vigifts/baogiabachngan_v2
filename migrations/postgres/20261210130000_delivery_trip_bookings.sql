-- Đặt xe Lalamove từ trang Xếp xe: mỗi lần đặt = một đơn bên đối tác, gắn với một chuyến. Chỉ thêm bảng mới.
-- Chạy tay trước khi triển khai API. Chạy lại không đổi gì.
CREATE TABLE IF NOT EXISTS public.delivery_trip_bookings (
 id text PRIMARY KEY,
 trip_id text NOT NULL REFERENCES public.delivery_trips(id) ON DELETE CASCADE,
 provider text NOT NULL DEFAULT 'lalamove' CONSTRAINT chk_trip_bookings_provider CHECK (provider IN ('lalamove')),
 env text NOT NULL CONSTRAINT chk_trip_bookings_env CHECK (env IN ('sandbox','production')),
 order_id text NOT NULL,
 quotation_id text NOT NULL DEFAULT '',
 service_type text NOT NULL,
 vehicle_label text NOT NULL DEFAULT '',
 special_requests text NOT NULL DEFAULT '[]',
 status text NOT NULL,
 active boolean NOT NULL DEFAULT true,
 total integer NOT NULL DEFAULT 0 CONSTRAINT chk_trip_bookings_total CHECK (total >= 0 AND total <= 1000000000),
 priority_fee integer NOT NULL DEFAULT 0 CONSTRAINT chk_trip_bookings_tip CHECK (priority_fee >= 0 AND priority_fee <= 10000000),
 currency text NOT NULL DEFAULT 'VND',
 distance_m integer,
 share_link text NOT NULL DEFAULT '',
 driver_id text NOT NULL DEFAULT '',
 driver_name text NOT NULL DEFAULT '',
 driver_phone text NOT NULL DEFAULT '',
 driver_plate text NOT NULL DEFAULT '',
 schedule_at text NOT NULL DEFAULT '',
 stops text NOT NULL DEFAULT '[]',
 created_by text NOT NULL REFERENCES public.staff_members(id),
 created_at text NOT NULL,
 updated_at text NOT NULL,
 refreshed_at text NOT NULL DEFAULT '',
 cancelled_by text REFERENCES public.staff_members(id),
 cancel_reason text NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS uq_trip_bookings_order ON public.delivery_trip_bookings(provider, env, order_id);
--> statement-breakpoint
-- Mỗi chuyến chỉ một đơn đối tác đang chạy (chưa huỷ / hết hạn / bị từ chối).
CREATE UNIQUE INDEX IF NOT EXISTS uq_trip_bookings_active ON public.delivery_trip_bookings(trip_id) WHERE active;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_trip_bookings_trip ON public.delivery_trip_bookings(trip_id, created_at);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE public.delivery_trip_bookings ENABLE ROW LEVEL SECURITY;
 REVOKE ALL ON public.delivery_trip_bookings FROM PUBLIC;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN REVOKE ALL ON public.delivery_trip_bookings FROM anon; END IF;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN REVOKE ALL ON public.delivery_trip_bookings FROM authenticated; END IF;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT SELECT,INSERT,UPDATE,DELETE ON public.delivery_trip_bookings TO service_role; END IF;
END $$;
