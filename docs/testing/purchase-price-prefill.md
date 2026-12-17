# Purchase price suggestions for linked products

Supplier approval reads catalogue prices in batches of up to 100 SKUs. It prefers the retail list price and then the VAT-inclusive retail reference converted to pre-tax cost. If only a verified net purchase cost is available, the discount stays at zero and the brand suggestion is disabled until a pre-discount price is entered.

In supplier approval only, both `Healthy Cook` and `Healthycook` suggest 25%. A saved price or discount (including 0% and 15%) stays intact unless the reviewer explicitly changes it. Quotation defaults remain at 15% for this brand. No catalogue prices or stored quotes are updated.

The form's `Giá mua` is a unit reference **before purchase discount and before VAT**. Net unit acquisition cost is `price × (1 − purchaseDiscount/100)`, plus a separately recorded printing fee when applicable. `computeOrderTotals` applies VAT after the discount and printing fee; a supplier-confirmed discount takes precedence when present. These suggestions remain reviewable by the Manager and are distinct from confirmed supplier prices and recorded inventory costs.

## Verification

The Chromium fixture opens the local CRM at 1280px and 430px. Only the fixture order's price save and approval endpoints accept writes. For a pre-tax price of 1,000,000 and VAT of 8%, the expected total is 810,000 with 25% or 918,000 with the saved 15%. The saved 0% case explicitly clicks the suggestion. The test reloads after saving and reads the approved order back through the local API.

```sh
npm run ui:build
npm run typecheck
node --import tsx --test tests/app/purchase-price-prefill-ui.test.ts tests/app/purchase-discount-review.test.ts tests/app/purchase-order-number-ui.test.ts tests/app/quote-purchase-cost-ui.test.ts src/modules/quotes/domain/purchase-cost.test.ts src/modules/suppliers/domain/order-totals.test.ts tests/app/quick-create-from-link.test.ts tests/app/trial-ui.test.ts
PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node --import tsx scripts/testing/purchase-price-prefill.mjs
PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node --import tsx scripts/testing/purchase-price-review.mjs
```
