import {and,eq,inArray,sql} from 'drizzle-orm';
import {products} from '../modules/catalog/schema.ts';
import type {AnyDb} from '../core/db/client.ts';
import {inventoryAdjustments as docs,stockMoves} from '../modules/inventory/schema.ts';
import {stocktakeStates} from '../modules/inventory/stocktake-schema.ts';
import {stocktakeTotals} from '../modules/inventory/domain/stocktake-workspace.ts';
import {monthRange} from '../modules/hr/domain/payroll.ts';
import {sha256Hex} from '../modules/staff/domain/session.ts';
/** Không bắt kiểm: bao bì, túi giấy, phí in (dịch vụ/vật tư đóng gói, không phải hàng bán). */
export function isStocktakeExempt(p:{name:string;brand?:string|null}){
 const fold=(v:string)=>v.normalize('NFC').toLocaleLowerCase('vi').trim();
 return fold(p.brand??'')==='bao bì'||/(túi giấy|phí in|bao bì|^in (túi|thiệp|logo))/.test(fold(p.name));
}
/** Điểm tối đa của mục "Kiểm kê hàng hóa" trong H_QL. */
export const STOCKTAKE_SCORE=0.25;
/** Tháng đầu tiên áp dụng điểm kiểm kê tự tính; các tháng trước Manager vẫn chấm tay (số tự tính chỉ để tham khảo). */
export const STOCKTAKE_AUTO_FROM='2026-12';
export interface StoreManagerStocktake{
 passed:boolean;score:number;required:number;counted:number;missingCount:number;missing:string[];
 openingCount:number;receivedCount:number;exemptCount:number;docs:{id:string;refNo:string;balancedAt:string}[];
 /** Tham khảo: giá trị thiếu / chênh lệch ròng theo giá vốn lúc cân bằng phiếu (chưa loại nguyên nhân hợp lệ). */
 shortageValue:number;netDeltaValue:number;missingCost:number;version:string;
}
type CountLine={sku:string;expectedQty?:number;countedQty?:number|null;source?:string};
/**
 * Mục "Kiểm kê hàng hóa" chỉ đạt khi các phiếu kiểm kho ĐÃ CÂN BẰNG trong tháng (giờ VN) của kho cửa hàng đã kiểm đủ:
 *  - mọi mã còn tồn dương trong sổ kho cuối tháng (tháng đang chạy: tồn hiện tại), và
 *  - mọi mã được nhập về kho trong tháng (nhận NCC, nhận điều chuyển; trừ phiếu nhận đã huỷ).
 * Đạt → 0,25; thiếu bất kỳ mã nào → 0. Không có ngoại lệ thủ công: muốn đạt thì kiểm bổ sung trong tháng.
 */
export async function storeManagerStocktake(db:AnyDb,month:string,warehouseId:string):Promise<StoreManagerStocktake>{
 const range=monthRange(month),start=new Date(range.from+'T00:00:00+07:00').toISOString(),end=new Date(Date.parse(range.to+'T00:00:00+07:00')+864e5).toISOString();
 const at=sql`${stockMoves.createdAt}::timestamptz`;
 const [onHand,received,balanced]=await Promise.all([
  db.select({sku:stockMoves.sku}).from(stockMoves).where(and(eq(stockMoves.warehouseId,warehouseId),sql`${at}<${end}::timestamptz`)).groupBy(stockMoves.sku).having(sql`sum(${stockMoves.qty})>0.0001`),
  db.select({sku:stockMoves.sku}).from(stockMoves).where(and(eq(stockMoves.warehouseId,warehouseId),sql`${at}>=${start}::timestamptz and ${at}<${end}::timestamptz`,
   sql`(${stockMoves.kind} in ('receipt','transfer_in') or (${stockMoves.kind}='reverse' and ${stockMoves.refType}='supplier_receipt'))`)).groupBy(stockMoves.sku).having(sql`sum(${stockMoves.qty})>0.0001`),
  db.select({id:docs.id,refNo:docs.refNo,lines:docs.lines,reviewedAt:docs.reviewedAt,costs:stocktakeStates.costs}).from(docs).leftJoin(stocktakeStates,eq(stocktakeStates.adjustmentId,docs.id))
   .where(and(eq(docs.warehouseId,warehouseId),eq(docs.status,'approved'),sql`(${docs.lines}::jsonb @> '[{"source":"stocktake"}]'::jsonb or ${stocktakeStates.adjustmentId} is not null)`,
    sql`${docs.reviewedAt}::timestamptz>=${start}::timestamptz and ${docs.reviewedAt}::timestamptz<${end}::timestamptz`)).orderBy(docs.reviewedAt),
 ]);
 const candidates=[...new Set([...onHand.map(r=>r.sku),...received.map(r=>r.sku)])];
 const info=candidates.length?await db.select({sku:products.sku,name:products.name,brand:products.brand}).from(products).where(inArray(products.sku,candidates)):[];
 const exempt=new Set(info.filter(isStocktakeExempt).map(p=>p.sku));
 const required=new Set(candidates.filter(s=>!exempt.has(s))),counted=new Set<string>();
 let shortageValue=0,netDeltaValue=0,missingCost=0;
 for(const d of balanced){
  const lines=(JSON.parse(d.lines) as CountLine[]).filter(l=>typeof l.countedQty==='number'||(l.countedQty===undefined&&l.source==='stocktake'));
  for(const l of lines)counted.add(l.sku);
  const costs=d.costs&&d.costs!=='{}'?JSON.parse(d.costs) as Record<string,number>:{};
  const t=stocktakeTotals(lines.filter(l=>typeof l.countedQty==='number'&&typeof l.expectedQty==='number').map(l=>({sku:l.sku,expectedQty:l.expectedQty!,countedQty:l.countedQty!})),costs);
  shortageValue+=t.valueDecrease??0;netDeltaValue+=t.valueDelta??0;missingCost+=t.missingCost??0;
 }
 const missingAll=[...required].filter(s=>!counted.has(s)).sort(),passed=missingAll.length===0;
 const result={passed,score:passed?STOCKTAKE_SCORE:0,required:required.size,counted:[...required].filter(s=>counted.has(s)).length,missingCount:missingAll.length,missing:missingAll.slice(0,30),
  openingCount:onHand.filter(r=>!exempt.has(r.sku)).length,receivedCount:received.filter(r=>!exempt.has(r.sku)).length,exemptCount:exempt.size,docs:balanced.map(d=>({id:d.id,refNo:d.refNo,balancedAt:d.reviewedAt??''})),shortageValue:Math.round(shortageValue),netDeltaValue:Math.round(netDeltaValue),missingCost};
 return {...result,version:sha256Hex(JSON.stringify({warehouseId,month,missingAll,docs:result.docs,required:[...required].sort()}))};
}
/** Nhiều kho (vd. quầy dùng chung kho) – mỗi kho tính một lần. */
export async function stocktakeByWarehouse(db:AnyDb,month:string,warehouseIds:readonly string[]){
 const ids=[...new Set(warehouseIds)];return new Map(await Promise.all(ids.map(async id=>[id,await storeManagerStocktake(db,month,id)] as const)));
}
