# #988 candidate: legal identity in new quote PDF exports

Base: fc362066493a5c4832e0c48ccc5fa4d7a4ebf54b.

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
Browser fixture invokes the PDF API directly, not the approved-quote download
button or real email delivery. No production documents, bank accounts or receipts
are modified. Previously issued files are not opened or rewritten.
