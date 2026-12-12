# #988 candidate: legal identity in new quote PDF exports

Alias-parser follow-up base: 271ff16f7b5fe7b166ac322a51c352ecfcae50f3.

Existing business mapping retained: VIGIFTS → VG, B2B (including Sale) → BN.
`quote-seller-identity.js` is the shared identity source for notes and PDF headers.
New B2B/VIGIFTS/Sale PDFs use a neutral vector header with legal name and tax ID
in the existing embedded Vietnamese fonts. Product/table geometry is retained.
Caller-supplied letterhead images cannot override these headers.

Every new EditableQuotePdf export validates labelled payment owners and labelled
seller identity; the canvas print fallback validates as well. Sale's exported
buildSalePdf/salePdfBytes API delegates to this check. This repository has no
HTTP quote-PDF generation endpoint: the quote HTTP API saves/reads documents;
PDF generation is client-side. No claim of a new server-side PDF guard is made.

Only explicit payment labels are examined (including the legacy `Tài khoản:
CÔNG TY...`). Customer prose is not searched. Unknown owners are not certified.
Warnings contain neither account numbers nor the entered owner name. No bypass
checkbox is offered. Custom owner fields and their accompanying bank account
are never silently rewritten. Existing stored notes/PDFs/email are not migrated.
Old inconsistent labelled notes must be reviewed before a fresh PDF export.

## Shared-account confirmation proposal (not implemented)

An authorized administrator must configure a bank account's stable ID, legal
owner, permitted selling entities, verification evidence, verifier and timestamp.
Export should resolve that record server-side and bind authorization to the
quote revision and chosen account. A free-text owner or a click-through warning
cannot substitute for this configuration. This candidate has no trusted shared
account registry and deliberately does not permit such exceptions.

## Local validation

- `npm run typecheck`; `npm run ui:build`.
- `node --import tsx --test tests/app/quote-seller-notes.test.ts tests/app/sale-quote-export.test.ts`.
- `PLAYWRIGHT_MODULE=/opt/codex/cua_node/lib/node_modules/playwright/index.mjs node --import tsx scripts/testing/quote-seller-identity.mjs`.

Fixtures use PGlite and local Chromium at 390/1280 px, save/reopen VIGIFTS, Sale
and B2B, retain manual bank notes and invoke the PDF entry point. PDF unit tests
extract real generated PDF text, verify legal names/tax IDs, pagination, private
field exclusion, totals, and reject conflicting owner fields and canvas fallback.
Browser fixture clicks the real In nhanh and PDF download buttons after save/reload,
checks the printed DOM and downloaded PDF text, and checks both buttons reject
conflicting owners/known foreign account numbers. Only window.print is intercepted
to count print attempts; application click handlers and PDF generation are real.
No OS print dialog or real email delivery is tested. No production documents, bank accounts or receipts
are modified. Previously issued files are not opened or rewritten.

## Provenance follow-up

A bank number matching a default is not proof it was generated. This candidate
never replaces any existing account-number line, including on a fresh template
switch. New default notes still originate from the selected template. If switching
leaves a known account of the other entity, all UI print/export actions require
review before proceeding. Stored custom/legacy numbers survive reload unchanged.
This conservative behavior needs no schema/provenance migration. In nhanh now
uses the same legal identity source and preflight as PDF, including Sale.

## Payment-label separators

Inline owner labels after a comma, semicolon or pipe are recognized only within
a line starting with a supported payment label (`Số tài khoản`, `STK`,
`Tài khoản`, or an owner label); customer prose is never scanned.
Tests cover each separator and newline, allow matching owners, and ignore customer
prose containing an owner label or company name. Chromium fixtures now save a
valid comma-separated account/owner, approve and reopen it, then click In nhanh
and PDF download; they repeat with a foreign owner and verify both are blocked.

## Shared alias parser

One account-label list and one owner-label list drive both field boundaries and
field classification. Each supported account alias therefore receives the same
owner checks; multiple labelled fields on a payment line are all validated.
`tests/helpers/quote-payment-cases.mjs` supplies the same 3 × 4 alias/separator
cases to unit tests and Chromium. Unit tests also cover all four owner labels.
Run the real-click matrix with `PAYMENT_ALIAS_MATRIX=1` and the existing browser
command above: 12 cases at each viewport, save/approve/reopen, successful print
and PDF for matching owners plus irrelevant customer prose, then blocked print
and PDF for foreign owners, with original account text preserved.
