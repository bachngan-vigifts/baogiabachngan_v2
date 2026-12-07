import {test} from 'node:test';
import assert from 'node:assert/strict';
import {and,eq} from 'drizzle-orm';
import {setup} from '../helpers/pos-fixture.ts';
import {products,warehouses} from '../../src/modules/catalog/schema.ts';
import {stockBalances,stockMoves,stockTransfers,warehouseSellers} from '../../src/modules/inventory/schema.ts';
import {postMoves,stockWarehouseByName} from '../../src/modules/inventory/api/ledger.ts';
import {posRegisters} from '../../src/modules/sales/pos-schema.ts';
import {positions} from '../../src/modules/staff/schema.ts';
import {auditLogs} from '../../src/core/db/schema.ts';
import {sapoLocationName,warehouseIdByNameOrSapo} from '../../src/modules/catalog/api/warehouse-alias.ts';
import {storeManagerStocktake} from '../../src/app/store-manager-stocktake.ts';
const at='2026-12-01T00:00:00Z';
async function seed(){
 const f=await setup();
 const [src]=await f.db.select().from(warehouses).where(eq(warehouses.id,'pos-wh'));
 await f.db.insert(products).values([
  {sku:'L1',name:'Hộp Lock 1',brand:'Lock',unit:'cái',updatedAt:at},{sku:'L2',name:'Hộp Lock 2',brand:' lock ',unit:'cái',updatedAt:at},
  {sku:'LN',name:'Lock âm',brand:'Lock',unit:'cái',updatedAt:at},{sku:'M1',name:'Chén Minh Long',brand:'MINH LONG',unit:'cái',updatedAt:at},
  {sku:'TG',name:'Túi giấy',brand:'',unit:'cái',updatedAt:at}]);
 await f.db.transaction(tx=>postMoves(tx,'mgr',[
  {sku:'L1',warehouseId:'pos-wh',qty:5,kind:'opening',refType:'opening',refId:'o1'},{sku:'L2',warehouseId:'pos-wh',qty:2.5,kind:'opening',refType:'opening',refId:'o1'},
  {sku:'M1',warehouseId:'pos-wh',qty:7,kind:'opening',refType:'opening',refId:'o1'},{sku:'TG',warehouseId:'pos-wh',qty:40,kind:'opening',refType:'opening',refId:'o1'}]));
 await f.db.insert(stockBalances).values({sku:'LN',warehouseId:'pos-wh',qty:-1,updatedAt:at});
 const [reg]=await f.db.select().from(posRegisters).where(eq(posRegisters.id,f.registerId));
 await f.db.insert(posRegisters).values({...reg!,id:'ml-reg',name:'Showroom Minh Long'});
 const [pos]=await f.db.select({id:positions.id}).from(positions).limit(1);
 await f.db.insert(warehouseSellers).values({warehouseId:'pos-wh',positionId:pos!.id});
 const input={sourceId:'pos-wh',brand:'Lock',registerId:f.registerId,newName:'CH LOCK',sourceName:'CH MINH LONG'};
 const preview=async(body:Record<string,unknown>=input)=>{const r=await f.call('/inventory/warehouse-split/preview',f.mgr,'POST',body);return r;};
 const split=(expected:string,body:Record<string,unknown>=input)=>f.call('/inventory/warehouse-split',f.mgr,'POST',{...body,expected});
 return {...f,src:src!,input,preview,split,position:pos!.id};
}
const bal=async(f:{db:any},wh:string,sku:string)=>(await f.db.select().from(stockBalances).where(and(eq(stockBalances.warehouseId,wh),eq(stockBalances.sku,sku))))[0]?.qty??0;
test('Manager splits one brand into a new warehouse: stock, register, sellers, names and the Sapo location all follow',async()=>{
 const f=await seed();
 assert.equal((await f.call('/inventory/warehouse-split/preview',f.emp,'POST',f.input)).status,403);
 const p=(await f.preview()).data;
 assert.deepEqual(p.blockers,[]);assert.deepEqual(p.lines.map((l:any)=>[l.sku,l.qty]),[['L1',5],['L2',2.5]],'only positive balances of the brand, brand compared trimmed and case-insensitive');
 assert.equal(p.negative.length,1);assert.match(p.warnings.join(' '),/tồn âm/);assert.deepEqual(p.stayingRegisters,['Showroom Minh Long']);
 assert.equal((await f.split('stale')).status,409,'confirmation must match the preview');
 const r=await f.split(p.hash);assert.equal(r.status,200,JSON.stringify(r.data));
 const id=r.data.newWarehouseId;
 const [created]=await f.db.select().from(warehouses).where(eq(warehouses.id,id)),[renamed]=await f.db.select().from(warehouses).where(eq(warehouses.id,'pos-wh'));
 assert.equal(created!.name,'CH LOCK');assert.equal(renamed!.name,'CH MINH LONG');
 assert.equal(created!.sapoLocation,f.src.name);assert.equal(renamed!.sapoLocation,f.src.name,'both keep the shared Sapo location name');
 assert.equal(await bal(f,id,'L1'),5);assert.equal(await bal(f,id,'L2'),2.5);assert.equal(await bal(f,'pos-wh','L1'),0);assert.equal(await bal(f,'pos-wh','M1'),7);assert.equal(await bal(f,'pos-wh','TG'),40,'packaging stays with Minh Long');
 assert.equal(await bal(f,'pos-wh','LN'),-1,'negative balance is not moved');
 const moves=await f.db.select().from(stockMoves).where(eq(stockMoves.refId,'warehouse-split:'+r.data.splitId));
 assert.equal(moves.length,4);assert(moves.every(m=>m.kind==='opening'),'no transfer_in: CHT Sale-in must not count moved stock as received');
 assert.equal((await f.db.select().from(posRegisters).where(eq(posRegisters.id,f.registerId)))[0]!.warehouseId,id);
 assert.equal((await f.db.select().from(posRegisters).where(eq(posRegisters.id,'ml-reg')))[0]!.warehouseId,'pos-wh');
 assert.equal((await f.db.select().from(warehouseSellers).where(eq(warehouseSellers.warehouseId,id))).length,1);
 assert.equal((await f.db.select().from(auditLogs).where(eq(auditLogs.action,'warehouse-split'))).length,1);
 // Sapo-facing names: receipts send the Sapo location, Sapo documents resolve to the original warehouse.
 assert.equal(await sapoLocationName(f.db,'CH LOCK'),f.src.name);assert.equal(await sapoLocationName(f.db,'CH MINH LONG'),f.src.name);
 assert.equal(await warehouseIdByNameOrSapo(f.db,f.src.name),'pos-wh');assert.equal(await warehouseIdByNameOrSapo(f.db,'CH LOCK'),id);
 assert.equal(await stockWarehouseByName(f.db,f.src.name),null,'an alias shared by two warehouses never picks one for posting stock');
 assert.equal(await stockWarehouseByName(f.db,'ch lock'),id);
 // Next month-end stocktake of each store only needs its own SKUs.
 const ml=await storeManagerStocktake(f.db,'2099-12','pos-wh'),lock=await storeManagerStocktake(f.db,'2099-12',id);
 assert(!ml.missing.includes('L1')&&ml.missing.includes('M1'));assert.deepEqual(lock.missing,['L1','L2']);
 // Running it again is blocked by the taken names / moved register.
 const again=(await f.preview()).data;assert(again.blockers.length>0);
});
test('split is blocked while the moving register has an open shift; transfers in flight only warn and stay as they are',async()=>{
 const f=await seed();
 await f.open(f.mgr);
 let p=(await f.preview()).data;assert.match(p.blockers.join(' '),/đang mở ca/);
 assert.equal((await f.split(p.hash)).status,409);
 const other={...f.input,registerId:'ml-reg',newName:'CH MINH LONG 2',sourceName:'KHO CU'};
 await f.db.insert(warehouses).values({id:'pos-wh-2',name:'Kho 2',kind:'stock'});
 await f.db.insert(stockTransfers).values({id:'t',transferNo:'DC-1',fromWarehouseId:'pos-wh',toWarehouseId:'pos-wh-2',status:'pending',requestedBy:'mgr',createdAt:at,updatedAt:at});
 p=(await f.preview(other)).data;assert.doesNotMatch(p.blockers.join(' '),/điều chuyển/);assert.match(p.warnings.join(' '),/1 phiếu điều chuyển chưa xong.*DC-1/);
 assert.deepEqual(p.blockers,[]);const done=await f.split(p.hash,other);assert.equal(done.status,200,JSON.stringify(done.data));
 const [kept]=await f.db.select().from(stockTransfers).where(eq(stockTransfers.id,'t'));assert.deepEqual([kept!.status,kept!.fromWarehouseId],['pending','pos-wh'],'pending transfer keeps its status and old warehouse');
 assert.equal((await f.call('/inventory/warehouse-split/preview',f.mgr,'POST',{...f.input,newName:'X',sourceName:'Y'})).status,400,'names must be 2–120 chars');
});
