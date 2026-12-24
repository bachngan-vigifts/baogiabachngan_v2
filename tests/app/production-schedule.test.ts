import {test} from 'node:test';
import assert from 'node:assert/strict';
import {stepDue,isLate,LEAD_DAYS} from '../../src/modules/sales/domain/production-schedule.ts';
import {orderProgress} from '../../src/modules/sales/domain/progress.ts';
import {assignedNext} from '../../src/modules/sales/domain/assigned-next.ts';
import {receivable} from '../../src/modules/sales/domain/sales.ts';

test('lịch mẫu giao 30/12: nguồn về trước 28/12, duyệt mẫu xong 24/12, sản xuất xong 27/12; không có ngày giao thì không có hạn',()=>{
 assert.deepEqual(LEAD_DAYS,{source:2,sample:6,production:3});
 assert.equal(stepDue('source','2026-12-30'),'2026-12-28');
 assert.equal(stepDue('sample','2026-12-30'),'2026-12-24');
 assert.equal(stepDue('production','2026-12-30'),'2026-12-27');
 assert.equal(stepDue('sample','2027-01-03'),'2026-12-28','qua năm');
 assert.equal(stepDue('sample',null),null);assert.equal(stepDue('sample','30/12/2026'),null);
 assert.equal(isLate('2026-12-24','2026-12-25'),true);assert.equal(isLate('2026-12-24','2026-12-24'),false);assert.equal(isLate(null,'2026-12-25'),false);
});

test('tiến trình có hạn từng bước; Việc tiếp theo dùng cùng hạn cho in mẫu / sản xuất',()=>{
 const p=orderProgress({status:'confirmed',packed:true,printing:true,expectedDeliveryDate:'2026-12-30',marks:{}});
 assert.deepEqual(p.stages.map(s=>[s.key,s.due]),[['approve',null],['export',null],['sample','2026-12-24'],['production','2026-12-27'],['delivered','2026-12-30']]);
 assert.ok(orderProgress({status:'confirmed',packed:true,printing:true,marks:{}}).stages.every(s=>s.due===null),'không có ngày giao: không hạn');
 const base={status:'confirmed' as const,submittedAt:null,contractStatus:null,invoiceStatus:'none' as const,liquidation:null,held:false,openReturn:false,invalidDelivery:false,
  invalidReturn:false,invalidInvoice:false,trips:[],slips:[],orderId:'o1',expectedDeliveryDate:'2026-12-30',
  debt:receivable([{amount:100,dueDate:null,kind:'balance'}],[{amount:0}],'2026-12-23')};
 const sample=assignedNext({...base,progress:{current:'sample',done:false,reconciliationRequired:false}});
 assert.equal(sample.due,'2026-12-24');assert.equal(sample.href,'#/orders/o1');
 assert.equal(assignedNext({...base,progress:{current:'production',done:false,reconciliationRequired:false}}).due,'2026-12-27');
});

test('Nhắc nguồn mẫu không đổi bước, không dùng ngày sai, bỏ khi có dấu mẫu hoặc không quản tồn',()=>{
 const input={status:'confirmed',packed:false,printing:true,physicalExportRequired:true,expectedDeliveryDate:'2026-12-30',marks:{}};
 assert.equal(orderProgress(input).sampleReminder?.due,'2026-12-24');
 for(const d of [null,'','2026-02-29','2026-13-10','2026-04-31'])
  assert.equal(orderProgress({...input,expectedDeliveryDate:d}).sampleReminder?.due,null);
 for(const delta of [{printing:false},{untracked:true},{packed:true},{status:'delivered'},{status:'cancelled'},{status:'draft'},{marks:{sample:{source:'task' as const,at:'2026-12-22'}}}])
  assert.equal(orderProgress({...input,...delta}).sampleReminder,null);
});
