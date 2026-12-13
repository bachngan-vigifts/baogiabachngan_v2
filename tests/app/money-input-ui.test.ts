import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ui = join(import.meta.dirname, '../../trial-ui'), read = (f: string) => readFileSync(join(ui, f), 'utf8');

test('ô tiền tự có dấu chấm được bật cho toàn app, ô gốc vẫn giữ số chưa định dạng', () => {
  assert.match(read('app.js'), /import \{ initMoneyInputs \} from '\.\/money-input\.js';[\s\S]*initMoneyInputs\(\);/);
  const m = read('money-input.js');
  assert.match(m, /PROTO\.set\.call\(input, raw === '-' \? '' : raw\)/, 'ô gốc nhận số chưa định dạng');
  assert.match(m, /step === 'any'/, 'ô cho phép số lẻ không tự chấm');
  assert.match(m, /if \(\/%\|phần trăm\|tỷ lệ\/i\.test\(text\)\) return false;/, 'ô % không phải ô tiền');
});

test('ô tiền kiểu chữ được đánh dấu rõ data-money="1"', () => {
  assert.match(read('product-admin.js'), /name="price:\$\{esc\(p\.id\)\}" data-money="0"/, 'giá sản phẩm giữ dấu để kiểm phần lẻ trước khi lưu');
  assert.equal((read('store-reports.js').match(/data-money="1"/g) || []).length, 4);
  assert.match(read('weekly-reports.js'), /name="nextTarget" data-money="1"/);
});

test('các ô tiền còn sót đã bật data-money="1": phiếu thu, phí giao, cước, giới hạn công nợ, đợt trả NCC, HĐ kế toán', () => {
  const html = read('index.html');
  for (const re of [/<input name="amount" inputmode="numeric" data-money="1" required>/, /<input name="shippingFee" inputmode="numeric" data-money="1">/,
    /<input id="ship-rate" type="number" min="0" step="any" inputmode="decimal" data-money="1" data-money-decimal="1">/, /<input id="ship-extra" type="number" min="0" step="any" inputmode="decimal" data-money="1" data-money-decimal="1">/]) assert.match(html, re);
  // Code vẫn đọc ô gốc qua parseNum / Number(): giá trị gửi lên là số chưa định dạng như trước.
  assert.match(read('app.js'), /amount: parseNum\(f\.amount\.value\)/);
  assert.match(read('app.js'), /shippingFee: parseNum\(f\.shippingFee\.value\) \|\| 0/);
  assert.match(read('customer-form-fields.js'), /if \(name === 'creditLimit'\) input\.setAttribute\('data-money', '1'\);/);
  assert.match(read('purchases.js'), /placeholder: 'Số tiền' \}\), dd = input\('date', s\.dueDate \|\| ''\); a\.dataset\.money = '1';/);
  assert.match(read('accounting.js'), /key === "netValue" \? ' data-money="1" data-money-decimal="integer"' : ""/);
  // Ô % (cọc theo %, CK %) không bật.
  assert.doesNotMatch(html, /name="depositRate"[^>]*data-money/);
});

test('popup Duyệt đơn: ô Đơn giá nhập và Chi phí in/khắc có dấu chấm, giữ số lẻ; ô CK % không bật', () => {
  const js = read('approval-preflight.js');
  assert.match(js, /const moneyAttrs='data-money="1" data-money-decimal="1"';/);
  assert.match(js, /field\('purchase-'\+index,'Đơn giá nhập dòng '\+\(index\+1\),cost,moneyAttrs\+' required'/);
  assert.match(js, /field\('printing-total','Tổng chi phí in \/ khắc cả đơn',doc\.printing\.totalCost,moneyAttrs\+' required'\)/);
  assert.match(js, /r\.printing\?\.unitPrice,moneyAttrs\+' required'\)/);
  assert.doesNotMatch(js, /field\('purchase-discount-'[^)]*moneyAttrs/, 'ô CK mua vào (%) không phải ô tiền');
  // Giá trị gửi lên vẫn đọc từ ô gốc như trước.
  assert.match(js, /value:Number\(result\[mode==='discount'\?'purchase-discount-'\+index:'purchase-'\+index\]\)/);
});

test('ô nhập, ô chọn, nút cùng hàng dùng chung chiều cao (PC 42px, điện thoại 44px), nạp sau cùng', () => {
  const html = read('index.html'), css = read('control-sizes.css');
  const links = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map(m => m[1]);
  assert.equal(links.at(-1), 'control-sizes.css');
  assert.match(css, /:root \{ --ctl-h: 42px; \}/);
  assert.match(css, /@media \(max-width: 850px\) \{ :root \{ --ctl-h: 44px; \} \}/);
  assert.match(css, /not\(table \*/, 'không đụng ô trong bảng');
});
