import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const ui=readFileSync(new URL('../../trial-ui/purchases.js',import.meta.url),'utf8');
const approveForm=ui.slice(ui.indexOf('async function paymentForm(mode)'),ui.indexOf('async function prefillCosts('));
const confirmForm=ui.slice(ui.indexOf('function confirmForm()'),ui.indexOf('function receiveForm('));

test('Form duyệt: mục "NCC đã xác nhận" chỉ hiện khi có quyền, mặc định không tích, gửi kèm confirmation',()=>{
 assert.match(approveForm,/if \(approve && v\.canConfirmSupplier\)/);
 assert.match(approveForm,/chk\.checked = false;/);
 assert.match(approveForm,/box\.hidden = true;/);
 assert.match(approveForm,/\.\.\.\(confirmation \? \{ confirmation \} : \{\}\)/,'một lần gọi /approve kèm confirmation, không gọi /confirm riêng');
 assert.ok(!approveForm.includes('/confirm`'),'form duyệt không gọi API xác nhận riêng');
 assert.match(approveForm,/Chọn kênh NCC đã xác nhận/);
 assert.match(approveForm,/'Duyệt & ghi nhận NCC xác nhận' : 'Duyệt đơn'\) \+ \(sendNow\?\.checked \? ' & gửi NCC' : ''\)/);
 // Một ô số đơn NCC duy nhất: NCC không bắt buộc số thì ô nằm trong mục xác nhận.
 assert.match(approveForm,/if \(!internal\.required\) gg\.prepend\(field\('Số đơn phía NCC', internal\)\)/);
});

test('Form ghi nhận thay NCC: nút ghi đúng việc, có kênh xác nhận',()=>{
 assert.match(confirmForm,/el\('button', 'btn primary', 'Ghi nhận NCC xác nhận'\)/);
 assert.ok(!confirmForm.includes("'Duyệt đơn'"),'không còn nhãn "Duyệt đơn" gây nhầm');
 assert.match(confirmForm,/\.\.\.\(channel\.value \? \{ channel: channel\.value \} : \{\}\)/);
});
