import {hrStoreManagerMonths} from '../modules/hr/store-manager-schema.ts';
import {storeManagerBonus} from '../modules/hr/domain/store-manager-bonus.ts';
import {AppError} from '../core/errors.ts';
import {and,eq,gte,inArray,lte} from 'drizzle-orm';
import type {StoreManagerPayrollOf,StoreManagerPayroll} from '../core/contracts/store-manager-payroll.ts';
import {storeManagers,storeReports} from '../modules/store/schema.ts';
import {posShifts} from '../modules/sales/pos-schema.ts';
import {completeStocktakeSnapshot,nextMonth,responsibilityOf,weeksDueIn} from '../modules/store/domain/reports.ts';
/** Same report rules as the CHT screen. Do not infer CHT from a display label. */
export const storeManagerPayrollOf:StoreManagerPayrollOf=async(db,month,ids)=>{
 const out=new Map<string,StoreManagerPayroll>();if(!ids.length||month<'2026-11')return out;
 const managers=await db.select().from(storeManagers).where(inArray(storeManagers.memberId,[...ids]));
 const from=month+'-01',last=new Date(Date.parse(nextMonth(month)+'-01T00:00:00Z')-86400000).toISOString().slice(0,10);
 const start=new Date(Date.parse(from+'T00:00:00Z')-7*86400000).toISOString().slice(0,10);
 for(const m of managers){
  // A later appointment must not create a historical salary entitlement.
  if(m.assignedAt.slice(0,7)>month)continue;
  const shifts=await db.selectDistinct({day:posShifts.businessDate}).from(posShifts).where(and(eq(posShifts.registerId,m.registerId),gte(posShifts.businessDate,start),lte(posShifts.businessDate,last)));
  const days=shifts.map(s=>s.day).sort(),weeks=weeksDueIn(month,days);
  const reports=await db.select({data:storeReports.data,kind:storeReports.kind,period:storeReports.period,submittedAt:storeReports.submittedAt,review:storeReports.review}).from(storeReports).where(and(eq(storeReports.registerId,m.registerId),inArray(storeReports.period,[month,...days,...weeks])));
  const responsibility=responsibilityOf({month,dailyDays:days.filter(d=>d.startsWith(month)),weeks,reports:reports.map(r=>({...r,stocktakeComplete:r.kind==='stocktake' ? completeStocktakeSnapshot(r.data,m.registerId,month) : undefined})),now:new Date().toISOString()});
  const [saved]=await db.select().from(hrStoreManagerMonths).where(and(eq(hrStoreManagerMonths.memberId,m.memberId),eq(hrStoreManagerMonths.month,month)));
  let saleIn:StoreManagerPayroll['saleIn'];
  if(saved&&saved.registerId===m.registerId){
   try{const a=JSON.parse(saved.assessment),b=storeManagerBonus(a);saleIn={...b,basis:a.saleInAmount,approvedAt:saved.approvedAt,approvedBy:saved.approvedBy,revision:saved.revision,criteria:a.scores,variance:a.variance,fraudConfirmed:a.fraudConfirmed,evidence:a.evidence};}
   catch{throw new AppError(503,'Căn cứ thưởng Sale-in CHT không hợp lệ, cần đối soát.');}
  }
  out.set(m.memberId,{registerId:m.registerId,month,responsibility,saleIn,saleInPending:!saleIn});
 }
 return out;
};
