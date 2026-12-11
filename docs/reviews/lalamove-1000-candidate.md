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

## Terminal-state follow-up (base 72b1aa053b915efe3edae8735d730d7a1cd72a65)

- Materialization rereads the locked intent and verifies the stored order ID, environment and matching accepted statuses in both `booking` and `record`. A confirmed state alone is insufficient.
- Refresh uses the same planning lock and row lock before and after provider I/O. It durably marks lookup pending before releasing the lock for the network call, so apply cannot pass while lookup is unresolved. Only a verified response for the exact provider ID can clear the marker. Failure or a malformed response fails closed; a subsequent verified refresh is allowed, no timeout unlock.
- Refresh merges into the latest row instead of replacing it with the pre-network snapshot. Cancellation/rejection/expiry are absorbing; old active responses cannot resurrect them. Completed progress cannot regress to active progress. Both stored representations get the same status. A verified terminal response rejects an unapplied intent; an already applied intent keeps its trip identity and history.
- Provider confirmation persistence is also locked. If accepted response lacks a verifiable ID, or the local confirmation write fails, no materialization or resend is allowed. The pending/unknown request and quotation ID remain durable; a known order ID is included in the reconciliation error. No manual-unlock endpoint was added.

Validation added: deferred confirmation then CANCELED/REJECTED/EXPIRED and replay; in-flight lookup versus apply; delayed active response after terminal; late terminal after apply; simultaneous success replays; wrong-order lookup; missing accepted order ID; local confirmation persistence failure injected with a PostgreSQL trigger. Test snapshots compare trips, delivery dates/fees/carriers and notifications. PostgreSQL tests use multiple local connections and fake carrier data; Chromium PC/mobile sandbox/production fixtures remain isolated from external services.

Rollout order remains **migration → API → UI**:
1. If upgrading from main, apply the previously supplied `20261211160000_delivery_trip_booking_intents.sql` after approval. This follow-up adds no migration and rewrites no historical rows.
2. Deploy the candidate API with terminal-state guards. Existing mismatched legacy `booking`/`record` statuses fail closed until verified refresh. Do not enable real booking against the prior API.
3. Deploy the candidate Xếp xe UI from the isolated-intent change. This follow-up uses the existing guidance display; safety is enforced at API/transaction level, not by the UI.

Limits: a cancellation learned only after local materialization does not retroactively delete a trip, reverse an expense or recall an already sent notice. It prevents another materialization and preserves identity/history for reconciliation. Missing provider IDs and uncertain persistence still require provider/support verification using request/quotation/order identifiers. No production migrations, wallet configuration, live requests, merges or deployments were performed.
