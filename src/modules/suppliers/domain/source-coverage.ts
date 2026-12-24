/**
 * Độ phủ nguồn theo dòng đơn bán (docs/PHAN-BO-NGUON-THEO-DONG.md › 5). Hàm thuần: không đọc DB.
 * "Bảo đảm" = đã xuất chờ giao + đã giữ tại kho + điều chuyển đã duyệt + đơn mua NCC đã xác nhận kịp hạn.
 * "Đang chờ" (chờ duyệt mua, NCC chưa xác nhận, điều chuyển chờ duyệt, NCC hẹn trễ, nguồn bị giảm) không bảo đảm
 * nhưng cũng không gợi ý lập thêm để tránh đặt trùng.
 */
import { LEAD_DAYS, validDeliveryDay } from '../../sales/domain/production-schedule.ts';
export const ON_TIME_BUFFER_DAYS: number = LEAD_DAYS.source;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

export type AllocationState = 'transfer_confirmed' | 'transfer_pending' | 'purchase_on_time' | 'purchase_late' | 'purchase_pending' | 'source_short';

export interface PurchaseSourceFacts { exists: boolean; cancelled: boolean; approved: boolean; submitted: boolean; supplierConfirmed: boolean; arrivalDate: string | null; overAllocated: boolean }
export interface TransferSourceFacts { exists: boolean; status: string; overAllocated: boolean }

/** Hàng phải về trước ngày giao dự kiến ít nhất ON_TIME_BUFFER_DAYS ngày (anh Thái chốt 23/12/2026). */
export function arrivesInTime(arrivalDate: string | null, deliveryDate: string | null, buffer = ON_TIME_BUFFER_DAYS): boolean {
  if (!validDeliveryDay(arrivalDate) || !arrivalDate) return false;
  if (!deliveryDate) return true;
  if (!validDeliveryDay(deliveryDate)) return false;
  const latest = new Date(Date.parse(deliveryDate + 'T00:00:00Z') - buffer * 86_400_000).toISOString().slice(0, 10);
  return arrivalDate <= latest;
}

export function purchaseState(f: PurchaseSourceFacts, deliveryDate: string | null): AllocationState {
  if (!f.exists || f.cancelled || f.overAllocated) return 'source_short';
  if (!f.approved || !f.submitted || !f.supplierConfirmed) return 'purchase_pending';
  return arrivesInTime(f.arrivalDate, deliveryDate) ? 'purchase_on_time' : 'purchase_late';
}

export function transferState(f: TransferSourceFacts): AllocationState {
  if (!f.exists || f.overAllocated || ['rejected', 'cancelled'].includes(f.status)) return 'source_short';
  return ['approved', 'shipped', 'done'].includes(f.status) ? 'transfer_confirmed' : 'transfer_pending';
}

export interface CoverageLine { lineId: string; qty: number; deliveredQty: number; issued: number; held: number }
export interface CoverageAllocation { orderLineId: string; open: number; state: AllocationState }

export function lineCoverage(line: CoverageLine, allocations: readonly CoverageAllocation[]) {
  const remaining = r3(Math.max(0, line.qty - line.deliveredQty));
  const issuedPending = r3(Math.min(remaining, Math.max(0, line.issued - line.deliveredQty)));
  const sum = (...states: AllocationState[]) => r3(allocations.filter(a => a.orderLineId === line.lineId && states.includes(a.state)).reduce((n, a) => n + a.open, 0));
  const transferConfirmed = sum('transfer_confirmed'), purchaseOnTime = sum('purchase_on_time');
  const purchaseLate = sum('purchase_late'), sourceShort = sum('source_short');
  const pending = sum('transfer_pending', 'purchase_pending', 'purchase_late', 'source_short');
  const secured = r3(Math.min(remaining, issuedPending + line.held + transferConfirmed + purchaseOnTime));
  const unsecured = r3(Math.max(0, remaining - secured));
  const toAdd = r3(Math.max(0, unsecured - pending));
  const warnings = [
    ...(purchaseLate > 0 ? [`NCC hẹn về trễ ${purchaseLate} (cần về trước ngày giao ${ON_TIME_BUFFER_DAYS} ngày)`] : []),
    ...(sourceShort > 0 ? [`Nguồn bị huỷ / giảm ${sourceShort}: chọn lại nguồn`] : []),
  ];
  return { lineId: line.lineId, remaining, issuedPending, held: r3(line.held), transferConfirmed, purchaseOnTime, pending, secured, unsecured, toAdd, warnings };
}

/** Số lượng nhập: dương, tối đa 3 chữ số thập phân. */
export const validQty = (q: unknown): q is number => typeof q === 'number' && Number.isFinite(q) && q > 0 && q <= 1e9 && Math.abs(q * 1000 - Math.round(q * 1000)) < 1e-6;
