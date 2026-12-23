import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore browser module (pure helpers only)
import { normalizeCode, pickedValue, applyScan } from '../../trial-ui/pick-scan.js';

const rows = () => [
  { name: 'Bình', codes: ['LL-TUM-550NV'], qty: 3, current: 0 },
  { name: 'Túi', codes: ['TUI-K3', '8938505974194'], qty: 2, current: 2 },
];

test('Quét mã đóng gói: chuẩn hoá mã bỏ khoảng trắng, không phân biệt hoa thường', () => {
  assert.equal(normalizeCode(' ll-tum 550nv\t'), 'LL-TUM550NV');
  assert.equal(applyScan(rows(), '  ll-tum-550nv ').kind, 'added');
  assert.equal(applyScan(rows(), 'LL-TUM-550NV').row.name, 'Bình');
  assert.deepEqual(applyScan(rows(), '   '), { kind: 'empty' });
});

test('Quét mã đóng gói: mỗi lần +1 từ giá trị đang có trong ô', () => {
  assert.equal(pickedValue(''), 0); assert.equal(pickedValue('2'), 2); assert.equal(pickedValue('1,5'), 1.5); assert.equal(pickedValue('abc'), 0);
  const r = rows();
  for (const want of [1, 2, 3]) { const res = applyScan(r, 'LL-TUM-550NV'); assert.equal(res.kind, 'added'); assert.equal(res.value, want); r[0]!.current = res.value; }
});

test('Quét mã đóng gói: chặn vượt số cần lấy, báo mã lạ', () => {
  const full = applyScan(rows(), '8938505974194');
  assert.equal(full.kind, 'full'); assert.equal(full.row.name, 'Túi');
  // 2,5 cần lấy, đã 2: +1 sẽ vượt nên không cộng.
  assert.equal(applyScan([{ name: 'Vải', codes: ['V'], qty: 2.5, current: 2 }], 'v').kind, 'full');
  assert.deepEqual(applyScan(rows(), ' ABC-999 '), { kind: 'unknown', code: 'ABC-999' });
});

test('Quét mã đóng gói: cùng SKU tách nhiều dòng thì cộng vào dòng đầu còn thiếu', () => {
  const r = [{ name: 'A1', codes: ['A'], qty: 1, current: 1 }, { name: 'A2', codes: ['A'], qty: 2, current: 0 }];
  assert.equal(applyScan(r, 'a').row.name, 'A2');
});

test('Quét mã đóng gói: quét EAN (barcodes từ API) cộng vào đúng dòng, SKU vẫn khớp', () => {
  // Giống rowsOf: codes = [sku, ...line.barcodes].
  const line = (name: string, sku: string, barcodes: string[], qty: number) => ({ name, codes: [sku, ...barcodes], qty, current: 0 });
  const r = [line('Bình', 'LL-TUM-550NV', [], 2), line('Túi', 'TUI-K3', ['8938505974194', '0012345678905'], 3)];
  const res = applyScan(r, ' 8938505974194 ');
  assert.equal(res.kind, 'added'); assert.equal(res.row.name, 'Túi'); assert.equal(res.value, 1);
  r[1]!.current = res.value;
  assert.equal(applyScan(r, '0012345678905').value, 2);
  assert.equal(applyScan(r, 'tui-k3').row.name, 'Túi');
  assert.equal(r[0]!.current, 0, 'dòng khác không bị cộng');
});
