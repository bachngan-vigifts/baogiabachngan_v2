import {contractTest as test,assert} from '../TEST_TEMPLATE.ts';
import {setup} from '../helpers/pos-fixture.ts';
import {eq} from 'drizzle-orm';
import {posRegisters,posShifts} from '../../src/modules/sales/pos-schema.ts';
import {salesOrders,salesOrderLines,deliveries,deliveryLines} from '../../src/modules/sales/schema.ts';
import {posReturns} from '../../src/modules/sales/return-schema.ts';
import {quotations} from '../../src/modules/quotes/schema.ts';
import {employees} from '../../src/modules/staff/schema.ts';
import {hrSalaryProfiles,hrPayrollSettings} from '../../src/modules/hr/schema.ts';
import {deliveredRevenue,deliveredShare,vietnamDay,deliveredFromMonth} from '../../src/app/delivered-revenue.ts';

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
 const lock=store.data.stores.find((s:any)=>s.key==='lock');assert.deepEqual(lock.delivered,{revenue:10_000_000,crm:0,pos:10_000_000,from:'2026-12'});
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
