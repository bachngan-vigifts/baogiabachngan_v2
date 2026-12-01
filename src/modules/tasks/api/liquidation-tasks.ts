import {and,eq,sql} from 'drizzle-orm';
import type {StaffEnv} from '../../staff/api/auth-routes.ts';
import {salesOrders,salesContracts} from '../../sales/schema.ts';
import {docRef} from '../../sales/domain/doc-ref.ts';
import type {AutoTask} from './auto-tasks.ts';
/** Read the existing approval result; never approve or migrate liquidation from a task read. */
export async function liquidationTasks(db:StaffEnv['db']):Promise<AutoTask[]> {
 const rows=await db.select({o:salesOrders,k:salesContracts}).from(salesOrders).leftJoin(salesContracts,eq(salesContracts.orderId,salesOrders.id))
  .where(and(eq(salesOrders.channel,'crm'),eq(salesOrders.status,'delivered')));
 if(!rows.length)return [];
 const [schema]=await db.select({contract:sql<string|null>`to_regclass('public.contract_liquidation_requests')::text`,order:sql<string|null>`to_regclass('public.order_liquidation_requests')::text`}).from(sql`(select 1) probe`);
 const approved=new Set<string>();
 if(schema?.contract){const results=await db.select({id:sql<string>`k.order_id`}).from(sql`contract_liquidation_requests r join sales_contracts k on k.id=r.contract_id`).where(sql`r.status='approved'`);for(const r of results)approved.add(r.id);}
 if(schema?.order){const results=await db.select({id:sql<string>`order_id`}).from(sql`order_liquidation_requests`).where(sql`status='approved'`);for(const r of results)approved.add(r.id);}
 return rows.filter(({o,k})=>(k?!!schema?.contract:!!schema?.order)&&!approved.has(o.id)).map(({o,k})=>{
  const ref=docRef(o.id,o.orderNo,k?.contractNo);
  return {autoKey:'liquidation:'+o.id,source:k?'contract':'order',sourceId:o.id,title:`Thanh lý ${ref.label} – ${o.customerName}`,
   description:'Đã giao hàng. Kiểm tra công nợ, hóa đơn, hồ sơ bàn giao và chuẩn bị đề nghị thanh lý. Chỉ hoàn thành khi thanh lý được duyệt.',
   link:ref.link,assigneeId:o.ownerId,priority:'normal',dueDate:null};
 });
}
