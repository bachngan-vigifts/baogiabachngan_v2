import { and, desc, eq, gte, isNull, lte, ne, sql } from 'drizzle-orm';
import { AppError } from '../../../core/errors.ts';
import { sepayTransactions as bank } from '../../integrations/schema.ts';
import { canViewSepayDebits, isPayrollTransfer, canReconcileSepay, PAYROLL_TRANSFER_PATTERN } from '../domain/sepay-page.ts';
import { foldSql } from '../../../core/text/fold.ts';
import { detailedSepay, hasDetailedSepay } from './sepay-allocation-store.ts';
import { posRegisters } from '../pos-schema.ts';
import type { CashDb, CashMember } from './cash-store.ts';
import { sepayEntityMap } from '../domain/sepay-entities.ts';

export async function assertDebitAvailable(db: CashDb, debit: string) {
  const [state] = await db.select({
    used:sql<boolean>`exists(select from refund_debit_claims where debit_id=${debit})`,
    blocked:sql<boolean>`exists(select from refund_debit_reviews where debit_id=${debit} and decision='already_used') or
      (exists(select from pos_refunds where method='transfer' and evidence_kind is null and voided_at is null)
      and not exists(select from refund_debit_reviews where debit_id=${debit} and decision='available'))`,
  }).from(sql`(select 1) probe`);
  if (state?.used || state?.blocked) throw new AppError(409,'Chứng từ đã dùng hoặc cần Manager đối chiếu phiếu cũ.');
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
  const rows=await db.select({id:posRegisters.id,drawer:posRegisters.cashDrawerId,warehouse:posRegisters.warehouseId,active:posRegisters.active,
    accountNumber:posRegisters.bankAccount,accountName:posRegisters.bankAccountName}).from(posRegisters);
  const inScope=rows.filter(r=>r.active && r.drawer===drawer && (!register || r.id===register) && (!warehouse || r.warehouse===warehouse));
  const accounts=new Set(inScope.map(r=>r.accountNumber.replace(/\s+/g,'')));
  if (accounts.size!==1) return null;
  const [account]=accounts, entity=sepayEntityMap(rows).get(account!);
  // Bank movements carry an account, not a register ID. A shared account cannot identify a single counter.
  if (rows.some(r=>r.accountNumber.replace(/\s+/g,'')===account && !inScope.includes(r))) return null;
  return entity && entity!=='unassigned' ? account : null;
}
export async function refundEvidenceOptions(db:CashDb, member:CashMember, drawer:string, register:string|null,
  amount:number, maximum:number, at:Date, warehouse?:string|null) {
  if (!Number.isSafeInteger(amount) || amount<=0 || amount>maximum) throw new AppError(409,'Số tiền ngoài phạm vi được hoàn.');
  const mode=await refundEvidenceMode(db);
  const base={version:1,mode,allowExternal:mode==='active',candidates:[] as {id:string;label:string}[]};
  if (mode!=='active' || !canReconcileSepay(member) || !canViewSepayDebits(member)) return base;
  const account=await scopedAccount(db,drawer,register,warehouse);
  if (!account) return base;
  const rows=await db.select({id:bank.id,provider:bank.providerId,at:bank.transactionAt,amount:bank.amount,content:bank.content})
    .from(bank).where(and(eq(bank.accountNumber,account),eq(bank.amount,amount),eq(bank.transferType,'out'),ne(bank.status,'matched'),
      isNull(bank.paymentId),isNull(bank.orderId),isNull(bank.webOrderId),sql`not ${detailedSepay(bank.id)}`,
      sql`${bank.content} ~ '[^[:space:]]' and not (${foldSql(bank.content)} ~ ${PAYROLL_TRANSFER_PATTERN})`,
      gte(bank.transactionAt,new Date(at.getTime()-14*86400000).toISOString()),lte(bank.transactionAt,at.toISOString()),
      sql`not exists(select from refund_debit_claims where debit_id=sepay_transactions.id)
        and not exists(select from refund_debit_reviews where debit_id=sepay_transactions.id and decision='already_used')
        and (not exists(select from pos_refunds where method='transfer' and evidence_kind is null and voided_at is null)
          or exists(select from refund_debit_reviews where debit_id=sepay_transactions.id and decision='available'))`
    )).orderBy(desc(bank.transactionAt),desc(bank.id)).limit(20);
  return {...base,candidates:rows.filter(r=>r.content.trim() && !isPayrollTransfer(r.content)).map(r=>({id:r.id,label:`SePay ${r.provider} · ${new Date(r.at).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})} · ${r.amount.toLocaleString('vi-VN')} ₫`}))};
}
export async function refundDebitEvidence(db: CashDb, member: CashMember, method: unknown, amount: number,
  drawerId: string, input: {evidenceKind?:unknown; sepayDebitId?:unknown}, register?:string|null, warehouse?:string|null) {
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
  const [row] = await db.select().from(bank).where(eq(bank.id,input.sepayDebitId)).for('update');
  const account=await scopedAccount(db,drawerId,register,warehouse);
  if (!row || row.transferType !== 'out' || row.amount !== amount || row.status==='matched' || row.orderId || row.webOrderId || row.paymentId ||
    !row.content.trim() || isPayrollTransfer(row.content) || !account || row.accountNumber!==account ||
    await hasDetailedSepay(db,row.id))
    throw new AppError(409,'Chứng từ tiền ra không hợp lệ trong phạm vi két.');
  await assertDebitAvailable(db,row.id);
  return {evidenceKind:'sepay',sepayDebitId:row.id};
}
