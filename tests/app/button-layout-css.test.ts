import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const css=(f:string)=>readFileSync(new URL('../../trial-ui/'+f,import.meta.url),'utf8');
test('nút Cần duyệt nằm trên thanh đầu trang, không bị che',()=>{
 const s=css('style.css');
 const bar=Number(/#workspace>\.main>\.topbar \{ z-index:(\d+)/.exec(s)?.[1]),bell=Number(/#approval-launcher \{ z-index:(\d+)/.exec(s)?.[1]);
 assert.ok(bell>bar,`z-index nút ${bell} phải lớn hơn thanh đầu trang ${bar}`);
});
test('soạn báo giá trên điện thoại: Thao tác, tra giá, tin nhắn không trùng chỗ',()=>{
 const s=css('mobile-actions.css');
 const lookup=Number(/#quick-lookup \{ right: (\d+)px/.exec(s)?.[1]);
 assert.ok(lookup>=14+60,'tra giá phải nằm hẳn bên trái nút Thao tác (cách phải 14px, rộng 60px)');
 assert.match(s,/#chat-launcher \{ right: 16px;\s*bottom: calc\([^;]*\+ 80px\)/);
});
test('HĐKT và danh sách trên điện thoại: hàng nút không tràn mép phải',()=>{
 const s=css('mobile-design.css');
 assert.match(s,/#order-actions \{ width:auto; \}/);
 assert.match(s,/:is\(#view-orders,#view-contracts\) \.page-head > \.row-gap \{[^}]*max-width:100%;flex-wrap:wrap/);
});
