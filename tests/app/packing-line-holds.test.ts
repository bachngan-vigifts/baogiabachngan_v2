import {confirmCartons} from '../helpers/confirm-cartons.ts';
import {memoryFileStore} from '../../src/core/storage/file-store.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupEarly } from '../helpers/purchase-early-fixture.ts';
import { approveFixtureOrder } from '../helpers/approval-cost-fixture.ts';
import { products, warehouses } from '../../src/modules/catalog/schema.ts';
import { postMoves } from '../../src/modules/inventory/api/ledger.ts';

for(const mode of ["stale","adjust","release","expiry","cancel","race","both"]) test('Line-specific hold: '+mode,async()=>{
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
    const d=await call('/deliveries',mgr,'POST',{orderId:id,plannedDate:'2030-01-15',lines:lines.map((l:{id:string;qty:number})=>({orderLineId:l.id,qty:l.qty}))}); assert.equal(d.status,201,JSON.stringify(d.data));
    const save=(a:number,b=0)=>call(path,mgr,'POST',{
      allocations:[a,b].map((qty,i)=>({orderLineId:lines[i].id,qty,source:'warehouse'})).filter(x=>x.qty)});
    return {id,read,save,room:async()=>(await read()).stockAvailability[0].available};
  }
  const a=await make(1);
  const b=await make(2,'other');
  for(const x of [a,b]){ const release=await call('/orders/'+x.id+'/holds/release',mgr,'POST',{reason:'Kiểm thử bỏ giữ sau duyệt'}); assert.equal(release.status,200,JSON.stringify(release.data));}
  const hold=()=>call('/orders/'+a.id+'/holds',mgr,'POST',{clientKey:crypto.randomUUID()});
  const remaining=async()=>Number((await client.query<{n:number}>("select coalesce(sum(qty),0) n from order_stock_holds where order_id=$1 and status='active' and expires_at>now()::text",[a.id])).rows[0]!.n);
  const balance=async()=>Number((await client.query<{qty:number}>("select qty from stock_balances where warehouse_id='receive' and sku=$1",[sku])).rows[0]!.qty);
  const move=(qty:number)=>postMoves(db,'mgr',[{sku,warehouseId:'receive',qty,kind:'adjust',refType:'adjustment',refId:crypto.randomUUID()}]);
  const photo='data:image/jpeg;base64,'+Buffer.from([255,216,255,224,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16]).toString('base64');
  if(mode==='race'){
    const [r,h]=await Promise.all([a.save(0,1500),hold()]);
    assert.equal(h.status,201);
    assert.equal(await remaining(),2564);
    const view=await a.read();
    if(r.status===409){
      assert.equal(r.data.code,'PACKING_LINE_HELD');
      assert.equal(view.slips.length,0);
    }else{
      assert.equal(r.status,201);
      assert.deepEqual(h.data.lines.map((l:{qty:number})=>l.qty),[1064,1500]);
      assert.equal(await a.room(),1064);
    }
    return;
  }
  assert.equal((await hold()).status,201);
  assert.equal(await remaining(),2564);
  assert.equal((await a.save(0,1500)).data.code,'PACKING_LINE_HELD');
  assert.equal(await b.room(),2564);
  if(mode==='release')assert.equal((await call('/orders/'+a.id+'/holds/release',mgr,'POST',{reason:'Đổi kế hoạch'})).status,200);
  if(mode==='expiry')await client.query("update order_stock_holds set expires_at='2020-01-01T00:00:00.000Z' where order_id=$1",[a.id]);
  if(mode==='stale')await move(446);
  const qty=['adjust','both','cancel'].includes(mode)?1054:1500;
  const r=await a.save(mode==='both'?1510:0,qty);
  assert.equal(r.status,201,JSON.stringify(r.data));
  const slip=(await a.read()).slips[0],url='/packing/'+slip.id;
  if(mode==='cancel'){
    assert.equal((await call(url+'/cancel',mgr,'POST',{})).status,200);
    assert.equal(await a.room(),2564);
    assert.equal(await remaining(),2564);
    assert.equal((await a.save(0,1500)).status,409);
    return;
  }
  assert.equal((await call(url+'/send',mgr,'POST',{})).status,200);
  const confirm=()=>confirmCartons(call,url+'/confirm',c.kho,'POST',{warehouseId:'receive',photos:[photo],pickedCounts:Object.fromEntries(slip.lines.map((l:{id:string;qty:number})=>[l.id,l.qty]))});
  if(mode==='stale'){
    await move(-446);
    const denied=await confirm();
    assert.equal(denied.status,409);
    assert.equal(denied.data.code,'PACKING_LINE_HELD');
    assert.equal(await balance(),2564);
    assert.equal(await remaining(),2564);
    assert.equal((await a.read()).slips[0].status,'sent');
    assert.equal((await a.read()).slips[0].photoCount,0);
    await move(446);
  }
  const check=await confirm();
  assert.equal(check.status,200,JSON.stringify(check.data));
  assert.equal((await confirm()).status,409);
  assert.equal(await remaining(),['adjust','stale'].includes(mode)?1510:0);
  assert.equal(await balance(),mode==='both'?0:['adjust','stale'].includes(mode)?1510:1064);
  if(mode==='adjust'){
    const adjust=async(qty:number)=>call(url+'/adjust-quantities',mgr,'POST',{
      clientKey:crypto.randomUUID(),reason:'Kiểm đếm lại',revision:(await a.read()).slips[0].revision,lines:[{id:slip.lines[0].id,qty}]});
    assert.equal((await adjust(1500)).data.code,'PACKING_LINE_HELD');
    assert.equal(await balance(),1510);
    assert.equal((await adjust(1000)).status,200);
    assert.equal(await balance(),1564);
    assert.equal((await adjust(1054)).status,200);
    assert.equal(await balance(),1510);
    assert.equal(await remaining(),1510);
  }
});
