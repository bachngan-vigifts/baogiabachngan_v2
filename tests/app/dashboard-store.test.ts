import {contractTest as test,assert} from '../TEST_TEMPLATE.ts';
import {setup} from '../helpers/pos-fixture.ts';
import {eq} from 'drizzle-orm';
import {auditLogs} from '../../src/core/db/schema.ts';
import {posRegisters,posShifts} from '../../src/modules/sales/pos-schema.ts';
import {salesOrders} from '../../src/modules/sales/schema.ts';
import {hrSalaryProfiles} from '../../src/modules/hr/schema.ts';
import {employees,credentials} from '../../src/modules/staff/schema.ts';
import {storeManagers} from '../../src/modules/store/schema.ts';
import {hashPassword} from '../../src/core/auth/password.ts';
import {PASSWORD} from '../helpers/staff-fixture.ts';
import {storeBonusTiers,storeBonusRate,monthlyStoreBonus} from '../../src/modules/hr/domain/payroll.ts';
import {mergeParams} from '../../src/modules/hr/domain/params.ts';
const month='2026-11',path='/hr/team-revenue-sources/'+month,now='2026-11-06T01:00:00Z';
/** Hai cửa hàng: ML (emp, nhóm lương bn) và Lock (cashier2, nhóm lock theo vị trí). Ca mẫu (quầy Lock) do emp mở. */
async function seed(bonusMode='threshold'){
 const f=await setup(),[register]=await f.db.select().from(posRegisters).where(eq(posRegisters.id,f.registerId));
 await f.db.insert(posRegisters).values({...register!,id:'ml-register',name:'ML cùng kho Lock'});
 const config={bnRegisterId:'ml-register',lockRegisterId:f.registerId,bonusMode,reason:'Chọn nguồn kiểm thử',version:(await f.call(path,f.mgr)).data.version};
 assert.equal((await f.call(path,f.mgr,'PUT',config)).status,200);
 await f.open();const [base]=await f.db.select().from(posShifts);
 await f.db.insert(posShifts).values({...base!,id:'ml-shift',registerId:'ml-register',openKey:'ml-test-key',closedAt:base!.openedAt,countedCash:500000,expectedCash:500000,cashDifference:0,reportSnapshot:'{}'});
 await f.db.insert(hrSalaryProfiles).values({memberId:'emp',effectiveMonth:'2026-10',payrollGroup:'bn',positionLabel:'NVBH',baseSalary:5200000,teamBonus:true,updatedBy:'mgr',updatedAt:now});
 await f.db.insert(employees).values({id:'office',name:'Sale văn phòng',email:'office@x.vn',role:'employee',positionId:'sale',createdAt:now});
 await f.db.insert(credentials).values({memberId:'office',passwordHash:await hashPassword(PASSWORD,1000),version:0});
 const office=(await f.call('/login','','POST',{email:'office@x.vn',password:PASSWORD})).cookie;
 const order=async(id:string,subtotal:number,shiftId:string,extra:Record<string,unknown>={})=>{await f.db.insert(salesOrders).values({id,orderNo:id,quoteType:'HRC',customerName:'Khách kiểm thử',ownerId:'mgr',createdBy:'mgr',orderDate:'2026-11-06',status:'confirmed',subtotal,total:subtotal*1.08,channel:'pos',shiftId,createdAt:now,updatedAt:now,...extra});};
 return {...f,office,order,lockShift:base!.id};
}
const TIERS=[{at:255_000_000,rate:0.005,strict:false},{at:300_000_000,rate:0.01,strict:false},{at:360_000_000,rate:0.015,strict:true}];
const store=(r:any,key:string)=>r.data.stores.find((s:any)=>s.key===key);
test('store staff see only their own store with target, achievement, tiers and per-person sales',async()=>{
 const f=await seed();await f.order('ml-1',120_000_000,'ml-shift');await f.order('lock-1',80_000_000,f.lockShift);
 await f.order('ml-cancel',50_000_000,'ml-shift',{status:'cancelled'});await f.order('ml-oct',50_000_000,'ml-shift',{orderDate:'2026-10-31'});
 await f.db.insert(storeManagers).values({registerId:f.registerId,memberId:'cashier2',assignedBy:'mgr',assignedAt:now});
 const lock=await f.call('/dashboard/store?month='+month,f.other);assert.equal(lock.status,200,JSON.stringify(lock.data));assert.equal(lock.data.available,true);
 assert.deepEqual(lock.data.stores.map((s:any)=>s.key),['lock']);
 const l=store(lock,'lock');assert.equal(l.revenue,80_000_000);assert.equal(l.target,300_000_000);assert.equal(l.rate,0);assert.equal(l.bonusFund,0);
 assert.deepEqual(l.tiers,TIERS);
 // CHT luôn có tên trong cửa hàng; DS POS chia theo người mở ca (emp mở ca Lock).
 assert.deepEqual(l.members.map((m:any)=>[m.id,m.pos,m.storeManager]),[['emp',80_000_000,false],['cashier2',0,true]]);
 const ml=await f.call('/dashboard/store?month='+month,f.emp);assert.deepEqual(ml.data.stores.map((s:any)=>s.key),['bn','lock']);
 assert.equal(store(ml,'bn').revenue,120_000_000);assert.equal(ml.data.me,'emp');
 const office=await f.call('/dashboard/store?month='+month,f.office);assert.equal(office.status,200);assert.equal(office.data.available,false);assert.deepEqual(office.data.stores,[]);
 const all=await f.call('/dashboard/store?month='+month,f.mgr);assert.equal(all.data.scope,'company');assert.equal(all.data.stores.length,2);
 assert.equal((await f.call('/dashboard/store?month='+month,f.ncc)).status,403);
 assert.equal((await f.call('/dashboard/store?month=2026-13',f.emp)).status,400);
});
test('bonus rate and per-person estimate follow the payroll formula at each milestone',async()=>{
 const f=await seed();await f.order('ml-big',300_000_000,'ml-shift');
 const bn=store(await f.call('/dashboard/store?month='+month,f.mgr),'bn');
 assert.equal(bn.rate,0.01);assert.equal(bn.totalWeight,1);assert.equal(bn.bonusFund,3_000_000);
 assert.equal(bn.members.find((m:any)=>m.id==='emp').bonusAmount,3_000_000);
 // Cấu hình nguồn cũ "threshold" không còn chặn mốc 85%.
 const t=await seed('threshold');await t.order('ml-mid',260_000_000,'ml-shift');
 const tiered=store(await t.call('/dashboard/store?month='+month,t.emp),'bn');
 assert.deepEqual(tiered.tiers,TIERS);assert.equal(tiered.rate,0.005);assert.equal(tiered.bonusFund,1_300_000);
 assert.equal((await t.call('/dashboard/store?month=2026-10',t.emp)).data.available,false);
});
test('store bonus tiers mirror monthlyStoreBonus: same scale for both stores, 120% exactly stays at 1%',()=>{
 const p=mergeParams({});
 assert.equal(storeBonusRate(p,360_000_000),0.01);assert.equal(storeBonusRate(p,360_000_001),0.015);assert.equal(storeBonusRate(p,254_999_999),0);
 for(const g of ['bn','lock'] as const){
  const {tiers,split}=storeBonusTiers(p,g);assert.deepEqual(tiers,TIERS);
  for(const revenue of [0,254_999_999,255_000_000,299_999_999,300_000_000,359_999_999,360_000_000,360_000_001,500_000_000]){
   const rate=[...tiers].reverse().find(t=>t.strict?revenue>t.at:revenue>=t.at)?.rate??0;
   assert.equal(Math.round(revenue*rate/split),Math.round(monthlyStoreBonus(p,g,revenue)),`${g}/${revenue}`);
  }
 }
 // Sửa mức trong Tham số lương → cả hai cửa hàng theo.
 assert.equal(storeBonusRate(mergeParams({storeLevel1Rate:0.007}),260_000_000),0.007);
});

test('dashboard and payroll share the weighted store fund, including single-member reads',async()=>{
 const f=await seed();
 for(const id of ['seller-a','seller-b','seller-c']){
  await f.db.insert(employees).values({id,name:id,email:id+'@test.vn',role:'employee',positionId:'sales-ml',createdAt:now});
 }
 await f.db.insert(storeManagers).values({registerId:'ml-register',memberId:'emp',assignedBy:'mgr',assignedAt:now});
 await f.order('example',310_252_962,'ml-shift');
 const s=store(await f.call('/dashboard/store?month='+month,f.mgr),'bn');
 assert.equal(s.bonusFund,3_102_530);assert.equal(s.totalWeight,4.5);
 assert.equal(s.members.find((m:any)=>m.id==='emp').bonusAmount,1_034_177);
 assert.equal(s.members.reduce((n:number,m:any)=>n+m.bonusAmount,0),s.bonusFund);
 const board=(await f.call('/hr/payroll/'+month,f.mgr)).data;
 for(const m of s.members.filter((m:any)=>m.bonusWeight)){
  assert.equal(board.rows.find((r:any)=>r.member.id===m.id).payslip.income.find((l:any)=>l.key==='salesBonus').amount,m.bonusAmount);
 }
 const own=(await f.call('/members/emp/overview?month='+month,f.mgr)).data.payroll;
 assert.equal(own.payslip.income.find((l:any)=>l.key==='salesBonus').amount,1_034_177);
 // Exclude disabled and probation profiles; cashiers from another team contribute sales, never a second bonus share.
 await f.db.insert(hrSalaryProfiles).values([
  {memberId:'seller-a',effectiveMonth:month,payrollGroup:'bn',positionLabel:'TV',teamBonus:true,updatedBy:'mgr',updatedAt:now},
  {memberId:'seller-b',effectiveMonth:month,payrollGroup:'bn',positionLabel:'NVBH',teamBonus:false,updatedBy:'mgr',updatedAt:now},
 ]);
 const after=store(await f.call('/dashboard/store?month='+month+'&refresh=1',f.mgr),'bn');
 assert.equal(after.totalWeight,2.5);assert.equal(after.members.find((m:any)=>m.id==='seller-a').bonusAmount,0);
 assert.equal(after.members.find((m:any)=>m.id==='seller-b').bonusAmount,0);
});

test('CHT report responsibility replaces the configured amount once and settled salary stays frozen',async()=>{
 const f=await seed();
 const board=async()=>{const r=await f.call('/hr/payroll/'+month,f.mgr);assert.equal(r.status,200,JSON.stringify(r.data));return r.data.rows.find((r:any)=>r.member.id==='emp');};
 const before=await board();
 await f.db.insert(storeManagers).values({registerId:'ml-register',memberId:'emp',assignedBy:'mgr',assignedAt:now});
 const report=await f.call('/store/reports?registerId=ml-register&month='+month,f.mgr);assert.equal(report.status,200);
 const row=await board(),line=(r:any)=>r.payslip.income.find((l:any)=>l.key==='responsibility');
 assert.equal(line(row).amount,report.data.responsibility.total);
 assert.equal(row.payslip.gross-before.payslip.gross,line(row).amount-line(before).amount);
 assert.equal((await board()).payslip.gross,row.payslip.gross,'repeated reads never add again');
 const own=(await f.call('/members/emp/overview?month='+month,f.mgr)).data.payroll;
 assert.equal(line({payslip:own.payslip}).amount,line(row).amount);
 const pending=await f.call('/hr/members/emp/payslips/'+month,f.mgr,'POST',{confirmationHash:own.confirmationHash});assert.equal(pending.status,409);assert.equal(pending.data.code,'STORE_MANAGER_PENDING');
 const review=(await f.call('/hr/store-manager-payroll/'+month,f.mgr)).data.rows.find((r:any)=>r.id==='emp');
 assert.equal((await f.call('/hr/store-manager-payroll/'+month,f.mgr,'PUT',{memberId:'emp',version:review.version,adjustmentReason:'Đối chiếu phân bổ kho dùng chung',assessment:{saleInAmount:0,scores:[0,0,0,0],variance:0,fraudConfirmed:false,reconciliationConfirmed:true,evidence:'Không nhận hàng / biên bản giả'}})).status,200);
 const ready=(await f.call('/members/emp/overview?month='+month,f.mgr)).data.payroll;
 const confirmed=await f.call('/hr/members/emp/payslips/'+month,f.mgr,'POST',{confirmationHash:ready.confirmationHash});assert.equal(confirmed.status,201,JSON.stringify(confirmed.data));
 await f.db.delete(storeManagers).where(eq(storeManagers.memberId,'emp'));
 assert.equal((await board()).payslip.gross,row.payslip.gross,'snapshot survives assignment/source changes');
});

test('manager approved Sale-in flows once into payroll; revisions, authorization and salary locks are enforced',async()=>{
 const f=await seed();await f.db.insert(storeManagers).values({registerId:'ml-register',memberId:'emp',assignedBy:'mgr',assignedAt:now});
 const path='/hr/store-manager-payroll/'+month;
 assert.equal((await f.call(path,f.emp)).status,403);
 const read=async()=>(await f.call(path,f.mgr)).data.rows.find((r:any)=>r.id==='emp');
 const pay=async()=>(await f.call('/hr/payroll/'+month,f.mgr)).data.rows.find((r:any)=>r.member.id==='emp').payslip;
 const assessment={saleInAmount:180000000,scores:[.25,.25,.25,.25],variance:0,fraudConfirmed:false,reconciliationConfirmed:true,evidence:'Phiếu nhập thử 180tr / kiểm kho và chấm 4 tiêu chí'};
 const initial=await read(),before=await pay();
 const body={memberId:'emp',version:initial.version,assessment,adjustmentReason:'Đối chiếu phân bổ kho dùng chung'};
 assert.equal((await f.call(path,f.emp,'PUT',body)).status,403);
 assert.equal((await f.call(path,f.mgr,'PUT',{...body,assessment:{...assessment,scores:[1,0,0,0]}})).status,400);
 assert.equal((await f.call(path,f.mgr,'PUT',body)).status,200);
 let slip=await pay();assert.equal(slip.gross-before.gross,900000);assert.equal(slip.income.find((l:any)=>l.key==='saleInBonus').amount,900000);
 assert.equal((await f.call(path,f.mgr,'PUT',body)).status,409);
 assert.equal((await pay()).gross,slip.gross);
 const v=(await read()).version;
 assert.equal((await f.call(path,f.mgr,'PUT',{...body,version:v,assessment:{...assessment,variance:1}})).status,200);
 slip=await pay();assert.equal(slip.gross-before.gross,450000);
 assert.deepEqual(slip.storeManagerBasis.saleIn.criteria,assessment.scores);
 assert.equal(slip.storeManagerBasis.saleIn.evidence,assessment.evidence);
 assert.equal(slip.storeManagerBasis.saleIn.approvedBy,'mgr');
 const own=(await f.call('/members/emp/overview?month='+month,f.mgr)).data.payroll;
 assert.equal(own.payslip.gross,slip.gross);
 assert.equal((await f.call('/hr/members/emp/payslips/'+month,f.mgr,'POST',{confirmationHash:own.confirmationHash})).status,201);
 assert.equal((await f.call(path,f.mgr,'PUT',{...body,version:(await read()).version})).status,409);
 assert.equal((await pay()).gross,slip.gross);
});

 test('CHT review excludes appointments outside the month and ineligible salary groups',async()=>{
  const f=await seed();const path='/hr/store-manager-payroll/'+month;
  await f.db.insert(storeManagers).values({registerId:'ml-register',memberId:'emp',assignedBy:'mgr',assignedAt:'2026-12-01T00:00:00Z'});
  const roster=async()=>(await f.call(path,f.mgr)).data.rows;
  assert.equal((await roster()).length,0);
  await f.db.update(storeManagers).set({assignedAt:now}).where(eq(storeManagers.memberId,'emp'));
  assert.equal((await roster()).length,1);
  await f.db.insert(hrSalaryProfiles).values({memberId:'emp',effectiveMonth:month,payrollGroup:'sale',positionLabel:'CHT',updatedBy:'mgr',updatedAt:now});
  assert.equal((await roster()).length,0);
  await f.db.update(hrSalaryProfiles).set({payrollGroup:'bn',positionLabel:'TV'}).where(eq(hrSalaryProfiles.memberId,'emp'));
  assert.equal((await roster()).length,0);
 });

test('November Lock payroll reconciliation is visible on next dashboard read, scoped to register, month and viewer',async()=>{
 const f=await seed();
 await f.order('fixture',80000000,f.lockShift);
 const read=(m=month,viewer=f.mgr)=>f.call('/dashboard/store?month='+m,viewer);
 const before=await read();
 assert.equal(store(before,'lock').reconciled,undefined);
 assert.equal(before.data.cache.hit,false);
 assert.equal((await read()).data.cache.hit,true);
 const path='/hr/months/'+month+'/store-revenue/lock';
 assert.equal((await f.call(path,f.mgr,'PUT',{registerId:f.registerId,expected:80000000,amount:95000000,reason:'Sổ kiểm thử'})).status,200);
 const after=await read();
 assert.equal(after.data.cache.hit,true);
 const lock=store(after,'lock'),previous=store(before,'lock');
 const {reconciled,...orderFacts}=lock;
 assert.deepEqual(orderFacts,previous);
 assert.deepEqual(store(after,'bn'),store(before,'bn'));
 assert.equal(reconciled.revenue,95000000);
 const rows=await f.db.select({at:auditLogs.createdAt}).from(auditLogs).where(eq(auditLogs.action,'hr-store-revenue-reconcile'));
 assert.equal(reconciled.recordedAt,rows[0]!.at);
 assert.deepEqual(store(await read(month,f.other),'lock').reconciled,reconciled);
 assert.deepEqual((await read(month,f.office)).data.stores,[]);
 await f.db.insert(hrSalaryProfiles).values({memberId:'cashier2',effectiveMonth:month,payrollGroup:'bn',positionLabel:'NVBH',
   updatedBy:'mgr',updatedAt:now});
 assert.equal(store(await read(month,f.other),'lock'),undefined);
 assert.equal(store(await read('2026-12'),'lock').reconciled,undefined);
 // Remove only the immutable register evidence to simulate an event from the unpatched writer.
 await f.client.exec("update audit_logs set data=(data::jsonb - 'registerId')::text where action='hr-store-revenue-reconcile'");
 assert.equal(store(await read(),'lock').reconciled,undefined);
 await f.client.exec("delete from sales_payroll_team_sources");
 assert.deepEqual((await read()).data.stores,[]);
});

test('pre-migration dashboard still reports raw orders while the new payroll write is unavailable',async()=>{
 const f=await seed();
 await f.client.exec('alter table hr_payroll_months drop column bn_reconciled, drop column lock_reconciled');
 await f.order('fixture-legacy',123,f.lockShift);
 const result=await f.call('/dashboard/store?month='+month,f.mgr);
 assert.equal(result.status,200);
 assert.equal(store(result,'lock').revenue,123);
 assert.equal(store(result,'lock').reconciled,undefined);
 assert.equal((await f.call('/hr/months/'+month+'/store-revenue/lock',f.mgr,'PUT',{expected:123,amount:456,reason:'Sổ thử'})).status,503);
});

test('dashboard source caption uses the recording instant in Vietnam and identifies missing timestamps',async()=>{
 const {reconciliationCaption}=await import(new URL('../../trial-ui/dashboard.js',import.meta.url).href);
 const caption=reconciliationCaption({source:'Sổ thử',recordedAt:'2026-12-05T18:25:00Z'});
 assert.match(caption,/01:25/);
 assert.match(caption,/06\/12\/2026/);
 assert.match(reconciliationCaption({source:'Sổ thử',recordedAt:null}),/Chưa xác minh/);
});

test('changing the effective register never transfers the prior reconciliation to the new register',async()=>{
 const f=await seed();
 const endpoint='/hr/months/'+month+'/store-revenue/lock';
 assert.equal((await f.call(endpoint,f.mgr,'PUT',{registerId:f.registerId,expected:0,amount:95000000,reason:'Sổ thử'})).status,200);
 const read=()=>f.call('/dashboard/store?month='+month,f.mgr);
 assert.equal(store(await read(),'lock').reconciled.revenue,95000000);
 const version=(await f.call(path,f.mgr)).data.version;
 assert.equal((await f.call(path,f.mgr,'PUT',{version,lockRegisterId:'ml-register',bnRegisterId:f.registerId,
   bonusMode:'threshold',reason:'Đổi quầy thử'})).status,200);
 const changed=await read();
 assert.equal(store(changed,'lock').registerId,'ml-register');
 assert.equal(store(changed,'lock').reconciled,undefined);
 assert.equal(store(changed,'bn').reconciled,undefined);
});
