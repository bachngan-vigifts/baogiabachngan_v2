import { customerDirectoryVisibility } from '../../customers/api/visibility.ts';
import {posCodSettlements} from './pos-cod-settlements.ts';
import { contractBuyer } from '../domain/contract-buyer.ts';
import {orderPaymentQr} from '../domain/order-payment-qr.ts';
import {registerOrderLiquidationRoutes,assertNoOrderLiquidationHistory} from './order-liquidation.ts';
import {assertSalePurchasing,isSaleTemplate,missingSalePurchasing} from '../../quotes/domain/sale-template.ts';
import {registerContractSourceRoutes} from './contract-template-sources.ts';
import {legacyPreview,registerStockModeRoutes} from './stock-mode-routes.ts';
import {returnBalance} from '../domain/pos-return-money.ts';
import {redeliveryByLine} from './crm-redelivery.ts';
import {assignedNext,validSchedule,verifiedDelivery} from '../domain/assigned-next.ts';
import {contractLiquidations, orderLiquidations} from '../liquidation-schema.ts';
import {registerSaleAdminHandoff,supportOrderScope,handlesQuote} from './sale-admin-handoff.ts';
import {registerSubmissionReview,submissionQuoteFingerprint,submissionDeliveryFingerprint} from './submission-review.ts';
import {readSubmissionRecord,submissionPaymentLabel} from '../domain/submission-review.ts';
import {registerContractTemplateRoutes,contractTemplateSnapshot} from './contract-templates.ts';
import {cleanWordEdits} from '../../quotes/domain/quotation-schema.ts';
import {registerProductionFiles,bindProductionFiles} from './production-files.ts';
import { ensureLineCosts } from './line-costs.ts';
import { registerOrderProductsRoutes } from './order-products.ts';
import { deliveryListFilters } from './delivery-list-filters.ts';
import {previewWebSapo,createWebSapo,recordWebSapoResult} from './web-order-sapo.ts';
import { orderExportDetails } from './order-export.ts';
import { orderLineSources } from '../source-allocation-schema.ts';
import { canSalesCreateSapo } from '../domain/order-sapo-access.ts';
import { sendPosOrderToClaw } from './pos-sapo.ts';
import { updateWebAccounting } from './web-order-accounting.ts';
import {registerWebOrderEdits} from './web-order-edit.ts';
import {webDocumentPage,webDocumentDetail} from './web-order-documents.ts';
import {cashCollections} from '../cash-collection-schema.ts';
import {registerCashCollectionRoutes,cashCollectionsForOrder,heldCashForOrder} from './cash-collections.ts';
import {canCollectCrmCashWithoutDrawer} from '../domain/crm-cash-receipt.ts';
import {orderReturnSummary} from './order-return-summary.ts';
import {registerContractLiquidationRoutes,assertNoLiquidationHistory} from './contract-liquidation.ts';
import { editPosOrderWithGhn } from './pos-ghn-edit.ts';
import { pendingGhnEdit, assertNoPendingGhnEdit } from '../domain/pos-ghn-edit.ts';
import { syncContractQuoteTerms } from './contract-quote-terms.ts';
import { contractTermsFromQuote, quoteWithContractTerms } from '../domain/contract-quote-terms.ts';
import { balancePaymentDays, setBalanceDueOnDelivery, vnDay } from './payment-terms.ts';
import { registerCrmReturnRoutes } from './crm-return-routes.ts';
import { assertNotDispatched, recordDispatch } from './cancellation-guards.ts';
import { canConfirmDelivery, deliveryConfirmations } from './delivery-confirmation.ts';
import { auditLogs } from '../../../core/db/schema.ts';
import { isGhnTracked } from '../domain/ghn-status.ts';
import { deliveryCostInput } from '../domain/delivery-cost.ts';
import { resolveAreas } from '../../customers/api/address-areas.ts';
import { assertCrmOrderCompletion } from './crm-stock-lifecycle.ts';
import { sha256Hex } from '../../staff/domain/session.ts';
import { lineDemand } from './line-demand.ts';
import { holdOrderStock, lockHolds, releaseOrderHolds, openEndOrderHolds, OPEN_ENDED_HOLD } from './order-hold-store.ts';
import { ensurePackingSchedule } from './delivery-store.ts';
import { saveQuoteStockPlan, assertPlannedDispatch } from './quote-sourcing-routes.ts';
import { documentNumberPatterns } from '../../../core/document-number.ts';
import { cancelGhnShipments } from './pos-ghn-cancel.ts';
import { approvalDebt, assertApprovalDebt, approvalCosts,assertOrderCostSource,orderCostReview } from './approval-preflight.ts';
import { invoiceTasksChanged } from './invoice-task-hooks.ts';
import { posOrderStoreScope } from './pos-access.ts';
import { stockMoves } from '../../inventory/schema.ts';
import { saleFlowOf, flowHoldUntil } from '../domain/pos-order-flow.ts';
import { posOrderReservations } from '../pos-order-flow-schema.ts';
import { assertPosFlowFulfillable, assertNoStockRecovery, flowIssued } from './pos-order-flow-guards.ts';
import { assertNoReturnActivity, returnAdjustments, returnAdjustmentSummary, netReturnInputs } from './pos-return-credit.ts';
import { posReturns, posRefunds, posExchangeAllocations } from '../return-schema.ts';
import { snapshotPosFees } from '../domain/pos-fees.ts';
import { editPosOrder } from './pos-order-edit.ts';
import { cashLock, drawerOf, cashAudit, voidClosedCashEffect } from './cash-store.ts';
import {assertNotAllocationReceipt} from './sepay-allocation-store.ts';
import { issuePosDelivery } from './pos-delivery-stock.ts';
import { posRegisters, posShifts } from '../pos-schema.ts';
import { createScheduledDelivery } from './delivery-store.ts';
import { departmentOwner } from '../../staff/api/department.ts';
import { seesAllAsSaleAdmin } from '../../staff/domain/roles.ts';
import { can, canApprove, type PermissionMember } from '../../staff/domain/permissions.ts';
import { quotationPredicate } from '../../quotes/api/department-access.ts';
import { orderNotesFromQuote, orderDeliveryAddress, quoteNoteTerms, syncOrderDeliveryNotes } from '../domain/order-notes.ts';
import { cleanOrderInput } from '../domain/order-input.ts';
import { and, asc, count, desc, eq, getTableColumns, gt, gte, inArray, isNotNull, isNull, lte, ne, or, sql, type SQL } from 'drizzle-orm';
import type { Router, RouteContext } from '../../../core/http/router.ts';
import { json, readJson } from '../../../core/http/router.ts';
import { AppError } from '../../../core/errors.ts';
import { foldSql, matchAllWords, paging, rankFirst, searchRank } from '../../../core/text/fold.ts';
import type { SessionState, StaffEnv } from '../../staff/api/auth-routes.ts';
import { customers, customerStaff, customerContacts } from '../../customers/schema.ts';
import { quotations } from '../../quotes/schema.ts';
import { quoteSaveHooks } from '../../quotes/api/routes.ts';
import { employees } from '../../staff/schema.ts';
import { notify, notifyMany } from '../../notifications/api/routes.ts';
import { contractCounters } from '../../contracts/schema.ts';
import { customerPayments, deliveries, deliveryLines, paymentSchedules, salesContracts, salesOrderLines, salesOrders, packingSlipLines, packingSlips, stockHolds, orderStockHolds } from '../schema.ts';
import { recordMovements, removeMovements } from '../../catalog/api/product-history.ts';
import { docRef } from '../domain/doc-ref.ts';
import { progressOf } from './progress.ts';
import { closeSlipsOfDeliveredOrders } from './packing-close.ts';
import { reverseRef, syncSaleMoves, saleMovesPosted } from '../../inventory/api/ledger.ts';
import { hiddenWarehouseIds, sellableWarehouses, sellersConfigured } from '../../inventory/api/warehouse-access.ts';
import { readCatalogStock } from '../../catalog/api/stock-source.ts';
import {classifySaleBrand,saleTransaction,lockSaleCatalog} from './sale-inventory.ts';
import { products as inventoryCatalog, warehouses } from '../../catalog/schema.ts';
import { parsePhotos, photoUrls, savePhotos, WH_PHOTO_MAX, WH_PHOTO_MAX_CHARS } from '../../inventory/api/photos.ts';
import { DEFAULT_SAPO_BASE } from '../../integrations/api/sapo-client.ts';
import { assertSapoClawReady, sapoPreview, sapoPushRequired, sendOrderToClaw, sendSapoCancellationToClaw, wantsSapoPush, SALE_NO_SAPO, type SapoPushOutcome } from './sapo-push.ts';
import { recordOrderPushResult } from './sapo-push-tracking.ts';
import { markSapoReview, assertSapoQuantityEdit, checkSapoDraft, claimSapoQuantity, dispatchSapoQuantityOfQuote, finishSapoQuantity, queueSapoQuantity, quantitiesChanged, retrySapoQuantity, sapoQuantityState, type SapoDraftCheck } from './sapo-quantity.ts';
import type { AnyDb } from '../../../core/db/client.ts';
import { amendmentLines, amendmentSchedules, vatLineKey, bindLinkedVatRows } from '../domain/amendments.ts';
import { CONTRACT_STATUSES, DELIVERY_STATUSES, LEGAL_ENTITIES, ORDER_STATUSES, PAYMENT_METHODS, TRANSFER_SEPAY_ONLY } from '../domain/statuses.ts';
import {
  addDays, compactCode, contractNumber, debtAging, debtCounts, contractSchedules, orderSchedules, DEPOSIT_GRACE_DAYS, legalCode, nextDocNo, orderLinesFromQuote, orderStatusFromLines,
  orderTotals, receivable, vietnamDate, type OrderStatus,
} from '../domain/sales.ts';

type Ctx = RouteContext<StaffEnv>;
/** Báo giá nguồn để tính số ngày thanh toán (balancePaymentDays). */
const quoteTermsSource = (quote: { id: string; data: string }) => { const id = JSON.parse(quote.data).customerId; return { quoteId: quote.id, customerId: typeof id === 'string' && id ? id : null }; };
type Tx = Parameters<Parameters<StaffEnv['db']['transaction']>[0]>[0];
const viewer = (c: Ctx) => (c.state.session as SessionState).member;
const nowIso = () => new Date().toISOString();
const isDate = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + 'T00:00:00Z'));
// Date.parse accepts e.g. 31 February and silently moves the deposit deadline.
function isContractDate(value: unknown): value is string {
  return typeof value === 'string' && !value.startsWith('0000-') && isDate(value)
    && new Date(value+'T00:00:00Z').toISOString().slice(0,10) === value;
}
// The old editor stored a proposed date in details.signedDate. Only the column
// records an actual signature. Never use the request date or the editing day.
function conflictingPlan(contract: typeof salesContracts.$inferSelect) {
  const doc = JSON.parse(contract.data);
  const planned = doc.plannedSigningDate, legacy = doc.details?.signedDate;
  // Confirmed dates and issued documents keep their historical rendering.
  return contract.status === 'draft' && !contract.signedDate && !doc.packageIssue &&
    planned != null && legacy != null && planned !== legacy;
}
function planConflictError() {
  return new AppError(409,'Hai ngày dự kiến ký không khớp. Nhờ Manager xác nhận ngày đúng trong hồ sơ HĐKT.','CONTRACT_DATE_CONFLICT');
}
function contractCalendarDate(contract: typeof salesContracts.$inferSelect): string | null {
  const doc = JSON.parse(contract.data);
  if (conflictingPlan(contract)) return null;
  const date = contract.signedDate ?? doc.plannedSigningDate ?? doc.details?.signedDate;
  return isContractDate(date) ? date : null;
}
function requireContractDate(contract: typeof salesContracts.$inferSelect): string {
  if (conflictingPlan(contract)) throw planConflictError();
  const date = contractCalendarDate(contract);
  if (!date) throw new AppError(409,'Cần nhập ngày ký hoặc ngày dự kiến ký hợp lệ trước khi phát hành hoặc tính lại lịch thu.','CONTRACT_DATE_REQUIRED');
  return date;
}
function checkDocumentDates(data: unknown, status=400) {
  const fields = (data as {details?: {advanceRequestDate?: unknown; signedDate?: unknown}} | null)?.details;
  const request = fields?.advanceRequestDate;
  if (request !== undefined && request !== '' && !isContractDate(request))
    throw new AppError(status,'Ngày lập đề nghị tạm ứng không hợp lệ.');
  if (fields?.signedDate !== undefined && !isContractDate(fields.signedDate))
    throw new AppError(status,'Ngày ký trong hồ sơ không hợp lệ.');
}

const text = (v: unknown, max = 500) => { if (v !== undefined && v !== null && typeof v !== 'string') throw new AppError(400, 'Dữ liệu không hợp lệ.'); return String(v ?? '').trim().slice(0, max); };
const money = (v: unknown, what: string) => { const n = Number(v); if (!Number.isFinite(n) || n < 0 || n > 1e13) throw new AppError(400, `${what} không hợp lệ.`); return Math.round(n); };

/** Huỷ phiếu thu ghi nhầm: Manager hoặc chức vụ có quyền "Huỷ phiếu thu" (mặc định Kế toán). */
export const canVoidPayment = (m: PermissionMember) => can(m, 'payments.void');
/** Kế toán (chức vụ `accounting`): xem mọi đơn / HĐKT để nhập số hoá đơn, theo dõi công nợ. */
export const isAccountant = (m: { role: string; positionId?: string | null }) => m.role === 'employee' && m.positionId === 'accounting';
/** Ai nhập được số hoá đơn: Manager và Kế toán. */
/** Nhập số hoá đơn: Manager, Kế toán và nhân viên (chỉ trên đơn mình được xem – `loadOrder` kiểm phạm vi). */
export const canIssueInvoice = (m: { role: string; positionId?: string | null }) => m.role === 'manager' || (m.role === 'employee' && m.positionId !== 'warehouse') || isAccountant(m);
/**
 * Ai thấy đơn: Manager và Kế toán thấy tất cả; nhân viên thấy đơn mình phụ trách hoặc mình tạo, và mọi đơn của khách hàng
 * mình phụ trách / được chia sẻ (`customer_staff`). Mọi bảng con theo quyền của đơn.
 */
export const orderScopeFor = (m: {
  id: string;
  role: string;
  positionId?: string | null;
  positionName?: string | null;
  dataScope?: string | null;
  approver?: boolean | null;
}): SQL | undefined =>
  and(
    posOrderStoreScope(m),
    m.role === 'manager' || isAccountant(m) || seesAllAsSaleAdmin(m)
      ? undefined
      : or(
          supportOrderScope(m),
          eq(salesOrders.ownerId, m.id),
          eq(salesOrders.createdBy, m.id),
          departmentOwner(salesOrders.ownerId, m),
          departmentOwner(salesOrders.createdBy, m),
          can(m, 'pos.sell')
            ? and(
                eq(salesOrders.channel, 'pos'),
                sql`${salesOrders.posSnapshot}::jsonb->>'saleFlow' in ('deposit','prepaid')`,
              )
            : undefined,
          sql`EXISTS (SELECT 1 FROM ${customerStaff} WHERE ${customerStaff.customerId} = ${salesOrders.customerId} AND ${customerStaff.memberId} = ${m.id})`,
          // Người được duyệt mở được đơn / HĐKT đang chờ duyệt (đã gửi duyệt) để kiểm tra rồi duyệt.
          canApprove(m)
            ? and(
                eq(salesOrders.status, 'draft'),
                isNotNull(salesOrders.submittedAt),
              )
            : undefined,
        ),
  );
const orderScope = (c: Ctx): SQL | undefined => orderScopeFor(viewer(c));
/** Lịch giao hàng: nhóm Kho (chức vụ `warehouse`) xem và đổi trạng thái mọi chuyến giao (không xem được đơn / công nợ). */
const isWarehouseMember = (m: { role: string; positionId?: string | null }) => m.role === 'employee' && m.positionId === 'warehouse';
const deliveryScope = (c: Ctx): SQL | undefined => { const m = viewer(c); return m.role === 'employee' && m.positionId === 'warehouse' ? undefined : orderScope(c); };

async function loadOrder(c: Ctx, id: string, db: StaffEnv['db'] | Tx = c.env.db) {
  const [order] = await db.select().from(salesOrders).where(and(eq(salesOrders.id, id), orderScope(c))).limit(1);
  if (!order) throw new AppError(404, 'Không tìm thấy đơn hàng / HĐKT.');
  if (pendingGhnEdit(order.posSnapshot) && c.req.method !== 'GET' && !c.url.pathname.endsWith('/pos')) assertNoPendingGhnEdit(order.posSnapshot);
  return order;
}
/** Editing approved documents remains manager-only, independently of Sapo export. */
const canEditOrderFor = (m: { id: string; role: string }, o: typeof salesOrders.$inferSelect) =>
  o.status !== 'cancelled' && (m.role === 'manager' || (m.role === 'employee' && o.status === 'draft' && (o.ownerId === m.id || o.createdBy === m.id)));
const choiceOpen = (o: typeof salesOrders.$inferSelect) =>
  o.channel==='crm' && o.lineInventory && o.saleSapoChoice!=null && o.status==='draft' &&
  !o.approvedAt && !o.sapoOrderId && !o.sapoOrderCode && !o.sapoPushedAt;
const linkedSapo = (c: Ctx, o: typeof salesOrders.$inferSelect) => ({ status: 'existing', id: o.sapoOrderId, code: o.sapoOrderCode,
  url: `${(c.env.sapoAdminBase || DEFAULT_SAPO_BASE).replace(/\/+$/, '')}/orders/${encodeURIComponent(o.sapoOrderId!)}`, warnings: [] });
async function canEditOrderInDepartment(c: Ctx, o: typeof salesOrders.$inferSelect, db: StaffEnv['db'] | Tx = c.env.db, includeSupport=true) {
  if (canEditOrderFor(viewer(c), o)) return true;
  if (includeSupport&&o.status==='draft'&&await handlesQuote(db,viewer(c),o.quoteId))return true;
  if (o.status !== 'draft') return false;
  const [peer] = await db.select({ id: employees.id }).from(employees).where(and(inArray(employees.id, [o.ownerId, o.createdBy]), departmentOwner(employees.id, viewer(c)) ?? sql`false`)).limit(1);
  return !!peer;
}
/**
 * Sửa / huỷ / gửi duyệt chứng từ: Manager; nhân viên chỉ khi còn nháp và là người phụ trách / người tạo / cùng phòng (phạm vi "Cả phòng ban").
 * Người chỉ được XEM (Kế toán, Sale Admin "Toàn công ty (chỉ xem)", người được duyệt mở đơn chờ duyệt) không sửa chứng từ của người khác.
 */
async function assertCanEditOrder(c: Ctx, o: typeof salesOrders.$inferSelect, what = 'đơn hàng / HĐKT', db: StaffEnv['db'] | Tx = c.env.db, includeSupport=true) {
  if (!await canEditOrderInDepartment(c, o, db,includeSupport)) throw new AppError(403, `Chỉ người phụ trách / người tạo được sửa ${what} nháp; ${what} đã duyệt chỉ Manager được sửa hoặc huỷ.`, 'ORDER_EDIT_FORBIDDEN');
}
async function assertCanCreateSapo(c: Ctx, o: typeof salesOrders.$inferSelect) {
  if (o.status === 'cancelled') throw new AppError(409, 'Đơn hàng / HĐKT đã huỷ, không tạo đơn Sapo.', 'ORDER_CANCELLED');
  if (!canSalesCreateSapo(viewer(c), o) && !await canEditOrderInDepartment(c, o)) throw new AppError(403, 'Chỉ Manager, nhân viên bán hàng, Sale hoặc Sale Admin được tạo đơn Sapo cho chứng từ đã duyệt.', 'SAPO_PUSH_FORBIDDEN');
}
async function paymentInputs(db: StaffEnv['db'] | Tx, orderIds:string[]) {
  const [sch, pay, summary] = await Promise.all([
    db.select().from(paymentSchedules).where(inArray(paymentSchedules.orderId, orderIds)),
    db.select().from(customerPayments).where(and(inArray(customerPayments.orderId, orderIds), isNull(customerPayments.voidedAt))),
    returnAdjustmentSummary(db,orderIds),
  ]);
  return {sch,pay,...summary};
}
async function receivableOf(db: StaffEnv['db'] | Tx, orderIds: string[]) {
  if (!orderIds.length) return new Map<string, ReturnType<typeof receivable>>();
  const {sch,pay,adjustments}=await paymentInputs(db,orderIds);
  const today = vietnamDate().iso;
  return new Map(orderIds.map(id => {const net=netReturnInputs(sch.filter(s => s.orderId === id),pay.filter(p => p.orderId === id),adjustments.get(id));return [id,receivable(net.schedules,net.payments,today)];}));
}
/** Lịch sử sản phẩm: các dòng (có mã hàng) của đơn đã xác nhận → biến động "Bán" (khoá `sale:<đơn>:<dòng>`). */
export async function recordSaleMovements(db: StaffEnv['db'] | Tx, orderId: string) {
  const [order] = await db.select().from(salesOrders).where(eq(salesOrders.id, orderId)).limit(1);
  if (!order || order.status === 'draft' || order.status === 'cancelled') return;
  const lines = await db.select().from(salesOrderLines).where(eq(salesOrderLines.orderId, orderId));
  const ref = docRef(orderId, order.orderNo, (await contractNosOf(db, [orderId])).get(orderId));
  await recordMovements(db, lines.map(l => ({ refKey: `sale:${orderId}:${l.id}`, sku: l.sku, kind: 'sale', name: l.name, qty: l.qty, unit: l.unit, unitPrice: l.unitPrice,
    partner: order.customerName, refCode: ref.no, link: ref.link, status: 'Đã xác nhận', occurredAt: order.createdAt })));
}
/** Ghi ngày giao dự kiến mới cho đơn; đơn do khách đặt thì báo khách ngày mới. */
/** Ngày giao dự kiến: đơn nháp hoặc Manager (đơn đã duyệt nhân viên lên lịch chuyến không đổi ngày đã chốt với khách). */
export async function writeDeliveryDate(tx:Tx,c:Ctx,order:typeof salesOrders.$inferSelect,date:string){
  if (order.expectedDeliveryDate === date || (order.status !== 'draft' && viewer(c).role !== 'manager')) return;
  if(order.lineInventory&&order.status!=='draft'){
    const [fresh]=await tx.select().from(salesOrders).where(eq(salesOrders.id,order.id)).for('update');
    if(!fresh||fresh.revision!==order.revision||fresh.status!==order.status||fresh.warehouseId!==order.warehouseId)
      throw new AppError(409,'Đơn vừa thay đổi. Tải lại và kiểm tra trước khi lập lịch.');
    await lockSaleCatalog(tx,fresh);
  }
  await tx.update(salesOrders).set({ expectedDeliveryDate: date, updatedAt: nowIso(), revision: sql`${salesOrders.revision} + 1` }).where(eq(salesOrders.id, order.id));
  if (order.channel !== 'crm' || order.holdMode !== 'capped' || order.stockMode === 'untracked' || !['confirmed', 'delivering'].includes(order.status)) return;
  // Giữ của đơn đã duyệt không theo ngày giao (giữ tới khi giao / huỷ): đổi ngày chỉ chuyển dòng cũ có hạn sang giữ tới khi giao, rồi giữ thêm phần còn thiếu nếu có hàng.
  await openEndOrderHolds(tx, order.id);
  if (order.warehouseId)
    await holdOrderStock(tx, { ...order, expectedDeliveryDate: date }, viewer(c).id, { source: 'auto', expiresAt: OPEN_ENDED_HOLD }).catch(e => { if (!(e instanceof AppError)) throw e; });
}
export async function setExpectedDeliveryDate(c: Ctx, order: typeof salesOrders.$inferSelect, date: string, alreadyWritten=false) {
  if (order.expectedDeliveryDate === date || (order.status !== 'draft' && viewer(c).role !== 'manager')) return;
  if(!alreadyWritten)await c.env.db.transaction(async tx=>{
    await lockHolds(tx);
    await writeDeliveryDate(tx,c,order,date);
  });
  const [by] = await c.env.db.select({ role: employees.role }).from(employees).where(eq(employees.id, order.createdBy)).limit(1);
  if (by?.role === 'customer') await notify(c.env, { eventType: 'order_delivery_date', targetMemberId: order.createdBy, actorId: viewer(c).id, title: 'Đổi ngày giao dự kiến',
    body: `${docRef(order.id, order.orderNo, (await contractNosOf(c.env.db, [order.id])).get(order.id)).Label}: giao dự kiến ${date.split('-').reverse().join('/')}`, url: '/customer.html#orders', data: { orderId: order.id, date } });
}
/** Dấu nội dung yêu cầu lập lịch giao (các trường quyết định chuyến + dòng hàng sắp theo dòng đơn). */
function deliveryRequestHash(body: Record<string, unknown>) {
  const f = (k: string) => String(body[k] ?? '').trim();
  const lines = Array.isArray(body.lines) ? (body.lines as Record<string, unknown>[]).map(l => [String(l?.orderLineId ?? ''), Number(l?.qty)] as const).sort(([a], [b]) => a.localeCompare(b)) : null;
  return sha256Hex(JSON.stringify([f('plannedDate'), f('timeSlot'), f('address'), f('receiverName'), f('receiverPhone'), f('carrier'), f('ghnOrderCode'), Number(body.shippingFee ?? 0), f('assigneeId'), f('note'), lines]));
}
/** Lịch sử sản phẩm: chuyến "Đã giao" = giao hàng cho khách (khoá `delivery:<chuyến>:<dòng>`). Gọi trong giao dịch đánh dấu đã giao. */
export async function recordDeliveryMovements(tx: Tx, d: { id: string; orderId: string; deliveryNo: string; address: string }) {
  const [o] = await tx.select().from(salesOrders).where(eq(salesOrders.id, d.orderId)).limit(1);
  const lines = await tx.select({ id: deliveryLines.orderLineId, qty: deliveryLines.qty, sku: salesOrderLines.sku, name: salesOrderLines.name, unit: salesOrderLines.unit, unitPrice: salesOrderLines.unitPrice })
    .from(deliveryLines).innerJoin(salesOrderLines, eq(salesOrderLines.id, deliveryLines.orderLineId)).where(eq(deliveryLines.deliveryId, d.id));
  const ref = docRef(d.orderId, o?.orderNo ?? '', (await contractNosOf(tx, [d.orderId])).get(d.orderId));
  await recordMovements(tx, lines.map(l => ({ refKey: `delivery:${d.id}:${l.id}`, sku: l.sku, kind: 'delivery' as const, name: l.name, qty: l.qty, unit: l.unit, unitPrice: l.unitPrice,
    partner: o?.customerName ?? '', location: d.address, refCode: `${d.deliveryNo} · ${ref.no}`, link: ref.link, status: 'Đã giao', occurredAt: nowIso() })));
}
/** Cập nhật trạng thái đơn theo số đã giao; khi giao xong thì kỳ "còn lại" chưa có hạn được đặt hạn = ngày giao xong + số ngày thanh toán (payment-terms.ts). */
export async function refreshOrderStatus(tx: Tx, orderId: string, deliveredOn: string | null) {
  const [order] = await tx.select().from(salesOrders).where(eq(salesOrders.id, orderId)).limit(1).for('update');
  const lines = await tx.select().from(salesOrderLines).where(eq(salesOrderLines.orderId, orderId));
  const status = orderStatusFromLines(order!.status as OrderStatus, lines);
  if (status === 'delivered') await assertCrmOrderCompletion(tx, orderId);
  if (status !== order!.status) await tx.update(salesOrders).set({ status, updatedAt: nowIso() }).where(eq(salesOrders.id, orderId));
  // Giao xong mà chưa ai yêu cầu xuất hoá đơn → tự yêu cầu (sinh việc cho nhóm Kế toán).
  if (status === 'delivered' && order!.invoiceStatus === 'none')
    await tx.update(salesOrders).set({ invoiceStatus: 'requested', invoiceRequestedAt: nowIso(), invoiceRequestedBy: null, invoiceRequestNote: 'Tự động: đơn đã giao xong.', invoiceEmail: order!.invoiceEmail || order!.email, invoiceMode: 'issue' }).where(eq(salesOrders.id, orderId));
  // Giao xong → phiếu đóng gói còn treo của đơn tự hoàn tất.
  if (status === 'delivered') await closeSlipsOfDeliveredOrders(tx, [orderId]);
  if (status === 'delivered' && deliveredOn) await setBalanceDueOnDelivery(tx, order!, deliveredOn);
}

/** Số HĐKT của các bản ghi (bản ghi có HĐKT là HĐKT, không phải đơn hàng – xem domain/doc-ref.ts). */
/**
 * Kho bán của đơn (docs/SO-KHO.md "Kho bán theo chức vụ"): phải là kho chức vụ của người phụ trách đơn được bán; Manager chọn mọi kho.
 * Không gửi kho: người phụ trách chỉ bán một kho → tự chọn kho đó. Chưa gán kho bán cho chức vụ nào (chưa bật) → kho nào cũng được, không bắt chọn.
 */
export async function pickSaleWarehouse(db: StaffEnv['db'] | Tx, ownerId: string, actor: { role: string }, requested: unknown): Promise<string | null> {
  const wanted = typeof requested === 'string' ? requested.trim().slice(0, 80) : '';
  const configured = await sellersConfigured(db);
  const [owner] = await db.select({ role: employees.role, positionId: employees.positionId }).from(employees).where(eq(employees.id, ownerId)).limit(1);
  const ownerList = owner ? await sellableWarehouses(db, owner) : [];
  const allowed = !configured || actor.role === 'manager' ? await sellableWarehouses(db, { role: 'manager' }) : ownerList;
  if (wanted) {
    if (!allowed.some(w => w.id === wanted)) throw new AppError(403, 'Kho này không thuộc kho bán của nhân viên phụ trách đơn. Xin điều chuyển hàng về kho của mình.', 'WAREHOUSE_NOT_ALLOWED');
    return wanted;
  }
  return configured && ownerList.length === 1 ? ownerList[0]!.id : null;
}
/** Approval only reserves stock. Physical issues are posted by packing confirmation.
 * Old approval debits are retained as history; cancellation may reverse those legacy debits.
 */
export async function syncOrderStock(tx: Tx, by: string, orderId: string, note: string) {
  const [o] = await tx.select({ id: salesOrders.id, orderNo: salesOrders.orderNo, status: salesOrders.status, channel: salesOrders.channel })
    .from(salesOrders).where(eq(salesOrders.id, orderId)).limit(1);
  if (!o || o.channel !== 'crm' || o.status !== 'cancelled' || !await saleMovesPosted(tx, orderId)) return 0;
  const no = docRef(o.id, o.orderNo, (await contractNosOf(tx, [o.id])).get(o.id)).no;
  return syncSaleMoves(tx, by, { id: o.id, no, warehouseId: null, active: false }, [], note);
}
async function assertCanCancelDocument(tx:Tx,orderId:string) {
  const [o]=await tx.select().from(salesOrders).where(eq(salesOrders.id,orderId));
  if(!o)throw new AppError(404,'Không tìm thấy đơn hàng / HĐKT.');
  if(saleFlowOf(o.posSnapshot))throw new AppError(409,'Đơn cọc/trả trước: dùng Huỷ/hoàn tại POS để xử lý tiền và hàng.');
  await assertNoReturnActivity(tx,orderId);
  const [[paid],shipped]=await Promise.all([
    tx.select({n:count()}).from(customerPayments).where(and(eq(customerPayments.orderId,orderId),isNull(customerPayments.voidedAt))),
    tx.select({id:salesOrderLines.id}).from(salesOrderLines).where(and(eq(salesOrderLines.orderId,orderId),sql`${salesOrderLines.deliveredQty}>0`)).limit(1),
  ]);
  if(Number(paid?.n)>0||shipped.length)throw new AppError(409,'Đơn đã giao hoặc đã thu tiền, không huỷ được.');
  await assertNotDispatched(tx,orderId);
}
/** Phân bổ nguồn theo dòng (module suppliers, nối ở app/router – sales không import suppliers). docs/PHAN-BO-NGUON-THEO-DONG.md. */
export const orderSourceHooks: { release?: (tx: Tx, orderId: string, by: string, reason: string) => Promise<unknown>; openByLine?: (tx: Tx, lineIds: readonly string[]) => Promise<Map<string, number>> } = {};
async function cancelDocumentChildren(tx:Tx,order:typeof salesOrders.$inferSelect,by:string) {
  const now=nowIso();
  await tx.update(salesContracts).set({status:'cancelled',updatedAt:now,revision:sql`${salesContracts.revision}+1`}).where(and(eq(salesContracts.orderId,order.id),ne(salesContracts.status,'cancelled')));
  const slips=await tx.update(packingSlips).set({status:'cancelled',updatedAt:now,revision:sql`${packingSlips.revision}+1`})
    .where(and(eq(packingSlips.orderId,order.id),inArray(packingSlips.status,['draft','sent','packed']))).returning({id:packingSlips.id,no:packingSlips.slipNo});
  for(const slip of slips)await reverseRef(tx,by,'packing_slip',slip.id,`Huỷ ${order.orderNo}: hàng chưa giao của phiếu ${slip.no} về lại kho`,now);
  await tx.update(deliveries).set({status:'cancelled',updatedAt:now}).where(and(eq(deliveries.orderId,order.id),inArray(deliveries.status,['planned','in_transit','failed'])));
  await releaseOrderHolds(tx,order.id,by,now);
  await orderSourceHooks.release?.(tx,order.id,by,'Huỷ '+order.orderNo);
}
export async function contractNosOf(db: StaffEnv['db'] | Tx, orderIds: string[]) {
  const ids = [...new Set(orderIds)];
  const rows = ids.length ? await db.select({ orderId: salesContracts.orderId, no: salesContracts.contractNo }).from(salesContracts).where(inArray(salesContracts.orderId, ids)) : [];
  return new Map(rows.map(r => [r.orderId, r.no]));
}
type QuoteRow = typeof quotations.$inferSelect;
/** Mã khách dùng trong số HĐKT: mã KH trong danh bạ, không có thì MST trên báo giá / danh bạ. */
async function contractCustomerCode(db: StaffEnv['db'] | Tx, quote: QuoteRow) {
  const data = JSON.parse(quote.data);
  const [cust] = data.customerId ? await db.select().from(customers).where(eq(customers.id, String(data.customerId))).limit(1) : [];
  return compactCode(cust?.customerCode || data.customerTaxCode || cust?.taxCode);
}
/**
 * Tạo đơn đặt hàng từ một báo giá (dùng chung cho nhân viên và trang khách hàng). Mỗi báo giá chỉ một đơn đang hiệu lực
 * (409 ORDER_EXISTS). `status`: nhân viên tạo = 'confirmed'; khách đặt hàng = 'draft' (chờ nhân viên phụ trách xác nhận).
 */
export async function createOrderFromQuote(db: StaffEnv['db'], quote: QuoteRow, o: { saleSapoChoice?:boolean; createdBy: string; status: 'confirmed' | 'draft'; debtWarningAccepted?: boolean; submitted?: boolean; note?: string; deliveryDate?: string | null; orderDate?: string; deliveryAddress?: string; receiverName?: string; receiverPhone?: string;
  /** Kho bán (đã kiểm quyền bằng pickSaleWarehouse). */ warehouseId?: string | null;
  orderNo?: string;
  /** Chạy cuối giao dịch tạo đơn (vd. đẩy đơn sang Sapo); lỗi → huỷ, không có đơn. */
  inTx?: (tx: Tx, orderId: string) => Promise<void> }) {
  const [existing] = await db.select({ id: salesOrders.id, orderNo: salesOrders.orderNo }).from(salesOrders)
    .where(and(eq(salesOrders.quoteId, quote.id), ne(salesOrders.status, 'cancelled'))).limit(1);
  if (existing) {
    const [k] = await db.select({ no: salesContracts.contractNo }).from(salesContracts).where(eq(salesContracts.orderId, existing.id)).limit(1);
    throw new AppError(409, k ? `Báo giá này đã có HĐKT ${k.no}.` : `Báo giá này đã có đơn hàng ${existing.orderNo}.`, 'ORDER_EXISTS');
  }
  const data = JSON.parse(quote.data), lines = orderLinesFromQuote(data);
  if (!lines.length) throw new AppError(400, 'Báo giá chưa có dòng sản phẩm nào có số lượng.');
  const t = orderTotals(lines), today = vietnamDate().iso, orderDate = o.orderDate ?? today, now = nowIso(), id = crypto.randomUUID();
  const [cust] = data.customerId ? await db.select({ id: customers.id, name: customers.name, approvalStatus: customers.approvalStatus }).from(customers).where(eq(customers.id, data.customerId)).limit(1) : [];
  // Khách mới do nhân viên tạo phải được Manager duyệt mới đặt hàng được.
  if (cust?.approvalStatus === 'pending') throw new AppError(409, `Khách hàng "${cust.name}" đang chờ Manager duyệt, chưa tạo đơn được.`, 'CUSTOMER_PENDING');
  if (cust && cust.approvalStatus !== 'approved') throw new AppError(409, `Khách hàng "${cust.name}" đã bị từ chối duyệt, chưa tạo đơn được.`, 'CUSTOMER_REJECTED');
  const customerId = cust ? cust.id : null;
  assertApprovalDebt(await approvalDebt(db, customerId, String(data.customerTaxCode || '')), o.debtWarningAccepted);
  const byLine=isSaleTemplate(data)&&quote.quoteType==='B2B';
  await saleTransaction(db,byLine,async (tx,check) => {
    const [source] = await tx.select({revision:quotations.revision}).from(quotations).where(eq(quotations.id,quote.id)).for('share');
    if(source?.revision !== quote.revision) throw new AppError(409,'Báo giá đã thay đổi. Mở lại trước khi tạo chứng từ.');
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'order-number:' + orderDate}))`);
    const used = (await tx.select({ n: salesOrders.orderNo }).from(salesOrders).where(or(...documentNumberPatterns('DH', orderDate).map(pattern => sql`${salesOrders.orderNo} LIKE ${pattern}`)))).map(r => r.n);
    const orderNo = o.orderNo || nextDocNo('DH', orderDate, used);
    const [duplicateNo] = await tx.select({ id: salesOrders.id }).from(salesOrders).where(eq(salesOrders.orderNo, orderNo)).limit(1);
    if (duplicateNo) throw new AppError(409, `Số đơn hàng ${orderNo} đã tồn tại. Vui lòng chọn số khác.`, 'ORDER_NO_EXISTS');
    // Báo giá đang giữ hàng: đơn mới (nháp) chưa giữ – phần giữ của báo giá còn hiệu lực tới khi đơn được duyệt
    // (lúc duyệt chuyển thành phần giữ của đơn, order-hold-store.ts) hoặc hết hạn.
    const skus=[...new Set(lines.map(l=>l.sku).filter(Boolean))].sort();
    const catalog=byLine&&skus.length?await tx.select({sku:inventoryCatalog.sku,brand:inventoryCatalog.brand}).from(inventoryCatalog)
      .where(and(inArray(inventoryCatalog.sku,skus),eq(inventoryCatalog.active,true),eq(inventoryCatalog.approvalStatus,'approved'))).orderBy(inventoryCatalog.sku):[];
    const brands=new Map(catalog.map(p=>[p.sku,p.brand]));
    const prepared=lines.map(l=>({id:crypto.randomUUID(),orderId:id,...l,inventoryManual:byLine&&!l.sku,inventoryBrand:brands.get(l.sku)??null,
      inventoryPolicy:byLine?classifySaleBrand(brands.get(l.sku)):null}));
    const tracked=prepared.some(l=>l.inventoryPolicy!=='untracked');
    if(byLine && o.status==='confirmed')await check(prepared,quote.id);
    const [created] = await tx.insert(salesOrders).values({
      id, orderNo, quoteId: quote.id, quoteNo: quote.quoteNo, quoteType: quote.quoteType, customerId,
      saleSapoChoice:byLine ? o.saleSapoChoice ?? false : null,
      receiverName: o.receiverName ?? '', receiverPhone: o.receiverPhone ?? '',
      customerName: text(data.customer) || quote.customer, contact: text(data.contact), phone: text(data.phone, 100), email: text(data.email, 254),
      taxCode: text(data.customerTaxCode, 100), address: o.deliveryAddress === undefined ? text(orderDeliveryAddress(data), 2000) : text(o.deliveryAddress, 2000),
      ...(byLine ? {lineInventory:true,stockMode:tracked?'managed' as const:'untracked' as const,holdsStock:tracked}:{}),
      ownerId: quote.assigneeId ?? quote.creatorId, createdBy: o.createdBy, warehouseId: o.warehouseId ?? null, orderDate,
      expectedDeliveryDate: o.deliveryDate === null ? null : isDate(o.deliveryDate) ? o.deliveryDate : isDate(data.deliveryDate) ? data.deliveryDate : null, status: o.status, approvedAt: o.status === 'confirmed' ? nowIso() : null, submittedAt: o.submitted === false ? null : now, ...t, note: text(o.note ?? orderNotesFromQuote(data), 20000), createdAt: now, updatedAt: now,
    }).onConflictDoNothing({
      // Match only idx_sales_orders_quote_active. Never reuse another submitter's choice.
      target: salesOrders.quoteId,
      where: sql`quote_id IS NOT NULL AND status <> 'cancelled'`,
    }).returning({id:salesOrders.id});
    if (!created) throw new AppError(409, 'Báo giá đã được tạo đơn hoặc HĐKT. Mở lại hồ sơ để kiểm tra lựa chọn Sapo.', 'ORDER_EXISTS');
    if (byLine) await tx.insert(auditLogs).values({
      id:crypto.randomUUID(), actorId:o.createdBy, module:'sales', action:'sale-sapo-choice',
      entityType:'sales_orders', entityId:id, createdAt:now,
      data:JSON.stringify({before:null,after:o.saleSapoChoice ?? false,revision:1,quoteId:quote.id})
    });
    await tx.insert(salesOrderLines).values(prepared);
    await ensureLineCosts(tx, id, 'create', o.createdBy); // giá vốn lúc bán (snapshot)
    // Chưa có HĐKT: cọc theo % trên báo giá (nếu có) + phần còn lại thu khi giao; không ghi cọc thì thu toàn bộ khi giao.
    // Hạn cọc tính từ ngày duyệt đơn (đơn nháp chưa có hạn).
    const plans = orderSchedules(t.total, contractTermsFromQuote(data).depositRate, o.status === 'confirmed' ? orderDate : null);
    await tx.insert(paymentSchedules).values(plans.map(p => ({ id: crypto.randomUUID(), orderId: id, ...p, createdAt: now })));
    // Khách chưa có nhân viên phụ trách: người phụ trách đơn đầu tiên thành người phụ trách khách.
    if (customerId) await tx.execute(sql`INSERT INTO ${customerStaff} (customer_id, member_id, role, created_by, created_at)
      SELECT ${customerId}, ${quote.assigneeId ?? quote.creatorId}, 'owner', ${o.createdBy}, ${now}
      WHERE NOT EXISTS (SELECT 1 FROM ${customerStaff} WHERE ${customerStaff.customerId} = ${customerId} AND ${customerStaff.role} = 'owner')
        AND EXISTS (SELECT 1 FROM ${employees} WHERE ${employees.id} = ${quote.assigneeId ?? quote.creatorId} AND ${employees.role} IN ('employee', 'manager'))
      ON CONFLICT DO NOTHING`);
    if (o.inTx) await o.inTx(tx, id);
  });
  if (o.status === 'confirmed') await recordSaleMovements(db, id);
  return id;
}

/** Nhân viên sửa khi còn nháp; Manager được sửa cả chứng từ đã duyệt. Đồng bộ trong giao dịch lưu báo giá. */
async function linkedOrder(tx: Tx, quoteId: string) {
  const [order] = await tx.select().from(salesOrders).where(and(eq(salesOrders.quoteId, quoteId), ne(salesOrders.status, 'cancelled'))).limit(1).for('update');
  return order ?? null;
}
export async function syncDraftOrderFromQuote(tx: Tx, quote: QuoteRow, member: { id: string; role: string }, previous?: QuoteRow, deliveryConfirmation?: unknown) {
  const order = await linkedOrder(tx, quote.id);
  if (!order) return;
  if (order.status !== 'draft' && member.role !== 'manager') {
    if(order.lineInventory) throw new AppError(409,'Đơn Sale đã duyệt. Không sửa riêng báo giá đã liên kết.');
    return;
  }
  const data = JSON.parse(quote.data), lines = orderLinesFromQuote(data);
  const [k] = await tx.select().from(salesContracts).where(and(eq(salesContracts.orderId, order.id), ne(salesContracts.status, 'cancelled'))).limit(1).for('update');
  if (k && (k.status==='signed' || k.status==='completed' || JSON.parse(k.data).packageIssue))
    throw new AppError(409,'Không thể đồng bộ báo giá vào hồ sơ đã ký hoặc phát hành.','CONTRACT_DOCUMENT_LOCKED');
  const buyer = contractBuyer(data);
  const buyerId = buyer?.id || null;
  const changedBuyer = buyerId !== order.customerId || (k && buyerId !== k.customerId);
  if (changedBuyer) {
    if (order.status !== 'draft' || k && (k.status !== 'draft' || k.signedDate) ||
        order.sapoOrderId || order.sapoOrderCode || order.invoiceStatus !== 'none')
      throw new AppError(409, 'Chỉ đổi khách khi chứng từ còn nháp và chưa ký, chuyển Sapo hoặc yêu cầu hóa đơn.');
    if (!buyerId || !buyer) throw new AppError(409, 'Chọn khách hàng từ danh bạ để đổi Bên A.');
    const [target] = await tx.select().from(customers).where(and(eq(customers.id,buyerId),
      eq(customers.approvalStatus,'approved'),customerDirectoryVisibility(member))).limit(1).for('share');
    if (!target) throw new AppError(403, 'Khách được chọn chưa được duyệt hoặc ngoài phạm vi truy cập.');
    await assertCanCancelDocument(tx,order.id);
    await assertNoLiquidationHistory(tx,order.id);
    await assertNoOrderLiquidationHistory(tx,order.id);
    const [shipment] = await tx.select({id:deliveries.id}).from(deliveries).where(eq(deliveries.orderId,order.id)).limit(1);
    const [packing] = await tx.select({id:packingSlips.id}).from(packingSlips).where(eq(packingSlips.orderId,order.id)).limit(1);
    if (shipment || packing || await saleMovesPosted(tx,order.id)) throw new AppError(409,'Đơn đã phát sinh chứng từ kho hoặc giao hàng.');
    buyer.code = target.customerCode || '';
  }
  const buyerDelivery = changedBuyer || (k && JSON.parse(k.data).deliveryBuyerId === buyerId && buyerId);
  const explicitDelivery = contractTermsFromQuote({...data,customerAddress:''}).deliveryAddress;
  const confirmedTerms = k && JSON.parse(k.data).confirmedTermsVersion === 1;
  if (confirmedTerms && (k!.signedDate || k!.status !== 'draft'))
    throw new AppError(409,'Hồ sơ đã ký hoặc hoàn tất. Không thể thay đổi chứng từ từ báo giá nguồn.');
  const oldTerms = previous && contractTermsFromQuote({...JSON.parse(previous.data),customerAddress:''});
  const keepAddress = confirmedTerms && !changedBuyer && oldTerms?.deliveryAddress === explicitDelivery;
  let deliveryAddress = orderDeliveryAddress(data);
  if (buyerDelivery) deliveryAddress = explicitDelivery ?? (changedBuyer ? '' : k?.deliveryAddress ?? '');
  if (confirmedTerms) deliveryAddress = explicitDelivery ?? '';
  if (keepAddress) deliveryAddress = k!.deliveryAddress;
  // A quote prompt never authorizes replacing a different confirmed destination.
  // Compare against locked records, not the browser's potentially stale copy.
  const prompt = deliveryConfirmation as {fromQuotePrompt?:unknown;buyerId?:unknown;address?:unknown}|null;
  let contractPlace: string | undefined;
  const actual = (v:string|null|undefined) => {
    const value = (v||'').trim();
    return /^(?:theo thoa thuan|chua (?:co|nhap|xac dinh)|cap nhat sau)[.!]?$/.test(
      value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/đ/g,'d').replace(/\s+/g,' ')) ? '' : value;
  };
  const submittedReview=readSubmissionRecord(order.submissionReview);
  // A Manager may amend a confirmed destination only while both locked records
  // still match the original staff review. Never infer an edit from a fallback.
  const reviewedPlace = actual(submittedReview?.deliveryAddress);
  const managerAmendment = member.role === 'manager' && order.status === 'confirmed' &&
    !changedBuyer && !!reviewedPlace && !k?.signedDate &&
    actual(order.address) === reviewedPlace && (!k || actual(k.deliveryAddress) === reviewedPlace) &&
    !!actual(explicitDelivery) && actual(explicitDelivery) !== actual(oldTerms?.deliveryAddress) &&
    quoteNoteTerms(data.notes).address === explicitDelivery;
  if (prompt?.fromQuotePrompt === true) {
    const address = prompt.address;
    if (typeof address !== 'string' || address.length>2000 || /[\r\n]/.test(address) ||
        (prompt.buyerId||null)!==(data.customerId||null) || address!==quoteNoteTerms(data.notes).address ||
        (explicitDelivery||'')!==address) throw new AppError(409,'Đối chiếu lại địa chỉ giao hàng và ghi chú trước khi lưu.');
    if (address && !actual(address)) throw new AppError(400,'Nhập địa chỉ cụ thể hoặc để trống.');
    const existing = changedBuyer ? '' : actual(order.address);
    const contractAddress = changedBuyer ? '' : actual(k?.deliveryAddress);
    if (address && !managerAmendment && [existing,contractAddress].some(place=>place && place.normalize('NFC')!==address.normalize('NFC')))
      throw new AppError(409,'Địa chỉ khác đơn / HĐKT đã liên kết. Đối chiếu nơi giao trên hồ sơ trước khi lưu.','DELIVERY_ADDRESS_CONFLICT');
    deliveryAddress = address || existing;
    contractPlace = address || contractAddress;
  } else if (!changedBuyer && !(managerAmendment && deliveryConfirmation === undefined)) {
    // Older tabs omit fromQuotePrompt. They cannot replace an independently saved
    // destination, even via the fallback to the customer's registered address.
    const existing = actual(order.address), contractAddress = actual(k?.deliveryAddress);
    const proposed = actual(explicitDelivery);
    if (proposed && proposed !== actual(oldTerms?.deliveryAddress) &&
        [existing,contractAddress].some(place => place && place.normalize('NFC') !== proposed.normalize('NFC')))
      throw new AppError(409,'Địa chỉ khác đơn / HĐKT đã liên kết. Tải lại báo giá và đối chiếu nơi giao.','DELIVERY_ADDRESS_CONFLICT');
    if (existing) deliveryAddress = existing;
    if (contractAddress) contractPlace = contractAddress;
  }
  const [reviewSourceHash,deliverySourceHash]=submittedReview?await Promise.all([submissionQuoteFingerprint(data),submissionDeliveryFingerprint(data)]):[null,null];
  const invalidateSubmission=order.status==='draft'&&submittedReview&&submittedReview.quoteFingerprint!==reviewSourceHash;
  // A matching historical review is not a source of current delivery facts.
  // Preserve the locked records, including subsequent Manager corrections.
  const keepReviewedDelivery=!changedBuyer&&submittedReview&&submittedReview.deliveryFingerprint===deliverySourceHash;
  if (!lines.length) throw new AppError(400, `Báo giá đã sinh ${docRef(order.id, order.orderNo, (await contractNosOf(tx, [order.id])).get(order.id)).label}: phải còn ít nhất một dòng có số lượng.`);
  const t = orderTotals(lines), now = nowIso();
  const oldLines = await tx.select().from(salesOrderLines).where(eq(salesOrderLines.orderId, order.id));
  if(order.lineInventory){
    // A quote row has no durable order-line link. Never move an exemption between duplicate SKUs.
    const designs=(doc:{rows?:Record<string,unknown>[]})=>(doc.rows||[])
      .filter(r=>String(r.name??'').trim()&&Number(r.qty)>0)
      .map(r=>[r.designImageKey||r.image||null,r.manualLine,r.sku,r.pattern,r.manualDescription,r.costPrice,r.supplierInfo]);
    if(!previous||previous.id!==quote.id||JSON.stringify(designs(JSON.parse(previous.data)))!==JSON.stringify(designs(data)))
      throw new AppError(409,'Kiểm tra mẫu in, giá vốn và nguồn dòng Sale gốc trước khi sửa.','SALE_LINE_AMEND');
    const changed=(old:typeof oldLines[number],next:typeof lines[number])=>
      old.qty!==next.qty||old.unitPrice!==next.unitPrice||old.taxRate!==next.taxRate||
      old.listUnitPrice!==next.listUnitPrice||old.discountType!==next.discountType||old.discountValue!==next.discountValue;
    // A linked stock SKU is local to this order. Never write it back to the quote.
    for(const old of oldLines)if(old.inventoryManual && old.sku){
      const next=lines.find(l=>l.lineNo===old.lineNo);
      if(next && !next.sku)next.sku=old.sku;
    }
    const identityChanged=!isSaleTemplate(data)||oldLines.length!==lines.length||oldLines.some(old=>{
      const next=lines.find(l=>l.lineNo===old.lineNo);
      if(!next||old.sku!==next.sku||old.unit!==next.unit||old.name!==next.name)return true;
      return changed(old,next)&&
        (order.status!=='draft'||!!order.approvedAt||oldLines.some(other=>other.id!==old.id&&other.sku===old.sku));
    });
    if(identityChanged)throw new AppError(409,'Không thể chuyển chế độ kho giữa các dòng. Kiểm tra dòng đã gắn, hàng trùng mã hoặc hồ sơ đã duyệt.','SALE_LINE_AMEND');
    if(oldLines.some(l=>changed(l,lines.find(n=>n.lineNo===l.lineNo)!))){
      await assertCanCancelDocument(tx,order.id);
      if(order.invoiceStatus!=='none'||k&&k.status!=='draft')throw new AppError(409,'Kiểm tra hợp đồng và hóa đơn trước khi sửa.');
      const [proof]=await tx.select({id:salesOrders.id}).from(salesOrders).where(and(eq(salesOrders.id,order.id),sql`(exists(select 1 from order_stock_holds where order_id=${order.id}) or exists(select 1 from order_line_sources where order_id=${order.id}) or exists(select 1 from packing_slips where order_id=${order.id}) or exists(select 1 from deliveries where order_id=${order.id}))`));
      if(proof)throw new AppError(409,'Xử lý chứng từ nguồn trước khi đổi số lượng.');
    }
  }
  const links = await tx.select({ id: deliveryLines.orderLineId, qty: deliveryLines.qty, status: deliveries.status })
    .from(deliveryLines).innerJoin(deliveries, eq(deliveries.id, deliveryLines.deliveryId)).where(eq(deliveries.orderId, order.id));
  const packed = oldLines.length ? await tx.select({ id: packingSlipLines.orderLineId }).from(packingSlipLines)
    .where(inArray(packingSlipLines.orderLineId, oldLines.map(l => l.id))) : [];
  const reserved = new Map<string, number>();
  for (const l of links) if (l.status !== 'cancelled') reserved.set(l.id, (reserved.get(l.id) || 0) + l.qty);
  // Hàng đã lên phiếu đóng gói (chưa huỷ) cũng không được cắt bớt dưới mức đó (phiếu kho đã đóng đã ghi xuất sổ kho).
  if (oldLines.length) {
    const slipQty = await tx.select({ id: packingSlipLines.orderLineId, qty: sql<number>`sum(${packingSlipLines.qty})`.mapWith(Number) }).from(packingSlipLines)
      .innerJoin(packingSlips, eq(packingSlips.id, packingSlipLines.slipId))
      .where(and(inArray(packingSlipLines.orderLineId, oldLines.map(l => l.id)), ne(packingSlips.status, 'cancelled'))).groupBy(packingSlipLines.orderLineId);
    for (const x of slipQty) if (x.id) reserved.set(x.id, Math.max(reserved.get(x.id) || 0, x.qty));
  }
  // Dòng đã phân bổ nguồn: không giảm dưới lượng đã giao + phân bổ đang mở, không xoá / đổi mã (huỷ phân bổ trước).
  const allocated = oldLines.length && orderSourceHooks.openByLine ? await orderSourceHooks.openByLine(tx, oldLines.map(l => l.id)) : new Map<string, number>();
  for (const [id, qty] of allocated) { const old = oldLines.find(l => l.id === id); reserved.set(id, Math.max(reserved.get(id) || 0, (old?.deliveredQty || 0) + qty)); }
  let plan: ReturnType<typeof amendmentLines>;
  try { plan = amendmentLines(oldLines, lines, reserved, new Set([...links, ...packed, ...[...allocated.keys()].map(id => ({ id }))].map(l => l.id))); }
  catch (e) { throw new AppError(409, (e as Error).message, 'ORDER_LINE_IN_USE'); }
  if(order.lineInventory&&(plan.remove.length||plan.updates.some(l=>!l.id||oldLines.find(o=>o.id===l.id)?.lineNo!==l.lineNo)))
    throw new AppError(409,'Không xác định được ID dòng Sale ban đầu.','SALE_LINE_AMEND');
  // Validate the actual line IDs selected by amendmentLines for both legacy
  // and Manager quote saves. The order row is already locked.
  const original = new Map(oldLines.map(l=>[l.id,l]));
  const resized = plan.updates.filter(l=>l.id && original.get(l.id)?.qty!==l.qty);
  if (resized.length || plan.remove.length) {
    if (plan.remove.length) {
      const removed = plan.remove.map(l=>l.id);
      const [history] = await tx.select({id:orderStockHolds.id}).from(orderStockHolds)
        .where(inArray(orderStockHolds.orderLineId,removed)).limit(1);
      const [source] = await tx.select({id:orderLineSources.id}).from(orderLineSources)
        .where(inArray(orderLineSources.orderLineId,removed)).limit(1);
      if (history || source)
        throw new AppError(409,'Dòng có lịch sử giữ hàng hoặc phân bổ nguồn. Không thể xóa hoặc đổi mã.','ORDER_LINE_IN_USE');
    }
    if (resized.length) {
      const demand = await lineDemand(tx,order.id);
      for (const next of resized) {
        const old = original.get(next.id!)!;
        const {held,issued} = demand.forLine(old);
        // Match cappedOrderHolds. A quantity edit must neither release stock
        // implicitly nor revive a previously capped reservation.
        const effective = (qty:number)=>Math.min(held,Math.max(0,qty-Math.max(old.deliveredQty,issued)));
        if (effective(old.qty)!==effective(next.qty))
          throw new AppError(409,'Số lượng mới làm thay đổi phần đang giữ của "'+old.name+'". Kiểm tra và giải phóng giữ hàng trước khi sửa.','ORDER_HOLD_CONFLICT');
      }
    }
  }
  // Legacy approval debits must not silently follow edits to quantities or SKUs.
  const quantities = (rows: readonly { sku: string; qty: number }[]) => {
    const totals = new Map<string, number>(); for (const row of rows) totals.set(row.sku, (totals.get(row.sku) ?? 0) + row.qty);
    return JSON.stringify([...totals].sort(([a], [b]) => a.localeCompare(b)));
  };
  if (quantities(oldLines) !== quantities(plan.updates) && await saleMovesPosted(tx, order.id))
    throw new AppError(409, 'Đơn đã ghi trừ kho theo cơ chế cũ. Đối soát xuất/hoàn kho trước khi sửa mã hoặc số lượng.', 'ORDER_STOCK_POSTED');
  // Tạm chuyển thứ tự để sắp xếp lại không đụng unique (order_id, line_no).
  for (const l of oldLines) await tx.update(salesOrderLines).set({ lineNo: -l.lineNo }).where(eq(salesOrderLines.id, l.id));
  for (const l of plan.remove) await tx.delete(salesOrderLines).where(eq(salesOrderLines.id, l.id));
  for (const l of plan.updates) {
    const { id, ...values } = l;
    if (id) await tx.update(salesOrderLines).set(values).where(eq(salesOrderLines.id, id));
    else await tx.insert(salesOrderLines).values({ id: crypto.randomUUID(), orderId: order.id, ...values });
  }
  await ensureLineCosts(tx, order.id, 'amend', member.id);
  await tx.update(salesOrders).set({ ...(changedBuyer ? {customerId:buyerId,invoiceEmail:'',receiverName:'',receiverPhone:''} : {}), ...((changedBuyer || confirmedTerms && !keepReviewedDelivery && deliveryAddress !== order.address) ? {note:syncOrderDeliveryNotes(order.note,{deliveryAddress},data)} : {}), ...((changedBuyer || invalidateSubmission)?{submittedAt:null,submissionReview:null}:{}),...t, quoteNo: quote.quoteNo, quoteType: quote.quoteType,
    customerName: text(data.customer) || quote.customer, contact: text(data.contact), phone: text(data.phone, 100), email: text(data.email, 254),
    taxCode: text(data.customerTaxCode, 100), ...(keepReviewedDelivery ? {} : {address:text(deliveryAddress,2000)}),
    ...(!keepReviewedDelivery && isDate(data.deliveryDate) ? { expectedDeliveryDate: data.deliveryDate } : {}), updatedAt: now, revision: sql`${salesOrders.revision} + 1` }).where(eq(salesOrders.id, order.id));
  const linkedTerms = contractTermsFromQuote(data);
  // A quote edit must not replace the only copy of a legacy proposed date.
  delete linkedTerms.signedDate;
  if (confirmedTerms || buyerDelivery) linkedTerms.deliveryAddress = deliveryAddress;
  if (contractPlace !== undefined) linkedTerms.deliveryAddress = contractPlace;
  if (confirmedTerms && linkedTerms.depositRate === oldTerms?.depositRate) delete linkedTerms.depositRate;
  if (confirmedTerms && linkedTerms.paymentDays === oldTerms?.paymentDays) delete linkedTerms.paymentDays;
  const financialTerms = { ...(linkedTerms.depositRate !== undefined ? { depositRate: linkedTerms.depositRate } : {}), ...(linkedTerms.paymentDays !== undefined ? { paymentDays: linkedTerms.paymentDays } : {}) };
  if (k) {
    // Các đoạn Word đã sửa dựa trên hàng / tổng cũ không được che dữ liệu báo giá mới.
    const doc = JSON.parse(k.data);
    if (doc.edits && Object.values(doc.edits).some(v => Array.isArray(v) && v.length)) {
      doc.editHistory = [...(Array.isArray(doc.editHistory) ? doc.editHistory : []), { quoteRevision: quote.revision, savedAt: now, edits: doc.edits }].slice(-10);
      delete doc.edits;
    }
    if(k.status==='draft'&&!k.signedDate&&buyer){
      if(changedBuyer){
        doc.deliveryBuyerId=buyerId;
        for(const field of ['representativeName','representativeHonorific','representativeTitle'])delete doc.details?.[field];
      }
      doc.buyerSnapshot=buyer;
    }
    doc.details = { ...(doc.details || {}), ...Object.fromEntries(Object.entries(linkedTerms).filter(([, v]) => v !== undefined)) };
    await tx.update(salesContracts).set({ ...(confirmedTerms && linkedTerms.paymentMethod && linkedTerms.paymentMethod !== oldTerms?.paymentMethod ? {paymentMethod:linkedTerms.paymentMethod} : {}), ...(changedBuyer ? {customerId:buyerId} : {}), ...financialTerms, ...(!keepReviewedDelivery && linkedTerms.deliveryAddress!==undefined?{deliveryAddress:linkedTerms.deliveryAddress}:{}), value: t.total, depositAmount: Math.round(t.total * (linkedTerms.depositRate ?? k.depositRate) / 100), data: JSON.stringify(doc), updatedAt: now, revision: sql`${salesContracts.revision} + 1` }).where(eq(salesContracts.id, k.id));
  }
  if (!k || t.total !== order.total || (financialTerms.depositRate ?? k.depositRate) !== k.depositRate ||
      (financialTerms.paymentDays ?? k.paymentDays) !== k.paymentDays)
    await syncPaymentSchedules(tx, { ...order, ...t, status: orderStatusFromLines(order.status, plan.updates) }, k ? { ...k, ...financialTerms } : undefined, false, k ? undefined : contractTermsFromQuote(data).depositRate ?? 0);
  if (order.status !== 'draft') {
    await refreshOrderStatus(tx, order.id, null);
    // Sửa chứng từ không xuất kho; chỉ hoàn các dòng trừ kiểu cũ nếu chứng từ đã huỷ.
    await syncOrderStock(tx, member.id, order.id, `Manager sửa ${order.orderNo} theo báo giá ${quote.quoteNo}`);
    await removeMovements(tx, `sale:${order.id}:`);
    await recordSaleMovements(tx, order.id);
  }
}
/** Không nhân đôi kỳ đã thu; giữ liên kết phiếu thu và tính lại hạn phần còn lại khi đã giao xong. */
/** % cọc đang áp dụng của đơn hàng, đọc lại từ ghi chú kỳ cọc ("Đặt cọc 30% theo báo giá"). */
function depositRateOf(schedules: readonly { kind: string; note: string }[]) {
  const m = /Đặt cọc (\d+(?:[.,]\d+)?)%/.exec(schedules.find(s => s.kind === 'deposit')?.note || '');
  return m ? Number(m[1]!.replace(',', '.')) : 0;
}
async function syncPaymentSchedules(tx: Tx, order: typeof salesOrders.$inferSelect, contract?: typeof salesContracts.$inferSelect, resolvingDate=false, orderDepositRate?: number) {
  const schedules = await tx.select().from(paymentSchedules).where(eq(paymentSchedules.orderId, order.id));
  const payments = await tx.select({ id: customerPayments.scheduleId, amount: customerPayments.amount }).from(customerPayments).where(and(eq(customerPayments.orderId, order.id), isNull(customerPayments.voidedAt)));
  // Đơn hàng: chỉ đơn đã lập theo lịch có cọc mới tính lại cọc theo % báo giá; đơn cũ (một kỳ thu khi giao) giữ nguyên cấu trúc.
  const depositPlan = !contract && schedules.some(s => s.kind === 'deposit');
  const approvedDay = order.approvedAt ? vnDay(order.approvedAt) : null;
  const plans = contract ? contractSchedules(order.total, contract.depositRate, requireContractDate(contract))
    : depositPlan ? orderSchedules(order.total, orderDepositRate ?? depositRateOf(schedules), approvedDay)
    : [{ kind: 'balance' as const, amount: order.total, dueDate: null as string | null, note: 'Thanh toán khi giao hàng' }];
  const [latest] = await tx.select({ date: deliveries.deliveredAt }).from(deliveries)
    .where(and(eq(deliveries.orderId, order.id), eq(deliveries.status, 'delivered'))).orderBy(desc(deliveries.deliveredAt)).limit(1);
  if (order.status === 'delivered' && latest?.date) {
    const days = await balancePaymentDays(tx, order, contract);
    for (const p of plans) if (p.kind === 'balance') p.dueDate = addDays(vnDay(latest.date), days);
  }
  const paid = new Map<string,number>();
  for (const row of payments) if (row.id) paid.set(row.id,(paid.get(row.id) ?? 0) + row.amount);
  const paidIds = new Set(paid.keys());
  const plan = amendmentSchedules(schedules, plans, paidIds);
  for (const id of plan.remove) await tx.delete(paymentSchedules).where(eq(paymentSchedules.id, id));
  for (const item of plan.updates) {
    const { id, ...values } = item;
    if (contract && id && paidIds.has(id)) {
      const previous = schedules.find(row => row.id === id);
      // Preserve fully collected schedules. A Manager can still amend an open
      // installment without losing the partial payment or changing its ID.
      const collected = paid.get(id)!;
      if (!previous || values.amount < collected || ((resolvingDate || collected >= previous.amount) &&
          (previous.amount !== values.amount || previous.dueDate !== values.dueDate)))
        throw new AppError(409,'Kỳ đã thu tiền. Không thể thay đổi số tiền hoặc hạn thu.','PAID_SCHEDULE_LOCKED');
      if (resolvingDate || collected >= previous.amount) continue;
    }
    if (id) await tx.update(paymentSchedules).set({ ...values, contractId: contract?.id ?? null }).where(eq(paymentSchedules.id, id));
    else await tx.insert(paymentSchedules).values({ id: crypto.randomUUID(), orderId: order.id, contractId: contract?.id ?? null, ...values, createdAt: nowIso() });
  }
}
// Linked PUT order: stock_holds -> quote -> order. Never wait on stock_holds
// with either row locked. An unlinked quote need not serialize unrelated stock work.
quoteSaveHooks.prepareUpdate = async (tx,quoteId) => {
  const hasOrder = async () => (await tx.select({id:salesOrders.id}).from(salesOrders)
    .where(eq(salesOrders.quoteId,quoteId)).limit(1)).length>0;
  if (await hasOrder()) {
    await lockHolds(tx);
    return undefined;
  }
  // createOrderFromQuote takes FOR SHARE on the quote before inserting.
  // If it won the race while PUT waited for FOR UPDATE, retry from scratch.
  return async () => {
    if (await hasOrder())
      throw new AppError(409,'Báo giá vừa sinh đơn hàng / HĐKT. Tải lại trước khi sửa.','QUOTE_LINK_CHANGED');
  };
};
quoteSaveHooks.beforeSave.push(async (tx, old, member, incoming, deliveryConfirmation, sourceRowIds, linkedOrderId, env, linkedCheck, manualSapoReview) => {
  const order = await linkedOrder(tx, old.id);
  if (linkedOrderId !== undefined && (!order || linkedOrderId !== order.id || member.role !== 'manager'))
    throw new AppError(409,'Kiểm tra lại quyền Manager và tải lại đơn hàng / HĐKT liên kết.','QUOTE_LINK_CHANGED');
  if (order && order.status !== 'draft' && member.role !== 'manager') throw new AppError(409, `${docRef(order.id, order.orderNo, (await contractNosOf(tx, [order.id])).get(order.id)).Label} đã duyệt. Chỉ Manager được sửa báo giá và cập nhật chứng từ liên quan.`, 'ORDER_APPROVED');
  if (incoming) {
    const previous = JSON.parse(old.data);
    if (order || previous.contractDocument?.contractNumber) {
      const prior = orderLinesFromQuote(previous);
      const next = orderLinesFromQuote({type:incoming.type, vat:incoming.vat, rows:incoming.rows});
      const issued = order ? await tx.select().from(salesOrderLines)
        .where(eq(salesOrderLines.orderId,order.id)).for('update') : [];
      const keys = (lines:typeof prior) => JSON.stringify(lines.map(vatLineKey).sort());
      // A manually linked inventory SKU exists only on the Sale order.
      const snapshot = issued.map(l => l.inventoryManual ? {...l,sku:''} : l);
      const before = orderTotals(prior), after = orderTotals(next);
      const drift = order && (keys(snapshot)!==keys(prior) || before.tax!==order.tax ||
        before.subtotal!==order.subtotal || before.total!==order.total);
      if (order && (order.sapoOrderId || order.sapoOrderCode || order.sapoPushedAt)) {
        if (order.invoiceStatus==='issued' || order.invoiceNo?.trim() || order.invoiceIssuedAt)
          throw new AppError(409,'Đơn đã xuất hoá đơn. Giữ nguyên báo giá và chứng từ liên kết.','INVOICE_ISSUED');
        const financial = (lines:typeof prior)=>lines.map(l=>JSON.stringify([
          vatLineKey(l),l.listUnitPrice,l.discountType,l.discountValue
        ])).sort().join('\n');
        if (financial(prior)!==financial(next) || (previous.vat??8)!==incoming.vat) {
          if (manualSapoReview && member.role==='manager' && linkedOrderId===order.id) {
            if (order.channel!=='crm' || order.status==='cancelled' || order.invoiceStatus!=='none')
              throw new AppError(409,'Chỉ sửa đơn CRM còn hiệu lực và chưa yêu cầu hoá đơn.','ORDER_LOCKED');
            await markSapoReview(tx,order,member.id);
          } else await assertSapoQuantityEdit(tx,env,order,member.role,prior,next,(previous.vat??8)!==incoming.vat,linkedCheck as SapoDraftCheck | undefined);
        }
      }
      const rates = new Set(prior.map(l=>l.taxRate));
      const strict = rates.size!==1 || previous.vatChoice!=null || !order || order.invoiceStatus!=='none';
      // Explicit VAT selection must not freeze commercial amounts. Use the same
      // effective key as amendmentLines; ambiguous rows keep the existing lock.
      const key = (l:typeof prior[number]) => JSON.stringify([l.sku || l.name,l.unit]);
      const amountsOnly = previous.vatChoice!=null && rates.size===1 && order?.invoiceStatus==='none' &&
        !order.lineInventory && previous.type===incoming.type && prior.length===next.length &&
        prior.length===previous.rows.length && new Set(prior.map(key)).size===prior.length &&
        prior.every((l,i)=>key(l)===key(next[i]!) && l.sku===next[i]!.sku && l.name===next[i]!.name &&
          l.taxRate===next[i]!.taxRate);
      // Only the Manager editor that loaded this exact order can amend its
      // products and VAT. Match by the same unique identity as amendmentLines.
      const nextKeys = new Set(next.map(key));
      const unique = new Set(prior.map(key)).size===prior.length && nextKeys.size===next.length;
      const managerEdit = linkedOrderId!==undefined && order;
      if (managerEdit && drift)
        throw new AppError(409,'Đơn và báo giá không còn khớp. Kiểm tra chứng từ liên kết trước khi sửa.','QUOTE_VAT_LINKED');
      if (managerEdit && !unique && (keys(prior)!==keys(next) || !bindLinkedVatRows(previous.rows,incoming.rows,previous.vat,sourceRowIds)))
        throw new AppError(409,'Có dòng trùng mã hàng và đơn vị. Không xác định được dòng đơn tương ứng.','QUOTE_VAT_LINKED');
      if (managerEdit && unique && order.invoiceStatus==='none' && previous.type===incoming.type &&
          prior.length===previous.rows.length && next.length===incoming.rows.length) {
        const [contract] = await tx.select({signed:salesContracts.signedDate}).from(salesContracts)
          .where(and(eq(salesContracts.orderId,order.id),ne(salesContracts.status,'cancelled'))).for('update');
        if (contract?.signed) throw new AppError(409,'HĐKT đã ký. Không thể cập nhật từ báo giá.','CONTRACT_DOCUMENT_LOCKED');
        const oldByKey = new Map(prior.map((line,i)=>[key(line),{line,row:previous.rows[i]}]));
        const choice = incoming.vatChoice;
        const switchVat = (choice===8 || choice===10) && incoming.vat===choice;
        const valid = next.every((line,i)=>{
          const oldLine = oldByKey.get(key(line));
          if (!oldLine) return true;
          if (oldLine.row.id) incoming.rows[i].id=oldLine.row.id;
          const from8 = incoming.rows[i].vatFrom8===true;
          const rate = oldLine.line.taxRate;
          if (rate===line.taxRate && from8===(oldLine.row.vatFrom8===true)) return true;
          return switchVat && line.taxRate===choice && (rate===8 || (rate===10 && oldLine.row.vatFrom8===true)) &&
            from8===(choice===10 && oldLine.row.taxRate!=null);
        });
        if (!valid || (!switchVat && (previous.vatChoice!==choice || (previous.vat??8)!==incoming.vat)))
          throw new AppError(409,'Chọn VAT 8% hoặc 10% cho dòng được áp dụng. Giữ nguyên thuế suất riêng.','QUOTE_VAT_LINKED');
      } else {
        const switched = strict
          ? (!amountsOnly && (keys(prior)!==keys(next) || after.total!==before.total || after.subtotal!==before.subtotal)) ||
            !bindLinkedVatRows(previous.rows, incoming.rows, previous.vat, sourceRowIds, amountsOnly)
          : next.length!==prior.length || next.some(l=>!rates.has(l.taxRate));
        if (previous.vatChoice!==incoming.vatChoice || (previous.vat??8)!==incoming.vat || switched || drift)
          throw new AppError(409,managerEdit && order.invoiceStatus!=='none'
            ? 'Đơn đã yêu cầu hoặc phát hành hóa đơn. Kiểm tra hóa đơn trước khi sửa.'
            : 'Đã có đơn hàng / HĐKT. Không đổi VAT tại báo giá.','QUOTE_VAT_LINKED');
      }
      // An unchanged legacy buyer must not acquire a directory ID between
      // the editor's delivery confirmation and the linked order update.
      if (order && !order.customerId && !previous.customerId && !incoming.customerId &&
          (deliveryConfirmation as {fromQuotePrompt?:boolean}|null)?.fromQuotePrompt===true &&
          ['customer','contact','phone','email','customerTaxCode','customerAddress'].every(k=>(previous[k]||'')===(incoming[k]||'')))
        return {keepBuyer:true};
    }
  }
  if (order && incoming && (incoming.customerId || null) !== order.customerId) {
    const previous = JSON.parse(old.data);
    const fields = (q: Record<string,any>) => [q.contractDocument?.details?.deliveryAddress,quoteNoteTerms(q.notes).address];
    const normalize = (v: string) => v.trim().normalize('NFC').replace(/\s+/g,' ').toLocaleLowerCase('vi');
    const inherited = new Set([...fields(previous),previous.customerAddress,order.address].filter(Boolean).map(normalize));
    let address = fields(incoming).find(v => v && !inherited.has(normalize(v))) || '';
    if (deliveryConfirmation !== undefined) {
      const confirmation = deliveryConfirmation as {buyerId?:unknown;address?:unknown} | null;
      if (!confirmation || confirmation.buyerId !== incoming.customerId || typeof confirmation.address !== 'string' || confirmation.address.length > 2000)
        throw new AppError(400,'Xác nhận lại nơi giao hàng cho khách đang chọn.');
      address = confirmation.address.trim();
    }
    Object.assign(incoming,quoteWithContractTerms(incoming,{deliveryAddress:address},true));
  }
});
quoteSaveHooks.afterSave.push(syncDraftOrderFromQuote);
quoteSaveHooks.afterSave.push(async (tx, saved, member, previous) => {
  if (previous) await queueSapoQuantity(tx, saved.id, member.id, orderLinesFromQuote(JSON.parse(previous.data)), orderLinesFromQuote(JSON.parse(saved.data)));
});
quoteSaveHooks.dispatchLinked = dispatchSapoQuantityOfQuote;
// Chỉ hỏi Sapo khi Manager thật sự đổi số lượng của đơn đã liên kết; giao dịch lưu kiểm tra lại mọi điều kiện.
quoteSaveHooks.checkLinked = async (env, quoteId, member, incoming) => {
  if (member.role !== 'manager') return undefined;
  const [row] = await env.db.select({ data: quotations.data, order: salesOrders }).from(quotations)
    .innerJoin(salesOrders, eq(salesOrders.quoteId, quotations.id)).where(eq(quotations.id, quoteId)).limit(1);
  if (!row || !quantitiesChanged(orderLinesFromQuote(JSON.parse(row.data)), orderLinesFromQuote({type:incoming.type, vat:incoming.vat, rows:incoming.rows}))) return undefined;
  return checkSapoDraft(env, row.order);
};

/** Hạn thanh toán: đã quá hạn → kỳ quá hạn sớm nhất; chưa → kỳ có hạn gần nhất. Không có hạn thì null. */
function nextDue(schedules: readonly { dueDate: string | null }[], overdue: boolean, today: string) {
  const dates = schedules.map(s => s.dueDate).filter((d): d is string => !!d).sort();
  return (overdue ? dates.find(d => d <= today) : dates.find(d => d >= today)) ?? null;
}
export function registerSalesRoutes(router: Router<StaffEnv>, options: { purchaseLinks?: (db: StaffEnv['db'], member: SessionState['member'], order: { id: string; quoteId: string | null }) => Promise<{ id: string; number: string; internalNo?: string; supplierName?: string }[]> } = {}) {
  registerWebOrderEdits(router);
  registerOrderProductsRoutes(router, orderScopeFor);
  registerSaleAdminHandoff(router,orderScopeFor);
  registerProductionFiles(router,loadOrder,assertCanEditOrder);
  registerCrmReturnRoutes(router, loadOrder);
  registerStockModeRoutes(router, loadOrder,pickSaleWarehouse);
  registerCashCollectionRoutes(router,loadOrder,async(db,id)=>(await receivableOf(db,[id])).get(id)?.balance||0);
  registerContractLiquidationRoutes(router,loadOrder);
  registerOrderLiquidationRoutes(router,loadOrder);
  registerContractTemplateRoutes(router);
  registerContractSourceRoutes(router,loadOrder);
  /** Claw báo kết quả sau khi n8n tạo đơn Sapo; dùng cùng Bearer SAPO_SYNC_TOKEN, không dùng phiên trình duyệt. */
  router.post('/integrations/sapo/order-status', async c => {
    const body = await readJson(c.req, 128_000), status = text(body.status, 40), code = text(body.quote_number ?? body.sapo_order_code, 160);
    const sapoId = text(body.sapo_order_id == null ? '' : String(body.sapo_order_id), 80), sapoCode = text(body.sapo_order_code, 160) || code;
    if (!code) throw new AppError(400, 'Thiếu số đơn / HĐKT để cập nhật trạng thái Sapo.');
    const webResult=await recordWebSapoResult(c,body,code);if(webResult)return webResult;
    // Dry-run hoặc lỗi chỉ xác nhận callback; không ghi liên kết giả vào chứng từ.
    // Madam Sen báo lỗi: ghi vào dòng theo dõi để luồng dự phòng nhận việc (docs/DONG-BO-SAPO.md mục 4). Không đổi chứng từ.
    if (['failed', 'error'].includes(status)) {
      const recorded = await recordOrderPushResult(c.env.db as AnyDb, code, { ok: false, message: text(body.message ?? body.error, 500) });
      return json({ ok: true, ignored: !recorded, recorded: recorded ? 'failed' : undefined });
    }
    if (!sapoId || !['created', 'created_after_error', 'existing'].includes(status)) return json({ ok: true, ignored: true });
    const [found] = await c.env.db.select({ id: salesOrders.id,byLine:salesOrders.lineInventory }).from(salesOrders).leftJoin(salesContracts, eq(salesContracts.orderId, salesOrders.id))
      .where(or(eq(salesOrders.orderNo, code), eq(salesContracts.contractNo, code))).limit(1);
    if (!found) throw new AppError(404, 'Không tìm thấy đơn hàng / HĐKT tương ứng trên CRM.');
    if(found.byLine) throw new AppError(409,SALE_NO_SAPO,'SAPO_SALE_UNTRACKED');
    await c.env.db.update(salesOrders).set({ sapoOrderId: sapoId, sapoOrderCode: sapoCode, sapoPushedAt: text(body.updated_at, 60) || nowIso(), updatedAt: nowIso() }).where(eq(salesOrders.id, found.id));
    await recordOrderPushResult(c.env.db as AnyDb, code, { ok: true, sapoId, sapoCode, message: text(body.message, 500) || 'Đã tạo đơn Sapo.' });
    return json({ ok: true, orderId: found.id });
  }, 'sapo-sync');
  // Sửa số lượng đơn Sapo đã liên kết: bên nhận claim ngay trước khi sửa, rồi báo số lượng đọc lại.
  router.post('/integrations/sapo/order-quantity/claim', async c => json(await claimSapoQuantity(c.env, await readJson(c.req, 16_000))), 'sapo-sync');
  router.post('/integrations/sapo/order-quantity/result', async c => json(await finishSapoQuantity(c.env, await readJson(c.req, 128_000))), 'sapo-sync');

  // ================= ĐƠN ĐẶT HÀNG =================
  // A contract and its backing order represent one handoff. Always use the
  // current quote assignment, even for admins with company-wide read access.
  router.get('/orders/assigned-to-me', async c => {
    const m = viewer(c), manager = m.role === 'manager', mine = supportOrderScope(m);
    if ((!manager && !mine) || !can(m, 'page.orders') || !can(m, 'page.contracts'))
      throw new AppError(403, 'Không có quyền xem phân công Sale Admin.');
    const p = c.url.searchParams, kind = p.get('kind'), status = p.get('status') || 'active';
    const admin = manager ? p.get('admin') : null;
    const {limit, offset} = paging(c.url, 50, 200);
    // Match the exact quotation joined to this row, even when general sales access is broader.
    const scope = and(orderScope(c), manager ? undefined : eq(quotations.supportAssigneeId, m.id));
    const where = and(scope,
      admin === 'unassigned' ? isNull(quotations.supportAssigneeId) : admin ? eq(quotations.supportAssigneeId, admin) : undefined,
      kind === 'contract' ? isNotNull(salesContracts.id) : kind === 'order' ? isNull(salesContracts.id) : undefined,
      status === 'noncancelled' ? ne(salesOrders.status, 'cancelled')
        : status === 'active' ? and(ne(salesOrders.status, 'cancelled'), ne(salesOrders.status, 'delivered'))
        : status === 'draft' || status === 'unsubmitted' ? and(eq(salesOrders.status, 'draft'),
          status === 'draft' ? isNotNull(salesOrders.submittedAt) : isNull(salesOrders.submittedAt))
        : status === 'all' ? undefined : eq(salesOrders.status, status as OrderStatus),
      matchAllWords(foldSql(salesOrders.orderNo, salesContracts.contractNo, salesOrders.quoteNo, salesOrders.customerName), p.get('q')));
    const db = c.env.db;
    const [rows, admins] = await Promise.all([
      db.select({id:salesOrders.id, orderNo:salesOrders.orderNo, contractNo:salesContracts.contractNo,
        quoteNo:salesOrders.quoteNo, customerName:salesOrders.customerName, status:salesOrders.status,
        submittedAt:salesOrders.submittedAt, expectedDeliveryDate:salesOrders.expectedDeliveryDate,
        ownerName:employees.name, adminId:quotations.supportAssigneeId,
        adminName:sql<string|null>`(select a.name from ${employees} a where a.id=${quotations.supportAssigneeId})`,
        resultCount:sql<number>`count(*) over ()`,
        terms:{total:salesOrders.total,contractStatus:salesContracts.status,value:salesContracts.value,
          rate:salesContracts.depositRate,amount:salesContracts.depositAmount,signedDate:salesContracts.signedDate},
        invoiceStatus:salesOrders.invoiceStatus,
        invalidInvoice:sql<boolean>`${salesOrders.invoiceStatus}='issued' and
          (trim(${salesOrders.invoiceNo})='' or ${salesOrders.invoiceMode}<>'issue')`,
        held:sql<boolean>`exists(select 1 from ${cashCollections} where ${cashCollections.orderId}=${salesOrders.id} and ${cashCollections.status}='held')`,
        liquidation:sql<string|null>`case when ${salesOrders.status}='delivered' then
          case when ${salesContracts.id} is null then
            (select ${orderLiquidations.status} from ${orderLiquidations} where ${orderLiquidations.orderId}=${salesOrders.id}
              and ${orderLiquidations.status} in ('pending','approved'))
          else (select ${contractLiquidations.status} from ${contractLiquidations} where ${contractLiquidations.contractId}=${salesContracts.id}
              and ${contractLiquidations.status} in ('pending','approved')) end end`})
        .from(salesOrders).innerJoin(quotations, eq(quotations.id, salesOrders.quoteId))
        .leftJoin(salesContracts, eq(salesContracts.orderId, salesOrders.id))
        .leftJoin(employees, eq(employees.id, salesOrders.ownerId)).where(where)
        .orderBy(sql`nullif(${salesOrders.expectedDeliveryDate}, '') asc nulls last`, desc(salesOrders.createdAt), desc(salesOrders.id))
        .limit(limit).offset(offset),
      manager ? db.selectDistinct({id:employees.id, name:employees.name}).from(salesOrders)
        .innerJoin(quotations, eq(quotations.id, salesOrders.quoteId))
        .innerJoin(employees, eq(employees.id, quotations.supportAssigneeId)).where(scope).orderBy(asc(employees.name)) : [],
    ]);
    // Count in the same snapshot as the rows. An out-of-range page has no window value.
    const total = rows.length ? Number(rows[0]!.resultCount) : offset ? Number((await db.select({n:count()})
      .from(salesOrders).innerJoin(quotations, eq(quotations.id, salesOrders.quoteId))
      .leftJoin(salesContracts, eq(salesContracts.orderId, salesOrders.id)).where(where))[0]?.n ?? 0) : 0;
    // Only the authorised page. Do not send balances, warehouse or payment records to the list.
    const ids=rows.filter(r=>r.status!=='draft' && r.status!=='cancelled').map(r=>r.id);
    const finished=rows.filter(r=>r.status==='delivered').map(r=>r.id);
    const [inputs,progress,trips,slips,deliveryCounts,proof,redeliveries]=await Promise.all([
      ids.length ? paymentInputs(db,ids) : null, progressOf(db,ids),
      ids.length ? db.select({orderId:deliveries.orderId,id:deliveries.id,status:deliveries.status,plannedDate:deliveries.plannedDate}).from(deliveries)
        .where(and(inArray(deliveries.orderId,ids),ne(deliveries.status,'cancelled'))) : [],
      ids.length ? db.select({id:packingSlips.id,orderId:packingSlips.orderId,status:packingSlips.status,source:packingSlips.source,planSource:packingSlips.planSource})
        .from(packingSlips).where(and(inArray(packingSlips.orderId,ids),ne(packingSlips.status,'cancelled'))) : [],
      // Keep the cumulative order lines independent from the documents used to verify them.
      finished.length ? db.select({id:salesOrderLines.id,orderId:salesOrderLines.orderId,qty:salesOrderLines.qty,deliveredQty:salesOrderLines.deliveredQty})
        .from(salesOrderLines).where(inArray(salesOrderLines.orderId,finished)) : [],
      // One row per (delivery, order line). Retain empty delivered documents for review.
      finished.length ? db.select({orderId:deliveries.orderId,lineId:deliveryLines.orderLineId,qty:deliveryLines.qty})
        .from(deliveries).leftJoin(deliveryLines,eq(deliveryLines.deliveryId,deliveries.id))
        .where(and(inArray(deliveries.orderId,finished),eq(deliveries.status,'delivered'))) : [],
      redeliveryByLine(db,finished),
    ]);
    const today=vietnamDate().iso;
    const items=rows.map(({resultCount,terms,invoiceStatus,invalidInvoice,held,liquidation,...r})=>{
      const schedules=inputs?.sch.filter(x=>x.orderId===r.id)??[];
      const payments=inputs?.pay.filter(x=>x.orderId===r.id)??[];
      const adjustments=inputs?.adjustments.get(r.id);
      const gross=receivable(schedules,payments,today);
      const net=netReturnInputs(schedules,payments,adjustments);
      const debt=receivable(net.schedules,net.payments,today);
      // Settlements combine refunds and exchanges. Check the ledger independently of the schedule.
      const ledger=returnBalance(terms.total,gross.paid,adjustments?.credit??0,adjustments?.settled??0,0);
      const lines=deliveryCounts.filter(l=>l.orderId===r.id);
      const invalidDelivery=r.status==='delivered' && (orderStatusFromLines(r.status,lines)!=='delivered'
        || !verifiedDelivery(lines,proof.filter(p=>p.orderId===r.id),redeliveries));
      return {...r,next:assignedNext({...r,contractStatus:terms.contractStatus,invoiceStatus,invalidInvoice,
        invalidDelivery,invalidReturn:inputs?.invalidReturns.has(r.id)??false,openReturn:inputs?.openReturns.has(r.id)??false,
        held,liquidation,progress:progress.get(r.id),
        credited:(adjustments?.credit??0)>0,
        debt:validSchedule(terms,gross,debt,ledger.balance,adjustments)?debt:undefined,
        trips:trips.filter(t=>t.orderId===r.id).map(t=>t.status),slips:slips.filter(s=>s.orderId===r.id),
        // Giai đoạn 3: người phụ trách / hạn / liên kết phiếu (docs/PHAN-BO-NGUON-THEO-DONG.md › lộ trình).
        orderId:r.id,expectedDeliveryDate:r.expectedDeliveryDate,nextDueDate:nextDue(net.schedules,debt.overdue>0,today),
        tripDetails:trips.filter(t=>t.orderId===r.id).map(t=>({id:t.id,status:t.status,plannedDate:t.plannedDate}))})};
    });
    return json({rows:items, total, admins});
  }, 'business');

  const supportName = () => sql<string | null>`(select a.name from ${quotations} q
    join ${employees} a on a.id=q.support_assignee_id where q.id=${salesOrders.quoteId})`;

  router.get('/orders', async c => {
    const q = c.url.searchParams.get('q'), status = c.url.searchParams.get('status') || '', flow = c.url.searchParams.get('flow') || '';
    const invoice = c.url.searchParams.get('invoice') || '';
    const owner = c.url.searchParams.get('owner') || '', branch = c.url.searchParams.get('branch') || '', source = c.url.searchParams.get('source') || '';
    const from = c.url.searchParams.get('from') || '', to = c.url.searchParams.get('to') || '';
    if ((from && !isDate(from)) || (to && !isDate(to)) || (from && to && from > to)) throw new AppError(400, 'Khoảng ngày tạo không hợp lệ.');
    const exportMode = c.url.searchParams.get('export') === '1';
    const { limit, offset } = exportMode ? { limit: 5000, offset: 0 } : paging(c.url, 200, 500);
    const isGhn = or(eq(salesOrders.fulfillmentMode, 'cod'), sql`EXISTS (SELECT 1 FROM ${deliveries} WHERE ${deliveries.orderId}=${salesOrders.id} AND lower(${deliveries.carrier}) LIKE '%ghn%')`);
    const scopedFlow = and(orderScope(c), flow === 'order' ? sql`NOT EXISTS (SELECT 1 FROM ${salesContracts} WHERE ${salesContracts.orderId} = ${salesOrders.id})` : undefined);
    const where = and(
      scopedFlow, source === 'web' ? sql`false` : undefined,
      status === 'unsubmitted' ? and(eq(salesOrders.status, 'draft'), isNull(salesOrders.submittedAt))
        : status ? eq(salesOrders.status, status as OrderStatus) : undefined,
      // Đơn hàng và HĐKT là 2 luồng song song: trang Đơn hàng (flow=order) chỉ hiện đơn KHÔNG có HĐKT (khách đã có HĐ nguyên tắc).
      invoice === 'requested' || invoice === 'issued' || invoice === 'none' ? eq(salesOrders.invoiceStatus, invoice) : undefined,
      owner ? eq(salesOrders.ownerId, owner) : undefined,
      branch === 'crm' ? ne(salesOrders.channel, 'pos') : branch ? sql`EXISTS (SELECT 1 FROM ${posShifts} WHERE ${posShifts.id}=${salesOrders.shiftId} AND ${posShifts.registerId}=${branch})` : undefined,
      source === 'crm' ? ne(salesOrders.channel, 'pos') : source === 'pos' ? and(eq(salesOrders.channel, 'pos'), sql`NOT (${isGhn})`) : source === 'ghn' ? isGhn : undefined,
      from ? gte(salesOrders.createdAt, new Date(from + 'T00:00:00+07:00').toISOString()) : undefined,
      to ? lte(salesOrders.createdAt, new Date(to + 'T23:59:59.999+07:00').toISOString()) : undefined,
      matchAllWords(foldSql(salesOrders.orderNo, salesOrders.quoteNo, salesOrders.customerName, salesOrders.phone), q),
    );
    const webPage=await webDocumentPage(c,where,limit,offset);
    const crmPageIds=webPage.page.filter(x=>x.kind==='crm').map(x=>x.id);
    // Số đơn đang chờ xuất hoá đơn (cùng phạm vi + luồng, không theo ô tìm / bộ lọc) cho nút lọc "Chờ xuất hoá đơn".
    const pendingWhere = and(orderScope(c), ne(salesOrders.status, 'cancelled'), eq(salesOrders.invoiceStatus, 'requested'),
      flow === 'order' ? sql`NOT EXISTS (SELECT 1 FROM ${salesContracts} WHERE ${salesContracts.orderId} = ${salesOrders.id})` : undefined);
    const live = and(where, ne(salesOrders.status, 'cancelled'));
    const [[{ n: total = 0 } = {}], rows, [{ n: invoicePending = 0 } = {}], ownerOptions, branchOptions, [{ n: crmCount = 0 } = {}], [sum], [paidRow]] = await Promise.all([
      c.env.db.select({ n: count() }).from(salesOrders).where(where),
      c.env.db.select({ order: salesOrders, ownerName: employees.name, supportName: supportName(),
        branchName: sql<string>`coalesce((select ${posRegisters.name} from ${posShifts} inner join ${posRegisters} on ${posRegisters.id}=${posShifts.registerId} where ${posShifts.id}=${salesOrders.shiftId} limit 1),'VIGIFTS / CRM')`,
        deliveryStatus: sql<string>`coalesce((select ${deliveries.status} from ${deliveries} where ${deliveries.orderId}=${salesOrders.id} and ${deliveries.status}<>'cancelled' order by ${deliveries.updatedAt} desc limit 1),'')`,
        deliveryCarrier: sql<string>`coalesce((select ${deliveries.carrier} from ${deliveries} where ${deliveries.orderId}=${salesOrders.id} and ${deliveries.status}<>'cancelled' order by ${deliveries.updatedAt} desc limit 1),'')`,
      }).from(salesOrders).leftJoin(employees, eq(employees.id, salesOrders.ownerId)).where(and(where,crmPageIds.length?inArray(salesOrders.id,crmPageIds):sql`false`)).orderBy(...rankFirst(searchRank([salesOrders.orderNo, salesOrders.quoteNo, salesOrders.phone], salesOrders.customerName, q)), desc(salesOrders.createdAt), desc(salesOrders.id)),
      c.env.db.select({ n: count() }).from(salesOrders).where(pendingWhere),
      c.env.db.selectDistinct({ id: employees.id, name: employees.name }).from(salesOrders).innerJoin(employees, eq(employees.id, salesOrders.ownerId)).where(scopedFlow).orderBy(asc(employees.name)),
      c.env.db.selectDistinct({ id: posRegisters.id, name: posRegisters.name }).from(salesOrders).innerJoin(posShifts, eq(posShifts.id, salesOrders.shiftId)).innerJoin(posRegisters, eq(posRegisters.id, posShifts.registerId)).where(scopedFlow).orderBy(asc(posRegisters.name)),
      c.env.db.select({ n: count() }).from(salesOrders).where(and(scopedFlow, ne(salesOrders.channel, 'pos'))),
      c.env.db.select({ n: count(), revenue: sql<number>`coalesce(sum(${salesOrders.total}), 0)::float8`,
        // Kỳ cọc CRM; POS dùng phiếu thu cọc/thu trước COD nếu không có kỳ cọc riêng.
        deposit: sql<number>`coalesce(sum(coalesce(
          (select sum(ps.amount) from ${paymentSchedules} ps where ps.order_id=${salesOrders}.id and ps.kind='deposit'),
          (select sum(cp.amount) from ${customerPayments} cp where cp.order_id=${salesOrders}.id and cp.voided_at is null and cp.payment_source in ('pos_deposit','pos_cod_deposit')), 0)), 0)::float8`,
      }).from(salesOrders).where(live),
      c.env.db.select({ paid: sql<number>`coalesce(sum(${customerPayments.amount}), 0)::float8` }).from(customerPayments)
        .innerJoin(salesOrders, eq(salesOrders.id, customerPayments.orderId)).where(and(live, isNull(customerPayments.voidedAt))),
    ]);
    const revenue = Number(sum?.revenue ?? 0), paid = Number(paidRow?.paid ?? 0);
    const summary = { count: Number(sum?.n ?? 0)+webPage.summary.count, cancelled: Number(total) - Number(sum?.n ?? 0)+webPage.total-webPage.summary.count, revenue:revenue+webPage.summary.revenue, deposit: Number(sum?.deposit ?? 0), paid:paid+webPage.summary.paid, remaining: Math.max(0, revenue - paid)+webPage.summary.remaining, ...(webPage.summary.unknownPaymentCount?{unknownPaymentCount:webPage.summary.unknownPaymentCount}:{}) };
    const ids = rows.map(r => r.order.id);
    const [debts, contracts, ghnShipments] = await Promise.all([
      receivableOf(c.env.db, ids),
      ids.length ? c.env.db.select({ orderId: salesContracts.orderId, id: salesContracts.id, contractNo: salesContracts.contractNo, status: salesContracts.status }).from(salesContracts).where(inArray(salesContracts.orderId, ids)) : [],
      ids.length ? c.env.db.select({orderId:deliveries.orderId,id:deliveries.id,trackingCode:deliveries.trackingCode,trackingStatus:deliveries.trackingStatus,trackingUpdatedAt:deliveries.trackingUpdatedAt,status:deliveries.status}).from(deliveries)
        .where(and(inArray(deliveries.orderId,ids),sql`lower(trim(${deliveries.carrier}))='ghn'`,sql`trim(${deliveries.trackingCode})<>''`)).orderBy(desc(deliveries.updatedAt),desc(deliveries.createdAt),asc(deliveries.id)) : [],
    ]);
    const me=viewer(c),peerOwners=!canSalesCreateSapo(me,{status:'draft'})?new Set((await c.env.db.select({id:employees.id}).from(employees).where(departmentOwner(employees.id,me)??sql`false`)).map(m=>m.id)):new Set<string>();
    const crmDocuments=rows.map(({ order: r, ownerName, supportName, branchName, deliveryStatus, deliveryCarrier }) => { const contract = contracts.find(x => x.orderId === r.id) ?? null;
      // debtCounts = false (đơn chờ xác nhận chưa ký HĐKT / đã huỷ): chưa phát sinh công nợ.
      const orderSource = r.channel !== 'pos' ? 'crm' : r.fulfillmentMode === 'cod' || /ghn/i.test(deliveryCarrier) ? 'ghn' : 'pos';
      return { ...r,supportName,sapoOrderUrl:r.sapoOrderId?`${(c.env.sapoAdminBase||DEFAULT_SAPO_BASE).replace(/\/+$/,'')}/orders/${encodeURIComponent(r.sapoOrderId)}`:'',canCreateSapo:!r.lineInventory&&!r.sapoOrderId&&r.status!=='cancelled'&&r.stockMode!=='untracked'&&(canSalesCreateSapo(me,r)||canEditOrderFor(me,r)||r.status==='draft'&&(peerOwners.has(r.ownerId)||peerOwners.has(r.createdBy))), ownerName, branchName, deliveryStatus, deliveryCarrier, orderSource, ghnShipments:ghnShipments.filter(s=>s.orderId===r.id), receivable: debts.get(r.id), debtCounts: debtCounts(r.status, contract?.status), contract }; });
    const byId=new Map([...crmDocuments,...webPage.documents].map(o=>[o.id,o]));
    const ordered=webPage.page.map(p=>byId.get(p.kind==='web'?'web:'+p.id:p.id)).filter((o):o is NonNullable<typeof o>=>!!o);
    const exportDetails=exportMode?await orderExportDetails(c.env.db,ordered):undefined;
    return json({orders:ordered.map(o=>exportDetails?{...o,exportDetails:exportDetails.get(o.id)}:o),
      total: Number(total)+webPage.total, limit, offset, invoicePending: Number(invoicePending)+webPage.invoicePending, summary, filterOptions: { owners: ownerOptions, branches: [...(Number(crmCount) ? [{ id: 'crm', name: 'VIGIFTS / CRM' }] : []), ...new Map([...branchOptions,...webPage.branches].map(b=>[b.id,b])).values()] } });
  }, 'business');

  /** Hồ sơ đang hiệu lực của báo giá: dùng ID chính xác, giữ nguyên quyền xem đơn. */
  router.get('/orders/by-quote/:quoteId', async c => {
    const [order] = await c.env.db.select({
      id: salesOrders.id, orderNo: salesOrders.orderNo, contractNo: salesContracts.contractNo,
    }).from(salesOrders).leftJoin(salesContracts, eq(salesContracts.orderId, salesOrders.id))
      .where(and(eq(salesOrders.quoteId, c.params.quoteId!), ne(salesOrders.status, 'cancelled'), orderScope(c))).limit(1);
    return json({ order: order ?? null });
  }, 'business');

  // The form checks capabilities so a UI deploy cannot silently lose notes on an older API.
  router.get('/orders/create-config', async () => json({ version: 2, noteMaxLength: 20000, recipientFields: true }), 'business');

  /** Xem trước số đơn kế tiếp; không giữ số, lúc tạo máy chủ kiểm tra/cấp lại để tránh trùng. */
  router.get('/orders/next-no', async c => {
    const me = viewer(c), quoteId = text(c.url.searchParams.get('quoteId'), 80);
    const orderDate = text(c.url.searchParams.get('orderDate'), 10) || vietnamDate().iso;
    if (!isDate(orderDate)) throw new AppError(400, 'Ngày đặt không hợp lệ.');
    const [quote] = await c.env.db.select({ id: quotations.id }).from(quotations).where(and(eq(quotations.id, quoteId), quotationPredicate(me))).limit(1);
    if (!quote) throw new AppError(404, 'Không tìm thấy báo giá.');
    const used = (await c.env.db.select({ n: salesOrders.orderNo }).from(salesOrders).where(or(...documentNumberPatterns('DH', orderDate).map(pattern => sql`${salesOrders.orderNo} LIKE ${pattern}`)))).map(r => r.n);
    return json({ orderNo: nextDocNo('DH', orderDate, used) });
  }, 'business');

  router.put('/orders/:id/pos', async c => {
    const b = await readJson(c.req, 100000);
    const checked = await loadOrder(c, c.params.id!);
    await assertCanEditOrder(c, checked, 'đơn POS');
    const tracked = await c.env.db.select({ id: deliveries.id }).from(deliveries).where(and(eq(deliveries.orderId, checked.id), ne(deliveries.status, 'cancelled'), ne(deliveries.trackingCode, ''))).limit(1);
    if (pendingGhnEdit(checked.posSnapshot) || b.resumeGhnEdit || b.cancelGhnEdit || (tracked.length && b.lines !== undefined)) {
      return json(await editPosOrderWithGhn(c.env, checked.id, viewer(c), b, async (tx, id) => { await removeMovements(tx, `sale:${id}:`); await recordSaleMovements(tx, id); }));
    }
    return json(await c.env.db.transaction(async tx => {
      await cashLock(tx);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('stock_holds'))`);
      const o = await loadOrder(c, c.params.id!, tx);
      await assertCanEditOrder(c, o, 'đơn POS', tx);
      const [locked] = await tx.select().from(salesOrders).where(eq(salesOrders.id, o.id)).for('update');
      const result = await editPosOrder(tx, locked!, viewer(c), b);
      await removeMovements(tx, `sale:${o.id}:`);
      await recordSaleMovements(tx, o.id);
      return result;
    }));
  }, 'business');

  async function orderDetail(c: Ctx, id: string) {
    const db = c.env.db, order = await loadOrder(c, id), editable=await canEditOrderInDepartment(c,order),cancellable=editable&&await canEditOrderInDepartment(c,order,db,false);
    const [lines, contract, ships, schedules, payments] = await Promise.all([
      db.select().from(salesOrderLines).where(eq(salesOrderLines.orderId, order.id)).orderBy(asc(salesOrderLines.lineNo)),
      db.select({ contract: salesContracts, quoteData: quotations.data, quoteRevision: quotations.revision }).from(salesContracts)
        .leftJoin(quotations, eq(quotations.id, sql`coalesce(${salesContracts.quoteId}, ${order.quoteId})`))
        .where(eq(salesContracts.orderId, order.id)).limit(1)
        .then(rows => rows.map(({contract,quoteData,quoteRevision})=>{
          const source=quoteData?JSON.parse(quoteData):null,doc=JSON.parse(contract.data);
          if(source&&!doc.buyerSnapshot&&contract.status==='draft'&&!contract.signedDate){
            const buyer=contractBuyer(source);
            if(buyer && (buyer.id || null) === order.customerId && order.customerId === contract.customerId) doc.buyerSnapshot=buyer;
          }
          return {...contract,calendarDate:contractCalendarDate(contract),dateConflict:conflictingPlan(contract),data:JSON.stringify(doc),quoteRevision,sourceTerms:source?contractTermsFromQuote(doc.deliveryBuyerId ? {...source,customerAddress:''} : source):undefined};
        })),
      db.select().from(deliveries).where(eq(deliveries.orderId, order.id)).orderBy(asc(deliveries.plannedDate)),
      db.select().from(paymentSchedules).where(eq(paymentSchedules.orderId, order.id)).orderBy(asc(paymentSchedules.dueDate)),
      db.select().from(customerPayments).where(eq(customerPayments.orderId, order.id)).orderBy(asc(customerPayments.paidAt)),
    ]);
    // Print/UI must follow the parent order's line order, never the delivery insertion/query order.
    const [shipLines, shipPhotos] = ships.length ? await Promise.all([db.select(getTableColumns(deliveryLines)).from(deliveryLines)
      .innerJoin(salesOrderLines, eq(salesOrderLines.id, deliveryLines.orderLineId))
      .where(inArray(deliveryLines.deliveryId, ships.map(s => s.id)))
      .orderBy(asc(deliveryLines.deliveryId), asc(salesOrderLines.lineNo), asc(deliveryLines.orderLineId)),
      photoUrls(db, c.env.files, 'delivery', ships.filter(s => s.status === 'delivered').map(s => s.id))]) : [[], new Map<string, string[]>()];
    const confirmations=await deliveryConfirmations(db,ships);
    const settlements=order.channel==='pos'&&order.fulfillmentMode==='cod'&&order.shiftId&&ships.length
      ? await posCodSettlements(db,viewer(c),order.id,order.shiftId) : null;
    // Cho bản in đơn đặt hàng: mã khách hàng, người phụ trách, người soạn.
    const [cust] = order.customerId ? await db.select({ code: customers.customerCode, email: customers.email }).from(customers).where(eq(customers.id, order.customerId)).limit(1) : [];
    const contractCustomerId=(!contract[0]?.customerId || contract[0].customerId === order.customerId) ? order.customerId : null;
    const representativeContacts = contract[0]?.status === 'draft' && !contract[0].signedDate && contractCustomerId
      ? await db.select({id:customerContacts.id,name:customerContacts.name,title:customerContacts.title}).from(customerContacts).where(eq(customerContacts.customerId,contractCustomerId)) : [];
    const people = await db.select({ id: employees.id, name: employees.name, phone: employees.phone, role: employees.role }).from(employees)
      .where(inArray(employees.id, [order.ownerId, order.createdBy, order.invoiceRequestedBy, order.invoiceIssuedBy, ...payments.map(p => p.voidedBy)].filter((x): x is string => !!x)));
    const person = (id: string) => people.find(p => p.id === id);
    const purchases = can(viewer(c), 'page.purchases') && options.purchaseLinks ? await options.purchaseLinks(db, viewer(c), order) : [];
    const [returnSummary,adjustments]=await Promise.all([orderReturnSummary(db,order.id),returnAdjustments(db,[order.id])]);
    const adjustment=adjustments.get(order.id);
    const displayedLines=lines.map(l=>{const r=returnSummary.byLine.get(l.id)||{returnedQty:0,restockedQty:0,pendingReturnQty:0,redeliveryQty:0};return{...l,...r,historicalDeliveredQty:l.deliveredQty+r.redeliveryQty,customerKeptQty:Math.max(0,l.deliveredQty+r.redeliveryQty-r.returnedQty)};});
    const net=netReturnInputs(schedules,payments.filter(p=>!p.voidedAt),adjustment);
    const cashCollectionRows=order.channel==='crm'?await cashCollectionsForOrder(db,order.id):[];
    return {
      purchases,submissionReview:readSubmissionRecord(order.submissionReview),
      cashCollections: cashCollectionRows, cashHeld: cashCollectionRows.filter(r=>r.status==='held').reduce((sum,r)=>sum+r.amount,0), canConfirmCashCollection: viewer(c).role==='manager',
      canCollectCashWithoutDrawer: order.channel === 'crm' && canCollectCrmCashWithoutDrawer(viewer(c)),
      returnAdjustment: adjustment || null,
      returnSummary:{requests:returnSummary.requests,receivedQty:returnSummary.receivedQty,restockedQty:returnSummary.restockedQty},
      effectiveSchedules: net.schedules,
      order: { ...order, warehouseName: order.warehouseId ? (await db.select({ name: warehouses.name }).from(warehouses).where(eq(warehouses.id, order.warehouseId)).limit(1))[0]?.name ?? '' : '', posFees: order.channel === 'pos' ? snapshotPosFees(JSON.parse(order.posSnapshot || '{}')) : null, customerCode: cust?.code ?? '', customerEmail: cust?.email ?? '', ownerName: person(order.ownerId)?.name ?? '', ownerPhone: person(order.ownerId)?.phone ?? '',
        createdByName: person(order.createdBy)?.name ?? '', createdByCustomer: person(order.createdBy)?.role === 'customer',
        invoiceRequestedByName: order.invoiceRequestedBy ? person(order.invoiceRequestedBy)?.name ?? '' : '', invoiceIssuedByName: order.invoiceIssuedBy ? person(order.invoiceIssuedBy)?.name ?? '' : '',
        legacyStock:await legacyPreview(db,order),
        canEditSapoChoice:choiceOpen(order) && editable,
        canIssueInvoice: canIssueInvoice(viewer(c)), canCreateSapo: !order.lineInventory && !order.sapoOrderId && order.stockMode !== 'untracked' && (canSalesCreateSapo(viewer(c), order) || editable), canEdit: editable, canCancel:cancellable,
        // Đơn Sapo đã đẩy (mã đang giữ chỗ "pending:…" khi đang đẩy thì chưa tính).
        sapoQuantity: (order.sapoOrderId || order.sapoOrderCode || order.sapoPushedAt) ? await sapoQuantityState(c.env, order.id) : null,
        sapoOrderCode: order.sapoOrderId ? order.sapoOrderCode : null,
        sapoOrderUrl: order.sapoOrderId ? `${(c.env.sapoAdminBase || DEFAULT_SAPO_BASE).replace(/\/+$/, '')}/orders/${encodeURIComponent(order.sapoOrderId)}` : '' }, lines:displayedLines, contract: contract[0] ? { ...contract[0], representativeContacts, canManageTemplates: viewer(c).role === 'manager', canChangeDocumentVersion: editable && viewer(c).role==='manager' && contract[0].status==='draft' && !contract[0].signedDate && !JSON.parse(contract[0].data).packageIssue,
          canEditFinancial: editable && viewer(c).role==='manager' && (contract[0].status==='signed' || (contract[0].status==='draft' && !contract[0].signedDate && !JSON.parse(contract[0].data).packageIssue)),
          canEdit: editable && contract[0].status==='draft' && !contract[0].signedDate && !JSON.parse(contract[0].data).packageIssue, canCancel:cancellable, data: JSON.parse(contract[0].data) } : null,
      deliveries: ships.map(s => ({ ...s,codSettlement:settlements?.get(s.id)??null,...confirmations.get(s.id),canConfirm:canConfirmDelivery(viewer(c),order),canCancel:!isWarehouseMember(viewer(c))&&canConfirmDelivery(viewer(c),order),lines: shipLines.filter(l => l.deliveryId === s.id), photos: shipPhotos.get(s.id) ?? [] })),
      // Phiếu đã huỷ vẫn trả về (hiện gạch ngang + lý do) nhưng không tính vào đã thu.
      schedules, payments: payments.map(p => ({ ...p, voidedByName: p.voidedBy ? person(p.voidedBy)?.name ?? '' : '' })),
      receivable: receivable(net.schedules, net.payments, vietnamDate().iso), canVoidPayment: canVoidPayment(viewer(c)),
      progress: (await progressOf(db, [order.id])).get(order.id),
    };
  }
  router.get('/orders/:id/payment-qr',async c=>{
    const d=await orderDetail(c,c.params.id!);
    if(isWarehouseMember(viewer(c)))throw new AppError(403,'Không có quyền tạo QR thanh toán.');
    return json(orderPaymentQr({channel:d.order.channel,status:d.order.status,quoteType:d.order.quoteType,orderNo:d.order.orderNo,contract:d.contract,balance:d.receivable.balance,held:d.cashHeld}));
  },'business');
  // A successful write remains successful if its optional read projection fails.
  async function confirmedDetail(c: Ctx, id: string) { try { return await orderDetail(c,id); } catch { return undefined; } }
  router.get('/orders/:id', async c => json(c.params.id!.startsWith('web:')?await webDocumentDetail(c,c.params.id!.slice(4)):await orderDetail(c,c.params.id!)), 'business');

  /**
   * Xem trước đẩy Sapo cho popup chọn kho: `?quoteId=` (trước khi sinh đơn) hoặc `?orderId=` (trước khi lập HĐKT).
   * Trả kho Sapo, NV phụ trách trên Sapo, lỗi dữ liệu; đơn đã có trên Sapo thì trả `pushed`.
   */
  router.get('/sapo/preview', async c => {
    const p = c.url.searchParams, me = viewer(c);
    if (p.get('orderId')) {
      if(p.get('orderId')!.startsWith('web:'))return json(await previewWebSapo(c));
      const o = await loadOrder(c, p.get('orderId')!);
      if(o.lineInventory)throw new AppError(409,SALE_NO_SAPO,'SAPO_SALE_UNTRACKED');
      if (o.sapoOrderId) return json({ pushed: { code: o.sapoOrderCode, url: `${(c.env.sapoAdminBase || DEFAULT_SAPO_BASE).replace(/\/+$/, '')}/orders/${encodeURIComponent(o.sapoOrderId)}` }, required: sapoPushRequired(c) });
      if (o.channel === 'pos') return json({ required: sapoPushRequired(c), viaClaw: true, connected: true,
        code: o.orderNo, owner: '', account: null, locations: [], problems: [] });
      const lines = await c.env.db.select({ sku: salesOrderLines.sku }).from(salesOrderLines).where(eq(salesOrderLines.orderId, o.id));
      const [contract] = await c.env.db.select({ no: salesContracts.contractNo }).from(salesContracts).where(eq(salesContracts.orderId, o.id)).limit(1);
      return json(await sapoPreview(c, { code: contract?.no || o.orderNo, ownerId: o.ownerId, lines: lines.map(l => ({ sku: l.sku.trim() })), customerName: o.customerName }));
    }
    const [quote] = await c.env.db.select().from(quotations).where(and(eq(quotations.id, text(p.get('quoteId'), 80)), quotationPredicate(me))).limit(1);
    if (!quote) throw new AppError(404, 'Không tìm thấy báo giá.');
    const data = JSON.parse(quote.data);
    return json(await sapoPreview(c, { code: '', ownerId: quote.assigneeId ?? quote.creatorId, lines: orderLinesFromQuote(data).map(l => ({ sku: String(l.sku ?? '').trim() })), customerName: text(data.customer) || quote.customer }));
  }, 'business');

  /** Tạo đơn từ báo giá (người xem được báo giá mới tạo được). Mỗi báo giá một đơn đang hiệu lực. */
  router.post('/orders', async c => {
    const body = await readJson(c.req, 128_000), me = viewer(c), quoteId = text(body.quoteId, 80);
    const [quote] = await c.env.db.select().from(quotations).where(and(eq(quotations.id, quoteId), quotationPredicate(me))).limit(1);
    if (!quote) throw new AppError(404, 'Không tìm thấy báo giá.');
    if (quote.approvalStatus !== 'approved') throw new AppError(409, 'Báo giá chưa được duyệt. Chỉ báo giá đã duyệt mới tạo được đơn hàng.', 'QUOTE_NOT_APPROVED');
    assertSalePurchasing(JSON.parse(quote.data));
    const input = cleanOrderInput(body);
    const customOrderNo = text(body.orderNo, 120).replace(/\s+/g, ' ');
    if (customOrderNo && /[\u0000-\u001f<>]/.test(customOrderNo)) throw new AppError(400, 'Số đơn hàng không hợp lệ.');
    // Đơn sinh từ báo giá luôn là NHÁP – kể cả Manager tạo – chờ Manager duyệt.
    // Có tạo đơn Sapo (mặc định): sau khi lưu đơn, giao n8n/OpenClaw tạo đơn Sapo; `pushSapo: false` → chỉ tạo đơn web. HĐKT là luồng riêng: POST /contracts { quoteId }.
    // Đơn / HĐKT Sale không quản lý tồn: không đẩy Sapo (Sapo sẽ tự trừ tồn) – docs/SALE-KHONG-QUAN-LY-TON.md.
    if (body.saleChoiceOnly===true && (!isSaleTemplate(JSON.parse(quote.data)) || quote.quoteType!=='B2B'))
      throw new AppError(409,'Mẫu báo giá đã đổi. Mở lại hồ sơ.');
    if (isSaleTemplate(JSON.parse(quote.data)) && body.pushSapo !== undefined && typeof body.pushSapo !== 'boolean')
      throw new AppError(400,'Chọn Có hoặc Không cho Sapo.');
    const viaClaw = wantsSapoPush(c, body) && !isSaleTemplate(JSON.parse(quote.data));
    if (viaClaw) assertSapoClawReady(c);
    let sapo: SapoPushOutcome = null;
    // Nhân viên sinh đơn: NHÁP, chỉ gửi Manager khi bấm "Gửi duyệt" (POST /orders/:id/submit). Manager sinh đơn: coi như đã gửi.
    const submitted = me.role === 'manager';
    const warehouseId = await pickSaleWarehouse(c.env.db, quote.assigneeId ?? quote.creatorId, me, body.warehouseId);
    const id = await createOrderFromQuote(c.env.db, quote, { saleSapoChoice:body.pushSapo===true, createdBy: me.id, status: 'draft', submitted, warehouseId, ...input,
      debtWarningAccepted: body.debtWarningAccepted === true, orderNo: customOrderNo || undefined,
      inTx: async (tx, orderId) => { await saveQuoteStockPlan(tx,orderId,me.id,body.stockPlan); await bindProductionFiles(tx,c,quote,orderId,body.productionFileIds); } });
    if (viaClaw) sapo = await sendOrderToClaw(c, id, 'order');
    const [o] = await c.env.db.select({ orderNo: salesOrders.orderNo, customerName: salesOrders.customerName, total: salesOrders.total }).from(salesOrders).where(eq(salesOrders.id, id)).limit(1);
    if (submitted) await notifyMany(c.env, 'approvers', { eventType: 'order_pending', title: 'Đơn hàng mới chờ duyệt', body: `${me.name}: ${o!.orderNo} – ${o!.customerName} · ${new Intl.NumberFormat('vi-VN').format(o!.total)} đ`,
      url: `/index.html#/orders/${id}`, actorId: me.id, data: { orderId: id } });
    return json({ id, orderNo: o!.orderNo, sapo }, 201);
  }, 'business');

  registerSubmissionReview(router,loadOrder,assertCanEditOrder);

  /**
   * Đổi kho bán của đơn / HĐKT. Nháp: người phụ trách / người tạo (kho người phụ trách được bán). Đã duyệt: chỉ Manager – sổ kho
   * chỉ đổi kho dự kiến trước khi xuất. Đơn cũ đã xuất kho qua phiếu đóng gói (trước khi có kho bán) thì không đổi được (tránh trừ hai lần).
   */
  router.put('/orders/:id/warehouse', async c => {
    const body = await readJson(c.req, 1_024), me = viewer(c), order = await loadOrder(c, c.params.id!);
    if (order.status === 'cancelled') throw new AppError(409, 'Đơn hàng / HĐKT đã huỷ.');
    if (order.channel !== 'crm') throw new AppError(409, 'Đơn POS / web xuất kho theo quầy, không đổi kho bán.');
    if (order.status !== 'draft' && me.role !== 'manager') throw new AppError(403, 'Đơn đã duyệt. Chỉ Manager đổi được kho bán.', 'ORDER_APPROVED');
    if (order.status === 'draft') await assertCanEditOrder(c, order);
    const warehouseId = await pickSaleWarehouse(c.env.db, order.ownerId, me, body.warehouseId);
    if (!warehouseId) throw new AppError(400, 'Chọn kho bán.');
    await c.env.db.transaction(async tx => {
      // Per-line Sale shares the hold/order lock order used by reservation and packing.
      // Do not strand reservations in the previous warehouse or move supplier allocations silently.
      if(order.lineInventory)await lockHolds(tx);
      const [locked] = await tx.select().from(salesOrders).where(eq(salesOrders.id, order.id)).for('update');
      if (!locked || locked.status !== order.status || locked.lineInventory !== order.lineInventory ||
        (order.lineInventory && (locked.revision !== order.revision || locked.warehouseId !== order.warehouseId)))
        throw new AppError(409, 'Đơn hàng / HĐKT vừa thay đổi. Tải lại trang.', 'ORDER_CHANGED');
      if (locked.warehouseId === warehouseId) return;
      if(locked.lineInventory){
        const [held]=await tx.select({id:orderStockHolds.id}).from(orderStockHolds).where(and(eq(orderStockHolds.orderId,locked.id),
          eq(orderStockHolds.status,'active'),gt(orderStockHolds.expiresAt,nowIso()),gt(orderStockHolds.qty,0))).limit(1);
        if(held)throw new AppError(409,'Đơn còn giữ hàng ở kho cũ. Huỷ giữ hàng trước khi đổi kho; sau đó giữ hàng lại ở kho mới theo tồn có thể bán.','STOCK_HOLD_IN_USE');
        const [source]=await tx.select({id:orderLineSources.id}).from(orderLineSources).where(and(eq(orderLineSources.orderId,locked.id),eq(orderLineSources.status,'active'))).limit(1);
        if(source)throw new AppError(409,'Đơn còn phân bổ nguồn hàng. Huỷ phân bổ trước khi đổi kho bán.','STOCK_PLAN_IN_USE');
        if(locked.status!=='draft')await lockSaleCatalog(tx,locked);
      }
      if (await saleMovesPosted(tx, order.id)) throw new AppError(409, 'Đơn đã ghi trừ kho theo cơ chế cũ. Đối soát xuất/hoàn kho trước khi đổi kho bán.', 'ORDER_ALREADY_ISSUED');
      const planned = await tx.select({id:packingSlips.id}).from(packingSlips).where(and(eq(packingSlips.orderId,order.id),ne(packingSlips.status,'cancelled'))).limit(1);
      if (planned.length && !await saleMovesPosted(tx,order.id)) throw new AppError(409,'Huỷ các phiếu kế hoạch nguồn hàng rồi lập lại trước khi đổi kho bán.','STOCK_PLAN_IN_USE');
      if (order.status !== 'draft' && !locked.warehouseId) {
        const issued = await tx.select({ id: packingSlips.id }).from(packingSlips).where(and(eq(packingSlips.orderId, order.id), eq(packingSlips.status, 'packed'), isNotNull(packingSlips.stockWarehouseId))).limit(1);
        if (issued.length) throw new AppError(409, 'Đơn đã xuất kho qua phiếu đóng gói trước khi có kho bán – không gán kho bán được (tránh trừ hai lần).', 'ORDER_ALREADY_ISSUED');
      }
      await tx.update(salesOrders).set({ warehouseId, updatedAt: nowIso(), revision: sql`${salesOrders.revision} + 1` }).where(eq(salesOrders.id, order.id));
      await syncOrderStock(tx, me.id, order.id, `Đổi kho bán ${order.orderNo}`);
    });
    return json({ ok: true, warehouseId });
  }, 'business');

  /**
   * Kho bán chọn được cho đơn (người phụ trách được bán; Manager mọi kho) + tồn từng dòng tại từng kho đó – popup chọn kho / duyệt đơn.
   * Không trả kho riêng người xem không được thấy tồn.
   */
  router.get('/orders/:id/warehouses', async c => {
    const me = viewer(c), order = await loadOrder(c, c.params.id!), db = c.env.db;
    const configured = await sellersConfigured(db);
    const [owner] = await db.select({ role: employees.role, positionId: employees.positionId }).from(employees).where(eq(employees.id, order.ownerId)).limit(1);
    const list = !configured || me.role === 'manager' ? await sellableWarehouses(db, { role: 'manager' }) : owner ? await sellableWarehouses(db, owner) : [];
    const lines = await db.select({ sku: salesOrderLines.sku, name: salesOrderLines.name, qty: salesOrderLines.qty }).from(salesOrderLines).where(eq(salesOrderLines.orderId, order.id));
    const skus = [...new Set(lines.map(l => l.sku).filter(Boolean))];
    const stock = await readCatalogStock(db, skus);
    const hidden = await hiddenWarehouseIds(db, me);
    return json({ configured, warehouseId: order.warehouseId, warehouses: list.filter(w => !hidden.has(w.id) || w.id === order.warehouseId).map(w => ({ id: w.id, name: w.name,
      lines: hidden.has(w.id) ? [] : lines.filter(l => l.sku).map(l => ({ sku: l.sku, name: l.name, need: l.qty, stock: stock.find(s => s.sku === l.sku && s.warehouseId === w.id)?.quantity ?? 0 })) })) });
  }, 'business');

  /** Push an existing document; never create another CRM order/contract. Row lock serializes double clicks. */
  // Records intent only. No preview, queue, retry, stock or external call.
  router.post('/orders/:id/sapo-choice', async c => {
    const body=await readJson(c.req,1024);
    if(typeof body.pushSapo!=='boolean' || !Number.isSafeInteger(body.revision) || body.orderId!==c.params.id)
      throw new AppError(400,'Thiếu lựa chọn hoặc phiên bản đơn hàng.');
    const choice=body.pushSapo;
    return c.env.db.transaction(async tx=>{
      const [o]=await tx.select().from(salesOrders).where(and(eq(salesOrders.id,c.params.id!),orderScope(c))).for('update');
      if(!o) throw new AppError(404,'Không tìm thấy đơn hàng.');
      if(!choiceOpen(o) || o.revision!==body.revision)
        throw new AppError(409,'Đơn đã thay đổi hoặc đã khóa. Mở lại hồ sơ.');
      if(!await canEditOrderInDepartment(c,o,tx)) throw new AppError(403,'Không có quyền sửa đơn nháp.');
      if(o.saleSapoChoice===choice) return json({saleSapoChoice:choice,revision:o.revision});
      const revision=o.revision+1, now=nowIso();
      await tx.update(salesOrders).set({saleSapoChoice:choice,revision,updatedAt:now}).where(eq(salesOrders.id,o.id));
      await tx.insert(auditLogs).values({
        id:crypto.randomUUID(),actorId:viewer(c).id,module:'sales',action:'sale-sapo-choice',
        entityType:'sales_orders',entityId:o.id,createdAt:now,
        data:JSON.stringify({before:o.saleSapoChoice,after:choice,revision})
      });
      return json({saleSapoChoice:choice,revision});
    });
  }, 'business');

  router.post('/orders/:id/sapo-quantity', async c => {
    await readJson(c.req, 1_024);
    if (viewer(c).role !== 'manager') throw new AppError(403, 'Chỉ Manager được gửi lại số lượng sang Sapo.');
    const order = await loadOrder(c, c.params.id!);
    return json({ sapoQuantity: await retrySapoQuantity(c.env, order.id, viewer(c).id) });
  }, 'business');
  router.post('/orders/:id/sapo', async c => {
    await readJson(c.req, 1_024);if(c.params.id!.startsWith('web:'))return json(await createWebSapo(c));
    const order = await loadOrder(c, c.params.id!);
    if (order.sapoOrderId) return json({ sapo: linkedSapo(c, order) });
    // Công tắc tắt đẩy Sapo (SAPO_ORDER_PUSH=off) áp dụng cho cả nút "Tạo đơn Sapo" trên chứng từ có sẵn.
    if (order.lineInventory || order.stockMode === 'untracked') throw new AppError(409, SALE_NO_SAPO, 'SAPO_SALE_UNTRACKED');
    if (!sapoPushRequired(c)) throw new AppError(409, 'Đẩy đơn sang Sapo đang tắt trên hệ thống.', 'SAPO_PUSH_DISABLED');
    await assertCanCreateSapo(c, order);
    // Retry the original POS integration: preserve pos:<orderNo>, branch, discounts and fees.
    // Sending a request never re-runs checkout or changes CRM stock/cash.
    if (order.channel === 'pos') return json({ sapo: await sendPosOrderToClaw(c.env, order.id) });
    assertSapoClawReady(c);
    return json({ sapo: await sendOrderToClaw(c, order.id, (await c.env.db.select({ id: salesContracts.id }).from(salesContracts).where(eq(salesContracts.orderId, order.id)).limit(1)).length ? 'hdkt' : 'order') });
  }, 'business');

  router.get('/quotes/:id/approval-preflight', async c => {
    const [quote] = await c.env.db.select().from(quotations).where(and(eq(quotations.id, c.params.id!), quotationPredicate(viewer(c))));
    if (!quote) throw new AppError(404, 'Không tìm thấy báo giá.');
    const data = JSON.parse(quote.data);
    let vatPaymentReview;
    if (data.vatChoice && (data.paymentNotesManual || !data.paymentTerms ||
        (data.contractDocument?.details?.depositRate ?? data.paymentTerms.depositRate) !== data.paymentTerms.depositRate)) {
      const {total} = orderTotals(orderLinesFromQuote(data));
      const rate = contractTermsFromQuote(data).depositRate;
      vatPaymentReview = {total, deposit: rate == null ? null : Math.round(total * rate / 100)};
    }
    return json({ vatPaymentReview, customerName: quote.customer, asOf: vietnamDate().iso,
      ...(canApprove(viewer(c)) ? { purchaseCostsReady: !approvalCosts(data).missingPurchase && !missingSalePurchasing(data) } : {}),
      debt: await approvalDebt(c.env.db, data.customerId || null, String(data.customerTaxCode || '')) });
  }, 'business');

  router.get('/orders/:id/approval-preflight', async c => {
    if (!canApprove(viewer(c))) throw new AppError(403, 'Chỉ người được duyệt xem kiểm tra phê duyệt.', 'APPROVER_ONLY');
    const order = await loadOrder(c, c.params.id!);
    const [quote] = order.quoteId ? await c.env.db.select().from(quotations).where(eq(quotations.id, order.quoteId)) : [];
    const requestedPayer=readSubmissionRecord(order.submissionReview)?.shippingPayer;
    const sourcePlan=await c.env.db.select({orderLineId:packingSlipLines.orderLineId,sku:packingSlipLines.sku,qty:packingSlipLines.qty,unit:packingSlipLines.unit,slipNo:packingSlips.slipNo,planSource:packingSlips.planSource,source:packingSlips.source,sourceNote:packingSlips.sourceNote,status:packingSlips.status,warehouseName:warehouses.name,plannedDate:packingSlips.plannedDeliveryDate}).from(packingSlips).innerJoin(packingSlipLines,eq(packingSlipLines.slipId,packingSlips.id)).leftJoin(warehouses,eq(warehouses.id,packingSlips.stockWarehouseId)).where(and(eq(packingSlips.orderId,order.id),ne(packingSlips.status,'cancelled'))).orderBy(asc(packingSlips.createdAt),asc(packingSlips.id));
    const costReview=quote?await orderCostReview(c.env.db,order.id,JSON.parse(quote.data)):null;
    // Một màn duyệt: điều khoản thanh toán + thông tin giao hàng lấy sẵn từ báo giá / HĐKT / phần nhân viên đã xác nhận khi gửi duyệt.
    const submitted=readSubmissionRecord(order.submissionReview);
    const [contract]=await c.env.db.select().from(salesContracts).where(and(eq(salesContracts.orderId,order.id),ne(salesContracts.status,'cancelled'))).limit(1);
    const quoteDoc=quote?JSON.parse(quote.data):null,quoteRate=quoteDoc?contractTermsFromQuote(quoteDoc).depositRate:undefined;
    // Đơn hàng: số cọc đang phải thu theo lịch (cọc theo % báo giá); đơn cũ không có kỳ cọc → thu toàn bộ khi giao.
    const [orderDeposit]=contract?[]:await c.env.db.select({amount:paymentSchedules.amount,note:paymentSchedules.note}).from(paymentSchedules).where(and(eq(paymentSchedules.orderId,order.id),eq(paymentSchedules.kind,'deposit'))).limit(1);
    const terms={kind:contract?'contract' as const:'order' as const,
      depositRate:contract?contract.depositRate:orderDeposit?depositRateOf([{kind:'deposit',note:orderDeposit.note}]):quoteRate??null,
      depositAmount:contract?contract.depositAmount:orderDeposit?.amount??null,
      depositScheduled:contract?true:!!orderDeposit,
      balanceDays:await balancePaymentDays(c.env.db,order,contract??null),
      paymentMethod:submitted?submissionPaymentLabel(submitted):null,
      deliveryDate:order.expectedDeliveryDate??submitted?.deliveryDate??null,
      deliveryAddress:order.address||submitted?.deliveryAddress||'',
      receiver:[order.receiverName||submitted?.receiverName,order.receiverPhone||submitted?.receiverPhone].filter(Boolean).join(' · ')};
    // Nội dung khách thấy trên báo giá (không có giá vốn / NCC): ghi chú, yêu cầu in từng dòng, phần in & ship nhân viên đã xác nhận khi gửi duyệt.
    const sourceRows=Array.isArray(quoteDoc?.rows)?quoteDoc.rows as Record<string,unknown>[]:[];
    const quoteInfo={notes:typeof quoteDoc?.notes==='string'?quoteDoc.notes:'',
      printRows:sourceRows.filter(r=>Number(r.qty)>0&&(Number(r.printFee)>0||typeof r.printDescription==='string'&&r.printDescription.trim()))
        .map(r=>({name:String(r.name||r.sku||''),sku:String(r.sku||''),qty:Number(r.qty),printFee:Number(r.printFee)||0,printDescription:typeof r.printDescription==='string'?r.printDescription:''})),
      printing:submitted?{mode:submitted.printMode,instructions:submitted.printInstructions,sampleDate:submitted.sampleDate||null}:null,
      shipping:submitted?{payer:submitted.shippingPayer,fee:submitted.shippingFee??null}:null};
    return json({ customerName: order.customerName, asOf: vietnamDate().iso, terms, quoteInfo,
      ...(viewer(c).role==='manager'&&costReview?{purchaseCosts:costReview.purchaseCosts}:{}),
      debt: await approvalDebt(c.env.db, order.customerId, order.taxCode, order.id),
      costs: costReview?{...costReview.costs,missingShipping:costReview.costs.missingShipping||!!requestedPayer&&JSON.parse(quote!.data).shipping?.payer!==requestedPayer}:{missingSource:true},
      sourcePlan,shippingFee:readSubmissionRecord(order.submissionReview)?.shippingFee??null,shippingPayer:readSubmissionRecord(order.submissionReview)?.shippingPayer??null,quoteRevision:quote?.revision??null,quoteId: can(viewer(c), 'page.quotes') ? order.quoteId : null });
  }, 'business');

  router.put('/orders/:id/status', async c => {
    const body = await readJson(c.req, 1_024), status = body.status;
    if (status !== 'cancelled' && status !== 'confirmed') throw new AppError(400, 'Chỉ đổi được sang "Đã xác nhận" hoặc "Huỷ".');
    if(body.deliveryDate!==undefined&&(status!=='confirmed'||!isDate(body.deliveryDate)||new Date(body.deliveryDate+'T00:00:00Z').toISOString().slice(0,10)!==body.deliveryDate))throw new AppError(400,'Chọn ngày giao dự kiến hợp lệ.');
    const order = await loadOrder(c, c.params.id!);
    if (order.status !== 'draft' && viewer(c).role !== 'manager') throw new AppError(403, 'Đơn đã duyệt. Chỉ Manager được chỉnh sửa hoặc huỷ.', 'ORDER_APPROVED');
    if (status === 'cancelled' && saleFlowOf(order.posSnapshot)) throw new AppError(409,'Đơn cọc/trả trước: dùng Huỷ/hoàn tại POS để xử lý tiền và hàng.');
    if (status === 'cancelled') await assertCanEditOrder(c, order,'đơn hàng / HĐKT',c.env.db,false);
    if (status === 'cancelled') {
      const [paid] = await c.env.db.select({ n: sql<number>`count(*)` }).from(customerPayments).where(and(eq(customerPayments.orderId, order.id), isNull(customerPayments.voidedAt)));
      const lines = await c.env.db.select().from(salesOrderLines).where(eq(salesOrderLines.orderId, order.id));
      if (Number(paid?.n) > 0 && !lines.some(l => l.deliveredQty > 0) && order.channel === 'pos' && order.fulfillmentMode === 'cod')
        throw new AppError(409, 'Đơn Ship COD đã thu cọc: dùng "Đổi / trả hàng" của đơn (thu hồi đơn chưa giao) để nhận hàng hoàn về kho và hoàn cọc cho khách.', 'COD_DEPOSIT_RECOVER');
      if (Number(paid?.n) > 0 || lines.some(l => l.deliveredQty > 0)) throw new AppError(409, 'Đơn đã giao hoặc đã thu tiền, không huỷ được.');
    }
    if (status === 'confirmed' && !canApprove(viewer(c))) throw new AppError(403, 'Chỉ Manager hoặc người được Manager chỉ định duyệt đơn hàng / HĐKT.', 'APPROVER_ONLY');
    if (status === 'confirmed' && order.status !== 'draft') throw new AppError(409, 'Chỉ duyệt được đơn đang chờ duyệt.');
    // Bước xác thực: nhân viên phải đánh dấu đã kiểm tra các thông tin quan trọng trước khi duyệt đơn.
    if (status === 'confirmed' && body.verified !== true) throw new AppError(400, 'Kiểm tra và đánh dấu đủ các thông tin quan trọng trước khi xác nhận đơn.', 'VERIFY_REQUIRED');
    // Duyệt chỉ giữ hàng, chưa trừ tồn (đơn CRM): người duyệt chọn / đổi kho được (trong kho người phụ trách được bán); đã bật phân kho bán thì bắt buộc có kho.
    let warehouseId = order.warehouseId;
    let ghnDeliveryIds: string[] = [];
    let approvalDateChanged = false;
    const held: { lines?: Awaited<ReturnType<typeof holdOrderStock>>['lines'] } = {};
    // Đơn Sale không quản lý tồn: không bắt chọn kho, không giữ hàng (docs/SALE-KHONG-QUAN-LY-TON.md).
    if (status === 'confirmed' && order.channel === 'crm' && order.stockMode !== 'untracked') {
      if (body.warehouseId !== undefined && body.warehouseId !== order.warehouseId) warehouseId = await pickSaleWarehouse(c.env.db, order.ownerId, viewer(c), body.warehouseId);
      if (!warehouseId) warehouseId = await pickSaleWarehouse(c.env.db, order.ownerId, viewer(c), undefined);
      if (!warehouseId && await sellersConfigured(c.env.db)) throw new AppError(409, 'Chọn kho dự kiến xuất hàng trước khi duyệt.', 'WAREHOUSE_REQUIRED');
    }
    await saleTransaction(c.env.db,order.lineInventory&&status==='confirmed',async (tx,check) => {
      // Duyệt có thể giữ hàng tự động: khoá giữ hàng trước khoá đơn (cùng thứ tự với xác nhận xuất kho / POS).
      if (status === 'confirmed' && order.channel === 'crm') await lockHolds(tx);
      // Khoá đơn rồi kiểm lại trong giao dịch: phiếu thu / chuyến giao vừa ghi cùng lúc không lọt qua khi huỷ.
      const [locked] = await tx.select({ revision:salesOrders.revision,quoteId:salesOrders.quoteId,status: salesOrders.status, expectedDeliveryDate:salesOrders.expectedDeliveryDate, warehouseId:salesOrders.warehouseId,submissionReview:salesOrders.submissionReview }).from(salesOrders).where(eq(salesOrders.id, order.id)).for('update');
      if (locked?.status !== order.status) throw new AppError(409, 'Đơn hàng / HĐKT vừa thay đổi. Tải lại trang.', 'ORDER_CHANGED');
      if(order.lineInventory && status==='confirmed'){
        if(locked.revision!==order.revision)throw new AppError(409,'Tải lại chế độ kho vừa thay đổi.');
        const current=await tx.select().from(salesOrderLines).where(eq(salesOrderLines.orderId,order.id)).for('update');
        const ids=await check(current,locked.quoteId);
        if((ids.size>0)!==(order.stockMode==='managed')||(ids.size&&!warehouseId))throw new AppError(409,'Kiểm tra kho bán và từng dòng trước khi duyệt.');
      }
      approvalDateChanged = status==='confirmed' && typeof body.deliveryDate==='string' && body.deliveryDate!==locked.expectedDeliveryDate;
      if (status === 'cancelled') await assertCanCancelDocument(tx,order.id);
      if (status === 'confirmed') {
        if (warehouseId !== locked.warehouseId && (await tx.select({id:packingSlips.id}).from(packingSlips).where(and(eq(packingSlips.orderId,order.id),ne(packingSlips.status,'cancelled'))).limit(1)).length) throw new AppError(409,'Huỷ các phiếu kế hoạch nguồn hàng rồi lập lại trước khi đổi kho bán.','STOCK_PLAN_IN_USE');
        assertApprovalDebt(await approvalDebt(tx, order.customerId, order.taxCode, order.id), body.debtWarningAccepted === true);
        const [quote] = order.quoteId ? await tx.select().from(quotations).where(eq(quotations.id, order.quoteId)) : [];
        if(body.costQuoteRevision!==undefined&&(!quote||!Number.isSafeInteger(body.costQuoteRevision)||body.costQuoteRevision!==quote.revision))throw new AppError(409,'Chi phí báo giá vừa thay đổi. Mở lại phần kiểm tra chi phí trước khi duyệt.','COSTS_CHANGED');
        await ensureLineCosts(tx,order.id,'confirm',viewer(c).id);
        const submittedReview=readSubmissionRecord(locked.submissionReview);
        if(submittedReview&&quote&&JSON.parse(quote.data).shipping?.payer!==submittedReview.shippingPayer)throw new AppError(409,'Bên chịu phí vận chuyển chưa khớp nội dung nhân viên đã xác nhận. Manager kiểm tra lại chi phí trước khi duyệt.','SHIPPING_PAYER_CHANGED');
        if(order.channel==='crm')await assertOrderCostSource(tx,order.id,quote?JSON.parse(quote.data):null);
        if(quote&&approvalCosts(JSON.parse(quote.data)).missingCommission&&body.costWarningsReviewed!==true)
          throw new AppError(409,'Vui lòng kiểm tra CK khách trước khi duyệt.','COST_REVIEW_REQUIRED');
      }
      // Giá vốn đã được chốt và kiểm tra trong giao dịch trước khi đổi trạng thái.
      // Ngày duyệt đơn / HĐKT: ghi một lần khi duyệt; mở lại rồi duyệt lại không đổi ngày duyệt đầu tiên.
      await tx.update(salesOrders).set({ status, warehouseId, ...(status==='confirmed'&&typeof body.deliveryDate==='string'?{expectedDeliveryDate:body.deliveryDate}:{}), ...(status === 'confirmed' ? { approvedAt: sql`coalesce(${salesOrders.approvedAt}, ${nowIso()})` } : {}), updatedAt: nowIso(), revision: sql`${salesOrders.revision} + 1` }).where(eq(salesOrders.id, order.id));
      if (status === 'confirmed' && typeof body.deliveryDate === 'string')
        await tx.insert(auditLogs).values({id:crypto.randomUUID(),actorId:viewer(c).id,module:'sales',action:'approval-delivery-date',entityType:'sales_orders',entityId:order.id,data:JSON.stringify({date:body.deliveryDate}),createdAt:nowIso()});
      // Duyệt không ghi sổ kho; khi huỷ chỉ hoàn các dòng trừ kiểu cũ. Phiếu xuất được đảo ở cancelDocumentChildren.
      await syncOrderStock(tx, viewer(c).id, order.id, status === 'confirmed' ? `Duyệt bán – ${order.customerName}` : `Huỷ ${order.orderNo} – hàng về lại kho bán`);
      if (status === 'confirmed') {const firstTrip=await ensurePackingSchedule(tx,order.id,viewer(c).id);if(firstTrip)order.expectedDeliveryDate=firstTrip.plannedDate;else if(typeof body.deliveryDate==='string')order.expectedDeliveryDate=body.deliveryDate;}
      // Explicit approval date is the overall promise; source trip dates and their stock-hold timing remain unchanged.
      if(status==='confirmed'&&typeof body.deliveryDate==='string')await tx.update(salesOrders).set({expectedDeliveryDate:body.deliveryDate}).where(eq(salesOrders.id,order.id));
      // Giữ hàng tự động lúc duyệt (anh chốt 25/12/2026): luôn giữ phần chưa giao, tối đa có thể bán, tới khi giao / huỷ – có hay không ngày giao.
      if (status === 'confirmed' && order.channel === 'crm' && order.holdMode === 'capped' && order.stockMode !== 'untracked') {
        // Phần giữ của báo giá gốc chuyển sang đơn: đóng trước rồi mới tính có thể bán (không đếm hai lần).
        if (order.quoteId && warehouseId) await tx.update(stockHolds).set({ status: 'converted', closedAt: nowIso(), closedBy: viewer(c).id })
          .where(and(eq(stockHolds.quoteId, order.quoteId), eq(stockHolds.status, 'active'), sql`${stockHolds.expiresAt} > ${nowIso()}`));
        if (warehouseId) {
          await openEndOrderHolds(tx, order.id); // giữ có từ lúc nháp (hàng nguồn đã về) / lần duyệt trước
          held.lines = (await holdOrderStock(tx, { ...order, status: 'confirmed', warehouseId }, viewer(c).id, { source: 'auto', expiresAt: OPEN_ENDED_HOLD })).lines;
        }
      }
      // Huỷ: dọn việc còn treo của đơn – phiếu đóng gói chưa đóng / chuyến giao chưa giao huỷ theo (việc kho / giao tự đóng);
      // phiếu kho đã đóng (đã ghi xuất sổ kho) thì ghi dòng đảo – hàng về lại kho – rồi huỷ phiếu.
      if (status === 'cancelled') {
        ghnDeliveryIds = (await tx.select({ id: deliveries.id }).from(deliveries)
          .where(and(eq(deliveries.orderId, order.id), inArray(deliveries.status, ['planned', 'in_transit']), sql`${deliveries.trackingCode}<>''`))).map(d => d.id);
        await cancelDocumentChildren(tx, order, viewer(c).id);
      }
      // Khách đặt hàng thẳng (báo giá chưa duyệt): nhân viên xác nhận đơn = duyệt luôn báo giá của đơn.
      if (status === 'confirmed' && order.quoteId)
        await tx.update(quotations).set({ approvalStatus: 'approved', approvedAt: nowIso(), approvedBy: viewer(c).id })
          .where(and(eq(quotations.id, order.quoteId), inArray(quotations.approvalStatus, ['draft', 'pending'])));
      // Đơn hàng có cọc theo báo giá: hạn cọc bắt đầu từ ngày duyệt (+ DEPOSIT_GRACE_DAYS). HĐKT tính theo ngày ký riêng.
      if (status === 'confirmed') await tx.update(paymentSchedules).set({ dueDate: addDays(vietnamDate().iso, DEPOSIT_GRACE_DAYS) })
        .where(and(eq(paymentSchedules.orderId, order.id), eq(paymentSchedules.kind, 'deposit'), isNull(paymentSchedules.dueDate), isNull(paymentSchedules.contractId)));
    });
    // Huỷ đơn Ship COD quầy Lock đã có vận đơn: huỷ luôn vận đơn trên GHN (lỗi thì trả lý do, đơn CRM vẫn đã huỷ).
    const ghnCancel = status === 'cancelled' ? await cancelGhnShipments(c.env, ghnDeliveryIds) : null;
    let sapoCancel: Awaited<ReturnType<typeof sendSapoCancellationToClaw>> | { status: 'failed'; message: string } = null;
    if (status === 'cancelled' && order.channel === 'crm' && (order.sapoOrderId || order.sapoOrderCode)) {
      try { sapoCancel = await sendSapoCancellationToClaw(c, order.id, viewer(c).name); }
      catch (error) { sapoCancel = { status: 'failed', message: error instanceof Error ? error.message : 'Chưa giao được yêu cầu huỷ đơn Sapo.' }; }
    }
    // Lịch sử sản phẩm: thêm "Bán" khi xác nhận, bỏ khi huỷ.
    if (status === 'confirmed') await recordSaleMovements(c.env.db, order.id);
    else await removeMovements(c.env.db, `sale:${order.id}:`);
    // Đơn khách đặt từ trang khách hàng: báo cho khách.
    const [by] = await c.env.db.select({ role: employees.role }).from(employees).where(eq(employees.id, order.createdBy)).limit(1);
    if(approvalDateChanged && by?.role==='customer')await notify(c.env,{eventType:'order_delivery_date',targetMemberId:order.createdBy,actorId:viewer(c).id,title:'Đổi ngày giao dự kiến',body:`${docRef(order.id,order.orderNo,(await contractNosOf(c.env.db,[order.id])).get(order.id)).Label}: giao dự kiến ${String(body.deliveryDate).split('-').reverse().join('/')}`,url:'/customer.html#orders',data:{orderId:order.id,date:body.deliveryDate}});
    // Người phụ trách / người lập đơn (nhân viên) nhận thông báo đơn đã duyệt / bị huỷ.
    const ref = docRef(order.id, order.orderNo, (await contractNosOf(c.env.db, [order.id])).get(order.id)), what = ref.kind === 'contract' ? 'HĐKT' : 'Đơn hàng';
    await notifyMany(c.env, [order.ownerId, by?.role === 'customer' ? null : order.createdBy], { eventType: status === 'confirmed' ? 'order_approved' : 'order_cancelled',
      title: status === 'confirmed' ? `${what} đã được duyệt` : `${what} đã bị huỷ`, body: `${ref.no} – ${order.customerName} · ${viewer(c).name}`,
      url: `/index.html${ref.link}`, actorId: viewer(c).id, data: { orderId: order.id } });
    if (by?.role === 'customer') await notify(c.env, { eventType: status === 'confirmed' ? 'order_confirmed' : 'order_cancelled', targetMemberId: order.createdBy, actorId: viewer(c).id,
      title: status === 'confirmed' ? `${what} đã được xác nhận` : `${what} đã bị huỷ`, body: `${ref.no} · ${order.customerName}`, url: '/customer.html#orders', data: { orderId: order.id } });
    return json({ ok: true, ...(ghnCancel ? { ghnCancel } : {}), ...(sapoCancel ? { sapoCancel } : {}), ...(held.lines ? { hold: held.lines } : {}) });
  }, 'business');

  /**
   * HUỶ ĐƠN SAU GIAO THẤT BẠI (CRM, docs/SO-KHO.md › Giao thất bại): hàng đã xuất kho, chuyến đã rời kho rồi giao không thành công,
   * khách không nhận nữa. Huỷ thường bị chặn (RETURN_REQUIRED) vì chuyến đã rời kho; ở đây Manager xác nhận KHO ĐÃ NHẬN LẠI ĐỦ HÀNG
   * tại kho đã xuất → huỷ đơn và đảo đúng các phiếu xuất (hàng về kho đã xuất), cùng một giao dịch.
   * Điều kiện: chưa giao được món nào, chưa thu tiền, không có phiếu trả; mọi chuyến từng rời kho đều đang "Giao thất bại".
   * Hàng về bị hỏng: sau khi huỷ lập phiếu điều chỉnh hàng hỏng (có duyệt) – không tự trừ ở đây. Giao lại thì dùng luồng giao bình thường.
   */
  router.post('/orders/:id/cancel-after-failed-delivery', async c => {
    if (viewer(c).role !== 'manager') throw new AppError(403, 'Chỉ Manager huỷ đơn sau giao thất bại.');
    const body = await readJson(c.req, 4_000), reason = text(body.reason, 1000), key = text(body.key, 100);
    if (body.confirmedReceived !== true) throw new AppError(400, 'Chỉ huỷ khi kho đã nhận lại đủ hàng của các chuyến giao thất bại.');
    if (reason.length < 5) throw new AppError(400, 'Nhập lý do huỷ (ít nhất 5 ký tự).');
    if (!/^[a-zA-Z0-9_-]{8,100}$/.test(key)) throw new AppError(400, 'Thiếu mã chống gửi lặp – tải lại trang rồi thử lại.');
    const order = await loadOrder(c, c.params.id!);
    if (order.channel !== 'crm' || saleFlowOf(order.posSnapshot)) throw new AppError(409, 'Chỉ áp dụng đơn hàng / HĐKT CRM.');
    const replay = async (db: StaffEnv['db'] | Tx) => (await db.select({ id: auditLogs.id }).from(auditLogs)
      .where(and(eq(auditLogs.entityId, order.id), eq(auditLogs.action, 'cancel-after-failed-delivery'), sql`${auditLogs.data} like ${'%"key":"' + key + '"%'}`)).limit(1)).length > 0;
    let replayed = false;
    await c.env.db.transaction(async tx => {
      await cashLock(tx);
      const [locked] = await tx.select().from(salesOrders).where(eq(salesOrders.id, order.id)).for('update');
      if (!locked) throw new AppError(404, 'Không tìm thấy đơn hàng / HĐKT.');
      if (locked.status === 'cancelled') { if (await replay(tx)) { replayed = true; return; } throw new AppError(409, 'Đơn đã huỷ.'); }
      if (locked.status === 'draft') throw new AppError(409, 'Đơn chưa duyệt: dùng Huỷ thường.');
      await assertNoReturnActivity(tx, order.id);
      const [[paid], shipped, trips] = await Promise.all([
        tx.select({ n: count() }).from(customerPayments).where(and(eq(customerPayments.orderId, order.id), isNull(customerPayments.voidedAt))),
        tx.select({ id: salesOrderLines.id }).from(salesOrderLines).where(and(eq(salesOrderLines.orderId, order.id), sql`${salesOrderLines.deliveredQty}>0`)).limit(1),
        tx.select({ id: deliveries.id, no: deliveries.deliveryNo, status: deliveries.status }).from(deliveries).where(eq(deliveries.orderId, order.id)).for('update'),
      ]);
      if (Number(paid?.n) > 0 || shipped.length) throw new AppError(409, 'Đơn đã giao hoặc đã thu tiền: dùng Trả hàng để nhận hàng về kho.', 'ORDER_DELIVERED_OR_PAID');
      const moving = trips.filter(t => ['in_transit', 'delivered'].includes(t.status));
      if (moving.length) throw new AppError(409, `Chuyến ${moving.map(t => t.no).join(', ')} đang giao: chờ kết quả, đánh dấu "Giao thất bại" khi hàng quay về rồi mới huỷ.`, 'DELIVERY_IN_PROGRESS');
      const dispatched = (await tx.select({ id: auditLogs.entityId }).from(auditLogs).where(and(eq(auditLogs.entityType, 'deliveries'), eq(auditLogs.action, 'dispatch'),
        inArray(auditLogs.entityId, trips.length ? trips.map(t => t.id) : ['']))));
      const out = trips.filter(t => dispatched.some(d => d.id === t.id));
      if (!out.length) throw new AppError(409, 'Đơn chưa có chuyến rời kho: dùng Huỷ thường.', 'NOT_DISPATCHED');
      const notFailed = out.filter(t => t.status !== 'failed');
      if (notFailed.length) throw new AppError(409, `Chuyến ${notFailed.map(t => t.no).join(', ')} đã rời kho nhưng chưa ở trạng thái "Giao thất bại".`, 'DELIVERY_NOT_FAILED');
      const now = nowIso();
      await tx.update(salesOrders).set({ status: 'cancelled', updatedAt: now, revision: sql`${salesOrders.revision} + 1` }).where(eq(salesOrders.id, order.id));
      await syncOrderStock(tx, viewer(c).id, order.id, `Huỷ ${order.orderNo} sau giao thất bại – hàng về lại kho`);
      await cancelDocumentChildren(tx, locked, viewer(c).id);
      await tx.insert(auditLogs).values({ id: crypto.randomUUID(), actorId: viewer(c).id, module: 'sales', action: 'cancel-after-failed-delivery', entityType: 'sales_orders', entityId: order.id,
        data: JSON.stringify({ key, reason, deliveries: out.map(t => t.no), confirmedReceived: true }), createdAt: now });
    });
    if (!replayed) {
      await removeMovements(c.env.db, `sale:${order.id}:`);
      const ref = docRef(order.id, order.orderNo, (await contractNosOf(c.env.db, [order.id])).get(order.id));
      await notifyMany(c.env, [order.ownerId, order.createdBy], { eventType: 'order_cancelled', title: (ref.kind === 'contract' ? 'HĐKT' : 'Đơn hàng') + ' đã bị huỷ (giao thất bại)',
        body: `${ref.no} – ${order.customerName} · ${reason}`, url: `/index.html${ref.link}`, actorId: viewer(c).id, data: { orderId: order.id } });
    }
    return json({ ok: true, replayed });
  }, 'business');

  /**
   * XOÁ HẲN đơn hàng / HĐKT ĐÃ HUỶ (chỉ Manager) – dọn danh sách. Không xoá được nếu đã thu tiền hoặc đã giao hàng
   * (chứng từ có tiền / hàng phải giữ). Xoá kèm dòng hàng, HĐKT, lịch thanh toán, chuyến giao, phiếu đóng gói, tiến trình.
   * Nhật ký thay đổi vẫn giữ (ai huỷ / xoá, lúc nào); báo giá gốc lập đơn / HĐKT lại được. Đơn nháp trên Sapo (nếu có) không bị xoá.
   */
  router.delete('/orders/:id', async c => {
    if (viewer(c).role !== 'manager') throw new AppError(403, 'Chỉ Manager được xoá đơn hàng / HĐKT.');
    const order = await loadOrder(c, c.params.id!);
    if (order.status !== 'cancelled') throw new AppError(409, 'Chỉ xoá được đơn hàng / HĐKT đã huỷ. Huỷ trước rồi xoá.', 'ORDER_NOT_CANCELLED');
    await c.env.db.transaction(async tx => {
      await cashLock(tx);
      const [locked] = await tx.select({ status: salesOrders.status }).from(salesOrders).where(eq(salesOrders.id, order.id)).for('update');
      if (locked?.status !== 'cancelled') throw new AppError(409, 'Đơn không còn ở trạng thái đã huỷ.');
      await assertNoReturnActivity(tx, order.id);
      await assertNoLiquidationHistory(tx,order.id);
      await assertNoOrderLiquidationHistory(tx,order.id);
      const [cashHistory]=await tx.select({id:cashCollections.id}).from(cashCollections).where(eq(cashCollections.orderId,order.id)).limit(1);
      if(cashHistory)throw new AppError(409,'Đơn có lịch sử tiền mặt nhân viên giữ; giữ chứng từ để đối soát, không xoá.','ORDER_HAS_HISTORY');
      const [ledger] = await tx.select({ id: stockMoves.id }).from(stockMoves).where(sql`
        (${stockMoves.refType} in ('pos_order','sales_order') and (${stockMoves.refId}=${order.id} or ${stockMoves.refId} like ${order.id + '#%'})) or
        (${stockMoves.refType}='packing_slip' and exists(select 1 from ${packingSlips} p where p.id=split_part(${stockMoves.refId},'#',1) and p.order_id=${order.id})) or
        (${stockMoves.refType}='pos_delivery' and exists(select 1 from ${deliveries} d where d.id=${stockMoves.refId} and d.order_id=${order.id}))`).limit(1);
      if (ledger) throw new AppError(409, 'Đơn đã có lịch sử kho. Giữ chứng từ để nhận hoàn và đối chiếu sổ kho, không xoá.', 'ORDER_HAS_HISTORY');
      const [[paid], lines, [shipped]] = await Promise.all([
        tx.select({ n: count() }).from(customerPayments).where(eq(customerPayments.orderId, order.id)),
        tx.select({ deliveredQty: salesOrderLines.deliveredQty }).from(salesOrderLines).where(eq(salesOrderLines.orderId, order.id)),
        tx.select({ n: count() }).from(deliveries).where(and(eq(deliveries.orderId, order.id), eq(deliveries.status, 'delivered'))),
      ]);
      if (Number(paid?.n) > 0 || Number(shipped?.n) > 0 || lines.some(l => l.deliveredQty > 0))
        throw new AppError(409, 'Đơn / HĐKT đã thu tiền hoặc đã giao hàng, không xoá được (chứng từ cần giữ lại).', 'ORDER_HAS_HISTORY');
      // Thứ tự theo khoá ngoại: chứng từ con trước, đơn sau (dòng giao / dòng đóng gói / ảnh tự xoá theo phiếu).
      await tx.delete(packingSlips).where(eq(packingSlips.orderId, order.id));
      await tx.delete(deliveries).where(eq(deliveries.orderId, order.id));
      await tx.delete(paymentSchedules).where(eq(paymentSchedules.orderId, order.id));
      await tx.delete(salesContracts).where(eq(salesContracts.orderId, order.id));
      // Delete lines first so their cost snapshots cascade before the separate snapshot → order FK is checked. Cost history remains.
      await tx.delete(salesOrderLines).where(eq(salesOrderLines.orderId, order.id));
      await tx.delete(salesOrders).where(eq(salesOrders.id, order.id));
    });
    await removeMovements(c.env.db, `sale:${order.id}:`);
    return json({ ok: true });
  }, 'business');

  // ================= XUẤT HOÁ ĐƠN =================
  router.put('/orders/:id/web-billing', async c => {
    if (!c.params.id!.startsWith('web:')) throw new AppError(404, 'Không phải đơn website.');
    return json(await updateWebAccounting(c, await readJson(c.req, 16_384), 'billing'));
  }, 'business');
  /** Nhân viên phụ trách (người xem được đơn) yêu cầu xuất hoá đơn → sinh việc cho nhóm Kế toán. Giao xong thì tự yêu cầu. */
  router.post('/orders/:id/invoice-request', async c => {
    const body = await readJson(c.req, 16_384);
    if (c.params.id!.startsWith('web:')) return json(await updateWebAccounting(c, body, 'request'));
    const order = await loadOrder(c, c.params.id!);
    if (order.status === 'cancelled' || order.status === 'draft') throw new AppError(409, 'Đơn chưa xác nhận hoặc đã huỷ, chưa yêu cầu xuất hoá đơn được.');
    if (order.invoiceStatus === 'issued') throw new AppError(409, `Đơn đã xuất hoá đơn ${order.invoiceNo}.`, 'INVOICE_ISSUED');
    // Email nhận hoá đơn: một hoặc nhiều địa chỉ (cách nhau bởi dấu phẩy / chấm phẩy). Phát hành chính thức hay gửi bản nháp.
    const emails = text(body.email, 500).split(/[,;\s]+/).filter(Boolean);
    if (emails.some(e => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) || emails.length > 5) throw new AppError(400, 'Email nhận hoá đơn không hợp lệ.');
    const mode = body.mode === 'draft' ? 'draft' as const : body.mode === undefined || body.mode === 'issue' ? 'issue' as const : null;
    if (!mode) throw new AppError(400, 'Chọn phát hành hoá đơn hoặc gửi bản nháp.');
    const fields = { invoiceRequestNote: text(body.note, 1000), invoiceEmail: emails.join(', '), invoiceMode: mode };
    // Đã yêu cầu (vd tự động khi giao xong) mà kế toán chưa xuất: cập nhật email / ghi chú / cách xuất.
    if (order.invoiceStatus === 'requested') {
      await c.env.db.update(salesOrders).set({ ...fields, updatedAt: nowIso(), revision: sql`${salesOrders.revision} + 1` }).where(and(eq(salesOrders.id, order.id), eq(salesOrders.invoiceStatus, 'requested')));
      await invoiceTasksChanged(c.env, { orderId: order.id }, viewer(c).id);
      return json({ ok: true, updated: true });
    }
    await c.env.db.update(salesOrders).set({ invoiceStatus: 'requested', invoiceRequestedAt: nowIso(), invoiceRequestedBy: viewer(c).id, ...fields,
      updatedAt: nowIso(), revision: sql`${salesOrders.revision} + 1` }).where(and(eq(salesOrders.id, order.id), eq(salesOrders.invoiceStatus, 'none')));
    await invoiceTasksChanged(c.env, { orderId: order.id }, viewer(c).id);
    return json({ ok: true });
  }, 'business');

  /** Nhân viên / Kế toán / Manager nhập số hoá đơn (sửa lại được khi nhập nhầm). Việc "Xuất hoá đơn" tự hoàn thành. */
  router.put('/orders/:id/invoice', async c => {
    if (!canIssueInvoice(viewer(c))) throw new AppError(403, 'Bạn không có quyền nhập số hoá đơn.');
    const body = await readJson(c.req, 16_384);
    if (c.params.id!.startsWith('web:')) return json(await updateWebAccounting(c, body, 'invoice'));
    const order = await loadOrder(c, c.params.id!);
    if (order.status === 'cancelled' || order.status === 'draft') throw new AppError(409, order.status === 'draft' ? 'Đơn chưa được duyệt, chưa nhập số hoá đơn được.' : 'Đơn đã huỷ.');
    const invoiceNo = text(body.invoiceNo, 200), invoiceDate = body.invoiceDate ? String(body.invoiceDate) : vietnamDate().iso;
    if (!invoiceNo) throw new AppError(400, 'Nhập số hoá đơn.');
    if (!isDate(invoiceDate)) throw new AppError(400, 'Ngày hoá đơn không hợp lệ.');
    const now = nowIso();
    await c.env.db.update(salesOrders).set({ invoiceStatus: 'issued', invoiceNo, invoiceDate, invoiceIssuedAt: now, invoiceIssuedBy: viewer(c).id,
      invoiceRequestedAt: order.invoiceRequestedAt ?? now, updatedAt: now, revision: sql`${salesOrders.revision} + 1` }).where(eq(salesOrders.id, order.id));
    await invoiceTasksChanged(c.env, { orderId: order.id }, viewer(c).id);
    if (order.invoiceStatus !== 'issued') {
      const ref = docRef(order.id, order.orderNo, (await contractNosOf(c.env.db, [order.id])).get(order.id));
      await notifyMany(c.env, [order.ownerId, order.invoiceRequestedBy], { eventType: 'invoice_issued', title: 'Đã xuất hoá đơn', body: `${ref.no} – ${order.customerName} · HĐ ${invoiceNo}`,
        url: `/index.html${ref.link}`, actorId: viewer(c).id, data: { orderId: order.id } }).catch(() => 0);
    }
    return json({ ok: true });
  }, 'business');

  /** Báo giá đã duyệt, chưa có đơn đang hiệu lực (để bấm ＋ ở trang Đơn hàng / HĐKT tạo nhanh). */
  /**
   * Đơn hàng / HĐKT (chưa huỷ) sinh từ các báo giá – trang danh sách báo giá hiện nút "Xem đơn hàng / HĐKT".
   * `?ids=a,b,c` (tối đa 200). Chỉ trả chứng từ người xem được (như danh sách đơn).
   */
  router.get('/quote-docs', async c => {
    const ids = [...new Set((c.url.searchParams.get('ids') || '').split(',').map(s => s.trim()).filter(Boolean))].slice(0, 200);
    if (!ids.length) return json({ docs: {} });
    const rows = await c.env.db.select({ id: salesOrders.id, quoteId: salesOrders.quoteId, orderNo: salesOrders.orderNo, status: salesOrders.status }).from(salesOrders)
      .where(and(inArray(salesOrders.quoteId, ids), ne(salesOrders.status, 'cancelled'), orderScope(c)));
    const kNo = await contractNosOf(c.env.db, rows.map(r => r.id));
    const docs: Record<string, { orderId: string; orderNo: string; contractNo: string | null; status: string }> = {};
    for (const r of rows) if (r.quoteId) docs[r.quoteId] = { orderId: r.id, orderNo: r.orderNo, contractNo: kNo.get(r.id) ?? null, status: r.status };
    return json({ docs });
  }, 'business');

  router.get('/order-quote-candidates', async c => {
    const rows = await c.env.db.select({ id: quotations.id, quoteNo: quotations.quoteNo, customer: quotations.customer, quoteType: quotations.quoteType, quoteDate: quotations.quoteDate })
      .from(quotations).where(and(quotationPredicate(viewer(c)), eq(quotations.approvalStatus, 'approved'),
        sql`NOT EXISTS (SELECT 1 FROM ${salesOrders} WHERE ${salesOrders.quoteId} = ${quotations.id} AND ${salesOrders.status} <> 'cancelled')`,
        matchAllWords(foldSql(quotations.quoteNo, quotations.customer), c.url.searchParams.get('q'))))
      .orderBy(...rankFirst(searchRank([quotations.quoteNo], quotations.customer, c.url.searchParams.get('q'))), desc(quotations.createdAt), desc(quotations.id)).limit(30);
    return json({ quotes: rows });
  }, 'business');

  // ================= HĐKT =================
  router.get('/contracts', async c => {
    const { limit, offset } = paging(c.url, 200, 500);
    const sp = c.url.searchParams, invoice = sp.get('invoice') || '', status = sp.get('status') || '', owner = sp.get('owner') || '', entity = sp.get('entity') || '';
    const from = sp.get('from') || '', to = sp.get('to') || '', dateBy = sp.get('dateBy') === 'signed' ? 'signed' : 'created';
    if ((from && !isDate(from)) || (to && !isDate(to)) || (from && to && from > to)) throw new AppError(400, 'Khoảng ngày không hợp lệ.');
    if (status && status !== 'unsubmitted' && !(ORDER_STATUSES as readonly string[]).includes(status)) throw new AppError(400, 'Trạng thái không hợp lệ.');
    if (entity && !(LEGAL_ENTITIES as readonly string[]).includes(entity)) throw new AppError(400, 'Pháp nhân không hợp lệ.');
    const scope = orderScope(c);
    const { data: _contractDocument, ...contractListColumns } = getTableColumns(salesContracts);
    // Cùng bộ lọc với trang Đơn hàng: trạng thái theo đơn đi kèm HĐKT (nháp / chờ duyệt / đã duyệt / đang giao / hoàn thành / huỷ).
    const where = and(scope, matchAllWords(foldSql(salesContracts.contractNo, salesOrders.quoteNo, salesOrders.customerName), sp.get('q')),
      invoice === 'requested' || invoice === 'issued' || invoice === 'none' ? eq(salesOrders.invoiceStatus, invoice) : undefined,
      status === 'unsubmitted' ? and(eq(salesOrders.status, 'draft'), isNull(salesOrders.submittedAt)) : status ? eq(salesOrders.status, status as OrderStatus) : undefined,
      owner ? eq(salesOrders.ownerId, owner) : undefined,
      entity ? eq(salesContracts.legalEntity, entity as typeof LEGAL_ENTITIES[number]) : undefined,
      dateBy === 'signed' ? and(from ? gte(salesContracts.signedDate, from) : undefined, to ? lte(salesContracts.signedDate, to) : undefined)
        : and(from ? gte(salesContracts.createdAt, new Date(from + 'T00:00:00+07:00').toISOString()) : undefined, to ? lte(salesContracts.createdAt, new Date(to + 'T23:59:59.999+07:00').toISOString()) : undefined));
    // Dòng tổng theo đúng bộ lọc (mọi trang, không chỉ trang đang xem); tiền không tính HĐKT đã huỷ.
    const live = and(where, ne(salesOrders.status, 'cancelled'));
    const [[{ n: total = 0 } = {}], rows, [{ n: invoicePending = 0 } = {}], [sum], [paidRow], ownerOptions] = await Promise.all([
      c.env.db.select({ n: count() }).from(salesContracts).innerJoin(salesOrders, eq(salesOrders.id, salesContracts.orderId)).where(where),
      c.env.db.select({ contract: contractListColumns, supportName: supportName(), orderNo: salesOrders.orderNo, customerName: salesOrders.customerName, quoteNo: salesOrders.quoteNo, orderStatus: salesOrders.status,
      invoiceStatus: salesOrders.invoiceStatus, invoiceNo: salesOrders.invoiceNo, submittedAt: salesOrders.submittedAt, ownerName: employees.name })
      .from(salesContracts).innerJoin(salesOrders, eq(salesOrders.id, salesContracts.orderId)).leftJoin(employees, eq(employees.id, salesOrders.ownerId))
      .where(where).orderBy(...rankFirst(searchRank([salesContracts.contractNo, salesOrders.quoteNo], salesOrders.customerName, c.url.searchParams.get('q'))), desc(salesContracts.createdAt), desc(salesContracts.id)).limit(limit).offset(offset),
      c.env.db.select({ n: count() }).from(salesContracts).innerJoin(salesOrders, eq(salesOrders.id, salesContracts.orderId))
        .where(and(scope, ne(salesOrders.status, 'cancelled'), eq(salesOrders.invoiceStatus, 'requested'))),
      c.env.db.select({ n: count(), value: sql<number>`coalesce(sum(${salesContracts.value}), 0)::float8`, deposit: sql<number>`coalesce(sum(${salesContracts.depositAmount}), 0)::float8` }).from(salesContracts).innerJoin(salesOrders, eq(salesOrders.id, salesContracts.orderId)).where(live),
      c.env.db.select({ paid: sql<number>`coalesce(sum(${customerPayments.amount}), 0)::float8` }).from(customerPayments)
        .innerJoin(salesContracts, eq(salesContracts.orderId, customerPayments.orderId)).innerJoin(salesOrders, eq(salesOrders.id, salesContracts.orderId))
        .where(and(live, isNull(customerPayments.voidedAt))),
      c.env.db.selectDistinct({ id: employees.id, name: employees.name }).from(salesContracts).innerJoin(salesOrders, eq(salesOrders.id, salesContracts.orderId))
        .innerJoin(employees, eq(employees.id, salesOrders.ownerId)).where(scope).orderBy(asc(employees.name)),
    ]);
    const revenue = Number(sum?.value ?? 0), paid = Number(paidRow?.paid ?? 0);
    const summary = { count: Number(sum?.n ?? 0), cancelled: Number(total) - Number(sum?.n ?? 0), revenue, deposit: Number(sum?.deposit ?? 0), paid, remaining: Math.max(0, revenue - paid) };
    const debts = await receivableOf(c.env.db, [...new Set(rows.map(r => r.contract.orderId))]);
    return json({ contracts: rows.map(r => ({ ...r.contract, supportName: r.supportName, data: undefined, orderNo: r.orderNo, customerName: r.customerName, quoteNo: r.quoteNo, orderStatus: r.orderStatus,
      invoiceStatus: r.invoiceStatus, invoiceNo: r.invoiceNo, ownerName: r.ownerName ?? '',
      receivable: debts.get(r.contract.orderId), debtCounts: debtCounts(r.orderStatus, r.contract.status), submittedAt: r.submittedAt })), total: Number(total), limit, offset, invoicePending: Number(invoicePending),
      summary, filterOptions: { owners: ownerOptions } });
  }, 'business');

  /**
   * Lập HĐKT THẲNG TỪ BÁO GIÁ – luồng độc lập với Đơn hàng (không sinh đơn hàng trước). Cấp số theo `contract_counters`
   * (như web cũ), kỳ phải thu = cọc + phần còn lại. Dòng hàng / giao hàng / công nợ của HĐKT nằm trong bản ghi `sales_orders`
   * đi kèm (ẩn với người dùng: mọi nơi hiện số HĐKT). Cùng giao dịch: đẩy đơn nháp sang Sapo (Sapo lỗi → không có HĐKT).
   */
  /**
   * Xem trước SỐ HĐKT sẽ cấp (popup Lập HĐKT điền sẵn, cho sửa): `?quoteId=&legalEntity=`. Không giữ số –
   * lúc lập mới cấp thật (ai lập trước lấy số trước); nhân viên sửa số thì dùng đúng số đã sửa.
   */
  router.get('/contracts/next-no', async c => {
    const me = viewer(c), quoteId = text(c.url.searchParams.get('quoteId'), 80), entity = legalCode(c.url.searchParams.get('legalEntity'));
    if (!entity) throw new AppError(400, 'Chọn pháp nhân bên bán.');
    const [quote] = await c.env.db.select().from(quotations).where(and(eq(quotations.id, quoteId), quotationPredicate(me))).limit(1);
    if (!quote) throw new AppError(404, 'Không tìm thấy báo giá.');
    const customerCode = await contractCustomerCode(c.env.db, quote);
    // Điều khoản theo báo giá để điền sẵn hộp lập HĐKT (cọc, số ngày thanh toán phần còn lại).
    const source = contractTermsFromQuote({...JSON.parse(quote.data),customerAddress:''});
    const terms = { ...source, depositRate: source.depositRate ?? null, paymentDays: source.paymentDays ?? await balancePaymentDays(c.env.db, quoteTermsSource(quote)) };
    if (!customerCode) return json({ contractNo: '', terms, error: 'Báo giá chưa có mã khách hàng hoặc MST để cấp số HĐKT.' });
    const { year, month } = vietnamDate();
    const [row] = await c.env.db.select({ seq: contractCounters.lastSequence }).from(contractCounters).where(eq(contractCounters.id, `HDKT:${year}:${month}:${entity}`)).limit(1);
    return json({ contractNo: contractNumber(entity, customerCode, (row?.seq ?? 0) + 1), terms });
  }, 'business');

  router.post('/contracts', async c => {
    const body = await readJson(c.req, 64_000), me = viewer(c), quoteId = text(body.quoteId, 80);
    if (!quoteId) throw new AppError(400, 'Chọn báo giá đã duyệt để lập HĐKT.');
    const [quote] = await c.env.db.select().from(quotations).where(and(eq(quotations.id, quoteId), quotationPredicate(me))).limit(1);
    if (!quote) throw new AppError(404, 'Không tìm thấy báo giá.');
    if (quote.approvalStatus !== 'approved') throw new AppError(409, 'Báo giá chưa được duyệt. Chỉ báo giá đã duyệt mới lập được HĐKT.', 'QUOTE_NOT_APPROVED');
    assertSalePurchasing(JSON.parse(quote.data));
    const entity = legalCode(body.legalEntity);
    if (!entity) throw new AppError(400, 'Chọn pháp nhân bên bán: Bách Ngân (BN), Vigifts (VG) hoặc QTV.');
    const sourceTerms = contractTermsFromQuote({...JSON.parse(quote.data),customerAddress:''});
    // Không gửi = theo báo giá (đơn không HĐKT cũng tính cùng quy tắc: báo giá → điều khoản khách → 0).
    const depositRate = Number(body.depositRate ?? sourceTerms.depositRate ?? 0);
    const paymentDays = Number(body.paymentDays ?? sourceTerms.paymentDays ?? await balancePaymentDays(c.env.db, quoteTermsSource(quote)));
    if (!(depositRate >= 0 && depositRate <= 100)) throw new AppError(400, 'Tỷ lệ đặt cọc phải từ 0 đến 100%.');
    if (!Number.isInteger(paymentDays) || paymentDays < 0 || paymentDays > 3650) throw new AppError(400, 'Số ngày thanh toán không hợp lệ.');
    // Older creation forms called the proposed date signedDate. Signing is a separate action.
    const plannedSigningDate = body.plannedSigningDate !== undefined ? body.plannedSigningDate : body.signedDate ?? sourceTerms.signedDate ?? vietnamDate().iso;
    checkDocumentDates(body.details);
    if (typeof plannedSigningDate !== 'string' || !isContractDate(plannedSigningDate)) throw new AppError(400,'Ngày dự kiến ký không hợp lệ.');
    const data = JSON.parse(quote.data);
    const customerCode = await contractCustomerCode(c.env.db, quote);
    if (!customerCode) throw new AppError(400, 'Báo giá chưa có mã khách hàng hoặc MST để cấp số HĐKT.');
    // Số HĐKT nhân viên sửa trong popup (trống = cấp tự động).
    const customNo = text(body.contractNo, 120).replace(/\s+/g, ' ');
    if (customNo && /[\u0000-\u001f<>]/.test(customNo)) throw new AppError(400, 'Số HĐKT không hợp lệ.');
    const now = nowIso(), id = crypto.randomUUID(), { year, month } = vietnamDate();
    const warehouseId = await pickSaleWarehouse(c.env.db, quote.assigneeId ?? quote.creatorId, me, body.warehouseId);
    // Đơn / HĐKT Sale không quản lý tồn: không đẩy Sapo (Sapo sẽ tự trừ tồn) – docs/SALE-KHONG-QUAN-LY-TON.md.
    if (body.saleChoiceOnly===true && (!isSaleTemplate(JSON.parse(quote.data)) || quote.quoteType!=='B2B'))
      throw new AppError(409,'Mẫu báo giá đã đổi. Mở lại hồ sơ.');
    if (isSaleTemplate(JSON.parse(quote.data)) && body.pushSapo !== undefined && typeof body.pushSapo !== 'boolean')
      throw new AppError(400,'Chọn Có hoặc Không cho Sapo.');
    const viaClaw = wantsSapoPush(c, body) && !isSaleTemplate(JSON.parse(quote.data));
    if (viaClaw) assertSapoClawReady(c);
    let contractNo = '', sapo: SapoPushOutcome = null;
    let orderId = '';
    try {
      const deliveryAddress = body.deliveryAddress === undefined ? sourceTerms.deliveryAddress ?? '' : text(body.deliveryAddress,2000);
      orderId = await createOrderFromQuote(c.env.db, quote, { saleSapoChoice:body.pushSapo===true, createdBy: me.id, status: 'draft', debtWarningAccepted: body.debtWarningAccepted === true, submitted: me.role === 'manager', warehouseId, deliveryAddress, note:text([syncOrderDeliveryNotes(orderNotesFromQuote(data),{deliveryAddress},data),text(body.note,20000)].filter(Boolean).join('\n\n'),20000), inTx: async (tx, oid) => {
        await saveQuoteStockPlan(tx,oid,me.id,body.stockPlan); await bindProductionFiles(tx,c,quote,oid,body.productionFileIds);
        const [order] = await tx.select().from(salesOrders).where(eq(salesOrders.id, oid)).limit(1);
        const counterId = `HDKT:${year}:${month}:${entity}`;
        const [row] = await tx.insert(contractCounters).values({ id: counterId, type: 'HDKT', year: Number(year), month: Number(month), legalEntity: entity, lastSequence: 1, updatedAt: now })
          .onConflictDoUpdate({ target: contractCounters.id, set: { lastSequence: sql`${contractCounters.lastSequence} + 1`, updatedAt: now } }).returning({ seq: contractCounters.lastSequence });
        contractNo = contractNumber(entity, customerCode, row!.seq);
        if (customNo && customNo !== contractNo) {
          // Dùng số đã sửa: trả lại số thứ tự vừa lấy (dòng đếm đang khoá trong giao dịch này) để không nhảy số.
          await tx.update(contractCounters).set({ lastSequence: sql`${contractCounters.lastSequence} - 1` })
            .where(and(eq(contractCounters.id, counterId), eq(contractCounters.lastSequence, row!.seq)));
          contractNo = customNo;
          const [taken] = await tx.select({ id: salesContracts.id }).from(salesContracts).where(eq(salesContracts.contractNo, customNo)).limit(1);
          if (taken) throw new AppError(409, `Số HĐKT ${customNo} đã dùng cho HĐKT khác. Vui lòng đổi số.`, 'CONTRACT_NO_EXISTS');
        }
        const documentData: Record<string, unknown> = body.details && typeof body.details === 'object' && !Array.isArray(body.details) ? body.details as Record<string, unknown> : {};
        delete documentData.planningDateChanges;
        delete documentData.collectionChanges;
        delete documentData.packageIssue;
        delete documentData.versionApproval; delete documentData.signedSource;
        const documentDetails = documentData.details && typeof documentData.details === 'object' && !Array.isArray(documentData.details) ? documentData.details : {};
        if ('signedDate' in documentDetails && documentDetails.signedDate !== plannedSigningDate)
          throw new AppError(400,'Ngày dự kiến ký không khớp với ngày trong hồ sơ.');
        await tx.insert(salesContracts).values({
          id, contractNo, orderId: oid, quoteId: quote.id, customerId: order!.customerId, legalEntity: entity, status: 'draft', signedDate: null,
          value: order!.total, depositRate, depositAmount: Math.round(order!.total * depositRate / 100), paymentDays,
          paymentMethod: text(body.paymentMethod, 1000) || sourceTerms.paymentMethod || 'Chuyển khoản.', deliveryAddress,
          data: JSON.stringify({...documentData,confirmedTermsVersion:1,plannedSigningDate,details:{...documentDetails,documentQualityVersion:1,handoverYear:vietnamDate().iso.slice(0,4)},buyerSnapshot:contractBuyer(JSON.parse(quote.data)),templateSnapshot:await contractTemplateSnapshot(tx,entity)}), createdBy: me.id, createdAt: now, updatedAt: now,
        });
        // Kỳ phải thu theo HĐKT (cọc + phần còn lại) thay cho kỳ "thanh toán khi giao" mặc định.
        await tx.delete(paymentSchedules).where(eq(paymentSchedules.orderId, oid));
        const plans = contractSchedules(order!.total, depositRate, plannedSigningDate);
        if (plans.length) await tx.insert(paymentSchedules).values(plans.map(p => ({ id: crypto.randomUUID(), orderId: oid, contractId: id, ...p, createdAt: now })));
      } });
    } catch (e) {
      type UniqueError = {code?:string; constraint?:string; constraint_name?:string};
      const outer = e as UniqueError & {cause?:UniqueError};
      const pg = outer.cause?.code === '23505' ? outer.cause : outer;
      if (pg.code === '23505') {
        const index = pg.constraint_name ?? pg.constraint;
        if (index === 'idx_sales_contracts_no')
          throw new AppError(409, `Số HĐKT ${contractNo} đã dùng cho HĐKT khác. Vui lòng đổi số.`, 'CONTRACT_NO_EXISTS');
        if (index === 'idx_sales_contracts_order')
          throw new AppError(409, 'Báo giá này đã có HĐKT.', 'CONTRACT_EXISTS');
      }
      throw e;
    }
    if (viaClaw) sapo = await sendOrderToClaw(c, orderId, 'hdkt');
    if (me.role === 'manager') await notifyMany(c.env, 'approvers', { eventType: 'contract_pending', title: 'HĐKT mới chờ duyệt',
      body: `${me.name}: ${contractNo} – ${text(data.customer) || quote.customer}`, url: `/index.html#/contracts/${orderId}`, actorId: me.id, data: { orderId, contractId: id } });
    return json({ id, orderId, contractNo, sapo }, 201);
  }, 'business');

  router.put('/contracts/:id', async c => {
    const body = await readJson(c.req, 600_000), me = viewer(c);
    let quoteRevision: number | null = null, changedOrderId = "";
    await c.env.db.transaction(async tx => {
      const [found] = await tx.select({ order: salesOrders }).from(salesOrders).innerJoin(salesContracts, eq(salesOrders.id, salesContracts.orderId))
        .where(and(eq(salesContracts.id, c.params.id!), orderScope(c))).limit(1).for('update', { of: salesOrders });
      if (!found) throw new AppError(404, 'Không tìm thấy HĐKT.');
      changedOrderId = found.order.id;
      if (found.order.status !== 'draft' && me.role !== 'manager') throw new AppError(403, 'HĐKT đã duyệt. Chỉ Manager được chỉnh sửa hoặc huỷ.', 'CONTRACT_APPROVED');
      await assertCanEditOrder(c, found.order, 'HĐKT', tx);
      const [contract] = await tx.select().from(salesContracts).where(eq(salesContracts.id, c.params.id!)).limit(1).for('update');
      if (!contract) throw new AppError(404, 'Không tìm thấy HĐKT.');
      if (contract.status !== 'draft' && me.role !== 'manager') throw new AppError(403, 'HĐKT đã ký / hoàn tất. Chỉ Manager được chỉnh sửa hoặc huỷ.', 'CONTRACT_APPROVED');
      const originalDocument = JSON.parse(contract.data);
      const signing = contract.status==='draft' && body.status==='signed' && (!contract.signedDate || contract.signedDate===body.signedDate) && isContractDate(body.signedDate)
        && Object.keys(body).every(key=>['revision','status','signedDate','returnDetail','quoteRevision','sourceChoices'].includes(key));
      // Signed documents are immutable. Only the separate operational schedule may change.
      const collectionOnly = contract.status === 'signed' && me.role === 'manager'
        && (body.depositRate !== undefined || body.paymentDays !== undefined)
        && Object.keys(body).every(key => ['revision','depositRate','paymentDays','returnDetail'].includes(key));
      if (collectionOnly && body.revision === undefined)
        throw new AppError(409,'Mở lại hồ sơ để kiểm tra phiên bản trước khi điều chỉnh lịch thu.','CONTRACT_CHANGED');
      if (!collectionOnly && !signing && (contract.status !== 'draft' || contract.signedDate || originalDocument.packageIssue) &&
          (!['completed','cancelled'].includes(String(body.status)) || Object.keys(body).some(key => !['status','revision','returnDetail'].includes(key))))
        throw new AppError(409,'Hồ sơ đã khóa. Không thể đổi nội dung hoặc phiên bản trình bày.','CONTRACT_DOCUMENT_LOCKED');
      if (body.revision !== undefined && (!Number.isSafeInteger(body.revision) || body.revision !== contract.revision))
        throw new AppError(409, 'HĐKT đã thay đổi. Vui lòng mở lại trước khi lưu.', 'CONTRACT_CHANGED');
      const conflict = conflictingPlan(contract);
      if (body.confirmPlannedDate !== undefined) {
        if (me.role !== 'manager') throw new AppError(403,'Chỉ Manager được xác nhận ngày dự kiến ký đang mâu thuẫn.');
        if (!conflict || body.confirmPlannedDate !== true || body.revision !== contract.revision ||
            body.plannedSigningDate === undefined ||
            Object.keys(body).some(key=>!['revision','confirmPlannedDate','plannedSigningDate','returnDetail'].includes(key)))
          throw new AppError(409,'Mở lại hồ sơ và xác nhận riêng ngày dự kiến ký.','CONTRACT_CHANGED');
      } else if (conflict && (body.plannedSigningDate !== undefined || body.depositRate !== undefined ||
                 body.paymentDays !== undefined || body.status === 'signed')) throw planConflictError();
      const verifySource = async () => {
        // Check the current persisted source under the same transaction/lock as the upgrade.
        // The browser separately builds DOCX: this guard verifies data, not Word rendering.
        const sourceId=contract.quoteId??found.order.quoteId;
        const ambiguous = () => new AppError(409,'Thiếu nguồn hoặc trùng sản phẩm. Cần đối chiếu từng dòng báo giá và đơn hàng.','CONTRACT_DOCUMENT_AMBIGUOUS');
        if(!sourceId || (found.order.quoteId && found.order.quoteId!==sourceId))throw ambiguous();
        const [source]=await tx.select({data:quotations.data,revision:quotations.revision}).from(quotations).where(eq(quotations.id,sourceId)).limit(1).for('update');
        if(!source)throw ambiguous();
        const raw=JSON.parse(source.data).rows;
        if(!Array.isArray(raw))throw ambiguous();
        const norm=(v:unknown)=>String(v??'').normalize('NFC').trim().replace(/\s+/gu,' ');
        const rows=raw.filter(r=>r && norm(r.name) && Number(r.qty)>0);
        const lines=await tx.select().from(salesOrderLines).where(eq(salesOrderLines.orderId,found.order.id)).for('update');
        if(!lines.length || rows.length!==lines.length)throw ambiguous();
        const identity=(r:{sku?:unknown;manualLine?:boolean;name?:unknown;unit?:unknown})=>
          JSON.stringify([r.manualLine===true?'':String(r.sku||'').trim(),norm(r.name),norm(r.unit)]);
        // Never match by price, quantity or position. A manual choice refers to
        // a specific quote revision and the original (unfiltered) row index.
        if(signing && (body.revision!==contract.revision || body.quoteRevision!==source.revision))
          throw new AppError(409,'Mở lại hồ sơ để xác nhận đúng phiên bản báo giá và HĐKT.','CONTRACT_CHANGED');
        const selected=new Map<string,number>();
        if(signing && body.sourceChoices!==undefined){
          if(!Array.isArray(body.sourceChoices))throw ambiguous();
          for(const pick of body.sourceChoices){
            if(!pick || !Number.isSafeInteger(pick.index) || selected.has(pick.lineId))throw ambiguous();
            selected.set(pick.lineId,pick.index);
          }
        }
        const used=new Set<number>();
        const mapped=lines.map(line=>{
          const original=line.inventoryManual?{...line,sku:''}:line;
          const exact=rows.filter(r=>identity(r)===identity(original));
          const explicit=selected.has(line.id);
          const row=explicit?raw[selected.get(line.id)!]:exact.length===1?exact[0]:null;
          // Renamed rows can be confirmed only for the same non-empty SKU and unit.
          if(!row || !rows.includes(row) || (identity(row)!==identity(original) &&
            (!explicit || !original.sku || row.manualLine || String(row.sku||'').trim()!==line.sku.trim() || norm(row.unit)!==norm(line.unit))))throw ambiguous();
          const index=raw.indexOf(row);
          if(used.has(index))throw ambiguous();
          used.add(index);selected.delete(line.id);
          const {manualDescription,bundleContents,printDescription,packagingDescription}=row;
          return {lineId:line.id,index,explicit,printing:Number(row.printFee)>0,notes:{manualDescription,bundleContents,printDescription,packagingDescription}};
        });
        if(selected.size)throw ambiguous();
        return {sourceId,revision:source.revision,actorId:me.id,at:nowIso(),mapped};
      };
      const validateIssueDate = () => {
        requireContractDate(contract);
        checkDocumentDates(originalDocument,409);
      };
      if(body.markPackageIssued!==undefined){
        if(me.role!=='manager')throw new AppError(403,'Chỉ Manager được ghi nhận phát hành.');
        if(body.markPackageIssued!==true || contract.revision!==body.revision || Object.keys(body).some(k=>!['revision','markPackageIssued'].includes(k)))
          throw new AppError(409,'Lưu hồ sơ riêng trước khi xác nhận phát hành.');
        validateIssueDate();
        const at=nowIso();
        await verifySource();
        const packageIssue={at,actorId:me.id,revision:contract.revision};
        await tx.update(salesContracts).set({data:JSON.stringify({...originalDocument,packageIssue}),updatedAt:at,revision:contract.revision+1}).where(eq(salesContracts.id,contract.id));
        return;
      }
      if (contract.status === 'cancelled' && body.status !== undefined && body.status !== 'cancelled') throw new AppError(409,'HĐKT đã huỷ, không mở lại riêng trạng thái hợp đồng.');
      // Nhận tiền trước duyệt vẫn là thực thu: không huỷ HĐKT để bỏ qua khoản đã nhận.
      if (body.status === 'cancelled') {
        await assertCanEditOrder(c, found.order,'HĐKT',tx,false);
        const [paid] = await tx.select({ id: customerPayments.id }).from(customerPayments)
          .where(and(eq(customerPayments.orderId, found.order.id), isNull(customerPayments.voidedAt))).limit(1);
        if (paid) throw new AppError(409, 'HĐKT đã thu tiền, không huỷ được. Cần xử lý khoản đã thu trước.', 'ORDER_HAS_PAYMENTS');
      }
      const financial = body.depositRate !== undefined || body.paymentDays !== undefined;
      if (financial && me.role !== 'manager') throw new AppError(403, 'Chỉ Manager được sửa tỷ lệ cọc và thời hạn thanh toán.');
      const set: Partial<typeof salesContracts.$inferInsert> = { updatedAt: nowIso() };
      if (body.status !== undefined) { if (!CONTRACT_STATUSES.includes(body.status as never)) throw new AppError(400, 'Trạng thái HĐKT không hợp lệ.'); set.status = body.status as never; }
      if ((body.status === 'signed' || body.status === 'completed') && found.order.status === 'draft') throw new AppError(409, 'HĐKT chưa được Manager duyệt (đơn đang chờ duyệt), chưa đánh dấu ký được.', 'ORDER_NOT_APPROVED');
      if (body.status === 'signed' && contract.status !== 'signed' && !isContractDate(body.signedDate))
        throw new AppError(400, 'Cần nhập ngày ký hợp lệ để xác nhận ký HĐKT.');
      if(body.status==='completed')await assertCrmOrderCompletion(tx,found.order.id);
      if ((body.signedDate!==undefined || body.status==='signed') && !signing)
        throw new AppError(409,'Chỉ ghi ngày ký tại bước xác nhận ký hợp đồng.','CONTRACT_DOCUMENT_LOCKED');
      if (signing) {
        validateIssueDate();
        const signedSource=await verifySource();
        set.data=JSON.stringify({...originalDocument,signedSource});
        set.signedDate=String(body.signedDate);
      }
      if (body.depositRate !== undefined) {
        const rate = Number(body.depositRate);
        if (!Number.isFinite(rate) || rate < 0 || rate > 100) throw new AppError(400, 'Tỷ lệ đặt cọc phải từ 0 đến 100%.');
        set.depositRate = rate; set.depositAmount = Math.round(contract.value * rate / 100);
      }
      if (body.paymentDays !== undefined) {
        const days = Number(body.paymentDays);
        if (!Number.isInteger(days) || days < 0 || days > 3650) throw new AppError(400, 'Số ngày thanh toán không hợp lệ.');
        set.paymentDays = days;
      }
      if (collectionOnly) {
        if ([body.depositRate,body.paymentDays].some(v=>v!==undefined && typeof v!=='number'))
          throw new AppError(400,'Nhập số cụ thể cho điều khoản thu.');
        const before = {depositRate:contract.depositRate,paymentDays:contract.paymentDays};
        const after = {depositRate:set.depositRate ?? before.depositRate,paymentDays:set.paymentDays ?? before.paymentDays};
        if (before.depositRate===after.depositRate && before.paymentDays===after.paymentDays) return;
        const doc = JSON.parse(contract.data);
        const changes = doc.collectionChanges ?? [];
        if (!Array.isArray(changes)) throw new AppError(409,'Cần đối chiếu lịch sử điều chỉnh lịch thu.');
        // First entry retains the original terms used by the Word renderer.
        changes.push({actorId:me.id,at:set.updatedAt,revision:contract.revision+1,before,after});
        set.data=JSON.stringify({...doc,collectionChanges:changes});
      }
      if (body.paymentMethod !== undefined) set.paymentMethod = text(body.paymentMethod, 1000);
      if (body.deliveryAddress !== undefined) set.deliveryAddress = text(body.deliveryAddress, 2000);
      if (body.details !== undefined) {
        const data=body.details&&typeof body.details==='object'&&!Array.isArray(body.details)?{...body.details as Record<string,unknown>}:{};
        checkDocumentDates(data);
        delete data.planningDateChanges;
        if (originalDocument.planningDateChanges) data.planningDateChanges=originalDocument.planningDateChanges;
        delete data.collectionChanges;
        delete data.packageIssue;
        delete data.versionApproval; delete data.signedSource;
        if(originalDocument.versionApproval)data.versionApproval=originalDocument.versionApproval;
        // A normal draft edit must not upgrade (or implicitly downgrade) the document.
        const previousDetails=JSON.parse(contract.data).details;
        const previousVersion=Number(previousDetails?.documentQualityVersion)===1?1:0;
        const incomingDetails=data.details&&typeof data.details==='object'&&!Array.isArray(data.details)?data.details as Record<string,unknown>:{};
        const hasVersion=Object.hasOwn(incomingDetails,'documentQualityVersion');
        const requestedVersion=hasVersion?incomingDetails.documentQualityVersion:previousVersion;
        if(requestedVersion!==0&&requestedVersion!==1)throw new AppError(400,'Phiên bản trình bày hồ sơ không hợp lệ.');
        if(requestedVersion!==previousVersion&&me.role!=='manager')throw new AppError(403,'Chỉ Manager được đổi phiên bản trình bày hồ sơ.','CONTRACT_DOCUMENT_VERSION_FORBIDDEN');
        if(previousVersion===0&&requestedVersion===1){
          await verifySource();
        }
        if(requestedVersion!==previousVersion){
          if(body.revision!==contract.revision || body.confirmUnissued!==true || body.status!==undefined || body.signedDate!==undefined)
            throw new AppError(409,'Manager cần xác nhận hồ sơ chưa phát hành trước khi đổi mẫu.','CONTRACT_ISSUE_UNCONFIRMED');
          data.versionApproval={actorId:me.id,at:set.updatedAt,revision:contract.revision,previousVersion,requestedVersion};
        }
        // Replacing details must never discard a legacy date or resolve a conflict.
        if (body.plannedSigningDate === undefined) {
          if (incomingDetails.signedDate !== undefined && incomingDetails.signedDate !== previousDetails?.signedDate &&
              (conflict || incomingDetails.signedDate !== originalDocument.plannedSigningDate))
            throw conflict ? planConflictError() : new AppError(409,'Xác nhận riêng ngày dự kiến ký để cập nhật lịch thu.','CONTRACT_DATE_REQUIRED');
          if (previousDetails?.signedDate !== undefined) incomingDetails.signedDate=previousDetails.signedDate;
        } else if (incomingDetails.signedDate !== undefined && incomingDetails.signedDate !== body.plannedSigningDate)
          throw new AppError(400,'Ngày dự kiến ký không khớp với ngày trong hồ sơ.');
        if(previousDetails?.advanceRequestDate && !Object.hasOwn(incomingDetails,'advanceRequestDate'))
          incomingDetails.advanceRequestDate=previousDetails.advanceRequestDate;
        data.details={...incomingDetails,documentQualityVersion:requestedVersion};
        if(data.edits!==undefined){
          if(!data.edits||typeof data.edits!=='object'||Array.isArray(data.edits)||Object.keys(data.edits).some(k=>!['HDKT','TAM_UNG','BBNT'].includes(k)))throw new AppError(400,'Loại hồ sơ chỉnh sửa không hợp lệ.');
          data.edits=Object.fromEntries(Object.entries(data.edits).map(([key,value])=>[key,cleanWordEdits(value)]));
        }
        // Template choice is fixed by the server at creation, never by an edit payload.
        delete data.templateSnapshot;
        const original=JSON.parse(contract.data);
        delete data.confirmedTermsVersion;
        if(original.confirmedTermsVersion === 1)data.confirmedTermsVersion=1;
        delete data.plannedSigningDate;
        if(original.plannedSigningDate !== undefined)data.plannedSigningDate=original.plannedSigningDate;
        delete data.buyerSnapshot;
        delete data.deliveryBuyerId;
        if(original.deliveryBuyerId)data.deliveryBuyerId=original.deliveryBuyerId;
        if(original.buyerSnapshot)data.buyerSnapshot=original.buyerSnapshot;
        else if(contract.status==='draft'&&!contract.signedDate&&(contract.quoteId||found.order.quoteId)){
          const [source]=await tx.select({data:quotations.data}).from(quotations).where(eq(quotations.id,(contract.quoteId||found.order.quoteId)!)).limit(1);
          const buyer = source && contractBuyer(JSON.parse(source.data));
          if(buyer && (buyer.id || null) === contract.customerId && contract.customerId === found.order.customerId) data.buyerSnapshot=buyer;
        }
        const originalSnapshot=original.templateSnapshot;
        if(originalSnapshot)data.templateSnapshot=originalSnapshot;
        set.data=JSON.stringify(data);
      }
      if (body.plannedSigningDate !== undefined || (set.deliveryAddress !== undefined && set.deliveryAddress !== contract.deliveryAddress) || (set.paymentMethod !== undefined && set.paymentMethod !== contract.paymentMethod)) {
        if(contract.status !== 'draft' || contract.signedDate) throw new AppError(409,'Hồ sơ đã ký, không thể đổi điều khoản.');
        if(body.plannedSigningDate !== undefined){
          if(!isContractDate(body.plannedSigningDate))throw new AppError(400,'Ngày dự kiến ký không hợp lệ.');
          const doc=JSON.parse(set.data ?? contract.data);
          const date=body.plannedSigningDate;
          if (conflict) {
            const before={plannedSigningDate:originalDocument.plannedSigningDate,legacyDate:originalDocument.details.signedDate};
            const after={plannedSigningDate:date,legacyDate:date};
            doc.planningDateChanges=[...(originalDocument.planningDateChanges ?? []),
              {actorId:me.id,at:set.updatedAt,revision:contract.revision+1,before,after}];
          }
          doc.plannedSigningDate=date;
          doc.details={...doc.details,signedDate:date};
          set.data=JSON.stringify(doc);
        }
        const addressChanged=set.deliveryAddress !== undefined && set.deliveryAddress !== contract.deliveryAddress;
        const methodChanged=set.paymentMethod !== undefined && set.paymentMethod !== contract.paymentMethod;
        if(addressChanged || methodChanged){
          const reviewed=readSubmissionRecord(found.order.submissionReview);
          if(reviewed && found.order.status !== 'draft')throw new AppError(409,'Điều khoản giao và thanh toán đã được duyệt.');
          await tx.update(salesOrders).set({
            ...(addressChanged ? {address:set.deliveryAddress,note:syncOrderDeliveryNotes(found.order.note,{deliveryAddress:set.deliveryAddress},{})} : {}),
            ...(reviewed ? {submittedAt:null,submissionReview:null} : {}),
            updatedAt:nowIso(),revision:sql`${salesOrders.revision}+1`,
          }).where(eq(salesOrders.id,found.order.id));
        }
      }
      if (body.syncQuoteTerms === true) {
        if (contract.status === 'cancelled') throw new AppError(409, 'HĐKT đã huỷ, không cập nhật báo giá nguồn.');
        const deliveryTime = body.deliveryTime === undefined ? undefined : text(body.deliveryTime, 2000);
        if (deliveryTime !== undefined) {
          const doc = JSON.parse(set.data ?? contract.data);
          doc.details = { ...(doc.details || {}), deliveryTime };
          set.data = JSON.stringify(doc);
        }
        quoteRevision = await syncContractQuoteTerms(tx, contract.quoteId ?? found.order.quoteId, contract.id, body.quoteRevision, {
          ...(set.depositRate !== undefined || set.paymentDays !== undefined ? { depositRate: set.depositRate ?? contract.depositRate } : {}),
          ...(set.paymentDays !== undefined ? { paymentDays: set.paymentDays } : {}),
          ...(set.deliveryAddress !== undefined ? { deliveryAddress: set.deliveryAddress } : {}),
          ...(set.paymentMethod !== undefined ? { paymentMethod: set.paymentMethod } : {}),
          ...(deliveryTime !== undefined ? { deliveryTime } : {}),
        }, me);
      }
      if (body.status === 'cancelled') {
        await assertCanCancelDocument(tx,found.order.id);
        await tx.update(salesOrders).set({status:'cancelled',updatedAt:nowIso(),revision:sql`${salesOrders.revision}+1`}).where(eq(salesOrders.id,found.order.id));
        await syncOrderStock(tx,me.id,found.order.id,`Huỷ HĐKT ${contract.contractNo}`);
        await cancelDocumentChildren(tx,found.order,me.id);
        await removeMovements(tx,`sale:${found.order.id}:`);
      }
      const [saved] = await tx.update(salesContracts).set({ ...set, revision: contract.revision + 1 }).where(eq(salesContracts.id, contract.id)).returning();
      if (financial || body.signedDate !== undefined || body.plannedSigningDate !== undefined) await syncPaymentSchedules(tx, found.order, saved, conflict);
    });
    return json({ ok: true, quoteRevision, ...(body.returnDetail === true ? { detail: await confirmedDetail(c,changedOrderId) } : {}) });
  }, 'business');

  // ================= LỊCH GIAO HÀNG =================
  router.get('/deliveries', async c => {
    const focusId = c.url.searchParams.get('id');
    const from = focusId ? null : c.url.searchParams.get('from'), to = focusId ? null : c.url.searchParams.get('to'), status = focusId ? '' : c.url.searchParams.get('status') || '';
    // Bộ lọc chi tiết: nhân viên phụ trách đơn, loại chứng từ (đơn / HĐKT), đơn vị giao, hoá đơn của đơn.
    const sp = c.url.searchParams, owner = focusId ? '' : sp.get('owner') || '', kind = focusId ? '' : sp.get('kind') || '';
    const carrier = focusId ? '' : sp.get('carrier') || '', invoice = focusId ? '' : sp.get('invoice') || '';
    const sort = sp.get('sort') || 'date_desc';
    if (!['date_desc','date_asc','customer','owner'].includes(sort)) throw new AppError(400, 'Thứ tự sắp xếp không hợp lệ.');
    if (!focusId && ((from && !isDate(from)) || (to && !isDate(to)) || (from && to && from > to))) throw new AppError(400, 'Khoảng ngày giao không hợp lệ.');
    if (!focusId && ((status && !['planned','in_transit','delivered','failed','cancelled'].includes(status)) || !['','order','contract'].includes(kind) || !['','none','requested','issued'].includes(invoice))) throw new AppError(400, 'Bộ lọc giao hàng không hợp lệ.');
    const scope = and(sql`${salesOrders.channel} <> 'pos'`, deliveryScope(c));
    const [rows, ownerOptions, carrierOptions, assigneeOptions] = await Promise.all([c.env.db.select({ d: deliveries, orderNo: salesOrders.orderNo, contractNo: salesContracts.contractNo, customerName: salesOrders.customerName,
      contact: salesOrders.contact, phone: salesOrders.phone, orderAddress: salesOrders.address, ownerId:salesOrders.ownerId,orderCreatedBy:salesOrders.createdBy,ownerName: employees.name, invoiceStatus: salesOrders.invoiceStatus, invoiceNo: salesOrders.invoiceNo })
      .from(deliveries).innerJoin(salesOrders, eq(salesOrders.id, deliveries.orderId)).leftJoin(salesContracts, eq(salesContracts.orderId, deliveries.orderId))
      .leftJoin(employees, eq(employees.id, salesOrders.ownerId))
      .where(and(scope, focusId ? eq(deliveries.id, focusId) : undefined, isDate(from) ? gte(deliveries.plannedDate, from!) : undefined, isDate(to) ? lte(deliveries.plannedDate, to!) : undefined,
        status ? eq(deliveries.status, status as never) : undefined,
        owner ? eq(salesOrders.ownerId, owner) : undefined,
        kind === 'contract' ? isNotNull(salesContracts.orderId) : kind === 'order' ? isNull(salesContracts.orderId) : undefined,
        carrier ? eq(deliveries.carrier, carrier) : undefined,
        invoice === 'requested' || invoice === 'issued' || invoice === 'none' ? eq(salesOrders.invoiceStatus, invoice) : undefined,
        focusId ? undefined : deliveryListFilters(sp, vietnamDate().iso)))
      .orderBy(...(sort === 'date_asc' ? [asc(deliveries.plannedDate)] : sort === 'customer' ? [asc(salesOrders.customerName),asc(deliveries.plannedDate)] : sort === 'owner' ? [asc(employees.name),asc(deliveries.plannedDate)] : [desc(deliveries.plannedDate)]), desc(deliveries.createdAt), desc(deliveries.id)).limit(501),
      c.env.db.selectDistinct({ id: employees.id, name: employees.name }).from(deliveries).innerJoin(salesOrders, eq(salesOrders.id, deliveries.orderId))
        .innerJoin(employees, eq(employees.id, salesOrders.ownerId)).where(scope).orderBy(asc(employees.name)),
      c.env.db.selectDistinct({ carrier: deliveries.carrier }).from(deliveries).innerJoin(salesOrders, eq(salesOrders.id, deliveries.orderId))
        .where(and(scope, ne(deliveries.carrier, ''))).orderBy(asc(deliveries.carrier)),
      c.env.db.selectDistinct({ id: employees.id, name: employees.name }).from(deliveries).innerJoin(salesOrders, eq(salesOrders.id, deliveries.orderId))
        .innerJoin(employees, eq(employees.id, deliveries.assigneeId)).where(scope).orderBy(asc(employees.name)),
    ]);
    const truncated = rows.length > 500;
    if (truncated) rows.pop();
    // Batch visible shipment lines; omit selling prices from warehouse responses below.
    const products = rows.length ? await c.env.db.select({ deliveryId: deliveryLines.deliveryId, orderLineId: deliveryLines.orderLineId,
      sku: salesOrderLines.sku, name: salesOrderLines.name, unit: salesOrderLines.unit, qty: deliveryLines.qty,
      unitPrice: salesOrderLines.unitPrice, taxRate: salesOrderLines.taxRate })
      .from(deliveryLines).innerJoin(salesOrderLines, eq(salesOrderLines.id, deliveryLines.orderLineId))
      .where(inArray(deliveryLines.deliveryId, rows.map(r => r.d.id))).orderBy(asc(salesOrderLines.lineNo)) : [];
    const productsByDelivery = new Map<string, typeof products>();
    for (const p of products) { const list = productsByDelivery.get(p.deliveryId) || []; list.push(p); productsByDelivery.set(p.deliveryId, list); }
    // `contractNo` có → chuyến giao của HĐKT (hiện số HĐKT, mở #/contracts/…), không phải của đơn hàng.
    // Liên hệ / địa chỉ của khách trên đơn: kho (không xem được danh bạ khách) vẫn có đủ thông tin để liên hệ giao hàng.
    const photos = await photoUrls(c.env.db, c.env.files, 'delivery', rows.filter(r => r.d.status === 'delivered').map(r => r.d.id));
    const confirmations=await deliveryConfirmations(c.env.db,rows.map(r=>r.d));
    // Phường / xã hiện hành của địa chỉ giao (tự đọc hoặc nhân viên đã chọn) – gom chuyến theo khu vực.
    const areas=await resolveAreas(c.env.db,rows.map(r=>r.d.address||r.orderAddress||''));
    const areaOf=(r:typeof rows[number])=>{const a=areas.get(r.d.address||r.orderAddress||'');return a?{status:a.status,provinceName:a.provinceName,wardCode:a.ward?.code??null,wardName:a.ward?.name??null,area:a.ward?.area??null}:null;};
    return json({ canCancel: !isWarehouseMember(viewer(c)), deliveries: rows.map(r => ({ ...r.d, shippingFee: isWarehouseMember(viewer(c)) ? null : r.d.shippingFee, orderNo: r.orderNo, contractNo: r.contractNo ?? null, customerName: r.customerName,
      customerContact: r.contact, customerPhone: r.phone, customerAddress: r.orderAddress, ownerName: r.ownerName ?? '', invoiceStatus: r.invoiceStatus, invoiceNo: r.invoiceNo,
      products: (productsByDelivery.get(r.d.id) || []).map(p => ({ orderLineId:p.orderLineId,sku:p.sku,name:p.name,unit:p.unit,qty:p.qty,
        ...(!isWarehouseMember(viewer(c)) ? { unitPrice:p.unitPrice,taxRate:p.taxRate,amount:Math.round(p.unitPrice*p.qty),total:Math.round(Math.round(p.unitPrice*p.qty)*(1+p.taxRate/100)) } : {}) })),
      ...confirmations.get(r.d.id),canConfirm:canConfirmDelivery(viewer(c),{ownerId:r.ownerId,createdBy:r.orderCreatedBy}),canCancel:!isWarehouseMember(viewer(c))&&canConfirmDelivery(viewer(c),{ownerId:r.ownerId,createdBy:r.orderCreatedBy}),photos: photos.get(r.d.id) ?? [], addressArea: areaOf(r) })),
      truncated, limit: 500,
      filterOptions: { owners: ownerOptions, assignees: assigneeOptions, carriers: carrierOptions.map(x => x.carrier).filter(Boolean) } });
  }, 'business');

  /** Lên lịch giao: số lượng mỗi dòng không vượt phần còn lại (đã trừ hàng đã giao và các chuyến đang chờ giao). */
  /** Đổi ngày giao dự kiến của đơn (nhân viên chọn ở ô Lịch giao hàng). Đơn khách đặt: khách thấy ngày mới và nhận thông báo. */
  router.put('/orders/:id/delivery-date', async c => {
    const body = await readJson(c.req, 1_024), date = String(body.date || '');
    if (!isDate(date)) throw new AppError(400, 'Chọn ngày giao hợp lệ.');
    const order = await loadOrder(c, c.params.id!);
    if (order.status !== 'draft' && viewer(c).role !== 'manager') throw new AppError(403, 'Đơn đã duyệt. Chỉ Manager được đổi ngày giao.', 'ORDER_APPROVED');
    // Người được duyệt chốt ngày giao ngay trong hộp "Duyệt" của đơn đã gửi duyệt (không phải người phụ trách vẫn được).
    if (!(canApprove(viewer(c)) && order.status === 'draft' && order.submittedAt)) await assertCanEditOrder(c, order);
    if (order.status === 'cancelled' || order.status === 'delivered') throw new AppError(409, 'Đơn đã huỷ hoặc đã giao xong, không đổi ngày giao được.');
    await setExpectedDeliveryDate(c, order, date);
    return json({ ok: true, expectedDeliveryDate: date });
  }, 'business');

  router.post('/deliveries', async c => {
    const body = await readJson(c.req, 64_000), me = viewer(c);
    const order = await loadOrder(c, text(body.orderId, 80));
    if (order.status === 'cancelled') throw new AppError(409, 'Đơn đã huỷ.');
    if (order.status === 'draft') throw new AppError(409, 'Đơn chưa được Manager duyệt, chưa lên lịch giao được.', 'ORDER_NOT_APPROVED');
    // Mã chống gửi lặp (giao diện gửi một mã mỗi lần mở form): gửi lại cùng nội dung → trả chuyến cũ, khác nội dung → 409.
    const clientKey = body.clientKey === undefined ? null : text(body.clientKey, 100);
    if (clientKey !== null && !/^[a-zA-Z0-9_-]{8,100}$/.test(clientKey)) throw new AppError(400, 'Mã chống gửi lặp không hợp lệ – tải lại trang rồi thử lại.');
    const requestHash = clientKey ? deliveryRequestHash(body) : null;
    const made = await c.env.db.transaction(async tx => {
      if(order.lineInventory)await lockHolds(tx);
      if (clientKey) {
        await tx.select({ id: salesOrders.id }).from(salesOrders).where(eq(salesOrders.id, order.id)).for('update');
        const [prior] = await tx.select({ id: deliveries.id, plannedDate: deliveries.plannedDate, hash: deliveries.requestHash }).from(deliveries)
          .where(and(eq(deliveries.orderId, order.id), eq(deliveries.clientKey, clientKey))).limit(1);
        if (prior) {
          if (prior.hash !== requestHash) throw new AppError(409, 'Mã chống gửi lặp đã dùng cho lịch giao khác nội dung. Mở lại form để lập lịch mới.', 'IDEMPOTENCY_CONFLICT');
          return { id: prior.id, plannedDate: prior.plannedDate, replayed: true };
        }
      }
      if(body.expectedLineInventory!==undefined&&body.expectedLineInventory!==order.lineInventory)
        throw new AppError(409,'Chế độ kho vừa đổi. Tải lại đơn.');
      if(order.stockMode==='untracked'&&!order.lineInventory){
        const [fresh]=await tx.select().from(salesOrders).where(eq(salesOrders.id,order.id)).for('update');
        if(!fresh||fresh.lineInventory||fresh.revision!==order.revision)throw new AppError(409,'Chế độ kho vừa đổi. Tải lại đơn.');
      }
      const trip=await createScheduledDelivery(tx, order.id, body, me.id, clientKey ? { clientKey, requestHash: requestHash! } : undefined,true);
      if(order.lineInventory)await writeDeliveryDate(tx,c,order,trip.plannedDate);
      return {...trip,replayed:false};
    });
    if (made.replayed) return json({ id: made.id, replayed: true });
    // Ngày lên lịch giao trở thành ngày giao dự kiến của đơn (đơn của khách cũng cập nhật theo).
    await setExpectedDeliveryDate(c, order, made.plannedDate,order.lineInventory);
    return json({ id: made.id }, 201);
  }, 'business');

  /**
   * Đổi trạng thái chuyến giao. "Đã giao" cộng số lượng vào đơn (chỉ một lần), cập nhật trạng thái đơn và hạn công nợ.
   * Kho bấm "Đã giao" phải kèm 1–3 ảnh (hàng đã giao / biên bản ký nhận); người khác tuỳ chọn. Kho không huỷ được chuyến (Sale / Manager huỷ).
   */
  router.put('/deliveries/:id/status', async c => {
    const body = await readJson(c.req, 2_000 + WH_PHOTO_MAX * WH_PHOTO_MAX_CHARS), status = body.status as typeof DELIVERY_STATUSES[number], me = viewer(c);
    if (!DELIVERY_STATUSES.includes(status)) throw new AppError(400, 'Trạng thái giao hàng không hợp lệ.');
    if (status === 'cancelled' && isWarehouseMember(me)) throw new AppError(403, 'Kho không huỷ được chuyến giao. Báo nhân viên phụ trách đơn hoặc Manager.');
    const photos = status === 'delivered' ? parsePhotos(body.photos, { min: isWarehouseMember(me) ? 1 : 0, required: 'Chụp 1–3 ảnh hàng đã giao hoặc biên bản ký nhận.' }) : [];
    const [row] = await c.env.db.select({ d: deliveries, status: salesOrders.status,ownerId:salesOrders.ownerId,orderCreatedBy:salesOrders.createdBy }).from(deliveries).innerJoin(salesOrders, eq(salesOrders.id, deliveries.orderId))
      .where(and(eq(deliveries.id, c.params.id!), deliveryScope(c))).limit(1);
    if (!row) throw new AppError(404, 'Không tìm thấy lịch giao.');
    if(!canConfirmDelivery(me,{ownerId:row.ownerId,createdBy:row.orderCreatedBy}))throw new AppError(403,'Chỉ nhân viên phụ trách, Sale Admin, Kho hoặc Manager được xác nhận chuyến giao.');
    if (row.d.status === 'delivered') throw new AppError(409, 'Chuyến này đã giao xong, không đổi trạng thái được.');
    if (row.d.status === 'cancelled') throw new AppError(409, 'Chuyến đã huỷ. Lên lịch chuyến mới nếu cần giao lại.');
    if (row.status === 'cancelled' && status !== 'cancelled') throw new AppError(409, 'Đơn hàng / HĐKT đã huỷ, không giao được.');
    // Chỉ đi tới: Chờ giao ⇄ Đang giao → Đã giao / Thất bại; Thất bại → Chờ giao (giao lại); huỷ khi chưa giao. "Đã giao" chỉ từ Chờ / Đang giao.
    const from: Record<string, readonly string[]> = { planned: ['in_transit', 'failed'], in_transit: ['planned', 'failed'], failed: ['planned', 'in_transit'], delivered: ['planned', 'in_transit'], cancelled: ['planned', 'in_transit', 'failed'] };
    if (!from[status]!.includes(row.d.status)) throw new AppError(409, 'Không đổi được trạng thái chuyến giao theo thứ tự này.', 'DELIVERY_STATUS_FLOW');
    const deliveredOn = status === 'delivered' ? (isDate(body.deliveredOn) ? String(body.deliveredOn) : vietnamDate().iso) : null;
    await c.env.db.transaction(async tx => {
      const [flowOrder] = await tx.select().from(salesOrders).where(eq(salesOrders.id,row.d.orderId));
      if(flowOrder?.channel==='pos')await cashLock(tx);
      if(saleFlowOf(flowOrder?.posSnapshot)){if(['in_transit','delivered'].includes(status))await assertPosFlowFulfillable(tx,row.d.orderId);if(status==='cancelled'&&(await tx.select({id:stockMoves.id}).from(stockMoves).where(and(eq(stockMoves.refType,'pos_delivery'),eq(stockMoves.refId,row.d.id))).limit(1)).length)throw new AppError(409,'Chuyến đã xuất hàng: dùng yêu cầu trả/thu hồi, không huỷ lịch thẳng.');}
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('stock_holds'))`);
      if (['in_transit','delivered'].includes(status) && flowOrder?.channel==='pos') await assertNoStockRecovery(tx,row.d.orderId);
      if (['in_transit','delivered'].includes(status) && flowOrder?.channel==='crm') {
        await tx.select({id:salesOrders.id}).from(salesOrders).where(eq(salesOrders.id,row.d.orderId)).for('update');
        await assertPlannedDispatch(tx,row.d.orderId,row.d.id);
      }
      const [freshDeliveryOrder]=await tx.select().from(salesOrders).where(eq(salesOrders.id,row.d.orderId)).for('update');
      if (!freshDeliveryOrder || (freshDeliveryOrder.status==='cancelled' && status!=='cancelled')) throw new AppError(409,'Đơn đã huỷ, không giao được.');
      assertNoPendingGhnEdit(freshDeliveryOrder.posSnapshot);
      if(!canConfirmDelivery(me,freshDeliveryOrder))throw new AppError(403,'Quyền phụ trách chuyến giao vừa thay đổi.');
      const [carrierDelivery] = await tx.select().from(deliveries).where(eq(deliveries.id,row.d.id)).for('update');
      if ((body.calendarDay !== undefined || body.calendarVersion !== undefined) &&
          (!can(me,'page.deliveries') || freshDeliveryOrder.channel!=='crm' || !['in_transit','delivered'].includes(status) ||
          carrierDelivery?.plannedDate !== body.calendarDay ||
          carrierDelivery?.updatedAt !== body.calendarVersion)) {
        throw new AppError(409,'Chuyến đã thay đổi. Đóng bảng và tải lại lịch giao trước khi xác nhận.');
      }
      if (flowOrder?.channel === 'pos' && carrierDelivery && isGhnTracked(carrierDelivery) && status !== 'cancelled')
        throw new AppError(409,'Vận đơn GHN tự cập nhật theo hãng vận chuyển. Bấm Đồng bộ GHN để lấy trạng thái mới nhất; không đánh dấu giao hàng thủ công.','GHN_STATUS_MANAGED');
      if(status==='in_transit'||status==='delivered')await lockSaleCatalog(tx,freshDeliveryOrder);
      if(status==='cancelled') await assertNotDispatched(tx,row.d.orderId,row.d.id);
      // "Đã giao" bắt buộc ghi ai chở và chi phí thực tế (trừ vận đơn GHN): dùng cho lợi nhuận và kế hoạch gom chuyến.
      const cost = status === 'delivered' && carrierDelivery && !isGhnTracked(carrierDelivery) ? deliveryCostInput(body, carrierDelivery) : {};
      // Đổi có điều kiện trạng thái cũ (trong giao dịch): hai lần bấm "Đã giao" cùng lúc chỉ một lần cộng số đã giao.
      const confirmedAt=nowIso();
      const done = await tx.update(deliveries).set({ status, deliveredAt: deliveredOn, updatedAt: confirmedAt,confirmedBy:me.id,confirmedAt,confirmedStatus:status,...cost })
        .where(and(eq(deliveries.id, row.d.id), inArray(deliveries.status, [...from[status]!] as typeof DELIVERY_STATUSES[number][]))).returning({ id: deliveries.id });
      if (!done.length) throw new AppError(409, 'Chuyến giao vừa được người khác cập nhật. Tải lại trang.', 'DELIVERY_CHANGED');
      await tx.insert(auditLogs).values({id:crypto.randomUUID(),actorId:me.id,module:'sales',action:'delivery-status-confirm',entityType:'deliveries',entityId:row.d.id,data:JSON.stringify({orderId:row.d.orderId,from:carrierDelivery?.status,to:status,actorName:me.name,positionId:me.positionId}),createdAt:confirmedAt});
      if(['in_transit','delivered'].includes(status))await recordDispatch(tx,row.d.orderId,row.d.id,me.id,status);
      if(status==='in_transit'&&saleFlowOf(flowOrder?.posSnapshot)==='prepaid')await issuePosDelivery(tx,row.d.orderId,row.d.id,me.id,true);
      if (status !== 'delivered') return;
      await savePhotos(tx, c.env.files, me.id, 'delivery', row.d.id, photos);
      for (const l of await tx.select().from(deliveryLines).where(eq(deliveryLines.deliveryId, row.d.id)))
        await tx.update(salesOrderLines).set({ deliveredQty: sql`LEAST(${salesOrderLines.qty}, ${salesOrderLines.deliveredQty} + ${l.qty})` }).where(eq(salesOrderLines.id, l.orderLineId));
      if (status === 'delivered') await issuePosDelivery(tx, row.d.orderId, row.d.id, me.id);
      await refreshOrderStatus(tx, row.d.orderId, deliveredOn);
      // Lịch sử sản phẩm ghi CÙNG giao dịch với "Đã giao": không có chuyến đã giao mà thiếu dòng lịch sử.
      await recordDeliveryMovements(tx, row.d);
    });
    if (status === 'delivered') await invoiceTasksChanged(c.env, { orderId: row.d.orderId }, me.id);
    // Giao xong / giao thất bại: báo nhân viên phụ trách đơn (giao lại, đòi tiền, xuất hoá đơn).
    if (status === 'delivered' || status === 'failed') {
      const [o] = await c.env.db.select({ orderNo: salesOrders.orderNo, ownerId: salesOrders.ownerId, customerName: salesOrders.customerName }).from(salesOrders).where(eq(salesOrders.id, row.d.orderId)).limit(1);
      const ref = docRef(row.d.orderId, o?.orderNo ?? '', (await contractNosOf(c.env.db, [row.d.orderId])).get(row.d.orderId));
      if (o) await notifyMany(c.env, [o.ownerId], { eventType: status === 'delivered' ? 'delivery_done' : 'delivery_failed', title: status === 'delivered' ? 'Đã giao hàng' : 'Giao hàng không thành công',
        body: `${row.d.deliveryNo} · ${ref.no} – ${o.customerName}`, url: `/index.html${ref.link}`, actorId: me.id, data: { orderId: row.d.orderId, deliveryId: row.d.id } }).catch(() => 0);
    }
    // Huỷ chuyến Ship COD quầy Lock đã có vận đơn: huỷ luôn trên GHN (lỗi thì trả lý do, chuyến CRM vẫn đã huỷ).
    const ghnCancel = status === 'cancelled' && row.d.trackingCode ? await cancelGhnShipments(c.env, [row.d.id]) : null;
    return json({ ok: true, ...(ghnCancel ? { ghnCancel } : {}) });
  }, 'business');

  // ================= CÔNG NỢ =================
  /** Công nợ theo đơn: chỉ đơn đã xác nhận hoặc có HĐKT đã ký (đơn nháp / huỷ không tính). `?status=open|overdue|paid` lọc theo tình trạng. */
  router.get('/receivables', async c => {
    const want = c.url.searchParams.get('status') || '', sp = c.url.searchParams;
    // Bộ lọc chi tiết (cùng nghĩa trang Đơn hàng): nguồn đơn, loại chứng từ, nhân viên, chi nhánh, hoá đơn, giao hàng, ngày tạo đơn.
    const kind = sp.get('kind') || '', owner = sp.get('owner') || '', branch = sp.get('branch') || '', source = sp.get('source') || '';
    const invoice = sp.get('invoice') || '', delivery = sp.get('delivery') || '', from = sp.get('from') || '', to = sp.get('to') || '';
    if ((from && !isDate(from)) || (to && !isDate(to)) || (from && to && from > to)) throw new AppError(400, 'Khoảng ngày không hợp lệ.');
    if (delivery && delivery !== 'none' && !DELIVERY_STATUSES.includes(delivery as typeof DELIVERY_STATUSES[number])) throw new AppError(400, 'Trạng thái giao hàng không hợp lệ.');
    const isGhn = or(eq(salesOrders.fulfillmentMode, 'cod'), sql`EXISTS (SELECT 1 FROM ${deliveries} WHERE ${deliveries.orderId}=${salesOrders.id} AND lower(${deliveries.carrier}) LIKE '%ghn%')`);
    const hasContract = sql`EXISTS (SELECT 1 FROM ${salesContracts} WHERE ${salesContracts.orderId} = ${salesOrders.id})`;
    const lastDelivery = sql`(select ${deliveries.status} from ${deliveries} where ${deliveries.orderId}=${salesOrders.id} and ${deliveries.status}<>'cancelled' order by ${deliveries.updatedAt} desc limit 1)`;
    const filters = and(
      kind === 'contract' ? hasContract : kind === 'order' ? sql`NOT ${hasContract}` : undefined,
      owner ? eq(salesOrders.ownerId, owner) : undefined,
      branch === 'crm' ? ne(salesOrders.channel, 'pos') : branch ? sql`EXISTS (SELECT 1 FROM ${posShifts} WHERE ${posShifts.id}=${salesOrders.shiftId} AND ${posShifts.registerId}=${branch})` : undefined,
      source === 'crm' ? ne(salesOrders.channel, 'pos') : source === 'pos' ? and(eq(salesOrders.channel, 'pos'), sql`NOT (${isGhn})`) : source === 'ghn' ? isGhn : undefined,
      invoice === 'requested' || invoice === 'issued' || invoice === 'none' ? eq(salesOrders.invoiceStatus, invoice) : undefined,
      delivery === 'none' ? sql`${lastDelivery} IS NULL` : delivery ? sql`${lastDelivery} = ${delivery}` : undefined,
      from ? gte(salesOrders.createdAt, new Date(from + 'T00:00:00+07:00').toISOString()) : undefined,
      to ? lte(salesOrders.createdAt, new Date(to + 'T23:59:59.999+07:00').toISOString()) : undefined,
    );
    // Lọc trong SQL trước khi giới hạn số dòng: chỉ đơn có công nợ (đã duyệt hoặc HĐKT đã ký) và – trừ khi xem "Đã thu đủ" – còn phải thu,
    // để đơn cũ còn nợ không bị đơn mới đã thu đủ đẩy ra khỏi danh sách.
    const due = sql`((SELECT coalesce(sum(${paymentSchedules.amount}), 0) FROM ${paymentSchedules} WHERE ${paymentSchedules.orderId} = ${salesOrders.id}) - (select coalesce(sum(${posReturns.total}),0) from ${posReturns} where ${posReturns.orderId}=${salesOrders.id} and ${posReturns.creditEffectiveAt} is not null))`;
    const paid = sql`((SELECT coalesce(sum(${customerPayments.amount}), 0) FROM ${customerPayments} WHERE ${customerPayments.orderId} = ${salesOrders.id} AND ${customerPayments.voidedAt} IS NULL) - (select coalesce(sum(${posRefunds.amount}),0) from ${posRefunds} inner join ${posReturns} on ${posReturns.id}=${posRefunds.returnId} where ${posReturns.orderId}=${salesOrders.id} and ${posRefunds.voidedAt} is null) - (select coalesce(sum(${posExchangeAllocations.amount}),0) from ${posExchangeAllocations} inner join ${posReturns} on ${posReturns.id}=${posExchangeAllocations.returnId} where ${posReturns.orderId}=${salesOrders.id} and ${posExchangeAllocations.status}='applied'))`;
    const rows = await c.env.db.select().from(salesOrders).where(and(orderScope(c), ne(salesOrders.status, 'cancelled'), filters,
      or(ne(salesOrders.status, 'draft'), sql`EXISTS (SELECT 1 FROM ${salesContracts} WHERE ${salesContracts.orderId} = ${salesOrders.id} AND ${salesContracts.status} IN ('signed', 'completed'))`),
      want === 'paid' ? sql`${due} > 0 AND ${paid} >= ${due}` : sql`${due} > ${paid}`,
      matchAllWords(foldSql(salesOrders.orderNo, salesOrders.customerName, salesOrders.phone, salesOrders.taxCode,
        sql`(SELECT ${salesContracts.contractNo} FROM ${salesContracts} WHERE ${salesContracts.orderId} = ${salesOrders.id})`), c.url.searchParams.get('q'))))
      .orderBy(...rankFirst(searchRank([salesOrders.orderNo, salesOrders.phone, salesOrders.taxCode], salesOrders.customerName, c.url.searchParams.get('q'))), desc(salesOrders.createdAt), desc(salesOrders.id)).limit(2000);
    const contracts = rows.length ? await c.env.db.select({ orderId: salesContracts.orderId, status: salesContracts.status, no: salesContracts.contractNo }).from(salesContracts).where(inArray(salesContracts.orderId, rows.map(r => r.id))) : [];
    const counted = rows.filter(r => debtCounts(r.status, contracts.find(x => x.orderId === r.id)?.status)), ids = counted.map(r => r.id);
    const [sch, pay] = ids.length ? await Promise.all([
      c.env.db.select().from(paymentSchedules).where(inArray(paymentSchedules.orderId, ids)),
      c.env.db.select().from(customerPayments).where(and(inArray(customerPayments.orderId, ids), isNull(customerPayments.voidedAt))),
    ]) : [[], []];
    const today = vietnamDate().iso, owners = new Map((ids.length ? await c.env.db.select({ id: employees.id, name: employees.name }).from(employees)
      .where(inArray(employees.id, [...new Set(counted.map(r => r.ownerId))])) : []).map(e => [e.id, e.name]));
    const live = and(orderScope(c), ne(salesOrders.status, 'cancelled'));
    const [adjustments, deliveryRows, ownerOptions, branchOptions] = await Promise.all([returnAdjustments(c.env.db, ids),
      ids.length ? c.env.db.select({ orderId: deliveries.orderId, status: deliveries.status, carrier: deliveries.carrier }).from(deliveries)
        .where(and(inArray(deliveries.orderId, ids), ne(deliveries.status, 'cancelled'))).orderBy(desc(deliveries.updatedAt)) : [],
      c.env.db.selectDistinct({ id: employees.id, name: employees.name }).from(salesOrders).innerJoin(employees, eq(employees.id, salesOrders.ownerId)).where(live).orderBy(asc(employees.name)),
      c.env.db.selectDistinct({ id: posRegisters.id, name: posRegisters.name }).from(salesOrders).innerJoin(posShifts, eq(posShifts.id, salesOrders.shiftId)).innerJoin(posRegisters, eq(posRegisters.id, posShifts.registerId)).where(live).orderBy(asc(posRegisters.name)),
    ]);
    const deliveryOf = new Map<string, { status: string; carrier: string | null }>();
    for (const d of deliveryRows) if (!deliveryOf.has(d.orderId)) deliveryOf.set(d.orderId, d);
    const list = counted.map(r => {
      const net=netReturnInputs(sch.filter(x=>x.orderId===r.id),pay.filter(x=>x.orderId===r.id),adjustments.get(r.id)),s=net.schedules,p=net.payments;
      return { orderId: r.id, orderNo: r.orderNo, contractNo: contracts.find(x => x.orderId === r.id)?.no ?? null, customerId: r.customerId, customerName: r.customerName, phone: r.phone,
        orderDate: r.orderDate, orderStatus: r.status, invoiceNo: r.invoiceNo, invoiceStatus: r.invoiceStatus, ownerName: owners.get(r.ownerId) ?? '',
        deliveryStatus: deliveryOf.get(r.id)?.status ?? '', deliveryCarrier: deliveryOf.get(r.id)?.carrier ?? '', ...receivable(s, p, today), aging: debtAging(s, p, today) };
    })
      .filter(r => r.status !== 'none' && (!want || r.status === want || (want === 'open' && r.status === 'overdue')));
    const sum = (k: 'due' | 'paid' | 'balance' | 'overdue') => list.reduce((s, r) => s + r[k], 0);
    const aged = (k: 'd30' | 'd60' | 'over60' | 'd90' | 'over90') => list.reduce((s, r) => s + r.aging.buckets[k], 0);
    return json({ receivables: list, totals: { due: sum('due'), paid: sum('paid'), balance: sum('balance'), overdue: sum('overdue'), aging: { d30: aged('d30'), d60: aged('d60'), over60: aged('over60'), d90: aged('d90'), over90: aged('over90') } },
      filterOptions: { owners: ownerOptions, branches: [{ id: 'crm', name: 'VIGIFTS / CRM' }, ...branchOptions] } });
  }, 'business');

  /** Ghi nhận phiếu thu. Không thu vượt số còn phải thu của đơn. */
  router.post('/payments', async c => {
    const body = await readJson(c.req, 8_192), me = viewer(c);
    const order = await loadOrder(c, text(body.orderId, 80));
    if(saleFlowOf(order.posSnapshot))throw new AppError(409,'Đơn cọc/trả trước: dùng Thu tiền trong POS để kiểm tra ca và giữ hàng.');
    if (order.status === 'cancelled') throw new AppError(409, 'Đơn hàng / HĐKT đã huỷ, không ghi thu được.');
    if (order.status === 'draft' && order.channel !== 'crm') throw new AppError(409, 'Đơn POS chưa được duyệt, chưa ghi thu được.', 'ORDER_NOT_APPROVED');
    const posReceipt = order.channel === 'pos';
    if(posReceipt && order.fulfillmentMode==='cod') throw new AppError(409,'Thu COD tại Bán hàng nhanh để gắn đúng chuyến giao.','POS_PAYMENT_REQUIRED');
    if(posReceipt && !can(me,'pos.sell')) throw new AppError(403,'Cần quyền POS để ghi lại khoản thu vào ca.');
    const amount = money(body.amount, 'Số tiền');
    if (amount <= 0) throw new AppError(400, 'Số tiền phải lớn hơn 0.');
    const paidAt = String(body.paidAt || vietnamDate().iso);
    if (!isDate(paidAt)) throw new AppError(400, 'Ngày thu không hợp lệ.');
    if (paidAt > vietnamDate().iso) throw new AppError(400, 'Ngày thu không được sau hôm nay.');
    const method = (body.method ?? 'transfer') as typeof PAYMENT_METHODS[number];
    if (!PAYMENT_METHODS.includes(method)) throw new AppError(400, 'Hình thức thanh toán không hợp lệ.');
    // Chuyển khoản chỉ vào sổ qua đối soát SePay: phiếu thu CK nhập tay khiến giao dịch SePay về sau không ghép được.
    if (method === 'transfer') throw new AppError(409, TRANSFER_SEPAY_ONLY, 'TRANSFER_SEPAY_ONLY');
    // "Khác" không có tiền mặt hay giao dịch ngân hàng làm gốc: chỉ Manager ghi, kèm lý do để không thành phiếu thu ảo.
    if (method === 'other') {
      if (me.role !== 'manager') throw new AppError(403, 'Chỉ Manager được ghi phiếu thu hình thức "Khác".', 'OTHER_PAYMENT_MANAGER_ONLY');
      if (text(body.note, 2000).trim().length < 10) throw new AppError(400, 'Ghi rõ lý do thu hình thức "Khác" (ít nhất 10 ký tự).', 'OTHER_PAYMENT_REASON_REQUIRED');
    }
    // Mã chống lặp: POS bắt buộc; đơn CRM có gửi thì dùng luôn (mạng chập chờn bấm lại không ghi thu hai lần).
    const sentKey = text(body.key,100), requestKey = posReceipt || /^[a-zA-Z0-9_-]{16,100}$/.test(sentKey) ? sentKey : null;
    if(posReceipt && (!requestKey || !/^[a-zA-Z0-9_-]{16,100}$/.test(requestKey) || !Number.isSafeInteger(amount) || !['cash','transfer'].includes(method) || body.confirmed!==true)) throw new AppError(400,'Xác nhận đã thực nhận tiền, chọn tiền mặt/chuyển khoản và cung cấp mã chống lặp hợp lệ.');
    const scheduleId = body.scheduleId ? text(body.scheduleId, 80) : null;
    if (scheduleId && !(await c.env.db.select({ id: paymentSchedules.id }).from(paymentSchedules).where(and(eq(paymentSchedules.id, scheduleId), eq(paymentSchedules.orderId, order.id))).limit(1)).length)
      throw new AppError(400, 'Kỳ thanh toán không thuộc đơn này.');
    const needsCashConfirmation = order.channel==='crm' && method==='cash' && me.role==='employee' && canCollectCrmCashWithoutDrawer(me);
    if(needsCashConfirmation&&!requestKey)throw new AppError(400,'Thiếu mã chống gửi lặp cho ghi nhận tiền mặt.');
    const id = crypto.randomUUID();
    let receiptId:string=id,replayed=false;
    const receiptState:{status:'confirmed'|'held'}={status:'confirmed'};
    // Khoá dòng đơn rồi mới tính số còn phải thu: hai lần bấm / hai người ghi cùng lúc không thu vượt.
    await c.env.db.transaction(async tx => {
      await cashLock(tx);
      // The SEPAY namespace belongs to the locked reconciliation flow.
      if(/^SEPAY:/i.test(text(body.reference,200).trim())) throw new AppError(409,'Chứng từ SePay phải gắn qua đối soát, không nhập phiếu thủ công.');
      if(requestKey&&order.channel==='crm'){
        const [held]=await tx.select().from(cashCollections).where(eq(cashCollections.requestKey,requestKey));
        if(held){
          if(held.orderId!==order.id||held.amount!==amount||method!=='cash'||held.collectedBy!==me.id||held.paidAt!==paidAt||held.reference!==text(body.reference,200)||held.note!==text(body.note,2000)||held.scheduleId!==scheduleId||held.status==='cancelled')throw new AppError(409,'Mã ghi nhận tiền mặt đã dùng cho nội dung khác hoặc đã huỷ.');
          if(held.status==='confirmed'){const [p]=await tx.select({voidedAt:customerPayments.voidedAt}).from(customerPayments).where(eq(customerPayments.id,held.paymentId!));if(!p||p.voidedAt)throw new AppError(409,'Phiếu thu đã huỷ; không gửi lại ghi nhận này.');}
          receiptId=held.id;receiptState.status=held.status;replayed=true;return;
        }
      }
      if(requestKey){const [prior]=await tx.select().from(customerPayments).where(eq(customerPayments.requestKey,requestKey));if(prior){if(prior.orderId!==order.id||prior.amount!==amount||prior.method!==method||prior.createdBy!==me.id||prior.voidedAt)throw new AppError(409,'Mã ghi thu đã dùng cho giao dịch khác.');receiptId=prior.id;replayed=true;return;}}
      let cashShiftId:string|null=null;
      const [cashShift] = await tx.select().from(posShifts).where(and(eq(posShifts.memberId, me.id), isNull(posShifts.closedAt)));
      const outsideDrawer = order.channel === 'crm' && method === 'cash' && canCollectCrmCashWithoutDrawer(me);
      if (posReceipt || (!outsideDrawer && method === 'cash' && (cashShift || (await drawerOf(tx)).openingSetAt))) {
        if (!cashShift) throw new AppError(409, 'Cần ca đang mở để ghi tiền mặt vào két.');
        if (posReceipt && order.shiftId) {
          const [originalShift] = await tx.select().from(posShifts).where(eq(posShifts.id, order.shiftId));
          if (!originalShift || originalShift.cashDrawerId !== cashShift.cashDrawerId) throw new AppError(409, 'Cần mở ca tại đúng két của đơn POS để ghi thu.');
        }
        if (paidAt !== vietnamDate().iso) throw new AppError(400, 'Tiền vào két ghi nhận ngày thực thu hôm nay.');
        cashShiftId = cashShift.id;
      }
      const [fresh] = await tx.select({ status: salesOrders.status, channel: salesOrders.channel, posSnapshot: salesOrders.posSnapshot }).from(salesOrders).where(eq(salesOrders.id, order.id)).for('update');
      if (!fresh || fresh.status === 'cancelled') throw new AppError(409, 'Đơn hàng / HĐKT đã huỷ, không ghi thu được.');
      assertNoPendingGhnEdit(fresh.posSnapshot);
      if (fresh.status === 'draft' && fresh.channel !== 'crm') throw new AppError(409, 'Đơn POS chưa được duyệt, chưa ghi thu được.', 'ORDER_NOT_APPROVED');
      const debt = (await receivableOf(tx, [order.id])).get(order.id)!;
      const held=order.channel==='crm'?await heldCashForOrder(tx,order.id):0;
      if (amount > debt.balance-held) throw new AppError(400, held?`Nhân viên đang giữ ${held.toLocaleString('vi-VN')} đ; đơn chỉ còn có thể thu thêm ${Math.max(0,debt.balance-held).toLocaleString('vi-VN')} đ.`:`Đơn chỉ còn phải thu ${debt.balance.toLocaleString('vi-VN')} đ.`);
      if(needsCashConfirmation){
        await tx.insert(cashCollections).values({id,orderId:order.id,scheduleId,requestKey:requestKey!,amount,paidAt,reference:text(body.reference,200),note:text(body.note,2000),status:'held',collectedBy:me.id,createdAt:nowIso()});
        await cashAudit(tx,me.id,'cash-collection-held','customer_cash_collections',id,{orderId:order.id,amount,paidAt});
        receiptState.status='held';return;
      }
      await tx.insert(customerPayments).values({ id, orderId: order.id, scheduleId, customerId: order.customerId, shiftId:cashShiftId, requestKey, paymentSource:posReceipt?'pos':'manual', amount, paidAt, method, reference: text(body.reference, 200), note: text(body.note, 2000), createdBy: me.id, createdAt: nowIso() });
      if(cashShiftId || outsideDrawer)await cashAudit(tx,me.id,'receipt','payments',id,{orderId:order.id,shiftId:cashShiftId,amount,method,...(outsideDrawer?{cashHandling:'outside_drawer'}:{})});
    });
    if(receiptState.status==='held'&&!replayed){
      const managers=await c.env.db.select({id:employees.id}).from(employees).where(and(eq(employees.role,'manager'),eq(employees.active,true),isNull(employees.deletedAt)));
      await notifyMany(c.env,managers.map(m=>m.id),{eventType:'cash_collection_held',title:'Tiền mặt nhân viên đang giữ',body:`${me.name}: ${amount.toLocaleString('vi-VN')} đ · ${order.orderNo}`,url:'/index.html#/orders/'+encodeURIComponent(order.id),actorId:me.id}).catch(()=>console.warn('Cash collection notification skipped'));
    }
    return json({ id:receiptId,status:receiptState.status }, 201);
  }, 'business');

  /** Huỷ phiếu thu ghi nhầm (bắt buộc lý do). Phiếu giữ lại trong lịch sử, không tính vào đã thu; muốn sửa thì huỷ rồi ghi phiếu mới. */
  router.post('/payments/:id/void', async c => {
    const me = viewer(c), body = await readJson(c.req, 2_000), reason = text(body.reason, 500);
    if (!canVoidPayment(me)) throw new AppError(403, 'Chỉ Manager hoặc người có quyền "Huỷ phiếu thu" huỷ được phiếu thu.');
    if (reason.length < 3) throw new AppError(400, 'Ghi lý do huỷ phiếu thu.');
    const [p] = await c.env.db.select({ id: customerPayments.id, orderId: customerPayments.orderId, voidedAt: customerPayments.voidedAt, voidedBy: customerPayments.voidedBy, voidReason: customerPayments.voidReason, shiftId: customerPayments.shiftId, paymentSource: customerPayments.paymentSource, amount: customerPayments.amount }).from(customerPayments)
      .innerJoin(salesOrders, eq(salesOrders.id, customerPayments.orderId)).where(and(eq(customerPayments.id, c.params.id!), orderScope(c))).limit(1);
    if (!p) throw new AppError(404, 'Không tìm thấy phiếu thu.');
    // Gửi lại sau khi mạng rớt (lần trước đã huỷ xong): cùng người, cùng lý do → báo thành công thay vì báo lỗi.
    if (p.voidedAt && p.voidedBy === me.id && p.voidReason === reason) return json({ ok: true, orderId: p.orderId, alreadyApplied: true, ...(body.returnDetail === true ? { detail: await confirmedDetail(c,p.orderId) } : {}) });
    if (p.voidedAt) throw new AppError(409, 'Phiếu thu đã huỷ.');
    await c.env.db.transaction(async tx=>{
    await cashLock(tx);
    await assertNotAllocationReceipt(tx,p.id);
    await assertNoReturnActivity(tx,p.orderId);
    const done = await tx.update(customerPayments).set({ voidedAt: nowIso(), voidedBy: me.id, voidReason: reason })
      .where(and(eq(customerPayments.id, p.id), isNull(customerPayments.voidedAt))).returning({ id: customerPayments.id });
    if (!done.length) throw new AppError(409, 'Phiếu thu vừa được người khác huỷ.');
    if (p.paymentSource === 'pos_cod_deposit') {
      const [order] = await tx.select({ snapshot: salesOrders.posSnapshot }).from(salesOrders).where(eq(salesOrders.id, p.orderId));
      const deliveryId = JSON.parse(order?.snapshot || '{}').codDeliveryId;
      // GHN thu hộ đúng số tiền lúc tạo vận đơn: đã có vận đơn / đã đi giao mà cộng lại cọc vào COD → khi GHN giao xong CRM ghi thu thừa số cọc.
      const [ship] = deliveryId ? await tx.select({ status: deliveries.status, trackingCode: deliveries.trackingCode }).from(deliveries).where(eq(deliveries.id, deliveryId)) : [];
      if (ship && (ship.trackingCode || ship.status !== 'planned'))
        throw new AppError(409, 'Chuyến COD đã có vận đơn / đã đi giao: GHN đang thu hộ số tiền cũ. Huỷ chuyến giao (huỷ vận đơn) rồi mới huỷ phiếu cọc.', 'COD_SHIPMENT_EXISTS');
      if (deliveryId) await tx.update(deliveries).set({ codAmount: sql`${deliveries.codAmount} + ${p.amount}`, updatedAt: nowIso() })
        .where(and(eq(deliveries.id, deliveryId), eq(deliveries.orderId, p.orderId)));
    }
    const [flowOrder] = await tx.select().from(salesOrders).where(eq(salesOrders.id,p.orderId));
    if(saleFlowOf(flowOrder?.posSnapshot) && ((await flowIssued(tx,p.orderId)).some(r=>r.qty>0)||flowOrder?.status==='delivered'))throw new AppError(409,'Đã xuất hàng: xử lý trả/hoàn thay vì huỷ phiếu thu.');
    if (saleFlowOf(flowOrder?.posSnapshot) && flowOrder?.status!=='delivered') await tx.update(posOrderReservations).set({expiresAt:sql`least(${posOrderReservations.expiresAt},${flowHoldUntil(nowIso())})`,updatedAt:nowIso()}).where(and(eq(posOrderReservations.orderId,p.orderId),eq(posOrderReservations.status,'active')));
    if(p.shiftId) await voidClosedCashEffect(tx,p.shiftId,me.id,`Huỷ phiếu thu ${p.id}: ${reason}`);
    await cashAudit(tx,me.id,'void','payments',p.id,{reason,shiftId:p.shiftId});
    });
    return json({ ok: true, orderId: p.orderId, ...(body.returnDetail === true ? { detail: await confirmedDetail(c,p.orderId) } : {}) });
  }, 'business');
}
