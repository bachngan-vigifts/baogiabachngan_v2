import {matchesStore} from './sepay-credit-guard.ts';
import {sepayPosIntent} from '../domain/sepay-page.ts';
import { customerRefundMemo } from '../domain/refund-bank-memo.ts';
import { assertDebitAvailable, debitAvailability, refundEvidenceMode } from './refund-debit-evidence.ts';
import { and, eq, desc, sql, isNull } from 'drizzle-orm';
import { AppError } from '../../../core/errors.ts';
import { json, readJson, type Router, type RouteContext } from '../../../core/http/router.ts';
import type { SessionState, StaffEnv } from '../../staff/api/auth-routes.ts';
import { sepayTransactions as bank } from '../../integrations/schema.ts';
import { posRegisters, webStoreOrders } from '../pos-schema.ts';
import { sepayWebRefunds as refunds } from '../sepay-refund-schema.ts';
import { canViewSepayDebits } from '../domain/sepay-page.ts';
import { sepayEntityMap } from '../domain/sepay-entities.ts';
import { cashAudit, type CashDb } from './cash-store.ts';
import { assertSepayReconcileAccess, sepayWebOrderScope } from './sepay-reconcile-access.ts';
import { hasDetailedSepay } from './sepay-allocation-store.ts';

type Context = RouteContext<StaffEnv>;
const unavailable = () => new AppError(409, 'Chưa đủ chứng từ để đối soát khoản hoàn này.');
export async function webRefundSchemaReady(db: CashDb) {
  return await refundEvidenceMode(db)==='active';
}
async function source(db: CashDb, c: Context, lock: boolean, receiptId=c.params.id!) {
  const member = (c.state.session as SessionState).member;
  assertSepayReconcileAccess(member);
  if (!canViewSepayDebits(member)) throw new AppError(403, 'Cần quyền xem tiền ra.');
  if (!await webRefundSchemaReady(db)) throw new AppError(503,'Chưa có cấu trúc dữ liệu đối soát hoàn web.','WEB_REFUND_SCHEMA_REQUIRED');
  const query = db.select().from(bank).where(and(eq(bank.id,receiptId), eq(bank.transferType,'in')));
  const [receipt] = await (lock ? query.for('update') : query);
  if (!receipt?.webOrderId || receipt.status !== 'matched' || receipt.paymentId || receipt.orderId) throw unavailable();
  const [order] = await db.select({ reg:posRegisters, orderNo:webStoreOrders.orderNo, account: posRegisters.bankAccount, currency: webStoreOrders.currency })
    .from(webStoreOrders).innerJoin(posRegisters,eq(posRegisters.id,webStoreOrders.registerId))
    .where(and(eq(webStoreOrders.id,receipt.webOrderId),sepayWebOrderScope(member)));
  const registers = await db.select({accountNumber:posRegisters.bankAccount,accountName:posRegisters.bankAccountName}).from(posRegisters);
  const company = sepayEntityMap(registers).get(receipt.accountNumber);
  if (!order || order.currency !== 'VND' || order.account.replace(/\s+/g,'') !== receipt.accountNumber ||
      !company || company === 'unassigned' || !Number.isSafeInteger(receipt.amount) || receipt.amount <= 0) throw unavailable();
  if(lock && (sepayPosIntent(receipt.content)||!await matchesStore(db,order.reg,receipt)))throw unavailable();
  return { reg:order.reg,receipt, orderNo:order.orderNo, webOrderId: receipt.webOrderId, member };
}
async function history(db: CashDb, receiptId: string) {
  return db.select({id:refunds.id,amount:refunds.amount, providerId:bank.providerId, createdAt:refunds.createdAt, reason:refunds.reason})
    .from(refunds).innerJoin(bank,eq(bank.id,refunds.debitId)).where(and(eq(refunds.receiptId,receiptId),isNull(refunds.voidedAt))).orderBy(desc(refunds.createdAt));
}
async function candidate(db: CashDb, provider: string, receipt: typeof bank.$inferSelect, orderNo:string, lock: boolean) {
  const missingEvidence=()=>new AppError(409,'Cần sao kê tiền ra hợp lệ ghi hoàn khách hoặc hoàn đơn kèm đúng mã đơn web. Hãy đối chiếu chứng từ riêng khi thiếu căn cứ.');
  if (!provider || provider.length > 200) throw missingEvidence();
  const query = db.select().from(bank).where(and(eq(bank.providerId,provider),eq(bank.transferType,'out'),eq(bank.accountNumber,receipt.accountNumber)));
  const [row] = await (lock ? query.for('update') : query);
  const receivedAt=Date.parse(receipt.transactionAt), refundedAt=Date.parse(row?.transactionAt ?? '');
  if (!row || !customerRefundMemo(row.content,orderNo) || row.status === 'matched' ||
      row.webOrderId || row.orderId || row.paymentId || !Number.isSafeInteger(row.amount) || row.amount <= 0 ||
      !Number.isFinite(receivedAt) || !Number.isFinite(refundedAt) || refundedAt < receivedAt || await hasDetailedSepay(db,row.id)) throw missingEvidence();
  return row;
}
export function registerSepayWebRefunds(router: Router<StaffEnv>) {
  const path = '/sepay/transactions/:id/web-refunds';
  router.get('/refund-evidence/readiness',async c=>json({version:1,mode:await refundEvidenceMode(c.env.db)}),'business');
  router.post('/sepay/transactions/:id/refund-evidence-review', async c => {
    const member = (c.state.session as SessionState).member;
    if (member.role !== 'manager') throw new AppError(403,'Cần Manager đối chiếu chứng từ gốc.');
    const b = await readJson(c.req,4000);
    const evidence = typeof b.evidence === 'string' ? b.evidence.trim() : '';
    const decision = b.decision;
    if (b.confirmed !== true || !evidence || evidence.length > 500 || !['available','already_used'].includes(String(decision)))
      throw new AppError(400,'Cần kết luận và căn cứ đối chiếu sổ hoàn cũ cho riêng giao dịch này.');
    return json(await c.env.db.transaction(async tx => {
      if (typeof b.receiptId!=='string' || typeof b.providerId!=='string') throw unavailable();
      const {reg,receipt,orderNo}=await source(tx,c,true,b.receiptId);
      const debit=await candidate(tx,b.providerId,receipt,orderNo,true);
      if(!await matchesStore(tx,reg,debit))throw unavailable();
      if (debit.id!==c.params.id) throw unavailable();
      const [previous] = await tx.select({decision:sql<string>`decision`,evidence:sql<string>`evidence`,by:sql<string>`reviewed_by`})
        .from(sql`refund_debit_reviews`).where(sql`debit_id=${debit.id}`);
      if (previous) {
        if (previous.by===member.id && previous.evidence===evidence && previous.decision===decision) return {replayed:true};
        throw unavailable();
      }
      const links=await history(tx,receipt.id);
      if (debit.amount>receipt.amount-links.reduce((sum,r)=>sum+r.amount,0) ||
          await debitAvailability(tx,debit.id)!=='review') throw unavailable();
      await tx.execute(sql`insert into refund_debit_reviews(debit_id,decision,evidence,reviewed_by)
        values(${debit.id},${decision},${evidence},${member.id})`);
      await cashAudit(tx,member.id,'sepay.review-refund-evidence','sepay_transaction',debit.id,{decision,evidence});
      return {replayed:false};
    }));
  },'business');
  router.get(path,async c => {
    const {reg,receipt,member,orderNo} = await source(c.env.db,c,false);
    const links = await history(c.env.db,receipt.id);
    const remaining = receipt.amount - links.reduce((sum,r) => sum+r.amount,0);
    const provider = c.url.searchParams.get('provider');
    if (provider === null) return json({links,remaining,canVoid:member.role==='manager'});
    const row = await candidate(c.env.db,provider,receipt,orderNo,false);
    const [used] = await c.env.db.select({id:refunds.debitId}).from(refunds).where(and(eq(refunds.debitId,row.id),isNull(refunds.voidedAt)));
    if (used || row.amount > remaining || sepayPosIntent(receipt.content) || !await matchesStore(c.env.db,reg,receipt) || !await matchesStore(c.env.db,reg,row)) throw unavailable();
    const availability=await debitAvailability(c.env.db,row.id);
    if (availability==='review' && member.role==='manager' && c.url.searchParams.get('review')==='1')
      return json({reviewRequired:true,debitId:row.id,reason:'Còn phiếu hoàn chuyển khoản cũ chưa phân loại. Đối chiếu chứng từ gốc cho riêng giao dịch này.'});
    if (availability!=='available') throw unavailable();
    return json({providerId:row.providerId,amount:row.amount,content:row.content,transactionAt:row.transactionAt});
  },'business');
  router.post(path+'/:linkId/void', async c => {
    const b = await readJson(c.req,4000);
    const reason = typeof b.reason === 'string' ? b.reason.trim() : '';
    if (!reason || reason.length > 500) throw new AppError(400,'Cần lý do gỡ liên kết.');
    return json(await c.env.db.transaction(async tx => {
      const {member, receipt} = await source(tx,c,true);
      if (member.role !== 'manager') throw new AppError(403,'Chỉ Manager được gỡ liên kết.');
      const [link] = await tx.select().from(refunds).where(and(eq(refunds.id,c.params.linkId!),eq(refunds.receiptId,receipt.id))).for('update');
      if (!link) throw unavailable();
      if (link.voidedAt) {
        if (link.voidedBy === member.id && link.voidReason === reason) return {replayed:true};
        throw unavailable();
      }
      await tx.update(refunds).set({voidedBy:member.id,voidedAt:new Date().toISOString(),voidReason:reason}).where(eq(refunds.id,link.id));
      await cashAudit(tx,member.id,'sepay.unlink-web-refund','sepay_transaction',receipt.id,{linkId:link.id,debitId:link.debitId,amount:link.amount,reason});
      return {replayed:false};
    }));
  },'business');
  router.post(path,async c => {
    const b = await readJson(c.req,4000);
    const providerId = b.providerId;
    const linkId = typeof b.linkId === 'string' ? b.linkId : '';
    if (!/^[a-f0-9-]{36}$/i.test(linkId)) throw new AppError(400,'Thiếu mã thao tác.');
    const reason = typeof b.reason === 'string' ? b.reason.trim() : '';
    if (b.confirmed !== true || !reason || reason.length > 500 || typeof providerId !== 'string')
      throw new AppError(400,'Cần xác nhận chứng từ và nhập lý do.');
    return json(await c.env.db.transaction(async tx => {
      const {reg,receipt,webOrderId,member,orderNo} = await source(tx,c,true);
      const debit = await candidate(tx,providerId,receipt,orderNo,true);
      if (!await matchesStore(tx,reg,debit) || b.amount !== debit.amount || b.webOrderId !== webOrderId) throw unavailable();
      const [request] = await tx.select().from(refunds).where(eq(refunds.id,linkId));
      if (request) {
        if (request.receiptId === receipt.id && request.debitId === debit.id && request.reason === reason && request.createdBy === member.id) return {replayed:true};
        throw unavailable();
      }
      const [prior] = await tx.select().from(refunds).where(and(eq(refunds.debitId,debit.id),isNull(refunds.voidedAt)));
      if (prior) throw unavailable();
      await assertDebitAvailable(tx,debit.id);
      const linked = await history(tx,receipt.id);
      if (linked.reduce((sum,r) => sum+r.amount,0) + debit.amount > receipt.amount) throw unavailable();
      await tx.insert(refunds).values({id:linkId,receiptId:receipt.id,debitId:debit.id,webOrderId,amount:debit.amount,
        createdBy:member.id,createdAt:new Date().toISOString(),reason});
      await cashAudit(tx,member.id,'sepay.link-web-refund','sepay_transaction',receipt.id,{debitId:debit.id,webOrderId,amount:debit.amount,reason});
      return {replayed:false};
    }));
  },'business');
}
