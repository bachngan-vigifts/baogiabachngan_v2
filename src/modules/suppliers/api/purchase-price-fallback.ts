import {and,desc,eq,inArray,sql} from 'drizzle-orm';
import type {AnyDb} from '../../../core/db/client.ts';
import {productMovements} from '../../catalog/schema.ts';
import {incomingShipmentLines,supplierReceiptLines,supplierReceipts} from '../schema.ts';
import {purchaseUnitCost} from '../domain/order-totals.ts';

/** Latest purchase only, with an active CRM receipt proving unit and pure discounted goods cost. */
export async function purchasePriceFallbacks(db:AnyDb,lines:readonly {sku:string;unit:string}[]){
 if(!lines.length)return new Map<string,number>();
 const rows=await db.selectDistinctOn([productMovements.sku],{movement:productMovements,line:incomingShipmentLines,receipt:supplierReceipts,received:supplierReceiptLines})
 .from(productMovements)
 .leftJoin(supplierReceiptLines,eq(productMovements.refKey,sql`'receipt:' || ${supplierReceiptLines.receiptId} || ':' || ${supplierReceiptLines.lineId}`))
 .leftJoin(supplierReceipts,eq(supplierReceipts.id,supplierReceiptLines.receiptId))
 .leftJoin(incomingShipmentLines,eq(incomingShipmentLines.id,supplierReceiptLines.lineId))
 .where(and(inArray(productMovements.sku,[...new Set(lines.map(l=>l.sku))]),eq(productMovements.kind,'purchase')))
 .orderBy(productMovements.sku,desc(productMovements.occurredAt),desc(productMovements.recordedAt),desc(productMovements.id));
 const unit=(s:string)=>s.trim().normalize('NFC').toLowerCase();
 const costs=new Map<string,number>();
 for(const {movement:m,line:l,receipt:r,received:g} of rows){
  if(!l||!r||!g||r.cancelledAt||r.shipmentId!==l.shipmentId||m.sku!==l.sku||g.sku!==m.sku||g.goodQty<=g.returnedGoodQty)continue;
  if(!unit(m.unit)||unit(l.unit)!==unit(m.unit)||lines.some(x=>x.sku===m.sku&&unit(x.unit)!==unit(m.unit)))continue;
  if(l.printFee!==0||l.price===null||m.unitPrice===null||!Number.isFinite(m.unitPrice)||m.unitPrice<0)continue;
  // Receipt edits or mixed fees cannot silently turn a historical movement into a new cost.
  if(purchaseUnitCost(l)!==m.unitPrice)continue;
  costs.set(m.sku,m.unitPrice);
 }
 return costs;
}
