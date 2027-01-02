// 01/2027: báo giá hiện đơn giá và thành tiền 2 số lẻ nhưng DB giữ nhiều số lẻ hơn (vd giá quy từ giá đã gồm VAT),
// nên đơn hàng / HĐKT / Sapo nhân lại ra số lệch vài đồng. Nay đơn giá và thành tiền làm tròn 2 số lẻ ở một chỗ,
// lưu đúng như vậy, và mọi nơi dùng chung.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { after, discounted, lineAmount, money2, netPrice, totals } from '../../src/modules/quotes/domain/quote-math.ts';
import { cleanQuotation } from '../../src/modules/quotes/domain/quotation-schema.ts';
import { orderLinesFromQuote, orderTotals } from '../../src/modules/sales/domain/sales.ts';

test('money2 làm tròn theo số thập phân, giữ NaN để bước kiểm tra chặn', () => {
  assert.equal(money2(1.005), 1.01);
  assert.equal(money2(349648.148148), 349648.15);
  assert.equal(money2(0.004), 0);
  assert.equal(money2(-2.675), -2.68);
  assert.equal(money2(null), 0);
  assert.ok(Number.isNaN(money2('abc')));
});

test('giá quy từ giá đã gồm VAT lưu 2 số lẻ; đơn giá, thành tiền, tổng khớp với đơn hàng', () => {
  const price = netPrice(377620, 8, true);
  assert.equal(price, 349648.15);
  const data = cleanQuotation({ type: 'B2B', quoteNo: 'BG-R', date: '2027-01-02', customer: 'Khách', vat: 8,
    rows: [{ name: 'Bộ trà', qty: 7, price: 377620 / 1.08, discount: 3, printFee: 1234.5678 }] });
  const row = (data.rows as Record<string, number>[])[0]!;
  assert.equal(row.price, 349648.15);
  assert.equal(row.printFee, 1234.57);
  const doc = data as unknown as Parameters<typeof totals>[0];
  const r = doc.rows[0]!;
  assert.equal(discounted(r), 339158.71);
  assert.equal(after(r, doc), 340393.28);
  assert.equal(lineAmount(r, doc), 2382752.96);
  const [line] = orderLinesFromQuote(doc);
  assert.equal(line!.unitPrice, 340393.28);
  assert.equal(line!.amount, money2(line!.unitPrice * line!.qty));
  assert.equal(line!.amount, 2382752.96);
  const t = totals(doc), o = orderTotals(orderLinesFromQuote(doc));
  assert.equal(t.subtotal, 2382752.96);
  // Tổng thanh toán vẫn chốt về đồng, bằng đúng tổng trên báo giá làm tròn.
  assert.equal(o.total, Math.round(t.total));
  assert.equal(o.subtotal, Math.round(t.subtotal));
});

test('chiết khấu theo số tiền cũng lưu 2 số lẻ', () => {
  const data = cleanQuotation({ type: 'HRC', quoteNo: 'BG-R2', date: '2027-01-02', customer: 'Khách', vat: 10,
    rows: [{ name: 'Ly', qty: 3, price: 100.126, discount: 50.125, discountType: 'amount' }] });
  const row = (data.rows as Record<string, number>[])[0]!;
  assert.equal(row.price, 100.13);
  assert.equal(row.discount, 50.13);
});
