import {and,eq,gte,lte,isNull,sql} from 'drizzle-orm';
import type {AnyDb} from '../core/db/client.ts';
import {posRegisters} from '../modules/sales/pos-schema.ts';
import {warehouses} from '../modules/catalog/schema.ts';
import {incomingShipmentLines as lines,incomingShipments as orders,supplierReceipts as receipts,supplierReceiptLines as received} from '../modules/suppliers/schema.ts';
import {stockMoves,stockTransfers,stockTransferLines} from '../modules/inventory/schema.ts';
import {purchaseOrderCost,lineCostFallbackOf} from './line-cost-fallback.ts';
import {monthRange} from '../modules/hr/domain/payroll.ts';
import {sha256Hex} from '../modules/staff/domain/session.ts';
export type SaleInLine={source:'receipt'|'transfer';id:string;number:string;date:string;sku:string;quantity:number;unitCost:number|null;amount:number|null;basis:string;href:string};
/** Read-only proposal, using warehouse identities and receipt dates; never ordered quantities. */
export async function storeManagerSaleIn(db:AnyDb,month:string,registerId:string){
 const range=monthRange(month),regs=await db.select().from(posRegisters),reg=regs.find(r=>r.id===registerId);
 const warnings:string[]=[],rows:SaleInLine[]=[];
 if(!reg)return{amount:0,rows,warnings:['Chưa xác định kho của quầy.'],complete:false,version:'missing'};
 const same=regs.filter(r=>r.warehouseId===reg.warehouseId);
 if(same.length>1)return{amount:0,rows,warnings:['Nhiều quầy dùng chung kho: chưa thể tự phân bổ Sale-in cho từng CHT. Cần đối chiếu và nhập số phân bổ.'],complete:false,version:sha256Hex(JSON.stringify(same))};
 const [wh]=await db.select().from(warehouses).where(eq(warehouses.id,reg.warehouseId));
 // Posted receipt ledger is authoritative. Legacy name matching only when the warehouse name is unique.
 const names=wh?await db.select({id:warehouses.id}).from(warehouses).where(eq(warehouses.name,wh.name)):[];
 if(names.length>1)warnings.push('Có kho trùng tên: phiếu cũ chưa ghi sổ kho cần phân bổ thủ công.');
 const source=await db.select({id:receipts.id,number:receipts.receiptNo,date:receipts.receivedDate,sku:received.sku,good:received.goodQty,returned:received.returnedGoodQty,price:lines.price,discount:lines.purchaseDiscount,confirmed:lines.confirmedPurchaseDiscount,fee:lines.printFee,orderId:orders.id})
 .from(receipts).innerJoin(received,eq(received.receiptId,receipts.id)).innerJoin(lines,and(eq(lines.id,received.lineId),eq(lines.shipmentId,receipts.shipmentId))).innerJoin(orders,eq(orders.id,receipts.shipmentId))
 .where(and(isNull(receipts.cancelledAt),isNull(orders.cancelledAt),gte(receipts.receivedDate,range.from),lte(receipts.receivedDate,range.to),sql`(
 exists(select 1 from ${stockMoves} m where m.ref_type='supplier_receipt' and m.ref_id=${receipts.id} and m.kind='receipt' and m.warehouse_id=${reg.warehouseId})
 or (not exists(select 1 from ${stockMoves} m where m.ref_type='supplier_receipt' and m.ref_id=${receipts.id} and m.kind='receipt') and ${names.length===1} and ${receipts.warehouse}=${wh?.name??''}))`));
 for(const r of source){const quantity=Math.max(0,r.good-r.returned);if(!quantity)continue;const unitCost=purchaseOrderCost({price:r.price,discount:r.confirmed??r.discount,printFee:r.fee});rows.push({source:'receipt',id:r.id,number:r.number,date:r.date,sku:r.sku,quantity,unitCost,amount:unitCost===null?null:Math.round(unitCost*quantity),basis:unitCost===null?'Thiếu giá mua hợp lệ':'Giá mua sau CK, chưa VAT; đã trừ lượng trả NCC',href:'#/purchases/'+encodeURIComponent(r.orderId)});}
 const transfers=await db.select({id:stockTransfers.id,number:stockTransfers.transferNo,date:sql<string>`to_char(${stockMoves.createdAt}::timestamptz at time zone 'Asia/Ho_Chi_Minh','YYYY-MM-DD')`,at:stockMoves.createdAt,sku:stockMoves.sku,quantity:stockMoves.qty,unit:stockTransferLines.unit})
 .from(stockMoves).innerJoin(stockTransfers,eq(stockTransfers.id,stockMoves.refId)).innerJoin(stockTransferLines,and(eq(stockTransferLines.transferId,stockTransfers.id),eq(stockTransferLines.sku,stockMoves.sku)))
 .where(and(eq(stockMoves.refType,'stock_transfer'),eq(stockMoves.kind,'transfer_in'),eq(stockMoves.warehouseId,reg.warehouseId),isNull(stockTransfers.cancelledAt),sql`(${stockMoves.createdAt}::timestamptz at time zone 'Asia/Ho_Chi_Minh')::date between ${range.from}::date and ${range.to}::date`));
 const fallback=await lineCostFallbackOf(db,transfers.map(r=>r.sku));
 for(const r of transfers){const points=(fallback.get(r.sku)?.orders||[]).filter(p=>p.at<=r.at&&p.unit===r.unit).sort((a,b)=>b.at.localeCompare(a.at)),cost=points[0];rows.push({source:'transfer',id:r.id,number:r.number,date:r.date,sku:r.sku,quantity:r.quantity,unitCost:cost?.cost??null,amount:cost?Math.round(cost.cost*r.quantity):null,basis:cost?'Giá mua tham chiếu trước lúc nhận: '+cost.ref:'Chưa có giá mua cùng đơn vị trước lúc nhận',href:'#/transfers'});}
 rows.sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id)||a.sku.localeCompare(b.sku));
 if(rows.some(r=>r.amount===null))warnings.push('Có dòng thiếu giá, chưa cộng vào số tự tính; cần đối chiếu bổ sung.');
 if(transfers.length)warnings.push('Hàng điều chuyển dùng giá mua tham chiếu gần nhất trước lúc nhận; cần kiểm tra căn cứ giá.');
 const amount=rows.reduce((n,r)=>n+(r.amount??0),0);
 return{amount,rows,warnings,complete:!warnings.length,warehouseId:reg.warehouseId,warehouseName:wh?.name??'',version:sha256Hex(JSON.stringify({registerId,warehouseId:reg.warehouseId,rows,warnings}))};
}
