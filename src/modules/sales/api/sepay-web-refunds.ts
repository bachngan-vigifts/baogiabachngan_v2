import { and, eq, desc } from 'drizzle-orm';
import { AppError } from '../../../core/errors.ts';
import { json, readJson, type Router, type RouteContext } from '../../../core/http/router.ts';
import type { SessionState, StaffEnv } from '../../staff/api/auth-routes.ts';
import { sepayTransactions as bank } from '../../integrations/schema.ts';
import { posRegisters, webStoreOrders } from '../pos-schema.ts';
import { sepayWebRefunds as refunds } from '../sepay-refund-schema.ts';
import { canViewSepayDebits, isPayrollTransfer } from '../domain/sepay-page.ts';
import { sepayEntityMap } from '../domain/sepay-entities.ts';
import { cashAudit, type CashDb } from './cash-store.ts';
import { assertSepayReconcileAccess, sepayWebOrderScope } from './sepay-reconcile-access.ts';
import { hasDetailedSepay } from './sepay-allocation-store.ts';

type Context = RouteContext<StaffEnv>;
const unavailable = () => new AppError(409, 'Chưa đủ chứng từ để đối soát khoản hoàn này.');
async function source(db: CashDb, c: Context, lock: boolean) {
  const member = (c.state.session as SessionState).member;
  assertSepayReconcileAccess(member);
  if (!canViewSepayDebits(member)) throw new AppError(403, 'Cần quyền xem tiền ra.');
  const query = db.select().from(bank).where(and(eq(bank.id,c.params.id!), eq(bank.transferType,'in')));
  const [receipt] = await (lock ? query.for('update') : query);
  if (!receipt?.webOrderId || receipt.status !== 'matched' || receipt.paymentId || receipt.orderId) throw unavailable();
  const [order] = await db.select({ account: posRegisters.bankAccount, currency: webStoreOrders.currency })
    .from(webStoreOrders).innerJoin(posRegisters,eq(posRegisters.id,webStoreOrders.registerId))
    .where(and(eq(webStoreOrders.id,receipt.webOrderId),sepayWebOrderScope(member)));
  const registers = await db.select({accountNumber:posRegisters.bankAccount,accountName:posRegisters.bankAccountName}).from(posRegisters);
  const company = sepayEntityMap(registers).get(receipt.accountNumber);
  if (!order || order.currency !== 'VND' || order.account.replace(/\s+/g,'') !== receipt.accountNumber ||
      !company || company === 'unassigned' || !Number.isSafeInteger(receipt.amount) || receipt.amount <= 0) throw unavailable();
  return { receipt, webOrderId: receipt.webOrderId, member };
}
async function history(db: CashDb, receiptId: string) {
  return db.select({amount:refunds.amount, providerId:bank.providerId, createdAt:refunds.createdAt, reason:refunds.reason})
    .from(refunds).innerJoin(bank,eq(bank.id,refunds.debitId)).where(eq(refunds.receiptId,receiptId)).orderBy(desc(refunds.createdAt));
}
async function candidate(db: CashDb, provider: string, receipt: typeof bank.$inferSelect, lock: boolean) {
  if (!provider || provider.length > 200) throw unavailable();
  const query = db.select().from(bank).where(and(eq(bank.providerId,provider),eq(bank.transferType,'out'),eq(bank.accountNumber,receipt.accountNumber)));
  const [row] = await (lock ? query.for('update') : query);
  if (!row || !row.content.trim() || isPayrollTransfer(row.content) || row.status === 'matched' ||
      row.webOrderId || row.orderId || row.paymentId || !Number.isSafeInteger(row.amount) || row.amount <= 0 ||
      Date.parse(row.transactionAt) < Date.parse(receipt.transactionAt) || await hasDetailedSepay(db,row.id)) throw unavailable();
  return row;
}
export function registerSepayWebRefunds(router: Router<StaffEnv>) {
  const path = '/sepay/transactions/:id/web-refunds';
  router.get(path,async c => {
    const {receipt} = await source(c.env.db,c,false);
    const links = await history(c.env.db,receipt.id);
    const remaining = receipt.amount - links.reduce((sum,r) => sum+r.amount,0);
    const provider = c.url.searchParams.get('provider');
    if (provider === null) return json({links,remaining});
    const row = await candidate(c.env.db,provider,receipt,false);
    const [used] = await c.env.db.select({id:refunds.debitId}).from(refunds).where(eq(refunds.debitId,row.id));
    if (used || row.amount > remaining) throw unavailable();
    return json({providerId:row.providerId,amount:row.amount,content:row.content,transactionAt:row.transactionAt});
  },'business');
  router.post(path,async c => {
    const b = await readJson(c.req,4000);
    const providerId = b.providerId;
    const reason = typeof b.reason === 'string' ? b.reason.trim() : '';
    if (b.confirmed !== true || !reason || reason.length > 500 || typeof providerId !== 'string')
      throw new AppError(400,'Cần xác nhận chứng từ và nhập lý do.');
    return json(await c.env.db.transaction(async tx => {
      const {receipt,webOrderId,member} = await source(tx,c,true);
      const debit = await candidate(tx,providerId,receipt,true);
      if (b.amount !== debit.amount || b.webOrderId !== webOrderId) throw unavailable();
      const [prior] = await tx.select().from(refunds).where(eq(refunds.debitId,debit.id));
      if (prior) {
        if (prior.receiptId === receipt.id && prior.reason === reason && prior.createdBy === member.id) return {replayed:true};
        throw unavailable();
      }
      const linked = await history(tx,receipt.id);
      if (linked.reduce((sum,r) => sum+r.amount,0) + debit.amount > receipt.amount) throw unavailable();
      await tx.insert(refunds).values({receiptId:receipt.id,debitId:debit.id,webOrderId,amount:debit.amount,
        createdBy:member.id,createdAt:new Date().toISOString(),reason});
      await cashAudit(tx,member.id,'sepay.link-web-refund','sepay_transaction',receipt.id,{debitId:debit.id,webOrderId,amount:debit.amount,reason});
      return {replayed:false};
    }));
  },'business');
}
