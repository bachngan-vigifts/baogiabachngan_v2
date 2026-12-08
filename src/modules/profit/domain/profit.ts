/**
 * PHÂN TÍCH LỢI NHUẬN (giai đoạn 1: lợi nhuận gộp) – hàm thuần, không DB.
 *  Lợi nhuận gộp = Doanh thu thuần (chưa VAT, trừ hàng trả) − Giá vốn − Chi phí trực tiếp (in gia công, hoa hồng / CK khách, ship mình trả).
 *  Ghi nhận theo NGÀY ĐƠN. Đơn CRM: LẤY BÁO GIÁ LÀM CHUẨN (giá nhập, phí in, hoa hồng, ship trên báo giá); Manager điều chỉnh tay thắng báo giá.
 *  Đơn POS / web: giá bán − giá nhập gần nhất (cùng đơn vị) − phí GHN + phí dịch vụ − giá vốn phí dịch vụ (Manager duyệt).
 *  Dòng thiếu giá vốn KHÔNG coi là 0: loại khỏi lợi nhuận, báo "thiếu giá vốn"; biên LN tính trên doanh thu đã đủ giá vốn.
 */
export type Grain = 'day' | 'week' | 'month' | 'year';
export const GRAINS: readonly Grain[] = ['day', 'week', 'month', 'year'];
import { LINE_COST_SOURCE_LABEL, purchaseCostAt as linePurchaseCostAt, type LineCostConfidence, type LineCostSource } from '../../sales/domain/line-cost.ts';
export type CostSource = LineCostSource | 'missing';
export type CostConfidence = LineCostConfidence;
export const COST_SOURCE_LABEL: Record<CostSource, string> = LINE_COST_SOURCE_LABEL;
const pad = (n: number) => String(n).padStart(2, '0');
const DAY = 86400_000;
const isoDay = (t: number) => { const d = new Date(t); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
export const mondayOf = (day: string) => { const t = Date.parse(day + 'T00:00:00Z'), w = new Date(t).getUTCDay(); return isoDay(t - ((w + 6) % 7) * DAY); };
/** Kỳ của một ngày đơn: ngày 'YYYY-MM-DD', tuần = thứ Hai 'YYYY-MM-DD', tháng 'YYYY-MM', năm 'YYYY'. */
export function bucketOf(day: string, grain: Grain) {
  return grain === 'day' ? day : grain === 'week' ? mondayOf(day) : grain === 'month' ? day.slice(0, 7) : day.slice(0, 4);
}
export function bucketLabel(key: string, grain: Grain) {
  if (grain === 'day') return `${key.slice(8, 10)}/${key.slice(5, 7)}/${key.slice(0, 4)}`;
  if (grain === 'week') { const end = isoDay(Date.parse(key + 'T00:00:00Z') + 6 * DAY); return `${key.slice(8, 10)}/${key.slice(5, 7)}–${end.slice(8, 10)}/${end.slice(5, 7)}/${end.slice(0, 4)}`; }
  if (grain === 'month') return `${key.slice(5, 7)}/${key.slice(0, 4)}`;
  return key;
}

/** Giá nhập theo mã (dùng chung với snapshot lúc bán – sales/domain/line-cost.ts). */
export function purchaseCostAt(history: readonly { at: string; price: number }[] | undefined, day: string): { cost: number; source: CostSource } | null {
  const c = linePurchaseCostAt(history, day);
  return c ? { cost: c.unitCost, source: c.source } : null;
}

export interface LineInput {
  id: string; sku: string; name: string; qty: number; revenue: number; unit?: string;
  /** Giá vốn / đơn vị từ báo giá (undefined = báo giá không có) và mức tin cậy (nhập tay = chính xác, theo CK = ước tính). */
  quoteCost?: number; quoteConfidence?: LineCostConfidence; printingCost?: number; commission?: number;
  /** Giá vốn lưu lúc bán (snapshot). Không có → tính lại từ báo giá / giá nhập và gắn nhãn backfill. */
  snapshot?: { unitCost: number; source: LineCostSource; confidence: LineCostConfidence } | null;
  /** Số lượng / doanh thu chưa VAT đã trả lại (phiếu trả hàng đã ghi nhận). */
  returnedQty?: number; returnedRevenue?: number;
}
export interface LineProfit {
  id: string; sku: string; name: string; qty: number; revenue: number; unitCost: number | null; cost: number; costSource: CostSource;
  /** Mức tin cậy giá vốn; null = thiếu giá vốn (hoặc bị loại vì chưa xác nhận – xem `pending`). */ confidence: CostConfidence | null;
  printing: number; commission: number; gross: number | null;
  /** Chế độ "chỉ giá vốn chính xác": giá ước tính / tham chiếu bị loại khỏi LN, giữ lại để Manager xác nhận. */
  pending?: { unitCost: number; source: CostSource; confidence: CostConfidence } | null;
}
export interface OrderProfit {
  id: string; orderNo: string; orderDate: string; ownerId: string; customerId: string | null; customerName: string; branchId: string;
  revenue: number; coveredRevenue: number; cost: number; printing: number; commission: number; shipping: number; gross: number;
  /** Dòng KHÔNG có nguồn giá nào / dòng có giá ước tính nhưng bị loại (chỉ tính giá chính xác) – doanh thu tương ứng. */
  missingLines: number; missingRevenue: number; unconfirmedLines: number; unconfirmedRevenue: number; lines: LineProfit[];
  /** Dòng có doanh thu nhưng giá vốn = 0 (thường là nhập thiếu giá) – vẫn tính, nhưng cảnh báo vì làm biên LN cao ảo. */
  zeroCostLines: number; zeroCostRevenue: number;
  /** Doanh thu theo mức tin cậy giá vốn (đối soát: tổng = revenue). */
  revenueBy: Record<CostConfidence | 'missing', number>;
  /** Giai đoạn 2: thu phí của khách (POS, chưa VAT), phí GHN trả hãng; LN sau chi phí = gross + feeRevenue − carrierFee. */
  feeRevenue: number; carrierFee: number; net: number;
  /** Có vận đơn GHN nhưng chưa biết phí. */ carrierUnknown: boolean;
  /** Giá vốn phí dịch vụ POS (in / khắc / gói quà) Manager đã duyệt – trừ khỏi LN. */ serviceCost: number;
  /** Đơn POS có phí dịch vụ nhưng Manager CHƯA duyệt giá vốn phần phí: phí đó chưa tính (không cộng, không trừ). */
  feeCostPending: boolean; pendingServiceRevenue: number;
  /** PR-C: lương + phụ cấp / thưởng của người phụ trách (bảng lương tháng), phân bổ theo doanh thu đủ giá vốn. */
  staffSalary: number; staffBonus: number;
  /** Đơn đã giao xong chưa; trạng thái HĐKT (null = không có). Doanh thu vẫn ghi theo ngày đơn – dùng để cảnh báo đơn chưa giao. */
  delivered?: boolean; contractStatus?: string | null;
}
/** Trừ chi phí nhân sự đã phân bổ vào đơn. */
export function addStaffCost(o: OrderProfit, salary: number, bonus: number) {
  o.staffSalary += salary; o.staffBonus += bonus; o.net -= salary + bonus; return o;
}
/**
 * Gắn phí cấp đơn (thu phí khách, phí GHN, giá vốn phí dịch vụ). Như phí ship báo giá: chỉ cộng / trừ khi mọi dòng đủ giá vốn.
 * Phí dịch vụ (`serviceRevenue`, nằm trong `feeRevenue`) chỉ tính khi Manager đã duyệt giá vốn (`serviceCost` khác null);
 * chưa duyệt → bỏ cả phần thu lẫn chi của phí đó, gắn cờ `feeCostPending`.
 */
export function applyOrderFees(o: OrderProfit, f: { feeRevenue: number; carrierFee: number; carrierUnknown?: boolean; serviceRevenue?: number; serviceCost?: number | null }) {
  const apply = o.missingLines + o.unconfirmedLines === 0, service = Math.max(0, f.serviceRevenue ?? 0);
  const pending = service > 0 && (f.serviceCost === null || f.serviceCost === undefined);
  o.feeCostPending = pending; o.pendingServiceRevenue = pending ? service : 0;
  o.feeRevenue = apply ? f.feeRevenue - (pending ? service : 0) : 0; o.carrierFee = apply ? f.carrierFee : 0; o.carrierUnknown = !!f.carrierUnknown;
  o.serviceCost = apply && !pending && service > 0 ? Math.max(0, Math.round(f.serviceCost as number)) : 0;
  o.net = o.gross + o.feeRevenue - o.carrierFee - o.serviceCost - o.staffSalary - o.staffBonus;
  return o;
}
/**
 * Lợi nhuận một đơn. Phí ship (nếu mình trả) chỉ trừ khi mọi dòng đủ giá vốn – tránh cộng chi phí vào phần doanh thu đã bị loại.
 * `onlyConfirmed`: chỉ tính dòng có giá vốn "chính xác"; dòng ước tính / backfill coi như thiếu giá vốn.
 */
export function orderProfit(o: Omit<OrderProfit, 'revenue' | 'coveredRevenue' | 'cost' | 'printing' | 'commission' | 'shipping' | 'gross' | 'missingLines' | 'missingRevenue' | 'unconfirmedLines' | 'unconfirmedRevenue' | 'lines' | 'zeroCostLines' | 'zeroCostRevenue' | 'revenueBy' | 'feeRevenue' | 'carrierFee' | 'net' | 'carrierUnknown' | 'staffSalary' | 'staffBonus' | 'serviceCost' | 'feeCostPending' | 'pendingServiceRevenue'> & { shippingCost: number },
  lines: readonly LineInput[], purchase: (sku: string, line: LineInput) => { cost: number; source: CostSource } | null, onlyConfirmed = false): OrderProfit {
  const out: LineProfit[] = [];
  for (const l of lines) {
    const qty = Math.max(0, l.qty - (l.returnedQty ?? 0)), ratio = l.qty > 0 ? qty / l.qty : 0;
    const revenue = Math.max(0, l.revenue - (l.returnedRevenue ?? 0));
    // Thứ tự: Manager điều chỉnh tay → BÁO GIÁ (chuẩn của đơn CRM) → snapshot lúc bán → tính lại từ giá nhập (nhãn backfill).
    const snap = l.snapshot ? { cost: l.snapshot.unitCost, source: l.snapshot.source as CostSource, confidence: l.snapshot.confidence } : null;
    const q = Number.isFinite(l.quoteCost) && (l.quoteCost as number) >= 0 ? { cost: l.quoteCost as number, source: 'quote' as const, confidence: l.quoteConfidence ?? 'estimate' } : null;
    const live = !snap && !q && l.sku ? purchase(l.sku, l) : null;
    const found = (snap?.source === 'manual' ? snap : null) ?? q ?? snap ?? (live ? { ...live, confidence: 'backfill' as const } : null);
    // Dòng đã trả hết (không còn SL, không còn doanh thu): không cần giá vốn – không được tính là "thiếu" / "chưa xác nhận",
    // nếu không phí ship / phí cấp đơn của cả đơn bị bỏ (LN cao ảo).
    const gone = qty <= 0 && revenue <= 0;
    const c = gone ? null : found && (!onlyConfirmed || found.confidence === 'confirmed') ? found : null;
    const pending = !gone && found && !c ? { unitCost: found.cost, source: found.source, confidence: found.confidence } : null;
    const printing = Math.round((l.printingCost ?? 0) * ratio), commission = Math.round((l.commission ?? 0) * ratio);
    const cost = c ? Math.round(c.cost * qty) : 0;
    out.push({ id: l.id, sku: l.sku, name: l.name, qty, revenue, unitCost: c ? c.cost : null, cost, costSource: c ? c.source : 'missing', confidence: c ? c.confidence : null, printing, commission,
      gross: c ? revenue - cost - printing - commission : gone ? -printing - commission : null, pending });
  }
  const covered = out.filter(l => l.gross !== null), notCovered = out.length - covered.length;
  const pendingLines = out.filter(l => l.pending), missingLines = notCovered - pendingLines.length;
  const sum = (xs: LineProfit[], k: 'revenue' | 'cost' | 'printing' | 'commission') => xs.reduce((n, x) => n + x[k], 0);
  const shipping = notCovered ? 0 : Math.max(0, o.shippingCost || 0);
  const coveredRevenue = sum(covered, 'revenue'), cost = sum(covered, 'cost'), printing = sum(covered, 'printing'), commission = sum(covered, 'commission');
  const { shippingCost: _s, ...head } = o;
  const revenueBy = { confirmed: 0, estimate: 0, backfill: 0, missing: 0 };
  for (const l of out) revenueBy[l.pending?.confidence ?? l.confidence ?? 'missing'] += l.revenue;
  const unconfirmedRevenue = pendingLines.reduce((n, l) => n + l.revenue, 0), missingRevenue = sum(out, 'revenue') - coveredRevenue - unconfirmedRevenue;
  const gross = coveredRevenue - cost - printing - commission - shipping;
  const zero = covered.filter(l => l.unitCost === 0 && l.revenue > 0);
  return { ...head, revenue: sum(out, 'revenue'), coveredRevenue, cost, printing, commission, shipping, gross, missingLines, missingRevenue, unconfirmedLines: pendingLines.length, unconfirmedRevenue, lines: out,
    zeroCostLines: zero.length, zeroCostRevenue: sum(zero, 'revenue'), revenueBy, feeRevenue: 0, carrierFee: 0, net: gross, carrierUnknown: false, staffSalary: 0, staffBonus: 0,
    serviceCost: 0, feeCostPending: false, pendingServiceRevenue: 0 };
}

export interface ProfitRow {
  key: string; label: string; orders: number; revenue: number; coveredRevenue: number; cost: number; direct: number; gross: number;
  /** Biên LN gộp trên doanh thu đã đủ giá vốn; null = chưa có doanh thu đủ giá vốn. */
  margin: number | null; missingOrders: number; missingRevenue: number;
  /** Đơn / doanh thu có giá ước tính bị loại khi chỉ tính giá vốn chính xác (chờ Manager xác nhận). */ unconfirmedOrders: number; unconfirmedRevenue: number;
  /** Doanh thu theo mức tin cậy giá vốn. */ revenueBy: Record<CostConfidence | 'missing', number>;
  /** Đơn / doanh thu có dòng giá vốn = 0. */ zeroCostOrders: number; zeroCostRevenue: number;
  feeRevenue: number; carrierFee: number; net: number; netMargin: number | null; carrierUnknownOrders: number;
  staffSalary: number; staffBonus: number;
  /** Giá vốn phí dịch vụ POS đã duyệt; đơn / phí dịch vụ chờ Manager duyệt giá vốn. */ serviceCost: number; feeCostPendingOrders: number; feeCostPendingRevenue: number;
}
export function emptyRow(key: string, label: string): ProfitRow {
  return { key, label, orders: 0, revenue: 0, coveredRevenue: 0, cost: 0, direct: 0, gross: 0, margin: null, missingOrders: 0, missingRevenue: 0, unconfirmedOrders: 0, unconfirmedRevenue: 0, revenueBy: { confirmed: 0, estimate: 0, backfill: 0, missing: 0 }, zeroCostOrders: 0, zeroCostRevenue: 0,
    feeRevenue: 0, carrierFee: 0, net: 0, netMargin: null, carrierUnknownOrders: 0, staffSalary: 0, staffBonus: 0, serviceCost: 0, feeCostPendingOrders: 0, feeCostPendingRevenue: 0 };
}
export function addOrder(r: ProfitRow, o: OrderProfit) {
  r.orders++; r.revenue += o.revenue; r.coveredRevenue += o.coveredRevenue; r.cost += o.cost; r.direct += o.printing + o.commission + o.shipping; r.gross += o.gross;
  if (o.missingLines) { r.missingOrders++; r.missingRevenue += o.missingRevenue; }
  if (o.unconfirmedLines) { r.unconfirmedOrders++; r.unconfirmedRevenue += o.unconfirmedRevenue; }
  if (o.zeroCostLines) { r.zeroCostOrders++; r.zeroCostRevenue += o.zeroCostRevenue; }
  for (const k of ['confirmed', 'estimate', 'backfill', 'missing'] as const) r.revenueBy[k] += o.revenueBy[k];
  r.feeRevenue += o.feeRevenue; r.carrierFee += o.carrierFee; r.net += o.net; if (o.carrierUnknown) r.carrierUnknownOrders++;
  r.staffSalary += o.staffSalary; r.staffBonus += o.staffBonus; r.serviceCost += o.serviceCost;
  if (o.feeCostPending) { r.feeCostPendingOrders++; r.feeCostPendingRevenue += o.pendingServiceRevenue; }
  r.margin = r.coveredRevenue > 0 ? r.gross / r.coveredRevenue : null;
  r.netMargin = r.coveredRevenue + r.feeRevenue > 0 ? r.net / (r.coveredRevenue + r.feeRevenue) : null;
  return r;
}
/** Gộp theo khoá (kỳ / chi nhánh / nhân viên / khách); sắp theo `sort`. */
export function groupBy(orders: readonly OrderProfit[], keyOf: (o: OrderProfit) => string, labelOf: (key: string) => string, sort: 'key' | 'gross' = 'gross') {
  const m = new Map<string, ProfitRow>();
  for (const o of orders) { const k = keyOf(o); addOrder(m.get(k) ?? m.set(k, emptyRow(k, labelOf(k))).get(k)!, o); }
  return [...m.values()].sort(sort === 'key' ? (a, b) => a.key.localeCompare(b.key) : (a, b) => b.gross - a.gross || b.revenue - a.revenue);
}
/** Gộp theo sản phẩm (mã) – chỉ dòng đủ giá vốn tính LN. */
export function groupByProduct(orders: readonly OrderProfit[]) {
  const m = new Map<string, ProfitRow & { qty: number }>(), counted = new Map<string, Set<string>>(), missing = new Map<string, Set<string>>(), pending = new Map<string, Set<string>>();
  const first = (map: Map<string, Set<string>>, key: string, id: string) => { const set = map.get(key) ?? map.set(key, new Set<string>()).get(key)!; const seen = set.has(id); set.add(id); return !seen; };
  for (const o of orders) for (const l of o.lines) {
    const k = l.sku || `(không mã) ${l.name}`, r = m.get(k) ?? m.set(k, { ...emptyRow(k, l.name), qty: 0 }).get(k)!;
    if (first(counted, k, o.id)) r.orders++; r.qty += l.qty; r.revenue += l.revenue; r.revenueBy[l.pending?.confidence ?? l.confidence ?? 'missing'] += l.revenue;
    if (l.pending) { if (first(pending, k, o.id)) r.unconfirmedOrders++; r.unconfirmedRevenue += l.revenue; }
    else if (l.gross === null) { if (first(missing, k, o.id)) r.missingOrders++; r.missingRevenue += l.revenue; }
    else { r.coveredRevenue += l.revenue; r.cost += l.cost; r.direct += l.printing + l.commission; r.gross += l.gross; r.net += l.gross; }
    r.margin = r.coveredRevenue > 0 ? r.gross / r.coveredRevenue : null;
  }
  return [...m.values()].sort((a, b) => b.gross - a.gross || b.revenue - a.revenue);
}
