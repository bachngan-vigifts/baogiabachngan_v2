# PR 978: account mapping blocker

Base: 52f521ec703075b43fc63a527f96aabb59d071c6.

The order schema has no selected receiving-account ID. Contract records have legalEntity, paymentMethod (free text), and document JSON; no validated selected bank-account reference. Quotation terms include bank text but do not provide an authoritative account selection/mapping. POS registers carry bank code/account/name, but are not a selected receiving account for CRM orders. SePay entity/account defaults are not evidence that an order selected that account.

Do not merge this candidate as a completed QR feature. It removes inferred/hardcoded accounts and makes the endpoint return QR_ACCOUNT_MAPPING_REQUIRED after existing order access checks. No QR URL is emitted. The existing PR branch is untouched.

Required before enabling: identify or add an authoritative bank-account configuration (bank code, account, holder, legal entity, active status) and a persisted selected account on the document; establish how existing documents obtain that selection. Reject absent, ambiguous, inactive, cross-entity or contradictory selection. This candidate adds no migration and invents no such mapping.

UI lifecycle is independently prepared: screen expires after at most 30 seconds measured from request start, hides QR when backgrounded, clears on close, and requires reopen/fresh fetch. Static QR screenshots/copies cannot be revoked; the UI says so. There is no share action.

Verification limits: API fixture verifies fail-closed access and no writes. PC/mobile fixture uses explicitly fake account and image, verifies expiration and changed amount on reopen. Alternate-account/entity mismatch, held-cash calculation, and actual bank QR payload cannot be verified end-to-end until authoritative account mapping is implemented. Do not treat synthetic UI payload as proof of bank selection correctness.
