import { sql } from 'drizzle-orm';
import { pgTable, text, integer, doublePrecision, boolean, index, uniqueIndex, check } from 'drizzle-orm/pg-core';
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

/** Đặt xe đối tác (Lalamove) cho một chuyến – migration 20261210130000. `active` = đơn còn chạy; mỗi chuyến tối đa một đơn active. */
export const deliveryTripBookings = pgTable('delivery_trip_bookings', {
  id: text('id').primaryKey(),
  tripId: text('trip_id').notNull().references(() => deliveryTrips.id, { onDelete: 'cascade' }),
  provider: text('provider').notNull().default('lalamove'),
  env: text('env').notNull(),
  orderId: text('order_id').notNull(),
  quotationId: text('quotation_id').notNull().default(''),
  serviceType: text('service_type').notNull(),
  vehicleLabel: text('vehicle_label').notNull().default(''),
  specialRequests: text('special_requests').notNull().default('[]'),
  status: text('status').notNull(),
  active: boolean('active').notNull().default(true),
  total: integer('total').notNull().default(0),
  priorityFee: integer('priority_fee').notNull().default(0),
  currency: text('currency').notNull().default('VND'),
  distanceM: integer('distance_m'),
  shareLink: text('share_link').notNull().default(''),
  driverId: text('driver_id').notNull().default(''),
  driverName: text('driver_name').notNull().default(''),
  driverPhone: text('driver_phone').notNull().default(''),
  driverPlate: text('driver_plate').notNull().default(''),
  scheduleAt: text('schedule_at').notNull().default(''),
  stops: text('stops').notNull().default('[]'),
  createdBy: text('created_by').notNull().references(() => employees.id),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  refreshedAt: text('refreshed_at').notNull().default(''),
  cancelledBy: text('cancelled_by').references(() => employees.id),
  cancelReason: text('cancel_reason').notNull().default(''),
}, t => [
  uniqueIndex('uq_trip_bookings_order').on(t.provider, t.env, t.orderId),
  uniqueIndex('uq_trip_bookings_active').on(t.tripId, t.env).where(sql`active`),
  index('idx_trip_bookings_trip').on(t.tripId, t.createdAt),
  check('chk_trip_bookings_provider', sql`${t.provider} IN ('lalamove')`),
  check('chk_trip_bookings_env', sql`${t.env} IN ('sandbox','production')`),
  check('chk_trip_bookings_total', sql`${t.total} >= 0 AND ${t.total} <= 1000000000`),
  check('chk_trip_bookings_tip', sql`${t.priorityFee} >= 0 AND ${t.priorityFee} <= 10000000`),
]).enableRLS();

/** Isolated external booking attempts: no trip/cost/delivery mutation before confirmation. */
export const deliveryTripBookingIntents = pgTable('delivery_trip_booking_intents', {
  id: text('id').primaryKey(),
  env: text('env').notNull(),
  state: text('state').notNull().default('prepared'),
  plan: text('plan').notNull(),
  snapshot: text('snapshot').notNull(),
  result: text('result').notNull().default('{}'),
  tripId: text('trip_id').references(() => deliveryTrips.id),
  createdBy: text('created_by').notNull().references(() => employees.id),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
}, t => [index('idx_trip_booking_intents_state').on(t.env, t.state),
  check('chk_trip_booking_intents_env', sql`${t.env} IN ('sandbox','production')`),
  check('chk_trip_booking_intents_state', sql`${t.state} IN ('prepared','pending','unknown','rejected','confirmed','applied')`),
]).enableRLS();
