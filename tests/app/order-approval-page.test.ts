import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const app=readFileSync(new URL('../../trial-ui/app.js',import.meta.url),'utf8');
const html=readFileSync(new URL('../../trial-ui/index.html',import.meta.url),'utf8');
const verify=readFileSync(new URL('../../trial-ui/verify.js',import.meta.url),'utf8');

test('Duyệt đơn / HĐKT mở trang riêng #/orders|contracts/<id>/approve thay cho popup',()=>{
 assert.match(html,/id="view-approve"[^>]*>\s*<div id="approve-root"/);
 assert.match(app,/if \(view === 'order' && sub === 'approve'\) view = 'approve';/);
 assert.match(app,/if \(view === 'approve'\) openApproval\(decodeURIComponent\(id\), page\);/);
 // Nút "Duyệt" trên trang đơn chuyển sang trang duyệt, không mở hộp thoại.
 assert.match(app,/closest\('#order-confirm'\)\) go\(\(isContractDoc\(sales\.detail\) \? '#\/contracts\/' : '#\/orders\/'\) \+ encodeURIComponent\(sales\.detail\.order\.id\) \+ '\/approve'\)/);
 const fn=app.slice(app.indexOf('async function verifyAndConfirmOrder('),app.indexOf('/** Xem trước đơn đặt hàng'));
 assert.ok(fn.includes('host,back:host?'),'vẽ vào trang khi có host');
 assert.ok(fn.includes('approvalQuoteInfo(review.quoteInfo, { costsEditable: costs.editable })'),'đọc sẵn in ấn, ship, ghi chú từ báo giá; Manager không thấy khối ship lặp');
 // Đường #/approve trực tiếp không mở được trang trống.
 assert.match(app,/VIEWS\[page\] && page !== 'approve'/);
});

test('verifyBox có chế độ vẽ trong trang (host): không showModal, không popup',()=>{
 assert.match(verify,/const inline = !!host, dlg = document\.createElement\(inline \? 'div' : 'dialog'\)/);
 assert.match(verify,/if \(inline\) host\.replaceChildren\(dlg\); else document\.body\.append\(dlg\);/);
 assert.match(verify,/if\(!inline\)dlg\.showModal\(\);/);
});
