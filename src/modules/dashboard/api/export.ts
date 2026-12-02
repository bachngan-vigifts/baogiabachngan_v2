import {orderScopeFor} from '../../sales/api/routes.ts';
import {can,routePermission} from '../../staff/domain/permissions.ts';
import {and,asc,eq,exists,gte,inArray,lt,ne,or,sql} from 'drizzle-orm';
import {AppError} from '../../../core/errors.ts';
import {json,type Router} from '../../../core/http/router.ts';
import type {StaffEnv,SessionState} from '../../staff/api/auth-routes.ts';
import {employees} from '../../staff/schema.ts';
import {salesOrders as orders,salesContracts,salesOrderLines} from '../../sales/schema.ts';
import {posRegisters,posShifts} from '../../sales/pos-schema.ts';
import {warehouses} from '../../catalog/schema.ts';
import {vietnamDate} from '../../sales/domain/sales.ts';
import {dashboardFilters} from '../domain/filters.ts';
/** Fresh, scoped document report; matches /dashboard/revenue inclusion/date/owner rules.
 * Separate orders and lines prevent repeated document totals when grouping products.
 */
export function registerDashboardExport(router:Router<StaffEnv>){
 router.get('/dashboard/export',async c=>{
  const me=(c.state.session as SessionState|undefined)?.member;if(!me)throw new AppError(401,'Vui lòng đăng nhập.');
  const f=dashboardFilters(c.url.searchParams,me,vietnamDate().iso);
  return json(await c.env.db.transaction(async db=>{
   // A single consistent snapshot, including the permission roster and document/line reads.
   await db.execute(sql`set transaction isolation level repeatable read, read only`);
   const selected=db.select({id:employees.id}).from(employees).where(and(inArray(employees.role,['manager','employee']),f.manager?undefined:eq(employees.id,me.id),f.owner?eq(employees.id,f.owner):undefined,f.group?eq(employees.positionId,f.group):undefined));
   const signed=exists(db.select({id:salesContracts.id}).from(salesContracts).where(and(eq(salesContracts.orderId,orders.id),inArray(salesContracts.status,['signed','completed']))));
   const scoped=and(inArray(orders.ownerId,selected),ne(orders.status,'cancelled'),or(ne(orders.status,'draft'),signed),gte(orders.orderDate,f.from),lt(orders.orderDate,f.next));
   const detailWhere=and(scoped,orderScopeFor(me),(routePermission('GET','/orders/export-scope',new URLSearchParams())||[]).some(p=>can(me,p))?undefined:sql`false`);
   const branchId=sql<string>`coalesce(${posRegisters.id},'crm')`,branchName=sql<string>`coalesce(${posRegisters.name},'VIGIFTS / CRM')`;
   const sums={count:sql<number>`count(*)`.mapWith(Number),subtotal:sql<number>`coalesce(sum(${orders.subtotal}),0)`.mapWith(Number),total:sql<number>`coalesce(sum(${orders.total}),0)`.mapWith(Number)};
   // dashboard.all grants aggregates, never document identifiers, customer identity or line access.
   const staff=await db.select({id:orders.ownerId,name:employees.name,...sums}).from(orders).innerJoin(employees,eq(employees.id,orders.ownerId)).where(scoped).groupBy(orders.ownerId,employees.name).orderBy(asc(orders.ownerId));
   const branch=await db.select({id:branchId,name:branchName,...sums}).from(orders).leftJoin(posShifts,eq(posShifts.id,orders.shiftId)).leftJoin(posRegisters,eq(posRegisters.id,posShifts.registerId)).where(scoped).groupBy(branchId,branchName).orderBy(branchId);
   const time=await db.select({id:orders.orderDate,name:orders.orderDate,...sums}).from(orders).where(scoped).groupBy(orders.orderDate).orderBy(asc(orders.orderDate));
   const summary={staff,branch,time,count:staff.reduce((n,r)=>n+r.count,0),total:staff.reduce((n,r)=>n+r.total,0)};
   const documents=await db.select({id:orders.id,orderNo:orders.orderNo,date:orders.orderDate,ownerId:orders.ownerId,ownerName:employees.name,customer:orders.customerName,status:orders.status,channel:orders.channel,subtotal:orders.subtotal,total:orders.total,
    contractNo:sql<string|null>`(select k.contract_no from sales_contracts k where k.order_id=${orders.id} order by k.created_at desc,k.id desc limit 1)`,
    branchId:sql<string>`coalesce(${posRegisters.id},'crm')`,branchName:sql<string>`coalesce(${posRegisters.name},'VIGIFTS / CRM')`,warehouseName:warehouses.name})
    .from(orders).innerJoin(employees,eq(employees.id,orders.ownerId)).leftJoin(posShifts,eq(posShifts.id,orders.shiftId)).leftJoin(posRegisters,eq(posRegisters.id,posShifts.registerId)).leftJoin(warehouses,eq(warehouses.id,orders.warehouseId))
    .where(detailWhere).orderBy(asc(orders.orderDate),asc(orders.id)).limit(20001);
   if(documents.length>20000)throw new AppError(413,'Báo cáo vượt 20.000 chứng từ. Thu hẹp thời gian hoặc chọn nhân viên; không xuất thiếu dữ liệu.');
   const lines=await db.select({id:salesOrderLines.id,orderId:salesOrderLines.orderId,sku:salesOrderLines.sku,name:salesOrderLines.name,unit:salesOrderLines.unit,qty:salesOrderLines.qty,deliveredQty:salesOrderLines.deliveredQty,amount:salesOrderLines.amount,taxRate:salesOrderLines.taxRate})
    .from(salesOrderLines).innerJoin(orders,eq(orders.id,salesOrderLines.orderId)).where(detailWhere).orderBy(asc(salesOrderLines.orderId),asc(salesOrderLines.lineNo)).limit(100001);
   if(lines.length>100000)throw new AppError(413,'Báo cáo vượt 100.000 dòng sản phẩm. Thu hẹp bộ lọc; không xuất thiếu dữ liệu.');
   return {generatedAt:new Date().toISOString(),from:f.months[0],to:f.months.at(-1),scope:f.manager?'company':'self',owner:f.owner||null,group:f.group||null,summary,detailScope:{basis:'Quyền đọc đơn hiện hành (bao gồm giới hạn quầy POS)',documentCount:documents.length,excludedCount:summary.count-documents.length,products:'Chỉ sản phẩm thuộc chứng từ được phép đọc'},documents,lines};
  }));
 },'business');
}
