import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { setupLiquidation } from '../helpers/liquidation-fixture.ts';
import { salesOrders, salesContracts, customerPayments, paymentSchedules } from '../../src/modules/sales/schema.ts';

for(const legalEntity of ['BN','VG'] as const) {
  async function setup(){
    const {db,call,mgr,emp,stamp}=await setupLiquidation();
    const url='/contracts/liq-contract',id=eq(salesContracts.id,'liq-contract');
    const legacy='2028-02-29',planned='2028-03-02';
    const data={plannedSigningDate:planned,details:{signedDate:legacy,advanceRequestDate:'2028-02-01'}};
    const correction={confirmPlannedDate:true,plannedSigningDate:legacy};
    const read=async()=>(await call('/orders/liq-order',mgr)).data;
    const write=async(body:object,who=mgr)=>call(url,who,'PUT',{revision:(await read()).contract.revision,...body});
    await db.update(salesOrders).set({status:'draft'}).where(eq(salesOrders.id,'liq-order'));
    await db.update(salesContracts).set({status:'draft',signedDate:null,legalEntity,depositRate:30,depositAmount:30,data:JSON.stringify(data)}).where(id);
    return {db,call,read,write,url,id,legacy,correction,data,stamp,planned,mgr,emp};
  }
  test(legalEntity+' người tạo sửa nháp được nhưng không tự xác nhận',async()=>{
    const {read,write,emp,correction}=await setup();
    assert.equal((await write({details:{details:{representativeTitle:'Test'}}},emp)).status,200);
    assert.equal((await write(correction,emp)).status,403);
    assert.equal((await read()).contract.dateConflict,true);
  });
  test(legalEntity+' không sửa qua ngày lồng, yêu cầu thiếu revision hay ngày sai',async()=>{
    const {call,read,write,url,mgr,correction,planned}=await setup();
    const before=await read();
    assert.equal((await call(url,mgr,'PUT',correction)).status,409);
    assert.equal((await write({...correction,plannedSigningDate:'2028-04-31'})).status,400);
    assert.equal((await write({details:{details:{signedDate:planned}}})).status,409);
    assert.deepEqual((await read()).contract,before.contract);
  });
  test(legalEntity+' kỳ thu một phần không bị dời khi đối chiếu',async()=>{
    const {db,read,write,correction,planned,stamp}=await setup();
    await db.insert(paymentSchedules).values({id:'old',orderId:'liq-order',kind:'deposit',amount:30,dueDate:'2028-03-03',createdAt:stamp});
    await db.update(customerPayments).set({scheduleId:'old',amount:10}).where(eq(customerPayments.id,'liq-paid'));
    const before=await read(),receipts=await db.select().from(customerPayments);
    assert.equal((await write({...correction,plannedSigningDate:planned})).data.code,'PAID_SCHEDULE_LOCKED');
    const after=await read();
    assert.deepEqual(after.contract,before.contract);
    assert.deepEqual(after.schedules,before.schedules);
    assert.deepEqual(await db.select().from(customerPayments),receipts);
  });
  test(legalEntity+' xác nhận mốc cũ giữ nguyên hạn và ngày lập đề nghị',async()=>{
    const {read,write,correction,legacy}=await setup();
    assert.equal((await write(correction)).status,200);
    const d=await read();
    assert.equal(d.contract.calendarDate,legacy);
    assert.equal(d.contract.signedDate,null);
    assert.equal(d.contract.data.details.advanceRequestDate,'2028-02-01');
    assert.equal(d.schedules.find((s:any)=>s.kind==='deposit').dueDate,'2028-03-03');
    assert.equal(d.contract.data.planningDateChanges.length,1);
  });
  for(const signed of [false,true])test(legalEntity+(signed?' bất biến bản ký':' bất biến bản phát hành'),async()=>{
    const {db,id,read,write,stamp,data,correction}=await setup();
    await db.update(salesContracts).set({status:signed?'signed':'draft',signedDate:signed?'2028-03-08':null,
      data:JSON.stringify({...data,packageIssue:{at:stamp}})}).where(id);
    const before=await read();
    assert.equal(before.contract.dateConflict,false);
    if(signed)assert.equal(before.contract.calendarDate,'2028-03-08');
    assert.equal((await write(correction)).status,409);
    assert.deepEqual((await read()).contract,before.contract);
  });
}
