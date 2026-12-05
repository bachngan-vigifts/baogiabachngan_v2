import {sql} from 'drizzle-orm';
import {pgTable,text,check,index,doublePrecision,primaryKey} from 'drizzle-orm/pg-core';
import {posRegisters} from './pos-schema.ts';
import {employees} from '../staff/schema.ts';
/** Versioned store routing and monthly target policy. Revenue itself is always computed. */
export const salesPayrollTeamSources=pgTable('sales_payroll_team_sources',{
 effectiveMonth:text('effective_month').primaryKey(),
 bnRegisterId:text('bn_register_id').notNull().references(()=>posRegisters.id),
 lockRegisterId:text('lock_register_id').notNull().references(()=>posRegisters.id),
 bonusMode:text('bonus_mode',{enum:['threshold','tiers']}).notNull(),
 updatedBy:text('updated_by').notNull().references(()=>employees.id),
 updatedAt:text('updated_at').notNull(),
},t=>[
 check('chk_sales_payroll_sources_month',sql`${t.effectiveMonth} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
 check('chk_sales_payroll_sources_distinct',sql`${t.bnRegisterId}<>${t.lockRegisterId}`),
 check('chk_sales_payroll_sources_mode',sql`${t.bonusMode} in ('threshold','tiers')`),
 index('idx_sales_payroll_sources_bn').on(t.bnRegisterId),
 index('idx_sales_payroll_sources_lock').on(t.lockRegisterId),
 index('idx_sales_payroll_sources_editor').on(t.updatedBy),
]).enableRLS();
/** Manager đối soát thủ công DS cửa hàng của tháng: thay số tự tính (CRM + POS) khi xét thưởng DS cửa hàng; giữ số tự tính lúc lưu để đối chiếu. */
export const salesStoreRevenueOverrides=pgTable('sales_store_revenue_overrides',{
 month:text('month').notNull(),
 storeGroup:text('store_group',{enum:['bn','lock']}).notNull(),
 amount:doublePrecision('amount').notNull(),
 autoAmount:doublePrecision('auto_amount').notNull(),
 reason:text('reason').notNull(),
 updatedBy:text('updated_by').notNull().references(()=>employees.id),
 updatedAt:text('updated_at').notNull(),
},t=>[
 primaryKey({columns:[t.month,t.storeGroup]}),
 check('chk_store_revenue_override_month',sql`${t.month} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
 check('chk_store_revenue_override_group',sql`${t.storeGroup} in ('bn','lock')`),
 check('chk_store_revenue_override_amount',sql`${t.amount} >= 0 and ${t.amount} <= 100000000000 and ${t.amount} = floor(${t.amount})`),
 check('chk_store_revenue_override_reason',sql`length(btrim(${t.reason})) between 3 and 2000`),
 index('idx_store_revenue_override_editor').on(t.updatedBy),
]).enableRLS();
