BEGIN;
ALTER TABLE pos_refunds ADD COLUMN evidence_kind text,
  ADD COLUMN sepay_debit_id text REFERENCES sepay_transactions(id),
  ADD CONSTRAINT chk_pos_refund_evidence CHECK (
    (evidence_kind IS NULL AND sepay_debit_id IS NULL) OR
    (method = 'transfer' AND evidence_kind IS NOT NULL AND
      ((evidence_kind = 'external' AND sepay_debit_id IS NULL) OR
       (evidence_kind = 'sepay' AND sepay_debit_id IS NOT NULL))));
CREATE TABLE refund_debit_claims (
  debit_id text PRIMARY KEY REFERENCES sepay_transactions(id),
  web_link_id text UNIQUE REFERENCES sepay_web_refunds(id),
  pos_refund_id text UNIQUE REFERENCES pos_refunds(id),
  CHECK (num_nonnulls(web_link_id,pos_refund_id) = 1)
);
ALTER TABLE refund_debit_claims ENABLE ROW LEVEL SECURITY;

-- Preserve every original refund. A Manager can document a finding for one bank debit only.
CREATE TABLE refund_debit_reviews (
  debit_id text PRIMARY KEY REFERENCES sepay_transactions(id),
  decision text NOT NULL CHECK (decision IN ('available','already_used')),
  evidence text NOT NULL CHECK (length(trim(evidence)) BETWEEN 1 AND 500),
  reviewed_by text NOT NULL REFERENCES staff_members(id),
  reviewed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE refund_debit_reviews ENABLE ROW LEVEL SECURITY;

-- This candidate follows an unreleased migration. Existing active web links require a
-- separate verified import before enabling shared ownership.
LOCK TABLE sepay_web_refunds IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT FROM sepay_web_refunds WHERE voided_at IS NULL) THEN
    RAISE EXCEPTION 'Review existing web refund links before activation';
  END IF;
END $$;

CREATE FUNCTION synchronize_refund_debit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  debit text;
  web_link text;
  pos_refund text;
BEGIN
  IF TG_TABLE_NAME = 'pos_refunds' THEN
    IF TG_OP = 'INSERT' AND NEW.method = 'transfer' AND NEW.evidence_kind IS NULL THEN
      RAISE EXCEPTION 'Transfer refund requires explicit evidence kind';
    END IF;
    IF TG_OP = 'UPDATE' AND (NEW.evidence_kind, NEW.sepay_debit_id, NEW.amount, NEW.method)
       IS DISTINCT FROM (OLD.evidence_kind, OLD.sepay_debit_id, OLD.amount, OLD.method) THEN
      RAISE EXCEPTION 'Correct a refund with a new record';
    END IF;
    debit := NEW.sepay_debit_id;
    pos_refund := NEW.id;
  ELSE
    debit := NEW.debit_id;
    web_link := NEW.id;
  END IF;
  IF debit IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT FROM sepay_transactions WHERE id=debit AND transfer_type='out' AND amount=NEW.amount) THEN
      RAISE EXCEPTION 'Invalid outgoing refund evidence';
    END IF;
    IF EXISTS (SELECT FROM refund_debit_reviews WHERE debit_id=debit AND decision='already_used') OR
       (EXISTS (SELECT FROM pos_refunds WHERE method='transfer' AND evidence_kind IS NULL AND voided_at IS NULL) AND
        NOT EXISTS (SELECT FROM refund_debit_reviews WHERE debit_id=debit AND decision='available')) THEN
      RAISE EXCEPTION 'Legacy evidence requires manual review';
    END IF;
    INSERT INTO refund_debit_claims(debit_id,web_link_id,pos_refund_id) VALUES(debit,web_link,pos_refund);
  ELSIF OLD.voided_at IS NULL AND NEW.voided_at IS NOT NULL THEN
    DELETE FROM refund_debit_claims WHERE debit_id=debit AND (web_link_id=web_link OR pos_refund_id=pos_refund);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pos_refund_claim AFTER INSERT OR UPDATE ON pos_refunds FOR EACH ROW EXECUTE FUNCTION synchronize_refund_debit();
CREATE TRIGGER web_refund_claim AFTER INSERT OR UPDATE ON sepay_web_refunds FOR EACH ROW EXECUTE FUNCTION synchronize_refund_debit();
COMMIT;
