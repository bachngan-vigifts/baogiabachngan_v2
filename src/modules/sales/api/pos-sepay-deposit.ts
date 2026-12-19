import {bankTimeValid,requireCreditTime,proofInstant} from './pos-credit-time.ts';
import {creditUnclaimed,providerMatches} from './sepay-credit-guard.ts';
import { qrReviewHints } from './pos-qr-recovery.ts';
import { bankDestination, matchesAccount, posAccount } from './pos-bank-destination.ts';
import type { posRegisters } from '../pos-schema.ts';
import { and, desc, eq, gte, inArray, isNull, sql } from 'drizzle-orm';
import { AppError } from '../../../core/errors.ts';
import { sepayTransactions as bank } from '../../integrations/schema.ts';
import { sepayPaidDate } from '../../integrations/domain/sepay-payment.ts';
import { normalizePosReference } from '../domain/pos-qr-reference.ts';
import { sepayPosIntent } from '../domain/sepay-page.ts';
import { sepayPosReceiptSources } from '../domain/sepay-pos-receipt.ts';
import { posShifts } from '../pos-schema.ts';
import { customerPayments } from '../schema.ts';
import { sepayPaymentAllocations, sepayReconciliationStates as states } from '../sepay-allocation-schema.ts';
import { cashAudit, type CashDb } from './cash-store.ts';
import { webQrReferences } from './sepay-web-store.ts';

type Selection = { id: string; reason: string };
const windowDays = 14;

/** Manual bank evidence only. Never divert a POS/web QR, an order reference or GHN remittance. */
export function posDepositMemoAllowed(content: string) {
  return !sepayPosIntent(content) && !webQrReferences(content).length &&
    !/GIAOHANGNHANH|\bGHN\b/i.test(content.normalize('NFD').replace(/\p{M}/gu,'').replace(/[^A-Z0-9]+/gi,' ')) &&
    !/GIAOHANGNHANH|(?:DH|HDKT|HKT|BG|POS|CRM|WEB)[A-Z0-9]*\d/.test(normalizePosReference(content));
}
export function posSepayDepositSelection(raw: unknown, enabled: boolean): Selection | null {
  if (raw === undefined) return null;
  if (!enabled || !raw || typeof raw !== 'object') throw new AppError(400, 'Chỉ chọn tiền SePay cho thu trước COD hoặc bán tại quầy bằng chuyển khoản, không dùng cùng QR.');
  const x = raw as Record<string, unknown>;
  const id = typeof x.id === 'string' ? x.id.trim() : '';
  const reason = typeof x.reason === 'string' ? x.reason.trim() : '';
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id) || reason.length < 10 || reason.length > 500 || x.confirmed !== true)
    throw new AppError(400, 'Chọn đúng khoản thu SePay, xác nhận đối chiếu và ghi lý do 10–500 ký tự.');
  return { id, reason };
}
function eligible(account: string, amount: number, now: string) {
  const since = new Date(Date.parse(now) - windowDays * 86400000).toISOString();
  return and(creditUnclaimed(),eq(bank.transferType,'in'), eq(bank.amount,amount),
    matchesAccount(bank.accountNumber,account),
    inArray(bank.status,['unmatched','review']), isNull(bank.orderId), isNull(bank.webOrderId), isNull(bank.paymentId),
    sql`case when ${bank.transactionAt} ~ '(Z|[+-][0-9]{2}:[0-9]{2})$' and pg_input_is_valid(${bank.transactionAt},'timestamptz')
      then ${bank.transactionAt}::timestamptz between ${since}::timestamptz and ${now}::timestamptz else false end`,
    sql`not exists(select 1 from ${states} where ${states.transactionId}=${bank.id})`);
}
export async function posSepayDepositCandidates(db: CashDb, counter: typeof posRegisters.$inferSelect, amount: number, now: string, reviewShift?:string) {
  const account = posAccount(counter.bankAccount);
  if (!account || !Number.isSafeInteger(amount) || amount < 1) return {candidates:[]};
  const rows = await db.select({id:bank.id, amount:bank.amount, transactionAt:bank.transactionAt, content:bank.content, providerId:bank.providerId,accountNumber:bank.accountNumber,payload:bank.payload})
    .from(bank).where(eligible(account,amount,now)).orderBy(desc(bank.transactionAt),desc(bank.id)).limit(100);
  const destination=await bankDestination(db,counter);
  const candidates=rows.filter(r => (providerMatches(r) && destination?.(r.payload)) && bankTimeValid(r) && posDepositMemoAllowed(r.content)).slice(0,20)
    .map(r => ({id:r.id,amount:r.amount,transactionAt:r.transactionAt, content:r.content.slice(0,240), accountLast4:account.slice(-4)}));
  const qrHints=reviewShift ? await qrReviewHints(db,counter,reviewShift,rows.filter(r=>Number.isFinite(proofInstant(r.transactionAt)))) : [];
  return qrHints.length ? {candidates,qrHints} : {candidates};
}

/** Same provider → row → cash lock order as detailed SePay allocations. */
export async function lockPosSepayDeposit(db: CashDb, id: string, expected?:string) {
  const [hint] = await db.select({providerId:bank.providerId}).from(bank).where(eq(bank.id,id)).limit(1);
  if (!hint || !hint.providerId.trim() || (expected!==undefined && expected!==hint.providerId)) throw new AppError(409, 'Không tìm thấy khoản thu SePay đã chọn.');
  await db.execute(sql`select pg_advisory_xact_lock(hashtext(${'sepay:'+hint.providerId}))`);
  const [locked]=await db.select({providerId:bank.providerId}).from(bank).where(eq(bank.id,id)).for('update');
  if(locked?.providerId!==hint.providerId)throw new AppError(409,'Mã SePay vừa đổi. Kiểm tra lại giao dịch.');
}

export async function requirePosSepayDeposit(db: CashDb, id: string, counter: typeof posRegisters.$inferSelect, amount: number, now: string) {
  const account = posAccount(counter.bankAccount);
  const [r] = account ? await db.select({id:bank.id, amount:bank.amount, transferType:bank.transferType, transactionAt:bank.transactionAt, content:bank.content, providerId:bank.providerId,accountNumber:bank.accountNumber,payload:bank.payload})
    .from(bank).where(and(eq(bank.id,id),eligible(account,amount,now))).limit(1) : [];
  const destination=await bankDestination(db,counter);
  if(r)requireCreditTime(r);
  if (!r || (!providerMatches(r) || !destination?.(r.payload)) || !posDepositMemoAllowed(r.content))
    throw new AppError(409, 'Khoản SePay không còn đủ điều kiện: kiểm tra số tiền, tài khoản quầy hoặc giao dịch đã gắn. Chưa ghi thu.');
  // A manually recorded receipt may have no bank link yet. Prefer linking it in SePay
  // over writing another receipt, even though matching amount alone is not proof of identity.
  const [possibleReceipt]=await db.select({id:customerPayments.id}).from(customerPayments)
    .innerJoin(posShifts,eq(posShifts.id,customerPayments.shiftId))
    .where(and(eq(posShifts.registerId,counter.id),eq(customerPayments.amount,amount),eq(customerPayments.method,'transfer'),
      isNull(customerPayments.voidedAt),gte(customerPayments.paidAt,sepayPaidDate(r.transactionAt)),
      inArray(customerPayments.paymentSource,sepayPosReceiptSources),
      sql`not exists(select 1 from ${bank} where ${bank.paymentId}=${customerPayments.id})`,
      sql`not exists(select 1 from ${sepayPaymentAllocations} where ${sepayPaymentAllocations.paymentId}=${customerPayments.id} and ${sepayPaymentAllocations.voidedAt} is null)`)).limit(1);
  if(possibleReceipt)throw new AppError(409,'Có phiếu thu cùng số tiền chưa gắn SePay tại quầy. Vào Thanh toán SePay để đối chiếu phiếu đã có, không ghi thêm.');
  return r;
}

export async function linkPosSepayDeposit(db: CashDb, actorId: string, event: {id: string; transactionAt: string}, orderId: string, paymentId: string, date: string, now: string, reason: string, source: 'pos-qr' | 'pos-cod-checkout' | 'pos-counter-checkout' | 'pos-counter-deposit' = 'pos-cod-checkout') {
  const [linked]=await db.update(bank).set({status:'matched',orderId,paymentId,matchMethod:source==='pos-qr'?'reference':'manual',matchedOrderAt:now,reason}).where(and(
    eq(bank.id,event.id),eq(bank.transferType,'in'),inArray(bank.status,['unmatched','review']),
    isNull(bank.orderId),isNull(bank.webOrderId),isNull(bank.paymentId),creditUnclaimed(),
    sql`not exists(select 1 from ${states} where ${states.transactionId}=${bank.id})`)).returning({id:bank.id});
  if(!linked)throw new AppError(409,'Khoản SePay đã có chứng từ. Chưa ghi thu.');
  await cashAudit(db,actorId,'sepay.confirm','sepay_transaction',event.id,
    {orderId,paymentId,receiptLinked:true,method:source==='pos-qr'?'reference':'manual',source,reason,receiptDate:date,bankAt:event.transactionAt,recordedAt:now,bankDate:sepayPaidDate(event.transactionAt)});
}
