import { bigint, index, uniqueIndex, pgTable, text, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { sepayTransactions } from '../integrations/schema.ts';
import { employees } from '../staff/schema.ts';
import { webStoreOrders } from './pos-schema.ts';

export const sepayWebRefunds = pgTable('sepay_web_refunds', {
  id: text('id').primaryKey(),
  voidedAt: text('voided_at'),
  voidedBy: text('voided_by').references(() => employees.id),
  voidReason: text('void_reason'),
  debitId: text('debit_id').notNull().references(() => sepayTransactions.id),
  receiptId: text('receipt_id').notNull().references(() => sepayTransactions.id),
  webOrderId: text('web_order_id').notNull().references(() => webStoreOrders.id),
  amount: bigint('amount', { mode: 'number' }).notNull(),
  reason: text('reason').notNull(),
  createdBy: text('created_by').notNull().references(() => employees.id),
  createdAt: text('created_at').notNull(),
}, t => [uniqueIndex('uq_sepay_web_refund_active').on(t.debitId).where(sql`${t.voidedAt} is null`),index('idx_sepay_web_refunds_receipt').on(t.receiptId),
  check('sepay_web_refunds_amount_check', sql`${t.amount} > 0`),
  check('sepay_web_refunds_reason_check', sql`length(trim(${t.reason})) between 1 and 500`),
  check('sepay_web_refunds_check', sql`${t.receiptId} <> ${t.debitId}`)]).enableRLS();
