import {storeManagerSaleIn} from './store-manager-sale-in.ts';
import {stocktakeByWarehouse,STOCKTAKE_AUTO_FROM} from './store-manager-stocktake.ts';
import {storeManagerAutoScores} from './store-manager-auto-scores.ts';
import {posRegisters} from '../modules/sales/pos-schema.ts';
import {and,desc,eq,inArray,isNull,lte} from 'drizzle-orm';
import type {Router} from '../core/http/router.ts';
import {json,readJson} from '../core/http/router.ts';
import {AppError} from '../core/errors.ts';
import {payrollLock} from '../core/db/payroll-lock.ts';
import {auditLogs} from '../core/db/schema.ts';
import type {AnyDb} from '../core/db/client.ts';
import type {StaffEnv,SessionState} from '../modules/staff/api/auth-routes.ts';
import {employees} from '../modules/staff/schema.ts';
import {storeManagers} from '../modules/store/schema.ts';
import {hrStoreManagerMonths} from '../modules/hr/store-manager-schema.ts';
import {hrPayslips,hrSalaryProfiles} from '../modules/hr/schema.ts';
import {isMonth,isProbation,defaultProfileFor} from '../modules/hr/domain/payroll.ts';
import {storeManagerBonus,type StoreManagerAssessment} from '../modules/hr/domain/store-manager-bonus.ts';
import {sha256Hex} from '../modules/staff/domain/session.ts';
const validMonth=(v:string|undefined)=>{if(!isMonth(v)||v<'2026-11')throw new AppError(400,'Chọn tháng từ 11/2026.');return v;};
const manager=(c:any)=>{const m=(c.state.session as SessionState).member;if(m.role!=='manager')throw new AppError(403,'Chỉ Manager duyệt căn cứ lương CHT.');return m;};
async function state(db:AnyDb,month:string){
 const people=await db.select({id:employees.id,name:employees.name,positionId:employees.positionId,registerId:storeManagers.registerId,assignedAt:storeManagers.assignedAt}).from(storeManagers).innerJoin(employees,eq(employees.id,storeManagers.memberId)).where(isNull(employees.deletedAt));
 const profiles=await db.select().from(hrSalaryProfiles).where(lte(hrSalaryProfiles.effectiveMonth,month)).orderBy(desc(hrSalaryProfiles.effectiveMonth));
 const ids=people.filter(p=>{const profile=profiles.find(s=>s.memberId===p.id)??defaultProfileFor(p.positionId);return p.assignedAt.slice(0,7)<=month&&!isProbation(profile.positionLabel)&&(profile.payrollGroup==='bn'||profile.payrollGroup==='lock');}).map(p=>p.id);
 const saved=ids.length?await db.select().from(hrStoreManagerMonths).where(and(eq(hrStoreManagerMonths.month,month),inArray(hrStoreManagerMonths.memberId,ids))):[];
 const slips=ids.length?await db.select({id:hrPayslips.memberId}).from(hrPayslips).where(and(eq(hrPayslips.month,month),inArray(hrPayslips.memberId,ids))):[];
 const proposals=new Map(await Promise.all(people.filter(p=>ids.includes(p.id)).map(async p=>[p.id,await storeManagerSaleIn(db,month,p.registerId)] as const)));
 const regs=ids.length?await db.select({id:posRegisters.id,warehouseId:posRegisters.warehouseId}).from(posRegisters):[],warehouseOf=(registerId:string)=>regs.find(r=>r.id===registerId)?.warehouseId??'';
 const scored=new Map(await Promise.all(people.filter(p=>ids.includes(p.id)).map(async p=>[p.id,await storeManagerAutoScores(db,month,p.registerId,warehouseOf(p.registerId))] as const)));
 const counts=await stocktakeByWarehouse(db,month,people.filter(p=>ids.includes(p.id)).map(p=>warehouseOf(p.registerId)).filter(Boolean));
 return {month,rows:people.filter(p=>ids.includes(p.id)).map(p=>{const s=saved.find(s=>s.memberId===p.id);const assessment=s&&s.registerId===p.registerId?JSON.parse(s.assessment):null;const found=counts.get(warehouseOf(p.registerId)),stocktake=found?{...found,applied:month>=STOCKTAKE_AUTO_FROM}:null;const scores=scored.get(p.id)!,auto={...proposals.get(p.id)!,stocktake,scores};return {...p,auto,assessment,bonus:assessment?storeManagerBonus(assessment):null,approvedAt:s?.approvedAt??null,locked:slips.some(s=>s.id===p.id),version:sha256Hex(JSON.stringify({p,s:s??null,sourceVersion:auto.version,stocktakeVersion:stocktake?.version??null,scoresVersion:scores.version}))};})};
}
export function registerStoreManagerPayroll(router:Router<StaffEnv>){
 router.get('/hr/store-manager-payroll/:month',async c=>{manager(c);return json(await state(c.env.db,validMonth(c.params.month)));},'admin');
 router.put('/hr/store-manager-payroll/:month',async c=>{
  const actor=manager(c),month=validMonth(c.params.month),b=await readJson<{memberId:string;version:string;assessment:StoreManagerAssessment;adjustmentReason?:string}>(c.req,12000);
  let result;try{result=storeManagerBonus(b.assessment);}catch(e){throw new AppError(400,(e as Error).message);}
  return c.env.db.transaction(async tx=>{const db=tx as AnyDb;await payrollLock(db);
   const row=(await state(db,month)).rows.find(r=>r.id===b.memberId);if(!row)throw new AppError(404,'Không có CHT được phân công cho tháng này.');
   if(row.locked)throw new AppError(409,'Phiếu lương đã chốt; không sửa căn cứ.');
   if(row.version!==b.version)throw new AppError(409,'Căn cứ đã đổi. Tải lại trước khi duyệt.');
   // Kiểm kê hàng hóa: điểm tự tính theo phiếu kiểm kho đã cân bằng, Manager không nhập tay.
   const stocktake=row.auto.stocktake;if(!stocktake&&month>=STOCKTAKE_AUTO_FROM)throw new AppError(409,'Chưa xác định kho của quầy để tính điểm kiểm kê.');
   if(stocktake?.applied&&b.assessment.scores?.[3]!==stocktake.score)throw new AppError(400,`Điểm Kiểm kê hàng hóa được tự tính: ${stocktake.passed?'đạt 0,25':'0 (chưa kiểm đủ '+stocktake.missingCount+' mã)'}. Tải lại trước khi duyệt.`,'STOCKTAKE_SCORE_AUTO');
   // Tồn kho & đặt hàng, Sổ quỹ & tiền mặt, Quản lý nhân sự: tự chấm từ 12/2026 theo chứng từ của quầy / kho.
   const auto=row.auto.scores;if(auto.applied){
    if(!auto.stock)throw new AppError(409,'Chưa xác định kho của quầy để chấm mục Tồn kho & đặt hàng.');
    const want=[auto.stock.score,auto.cash.score,auto.attendance.score],names=['Tồn kho & đặt hàng','Sổ quỹ & tiền mặt','Quản lý nhân sự'];
    const bad=want.findIndex((v,i)=>b.assessment.scores?.[i]!==v);
    if(bad>=0)throw new AppError(400,`Điểm ${names[bad]} được tự tính: ${String(want[bad]).replace('.',',')}. Tải lại trước khi duyệt.`,'AUTO_SCORE_MISMATCH');
   }
   const adjustmentReason=typeof b.adjustmentReason==='string'?b.adjustmentReason.trim():'';
   if(adjustmentReason.length>2000)throw new AppError(400,'Lý do điều chỉnh tối đa 2000 ký tự.');
   if((b.assessment.saleInAmount!==row.auto.amount||!row.auto.complete)&&adjustmentReason.length<3)throw new AppError(400,'Nhập lý do đối chiếu khi sửa số tự tính hoặc nguồn còn thiếu/chưa rõ.');
   const a=b.assessment,assessment={saleInAmount:a.saleInAmount,scores:a.scores,variance:a.variance,fraudConfirmed:a.fraudConfirmed,reconciliationConfirmed:a.reconciliationConfirmed,evidence:a.evidence.trim(),auto:{amount:row.auto.amount,sourceVersion:row.auto.version,rows:row.auto.rows,warnings:row.auto.warnings,stocktake,scores:row.auto.scores},adjustmentReason};
   const [old]=await db.select().from(hrStoreManagerMonths).where(and(eq(hrStoreManagerMonths.memberId,row.id),eq(hrStoreManagerMonths.month,month)));
   const at=new Date().toISOString(),values={memberId:row.id,month,registerId:row.registerId,assessment:JSON.stringify(assessment),revision:(old?.revision??0)+1,approvedBy:actor.id,approvedAt:at};
   await db.insert(hrStoreManagerMonths).values(values).onConflictDoUpdate({target:[hrStoreManagerMonths.memberId,hrStoreManagerMonths.month],set:values});
   await db.insert(auditLogs).values({id:crypto.randomUUID(),actorId:actor.id,module:'hr',action:'store-manager-payroll-approve',entityType:'store-manager-payroll',entityId:row.id+':'+month,data:JSON.stringify({before:old??null,after:values,result}),createdAt:at});
   return json({ok:true,...result});
  });
 },'admin');
}
