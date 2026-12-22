import {and,eq,isNotNull,isNull,sql} from 'drizzle-orm';
import {sepayTransactions as bank} from '../../integrations/schema.ts';
import {customerPayments as payments,salesOrders as orders} from '../schema.ts';
import {sepayAllocationBatches as batches} from '../sepay-allocation-schema.ts';
import {detailedSepay} from './sepay-allocation-store.ts';
import {creditUnclaimed,providerMatches} from './sepay-credit-guard.ts';
import type {CashDb} from './cash-store.ts';
import {sepayPaidDate} from '../../integrations/domain/sepay-payment.ts';

// Only a direct, system-issued receipt with intact evidence can be detached.
// Missing receipts and unrelated manual transfers require separate investigation.
export async function voidedSepayLink(db:CashDb,id:string,lock=false){
  const query=db.select({event:bank,receipt:payments,orderNo:orders.orderNo})
    .from(bank).innerJoin(orders,eq(orders.id,bank.orderId))
    .innerJoin(payments,eq(payments.id,bank.paymentId))
    .where(and(eq(bank.id,id),eq(bank.transferType,'in'),eq(bank.status,'matched'),
      isNull(bank.webOrderId),eq(orders.channel,'crm'),isNull(payments.shiftId),
      eq(payments.orderId,orders.id),eq(payments.method,'transfer'),eq(payments.amount,bank.amount),
      eq(payments.paymentSource,'sepay_auto'),isNotNull(payments.voidedAt),
      sql`not ${detailedSepay(bank.id)}`,creditUnclaimed(),
      sql`not exists(select 1 from ${batches} where ${batches.transactionId}=${bank.id})`,
      sql`not exists(select 1 from ${bank} b where b.payment_id=${payments.id} and b.id<>${bank.id})`));
  const [link]=await (lock?query.for('update'):query);
  if(!link)return null;
  const {event:e,receipt:p}=link;
  return e.amount>0 && providerMatches(e) && p.voidedAt && p.voidedBy && p.voidReason.trim()
    && p.reference==='SEPAY:'+e.providerId && p.requestKey==='sepay:'+e.providerId
    && p.paidAt===sepayPaidDate(e.transactionAt) ? link : null;
}
