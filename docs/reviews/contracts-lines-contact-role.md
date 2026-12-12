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
