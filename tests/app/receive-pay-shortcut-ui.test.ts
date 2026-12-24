import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const ui=readFileSync(new URL('../../trial-ui/purchases.js',import.meta.url),'utf8');
const receive=ui.slice(ui.indexOf('function receiveForm('),ui.indexOf('function payForm('));
const pay=ui.slice(ui.indexOf('function payForm('),ui.indexOf('function payForm(')+1600);

test('Nhận hàng xong: chỉ người có quyền ghi thanh toán được hỏi ghi khoản trả; không tự ghi tiền',()=>{
 assert.match(receive,/!\(saved\.actions \|\| \[\]\)\.includes\('pay'\)\) return;/,'quyền chi do máy chủ quyết (actions.pay)');
 assert.match(receive,/confirmBox\('Đã lưu phiếu nhận hàng\./);
 assert.match(receive,/payForm\(\{ afterReceipt: true \}\)/);
 assert.ok(!receive.includes('/payments`'),'phiếu nhận không gọi API thanh toán');
 // Không điền sẵn số tiền từ giá trị hàng nhận khi mở sau phiếu nhận.
 assert.match(pay,/input\('number', afterReceipt \? '' :/);
});
