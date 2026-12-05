import {storeManagers} from '../../src/modules/store/schema.ts';
import {hrStoreManagerMonths} from '../../src/modules/hr/store-manager-schema.ts';
import {hrSalaryProfiles} from '../../src/modules/hr/schema.ts';
import {readFileSync} from 'node:fs';
import {payrollLock} from '../../src/core/db/payroll-lock.ts';
import type {AnyDb} from '../../src/core/db/client.ts';
import {eq,sql} from 'drizzle-orm';
import {auditLogs} from '../../src/core/db/schema.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {setupPayroll as setup,configureStores} from '../helpers/payroll-fixture.ts';


test('bảng lương công ty: tham số theo tháng, DS nhóm, thưởng quý tự tính, chốt cả bảng, phiếu đã chốt không đổi khi sửa tham số', async () => {
  const { call, emp, mgr } = await setup();
  const M = '2026-09';
  // Tham số: mặc định theo file mẫu; lưu bản áp dụng từ T9 không ảnh hưởng T8.
  const s0 = (await call('/hr/settings?month=2026-08', mgr)).data;
  assert.equal(s0.params.standardDays, 26); assert.equal(s0.params.kpiHighRate, 0.012); assert.ok(s0.fields.length > 30);
  assert.equal((await call('/hr/settings', emp)).status, 403);
  assert.equal((await call('/hr/settings', mgr, 'PUT', { effectiveMonth: M, params: { kpiHighRate: 1.5 } })).status, 400, 'tỷ lệ phải ≤ 1');
  assert.equal((await call('/hr/settings', mgr, 'PUT', { effectiveMonth: M, params: { ...s0.params, kpiHighRate: 0.01 } })).status, 200);
  assert.equal((await call(`/hr/settings?month=${M}`, mgr)).data.params.kpiHighRate, 0.01);
  assert.equal((await call('/hr/settings?month=2026-08', mgr)).data.params.kpiHighRate, 0.012);

  // Hồ sơ lương: emp (Sale, KPI), new (Lock, thưởng nhóm), old (Bách Ngân, thưởng nhóm).
  const salary = (id: string, body: object) => call(`/hr/members/${id}/salary`, mgr, 'PUT', { effectiveMonth: '2026-07', insurance: 496_650, ...body });
  assert.equal((await salary('emp', { payrollGroup: 'sale', positionLabel: 'SALE', kpiEnabled: true, revenueTarget: 100_000_000, changeReason: 'Chỉ tiêu ban đầu', bankCode: 'vcb', bankAccount: '0123' })).status, 200);
  assert.equal((await salary('new', { payrollGroup: 'lock', positionLabel: 'NVBH', responsibilityMode: 'per_day', teamBonus: true })).status, 200);
  assert.equal((await salary('old', { payrollGroup: 'bn', positionLabel: 'NVBH', responsibilityMode: 'per_day', teamBonus: true })).status, 200);
  // DS nhóm + chi thưởng quý (T9 là tháng cuối quý 3).
  assert.equal((await call(`/hr/months/${M}`, mgr, 'PUT', { bnRevenue: 400_000_000, bnAvgRevenue: 380_000_000, lockRevenue: 300_000_000, payQuarterBonus: true })).status, 200);
  for (const m of ['2026-07', '2026-08', M]) await call(`/hr/members/emp/inputs/${m}`, mgr, 'PUT', { revenue: 100_000_000, workDays: 26, kpiOverride: 1 });
  for (const id of ['new', 'old']) await call(`/hr/members/${id}/inputs/${M}`, mgr, 'PUT', { workDays: 26 });

  assert.equal((await call(`/hr/payroll/${M}`, emp)).status, 403);
  const b = (await call(`/hr/payroll/${M}`, mgr)).data;
  const row = (id: string) => b.rows.find((r: any) => r.member.id === id).payslip;
  const line = (id: string, k: string) => [...row(id).income, ...row(id).deductions].find((l: any) => l.key === k).amount;
  assert.equal(line('emp', 'kpiBonus'), 1_000_000, 'tham số T9: 1% × 100tr');
  assert.equal(b.quarter.fund, 1_500_000); assert.equal(line('emp', 'quarterBonus'), 1_500_000, 'đạt 100% chỉ tiêu quý → 0,5% × 300tr');
  assert.equal(line('new', 'salesBonus'), 1_500_000, 'Lock: 300tr ≥ sàn → 1% ÷ 2');
  assert.equal(line('old', 'salesBonus'), 2_000_000, 'Bách Ngân: 400tr / 380tr ≥ 100% → 1% ÷ 2');
  assert.equal(line('old', 'meal'), 1_250_000, 'Bách Ngân trừ 1 ngày cơm');
  assert.match(b.rows.find((r: any) => r.member.id === 'emp').qr, /vcb-0123\.png\?amount=/);
  const sale = b.totals.find((t: any) => t.group === 'sale');
  const saleRows = b.rows.filter((r: any) => r.payslip.group === 'sale' && r.profile.hasProfile);
  assert.equal(sale.people, saleRows.length, 'tổng chỉ tính người đã có hồ sơ lương');
  assert.equal(sale.net, saleRows.reduce((s: number, r: any) => s + r.payslip.net, 0));

  // Chốt cả bảng (chỉ người đã có hồ sơ lương); chốt rồi thì sửa tham số không làm đổi phiếu.
  const net = row('emp').net;
  assert.equal((await call(`/hr/payroll/${M}/confirm`, mgr, 'POST', {})).data.confirmed, 3);
  assert.equal((await call(`/hr/payroll/${M}/confirm`, mgr, 'POST', {})).data.confirmed, 0);
  await call('/hr/settings', mgr, 'PUT', { effectiveMonth: M, params: { ...s0.params, kpiHighRate: 0.012 } });
  const after = (await call(`/hr/payroll/${M}`, mgr)).data.rows.find((r: any) => r.member.id === 'emp').payslip;
  assert.equal(after.status, 'confirmed'); assert.equal(after.net, net);
  assert.equal((await call(`/hr/members/emp/inputs/${M}`, mgr, 'PUT', { revenue: 1 })).status, 409, 'tháng đã chốt: khoá số liệu');
  // Nhân viên xem phiếu đã chốt của mình.
  const mine = (await call(`/members/emp/overview?month=${M}`, emp)).data.payroll;
  assert.equal(mine.payslip.status, 'confirmed'); assert.equal(mine.payslip.net, net); assert.equal(mine.locked, true);
});

test('bảng lương: NVBH ML / NVBH Lock chưa có hồ sơ lương vẫn hiện, tự xếp vào bảng theo chức vụ (không bị sót)', async () => {
  const { call, mgr } = await setup();
  // Chức vụ: emp → NVBH ML, new → NVBH Lock (chưa ai có hồ sơ lương).
  for (const [id, positionId] of [['emp', 'sales-ml'], ['new', 'sales-lock']] as const) {
    const m = (await call('/admin/members', mgr)).data.members.find((x: any) => x.id === id);
    assert.equal((await call('/admin/member', mgr, 'PUT', { id, name: m.name, email: m.email, phone: m.phone, positionId, role: m.role, active: true })).status, 200);
  }
  const b = (await call('/hr/payroll/2026-09', mgr)).data;
  const row = (id: string) => b.rows.find((r: any) => r.member.id === id);
  assert.deepEqual([row('emp').payslip.group, row('emp').profile.positionLabel, row('emp').profile.hasProfile], ['bn', 'NVBH', false]);
  assert.equal(row('new').payslip.group, 'lock');
  assert.equal(b.columns.groups.bn, 'NVBH ML (Bách Ngân)');
  assert.equal(b.totals.find((t: any) => t.group === 'bn').people, 0, 'chưa có hồ sơ lương → chưa tính vào tổng');
  // Trang chi tiết: form hồ sơ lương điền sẵn theo chức vụ; lưu xong thì vào bảng ML.
  const profile = (await call('/members/emp/overview?month=2026-09', mgr)).data.payroll.profile;
  assert.deepEqual([profile.payrollGroup, profile.responsibilityMode, profile.teamBonus, profile.attendanceBonus], ['bn', 'per_day', true, 200_000]);
  assert.equal((await call('/hr/members/emp/salary', mgr, 'PUT', { effectiveMonth: '2026-09', payrollGroup: 'bn', positionLabel: 'NVBH', baseSalary: 4_758_000, responsibilityMode: 'per_day', teamBonus: true })).status, 200);
  assert.equal((await call('/hr/payroll/2026-09', mgr)).data.totals.find((t: any) => t.group === 'bn').people, 1);
});


test('manual sales bonus replaces only the selected month, preserves other inputs, audits and respects payroll locks',async()=>{
 const {db,call,mgr,emp}=await setup(),M='2026-09',id='new',base='/hr/members/'+id;
 const ok=(r:any,status=200)=>assert.equal(r.status,status,JSON.stringify(r.data));
 for(const who of ['new','old'])ok(await call('/hr/members/'+who+'/salary',mgr,'PUT',{effectiveMonth:M,payrollGroup:'lock',positionLabel:'NVBH',teamBonus:true}));
 ok(await call('/hr/months/'+M,mgr,'PUT',{lockRevenue:320000000}));
 ok(await call(base+'/inputs/'+M,mgr,'PUT',{workDays:22,overtimeHours:3,healthInsurance:10000,note:'Giữ nguyên'}));
 const get=async(who=id)=>(await call('/members/'+who+'/overview?month='+M,mgr)).data.payroll;
 const before=await get(),peer=await get('old'),bonus=(p:any)=>p.payslip.income.find((l:any)=>l.key==='salesBonus').amount;
 let expectedAmount:any=null,expectedReason='';
 const put=(amount:any,reason='Đã đối soát thưởng',cookie=mgr)=>call(base+'/sales-bonus/'+M,cookie,'PUT',{amount,reason,expectedAmount,expectedReason});
 ok(await put(1500000,'Đã đối soát',emp),403);
 for(const value of [-1,1.5,1e11,'1500'])ok(await put(value),400);
 ok(await put(1500000,'x'),400);
 ok(await call('/hr/members/emp/sales-bonus/'+M,mgr,'PUT',{amount:123,reason:'Sai nhóm lương',expectedAmount:null,expectedReason:''}),400);
 ok(await put(1500000));
 const changed=await get();assert.equal(bonus(changed),1500000);assert.equal(changed.payslip.net,before.payslip.net-bonus(before)+1500000);assert.equal(changed.input.workDays,22);assert.equal(changed.input.overtimeHours,3);assert.equal(changed.input.note,'Giữ nguyên');assert.equal(bonus(await get('old')),bonus(peer));
 assert.match(changed.payslip.income.find((l:any)=>l.key==='salesBonus').note,/nhập tay/);
 const logs=await db.select().from(auditLogs).where(eq(auditLogs.action,'hr-sales-bonus-update'));assert.equal(logs.length,1);assert.equal(JSON.parse(logs[0]!.data).to,1500000);
 ok(await put(1),409);
 expectedAmount=1500000;expectedReason='Đã đối soát thưởng';ok(await put(0));expectedAmount=0;
 assert.equal(bonus(await get()),0);
 ok(await put(null));expectedAmount=null;assert.equal(bonus(await get()),bonus(before));
 ok(await put(1234567));expectedAmount=1234567;
 ok(await call(base+'/inputs/'+M,mgr,'PUT',{workDays:22,overtimeHours:3}));assert.equal(bonus(await get()),1234567,'other input form preserves override');
 ok(await call(base+'/payslips/'+M,mgr,'POST',{confirmationHash:before.confirmationHash}),409);
 const current=await get();ok(await call(base+'/payslips/'+M,mgr,'POST',{confirmationHash:current.confirmationHash}),201);
 ok(await put(9),409);assert.equal(bonus(await get()),1234567);
 ok(await call(base+'/payslips/'+M,mgr,'DELETE'));ok(await put(null));assert.equal(bonus(await get()),bonus(before));
});

for(const period of ['2026-11','2026-12','2027-01']) test('Store reconciliation '+period+' updates Sale-out and freezes a booked store',async()=>{
 const f=await setup(), endpoint='/hr/months/'+period+'/store-revenue/lock';
 const preflight=readFileSync(new URL('../../scripts/sql/check-store-revenue-rollback.sql',import.meta.url),'utf8');
 await f.client.exec(preflight);
 await configureStores(f,period);
 for(const memberId of ['emp','off','old']){
  await f.db.insert(hrSalaryProfiles).values({memberId,effectiveMonth:period,payrollGroup:'lock',positionLabel:'NVBH',teamBonus:true,baseSalary:5200000,updatedBy:'mgr',updatedAt:''});
 }
 await f.db.insert(hrSalaryProfiles).values({memberId:'new',effectiveMonth:period,payrollGroup:'bn',positionLabel:'NVBH',teamBonus:true,updatedBy:'mgr',updatedAt:''});
 assert.equal((await f.call('/hr/months/'+period+'/store-revenue/bn',f.mgr,'PUT',{registerId:'reg-ml',amount:350000000,expected:0,reason:'Fixture ML'})).status,200);
 await f.db.insert(storeManagers).values({registerId:'reg-lock',memberId:'emp',assignedBy:'mgr',assignedAt:period+'-01'});
 await f.db.insert(hrStoreManagerMonths).values({memberId:'emp',month:period,registerId:'reg-lock',approvedBy:'mgr',approvedAt:period+'-01',assessment:JSON.stringify({saleInAmount:180000000,scores:[.25,.25,.25,.25],variance:0,fraudConfirmed:false,reconciliationConfirmed:true,evidence:'Fixture Sale-in'})});
 const manual=await f.call('/hr/members/old/sales-bonus/'+period,f.mgr,'PUT',{amount:42,reason:'Fixture cũ',expectedAmount:null,expectedReason:''});
 assert.equal(manual.status,200);
 const board=async()=>(await f.call('/hr/payroll/'+period,f.mgr)).data;
 const income=(b:any,id:string,key:string)=>b.rows.find((r:any)=>r.member.id===id).payslip.income.find((l:any)=>l.key===key)?.amount;
 const before=await board(),body={registerId:'reg-lock',amount:300000000,expected:0,reason:'Đối soát thử'};
 assert.equal((await f.call(endpoint,f.emp,'PUT',body)).status,403);
 assert.equal((await f.call(endpoint,f.mgr,'PUT',body)).status,200);
 assert.equal((await f.call(endpoint,f.mgr,'PUT',body)).status,409);
 const after=await board();
 for(const id of ['emp','off']){
  assert.equal(income(before,id,'salesBonus'),0);
  assert.equal(income(after,id,'salesBonus'),id==='emp'?1285714:857143);
  assert.equal(income(after,id,'saleInBonus'),income(before,id,'saleInBonus'));
 }
 assert.equal(income(after,'new','salesBonus'),income(before,'new','salesBonus'));
 assert.equal(income(after,'old','salesBonus'),42);
 assert.equal(after.groupMonth.teamRevenue.lock.pos,0);
 const overview=(await f.call('/members/emp/overview?month='+period,f.mgr)).data;
 await assert.rejects(f.client.exec(preflight),/Dừng rollback API/);
 const book=()=>f.call('/hr/members/emp/payslips/'+period,f.mgr,'POST',{confirmationHash:overview.payroll.confirmationHash});
 const reconcile=()=>f.call(endpoint,f.mgr,'PUT',{...body,expected:body.amount,amount:1});
 if(process.env.TEST_PG_URL){
  // Queue booking first, then reconciliation on another connection behind the same transaction lock.
  let booking!:ReturnType<typeof book>, editing!:ReturnType<typeof reconcile>;
  await f.db.transaction(async tx=>{
   await payrollLock(tx as AnyDb);
   const waiters=async(n:number)=>{
    for(let i=0;i<200;i++){
     const result=await tx.execute(sql`select count(*)::int as n from pg_locks where locktype='advisory' and classid=170332 and objid=3101 and database=(select oid from pg_database where datname=current_database()) and not granted`);
     if(Number((result as unknown as {n:number}[])[0]?.n)>=n)return;
     await new Promise(r=>setTimeout(r,20));
    }
    assert.fail('Payroll writers did not queue on separate connections');
   };
   if(period==='2026-12'){editing=reconcile();await waiters(1);booking=book();}
   else {booking=book();await waiters(1);editing=reconcile();}
   await waiters(2);
  });
  if(period==='2026-12'){
   assert.equal((await editing).status,200);assert.equal((await booking).status,409);
   assert.equal((await f.call(endpoint,f.mgr,'PUT',{...body,expected:1})).status,200);
   const current=(await f.call('/members/emp/overview?month='+period,f.mgr)).data.payroll;
   assert.equal((await f.call('/hr/members/emp/payslips/'+period,f.mgr,'POST',{confirmationHash:current.confirmationHash})).status,201);
  }else{assert.equal((await booking).status,201);assert.equal((await editing).status,409);}
 }else assert.equal((await book()).status,201);
 assert.equal((await f.call(endpoint,f.mgr,'PUT',{...body,expected:body.amount,amount:1})).status,409);
 assert.equal(income(await board(),'emp','salesBonus'),1285714);
 assert.equal(income(after,'emp','saleInBonus'),900000);
});

test('store reconciliation rollout keeps legacy payroll readable and detects schema changes without restarting', async()=>{
 const f=await setup(),month='2026-11',months='/hr/months/'+month,board='/hr/payroll/'+month;
 const save=(expected:number)=>f.call(months+'/store-revenue/lock',f.mgr,'PUT',{registerId:'reg-lock',expected,amount:456,reason:'Fixture rollout'});
 await f.client.exec('alter table hr_payroll_months drop column bn_reconciled, drop column lock_reconciled');
 assert.equal((await f.call(board,f.mgr)).status,200);
 assert.equal((await f.call(months,f.mgr,'PUT',{lockRevenue:123})).status,200);
 const before=await f.call(board,f.mgr);
 assert.equal(before.status,200);assert.equal(before.data.groupMonth.lockRevenue,123);
 const pending=await save(123);
 assert.equal(pending.status,503);assert.equal(pending.data.code,'STORE_RECONCILIATION_SCHEMA_PENDING');
 assert.equal((await f.call(board,f.mgr)).data.groupMonth.lockRevenue,123);
 await configureStores(f,month);
 const automatic=await f.call(board,f.mgr);assert.equal(automatic.status,200);
 assert.equal(automatic.data.groupMonth.teamRevenue.lock.revenue,0);
 await f.client.exec(readFileSync(new URL('../../migrations/postgres/20261205120000_store_revenue_reconciliation.sql',import.meta.url),'utf8'));
 assert.equal((await save(0)).status,200);
 assert.equal((await f.call(months,f.mgr,'PUT',{note:'Fixture'})).status,200);
 const after=await f.call(board,f.mgr);assert.equal(after.status,200);
 assert.equal(after.data.groupMonth.lockRevenue,456);assert.equal(after.data.groupMonth.lockReconciled,true);
});

test('đổi quầy hai chiều, phiên nhập cũ và lịch sử thiếu ID đều cần xác minh trước khi chốt',async()=>{
 const f=await setup(),m='2026-11',source='/hr/team-revenue-sources/'+m,endpoint='/hr/months/'+m+'/store-revenue/lock';
 await configureStores(f,m);
 await f.db.insert(hrSalaryProfiles).values({memberId:'emp',effectiveMonth:m,payrollGroup:'lock',positionLabel:'NVBH',teamBonus:true,updatedBy:'mgr',updatedAt:''});
 const detail=async()=>(await f.call('/members/emp/overview?month='+m,f.mgr)).data.payroll;
 const save=(registerId:string,amount:number,expected:number)=>f.call(endpoint,f.mgr,'PUT',{registerId,amount,expected,reason:'Sổ thử'});
 const swap=async(lock:string,bn:string)=>assert.equal((await f.call(source,f.mgr,'PUT',{lockRegisterId:lock,bnRegisterId:bn,version:(await f.call(source,f.mgr)).data.version,bonusMode:'threshold',reason:'Đổi thử'})).status,200);
 assert.equal((await save('reg-lock',321,0)).status,200);
 await swap('reg-ml','reg-lock');
 for(const [current,other] of [['reg-ml','reg-lock'],['reg-lock','reg-ml']] as const){
  const p=await detail();
  assert.equal(p.groupMonth.lockRevenue,0);assert.equal(p.payslip.storeReconciliationPending,true);
  assert.equal((await f.call('/hr/members/emp/payslips/'+m,f.mgr,'POST',{confirmationHash:p.confirmationHash})).data.code,'STORE_RECONCILIATION_PENDING');
  assert.equal((await save(other,321,0)).data.code,'STORE_REGISTER_CHANGED');
  assert.equal((await save(current,321,0)).status,200);
  assert.equal((await detail()).groupMonth.lockRevenue,321);
  if(current==='reg-ml')await swap(other,current);
 }
 await f.client.exec("update audit_logs set data=(data::jsonb - 'registerId')::text where action='hr-store-revenue-reconcile'");
 assert.equal((await detail()).payslip.storeReconciliationPending,true);
 assert.equal((await f.call('/hr/months/'+m,f.mgr,'PUT',{note:'Ghi chú thử'})).status,200);
 const raw=await f.client.query<{lock_revenue:number}>('select lock_revenue from hr_payroll_months');
 assert.equal(Number(raw.rows[0]?.lock_revenue),321);
 assert.equal((await save('reg-lock',456,0)).status,200);
 const logs=await f.db.select().from(auditLogs).where(eq(auditLogs.action,'hr-store-revenue-reconcile'));
 assert.equal(logs.length,4);
 const last=logs.map(e=>JSON.parse(e.data)).find(e=>e.amount===456);
 assert.equal(last.previousSaved,321);assert.equal(last.registerId,'reg-lock');
});

test('Manager links a legacy write to historical register evidence in a partially booked month',async()=>{
 const f=await setup(),m='2026-11',source='/hr/team-revenue-sources/'+m,write='/hr/months/'+m+'/store-revenue/lock';
 await configureStores(f,m);
 for(const id of ['emp','off']) await f.db.insert(hrSalaryProfiles).values({memberId:id,effectiveMonth:m,payrollGroup:'lock',
   positionLabel:'NVBH',teamBonus:true,baseSalary:5200000,updatedBy:'mgr',updatedAt:''});
 const change=async(lock:string,bn:string)=>assert.equal((await f.call(source,f.mgr,'PUT',{lockRegisterId:lock,bnRegisterId:bn,
   bonusMode:'threshold',reason:'Fixture lịch sử',version:(await f.call(source,f.mgr)).data.version})).status,200);
 await change('reg-ml','reg-lock');await change('reg-lock','reg-ml');
 const events=async(action:string)=>f.db.select().from(auditLogs).where(eq(auditLogs.action,action));
 const maps=await events('hr-team-revenue-source-update');
 const mapping=maps.find(e=>JSON.parse(e.data).to.lockRegisterId==='reg-lock')!;
 assert.equal((await f.call(write,f.mgr,'PUT',{registerId:'reg-lock',expected:0,amount:123456,reason:'Fixture sổ'})).status,200);
 const original=(await events('hr-store-revenue-reconcile'))[0]!;
 const book=async(id:string)=>{
   const detail=(await f.call('/members/'+id+'/overview?month='+m,f.mgr)).data.payroll;
   return f.call('/hr/members/'+id+'/payslips/'+m,f.mgr,'POST',{confirmationHash:detail.confirmationHash});
 };
 assert.equal((await book('emp')).status,201);
 const slip=async()=>(await f.client.query("select * from hr_payslips where member_id='emp'")).rows;
 const monthRow=async()=>(await f.client.query("select * from hr_payroll_months where month='2026-11'")).rows;
 const snapshot=await slip(), saved=await monthRow();
 await f.client.exec("update audit_logs set data=(data::jsonb - 'registerId')::text where action='hr-store-revenue-reconcile'");
 const dashboard=async()=>(await f.call('/dashboard/store?month='+m,f.mgr)).data;
 assert.equal((await dashboard()).stores.find((s:any)=>s.key==='lock').reconciled,undefined);
 assert.equal((await book('off')).data.code,'STORE_RECONCILIATION_PENDING');
 const body={amount:123456,registerId:'reg-lock',writeId:original.id,mappingId:mapping.id};
 const verify=(patch:object={},user=f.mgr)=>f.call(write+'/verify-register',user,'PUT',{...body,...patch});
 assert.equal((await verify({},f.emp)).status,403);
 for(const patch of [{amount:0},{registerId:'reg-ml'},{mappingId:'absent'},{writeId:'absent'},
   {mappingId:maps.find(e=>e.id!==mapping.id)!.id}]) assert.equal((await verify(patch)).status,409);
 assert.equal((await events('hr-store-register-verified')).length,0);
 const both=await Promise.all([verify(),verify()]);
 assert.deepEqual(both.map(r=>r.status),[200,200]);
 assert.deepEqual(both.map(r=>r.data.created).sort(),[false,true]);
 assert.equal((await verify()).data.created,false);
 const verification=await events('hr-store-register-verified');
 assert.equal(verification.length,1);assert.equal(verification[0]!.actorId,'mgr');
 assert.deepEqual(JSON.parse(verification[0]!.data),{...body,group:'lock'});
 const fresh=await dashboard();
 assert.equal(fresh.cache.hit,true);
 assert.equal(fresh.stores.find((s:any)=>s.key==='lock').reconciled.recordedAt,original.createdAt);
 assert.equal((await book('off')).status,201);
 assert.deepEqual(await slip(),snapshot);assert.deepEqual(await monthRow(),saved);
 await f.client.exec('alter table hr_payroll_months drop column bn_reconciled, drop column lock_reconciled');
 assert.equal((await verify()).status,503);
});
