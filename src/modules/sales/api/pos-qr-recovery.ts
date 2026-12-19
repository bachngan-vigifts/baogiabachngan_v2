import { bankDestination, matchesAccount, posAccount } from './pos-bank-destination.ts';
import { posOrderPrefixFor } from './pos-number.ts';
import { sepayInvoiceCandidates } from '../../integrations/domain/sepay-payment.ts';
import { and, inArray, eq, isNull, ne, sql } from 'drizzle-orm';
import { AppError } from '../../../core/errors.ts';
import { sepayTransactions as bank } from '../../integrations/schema.ts';
import { sepayPaidDate } from '../../integrations/domain/sepay-payment.ts';
import { normalizePosReference, posQrOrderNumbers, reservedPosOrderNo } from '../domain/pos-qr-reference.ts';
import { vietnamDate } from '../domain/sales.ts';
import { posPaymentRequests as requests, posRegisters, posShifts } from '../pos-schema.ts';
import {sepayWebRefunds as refunds} from '../sepay-refund-schema.ts';
import {cashCollections} from '../cash-collection-schema.ts';
import {stockMoves} from "../../inventory/schema.ts";
import { customerPayments, salesOrders } from '../schema.ts';
import { sepayReconciliationStates } from '../sepay-allocation-schema.ts';
import type { CashDb } from './cash-store.ts';

export type Recovery = { id:string; providerId:string; qrId:string; orderNo:string; shiftId:string };
const blocked = () => new AppError(409,'Chưa đủ chứng cứ duy nhất cho QR này. Kiểm tra ca, giao dịch, đơn và phiếu thu trước khi tiếp tục.');

// This predicate is also checked after locking the bank row and cash ledger.
// A stale unmatched flag does not release a receipt, allocation or refund.
export const creditUnclaimed = () => sql`
  ${bank.providerId} ~ '^[A-Za-z0-9_.-]{1,190}$'
  and not exists (select 1 from ${refunds} where ${refunds.receiptId}=${bank.id} and ${refunds.voidedAt} is null)
  and not exists (select 1 from ${customerPayments} where ${customerPayments.voidedAt} is null
    and (upper(trim(${customerPayments.reference}))=upper('SEPAY:' || ${bank.providerId})
      or ${customerPayments.requestKey}='sepay:' || ${bank.providerId}))
  and not exists (select 1 from ${cashCollections} where ${cashCollections.status}='held'
    and upper(trim(${cashCollections.reference}))=upper('SEPAY:' || ${bank.providerId}))`;

// A normal confirmed QR can reach checkout without the manager picker. Never use
// this path to bypass a credit already claimed elsewhere. A webhook can precede
// ingestion of its bank event, so absence of an event retains the live QR flow.
export async function checkConfirmedQr(db:CashDb,cart:string) {
  const no=reservedPosOrderNo(cart);
  if(!no)return;
  const ref=normalizePosReference(no);
  const rows=await db.select({id:bank.id,content:bank.content}).from(bank).where(and(
    eq(bank.transferType,'in'),sql`position(${ref} in regexp_replace(upper(${bank.content}), '[^A-Z0-9]', '', 'g'))>0`
  )).limit(2);
  if(!rows.length)return;
  if(rows.length!==1 || !onlyIssuedReference(rows[0]!.content,no))throw blocked();
  // cashLock already held. Fail rather than wait on another provider writer.
  try {
    const [locked]=await db.select({id:bank.id}).from(bank).where(eq(bank.id,rows[0]!.id)).for('update',{noWait:true});
    if(!locked)throw blocked();
  } catch {throw blocked();}
  const [free]=await db.select({id:bank.id}).from(bank).where(and(eq(bank.id,rows[0]!.id),
    eq(bank.content,rows[0]!.content),eq(bank.transferType,'in'),isNull(bank.orderId),isNull(bank.paymentId),
    isNull(bank.webOrderId),eq(bank.status,'unmatched'),creditUnclaimed(),
    sql`not exists(select 1 from ${sepayReconciliationStates} where ${sepayReconciliationStates.transactionId}=${bank.id})`));
  if(!free)throw blocked();
}

// Match a whole issued reference. A bank may wrap it in punctuation, reference
// numbers and sender details, or strip the separators inside the POS number.
function onlyIssuedReference(content:string, orderNo:string) {
  const parts=orderNo.split('_');
  if (!/^POS_(LOCK|ML)_\d{3,}_\d{8}$/.test(orderNo)) return false;
  const pattern=new RegExp('(?:^|[^A-Z0-9_/-])'+parts.join('[ _-]*')+'(?=$|[^A-Z0-9_/-])','gi');
  const hits=content.match(pattern);
  if (hits?.length!==1 || sepayInvoiceCandidates(content).length) return false;
  const rest=content.replace(pattern,' ').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[đĐ]/g,'D').toUpperCase();
  return !/(?:^|[^A-Z0-9])(?:POS|GHN|GIAO\s*HANG\s*NHANH|HDKT|HKT|(?:WEB|DH|CRM|BG|HD|INV)[ _./-]*[A-Z]*[ _./-]*\d)/.test(rest);
}

// Read again inside checkout after locking the provider, cash ledger and shift.
export async function qrEvidence(db:CashDb, shiftId:string, orderNo:string, selection?:{registerId:string}) {
  const rows=await db.select({qr:requests,shift:posShifts,register:posRegisters}).from(requests)
    .innerJoin(posShifts,eq(posShifts.id,requests.shiftId))
    .innerJoin(posRegisters,eq(posRegisters.id,posShifts.registerId))
    .where(sql`${requests.cart}::jsonb->>'reservedOrderNo'=${orderNo}`).limit(2);
  const row=rows[0];
  if(rows.length!==1 || !row || (selection ? row.register.id!==selection.registerId : row.shift.id!==shiftId))throw blocked();
  const {qr,shift,register}=row;
  const cart=JSON.parse(qr.cart), today=vietnamDate().iso;
  const account=posAccount(register.bankAccount);
  // Only an explicit checkout in a verified current shift can claim a prior credit.
  // The existing recovery route still requires the original open shift today.
  const prior=!!selection && shift.id!==shiftId;
  if(prior && (!shift.closedAt || !shift.reportSnapshot))throw blocked();
  if((!prior && (shift.closedAt || shift.businessDate!==today)) || !register.active ||
    reservedPosOrderNo(qr.cart)!==orderNo || cart.registerId!==register.id || cart.shiftId!==shift.id ||
    cart.exchangeAllocationId || cart.codDepositAmount!==undefined || !account ||
    posAccount(cart.qrBank?.bankAccount)!==account || cart.qrBank?.bankCode!==register.bankCode)throw blocked();

  if(cart.qrBank.bankAccountName!==register.bankAccountName ||
    orderNo.split('_').slice(0,2).join('_')!==await posOrderPrefixFor(db,register))throw blocked();
  const matchesDestination=await bankDestination(db,register);
  if(!matchesDestination)throw blocked();
  const credits=await db.select().from(bank).where(and(eq(bank.transferType,'in'),
    matchesAccount(bank.accountNumber,account),eq(bank.amount,qr.amount),
    sql`${bank.transactionAt} >= ${qr.createdAt} and ${bank.transactionAt} <= ${qr.expiresAt}`,
    sql`position(${normalizePosReference(orderNo)} in regexp_replace(upper(${bank.content}), '[^A-Z0-9]', '', 'g'))>0`)).limit(2);
  const credit=credits[0];
  if(!credit || credits.length!==1 || credit.status!=='unmatched' || credit.orderId || credit.paymentId ||
    credit.webOrderId || !Number.isFinite(Date.parse(credit.transactionAt)) || Date.parse(credit.transactionAt)>Date.now() ||
    sepayPaidDate(credit.transactionAt)!==shift.businessDate)throw blocked();
  if(selection) {
    const stamp=Date.parse(credit.transactionAt);
    if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(credit.transactionAt) ||
      !(Date.parse(qr.createdAt)<=stamp && stamp<=Date.parse(qr.expiresAt)) || stamp<Date.now()-14*86400000 ||
      (prior && !(stamp<=Date.parse(shift.closedAt!))) || !cart.customerId ||
      orderNo.split('_')[3]!==shift.businessDate.split('-').reverse().join(''))throw blocked();
    const [duplicate]=await db.select({id:bank.id}).from(bank).where(and(ne(bank.id,credit.id),
      eq(bank.transferType,'in'),matchesAccount(bank.accountNumber,account),
      sql`${bank.transactionAt} >= ${qr.createdAt} and position(${normalizePosReference(orderNo)} in regexp_replace(upper(${bank.content}), '[^A-Z0-9]', '', 'g'))>0`)).limit(1);
    const [alternative]=await db.select({id:salesOrders.id}).from(salesOrders).where(and(
      eq(salesOrders.customerId,cart.customerId),eq(salesOrders.total,qr.amount),
      sql`${salesOrders.orderDate} >= ${shift.businessDate}`)).limit(1);
    const [movement]=await db.select({id:stockMoves.id}).from(stockMoves).where(sql`
      ${stockMoves.refNo}=${orderNo} or ${stockMoves.refId}=${qr.id}`).limit(1);
    const [paid]=await db.select({id:customerPayments.id}).from(customerPayments)
      .leftJoin(posShifts,eq(posShifts.id,customerPayments.shiftId))
      .where(and(eq(customerPayments.amount,qr.amount),isNull(customerPayments.voidedAt),
        sql`${customerPayments.paidAt} >= ${shift.businessDate} and
          (${posShifts.registerId}=${register.id} or ${customerPayments.customerId}=${cart.customerId})`)).limit(1);
    if(duplicate || alternative || movement || paid)throw blocked();
  }
  if(!matchesDestination(credit.payload) || !onlyIssuedReference(credit.content,orderNo))throw blocked();
  const [free]=await db.select({id:bank.id}).from(bank).where(and(eq(bank.id,credit.id),
    eq(bank.providerId,credit.providerId),creditUnclaimed()));
  if(!free)throw blocked();
  const [state]=await db.select({id:sepayReconciliationStates.transactionId}).from(sepayReconciliationStates)
    .where(eq(sepayReconciliationStates.transactionId,credit.id)).limit(1);
  const [other]=await db.select({id:requests.id}).from(requests).where(and(eq(requests.shiftId,shift.id),
    eq(requests.fingerprint,qr.fingerprint),ne(requests.id,qr.id),sql`${requests.confirmedAt} is not null`)).limit(1);
  const [order]=await db.select({id:salesOrders.id}).from(salesOrders).where(sql`${salesOrders.orderNo}=${orderNo}
    or ${salesOrders.posPaymentRequestId}=${qr.id} or (${salesOrders.shiftId}=${shift.id} and ${salesOrders.total}=${qr.amount}
    and ${salesOrders.customerId}=${cart.customerId})`).limit(1);
  const [receipt]=await db.select({id:customerPayments.id}).from(customerPayments)
    .innerJoin(posShifts,eq(posShifts.id,customerPayments.shiftId)).where(and(eq(posShifts.registerId,register.id),
      eq(customerPayments.amount,qr.amount),eq(customerPayments.paidAt,today),isNull(customerPayments.voidedAt))).limit(1);
  if(state || other || order || receipt)throw blocked();
  return {cart,qr,credit,register,account};
}

// Routing hints only. Never pass a bank ID or allow selecting a QR as manual money.
export async function qrReviewHints(db:CashDb, register:typeof posRegisters.$inferSelect, shiftId:string,
  rows:{content:string;payload:string;amount:number;transactionAt:string}[]) {
  const refs=rows.flatMap(row=>{
    const [no]=posQrOrderNumbers(normalizePosReference(row.content));
    return no && onlyIssuedReference(row.content,no) ? [{no,row}] : [];
  });
  if(!refs.length)return [];
  const matches=await bankDestination(db,register);
  if(!matches)return [];
  const numbers=refs.filter(x=>matches(x.row.payload)).map(x=>x.no);
  if(!numbers.length)return [];
  const found=await db.select({qr:requests,closed:posShifts.closedAt,date:posShifts.businessDate}).from(requests)
    .innerJoin(posShifts,eq(posShifts.id,requests.shiftId))
    .where(and(eq(posShifts.registerId,register.id),inArray(sql<string>`${requests.cart}::jsonb->>'reservedOrderNo'`,numbers),
      sql`not exists(select 1 from ${salesOrders} where ${salesOrders.posPaymentRequestId}=${requests.id}
        or ${salesOrders.orderNo}=${requests.cart}::jsonb->>'reservedOrderNo')`)).limit(101);
  if(found.length>100)return [];
  return found.flatMap(({qr,closed,date})=>{
    const orderNo=reservedPosOrderNo(qr.cart);
    const list=refs.filter(x=>x.no===orderNo);
    const credit=list[0]?.row,cart=JSON.parse(qr.cart);
    if(!orderNo || list.length!==1 || !credit || !matches(credit.payload) || qr.amount!==credit.amount ||
       cart.registerId!==register.id || cart.shiftId!==qr.shiftId || cart.qrBank?.bankCode!==register.bankCode ||
       posAccount(cart.qrBank?.bankAccount)!==posAccount(register.bankAccount) ||
       cart.qrBank.bankAccountName!==register.bankAccountName || cart.exchangeAllocationId || cart.codDepositAmount!==undefined)return [];
    const sameShift=!closed && qr.shiftId===shiftId && date===vietnamDate().iso;
    const inTime=credit.transactionAt>=qr.createdAt && credit.transactionAt<=qr.expiresAt;
    return [{orderNo,reason:!sameShift?'other-shift':!inTime?'outside-window':qr.confirmedAt?'confirmed':'review'}];
  }).slice(0,10);
}
