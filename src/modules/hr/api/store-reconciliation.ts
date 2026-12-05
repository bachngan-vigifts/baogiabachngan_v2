import { and, desc, eq, sql } from 'drizzle-orm';
import type { AnyDb } from '../../../core/db/client.ts';
import { auditLogs } from '../../../core/db/schema.ts';

/** The month flag and amount have one authoritative writer; its audit event binds them to the register. */
export async function verifiedStoreEntry(db: AnyDb, month: string, group: 'bn'|'lock', registerId: string, revenue: number) {
  const [last, previous] = await db.select({ at: auditLogs.createdAt,
    register: sql<string>`(${auditLogs.data}::jsonb)->>'registerId'`,
    amount: sql<string>`(${auditLogs.data}::jsonb)->>'amount'` }).from(auditLogs)
    .where(and(eq(auditLogs.module,'hr'), eq(auditLogs.action,'hr-store-revenue-reconcile'), eq(auditLogs.entityType,'hr-payroll-month'),
      eq(auditLogs.entityId,month), sql`(${auditLogs.data}::jsonb)->>'group' = ${group}`))
    .orderBy(desc(auditLogs.createdAt)).limit(2);
  return last && last.at !== previous?.at && last.register === registerId && last.amount === String(revenue) ? last.at : null;
}
