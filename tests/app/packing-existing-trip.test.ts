import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setup} from '../helpers/pos-fixture.ts';
import {salesOrders,salesOrderLines,deliveries,deliveryLines,packingSlips} from '../../src/modules/sales/schema.ts';

test('Warehouse packing checks the selected trip at save and calendar lookup',async()=>{
  const {db,mgr,call,emp}=await setup();
  const now='2026-12-30T10:00:00Z', date='2030-01-01';
  for(const mode of ['split','same','ambiguous','stale','cancel','new','duplicate','short','reserved','draft','legacy','reduced','mixed']){
    const path='/orders/'+mode+'/packing';
    const trip=(key:string)=>mode+key;
    const order=(id:string)=>mode+id;
    const common={createdBy:'emp',createdAt:now,updatedAt:now};
    const qty=mode==='ambiguous'||mode==='reserved'?[4,6,1]:[2,3,1];
    await db.insert(salesOrders).values({...common,id:mode,orderNo:mode,quoteType:'B2B',ownerId:'emp',customerName:'Test',address:'Kho',orderDate:date,status:'confirmed',
      ...(mode==='short'?{warehouseId:'pos-wh'}:{})});
    for(const [i,k] of ['A','B','C'].entries())await db.insert(salesOrderLines).values({
      id:order(k),orderId:mode,lineNo:i+1,sku:mode==='duplicate'?'SAME':k,name:k,unit:'Bộ',qty:qty[i]!,unitPrice:1000,taxRate:8,amount:qty[i]!*1000});
    const split=mode==='split'||mode==='duplicate';
    if(mode!=='new')for(const key of ['X','Y']){
      await db.insert(deliveries).values({...common,id:trip(key),orderId:mode,deliveryNo:trip(key),plannedDate:date});
      const keys=split?(key==='X'?['A']:['B']):key==='X'||mode==='ambiguous'?['A','B']:['C'];
      for(const k of keys) await db.insert(deliveryLines).values({deliveryId:trip(key),orderLineId:order(k),qty:k==='A'?2:k==='B'?3:1});
    }
    const read=async()=>{const r=await call(path,mgr);assert.equal(r.status,200,JSON.stringify(r.data));return r.data};
    const schedules=(await read()).schedules;
    const allocations=['A','B'].map((k,i)=>({orderLineId:order(k),source:'warehouse',qty:i+2}));
    const save=(body:object)=>call(path,mgr,'POST',{allocations,sendToWarehouse:true,...body});
    const selected={id:trip(mode==='ambiguous'?'Y':'X'),version:now};
    if(mode==='stale'||mode==='cancel')await db.update(deliveries).set(mode==='cancel'?{status:'cancelled'}:{updatedAt:'2026-12-31T00:00:00Z'}).where(eq(deliveries.id,trip('X')));
    if(mode!=='new'){
      assert.equal(schedules.length,2);
      assert.equal((await save({})).status,409);
      assert.equal((await save({existingTrip:selected,schedule:{plannedDate:date}})).status,400);
    }
    if(mode==='reduced')await db.update(deliveryLines).set({qty:1}).where(eq(deliveryLines.deliveryId,trip('X')));
    if(mode==='mixed'){
      const result=await save({sendToWarehouse:false,allocations:[...allocations,{orderLineId:order('C'),source:'agent',sourceNote:'Đại lý',qty:1}]});
      assert.equal(result.status,201,JSON.stringify(result.data));
      assert.equal(result.data.slips.length,2);
      assert.equal(result.data.sentToWarehouse,false);
      const warehouse=(await read()).slips.find((s:{source:string})=>s.source==='warehouse');
      assert.equal((await call('/packing/'+warehouse.id+'/send',mgr,'POST',{})).status,200);
      assert.equal((await call('/deliveries/'+trip('X')+'/packing',mgr)).data.slips[0].id,warehouse.id);
      console.log('PASS',mode);
      continue;
    }
    if(mode==='legacy'){
      const result=await save({sendToWarehouse:false});
      assert.equal(result.status,201);
      await db.update(deliveries).set({status:'cancelled'}).where(eq(deliveries.id,trip('X')));
      assert.equal((await call('/packing/'+result.data.slips[0].id+'/send',mgr,'POST',{})).status,409);
      console.log('PASS',mode);
      continue;
    }
    const r=await save(mode==='new'?{schedule:{plannedDate:date}}:{existingTrip:selected,sendToWarehouse:mode!=='draft'});
    if(split||['stale','cancel','short','reduced'].includes(mode)){
      assert.equal(r.status,409,JSON.stringify(r.data));
      if(mode==='short')assert.equal(r.data.code,'PACKING_STOCK_SHORT');
      assert.equal((await read()).slips.length,0);
      if(split)for(const [i,a] of allocations.entries()){
        const id=trip(i?'Y':'X');
        const single=await save({allocations:[a],existingTrip:{id,version:now}});
        assert.equal(single.status,201,JSON.stringify(single.data));
        assert.deepEqual((await call('/deliveries/'+id+'/packing',mgr)).data.slips.map((s:{id:string})=>s.id),[single.data.slips[0].id]);
      }
    }else{
      assert.equal(r.status,201,JSON.stringify(r.data));
      assert.equal(r.data.slips.length,1);
      const id=r.data.slips[0].id;
      const target=r.data.deliveryId||selected.id;
      if(mode==='draft'){
        await db.update(deliveries).set({status:'cancelled'}).where(eq(deliveries.id,target));
        assert.equal((await call('/packing/'+id+'/send',mgr,'POST',{})).status,409);
        assert.equal((await db.select().from(packingSlips).where(eq(packingSlips.id,id)))[0]?.status,'draft');
      }else{
        assert.equal((await call('/deliveries/'+target+'/packing',emp)).status,403);
        for(const t of (await read()).schedules){
          const list=await call('/deliveries/'+t.id+'/packing',mgr);
          assert.deepEqual(list.data.slips.map((x:{id:string})=>x.id),t.id===target?[id]:[]);
        }
      }
      if(mode==='reserved')assert.equal((await save({existingTrip:selected})).status,409);
    }
    assert.equal((await db.select().from(deliveries).where(eq(deliveries.orderId,mode))).length,mode==='new'?1:2);
    console.log('PASS',mode);
  }
});
