import { and, desc, eq, inArray } from 'drizzle-orm';
import type { Router, RouteContext } from '../../../core/http/router.ts';
import { json, readJson } from '../../../core/http/router.ts';
import { AppError } from '../../../core/errors.ts';
import type { StaffEnv, SessionState } from '../../staff/api/auth-routes.ts';
import { employees } from '../../staff/schema.ts';
import { writeAudit } from '../../../core/audit.ts';
import { orderCancelRequests as requests } from '../cancel-request-schema.ts';
import { salesOrders } from '../schema.ts';
import { posShifts, webStoreOrders } from '../pos-schema.ts';
import { allowedPosRegisters } from './pos-register-scope.ts';
import { posKey, posPermission, posText } from './pos-store.ts';

type Ctx = RouteContext<StaffEnv>;
type Db = Pick<StaffEnv['db'], 'select' | 'insert' | 'update'>;
export type CancelTarget = 'web_order' | 'pos_order';
const who = (c: Ctx) => (c.state.session as SessionState).member;
const now = () => new Date().toISOString();
const TYPES: CancelTarget[] = ['web_order', 'pos_order'];

/** Target must exist, still be cancellable and belong to a register the caller may work on. */
async function target(c: Ctx, db: Db, type: string, id: string) {
  if (!TYPES.includes(type as CancelTarget) || !id || id.length > 200) throw new AppError(400, 'Đơn cần huỷ không hợp lệ.');
  let registerId: string | null = null, label = '', cancelled = false;
  if (type === 'web_order') {
    const [w] = await db.select({ registerId: webStoreOrders.registerId, orderNo: webStoreOrders.orderNo, status: webStoreOrders.status }).from(webStoreOrders).where(eq(webStoreOrders.id, id)).limit(1);
    if (!w) throw new AppError(404, 'Không tìm thấy đơn website.');
    registerId = w.registerId; label = 'đơn web ' + w.orderNo; cancelled = w.status === 'cancelled';
  } else {
    const [o] = await db.select({ orderNo: salesOrders.orderNo, status: salesOrders.status, channel: salesOrders.channel, registerId: posShifts.registerId })
      .from(salesOrders).leftJoin(posShifts, eq(posShifts.id, salesOrders.shiftId)).where(eq(salesOrders.id, id)).limit(1);
    if (!o || o.channel !== 'pos') throw new AppError(404, 'Không tìm thấy bill POS.');
    registerId = o.registerId; label = 'bill POS ' + o.orderNo; cancelled = o.status === 'cancelled';
  }
  const scope = await allowedPosRegisters(c, db);
  if (!scope.all && (!registerId || !scope.ids.has(registerId))) throw new AppError(403, 'Bạn không được thao tác đơn của cửa hàng này.');
  return { registerId, label, cancelled };
}

/**
 * Staff (not Manager) may cancel a POS bill or website order only with a Manager-approved request of their own.
 * Returns the approval to consume after the cancellation succeeds; Managers pass with null.
 */
export async function requireCancelApproval(db: Db, m: { id: string; role: string }, type: CancelTarget, id: string) {
  if (m.role === 'manager') return null;
  const open = await db.select().from(requests).where(and(eq(requests.targetType, type), eq(requests.targetId, id), inArray(requests.status, ['pending', 'approved'])));
  const mine = open.find((r) => r.status === 'approved' && r.requestedBy === m.id);
  if (mine) return mine.id;
  if (open.some((r) => r.status === 'pending'))
    throw new AppError(403, 'Yêu cầu huỷ đang chờ Manager duyệt. Chỉ huỷ được sau khi Manager đồng ý.', 'CANCEL_PENDING_MANAGER');
  throw new AppError(403, 'Nhân viên không tự huỷ đơn POS / đơn web. Gửi yêu cầu huỷ để Manager duyệt.', 'CANCEL_NEEDS_MANAGER');
}
/** Single use: the approval closes when the cancellation it allowed has been written. */
export async function markCancelApprovalUsed(db: Db, approvalId: string | null) {
  if (!approvalId) return;
  await db.update(requests).set({ status: 'used', usedAt: now() }).where(and(eq(requests.id, approvalId), eq(requests.status, 'approved')));
}

export function registerCancelRequestRoutes(router: Router<StaffEnv>) {
  router.get('/cancel-requests', async (c) => {
    const m = who(c); posPermission(m);
    const type = c.url.searchParams.get('targetType') || '', id = c.url.searchParams.get('targetId') || '';
    await target(c, c.env.db, type, id);
    const [latest] = await c.env.db.select({ r: requests, requestedByName: employees.name }).from(requests).leftJoin(employees, eq(employees.id, requests.requestedBy))
      .where(and(eq(requests.targetType, type as CancelTarget), eq(requests.targetId, id))).orderBy(desc(requests.requestedAt)).limit(1);
    return json({ request: latest ? { ...latest.r, requestedByName: latest.requestedByName } : null, viewerIsManager: m.role === 'manager', viewerId: m.id });
  }, 'business');

  router.post('/cancel-requests', async (c) => {
    const m = who(c); posPermission(m);
    const b = await readJson(c.req, 4000), key = posKey(b.key), type = String(b.targetType || ''), id = posText(b.targetId, 200), reason = posText(b.reason, 1000).trim();
    if (reason.length < 3) throw new AppError(400, 'Nhập lý do huỷ (ít nhất 3 ký tự).', 'reason_required');
    return json(await c.env.db.transaction(async (tx) => {
      const [prior] = await tx.select().from(requests).where(and(eq(requests.requestedBy, m.id), eq(requests.requestKey, key)));
      if (prior) {
        if (prior.targetType !== type || prior.targetId !== id || prior.reason !== reason) throw new AppError(409, 'Mã thao tác đã dùng cho yêu cầu khác.');
        return { ...prior, replayed: true };
      }
      const t = await target(c, tx, type, id);
      if (t.cancelled) throw new AppError(409, 'Đơn đã huỷ.');
      const [open] = await tx.select().from(requests).where(and(eq(requests.targetType, type as CancelTarget), eq(requests.targetId, id), inArray(requests.status, ['pending', 'approved']))).for('update');
      if (open) throw new AppError(409, open.status === 'pending' ? 'Đơn này đã có yêu cầu huỷ đang chờ Manager duyệt.' : 'Đơn này đã được Manager duyệt huỷ.', 'CANCEL_REQUEST_OPEN');
      const [row] = await tx.insert(requests).values({ id: crypto.randomUUID(), targetType: type as CancelTarget, targetId: id, registerId: t.registerId, reason, requestedBy: m.id, requestedAt: now(), requestKey: key }).returning();
      await writeAudit(tx, { actorId: m.id, module: 'sales', action: 'cancel-request', entityType: type, entityId: id, data: { requestId: row!.id, reason } });
      return row!;
    }), 201);
  }, 'business');

  router.post('/cancel-requests/:id/decide', async (c) => {
    const m = who(c);
    if (m.role !== 'manager') throw new AppError(403, 'Chỉ Manager được duyệt yêu cầu huỷ đơn.', 'MANAGER_ONLY');
    const b = await readJson(c.req, 2000), approve = b.approve === true, note = posText(b.note, 1000).trim();
    if (typeof b.approve !== 'boolean') throw new AppError(400, 'Chọn duyệt hoặc từ chối.');
    if (!approve && note.length < 3) throw new AppError(400, 'Nhập lý do từ chối (ít nhất 3 ký tự).');
    return json(await c.env.db.transaction(async (tx) => {
      const [r] = await tx.select().from(requests).where(eq(requests.id, c.params.id!)).for('update');
      if (!r) throw new AppError(404, 'Không tìm thấy yêu cầu huỷ.');
      const decided = approve ? 'approved' : 'rejected';
      if (r.status !== 'pending') {
        if (r.decidedBy === m.id && (r.status === decided || (approve && r.status === 'used'))) return { ...r, replayed: true };
        throw new AppError(409, 'Yêu cầu huỷ đã được xử lý.');
      }
      await target(c, tx, r.targetType, r.targetId);
      const [row] = await tx.update(requests).set({ status: decided, decidedBy: m.id, decidedAt: now(), decisionNote: note }).where(eq(requests.id, r.id)).returning();
      await writeAudit(tx, { actorId: m.id, module: 'sales', action: approve ? 'cancel-request-approve' : 'cancel-request-reject', entityType: r.targetType, entityId: r.targetId, data: { requestId: r.id, note } });
      return row!;
    }));
  }, 'business');

  router.post('/cancel-requests/:id/withdraw', async (c) => {
    const m = who(c); posPermission(m);
    await readJson(c.req, 500);
    return json(await c.env.db.transaction(async (tx) => {
      const [r] = await tx.select().from(requests).where(eq(requests.id, c.params.id!)).for('update');
      if (!r || r.requestedBy !== m.id) throw new AppError(404, 'Không tìm thấy yêu cầu huỷ của bạn.');
      if (r.status === 'withdrawn') return { ...r, replayed: true };
      if (r.status !== 'pending') throw new AppError(409, 'Chỉ rút được yêu cầu đang chờ duyệt.');
      const [row] = await tx.update(requests).set({ status: 'withdrawn' }).where(eq(requests.id, r.id)).returning();
      return row!;
    }));
  }, 'business');
}
