# Sale-only noninventory fulfilment at KHO VIGIFTS

Base: 8d13c232 (main). No migration or production writes.

Only approved source quotations with `template=sale`, `type=B2B`, CRM channel, and the order's exact selected active stock warehouse named KHO VIGIFTS qualify. Missing quotation/product, other templates, POS/web, or other warehouses do not. Minh Long, Ly’s/LYS, Healthy Cook, Lock/Lock&Lock aliases are protected after punctuation/accent folding. Only active, approved catalogue records with an explicit non-placeholder brand outside the protected groups qualify. Blank/unclassified brands remain managed regardless of product name; product names and client brand inputs never grant exemption. Existing legacy approval debits retain the original stock path.

At confirmation the server resolves eligibility and atomically writes an audit snapshot per packing line (line ID, order-line ID, SKU, quantity, warehouse, quote). Only managed rows enter stock availability checks and stock moves. No global negative-stock override. Packing photos, warehouse selection, staff permission, order state and duplicate-confirmation protections remain. Confirmed snapshot evidence permits dispatch/completion without pretending there was a stock debit; changes in catalogue brand after packing do not rewrite the snapshot. Cancellation reverses only real moves.

The packing request and confirmation views label exempt lines. Quantity adjustment for a confirmed exempt slip is disabled and rejected server-side: the existing adjustment path assumes every SKU has ledger debits. Restocking exempt returned lines is also rejected rather than creating saleable stock from an issue that never debited stock. These operations need a separate reconciliation flow, not a hidden stock adjustment. Existing managed quantity-adjustment and return flows remain unchanged.

Validation: local PGlite real API fixtures cover eligibility/brands, permissions, repeated/concurrent confirmation, mixed managed/exempt rollback, cancelled orders with no phantom stock, durable proof after brand changes, fulfilment, and return-restock refusal. Existing warehouse, held-stock, architecture and CRM-return regressions run. Chromium uses the actual CRM order packing request and packing-confirmation screens at 390/1440, fake image upload, real local API, and verifies no stock move after success. All external requests blocked. No live order was cancelled, recreated, packed or otherwise modified.

Limitations: PGlite concurrent requests are not a two-connection PostgreSQL concurrency proof. Independent review and CI are required before release. No migration is needed; eligibility evidence uses the existing immutable application audit history, not client input or a free-text note.

## API compatibility follow-up

Review base: `85b50a30e2ded2b46ec109d0cfa286505f26f5e8`. Original PR head `d20c0990e04fdb6783118d8c4605a2959895ab25` was cherry-picked unchanged (range-diff `=`), then the response shape was repaired. Both stockAvailability and packing detail omit stockExempt for managed rows; only exempt rows contain stockExempt:true. UI consumers use truthiness and need no false value. No ledger, eligibility or authorization rule changes.

The existing packing-own-hold-stock assertion remains untouched, including exact 542 on-hand/available values. Added strict response assertions for ordinary templates, four protected brand groups, and mixed managed/exempt lines; confirmed exempt details retain true. Re-ran exemption/unknown SKU/other warehouse/POS, rollback, concurrent/repeated confirmation, cancellation, audit and CRM-return regressions, plus real local Chromium request/confirmation on 390/1440. No changes to the #1009 branch or manual CI reruns; this candidate is for independent review only.

## Mixed-order return regression

Base: `9d8b1b8cc1988dbd1bd1efbf1c190c59d255e282`. Test-only follow-up, no policy change.

A single confirmed mixed slip issues 10 managed LOCK units (balance 10 → 0) and fulfils 27 exempt GIFT units without stock moves. Returning only 1 LOCK unit through create → approve → receive succeeds (balance 0 → 1); replay receive returns replayed:true, retains exactly one customer_return move and never creates a GIFT balance/move.

A pending request with both LOCK and GIFT marked restock is permitted by the existing request-creation workflow. Both approve and finalize (including repeated finalize) reject with HTTP 409 / RETURN_STOCK_EXEMPT. Exact before/after snapshots verify no mutation of stock balances/moves, return header/lines, customer payments, order header/lines or audit entries. The request remains pending, unapproved/unreceived with zero received/restock quantities. Thus no managed line is partially restocked. No new restriction on draft request creation was introduced to make the test pass.

Validation: all six sale-stock-exemption API tests pass on local PGlite. No browser rerun was needed for this test-only change; native PostgreSQL concurrency and production documents remain untested.


## Fail-closed catalogue classification follow-up

Base: f9cd0237fc46838983f62c6874c23f3f2e2143b0. No schema change. Catalogue products have no inventory-exemption flag or verified brand registry; the existing approved server-side catalogue brand is the classification authority. The rule requires an active approved product and a named brand, rejecting empty/unknown/unclassified/generic placeholders (including OEM and generic gift labels). The positive fixture is an approved Thiên Long gift, not a blank-brand product. Protected aliases follow the existing portal/purchase groups, including Minh Long I, Minh Long–LYS and Sứ dưỡng sinh. No inference from a product name or client-supplied flag/brand.

Limits: this validates stored catalogue classification, not the manufacturer's real-world identity; incorrect named brands in an approved catalogue cannot be independently authenticated by this code. No catalogue entries were changed outside synthetic fixtures. Legacy packing evidence is preserved rather than rewritten. No migration, production access, PR update or deployment.

Regression additions: empty/placeholder brand with zero stock returns STOCK_SHORT even when client sends an exempt flag/other brand; sufficient stock debits 27 of 30 once, replay does not debit again; protected normalized aliases, inactive/pending products, and positively classified gifts. Existing exact 542 availability and mixed-return atomicity assertions remain intact. Chromium fixture checks the unclassified shortage on both viewport sizes before restoring an approved gift classification and confirming through the real packing screen.

Validation result: 17/17 focused API tests passed (sale-stock-exemption, packing-own-hold-stock, crm-returns, stock-held-guard), `npm run typecheck` passed, and local Chromium 390px/1440px request/confirm fixture passed including unclassified shortage. No real PostgreSQL multi-connection or production validation in this follow-up.

## Review blocker: no positive exemption authority (supersedes previous follow-up)

Reviewed base/code head: 87c020a625a7be4943f4a53b922254f1705854a1. **NOT SAFE TO MERGE.** The previous inference that an approved named brand proves exemption is withdrawn. This follow-up records investigation only, not a complete fix or successful acceptance test.

Evidence from code:
- `src/modules/catalog/schema.ts`: product brand/category/collection are free text. No stock-management classification or reference to a verified brand registry.
- `src/modules/catalog/api/product-admin.ts`: product creation/update accepts a free-text brand; approval activates a product, not its inventory exemption.
- `src/modules/catalog/api/routes.ts`: `/product-brands` groups existing product strings (not an authoritative registry); catalogue import marks rows approved without validating brand identity.
- `src/modules/catalog/domain/catalogue-data.ts`: separate catalogue-library brand/category are likewise free text.
- Portal and purchase scope positively recognize the protected four groups; those rules do not classify any other brand as inventory-exempt. Supplier sale-admin brand is limited to Minh Long/Lock and provides no positive outside-group classification.

Synthetic real-router/PGlite diagnostic on the code head: active approved GIFT, name `Bình giữ nhiệt 500 ml`, quantity 27, stock zero. `Chưa xác định`, uppercase/space and hyphen variants, `Không xác định`, slash variant, `OEM/khác`, and `OEM - khác` all incorrectly return exempt=true. `n/a`, `N.A.`, punctuation-only and numeric-only strings return false. The actual packing availability returned stockExempt=true/onHand=0/available=0 and confirmation returned HTTP 200 for `Chưa xác định`. This confirms the blocker; appending more negative labels would not establish positive authority.

No application code, existing regression assertions, eligibility fixtures or historical exemption proofs changed in this investigation. The previous 17 passing tests are not evidence this blocker is fixed; the additional diagnostic disproves completeness. No UI claim, new CI run, production data read/write, migration, PR update or deployment.

Decision required before implementing a safe positive rule:
1. Recommended: explicitly approve exemption per SKU, scoped only to Sale at KHO VIGIFTS, with Manager authorization/audit and a trusted classification excluding the four protected groups; unknown classifications remain managed. This is a proposed design, not a new flag or migration implemented here.
2. Alternatively: business supplies/approves a governed brand classification source defining outside-group eligibility and protected aliases. Free-text product brand remains insufficient. Do not invent a permitted-brand list from samples.

Until that decision and implementation are reviewed, retain the normal stock checks in the deployed system and do not release #1009. Automatically exempting all nonmatching brand strings or replacing them on production is not an acceptable workaround. The existing 542-stock, correct Sale/warehouse, protected-brand, mixed-slip and mixed-return tests remain unchanged for the eventual candidate.
