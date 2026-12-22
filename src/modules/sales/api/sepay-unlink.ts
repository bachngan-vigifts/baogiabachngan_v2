import {and,eq,isNotNull,isNull,sql} from 'drizzle-orm';
import {sepayTransactions as bank} from '../../integrations/schema.ts';
import {customerPayments as payments,salesOrders as orders,salesContracts as contracts} from '../schema.ts';
import {sepayAllocationBatches as batches,sepayPaymentAllocations as lines} from '../sepay-allocation-schema.ts';
import {detailedSepay} from './sepay-allocation-store.ts';
import {creditUnclaimed,providerMatches} from './sepay-credit-guard.ts';
import type {CashDb} from './cash-store.ts';
import {parseSepayPayment,sepayPaidDate} from '../../integrations/domain/sepay-payment.ts';

import {bankTimeValid,proofInstant} from './pos-credit-time.ts';
import {bankCode,posAccount,qrBankEvidence} from './pos-bank-destination.ts';
import {sepayManualAccountApproved} from './sepay-manual-account.ts';
import {sepayEntityMap,sepayHolderEntity} from '../domain/sepay-entities.ts';
import {posRegisters as registers} from '../pos-schema.ts';
import type {StaffEnv} from '../../staff/api/auth-routes.ts';

type Credit=typeof bank.$inferSelect;
type Config=Pick<StaffEnv,'sepayReceiptAccounts'>;

function originalCredit(e:Credit){
  if(!providerMatches(e)||!bankTimeValid(e))return false;
  try {
    const raw=JSON.parse(e.payload);
    const parsed=parseSepayPayment(raw);
    if(![raw.id,raw.transactionId,raw.transaction_id].some(v=>String(v)===e.providerId) ||
       parsed.providerId!==e.providerId || parsed.amount!==e.amount ||
       parsed.content!==e.content || parsed.accountNumber!==e.accountNumber)return false;
    if(raw.source==='sepay_api'){
      const row=raw.sepayApi;
      const amount=(v:unknown)=>/^\d+(?:\.0+)?$/.test(String(v))?Number(v):NaN;
      if(String(row.id)!==e.providerId || amount(row.amount_in)!==e.amount ||
         amount(row.amount_out)!==0 || row.transaction_content?.trim()!==e.content)return false;
    }
    return true;
  }catch{return false;}
}

// The two official CRM accounts use ACB (see orderPaymentQr). Other accounts
// need an active register. An allow-list alone cannot prove bank or ownership.
async function verifiedDestination(db:CashDb,env:Config,e:Credit,quoteType:string,lock:boolean){
  const evidence=qrBankEvidence(e.payload,e.accountNumber);
  const account=posAccount(e.accountNumber);
  if(!account || !evidence?.complete || !evidence.code)return false;
  const contractQuery=db.select({no:contracts.contractNo,entity:contracts.legalEntity})
    .from(contracts).where(eq(contracts.orderId,e.orderId!));
  const [contract]=await (lock?contractQuery.for('share'):contractQuery);
  const entity=contract?.entity ?? (quoteType==='VIGIFTS'?'VG':['HRC','B2B'].includes(quoteType)?'BN':null);
  if(entity!=='VG' && entity!=='BN')return false;
  const owner=entity==='VG'?'vigifts':'bach-ngan';
  const standard=sepayEntityMap([]).get(account);
  if(standard && (standard!==owner || evidence.code!=='ACB'))return false;
  const query=db.select({number:registers.bankAccount,name:registers.bankAccountName,
    code:registers.bankCode,active:registers.active}).from(registers)
    .where(sql`regexp_replace(${registers.bankAccount},'[^0-9]','','g')=${account}`);
  const matches=await (lock?query.for('share'):query);
  if(matches.some(r=>posAccount(r.number)!==account || bankCode(r.code)!==evidence.code ||
      sepayHolderEntity(r.name)!==owner))return false;
  if((matches.length || !standard) && !matches.some(r=>r.active))return false;
  return sepayManualAccountApproved(db,env,account,contract?.no);
}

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
  return originalCredit(e) && proofInstant(p.createdAt)<=cancelled && cancelled<=Date.now()
    && p.voidedBy?.trim() && p.voidReason.trim().length>=3
    && p.reference==='SEPAY:'+e.providerId && p.requestKey==='sepay:'+e.providerId
    && p.paidAt===sepayPaidDate(e.transactionAt)
    && await verifiedDestination(db,env,e,link.quoteType,lock) ? link : null;
}
