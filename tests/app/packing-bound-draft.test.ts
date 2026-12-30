import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setup} from '../helpers/pos-fixture.ts';
import {auditLogs} from '../../src/core/db/schema.ts';
import {employees} from '../../src/modules/staff/schema.ts';
import {webNotifications} from '../../src/modules/notifications/schema.ts';
import {salesOrders,salesOrderLines,deliveries,deliveryLines,packingSlips} from '../../src/modules/sales/schema.ts';

test('Single-line warehouse drafts retain the chosen trip when another trip is active',async()=>{
  const {db,mgr,call}=await setup();
  await db.update(employees).set({positionId:'warehouse'}).where(eq(employees.id,'cashier2'));
  const now='2026-12-30T10:00:00Z', date='2030-01-01', common={createdBy:'emp',createdAt:now,updatedAt:now};
  for(const mode of ['cancel','reduced','stale','rescheduled','old-date','old-active','active','unbound']){
    const id='draft-'+mode, a=id+'A', b=id+'B', x=id+'X', y=id+'Y';
    await db.insert(salesOrders).values({...common,id,orderNo:id,quoteType:'B2B',ownerId:'emp',customerName:'Test',address:'Kho',orderDate:date,status:'confirmed'});
    for(const [i,line] of [a,b].entries()){
      await db.insert(salesOrderLines).values({id:line,orderId:id,lineNo:i+1,sku:line,name:line,unit:'Bộ',qty:2,unitPrice:1000,taxRate:8,amount:2000});
      const trip=i?y:x;
      await db.insert(deliveries).values({...common,id:trip,orderId:id,deliveryNo:trip,plannedDate:i?'2030-01-02':date});
      await db.insert(deliveryLines).values({deliveryId:trip,orderLineId:line,qty:2});
    }
    const result=await call('/orders/'+id+'/packing',mgr,'POST',{
      allocations:[{orderLineId:a,qty:2,source:'warehouse'},{orderLineId:b,qty:2,source:'agent',sourceNote:'Fixture NCC'}],
      sendToWarehouse:false,existingTrip:mode==='unbound'?undefined:{id:x,version:now},
    });
    assert.equal(result.status,201,JSON.stringify(result.data));
    assert.equal(result.data.slips.length,2);
    const slip=(await db.select().from(packingSlips).where(eq(packingSlips.orderId,id))).find(s=>s.source==='warehouse')!;
    if(mode==='cancel')await db.update(deliveries).set({status:'cancelled'}).where(eq(deliveries.id,x));
    if(mode==='reduced')await db.update(deliveryLines).set({qty:1}).where(eq(deliveryLines.deliveryId,x));
    if(mode==='stale')await db.update(deliveries).set({updatedAt:'2026-12-30T11:00:00Z'}).where(eq(deliveries.id,x));
    if(mode==='rescheduled')await db.update(deliveries).set({plannedDate:'2030-01-03'}).where(eq(deliveries.id,x));
    if(mode.startsWith('old-')){
      // Simulate historical packing-trip rows without version metadata.
      await db.update(auditLogs).set({data:JSON.stringify({deliveryId:x})}).where(eq(auditLogs.entityId,slip.id));
      await db.update(packingSlips).set({plannedDeliveryDate:mode==='old-active'?date:'2030-01-03'}).where(eq(packingSlips.id,slip.id));
    }
    const read=async()=> (await db.select().from(packingSlips).where(eq(packingSlips.id,slip.id)))[0]!;
    const before=await read();
    const send=await call('/packing/'+slip.id+'/send',mgr,'POST',{});
    const ok=['active','old-active','unbound'].includes(mode);
    assert.equal(send.status,ok?200:409,mode+JSON.stringify(send.data));
    const stored=await read();
    if(!ok)assert.deepEqual(stored,before);
    assert.equal(stored.status,ok?'sent':'draft');
    const notices=await db.select().from(webNotifications).where(eq(webNotifications.url,'/index.html#/packing/'+slip.id));
    assert.equal(notices.length>0,ok,mode);
    const list=async(trip:string)=>{
      const res=await call('/deliveries/'+trip+'/packing',mgr);
      assert.equal(res.status,200);
      return res.data.slips.map((s:{id:string})=>s.id);
    };
    assert.deepEqual(await list(y),[]);
    if(ok)assert.deepEqual(await list(x),[slip.id]);
    if(mode==='unbound')assert.equal((await db.select().from(auditLogs).where(eq(auditLogs.entityId,slip.id))).filter(r=>r.action==='packing-trip').length,0);
    console.log('PASS draft',mode,send.status,stored.status,'notifications',notices.length);
  }
});
