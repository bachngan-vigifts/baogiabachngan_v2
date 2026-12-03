import {z} from 'zod';
import {and,asc,eq,gte,lt,inArray} from 'drizzle-orm';
import type {AnyDb} from '../../../core/db/client.ts';
import {payrollLock} from '../../../core/db/payroll-lock.ts';
import {AppError} from '../../../core/errors.ts';
import {json,readJson,type Router} from '../../../core/http/router.ts';
import type {StaffEnv,SessionState} from '../../staff/api/auth-routes.ts';
import {employees} from '../../staff/schema.ts';
import {sha256Hex} from '../../staff/domain/session.ts';
import {writeAudit} from '../../../core/audit.ts';
import {admsLogs,admsMembers} from '../adms-schema.ts';
import {hrAttendance,hrPayslips,hrPayrollInputs} from '../schema.ts';
import {parseSynctime,workedMinutes} from '../domain/synctime.ts';
import {admsDate} from '../domain/adms.ts';
export async function ingestSynctime(db:AnyDb,payload:string){
 const result=parseSynctime(payload);let inserted=0,conflicts=0;
 for(const log of result.logs){const [old]=await db.select().from(admsLogs).where(and(eq(admsLogs.companyId,log.companyId),eq(admsLogs.logId,log.logId)));
  if(old){if(Object.keys(log).some(k=>old[k as keyof typeof log]!==log[k as keyof typeof log]))conflicts++; // trùng mã khác nội dung: giữ log cũ, đếm để đối chiếu, không chặn cả gói
  continue;}
  const rows=await db.insert(admsLogs).values({...log,importedAt:new Date().toISOString()}).onConflictDoNothing().returning({id:admsLogs.logId});inserted+=rows.length;
 }
 return {inserted,conflicts,rejected:result.rejected,beforeStart:result.beforeStart};
}
const period=(v:unknown)=>{if(typeof v!=='string'||!/^20\d{2}-(0[1-9]|1[0-2])$/.test(v)||v<'2026-12')throw new AppError(400,'Chỉ áp dụng từ tháng 12/2026.');return v;};
async function review(db:AnyDb,m:string){
 const logs=await db.select().from(admsLogs).where(and(gte(admsLogs.checkTime,m+'-01'),lt(admsLogs.checkTime,m+'-32'))).orderBy(asc(admsLogs.checkTime),asc(admsLogs.companyId),asc(admsLogs.logId));
 if(logs.length>20000)throw new AppError(413,'Quá nhiều lượt; cần thu hẹp dữ liệu trước khi duyệt.');
 const mappings=await db.select().from(admsMembers),members=await db.select({id:employees.id,name:employees.name}).from(employees).where(and(eq(employees.active,true),inArray(employees.role,['manager','employee'])));
 const attendance=await db.select().from(hrAttendance).where(and(gte(hrAttendance.workDate,m+'-01'),lt(hrAttendance.workDate,m+'-32')));
 const slips=await db.select({memberId:hrPayslips.memberId}).from(hrPayslips).where(eq(hrPayslips.month,m));
 const inputs=await db.select({memberId:hrPayrollInputs.memberId,workDays:hrPayrollInputs.workDays}).from(hrPayrollInputs).where(eq(hrPayrollInputs.month,m));
 const groups=new Map<string,typeof logs>();for(const l of logs){const k=JSON.stringify([l.companyId,l.empCode,l.checkTime.slice(0,10)]);groups.set(k,[...(groups.get(k)||[]),l]);}
 const days=[...groups.values()].map(ls=>{const l=ls[0]!,date=l.checkTime.slice(0,10),mapping=mappings.find(x=>x.companyId===l.companyId&&x.empCode===l.empCode),member=members.find(x=>x.id===mapping?.memberId),existing=attendance.find(x=>x.memberId===member?.id&&x.workDate===date)||null;
  const row={companyId:l.companyId,empCode:l.empCode,date,memberId:member?.id||null,memberName:member?.name||null,logs:ls.map(x=>({id:x.logId,time:x.checkTime,state:x.punchState,device:x.deviceSerial})),minutes:workedMinutes(ls),existing,locked:slips.some(x=>x.memberId===member?.id),manualDays:inputs.find(x=>x.memberId===member?.id)?.workDays??null};return {...row,version:sha256Hex(JSON.stringify(row))};});
 return {month:m,members,days};
}
const mappingBody=z.object({companyId:z.number().int().positive().max(2147483647),empCode:z.string().trim().min(1).max(100),memberId:z.string().min(1).max(100)});
const approvalBody=z.object({month:z.string(),companyId:z.number().int().positive(),empCode:z.string(),date:z.string(),version:z.string().length(64),status:z.enum(['present','half','absent']),reason:z.string().trim().min(1).max(500)});
function validated<T>(schema:z.ZodType<T>,value:unknown):T{const r=schema.safeParse(value);if(!r.success)throw new AppError(400,'Thông tin ghép/duyệt công không hợp lệ.');return r.data;}
export function registerSynctimeAttendance(router:Router<StaffEnv>,readInbox:(db:AnyDb)=>Promise<{payload:string}[]>){
 router.post('/hr/synctime-attendance/import',async c=>json(await c.env.db.transaction(async tx=>{await payrollLock(tx);const receipts=await readInbox(tx);if(receipts.length>5000)throw new AppError(413,'Hộp nhận quá lớn; chưa nhập.');const total={inserted:0,conflicts:0,rejected:0,beforeStart:0};for(const r of receipts){const n=await ingestSynctime(tx,r.payload);for(const k of Object.keys(total) as (keyof typeof total)[])total[k]+=n[k];}return total;})),'admin');
 router.get('/hr/synctime-attendance',async c=>json(await review(c.env.db,period(c.url.searchParams.get('month')))),'admin');
 router.put('/hr/synctime-attendance/mapping',async c=>{const b=validated(mappingBody,await readJson(c.req,2000));return json(await c.env.db.transaction(async tx=>{await payrollLock(tx);const [member]=await tx.select().from(employees).where(and(eq(employees.id,b.memberId),eq(employees.active,true),inArray(employees.role,['manager','employee'])));if(!member)throw new AppError(400,'Nhân viên không hợp lệ.');const [prior]=await tx.select().from(admsMembers).where(and(eq(admsMembers.companyId,b.companyId),eq(admsMembers.empCode,b.empCode)));if(prior&&prior.memberId!==b.memberId)throw new AppError(409,'Mã đã ghép; không tự đổi người của lịch sử chấm công.');const actor=(c.state.session as SessionState).member.id;await tx.insert(admsMembers).values({companyId:b.companyId,empCode:b.empCode,memberId:b.memberId,updatedAt:new Date().toISOString(),updatedBy:actor}).onConflictDoNothing();await writeAudit(tx,{actorId:actor,module:'hr',action:'hr.synctime.map',entityType:'hr_adms',entityId:String(b.companyId)+':'+b.empCode,data:{memberId:b.memberId}});return {ok:true};}));},'admin');
 router.post('/hr/synctime-attendance/approve',async c=>{const b=validated(approvalBody,await readJson(c.req,3000)),m=period(b.month);if(!admsDate(b.date)||b.date>=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Ho_Chi_Minh'}).format(new Date())||b.date.slice(0,7)!==m||!['present','half','absent'].includes(b.status)||typeof b.reason!=='string'||!b.reason.trim()||b.reason.length>500)throw new AppError(400,'Chọn ngày, công và lý do duyệt hợp lệ.');return json(await c.env.db.transaction(async tx=>{await payrollLock(tx);const data=await review(tx,m),day=data.days.find(d=>d.companyId===b.companyId&&d.empCode===b.empCode&&d.date===b.date);if(!day?.memberId||day.version!==b.version)throw new AppError(409,'Dữ liệu đã đổi hoặc chưa ghép người. Tải lại để duyệt.');if(day.locked)throw new AppError(409,'Phiếu lương đã chốt.');if(day.existing)throw new AppError(409,'Ngày đã có công; không ghi đè.');if(day.manualDays!==null)throw new AppError(409,'Tháng đang nhập tổng công thủ công. Chuyển về Tự động trong bảng lương trước khi duyệt.');const actor=(c.state.session as SessionState).member.id;await tx.insert(hrAttendance).values({memberId:day.memberId,workDate:day.date,status:b.status,recordedBy:actor,updatedAt:new Date().toISOString(),note:'SyncTime: '+b.reason});await writeAudit(tx,{actorId:actor,module:'hr',action:'hr.synctime.approve',entityType:'hr_attendance',entityId:day.memberId+':'+day.date,data:{companyId:day.companyId,empCode:day.empCode,status:b.status,reason:b.reason,version:day.version,logs:day.logs}});return {ok:true};}));},'admin');
}
