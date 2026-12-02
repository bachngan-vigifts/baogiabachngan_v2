import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setup} from '../helpers/pos-fixture.ts';
import {products,productPrices,productStock,warehouses} from '../../src/modules/catalog/schema.ts';
import {posRegisters} from '../../src/modules/sales/pos-schema.ts';
import {salesOrders,salesOrderLines} from '../../src/modules/sales/schema.ts';
import {stockMoves} from '../../src/modules/inventory/schema.ts';
import {postMoves} from '../../src/modules/inventory/api/ledger.ts';
const {createPosStockCache}:any=await import(new URL('../../trial-ui/pos-stock-cache.js',import.meta.url).href);

test('POS stock preload uses ledger quantities and real reservations, is store/policy authorized and does not write stock',async()=>{
 const f=await setup(),before=(await f.db.select().from(stockMoves)).length;
 const boot=await f.call('/pos/options?stock=1',f.emp);assert.equal(boot.status,200);
 const snapshot=boot.data.stockSnapshot;assert.equal(snapshot.registerId,f.registerId);assert.equal(snapshot.warehouseId,'pos-wh');assert.equal(snapshot.warehouseReady,true);assert.equal(snapshot.catalog[0].sku,'00123');
 assert.deepEqual(snapshot.rows[0].slice(0,4),['00123',108000,10,0],'ignore synced1000 after opening ledger10');
 await f.db.insert(salesOrders).values({id:'hold',orderNo:'HOLD',quoteType:'HRC',customerName:'Test',ownerId:'emp',createdBy:'emp',orderDate:'2026-11-01',warehouseId:'pos-wh',channel:'pos',status:'confirmed',holdsStock:true,total:1,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()});
 await f.db.insert(salesOrderLines).values({id:'hold-line',orderId:'hold',sku:'00123',name:'Ly',qty:3,unitPrice:1,amount:3,lineNo:1});
 const path='/pos/stock-snapshot?registerId='+f.registerId;
 let fresh=await f.call(path,f.emp);assert.deepEqual(fresh.data.rows[0].slice(2,4),[10,3]);
 assert.equal((await f.call(path+'&pricePolicyId=other',f.emp)).status,400);
 assert.equal((await f.call(path,f.ncc)).status,403);
 assert.equal((await f.db.select().from(stockMoves)).length,before);
 await postMoves(f.db as never,'mgr',[{sku:'00123',warehouseId:'pos-wh',qty:2,kind:'customer_return',refType:'pos_return',refId:'fixture-return'}]);
 fresh=await f.call(path,f.emp);assert.deepEqual(fresh.data.rows[0].slice(2,4),[12,3]);
 const page=(await f.call('/pos/catalog?registerId='+f.registerId,f.emp)).data.products[0];assert.deepEqual([page.onHand,page.reserved,page.available],[12,3,9]);
});

test('POS options can advertise background stock support without reading the full stock catalog', async () => {
 const f=await setup(),before=await f.db.select().from(stockMoves);
 for(const query of ['', '?stock=0']) {
  const boot=await f.call('/pos/options'+query,f.emp);assert.equal(boot.status,200);
  assert.equal(boot.data.stockSnapshotVersion,1);assert.equal(boot.data.stockSnapshot,undefined);
  assert.ok(boot.data.registers.some((r:{id:string})=>r.id===f.registerId));
 }
 const page=await f.call('/pos/catalog?registerId='+f.registerId+'&limit=20',f.emp);
 assert.equal(page.status,200);assert.ok(page.data.products.length<=20);assert.equal(page.data.products[0].available,10);
 assert.deepEqual(await f.db.select().from(stockMoves),before);
});

test('Lock and Minh Long preload have independent warehouses and catalog families; unopened is explicit',async()=>{
 const f=await setup();await f.db.insert(warehouses).values({id:'ml-stock',name:'Kho ML',kind:'stock'});
 const ml=await f.call('/pos/registers',f.mgr,'POST',{name:'Quầy Minh Long',warehouseId:'ml-stock',pricePolicyId:'retail-vat',secondPricePolicyId:'retail'});assert.equal(ml.status,200);
 await f.db.insert(products).values([{sku:'LOCK-1',name:'Bình LocknLock',brand:'LocknLock',updatedAt:''},{sku:'ML-1',name:'Chén Minh Long',brand:'Minh Long',updatedAt:''}]);
 await f.db.insert(productPrices).values(['LOCK-1','ML-1'].map(sku=>({sku,policyId:'retail-vat',price:100})));
 await f.db.insert(productStock).values({sku:'ML-1',warehouseId:'ml-stock',quantity:99,updatedAt:''});
 let p=(await f.call('/pos/stock-snapshot?registerId='+ml.data.id,f.mgr)).data;assert.equal(p.warehouseReady,false);assert.ok(!p.rows.some((r:any)=>r[0]==='LOCK-1'));
 await postMoves(f.db as never,'mgr',[{sku:'ML-1',warehouseId:'ml-stock',qty:7,kind:'opening',refType:'opening',refId:'ml-opening'}]);
 p=(await f.call('/pos/stock-snapshot?registerId='+ml.data.id,f.mgr)).data;assert.equal(p.warehouseReady,true);assert.equal(p.rows.find((r:any)=>r[0]==='ML-1')[2],7);
 const lock=(await f.call('/pos/stock-snapshot?registerId='+f.registerId,f.emp)).data;assert.ok(!lock.rows.some((r:any)=>r[0]==='ML-1'));
 assert.equal((await f.call('/pos/stock-snapshot?registerId='+ml.data.id,f.emp)).status,403);
});

test('stock cache never substitutes unknown, another user/store/policy, or an older snapshot for current stock',()=>{
 let clock=0;const cache=createPosStockCache({now:()=>clock,ttl:15000}),a={version:1,registerId:'lock',warehouseId:'wl',pricePolicyId:'retail',asOf:'2026-11-01T00:00:00Z',warehouseReady:true,rows:[['A',100,7,2,['A','893']]]};
 assert.equal(cache.get('A','lock','retail','u'),null);assert.equal(cache.adopt(a,'u'),true);
 assert.equal(cache.get('A','lock','retail','u').available,5);assert.equal(cache.get('B','lock','retail','u'),null);assert.equal(cache.get('A','ml','retail','u'),null);assert.equal(cache.get('A','lock','other','u'),null);
 clock=16000;assert.equal(cache.get('A','lock','retail','u').available,5);assert.equal(cache.get('A','lock','retail','u').stockStale,true);
 assert.equal(cache.adopt({...a,asOf:'2026-10-31T00:00:00Z',rows:[['A',100,0,0,[]]]},'u'),false);assert.equal(cache.get('A','lock','retail','u').available,5);
 assert.equal(cache.get('A','lock','retail','v'),null);assert.equal(cache.get('A','lock','retail','u'),null,'switch account discards previous owner snapshots');
});

test('POS availability sums more than 5000 legacy reservations instead of silently truncating',async()=>{
 const f=await setup(),at=new Date().toISOString();
 await postMoves(f.db as never,'mgr',[{sku:'00123',warehouseId:'pos-wh',qty:5000,kind:'adjust',refType:'adjustment',refId:'large-fixture'}]);
 for(let offset=0;offset<5001;offset+=500){const ids=Array.from({length:Math.min(500,5001-offset)},(_,i)=>'bulk-hold-'+(offset+i));
  await f.db.insert(salesOrders).values(ids.map(id=>({id,orderNo:id,quoteType:'HRC' as const,customerName:'Fixture',ownerId:'emp',createdBy:'emp',orderDate:'2026-11-01',warehouseId:'pos-wh',channel:'pos' as const,status:'confirmed' as const,holdsStock:true,total:1,createdAt:at,updatedAt:at})));
  await f.db.insert(salesOrderLines).values(ids.map(orderId=>({id:orderId+'-line',orderId,sku:'00123',name:'Ly',qty:1,unitPrice:1,amount:1,lineNo:1})));
 }
 const response=await f.call('/pos/stock-snapshot?registerId='+f.registerId,f.emp);assert.equal(response.status,200,JSON.stringify(response.data));assert.deepEqual(response.data.rows[0].slice(2,4),[5010,5001]);
});

test('compact stock refresh preserves searchable metadata; removed products disappear and unsupported data is rejected',()=>{
 const c=createPosStockCache(),a={version:1,registerId:'r',pricePolicyId:'p',asOf:'2026-11-01T00:00:00Z',warehouseReady:true,catalog:[{sku:'A',name:'Chén Minh Long',brand:'Minh Long',unit:'cái',pattern:'',imageUrl:''}],rows:[['A',100,7,1,[]]]};
 assert.equal(c.adopt(a,'u'),true);assert.equal(c.search('chen','r','p','u')[0].sku,'A');
 assert.equal(c.adopt({...a,catalog:undefined,asOf:'2026-11-01T00:01:00Z',rows:[['A',110,8,1,[]]]},'u'),true);assert.equal(c.search('chen','r','p','u').length,1);assert.equal(c.get('A','r','p','u').price,110);
 assert.equal(c.adopt({...a,version:2},'u'),false);assert.equal(c.adopt({...a,rows:[['A',100,NaN,0,[]]]},'u'),false);
 c.adopt({...a,catalog:undefined,asOf:'2026-11-01T00:02:00Z',rows:[]},'u');assert.equal(c.search('chen','r','p','u').length,0);
});

test('danh mục gọn (metadata=2): cùng nội dung với dạng đối tượng, nhẹ hơn; giao diện tìm được như cũ',async()=>{
 const f=await setup(),now=new Date().toISOString();
 await f.db.insert(products).values(Array.from({length:30},(_,i)=>({sku:'G'+String(i).padStart(3,'0'),name:'Chén sứ hoa '+i,brand:'LocknLock',unit:'cái',pattern:i%2?'Hoa sen':'',imageUrl:i%3?'':'https://img.example/'+i+'.jpg',updatedAt:now})));
 await f.db.insert(productPrices).values(Array.from({length:30},(_,i)=>({sku:'G'+String(i).padStart(3,'0'),policyId:'retail-vat',price:1000+i})));
 const path='/pos/stock-snapshot?registerId='+f.registerId+'&pricePolicyId=retail-vat&metadata=';
 const full=(await f.call(path+'1',f.emp)).data,compact=(await f.call(path+'2',f.emp)).data;
 assert.equal(compact.catalog,undefined);assert.deepEqual(compact.catalogColumns,['name','brand','unit','imageUrl','pattern']);
 assert.deepEqual(compact.rows.map((r:any[])=>r[0]),full.rows.map((r:any[])=>r[0]));
 assert.deepEqual(compact.catalogRows.map((c:any[],i:number)=>({sku:compact.rows[i][0],...Object.fromEntries(compact.catalogColumns.map((k:string,j:number)=>[k,c[j]]))})),full.catalog.map((p:any)=>({...p,imageUrl:p.imageUrl??'',pattern:p.pattern??'',brand:p.brand??'',unit:p.unit??''})));
 assert.ok(JSON.stringify(compact).length<JSON.stringify(full).length*0.85,`gọn ${JSON.stringify(compact).length} / đủ ${JSON.stringify(full).length}`);
 const a=createPosStockCache(),b=createPosStockCache();
 assert.equal(a.adopt(full,'u'),true);assert.equal(b.adopt({...compact,asOf:full.asOf},'u'),true);
 const view=(c:any)=>c.search('chen su hoa',f.registerId,'retail-vat','u').map((p:any)=>[p.sku,p.name,p.brand,p.unit,p.imageUrl,p.pattern]);
 assert.ok(view(a).length>0);assert.deepEqual(view(b),view(a));
 // Lệch số dòng: không dùng danh mục gọn (giữ danh mục đã có).
 const c=createPosStockCache();assert.equal(c.adopt({...compact,catalogRows:compact.catalogRows.slice(1)},'u'),true);assert.equal(c.search('chen',f.registerId,'retail-vat','u'),null);
});

test('POS search ranks available selling stock before pagination, including reservations and exact scan safety',async()=>{
 const f=await setup(),at=new Date().toISOString();
 const skus=['LHC32-A','LHC32-B','LHC32-C'];
 await f.db.insert(products).values(skus.map(sku=>({sku,name:sku,brand:'LocknLock',updatedAt:at})));
 await f.db.insert(productPrices).values(skus.map(sku=>({sku,policyId:'retail-vat',price:1000})));
 await postMoves(f.db as never,'mgr',skus.map((sku,i)=>({sku,warehouseId:'pos-wh',qty:i===0?1:5,kind:'opening' as const,refType:'opening',refId:'rank-'+sku})));
 await f.db.insert(salesOrders).values({id:'rank-hold',orderNo:'RANK-HOLD',quoteType:'HRC',customerName:'Test',ownerId:'emp',createdBy:'emp',orderDate:'2026-11-01',warehouseId:'pos-wh',channel:'pos',status:'confirmed',holdsStock:true,total:1,createdAt:at,updatedAt:at});
 await f.db.insert(salesOrderLines).values({id:'rank-line',orderId:'rank-hold',sku:skus[0],name:'Held',qty:1,unitPrice:1,amount:1,lineNo:1});
 const url='/pos/catalog?registerId='+f.registerId+'&q=lhc32&limit=1';
 const first=await f.call(url,f.emp);assert.equal(first.status,200,JSON.stringify(first.data));assert.equal(first.data.products[0].sku,'LHC32-B');assert.equal(first.data.products[0].available,5);
 assert.equal((await f.call(url+'&offset=1',f.emp)).data.products[0].sku,'LHC32-C');
 assert.equal((await f.call(url+'&offset=2',f.emp)).data.products[0].sku,'LHC32-A');
 const exact=await f.call('/pos/catalog?registerId='+f.registerId+'&q=LHC32-A&scan=1',f.emp);assert.equal(exact.data.exactSku,'LHC32-A');assert.equal(exact.data.products[0].available,0);
 await postMoves(f.db as never,'mgr',[{sku:'LHC32-C',warehouseId:'pos-wh',qty:-5,kind:'adjust',refType:'adjustment',refId:'rank-change'}]);
 const moved=await f.call(url+'&offset=1&searchVersion='+encodeURIComponent(first.data.searchVersion),f.emp);
 assert.equal(moved.data.searchRestart,true,'changed ordering must restart instead of skipping a product');
 await f.db.delete(stockMoves).where(eq(stockMoves.warehouseId,'pos-wh'));
 const unopened=await f.call(url,f.emp);assert.equal(unopened.data.products[0].sku,'LHC32-A','positive stock B is not promoted in an unopened warehouse');
 assert.equal(unopened.data.products[0].stockStatus,'unopened');

});

test('stock-first ranking follows background reservations and does not promote unknown or unopened stock',async()=>{
 const {stockFirst}=await import(new URL('../../trial-ui/pos-stock-cache.js',import.meta.url).href);
 const c=createPosStockCache(),items=[{sku:'LHC32-A',name:'A'},{sku:'LHC32-B',name:'B'}];
 c.adopt({version:1,base:'base',registerId:'r',warehouseId:'w',pricePolicyId:'p',warehouseReady:true,asOf:'2026-12-02T00:00:00Z',catalog:items,rows:[['LHC32-A',1,5,5,[]],['LHC32-B',1,2,0,[]]]},'u');
 const ranked=()=>stockFirst(items,(p:any)=>c.get(p.sku,'r','p','u')).map((p:any)=>p.sku);
 assert.deepEqual(ranked(),['LHC32-B','LHC32-A']);
 c.merge({version:1,delta:true,base:'base',registerId:'r',warehouseId:'w',pricePolicyId:'p',warehouseReady:true,asOf:'2026-12-02T00:01:00Z',rows:[],held:[['LHC32-B',2]]},'u');
 assert.deepEqual(ranked(),['LHC32-A','LHC32-B']);
 const unknown=[{sku:'unknown',available:NaN},{sku:'unopened',available:20,stockStatus:'unopened'},{sku:'loading',available:20,loading:true},{sku:'ready',available:1}];
 assert.deepEqual(stockFirst(unknown).map((p:any)=>p.sku),['ready','unknown','unopened','loading']);
});

test('POS pagination fingerprint ignores unrelated SKU stock and holds, but detects matching availability groups',async()=>{
 const f=await setup(),at=new Date().toISOString();
 const skus=Array.from({length:65},(_,i)=>'LHC32-'+String(i).padStart(3,'0'));
 await f.db.insert(products).values(skus.map(sku=>({sku,name:sku,brand:'LocknLock',updatedAt:at})));
 await f.db.insert(productPrices).values(skus.map(sku=>({sku,policyId:'retail-vat',price:1000})));
 await postMoves(f.db as never,'mgr',skus.map(sku=>({sku,warehouseId:'pos-wh',qty:5,kind:'opening' as const,refType:'opening',refId:'scope-'+sku})));
 const url='/pos/catalog?registerId='+f.registerId+'&q=lhc32&limit=60';
 const first=await f.call(url,f.emp);assert.equal(first.status,200);assert.equal(first.data.products.length,60);
 const exhausted=await f.call(url+'&offset=120&searchVersion='+encodeURIComponent(first.data.searchVersion),f.emp);assert.equal(exhausted.data.searchRestart,undefined);assert.deepEqual(exhausted.data.products,[]);
 const next=()=>f.call(url+'&offset=60&searchVersion='+encodeURIComponent(first.data.searchVersion),f.emp);
 await postMoves(f.db as never,'mgr',[{sku:'00123',warehouseId:'pos-wh',qty:1,kind:'adjust',refType:'adjustment',refId:'outside-query'}]);
 let page=await next();assert.equal(page.data.searchRestart,undefined,'unrelated stock must not restart search');assert.equal(page.data.products.length,5);
 await f.db.insert(salesOrders).values({id:'outside-hold',orderNo:'OUTSIDE-HOLD',quoteType:'HRC',customerName:'Test',ownerId:'emp',createdBy:'emp',orderDate:'2026-11-01',warehouseId:'pos-wh',channel:'pos',status:'confirmed',holdsStock:true,total:1,createdAt:at,updatedAt:at});
 await f.db.insert(salesOrderLines).values({id:'outside-line',orderId:'outside-hold',sku:'00123',name:'Other',qty:2,unitPrice:1,amount:2,lineNo:1});
 page=await next();assert.equal(page.data.searchRestart,undefined,'unrelated hold must not restart search');
 await postMoves(f.db as never,'mgr',[{sku:skus[0]!,warehouseId:'pos-wh',qty:-1,kind:'adjust',refType:'adjustment',refId:'same-group'}]);
 page=await next();assert.equal(page.data.searchRestart,undefined,'positive-to-positive stock keeps the ranking group');
 assert.equal(new Set([...first.data.products,...page.data.products].map((p:any)=>p.sku)).size,65);
 await postMoves(f.db as never,'mgr',[{sku:skus[0]!,warehouseId:'pos-wh',qty:-4,kind:'adjust',refType:'adjustment',refId:'cross-group'}]);
 assert.equal((await next()).data.searchRestart,true,'matching product crossing availability group restarts safely');
 const soldOut=await f.call(url,f.emp);
 await postMoves(f.db as never,'mgr',[{sku:skus[0]!,warehouseId:'pos-wh',qty:1,kind:'adjust',refType:'adjustment',refId:'back-in-group'}]);
 const restored=await f.call(url+'&offset=60&searchVersion='+encodeURIComponent(soldOut.data.searchVersion),f.emp);
 assert.equal(restored.data.searchRestart,true,'out-to-available also restarts');
 assert.equal((await next()).data.searchRestart,undefined,'same ID ordering and groups restore the original fingerprint');
 await f.db.insert(salesOrderLines).values({id:'matching-line',orderId:'outside-hold',sku:skus[0]!,name:'Matching',qty:1,unitPrice:1,amount:1,lineNo:2});
 assert.equal((await next()).data.searchRestart,true,'matching reservation that exhausts stock changes the group');

});
