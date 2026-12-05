import {and,desc,eq,gte,inArray,lt,lte,sql} from 'drizzle-orm';
import type {TeamRevenueOf} from '../core/contracts/sales-payroll.ts';
import {salesPayrollTeamSources} from '../modules/sales/team-payroll-schema.ts';
import {salesOrders} from '../modules/sales/schema.ts';
import {posRegisters,posShifts} from '../modules/sales/pos-schema.ts';
import {employees} from '../modules/staff/schema.ts';
import {hrSalaryProfiles} from '../modules/hr/schema.ts';
import {allocateStoreBonus} from '../modules/hr/domain/store-bonus.ts';
import {verifiedStoreEntry} from '../modules/hr/api/store-reconciliation.ts';
import {groupMonthOf,paramsFor} from '../modules/hr/api/payroll-data.ts';
import {storeManagers} from '../modules/store/schema.ts';
import {defaultProfileFor,isProbation,monthRange} from '../modules/hr/domain/payroll.ts';
import {kpiNetRevenue} from '../modules/sales/api/kpi-net-revenue.ts';
/** Thành viên tính DS chung của từng cửa hàng (nhóm lương bn / lock) và DS CRM của từng người – dùng cho Tổng quan. */
export interface TeamPayrollMember{id:string;group:'bn'|'lock';crm:number;issues:number}
/** CRM follows effective payroll team; POS follows its store, irrespective of cashier. */
export const teamPayrollRevenues:TeamRevenueOf=async(db,month)=>(await teamPayrollBreakdown(db,month,true))?.facts??null;
export async function teamPayrollBreakdown(db:Parameters<TeamRevenueOf>[0],month:string,forPayroll=false){
 const [config]=await db.select().from(salesPayrollTeamSources).where(lte(salesPayrollTeamSources.effectiveMonth,month)).orderBy(desc(salesPayrollTeamSources.effectiveMonth)).limit(1);
 if(!config)return null;
 const from=monthRange(month).from,next=month.slice(0,4)==='9999'?'9999-13-01':new Date(Date.UTC(+month.slice(0,4),+month.slice(5),1)).toISOString().slice(0,10);
 const [members,profiles,crm,pos,registers]=await Promise.all([
  db.select({id:employees.id,positionId:employees.positionId,active:employees.active,deletedAt:employees.deletedAt}).from(employees).where(sql`${employees.role} not in ('customer','supplier')`),
  db.select({memberId:hrSalaryProfiles.memberId,payrollGroup:hrSalaryProfiles.payrollGroup,teamBonus:hrSalaryProfiles.teamBonus,positionLabel:hrSalaryProfiles.positionLabel}).from(hrSalaryProfiles).where(lte(hrSalaryProfiles.effectiveMonth,month)).orderBy(desc(hrSalaryProfiles.effectiveMonth)),
  kpiNetRevenue(db,from,next,true,['crm']),
  db.select({registerId:posShifts.registerId,revenue:sql<number>`coalesce(sum(${salesOrders.subtotal}),0)`}).from(salesOrders).innerJoin(posShifts,eq(posShifts.id,salesOrders.shiftId)).where(and(eq(salesOrders.channel,'pos'),inArray(salesOrders.status,['confirmed','delivering','delivered']),gte(salesOrders.orderDate,from),lt(salesOrders.orderDate,next),inArray(posShifts.registerId,[config.bnRegisterId,config.lockRegisterId]))).groupBy(posShifts.registerId),
  db.select({id:posRegisters.id}).from(posRegisters).where(inArray(posRegisters.id,[config.bnRegisterId,config.lockRegisterId])),
 ]);
 const latest=new Map<string,string>();for(const p of profiles)if(!latest.has(p.memberId))latest.set(p.memberId,p.payrollGroup);
 const result={policyMonth:config.effectiveMonth,bonusMode:config.bonusMode,target:300_000_000,bn:{crm:0,pos:0,revenue:0,issues:0,registerId:config.bnRegisterId},lock:{crm:0,pos:0,revenue:0,issues:0,registerId:config.lockRegisterId}};
 const team:TeamPayrollMember[]=[];
 for(const m of members){const group=latest.get(m.id)??defaultProfileFor(m.positionId).payrollGroup;if(group!=='bn'&&group!=='lock')continue;const f=crm.get(m.id);result[group].crm+=f?.netRevenue||0;result[group].issues+=f?.netRevenueIssues||0;if(m.deletedAt===null||f?.netRevenue)team.push({id:m.id,group,crm:f?.netRevenue||0,issues:f?.netRevenueIssues||0});}
 for(const group of ['bn','lock'] as const){const t=result[group];t.pos=Number(pos.find(p=>p.registerId===t.registerId)?.revenue||0);t.revenue=Math.max(0,t.crm+t.pos);if(!registers.some(r=>r.id===t.registerId)||(!Number.isFinite(t.revenue)||Math.abs(t.revenue)>Number.MAX_SAFE_INTEGER))t.issues++;}
 const [{params},managers]=await Promise.all([paramsFor(db,month),db.select().from(storeManagers).where(inArray(storeManagers.registerId,[config.bnRegisterId,config.lockRegisterId]))]);
 const eligible=(group:'bn'|'lock')=>members.flatMap(m=>{
  const saved=profiles.find(p=>p.memberId===m.id),p=saved??defaultProfileFor(m.positionId);
  // Same roster as payroll: live staff or a retained salary profile; exclude deleted, probation and disabled team bonus.
  if(m.deletedAt||(!m.active&&!saved)||p.payrollGroup!==group||!p.teamBonus||isProbation(p.positionLabel))return [];
  return [{id:m.id,manager:managers.some(x=>x.registerId===result[group].registerId&&x.memberId===m.id)}];
 });
 if(forPayroll){
  const saved=await groupMonthOf(db,month);
  for (const group of ['bn','lock'] as const) {
   if (!(group === 'lock' ? saved.lockReconciled : saved.bnReconciled)) continue;
   const amount = group === 'lock' ? saved.lockRevenue : saved.bnRevenue;
   if (await verifiedStoreEntry(db,month,group,result[group].registerId,amount)) result[group].revenue=amount;
   else Object.assign(result[group],{ reconciliationPending:true });
  }
 }
 const bonuses={bn:allocateStoreBonus(params,result.bn.revenue,result.target,eligible('bn')),lock:allocateStoreBonus(params,result.lock.revenue,result.target,eligible('lock'))};
 return {facts:{...result,bonuses},members:team};
}
