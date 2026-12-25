import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const app=readFileSync(new URL('../../trial-ui/app.js',import.meta.url),'utf8');
const form=app.slice(app.indexOf('async function openPackDialog('),app.indexOf('function fillPackSchedule('));

test('Yêu cầu đóng gói: đơn / HĐKT không quản lý tồn không đối chiếu tồn, không bắt chọn nguồn khác',()=>{
 // Không quản lý tồn → không có số tồn để so (av = null) → lấy đủ số cần đóng, không hiện "Kho không đủ".
 assert.match(form,/av = o\.stockMode==='untracked' \? null :/);
 assert.match(form,/fromStock = av === null \? l\.left :/);
 assert.match(form,/o\.stockMode==='untracked' \? ' · không quản lý tồn'/);
 // Kiểm tra khi lưu bỏ qua tồn khi không có số tồn (data-av rỗng).
 assert.match(app,/const av = row\.dataset\.av === '' \? null : Number\(row\.dataset\.av\);/);
});
