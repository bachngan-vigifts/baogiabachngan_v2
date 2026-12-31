import {pgTable,text,doublePrecision} from 'drizzle-orm/pg-core';
import {packingSlips,deliveries,salesOrderLines} from './schema.ts';

// Cross-module supplier foreign keys live in the SQL migration.
export const slipSources=pgTable('packing_slip_sources',{
  slipId:text('slip_id').primaryKey().references(()=>packingSlips.id),
  allocationId:text('allocation_id').notNull(), poLineId:text('po_line_id').notNull(),
  orderLineId:text('order_line_id').notNull().references(()=>salesOrderLines.id),
  qty:doublePrecision('qty').notNull(),receivedBefore:doublePrecision('received_before').notNull(),
  createdBy:text('created_by'),createdAt:text('created_at').notNull(),snapshot:text('snapshot').notNull()
}).enableRLS();
export const slipTrips=pgTable('packing_slip_trips',{
  slipId:text('slip_id').primaryKey().references(()=>packingSlips.id),
  deliveryId:text('delivery_id').notNull().references(()=>deliveries.id),
  createdBy:text('created_by'),createdAt:text('created_at').notNull()
}).enableRLS();
