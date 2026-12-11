import {deliveryTime,confirmsGhnDelivery} from '../domain/ghn-delivery-time.ts';
import {readWebEdit} from '../domain/web-order-edit.ts';
import {manualPosDelivery} from '../domain/pos-delivery-method.ts';
import { enqueueSyncJob, type SyncStep } from '../../../core/jobs/sync-jobs.ts';
import { externalText } from '../../../core/http/external-request.ts';
import { pendingGhnEdit } from '../domain/pos-ghn-edit.ts';
import { and, asc, eq, gt, inArray, or, sql } from 'drizzle-orm';
import type { Router } from '../../../core/http/router.ts';
import { json, readJson } from '../../../core/http/router.ts';
import { AppError } from '../../../core/errors.ts';
import type { StaffEnv } from '../../staff/api/auth-routes.ts';
import { posRegisters, posShifts } from '../pos-schema.ts';
import { deliveries, deliveryLines, packingSlips, salesOrderLines, salesOrders } from '../schema.ts';
import { stockMoves } from '../../inventory/schema.ts';
import { cashLock } from './cash-store.ts';
import { assertNoStockRecovery } from './pos-order-flow-guards.ts';
import { recordDispatch } from './cancellation-guards.ts';
import { issuePosDelivery } from './pos-delivery-stock.ts';
import { reconcileWebOrderStock, reconcileWebOrderStockPage, syncWebOrderStock } from './web-order-stock.ts';
import { recordDeliveryMovements, refreshOrderStatus } from './routes.ts';
import { invoiceTasksChanged } from './invoice-task-hooks.ts';
import { vietnamDate } from '../domain/sales.ts';
import { allowedPosRegisters } from './pos-register-scope.ts';
import { posPermission } from './pos-store.ts';
import type { SessionState } from '../../staff/api/auth-routes.ts';
import { webStoreOrders } from '../pos-schema.ts';
import { LOCK_GHN_SHOP_ID, posGhnAccount, posGhnKind } from './pos-ghn-account.ts';

import { GHN_FAILED, GHN_WAITING, webGhnOrderStatus } from '../domain/ghn-status.ts';

const GHN_DETAIL = 'https://online-gateway.ghn.vn/shiip/public-api/v2/shipping-order/detail';
// Only statuses proving GHN has physically taken the parcel may issue stock.
// `delivery_fail` / `exception` can be reported before pickup (for example a wrong pickup employee).
const IN_TRANSIT = new Set(['picked', 'storing', 'transporting', 'sorting', 'delivering', 'money_collect_delivering']);
const CANCELLED = new Set(['cancel', 'cancelled']);
const FAILED = new Set([...GHN_FAILED, 'delivery_fail', 'delivery_failed', 'exception']);
const text = (value: unknown, max = 100) => String(value ?? '').trim().slice(0, max);

// A fee, weight or COD notification carries a snapshot, not a shipment transition.
function insufficientShipmentEvidence(data:Record<string,unknown>,status:string){
  const flag=data.IsPartialReturn ?? data.is_partial_return;
  const full=[false,0,'0','false'].includes(flag as string);
  if(text(data.PartialReturnCode ?? data.partial_return_code) || (flag!=null && !full))return true;
  if(!GHN_WAITING.has(status) && !GHN_FAILED.has(status) && status!=='delivered')return true;
  return ['delivered','returned'].includes(status) && !full;
}

class GhnProcessingError extends AppError {
  constructor(readonly observedChange:boolean,cause:unknown){
    super(409,'Đã lưu trạng thái GHN; CRM chưa áp dụng được nghiệp vụ: '+(cause instanceof AppError?cause.message:'cần kiểm tra chứng từ.'),'GHN_PROCESSING_FAILED');
  }
}

async function ghnDetail(env: StaffEnv, code: string, registerName: string) {
  const requestedAt = new Date().toISOString();
  const account = await posGhnAccount(env, registerName);
  if (!account) throw new AppError(409, 'Quầy không dùng GHN tự động.');
  // GHN detail is a read-only lookup despite using POST. Create/update/cancel APIs never use this retry policy.
  const { response, text: raw } = await externalText(env.ghnFetch ?? fetch, GHN_DETAIL, {
    method: 'POST', headers: { Token: account.token, ShopId: account.shopId, 'content-type': 'application/json' }, body: JSON.stringify({ order_code: code }),
  }, { timeoutMs: 5000, maxBytes: 1024*1024, retrySafe: true });
  let body: Record<string, unknown> = {};
  try { body = raw ? JSON.parse(raw) : {}; } catch { /* GHN có thể trả text khi lỗi. */ }
  const data = body.data && typeof body.data === 'object' ? body.data as Record<string, unknown> : {};
  if (!response.ok || !text(data.status)) throw new AppError(502, text(body.message, 300) || `GHN không trả trạng thái cho ${code}.`);
  if ((data.order_code && text(data.order_code)!==code) || (data.shop_id && text(data.shop_id)!==account.shopId))throw new AppError(409,'GHN trả về vận đơn hoặc shop khác.');
  if(insufficientShipmentEvidence(data,text(data.status).toLowerCase()))throw new AppError(409,'Chưa đủ bằng chứng giao/hoàn toàn bộ. Cần đối chiếu số lượng.');
  const reportedAt=text(data.updated_date ?? data.updated_at,60) || null;
  if(reportedAt && !Number.isFinite(Date.parse(reportedAt)))throw new AppError(502,'Thời điểm trạng thái GHN không hợp lệ.');
  return {status:text(data.status).toLowerCase(),reportedAt,observedAt:requestedAt};
}

export async function applyGhnStatus(env: StaffEnv, deliveryId: string, status: string, observedAt: string, expectedCode?:string, reportedAt:string|null=observedAt, callback=false) {
  const result = await env.db.transaction(async tx => {
    await cashLock(tx);
    const [row] = await tx.select({ delivery: deliveries, order: salesOrders }).from(deliveries)
      .innerJoin(salesOrders, eq(salesOrders.id, deliveries.orderId)).where(eq(deliveries.id, deliveryId)).limit(1).for('update');
    if (!row || row.order.channel !== 'pos' || row.order.fulfillmentMode !== 'cod') return { changed: false, delivered: false, orderId: '' };
    if(manualPosDelivery(row.order.posSnapshot))return {changed:false,delivered:false,orderId:row.order.id};
    if (pendingGhnEdit(row.order.posSnapshot)) return { changed: false, delivered: false, orderId: row.order.id, pendingAmendment: true };
    if(expectedCode && row.delivery.trackingCode!==expectedCode)return {changed:false,delivered:false,orderId:row.order.id};
    const snapshot=readWebEdit(row.order.posSnapshot), times=snapshot.ghnDeliveryTimes??{};
    const stamp=deliveryTime(row.delivery.trackingCode,observedAt,reportedAt,callback);
    if(status==='delivered' && row.delivery.status==='delivered' && row.delivery.confirmedStatus!=='delivered' && row.order.status!=='cancelled'
      && confirmsGhnDelivery(times[deliveryId],row.delivery.deliveredAt,stamp)){
      await tx.update(deliveries).set({deliveredAt:stamp.at,trackingUpdatedAt:reportedAt,updatedAt:observedAt}).where(eq(deliveries.id,deliveryId));
      await tx.update(salesOrders).set({posSnapshot:JSON.stringify({...snapshot,ghnDeliveryTimes:{...times,[deliveryId]:stamp}})}).where(eq(salesOrders.id,row.order.id));
      return {changed:false,delivered:false,orderId:row.order.id};
    }
    const previous=row.delivery.trackingStatus, last=row.delivery.trackingUpdatedAt;
    const older=!!last && Date.parse(last)>Date.parse(reportedAt ?? observedAt);
    const pendingDelivery=previous==='delivered' && !['delivered','cancelled'].includes(row.delivery.status) && row.order.status!=='cancelled';
    // An older repeat can retry the already observed delivery without moving its observation clock back.
    if((older && !(pendingDelivery && status===previous)) || ((previous==='delivered' || row.delivery.status==='delivered') && status!=='delivered')){
      if(pendingDelivery)throw new GhnProcessingError(false,new AppError(409,'CRM chưa hoàn tất chứng từ giao hàng.'));
      return {changed:false,delivered:false,orderId:row.order.id};
    }
    const now = new Date().toISOString(), changed=previous!==status;
    await tx.update(deliveries).set({trackingStatus:status,trackingUpdatedAt:older?last:reportedAt ?? last,updatedAt:now}).where(eq(deliveries.id,deliveryId));
    try {
      const effects=await tx.transaction(async tx=>{
        // Chuyến / đơn đã huỷ: chỉ lưu trạng thái GHN, không xuất kho, không ghi thu COD (hàng hoàn nhận lại qua "Nhận hàng hoàn").
        if (row.delivery.status === 'cancelled' || row.order.status === 'cancelled') return { changed: true, delivered: false, orderId: row.order.id };

        if (CANCELLED.has(status) && row.delivery.status !== 'delivered') {
          // GHN đã huỷ trước khi xuất hàng: đóng chuyến để nhân viên có thể lên lịch lại.
          // Nếu CRM đã ghi xuất kho thì không tự hoàn tồn; giữ "Giao lỗi" để đi đúng luồng thu hồi/nhận hàng hoàn.
          // Hàng có thể đã xuất theo chuyến (pos_delivery) hoặc theo phiếu xuất kho của đơn (packing_slip).
          const [issued] = await tx.select({ id: stockMoves.id }).from(stockMoves)
            .where(or(
              and(eq(stockMoves.refType, 'pos_delivery'), eq(stockMoves.refId, deliveryId)),
              sql`${stockMoves.refType}='packing_slip' and exists(select 1 from ${packingSlips} where ${packingSlips.id}=split_part(${stockMoves.refId},'#',1) and ${packingSlips.orderId}=${row.order.id})`,
            )).limit(1);
          await tx.update(deliveries).set({ status: issued ? 'failed' : 'cancelled' }).where(eq(deliveries.id, deliveryId));
          return { changed: true, delivered: false, orderId: row.order.id };
        }

        if ((IN_TRANSIT.has(status)||status==='delivered') && row.delivery.status!=='delivered') await assertNoStockRecovery(tx,row.order.id);
        if (IN_TRANSIT.has(status) && !['in_transit', 'delivered'].includes(row.delivery.status)) {
          await tx.update(deliveries).set({ status: 'in_transit' }).where(eq(deliveries.id, deliveryId));
          await recordDispatch(tx,row.order.id,row.delivery.id,row.order.createdBy,status);
          await issuePosDelivery(tx, row.order.id, row.delivery.id, row.order.createdBy, true);
          await tx.update(salesOrders).set({ status: 'delivering', updatedAt: now }).where(and(eq(salesOrders.id, row.order.id), eq(salesOrders.status, 'confirmed')));
        }
        if (FAILED.has(status) && row.delivery.status !== 'delivered') {
          await tx.update(deliveries).set({ status: 'failed' }).where(eq(deliveries.id, deliveryId));
          return { changed: true, delivered: false, orderId: row.order.id };
        }
        if (status !== 'delivered' || row.delivery.status === 'delivered') return { changed: true, delivered: false, orderId: row.order.id };

        if (row.delivery.status !== 'in_transit') {
          await tx.update(deliveries).set({ status: 'in_transit' }).where(eq(deliveries.id, deliveryId));
          await recordDispatch(tx,row.order.id,row.delivery.id,row.order.createdBy,status);
          await issuePosDelivery(tx, row.order.id, row.delivery.id, row.order.createdBy, true);
        }
        const deliveredOn = vietnamDate().iso;
        const completedStamp=older ? deliveryTime(row.delivery.trackingCode,observedAt,last,false) : stamp;
        await tx.update(deliveries).set({ status: 'delivered', deliveredAt: completedStamp.at, updatedAt: now }).where(eq(deliveries.id, deliveryId));
        await tx.update(salesOrders).set({posSnapshot:JSON.stringify({...snapshot,ghnDeliveryTimes:{...times,[deliveryId]:completedStamp}})}).where(eq(salesOrders.id,row.order.id));
        for (const line of await tx.select().from(deliveryLines).where(eq(deliveryLines.deliveryId, deliveryId)))
          await tx.update(salesOrderLines).set({ deliveredQty: sql`least(${salesOrderLines.qty}, ${salesOrderLines.deliveredQty} + ${line.qty})` }).where(eq(salesOrderLines.id, line.orderLineId));
        await issuePosDelivery(tx, row.order.id, row.delivery.id, row.order.createdBy);
        await refreshOrderStatus(tx, row.order.id, deliveredOn);
        await recordDeliveryMovements(tx, row.delivery);

        // GHN giao thành công chưa phải tiền về ngân hàng. Ghi thu khi đối soát kỳ thanh toán.
        return { changed: true, delivered: true, orderId: row.order.id };
      });
      return {...effects,changed};
    }catch(error){return {changed,delivered:false,orderId:row.order.id,processingError:new GhnProcessingError(changed,error)};}
  });
  if(result.processingError)throw result.processingError;
  if (result.delivered) await invoiceTasksChanged(env, { orderId: result.orderId });
  return result.changed;
}

/** Trạng thái GHN của đơn web (Lock qua cầu nối, Minh Long do CRM tạo vận đơn): giao xong → hoàn thành, hoàn / huỷ → huỷ. */
async function applyWebGhnStatus(env: StaffEnv, row: { id: string; code?:string; status: string; ghnStatus: string }, status: string, observedAt: string, reportedAt:string|null=observedAt, callback=false) {
  const changed = await saveWebGhnStatus(env, row, status, observedAt,reportedAt,callback);
  // Sổ kho theo trạng thái GHN (đã lấy hàng → trừ, đã hoàn → cộng lại); gọi cả khi trạng thái không đổi để lần lỗi trước được làm lại.
  try {
    await syncWebOrderStock(env,row.id,undefined,row.code);
  }catch(error){throw new GhnProcessingError(changed,error);}
  return changed;
}
async function saveWebGhnStatus(env: StaffEnv, row: { id: string; code?:string; status: string; ghnStatus: string }, status: string, observedAt: string, reportedAt:string|null=observedAt, callback=false) {
  const changed=await env.db.transaction(async tx=>{
    const [current]=await tx.select({edit:webStoreOrders.crmEditSnapshot,deliveredAt:webStoreOrders.deliveredAt,source:webStoreOrders.deliveredAtSource,status:webStoreOrders.status,ghnStatus:webStoreOrders.ghnStatus,code:webStoreOrders.ghnOrderCode}).from(webStoreOrders).where(eq(webStoreOrders.id,row.id)).for('update');
    if(!current||row.code!==undefined&&current.code!==row.code)return false;
    // Re-read under lock: a delivered webhook or replaced waybill may have arrived while polling GHN.
    if(current.ghnStatus.toLowerCase()==='delivered'&&status!=='delivered')return false;
    const edit=readWebEdit(current.edit),last=edit.ghnObservation;
    const stamp=deliveryTime(current.code,observedAt,reportedAt,callback);
    if(status==='delivered' && current.status==='completed' && current.ghnStatus==='delivered' && current.source==='status'
      && confirmsGhnDelivery(edit.ghnDeliveryTime,current.deliveredAt,stamp)){
      await tx.update(webStoreOrders).set({deliveredAt:stamp.at,crmEditSnapshot:JSON.stringify({...edit,ghnDeliveryTime:stamp,
        ghnObservation:{code:current.code,reportedAt,observedAt}})}).where(eq(webStoreOrders.id,row.id));
      return false; // Only the delivery date changed. Stock reconciliation still reports its own outcome.
    }
    const lastReportedAt=last?.code===current.code ? last.reportedAt : null;
    if(lastReportedAt && Date.parse(lastReportedAt)>Date.parse(reportedAt ?? observedAt))return false;
    const orderStatus=webGhnOrderStatus(status,current.status);
    const changed=current.ghnStatus.toLowerCase()!==status;
    if(!changed && last?.observedAt===observedAt && lastReportedAt===reportedAt && current.status===orderStatus)return false;
    const firstDelivery=status==='delivered' && orderStatus==='completed' && current.status!=='completed' && !current.deliveredAt;
    if(firstDelivery)edit.ghnDeliveryTime=stamp;
    await tx.update(webStoreOrders).set({...(firstDelivery?{deliveredAt:stamp.at,deliveredAtSource:'status' as const}:{}),status:orderStatus,ghnStatus:status,updatedAt:observedAt,crmEditSnapshot:JSON.stringify({...edit,ghnObservation:{code:current.code,reportedAt:reportedAt ?? lastReportedAt ?? null,observedAt}})}).where(eq(webStoreOrders.id,row.id));return changed;
  });
  if(changed===true)await invoiceTasksChanged(env,{webOrderId:row.id});
  return changed;
}

// Read after reconciliation. Terminal shipments leave the carrier queue, but their stock blocks persist.
async function currentStockBlocks(env:StaffEnv,scope?:{waybill:string;ids:string[]},registerIds?:string[]){
  const web=webStoreOrders,limit=20;
  const rows=await env.db.select({code:web.ghnOrderCode,orderNo:web.orderNo,source:web.source,id:web.id,note:web.stockNote})
    .from(web).where(and(registerIds && inArray(web.registerId,registerIds),eq(web.stockStatus,'blocked'),inArray(web.source,['lock','minhlong']),
      scope?and(eq(web.ghnOrderCode,scope.waybill),inArray(web.id,scope.ids)):sql`${web.ghnOrderCode}<>''`))
    .orderBy(asc(web.id)).limit(limit+1);
  return {blockedOrders:rows.slice(0,limit).map(({note,...order})=>({...order,kind:'stock_blocked' as const,message:note||'Kho đơn web cần đối soát.'})),
    blockedOrdersTruncated:rows.length>limit};
}
interface GhnSyncIssue{code:string;orderNo:string;message:string;kind?:string}
async function withStockStatus<T extends {errors:GhnSyncIssue[];errorCount?:number}>(env:StaffEnv,run:T,registerIds?:string[]){
  const stock=await currentStockBlocks(env,undefined,registerIds);
  // A cached/queued result can contain yesterday's snapshot. Keep only actual attempt errors from it.
  const attemptErrors=run.errors.filter(error=>error.kind!=='stock_blocked').map(error=>({...error,kind:'attempt_error' as const}));
  return {...run,...stock,ok:!run.errorCount && !attemptErrors.length && !stock.blockedOrders.length,
    errors:[...attemptErrors,...stock.blockedOrders]};
}

export async function syncPosLockGhn(env: StaffEnv,options:{recheckWebTerminal?:boolean;registerIds?:string[]}={}) {
  // Mỗi lượt tối đa 100 chuyến: chuyến lâu chưa kiểm trước (xoay vòng, không bỏ sót khi có nhiều hơn 100).
  const rows = await env.db.select({ id: deliveries.id, code: deliveries.trackingCode, orderNo: salesOrders.orderNo, registerName: posRegisters.name }).from(deliveries)
    .innerJoin(salesOrders, eq(salesOrders.id, deliveries.orderId)).innerJoin(posShifts, eq(posShifts.id, salesOrders.shiftId))
    .innerJoin(posRegisters, eq(posRegisters.id, posShifts.registerId))
    .where(and(options.registerIds && inArray(posShifts.registerId,options.registerIds),eq(salesOrders.channel, 'pos'), eq(salesOrders.fulfillmentMode, 'cod'), sql`(lower(${posRegisters.name}) like '%lock%' or lower(${posRegisters.name}) like '%minh long%' or lower(${posRegisters.name}) like '%gốm sứ%')`,
      sql`coalesce(nullif(${salesOrders.posSnapshot},'')::jsonb->'deliveryMethod'->>'method','ghn')='ghn'`, sql`${deliveries.trackingCode}<>''`, inArray(deliveries.status, ['planned', 'in_transit', 'failed'])))
    .orderBy(asc(deliveries.updatedAt),asc(deliveries.id)).limit(100);
  let updated = 0; const errors: { code: string; orderNo: string; message: string }[] = [];
  for (const row of rows) try {
    const state = await ghnDetail(env, row.code, row.registerName);
    if (await applyGhnStatus(env, row.id, state.status, state.observedAt,row.code,state.reportedAt)) updated++;
  } catch (error) {
    if(error instanceof GhnProcessingError && error.observedChange)updated++;
    errors.push({ code: row.code, orderNo: row.orderNo, message: error instanceof AppError ? error.message : 'Lỗi đồng bộ GHN' });
    await env.db.update(deliveries).set({updatedAt:new Date().toISOString()}).where(and(eq(deliveries.id,row.id),eq(deliveries.trackingCode,row.code)));

  }
  // Both web sources must be queried directly. Website bridges/webhooks may stop reporting.
  // Keep independent quotas/accounts so a Lock failure cannot prevent Minh Long from being checked.
  let webChecked=0;
  for(const source of ['lock','minhlong'] as const){
    const web=await env.db.select({id:webStoreOrders.id,code:webStoreOrders.ghnOrderCode,orderNo:webStoreOrders.orderNo,status:webStoreOrders.status,ghnStatus:webStoreOrders.ghnStatus}).from(webStoreOrders)
      .where(and(options.registerIds && inArray(webStoreOrders.registerId,options.registerIds),eq(webStoreOrders.source,source),sql`${webStoreOrders.ghnOrderCode}<>''`,options.recheckWebTerminal?undefined:sql`lower(${webStoreOrders.ghnStatus}) not in ('delivered','returned','return_fail','cancel','damage','lost')`))
      .orderBy(sql`${webStoreOrders.updatedAt} asc`,webStoreOrders.id).limit(100);
    if(web.length&&(source==='lock'?!env.ghnToken:!env.ghnMlToken)){errors.push({code:web[0]!.code,orderNo:web[0]!.orderNo,message:'Chưa cấu hình tài khoản GHN cho web '+(source==='lock'?'Lock':'Minh Long')+'.'});continue;}
    webChecked+=web.length;
    for(const row of web)try{
      const state=await ghnDetail(env,row.code,source==='lock'?'CỬA HÀNG LOCKNLOCK CẦN THƠ':'Showroom Gốm Sứ Minh Long');
      if(await applyWebGhnStatus(env,row,state.status,state.observedAt,state.reportedAt))updated++;
    }catch(error){if(error instanceof GhnProcessingError && error.observedChange)updated++;errors.push({code:row.code,orderNo:row.orderNo,message:error instanceof Error?error.message:'Lỗi GHN'});}
  }
  // Lưới an toàn sổ kho đơn web: đã lấy hàng mà chưa trừ / bị chặn, đã hoàn mà chưa cộng lại (kể cả đơn Lock báo qua website).
  try { await reconcileWebOrderStock(env,options.registerIds); }
  catch (error) { errors.push({ code: '', orderNo: 'Sổ kho đơn web', message: error instanceof Error ? error.message : 'Lỗi ghi sổ kho đơn web' }); }
  return withStockStatus(env,{checked:rows.length+webChecked,updated,errors},options.registerIds);
}

/** Stable keyset cursor: unchanged/failed web orders cannot monopolize the first page. */
export async function syncPosGhnPage(env: StaffEnv, state: Record<string, unknown>): Promise<SyncStep> {
  const registerIds = state.registerIds === undefined ? undefined : Array.isArray(state.registerIds) ? state.registerIds.filter((id): id is string => typeof id === 'string') : [];
  const phase = Number(state.phase ?? 0), after = typeof state.after === 'string' ? state.after : '';
  const totals = (state.totals ?? { ok: true, checked: 0, updated: 0, errors: [] }) as {ok:boolean; checked:number; updated:number; errors:{code:string;orderNo:string;message:string}[];errorCount?:number};
  if (phase === 3) {
    const page = await reconcileWebOrderStockPage(env, after,registerIds);

    return { state: { ...state, phase, after: page.next ?? after, totals }, result: await withStockStatus(env,totals,registerIds), done: page.next === null };
  }
  const rows = phase === 0 ? await env.db.select({ id: deliveries.id, code: deliveries.trackingCode, orderNo: salesOrders.orderNo, registerName: posRegisters.name }).from(deliveries)
    .innerJoin(salesOrders, eq(salesOrders.id, deliveries.orderId)).innerJoin(posShifts, eq(posShifts.id, salesOrders.shiftId)).innerJoin(posRegisters, eq(posRegisters.id, posShifts.registerId))
    .where(and(registerIds && inArray(posShifts.registerId,registerIds),gt(deliveries.id, after), eq(salesOrders.channel, 'pos'), eq(salesOrders.fulfillmentMode, 'cod'),
      sql`(lower(${posRegisters.name}) like '%lock%' or lower(${posRegisters.name}) like '%minh long%' or lower(${posRegisters.name}) like '%gốm sứ%')`,
      sql`coalesce(nullif(${salesOrders.posSnapshot},'')::jsonb->'deliveryMethod'->>'method','ghn')='ghn'`, sql`${deliveries.trackingCode}<>''`, inArray(deliveries.status, ['planned','in_transit','failed'])))
    .orderBy(asc(deliveries.id)).limit(1) : await env.db.select({id:webStoreOrders.id,code:webStoreOrders.ghnOrderCode,orderNo:webStoreOrders.orderNo,status:webStoreOrders.status,ghnStatus:webStoreOrders.ghnStatus}).from(webStoreOrders)
    .where(and(registerIds && inArray(webStoreOrders.registerId,registerIds),gt(webStoreOrders.id,after),eq(webStoreOrders.source,phase===1?'lock':'minhlong'),sql`${webStoreOrders.ghnOrderCode}<>''`,
      state.recheckWebTerminal===true?undefined:sql`lower(${webStoreOrders.ghnStatus}) not in ('delivered','returned','return_fail','cancel','damage','lost')`)).orderBy(asc(webStoreOrders.id)).limit(1);
  if (!rows.length) return { state: { ...state, phase: phase + 1, after: '', totals }, result: await withStockStatus(env,totals,registerIds), done: false };
  const row = rows[0]!; totals.checked++;
  try {
    const status = await ghnDetail(env,row.code,'registerName' in row ? row.registerName : phase===1?'CỬA HÀNG LOCKNLOCK CẦN THƠ':'Showroom Gốm Sứ Minh Long');
    const changed = 'registerName' in row ? await applyGhnStatus(env,row.id,status.status,status.observedAt,row.code,status.reportedAt) : await applyWebGhnStatus(env,row,status.status,status.observedAt,status.reportedAt);
    if (changed) totals.updated++;
  } catch (error) {
    if(error instanceof GhnProcessingError && error.observedChange)totals.updated++;
    totals.ok = false; totals.errorCount=(totals.errorCount??0)+1;
    // Keep actionable order references inside the authorized result; never log transport/DB payloads.
    if (totals.errors.length < 20) totals.errors.push({code:row.code,orderNo:row.orderNo,message:error instanceof AppError?error.message:'Lỗi kết nối GHN. Sẽ kiểm tra lại ở lượt đồng bộ sau.'});
  }
  return { state: { ...state, phase, after: row.id, totals }, result: await withStockStatus(env,totals,registerIds), done: false };
}

/** Lần đồng bộ gần nhất (theo tiến trình): bấm liên tục trong 60 giây trả kết quả cũ, không gọi GHN lại. */
const lastSync = new Map<string,number>();
const SYNC_GAP_MS = 60_000;

export function registerPosGhnSyncRoutes(router: Router<StaffEnv>) {
  router.post('/integrations/ghn/pos-lock/webhook', async c => {
    // Mã bí mật kiểm ở khu vực 'ghn-webhook' (auth-routes.ts), như webhook SePay / đơn web.
    const body = await readJson(c.req, 64_000);
    const orderCode = text(body.OrderCode ?? body.order_code, 100).toUpperCase();
    const status = text(body.Status ?? body.status, 100).toLowerCase();
    const shopId = text(body.ShopID ?? body.shop_id, 30);
    const observedAt=new Date().toISOString();
    const reportedAt = text(body.Time ?? body.updated_date ?? body.updated_at, 60);
    if (!orderCode) throw new AppError(400, 'Webhook GHN thiếu mã vận đơn hoặc trạng thái.');
    const ships = await c.env.db.select({ id: deliveries.id, snapshot: salesOrders.posSnapshot, tracked:deliveries.trackingStatus, status:deliveries.status, orderStatus:salesOrders.status }).from(deliveries)
      .innerJoin(salesOrders, eq(salesOrders.id, deliveries.orderId)).where(and(eq(deliveries.trackingCode, orderCode),sql`coalesce(nullif(${salesOrders.posSnapshot},'')::jsonb->'deliveryMethod'->>'method','ghn')='ghn'`)).limit(2);
    if (shopId && ships.length) {
      for (const ship of ships) {
        const snapshot = JSON.parse(ship.snapshot || '{}'), kind = posGhnKind(snapshot.register?.name);
        const expectedShopId = kind === 'lock' ? LOCK_GHN_SHOP_ID : (await posGhnAccount(c.env, snapshot.register?.name))?.shopId;
        if (!expectedShopId || shopId !== expectedShopId) throw new AppError(403, 'Webhook không thuộc đúng shop GHN của quầy.');
      }
    }

    const web = await c.env.db.select({ id: webStoreOrders.id, source: webStoreOrders.source, code:webStoreOrders.ghnOrderCode, status: webStoreOrders.status, ghnStatus: webStoreOrders.ghnStatus }).from(webStoreOrders)
      .where(eq(webStoreOrders.ghnOrderCode, orderCode)).limit(2);
    if (!shopId && ships.length + web.length > 1) throw new AppError(409, 'Cần ShopID để xác định vận đơn GHN.');
    if (shopId) for (const row of web) {
      // Đơn web Lock: shop GHN Lock; đơn web Minh Long: shop GHN Minh Long (vận đơn CRM tạo).
      const expected = row.source === 'minhlong' ? (await posGhnAccount(c.env, 'Showroom Gốm Sứ Minh Long'))?.shopId : LOCK_GHN_SHOP_ID;
      if (!expected || shopId !== expected) throw new AppError(403, 'Webhook đơn web không thuộc đúng shop GHN của website.');
    }
    if (!shopId)throw new AppError(400,'Webhook GHN thiếu ShopID.');
    if(text(body.Type ?? body.type).toLowerCase()!=='switch_status' || insufficientShipmentEvidence(body,status)){
      const stock=await currentStockBlocks(c.env,{waybill:orderCode,ids:web.map(row=>row.id)});
      const processingErrors=stock.blockedOrders.map(order=>order.message);
      for(const ship of ships)if(ship.tracked==='delivered' && !['delivered','cancelled'].includes(ship.status) && ship.orderStatus!=='cancelled')processingErrors.push('CRM chưa hoàn tất chứng từ giao hàng.');
      return json({ok:processingErrors.length===0,processingErrors,...stock,orderCode,updated:0,ignored:true,reason:'Chưa có bằng chứng thay đổi trạng thái toàn bộ vận đơn.'});
    }
    if(!status || !Number.isFinite(Date.parse(reportedAt)))throw new AppError(400,'Thời điểm sự kiện GHN không hợp lệ.');
    let updated=0;
    const processingErrors:string[]=[];
    async function applyObservation(work:()=>Promise<boolean>){
      try{if(await work())updated++;}
      catch(error){
        if(!(error instanceof GhnProcessingError))throw error;
        if(error.observedChange)updated++;
        processingErrors.push(error.message);
      }
    }
    for(const ship of ships)await applyObservation(()=>applyGhnStatus(c.env,ship.id,status,observedAt,orderCode,reportedAt,typeof body.Time==='string'));
    for(const row of web)await applyObservation(()=>applyWebGhnStatus(c.env,row,status,observedAt,reportedAt,typeof body.Time==='string'));
    const stock=await currentStockBlocks(c.env,{waybill:orderCode,ids:web.map(row=>row.id)});
    processingErrors.push(...stock.blockedOrders.map(order=>order.message));
    return json({ok:processingErrors.length===0,orderCode,status,updated,processingErrors,...stock});
  }, 'ghn-webhook');

  // Máy gọi (n8n / OpenClaw) bằng mã đồng bộ.
  router.post('/integrations/ghn/pos-lock/pull', async c => {
    const body=c.req.body?await readJson(c.req,2048):{};
    if(body.recheckWebTerminal!==undefined&&typeof body.recheckWebTerminal!=='boolean')throw new AppError(400,'recheckWebTerminal phải là boolean.');
    if(c.env.durableSyncJobs)return json(await withStockStatus(c.env,{checked:0,updated:0,errors:[],...await enqueueSyncJob(c.env.db,'ghn',{recheckWebTerminal:body.recheckWebTerminal===true},body.recheckWebTerminal===true?'ghn:terminal':'ghn')}));
    return json(await syncPosLockGhn(c.env,{recheckWebTerminal:body.recheckWebTerminal===true}));
  }, 'sapo-sync');
  /**
   * Đồng bộ trạng thái vận đơn GHN (shop Lock) ngay trong CRM: nhân viên bán hàng nhanh bấm "Đồng bộ GHN" hoặc mở Ship COD.
   * Giao xong → tự xuất kho, không tự ghi thu COD; hoàn / huỷ → chuyến giao "thất bại". Kiểm quyền ở máy chủ.
   */
  router.post('/pos/ghn/sync', async c => {
    posPermission((c.state.session as SessionState).member);
    if (!c.env.ghnToken && !c.env.ghnMlToken) throw new AppError(503, 'CRM chưa có token GHN (GHN_API_TOKEN / GHN_ML_API_TOKEN).', 'GHN_NOT_CONFIGURED');
    const now = Date.now();
    const registerIds = [...(await allowedPosRegisters(c)).ids].sort();
    const member = (c.state.session as SessionState).member;
    const key = 'ghn:pos:' + JSON.stringify([member.id, registerIds]);
    const empty = {checked:0, updated:0, errors:[]};
    if (c.env.durableSyncJobs) {
      if (registerIds.length) await enqueueSyncJob(c.env.db,'ghn',{registerIds},key);
      return json(await withStockStatus(c.env,{...empty, queued:!!registerIds.length, cached:false, syncedAt:new Date(now).toISOString()},registerIds));
    }
    for (const [id,at] of lastSync) if (now-at>=SYNC_GAP_MS) lastSync.delete(id);
    const previous = lastSync.get(key);
    if (previous !== undefined) return json(await withStockStatus(c.env,{...empty,cached:true,syncedAt:new Date(previous).toISOString()},registerIds));
    const result = await syncPosLockGhn(c.env,{registerIds});
    lastSync.set(key,now);
    return json({ ...result, cached: false, syncedAt: new Date(now).toISOString() });
  }, 'business');
}
/** Chỉ cho test: xoá bộ nhớ lần đồng bộ gần nhất. */
export const resetGhnSyncThrottle = () => { lastSync.clear(); };
