import {contractTest as test,assert} from '../TEST_TEMPLATE.ts';
import {setup} from '../helpers/pos-fixture.ts';
import {eq} from 'drizzle-orm';
import {posRegisters,posShifts,webStoreOrders} from '../../src/modules/sales/pos-schema.ts';
import {deliveredRevenueOverrides} from '../../src/modules/hr/delivered-revenue-schema.ts';
import {salesOrders,salesOrderLines,deliveries,deliveryLines} from '../../src/modules/sales/schema.ts';
import {posReturns} from '../../src/modules/sales/return-schema.ts';
import {quotations} from '../../src/modules/quotes/schema.ts';
import {employees} from '../../src/modules/staff/schema.ts';
import {hrSalaryProfiles,hrPayrollSettings} from '../../src/modules/hr/schema.ts';
import {deliveredRevenue,deliveredShare,vietnamDay,deliveredFromMonth,webGoodsNet} from '../../src/app/delivered-revenue.ts';

// Dữ liệu giả hoàn toàn (PGlite). Mốc mặc định: đơn từ tháng 12/2026 tính theo ngày giao thành công.
const now='2026-12-01T01:00:00Z';
async function seed(){
 const f=await setup(),[register]=await f.db.select().from(posRegisters).where(eq(posRegisters.id,f.registerId));
 await f.db.insert(posRegisters).values({...register!,id:'ml-register',name:'ML cùng kho Lock'});
 const version=(await f.call('/hr/team-revenue-sources/2026-11',f.mgr)).data.version;
 assert.equal((await f.call('/hr/team-revenue-sources/2026-11',f.mgr,'PUT',{version,bnRegisterId:'ml-register',lockRegisterId:f.registerId,bonusMode:'tiers',reason:'Nguồn kiểm thử'})).status,200);
 await f.open();const [shift]=await f.db.select().from(posShifts);
 await f.db.update(employees).set({positionId:'sale'}).where(eq(employees.id,'emp'));
 await f.db.insert(hrSalaryProfiles).values({memberId:'emp',effectiveMonth:'2026-10',payrollGroup:'sale',positionLabel:'SALE',baseSalary:5_000_000,kpiEnabled:true,updatedBy:'mgr',updatedAt:now});
 const order=async(id:string,extra:Record<string,unknown>={})=>{await f.db.insert(salesOrders).values({id,orderNo:id,quoteType:'HRC',customerName:'Khách kiểm thử',ownerId:'emp',createdBy:'emp',orderDate:'2026-12-02',status:'confirmed',subtotal:100_000_000,total:108_000_000,channel:'crm',createdAt:now,updatedAt:now,...extra});};
 const crm=async(id:string,qty=10,extra:Record<string,unknown>={})=>{
  await f.db.insert(quotations).values({id:'q-'+id,creatorId:'emp',quoteNo:'BG-'+id,quoteType:'HRC',customer:'Khách',data:JSON.stringify({rows:[{name:'Sản phẩm',sku:'00123',qty,price:10_000_000,commission:{mode:'percent',value:5}}]}),createdAt:'',updatedAt:''});
  await order(id,{quoteId:'q-'+id,...extra});
  await f.db.insert(salesOrderLines).values({id:'l-'+id,orderId:id,lineNo:1,sku:'00123',name:'Sản phẩm',qty,unitPrice:10_000_000,amount:100_000_000});
 };
 let n=0;const ship=async(orderId:string,lineId:string,qty:number,status:'delivered'|'failed'|'planned',deliveredAt:string|null)=>{const id='d'+(++n);
  await f.db.insert(deliveries).values({id,deliveryNo:'GH-'+id,orderId,plannedDate:'2026-12-05',status,deliveredAt,createdBy:'mgr',createdAt:now,updatedAt:now});
  await f.db.insert(deliveryLines).values({deliveryId:id,orderLineId:lineId,qty});return id;};
 return {...f,order,crm,ship,shift:shift!};
}
const report=async(f:Awaited<ReturnType<typeof seed>>,month='2026-12')=>{const r=await f.call('/hr/delivered-revenue/'+month,f.mgr);assert.equal(r.status,200,JSON.stringify(r.data));return r.data;};

test('helpers: Vietnam day boundary, cutover month and value share of shipped lines',()=>{
 assert.equal(vietnamDay('2026-12-31T16:59:59Z'),'2026-12-31');assert.equal(vietnamDay('2026-12-31T17:00:00Z'),'2027-01-01');assert.equal(vietnamDay('2026-12-05'),'2026-12-05');assert.equal(vietnamDay(null),null);
 assert.equal(deliveredFromMonth(202612),'2026-12');assert.equal(deliveredFromMonth(0),null);assert.equal(deliveredFromMonth(202613),null);
 const lines=[{id:'a',qty:10,amount:900},{id:'b',qty:1,amount:100}];
 assert.equal(deliveredShare(lines,[{orderLineId:'a',qty:5}]),0.45);assert.equal(deliveredShare(lines,[{orderLineId:'a',qty:10},{orderLineId:'b',qty:1}]),1);
 assert.equal(deliveredShare([{id:'z',qty:4,amount:0}],[{orderLineId:'z',qty:1}]),0.25);
});

test('Sale revenue follows successful delivery date per shipment, net of commission; old orders and failed trips are ignored',async()=>{
 const f=await seed();
 await f.crm('split');
 await f.ship('split','l-split',6,'delivered','2026-12-05');           // 60% × 95tr = 57tr trong tháng 12
 await f.ship('split','l-split',2,'failed',null);                      // giao thất bại: không tính
 await f.ship('split','l-split',4,'delivered','2026-12-31T17:30:00Z');  // 00:30 ngày 01/01 giờ VN → tháng 1
 await f.crm('late-night');await f.ship('late-night','l-late-night',10,'delivered','2026-12-31T16:30:00Z'); // 23:30 ngày 31/12 giờ VN → tháng 12
 await f.crm('waiting');                                                // đã duyệt, chưa giao → chờ giao
 await f.crm('november',10,{orderDate:'2026-11-28'});await f.ship('november','l-november',10,'delivered','2026-12-03'); // trước mốc: cách mới không tính lại
 await f.crm('cancelled',10,{status:'cancelled'});await f.ship('cancelled','l-cancelled',10,'delivered','2026-12-04');
 const d=await report(f);assert.equal(d.active,true);assert.equal(d.fromMonth,'2026-12');
 const emp=d.members.find((m:any)=>m.id==='emp');
 assert.equal(emp.delivered,57_000_000+95_000_000);
 assert.equal(emp.pending,95_000_000,'only goods not yet delivered at all are pending; the January trip of "split" is already delivered');
 assert.ok(!d.events.some((e:any)=>e.orderId==='november'||e.orderId==='cancelled'));
 assert.deepEqual(d.events.filter((e:any)=>e.orderId==='split').map((e:any)=>[e.date,e.amount]),[['2026-12-05',57_000_000]]);
 const jan=await report(f,'2027-01');assert.deepEqual(jan.events.filter((e:any)=>e.orderId==='split').map((e:any)=>[e.date,e.amount]),[['2027-01-01',38_000_000]]);
 assert.equal(emp.old,3*95_000_000,'old method counts approved December orders by order date, as today');
});

test('store side: POS counter sale on sale date, COD on GHN delivery date, approved return deducted in its approval month; Sale Admin excluded',async()=>{
 const f=await seed();
 await f.order('counter',{channel:'pos',shiftId:f.shift.id,status:'delivered',orderDate:'2026-12-04',subtotal:10_000_000,total:10_800_000});
 await f.order('cod',{channel:'pos',shiftId:f.shift.id,status:'confirmed',orderDate:'2026-12-04',subtotal:20_000_000,total:21_600_000});
 await f.db.insert(salesOrderLines).values({id:'l-cod',orderId:'cod',lineNo:1,sku:'00123',name:'Sản phẩm',qty:1,unitPrice:20_000_000,amount:20_000_000});
 await f.ship('cod','l-cod',1,'delivered','2026-12-06T03:00:00Z');
 await f.db.insert(posReturns).values({id:'r1',returnNo:'TH-1',source:'pos',orderId:'counter',registerId:f.registerId,warehouseId:'pos-wh',createdShiftId:f.shift.id,kind:'return',status:'completed',reason:'Khách trả',subtotal:1_000_000,tax:80_000,total:1_080_000,sourceSnapshot:'{}',requestKey:'k1',createdBy:'mgr',createdAt:now,approvedBy:'mgr',approvedAt:'2026-12-10T02:00:00Z',updatedAt:now});
 await f.db.insert(employees).values({...(await f.db.select().from(employees).where(eq(employees.id,'emp')))[0]!,id:'admin1',email:'admin1@x.vn',name:'Sale Admin',positionId:'sale-admin'});
 await f.crm('by-admin',10,{ownerId:'admin1'});await f.ship('by-admin','l-by-admin',10,'delivered','2026-12-07');
 const d=await report(f);
 assert.equal(d.stores.lock.pos,10_000_000+20_000_000-1_000_000);assert.equal(d.stores.bn.pos,0);
 assert.deepEqual(d.events.filter((e:any)=>e.channel==='pos').map((e:any)=>[e.orderId,e.kind,e.date,e.amount]),[['counter','counter','2026-12-04',10_000_000],['cod','delivery','2026-12-06',20_000_000],['counter','return','2026-12-10',-1_000_000]]);
 assert.ok(!d.members.some((m:any)=>m.id==='admin1'),'Sale Admin keeps the old method');
});

test('manager only, inactive before the cutover month or when switched off, and writes nothing',async()=>{
 const f=await seed();await f.crm('x');await f.ship('x','l-x',10,'delivered','2026-12-05');
 assert.equal((await f.call('/hr/delivered-revenue/2026-12',f.emp)).status,403);
 assert.equal((await f.call('/hr/delivered-revenue/2026-13',f.mgr)).status,400);
 assert.equal((await report(f,'2026-11')).active,false);
 const before=JSON.stringify(await f.db.select().from(salesOrders));
 await f.db.insert(hrPayrollSettings).values({effectiveMonth:'2026-12',params:JSON.stringify({deliveredRevenueFrom:0}),updatedBy:'mgr',updatedAt:now});
 assert.equal((await report(f)).active,false);
 assert.equal(JSON.stringify(await f.db.select().from(salesOrders)),before);
 assert.equal((await deliveredRevenue(f.db,'2026-12')).active,false);
});

test('Overview shows the delivered-date comparison next to current numbers, scoped like the rest of the dashboard',async()=>{
 const f=await seed();await f.crm('ov');await f.ship('ov','l-ov',10,'delivered','2026-12-05');
 await f.order('ov-counter',{channel:'pos',shiftId:f.shift.id,status:'delivered',orderDate:'2026-12-04',subtotal:10_000_000,total:10_800_000});
 const store=await f.call('/dashboard/store?month=2026-12',f.mgr);assert.equal(store.status,200,JSON.stringify(store.data));
 const lock=store.data.stores.find((s:any)=>s.key==='lock');assert.deepEqual(lock.delivered,{revenue:10_000_000,crm:0,pos:10_000_000,web:0,from:'2026-12'});
 const kpi=await f.call('/dashboard/kpi?from=2026-12&to=2026-12&month=2026-12',f.emp);assert.equal(kpi.status,200,JSON.stringify(kpi.data));
 const own=(kpi.data.members??kpi.data.rows??[]).find((m:any)=>m.id==='emp');assert.ok(own,JSON.stringify(kpi.data).slice(0,300));
 assert.deepEqual(own.delivered,{amount:95_000_000,pending:0,issues:0,from:'2026-12'});
 const nov=await f.call('/dashboard/store?month=2026-11',f.mgr);assert.equal(nov.data.stores.find((s:any)=>s.key==='lock').delivered,null);
});

// Rà lỗ hổng (01/12/2026): mỗi ca dưới đây phải hỏng trên bản #908 và đạt sau khi sửa.
test('loophole: a delivery dated before the order date is recognised on the order date, never in an earlier month',async()=>{
 const f=await seed();await f.crm('backdated',10,{orderDate:'2026-12-03'});await f.ship('backdated','l-backdated',10,'delivered','2026-11-25');
 const d=await report(f);assert.deepEqual(d.events.filter((e:any)=>e.orderId==='backdated').map((e:any)=>[e.date,e.amount]),[['2026-12-03',95_000_000]]);
 assert.ok(d.issues.some((i:any)=>i.orderId==='backdated'&&/trước ngày đơn/.test(i.reason)));
});
test('loophole: inconsistent trips cannot recognise more than the whole order; split trips add up to the order net exactly',async()=>{
 const f=await seed();
 await f.crm('over');await f.ship('over','l-over',10,'delivered','2026-12-05');await f.ship('over','l-over',10,'delivered','2026-12-06');
 await f.crm('thirds',3);await f.db.update(salesOrderLines).set({amount:100_000_001}).where(eq(salesOrderLines.id,'l-thirds'));await f.db.update(salesOrders).set({subtotal:100_000_001}).where(eq(salesOrders.id,'thirds'));
 for(const day of ['2026-12-07','2026-12-08','2026-12-09'])await f.ship('thirds','l-thirds',1,'delivered',day);
 const d=await report(f),sum=(id:string)=>d.events.filter((e:any)=>e.orderId===id).reduce((s:number,e:any)=>s+e.amount,0);
 assert.equal(sum('over'),95_000_000,'never above the order net');assert.ok(d.issues.some((i:any)=>i.orderId==='over'&&/vượt/.test(i.reason)));
 // Net = 100.000.001 − hoa hồng 5% × (10tr × 3) = 98.500.001; ba đợt 1/3 phải cộng lại đúng số này.
 assert.equal(sum('thirds'),98_500_001,'thirds add up to the order net, no lost or extra đồng');
 assert.deepEqual(d.events.filter((e:any)=>e.orderId==='thirds').map((e:any)=>e.amount),[32_833_334,32_833_333,32_833_334]);
});
test('loophole: delivered POS orders without a successful trip and cancelled orders with delivered goods are reported, not silently dropped',async()=>{
 const f=await seed();
 await f.order('pos-failed',{channel:'pos',shiftId:f.shift.id,status:'delivered',orderDate:'2026-12-04',subtotal:5_000_000,total:5_400_000});
 await f.db.insert(salesOrderLines).values({id:'l-pos-failed',orderId:'pos-failed',lineNo:1,sku:'00123',name:'Sản phẩm',qty:1,unitPrice:5_000_000,amount:5_000_000});
 await f.ship('pos-failed','l-pos-failed',1,'failed',null);
 await f.crm('cancel-after',10,{status:'cancelled'});await f.ship('cancel-after','l-cancel-after',4,'delivered','2026-12-05');
 const d=await report(f);
 assert.ok(d.issues.some((i:any)=>i.orderId==='pos-failed'),JSON.stringify(d.issues));
 assert.ok(d.issues.some((i:any)=>i.orderId==='cancel-after'&&/huỷ/.test(i.reason)),JSON.stringify(d.issues));
 assert.ok(!d.events.some((e:any)=>e.orderId==='cancel-after'),'a cancelled order earns nothing until goods are returned or the order is reopened');
});

// Bản 2 (09/12/2026): đơn web ghi nhận ngày hoàn tất; Manager chuyển tháng có lý do, huỷ được, giữ lịch sử.
const webOrder=async(f:Awaited<ReturnType<typeof seed>>,id:string,extra:Record<string,unknown>={})=>f.db.insert(webStoreOrders).values({id,source:'lock',externalId:id,orderNo:'W-'+id,registerId:f.registerId,status:'processing',total:1_110_000,
 lines:JSON.stringify([{sku:'00123',name:'Hộp',quantity:2,subtotal:1_080_000,total:1_080_000,totalTax:0}]),financialSnapshot:JSON.stringify({shippingTotal:30_000}),orderedAt:'2026-12-03T02:00:00Z',updatedAt:now,...extra});

test('web goods value: VAT-inclusive web price is converted to ex-VAT by the register rate; edited CRM carts with a tax rate use their own subtotal',()=>{
 const raw={lines:JSON.stringify([{sku:'A',name:'A',quantity:1,total:1_080_000,totalTax:0}]),financialSnapshot:'{}',crmEditSnapshot:'{}'};
 assert.equal(webGoodsNet(raw,8),1_000_000);
 const edited={...raw,crmEditSnapshot:JSON.stringify({revision:1,cart:{lines:[{sku:'A',qty:1,unitPrice:1_080_000,taxRate:8}],orderDiscount:80_000,shippingFee:30_000,feeAmount:0}})};
 assert.equal(webGoodsNet(edited,8),925_926,'order discount reduces goods value, shipping is not revenue');
 assert.equal(webGoodsNet({...raw,lines:'not json'},8),null);
});

test('web order: completion date is stamped by the database on every path and counted for the store of its register, ex-VAT, without shipping',async()=>{
 const f=await seed();
 await webOrder(f,'w1');
 let [row]=await f.db.select().from(webStoreOrders).where(eq(webStoreOrders.id,'w1'));assert.equal(row!.deliveredAt,null);
 await f.db.update(webStoreOrders).set({status:'completed',ghnStatus:'delivered'}).where(eq(webStoreOrders.id,'w1'));
 [row]=await f.db.select().from(webStoreOrders).where(eq(webStoreOrders.id,'w1'));
 assert.ok(row!.deliveredAt&&row!.deliveredAtSource==='status','trigger stamps the first completion');
 await f.db.update(webStoreOrders).set({deliveredAt:'2026-12-05T03:00:00Z'}).where(eq(webStoreOrders.id,'w1'));
 await f.db.update(webStoreOrders).set({status:'completed',updatedAt:'2026-12-20T00:00:00Z'}).where(eq(webStoreOrders.id,'w1'));
 [row]=await f.db.select().from(webStoreOrders).where(eq(webStoreOrders.id,'w1'));assert.equal(row!.deliveredAt,'2026-12-05T03:00:00Z','later updates never move the first completion date');
 await webOrder(f,'w-old',{status:'completed',deliveredAt:'2026-12-08T03:00:00Z',deliveredAtSource:'backfill'});
 await webOrder(f,'w-refunded',{status:'refunded',deliveredAt:'2026-12-06T03:00:00Z',deliveredAtSource:'status'});
 await webOrder(f,'w-waiting');
 await webOrder(f,'w-nov',{orderedAt:'2026-11-28T02:00:00Z',status:'completed',deliveredAt:'2026-12-02T03:00:00Z',deliveredAtSource:'status'});
 const d=await report(f);
 assert.deepEqual(d.events.filter((e:any)=>e.channel==='web').map((e:any)=>[e.orderId,e.date,e.amount,e.group,!!e.estimated]),[['w1','2026-12-05',1_000_000,'lock',false],['w-old','2026-12-08',1_000_000,'lock',true]]);
 assert.equal(d.stores.lock.web,2_000_000);assert.equal(d.stores.lock.delivered,2_000_000);assert.equal(d.stores.bn.web,0);
 assert.ok(d.issues.some((i:any)=>i.orderId==='w-refunded'&&/huỷ \/ hoàn/.test(i.reason)),JSON.stringify(d.issues));
 assert.ok(d.issues.some((i:any)=>/1 đơn web .*ước tính/.test(i.reason)),JSON.stringify(d.issues));
 assert.ok(!d.members.some((m:any)=>m.delivered>0),'web orders count for the store, not for a Sale');
});

test('manager override: moves one recognition to another month with a reason, validated by the server, voidable, history kept',async()=>{
 const f=await seed();await f.crm('mv');const trip=await f.ship('mv','l-mv',10,'delivered','2026-12-05');
 const body={month:'2026-12',kind:'delivery',refId:trip,targetMonth:'2027-01',reason:'Khách ký nhận đầu tháng 1'};
 assert.equal((await f.call('/hr/delivered-revenue/overrides',f.emp,'POST',body)).status,403);
 assert.equal((await f.call('/hr/delivered-revenue/overrides',f.mgr,'POST',{...body,reason:'  '})).status,400);
 assert.equal((await f.call('/hr/delivered-revenue/overrides',f.mgr,'POST',{...body,targetMonth:'2026-11'})).status,400,'never before the cutover month');
 assert.equal((await f.call('/hr/delivered-revenue/overrides',f.mgr,'POST',{...body,targetMonth:'2026-12'})).status,400);
 assert.equal((await f.call('/hr/delivered-revenue/overrides',f.mgr,'POST',{...body,refId:'nope'})).status,404);
 const made=await f.call('/hr/delivered-revenue/overrides',f.mgr,'POST',body);assert.equal(made.status,201,JSON.stringify(made.data));
 const dec=await report(f);assert.ok(!dec.events.some((e:any)=>e.orderId==='mv'));assert.equal(dec.members.find((m:any)=>m.id==='emp')?.delivered??0,0);
 assert.equal(dec.overrides.length,1);assert.equal(dec.overrides[0].targetMonth,'2027-01');
 const jan=await report(f,'2027-01');const moved=jan.events.find((e:any)=>e.orderId==='mv');
 assert.deepEqual([moved.date,moved.originalDate,moved.amount,moved.override.reason],['2027-01-01','2026-12-05',95_000_000,'Khách ký nhận đầu tháng 1']);
 assert.equal((await f.call('/hr/delivered-revenue/overrides',f.mgr,'POST',{...body,month:'2027-01',targetMonth:'2027-02'})).status,409,'void the old move first');
 assert.equal((await f.call(`/hr/delivered-revenue/overrides/${made.data.id}/void`,f.mgr,'POST',{reason:''})).status,400);
 assert.equal((await f.call(`/hr/delivered-revenue/overrides/${made.data.id}/void`,f.mgr,'POST',{reason:'Nhập nhầm'})).status,200);
 assert.equal((await f.call(`/hr/delivered-revenue/overrides/${made.data.id}/void`,f.mgr,'POST',{reason:'Lần hai'})).status,404);
 const back=await report(f);assert.deepEqual(back.events.filter((e:any)=>e.orderId==='mv').map((e:any)=>[e.date,e.amount]),[['2026-12-05',95_000_000]]);
 const rows=await f.db.select().from(deliveredRevenueOverrides);assert.equal(rows.length,1);assert.equal(rows[0]!.voidReason,'Nhập nhầm');
 assert.equal(back.overrides[0].voidReason,'Nhập nhầm');
 // Đơn tháng 12 không được chuyển về trước tháng của đơn.
 await f.crm('jan',10,{orderDate:'2027-01-03'});const t2=await f.ship('jan','l-jan',10,'delivered','2027-01-04');
 assert.equal((await f.call('/hr/delivered-revenue/overrides',f.mgr,'POST',{month:'2027-01',kind:'delivery',refId:t2,targetMonth:'2026-12',reason:'x'})).status,400);
});

for(const [source,register,shop] of [['lock','LocknLock',6096731],['minhlong','Showroom Minh Long',885001]] as const){
 test(source+' GHN callback moves only its estimated POS and web events across the ICT month boundary',async()=>{
  const {mock}=await import('node:test');
  const {syncPosLockGhn}=await import('../../src/modules/sales/api/pos-ghn-sync.ts');
  const {stockMoves}=await import('../../src/modules/inventory/schema.ts');
  const {customerPayments}=await import('../../src/modules/sales/schema.ts');
  const {tasks}=await import('../../src/modules/tasks/schema.ts');
  const {webNotifications}=await import('../../src/modules/notifications/schema.ts');
  mock.timers.enable({apis:['Date'],now:new Date('2026-12-11T05:23:00Z')});
  try{
   const f=await seed(),official='2026-11-30T23:58:00+07:00';
   await f.db.insert(hrPayrollSettings).values({effectiveMonth:'2026-11',params:JSON.stringify({deliveredRevenueFrom:202611}),updatedBy:'mgr',updatedAt:now});
   await f.db.update(posRegisters).set({name:register}).where(eq(posRegisters.id,f.registerId));
   const made=await f.call('/pos/checkout',f.mgr,'POST',f.cart(f.shift.id,{fulfillmentMode:'cod',note:'GHN-POSDATE',delivery:{address:'Test',receiverName:'Fixture',receiverPhone:'0901234567',plannedDate:'2026-11-30'}}));
   assert.equal(made.status,201,JSON.stringify(made.data));
   await f.db.update(salesOrders).set({orderDate:'2026-11-29'}).where(eq(salesOrders.id,made.data.id));
   await f.db.insert(webStoreOrders).values({id:'web-date',orderNo:'WEB-DATE',source,externalId:'web-date',registerId:f.registerId,status:'processing',ghnOrderCode:'WEBDATE',orderedAt:'2026-11-29T01:00:00Z',updatedAt:now,lines:'[]'});
   f.env.ghnToken='fixture';f.env.ghnMlToken='fixture-ml';f.env.ghnMlShopId='885001';f.env.ghnWebhookToken='w'.repeat(40);
   f.env.ghnFetch=async()=>Response.json({data:{status:'delivered',is_partial_return:false}});
   const poll=await syncPosLockGhn(f.env);assert.equal(poll.updated,2,JSON.stringify(poll));assert.equal(poll.errors.length,1);
   const events=async(month:string)=>(await report(f,month)).events.filter((e:any)=>[made.data.id,'web-date'].includes(e.orderId));
   const before=await events('2026-12');assert.equal(before.length,2);assert.ok(before.every((e:any)=>e.estimated && e.date==='2026-12-11'));
   const effects=async()=>Promise.all([f.db.select().from(stockMoves),f.db.select().from(customerPayments),f.db.select().from(tasks),f.db.select().from(webNotifications)]);
   const baseline=await effects();
   const hook=(code:string,extra:Record<string,unknown>={})=>f.call('/integrations/ghn/pos-lock/webhook?token='+f.env.ghnWebhookToken,'','POST',{Type:'Switch_status',Status:'delivered',ShopID:shop,OrderCode:code,Time:official,IsPartialReturn:false,...extra});
   for(const code of ['POSDATE','WEBDATE']){
    const ignored=(await hook(code,{IsPartialReturn:true})).data;assert.equal(ignored.ignored,true);assert.equal(ignored.ok,code==='POSDATE');
    assert.equal((await hook(code,{ShopID:42})).status,403);
   }
   // A reused CRM row carrying a new waybill must never borrow the original waybill's marker.
   const [trip]=await f.db.select().from(deliveries).where(eq(deliveries.orderId,made.data.id));
   await f.db.update(deliveries).set({trackingCode:'POSREPLACED'}).where(eq(deliveries.id,trip!.id));
   await f.db.update(webStoreOrders).set({ghnOrderCode:'WEBREPLACED'}).where(eq(webStoreOrders.id,'web-date'));
   for(const code of ['POSDATE','POSREPLACED','WEBDATE','WEBREPLACED'])await hook(code);
   assert.equal((await f.db.select().from(deliveries).where(eq(deliveries.id,trip!.id)))[0]!.deliveredAt,trip!.deliveredAt);
   const web=async()=>(await f.db.select().from(webStoreOrders).where(eq(webStoreOrders.id,'web-date')))[0]!;
   assert.equal((await web()).deliveredAt,trip!.deliveredAt);
   const manual='2026-12-03T08:00:00Z';
   await f.db.update(deliveries).set({trackingCode:'POSDATE',confirmedBy:'mgr',confirmedStatus:'delivered',deliveredAt:manual}).where(eq(deliveries.id,trip!.id));
   await f.db.update(webStoreOrders).set({ghnOrderCode:'WEBDATE',deliveredAt:manual}).where(eq(webStoreOrders.id,'web-date'));
   for(const code of ['POSDATE','WEBDATE'])await hook(code);
   assert.equal((await web()).deliveredAt,manual);
   assert.equal((await f.db.select().from(deliveries).where(eq(deliveries.id,trip!.id)))[0]!.deliveredAt,manual);
   await f.db.update(deliveries).set({confirmedBy:null,confirmedStatus:null,deliveredAt:trip!.deliveredAt}).where(eq(deliveries.id,trip!.id));
   await f.db.update(webStoreOrders).set({deliveredAt:trip!.deliveredAt}).where(eq(webStoreOrders.id,'web-date'));
   assert.deepEqual(await events('2026-12'),before);
   for(const code of ['POSDATE','WEBDATE']){
    for(const time of [official,official,'2026-12-01T00:01:00+07:00']){
     const response=(await hook(code,{Time:time})).data;
     assert.equal(response.ok,code==='POSDATE',JSON.stringify(response));
     assert.equal(response.processingErrors.length,code==='POSDATE'?0:1);
    }
   }
   const november=await events('2026-11');
   assert.equal(november.length,2);assert.ok(november.every((e:any)=>e.date==='2026-11-30' && !e.estimated && e.dateSource==='ghn-callback'));
   assert.deepEqual(await events('2026-12'),[]);
   assert.deepEqual(await effects(),baseline);
   assert.equal((await web()).stockStatus,'blocked');
   await f.db.update(webStoreOrders).set({lines:JSON.stringify([{sku:'00123',quantity:1,total:100000}])}).where(eq(webStoreOrders.id,'web-date'));
   for(let n=0;n<2;n++){
    const response=(await hook('WEBDATE')).data;
    assert.equal(response.ok,true);assert.deepEqual(response.processingErrors,[]);assert.equal(response.updated,0);
   }
   assert.equal((await web()).stockStatus,'issued');assert.equal((await web()).deliveredAt,new Date(official).toISOString());
   const after=await effects();assert.equal(after[0].length,baseline[0].length+1);
   assert.deepEqual(after.slice(1),baseline.slice(1));
  }finally{mock.timers.reset();}
 });
}
