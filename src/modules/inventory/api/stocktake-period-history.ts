import {sql} from 'drizzle-orm';
import type {AnyDb} from '../../../core/db/client.ts';
import {stocktakePeriods} from '../domain/stocktake-period.ts';

export type SubmittedPeriods = (db: Pick<AnyDb, 'select'>, ids: string[]) => Promise<Map<string, string[]>>;

// Only a sheet created during the same, still open overlap can be assigned.
export function legacyChoices(createdAt:string,now:string){
 const at=stocktakePeriods(createdAt),open=stocktakePeriods(now);
 return Date.parse(createdAt)<=Date.parse(now)&&at.length===2&&at.every(p=>open.includes(p))?at:[];
}
export const periodLock=(warehouseId:string)=>
 sql`SELECT pg_advisory_xact_lock(hashtext(${'stocktake-period:'+warehouseId}))`;
