import {test} from 'node:test';import assert from 'node:assert/strict';
import {createTestDb} from '../helpers/postgres.ts';import {seedStaff,PASSWORD} from '../helpers/staff-fixture.ts';import {createAppRouter} from '../../src/app/router.ts';
import {synctimeReceipts} from '../../src/modules/integrations/schema.ts';import {admsLogs} from '../../src/modules/hr/adms-schema.ts';import {hrAttendance,hrPayrollInputs,hrPayslips} from '../../src/modules/hr/schema.ts';
import {parseSynctime,workedMinutes} from '../../src/modules/hr/domain/synctime.ts';import {eq} from 'drizzle-orm';
const packet=(day='2026-12-01',extra={})=>JSON.stringify({source:'synctime',company_id:60,logs:[{id:1,emp_code:'3',check_time:day+' 08:00:00',check_time_iso:day+'T08:00:00+07:00',punch_state:255,sn:'SYNTHETIC',source:'device',...extra}]});
test('SyncTime parser: December cutoff, exact timezone, unknown direction and paired time',()=>{
 assert.equal(parseSynctime(packet('2026-11-30')).beforeStart,1);assert.equal(parseSynctime(packet()).logs.length,1);assert.equal(parseSynctime(packet('2026-12-01',{check_time_iso:'2026-12-01T08:00:00Z'})).rejected,1);assert.equal(parseSynctime(packet('2026-12-01',{id:9007199254740992})).rejected,1);
 const l=parseSynctime(packet()).logs[0]!;assert.equal(workedMinutes([l,{...l,logId:'2',checkTime:'2026-12-01 17:00:00'}]),null);assert.equal(workedMinutes([{...l,punchState:0},{...l,logId:'2',punchState:1,checkTime:'2026-12-01 12:00:00'}]),240);
});
test('SyncTime: inbox → mapped review → approved attendance → payroll, with replay/stale/history guards',async()=>{
 const {db,d1,client}=await createTestDb();await seedStaff(d1);const router=createAppRouter(),origin='https://trial.test';
 const call=async(path:string,cookie='',method='GET',body?:object)=>{const r=await router.handle(new Request(origin+'/api/staff'+path,{method,headers:{origin,cookie,'content-type':'application/json'},body:body?JSON.stringify(body):undefined}),{db,passwordIterations:1000});return {status:r.status,data:await r.json() as any,cookie:r.headers.get('set-cookie')?.split(';')[0]||''};};
 try{
 const mgr=(await call('/login','','POST',{email:'mgr@x.vn',password:PASSWORD})).cookie,emp=(await call('/login','','POST',{email:'emp@x.vn',password:PASSWORD})).cookie;
 await db.insert(synctimeReceipts).values([{id:'old',payload:packet('2026-11-30'),receivedAt:'2026-12-01T00:00:00Z'},{id:'new',payload:packet(),receivedAt:'2026-12-01T00:00:00Z'}]);
 assert.equal((await call('/hr/synctime-attendance/import',emp,'POST',{})).status,403);
 const imported=await call('/hr/synctime-attendance/import',mgr,'POST',{});assert.equal(imported.status,200,JSON.stringify(imported.data));assert.equal(imported.data.inserted,1);assert.equal(imported.data.beforeStart,1);assert.equal((await call('/hr/synctime-attendance/import',mgr,'POST',{})).data.inserted,0);assert.equal((await db.select().from(hrAttendance)).length,0);
 assert.equal((await call('/hr/synctime-attendance?month=2026-11',mgr)).status,400);
 const mapping={companyId:60,empCode:'3',memberId:'emp'};assert.equal((await call('/hr/synctime-attendance/mapping',mgr,'PUT',mapping)).status,200);
 assert.equal((await call('/hr/synctime-attendance/mapping',mgr,'PUT',{...mapping,memberId:'mgr'})).status,409);
 const review=async()=> (await call('/hr/synctime-attendance?month=2026-12',mgr)).data.days[0];let day=await review();assert.equal(day.memberId,'emp');assert.equal(day.minutes,null);
 const body=()=>({month:'2026-12',companyId:60,empCode:'3',date:'2026-12-01',version:day.version,status:'half',reason:'Đối chiếu ca thử nghiệm'});
 assert.equal((await call('/hr/synctime-attendance/approve',emp,'POST',body())).status,403);
 await db.insert(hrPayrollInputs).values({memberId:'emp',month:'2026-12',workDays:0,updatedBy:'mgr',updatedAt:'2026-12-01T00:00:00Z'});assert.equal((await call('/hr/synctime-attendance/approve',mgr,'POST',body())).status,409);day=await review();assert.equal((await call('/hr/synctime-attendance/approve',mgr,'POST',body())).status,409);
 await db.delete(hrPayrollInputs).where(eq(hrPayrollInputs.memberId,'emp'));day=await review();
 const approved=await call('/hr/synctime-attendance/approve',mgr,'POST',body());assert.equal(approved.status,200,JSON.stringify(approved.data));assert.equal((await call('/hr/synctime-attendance/approve',mgr,'POST',body())).status,409);
 assert.equal((await db.select().from(hrAttendance))[0]?.status,'half');assert.equal((await db.select().from(admsLogs)).length,1);
 const payroll=await call('/hr/payroll/2026-12',mgr);assert.equal(payroll.status,200);const row=payroll.data.rows.find((r:any)=>r.member.id==='emp');assert.equal(row.payslip.workDays,0.5);
 await db.delete(hrAttendance).where(eq(hrAttendance.memberId,'emp'));
 await db.insert(hrPayslips).values({memberId:'emp',month:'2026-12',status:'confirmed',payrollGroup:'sale',workDays:1,gross:0,net:0,deductionTotal:0,data:'{}',confirmedBy:'mgr',confirmedAt:'2026-12-01T00:00:00Z'});day=await review();assert.equal((await call('/hr/synctime-attendance/approve',mgr,'POST',body())).status,409);assert.equal((await db.select().from(hrAttendance)).length,0);
 const secret=(await call('/hr/synctime/key',mgr,'POST',{})).data.header;
 const response=await router.handle(new Request(origin+'/api/staff/integrations/synctime/webhook',{method:'POST',headers:{'content-type':'application/json',authorization:secret.slice('Authorization: '.length)},body:packet('2026-12-01',{id:2,check_time:'2026-12-01 17:00:00',check_time_iso:'2026-12-01T17:00:00+07:00'})}),{db});assert.equal(response.status,200);assert.equal((await db.select().from(admsLogs)).length,2);assert.equal((await db.select().from(hrAttendance)).length,0);
 // Gửi lại cùng mã log 2 nhưng đã sửa giờ: vẫn ACK 200, gói gốc được lưu, log cũ giữ nguyên, đếm 1 xung đột.
 const edited=packet('2026-12-01',{id:2,check_time:'2026-12-01 17:30:00',check_time_iso:'2026-12-01T17:30:00+07:00'});
 const again=await router.handle(new Request(origin+'/api/staff/integrations/synctime/webhook',{method:'POST',headers:{'content-type':'application/json',authorization:secret.slice('Authorization: '.length)},body:edited}),{db});
 assert.equal(again.status,200);const ack=await again.json() as any;assert.equal(ack.received,true);assert.equal(ack.normalized.conflicts,1);
 assert.ok((await db.select().from(synctimeReceipts)).some(r=>r.payload===edited),'gói gốc nằm trong hộp nhận');
 assert.deepEqual((await db.select().from(admsLogs).where(eq(admsLogs.logId,'2'))).map(l=>l.checkTime),['2026-12-01 17:00:00']);
 // Nhập lại từ hộp nhận không bị kẹt bởi gói xung đột.
 const reimport=await call('/hr/synctime-attendance/import',mgr,'POST',{});assert.equal(reimport.status,200,JSON.stringify(reimport.data));assert.equal(reimport.data.conflicts,1);assert.equal(reimport.data.inserted,0);
 }finally{}
});
