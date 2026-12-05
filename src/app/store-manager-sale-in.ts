import {and,eq,gte,lte,lt,isNull,inArray,ne,sql,type SQL} from 'drizzle-orm';
import type {AnyDb} from '../core/db/client.ts';
import {posRegisters} from '../modules/sales/pos-schema.ts';
import {warehouses} from '../modules/catalog/schema.ts';
import {incomingShipmentLines as lines,incomingShipments as orders,supplierGoodsReturns as goodsReturns,supplierReceipts as receipts,supplierReceiptLines as received} from '../modules/suppliers/schema.ts';
import {stockMoves,stockTransfers,stockTransferLines} from '../modules/inventory/schema.ts';
import {purchaseOrderCost,lineCostFallbackOf} from './line-cost-fallback.ts';
import {monthRange} from '../modules/hr/domain/payroll.ts';
import {sha256Hex} from '../modules/staff/domain/session.ts';
import {storeManagers} from '../modules/store/schema.ts';
export type SaleInLine={source:'receipt'|'transfer'|'return';id:string;number:string;date:string;sku:string;quantity:number;unitCost:number|null;amount:number|null;basis:string;href:string};
/**
 * Read-only proposal, using warehouse identities and receipt dates; never ordered quantities.
 * Kho dùng chung cho nhiều quầy CÓ CHT: chứng từ tính cho CHT đã lập nó (đơn mua NCC: người lập đơn; điều chuyển:
 * người yêu cầu). Chứng từ do người khác lập không tự tính cho ai, được liệt kê để người duyệt đối chiếu. Quầy chưa có CHT
 * (vd. quầy thử) không làm kho thành "dùng chung".
 */
export async function storeManagerSaleIn(db:AnyDb,month:string,registerId:string){
 const range=monthRange(month),regs=await db.select().from(posRegisters),reg=regs.find(r=>r.id===registerId);
 const warnings:string[]=[],rows:SaleInLine[]=[];
 if(!reg)return{amount:0,rows,warnings:['Chưa xác định kho của quầy.'],complete:false,version:'missing'};
 const managed=await db.select({registerId:storeManagers.registerId,memberId:storeManagers.memberId}).from(storeManagers);
 const same=regs.filter(r=>r.warehouseId===reg.warehouseId&&(r.id===registerId||managed.some(m=>m.registerId===r.id)));
 const owner=same.length>1?managed.find(m=>m.registerId===registerId)?.memberId??'':null;
 if(owner==='')return{amount:0,rows,warnings:['Quầy chưa có CHT nhưng dùng chung kho với quầy khác: không tự tính Sale-in.'],complete:false,version:sha256Hex(JSON.stringify(same))};
 const others=new Map<string,string>();
 const mine=(creator:string,source:string,number:string)=>{if(owner===null||creator===owner)return true;others.set(source+':'+number,number);return false;};
 const [wh]=await db.select().from(warehouses).where(eq(warehouses.id,reg.warehouseId));
 // Posted receipt ledger is authoritative. Legacy name matching only when the warehouse name is unique.
 const names=wh?await db.select({id:warehouses.id}).from(warehouses).where(eq(warehouses.name,wh.name)):[];
 if(names.length>1)warnings.push('Có kho trùng tên: phiếu cũ chưa ghi sổ kho cần phân bổ thủ công.');
 const receiptLines=(when:SQL)=>db.select({id:receipts.id,number:receipts.receiptNo,date:receipts.receivedDate,lineId:received.lineId,sku:received.sku,good:received.goodQty,returned:received.returnedGoodQty,price:lines.price,discount:lines.purchaseDiscount,confirmed:lines.confirmedPurchaseDiscount,fee:lines.printFee,unit:lines.unit,orderId:orders.id,creator:orders.createdBy})
 .from(receipts).innerJoin(received,eq(received.receiptId,receipts.id)).innerJoin(lines,and(eq(lines.id,received.lineId),eq(lines.shipmentId,receipts.shipmentId))).innerJoin(orders,eq(orders.id,receipts.shipmentId))
 .where(and(isNull(receipts.cancelledAt),isNull(orders.cancelledAt),when,sql`(
 exists(select 1 from ${stockMoves} m where m.ref_type='supplier_receipt' and m.ref_id=${receipts.id} and m.kind='receipt' and m.warehouse_id=${reg.warehouseId})
 or (not exists(select 1 from ${stockMoves} m where m.ref_type='supplier_receipt' and m.ref_id=${receipts.id} and m.kind='receipt') and ${names.length===1} and ${receipts.warehouse}=${wh?.name??''}))`));
 const source=await receiptLines(and(gte(receipts.receivedDate,range.from),lte(receipts.receivedDate,range.to))!);
 // Trả NCC (trừ phiếu huỷ phần chưa nhận): trả trong tháng nhận → giảm ngay dòng nhận; trả sang tháng sau → trừ vào Sale-in của THÁNG TRẢ,
 // tháng nhận giữ nguyên (có thể đã chốt lương). Lượng trả cũ không có phiếu trả (dữ liệu trước đây) vẫn trừ ở tháng nhận như cũ.
 const returnRows=await db.select({receiptId:goodsReturns.receiptId,date:goodsReturns.returnedDate,items:goodsReturns.items}).from(goodsReturns).where(and(ne(goodsReturns.mode,'close'),sql`${goodsReturns.receiptId} is not null`,gte(goodsReturns.returnedDate,range.from)));
 const returnedQty=(receiptId:string,lineId:string,match:(date:string)=>boolean)=>returnRows.filter(r=>r.receiptId===receiptId&&match(r.date)).reduce((n,r)=>n+(JSON.parse(r.items) as {lineId:string;quantity:number}[]).filter(i=>i.lineId===lineId).reduce((m,i)=>m+Number(i.quantity||0),0),0);
 const inMonth=returnRows.filter(r=>r.date<=range.to),earlierIds=[...new Set(inMonth.map(r=>r.receiptId!))];
 const earlier=earlierIds.length?(await receiptLines(and(lt(receipts.receivedDate,range.from),inArray(receipts.id,earlierIds))!)).map(r=>({...r,returnedHere:returnedQty(r.id,r.lineId,d=>d<=range.to)})).filter(r=>r.returnedHere>0):[];
 const fallback=await lineCostFallbackOf(db,[...source,...earlier].map(r=>r.sku));
 // Đơn giá Sale-in = giá mua (giá trên đơn NCC trừ CK mua, chưa VAT, cộng phí in nếu có); thiếu thì giá bán lẻ trước VAT − CK mua mặc định của thương hiệu.
 const catalogCost=(sku:string,unit:string)=>{const c=fallback.get(sku)?.catalog;return c&&(!c.unit||!unit||c.unit===unit)?c:null;};
 for(const r of source){const quantity=Math.max(0,r.good-Math.max(0,r.returned-returnedQty(r.id,r.lineId,d=>d>range.to)));if(!quantity||!mine(r.creator,'receipt',r.number))continue;
  const own=purchaseOrderCost({price:r.price,discount:r.confirmed??r.discount,printFee:r.fee}),rule=own===null?catalogCost(r.sku,r.unit):null,unitCost=own??rule?.cost??null;
  rows.push({source:'receipt',id:r.id,number:r.number,date:r.date,sku:r.sku,quantity,unitCost,amount:unitCost===null?null:Math.round(unitCost*quantity),basis:own!==null?'Giá mua trên đơn NCC sau CK, chưa VAT; đã trừ lượng trả NCC':rule?'Đơn NCC thiếu giá: giá bán lẻ trước VAT − CK mua của thương hiệu':'Thiếu giá mua và giá bán lẻ/CK mua',href:'#/purchases/'+encodeURIComponent(r.orderId)});}
 for(const r of earlier){if(!mine(r.creator,'receipt',r.number))continue;
  const own=purchaseOrderCost({price:r.price,discount:r.confirmed??r.discount,printFee:r.fee}),rule=own===null?catalogCost(r.sku,r.unit):null,unitCost=own??rule?.cost??null,quantity=-r.returnedHere;
  const date=inMonth.filter(x=>x.receiptId===r.id).map(x=>x.date).sort()[0]!;
  rows.push({source:'return',id:r.id,number:r.number,date,sku:r.sku,quantity,unitCost,amount:unitCost===null?null:Math.round(unitCost*quantity),basis:`Trả NCC trong tháng, hàng nhận ngày ${r.date}: trừ vào Sale-in tháng trả`,href:'#/purchases/'+encodeURIComponent(r.orderId)});}
 const transfers=await db.select({id:stockTransfers.id,number:stockTransfers.transferNo,date:sql<string>`to_char(${stockMoves.createdAt}::timestamptz at time zone 'Asia/Ho_Chi_Minh','YYYY-MM-DD')`,at:stockMoves.createdAt,sku:stockMoves.sku,quantity:stockMoves.qty,unit:stockTransferLines.unit,creator:stockTransfers.requestedBy})
 .from(stockMoves).innerJoin(stockTransfers,eq(stockTransfers.id,stockMoves.refId)).innerJoin(stockTransferLines,and(eq(stockTransferLines.transferId,stockTransfers.id),eq(stockTransferLines.sku,stockMoves.sku)))
 .where(and(eq(stockMoves.refType,'stock_transfer'),eq(stockMoves.kind,'transfer_in'),eq(stockMoves.warehouseId,reg.warehouseId),isNull(stockTransfers.cancelledAt),sql`(${stockMoves.createdAt}::timestamptz at time zone 'Asia/Ho_Chi_Minh')::date between ${range.from}::date and ${range.to}::date`));
 for(const [sku,v] of await lineCostFallbackOf(db,transfers.map(r=>r.sku).filter(sku=>!fallback.has(sku))))fallback.set(sku,v);
 for(const r of transfers){if(!mine(r.creator,'transfer',r.number))continue;const points=(fallback.get(r.sku)?.orders||[]).filter(p=>p.at<=r.at&&p.unit===r.unit).sort((a,b)=>b.at.localeCompare(a.at)),cost=points[0],rule=cost?null:catalogCost(r.sku,r.unit),unitCost=cost?.cost??rule?.cost??null;
  rows.push({source:'transfer',id:r.id,number:r.number,date:r.date,sku:r.sku,quantity:r.quantity,unitCost,amount:unitCost===null?null:Math.round(unitCost*r.quantity),basis:cost?'Giá mua gần nhất trước lúc nhận: '+cost.ref:rule?'Chưa có đơn NCC: giá bán lẻ trước VAT − CK mua của thương hiệu':'Thiếu giá mua và giá bán lẻ/CK mua',href:'#/transfers'});}
 rows.sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id)||a.sku.localeCompare(b.sku));
 if(rows.some(r=>r.amount===null))warnings.push('Có dòng thiếu giá, chưa cộng vào số tự tính; cần đối chiếu bổ sung.');
 if(others.size)warnings.push(`Kho dùng chung: chỉ tính chứng từ do CHT này lập; ${others.size} chứng từ do người khác lập chưa tính cho CHT nào (${[...others.values()].slice(0,10).join(', ')}${others.size>10?'…':''}). Cần đối chiếu nếu thuộc cửa hàng này.`);
 // Hàng trả tháng này của tháng trước lớn hơn hàng nhận tháng này → Sale-in 0, không âm.
 const amount=Math.max(0,rows.reduce((n,r)=>n+(r.amount??0),0));
 return{amount,rows,warnings,complete:!warnings.length,warehouseId:reg.warehouseId,warehouseName:wh?.name??'',version:sha256Hex(JSON.stringify({registerId,warehouseId:reg.warehouseId,rows,warnings}))};
}
