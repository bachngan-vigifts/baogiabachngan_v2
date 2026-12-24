import { sha256Hex } from '../../staff/domain/session.ts';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { AppError } from '../../../core/errors.ts';
import { incomingShipments } from '../schema.ts';
import { purchaseScope, type Db, type Member } from './purchase-store.ts';
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

// Same supplier and visible purchase orders only. Keep punctuation and leading zeroes.
type SupplierReference = { supplierId: string | null; internalNo: string | null; id?: string };
// PostgreSQL's space class can omit non-breaking spaces copied from spreadsheets.
const referenceWhitespace = '[[:space:]\u00a0\u2007\u202f\ufeff]+';
export const sameReference = (value: string) => sql`lower(regexp_replace(${incomingShipments.supplierInternalOrderNumber}, ${referenceWhitespace}, '', 'g'))
  = lower(regexp_replace(${value}, ${referenceWhitespace}, '', 'g'))`;
export async function matchingOrders(db: Db | Tx, member: Member | null, ref: SupplierReference) {
  if (!ref.supplierId || !ref.internalNo?.trim()) return [];
  const o = incomingShipments;
  return db.select({ id: o.id, ticketNumber: o.ticketNumber }).from(o)
    .where(and(member ? purchaseScope(member) : eq(o.source, 'supplier-order'), eq(o.supplierId, ref.supplierId), isNull(o.cancelledAt),
      ref.id ? sql`${o.id} <> ${ref.id}` : undefined,
      sameReference(ref.internalNo)))
    .orderBy(o.ticketNumber, o.id);
}

// Same supplier lock as file imports. Check after intent replay and before any writes.
export async function warnDuplicates(tx: Tx, member: Member | null, body: Record<string, unknown>, refs: SupplierReference[]) {
  const warnings = [], evidence = [];
  for (const ref of refs.filter(r => r.supplierId && r.internalNo?.trim()).sort((a,b) => a.supplierId!.localeCompare(b.supplierId!))) {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'purchase-import:' + ref.supplierId}))`);
    const matches = await matchingOrders(tx, member, ref);
    if (!member) evidence.push([ref, body.revision, matches.map(m => m.id)]);
    if (matches.length) warnings.push(ref.internalNo + ' trùng với ' + matches.map(o => o.ticketNumber).join(', '));
  }
  if (!warnings.length) return;
  // Portal can know a collision exists for its own supplier, never the other ticket or link.
  const message = !member ? 'Trùng số đơn phía NCC. Vui lòng đối chiếu số đơn trước khi xác nhận. #'
    + sha256Hex(JSON.stringify(evidence)).toUpperCase() : 'Trùng số đơn phía NCC. ' + warnings.join('. ') + '. Hãy đối chiếu trước khi tiếp tục để tránh đặt hàng hai lần.';
  if (body.duplicateAcknowledgement !== message) throw new AppError(409, message, 'DUPLICATE_SUPPLIER_NUMBER');
}
