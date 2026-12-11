# Lalamove #1000 review candidate

Base: `127e2ce0` (PR #1000). This candidate is separate; do not deploy before review and migration approval.

## Operational boundary

New bookings use `delivery_trip_booking_intents`, not POST `/delivery-trips`. Preparation and pending/rejected/unknown outcomes never create a trip, allocate a delivery fee, move a delivery date or notify its owner. Sandbox confirmations/refreshes remain in that isolated table. Existing legacy sandbox bookings also cannot finish or update a real trip; the active index is separated by environment.

Confirmed production response is saved durably first. A short transaction then validates the plan snapshot again, creates one real trip and booking, writes delivery dates/fees, and marks the intent applied. Replay returns the same trip without placing or applying again. Owner notifications use the existing post-commit, deduplicated mechanism. No provider call runs inside a DB transaction.

All trip create/edit/status operations and reservation use the same short planning advisory lock. Saved-trip reservation also locks the trip row and compares status, revision and ordered stop rows after the remote quote. A pending/unknown/confirmed-unapplied production intent reserves its referenced stops against ordinary trip planning.

Tip is explicitly disabled at the server (409 before provider access), with its UI action removed. It remains disabled until durable per-operation semantics are designed and tested.

## Migration required

`migrations/postgres/20261211160000_delivery_trip_booking_intents.sql` adds the isolated table with RLS and service-role-only access, and recreates the existing active-booking index on `(trip_id, env)` instead of `trip_id`. No historical rows are rewritten. Run migration before the candidate API/UI; none was run on production. Fixture migrations were executed only in disposable local databases.

## Reconciliation and limits

The Xếp xe page lists separate booking requests, their environment, request ID, quotation ID, provider order ID when known, status, and provider tracking link. Metadata sent to the provider includes `bookingRequestId` (saved-trip flow retains `tripNo`). Unknown outcomes never unlock after a timeout. Refresh without an order ID preserves the unknown state; users must compare provider order history/support using these identifiers. This candidate does not add an operator override to declare "not booked" or attach an externally recovered order ID. That must not be done by guessing.

If a production booking was confirmed but the referenced document changes outside the trip-planning subsystem before finalization, the confirmed intent is retained for reconciliation; no conflicting plan is silently applied. Existing source-document edits use their own workflows; this candidate does not lock every source subsystem across a provider request. Provider wallet, production credentials, real geocoder/map, real vehicle dispatch and real notifications were not exercised.

## Validation

- API fixtures: sandbox success/rejection/unknown/completed leave operational trips, deliveries (dates/fees/carrier), and notifications identical; production applies once and rejects replay; uncertain refs remain reserved.
- Saved-trip fixtures: cancel, revision edit and replacement stops while quote awaits; pending reservation prevents duplicate requests; legacy sandbox completion; tip replay rejected before provider calls.
- Real local PostgreSQL 17 on loopback, independent connections: shared edit lock observed through `pg_stat_activity` before releasing it, then stale booking rejected without provider order. Runs use disposable test databases through `TEST_PG_URL`.
- Chromium 1440px / 390px: actual Xếp xe → create dialog → Lalamove → contacts → submit path, zero raw trip-create calls, isolated intent creation, retry/contact preservation, stale quotation and stale geocode responses. External browser requests are blocked; API fixtures inject fake geocoders and carrier responses.
- Typecheck, UI build, trip planning, warehouse place and Lalamove quotation/booking regressions.
