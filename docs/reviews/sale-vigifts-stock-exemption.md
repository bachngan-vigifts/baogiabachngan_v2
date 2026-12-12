# Sale-only noninventory fulfilment at KHO VIGIFTS

Base: 8d13c232 (main). No migration or production writes.

Only approved source quotations with `template=sale`, `type=B2B`, CRM channel, and the order's exact selected active stock warehouse named KHO VIGIFTS qualify. Missing quotation/product, other templates, POS/web, or other warehouses do not. Minh Long, Ly’s/LYS, Healthy Cook, Lock/Lock&Lock aliases are protected after punctuation/accent folding. A protected product name also prevents exemption when brand metadata is blank. Existing legacy approval debits retain the original stock path.

At confirmation the server resolves eligibility and atomically writes an audit snapshot per packing line (line ID, order-line ID, SKU, quantity, warehouse, quote). Only managed rows enter stock availability checks and stock moves. No global negative-stock override. Packing photos, warehouse selection, staff permission, order state and duplicate-confirmation protections remain. Confirmed snapshot evidence permits dispatch/completion without pretending there was a stock debit; changes in catalogue brand after packing do not rewrite the snapshot. Cancellation reverses only real moves.

The packing request and confirmation views label exempt lines. Quantity adjustment for a confirmed exempt slip is disabled and rejected server-side: the existing adjustment path assumes every SKU has ledger debits. Restocking exempt returned lines is also rejected rather than creating saleable stock from an issue that never debited stock. These operations need a separate reconciliation flow, not a hidden stock adjustment. Existing managed quantity-adjustment and return flows remain unchanged.

Validation: local PGlite real API fixtures cover eligibility/brands, permissions, repeated/concurrent confirmation, mixed managed/exempt rollback, cancelled orders with no phantom stock, durable proof after brand changes, fulfilment, and return-restock refusal. Existing warehouse, held-stock, architecture and CRM-return regressions run. Chromium uses the actual CRM order packing request and packing-confirmation screens at 390/1440, fake image upload, real local API, and verifies no stock move after success. All external requests blocked. No live order was cancelled, recreated, packed or otherwise modified.

Limitations: PGlite concurrent requests are not a two-connection PostgreSQL concurrency proof. Independent review and CI are required before release. No migration is needed; eligibility evidence uses the existing immutable application audit history, not client input or a free-text note.
