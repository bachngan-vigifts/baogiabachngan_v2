import {pgTable,text,integer,primaryKey,check} from 'drizzle-orm/pg-core';
import {sql} from 'drizzle-orm';
import {employees} from '../staff/schema.ts';
/** Manager-approved month inputs, audited on every revision; no employee self-scoring. */
export const hrStoreManagerMonths=pgTable('hr_store_manager_months',{
 memberId:text('member_id').notNull().references(()=>employees.id),month:text('month').notNull(),
 registerId:text('register_id').notNull(),assessment:text('assessment').notNull(),
 revision:integer('revision').notNull().default(1),approvedBy:text('approved_by').notNull().references(()=>employees.id),approvedAt:text('approved_at').notNull(),
},t=>[primaryKey({columns:[t.memberId,t.month]}),check('chk_hr_store_manager_month',sql`${t.month} ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'`),check('chk_hr_store_manager_revision',sql`${t.revision}>0`)]).enableRLS();
