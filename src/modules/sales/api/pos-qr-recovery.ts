import { and, eq, isNull, ne, sql } from 'drizzle-orm';
import { AppError } from '../../../core/errors.ts';
import { sepayTransactions as bank } from '../../integrations/schema.ts';
import { sepayPaidDate } from '../../integrations/domain/sepay-payment.ts';
import { normalizePosReference, posQrOrderNumbers, reservedPosOrderNo } from '../domain/pos-qr-reference.ts';
import { vietnamDate } from '../domain/sales.ts';
import { posPaymentRequests as requests, posRegisters, posShifts } from '../pos-schema.ts';
import { customerPayments, salesOrders } from '../schema.ts';
import { sepayReconciliationStates } from '../sepay-allocation-schema.ts';
import type { CashDb } from './cash-store.ts';

export type Recovery = { id:string; qrId:string; orderNo:string; shiftId:string };
const blocked = () => new AppError(409,'Chưa đủ chứng cứ duy nhất cho QR này. Kiểm tra ca, giao dịch, đơn và phiếu thu trước khi tiếp tục.');

// Read again inside checkout after locking the provider, cash ledger and shift.
export async function qrEvidence(db:CashDb, shiftId:string, orderNo:string) {
  const rows=await db.select({qr:requests,shift:posShifts,register:posRegisters}).from(requests)
    .innerJoin(posShifts,eq(posShifts.id,requests.shiftId))
    .innerJoin(posRegisters,eq(posRegisters.id,posShifts.registerId))
    .where(sql`${requests.cart}::jsonb->>'reservedOrderNo'=${orderNo}`).limit(2);
  const row=rows[0];
  if(rows.length!==1 || !row || row.shift.id!==shiftId)throw blocked();
  const {qr,shift,register}=row;
  const cart=JSON.parse(qr.cart), today=vietnamDate().iso;
  if(shift.closedAt || shift.businessDate!==today || !register.active || qr.confirmedAt ||
    reservedPosOrderNo(qr.cart)!==orderNo || cart.registerId!==register.id || cart.shiftId!==shift.id ||
    cart.exchangeAllocationId || cart.codDepositAmount!==undefined || !register.bankAccount ||
    cart.qrBank?.bankAccount!==register.bankAccount || cart.qrBank?.bankCode!==register.bankCode)throw blocked();

  const credits=await db.select().from(bank).where(and(eq(bank.transferType,'in'),
    eq(bank.accountNumber,register.bankAccount),eq(bank.amount,qr.amount),
    sql`${bank.transactionAt} >= ${qr.createdAt} and ${bank.transactionAt} <= ${qr.expiresAt}`,
    sql`position(${normalizePosReference(orderNo)} in regexp_replace(upper(${bank.content}), '[^A-Z0-9]', '', 'g'))>0`)).limit(2);
  const credit=credits[0];
  if(!credit || credits.length!==1 || credit.status!=='unmatched' || credit.orderId || credit.paymentId ||
    credit.webOrderId || !Number.isFinite(Date.parse(credit.transactionAt)) || Date.parse(credit.transactionAt)>Date.now() ||
    sepayPaidDate(credit.transactionAt)!==today)throw blocked();
  const memo=normalizePosReference(credit.content);
  if(posQrOrderNumbers(memo)[0]!==orderNo || memo.split('POS').length!==2 ||
    /GHN|GIAOHANGNHANH|(?:WEB|HDKT|DH|CRM|BG)\d/.test(memo))throw blocked();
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
  return {cart,qr,credit,register};
}
