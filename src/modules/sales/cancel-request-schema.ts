import { sql } from 'drizzle-orm';
import { pgTable, text, uniqueIndex, index, check } from 'drizzle-orm/pg-core';
import { employees } from '../staff/schema.ts';
import { posRegisters } from './pos-schema.ts';

/** Staff ask a Manager before cancelling a POS bill or a website order; an approval is single-use for the requester. */
export const orderCancelRequests = pgTable('order_cancel_requests', {
  id: text('id').primaryKey(),
  targetType: text('target_type', { enum: ['web_order', 'pos_order'] }).notNull(),
  targetId: text('target_id').notNull(),
  registerId: text('register_id').references(() => posRegisters.id),
  reason: text('reason').notNull(),
  status: text('status', { enum: ['pending', 'approved', 'rejected', 'used', 'withdrawn'] }).notNull().default('pending'),
  requestedBy: text('requested_by').notNull().references(() => employees.id),
  requestedAt: text('requested_at').notNull(),
  decidedBy: text('decided_by').references(() => employees.id),
  decidedAt: text('decided_at'),
  decisionNote: text('decision_note').notNull().default(''),
  usedAt: text('used_at'),
  requestKey: text('request_key').notNull(),
}, (t) => [
  uniqueIndex('uq_cancel_request_key').on(t.requestedBy, t.requestKey),
  uniqueIndex('uq_cancel_request_open').on(t.targetType, t.targetId).where(sql`${t.status} in ('pending','approved')`),
  index('idx_cancel_request_status').on(t.status, t.requestedAt),
  check('chk_cancel_request_target', sql`${t.targetType} in ('web_order','pos_order') and length(${t.targetId}) between 1 and 200`),
  check('chk_cancel_request_status', sql`${t.status} in ('pending','approved','rejected','used','withdrawn')`),
  check('chk_cancel_request_reason', sql`length(trim(${t.reason})) between 3 and 1000`),
  check('chk_cancel_request_decision', sql`(${t.status} in ('pending','withdrawn') and ${t.decidedBy} is null) or (${t.status} in ('approved','rejected','used') and ${t.decidedBy} is not null and ${t.decidedAt} is not null)`),
  check('chk_cancel_request_used', sql`(${t.status}='used') = (${t.usedAt} is not null)`),
  check('chk_cancel_request_key', sql`length(${t.requestKey}) between 8 and 200`),
]).enableRLS();
