import { sql } from 'drizzle-orm';
import { check, doublePrecision, integer, pgTable, text } from 'drizzle-orm/pg-core';
import { enumCheck } from '../../core/db/enum-check.ts';
import { cashEntries } from '../sales/cash-schema.ts';
import { salesOrders } from '../sales/schema.ts';
import { employees } from '../staff/schema.ts';
import { CASH_CLASSES } from './domain/branch-costs.ts';

/** Loại phiếu két do Manager xác nhận / sửa; không có dòng → tự phân loại (classifyCashEntry). */
export const cashEntryClasses = pgTable('cash_entry_classes', {
  entryId: text('entry_id').primaryKey().references(() => cashEntries.id, { onDelete: 'cascade' }),
  cls: text('cls', { enum: CASH_CLASSES }).notNull(),
  note: text('note').notNull().default(''),
  updatedBy: text('updated_by').references(() => employees.id),
  updatedAt: text('updated_at').notNull(),
}, t => [enumCheck('chk_cash_entry_classes_cls', t.cls, CASH_CLASSES)]).enableRLS();

/**
 * Giá vốn phí dịch vụ của đơn POS / web (in, khắc, gói quà…) do Manager duyệt – chưa VAT, cả đơn.
 * Đơn có phí dịch vụ mà chưa có dòng ở đây → "chờ Manager duyệt": phí đó chưa tính vào lợi nhuận.
 */
export const posServiceFeeCosts = pgTable('pos_service_fee_costs', {
  orderId: text('order_id').primaryKey().references(() => salesOrders.id, { onDelete: 'cascade' }),
  cost: doublePrecision('cost').notNull(),
  note: text('note').notNull().default(''),
  approvedBy: text('approved_by').notNull().references(() => employees.id),
  approvedAt: text('approved_at').notNull(),
  revision: integer('revision').notNull().default(1),
}, t => [check('chk_pos_service_fee_costs_cost', sql`${t.cost} >= 0 AND ${t.cost} <= 1000000000000 AND ${t.cost} = trunc(${t.cost})`)]).enableRLS();
