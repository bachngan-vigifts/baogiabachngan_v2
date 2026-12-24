import {memoryFileStore} from '../../src/core/storage/file-store.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupEarly } from '../helpers/purchase-early-fixture.ts';
import { approveFixtureOrder } from '../helpers/approval-cost-fixture.ts';
import { products, warehouses } from '../../src/modules/catalog/schema.ts';
import { postMoves } from '../../src/modules/inventory/api/ledger.ts';

for(const mode of ['combined','reload','parallel','different warehouse','holds']) test('Shared packing stock: '+mode,async()=>{
  const {db,call,cookies:c,client}=await setupEarly({files:memoryFileStore()});
  const sku='031106000', mgr=c.mgr!, emp=c.emp!;
  await db.insert(products).values({sku,name:'Cốc',unit:'cái',updatedAt:'2026-10-01'});
  for(const id of ['receive','other']){
    await db.insert(warehouses).values({id,name:'Kho '+id,kind:'stock'});
    await postMoves(db,'mgr',[{sku,warehouseId:id,qty:2564,kind:'opening',refType:'opening',refId:id}]);
  }
  async function make(n:number,warehouseId='receive'){
    const q=await call('/quotes',emp,'POST',{type:'HRC',quoteNo:'HRC_P'+n,customer:'Khách '+n,vat:8,
      rows:[1510,1500].map(qty=>({name:'Cốc',sku,unit:'cái',qty,price:10000}))});
    await call('/quotes/'+q.data.id+'/approve',mgr,'POST',{revision:1});
    const created=await call('/orders',mgr,'POST',{quoteId:q.data.id,warehouseId});
    const id=created.data.id;
    await approveFixtureOrder({db,call},'/orders/'+id+'/status',mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true});
    await client.query('update sales_orders set holds_stock=false where id=$1',[id]);
    const path='/orders/'+id+'/packing';
    const read=async()=>(await call(path,mgr)).data;
    const {lines}=await read();
    const save=(a:number,b=0)=>call(path,mgr,'POST',{schedule:{plannedDate:'2030-01-15'},
      allocations:[a,b].map((qty,i)=>({orderLineId:lines[i].id,qty,source:'warehouse'})).filter(x=>x.qty)});
    return {id,read,save,room:async()=>(await read()).stockAvailability[0].available};
  }
  const a=await make(1);
  if(mode==='combined'){
    const r=await a.save(1510,1500);
    assert.equal(r.status,409,JSON.stringify(r.data));
    assert.equal(r.data.code,'PACKING_STOCK_SHORT');
    assert.match(r.data.error,/446/);
    assert.equal((await a.read()).slips.length,0);
    assert.equal((await a.read()).schedules.length,0);
    assert.equal((await a.save(1510,1054)).status,201);
    assert.equal(await a.room(),0);
  }else if(mode==='reload'){
    const r=await a.save(1510);
    assert.equal(r.status,201);
    assert.equal(await a.room(),1054);
    assert.equal((await a.save(0,1500)).status,409);
    assert.equal((await call('/packing/'+r.data.slips[0].id+'/cancel',mgr,'POST',{})).status,200);
    assert.equal(await a.room(),2564);
  }else{
    const b=await make(2,mode==='different warehouse'?'other':'receive');
    if(mode==='holds'){
      await client.query("update sales_orders set holds_stock=true,hold_mode='legacy' where id=$1",[a.id]);
      await client.query("update sales_order_lines set qty=500 where order_id=$1",[a.id]);
      assert.equal(await b.room(),1564);
      assert.equal((await a.save(500)).status,201);
      assert.equal(await b.room(),1564);
      assert.equal(await a.room(),2064);
    }else{
      const both=await Promise.all([a.save(1510),b.save(1510)]);
      assert.deepEqual(both.map(r=>r.status).sort(),mode==='parallel'?[201,409]:[201,201],JSON.stringify(both.map(r=>r.data.error)));
      assert.equal(await a.room(),1054);
      assert.equal(await b.room(),1054);
    }
  }
});
