import {creditUnclaimed,priorReceipt,matchesStore} from './sepay-credit-guard.ts';
import {hasDetailedSepay} from './sepay-allocation-store.ts';
import {posRegisters,webStoreOrders} from '../pos-schema.ts';
import {notifySepayBankMovements} from './sepay-bank-notifications.ts';
import { and, eq, gte, inArray, isNull, sql } from 'drizzle-orm';
import { confirmPulledQrCredit, holdConflictingDestination } from './pos-qr-credit.ts';
import { AppError } from '../../../core/errors.ts';
import { json, readJson, type Router } from '../../../core/http/router.ts';
import type { StaffEnv, SessionState } from '../../staff/api/auth-routes.ts';
import { sepayTransactions as bank } from '../../integrations/schema.ts';
import { readSepayDay } from '../../integrations/api/sepay-read.ts';
import { sepayPosIntent,canViewSepay,canViewSepayDebits } from '../domain/sepay-page.ts';
import { vietnamDate } from '../domain/sales.ts';
import { cashAudit } from './cash-store.ts';

import {webQrReferences,decideWebSepay,saveWebSepay} from './sepay-web-store.ts';
import {retryNearbySepay} from './sepay-nearby-retry.ts';

/**
 * SePay không gọi webhook QR POS: giao dịch tải về (2 ngày gần nhất) có mã QR POS được xác nhận như webhook,
 * để quầy tự mở thanh toán trong vòng một chu kỳ tải. Khoản không đủ điều kiện để quản lý đối soát.
 */
async function confirmPulledPosQrs(env: StaffEnv) {
  const since = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const rows = await env.db.select({ id: bank.id }).from(bank).where(and(eq(bank.transferType, 'in'),
    inArray(bank.status, ['unmatched', 'review']), isNull(bank.orderId), isNull(bank.paymentId), isNull(bank.webOrderId),
    gte(bank.receivedAt, since), sql`regexp_replace(upper(${bank.content}),'[^A-Z0-9]','','g') like '%POS%'`)).limit(50);
  let confirmed = 0;
  for (const r of rows) if (await confirmPulledQrCredit(env.db, r.id)) confirmed++;
  return confirmed;
}

export async function pullSepayToday(env: StaffEnv, actorId: string) {
  const day = vietnamDate(new Date((env.nowSec?.() ?? Date.now()/1000)*1000)).iso;
  const result = await readSepayDay(env.sepayApiToken || '', day, env.sepayApiFetch,!!env.sepayDebitImportEnabled);
  const debits=env.sepayDebitImportEnabled?result.debits:[];
  const {notificationProviders,...totals} = await env.db.transaction(async tx => {
    // All writers use the same provider-ID locks. Sort batch locks before any row read.
    const ids = [...new Set([...result.payments,...debits].map(p => p.providerId))].sort();
    if (ids.length) await tx.execute(sql`select pg_advisory_xact_lock(hashtext('sepay:' || id)) from (select jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb) as id order by id) keys`);
    const existing = ids.length ? await tx.select().from(bank).where(inArray(bank.providerId, ids)).for("update") : [];
    const known = new Map(existing.map(p => [p.providerId, p]));
    const at = new Date().toISOString(), additions: (typeof bank.$inferInsert)[] = [];
    let duplicate = 0;
    for (const p of result.payments) {
      const old = known.get(p.providerId);
      if (old) {
        if(old.transferType==='in' && old.content===p.content && sepayPosIntent(p.content) &&
           !webQrReferences(p.content).length && await holdConflictingDestination(tx,old,p.payload,'pull')){
          duplicate++;
          continue;
        }
        if (old.transferType !== p.transferType || old.amount !== p.amount || old.accountNumber !== p.accountNumber || old.content !== p.content || old.transactionAt !== p.transactionAt)
          throw new AppError(409, 'ID SePay đã có nhưng số tiền, tài khoản, nội dung hoặc thời điểm khác. Chưa nhập đợt này; cần đối soát.');
        duplicate++;
        if (!old.paymentId && !old.orderId && old.status !== 'matched') {
          if(await hasDetailedSepay(tx,old.id))continue;
          const decision=await decideWebSepay(tx,p);
          if(!decision || (old.webOrderId && old.webOrderId!==decision.webOrderId))continue;
          const [free]=await tx.select({id:bank.id}).from(bank).where(and(eq(bank.id,old.id),creditUnclaimed()));
          if(!free)continue;
          if(decision.webOrderId){
            const [target]=await tx.select({reg:posRegisters}).from(webStoreOrders)
              .innerJoin(posRegisters,eq(webStoreOrders.registerId,posRegisters.id)).where(eq(webStoreOrders.id,decision.webOrderId));
            if(!target || !await matchesStore(tx,target.reg,old))continue;
          }
          await saveWebSepay(tx,p,decision,old,actorId);
        }
        continue;
      }
      const row = { id: crypto.randomUUID(), providerId: p.providerId, transferType: p.transferType,
        amount: p.amount, accountNumber: p.accountNumber, transactionAt: p.transactionAt, content: p.content,
        payload: p.payload, status: 'review' as const, reason: 'Đã tải từ API SePay; chờ đối soát, chưa ghi thu.',
        orderId: null, paymentId: null, webOrderId:null,matchMethod:'reference' as const,matchedOrderAt:null, receivedAt: at };
      const decision=await decideWebSepay(tx,p);
      if(decision && !await priorReceipt(tx,p.providerId)){
        // Flush this special target immediately so another provider ID in this batch sees the proof.
        await saveWebSepay(tx,p,decision,undefined,actorId);
        known.set(p.providerId,{...row,...decision,webOrderId:decision.webOrderId});
      }else{additions.push(row);known.set(p.providerId,row);}

    }
    for(const p of debits){
      const old=known.get(p.providerId);
      if(old){if(old.transferType!=='out'||old.amount!==p.amount||old.accountNumber!==p.accountNumber||old.content!==p.content||old.transactionAt!==p.transactionAt)throw new AppError(409,'ID SePay đã có với nội dung khác; cần đối soát.');continue;}
      const row={id:crypto.randomUUID(),...p,status:'review' as const,reason:'Tiền ra ngân hàng; chỉ theo dõi, không ghi thu.',receivedAt:at};
      additions.push(row);known.set(p.providerId,{...row,orderId:null,paymentId:null,webOrderId:null,matchMethod:'reference',matchedOrderAt:null});
    }
    if (additions.length) await tx.insert(bank).values(additions);
    await cashAudit(tx, actorId, 'sepay.pull-today', 'sepay_import', day,
      { day, read: result.read, imported: result.payments.length-duplicate, duplicate, outgoing: result.outgoing });
    return { imported: result.payments.length-duplicate, duplicate, notificationProviders:ids.filter(id=>!existing.some(p=>p.providerId===id)) };
  });
  await notifySepayBankMovements(env,notificationProviders);
  const nearby=await retryNearbySepay(env);
  const qrConfirmed=await confirmPulledPosQrs(env);
  return { day, read: result.read, outgoing: result.outgoing, ...totals, receiptsCreated: 0, ...(nearby.matched?{nearbyMatched:nearby.matched}:{}), ...(qrConfirmed?{qrConfirmed}:{}) };
}

export function registerSepayReadRoutes(router: Router<StaffEnv>) {
  router.post('/sepay/pull-today', async c => {
    const actor = (c.state.session as SessionState).member;
    if (!canViewSepay(actor)) throw new AppError(403, 'Chức vụ của bạn chưa được cấp quyền Thanh toán SePay.');
    const body = await readJson(c.req, 1000);
    if (Object.keys(body).length) throw new AppError(400, 'Thao tác chỉ lấy giao dịch hôm nay; không nhận token hoặc ngày từ trình duyệt.');
    const result=await pullSepayToday(c.env,actor.id);
    if(canViewSepayDebits(actor))return json(result);
    const {outgoing:_privateCount,...visible}=result;return json({...visible,read:result.imported+result.duplicate});
  }, 'business');
  // Existing server scheduler authentication; employee cookies cannot invoke this route.
  router.post('/integrations/sepay/pull', async c => {
    const body = await readJson(c.req, 1000);
    if (Object.keys(body).length) throw new AppError(400, 'Đồng bộ tự động không nhận ngày hoặc token trong nội dung.');
    return json(await pullSepayToday(c.env, 'integration:sepay'));
  }, 'sapo-sync');
}
