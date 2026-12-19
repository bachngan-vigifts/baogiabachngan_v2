import { creditUnclaimed, qrReviewHints } from './pos-qr-recovery.ts';
import { bankDestination, matchesAccount, posAccount } from './pos-bank-destination.ts';
import type { posRegisters } from '../pos-schema.ts';
import { and, desc, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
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
type ReceiptFlow = 'counter-deposit' | 'legacy';
function accountFor(value:string, flow:ReceiptFlow) {
  if (flow === 'counter-deposit') return posAccount(value);
  // Existing COD and paid-in-full sales use the stored SePay account.
  // Historical records may have no gateway metadata. Never infer one.
  const account=value.replace(/\s+/g,'');
  return /^[A-Za-z0-9]{4,100}$/.test(account) ? account : '';
}
function eligible(account: string, amount: number, now: string, flow:ReceiptFlow) {
  const since = new Date(Date.parse(now) - windowDays * 86400000).toISOString();
  return and(creditUnclaimed(),eq(bank.transferType,'in'), eq(bank.amount,amount),
    flow === 'counter-deposit' ? matchesAccount(bank.accountNumber,account)
      : sql`regexp_replace(${bank.accountNumber}, '[[:space:]]', '', 'g') = ${account}`,
    inArray(bank.status,['unmatched','review']), isNull(bank.orderId), isNull(bank.webOrderId), isNull(bank.paymentId),
    gte(bank.transactionAt,since), lte(bank.transactionAt,now),
    sql`not exists(select 1 from ${states} where ${states.transactionId}=${bank.id})`);
}
const timestampOk = (s: string) => /^\d{4}-\d{2}-\d{2}T.*Z$/.test(s) && Number.isFinite(Date.parse(s));
export async function posSepayDepositCandidates(db: CashDb, counter: typeof posRegisters.$inferSelect, amount: number, now: string, flow: ReceiptFlow, reviewShift?:string) {
  const account = accountFor(counter.bankAccount,flow);
  if (!account || !Number.isSafeInteger(amount) || amount < 1) return {candidates:[]};
  const rows = await db.select({id:bank.id, amount:bank.amount, transactionAt:bank.transactionAt, content:bank.content, payload:bank.payload})
    .from(bank).where(eligible(account,amount,now,flow)).orderBy(desc(bank.transactionAt),desc(bank.id)).limit(100);
  const destination=flow === 'counter-deposit' ? await bankDestination(db,counter) : undefined;
  const candidates=rows.filter(r => (flow === 'legacy' || destination?.(r.payload)) && timestampOk(r.transactionAt) && posDepositMemoAllowed(r.content)).slice(0,20)
    .map(r => ({id:r.id,amount:r.amount,transactionAt:r.transactionAt, content:r.content.slice(0,240), accountLast4:account.slice(-4)}));
  const qrHints=reviewShift ? await qrReviewHints(db,counter,reviewShift,rows.filter(r=>timestampOk(r.transactionAt))) : [];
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

export async function requirePosSepayDeposit(db: CashDb, id: string, counter: typeof posRegisters.$inferSelect, amount: number, now: string, flow: ReceiptFlow) {
  const account = accountFor(counter.bankAccount,flow);
  const [r] = account ? await db.select({id:bank.id, transactionAt:bank.transactionAt, content:bank.content, payload:bank.payload})
    .from(bank).where(and(eq(bank.id,id),eligible(account,amount,now,flow))).limit(1) : [];
  const destination=flow === 'counter-deposit' ? await bankDestination(db,counter) : undefined;
  if (!r || (flow !== 'legacy' && !destination?.(r.payload)) || !timestampOk(r.transactionAt) || !posDepositMemoAllowed(r.content))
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

export async function linkPosSepayDeposit(db: CashDb, actorId: string, event: {id: string; transactionAt: string}, orderId: string, paymentId: string, date: string, now: string, reason: string, source: 'pos-cod-checkout' | 'pos-counter-checkout' | 'pos-counter-deposit' = 'pos-cod-checkout') {
  await db.update(bank).set({status:'matched',orderId,paymentId,matchMethod:'manual',matchedOrderAt:now,reason}).where(eq(bank.id,event.id));
  await cashAudit(db,actorId,'sepay.confirm','sepay_transaction',event.id,
    {orderId,paymentId,receiptLinked:true,method:'manual',source,reason,receiptDate:date,bankDate:sepayPaidDate(event.transactionAt)});
}
