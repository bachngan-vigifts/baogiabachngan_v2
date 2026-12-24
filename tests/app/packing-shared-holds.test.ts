import {memoryFileStore} from '../../src/core/storage/file-store.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupEarly } from '../helpers/purchase-early-fixture.ts';
import { approveFixtureOrder } from '../helpers/approval-cost-fixture.ts';
import { products, warehouses } from '../../src/modules/catalog/schema.ts';
import { postMoves } from '../../src/modules/inventory/api/ledger.ts';

for(const mode of ['sequential','parallel','boundary','released','expired','cancel','quote-last','quote-race','converted','order-hold','overlap','order-race']) test('Shared quote hold vs packing: '+mode,async()=>{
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

    const path='/orders/'+id+'/packing';
    const read=async()=>(await call(path,mgr)).data;
    const {lines}=await read();
    const d=await call('/deliveries',mgr,'POST',{orderId:id,plannedDate:'2030-01-15',lines:[{orderLineId:lines[0].id,qty:1510}]}); assert.equal(d.status,201,JSON.stringify(d.data));
    const save=(a:number,b=0)=>call(path,mgr,'POST',{
      allocations:[a,b].map((qty,i)=>({orderLineId:lines[i].id,qty,source:'warehouse'})).filter(x=>x.qty)});
    return {id,read,save,room:async()=>(await read()).stockAvailability[0].available};
  }
  const a=await make(1);
  const b=await make(2,'other');
  for(const x of [a,b]){ const release=await call('/orders/'+x.id+'/holds/release',mgr,'POST',{reason:'Kiểm thử bỏ giữ sau duyệt'}); assert.equal(release.status,200,JSON.stringify(release.data));}
  const q=await call('/quotes',emp,'POST',{type:'HRC',quoteNo:'HRC_OTHER',customer:'Khách C',vat:8,rows:[{name:'Cốc',sku,unit:'cái',qty:2564,price:10000}]});
  const approve=await call('/quotes/'+q.data.id+'/approve',mgr,'POST',{revision:1});
  assert.equal(approve.status,200);
  const hold=()=>call('/quotes/'+q.data.id+'/hold',mgr,'POST',{});
  const holdOrder=(id:string)=>call('/orders/'+id+'/holds',mgr,'POST',{clientKey:crypto.randomUUID()});
  const held=async()=> (await call('/quotes/'+q.data.id+'/hold',mgr)).data.holds.reduce((s:number,x:{qty:number})=>s+x.qty,0);
  const physical=async()=>Number((await client.query<{n:number|string}>("select sum(qty) as n from stock_balances where sku=$1",[sku])).rows[0]!.n);
  if(mode==='quote-last'||mode==='quote-race'){
    assert.equal((await a.save(1510)).status,201);
    const [r,h]=mode==='quote-last'?[await b.save(1510),await hold()]:await Promise.all([b.save(1510),hold()]);
    assert.equal(h.status,201);
    assert.ok([201,409].includes(r.status));
    if(mode==='quote-last')assert.equal(r.status,201);
    assert.equal(await held(),r.status===201?2108:2564);
    assert.equal(await b.room(),r.status===201?0:1054);
  }else{
    assert.equal((await hold()).status,201);
    assert.equal(await held(),2564);
    if(mode==='released')assert.equal((await call('/quotes/'+q.data.id+'/hold/release',mgr,'POST',{})).status,200);
    if(mode==='expired'){
      await client.query("update stock_holds set expires_at='2020-01-01T00:00:00.000Z' where quote_id=$1",[q.data.id]);
      assert.equal((await call('/quotes/'+q.data.id+'/hold/extend',mgr,'POST',{})).status,409);
    }
    if(mode==='converted'){
      const order=await call('/orders',mgr,'POST',{quoteId:q.data.id,warehouseId:'other'});
      assert.equal(order.status,201);
      await approveFixtureOrder({db,call},'/orders/'+order.data.id+'/status',mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true});
      assert.equal(await held(),0);
      assert.equal(await b.room(),0);
      assert.equal(await a.room(),2564);
    }else if(mode==='order-race'){
      const [plan,h]=await Promise.all([a.save(1510),holdOrder(b.id)]);
      assert.equal(h.status,201);
      assert.ok([201,409].includes(plan.status));
      const qty=h.data.lines.reduce((n:number,l:{qty:number})=>n+l.qty,0);
      assert.equal(qty,plan.status===201?1054:2564);
      assert.equal(await a.room(),0);
    }else if(mode==='parallel'){
      const results=await Promise.all([a.save(1510),b.save(1510)]);
      assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
      assert.equal(results.find(r=>r.status===409)?.data.code,'PACKING_STOCK_SHORT');
      assert.equal((await a.read()).slips.length+(await b.read()).slips.length,1);
    }else{
      const first=await a.save(1510);
      assert.equal(first.status,201);
      if(mode==='cancel')assert.equal((await call('/packing/'+first.data.slips[0].id+'/cancel',mgr,'POST',{})).status,200);
      if(mode==='overlap'){
        assert.equal((await holdOrder(a.id)).status,201);
        assert.equal(await b.room(),0);
        assert.equal(await a.room(),1054);
      }else if(mode==='order-hold'){
        const h=await holdOrder(b.id);
        assert.equal(h.status,201);
        assert.equal(h.data.lines.reduce((n:number,l:{qty:number})=>n+l.qty,0),1054);
        assert.equal(await a.room(),0);
      }else{
        const free=['cancel','expired','released'].includes(mode);
        assert.equal(await b.room(),free?2564:1054);
        const r=await b.save(mode==='boundary'?1054:1510);
        assert.equal(r.status,mode==='sequential'?409:201);
        if(mode==='sequential')assert.match(r.data.error,/456/);
      }
    }
  }
  assert.equal(await physical(),5128);
});
