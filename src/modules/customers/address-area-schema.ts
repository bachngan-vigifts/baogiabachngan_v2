import { sql } from 'drizzle-orm';
import { pgTable, text, integer, check } from 'drizzle-orm/pg-core';
import { employees } from '../staff/schema.ts';

/** Phường / xã hiện hành nhân viên chọn tay cho một địa chỉ giao (migration 20261209100000). Địa chỉ CRM tự đọc được thì không lưu. */
export const addressAreas = pgTable('address_areas', {
  addressKey: text('address_key').primaryKey(),
  address: text('address').notNull(),
  provinceCode: text('province_code').notNull(),
  wardCode: text('ward_code').notNull(),
  updatedBy: text('updated_by').notNull().references(() => employees.id),
  updatedAt: text('updated_at').notNull(),
  revision: integer('revision').notNull().default(1),
}, t => [
  check('chk_address_areas_key', sql`length(${t.addressKey}) BETWEEN 1 AND 2000`),
  check('chk_address_areas_province', sql`${t.provinceCode} ~ '^[0-9]{2}$'`),
  check('chk_address_areas_ward', sql`${t.wardCode} ~ '^[0-9]{5}$'`),
]).enableRLS();
