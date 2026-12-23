import {test} from 'node:test';
import assert from 'node:assert/strict';
import {orderProgress,UNTRACKED_LABEL} from '../../src/modules/sales/domain/progress.ts';
import {assignedNext} from '../../src/modules/sales/domain/assigned-next.ts';
import {receivable} from '../../src/modules/sales/domain/sales.ts';

test('tiến trình đơn Sale không quản lý tồn: bước kho tự xong với nhãn riêng, không chặn giao, không bỏ qua bước in / sản xuất',()=>{
 const base={status:'confirmed',packed:false,physicalExportRequired:true,printing:true,marks:{}};
 const managed=orderProgress(base);
 assert.equal(managed.current,'export');assert.equal(managed.stages.find(s=>s.key==='export')!.label,'Xuất kho');
 const sale=orderProgress({...base,untracked:true});
 const exportStage=sale.stages.find(s=>s.key==='export')!;
 assert.equal(exportStage.done,true);assert.equal(exportStage.label,UNTRACKED_LABEL);
 assert.equal(sale.physicalExportRequired,false);assert.equal(sale.untracked,true);
 assert.equal(sale.current,'sample','vẫn theo dõi in mẫu / sản xuất');
 const delivered=orderProgress({...base,untracked:true,status:'delivered',printing:false});
 assert.equal(delivered.done,true);assert.equal(delivered.reconciliationRequired,false);
});

test('việc tiếp theo đơn Sale: không gợi ý kiểm tồn / xuất kho; vẫn theo dõi sản xuất, giao và thu tiền',()=>{
 const debt=(paid:number)=>receivable([{amount:100,dueDate:null,kind:'balance'}],[{amount:paid}],'2026-12-23');
 const ctx={status:'confirmed' as const,submittedAt:null,contractStatus:null,invoiceStatus:'none' as const,liquidation:null,held:false,openReturn:false,
  invalidDelivery:false,invalidReturn:false,invalidInvoice:false,trips:[],slips:[],debt:debt(0)};
 const p=(i:Parameters<typeof orderProgress>[0])=>orderProgress(i);
 const production=assignedNext({...ctx,progress:p({status:'confirmed',packed:false,physicalExportRequired:true,untracked:true,printing:true,marks:{sample:{source:'manual',at:'x'}}})});
 assert.match(production.action,/sản xuất/i);
 const ready=assignedNext({...ctx,progress:p({status:'confirmed',packed:false,physicalExportRequired:true,untracked:true,printing:false,marks:{}})});
 assert.doesNotMatch(ready.action+ready.detail,/tồn|xuất kho/i);assert.match(ready.action,/Lên lịch giao/);
 const done=assignedNext({...ctx,status:'delivered',debt:debt(100),trips:['delivered'],progress:p({status:'delivered',packed:false,physicalExportRequired:true,untracked:true,printing:false,marks:{}})});
 assert.match(done.action,/thanh lý/i);assert.doesNotMatch(done.detail,/xuất kho/);
 const owing=assignedNext({...ctx,status:'delivered',debt:debt(40),trips:['delivered'],progress:p({status:'delivered',packed:false,physicalExportRequired:true,untracked:true,printing:false,marks:{}})});
 assert.match(owing.action,/thu/i);
});
