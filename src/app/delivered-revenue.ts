import {and,desc,eq,gte,inArray,lt,lte} from 'drizzle-orm';
import type {AnyDb} from '../core/db/client.ts';
import {salesOrders,salesOrderLines,deliveries,deliveryLines} from '../modules/sales/schema.ts';
import {posShifts} from '../modules/sales/pos-schema.ts';
import {posReturns} from '../modules/sales/return-schema.ts';
import {salesPayrollTeamSources} from '../modules/sales/team-payroll-schema.ts';
import {employees} from '../modules/staff/schema.ts';
import {hrSalaryProfiles} from '../modules/hr/schema.ts';
import {defaultProfileFor,monthRange} from '../modules/hr/domain/payroll.ts';
import {paramsFor} from '../modules/hr/api/payroll-data.ts';
import {kpiNetRevenue} from '../modules/sales/api/kpi-net-revenue.ts';
import {teamPayrollBreakdown} from './team-payroll-revenues.ts';

/**
 * Doanh số theo NGÀY GIAO THÀNH CÔNG (docs/policies/delivered-revenue.md) – bản chạy song song để đối chiếu, CHƯA dùng cho phiếu lương.
 * - Chỉ đơn có ngày đơn từ tháng `deliveredRevenueFrom` (Thiết lập lương). Đơn trước mốc giữ cách cũ, cách mới không tính lại.
 * - Mỗi chuyến giao "Đã giao" ghi nhận phần giá trị hàng của chuyến đó vào tháng giao (giờ Việt Nam).
 * - Đơn POS bán tại quầy (không có chuyến giao) ghi nhận ngày bán. Hàng trả sau giao trừ vào tháng duyệt phiếu trả.
 * - Sale: người phụ trách đơn CRM (không gồm Sale Admin – Sale Admin giữ cách cũ). NVBH: CRM của nhân viên thuộc bảng lương cửa hàng + POS của quầy.
 * Đơn web chưa có ngày giao thành công lưu trong CRM nên chưa tính ở bản này.
 */
export type DeliveredEventKind='delivery'|'counter'|'return';
export interface DeliveredEvent{orderId:string;orderNo:string;channel:'crm'|'pos';ownerId:string;kind:DeliveredEventKind;refId:string;date:string;amount:number|null;group:'bn'|'lock'|null}
export interface DeliveredRevenueReport{
 month:string;fromMonth:string|null;active:boolean;
 members:{id:string;name:string;old:number;oldIssues:number;delivered:number;pending:number;issues:number}[];
 stores:{bn:StoreCompare;lock:StoreCompare}|null;
 events:DeliveredEvent[];eventsTruncated:boolean;issues:{orderId:string;orderNo:string;reason:string}[];
}
interface StoreCompare{old:number;crm:number;pos:number;delivered:number;registerId:string}
const EVENT_LIMIT=1000;
const ACTIVE=['confirmed','delivering','delivered'] as const;
/** YYYYMM (tham số lương) → 'YYYY-MM'; 0/sai → null (tắt). */
export function deliveredFromMonth(value:number):string|null{
 if(!Number.isInteger(value)||value<200001||value>999912||value%100<1||value%100>12)return null;
 return `${Math.floor(value/100)}-${String(value%100).padStart(2,'0')}`;
}
/** Ngày theo giờ Việt Nam: chuỗi 'YYYY-MM-DD' giữ nguyên; thời điểm ISO đổi sang UTC+7. */
export function vietnamDay(value:string|null):string|null{
 if(!value)return null;
 if(/^\d{4}-\d{2}-\d{2}$/.test(value))return value;
 const ms=Date.parse(value);return Number.isFinite(ms)?new Date(ms+7*3600_000).toISOString().slice(0,10):null;
}
/** Phần giá trị của các dòng đã giao: theo thành tiền dòng (chưa VAT); dòng 0 đồng thì theo số lượng. */
export function deliveredShare(lines:readonly {id:string;qty:number;amount:number}[],shipped:readonly {orderLineId:string;qty:number}[]):number{
 const total=lines.reduce((s,l)=>s+Math.max(0,l.amount),0),byId=new Map(lines.map(l=>[l.id,l]));
 if(total>0)return shipped.reduce((s,d)=>{const l=byId.get(d.orderLineId);return l&&l.qty>0?s+Math.max(0,l.amount)*Math.min(1,d.qty/l.qty):s;},0)/total;
 const qty=lines.reduce((s,l)=>s+l.qty,0);return qty>0?shipped.reduce((s,d)=>s+(byId.has(d.orderLineId)?d.qty:0),0)/qty:0;
}

export async function deliveredRevenue(db:AnyDb,month:string):Promise<DeliveredRevenueReport>{
 const {params}=await paramsFor(db,month),fromMonth=deliveredFromMonth(params.deliveredRevenueFrom);
 const empty:DeliveredRevenueReport={month,fromMonth,active:false,members:[],stores:null,events:[],eventsTruncated:false,issues:[]};
 if(!fromMonth||month<fromMonth)return empty;
 const {from,next}=monthRange(month),cutFrom=monthRange(fromMonth).from;
 const [config]=await db.select().from(salesPayrollTeamSources).where(lte(salesPayrollTeamSources.effectiveMonth,month)).orderBy(desc(salesPayrollTeamSources.effectiveMonth)).limit(1);
 const [staff,profiles,orders]=await Promise.all([
  db.select({id:employees.id,name:employees.name,positionId:employees.positionId,deletedAt:employees.deletedAt}).from(employees),
  db.select({memberId:hrSalaryProfiles.memberId,payrollGroup:hrSalaryProfiles.payrollGroup}).from(hrSalaryProfiles).where(lte(hrSalaryProfiles.effectiveMonth,month)).orderBy(desc(hrSalaryProfiles.effectiveMonth)),
  // Đơn sau mốc, tạo trước hết tháng đang xem (đơn tạo sau tháng không thể giao trong tháng).
  db.select({id:salesOrders.id,orderNo:salesOrders.orderNo,channel:salesOrders.channel,ownerId:salesOrders.ownerId,status:salesOrders.status,orderDate:salesOrders.orderDate,subtotal:salesOrders.subtotal,shiftId:salesOrders.shiftId})
   .from(salesOrders).where(and(inArray(salesOrders.channel,['crm','pos']),gte(salesOrders.orderDate,cutFrom),lt(salesOrders.orderDate,next),inArray(salesOrders.status,[...ACTIVE,'cancelled']))),
 ]);
 const admins=new Set(staff.filter(s=>s.positionId==='sale-admin').map(s=>s.id));
 const groupOf=new Map<string,string>();for(const p of profiles)if(!groupOf.has(p.memberId))groupOf.set(p.memberId,p.payrollGroup);
 const memberGroup=(id:string)=>{const g=groupOf.get(id)??defaultProfileFor(staff.find(s=>s.id===id)?.positionId).payrollGroup;return g==='bn'||g==='lock'?g:null;};
 const ids=orders.map(o=>o.id),crmIds=orders.filter(o=>o.channel==='crm').map(o=>o.id),shiftIds=[...new Set(orders.map(o=>o.shiftId).filter((x):x is string=>!!x))];
 const netDetails:{id:string;ownerId:string;amount:number|null}[]=[];
 const [lines,shipments,returns,shifts]=await Promise.all([
  ids.length?db.select({id:salesOrderLines.id,orderId:salesOrderLines.orderId,qty:salesOrderLines.qty,amount:salesOrderLines.amount}).from(salesOrderLines).where(inArray(salesOrderLines.orderId,ids)):Promise.resolve([]),
  ids.length?db.select({id:deliveries.id,orderId:deliveries.orderId,status:deliveries.status,deliveredAt:deliveries.deliveredAt}).from(deliveries).where(inArray(deliveries.orderId,ids)):Promise.resolve([]),
  ids.length?db.select({id:posReturns.id,orderId:posReturns.orderId,status:posReturns.status,approvedAt:posReturns.approvedAt,subtotal:posReturns.subtotal,requestContext:posReturns.requestContext}).from(posReturns).where(inArray(posReturns.orderId,ids)):Promise.resolve([]),
  shiftIds.length?db.select({id:posShifts.id,registerId:posShifts.registerId}).from(posShifts).where(inArray(posShifts.id,shiftIds)):Promise.resolve([]),
  crmIds.length?kpiNetRevenue(db,cutFrom,next,true,['crm'],netDetails):Promise.resolve(null),
 ]);
 const shipIds=shipments.filter(s=>s.status==='delivered').map(s=>s.id);
 const shipped=shipIds.length?await db.select().from(deliveryLines).where(inArray(deliveryLines.deliveryId,shipIds)):[];
 // Giá trị ghi nhận của cả đơn: CRM = chưa VAT trừ hoa hồng (cùng cách KPI hiện hành); POS = chưa VAT.
 const crmNet=new Map<string,number|null>();for(const d of netDetails)if(!crmNet.has(d.id)||crmNet.get(d.id)===null)crmNet.set(d.id,d.amount);
 const registerOf=new Map(shifts.map(s=>[s.id,s.registerId]));
 const by=<T,K>(rows:readonly T[],key:(r:T)=>K)=>{const m=new Map<K,T[]>();for(const r of rows){const k=key(r),a=m.get(k);if(a)a.push(r);else m.set(k,[r]);}return m;};
 const linesOf=by(lines,l=>l.orderId),shipmentsOf=by(shipments,s=>s.orderId),returnsOf=by(returns,r=>r.orderId),shippedOf=by(shipped,x=>x.deliveryId);
 const events:DeliveredEvent[]=[],issues:DeliveredRevenueReport['issues']=[],pendingBy=new Map<string,number>();
 for(const o of orders){
  const channel=o.channel as 'crm'|'pos',net=channel==='crm'?(crmNet.has(o.id)?crmNet.get(o.id)!:null):o.subtotal;
  const own=linesOf.get(o.id)??[],trips=shipmentsOf.get(o.id)??[],done=trips.filter(s=>s.status==='delivered');
  const issue=(reason:string)=>issues.push({orderId:o.id,orderNo:o.orderNo,reason});
  // Đơn huỷ không ghi nhận; hàng đã giao trên đơn huỷ phải xử lý bằng phiếu trả hoặc mở lại đơn → báo để đối chiếu.
  if(o.status==='cancelled'){if(done.length)issue('Đơn đã huỷ nhưng có chuyến giao thành công: không ghi nhận, cần lập phiếu trả hoặc kiểm tra lại đơn.');continue;}
  const register=channel==='pos'?registerOf.get(o.shiftId??'')??'':'';
  const group:DeliveredEvent['group']=channel==='crm'?memberGroup(o.ownerId):config&&register===config.bnRegisterId?'bn':config&&register===config.lockRegisterId?'lock':null;
  const total=net===null?null:Math.round(net);
  // Chia theo lũy kế để tổng các đợt đúng bằng giá trị đơn (không lệch đồng do làm tròn) và không vượt 100%.
  let cum=0;
  const recognise=(kind:DeliveredEventKind,refId:string,date:string,share:number)=>{
   const take=Math.max(0,Math.min(share,1-cum)),amount=total===null?null:Math.round(total*Math.min(1,cum+take))-Math.round(total*cum);
   cum+=take;if(date>=from&&date<next)events.push({orderId:o.id,orderNo:o.orderNo,channel,ownerId:o.ownerId,kind,refId,date,amount,group});return take<share-1e-9;
  };
  const dated=done.flatMap(s=>{const day=vietnamDay(s.deliveredAt);if(!day){issue('Chuyến giao đã giao nhưng thiếu ngày giao.');return [];}
   // Ngày giao nhập trước ngày đơn: ghi nhận vào ngày đơn để không rơi vào tháng trước mốc hoặc tháng đã chốt.
   if(day<o.orderDate){issue(`Ngày giao ${day} trước ngày đơn ${o.orderDate}: ghi nhận vào ngày đơn.`);return [{s,day:o.orderDate}];}
   return [{s,day}];}).sort((a,b)=>a.day.localeCompare(b.day)||a.s.id.localeCompare(b.s.id));
  let over=false;for(const {s,day} of dated)over=recognise('delivery',s.id,day,deliveredShare(own,shippedOf.get(s.id)??[]))||over;
  if(over)issue('Số lượng đã giao vượt số lượng đơn: chỉ ghi nhận tối đa giá trị đơn.');
  // POS bán tại quầy: không có chuyến giao, khách nhận ngay → ngày bán.
  if(channel==='pos'&&o.status==='delivered'&&!trips.length)recognise('counter',o.id,o.orderDate,1);
  if(o.status==='delivered'&&trips.length&&!done.length)issue(`Đơn ${channel==='pos'?'POS':'CRM'} đã giao nhưng không có chuyến giao thành công: chưa ghi nhận.`);
  if(channel==='crm'&&o.status==='delivered'&&!trips.length)issue('Đơn CRM đã giao nhưng không có chuyến giao ghi ngày giao.');
  for(const r of (returnsOf.get(o.id)??[]).filter(r=>r.requestContext==='after_delivery'&&['approved','processing','completed'].includes(r.status))){
   const day=vietnamDay(r.approvedAt);if(!day||!(day>=from&&day<next))continue;
   const ratio=o.subtotal>0&&net!==null?net/o.subtotal:1;
   events.push({orderId:o.id,orderNo:o.orderNo,channel,ownerId:o.ownerId,kind:'return',refId:r.id,date:day,amount:net===null?null:-Math.round(r.subtotal*ratio),group});
  }
  if(channel==='crm'&&o.status!=='delivered'&&total!==null&&!admins.has(o.ownerId))pendingBy.set(o.ownerId,(pendingBy.get(o.ownerId)||0)+Math.max(0,total-Math.round(total*Math.min(1,cum))));
 }
 // Sale: chỉ người phụ trách đơn CRM, trừ Sale Admin (giữ cách cũ).
 const [oldNet,team]=await Promise.all([kpiNetRevenue(db,from,next,true),teamPayrollBreakdown(db,month)]);
 const memberIds=new Set<string>([...oldNet.keys(),...pendingBy.keys(),...events.filter(e=>e.channel==='crm').map(e=>e.ownerId)]);
 const members=[...memberIds].filter(id=>!admins.has(id)).map(id=>{
  const own=events.filter(e=>e.channel==='crm'&&e.ownerId===id),name=staff.find(s=>s.id===id)?.name??id;
  return {id,name,old:Math.round(oldNet.get(id)?.netRevenue||0),oldIssues:oldNet.get(id)?.netRevenueIssues||0,delivered:own.reduce((s,e)=>s+(e.amount??0),0),pending:pendingBy.get(id)||0,issues:own.filter(e=>e.amount===null).length};
 }).sort((a,b)=>b.delivered-a.delivered||a.name.localeCompare(b.name,'vi'));
 const store=(g:'bn'|'lock'):StoreCompare=>{
  const crm=events.filter(e=>e.channel==='crm'&&e.group===g).reduce((s,e)=>s+(e.amount??0),0),pos=events.filter(e=>e.channel==='pos'&&e.group===g).reduce((s,e)=>s+(e.amount??0),0);
  return {old:Math.round(team?.facts[g].revenue??0),crm,pos,delivered:Math.max(0,crm+pos),registerId:g==='bn'?config?.bnRegisterId??'':config?.lockRegisterId??''};
 };
 events.sort((a,b)=>a.date.localeCompare(b.date)||a.orderNo.localeCompare(b.orderNo));
 return {month,fromMonth,active:true,members,stores:config?{bn:store('bn'),lock:store('lock')}:null,events:events.slice(0,EVENT_LIMIT),eventsTruncated:events.length>EVENT_LIMIT,issues};
}
