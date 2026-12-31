import {slipSources,slipTrips} from '../packing-links.ts';
import {guardLegacy} from './stock-mode-routes.ts';
import {lineDemand, quickOffers, type QuickPickup} from './line-demand.ts';
import { auditLogs } from '../../../core/db/schema.ts';
import { DEFAULT_SAPO_BASE } from '../../integrations/api/sapo-client.ts';
import {adjustPackedQuantities} from './packing-adjustment.ts';
import {redeliveryByLine} from './crm-redelivery.ts';
import { assertNoPendingGhnEdit } from '../domain/pos-ghn-edit.ts';
import { documentNumberPatterns } from '../../../core/document-number.ts';
import { orderRecipient } from '../domain/order-notes.ts';
import { posOrderStoreScope } from './pos-access.ts';
import { assertPosFlowFulfillable } from './pos-order-flow-guards.ts';
import { saleFlowOf } from '../domain/pos-order-flow.ts';
import { cashLock } from './cash-store.ts';
import { posRegisters, posShifts } from '../pos-schema.ts';
import { createScheduledDelivery, ensurePackingSchedule } from './delivery-store.ts';
import { and, asc, desc, eq, getTableColumns, gte, inArray, isNull, lte, ne, or, sql } from 'drizzle-orm';
import { can } from '../../staff/domain/permissions.ts';
import type { Router, RouteContext } from '../../../core/http/router.ts';
import { json, readJson } from '../../../core/http/router.ts';
import { AppError } from '../../../core/errors.ts';
import { foldSql, matchAllWords, rankFirst, searchRank } from '../../../core/text/fold.ts';
import type { SessionState, StaffEnv } from '../../staff/api/auth-routes.ts';
import { employees, positionPermissions } from '../../staff/schema.ts';
import { hiddenWarehouseIds } from '../../inventory/api/warehouse-access.ts';
import { productBarcodes, products, warehouses } from '../../catalog/schema.ts';
import { stockMoves } from '../../inventory/schema.ts';
import {managedIds,saleTransaction,sameSaleUnit} from './sale-inventory.ts';
import { postMoves, lockLedger, assertWarehousesOpened, saleMovesPosted } from '../../inventory/api/ledger.ts';
import { customers } from '../../customers/schema.ts';
import { notify, notifyMany } from '../../notifications/api/routes.ts';
import { deliveries, deliveryLines, packingSlipLines, packingSlipPhotos, packingSlips, salesOrderLines, salesOrders, salesContracts, shippingCarriers } from '../schema.ts';
import { quotations } from '../../quotes/schema.ts';
import { printingWorkshops as DEFAULT_WORKSHOPS } from '../../quotes/domain/quote-math.ts';
import { printingWorkshops } from '../../printing/schema.ts';
import { PACKING_SOURCES, PACKING_STATUSES } from '../domain/statuses.ts';
import { PACKING_SOURCE_LABEL, packingSuggestion, type PackingSource } from '../domain/packing.ts';
import { nextDocNo, vietnamDate } from '../domain/sales.ts';
import { docRef } from '../domain/doc-ref.ts';
import { orderScopeFor, setExpectedDeliveryDate, writeDeliveryDate } from './routes.ts';
import { closeSlipsOfDeliveredOrders } from './packing-close.ts';
import { crmStockFulfilment } from './crm-stock-lifecycle.ts';
import { assertFreeStock } from './stock-free.ts';
import { consumeOrderHolds, protectedLineHolds } from './order-hold-store.ts';
import { readCatalogStock, hiddenStockWarehouses } from '../../catalog/api/stock-source.ts';
import { plannedBudget } from './pos-store.ts';

/*
 * Phiếu đóng gói (xuất kho):
 *  - Nhân viên phụ trách đơn bấm "Yêu cầu đóng gói" và chia số lượng từng dòng theo nguồn hàng (kho / cửa hàng / NCC / đại lý…).
 *    Mỗi nguồn sinh một phiếu nháp, kèm gợi ý quy cách thùng + cân nặng từ danh mục sản phẩm.
 *  - "Gửi kho": phiếu chuyển sang `sent` → việc tự sinh cho nhóm Kho (tasks/api/auto-tasks.ts) + thông báo cho nhóm Kho.
 *  - Kho đóng xong bấm xác nhận kèm 1–3 ảnh (nén ở trình duyệt) → `packed`, việc tự hoàn thành, người lập phiếu được báo.
 * Kho (chức vụ `warehouse`) xem / xác nhận được mọi phiếu nhưng không xem được đơn; Manager làm được mọi việc.
 */
type Ctx = RouteContext<StaffEnv>;
type Member = SessionState['member'];
type Tx = Parameters<Parameters<StaffEnv['db']['transaction']>[0]>[0];
const viewer = (c: Ctx) => (c.state.session as SessionState).member;
const nowIso = () => new Date().toISOString();
const text = (v: unknown, max = 500) => { if (v !== undefined && v !== null && typeof v !== 'string') throw new AppError(400, 'Dữ liệu không hợp lệ.'); return String(v ?? '').trim().slice(0, max); };
export const isWarehouse = (m: { role: string; positionId?: string | null }) => m.role === 'employee' && m.positionId === 'warehouse';
/** Kho đóng gói (quyền "Phiếu đóng gói" – trang Phân quyền): xem mọi phiếu, xác nhận đóng xong. */
const isPacker = (m: Member) => can(m, 'page.packing');
const EPS = 1e-9;
async function packingBindings(db: StaffEnv['db'] | Tx, orderId: string) {
  const trips = await db.select({slip:slipTrips.slipId,deliveryId:slipTrips.deliveryId})
    .from(slipTrips).innerJoin(packingSlips,eq(packingSlips.id,slipTrips.slipId))
    .where(eq(packingSlips.orderId,orderId));
  const bindings = await db.select({slip:auditLogs.entityId,data:auditLogs.data})
    .from(auditLogs).innerJoin(packingSlips,eq(packingSlips.id,auditLogs.entityId))
    .where(and(eq(packingSlips.orderId,orderId),eq(auditLogs.entityType,'packing_slips'),eq(auditLogs.action,'packing-trip')));
  const bound = new Map<string,{deliveryId:string;version?:string;plannedDate?:string}>();
  for (const trip of trips) bound.set(trip.slip,{deliveryId:trip.deliveryId});
  for (const row of bindings) {
    const link = JSON.parse(row.data);
    const previous = bound.get(row.slip);
    // The relation owns trip identity. Only matching evidence can supply
    // the version and date captured when the draft was bound.
    if (!previous || previous.deliveryId !== link.deliveryId ||
        (previous.version && link.version && previous.version !== link.version) ||
        (previous.plannedDate && link.plannedDate && previous.plannedDate !== link.plannedDate)) {
      bound.set(row.slip,{deliveryId:''});
    } else bound.set(row.slip,{...previous,...link});
  }
  return bound;
}

// Called only after order access checks. Reserve draft/sent slips too. For historical
// unbound slips, conservatively exclude their quantity on every possible date.
async function packingSchedules(db: StaffEnv['db'] | Tx, orderId: string, lockId?: string, excludeSlip?: string) {
  const query = db.select({id:deliveries.id,deliveryNo:deliveries.deliveryNo,plannedDate:deliveries.plannedDate,
    timeSlot:deliveries.timeSlot,receiverName:deliveries.receiverName,version:deliveries.updatedAt})
    .from(deliveries).where(and(eq(deliveries.orderId,orderId),inArray(deliveries.status,['planned','in_transit']),
      lockId ? eq(deliveries.id,lockId) : undefined)).orderBy(asc(deliveries.plannedDate));
  const trips = await (lockId ? query.for('share',{skipLocked:true}) : query);
  if (!trips.length) return [];
  const lines = db.select({id:deliveryLines.deliveryId,line:deliveryLines.orderLineId,qty:deliveryLines.qty})
    .from(deliveryLines).where(inArray(deliveryLines.deliveryId,trips.map(t=>t.id)));
  const rows = await (lockId ? lines.for('share') : lines);
  const bound = await packingBindings(db,orderId);
  const used = await db.select({id:packingSlips.id,date:packingSlips.plannedDeliveryDate,line:packingSlipLines.orderLineId,qty:packingSlipLines.qty})
    .from(packingSlips).innerJoin(packingSlipLines,eq(packingSlips.id,packingSlipLines.slipId))
    .where(and(eq(packingSlips.orderId,orderId),eq(packingSlips.shipTo,'customer'),ne(packingSlips.status,'cancelled')));
  return trips.map(t=>{
    const room = new Map<string,number>();
    for (const r of rows) if (r.id===t.id) room.set(r.line,r.qty);
    for (const r of used) {
      if (r.id===excludeSlip || !room.has(r.line)) continue;
      const link=bound.get(r.id)?.deliveryId;
      if (link ? link!==t.id : r.date && r.date!==t.plannedDate) continue;
      room.set(r.line,room.get(r.line)!-r.qty);
    }
    return {...t,room:Object.fromEntries([...room].map(([id,n])=>[id,Math.max(0,n)]))};
  });
}

function fitsPackingTrip(room:Record<string,number>, need:Map<string,number>) {
  return [...need].every(([line,n])=>(room[line]??0)+EPS>=n);
}

async function checkPackingTrip(tx:Tx, orderId:string, id:string, need:Map<string,number>, version:unknown, draft?:{id:string;plannedDeliveryDate:string|null}, boundDate?:string) {
  if (!id) throw new AppError(409,'Chọn đúng chuyến giao hoặc tách phiếu theo từng chuyến.');
  const [trip]=await packingSchedules(tx,orderId,id,draft?.id);
  if (!trip || ((!draft || version!==undefined) && trip.version!==version) ||
      (boundDate && trip.plannedDate!==boundDate) ||
      (draft?.plannedDeliveryDate && trip.plannedDate!==draft.plannedDeliveryDate) ||
      !need.size || !fitsPackingTrip(trip.room,need))
    throw new AppError(409,'Lịch giao đã đổi hoặc không đủ số lượng từng dòng. Mở lại đơn và tách phiếu theo chuyến.');
  return trip;
}

// A packing slip belongs to an order, not a trip. Offer candidates only, never infer a link by SKU.
async function calendarTrip(db: StaffEnv['db'] | Tx, m: Member, id: string, lock = false) {
  if (!isPacker(m) || !can(m,'page.deliveries')) throw new AppError(403,'Bạn không có quyền đóng gói từ lịch giao.');
  const query = db.select({orderId: deliveries.orderId, warehouse: salesOrders.warehouseId, date: deliveries.plannedDate, version: deliveries.updatedAt, status: deliveries.status})
    .from(deliveries).innerJoin(salesOrders,eq(salesOrders.id,deliveries.orderId))
    .where(and(eq(deliveries.id,id),eq(salesOrders.channel,'crm'),inArray(salesOrders.status,['confirmed','delivering']),isWarehouse(m) ? undefined : orderScopeFor(m))).limit(1);
  const [trip] = await (lock ? query.for('share',{of:deliveries,skipLocked:true}) : query);
  if (!trip || !['planned','in_transit'].includes(trip.status)) throw new AppError(409,'Chuyến không còn khả dụng. Tải lại lịch giao.');
  if (trip.warehouse && (await hiddenStockWarehouses(db,m)).has(trip.warehouse))
    throw new AppError(403,'Bạn không có quyền xem kho của đơn.');
  const trips = await db.select({id:deliveries.id,date:deliveries.plannedDate,line:deliveryLines.orderLineId,qty:deliveryLines.qty})
    .from(deliveries).innerJoin(deliveryLines,eq(deliveryLines.deliveryId,deliveries.id))
    .where(eq(deliveries.orderId,trip.orderId));
  const capacity = new Map<string,{date:string;left:Map<string,number>}>();
  for (const row of trips) {
    if (!capacity.has(row.id)) capacity.set(row.id,{date:row.date,left:new Map()});
    capacity.get(row.id)!.left.set(row.line,row.qty);
  }
  // No foreign key on historical slips. Never guess between two compatible trips,
  // including a previously cancelled trip. Bind new schedules in the same transaction.
  const bound = await packingBindings(db,trip.orderId);
  const packed = await db.select({id:packingSlips.id,date:packingSlips.plannedDeliveryDate,line:packingSlipLines.orderLineId,qty:packingSlipLines.qty})
    .from(packingSlips).innerJoin(packingSlipLines,eq(packingSlipLines.slipId,packingSlips.id))
    .where(and(eq(packingSlips.orderId,trip.orderId),eq(packingSlips.shipTo,'customer'),eq(packingSlips.status,'packed')));
  const remaining = new Map(capacity.get(id)?.left);
  for (const row of packed) {
    if (bound.has(row.id) ? bound.get(row.id)?.deliveryId!==id : row.date && row.date!==trip.date) continue;
    remaining.set(row.line,(remaining.get(row.line)??0)-row.qty);
  }
  return {...trip, bound, fits(slip: {id:string;status:string;plannedDeliveryDate:string|null;shipTo:string}, lines: {orderLineId:string;qty:number}[]) {
    if (slip.shipTo !== 'customer' || !lines.length) return false;
    const need = new Map<string,number>();
    for (const l of lines) need.set(l.orderLineId,(need.get(l.orderLineId)??0)+l.qty);
    const enough = (stock:Map<string,number>) => [...need].every(([line,qty])=>qty>0 && (stock.get(line)??0)+EPS>=qty);
    const matches = [...capacity].filter(([key,t]) =>
      (!bound.has(slip.id)||bound.get(slip.id)?.deliveryId===key) && (!slip.plannedDeliveryDate||slip.plannedDeliveryDate===t.date) && enough(t.left));
    return matches.length===1 && matches[0]![0]===id && (slip.status==='packed'||enough(remaining));
  }};
}

async function bindPackingTrip(tx:Tx, actorId:string, entityId:string, deliveryId:string, createdAt:string, snapshot?:{version:string;plannedDate:string}) {
  await tx.insert(slipTrips).values({slipId:entityId,deliveryId,createdBy:actorId,createdAt});
  await tx.insert(auditLogs).values({id:crypto.randomUUID(),actorId,module:'sales',action:'packing-trip',
    entityType:'packing_slips',entityId,data:JSON.stringify({deliveryId,version:snapshot?.version,plannedDate:snapshot?.plannedDate}),createdAt});
}

/** Ảnh xác nhận: 1–3 ảnh JPEG / WebP / PNG dạng data URL, mỗi ảnh tối đa ~600 KB (đã nén ở trình duyệt). */
export const PHOTO_MIN = 1, PHOTO_MAX = 3, PHOTO_MAX_CHARS = 800_000;
const PHOTO_RE = /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/]+=*$/;

async function loadOrder(c: Ctx, id: string) {
  const [order] = await c.env.db.select().from(salesOrders).where(and(eq(salesOrders.id, id), orderScopeFor(viewer(c)))).limit(1);
  if (!order) throw new AppError(404, 'Không tìm thấy đơn hàng / HĐKT.');
  return order;
}
/** Phiếu + đơn của phiếu. Ai xem được: Manager, nhóm Kho, người xem được đơn. */
async function loadSlip(c: Ctx, id: string) {
  const m = viewer(c);
  const [row] = await c.env.db.select({ slip: packingSlips, order: salesOrders }).from(packingSlips).innerJoin(salesOrders, eq(salesOrders.id, packingSlips.orderId))
    .where(and(eq(packingSlips.id, id),posOrderStoreScope(m), isPacker(m) ? undefined : orderScopeFor(m))).limit(1);
  if (!row) throw new AppError(404, 'Không tìm thấy phiếu đóng gói.');
  return row;
}
/** Người lập / gửi / huỷ phiếu: Manager hoặc người xem được đơn (nhân viên phụ trách). Kho chỉ xác nhận. */
async function canManageOrder(c: Ctx, orderId: string) {
  const m = viewer(c);
  if (m.role === 'manager') return true;
  const [o] = await c.env.db.select({ id: salesOrders.id }).from(salesOrders).where(and(eq(salesOrders.id, orderId), orderScopeFor(m))).limit(1);
  return !!o;
}
const canConfirm = (m: Member, status: string) => status === 'sent' && isPacker(m);

/** Số lượng đã đưa vào phiếu (chưa huỷ) theo từng dòng đơn. */
async function allocatedByLine(db: StaffEnv['db'] | Tx, orderId: string) {
  const rows = await db.select({ lineId: packingSlipLines.orderLineId, qty: sql<number>`sum(${packingSlipLines.qty})` }).from(packingSlipLines)
    .innerJoin(packingSlips, eq(packingSlips.id, packingSlipLines.slipId))
    .where(and(eq(packingSlips.orderId, orderId), ne(packingSlips.status, 'cancelled'))).groupBy(packingSlipLines.orderLineId);
  const returned=await redeliveryByLine(db,[orderId]);
  return new Map(rows.map(r => [r.lineId, Math.max(0,(Number(r.qty)||0)-(r.lineId?returned.get(r.lineId)?.packed??0:0))]));
}
async function notifyWarehouse(c: Ctx, title: string, body: string, url: string) {
  // Nhóm Kho = chức vụ Kho + chức vụ có quyền "Phiếu đóng gói" (VD Sale Admin) – khớp với ai xác nhận đóng hàng được.
  const team = await c.env.db.select({ id: employees.id }).from(employees).where(and(eq(employees.role, 'employee'), eq(employees.active, true), isNull(employees.deletedAt),
    or(eq(employees.positionId, 'warehouse'), sql`${employees.positionId} IN (SELECT ${positionPermissions.positionId} FROM ${positionPermissions} WHERE ${positionPermissions.permission} = 'page.packing')`)));
  await notifyMany(c.env, team.map(t => t.id), { eventType: 'packing', title, body, url, actorId: viewer(c).id });
}

/** Khoá so trùng tên (không dấu, chữ thường, gộp khoảng trắng) – như xưởng in. */
const nameKey = (name: string) => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim().replace(/\s+/g, ' ');
/** Đơn có phí in logo (dòng báo giá có printFee > 0) → mặc định giao về xưởng in. */
async function hasPrintFee(db: StaffEnv['db'], quoteId: string | null) {
  if (!quoteId) return false;
  const [q] = await db.select({ data: quotations.data }).from(quotations).where(eq(quotations.id, quoteId)).limit(1);
  try { return (JSON.parse(q?.data ?? '{}').rows ?? []).some((r: { printFee?: unknown }) => Number(r?.printFee) > 0); } catch { return false; }
}
async function workshopList(db: StaffEnv['db']) {
  const rows = await db.select({ name: printingWorkshops.name, address: printingWorkshops.address, phone: printingWorkshops.phone }).from(printingWorkshops).orderBy(asc(printingWorkshops.name));
  const keys = new Set(rows.map(r => nameKey(r.name)));
  return [...DEFAULT_WORKSHOPS.filter(n => !keys.has(nameKey(n))).map(name => ({ name, address: '', phone: '' })), ...rows];
}
/**
 * Thông tin giao hàng của phiếu: giao thẳng cho khách (địa chỉ giao của đơn) hoặc về xưởng in; gửi xe nào (tuỳ chọn).
 * Tên xưởng / nhà xe mới gõ trong ô → tự thêm vào danh sách (cập nhật địa chỉ / SĐT nếu đã có mà còn trống).
 */
async function readDelivery(c: Ctx, raw: unknown, order: typeof salesOrders.$inferSelect, db: StaffEnv['db'] | Tx = c.env.db) {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>, me = viewer(c), now = nowIso();
  const shipTo = d.to === 'workshop' ? 'workshop' as const : 'customer' as const;
  const carrierName = text(d.carrierName, 120), carrierPhone = text(d.carrierPhone, 40);
  let shipName = text(d.name, 180), shipAddress = text(d.address, 1000), shipPhone = text(d.phone, 40);
  if (shipTo === 'workshop') {
    if (!shipName) throw new AppError(400, 'Chọn hoặc nhập xưởng in nhận hàng.');
    const key = nameKey(shipName), [old] = await db.select().from(printingWorkshops).where(eq(printingWorkshops.nameKey, key)).limit(1);
    if (!old) await db.insert(printingWorkshops).values({ id: crypto.randomUUID(), name: shipName, nameKey: key, address: shipAddress, phone: shipPhone, createdAt: now, createdBy: me.id }).onConflictDoNothing();
    else if ((!old.address && shipAddress) || (!old.phone && shipPhone)) await db.update(printingWorkshops).set({ address: old.address || shipAddress, phone: old.phone || shipPhone }).where(eq(printingWorkshops.id, old.id));
  } else {
    shipName = shipName || order.customerName; shipAddress = shipAddress || order.address; shipPhone = shipPhone || [order.contact, order.phone].filter(Boolean).join(' · ');
  }
  if (carrierName) {
    const key = nameKey(carrierName), [old] = await db.select().from(shippingCarriers).where(eq(shippingCarriers.nameKey, key)).limit(1);
    if (!old) await db.insert(shippingCarriers).values({ id: crypto.randomUUID(), name: carrierName, nameKey: key, phone: carrierPhone, createdBy: me.id, createdAt: now }).onConflictDoNothing();
    else if (carrierPhone && carrierPhone !== old.phone) await db.update(shippingCarriers).set({ phone: carrierPhone }).where(eq(shippingCarriers.id, old.id));
  }
  return { shipTo, shipName, shipAddress, shipPhone, carrierName, carrierPhone };
}

/** Đơn đã lên lịch giao (có chuyến chưa huỷ) mới yêu cầu đóng gói / in phiếu đóng gói, phiếu giao hàng được. */
export async function hasDeliverySchedule(db: StaffEnv['db'] | Tx, orderId: string) {
  return (await db.select({ id: deliveries.id }).from(deliveries).where(and(eq(deliveries.orderId, orderId), ne(deliveries.status, 'cancelled'))).limit(1)).length > 0;
}
export const NO_SCHEDULE = 'Lên lịch giao trước rồi mới yêu cầu đóng gói / in phiếu đóng gói, phiếu giao hàng.';

/** SL thực khi kho đóng thiếu: đủ mọi dòng, mỗi dòng 0 < SL ≤ SL phiếu (tối đa 3 số lẻ), ít nhất một dòng thiếu. */
export function packingShortCounts(data:unknown,lines:{id:string;qty:number}[]){
  const v=data as Record<string,unknown>|null;
  if(!v||typeof v!=='object'||Array.isArray(v)||!lines.length||Object.keys(v).length!==lines.length)
    throw new AppError(400,'Nhập SL thực đã đóng cho từng dòng.','SHORT_COUNTS');
  const out=new Map<string,number>();
  for(const line of lines){
    const qty=v[line.id];
    if(typeof qty!=='number'||!Number.isFinite(qty)||qty<=0||qty>line.qty+1e-9||Math.abs(qty-Math.round(qty*1000)/1000)>1e-8)
      throw new AppError(400,'SL thực đã đóng phải lớn hơn 0 và không quá SL trên phiếu. Dòng không có hàng: nhờ Sale bỏ khỏi phiếu.','SHORT_COUNTS');
    out.set(line.id,Math.min(qty,line.qty));
  }
  if(lines.every(l=>out.get(l.id)===l.qty))throw new AppError(400,'Không có dòng nào thiếu. Xác nhận đóng đủ như bình thường.','SHORT_COUNTS');
  return out;
}

function cartonCheck(data:unknown,lines:{id:string;qty:number}[]){
  const v=data as Record<string,unknown>|null;
  const validDate=(date:unknown):date is string=>{
    if(typeof date!=='string'||!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(date))return false;
    const parsed=new Date(date+'T00:00:00Z');
    return Number.isFinite(parsed.valueOf())&&parsed.toISOString().slice(0,10)===date;
  };
  if(!v||!Number.isSafeInteger(v.total)||(v.total as number)<1)
    throw new AppError(400,'Nhập tay tổng số thùng bằng số nguyên dương.','CARTON_COUNT');
  if(!validDate(v.packingDate)||v.packingDate>vietnamDate().iso)
    throw new AppError(400,'Chọn ngày đóng gói thực tế, không sau hôm nay.','PACKING_DATE');
  const dates=v.printedDates as Record<string,unknown>;
  if(!dates||typeof dates!=='object'||Array.isArray(dates)||!lines.length||Object.keys(dates).length!==lines.length||
    lines.some(line=>!Object.hasOwn(dates,line.id)||!validDate(dates[line.id])))
    throw new AppError(400,'Nhập đúng ngày in trên thùng cho từng dòng sản phẩm.','CARTON_DATE');
  if(v.countConfirmed!==true||v.dateConfirmed!==true)
    throw new AppError(400,'Cần xác nhận đã kiểm đếm đủ số thùng và kiểm tra ngày in trên thùng.','CARTON_CONFIRM');
  return {total:v.total,packingDate:v.packingDate,printedDates:dates,countConfirmed:true,dateConfirmed:true,
    quantities:Object.fromEntries(lines.map(l=>[l.id,l.qty]))};
}

export function registerPackingRoutes(router: Router<StaffEnv>, options: {
  checkEarlyIssue:(tx:Tx,slipId:string,orderId:string,warehouse:string|null)=>Promise<string[]|undefined>;
  earlyChoices: (db:StaffEnv['db']|Tx, member:SessionState['member'], skus:string[], orderId:string, locks?:string[], warnings?:Map<string,string>, progress?:Map<string,{ticket:string;qty:number;received:number}[]>,quick?:QuickPickup[]) =>
    Promise<{id:string;ticket:string;purchase:string;pickupDate:string;sku:string;lineId:string;qty:number;fingerprint:string;binding:Record<string,unknown>}[]>;
  supplierChoices: (db: StaffEnv['db']) => Promise<{ id: string; name: string }[]>;
}) {
  async function warehouseBudget(db:StaffEnv['db']|Tx,warehouseId:string,orderId:string,skus:string[],dedicated:Map<string,number>){
    if(!skus.length)return [];
    const stock=await readCatalogStock(db,skus);
    const {reserved,plans,ownHolds}=await plannedBudget(db,skus,warehouseId,orderId);
    return skus.map(sku=>{
      const onHand=stock.find(s=>s.sku===sku&&s.warehouseId===warehouseId)?.quantity??0;
      const reservedOther=reserved.get(sku)??0;
      const own=plans.find(p=>p.sku===sku && p.orderId===orderId && p.warehouseId===warehouseId);
      for(const h of ownHolds)if(h.sku===sku)
        dedicated.set(h.lineId,Math.max(0,h.qty-(own?.regular.get(h.lineId)??0)));
      const planned=own?own.qty+own.pickup:0;
      return {sku,warehouseId,onHand,reservedOther,available:Math.max(0,onHand-reservedOther-planned)};
    });
  }
  // Only the configured store base is public to signed-in staff. No order identifiers.
  router.get('/packing-qr-config', c => {
    const base = (c.env.sapoAdminBase || DEFAULT_SAPO_BASE).replace(/\/+$/, '');
    return json({ sapoBase: /^https:\/\/[a-z0-9.-]+\/admin$/i.test(base) ? base : null });
  }, 'self');

  /** Danh sách nhà xe (chọn nhanh khi lập phiếu giao). */
  router.get('/shipping-carriers', async c => json({ carriers: await c.env.db.select({ name: shippingCarriers.name, phone: shippingCarriers.phone }).from(shippingCarriers).orderBy(asc(shippingCarriers.name)) }), 'business');

  /** Phiếu đóng gói của đơn + số lượng còn lại chưa đưa vào phiếu của từng dòng (cho hộp "Yêu cầu đóng gói"). */
  router.get('/orders/:id/packing', async c => {
    const db = c.env.db, order = await loadOrder(c, c.params.id!);
    const [slips, lines, allocated, schedules, supplierChoices] = await Promise.all([
      db.select().from(packingSlips).where(eq(packingSlips.orderId, order.id)).orderBy(asc(packingSlips.createdAt)),
      db.select().from(salesOrderLines).where(eq(salesOrderLines.orderId, order.id)).orderBy(asc(salesOrderLines.lineNo)),
      allocatedByLine(db, order.id),
      packingSchedules(db,order.id),
      options.supplierChoices(db),
    ]);
    const ids = slips.map(s => s.id);
    const [slipLines, photos, cartons] = await Promise.all([
      ids.length ? db.select(getTableColumns(packingSlipLines)).from(packingSlipLines)
        .innerJoin(salesOrderLines, eq(salesOrderLines.id, packingSlipLines.orderLineId))
        .where(inArray(packingSlipLines.slipId, ids))
        .orderBy(asc(packingSlipLines.slipId), asc(salesOrderLines.lineNo), asc(packingSlipLines.id)) : [],
      ids.length ? db.select({ slipId: packingSlipPhotos.slipId, n: sql<number>`count(*)` }).from(packingSlipPhotos).where(inArray(packingSlipPhotos.slipId, ids)).groupBy(packingSlipPhotos.slipId) : [],
      lines.some(l => l.sku) ? db.select({ sku: products.sku, perCarton: products.perCarton, cartonWeight: products.cartonWeight, cartonLength: products.cartonLength,
        cartonWidth: products.cartonWidth, cartonHeight: products.cartonHeight }).from(products).where(inArray(products.sku, [...new Set(lines.map(l => l.sku).filter(Boolean))])) : [],
    ]);
    // New CRM orders have not issued at approval. Use the selected physical warehouse
    // and exclude this order's reservation, without consuming holds for other orders.
    const soldAtApproval=order.channel==='crm'&&!!order.warehouseId&&await saleMovesPosted(db,order.id);
    const dedicated=new Map<string,number>();
    let stockAvailability:null|{sku:string;warehouseId:string;onHand:number;reservedOther:number;available:number}[]=null;
    if(order.channel==='crm'&&order.warehouseId&&!soldAtApproval&&!(await hiddenStockWarehouses(db,viewer(c))).has(order.warehouseId)){
      const skus=[...new Set(lines.map(l=>l.sku).filter(Boolean))];
      stockAvailability=await warehouseBudget(db,order.warehouseId,order.id,skus,dedicated);
    }
    const demand=c.url.searchParams.get('early')==='1' && order.channel==='crm' && order.stockMode!=='untracked'
      ? await lineDemand(db,order.id) : null;
    const warnings=new Map<string,string>();
    const progress=new Map<string,{ticket:string;qty:number;received:number}[]>();
    const quick:QuickPickup[]=[];
    const early = demand
      ? await options.earlyChoices(db,viewer(c),[...new Set(lines.map(l=>l.sku).filter(Boolean))],order.id,undefined,warnings,progress,quick) : [];
    return json({
      slips: slips.map(s => ({ ...s, sourceLabel: PACKING_SOURCE_LABEL[s.source], photoCount: Number(photos.find(p => p.slipId === s.id)?.n ?? 0),
        lines: slipLines.filter(l => l.slipId === s.id).map(l => ({ ...l, suggestion: packingSuggestion(l.qty, l.unit, { perCarton: l.perCarton, cartonWeight: l.cartonWeight }).text })) })),
      // suggestion / cartonSize / weight: cho bản in phiếu đóng gói cả đơn (chưa chia phiếu).
      lines: lines.map(l => { const packed = allocated.get(l.id) ?? 0, c = cartons.find(x => x.sku === l.sku), s = packingSuggestion(l.qty, l.unit, c);
        const budget=order.lineInventory&&l.inventoryPolicy!=='managed'?undefined:demand?.forLine(l);
        const candidates=l.inventoryPolicy&&l.inventoryPolicy!=='managed'?[]:early.filter(a=>a.sku===l.sku && (!a.lineId||a.lineId===l.id));
        const room=budget?.toAdd??0;
        return { ...(dedicated.get(l.id)?{heldForLine:dedicated.get(l.id)}:{}), ...(progress.has(l.id)?{pickupProgress:progress.get(l.id)}:{}), ...(warnings.has(l.id)?{earlyWarning:warnings.get(l.id)}:{}), ...(budget?.open?{packRoom:budget.toPack,pendingSource:budget.open}:{}),
          quickPickups:budget && quick.length ? quickOffers(l,order.revision,lines.filter(y=>y.sku===l.sku).length===1,budget,candidates,quick) : [],
          blockedEarly:candidates.filter(a=>a.lineId===l.id && a.qty>room+EPS).map(a=>({ticket:a.ticket,qty:a.qty})),
          ...(budget && candidates.length?{sourceRoom:room}:{}),
          early:candidates.filter(a=>a.qty<=room+EPS || (!a.lineId && room===l.qty))
            .map(({lineId,binding,...a})=>({...a,linked:!!lineId})),
          inventoryPolicy:l.inventoryPolicy,id: l.id, sku: l.sku, name: l.name, unit: l.unit, qty: l.qty, delivered: l.deliveredQty, packed, left: Math.max(0, Math.round((l.qty - packed) * 1000) / 1000),
          perCarton: c?.perCarton ?? null, cartonWeight: c?.cartonWeight ?? null, suggestion: s.text, cartonSize: s.cartonSize, weight: s.weight }; }),
      supplierChoices, schedules, scheduled: await hasDeliverySchedule(db, order.id),
      canRequest: !['cancelled', 'draft', 'delivered'].includes(order.status),
      // Đơn CRM đã trừ kho bán lúc duyệt: hộp yêu cầu đóng gói tính tồn = tồn kho bán + phần đơn này đã trừ mà chưa đóng (không báo thiếu giả).
      soldWarehouseId: soldAtApproval ? order.warehouseId : null,
      stockAvailability,
      // Hộp "Yêu cầu đóng gói - Giao hàng": có phí in → mặc định giao về xưởng in; không thì giao thẳng cho khách.
      delivery: { hasPrintFee: await hasPrintFee(db, order.quoteId), customer: { name: order.customerName, address: order.address, ...orderRecipient(order), phone: orderRecipient(order).receiverPhone },
        workshops: await workshopList(db), carriers: await db.select({ name: shippingCarriers.name, phone: shippingCarriers.phone }).from(shippingCarriers).orderBy(asc(shippingCarriers.name)) },
    });
  }, 'business');

  /**
   * Lập phiếu đóng gói: `allocations` = [{orderLineId, qty, source, sourceNote}] – mỗi (nguồn, ghi chú nguồn) thành một phiếu nháp.
   * Tổng số lượng mỗi dòng không vượt phần chưa đưa vào phiếu.
   */
  router.post('/orders/:id/packing', async c => {
    const body = await readJson(c.req, 64_000), me = viewer(c), order = await loadOrder(c, c.params.id!);
    if (order.status === 'cancelled' || order.status === 'draft') throw new AppError(409, 'Đơn chưa xác nhận hoặc đã huỷ, chưa yêu cầu đóng gói được.');
    if (body.existingTrip !== undefined && (body.schedule !== undefined || !body.existingTrip || typeof body.existingTrip!=='object' || Array.isArray(body.existingTrip)))
      throw new AppError(400,'Chỉ chọn một chuyến có sẵn hoặc tạo lịch giao mới.');
    if (body.schedule !== undefined && (!body.schedule || typeof body.schedule !== 'object' || Array.isArray(body.schedule))) throw new AppError(400, 'Lịch giao hàng không hợp lệ.');
    if (body.sendToWarehouse !== undefined && typeof body.sendToWarehouse !== 'boolean') throw new AppError(400, 'Lựa chọn gửi kho không hợp lệ.');
    if (!body.schedule && !await hasDeliverySchedule(c.env.db, order.id)) throw new AppError(409, NO_SCHEDULE, 'NO_DELIVERY_SCHEDULE');
    if (!Array.isArray(body.allocations) || !body.allocations.length || body.allocations.length > 500) throw new AppError(400, 'Chưa có dòng hàng nào để đóng gói.');
    const lines = await c.env.db.select().from(salesOrderLines).where(eq(salesOrderLines.orderId, order.id));
    const allocated = await allocatedByLine(c.env.db, order.id);
    const want = new Map<string, number>();
    const items = (body.allocations as unknown[]).map(a => {
      const x = (a && typeof a === 'object' ? a : {}) as Record<string, unknown>, line = lines.find(l => l.id === x.orderLineId), qty = Number(x.qty);
      if (!line) throw new AppError(400, 'Dòng hàng không thuộc đơn này.');
      if (!Number.isFinite(qty) || qty <= 0 || qty > 1e9) throw new AppError(400, `Số lượng của "${line.name}" không hợp lệ.`);
      if (!(PACKING_SOURCES as readonly string[]).includes(String(x.source))) throw new AppError(400, `Chọn nguồn hàng cho "${line.name}".`);
      if(saleFlowOf(order.posSnapshot)&&x.source!=='warehouse')throw new AppError(400,'Đơn trả trước xuất từ kho đã giữ của quầy.');
      const source = x.source as PackingSource, sourceNote = text(x.sourceNote, 200);
      if (source !== 'warehouse' && !sourceNote) throw new AppError(400, `Ghi rõ lấy "${line.name}" từ ${PACKING_SOURCE_LABEL[source].toLowerCase()} nào.`);
      want.set(line.id, (want.get(line.id) ?? 0) + qty);
      const earlyId=text(x.earlyId,128);
      if(earlyId && (source!=='warehouse'||order.channel!=='crm')) throw new AppError(400,'Nguồn chờ về không hợp lệ.');
      return { line, qty, source, sourceNote, earlyId, fingerprint:x.earlyFingerprint, binding:{} as Record<string,unknown> };
    });
    for (const [id, qty] of want) {
      const line = lines.find(l => l.id === id)!, left = line.qty - (allocated.get(id) ?? 0);
      if (qty > left + EPS) throw new AppError(400, `"${line.name}" chỉ còn ${left} ${line.unit} chưa đóng gói.`);
    }
    const skus = [...new Set(items.map(i => i.line.sku).filter(Boolean))];
    const cartons = skus.length ? await c.env.db.select({ sku: products.sku, perCarton: products.perCarton, cartonWeight: products.cartonWeight, cartonLength: products.cartonLength,
      cartonWidth: products.cartonWidth, cartonHeight: products.cartonHeight }).from(products).where(inArray(products.sku, skus)) : [];
    const groups = new Map<string, typeof items>();
    for (const i of items) { const k = i.earlyId ? 'early:'+i.earlyId : `${i.source}\u0000${i.sourceNote.toLowerCase()}`; groups.set(k, [...(groups.get(k) ?? []), i]); }
    const today = vietnamDate().iso, now = nowIso(), note = text(body.note, 1000), created: { id: string; slipNo: string }[] = [];
    const earlyItems=items.filter(i=>i.earlyId);
    const sentToWarehouse = !earlyItems.length && body.sendToWarehouse === true && groups.size === 1;
    let existing: {id:string;version:string;plannedDate:string} | undefined;
    let deliveryId: string | null = null;
    await saleTransaction(c.env.db,order.lineInventory,async (tx,check) => {
      if(earlyItems.length)await tx.execute(sql`select pg_advisory_xact_lock(hashtext('supplier_order_sources'))`);
      if(order.channel==='crm')await tx.execute(sql`select pg_advisory_xact_lock(hashtext('stock_holds'))`);
      if(order.channel==='pos')await cashLock(tx);if(saleFlowOf(order.posSnapshot))await assertPosFlowFulfillable(tx,order.id);
      const [locked] = await tx.select().from(salesOrders).where(eq(salesOrders.id, order.id)).limit(1).for('update');
      if (locked) assertNoPendingGhnEdit(locked.posSnapshot);
      if (!locked || ['draft', 'cancelled', 'delivered'].includes(locked.status)) throw new AppError(409, 'Đơn chưa xác nhận, đã huỷ hoặc đã giao xong.');
      if(locked.lineInventory!==order.lineInventory||(locked.lineInventory&&locked.revision!==order.revision))throw new AppError(409,'Chế độ kho vừa đổi. Tải lại đơn.');
      await guardLegacy(tx,locked);
      const allocatedNow = await allocatedByLine(tx, order.id);
      const rows = tx.select().from(salesOrderLines).where(eq(salesOrderLines.orderId, order.id));
      const freshLines = await (locked.lineInventory?rows.for('update'):rows);
      for (const [id, qty] of want) {
        const line = freshLines.find(l => l.id === id);
        if(locked.lineInventory&&items.some(i=>i.line.id===id&&(i.line.sku!==line?.sku||!sameSaleUnit(i.line.unit,line.unit))))
          throw new AppError(409,'Mã hoặc đơn vị vừa thay đổi. Nhờ Manager đối chiếu.','LINE_REVIEW');
        if (!line || qty > line.qty - (allocatedNow.get(id) ?? 0) + EPS) throw new AppError(409, 'Số lượng đóng gói vừa thay đổi. Tải lại đơn rồi thử lại.');
      }
      if(locked.lineInventory){
        const ids=await check(freshLines,locked.quoteId);
        if(earlyItems.some(i=>!ids.has(i.line.id)))throw new AppError(409,'Dòng không quản lý tồn không dùng nguồn chờ về.');
      }
      if(locked.channel==='crm' && locked.stockMode!=='untracked'){
        const demand=await lineDemand(tx,order.id);
        for(const [id,qty] of want){
          const line=freshLines.find(l=>l.id===id)!;
          const budget=demand.forLine(line);
          const incoming=earlyItems.filter(i=>i.line.id===id).reduce((n,i)=>n+i.qty,0);
          if(incoming>budget.toAdd+EPS || ((budget.open || budget.early || incoming) && qty>budget.toPack+EPS))
            throw new AppError(409,`Dòng ${line.name} chỉ còn ${budget.toAdd} ${line.unit} chưa có nguồn. Kiểm tra phân bổ và lượng giữ trước khi chọn lại.`,'SOURCE_OVER_NEED');
        }
      }
      if(earlyItems.length) {
        const ids=earlyItems.map(i=>i.earlyId);
        const choices=await options.earlyChoices(tx,me,skus,locked.id,ids);
        for(const item of earlyItems){
          const a=choices.find(x=>x.id===item.earlyId);
          const current=freshLines.find(l=>l.id===item.line.id);
          if(!a || !current || item.fingerprint!==a.fingerprint || locked.stockMode==='untracked' || current.sku!==a.sku || item.line.sku!==a.sku ||
            (a.lineId && a.lineId!==item.line.id) || a.qty!==item.qty || new Set(ids).size!==ids.length ||
            item.sourceNote!=='Chờ về · '+a.ticket+' · '+a.purchase)
            throw new AppError(409,'Phiếu xin giao trước đã thay đổi, đã dùng hoặc không đúng dòng. Tải lại đơn để kiểm tra.');
          item.binding=a.binding;
        }
      }
      if(locked.channel==='crm'&&locked.stockMode!=='untracked'&&locked.warehouseId){
        if(locked.warehouseId!==order.warehouseId||locked.stockMode!==order.stockMode ||
          (await hiddenStockWarehouses(tx,me)).has(locked.warehouseId))
          throw new AppError(409,'Kiểm tra lại kho xuất và quyền truy cập.');
        const wanted=new Map<string,number>();
        for(const i of items){
          const current=freshLines.find(l=>l.id===i.line.id)!;
          if(locked.lineInventory&&current.inventoryPolicy==='untracked')continue;
          const sku=current.sku;
          if(sku!==i.line.sku)throw new AppError(409,'Mã hàng đã thay đổi. Tải lại đơn.');
          if(sku && !i.earlyId && i.source==='warehouse')wanted.set(sku,(wanted.get(sku)??0)+i.qty);
        }
        if(wanted.size){
          await lockLedger(tx);
          if(!await saleMovesPosted(tx,locked.id)){
            const dedicated=new Map<string,number>();
            for(const b of await warehouseBudget(tx,locked.warehouseId,locked.id,[...wanted.keys()],dedicated)){
              const qty=wanted.get(b.sku)!;
              let protectedQty=0;
              for(const line of freshLines)if(line.sku===b.sku){
                const used=items.filter(i=>i.line.id===line.id && !i.earlyId && i.source==='warehouse').reduce((n,i)=>n+i.qty,0);
                protectedQty+=Math.max(0,(dedicated.get(line.id)??0)-used);
              }
              if(protectedQty>EPS && qty+protectedQty>b.available+EPS)
                throw new AppError(409,`Mã ${b.sku} đã giữ riêng ${protectedQty} cho dòng khác. Thiếu ${Number((qty+protectedQty-b.available).toFixed(3))}. Giảm lượng lấy hoặc kiểm tra phân bổ trước khi lập phiếu.`,'PACKING_LINE_HELD');
              if(qty>b.available+EPS)throw new AppError(409,
                `Mã ${b.sku} dùng chung kho. Còn ${b.available}, cần ${qty}, thiếu ${Number((qty-b.available).toFixed(6))}. Mở lại phiếu để chọn nguồn khác hoặc giảm lượng đóng.`,'PACKING_STOCK_SHORT');
            }
          }
        }
      }
      if (body.schedule) {
        const schedule = body.schedule as Record<string, unknown>;
        const made = await createScheduledDelivery(tx, order.id, { ...schedule, lines: [...want].map(([orderLineId, qty]) => ({ orderLineId, qty })) }, me.id);
        deliveryId = made.id;
      } else if (!await hasDeliverySchedule(tx, order.id)) throw new AppError(409, NO_SCHEDULE, 'NO_DELIVERY_SCHEDULE');
      const ship = await readDelivery(c, body.delivery, order, tx);
      const selected = body.existingTrip as Record<string,unknown> | undefined;
      if (selected && (locked.channel!=='crm' || ship.shipTo!=='customer'))
        throw new AppError(400,'Chuyến đã chọn không phù hợp đích giao.');
      if (!body.schedule && locked.channel==='crm' && ship.shipTo==='customer') {
        // Validate the total across groups too: sourceNote can split one warehouse into several slips.
        const need = new Map<string,number>();
        for (const row of items) {
          if (row.source==='warehouse' && !row.earlyId)
            need.set(row.line.id,(need.get(row.line.id)??0)+row.qty);
        }
        // Older clients can still stage a mixed-source draft. The send endpoint checks it again.
        if ((need.size>1 && sentToWarehouse) || selected)
          existing=await checkPackingTrip(tx,order.id,text(selected?.id),need,selected?.version);
      }
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'packing-number:' + today}))`);
      const used = (await tx.select({ n: packingSlips.slipNo }).from(packingSlips).where(or(...documentNumberPatterns('DG', today).map(pattern => sql`${packingSlips.slipNo} LIKE ${pattern}`)))).map(r => r.n);
      // Keep the exact schedule version for deferred sends, including a newly created trip.
      const [createdTrip] = deliveryId && !sentToWarehouse && locked.channel==='crm' && ship.shipTo==='customer'
        ? await tx.select({version:deliveries.updatedAt,plannedDate:deliveries.plannedDate}).from(deliveries).where(eq(deliveries.id,deliveryId)) : [];
      for (const group of groups.values()) {
        const id = crypto.randomUUID(), slipNo = nextDocNo('DG', today, [...used, ...created.map(x => x.slipNo)]);
        const rows = group.map(i => { const s = packingSuggestion(i.qty, i.line.unit, cartons.find(x => x.sku === i.line.sku));
          return { id: crypto.randomUUID(), slipId: id, orderLineId: i.line.id, sku: i.line.sku, name: i.line.name, unit: i.line.unit, qty: i.qty,
            perCarton: s.perCarton, cartonWeight: s.cartonWeight, cartonSize: s.cartonSize, weight: s.weight }; });
        const weights = rows.map(r => r.weight);
        await tx.insert(packingSlips).values({ id, slipNo, orderId: order.id, planSource:group[0]!.earlyId?'incoming':null, source: group[0]!.source, sourceNote: group[0]!.sourceNote, status: sentToWarehouse ? 'sent' : 'draft', sentAt: sentToWarehouse ? now : null, sentBy: sentToWarehouse ? me.id : null, note, ...ship,
          totalQty: rows.reduce((s, r) => s + r.qty, 0), totalWeight: weights.every(w => w !== null) ? Math.round(weights.reduce((s, w) => s + w!, 0) * 10) / 10 : null,
          createdBy: me.id, createdAt: now, updatedAt: now });
        await tx.insert(packingSlipLines).values(rows);
        const first=group[0]!;
        if(first.earlyId){
          const snapshot={...first.binding,orderId:order.id,orderLineId:first.line.id,qty:first.qty,slipNo};
          await tx.insert(slipSources).values({slipId:id,allocationId:first.earlyId,orderLineId:first.line.id,
            poLineId:String(first.binding!.poLine),receivedBefore:Number(first.binding!.receivedBefore),
            qty:first.qty,createdBy:me.id,createdAt:now,snapshot:JSON.stringify(snapshot)});
        }
        if(group[0]!.earlyId) await tx.insert(auditLogs).values({id,actorId:me.id,module:'sales',action:'packing-early-plan',
          entityType:'purchase-early-allocations',entityId:group[0]!.earlyId,data:JSON.stringify({...group[0]!.binding,orderId:order.id,orderLineId:group[0]!.line.id,qty:group[0]!.qty,slipNo}),createdAt:now});
        const tripId = deliveryId ?? (group[0]!.source==='warehouse' && !group[0]!.earlyId ? existing?.id : null);
        if (tripId && ship.shipTo==='customer') await bindPackingTrip(tx,me.id,id,tripId,now,createdTrip ?? existing);
        created.push({ id, slipNo });
      }
      if(locked.lineInventory&&deliveryId&&body.schedule)
        await writeDeliveryDate(tx,c,locked,(body.schedule as Record<string,unknown>).plannedDate as string);
    });
    if (deliveryId && body.schedule) await setExpectedDeliveryDate(c, order, (body.schedule as Record<string, unknown>).plannedDate as string,order.lineInventory);
    if (sentToWarehouse) for (const slip of created) await notifyWarehouse(c, 'Kho: yêu cầu đóng gói', `${slip.slipNo} · ${order.customerName}`, `/index.html#/packing/${slip.id}`);
    return json({ slips: created, sentToWarehouse, deliveryId }, 201);
  }, 'business');

  /** Chi tiết phiếu (trang #/packing/<id>): kho xem để đóng hàng; kèm ảnh xác nhận. */
  router.get('/deliveries/:id/packing', async c => {
    const db = c.env.db, trip = await calendarTrip(db,viewer(c),c.params.id!);
    const slips = await db.select().from(packingSlips).where(and(eq(packingSlips.orderId,trip.orderId),
      inArray(packingSlips.status,['sent','packed']))).orderBy(asc(packingSlips.slipNo));
    const lines = slips.length ? await db.select().from(packingSlipLines).where(inArray(packingSlipLines.slipId,slips.map(s=>s.id))) : [];
    return json({orderId:trip.orderId,date:trip.date,version:trip.version,slips:slips.flatMap(s=>{
      const items = lines.filter(l=>l.slipId===s.id);
      return trip.fits(s,items) ? [{id:s.id,revision:s.revision,slipNo:s.slipNo,status:s.status,
        source:PACKING_SOURCE_LABEL[s.source],plannedDate:s.plannedDeliveryDate,
        items:items.map(({name,qty,unit})=>({name,qty,unit}))}] : [];
    })});
  }, 'business');

  router.get('/packing/:id', async c => {
    const m = viewer(c), { slip, order } = await loadSlip(c, c.params.id!);
    const [lines, photos, people, contracts] = await Promise.all([
      c.env.db.select(getTableColumns(packingSlipLines)).from(packingSlipLines)
        .innerJoin(salesOrderLines, eq(salesOrderLines.id, packingSlipLines.orderLineId))
        .where(eq(packingSlipLines.slipId, slip.id))
        .orderBy(asc(salesOrderLines.lineNo), asc(packingSlipLines.id)),
      c.env.db.select({ id: packingSlipPhotos.id, dataUrl: packingSlipPhotos.dataUrl, createdAt: packingSlipPhotos.createdAt }).from(packingSlipPhotos).where(eq(packingSlipPhotos.slipId, slip.id)).orderBy(asc(packingSlipPhotos.createdAt)),
      c.env.db.select({ id: employees.id, name: employees.name }).from(employees).where(inArray(employees.id, [slip.createdBy, slip.sentBy, slip.packedBy].filter((x): x is string => !!x))),
      c.env.db.select({ contractNo: salesContracts.contractNo, legalEntity: salesContracts.legalEntity }).from(salesContracts).where(eq(salesContracts.orderId, order.id)).limit(1),
    ]);
    const [cust] = order.customerId ? await c.env.db.select({ code: customers.customerCode }).from(customers).where(eq(customers.id, order.customerId)).limit(1) : [];
    // Mã vạch theo SKU cho bước quét Lấy hàng: một truy vấn IN cho mọi dòng (chỉ đọc).
    const lineSkus = [...new Set(lines.map(l => l.sku.trim()).filter(Boolean))];
    const barcodeRows = lineSkus.length ? await c.env.db.select({ sku: productBarcodes.sku, barcode: productBarcodes.barcode }).from(productBarcodes)
      .where(inArray(productBarcodes.sku, lineSkus)).orderBy(asc(productBarcodes.barcode)) : [];
    const barcodesBySku = new Map<string, string[]>();
    for (const b of barcodeRows) {
      const code = b.barcode?.trim();
      if (!code) continue;
      const list = barcodesBySku.get(b.sku) ?? barcodesBySku.set(b.sku, []).get(b.sku)!;
      if (!list.includes(code)) list.push(code);
    }
    const name = (id: string | null) => (id ? people.find(p => p.id === id)?.name ?? '' : '');
    const manage = await canManageOrder(c, order.id);
    // HĐKT dùng kho bán của đơn liên kết, đúng như ràng buộc ở /confirm.
    const tracked=order.lineInventory?managedIds(await c.env.db.select().from(salesOrderLines).where(eq(salesOrderLines.orderId,order.id))):null;
    const requiresWarehouseIssue = tracked?lines.some(l=>tracked.has(l.orderLineId)):order.stockMode !== 'untracked' && (slip.source === 'warehouse' || lines.some(l => l.sku.trim()));
    const fixedId = requiresWarehouseIssue && canConfirm(m, slip.status) && order.channel === 'crm' ? order.warehouseId : null;
    const [issueWarehouse] = fixedId && !(await hiddenStockWarehouses(c.env.db, m)).has(fixedId)
      ? await c.env.db.select({ id: warehouses.id, name: warehouses.name }).from(warehouses)
        .where(and(eq(warehouses.id, fixedId), eq(warehouses.kind, 'stock'), eq(warehouses.active, true))).limit(1)
      : [];
    const [check]=slip.packedAt ? await c.env.db.select({data:auditLogs.data}).from(auditLogs)
      .where(and(eq(auditLogs.entityType,'packing_slips'),eq(auditLogs.entityId,slip.id),eq(auditLogs.action,'carton_check'))).limit(1) : [];
    return json({
      cartonCheck:check?JSON.parse(check.data):null,
      slip: { ...slip, sourceLabel: PACKING_SOURCE_LABEL[slip.source], createdByName: name(slip.createdBy), sentByName: name(slip.sentBy), packedByName: name(slip.packedBy) },
      lines: lines.map(l => ({ ...l, ...(tracked?{inventoryPolicy:tracked.has(l.orderLineId)?'managed':'untracked'}:{}), barcodes: barcodesBySku.get(l.sku.trim()) ?? [], suggestion: packingSuggestion(l.qty, l.unit, { perCarton: l.perCarton, cartonWeight: l.cartonWeight }).text })), photos,
      // Kho không xem được đơn: chỉ đưa thông tin cần để đóng & giao.
      order: { id: order.id, orderNo: order.orderNo,
        ...(manage && order.sapoOrderId ? {sapoOrderUrl: (c.env.sapoAdminBase || DEFAULT_SAPO_BASE).replace(/\/+$/, '') + '/orders/' + encodeURIComponent(order.sapoOrderId)} : {}),
        contractNo: contracts[0]?.contractNo ?? '', legalEntity: contracts[0]?.legalEntity ?? null, quoteType: order.quoteType, customerName: order.customerName, contact: order.contact, phone: order.phone, receiverName: order.receiverName, receiverPhone: order.receiverPhone, email: order.email, address: order.address,
        taxCode: order.taxCode, customerCode: cust?.code ?? '', note: order.note, expectedDeliveryDate: order.expectedDeliveryDate, stockMode: order.stockMode },
      requiresWarehouseIssue,
      ...(fixedId ? { fixedIssueWarehouse: issueWarehouse ?? null } : {}),
      canCancelPacked: m.role==='manager'&&slip.status==='packed'&&order.channel==='crm'&&!['draft','cancelled','delivered'].includes(order.status)&&order.invoiceStatus!=='issued'&&slip.planSource!=='incoming',
      canAdjustQuantities: m.role==='manager'&&slip.status==='packed'&&order.channel==='crm'&&!['draft','cancelled'].includes(order.status),
      canOpenOrder: manage, canSend: manage && slip.status === 'draft', canCancel: manage && (slip.status === 'draft' || slip.status === 'sent'), canConfirm: canConfirm(m, slip.status),
    });
  }, 'business');

  /**
   * Danh sách phiếu: nhóm Kho / Manager thấy mọi phiếu (mặc định phiếu chờ đóng); nhân viên khác thấy phiếu của đơn mình xem được
   * (dùng cho nút gửi phiếu trong tin nhắn). `status=all` = mọi trạng thái; `q` tìm số phiếu / số đơn / khách;
   * `source` lọc nguồn hàng; `from` / `to` (YYYY-MM-DD) lọc ngày giao dự kiến của đơn.
   */
  router.get('/packing', async c => {
    const m = viewer(c), all = isPacker(m), p = c.url.searchParams;
    const status = p.get('status') || (all ? 'sent' : 'all');
    const source = p.get('source') || '', from = p.get('from') || '', to = p.get('to') || '', DAY = /^\d{4}-\d{2}-\d{2}$/;
    if (source && !(PACKING_SOURCES as readonly string[]).includes(source)) throw new AppError(400, 'Nguồn hàng không hợp lệ.');
    if ((from && !DAY.test(from)) || (to && !DAY.test(to)) || (from && to && from > to)) throw new AppError(400, 'Khoảng ngày giao không hợp lệ.');
    // Dọn phiếu còn treo của đơn đã giao (kể cả dữ liệu cũ trước khi có tự hoàn tất).
    if (all) await closeSlipsOfDeliveredOrders(c.env.db);
    const rows = await c.env.db.select({ slip: packingSlips, orderNo: salesOrders.orderNo, contractNo: salesContracts.contractNo, customerName: salesOrders.customerName, expectedDeliveryDate: salesOrders.expectedDeliveryDate })
      .from(packingSlips).innerJoin(salesOrders, eq(salesOrders.id, packingSlips.orderId)).leftJoin(salesContracts, eq(salesContracts.orderId, packingSlips.orderId))
      .where(and(posOrderStoreScope(m),all ? undefined : orderScopeFor(m),
        (PACKING_STATUSES as readonly string[]).includes(status) ? eq(packingSlips.status, status as typeof PACKING_STATUSES[number]) : undefined,
        source ? eq(packingSlips.source, source as PackingSource) : undefined,
        from ? gte(salesOrders.expectedDeliveryDate, from) : undefined, to ? lte(salesOrders.expectedDeliveryDate, to) : undefined,
        matchAllWords(foldSql(packingSlips.slipNo, salesOrders.orderNo, salesContracts.contractNo, salesOrders.customerName), p.get('q'))))
      .orderBy(...rankFirst(searchRank([packingSlips.slipNo, salesOrders.orderNo, salesContracts.contractNo], salesOrders.customerName, p.get('q'))), desc(packingSlips.createdAt), desc(packingSlips.id)).limit(200);
    return json({ slips: rows.map(r => ({ ...r.slip, sourceLabel: PACKING_SOURCE_LABEL[r.slip.source], orderNo: r.orderNo, contractNo: r.contractNo ?? null, customerName: r.customerName, expectedDeliveryDate: r.expectedDeliveryDate })) });
  }, 'business');

  /** Gửi phiếu nháp cho kho → việc "Đóng gói" cho nhóm Kho (tự sinh) + thông báo. */
  router.post('/packing/:id/send', async c => {
    const { slip, order } = await loadSlip(c, c.params.id!);
    if (!(await canManageOrder(c, order.id))) throw new AppError(403, 'Chỉ nhân viên phụ trách đơn hoặc Manager gửi được phiếu.');
    if (slip.status !== 'draft') throw new AppError(409, 'Phiếu đã gửi kho hoặc đã huỷ.');
    const now = nowIso();
    await c.env.db.transaction(async tx=>{
      if(order.channel==='pos')await cashLock(tx);if(saleFlowOf(order.posSnapshot))await assertPosFlowFulfillable(tx,order.id);
      const [freshOrder] = await tx.select({status:salesOrders.status}).from(salesOrders).where(eq(salesOrders.id,order.id)).for('update');
      if (!freshOrder || ['draft','cancelled','delivered'].includes(freshOrder.status)) throw new AppError(409,'Duyệt đơn trước khi gửi phiếu đóng gói.');
      await ensurePackingSchedule(tx,order.id,viewer(c).id);
      if (order.channel==='crm') {
        const [draft]=await tx.select().from(packingSlips).where(eq(packingSlips.id,slip.id)).for('update');
        if (!draft || draft.status!=='draft' || draft.revision!==slip.revision || draft.orderId!==order.id)
          throw new AppError(409,'Phiếu vừa thay đổi. Mở lại phiếu trước khi gửi.');
        if (draft.shipTo==='customer') {
          const binding=(await packingBindings(tx,order.id)).get(draft.id);
          const rows=await tx.select().from(packingSlipLines).where(eq(packingSlipLines.slipId,draft.id)).for('share');
          const need=new Map<string,number>();
          for (const r of rows) need.set(r.orderLineId,(need.get(r.orderLineId)??0)+r.qty);
          if (binding) {
            // A cancelled trip must never fall back to another active trip, even for one line.
            await checkPackingTrip(tx,order.id,binding.deliveryId,need,binding.version,draft,binding.plannedDate);
          } else if (need.size>1 && draft.source==='warehouse' && draft.planSource!=='incoming') {
            const trips=await packingSchedules(tx,order.id,undefined,draft.id);
            const matches=trips.filter(t=>(!draft.plannedDeliveryDate || draft.plannedDeliveryDate===t.plannedDate) && fitsPackingTrip(t.room,need));
            if (matches.length!==1) throw new AppError(409,'Phiếu chưa gắn được với một chuyến duy nhất. Kiểm tra lịch giao trước khi gửi kho.');
            const trip=await checkPackingTrip(tx,order.id,matches[0]!.id,need,matches[0]!.version,draft);
            await bindPackingTrip(tx,viewer(c).id,draft.id,trip.id,now,trip);
          }
        }
      }
      if (!await hasDeliverySchedule(tx,order.id)) throw new AppError(409,NO_SCHEDULE,'NO_DELIVERY_SCHEDULE');
      const changed=await tx.update(packingSlips).set({ status: 'sent', sentAt: now, sentBy: viewer(c).id, updatedAt: now, revision: sql`${packingSlips.revision} + 1` })
        .where(and(eq(packingSlips.id, slip.id), eq(packingSlips.status, 'draft'))).returning({id:packingSlips.id});
      if(!changed.length)throw new AppError(409,'Phiếu vừa thay đổi. Mở lại phiếu trước khi gửi.');
    });
    await notifyWarehouse(c, 'Kho: yêu cầu đóng gói', `${slip.slipNo} · ${order.customerName} (${PACKING_SOURCE_LABEL[slip.source]}${slip.sourceNote ? ': ' + slip.sourceNote : ''})`, `/index.html#/packing/${slip.id}`);
    return json({ ok: true });
  }, 'business');

  router.post('/packing/:id/cancel', async c => {
    const { slip, order } = await loadSlip(c, c.params.id!);
    if (!(await canManageOrder(c, order.id))) throw new AppError(403, 'Chỉ nhân viên phụ trách đơn hoặc Manager huỷ được phiếu.');
    if (slip.status !== 'draft' && slip.status !== 'sent') throw new AppError(409, 'Phiếu đã đóng hàng hoặc đã huỷ, không huỷ được.');
    await c.env.db.transaction(async tx=>{
      // Same exclusive source gate as receipt creation/reversal, before holds and ledger.
      if(slip.planSource==='incoming')await tx.execute(sql`select pg_advisory_xact_lock(hashtext('supplier_order_sources'))`);
      if(order.channel==='pos')await cashLock(tx);
      await tx.select({id:salesOrders.id}).from(salesOrders).where(eq(salesOrders.id,order.id)).for('update');
      const changed=await tx.update(packingSlips).set({status:'cancelled',updatedAt:nowIso(),revision:sql`${packingSlips.revision}+1`})
        .where(and(eq(packingSlips.id,slip.id),inArray(packingSlips.status,['draft','sent']))).returning({id:packingSlips.id});
      if(!changed.length)throw new AppError(409,'Phiếu đã đóng hàng hoặc vừa thay đổi, không huỷ được.');
    });
    return json({ ok: true });
  }, 'business');

  router.post('/packing/:id/cancel-packed',async c=>{
    if(viewer(c).role!=='manager')throw new AppError(403,'Chỉ Manager được huỷ phiếu đã đóng.');
    const {slip,order}=await loadSlip(c,c.params.id!);
    return json(await adjustPackedQuantities(c,slip.id,order.id,await readJson(c.req,64000),true));
  },'business');

  router.post('/packing/:id/adjust-quantities',async c=>{
    if(viewer(c).role!=='manager')throw new AppError(403,'Chỉ Manager được điều chỉnh phiếu đã đóng.');
    const {slip,order}=await loadSlip(c,c.params.id!);
    return json(await adjustPackedQuantities(c,slip.id,order.id,await readJson(c.req,64000)));
  },'business');

  /** Kho xác nhận đã đóng hàng: bắt buộc 1–3 ảnh. Người lập phiếu được báo; việc của kho tự hoàn thành. */
  router.post('/packing/:id/confirm', async c => {
    const m = viewer(c), body = await readJson(c.req, PHOTO_MAX * PHOTO_MAX_CHARS + 160_000), { slip, order } = await loadSlip(c, c.params.id!);
    if (['draft','cancelled'].includes(order.status)) throw new AppError(409, 'Đơn hàng / HĐKT chưa duyệt hoặc đã huỷ, không xác nhận đóng hàng được.');
    if (!canConfirm(m, slip.status)) throw new AppError(slip.status === 'sent' ? 403 : 409, slip.status === 'sent' ? 'Chỉ nhóm Kho hoặc Manager xác nhận đóng hàng.' : 'Phiếu chưa gửi kho hoặc đã xác nhận.');
    const photos = Array.isArray(body.photos) ? body.photos : [];
    if (photos.length < PHOTO_MIN || photos.length > PHOTO_MAX) throw new AppError(400, `Chụp ${PHOTO_MIN}–${PHOTO_MAX} ảnh hàng đã đóng trước khi xác nhận.`);
    for (const p of photos) if (typeof p !== 'string' || p.length > PHOTO_MAX_CHARS || !PHOTO_RE.test(p)) throw new AppError(400, 'Ảnh không hợp lệ hoặc quá lớn. Chụp lại rồi thử lại.');
    // NCC/đại lý/điều chuyển chỉ là nguồn bổ sung: mọi hàng có SKU phải thực nhập rồi xuất từ kho thật.
    const columns = { unit:packingSlipLines.unit, id: packingSlipLines.id, orderLineId: packingSlipLines.orderLineId, sku: packingSlipLines.sku, qty: packingSlipLines.qty };
    const slipLines=await c.env.db.select(columns).from(packingSlipLines).where(eq(packingSlipLines.slipId,slip.id));
    // Kho đóng thiếu (shortConfirm): mỗi dòng 0 < SL thực ≤ SL phiếu, ít nhất 1 dòng thiếu. Chỉ đơn / HĐKT CRM,
    // không áp cho phiếu xin giao trước hay xác nhận từ lịch giao (các luồng đó vẫn phải đóng đủ).
    const shortCounts = body.shortConfirm === true ? packingShortCounts(body.pickedCounts, slipLines) : null;
    if (shortCounts) {
      if (order.channel !== 'crm') throw new AppError(409, 'Đơn POS phải đóng đủ số lượng trên phiếu.', 'SHORT_NOT_ALLOWED');
      if (slip.planSource === 'incoming') throw new AppError(409, 'Phiếu xin giao trước phải đóng đủ số lượng.', 'SHORT_NOT_ALLOWED');
      if (body.calendarDeliveryId !== undefined) throw new AppError(409, 'Xác nhận từ lịch giao phải đóng đủ. Mở phiếu đóng gói để xác nhận đóng thiếu.', 'SHORT_NOT_ALLOWED');
    }
    // Client cũ chưa gửi số đếm. Khi có, đối chiếu toàn bộ theo ID dòng trước khi xuất kho.
    else if (body.pickedCounts !== undefined || body.expectedRevision !== undefined) {
      const counts = body.pickedCounts as Record<string, unknown>;
      if (!counts || typeof counts !== 'object' || Array.isArray(counts) || !slipLines.length ||
          Object.keys(counts).length !== slipLines.length || slipLines.some(line => counts[line.id] !== line.qty)) {
        throw new AppError(409, 'SL thực lấy không khớp phiếu đóng gói. Mở lại phiếu và kiểm đếm từng dòng.');
      }
    }
    let stockWarehouseId: string | null = null;
    const shortLines: { id: string; sku: string; name: string; unit: string; planned: number; actual: number }[] = [];
    // Đơn Sale không quản lý tồn: phiếu chỉ là bằng chứng đóng/giao, không chọn kho, không ghi sổ kho (docs/SALE-KHONG-QUAN-LY-TON.md).
    const tracked=order.lineInventory?managedIds(await c.env.db.select().from(salesOrderLines).where(eq(salesOrderLines.orderId,order.id))):null;
    if (tracked?slipLines.some(l=>tracked.has(l.orderLineId)):order.stockMode !== 'untracked' && (slip.source === 'warehouse'||slipLines.some(l=>l.sku.trim()))) {
      const [w] = typeof body.warehouseId === 'string' ? await c.env.db.select({ id: warehouses.id }).from(warehouses).where(and(eq(warehouses.id, body.warehouseId), eq(warehouses.kind, 'stock'), eq(warehouses.active, true))).limit(1) : [];
      if (!w) throw new AppError(400, 'Chọn kho xuất hàng.');
      if (order.channel === 'pos' && order.shiftId) { const [r] = await c.env.db.select({warehouseId:posRegisters.warehouseId}).from(posShifts).innerJoin(posRegisters,eq(posRegisters.id,posShifts.registerId)).where(eq(posShifts.id,order.shiftId));if(r && r.warehouseId !== w.id) throw new AppError(400,'Đơn POS cần xuất đúng kho của quầy.'); }
      // Đơn CRM xuất đúng kho đã chọn. Chỉ phiếu kiểu cũ đã trừ lúc duyệt mới bỏ qua trừ lần hai.
      if (order.channel === 'crm' && order.warehouseId && order.warehouseId !== w.id) throw new AppError(400, 'Xuất đúng kho bán đã chọn cho đơn. Cần kho khác: xin điều chuyển hàng về kho bán.');
      stockWarehouseId = w.id;
    }
    const now = nowIso();
    await saleTransaction(c.env.db,order.lineInventory,async (tx,check) => {
      // Same exclusive source gate as receipt creation/reversal, before holds and ledger.
      if(slip.planSource==='incoming')await tx.execute(sql`select pg_advisory_xact_lock(hashtext('supplier_order_sources'))`);
      if(order.channel==='pos')await cashLock(tx);if(saleFlowOf(order.posSnapshot))await assertPosFlowFulfillable(tx,order.id);
      // Mọi kênh: khoá giữ hàng trước khi kiểm phần đang giữ cho đơn khác (cùng thứ tự với POS checkout / điều chuyển).
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('stock_holds'))`);
      if (order.channel === 'pos') {
        const [issued] = await tx.select({id:stockMoves.id}).from(stockMoves).innerJoin(deliveries,eq(deliveries.id,stockMoves.refId)).where(and(eq(stockMoves.refType,'pos_delivery'),eq(deliveries.orderId,order.id))).limit(1);
        if (issued) throw new AppError(409,'Đơn POS đã xuất kho khi giao hàng; không xác nhận thêm phiếu đóng gói.');
      }
      const [fresh] = await tx.select({status:salesOrders.status,quoteId:salesOrders.quoteId,warehouseId:salesOrders.warehouseId,stockMode:salesOrders.stockMode}).from(salesOrders).where(eq(salesOrders.id,order.id)).for('update');
      if (!fresh || ['draft','cancelled'].includes(fresh.status) || fresh.warehouseId !== order.warehouseId || fresh.stockMode !== order.stockMode) throw new AppError(409,'Đơn hàng vừa thay đổi. Mở lại phiếu trước khi xác nhận.');
      await guardLegacy(tx,order);
      if (body.calendarDeliveryId !== undefined || body.calendarDeliveryDate !== undefined || body.calendarVersion !== undefined) {
        const trip = await calendarTrip(tx,m,text(body.calendarDeliveryId),true);
        if (trip.orderId !== order.id || trip.date !== body.calendarDeliveryDate || trip.version !== body.calendarVersion ||
            body.expectedRevision !== slip.revision || !trip.fits(slip,slipLines)) {
          throw new AppError(409,'Phiếu không còn phù hợp với chuyến. Tải lại lịch giao.');
        }
        if (!trip.bound.has(slip.id)) await bindPackingTrip(tx,m.id,slip.id,text(body.calendarDeliveryId),now);
      }
      if (order.channel === 'crm' && body.expectedWarehouseId !== undefined && body.expectedWarehouseId !== fresh.warehouseId) {
        throw new AppError(409, 'Kho bán vừa thay đổi. Mở lại phiếu trước khi xác nhận.');
      }
      const soldAtApproval = order.channel === 'crm' && await saleMovesPosted(tx,order.id);
      const beforeLegacy=soldAtApproval?(await crmStockFulfilment(tx,[order.id])).get(order.id):undefined;
      await assertPosFlowFulfillable(tx,order.id);
      if (stockWarehouseId) await lockLedger(tx);
      let earlyIssue=false;
      if(slip.planSource==='incoming'){
        const receiptIds=await options.checkEarlyIssue(tx,slip.id,order.id,stockWarehouseId);
        earlyIssue=!!receiptIds;
        if(receiptIds) await tx.insert(auditLogs).values(receiptIds.map(receiptId=>({
          id:crypto.randomUUID(),actorId:m.id,module:'sales',action:'packing-early-issued',entityType:'supplier_receipts',
          entityId:receiptId,data:JSON.stringify({slipId:slip.id,orderId:order.id}),createdAt:now
        })));
      }
      if (stockWarehouseId) {
        const [active] = await tx.select({ id: warehouses.id }).from(warehouses)
          .where(and(eq(warehouses.id, stockWarehouseId), eq(warehouses.kind, 'stock'), eq(warehouses.active, true))).for('share');
        if (!active || (await hiddenWarehouseIds(tx, m)).has(stockWarehouseId)) {
          throw new AppError(403, 'Kho xuất không khả dụng. Kiểm tra lại quyền và trạng thái kho.');
        }
        await assertWarehousesOpened(tx, [stockWarehouseId]);
      }
      // Read before the status transition, while fulfilment still reflects prior issues only.
      const protectedQty=stockWarehouseId && order.channel==='crm' && !soldAtApproval
        ? await protectedLineHolds(tx,order.id,stockWarehouseId,slipLines.filter(l=>!tracked||tracked.has(l.orderLineId)),earlyIssue):undefined;
      await tx.select({id:packingSlips.id}).from(packingSlips).where(eq(packingSlips.id,slip.id)).for('update');
      // Khoá và dùng cùng tập dòng cho cả kiểm đếm, xuất kho và giải phóng giữ hàng.
      const lines = await tx.select(columns).from(packingSlipLines).where(eq(packingSlipLines.slipId, slip.id)).for('update');
      const initial = new Map(slipLines.map(line => [line.id, line]));
      if (lines.length !== initial.size || lines.some(line => {
        const old = initial.get(line.id);
        return !old || old.qty !== line.qty || old.sku !== line.sku || old.orderLineId !== line.orderLineId;
      })) throw new AppError(409, 'Hàng trên phiếu vừa thay đổi. Mở lại phiếu và kiểm đếm từng dòng.');
      if (shortCounts) {
        // Ghi lại SL từng dòng theo số kho đã đóng; phần thiếu trả về "chưa đóng" của đơn (Sale lập phiếu mới khi có hàng).
        const full = await tx.select().from(packingSlipLines).where(eq(packingSlipLines.slipId, slip.id));
        let totalQty = 0, totalWeight: number | null = 0;
        for (const l of full) {
          const qty = shortCounts.get(l.id)!, weight = qty === l.qty ? l.weight : packingSuggestion(qty, l.unit, l).weight;
          totalQty += qty; totalWeight = totalWeight === null || weight === null ? null : totalWeight + weight;
          if (qty !== l.qty) {
            shortLines.push({ id: l.id, sku: l.sku, name: l.name, unit: l.unit, planned: l.qty, actual: qty });
            await tx.update(packingSlipLines).set({ qty, weight }).where(eq(packingSlipLines.id, l.id));
          }
        }
        await tx.update(packingSlips).set({ totalQty: Math.round(totalQty * 1000) / 1000, totalWeight: totalWeight === null ? null : Math.round(totalWeight * 10) / 10 }).where(eq(packingSlips.id, slip.id));
        for (const l of lines) l.qty = shortCounts.get(l.id)!;
        await tx.insert(auditLogs).values({ id: crypto.randomUUID(), actorId: m.id, module: 'sales', action: 'packing_short',
          entityType: 'packing_slips', entityId: slip.id, createdAt: nowIso(), data: JSON.stringify({ lines: shortLines }) });
      }
      const live=order.lineInventory?await tx.select().from(salesOrderLines).where(eq(salesOrderLines.orderId,order.id)).for('update'):[];
      const active=order.lineInventory?await check(live,fresh.quoteId,true):null;
      if(active&&lines.some(l=>!live.some(r=>r.id===l.orderLineId&&r.sku===l.sku&&sameSaleUnit(r.unit,l.unit))))throw new AppError(409,'Mã hoặc đơn vị trên phiếu khác đơn hàng. Nhờ Manager đối chiếu.','LINE_REVIEW');
      const issuedLines=active?lines.filter(l=>active.has(l.orderLineId)):lines;
      if(active&&Boolean(issuedLines.length)!==Boolean(stockWarehouseId))throw new AppError(409,'Kiểm tra lại kho xuất.');
      const cartons=cartonCheck(body.cartonCheck,lines);
      const done = await tx.update(packingSlips).set({ status: 'packed', packedAt: now, packedBy: m.id, packedNote: text(body.note, 1000), stockWarehouseId, updatedAt: now, revision: sql`${packingSlips.revision} + 1` })
        .where(and(eq(packingSlips.id, slip.id), eq(packingSlips.status, 'sent'), eq(packingSlips.revision, slip.revision))).returning({ id: packingSlips.id });
      if (!done.length || (body.expectedRevision !== undefined && body.expectedRevision !== slip.revision)) {
        throw new AppError(409, 'Phiếu đã thay đổi hoặc đã được xác nhận. Vui lòng mở lại phiếu.');
      }
      await tx.insert(auditLogs).values({id:crypto.randomUUID(),actorId:m.id,module:'sales',action:'carton_check',
        entityType:'packing_slips',entityId:slip.id,createdAt:now,data:JSON.stringify(cartons)});
      await tx.insert(packingSlipPhotos).values((photos as string[]).map(dataUrl => ({ id: crypto.randomUUID(), slipId: slip.id, dataUrl, bytes: Math.floor(dataUrl.length * 3 / 4), createdBy: m.id, createdAt: now })));
      if (stockWarehouseId) {
        // A legacy approval may have issued only part of the order. Consume exactly its
        // newly covered quantities; an arbitrary old sales_order move cannot exempt this whole slip.
        const afterLegacy=soldAtApproval?(await crmStockFulfilment(tx,[order.id])).get(order.id):undefined;
        const covered=new Map<string,number>();
        for(const l of afterLegacy?.lines??[])covered.set(l.sku,(covered.get(l.sku)??0)+l.issued-(beforeLegacy?.lines.find(b=>b.lineId===l.lineId)?.issued??0));
        const grouped=new Map<string,number>();for(const l of issuedLines)grouped.set(l.sku,(grouped.get(l.sku)??0)+l.qty);
        const moves=[...grouped].map(([sku,qty]) => ({ sku, warehouseId: stockWarehouseId!, qty: -Math.max(0,qty-Math.max(0,covered.get(sku)??0)), kind: 'issue' as const, refType: 'packing_slip' as const, refId: slip.id, refNo: slip.slipNo, note: `${order.orderNo} · ${order.customerName}` }));
        // Không xuất phần đang giữ cho đơn / báo giá khác (phần giữ của chính đơn này được dùng).
        await assertFreeStock(tx, stockWarehouseId, moves.map(mv => ({ sku: mv.sku, qty: -mv.qty })), { exceptOrderId: order.id, protectedQty, override: body.overrideHolds, actor: m,
          context: { module: 'sales', entityType: 'packing_slips', entityId: slip.id, refNo: slip.slipNo } });
        await postMoves(tx, m.id, moves, now);
        // Hàng đã ra khỏi kho: phần giữ của chính đơn chấm dứt đúng lượng đã xuất.
        if(!earlyIssue)await consumeOrderHolds(tx, order.id, issuedLines, new Date().toISOString(),stockWarehouseId);
      }
    });
    const to = slip.sentBy ?? slip.createdBy;
    const [k] = await c.env.db.select({ no: salesContracts.contractNo }).from(salesContracts).where(eq(salesContracts.orderId, order.id)).limit(1);
    // Người gửi phiếu + nhân viên phụ trách đơn (để lên lịch giao).
    const shortText = shortLines.map(l => `${l.sku || l.name} thiếu ${Math.round((l.planned - l.actual) * 1000) / 1000} ${l.unit}`.trim()).join('; ');
    await notifyMany(c.env, [to, order.ownerId], { eventType: 'packing_done', title: shortLines.length ? 'Kho đóng thiếu hàng' : 'Kho đã đóng hàng',
      body: `${slip.slipNo} · ${docRef(order.id, order.orderNo, k?.no).Label} – ${order.customerName}` + (shortText ? `. ${shortText}. Lập phiếu mới cho phần thiếu khi có hàng.` : ''),
      url: `/index.html#/packing/${slip.id}`, actorId: m.id });
    return json({ ok: true });
  }, 'business');
}
