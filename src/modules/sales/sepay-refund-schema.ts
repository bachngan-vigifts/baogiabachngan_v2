import { bigint, boolean, integer, timestamp, index, uniqueIndex, pgTable, text, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { sepayTransactions } from '../integrations/schema.ts';
import { employees } from '../staff/schema.ts';
import { webStoreOrders } from './pos-schema.ts';

import { posRefunds } from './return-schema.ts';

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

export const refundDebitClaims = pgTable('refund_debit_claims', {
  debitId: text('debit_id').primaryKey().references(() => sepayTransactions.id),
  webLinkId: text('web_link_id').unique('refund_debit_claims_web_link_id_key').references(() => sepayWebRefunds.id),
  posRefundId: text('pos_refund_id').unique('refund_debit_claims_pos_refund_id_key').references(() => posRefunds.id),
}, t => [check('refund_debit_claims_check', sql`num_nonnulls(${t.webLinkId},${t.posRefundId}) = 1`)]).enableRLS();

export const refundDebitReviews = pgTable('refund_debit_reviews', {
  debitId: text('debit_id').primaryKey().references(() => sepayTransactions.id),
  decision: text('decision').notNull(),
  evidence: text('evidence').notNull(),
  reviewedBy: text('reviewed_by').notNull().references(() => employees.id),
  reviewedAt: timestamp('reviewed_at', {withTimezone:true}).notNull().defaultNow(),
}, t => [
  check('refund_debit_reviews_decision_check', sql`${t.decision} in ('available','already_used')`),
  check('refund_debit_reviews_evidence_check', sql`length(trim(${t.evidence})) between 1 and 500`),
]).enableRLS();

export const refundEvidenceRollout = pgTable('refund_evidence_rollout', {
  version: integer('version').primaryKey(),
  active: boolean('active').notNull().default(false),
}, t => [check('refund_evidence_rollout_version_check', sql`${t.version}=1`)]).enableRLS();
