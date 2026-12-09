import { sql } from 'drizzle-orm';
import { pgTable, text, index, uniqueIndex, check } from 'drizzle-orm/pg-core';
import { employees } from '../staff/schema.ts';

/** Manager chuyển một lần ghi nhận doanh số theo ngày giao sang tháng khác (migration 20261209090000). Huỷ = đánh dấu voided, không xoá. */
export const deliveredRevenueOverrides = pgTable('delivered_revenue_overrides', {
  id: text('id').primaryKey(),
  kind: text('kind', { enum: ['delivery', 'counter', 'return', 'web'] }).notNull(),
  refId: text('ref_id').notNull(),
  orderId: text('order_id').notNull(),
  orderNo: text('order_no').notNull().default(''),
  originalDate: text('original_date').notNull(),
  targetMonth: text('target_month').notNull(),
  reason: text('reason').notNull(),
  createdBy: text('created_by').notNull().references(() => employees.id),
  createdAt: text('created_at').notNull(),
  voidedAt: text('voided_at'),
  voidedBy: text('voided_by').references(() => employees.id),
  voidReason: text('void_reason').notNull().default(''),
}, t => [
  uniqueIndex('uq_delivered_revenue_overrides_active').on(t.kind, t.refId).where(sql`voided_at IS NULL`),
  index('idx_delivered_revenue_overrides_order').on(t.orderId),
  check('chk_delivered_revenue_overrides_kind', sql`${t.kind} IN ('delivery','counter','return','web')`),
  check('chk_delivered_revenue_overrides_month', sql`${t.targetMonth} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
  check('chk_delivered_revenue_overrides_reason', sql`length(btrim(${t.reason})) BETWEEN 1 AND 500`),
]).enableRLS();
