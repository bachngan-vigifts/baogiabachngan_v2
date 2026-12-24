import { stepDue } from './production-schedule.ts';
import type { Receivable } from './sales.ts';
import type { OrderProgress } from './progress.ts';
import type { salesOrders, salesContracts, deliveries, packingSlips } from '../schema.ts';

type Context = {
  status: typeof salesOrders.$inferSelect.status;
  submittedAt: string | null;
  contractStatus: typeof salesContracts.$inferSelect.status | null;
  invoiceStatus: typeof salesOrders.$inferSelect.invoiceStatus;
  liquidation: string | null;
  held: boolean;
  openReturn: boolean;
  invalidDelivery: boolean;
  invalidReturn: boolean;
  invalidInvoice: boolean;
  progress?: Pick<OrderProgress,'current'|'reconciliationRequired'|'done'> & {untracked?:boolean;sampleReminder?:OrderProgress['sampleReminder']};
  debt?: Receivable;
  credited?: boolean;
  trips: (typeof deliveries.$inferSelect.status)[];
  slips: (Pick<typeof packingSlips.$inferSelect,'status'|'source'|'planSource'> & {id?:string})[];
  /** Giai đoạn 3 (tuỳ chọn): người phụ trách / hạn / liên kết phiếu. */
  orderId?: string;
  expectedDeliveryDate?: string | null;
  /** Hạn thanh toán sớm nhất còn phải thu (YYYY-MM-DD). */
  nextDueDate?: string | null;
  tripDetails?: {id:string; status:string; plannedDate:string|null}[];
};
export type NextOwner = 'Sale Admin' | 'NV bán hàng' | 'Manager' | 'Kế toán' | 'Kho' | 'Mua hàng' | 'Điều phối';
export interface NextStep { sampleReminder?:OrderProgress['sampleReminder']; stage:string; action:string; detail:string; owner:NextOwner; due:string|null; href:string|null }

type Terms = {total:number; contractStatus:Context['contractStatus']; value:number|null;
  rate:number|null; amount:number|null; signedDate:string|null};
export function validSchedule(o:Terms, gross:Receivable, net:Receivable, balance:number,
  {credit,settled}={credit:0,settled:0}) {
  // netReturnInputs floors a reduced schedule/payment at zero. Validate both
  // sides before classifying a zero due or a surplus as a legitimate return.
  if (!(credit>=0 && credit<=o.total && settled>=0 && settled<=credit && settled<=gross.paid
      && gross.paid<=o.total && Math.abs(net.due-(o.total-credit))<0.5
      && Math.abs(net.paid-(gross.paid-settled))<0.5)) return false;
  if (!(o.total>0 && Math.abs(gross.due-o.total)<0.5 && Math.abs(net.balance-balance)<0.5
      && net.due>=0 && net.paid>=0 && (net.due>0 || credit===o.total) && (net.balance>=0 || credit>settled))) return false;
  if (!o.contractStatus || o.contractStatus==='draft') return true;
  return !!o.signedDate?.trim() && o.value!==null && Math.abs(o.value-o.total)<0.5 &&
    o.rate!==null && o.rate>=0 && o.rate<=100 && o.amount!==null &&
    o.amount===Math.round(o.value*o.rate/100) && Math.abs(o.amount-gross.deposit)<0.5;
}

// Delivery lines are unique by (deliveryId, orderLineId). Do not group by SKU or
// distinct quantity: two equal shipments can both be valid. Credit-only returns
// leave delivery history intact, while acknowledged redeliveries reset deliveredQty.
export function verifiedDelivery(
  lines: readonly {id:string;qty:number;deliveredQty:number}[],
  proof: readonly {lineId:string|null;qty:number|null}[],
  redeliveries: ReadonlyMap<string,{qty:number}>,
) {
  if (!lines.length || !proof.length) return false;
  const totals=new Map(lines.map(l=>[l.id,0]));
  for (const p of proof) {
    if (!p.lineId || !totals.has(p.lineId) || p.qty===null || !Number.isFinite(p.qty) || p.qty<=0) return false;
    totals.set(p.lineId,totals.get(p.lineId)!+p.qty);
  }
  return lines.every(l=>{
    const net=totals.get(l.id)!-(redeliveries.get(l.id)?.qty??0);
    return net>0 && l.qty>0 && Math.abs(l.qty-l.deliveredQty)<=0.0005 && Math.abs(net-l.deliveredQty)<=0.0005;
  });
}

// Guidance only. Approval, stock, collection and liquidation checks stay in the detail screens.
export function assignedNext(c: Context): NextStep {
  const id = c.orderId ? encodeURIComponent(c.orderId) : '';
  const trip = (status:string) => (c.tripDetails??[]).filter(t=>t.status===status).sort((a,b)=>(a.plannedDate??'9').localeCompare(b.plannedDate??'9'))[0];
  const tripHref = (t?:{id:string}) => t ? '#/deliveries?deliveryId='+encodeURIComponent(t.id) : null;
  const firstPlanned = trip('planned')?.plannedDate ?? null;
  const sourceDue = stepDue('source', c.expectedDeliveryDate);
  /** Người phụ trách mặc định Sale Admin; hạn / liên kết chỉ khi có dữ liệu thật (không đoán). */
  const hint = (stage:string, action:string, detail:string, extra:{owner?:NextOwner;due?:string|null;href?:string|null}={}):NextStep =>
    ({stage,action,detail,...(c.progress?.sampleReminder && c.contractStatus!=='cancelled' && c.status!=='cancelled' ? {sampleReminder:c.progress.sampleReminder} : {}),owner:extra.owner??'Sale Admin',due:extra.due??null,href:extra.href??null});
  const returnsHref = id ? `#/orders/${id}?returns=1` : null;
  const slipHref = (status:string) => { const s=c.slips.find(x=>x.status===status&&x.id); return s ? '#/packing/'+encodeURIComponent(s.id!) : null; };
  const check = (detail:string) => hint('Đối chiếu','Cần kiểm tra dữ liệu',detail);
  const doc = c.contractStatus ? 'HĐKT' : 'đơn hàng';
  if (c.status==='cancelled' || c.contractStatus==='cancelled') return hint('Đã huỷ','Không cần xử lý','');
  if (c.status==='draft') return c.submittedAt
    ? hint('Phê duyệt','Theo dõi duyệt '+doc,'Kiểm tra yêu cầu bổ sung',{owner:'Manager'})
    : hint('Hồ sơ','Kiểm tra và trình duyệt','Rà soát bản in '+doc);
  if (c.invalidDelivery) return check('Đối chiếu từng dòng với chứng từ giao thành công');
  if (c.invalidReturn) return check('Đối chiếu tiền hoàn và tiền đổi hàng theo từng phiếu trả');
  if (c.held) return hint('Thanh toán','Đối chiếu tiền đang giữ','Xác nhận với kế toán trước khi thu thêm',{owner:'Kế toán'});
  if (c.contractStatus==='draft') return hint('Hồ sơ','In HĐKT nếu chưa có bản ký','Theo dõi xác nhận ký');
  const {debt,progress}=c;
  if (!debt || (!c.credited && (debt.due<=0 || debt.balance<0))) return check('Đối chiếu tổng đơn, điều khoản cọc và công nợ');
  if (!progress || progress.reconciliationRequired || progress.current==='approve' ||
      progress.done!==(c.status==='delivered')) return check('Đối chiếu xuất kho và tiến độ giao hàng');
  if (c.status==='delivered' && c.trips.some(t=>t!=='delivered' && t!=='cancelled'))
    return check('Đơn đã giao xong nhưng còn chuyến chưa hoàn tất');
  if (debt.balance<0) {
    if (c.liquidation) return check('Đối chiếu hồ sơ thanh lý và khoản dư sau trả hàng');
    return hint('Đổi trả','Đối chiếu tiền cần hoàn','Kiểm tra với kế toán trước khi hoàn hoặc bù trừ',{owner:'Kế toán',href:returnsHref});
  }
  if (c.openReturn) return hint('Đổi trả','Đối chiếu hồ sơ đổi trả','Kiểm tra hàng và công nợ sau điều chỉnh',{href:returnsHref});
  if (debt.due===0 && c.status!=='delivered') return check('Đối chiếu tiến độ giao và hàng đã trả');
  if (c.trips.includes('failed')) return hint('Giao hàng','Kiểm tra chuyến giao thất bại','Đối chiếu kết quả các đợt giao',{owner:'Điều phối',href:tripHref(trip('failed'))});
  if (c.trips.includes('in_transit')) return hint('Giao hàng','Theo dõi chuyến đang giao','Đối chiếu kết quả từng chuyến',{owner:'Điều phối',href:tripHref(trip('in_transit'))});
  if (c.status!=='delivered' && debt.deposit>debt.depositPaid && debt.balance>0)
    return hint('Đặt cọc','Kiểm tra khoản cọc','Đối chiếu phần còn thiếu với kế toán',{owner:'Kế toán',due:c.nextDueDate??null});
  if (progress.current==='sample') return hint('In mẫu','Theo dõi in mẫu','Kiểm tra kết quả duyệt mẫu',{due:stepDue('sample',c.expectedDeliveryDate),href:id?`#/orders/${id}`:null});
  if (progress.current==='production') return hint('Sản xuất','Theo dõi sản xuất','Kiểm tra thời điểm hoàn thành',{due:stepDue('production',c.expectedDeliveryDate),href:id?`#/orders/${id}`:null});
  const slips = c.slips.filter(s=>s.status!=='cancelled');
  if (progress.current==='export') {
    if (slips.some(s=>s.status==='draft' && (s.planSource==='purchase'||s.source==='supplier')))
      return hint('Nguồn hàng','Kiểm tra đơn mua NCC','Đối chiếu lượng đã đặt và đã nhận trước khi đặt thêm',{owner:'Mua hàng',due:sourceDue,href:id?`#/orders/${id}`:null});
    if (slips.some(s=>s.status==='draft' && s.planSource==='incoming'))
      return hint('Nguồn hàng','Theo dõi hàng đang về','Đối chiếu số lượng còn thiếu',{owner:'Mua hàng',due:sourceDue,href:id?`#/orders/${id}`:null});
    if (slips.some(s=>s.status==='sent')) return hint('Đóng gói','Theo dõi kho soạn hàng','Kiểm tra số lượng thực lấy',{owner:'Kho',due:firstPlanned,href:slipHref('sent')});
    if (slips.some(s=>s.status==='draft')) return hint('Đóng gói','Kiểm tra phiếu soạn hàng','Đối chiếu nguồn hàng trước khi gửi kho',{due:firstPlanned,href:slipHref('draft')});
    if (slips.length || c.trips.includes('delivered')) return check('Chưa xác minh xuất đủ hàng cho các đợt giao');
    return hint('Nguồn hàng','Kiểm tra tồn và đơn mua NCC',c.contractStatus?'Đối chiếu lượng cần mua với hàng đang về':'Kiểm tra bản in đơn hàng và lượng còn thiếu',{due:sourceDue,href:id?`#/orders/${id}`:null});
  }
  if (slips.some(s=>s.status!=='packed')) return check('Đối chiếu phiếu đóng gói chưa hoàn tất');
  if (c.status!=='delivered') {
    if (progress.current!=='delivered') return check('Đối chiếu tiến trình sản phẩm');
    if (c.trips.includes('planned')) return hint('Giao hàng','Chuẩn bị giao theo lịch','Kiểm tra hàng và điểm giao của từng chuyến',{owner:'Điều phối',due:firstPlanned,href:tripHref(trip('planned'))});
    if (c.trips.includes('delivered')) return hint('Giao hàng','Đối chiếu số lượng đã giao','Lên lịch đợt tiếp nếu còn hàng');
    if (c.status==='delivering') return check('Đối chiếu các chuyến của đơn đang giao');
    return hint('Lịch giao','Lên lịch giao hàng','Xác nhận ngày và điểm giao',{due:c.expectedDeliveryDate??null});
  }
  if (c.liquidation && (debt.balance>0 || c.invalidInvoice || c.invoiceStatus==='requested'))
    return check('Đối chiếu hồ sơ thanh lý với công nợ và hoá đơn');
  if (debt.balance>0) return hint('Thanh toán',debt.paid>0?'Theo dõi thu phần còn lại':'Theo dõi thu tiền',
    debt.overdue>0?'Có khoản quá hạn':'Đối chiếu theo lịch thanh toán',{owner:'NV bán hàng',due:c.nextDueDate??null});
  if (c.invalidInvoice) return check('Xác minh số và trạng thái hoá đơn chính thức');
  const settledReturn=debt.due===0?'Không còn phải thu sau trả hàng':'';
  if (c.invoiceStatus==='requested') return hint('Hoá đơn',settledReturn?'Đối chiếu hoá đơn với kế toán':'Theo dõi xuất hoá đơn',settledReturn||'Kiểm tra với kế toán',{owner:'Kế toán'});
  if (c.liquidation==='approved') return hint('Thanh lý','Đã duyệt thanh lý',settledReturn);
  if (c.liquidation==='pending') return hint('Thanh lý','Theo dõi duyệt thanh lý',settledReturn,{owner:'Manager'});
  return hint('Thanh lý','Kiểm tra điều kiện thanh lý',settledReturn||(progress.untracked?'Đối chiếu chứng từ giao nhận':'Đối chiếu chứng từ giao nhận và xuất kho'));
}
