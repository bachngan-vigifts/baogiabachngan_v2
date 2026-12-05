import { eq, sql } from 'drizzle-orm';
import { AppError } from '../../../core/errors.ts';
import { sepayTransactions as bank } from '../../integrations/schema.ts';
import { canViewSepayDebits, isPayrollTransfer, canReconcileSepay } from '../domain/sepay-page.ts';
import { hasDetailedSepay } from './sepay-allocation-store.ts';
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
export async function refundDebitEvidence(db: CashDb, member: CashMember, method: unknown, amount: number,
  drawerId: string, input: {evidenceKind?:unknown; sepayDebitId?:unknown}) {
  if (method !== 'transfer') return {};
  if (input.evidenceKind === 'external' && !input.sepayDebitId) return {evidenceKind:'external'};
  if (input.evidenceKind !== 'sepay' || typeof input.sepayDebitId !== 'string' || !input.sepayDebitId)
    throw new AppError(400,'Chọn chứng từ ngoài SePay hoặc chọn giao dịch tiền ra SePay.');
  if (!canViewSepayDebits(member) || !canReconcileSepay(member)) throw new AppError(403,'Cần quyền đối soát tiền ra.');
  const [row] = await db.select().from(bank).where(eq(bank.id,input.sepayDebitId)).for('update');
  const registers = await db.select({drawer:posRegisters.cashDrawerId,accountNumber:posRegisters.bankAccount,accountName:posRegisters.bankAccountName,active:posRegisters.active}).from(posRegisters);
  const entity = row && sepayEntityMap(registers).get(row.accountNumber);
  if (!row || row.transferType !== 'out' || row.amount !== amount || row.status==='matched' || row.orderId || row.webOrderId || row.paymentId ||
    !row.content.trim() || isPayrollTransfer(row.content) || !entity || entity==='unassigned' ||
    await hasDetailedSepay(db,row.id) || !registers.some(r=>r.active && r.drawer===drawerId && r.accountNumber.replace(/\s+/g,'')===row.accountNumber))
    throw new AppError(409,'Chứng từ tiền ra không hợp lệ trong phạm vi két.');
  await assertDebitAvailable(db,row.id);
  return {evidenceKind:'sepay',sepayDebitId:row.id};
}
