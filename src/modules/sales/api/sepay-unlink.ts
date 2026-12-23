import {and,eq,isNotNull,isNull,sql} from 'drizzle-orm';
import {sepayTransactions as bank} from '../../integrations/schema.ts';
import {customerPayments as payments,salesOrders as orders,salesContracts as contracts} from '../schema.ts';
import {sepayAllocationBatches as batches,sepayPaymentAllocations as lines} from '../sepay-allocation-schema.ts';
import {detailedSepay} from './sepay-allocation-store.ts';
import {creditUnclaimed} from './sepay-credit-guard.ts';
import type {CashDb} from './cash-store.ts';
import {sepayPaidDate} from '../../integrations/domain/sepay-payment.ts';

import {proofInstant} from './pos-credit-time.ts';
import {allocationSource,matchesCrmTarget} from './sepay-allocation-source.ts';
import type {StaffEnv} from '../../staff/api/auth-routes.ts';

type Config=Pick<StaffEnv,'sepayReceiptAccounts'>;

// Only a direct, system-issued receipt with intact evidence can be detached.
// Missing receipts and unrelated manual transfers require separate investigation.
export async function voidedSepayLink(db:CashDb,env:Config,id:string,lock=false){
  const query=db.select({event:bank,receipt:payments,orderNo:orders.orderNo,quoteType:orders.quoteType})
    .from(bank).innerJoin(orders,eq(orders.id,bank.orderId))
    .innerJoin(payments,eq(payments.id,bank.paymentId))
    .where(and(eq(bank.id,id),eq(bank.transferType,'in'),eq(bank.status,'matched'),
      isNull(bank.webOrderId),eq(orders.channel,'crm'),isNull(payments.shiftId),
      eq(payments.orderId,orders.id),eq(payments.method,'transfer'),eq(payments.amount,bank.amount),
      eq(payments.paymentSource,'sepay_auto'),isNotNull(payments.voidedAt),
      sql`not ${detailedSepay(bank.id)}`,creditUnclaimed(),
      sql`not exists(select 1 from ${lines} where ${lines.voidedAt} is null
        and (${lines.paymentId}=${payments.id} or ${lines.feePaymentId}=${payments.id}))`,
      sql`not exists(select 1 from ${batches} where ${batches.transactionId}=${bank.id})`,
      sql`not exists(select 1 from ${bank} b where b.payment_id=${payments.id} and b.id<>${bank.id})`));
  const [link]=await (lock?query.for('update'):query);
  if(!link)return null;
  const {event:e,receipt:p}=link;
  const cancelled=proofInstant(p.voidedAt);
  const source=await allocationSource(db,env,e,lock);
  if(!source)return null;
  const contractQuery=db.select({no:contracts.contractNo,entity:contracts.legalEntity})
    .from(contracts).where(eq(contracts.orderId,p.orderId));
  const [contract]=await (lock?contractQuery.for('share'):contractQuery);
  return matchesCrmTarget(source,link.quoteType,contract) && proofInstant(p.createdAt)<=cancelled && cancelled<=Date.now()
    && p.voidedBy?.trim() && p.voidReason.trim().length>=3
    && p.reference==='SEPAY:'+e.providerId && p.requestKey==='sepay:'+e.providerId
    && p.paidAt===sepayPaidDate(e.transactionAt)
    ? {...link,source} : null;
}
