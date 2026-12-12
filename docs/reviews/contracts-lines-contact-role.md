# HĐKT product rows and customer representative title

Candidate base: `2691d04e97a90f913f28e429dbcc3ae95698172f` (main). Separate from draft PR #989.

## Reproduced causes and scope

- Order detail returns ordered `sales_order_lines`; `contract-ui` maps each line to an item without merging duplicate SKUs. The DOCX builder previously detected the repeating row with a raw substring. A valid Word template that splits `Related Chi tiết đơn hàngs` across formatting runs fails that check. Remaining placeholders are stripped later, leaving an empty product row while independent total/VAT placeholders still fill. Both legal entities reproduce with a locally modified template. The new detection uses the existing split-run-aware token matcher. A populated contract with no recognized repeat row fails explicitly instead of producing blank details.
- The CRM adapter now distinguishes missing detail data from an actual empty line list and blocks document preview/export for both. It does not invent rows from totals or guess a replacement order.
- `contractDetails` previously initialized the representative title to an empty string. Authorized order detail now supplies only ID/name/title of contacts belonging to the same customer, only for an unsigned draft contract. An exact, unique normalized representative name can seed the title. Duplicate names need an explicit directory selection; no arbitrary first contact or company-B title is used.
- The draft form has a directory selector. Selecting a person deliberately sets that person's name/title/honorific. Subsequent typed name changes refresh only an automatically supplied title. Manually edited or deliberately cleared titles are preserved, including save/reopen. Saved details always override defaults. Signed records never rehydrate from today's contact directory; no historical files, template assets, money, tax or database schema are rewritten.

## Verification

- `tests/app/contract-lines-contact.test.ts`: split-run templates, two same-SKU lines, missing loop rejection, draft customer scope, foreign customer exclusion, signed isolation, ambiguous names, overrides and intentional clears.
- Existing document, representative, product-table, loader, quote-terms and architecture regressions.
- `scripts/testing/contracts-lines-contact.mjs`: real local CRM router/PGlite and actual `openContractDocs` entry via button on the contract route. Chromium 390/1280, BN/VG, draft/signed (eight combinations). Checks preview text, actual downloaded DOCX and three-file ZIP, title selection/manual/clear/save/reopen, missing versus empty lines and unchanged order subtotal/tax/total and each line's numbers. All external browser requests blocked; synthetic customers only.
- Print/PDF coverage clicks the real In/Lưu PDF button with `window.print` observed, then renders that preview HTML to PDF using headless Chromium. Native OS print-dialog/save settings and visual pagination in Microsoft Word were not verified.

The exact source/template of the reported production contract was not read or downloaded, so the split-run case is a demonstrated cause, not proof that it is the only cause of that particular screenshot. Existing API source/range restrictions remain; this patch does not repair historical records or broaden customer data access. No PR creation, migration, production query/write, merge or deployment.

## Follow-up: reordered source descriptions

Follow-up base: `65f9ef6c27b7096731dd5fcaed54fa32eb6a2103`.

The CRM adapter used `quoteRows[i]` for bundle, printing and packaging notes while using order lines for product names and amounts. This could attach another product's notes after reordering. Order lines do not persist the originating quotation row ID, so the fix does not invent an ID or infer identity from position, price or quantity. It matches the complete SKU/name/unit tuple. If multiple matching source rows have different descriptions, or no identity matches while the source has descriptions, preview and new exports stop with an explicit reconciliation message. Multiple equivalent source rows are usable only when all three description fields are identical.

No saved contract details, paragraph overrides, signed snapshots, template assets, money or tax are rewritten. Ambiguous historical contracts require source reconciliation before generating a new preview/Word/PDF; this change cannot reconstruct missing historical lineage. Previously issued files remain unchanged. No migration is included.

Additional verification:
- Unit cases cover reversed same-SKU rows with distinct full identities, equal SKU/name/unit/quantity/price with conflicting notes and no source IDs, unmatched identity, identical descriptions and standalone orders without quotation notes.
- The Chromium fixture now opens the real contract document dialog with reversed synthetic source rows, checks association within individual preview and downloaded Word table rows, clicks In/Lưu PDF and renders the same preview as a headless PDF. Ambiguous legacy rows block preview/print and both Word/ZIP download actions. All eight BN/VG × draft/signed × 390/1280 combinations exercise this path.
- Native OS print dialog, Microsoft Word pagination and the reported production document remain unverified, as above. Full PR CI and independent exact-SHA review are still required before merge.

## Follow-up: manual quotation rows

Follow-up base: `573a2423b6f38ca731839f97df0b2e1cdf24488c`; main verified at `04a2e15307be4322828bf055586d4d72dbaaa3e2`.

Order creation uses `quoteStockSku`, which clears the inventory SKU for an explicitly manual row even when a legacy quote retains one. Description matching now imports that same domain helper from the generated browser bundle instead of comparing the raw quote SKU. The name/unit identity and conflicting-description guard remain; there is no positional fallback. `manualDescription` is passed as the renderer's existing `description` field and participates in ambiguity detection, preserving Mô tả phụ without changing numeric fields or saved overrides.

The unit fixture builds order lines with the real `orderLinesFromQuote` function. It covers one manual row, manual plus catalog, reversed distinguishable manual rows, and conflicting duplicate manual rows. The Chromium fixture repeats these cases on signed BN/VG contracts at 390/1280, checking preview, actual DOCX download, In/Lưu PDF and headless PDF output, unchanged title and totals. Previous duplicate-SKU and ambiguity scenarios remain in the same run. The production contract and native Microsoft Word/OS printing are still outside this local verification.
