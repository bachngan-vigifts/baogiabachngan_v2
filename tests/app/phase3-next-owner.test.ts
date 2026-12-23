import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assignedNext} from '../../src/modules/sales/domain/assigned-next.ts';
import {receivable} from '../../src/modules/sales/domain/sales.ts';
import {RULES} from '../../src/modules/tasks/api/auto-tasks.ts';
import {netReceivables} from '../../src/modules/sales/api/pos-return-credit.ts';
import {setupCrmReturns} from '../helpers/crm-return-fixture.ts';

type Input=Parameters<typeof assignedNext>[0];
const debt=(paid:number)=>receivable([{amount:100,dueDate:'2026-12-20',kind:'balance'}],[{amount:paid}],'2026-12-23');
const base:Input={status:'confirmed',submittedAt:null,contractStatus:null,progress:{current:'delivered',done:false,reconciliationRequired:false},debt:debt(0),
 openReturn:false,invalidDelivery:false,invalidReturn:false,invalidInvoice:false,invoiceStatus:'none',liquidation:null,held:false,trips:[],slips:[],
 orderId:'o1',expectedDeliveryDate:'2026-12-30',nextDueDate:'2026-12-20'};
const n=(c:Partial<Input>)=>assignedNext({...base,...c});

test('việc tiếp theo có người phụ trách, hạn từ dữ liệu thật và liên kết đúng phiếu',()=>{
 const exporting={current:'export' as const,done:false,reconciliationRequired:false};
 const source=n({progress:exporting});
 assert.equal(source.owner,'Sale Admin');assert.equal(source.due,'2026-12-28','nguồn hàng: hạn = ngày giao − 2 ngày');assert.equal(source.href,'#/orders/o1');
 const buy=n({progress:exporting,slips:[{id:'s1',status:'draft',source:'warehouse',planSource:'purchase'}]});
 assert.equal(buy.owner,'Mua hàng');assert.equal(buy.due,'2026-12-28');
 const packing=n({progress:exporting,slips:[{id:'s2',status:'sent',source:'warehouse',planSource:'stock'}],trips:['planned'],tripDetails:[{id:'t1',status:'planned',plannedDate:'2026-12-29'}]});
 assert.equal(packing.owner,'Kho');assert.equal(packing.href,'#/packing/s2');assert.equal(packing.due,'2026-12-29','đóng gói: hạn = chuyến giao gần nhất');
 const plan=n({slips:[{id:'s3',status:'packed',source:'warehouse',planSource:'stock'}],trips:['planned','planned'],tripDetails:[{id:'t2',status:'planned',plannedDate:'2026-12-31'},{id:'t3',status:'planned',plannedDate:'2026-12-29'}]});
 assert.equal(plan.owner,'Điều phối');assert.equal(plan.href,'#/deliveries?deliveryId=t3');assert.equal(plan.due,'2026-12-29');
 const collect=n({status:'delivered',progress:{current:null,done:true,reconciliationRequired:false},debt:debt(40),trips:['delivered']});
 assert.match(collect.action,/thu/i);assert.equal(collect.owner,'NV bán hàng');assert.equal(collect.due,'2026-12-20');
 const failed=n({trips:['failed'],tripDetails:[{id:'tf',status:'failed',plannedDate:'2026-12-22'}]});
 assert.equal(failed.owner,'Điều phối');assert.equal(failed.href,'#/deliveries?deliveryId=tf');
 assert.equal(n({status:'draft',submittedAt:'2026-12-22'}).owner,'Manager');
 const schedule=n({});assert.equal(schedule.due,'2026-12-30');assert.equal(schedule.href,null,'không có phiếu riêng thì không gắn liên kết');
 const legacy=assignedNext({...base,orderId:undefined,expectedDeliveryDate:undefined,nextDueDate:undefined,progress:exporting});
 assert.equal(legacy.due,null);assert.equal(legacy.href,null,'thiếu dữ liệu thì không đoán hạn / liên kết');
});

test('khách còn dư tiền sau trả hàng giảm công nợ → việc cho Kế toán; hoàn đủ thì việc tự đóng',async()=>{
 const f=await setupCrmReturns();
 await f.seed('full',4372250);
 const r=(await f.create('full',[{orderLineId:'full-a',qty:2,disposition:'restock'}])).data;
 await f.receive('full',r.id);
 const today='2026-12-23',balance=(await netReceivables(f.db as never,['full'],today)).get('full')!.balance;
 assert.ok(balance<0,'khách đã trả dư sau trả hàng');
 const rows=(await RULES.returnCreditRefund!(f.db as never,today)).filter(t=>t.sourceId==='full');
 assert.equal(rows.length,1);assert.equal(rows[0]!.assigneePosition,'accounting');assert.equal(rows[0]!.autoKey,'return-credit:full');
 assert.match(rows[0]!.description!,/trả dư/);assert.equal(rows[0]!.link,'#/orders/full?returns=1');
 f.ok(await f.call('/orders/full/returns/'+r.id+'/refund',f.mgr,'POST',{key:crypto.randomUUID(),amount:-balance,method:'transfer',reference:'HOAN',drawerId:'store',confirmed:true}),201);
 assert.equal((await RULES.returnCreditRefund!(f.db as never,today)).filter(t=>t.sourceId==='full').length,0);
});
