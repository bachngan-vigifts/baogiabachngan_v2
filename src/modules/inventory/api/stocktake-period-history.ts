import {eq,sql,type Column} from 'drizzle-orm';
import type {AnyDb} from '../../../core/db/client.ts';
import {storeReports,storeReportVersions} from '../../store/schema.ts';
import {stocktakePeriods} from '../domain/stocktake-period.ts';

// IDs are globally unique. Keep attribution even if a register changes warehouse
// or the submitted report is later superseded. Never return report data to staff.
export async function submittedPeriods(db:Pick<AnyDb,'select'>,ids:string[]){
 const index=new Map<string,string[]>();
 if(!ids.length)return index;
 const wanted=JSON.stringify(ids);
 const refs=(data:Column)=>sql<string>`(
  SELECT coalesce(jsonb_agg(item.id), '[]'::jsonb)::text
  FROM jsonb_array_elements_text(jsonb_path_query_array(${data}::jsonb,'$.facts.counts[*].id')) AS item(id)
  WHERE ${wanted}::jsonb ? item.id
 )`;
 const current=await db.select({period:storeReports.period,refs:refs(storeReports.data)})
  .from(storeReports).where(eq(storeReports.kind,'stocktake'));
 const history=await db.select({period:storeReports.period,refs:refs(storeReportVersions.data)})
  .from(storeReportVersions).innerJoin(storeReports,eq(storeReports.id,storeReportVersions.reportId))
  .where(eq(storeReports.kind,'stocktake'));
 for(const row of [...current,...history]){
  for(const id of JSON.parse(row.refs) as string[]){
   const months=index.get(id)??[];
   if(!months.includes(row.period))index.set(id,[...months,row.period].sort());
  }
 }
 return index;
}

// Only a sheet created during the same, still open overlap can be assigned.
export function legacyChoices(createdAt:string,now:string){
 const at=stocktakePeriods(createdAt),open=stocktakePeriods(now);
 return Date.parse(createdAt)<=Date.parse(now)&&at.length===2&&at.every(p=>open.includes(p))?at:[];
}
export const periodLock=(warehouseId:string)=>
 sql`SELECT pg_advisory_xact_lock(hashtext(${'stocktake-period:'+warehouseId}))`;
