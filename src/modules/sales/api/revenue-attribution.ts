import {eq,inArray} from 'drizzle-orm';
import type {AnyDb} from '../../../core/db/client.ts';
import {employees} from '../../staff/schema.ts';
import {quotations} from '../../quotes/schema.ts';
import {salesOrders} from '../schema.ts';
/** Normal sales keep their owner attribution. Admin attribution is assignment OR creation, once per member/order. */
export async function revenueAttribution(db:AnyDb,orderIds:readonly string[]){
 const result=new Map<string,string[]>();if(!orderIds.length)return result;
 const admins=new Set((await db.select({id:employees.id}).from(employees).where(eq(employees.positionId,'sale-admin'))).map(p=>p.id));
 const rows=await db.select({id:salesOrders.id,owner:salesOrders.ownerId,creator:salesOrders.createdBy,support:quotations.supportAssigneeId}).from(salesOrders).leftJoin(quotations,eq(quotations.id,salesOrders.quoteId)).where(inArray(salesOrders.id,[...orderIds]));
 for(const o of rows){const ids=new Set<string>();if(!admins.has(o.owner))ids.add(o.owner);if(admins.has(o.creator))ids.add(o.creator);if(o.support&&admins.has(o.support))ids.add(o.support);result.set(o.id,[...ids]);}
 return result;
}
