import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const ui=readFileSync(new URL('../../trial-ui/purchase-returns.js',import.meta.url),'utf8');
const dialog=ui.slice(ui.indexOf('export function openGoodsReturn'),ui.indexOf('export function openSupplierRefund'));

test('Trả hàng: mục "NCC đã hoàn tiền" chỉ khi có quyền thanh toán và chế độ giảm công nợ, phải xác nhận tiền đã về',()=>{
 assert.match(dialog,/refundBox\.hidden=!order\.canRefund\|\|mode\.value!=='credit';/);
 assert.match(dialog,/refundFields\.hidden=true;/,'mặc định không tích');
 assert.match(dialog,/!order\.canRefund\|\|mode\.value!=='credit'\|\|!refundOn\.checked\?null:/);
 assert.match(dialog,/!refund\.confirmReceived/);
 // Đi qua bản xem trước (hạn mức sau trả do máy chủ kiểm) rồi mới ghi sổ cùng payload.
 assert.match(dialog,/if\(refund\)payload\.refund=refund;/);
 assert.match(dialog,/returns\/preview`,'POST',payload\)/);
 assert.ok(!dialog.includes('/refunds`'),'không gọi API hoàn riêng trong màn trả hàng');
});
