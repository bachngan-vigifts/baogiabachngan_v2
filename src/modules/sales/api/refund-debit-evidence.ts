import {bankDestination} from './pos-bank-destination.ts';
import {providerMatches} from './sepay-credit-guard.ts';
import { salesOrders } from '../schema.ts';
import { customerRefundMemo } from '../domain/refund-bank-memo.ts';
import { and, desc, eq, isNull, ne, sql } from 'drizzle-orm';
import { AppError } from '../../../core/errors.ts';
import { sepayTransactions as bank } from '../../integrations/schema.ts';
import { canViewSepayDebits, canReconcileSepay, PAYROLL_TRANSFER_PATTERN } from '../domain/sepay-page.ts';
import { foldSql } from '../../../core/text/fold.ts';
import { detailedSepay, hasDetailedSepay } from './sepay-allocation-store.ts';
import { posRegisters } from '../pos-schema.ts';
import type { CashDb, CashMember } from './cash-store.ts';
import { sepayEntityMap } from '../domain/sepay-entities.ts';

export async function debitAvailability(db: CashDb, debit: string) {
  const [state] = await db.select({
    claimed:sql<boolean>`exists(select from refund_debit_claims where debit_id=${debit})`,
    decision:sql<string|null>`(select decision from refund_debit_reviews where debit_id=${debit})`,
    legacy:sql<boolean>`exists(select from pos_refunds where method='transfer' and evidence_kind is null and voided_at is null)`,
  }).from(sql`(select 1) probe`);
  if (!state || state.claimed || state.decision==='already_used') return 'used';
  return state.legacy && !state.decision ? 'review' : 'available';
}
export async function assertDebitAvailable(db: CashDb, debit: string) {
  if (await debitAvailability(db,debit)!=='available') throw new AppError(409,'Chứng từ đã dùng hoặc cần Manager đối chiếu phiếu cũ.');
}
export async function refundEvidenceMode(db: CashDb) {
  const [schema] = await db.select({present:sql<boolean>`to_regclass('public.refund_evidence_rollout') is not null
    and to_regclass('public.refund_debit_claims') is not null and to_regclass('public.refund_debit_reviews') is not null
    and to_regclass('public.uq_sepay_web_refund_active') is not null and
    exists(select from pg_trigger where tgrelid=to_regclass('public.sepay_web_refunds') and tgname='web_refund_claim' and tgenabled in ('O','A'))
    and exists(select from pg_trigger where tgrelid=to_regclass('public.pos_refunds') and tgname='pos_refund_claim' and tgenabled in ('O','A'))`}).from(sql`(select 1) probe`);
  if (!schema?.present) return 'unavailable';
  const [row] = await db.select({active:sql<boolean>`active`}).from(sql`refund_evidence_rollout`).where(sql`version=1`);
  return row ? (row.active ? 'active' : 'legacy') : 'unavailable';
}
async function scopedAccount(db:CashDb, drawer:string, register?:string|null, warehouse?:string|null) {
  const rows=await db.select({reg:posRegisters,id:posRegisters.id,drawer:posRegisters.cashDrawerId,warehouse:posRegisters.warehouseId,active:posRegisters.active,
    accountNumber:posRegisters.bankAccount,accountName:posRegisters.bankAccountName}).from(posRegisters);
  const inScope=rows.filter(r=>r.active && r.drawer===drawer && (!register || r.id===register) && (!warehouse || r.warehouse===warehouse));
  const accounts=new Set(inScope.map(r=>r.accountNumber.replace(/\s+/g,'')));
  if (accounts.size!==1) return null;
  const [account]=accounts, entity=sepayEntityMap(rows).get(account!);
  // Bank movements carry an account, not a register ID. A shared account cannot identify a single counter.
  if (rows.some(r=>r.accountNumber.replace(/\s+/g,'')===account && !inScope.includes(r))) return null;
  if(!entity || entity==='unassigned' || inScope.length!==1)return null;
  const matches=await bankDestination(db,inScope[0]!.reg);
  return matches?{number:account!,matches}:null;
}
// SePay ingestion stores the bank's ICT instant as ISO UTC. Compare instants, including
// legacy ISO values with an explicit offset, independently of the DB session timezone.
const evidenceInstant = sql`case when ${bank.transactionAt} ~ '(Z|[+-][0-9]{2}:[0-9]{2})$'
    and pg_input_is_valid(${bank.transactionAt}, 'timestamptz') then ${bank.transactionAt}::timestamptz end`;
function evidenceWindow(nowSec?: () => number) {
  const end = nowSec ? nowSec() * 1000 : Date.now();
  const start = new Date(end - 14 * 86400000).toISOString();
  return sql`${evidenceInstant} between ${start}::timestamptz and ${new Date(end).toISOString()}::timestamptz`;
}
async function originalOrderNo(db:CashDb, orderId:string, lock=false) {
  const query=db.select({number:salesOrders.orderNo}).from(salesOrders).where(eq(salesOrders.id,orderId));
  const [order]=await (lock ? query.for('share') : query);
  return order?.number ?? null;
}
export async function refundEvidenceOptions(db:CashDb, member:CashMember, drawer:string, register:string|null,
  amount:number, maximum:number, orderId:string, nowSec:(()=>number)|undefined, warehouse?:string|null) {
  if (!Number.isSafeInteger(amount) || amount<=0 || amount>maximum) throw new AppError(409,'Số tiền ngoài phạm vi được hoàn.');
  const mode=await refundEvidenceMode(db);
  const base={version:1,mode,allowExternal:mode==='active',candidates:[] as {id:string;label:string}[]};
  if (mode!=='active' || !canReconcileSepay(member) || !canViewSepayDebits(member)) return base;
  const account=await scopedAccount(db,drawer,register,warehouse);
  if (!account) return base;
  const limit = 20;
  const orderNo=await originalOrderNo(db,orderId);
  const window = evidenceWindow(nowSec);
  // SQL narrows each page. The final Unicode content check can exclude additional rows.
  let cursor: {at:string;id:string} | undefined;
  while (base.candidates.length < limit) {
    const rows=await db.select({id:bank.id,provider:bank.providerId,payload:bank.payload,at:bank.transactionAt,amount:bank.amount,content:bank.content})
      .from(bank).where(and(eq(bank.accountNumber,account.number),eq(bank.amount,amount),eq(bank.transferType,'out'),ne(bank.status,'matched'),
        isNull(bank.paymentId),isNull(bank.orderId),isNull(bank.webOrderId),sql`not ${detailedSepay(bank.id)}`,
        sql`${bank.content} ~ '[^[:space:]]' and not (${foldSql(bank.content)} ~ ${PAYROLL_TRANSFER_PATTERN})`,
        window, cursor && sql`(${evidenceInstant},${bank.id}) < (${cursor.at}::timestamptz,${cursor.id})`,
        sql`not exists(select from refund_debit_claims where debit_id=sepay_transactions.id)
          and not exists(select from refund_debit_reviews where debit_id=sepay_transactions.id and decision='already_used')
          and (not exists(select from pos_refunds where method='transfer' and evidence_kind is null and voided_at is null)
            or exists(select from refund_debit_reviews where debit_id=sepay_transactions.id and decision='available'))`
      )).orderBy(desc(evidenceInstant),desc(bank.id)).limit(limit);
    for (const r of rows) {
      if (!account.matches(r.payload) || !providerMatches({providerId:r.provider,payload:r.payload,accountNumber:account.number}) || !customerRefundMemo(r.content,orderNo,'pos-crm')) continue;
      base.candidates.push({id:r.id,label:`SePay ${r.provider} · ${new Date(r.at).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})} · ${r.amount.toLocaleString('vi-VN')} ₫`});
      if (base.candidates.length === limit) break;
    }
    if (rows.length < limit) break;
    cursor = rows[rows.length - 1];
  }
  return base;
}
export async function refundDebitEvidence(db: CashDb, member: CashMember, method: unknown, amount: number,
  drawerId: string, input: {evidenceKind?:unknown; sepayDebitId?:unknown}, orderId:string, nowSec:(()=>number)|undefined, register?:string|null, warehouse?:string|null) {
  if (method !== 'transfer') return {};
  const mode=await refundEvidenceMode(db);
  if (mode!=='active') {
    if (mode==='legacy' && input.evidenceKind===undefined && input.sepayDebitId===undefined) return {};
    throw new AppError(503,'Chưa kích hoạt bộ chứng từ hoàn tiền.','REFUND_EVIDENCE_NOT_READY');
  }
  if (!input.evidenceKind) throw new AppError(409,'Tải lại CRM để chọn nguồn chứng từ.','REFUND_UI_REFRESH_REQUIRED');
  if (input.evidenceKind === 'external' && !input.sepayDebitId) return {evidenceKind:'external'};
  if (input.evidenceKind !== 'sepay' || typeof input.sepayDebitId !== 'string' || !input.sepayDebitId)
    throw new AppError(400,'Chọn chứng từ ngoài SePay hoặc chọn giao dịch tiền ra SePay.');
  if (!canViewSepayDebits(member) || !canReconcileSepay(member)) throw new AppError(403,'Cần quyền đối soát tiền ra.');
  const [row] = await db.select().from(bank).where(and(eq(bank.id,input.sepayDebitId),evidenceWindow(nowSec))).for('update');
  const orderNo=await originalOrderNo(db,orderId,true);
  const account=await scopedAccount(db,drawerId,register,warehouse);
  if (!row || row.transferType !== 'out' || row.amount !== amount || row.status==='matched' || row.orderId || row.webOrderId || row.paymentId ||
    !customerRefundMemo(row.content,orderNo,'pos-crm') || !account || row.accountNumber!==account.number || !account.matches(row.payload) || !providerMatches(row) ||
    await hasDetailedSepay(db,row.id))
    throw new AppError(409,'Chứng từ tiền ra không hợp lệ trong phạm vi két.');
  await assertDebitAvailable(db,row.id);
  return {evidenceKind:'sepay',sepayDebitId:row.id};
}
