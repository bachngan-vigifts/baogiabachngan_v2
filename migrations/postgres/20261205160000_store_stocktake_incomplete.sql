ALTER TABLE store_reports DROP CONSTRAINT chk_store_reports_review,
  ADD CONSTRAINT chk_store_reports_review CHECK (
    review IN ('pending','ok','cash_error','order_error','gap_unreported','excused')
    OR (review = 'stocktake_incomplete' AND kind = 'stocktake' AND period >= '2026-11')
  );
