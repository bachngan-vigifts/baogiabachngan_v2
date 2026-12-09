import { sql } from 'drizzle-orm';
import { pgTable, text, integer, doublePrecision, index, uniqueIndex, check } from 'drizzle-orm/pg-core';
import { employees } from '../staff/schema.ts';

/**
 * Xếp xe (migration 20261210090000): mỗi chuyến là một lần thuê xe đối tác ngoài (Lalamove, xe tải thuê, chành…).
 * Điểm dừng tham chiếu chứng từ gốc (chuyến giao, đơn mua NCC, phiếu lấy hàng trước, phiếu đóng gói gửi xưởng in) – không sao chép dữ liệu.
 * Mỗi chứng từ chỉ nằm trong một chuyến (unique kind + ref_id). Huỷ chuyến xoá điểm dừng để xếp lại.
 */
export const deliveryTrips = pgTable('delivery_trips', {
  id: text('id').primaryKey(),
  tripNo: text('trip_no').notNull(),
  planDate: text('plan_date').notNull(),
  partner: text('partner').notNull(),
  vehicle: text('vehicle').notNull().default(''),
  driverName: text('driver_name').notNull().default(''),
  driverPhone: text('driver_phone').notNull().default(''),
  cost: doublePrecision('cost').notNull().default(0),
  status: text('status', { enum: ['planned', 'done', 'cancelled'] }).notNull().default('planned'),
  note: text('note').notNull().default(''),
  createdBy: text('created_by').notNull().references(() => employees.id),
  createdAt: text('created_at').notNull(),
  updatedBy: text('updated_by').notNull().references(() => employees.id),
  updatedAt: text('updated_at').notNull(),
  revision: integer('revision').notNull().default(1),
}, t => [
  uniqueIndex('uq_delivery_trips_no').on(t.tripNo),
  index('idx_delivery_trips_date').on(t.planDate, t.status),
  check('chk_delivery_trips_status', sql`${t.status} IN ('planned','done','cancelled')`),
  check('chk_delivery_trips_cost', sql`${t.cost} >= 0 AND ${t.cost} <= 1000000000 AND ${t.cost} = trunc(${t.cost})`),
  check('chk_delivery_trips_date', sql`${t.planDate} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'`),
]).enableRLS();
export const deliveryTripStops = pgTable('delivery_trip_stops', {
  id: text('id').primaryKey(),
  tripId: text('trip_id').notNull().references(() => deliveryTrips.id, { onDelete: 'cascade' }),
  seq: integer('seq').notNull(),
  kind: text('kind', { enum: ['delivery', 'supplier_order', 'early_pickup', 'workshop_slip'] }).notNull(),
  refId: text('ref_id').notNull(),
  /** Chuyến giao khách: ngày hẹn / bên chở / phí trước khi xếp xe – trả lại khi bỏ khỏi chuyến hoặc huỷ chuyến. */
  promisedDate: text('promised_date').notNull().default(''),
  prevCarrier: text('prev_carrier').notNull().default(''),
  prevFee: doublePrecision('prev_fee').notNull().default(0),
}, t => [
  uniqueIndex('uq_delivery_trip_stops_ref').on(t.kind, t.refId),
  index('idx_delivery_trip_stops_trip').on(t.tripId, t.seq),
  check('chk_delivery_trip_stops_kind', sql`${t.kind} IN ('delivery','supplier_order','early_pickup','workshop_slip')`),
]).enableRLS();
