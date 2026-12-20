import {proofInstant} from './pos-credit-time.ts';
import {sha256Hex} from '../../staff/domain/session.ts';
import { and, eq, sql, type SQL } from 'drizzle-orm';
import { AppError } from '../../../core/errors.ts';
import { sepayTransactions as bank } from '../../integrations/schema.ts';
import { sepayWebRefunds as refunds } from '../sepay-refund-schema.ts';
import { cashCollections } from '../cash-collection-schema.ts';
import { customerPayments } from '../schema.ts';
import { posRegisters } from '../pos-schema.ts';
import { bankDestination, posAccount } from './pos-bank-destination.ts';
import type { CashDb } from './cash-store.ts';

// This predicate is also checked after locking the bank row and cash ledger.
// A stale unmatched flag does not release a receipt, allocation or refund.
export const creditUnclaimed = () => sql`
  ${bank.providerId} ~ '^[A-Za-z0-9_.-]{1,190}$'
  and not exists (select 1 from ${refunds} where ${refunds.receiptId}=${bank.id} and ${refunds.voidedAt} is null)
  and ${noReceipt(sql`${bank.providerId}`)}`;

export const noReceipt=(provider:SQL)=>sql`not exists (select 1 from ${customerPayments} where ${customerPayments.voidedAt} is null
    and (upper(trim(${customerPayments.reference}))=upper('SEPAY:' || ${provider})
      or ${customerPayments.requestKey}='sepay:' || ${provider}))
  and not exists (select 1 from ${cashCollections} where ${cashCollections.status}='held'
    and upper(trim(${cashCollections.reference}))=upper('SEPAY:' || ${provider}))`;


export const conflict = () => new AppError(409,'Chưa xác minh được nguồn hoặc khoản SePay đã có chứng từ. Kiểm tra lại trước khi ghi thu.');
export async function assertUnclaimed(db:CashDb,id:string,provider:string){
  const [free]=await db.select({id:bank.id}).from(bank).where(and(eq(bank.id,id),eq(bank.providerId,provider),creditUnclaimed()));
  if(!free)throw conflict();
}
type Source = Pick<typeof bank.$inferSelect,'providerId'|'payload'|'accountNumber'> &
  Partial<Pick<typeof bank.$inferSelect,'amount'|'content'|'transferType'>>;
export function providerMatches(e:Source){
  try {
    const raw=JSON.parse(e.payload);
    if(e.amount!==undefined && raw.transferAmount!==undefined && Number(raw.transferAmount)!==e.amount)return false;
    if(e.content!==undefined && raw.content!==undefined && String(raw.content).trim()!==e.content)return false;
    if(e.transferType!==undefined && raw.transferType!==undefined && raw.transferType!==e.transferType)return false;
    return /^[A-Za-z0-9_.-]{1,190}$/.test(e.providerId) &&
      [raw.id,raw.transactionId,raw.transaction_id,raw.sepayApi?.id].every(id=>id===undefined||String(id)===e.providerId);
  }catch{return false;}
}
export async function matchesStore(db:CashDb,reg:typeof posRegisters.$inferSelect,e:Source){
  return reg.active && providerMatches(e) && posAccount(reg.bankAccount)===posAccount(e.accountNumber)
    && !!(await bankDestination(db,reg))?.(e.payload);
}

// A CRM-only account retains its own allow-list. When it is shared with POS,
// an account number alone cannot identify the receiving bank or company.
export async function sharedSource(db:CashDb,e:Source){
  if(!providerMatches(e))return false;
  const regs=(await db.select().from(posRegisters)).filter(r=>posAccount(r.bankAccount)===posAccount(e.accountNumber));
  if(!regs.length)return true;
  for(const reg of regs)if(await matchesStore(db,reg,e))return true;
  return false;
}

type Credit=typeof bank.$inferSelect;
export function qrBinding(e:Credit){
  return {id:e.id,providerId:e.providerId,transactionAt:e.transactionAt,contentHash:sha256Hex(e.content)};
}
export function sameBinding(ref:ReturnType<typeof qrBinding>,e:Credit){
  return ref.id===e.id && ref.providerId===e.providerId && proofInstant(ref.transactionAt)===proofInstant(e.transactionAt) &&
    ref.contentHash===sha256Hex(e.content);
}
// API imports used review for unassigned rows. No other review reason is eligible.
export function pendingQr(e:Credit){
  if(e.status==='unmatched')return true;
  try {
    return e.status==='review' && e.reason==='Đã tải từ API SePay; chờ đối soát, chưa ghi thu.' &&
      JSON.parse(e.payload).source==='sepay_api';
  }catch{return false;}
}
export async function priorReceipt(db:CashDb,provider:string){
  const [check]=await db.select({ok:noReceipt(sql`${provider}::text`)}).from(sql`(values(1)) as seed(n)`);
  return !check?.ok;
}
