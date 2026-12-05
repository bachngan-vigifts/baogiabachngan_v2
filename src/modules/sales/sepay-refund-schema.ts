import { bigint, index, pgTable, text, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { sepayTransactions } from '../integrations/schema.ts';
import { employees } from '../staff/schema.ts';
import { webStoreOrders } from './pos-schema.ts';

export const sepayWebRefunds = pgTable('sepay_web_refunds', {
  debitId: text('debit_id').primaryKey().references(() => sepayTransactions.id),
  receiptId: text('receipt_id').notNull().references(() => sepayTransactions.id),
  webOrderId: text('web_order_id').notNull().references(() => webStoreOrders.id),
  amount: bigint('amount', { mode: 'number' }).notNull(),
  reason: text('reason').notNull(),
  createdBy: text('created_by').notNull().references(() => employees.id),
  createdAt: text('created_at').notNull(),
}, t => [index('idx_sepay_web_refunds_receipt').on(t.receiptId),
  check('sepay_web_refunds_amount_check', sql`${t.amount} > 0`),
  check('sepay_web_refunds_reason_check', sql`length(trim(${t.reason})) between 1 and 500`),
  check('sepay_web_refunds_check', sql`${t.receiptId} <> ${t.debitId}`)]).enableRLS();
