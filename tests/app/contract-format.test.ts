import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cleanWordEdits} from '../../src/modules/quotes/domain/quotation-schema.ts';
import {setupLiquidation} from '../helpers/liquidation-fixture.ts';
import {salesContracts,salesOrders} from '../../src/modules/sales/schema.ts';
import {eq} from 'drizzle-orm';
const edit={index:2,hash:'a'.repeat(64),text:'Nội dung thử',align:'both',lineSpacing:1.5,indent:720,list:'bullet',runs:[{text:'Nội dung ',bold:true,fontFamily:'Arial',fontSize:14,color:'b91c1c'},{text:'thử',italic:true,underline:true,strike:false}]} as const;
test('structured Word formatting round-trips without accepting HTML/CSS or inconsistent text',()=>{
 const [saved]=cleanWordEdits([edit]);assert.equal(saved!.runs![0]!.color,'B91C1C');assert.equal(saved!.lineSpacing,1.5);assert.equal(saved!.list,'bullet');
 for(const change of [{runs:[{text:'Khác'}]},{runs:'<script>'},{fontSize:200},{fontSize:NaN},{fontSize:12.3},{fontFamily:'url(https://outside.invalid)'},{color:'red'},{lineSpacing:20},{indent:-1},{list:'image'},{runs:[{text:edit.text,bold:'yes'}]}])assert.throws(()=>cleanWordEdits([{...edit,...change}]));
 const [clean]=cleanWordEdits([{...edit,html:'<script>x</script>',runs:[{text:edit.text,html:'<img src=x>',style:'position:fixed',bold:true}]}]);
 assert.doesNotMatch(JSON.stringify(clean),/script|position:fixed|<img/);
 assert.deepEqual(cleanWordEdits([{index:1,hash:'b'.repeat(64),text:'Bản cũ',bold:false}]),[{index:1,hash:'b'.repeat(64),text:'Bản cũ',bold:false}]);
});
test('Manager saves formatted contract edits with revision checks; approved-contract employee and malformed updates stay blocked',async()=>{
 const f=await setupLiquidation();const [before]=await f.db.select().from(salesContracts).where(eq(salesContracts.id,'liq-contract'));
 const url='/contracts/liq-contract',body={revision:before!.revision,details:{details:{representativeTitle:'Giám đốc'},edits:{HDKT:[edit],TAM_UNG:[],BBNT:[]}}};
 assert.equal((await f.call(url,f.emp,'PUT',body)).status,403);
 for(const bad of [body,{revision:before!.revision},{status:'draft'}]){
  assert.equal((await f.call(url,f.mgr,'PUT',bad)).status,409);
  assert.deepEqual((await f.db.select().from(salesContracts).where(eq(salesContracts.id,'liq-contract')))[0],before);
 }
 await f.db.update(salesContracts).set({status:'draft',signedDate:null}).where(eq(salesContracts.id,'liq-contract'));
 assert.equal((await f.call(url,f.mgr,'PUT',{...body,details:{edits:{HDKT:[{...edit,runs:[{text:'Không khớp'}]}]}}})).status,400);
 const saved=await f.call(url,f.mgr,'PUT',body);assert.equal(saved.status,200,JSON.stringify(saved.data));
 const [after]=await f.db.select().from(salesContracts).where(eq(salesContracts.id,'liq-contract'));const data=JSON.parse(after!.data);
 assert.equal(data.edits.HDKT[0].runs[0].bold,true);assert.equal(data.edits.HDKT[0].runs[0].color,'B91C1C');assert.equal(after!.value,before!.value);assert.equal(after!.depositAmount,before!.depositAmount);
 assert.equal((await f.call(url,f.mgr,'PUT',body)).status,409);
});

test('Manager amends collections with revision and history, preserving existing receipts and issued terms',async()=>{
 const {customerPayments,deliveries}=await import('../../src/modules/sales/schema.ts');
 const {contractDetails}=await import('../../trial-ui/contract-ui.js' as string);
 const f=await setupLiquidation(),url='/contracts/liq-contract';
 await f.db.update(salesContracts).set({depositRate:30,depositAmount:30,paymentDays:5}).where(eq(salesContracts.id,'liq-contract'));
 const read=async()=>(await f.call('/orders/liq-order',f.mgr)).data;
 await f.db.update(salesOrders).set({status:'delivered'}).where(eq(salesOrders.id,'liq-order'));
 await f.db.insert(deliveries).values({id:'trip-issued',deliveryNo:'GH-ISSUED',orderId:'liq-order',plannedDate:'2026-11-01',status:'delivered',deliveredAt:'2026-11-01',createdBy:'emp',createdAt:f.stamp,updatedAt:f.stamp});
 const first=await read();
 const change={revision:first.contract.revision,depositRate:40,paymentDays:7};
 assert.equal(first.contract.canEditFinancial,true);
 assert.equal(first.contract.canEdit,false);
 assert.equal((await f.call(url,f.emp,'PUT',change)).status,403);
 assert.equal((await f.call(url,f.mgr,'PUT',{depositRate:40})).status,409);
 assert.equal((await f.call(url,f.mgr,'PUT',{...change,details:{collectionChanges:[]}})).status,409);
 assert.deepEqual((await read()).contract,first.contract);
 assert.equal((await f.call(url,f.mgr,'PUT',change)).status,200);
 const second=await read();
 const entry=second.contract.data.collectionChanges[0];
 assert.deepEqual(entry.before,{depositRate:30,paymentDays:5});
 assert.deepEqual(entry.after,{depositRate:40,paymentDays:7});
 assert.ok(entry.actorId && Date.parse(entry.at));assert.equal(entry.revision,change.revision+1);
 const deposit=second.schedules.find((r:any)=>r.kind==='deposit');
 assert.equal(deposit.amount,40);
 assert.equal(second.schedules.find((r:any)=>r.kind==='balance').dueDate,'2026-11-08');
 assert.deepEqual(second.deliveries,first.deliveries);
 await f.db.update(customerPayments).set({scheduleId:deposit.id,amount:10}).where(eq(customerPayments.id,'liq-paid'));
 const paid=await f.db.select().from(customerPayments);
 const update={revision:second.contract.revision,depositRate:45};
 const results=await Promise.all([update,update].map(body=>f.call(url,f.mgr,'PUT',body)));
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 const third=await read();
 assert.equal(third.contract.data.collectionChanges.length,2);
 assert.equal(third.schedules.find((r:any)=>r.id===deposit.id).amount,45);
 assert.deepEqual(await f.db.select().from(customerPayments),paid);
 assert.deepEqual(contractDetails(third),contractDetails(first));
});
