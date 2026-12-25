import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=(f:string)=>readFileSync(new URL('../../trial-ui/'+f,import.meta.url),'utf8');
const app=read('app.js'),create=read('order-create.js'),submit=read('order-submit.js'),html=read('index.html');

test('Sinh đơn & gửi duyệt: nút riêng cho nhân viên, sinh xong mở luôn gửi duyệt, không nhập lại thông tin giao hàng',()=>{
 assert.match(html,/id="order-create-send" data-submit-now hidden>Sinh đơn &amp; gửi duyệt</);
 assert.match(create,/send\.hidden = !canSubmitForApproval\(\)/);
 assert.match(create,/const submitNow = !!send && !send\.hidden && e\.submitter === send;/);
 assert.match(create,/me\.resolve\(\{ \.\.\.r, submitNow \}\)/);
 assert.match(app,/canSubmitForApproval: \(\) => !isManager\(\)/);
 assert.match(app,/if \(r\.submitNow\) await submitCreatedDocument\(r\.id, 'đơn ' \+ \(r\.orderNo \|\| ''\), true\)/);
 // Phần gửi duyệt: thông tin giao hàng đã nhập chỉ hiện tóm tắt, vẫn gửi đủ giá trị; chưa hợp lệ thì tự mở ô sửa.
 assert.match(submit,/deliveryEntered=false/);
 assert.match(submit,/<div data-delivery-inputs hidden>\$\{deliveryInputs\}<\/div>/);
 assert.match(submit,/\.match\(\/ngày giao\|địa chỉ\|người nhận\|điện thoại\/i\)\)open\(\);/);
});

test('Lập HĐKT & gửi duyệt: nút riêng cho nhân viên, lập xong mở gửi duyệt (thông tin giao hàng vẫn hiện để điền đủ)',()=>{
 assert.match(html,/data-contract-send data-submit-now hidden>Lập HĐKT &amp; gửi duyệt</);
 assert.match(app,/send\.hidden=isManager\(\)/);
 assert.match(app,/const submitNow = !isManager\(\) && !!e\.submitter\?\.matches\?\.\('\[data-contract-send\]'\);/);
 assert.match(app,/if \(submitNow\) await submitCreatedDocument\(r\.orderId, 'HĐKT ' \+ r\.contractNo, false\);/);
 // Bỏ ngang / lỗi khi gửi duyệt: chứng từ vẫn là nháp, báo rõ.
 assert.match(app,/ở dạng nháp – mở lại để gửi duyệt khi đủ thông tin/);
});
