import { and,eq,inArray,ne,sql,type SQLWrapper } from 'drizzle-orm';
import { auditLogs } from '../../../core/db/schema.ts';
import { warehouses } from '../../catalog/schema.ts';
import { stockMoves } from '../../inventory/schema.ts';
import { packingSlips,packingSlipLines,salesOrders,salesOrderLines } from '../schema.ts';
import type { PosDb } from './pos-store.ts';

type Hold={orderId:string;sku:string;warehouseId:string|null;qty:number};
type Plan={id:string;sku:string;warehouseId:string;qty:number;data:string|null};
export type LineHold=Hold & {lineId:string};
export type PackingPlanRow=Plan & {kind:'plan';orderId:string;lineId:string;plan:string|null};
export type ReservationInput=PackingPlanRow|{kind:'quote';sku:string;qty:number};
export type Commitment=Hold & {regular:Map<string,number>;warehouseId:string; pickup:number; extra:number};
export const packingHooks:{received?:(db:PosDb,plans:Plan[])=>Promise<Map<string,number>>}={};

// One physical plan per order, SKU and active stock warehouse. Only its uncovered
// part competes with new holds. Receipt-backed pickups are separate from regular holds.
type HoldLoader = (planSkus: string[]) => Promise<{ holds: Hold[]; lineHolds: LineHold[] }>;
// Use the same SQL plan source in standalone budget reads and the POS combined input read.
export function packingPlanInputs(db:PosDb,skus?:string[]):SQLWrapper & PromiseLike<{entry:ReservationInput}[]>{
  return db.select({entry:sql<ReservationInput>`jsonb_build_object('kind','plan',
    'id',${packingSlips.id},'orderId',${salesOrders.id},'warehouseId',${warehouses.id},
    'lineId',${packingSlipLines.orderLineId},'sku',${packingSlipLines.sku},'qty',${packingSlipLines.qty},
    'plan',${packingSlips.planSource},'data',${auditLogs.data})`.as('entry')})
    .from(packingSlips).innerJoin(salesOrders,eq(salesOrders.id,packingSlips.orderId))
    .innerJoin(warehouses,eq(warehouses.id,salesOrders.warehouseId))
    .innerJoin(packingSlipLines,eq(packingSlipLines.slipId,packingSlips.id))
    .leftJoin(auditLogs,and(eq(auditLogs.id,packingSlips.id),eq(auditLogs.action,'packing-early-plan')))
    .where(and(eq(warehouses.active,true),eq(warehouses.kind,'stock'),eq(salesOrders.channel,'crm'),
      sql`(not ${salesOrders.lineInventory} or not exists(select 1 from ${salesOrderLines} where ${salesOrderLines.id}=${packingSlipLines.orderLineId}
        and ${salesOrderLines.orderId}=${salesOrders.id} and ${salesOrderLines.inventoryPolicy}='untracked'))`,
      ne(salesOrders.stockMode,'untracked'),ne(salesOrders.status,'cancelled'),
      eq(packingSlips.source,'warehouse'),inArray(packingSlips.status,['draft','sent']),
      skus ? inArray(packingSlipLines.sku,skus) : undefined,
      sql`not exists(select 1 from ${stockMoves} where ${stockMoves.refType}='sales_order'
        and split_part(${stockMoves.refId},'#',1)=${salesOrders.id})`));
}
export async function packingCommitments(db:PosDb,skus:string[]|undefined,holdsOrLoad:Hold[]|HoldLoader,lineHolds:LineHold[]=[]){
  if(skus && !skus.length)return [];
  const inputs=await packingPlanInputs(db,skus);
  return packingCommitmentsFromRows(db,inputs.map(r=>r.entry).filter((r):r is PackingPlanRow=>r.kind==='plan'),holdsOrLoad,lineHolds);
}
export async function packingCommitmentsFromRows(db:PosDb,plans:PackingPlanRow[],holdsOrLoad:Hold[]|HoldLoader,lineHolds:LineHold[]=[]){
  if(!plans.length)return [];
  // The POS snapshot can request all SKUs. Only load detailed holds for actually open
  // plan SKUs rather than scanning all order holds a second time.
  const budget=typeof holdsOrLoad==='function' ? await holdsOrLoad([...new Set(plans.map(p=>p.sku))]) : {holds:holdsOrLoad,lineHolds};
  const pickups=plans.filter(p=>p.plan==='incoming');
  if(pickups.length && !packingHooks.received)throw new Error('Không thể kiểm tra phiếu nhận hàng.');
  const received=pickups.length?await packingHooks.received!(db,pickups):new Map<string,number>();
  const key=(p:Hold)=>JSON.stringify([p.orderId,p.warehouseId,p.sku]);
  const groups=new Map<string,Commitment>();
  for(const p of plans){
    // A purchase or transfer plan alone cannot reserve physical units. Posted holds are counted separately.
    if(p.plan==='purchase'||p.plan==='transfer')continue;
    const k=key(p);
    const group=groups.get(k)??{regular:new Map<string,number>(),orderId:p.orderId,warehouseId:p.warehouseId,sku:p.sku,qty:0,extra:0,pickup:0};
    if(p.plan==='incoming')group.pickup+=received.get(p.id)??0;
    else {
      group.qty+=p.qty;
      group.regular.set(p.lineId,(group.regular.get(p.lineId)??0)+p.qty);
    }
    groups.set(k,group);
  }
  for(const p of groups.values())p.extra=p.qty;
  // Capped holds cover only their own line. Older SKU-wide holds keep their existing scope.
  const detailed=new Set<string>();
  for(const h of budget.lineHolds){
    const k=key(h),p=groups.get(k);
    detailed.add(k);
    if(p)p.extra-=Math.min(h.qty,p.regular.get(h.lineId)??0);
  }
  for(const h of budget.holds){
    if(detailed.has(key(h)))continue;
    const p=groups.get(key(h));
    if(p)p.extra=Math.max(0,p.extra-h.qty);
  }
  for(const p of groups.values())p.extra+=p.pickup;
  return [...groups.values()];
}
