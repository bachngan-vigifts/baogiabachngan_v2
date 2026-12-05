import {and,eq,gte,inArray,isNotNull,isNull,lte,sql} from 'drizzle-orm';
import type {AnyDb} from '../core/db/client.ts';
import {posShifts} from '../modules/sales/pos-schema.ts';
import {cashReconciliations} from '../modules/sales/cash-schema.ts';
import {stockMoves,stockTransfers} from '../modules/inventory/schema.ts';
import {supplierReceipts} from '../modules/suppliers/schema.ts';
import {hrAttendance} from '../modules/hr/schema.ts';
import {employees} from '../modules/staff/schema.ts';
import {monthRange} from '../modules/hr/domain/payroll.ts';
import {sha256Hex} from '../modules/staff/domain/session.ts';
/**
 * Ba mục H_QL còn lại của CHT, tự chấm từ tháng 12/2026 (cùng mốc với Kiểm kê hàng hóa).
 * Thứ tự điểm trong assessment.scores: 0 Tồn kho & đặt hàng · 1 Sổ quỹ & tiền mặt · 2 Quản lý nhân sự · 3 Kiểm kê hàng hóa.
 */
export const AUTO_SCORES_FROM='2026-12';
const MAX=0.25,HALF=0.125,LIST=30,TWO_DAYS=2*864e5;
const vnDay=(iso:string)=>new Date(Date.parse(iso)+7*36e5).toISOString().slice(0,10);
const dayDiff=(a:string,b:string)=>Math.round((Date.parse(a+'T00:00:00Z')-Date.parse(b+'T00:00:00Z'))/864e5);
export interface AutoScore{score:number;passed:boolean;summary:string;issues:{ref:string;date:string;detail:string}[];issueCount:number}
const finish=(score:number,summary:string,issues:AutoScore['issues']):AutoScore=>({score,passed:score===MAX,summary,issues:issues.slice(0,LIST),issueCount:issues.length});
/**
 * Sổ quỹ & tiền mặt: ca của quầy có ngày bán trong tháng. Ca lỗi = lệch tiền mà phiếu đối soát chưa được giải trình / xử lý,
 * hoặc kết ca trễ sang ngày sau (ca chưa kết của ngày đã qua cũng tính). 0 ca lỗi → 0,25; 1–2 → 0,125; từ 3 → 0.
 */
export async function cashScore(db:AnyDb,month:string,registerId:string,now=new Date()):Promise<AutoScore>{
 const r=monthRange(month),today=vnDay(now.toISOString());
 const shifts=await db.select({id:posShifts.id,date:posShifts.businessDate,closedAt:posShifts.closedAt,diff:posShifts.cashDifference,member:employees.name}).from(posShifts).leftJoin(employees,eq(employees.id,posShifts.memberId))
  .where(and(eq(posShifts.registerId,registerId),gte(posShifts.businessDate,r.from),lte(posShifts.businessDate,r.to))).orderBy(posShifts.businessDate,posShifts.openedAt);
 const recs=shifts.length?await db.select({shiftId:cashReconciliations.shiftId,status:cashReconciliations.status,no:cashReconciliations.reconciliationNo}).from(cashReconciliations).where(inArray(cashReconciliations.shiftId,shifts.map(s=>s.id))):[];
 const issues:AutoScore['issues']=[];
 for(const s of shifts){const why:string[]=[];
  if(!s.closedAt){if(s.date<today)why.push('chưa kết ca');}else if(vnDay(s.closedAt)>s.date)why.push('kết ca trễ ngày '+vnDay(s.closedAt));
  if(s.diff){const rec=recs.find(x=>x.shiftId===s.id);if(!rec||rec.status==='pending')why.push(`lệch ${s.diff.toLocaleString('vi-VN')}đ chưa giải trình${rec?' ('+rec.no+')':''}`);}
  if(why.length)issues.push({ref:s.id,date:s.date,detail:(s.member??'')+': '+why.join('; ')});}
 const score=issues.length===0?MAX:issues.length<=2?HALF:0;
 return finish(score,`${shifts.length} ca trong tháng, ${issues.length} ca lỗi (lệch tiền chưa giải trình hoặc kết ca trễ).`,issues);
}
/**
 * Tồn kho & đặt hàng của kho quầy: (1) cuối tháng không còn mã tồn âm trong sổ kho; (2) hàng về kho được xác nhận nhận trong 2 ngày:
 * điều chuyển đến (từ lúc kho đi bấm "Đã chuyển") và phiếu nhận NCC (ngày ghi phiếu so với ngày nhận thực tế).
 * Đủ cả hai → 0,25; thiếu một → 0,125; thiếu cả hai → 0.
 */
export async function stockScore(db:AnyDb,month:string,warehouseId:string,now=new Date()):Promise<AutoScore>{
 const r=monthRange(month),start=new Date(r.from+'T00:00:00+07:00').toISOString(),end=new Date(Date.parse(r.from+'T00:00:00+07:00')+r.days*864e5).toISOString();
 const at=sql`${stockMoves.createdAt}::timestamptz`,cutoff=now.getTime();
 const [negative,transfers,receipts]=await Promise.all([
  db.select({sku:stockMoves.sku,qty:sql<number>`sum(${stockMoves.qty})`.mapWith(Number)}).from(stockMoves).where(and(eq(stockMoves.warehouseId,warehouseId),sql`${at}<${end}::timestamptz`)).groupBy(stockMoves.sku).having(sql`sum(${stockMoves.qty})<-0.0001`).orderBy(stockMoves.sku),
  db.select({no:stockTransfers.transferNo,shippedAt:stockTransfers.shippedAt,doneAt:stockTransfers.doneAt}).from(stockTransfers).where(and(eq(stockTransfers.toWarehouseId,warehouseId),isNull(stockTransfers.cancelledAt),isNotNull(stockTransfers.shippedAt),
   sql`${stockTransfers.shippedAt}::timestamptz>=${start}::timestamptz and ${stockTransfers.shippedAt}::timestamptz<${end}::timestamptz`)).orderBy(stockTransfers.shippedAt),
  db.selectDistinct({no:supplierReceipts.receiptNo,date:supplierReceipts.receivedDate,createdAt:supplierReceipts.createdAt}).from(supplierReceipts).innerJoin(stockMoves,and(eq(stockMoves.refType,'supplier_receipt'),eq(stockMoves.refId,supplierReceipts.id),eq(stockMoves.kind,'receipt'),eq(stockMoves.warehouseId,warehouseId)))
   .where(and(isNull(supplierReceipts.cancelledAt),gte(supplierReceipts.receivedDate,r.from),lte(supplierReceipts.receivedDate,r.to))).orderBy(supplierReceipts.receivedDate),
 ]);
 const issues:AutoScore['issues']=negative.map(n=>({ref:n.sku,date:r.to,detail:`${n.sku}: tồn âm ${Math.round(n.qty*1000)/1000} cuối tháng`}));
 const late:AutoScore['issues']=[];
 for(const t of transfers){const shipped=Date.parse(t.shippedAt!),done=t.doneAt?Date.parse(t.doneAt):null;
  if(done!==null?done-shipped>TWO_DAYS:cutoff-shipped>TWO_DAYS)late.push({ref:t.no,date:vnDay(t.shippedAt!),detail:`${t.no}: ${done!==null?'nhận sau '+Math.floor((done-shipped)/36e5)+' giờ':'chưa xác nhận nhận'} (quá 2 ngày từ lúc chuyển)`});}
 for(const x of receipts){const d=dayDiff(vnDay(x.createdAt),x.date);if(d>2)late.push({ref:x.no,date:x.date,detail:`${x.no}: nhận ngày ${x.date}, ghi phiếu sau ${d} ngày`});}
 const ok=[negative.length===0,late.length===0].filter(Boolean).length,score=ok===2?MAX:ok===1?HALF:0;
 return finish(score,`${negative.length} mã tồn âm cuối tháng · ${late.length}/${transfers.length+receipts.length} phiếu về kho xác nhận trễ quá 2 ngày.`,[...issues,...late]);
}
/**
 * Quản lý nhân sự: mỗi ngày nhân viên có mở ca tại quầy (trước hôm nay) phải có dòng chấm công HR của người đó ngày đó.
 * Đủ → 0,25; thiếu bất kỳ ngày nào → 0. Ngày nghỉ không có ca không bắt chấm.
 */
export async function attendanceScore(db:AnyDb,month:string,registerId:string,now=new Date()):Promise<AutoScore>{
 const r=monthRange(month),today=vnDay(now.toISOString());
 const worked=await db.selectDistinct({memberId:posShifts.memberId,date:posShifts.businessDate,name:employees.name}).from(posShifts).leftJoin(employees,eq(employees.id,posShifts.memberId))
  .where(and(eq(posShifts.registerId,registerId),gte(posShifts.businessDate,r.from),lte(posShifts.businessDate,r.to),sql`${posShifts.businessDate}<${today}`)).orderBy(posShifts.businessDate,posShifts.memberId);
 const ids=[...new Set(worked.map(w=>w.memberId))];
 const recorded=ids.length?await db.select({memberId:hrAttendance.memberId,date:hrAttendance.workDate}).from(hrAttendance).where(and(inArray(hrAttendance.memberId,ids),gte(hrAttendance.workDate,r.from),lte(hrAttendance.workDate,r.to))):[];
 const has=new Set(recorded.map(x=>x.memberId+'|'+x.date));
 const issues=worked.filter(w=>!has.has(w.memberId+'|'+w.date)).map(w=>({ref:w.memberId,date:w.date,detail:`${w.name??w.memberId}: có ca ngày ${w.date} nhưng chưa chấm công`}));
 return finish(issues.length?0:MAX,`${worked.length} ngày-người có ca, ${issues.length} ngày chưa chấm công.`,issues);
}
export async function storeManagerAutoScores(db:AnyDb,month:string,registerId:string,warehouseId:string,now=new Date()){
 const [stock,cash,attendance]=await Promise.all([warehouseId?stockScore(db,month,warehouseId,now):null,cashScore(db,month,registerId,now),attendanceScore(db,month,registerId,now)]);
 const applied=month>=AUTO_SCORES_FROM;
 return {applied,stock,cash,attendance,version:sha256Hex(JSON.stringify({month,registerId,warehouseId,stock,cash,attendance}))};
}
export type StoreManagerAutoScores=Awaited<ReturnType<typeof storeManagerAutoScores>>;
