import { and, desc, eq, sql } from 'drizzle-orm';
import type { AnyDb } from '../../../core/db/client.ts';
import { auditLogs } from '../../../core/db/schema.ts';

/** The month flag and amount have one authoritative writer; its audit event binds them to the register. */
export async function lastStoreWrite(db: AnyDb, month: string, group: 'bn'|'lock') {
  const [last, previous] = await db.select({ id: auditLogs.id, at: auditLogs.createdAt,
    register: sql<string>`(${auditLogs.data}::jsonb)->>'registerId'`,
    amount: sql<string>`(${auditLogs.data}::jsonb)->>'amount'` }).from(auditLogs)
    .where(and(eq(auditLogs.module,'hr'), eq(auditLogs.action,'hr-store-revenue-reconcile'), eq(auditLogs.entityType,'hr-payroll-month'),
      eq(auditLogs.entityId,month), sql`(${auditLogs.data}::jsonb)->>'group' = ${group}`))
    .orderBy(desc(auditLogs.createdAt)).limit(2);
  return last && last.at !== previous?.at ? last : null;
}

const verifiedAction = 'hr-store-register-verified';
export async function verifiedStoreEntry(db: AnyDb, month: string, group: 'bn'|'lock', registerId: string, revenue: number) {
  const last = await lastStoreWrite(db, month, group);
  if (!last || last.amount !== String(revenue)) return null;
  if (last.register != null) return last.register === registerId ? last.at : null;
  const [proof] = await db.select({id:auditLogs.id}).from(auditLogs).where(and(
    eq(auditLogs.module,'hr'),eq(auditLogs.action,verifiedAction),eq(auditLogs.entityType,'hr-payroll-month'),eq(auditLogs.entityId,month),
    sql`(${auditLogs.data}::jsonb) @> ${JSON.stringify({writeId:last.id,group,registerId,amount:revenue})}::jsonb`)).limit(1);
  return proof ? last.at : null;
}
