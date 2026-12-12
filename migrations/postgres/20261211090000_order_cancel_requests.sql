-- Staff may no longer cancel POS bills or website orders on their own: they ask a Manager, who
-- approves or rejects. An approval is single-use for the requester. Additive only; no data changes.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
CREATE TABLE IF NOT EXISTS public.order_cancel_requests (
 id text PRIMARY KEY,
 target_type text NOT NULL,
 target_id text NOT NULL,
 register_id text REFERENCES public.pos_registers(id),
 reason text NOT NULL,
 status text NOT NULL DEFAULT 'pending',
 requested_by text NOT NULL REFERENCES public.staff_members(id),
 requested_at text NOT NULL,
 decided_by text REFERENCES public.staff_members(id),
 decided_at text,
 decision_note text NOT NULL DEFAULT '',
 used_at text,
 request_key text NOT NULL,
 CONSTRAINT chk_cancel_request_target CHECK (target_type IN ('web_order','pos_order') AND length(target_id) BETWEEN 1 AND 200),
 CONSTRAINT chk_cancel_request_status CHECK (status IN ('pending','approved','rejected','used','withdrawn')),
 CONSTRAINT chk_cancel_request_reason CHECK (length(trim(reason)) BETWEEN 3 AND 1000),
 CONSTRAINT chk_cancel_request_decision CHECK ((status IN ('pending','withdrawn') AND decided_by IS NULL) OR (status IN ('approved','rejected','used') AND decided_by IS NOT NULL AND decided_at IS NOT NULL)),
 CONSTRAINT chk_cancel_request_used CHECK ((status='used') = (used_at IS NOT NULL)),
 CONSTRAINT chk_cancel_request_key CHECK (length(request_key) BETWEEN 8 AND 200)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_cancel_request_key ON public.order_cancel_requests(requested_by, request_key);
CREATE UNIQUE INDEX IF NOT EXISTS uq_cancel_request_open ON public.order_cancel_requests(target_type, target_id) WHERE status IN ('pending','approved');
CREATE INDEX IF NOT EXISTS idx_cancel_request_status ON public.order_cancel_requests(status, requested_at);
ALTER TABLE public.order_cancel_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.order_cancel_requests FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN REVOKE ALL ON TABLE public.order_cancel_requests FROM anon; END IF;
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN REVOKE ALL ON TABLE public.order_cancel_requests FROM authenticated; END IF;
END $$;
COMMIT;
