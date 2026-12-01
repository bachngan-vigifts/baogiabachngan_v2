import assert from 'node:assert/strict';
import test from 'node:test';
const modulePath='../../trial-ui/sepay-allocations.js';
const {candidatePaymentStatus,renderAllocationCandidates}=await import(modulePath);
const candidate=(targetId:string,paid:number|null,outstanding:number|null,extra={})=>({targetId,orderNo:targetId,customerName:'Fixture',total:100000,paid,outstanding,...extra});
test('debt list removes settled orders but preserves existing receipt linking behind closed details',()=>{
 const rows=[candidate('unpaid',0,100000),candidate('partial',30000,70000),candidate('paid',100000,0),candidate('overpaid',110000,-10000),candidate('receipt',100000,0,{existingPayments:[{id:'receipt-one'}]}),candidate('unknown',null,null,{paymentReviewRequired:true})];
 const html=renderAllocationCandidates(rows);
 const main=html.split('<details')[0]!;
 for(const id of ['unpaid','partial','unknown'])assert.ok(main.includes(`data-add="${id}"`));
 for(const id of ['paid','overpaid','receipt'])assert.ok(!main.includes(`data-add="${id}"`));
 assert.match(html,/<details class="sa-paid-receipts">/);
 assert.ok(!html.includes('<details open'));
 assert.match(html,/data-add="receipt"/);
 assert.match(main,/Chưa thanh toán/);assert.match(main,/Thanh toán một phần/);assert.match(main,/Cần kiểm tra/);
 assert.match(html,/Đã thanh toán đủ/);
 assert.match(renderAllocationCandidates([rows[2],rows[3]]),/Không có chứng từ còn nợ/);
});
test('unknown and conflicting payment evidence is never labelled unpaid or hidden as paid',()=>{
 assert.equal(candidatePaymentStatus(candidate('unknown',null,0)).key,'review');
 assert.equal(candidatePaymentStatus(candidate('conflict',100000,0,{blockedReason:'Cần đối soát'})).key,'review');
 const html=renderAllocationCandidates([candidate('conflict',100000,0,{blockedReason:'Cần đối soát'})]);
 assert.match(html,/sa-payment-review/);assert.match(html,/disabled/);
});
test('candidate rendering preserves selected/busy guards and escapes document labels',()=>{
 const c=candidate('unsafe',0,100000,{orderNo:'<script>bad</script>'});
 const html=renderAllocationCandidates([c],{lines:[c]});
 assert.match(html,/&lt;script&gt;/);assert.ok(!html.includes('<script>'));assert.match(html,/disabled/);
 assert.match(renderAllocationCandidates([c],{busy:true}),/disabled/);
});
