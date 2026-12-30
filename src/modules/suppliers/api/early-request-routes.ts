import {openEarlyClaims,describeClaims} from './early-capacity.ts';
import {lineDemand} from '../../sales/api/line-demand.ts';
import { receipts, packingClaims, earlyCapacity, lockPackingSources, packingOwner } from './packing-early-budget.ts';
import {earlyChildren} from '../early-request-schema.ts';
import { orderScopeFor } from '../../sales/api/routes.ts';
import { salesOrderLines, salesOrders } from '../../sales/schema.ts';
import {receivingContext} from './purchase-receiving.ts';
import {isWarehouseStaff} from '../domain/purchasing.ts';
import {employees} from '../../staff/schema.ts';
import { and, asc, desc, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import { earlyListFilter } from './early-list-filter.ts';
import { AppError } from '../../../core/errors.ts';
import { auditLogs } from '../../../core/db/schema.ts';
import { json, readJson, type Router, type RouteContext } from '../../../core/http/router.ts';
import type { SessionState, StaffEnv } from '../../staff/api/auth-routes.ts';
import { isSupplier } from '../../staff/domain/roles.ts';
import { sha256Hex } from '../../staff/domain/session.ts';
import { vietnamDate } from '../../sales/domain/sales.ts';
import { purchaseEarlyRequests as requests, purchaseEarlyRequestLines as lines, purchaseEarlyRequestAllocations as allocations } from '../early-request-schema.ts';
import { incomingShipments, incomingShipmentLines, supplierAccounts, suppliers } from '../schema.ts';
import { earlyReceiptAvailability, earlyReceiptContext } from './early-receiving.ts';
import { canUsePurchasing, canReceive, canSendEarlyRequest, canViewEarlyRequests } from '../domain/purchasing.ts';
import { incomingBySku } from './incoming-by-sku.ts';
import { isIsoDate } from '../domain/quantity.ts';
import {resolveEarlyOrderSources,EarlySourceError} from '../domain/early-order-sources.ts';
import {deleteEarlyRequest,splitEarlyRequest,splitResult,cancelEarlySlip} from './early-request-lifecycle.ts';
import {products} from '../../catalog/schema.ts';
import {earlyPurchaseScope,assertEarlyScope,assertSupplierScope,purchaseScope,type Db,type Member} from './purchase-store.ts';
type Ctx = RouteContext<StaffEnv>;
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
const me = (c: Ctx) => (c.state.session as SessionState).member;
function fail(status:number, message:string, code?:string):never { throw new AppError(status,message,code); }
export { canSendEarlyRequest } from '../domain/purchasing.ts';
const guard = async(c:Ctx) => {
 const m=me(c);if(!canUsePurchasing(m))fail(403,'Bạn không có quyền xem yêu cầu lấy trước.');
 let id=c.params.id;
 if(id&&c.url.pathname.includes('/purchase-early-request-lines/')){const [l]=await c.env.db.select({id:lines.requestId}).from(lines).where(eq(lines.id,id)).limit(1);id=l?.id;if(!id)fail(404,'Không tìm thấy phiếu.');}
 if(id)await assertEarlyScope(c.env.db,m,id);
 if((c.url.searchParams.get('supplierId')||'').length>200)fail(400,'Mã NCC không hợp lệ.');
 if(c.req.method==='GET'&&c.url.searchParams.get('supplierId'))await assertSupplierScope(c.env.db,m,c.url.searchParams.get('supplierId')!);
 if(['POST','PUT'].includes(c.req.method)){
  const body=await readJson(c.req.clone(),300000);
  const scope=body.scope as Record<string,unknown>|undefined;if(scope?.supplierId)await assertSupplierScope(c.env.db,m,String(scope.supplierId));
  if(typeof body.clientKey==='string'){const [old]=await c.env.db.select({id:requests.id}).from(requests).where(eq(requests.clientKey,body.clientKey)).limit(1);if(old)await assertEarlyScope(c.env.db,m,old.id);}
 }
};
const asDb = (tx:Tx) => tx as unknown as Db;
async function supplierFor(c:Ctx) {
  const m=me(c);
  if(!isSupplier(m)) fail(403,'Chỉ tài khoản NCC được phản hồi yêu cầu của mình.');
  const [mapping]=await c.env.db.select({id:suppliers.id}).from(supplierAccounts).innerJoin(suppliers,eq(suppliers.id,supplierAccounts.supplierId))
    .where(and(eq(supplierAccounts.memberId,m.id),eq(suppliers.active,true))).limit(1);
  if(!mapping) fail(403,'Tài khoản chưa được gắn với NCC đang hoạt động.');
  return mapping.id;
}
type OrderSource = {orderNo:string;supplierOrderNo:string;quantity:number};
function allowUnresolvedDraft(body:Record<string,unknown>){if(body.allowUnresolvedSources!==undefined&&typeof body.allowUnresolvedSources!=='boolean')fail(400,'Tuỳ chọn nháp chưa chốt nguồn không hợp lệ.');return body.allowUnresolvedSources===true;}
const sourceKey = (value:string) => value.trim().toLocaleLowerCase('vi');
function cleanSources(raw:unknown,quantity:number,sku:string):OrderSource[]|undefined {
  if(raw===undefined)return;
  if(!Array.isArray(raw)||!raw.length||raw.length>300)fail(400,`${sku}: nguồn đơn mua không hợp lệ.`);
  const seen=new Set<string>();
  const sources=raw.map((entry:unknown)=>{
    const r=entry&&typeof entry==='object'?entry as Record<string,unknown>:{};
    if(r.orderNo!==undefined&&(typeof r.orderNo!=='string'||r.orderNo.length>200)||r.supplierOrderNo!==undefined&&(typeof r.supplierOrderNo!=='string'||r.supplierOrderNo.length>200))fail(400,`${sku}: số đơn mua CRM / số đơn NCC không hợp lệ.`);
    if(typeof r.quantity!=='number'||!Number.isSafeInteger(r.quantity)||r.quantity<=0)fail(400,`${sku}: số lượng theo đơn phải là số nguyên dương.`);
    const orderNo=typeof r.orderNo==='string'?r.orderNo.trim():'',supplierOrderNo=typeof r.supplierOrderNo==='string'?r.supplierOrderNo.trim():'';
    const key=orderNo?'crm:'+sourceKey(orderNo):supplierOrderNo?'supplier:'+sourceKey(supplierOrderNo):'auto';
    if(seen.has(key))fail(400,`${sku}: nguồn đơn mua bị lặp.`);seen.add(key);
    return {orderNo,supplierOrderNo,quantity:r.quantity};
  }).sort((a,b)=>sourceKey(a.orderNo).localeCompare(sourceKey(b.orderNo)));
  if(sources.reduce((sum,r)=>sum+r.quantity,0)!==quantity)fail(400,`${sku}: tổng số lượng theo đơn không khớp số lượng xin.`);
  return sources;
}
function cleanInput(body:Record<string,unknown>,preserved:Record<string,OrderSource[]>={}) {
  if(typeof body.clientKey!=='string' || !/^[a-zA-Z0-9_-]{8,100}$/.test(body.clientKey)) fail(400,'Khóa gửi yêu cầu không hợp lệ.');
  if(!Array.isArray(body.lines) || !body.lines.length || body.lines.length>300) fail(400,'Chọn từ 1 đến 300 mã hàng.');
  const seen=new Set<string>();
  const selected=body.lines.map((raw:unknown)=>{
    const r=raw && typeof raw==='object'?raw as Record<string,unknown>:{};
    const sku=typeof r.sku==='string'?r.sku.trim():'';
    if(!sku || sku.length>200 || seen.has(sku)) fail(400,'Mã hàng trống hoặc bị lặp.'); seen.add(sku);
    if(typeof r.quantity!=='number' || !Number.isSafeInteger(r.quantity) || r.quantity<=0) fail(400,`${sku}: số lượng phải là số nguyên dương.`);
    const sourceOrders=cleanSources(r.sourceOrders??preserved[sku],r.quantity,sku);
    const orderLineId=r.orderLineId??body.packingLineId;
    if(orderLineId!==undefined && (typeof orderLineId!=='string'||!orderLineId.trim()||orderLineId.length>128||body.packingLineId&&body.packingLineId!==orderLineId))fail(400,'Dòng đơn không hợp lệ.');
    return {sku,orderLineId:orderLineId as string|undefined,quantity:r.quantity,...(sourceOrders?{sourceOrders}:{})};
  }).sort((a,b)=>a.sku.localeCompare(b.sku));
  if(selected.reduce((sum,l)=>sum+(l.sourceOrders?.length||1),0)>300)fail(400,'Mỗi phiếu tối đa 300 dòng nguồn đơn mua.');
  const raw=body.scope && typeof body.scope==='object' && !Array.isArray(body.scope)?body.scope as Record<string,unknown>:{};
  const scope:Record<string,string>={};
  for(const key of ['supplierId','from','to','status']) {
    const value=raw[key]??'';
    if(typeof value!=='string' || value.length>200) fail(400,'Bộ lọc gửi yêu cầu không hợp lệ.');
    scope[key]=value;
  }
  if(raw.pxkNo!==undefined){if(typeof raw.pxkNo!=='string'||raw.pxkNo.length>200)fail(400,'Số PXK không hợp lệ.');scope.pxkNo=raw.pxkNo.trim();}
  scope.status ||= 'all';
  const pinned=Object.fromEntries(selected.filter(l=>l.sourceOrders).map(l=>[l.sku,l.sourceOrders]));
  if(Object.keys(pinned).length)scope.orderSources=JSON.stringify(pinned);
  const pickupDate=body.pickupDate??'';
  if(typeof pickupDate!=='string'||pickupDate!==''&&!isIsoDate(pickupDate)) fail(400,'Ngày lấy không hợp lệ.');
  return {clientKey:body.clientKey,selected,scope,pickupDate};
}
const stateOf = (statuses:readonly string[]) => statuses.every(s=>s==='accepted')?'accepted':statuses.every(s=>s==='rejected')?'rejected':statuses.some(s=>s==='pending')?'pending':'mixed';

/** Số phiếu theo từng trạng thái với cùng bộ lọc (trừ trạng thái), cho các ô đếm ở đầu trang Lấy hàng trước. */
export async function earlyStatusCounts(db:Db, params:URLSearchParams, supplierId:string|null,readScope?:SQL) {
  const scope=supplierId?sql`exists(select 1 from ${lines} join ${allocations} on ${allocations.requestLineId}=${lines.id} where ${lines.requestId}=${requests.id} and ${allocations.supplierId}=${supplierId})`:undefined;
  const out:Record<string,number>={};
  for(const [key,status] of [['all',''],['draft','draft'],['pending','pending'],['accepted','accepted'],['rejected','rejected'],['mixed','mixed']] as const){
    const p=new URLSearchParams(params);p.set('status',status);p.delete('offset');p.delete('limit');
    const [row]=await db.select({n:sql<number>`count(*)::int`}).from(requests).where(and(readScope,isNull(requests.deletedAt),scope,earlyListFilter(p,supplierId).where));
    out[key]=Number(row?.n||0);
  }
  return out;
}

/** Header pagination precedes line loading, so a multi-line request is never truncated. NCC filtering happens in SQL. */
export async function earlyRequestList(db:Db, supplierId:string|null, id:string|readonly string[]='', submittedOnly=false, page?:{where?:SQL;limit:number;offset:number},member?:Member) {
  const scope=supplierId?sql`exists(select 1 from ${lines} join ${allocations} on ${allocations.requestLineId}=${lines.id} where ${lines.requestId}=${requests.id} and ${allocations.supplierId}=${supplierId})`:undefined;
  const headers=await db.select().from(requests).where(and(member?earlyPurchaseScope(member):undefined,isNull(requests.deletedAt),id?(typeof id==='string'?eq(requests.id,id):inArray(requests.id,[...id])):undefined,scope,submittedOnly?eq(requests.status,'submitted'):undefined,page?.where)).orderBy(desc(requests.createdAt),desc(requests.id)).limit(typeof id!=='string'?id.length:page?.limit??50).offset(page?.offset??0);
  if(id && !headers.length) fail(404,'Không tìm thấy yêu cầu lấy trước.');
  if(!headers.length) return [];
  const [creatorRows,details]=await Promise.all([
    !supplierId?db.select({id:employees.id,name:employees.name}).from(employees).where(inArray(employees.id,[...new Set(headers.map(h=>h.createdBy))])):Promise.resolve([]),
    db.select({line:lines,catalogName:products.name,allocation:allocations,orderId:incomingShipments.id,ticketNumber:incomingShipments.ticketNumber,supplierOrderNo:incomingShipments.supplierInternalOrderNumber,
    supplierName:suppliers.name,due:sql<string>`coalesce(nullif(${incomingShipmentLines.promisedDate},''),${incomingShipments.arrivalDate},'')`})
    .from(lines).leftJoin(allocations,eq(allocations.requestLineId,lines.id)).leftJoin(incomingShipmentLines,eq(incomingShipmentLines.id,allocations.purchaseLineId))
    .leftJoin(incomingShipments,eq(incomingShipments.id,incomingShipmentLines.shipmentId)).leftJoin(suppliers,eq(suppliers.id,allocations.supplierId)).leftJoin(products,eq(products.sku,lines.sku))
    .where(and(inArray(lines.requestId,headers.map(r=>r.id)),supplierId?eq(allocations.supplierId,supplierId):undefined)).orderBy(asc(lines.lineNo),asc(allocations.id)),
  ]);
  const creators=new Map(creatorRows.map(p=>[p.id,p.name]));
  return headers.map(h=>{
    const own=details.filter(d=>d.line.requestId===h.id),groups=new Map<string,typeof own>();
    for(const d of own) { const group=groups.get(d.line.id)||[];group.push(d);groups.set(d.line.id,group); }
    return {id:h.id,ticketNumber:h.ticketNumber,createdAt:h.createdAt,updatedAt:h.updatedAt||h.createdAt,pickupDate:h.pickupDate,revision:h.revision,requestStatus:h.status,pxkNo:JSON.parse(h.scope).pxkNo||'',
      ...(!supplierId?{createdBy:h.createdBy,createdByName:creators.get(h.createdBy)||'',scope:JSON.parse(h.scope)}:{}),status:h.status==='draft'?'draft':stateOf(own.flatMap(d=>d.allocation?[d.allocation.status]:[])),
      lines:[...groups].map(([lineId,group])=>({id:lineId,...(!supplierId&&(!member||member.role==='manager')?{orderLineId:group[0]!.line.orderLineId,forOrder:group[0]!.line.ownerSnapshot?.orderNo,forLine:group[0]!.line.ownerSnapshot?.lineNo}:{}),sku:group[0]!.line.sku,name:group[0]!.catalogName?.trim()||group[0]!.line.name,unit:group[0]!.line.unit,
        // Supplier sees ONLY its quantities/statuses, never a cross-supplier line total.
        quantity:supplierId?group.reduce((sum,d)=>sum+(d.allocation?.quantity||0),0):group[0]!.line.quantity,status:group.some(d=>d.allocation)?stateOf(group.flatMap(d=>d.allocation?[d.allocation.status]:[])):'unresolved',
        allocations:group.filter(d=>d.allocation).map(d=>({id:d.allocation!.id,orderId:d.orderId,ticketNumber:d.ticketNumber,supplierOrderNo:d.supplierOrderNo,supplierId:d.allocation!.supplierId,
          supplierName:d.supplierName,quantity:d.allocation!.quantity,due:d.due,status:d.allocation!.status,
          respondedAt:d.allocation!.respondedAt,responseNote:d.allocation!.responseNote}))}))};
  });
}

// Match receipt and split ordering, before request/line or PO locks.
// The shared lock permits independent requests to proceed concurrently.
async function lockSourceLifecycle(tx:Tx,split=false){
 await tx.execute(split?sql`select pg_advisory_xact_lock(hashtext('supplier_order_sources'))`
                       :sql`select pg_advisory_xact_lock_shared(hashtext('supplier_order_sources'))`);
}

async function assertResponseBudget(tx:Tx,rows:{purchaseLineId:string;quantity:number}[],internal:boolean){
 const ids=[...new Set(rows.map(a=>a.purchaseLineId))];
 await lockPackingSources(tx,ids);
 await tx.select({id:incomingShipments.id}).from(incomingShipments)
   .where(inArray(incomingShipments.id,tx.select({id:incomingShipmentLines.shipmentId}).from(incomingShipmentLines)
     .where(inArray(incomingShipmentLines.id,ids)))).orderBy(asc(incomingShipments.id)).for('update');
 // Pending quantities are already in used. Check the combined total once per
 // PO line, including sibling requests in the same manager batch.
 const budget=await earlyCapacity(tx,ids);
 for(const key of ids){
   const b=budget.get(key);
   if(b && b.used<=b.limit+0.0005)continue;
   const own=rows.filter(a=>a.purchaseLineId===key).reduce((n,a)=>n+a.quantity,0);
   const room=b?Math.max(0,b.limit-b.used+own):0;
   fail(409,'Nguồn chỉ còn '+room+'.'+(internal&&b?.tickets.length?' Phiếu đang giữ: '+b.tickets.join(', '):''),'EARLY_CAPACITY_EXCEEDED');
 }
}

async function checkOwner(tx:Tx,m:Member,id:string,orderLineId:string,sku:string,qty:number){
  const [row]=await tx.select({line:salesOrderLines,orderNo:salesOrders.orderNo})
    .from(salesOrderLines).innerJoin(salesOrders,eq(salesOrders.id,salesOrderLines.orderId))
    .where(and(orderScopeFor(m),eq(salesOrders.channel,'crm'),eq(salesOrders.stockMode,'managed'),
      inArray(salesOrders.status,['confirmed','delivering']),eq(salesOrderLines.id,orderLineId),eq(salesOrderLines.sku,sku),
      or(isNull(salesOrderLines.inventoryPolicy),eq(salesOrderLines.inventoryPolicy,'managed'))))
    .for('update',{skipLocked:true});
  if(!row)fail(409,'Không có dòng quản lý tồn phù hợp, ngoài quyền hoặc đơn đang thay đổi.');
  const {line,orderNo}=row;
  const owner=await packingOwner(tx,line.orderId);
  const demand=(await lineDemand(asDb(tx),line.orderId)).forLine(line);
  const other=await tx.select({request:lines.requestId,part:allocations.id,poLine:allocations.purchaseLineId,qty:lines.quantity,status:allocations.status,n:allocations.quantity})
    .from(lines).innerJoin(requests,eq(requests.id,lines.requestId))
    .leftJoin(allocations,eq(lines.id,allocations.requestLineId))
    .where(and(eq(lines.orderLineId,line.id),isNull(requests.deletedAt),sql`${requests.id}<>${id}`));
  const poIds=[...new Set(other.flatMap(r=>r.poLine?[r.poLine]:[]))];
  const goods=poIds.length?await receipts(tx,poIds):[];
  const claims=await packingClaims(tx,poIds);
  let open=0;
  for(const r of other){
    if(r.status==='rejected')continue;
    const arrived=goods.filter(g=>g.line===r.poLine&&g.request===r.request)
      .reduce((n,g)=>n+g.qty,0);
    // Active slips already reduce toAdd. Only deduct the unplanned remainder here.
    const covered=claims.filter(c=>c.part===r.part&&c.orderId===line.orderId)
      .reduce((n,c)=>{
        const plan=JSON.parse(c.data);
        if(plan.orderLineId!==line.id)fail(409,'Nguồn đang gắn dòng khác.');
        return n+Math.max(0,c.qty-Math.max(0,arrived-Number(plan.receivedBefore??0)));
      },0);
    open+=Math.max(0,(r.n??r.qty)-arrived-covered);
  }
  if(qty>Math.max(0,demand.toAdd-open)+0.0005)
    fail(409,'Vượt nhu cầu còn thiếu. Kiểm tra phiếu xin trước, giữ hàng và nguồn đã có.','EARLY_ORDER_DEMAND');
  return {orderId:line.orderId,orderNo,lineNo:line.lineNo,entity:owner.entity,warehouse:owner.warehouse};
}

async function replaceDraftLines(tx:Tx,id:string,input:ReturnType<typeof cleanInput>,allowUnresolved=false,member?:Member) {
  const prior=await tx.select().from(lines).where(eq(lines.requestId,id));
  const owners=new Map<string,Awaited<ReturnType<typeof checkOwner>>>();
  for(const old of prior)if(old.orderLineId){
    const want=input.selected.find(l=>l.sku===old.sku);
    if(!want||want.orderLineId&&want.orderLineId!==old.orderLineId)fail(409,'Không được thay dòng đã gắn.');
    want.orderLineId=old.orderLineId;
  }
  for(const l of input.selected)if(l.orderLineId){
    if(!member)fail(403,'Thiếu quyền gắn đơn.');
    if(prior.some(v=>v.sku===l.sku&&!v.orderLineId))fail(409,'Dùng chức năng gắn dòng trên phiếu cũ.');
    const snapshot=await checkOwner(tx,member,id,l.orderLineId,l.sku,l.quantity);
    const old=prior.find(v=>v.sku===l.sku)?.ownerSnapshot;
    if(old&&(snapshot.entity!==old.entity||snapshot.warehouse!==old.warehouse))fail(409,'Kho hoặc pháp nhân đã đổi.');
    owners.set(l.sku,snapshot);
  }
  for(const l of input.selected) await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'early-sku:'+l.sku}))`);
  const q=new URLSearchParams(input.scope);q.set('selected','1');for(const l of input.selected) q.append('sku',l.sku);
  const initial=await incomingBySku(asDb(tx),q,vietnamDate().iso,false,member);
  const keys=initial.rows.flatMap(r=>r.orders.map(o=>o.lineId));
  await lockPackingSources(tx,keys);
  const orderIds=[...new Set(initial.rows.flatMap(r=>r.orders.map(o=>o.id)))].sort();
  if(!orderIds.length&&!allowUnresolved) fail(409,'Các mã đã chọn không còn hàng đang về.');
  if(orderIds.length)await tx.select({id:incomingShipments.id}).from(incomingShipments).where(inArray(incomingShipments.id,orderIds)).orderBy(asc(incomingShipments.id)).for('update');
  const current=await incomingBySku(asDb(tx),q,vietnamDate().iso,false,member);
  const capacity=await earlyCapacity(tx,keys,id);
  // Rebuilding draft line IDs must not change a split child's supplier, PO line or share.
  const [child]=await tx.select({id:earlyChildren.childId}).from(earlyChildren).where(eq(earlyChildren.childId,id));
  const shares=async()=>JSON.stringify((await tx.select({sku:lines.sku,supplier:allocations.supplierId,poLine:allocations.purchaseLineId,qty:allocations.quantity})
    .from(lines).leftJoin(allocations,eq(lines.id,allocations.requestLineId)).where(eq(lines.requestId,id)))
    .map(r=>JSON.stringify(r)).sort());
  const before=child?await shares():null;
  const oldLines=await tx.select({id:lines.id}).from(lines).where(eq(lines.requestId,id));
  if(oldLines.length) await tx.delete(allocations).where(inArray(allocations.requestLineId,oldLines.map(l=>l.id)));
  await tx.delete(lines).where(eq(lines.requestId,id));
  const resolvedSources:Record<string,OrderSource[]>={},unresolved:Record<string,string>={};
  const catalog=new Map((await tx.select({sku:products.sku,name:products.name,unit:products.unit}).from(products).where(inArray(products.sku,input.selected.map(l=>l.sku)))).map(p=>[p.sku,p]));
  for(const [i,want] of input.selected.entries()) {
    const row=current.rows.find(r=>r.sku===want.sku),allOrders=(row?.orders.filter(o=>orderIds.includes(o.id))||[]).map(o=>({...o,quantity:Math.min(o.quantity,capacity.get(o.lineId)?.available??0)}));
    let resolved;
    try{resolved=resolveEarlyOrderSources(allOrders,want.sourceOrders??[{orderNo:'',supplierOrderNo:'',quantity:want.quantity}]);}
    catch(e){if(e instanceof EarlySourceError&&allowUnresolved){unresolved[want.sku]=e.message;}else if(e instanceof EarlySourceError&&e.code==='EARLY_QUANTITY_EXCEEDED'&&allOrders.some(o=>capacity.get(o.lineId)?.used)){
      // Preserve validation errors when the original selection itself was invalid.
      try{resolveEarlyOrderSources(row?.orders??[],want.sourceOrders??[{orderNo:'',supplierOrderNo:'',quantity:want.quantity}]);}
      catch(original){if(original instanceof EarlySourceError)fail(409,want.sku+': '+original.message,original.code);throw original;}
      // Describe the active reservations without subtracting them again from the budget.
      const claimed=await openEarlyClaims(tx,keys,{excludeRequestId:id});
      const busy=allOrders.map(o=>describeClaims(claimed,o.lineId)).filter(Boolean).join('; ');
      const tickets=[...new Set(allOrders.flatMap(o=>capacity.get(o.lineId)?.tickets??[]))];
      const detail=busy||tickets.join(', ');
      fail(409, want.sku+': '+e.message+(detail?' Phiếu đang giữ: '+detail:''),'EARLY_CAPACITY_EXCEEDED');
    }else if(e instanceof EarlySourceError)fail(409,`${want.sku}: ${e.message}`,e.code);else throw e;}
    if(want.sourceOrders)resolvedSources[want.sku]=resolved?.sources.length?resolved.sources:want.sourceOrders;
    const item=catalog.get(want.sku),lineId=crypto.randomUUID();
    if(!row&&!item)fail(409,`${want.sku}: không tìm thấy mã hàng trong danh mục.`);
    await tx.insert(lines).values({id:lineId,orderLineId:want.orderLineId,ownerSnapshot:owners.get(want.sku),requestId:id,lineNo:i+1,sku:want.sku,name:row?.name||item?.name||'',unit:resolved?.unit||item?.unit||'',quantity:want.quantity});
    if(!resolved)continue;
    for(const {order,quantity} of resolved.allocations){

      if(!order.supplierId)fail(409,`${want.sku}: đơn mua chưa có NCC.`);
      await tx.insert(allocations).values({id:crypto.randomUUID(),requestLineId:lineId,purchaseLineId:order.lineId,supplierId:order.supplierId,quantity,status:'pending'});
    }
  }
  if(before!==null && before!==await shares())fail(409,'Phiếu tách phải giữ đúng nguồn và số lượng ban đầu. Hãy huỷ phiếu và lập lại nếu cần đổi nguồn.');
  if(Object.keys(resolvedSources).length){
    if(Object.values(resolvedSources).reduce((n,s)=>n+s.length,0)>300)fail(400,'Phân bổ vượt 300 nguồn đơn mua; tách thành phiếu nhỏ hơn.');
    input.scope.orderSources=JSON.stringify(resolvedSources);
  }
  if(Object.keys(unresolved).length)input.scope.unresolvedOrders=JSON.stringify(unresolved);else delete input.scope.unresolvedOrders;
  await tx.update(requests).set({scope:JSON.stringify(input.scope)}).where(eq(requests.id,id));
}
async function audit(tx:Tx,m:Member,id:string,action:string,data:Record<string,unknown>) {
  await tx.insert(auditLogs).values({id:crypto.randomUUID(),actorId:m.id,module:'suppliers',action,entityType:'purchase-early-requests',entityId:id,data:JSON.stringify(data),createdAt:new Date().toISOString()});
}

/** Lock the same line for supplier and Manager responses; no inventory receipt is posted here. */
async function respondEarlyLine(db:Db, actorId:string, id:string, supplierId:string, status:'accepted'|'rejected', note:string, auditAction:string) {
  return db.transaction(async tx=>{
      await lockSourceLifecycle(tx);
      const hints=await tx.select({key:allocations.purchaseLineId}).from(allocations)
        .where(and(eq(allocations.requestLineId,id),eq(allocations.supplierId,supplierId)));
      await lockPackingSources(tx,hints.map(h=>h.key));
      await tx.select({id:lines.id}).from(lines).where(eq(lines.id,id)).for('update');
      const own=await tx.select().from(allocations).where(and(eq(allocations.requestLineId,id),eq(allocations.supplierId,supplierId)));
      if(!own.length) fail(404,'Không tìm thấy dòng yêu cầu của NCC này.');
      const [parent]=await tx.select({requestId:requests.id,status:requests.status,deletedAt:requests.deletedAt}).from(lines).innerJoin(requests,eq(requests.id,lines.requestId)).where(eq(lines.id,id));
      if(parent?.status!=='submitted'||parent.deletedAt) fail(404,'Không tìm thấy dòng yêu cầu đã gửi NCC.');
      const resolved=own.filter(a=>a.status!=='pending');
      if(resolved.length) {
        if(resolved.length===own.length&&resolved.every(a=>a.status===status&&a.responseNote===note)) return {replayed:true};
        fail(409,'Dòng yêu cầu đã được phản hồi, vui lòng tải lại.');
      }
      const now=new Date().toISOString();
      if(status==='accepted')await assertResponseBudget(tx,own,auditAction==='early-request-manager-confirm');
      await tx.update(allocations).set({status,responseNote:note,respondedAt:now,respondedBy:actorId}).where(inArray(allocations.id,own.map(a=>a.id)));
      await tx.insert(auditLogs).values({id:crypto.randomUUID(),actorId,module:'suppliers',action:auditAction,entityType:'purchase-early-request-lines',entityId:id,
        data:JSON.stringify({supplierId,status,note,allocations:own.map(a=>({id:a.id,quantity:a.quantity}))}),createdAt:now});
      return {replayed:false};
  });
}

async function withReceiptAvailability(db:Db, rows:Awaited<ReturnType<typeof earlyRequestList>>) {
  const availability=await earlyReceiptAvailability(db,rows.map(r=>r.id)),byAllocation=new Map(availability.map(r=>[r.allocationId,r]));
  return rows.map(r=>({...r,lines:r.lines.map(l=>({...l,allocations:l.allocations.map(a=>({...a,remainingToReceive:byAllocation.get(a.id)?.remaining??0,receivedQty:byAllocation.get(a.id)?.receivedQty??0,receivedElsewhere:byAllocation.get(a.id)?.receivedElsewhere??0,purchaseRemaining:byAllocation.get(a.id)?.purchaseRemaining??0}))}))}));
}

/**
 * Gửi phiếu nháp cho NCC: khoá phiếu, kiểm lại ngày lấy và nguồn (không cho nguồn chưa chốt), đọc lại lượng còn phân bổ được.
 * Dùng chung cho "Gửi NCC" và "Lưu & gửi NCC" (cùng giao dịch với lưu nháp). Gửi không phải NCC đồng ý, không nhập kho.
 */
async function submitEarlyDraft(tx:Tx,m:SessionState['member'],id:string,revision:unknown){
  await lockSourceLifecycle(tx);
  const [draft]=await tx.select().from(requests).where(eq(requests.id,id)).for('update');
  if(!draft) fail(404,'Không tìm thấy phiếu.');
  if(draft.deletedAt)fail(409,'Phiếu đã xoá.');
  if(draft.status==='submitted') return {replayed:true};
  if(revision!==draft.revision) fail(409,'Phiếu đã thay đổi. Vui lòng tải lại trước khi gửi.');
  if(!isIsoDate(draft.pickupDate)) fail(400,'Vui lòng nhập ngày lấy hợp lệ và lưu nháp trước khi gửi.');
  const saved=await tx.select().from(lines).where(eq(lines.requestId,id));
  const pinned=async()=> (await tx.select({sku:lines.sku,key:allocations.purchaseLineId,quantity:allocations.quantity})
    .from(allocations).innerJoin(lines,eq(lines.id,allocations.requestLineId)).where(eq(lines.requestId,id)))
    .map(row=>JSON.stringify(row)).sort();
  const original=await pinned();
  const input=cleanInput({clientKey:draft.clientKey,scope:JSON.parse(draft.scope),pickupDate:draft.pickupDate,lines:saved.map(l=>({sku:l.sku,quantity:l.quantity}))},JSON.parse(JSON.parse(draft.scope).orderSources||'{}'));
  await replaceDraftLines(tx,id,input,false,m);
  const refreshed=new Set(await pinned());
  if(original.some(key=>!refreshed.has(key)))fail(409,'Nguồn đã đổi. Mở lại phiếu, chọn và lưu nguồn trước khi gửi.','EARLY_CAPACITY_EXCEEDED');
  await tx.update(requests).set({status:'submitted',updatedAt:new Date().toISOString(),revision:draft.revision+1}).where(eq(requests.id,id));
  await audit(tx,m,id,'early-request-send',{lines:input.selected,scope:input.scope,pickupDate:input.pickupDate});
  return {replayed:false};
}
export function registerEarlyRequestRoutes(router:Router<StaffEnv>) {
  router.get('/purchase-early-requests/order-options',async c=>{
    await guard(c);if(!canSendEarlyRequest(me(c)))fail(403,'Bạn chưa được cấp quyền chọn đơn mua.');
    const sku=(c.url.searchParams.get('sku')||'').trim(),supplierOrderNo=(c.url.searchParams.get('supplierOrderNo')||'').trim().toLocaleLowerCase('vi'),supplierId=(c.url.searchParams.get('supplierId')||'').trim();
    if(!sku||sku.length>200||supplierOrderNo.length>200||supplierId.length>200)fail(400,'Mã hàng không hợp lệ.');
    const rows=await c.env.db.select({orderId:incomingShipments.id,lineId:incomingShipmentLines.id,ticketNumber:incomingShipments.ticketNumber,
      supplierOrderNo:incomingShipments.supplierInternalOrderNumber,supplierId:incomingShipments.supplierId,supplierName:suppliers.name,
      approvalStatus:incomingShipments.approvalStatus,submittedAt:incomingShipments.submittedAt,quantity:incomingShipmentLines.quantity,
      name:incomingShipmentLines.name,unit:incomingShipmentLines.unit,warehouse:incomingShipments.warehouse,createdAt:incomingShipments.createdAt})
      .from(incomingShipmentLines).innerJoin(incomingShipments,eq(incomingShipments.id,incomingShipmentLines.shipmentId)).innerJoin(suppliers,eq(suppliers.id,incomingShipments.supplierId))
      .where(and(purchaseScope(me(c)),eq(incomingShipmentLines.sku,sku),eq(incomingShipments.source,'supplier-order'),isNull(incomingShipments.cancelledAt),supplierId?eq(incomingShipments.supplierId,supplierId):undefined)).orderBy(desc(incomingShipments.createdAt));
    const options=rows.map(r=>({...r,exactSupplierOrderNo:!!supplierOrderNo&&r.supplierOrderNo.trim().toLocaleLowerCase('vi')===supplierOrderNo}));
    options.sort((a,b)=>Number(b.exactSupplierOrderNo)-Number(a.exactSupplierOrderNo)||b.createdAt.localeCompare(a.createdAt));
    return json({sku,options});
  },'business');
  router.get('/purchase-early-requests',async c=>{
    await guard(c);if(!canViewEarlyRequests(me(c)))fail(403,'Bạn chưa được cấp quyền xem phiếu xin hàng trước.');const supplierId=c.url.searchParams.get('supplierId')||null,page=earlyListFilter(c.url.searchParams,supplierId);page.where=and(page.where,earlyPurchaseScope(me(c)));
    const id=c.url.searchParams.get('id')||'';
    const replacements=id?await splitResult(c.env.db,id):null;
    const requests=await earlyRequestList(c.env.db,supplierId,replacements||id,false,{...page,limit:page.limit+1});
    const nextOffset=!id&&requests.length>page.limit?page.offset+page.limit:null;if(nextOffset!==null)requests.pop();
    const counts=!id&&c.url.searchParams.get('counts')==='1'?await earlyStatusCounts(c.env.db,c.url.searchParams,supplierId,earlyPurchaseScope(me(c))):undefined;
    return json({requests:await withReceiptAvailability(c.env.db,requests),nextOffset,counts,canSend:canSendEarlyRequest(me(c)),canViewPortal:me(c).role==='manager',canReceive:canReceive(me(c))});
  },'business');
  router.get('/purchase-early-requests/:id/receiving',async c=>{
    const m=me(c),orderId=c.url.searchParams.get('orderId')||'';
    if(isWarehouseStaff(m)){
      await receivingContext(c.env.db,m,orderId,vietnamDate().iso);
      const context=await earlyReceiptContext(c.env.db,c.params.id!,orderId);
      return json({requestId:context.requestId,orderId:context.orderId,lines:context.lines});
    }
    await guard(c);if(!canReceive(m))fail(403,'Bạn không có quyền nhận hàng NCC.');
    return json(await earlyReceiptContext(c.env.db,c.params.id!,orderId));
  },'business');
  // One workbook is one transaction and one retry key; grouping never submits or receives stock.
  router.post('/purchase-early-requests/file',async c=>{
    await guard(c);const m=me(c);if(!canSendEarlyRequest(m))fail(403,'Bạn chưa được cấp quyền xin hàng trước.');
    const body=await readJson(c.req,300000);
    if(!Array.isArray(body.groups)||!body.groups.length||body.groups.length>300)fail(400,'File cần từ 1 đến 300 nhóm PXK.');
    const seen=new Set<string>();
    const inputs=body.groups.map(raw=>{
      if(!raw||typeof raw!=='object'||Array.isArray(raw))fail(400,'Nhóm PXK không hợp lệ.');
      const group=raw as Record<string,unknown>,pxkNo=group.pxkNo??'';
      if(typeof pxkNo!=='string'||pxkNo.length>200||/[\r\n\u0000-\u001f]/.test(pxkNo))fail(400,'Số PXK tối đa 200 ký tự trên một dòng.');
      const key=pxkNo.trim().normalize('NFC').toLocaleLowerCase('vi');if(seen.has(key))fail(400,'Số PXK bị lặp nhóm.');seen.add(key);
      const input=cleanInput({...body,lines:group.lines});input.scope.pxkNo=pxkNo.trim();return input;
    });
    if(inputs.reduce((sum,input)=>sum+input.selected.reduce((n,line)=>n+(line.sourceOrders?.length||1),0),0)>300)fail(400,'File tối đa 300 dòng nguồn đơn mua.');
    const batchId='early-file-'+sha256Hex(m.id+':'+inputs[0]!.clientKey),payloadHash=sha256Hex(JSON.stringify(inputs));
    const result=await c.env.db.transaction(async tx=>{
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${batchId}))`);
      const [prior]=await tx.select({data:auditLogs.data}).from(auditLogs).where(eq(auditLogs.id,batchId));
      if(prior){const saved=JSON.parse(prior.data);if(saved.payloadHash!==payloadHash)fail(409,'Khóa gửi đã dùng cho file khác.','IDEMPOTENCY_CONFLICT');return {requestIds:saved.requestIds as string[],replayed:true};}
      await lockSourceLifecycle(tx);
      // Lock all SKU/order sources in a stable order before creating any group.
      const skus=[...new Set(inputs.flatMap(input=>input.selected.map(l=>l.sku)))].sort();
      for(const sku of skus)await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'early-sku:'+sku}))`);
      const q=new URLSearchParams(inputs[0]!.scope);q.set('selected','1');for(const sku of skus)q.append('sku',sku);
      const available=await incomingBySku(asDb(tx),q,vietnamDate().iso,false,m),orderIds=[...new Set(available.rows.flatMap(r=>r.orders.map(o=>o.id)))].sort();
      await lockPackingSources(tx,available.rows.flatMap(r=>r.orders.map(o=>o.lineId)));
      if(orderIds.length)await tx.select({id:incomingShipments.id}).from(incomingShipments).where(inArray(incomingShipments.id,orderIds)).orderBy(asc(incomingShipments.id)).for('update');
      const requestIds:string[]=[],now=new Date().toISOString();
      for(const [i,input] of inputs.entries()){
        const id=crypto.randomUUID();
        await tx.insert(requests).values({id,clientKey:'file_'+sha256Hex(batchId+':'+i),payloadHash,createdBy:m.id,createdAt:now,status:'draft',pickupDate:input.pickupDate,scope:JSON.stringify(input.scope),updatedAt:now});
        await replaceDraftLines(tx,id,input,false,m);requestIds.push(id);
        await audit(tx,m,id,'early-request-draft-create',{lines:input.selected,scope:input.scope,pickupDate:input.pickupDate});
      }
      await tx.insert(auditLogs).values({id:batchId,actorId:m.id,module:'suppliers',action:'early-request-file-create',entityType:'purchase-early-requests',entityId:requestIds[0]!,data:JSON.stringify({payloadHash,requestIds}),createdAt:now});
      return {requestIds,replayed:false};
    });
    const saved=await earlyRequestList(c.env.db,null,result.requestIds,false,undefined,me(c));
    return json({...result,id:result.requestIds[0],requests:saved,request:saved[0]},result.replayed?200:201);
  },'business');
  router.post('/purchase-early-requests',async c=>{
    await guard(c);const m=me(c);if(!canSendEarlyRequest(m)) fail(403,'Bạn chưa được cấp quyền xin hàng trước.');
    const body=await readJson(c.req,300000),input=cleanInput(body),groupBySupplierOrder=body.groupBySupplierOrder===true,allowUnresolved=allowUnresolvedDraft(body);
    if(body.groupBySupplierOrder!==undefined&&typeof body.groupBySupplierOrder!=='boolean')fail(400,'Tuỳ chọn gom phiếu không hợp lệ.');
    // "Lưu & gửi NCC": tạo phiếu và gửi luôn trong cùng giao dịch; phiếu gửi phải đủ ngày lấy và nguồn đã chốt.
    if(body.submit!==undefined&&typeof body.submit!=='boolean')fail(400,'Lựa chọn gửi NCC không hợp lệ.');
    const submit=body.submit===true;
    const packingLineId=body.packingLineId;
    if(packingLineId!==undefined && (typeof packingLineId!=='string'||!packingLineId||packingLineId.length>128||input.selected.length!==1))fail(400,'Dòng yêu cầu đóng gói không hợp lệ.');
    const origin=packingLineId?{packingLineId}:{};
    const payloadHash=sha256Hex(JSON.stringify({...origin,lines:packingLineId?input.selected.map(l=>({...l,orderLineId:undefined})):input.selected,scope:input.scope,pickupDate:input.pickupDate,...(groupBySupplierOrder?{groupBySupplierOrder:true}:{}),...(allowUnresolved?{allowUnresolvedSources:true}:{}),...(submit?{submit:true}:{})}));
    const result=await c.env.db.transaction(async tx=>{
      await lockSourceLifecycle(tx,groupBySupplierOrder);

      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'early-key:'+m.id+':'+input.clientKey}))`);
      const [old]=await tx.select().from(requests).where(and(eq(requests.createdBy,m.id),eq(requests.clientKey,input.clientKey))).limit(1);
      if(old) { if(old.payloadHash!==payloadHash) fail(409,'Khóa gửi đã được dùng cho nội dung khác.','IDEMPOTENCY_CONFLICT');if(old.deletedAt&&!await splitResult(tx,old.id))fail(409,'Phiếu đã xoá, không tạo lại bằng lần gửi cũ.');return {id:old.id,replayed:true,requestIds:await splitResult(tx,old.id)||[old.id]}; }
      const now=new Date().toISOString(),id=crypto.randomUUID();
      await tx.insert(requests).values({id,clientKey:input.clientKey,payloadHash,createdBy:m.id,createdAt:now,status:'draft',pickupDate:input.pickupDate,scope:JSON.stringify(input.scope),updatedAt:now});
      let context={};
      if(typeof packingLineId==='string'){
        const [line]=await tx.select({id:salesOrderLines.id,orderId:salesOrders.id}).from(salesOrderLines)
          .innerJoin(salesOrders,eq(salesOrders.id,salesOrderLines.orderId))
          .where(and(orderScopeFor(m),or(isNull(salesOrderLines.inventoryPolicy),eq(salesOrderLines.inventoryPolicy,'managed')),eq(salesOrderLines.id,packingLineId),eq(salesOrderLines.sku,input.selected[0]!.sku),
            eq(salesOrders.channel,'crm'),inArray(salesOrders.status,['confirmed','delivering'])));
        if(!line)throw new AppError(409,'Không tìm thấy dòng đơn được phép lập phiếu. Tải lại đơn để kiểm tra.');
        const owner=await packingOwner(tx,line.orderId);
        context={packingOrderId:line.orderId,packingEntity:owner.entity,packingWarehouse:owner.warehouse};
      }
      await replaceDraftLines(tx,id,input,allowUnresolved,m);
      if(groupBySupplierOrder&&input.scope.unresolvedOrders)fail(409,'Chốt nguồn đơn mua trước khi tách phiếu theo NCC.','EARLY_UNRESOLVED');
      await audit(tx,m,id,'early-request-draft-create',{...context,...origin,lines:input.selected,scope:input.scope,pickupDate:input.pickupDate});
      const requestIds=groupBySupplierOrder?await splitEarlyRequest(tx,id,m.id):[id];
      if(submit)for(const rid of requestIds){const [row]=await tx.select({revision:requests.revision}).from(requests).where(eq(requests.id,rid));await submitEarlyDraft(tx,m,rid,row!.revision);}
      return {id,replayed:false,requestIds};
    });
    const requestIds=result.requestIds;
    const saved=await earlyRequestList(c.env.db,null,requestIds);
    return json({...result,requests:saved,request:saved[0]},result.replayed?200:201);
  },'business');
  router.post('/purchase-early-requests/:id/bind-line',async c=>{
    await guard(c);
    const m=me(c);
    if(m.role!=='manager'||!canSendEarlyRequest(m))fail(403,'Cần quyền quản lý nguồn.');
    const body=await readJson(c.req,4000),id=c.params.id!;
    if(typeof body.orderNo!=='string'||!body.orderNo.trim()||typeof body.lineId!=='string'||typeof body.lineNo!=='number'||!Number.isSafeInteger(body.lineNo))fail(400,'Cần số đơn và số dòng.');
    const {orderNo,lineId,lineNo}=body;
    await c.env.db.transaction(async tx=>{
      await lockSourceLifecycle(tx);
      const [draft]=await tx.select().from(requests).where(and(eq(requests.id,id),isNull(requests.deletedAt))).for('update');
      if(!draft||draft.status!=='draft'||draft.revision!==body.revision)fail(409,'Chỉ được gắn phiếu nháp chưa thay đổi.');
      const [line]=await tx.select().from(lines).where(and(eq(lines.id,lineId),eq(lines.requestId,id),isNull(lines.orderLineId)));
      if(!line)fail(409,'Dòng phiếu đã đổi hoặc đã có đơn.');
      const candidates=await tx.select({id:salesOrderLines.id}).from(salesOrderLines)
        .innerJoin(salesOrders,eq(salesOrders.id,salesOrderLines.orderId))
        .where(and(orderScopeFor(m),eq(salesOrders.orderNo,orderNo.trim()),eq(salesOrderLines.lineNo,lineNo),eq(salesOrderLines.sku,line.sku))).limit(2);
      if(candidates.length!==1)fail(409,'Không xác định được đúng dòng đơn. Kiểm tra số đơn, dòng và mã hàng.');
      const orderLineId=candidates[0]!.id;
      const ownerSnapshot=await checkOwner(tx,m,id,orderLineId,line.sku,line.quantity);
      const [legacy]=await tx.select().from(auditLogs).where(and(eq(auditLogs.entityId,id),inArray(auditLogs.action,['early-request-draft-create','early-request-split-child'])));
      if(!legacy||legacy.action==='early-request-split-child'||JSON.parse(legacy.data).packingLineId)
        fail(409,'Cần đối chiếu liên kết ban đầu trước khi gắn.');
      await tx.update(lines).set({orderLineId,ownerSnapshot}).where(eq(lines.id,lineId));
      await tx.update(requests).set({revision:draft.revision+1,updatedAt:new Date().toISOString()}).where(eq(requests.id,id));
      await audit(tx,m,id,'early-request-bind-line',{lineId,orderLineId,revision:draft.revision+1});
    });
    return json({ok:true});
  },'business');
  router.put('/purchase-early-requests/:id',async c=>{
    await guard(c);const m=me(c);if(!canSendEarlyRequest(m)) fail(403,'Bạn chưa được cấp quyền xin hàng trước.');
    const body=await readJson(c.req,300000),id=c.params.id!,allowUnresolved=allowUnresolvedDraft(body);
    if(body.submit!==undefined&&typeof body.submit!=='boolean')fail(400,'Lựa chọn gửi NCC không hợp lệ.');
    await c.env.db.transaction(async tx=>{
      await lockSourceLifecycle(tx);
      const [draft]=await tx.select().from(requests).where(eq(requests.id,id)).for('update');
      if(!draft) fail(404,'Không tìm thấy phiếu nháp.');
      if(draft.deletedAt)fail(409,'Phiếu đã xoá.');
      if(draft.status!=='draft') fail(409,'Phiếu đã gửi NCC, không sửa như phiếu nháp.');
      if(body.revision!==draft.revision) fail(409,'Phiếu đã được sửa bởi người khác. Vui lòng tải lại.');
      const input=cleanInput({...body,clientKey:draft.clientKey,scope:JSON.parse(draft.scope)},JSON.parse(JSON.parse(draft.scope).orderSources||'{}'));
      await replaceDraftLines(tx,id,input,allowUnresolved,m);
      await tx.update(requests).set({pickupDate:input.pickupDate,scope:JSON.stringify(input.scope),updatedAt:new Date().toISOString(),revision:draft.revision+1}).where(eq(requests.id,id));
      await audit(tx,m,id,'early-request-draft-update',{lines:input.selected,pickupDate:input.pickupDate,revision:draft.revision+1});
      if(body.submit===true)await submitEarlyDraft(tx,m,id,draft.revision+1);
    });return json({request:(await earlyRequestList(c.env.db,null,id,false,undefined,me(c)))[0]});
  },'business');
  router.post('/purchase-early-requests/:id/submit',async c=>{
    await guard(c);const m=me(c);if(!canSendEarlyRequest(m)) fail(403,'Bạn chưa được cấp quyền xin hàng trước.');
    const body=await readJson(c.req,8000),id=c.params.id!;
    const result=await c.env.db.transaction(tx=>submitEarlyDraft(tx,m,id,body.revision));
    return json({...result,request:(await earlyRequestList(c.env.db,null,id,false,undefined,me(c)))[0]});
  },'business');
  router.delete('/purchase-early-requests/:id',async c=>{
    await guard(c);if(me(c).role!=='manager')fail(403,'Chỉ Manager được xoá phiếu xin hàng.');
    return json({ok:true,...await c.env.db.transaction(tx=>deleteEarlyRequest(tx,c.params.id!,me(c).id))});
  },'business');
  router.post('/purchase-early-requests/:id/cancel-slip',async c=>{
    await guard(c);if(me(c).role!=='manager')fail(403,'Chỉ Manager được huỷ phiếu NCC.');
    const body=await readJson(c.req,40000),ids=body.allocationIds;
    if(!Array.isArray(ids)||!ids.length||ids.length>300||ids.some(id=>typeof id!=='string'||!id||id.length>200)||new Set(ids).size!==ids.length)fail(400,'Danh sách mã nguồn của phiếu không hợp lệ.');
    return json({ok:true,...await c.env.db.transaction(tx=>cancelEarlySlip(tx,c.params.id!,ids as string[],me(c).id))});
  },'business');
  router.post('/purchase-early-requests/:id/split',async c=>{
    await guard(c);if(me(c).role!=='manager')fail(403,'Chỉ Manager được tách phiếu đã lưu.');
    const ids=await c.env.db.transaction(tx=>splitEarlyRequest(tx,c.params.id!,me(c).id));
    return json({ok:true,requests:await earlyRequestList(c.env.db,null,ids)});
  },'business');
  router.post('/purchase-early-request-lines/:id/manager-confirm',async c=>{
    await guard(c);if(me(c).role!=='manager') fail(403,'Chỉ Manager được xác nhận thay NCC.');
    const body=await readJson(c.req,8000),supplierId=typeof body.supplierId==='string'?body.supplierId.trim():'';
    if(!supplierId) fail(400,'Chọn đúng NCC cần xác nhận.');
    return json({ok:true,...await respondEarlyLine(c.env.db,me(c).id,c.params.id!,supplierId,'accepted','Manager xác nhận thay NCC','early-request-manager-confirm')});
  },'business');
  // Exact allocation IDs keep a supplier slip from confirming other sources of the same SKU.
  router.post('/purchase-early-requests/manager-confirm-batch',async c=>{
    await guard(c);const m=me(c);if(m.role!=='manager')fail(403,'Chỉ Manager được xác nhận thay NCC.');
    const body=await readJson(c.req,50000),raw=body.allocationIds;
    if(!Array.isArray(raw)||!raw.length||raw.length>300||raw.some(id=>typeof id!=='string'||!id||id.length>100))fail(400,'Chọn từ 1 đến 300 dòng phân bổ.');
    const ids=[...new Set(raw as string[])].sort();
    const result=await c.env.db.transaction(async tx=>{
      await lockSourceLifecycle(tx);
      const selected=await tx.select({lineId:allocations.requestLineId,key:allocations.purchaseLineId}).from(allocations).where(inArray(allocations.id,ids));
      if(selected.length!==ids.length)fail(404,'Một dòng phân bổ không còn tồn tại. Tải lại phiếu.');
      await lockPackingSources(tx,selected.map(h=>h.key));
      // Supplier replies and the single-line Manager route lock these same parent lines.
      await tx.select({id:lines.id}).from(lines).where(inArray(lines.id,[...new Set(selected.map(a=>a.lineId))])).orderBy(asc(lines.id)).for('update');
      const rows=await tx.select({a:allocations,requestId:lines.requestId,requestStatus:requests.status,deletedAt:requests.deletedAt}).from(allocations)
        .innerJoin(lines,eq(lines.id,allocations.requestLineId)).innerJoin(requests,eq(requests.id,lines.requestId)).where(inArray(allocations.id,ids));
      if(rows.length!==ids.length||rows.some(r=>r.requestStatus!=='submitted'||r.deletedAt))fail(409,'Chỉ xác nhận phiếu đã gửi NCC. Tải lại danh sách.');
      if(rows.some(r=>r.a.status==='rejected'))fail(409,'Có phiếu NCC đã từ chối. Chưa xác nhận dòng nào trong lần này.');
      const pending=rows.filter(r=>r.a.status==='pending'),now=new Date().toISOString();
      if(pending.length){
        await assertResponseBudget(tx,pending.map(r=>r.a),true);
        await tx.update(allocations).set({status:'accepted',responseNote:'Manager xác nhận thay NCC',respondedAt:now,respondedBy:m.id}).where(inArray(allocations.id,pending.map(r=>r.a.id)));
        for(const requestId of [...new Set(pending.map(r=>r.requestId))])await audit(tx,m,requestId,'early-request-manager-confirm-batch',{
          status:'accepted',allocations:pending.filter(r=>r.requestId===requestId).map(r=>({id:r.a.id,supplierId:r.a.supplierId,quantity:r.a.quantity}))});
      }
      return {confirmed:pending.length,replayed:pending.length===0,requestIds:[...new Set(rows.map(r=>r.requestId))]};
    });
    let confirmedRequests:Awaited<ReturnType<typeof withReceiptAvailability>>|undefined;
    if(body.returnRequests===true){try{confirmedRequests=await withReceiptAvailability(c.env.db,await earlyRequestList(c.env.db,null,result.requestIds,false,undefined,me(c)));}catch{/* The confirmed write must not become a read failure. */}}
    const {requestIds:_ids,...confirmed}=result;return json({ok:true,...confirmed,...(confirmedRequests?{requests:confirmedRequests}:{})});
  },'business');
  router.get('/supplier-portal/early-requests',async c=>{
    const supplierId=isSupplier(me(c))?await supplierFor(c):null;
    const id=c.url.searchParams.get('id')||'',replacements=id?await splitResult(c.env.db,id):null;
    return json({requests:await earlyRequestList(c.env.db,supplierId,replacements||id,true),canRespond:!!supplierId});
  },'supplier-portal');
  router.post('/supplier-portal/early-requests/:id/respond',async c=>{
    const supplierId=await supplierFor(c),body=await readJson(c.req,8000),id=c.params.id!;
    if(body.status!=='accepted'&&body.status!=='rejected') fail(400,'Chọn đồng ý hoặc từ chối.');
    if(body.note!==undefined&&(typeof body.note!=='string'||body.note.length>1000)) fail(400,'Ghi chú tối đa 1.000 ký tự.');
    const status=body.status as 'accepted'|'rejected',note=typeof body.note==='string'?body.note.trim():'';
    return json({ok:true,...await respondEarlyLine(c.env.db,me(c).id,id,supplierId,status,note,'early-request-respond')});
  },'supplier-portal');
}
