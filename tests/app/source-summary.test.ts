import {test} from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error Native browser JS
import {sourceSummaryHtml,sourceSummaryText} from '../../trial-ui/source-summary.js';

const note=`Giao trước 16 giờ

KẾ HOẠCH NGUỒN HÀNG · HRC_BG_003
Kho bán: KHO VIGIFTS
031199000: lấy từ KHO VIGIFTS 0 Cái
  Phiếu xin giao trước chung · Nháp: 3.000 Cái · DMH_052 · Minh Long I · 29/09/2026 · còn 5.000 · #/purchases?mode=incoming&request=r1
581586000: lấy từ KHO VIGIFTS 0 Cái
  Phiếu xin giao trước chung · Nháp: 900 Cái · DMH_053 · Minh Long I · 24/12/2026 · còn 900 · #/purchases?mode=incoming&request=r1
  Phiếu xin giao trước chung · Nháp: 100 Cái · DDLT0994/1226 · DMH_003 · Minh Long I · 07/12/2026 · còn 400 · #/purchases?mode=incoming&request=r1
581885000: lấy từ KHO VIGIFTS 800 Cái
  Đơn mua NCC · Nháp: 4.200 Cái · Minh Long I · #/purchases/p1
140419000: lấy từ KHO VIGIFTS 0 Cái
  Phiếu xin giao trước chung · Nháp: 200 Cái · DMH_002 · Minh Long I · 23/11/2026 · còn 200 · #/purchases?mode=incoming&request=r1
  Phiếu xin giao trước chung · Nháp: 400 Cái · DDLT0994/1226 · DMH_003 · Minh Long I · 07/12/2026 · còn 400 · #/purchases?mode=incoming&request=r1
  Đơn mua NCC · Nháp: 1.400 Cái · Minh Long I · #/purchases/p1`;
test('Sort by source document, keep split lines and count only requested quantities',()=>{
 const html=sourceSummaryHtml(note), print=sourceSummaryText(note);
 assert.equal(html.match(/class="source-block"/g).length,3);
 assert.equal(html.match(/Mở phiếu/g).length,2);
 assert.equal(html.match(/DDLT0994/g).length,1);
 assert.match(html,/href="#\/purchases\?mode=incoming&amp;request=r1"/);
 assert.match(print,/DDLT0994\/1226 · DMH_003 · NCC hẹn 07\/12\/2026 — 581586000 × 100 Cái  •  140419000 × 400 Cái/);
 for(const text of [print,html]){
  for(const term of ['Giao trước 16 giờ','800 Cái','4.600 Cái','5.600 Cái'])assert.ok(text.includes(term));
  assert.doesNotMatch(text,/lấy từ KHO VIGIFTS 0|còn 5.000/);
 }
 assert.doesNotMatch(print,/#\//);
});
test('Separate documents even with the same supplier, separate units, preserve free notes safely',()=>{
 const more=note.replace('Giao trước 16 giờ','<script>x</script>').replace('1.400 Cái','1,5 Bộ')+'\n  Đơn mua NCC · Nháp: 6 Cái · Minh Long I · #/purchases/p2\nĐể ở kho';
 const html=sourceSummaryHtml(more);
 assert.equal(html.match(/Mở phiếu/g).length,3);
 assert.match(html,/4.200 Cái \+ 1,5 Bộ/);assert.match(html,/Để ở kho/);
 assert.doesNotMatch(html,/<script>/);
 for(const invalid of ['Ghi chú tay',note.replace('#/purchases/p1','javascript:evil'),note.slice(0,-6)]){
  assert.equal(sourceSummaryHtml(invalid),'');assert.equal(sourceSummaryText(invalid),invalid);
 }
});

test('Print and Excel group the CRM plan while POS notes remain literal',async()=>{
 const {orderPrintData}=await import(new URL('../../trial-ui/order-print.js',import.meta.url).href);
 const data=(channel:string)=>orderPrintData({order:{channel,note},lines:[]});
 assert.equal(data('crm').note,sourceSummaryText(note));
 assert.equal(data('pos').note,note);
});
