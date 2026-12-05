import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setup} from '../helpers/pos-fixture.ts';
import {posRegisters,posShifts} from '../../src/modules/sales/pos-schema.ts';
import {salesOrders} from '../../src/modules/sales/schema.ts';
import {hrPayslips,hrSalaryProfiles} from '../../src/modules/hr/schema.ts';
import {auditLogs} from '../../src/core/db/schema.ts';
import {teamPayrollRevenues} from '../../src/app/team-payroll-revenues.ts';
const month='2026-11',path='/hr/store-revenue/'+month,now='2026-11-06T01:00:00Z';
async function seed(){
 const f=await setup(),[register]=await f.db.select().from(posRegisters).where(eq(posRegisters.id,f.registerId));
 await f.db.insert(posRegisters).values({...register!,id:'ml-register',name:'ML'});
 const sources='/hr/team-revenue-sources/'+month;
 assert.equal((await f.call(sources,f.mgr,'PUT',{bnRegisterId:'ml-register',lockRegisterId:f.registerId,bonusMode:'threshold',reason:'Nguồn kiểm thử',version:(await f.call(sources,f.mgr)).data.version})).status,200);
 await f.open(f.mgr);const [base]=await f.db.select().from(posShifts);
 await f.db.insert(hrSalaryProfiles).values({memberId:'emp',effectiveMonth:'2026-10',payrollGroup:'lock',positionLabel:'NVBH',baseSalary:5200000,teamBonus:true,updatedBy:'mgr',updatedAt:now});
 const order=(id:string,subtotal:number)=>f.db.insert(salesOrders).values({id,orderNo:id,quoteType:'HRC',customerName:'Khách',ownerId:'mgr',createdBy:'mgr',orderDate:'2026-11-06',status:'confirmed',subtotal,total:subtotal,channel:'pos',shiftId:base!.id,createdAt:now,updatedAt:now});
 await order('o1',250_000_000);
 return {...f,order};
}
test('Manager overrides one store revenue with a reason; payroll uses it, the automatic figure stays visible',async()=>{
 const f=await seed();
 const put=(body:Record<string,unknown>,who=f.mgr)=>f.call(path,who,'PUT',{group:'lock',reason:'Đơn POS-12 ghi nhầm cửa hàng ML',expectedAuto:250_000_000,...body});
 assert.equal((await put({amount:310_000_000},f.emp)).status,403);
 assert.equal((await put({amount:310_000_000,reason:'x'})).status,400,'a reason is required');
 assert.equal((await put({amount:-1})).status,400);assert.equal((await put({amount:1.5})).status,400);
 assert.equal((await put({amount:310_000_000,expectedAuto:1})).status,409,'the automatic figure the Manager saw must be current');
 const r=await put({amount:310_000_000});assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(r.data.revenue,310_000_000);assert.equal(r.data.auto,250_000_000);
 let x=await teamPayrollRevenues(f.db,month);assert.equal(x!.lock.revenue,310_000_000);assert.equal(x!.lock.auto,250_000_000);assert.match(x!.lock.override!.reason,/POS-12/);
 assert.equal(x!.bn.override,null);assert.equal(x!.bn.revenue,0);
 assert(x!.bonuses!.lock.fund>0,'store bonus is allocated on the overridden revenue (over the 300M target)');
 const board=(await f.call('/hr/payroll/'+month,f.mgr)).data;assert.equal(board.groupMonth.lockRevenue,310_000_000);assert.equal(board.groupMonth.teamRevenue.lock.override.amount,310_000_000);
 // Automatic figure changes after the override: still overridden, the stale base is shown, a new save needs the new figure.
 await f.order('o2',10_000_000);x=await teamPayrollRevenues(f.db,month);assert.equal(x!.lock.revenue,310_000_000);assert.equal(x!.lock.override!.autoAmount,250_000_000);assert.equal(x!.lock.auto,260_000_000);
 assert.equal((await put({amount:null})).status,409);
 assert.equal((await put({amount:null,expectedAuto:260_000_000,reason:'Đã sửa đơn gốc'})).status,200);
 x=await teamPayrollRevenues(f.db,month);assert.equal(x!.lock.revenue,260_000_000);assert.equal(x!.lock.override,null);
 assert.equal((await put({amount:null,expectedAuto:260_000_000})).status,409,'nothing to clear');
 assert.deepEqual((await f.db.select().from(auditLogs).where(eq(auditLogs.entityId,'lock:'+month))).map(a=>a.action).sort(),['store-revenue-override','store-revenue-override-clear']);
});
test('no override once a payslip of that store is locked, or before the store sources are configured',async()=>{
 const f=await seed();
 await f.db.insert(hrPayslips).values({memberId:'emp',month,payrollGroup:'lock',gross:1,net:1,confirmedBy:'mgr',confirmedAt:now});
 const r=await f.call(path,f.mgr,'PUT',{group:'lock',amount:1,reason:'Thử sau chốt',expectedAuto:250_000_000});assert.equal(r.status,409);assert.match(r.data.error??r.data.message??JSON.stringify(r.data),/phiếu lương chốt/);
 assert.equal((await f.call(path,f.mgr,'PUT',{group:'bn',amount:1,reason:'Cửa hàng khác vẫn được',expectedAuto:0})).status,200);
 assert.equal((await f.call('/hr/store-revenue/2026-11x',f.mgr,'PUT',{group:'bn',amount:1,reason:'abc',expectedAuto:0})).status,400);
 assert.equal((await f.call('/hr/store-revenue/2027-01',f.mgr,'PUT',{group:'bn',amount:1,reason:'abc',expectedAuto:0})).status,200,'the latest configured sources apply to later months');
});
