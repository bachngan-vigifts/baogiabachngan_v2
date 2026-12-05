import {and,eq} from 'drizzle-orm';
import type {Router} from '../core/http/router.ts';
import {json,readJson} from '../core/http/router.ts';
import {AppError} from '../core/errors.ts';
import {payrollLock} from '../core/db/payroll-lock.ts';
import {auditLogs} from '../core/db/schema.ts';
import type {AnyDb} from '../core/db/client.ts';
import type {StaffEnv,SessionState} from '../modules/staff/api/auth-routes.ts';
import {salesStoreRevenueOverrides as overrides} from '../modules/sales/team-payroll-schema.ts';
import {hrPayslips} from '../modules/hr/schema.ts';
import {isMonth} from '../modules/hr/domain/payroll.ts';
import {teamPayrollRevenues} from './team-payroll-revenues.ts';
const MAX=100_000_000_000;
/**
 * Manager đối soát thủ công DS cửa hàng của một tháng (nhóm lương bn = cửa hàng ML, lock = cửa hàng Lock).
 * Số đối soát thay số tự tính (CRM + POS) khi xét thưởng DS cửa hàng; số tự tính vẫn hiện để đối chiếu.
 * Bắt buộc lý do, phải gửi kèm số tự tính đang thấy (đổi thì 409), không sửa khi cửa hàng đã có phiếu lương chốt.
 * amount = null → bỏ đối soát, quay về số tự tính.
 */
export function registerStoreRevenueOverride(router:Router<StaffEnv>){
 router.put('/hr/store-revenue/:month',async c=>{
  const actor=(c.state.session as SessionState).member;if(actor.role!=='manager')throw new AppError(403,'Chỉ Manager đối soát doanh số cửa hàng.');
  const month=c.params.month;if(!isMonth(month)||month<'2026-11')throw new AppError(400,'Chọn tháng từ 11/2026.');
  const b=await readJson<{group?:unknown;amount?:unknown;reason?:unknown;expectedAuto?:unknown}>(c.req,4000);
  if(b.group!=='bn'&&b.group!=='lock')throw new AppError(400,'Chọn cửa hàng.');
  const group:'bn'|'lock'=b.group,amount=b.amount===null?null:typeof b.amount==='number'&&Number.isInteger(b.amount)&&b.amount>=0&&b.amount<=MAX?b.amount:undefined;
  if(amount===undefined)throw new AppError(400,'Doanh số đối soát là số nguyên từ 0 đến 100 tỷ.');
  const reason=typeof b.reason==='string'?b.reason.trim():'';if(reason.length<3||reason.length>2000)throw new AppError(400,'Nhập lý do đối soát (3–2000 ký tự).');
  return c.env.db.transaction(async tx=>{const db=tx as AnyDb;await payrollLock(db);
   const facts=await teamPayrollRevenues(db,month);if(!facts)throw new AppError(409,'Tháng này chưa cấu hình nguồn doanh số cửa hàng.');
   const t=facts[group];if(b.expectedAuto!==t.auto)throw new AppError(409,'Doanh số tự tính đã đổi. Tải lại trước khi đối soát.','STORE_REVENUE_CHANGED');
   const [locked]=await db.select({id:hrPayslips.memberId}).from(hrPayslips).where(and(eq(hrPayslips.month,month),eq(hrPayslips.payrollGroup,group))).limit(1);
   if(locked)throw new AppError(409,'Cửa hàng đã có phiếu lương chốt tháng này; không sửa doanh số.');
   const at=new Date().toISOString(),before=t.override??null;
   if(amount===null){if(!before)throw new AppError(409,'Tháng này chưa có số đối soát.');await db.delete(overrides).where(and(eq(overrides.month,month),eq(overrides.storeGroup,group)));}
   else{const values={month,storeGroup:group,amount,autoAmount:t.auto??0,reason,updatedBy:actor.id,updatedAt:at};
    await db.insert(overrides).values(values).onConflictDoUpdate({target:[overrides.month,overrides.storeGroup],set:values});}
   await db.insert(auditLogs).values({id:crypto.randomUUID(),actorId:actor.id,module:'hr',action:amount===null?'store-revenue-override-clear':'store-revenue-override',entityType:'store-revenue',entityId:group+':'+month,
    data:JSON.stringify({before,after:amount===null?null:{amount,autoAmount:t.auto,reason},crm:t.crm,pos:t.pos}),createdAt:at});
   const after=await teamPayrollRevenues(db,month);
   return json({ok:true,revenue:after![group].revenue,auto:after![group].auto,override:after![group].override});
  });
 },'admin');
}
