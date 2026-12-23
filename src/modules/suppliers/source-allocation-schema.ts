import { sql } from 'drizzle-orm';
import { pgTable, text, doublePrecision, index, uniqueIndex, check } from 'drizzle-orm/pg-core';
import { employees } from '../staff/schema.ts';
import { salesOrders, salesOrderLines } from '../sales/schema.ts';
import { enumCheck } from '../../core/db/enum-check.ts';

const SOURCE_ALLOCATION_KINDS = ['purchase', 'transfer'] as const;
const SOURCE_ALLOCATION_STATUSES = ['active', 'released', 'fulfilled'] as const;

/**
 * Phân bổ nguồn theo DÒNG đơn bán (docs/PHAN-BO-NGUON-THEO-DONG.md): một lượng của một dòng đơn được cam kết từ một dòng đơn mua NCC
 * (`incoming_shipment_lines`) hoặc một dòng phiếu điều chuyển (`stock_transfer_lines`). Hàng đã có tại kho dùng `order_stock_holds`.
 * `fulfilled_qty`: phần hàng đã về kho bán và đã chuyển thành giữ hàng. Không xoá dòng; huỷ = `released` kèm lý do.
 */
export const orderLineSources = pgTable('order_line_sources', {
  id: text('id').primaryKey(),
  orderId: text('order_id').notNull().references(() => salesOrders.id),
  orderLineId: text('order_line_id').notNull().references(() => salesOrderLines.id),
  sku: text('sku').notNull(),
  kind: text('kind', { enum: SOURCE_ALLOCATION_KINDS }).notNull(),
  /** incoming_shipment_lines.id hoặc stock_transfer_lines.id (không FK: dòng nháp đơn mua có thể bị sửa; dòng mất = thiếu nguồn). */
  sourceLineId: text('source_line_id').notNull(),
  qty: doublePrecision('qty').notNull(),
  fulfilledQty: doublePrecision('fulfilled_qty').notNull().default(0),
  status: text('status', { enum: SOURCE_ALLOCATION_STATUSES }).notNull().default('active'),
  releasedReason: text('released_reason').notNull().default(''),
  releasedBy: text('released_by').references(() => employees.id),
  releasedAt: text('released_at'),
  fulfilledAt: text('fulfilled_at'),
  clientKey: text('client_key').notNull(),
  createdBy: text('created_by').notNull().references(() => employees.id),
  createdAt: text('created_at').notNull(),
}, t => [
  index('idx_order_line_sources_order').on(t.orderId, t.status),
  index('idx_order_line_sources_line').on(t.orderLineId, t.status),
  index('idx_order_line_sources_source').on(t.kind, t.sourceLineId, t.status),
  uniqueIndex('uq_order_line_sources_key').on(t.createdBy, t.clientKey),
  enumCheck('chk_order_line_sources_kind', t.kind, SOURCE_ALLOCATION_KINDS),
  enumCheck('chk_order_line_sources_status', t.status, SOURCE_ALLOCATION_STATUSES),
  check('chk_order_line_sources_qty', sql`${t.qty} > 0 AND ${t.fulfilledQty} >= 0 AND ${t.fulfilledQty} <= ${t.qty}`),
  check('chk_order_line_sources_released', sql`(${t.status} = 'released') = (${t.releasedAt} IS NOT NULL)`),
  check('chk_order_line_sources_key', sql`length(${t.clientKey}) BETWEEN 8 AND 200`),
]).enableRLS();
