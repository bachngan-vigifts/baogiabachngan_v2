import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const ui=readFileSync(new URL('../../trial-ui/purchase-early-requests.js',import.meta.url),'utf8');

test('Phiếu xin lấy trước: "Lưu & gửi NCC" lưu và gửi trong một lần gọi, vẫn giữ "Lưu nháp"',()=>{
 assert.match(ui,/send=btn\('Lưu & gửi NCC',\(\)=>saveDraft\(true\),'btn primary'\)/);
 assert.match(ui,/save=btn\('Lưu nháp',\(\)=>saveDraft\(\),'btn secondary'\)/);
 assert.match(ui,/\.\.\.\(submit\?\{submit:true\}:\{\}\)/,'cờ gửi nằm trong nội dung → mã chống trùng khác với lưu nháp');
 assert.ok(!ui.includes("/submit','POST'"),'không còn gọi riêng API gửi sau khi lưu');
 // Không bắt lưu nháp trước khi gửi; vẫn chặn khi thiếu ngày lấy hoặc nguồn chưa chốt.
 assert.match(ui,/send\.disabled=busy\|\|adding\|\|!dateInput\.value\|\|unresolved;/);
});
