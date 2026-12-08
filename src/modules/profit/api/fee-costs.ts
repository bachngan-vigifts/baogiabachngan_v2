/**
 * GIÁ VỐN PHÍ DỊCH VỤ ĐƠN POS / WEB (in, khắc, gói quà…) – CHỈ MANAGER duyệt.
 *  Đơn POS có phí dịch vụ > 0 mà chưa có giá vốn duyệt → phí đó chưa tính vào lợi nhuận, đơn hiện ở hộp "Cần duyệt"
 *  (từ ngày áp dụng FEE_APPROVAL_FROM; đơn cũ hơn vẫn nhập được ở trang Phân tích lợi nhuận theo kỳ).
 */
import { and, desc, eq, gte, isNull, lte, ne, sql } from 'drizzle-orm';
import type { AnyDb } from '../../../core/db/client.ts';
import { AppError } from '../../../core/errors.ts';
import { salesOrders } from '../../sales/schema.ts';
import { posRegisters, posShifts } from '../../sales/pos-schema.ts';
import { employees } from '../../staff/schema.ts';
import { posServiceFeeCosts } from '../schema.ts';
import { posFeeFacts, type PosFeeService } from '../domain/pos-fees.ts';

/** Ngày bắt đầu bắt buộc Manager duyệt giá vốn phí dịch vụ (hộp Cần duyệt). */
export const FEE_APPROVAL_FROM = '2026-12-08';
const MAX_ROWS = 2000;

export interface FeeCostOrder {
  id: string; orderNo: string; orderDate: string; customerName: string; branch: string; services: PosFeeService[]; serviceRevenue: number;
  cost: number | null; note: string; revision: number | null; approvedBy: string | null; approvedAt: string | null;
}

/** Đơn POS (chưa huỷ) có phí dịch vụ trong khoảng ngày đơn; `pendingOnly`: chỉ đơn chưa có giá vốn phí. */
export async function feeCostOrders(db: AnyDb, from: string, to: string, pendingOnly = false): Promise<FeeCostOrder[]> {
  const rows = await db.select({ id: salesOrders.id, orderNo: salesOrders.orderNo, orderDate: salesOrders.orderDate, customerName: salesOrders.customerName,
    snapshot: salesOrders.posSnapshot, register: posRegisters.name, cost: posServiceFeeCosts.cost, note: posServiceFeeCosts.note, revision: posServiceFeeCosts.revision,
    approvedAt: posServiceFeeCosts.approvedAt, approvedBy: employees.name })
    .from(salesOrders)
    .leftJoin(posShifts, eq(posShifts.id, salesOrders.shiftId)).leftJoin(posRegisters, eq(posRegisters.id, posShifts.registerId))
    .leftJoin(posServiceFeeCosts, eq(posServiceFeeCosts.orderId, salesOrders.id)).leftJoin(employees, eq(employees.id, posServiceFeeCosts.approvedBy))
    .where(and(eq(salesOrders.channel, 'pos'), ne(salesOrders.status, 'cancelled'), gte(salesOrders.orderDate, from), lte(salesOrders.orderDate, to),
      // Hộp Cần duyệt (đơn từ FEE_APPROVAL_FROM, bill có mảng `services`): lọc thô bằng chuỗi để không đọc mọi bill; kiểm chính xác ở dưới.
      pendingOnly ? and(isNull(posServiceFeeCosts.orderId), sql`strpos(${salesOrders.posSnapshot}, '"services":[{') > 0`) : undefined))
    .orderBy(desc(salesOrders.orderDate), desc(salesOrders.orderNo)).limit(MAX_ROWS * 5);
  const out: FeeCostOrder[] = [];
  for (const r of rows) {
    const f = posFeeFacts(r.snapshot, 0);
    if (!(f.serviceRevenue > 0)) continue;
    out.push({ id: r.id, orderNo: r.orderNo, orderDate: r.orderDate, customerName: r.customerName, branch: r.register ?? 'Quầy POS',
      services: f.services, serviceRevenue: f.serviceRevenue, cost: r.cost ?? null, note: r.note ?? '', revision: r.revision ?? null,
      approvedBy: r.approvedBy ?? null, approvedAt: r.approvedAt ?? null });
    if (out.length >= MAX_ROWS) break;
  }
  return out;
}

/** Hộp "Cần duyệt": đơn POS / web từ FEE_APPROVAL_FROM có phí dịch vụ chưa được Manager duyệt giá vốn. */
export async function pendingFeeCosts(db: AnyDb, today: string) {
  return today < FEE_APPROVAL_FROM ? [] : feeCostOrders(db, FEE_APPROVAL_FROM, today, true);
}

/** Manager nhập / sửa giá vốn phí dịch vụ của một đơn (chưa VAT, cả đơn). Kiểm phiên bản: người khác vừa sửa → 409. */
export async function saveFeeCost(db: AnyDb, orderId: string, input: { cost: unknown; note: unknown; revision: unknown }, actorId: string) {
  const cost = typeof input.cost === 'number' ? input.cost : Number(String(input.cost ?? '').replace(/[.,\s]/g, '')); // "1.200.000" → 1200000; âm / chữ → lỗi
  if (String(input.cost ?? '').trim() === '' || !Number.isFinite(cost) || cost < 0 || cost > 1e12 || cost !== Math.trunc(cost)) throw new AppError(400, 'Giá vốn phí dịch vụ phải là số đồng ≥ 0.');
  const note = String(input.note ?? '').trim().slice(0, 500);
  const revision = input.revision === null || input.revision === undefined || input.revision === '' ? null : Number(input.revision);
  const [o] = await db.select({ id: salesOrders.id, channel: salesOrders.channel, status: salesOrders.status, snapshot: salesOrders.posSnapshot }).from(salesOrders).where(eq(salesOrders.id, orderId)).limit(1);
  if (!o || o.channel !== 'pos' || o.status === 'cancelled') throw new AppError(404, 'Không tìm thấy đơn POS.');
  if (!(posFeeFacts(o.snapshot, 0).serviceRevenue > 0)) throw new AppError(400, 'Đơn này không có phí dịch vụ.');
  const now = new Date().toISOString();
  if (revision === null) {
    const inserted = await db.insert(posServiceFeeCosts).values({ orderId, cost, note, approvedBy: actorId, approvedAt: now, revision: 1 })
      .onConflictDoNothing({ target: posServiceFeeCosts.orderId }).returning({ revision: posServiceFeeCosts.revision });
    if (!inserted.length) throw new AppError(409, 'Giá vốn phí của đơn vừa được người khác nhập. Mở lại để xem.');
    return { cost, revision: 1 };
  }
  const updated = await db.update(posServiceFeeCosts).set({ cost, note, approvedBy: actorId, approvedAt: now, revision: revision + 1 })
    .where(and(eq(posServiceFeeCosts.orderId, orderId), eq(posServiceFeeCosts.revision, revision))).returning({ revision: posServiceFeeCosts.revision });
  if (!updated.length) throw new AppError(409, 'Giá vốn phí của đơn vừa được người khác sửa. Mở lại để xem.');
  return { cost, revision: updated[0]!.revision };
}
