import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapSapoDoc, netUnitPrice } from '../../src/modules/integrations/domain/sapo-docs.ts';

test('giá nhập Sapo = đơn giá chưa VAT đã trừ chiết khấu dòng (% hoặc số tiền) và chiết khấu đơn phân bổ', () => {
  // Số liệu đúng dạng Sapo trả (đã đối chiếu thuế dòng: 8% × phần còn lại).
  assert.equal(netUnitPrice({ price: 70000, quantity: 60, tax_included: false, excluded_tax_price: 70000,
    applied_discount: { value: 25, amount: 1050000, value_type: 'percentage' }, discount_allocation: 0, excluded_discount_allocation: 0 }, 60), 52500);
  assert.equal(netUnitPrice({ price: 13000, tax_included: false, excluded_tax_price: 13000,
    applied_discount: { value: 1035, amount: 103500, value_type: 'fixed_amount' }, discount_allocation: 0, excluded_discount_allocation: 0 }, 100), 11965);
  assert.equal(netUnitPrice({ price: 83000, tax_included: false, excluded_tax_price: 83000, applied_discount: null,
    discount_allocation: 174300, excluded_discount_allocation: 174300 }, 10), 65570);
  // Giá đã gồm thuế: lấy giá chưa VAT và phần phân bổ chưa VAT.
  assert.equal(netUnitPrice({ price: 1705000, tax_included: true, excluded_tax_price: 1550000, applied_discount: null,
    discount_allocation: 1295800, excluded_discount_allocation: 1178000 }, 4), 1255500);
  // Chiết khấu dòng trên giá gồm thuế: quy về chưa VAT theo tỷ lệ giá.
  assert.equal(netUnitPrice({ price: 110000, tax_included: true, excluded_tax_price: 100000, applied_discount: { amount: 22000 } }, 2), 90000);
});
test('dòng không có trường chiết khấu / giá chưa VAT giữ cách đọc cũ; chiết khấu không làm giá âm', () => {
  assert.equal(netUnitPrice({ price: 50000 }, 3), 50000);
  assert.equal(netUnitPrice({ cost_price: 1200 }, 1), 1200);
  assert.equal(netUnitPrice({}, 1), null);
  assert.equal(netUnitPrice({ price: 1000, excluded_tax_price: 1000, applied_discount: { amount: 5000 } }, 1), 0);
});
test('mapSapoDoc dùng đơn giá thực cho dòng và tổng chứng từ khi Sapo không gửi tổng', () => {
  const doc = mapSapoDoc('purchase_order', { id: 9, code: 'PO9', line_items: [
    { sku: 'A', quantity: 60, price: 70000, excluded_tax_price: 70000, tax_included: false, applied_discount: { amount: 1050000, value_type: 'percentage', value: 25 } },
  ] })!;
  assert.equal(doc.lines[0]!.price, 52500);
  assert.equal(doc.totalAmount, 3150000);
});
