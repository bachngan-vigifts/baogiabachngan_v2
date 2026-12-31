import { sha256Hex } from '../../staff/domain/session.ts';
import { and, eq, gt, inArray, sql } from 'drizzle-orm';
import { auditLogs } from '../../../core/db/schema.ts';
import { orderStockHolds, packingSlips, packingSlipLines } from '../schema.ts';
import { orderLineSources } from '../source-allocation-schema.ts';
import { crmStockFulfilment } from './crm-stock-lifecycle.ts';
import type { PosDb } from './pos-store.ts';

const remaining = (n:number) => Math.max(0, Math.round(n*1000)/1000);
type Line = {id:string; qty:number; deliveredQty:number};

// Order row is the common write mutex. Read after locking, never use a cached SKU total.
export async function lineDemand(db:PosDb,orderId:string,now=new Date().toISOString()){
  const [state,holds,sources,slips]=await Promise.all([
    crmStockFulfilment(db,[orderId]),
    db.select({id:orderStockHolds.orderLineId,qty:sql<number>`sum(${orderStockHolds.qty})`.mapWith(Number)})
      .from(orderStockHolds).where(and(eq(orderStockHolds.orderId,orderId),
        eq(orderStockHolds.status,'active'),gt(orderStockHolds.expiresAt,now))).groupBy(orderStockHolds.orderLineId),
    db.select().from(orderLineSources).where(eq(orderLineSources.orderId,orderId)),
    db.select({id:packingSlipLines.orderLineId,qty:packingSlipLines.qty,early:auditLogs.id})
      .from(packingSlips).innerJoin(packingSlipLines,eq(packingSlipLines.slipId,packingSlips.id))
      .leftJoin(auditLogs,and(eq(auditLogs.id,packingSlips.id),eq(auditLogs.action,'packing-early-plan')))
      .where(and(eq(packingSlips.orderId,orderId),inArray(packingSlips.status,['draft','sent']))),
  ]);
  const totals=new Map<string,{held:number;issued:number;open:number;early:number;regular:number}>();
  function entry(id:string){
    let row=totals.get(id);
    if(!row){row={held:0,issued:0,open:0,early:0,regular:0};totals.set(id,row);}
    return row;
  }
  for(const l of state.get(orderId)?.lines??[])entry(l.lineId).issued=l.issued;
  for(const h of holds)if(h.id)entry(h.id).held=h.qty;
  // Received quantities have moved to holds or ledger. Count only the unfilled part here.
  for(const a of sources)if(a.status==='active')entry(a.orderLineId).open+=a.qty-a.fulfilledQty;
  for(const s of slips)if(s.id)entry(s.id)[s.early?'early':'regular']+=s.qty;
  function forLine(line:Line){
    const row=entry(line.id);
    const need=remaining(line.qty-Math.max(line.deliveredQty,row.issued));
    // A regular warehouse slip uses this line's holds. An early pickup is separate.
    const unplanned=need-row.open-row.early;
    const extraPlan=remaining(row.regular-row.held);
    return {...row,need,extraPlan,
      toAdd:remaining(unplanned-Math.max(row.held,row.regular)),
      toHold:remaining(unplanned-row.held),
      toPack:remaining(unplanned-row.regular)};
  }
  return {sources,forLine};
}

export type QuickPickup = {requestId:string;po:string;poLine:string;ticket:string;purchase:string;qty:number;received:number;sku:string;lineId:string;fingerprint:string;allocated:boolean};
type OfferChoice = {sku:string;lineId:string;binding:Record<string,unknown>;qty:number;fingerprint:string};

// Use the same eligibility and snapshot for the displayed offer and the locked
// receipt. An allocated PO already consumes demand, so don't require it twice.
export function quickOffers(line: Line & {sku:string}, revision:number, uniqueSku:boolean,
  budget: ReturnType<Awaited<ReturnType<typeof lineDemand>>['forLine']>,
  choices: OfferChoice[], pickups: QuickPickup[]) {
  return pickups.flatMap(x => {
    if (x.sku !== line.sku || (x.lineId ? x.lineId !== line.id : !uniqueSku)) return [];
    const choice = choices.find(a => a.sku === line.sku && (!a.lineId || a.lineId === line.id)
      && a.binding.request === x.requestId && a.binding.poLine === x.poLine);
    if (x.allocated ? x.qty > budget.need + 1e-9 : !choice || choice.qty > budget.toAdd + 1e-9) return [];
    const fingerprint = sha256Hex(JSON.stringify([x.fingerprint, choice?.fingerprint, line.id,
      revision, line.qty, line.deliveredQty, budget]));
    return [{...x, fingerprint}];
  });
}
