import test from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setupEarly} from '../helpers/purchase-early-fixture.ts';
import {employees} from '../../src/modules/staff/schema.ts';
import {incomingShipments,incomingShipmentLines} from '../../src/modules/suppliers/schema.ts';
test('PUT keeps exact line identity/net basis across note and reorder; ambiguous legacy edits fail closed; delegated approval gets flags only',async()=>{
 const f=await setupEarly();
 await f.db.update(employees).set({canApprove:true}).where(eq(employees.id,'kt'));
 await f.db.update(incomingShipments).set({approvalStatus:'pending',submittedAt:'2026-12-09'}).where(eq(incomingShipments.id,'a1'));
 await f.db.update(incomingShipmentLines).set({quantity:1,price:null}).where(eq(incomingShipmentLines.id,'line-a1'));
 await f.db.insert(incomingShipmentLines).values({id:'second',shipmentId:'a1',lineNo:2,sku:'OTHER',name:'Other',unit:'Cái',quantity:1,price:100});
 const get=async(who='mgr')=>{const r=await f.call('/purchase-orders/a1',f.cookies[who]);assert.equal(r.status,200,JSON.stringify(r.data));return r.data;};
 const initial=await get();
 const saved=await f.call('/purchase-orders/a1/prices',f.cookies.mgr,'POST',{revision:initial.revision,lines:[{lineId:'line-a1',price:420000,purchaseDiscount:0,taxRate:8,priceBasis:'purchase-net'}]});assert.equal(saved.status,200);
 let current=await get();
 const editBody=(v:any)=>({revision:v.revision,supplierId:'a',warehouse:'Kho',note:'Only note',lines:v.lines.map((l:any)=>({lineId:l.id,sku:l.sku,name:l.name,unit:l.unit,quantity:l.quantity,sources:[]}))});
 const note=editBody(current);
 assert.equal((await f.call('/purchase-orders/a1',f.cookies.mgr,'PUT',note)).status,200);
 assert.equal((await f.call('/purchase-orders/a1',f.cookies.mgr,'PUT',note)).status,409,'stale/replay');
 current=await get();assert.equal(current.purchasePriceBases['line-a1'],'purchase-net');assert.equal(current.lines.find((l:any)=>l.id==='line-a1').price,420000);
 const reorder=editBody(current);reorder.lines.reverse();assert.equal((await f.call('/purchase-orders/a1',f.cookies.mgr,'PUT',reorder)).status,200);
 current=await get();assert.equal(current.purchasePriceBases['line-a1'],'purchase-net');
 const keep=editBody(current);keep.lines.forEach((l:any)=>{l.price=current.lines.find((old:any)=>old.id===l.lineId).price;});
 assert.equal((await f.call('/purchase-orders/a1',f.cookies.mgr,'PUT',keep)).status,200);
 current=await get();assert.equal(current.purchasePriceBases['line-a1'],'purchase-net');
 const foreign=editBody(current);foreign.lines[0].lineId='line-b1';assert.equal((await f.call('/purchase-orders/a1',f.cookies.mgr,'PUT',foreign)).status,409);
 const noId=editBody(current);noId.lines.forEach((l:any)=>delete l.lineId);assert.equal((await f.call('/purchase-orders/a1',f.cookies.mgr,'PUT',noId)).status,409);
 const duplicate=editBody(current);duplicate.lines=[duplicate.lines.find((l:any)=>l.lineId==='line-a1'),duplicate.lines.find((l:any)=>l.lineId==='line-a1')];assert.equal((await f.call('/purchase-orders/a1',f.cookies.mgr,'PUT',duplicate)).status,400);
 // Both the API and DB prohibit duplicate SKU rows, including case variants; never silently map them.
 await assert.rejects(async()=>f.db.insert(incomingShipmentLines).values({id:'historical-duplicate',shipmentId:'a1',lineNo:3,sku:'other',name:'Duplicate',unit:'Thùng',quantity:1,price:999}),(e:any)=>
  e.cause?.code==='23505' && (e.cause.constraint ?? e.cause.constraint_name)==='idx_incoming_shipment_lines_sku');
 assert.equal((await f.call('/purchase-orders/a1',f.cookies.mgr,'PUT',noId)).status,409);
 await f.db.delete(incomingShipmentLines).where(eq(incomingShipmentLines.id,'historical-duplicate'));
 const delegated=await get('kt');assert.equal(delegated.purchasePriceBases['line-a1'],'purchase-net');assert.equal(delegated.purchaseCostFallbacks,undefined);
 for(const who of ['mgr','kt'])for(const endpoint of ['prices','approve']){
  const r=await f.call('/purchase-orders/a1/'+endpoint,f.cookies[who],'POST',{revision:current.revision,lines:[{lineId:'line-a1',price:420000,purchaseDiscount:10,taxRate:8}]});assert.equal(r.status,400,JSON.stringify(r.data));
 }
 assert.equal((await get()).revision,current.revision);
 const manual=editBody(current);(manual.lines.find((l:any)=>l.lineId==='line-a1') as any).price=500000;
 assert.equal((await f.call('/purchase-orders/a1',f.cookies.mgr,'PUT',manual)).status,200);
 current=await get('kt');assert.equal(current.purchasePriceBases['line-a1'],'manual');
 const accepted=await f.call('/purchase-orders/a1/approve',f.cookies.kt,'POST',{revision:current.revision,lines:current.lines.map((l:any)=>({lineId:l.id,price:l.price,purchaseDiscount:l.id==='line-a1'?10:0,taxRate:8}))});assert.equal(accepted.status,200,JSON.stringify(accepted.data));
});
