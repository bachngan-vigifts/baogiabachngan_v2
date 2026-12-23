import type { StaffEnv } from '../../staff/api/auth-routes.ts';
/** App wiring keeps inventory independent of the task module. Run after the document transaction commits. */
export const transferTaskHooks: { afterCommit?: (env: StaffEnv, id: string, actorId: string) => Promise<void> } = {};
export async function transferTasksChanged(env: StaffEnv, id: string, actorId: string) {
  const job = Promise.resolve().then(() => transferTaskHooks.afterCommit?.(env, id, actorId)).catch(e => console.error('transfer task sync failed', e instanceof Error ? e.message : e));
  if (env.waitUntil) env.waitUntil(job); else await job;
}

type Tx = Parameters<Parameters<StaffEnv['db']['transaction']>[0]>[0];
/** Phân bổ nguồn theo dòng đơn bán (module suppliers, nối ở app/router). Chạy TRONG transaction của phiếu. */
export const transferSourceHooks: { allocate?: (tx: Tx, member: any, transferId: string, items: readonly { orderId: string; orderLineId: string; sku: string; qty: number }[]) => Promise<void>; prepare?: (tx: Tx, transferId: string) => Promise<void>; onStatus?: (tx: Tx, transferId: string, status: 'rejected' | 'cancelled' | 'edited' | 'done', by: string) => Promise<void> } = {};
