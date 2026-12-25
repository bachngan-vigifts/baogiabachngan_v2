import { and, asc, eq, inArray, isNull, lt, or } from 'drizzle-orm';
import type { AnyDb } from '../../../core/db/client.ts';
import { AppError } from '../../../core/errors.ts';
import { sapoOrderStatuses } from '../../integrations/schema.ts';
import { salesOrders } from '../schema.ts';
import { webStoreOrders } from '../pos-schema.ts';
import { webOrderBucket } from '../domain/web-order-outcome.ts';

/**
 * GHI LẠI MỖI LẦN GIAO n8n/OpenClaw (Madam Sen) TẠO ĐƠN SAPO cho đơn hàng / HĐKT / POS, để luồng dự phòng biết lần nào lỗi
 * hoặc treo (docs/DONG-BO-SAPO.md mục 4). Dùng chung bảng `sapo_order_statuses` với đơn web (khoá = số chứng từ; đơn web có tiền tố WEB_).
 * Chỉ ghi trạng thái theo dõi: không đổi đơn, tồn kho, tiền. Ghi lỗi không làm hỏng luồng chính.
 */
export type SapoPushSource = 'order' | 'hdkt' | 'pos';
export const ORDER_PUSH_KIND = 'order-sapo';
export interface OrderPushMeta { kind: typeof ORDER_PUSH_KIND; source: SapoPushSource; orderId: string; requestedAt: string; payload: unknown }

export function orderPushMeta(payloadJson: string | null | undefined): OrderPushMeta | null {
  try { const m = JSON.parse(payloadJson || 'null'); return m?.kind === ORDER_PUSH_KIND && typeof m.orderId === 'string' ? m : null; } catch { return null; }
}

const TIMEOUT_CODES = new Set(['SAPO_WEBHOOK_TIMEOUT', 'SAPO_POS_WEBHOOK_TIMEOUT']);

async function save(db: AnyDb, code: string, meta: OrderPushMeta, status: string, message: string) {
  const now = new Date().toISOString(), state = { quoteNumber: code, status, message: message.slice(0, 500), payloadJson: JSON.stringify(meta), updatedAt: now };
  // Đã có liên kết Sapo (callback trước đó) thì không ghi đè.
  await db.insert(sapoOrderStatuses).values(state).onConflictDoUpdate({ target: sapoOrderStatuses.quoteNumber, set: state, setWhere: isNull(sapoOrderStatuses.sapoOrderId) });
}

/** Bọc phần gửi HTTP sang n8n: thành công → `updating`; hết giờ → `unknown` (chưa rõ đã tạo chưa); lỗi khác → `failed`. */
export async function trackOrderPush<T>(db: AnyDb, t: { code: string; source: SapoPushSource; orderId: string; payload: unknown }, send: () => Promise<T>): Promise<T> {
  const meta: OrderPushMeta = { kind: ORDER_PUSH_KIND, source: t.source, orderId: t.orderId, requestedAt: new Date().toISOString(), payload: t.payload };
  const record = async (status: string, message: string) => {
    try { await save(db, t.code, meta, status, message); } catch (e) { console.warn('sapo push tracking failed', t.code, e instanceof Error ? e.message : e); }
  };
  try {
    const result = await send();
    await record('updating', 'Đã giao Madam Sen tạo đơn Sapo. Đang chờ liên kết.');
    return result;
  } catch (e) {
    const timeout = e instanceof AppError && TIMEOUT_CODES.has(e.code ?? '');
    await record(timeout ? 'unknown' : 'failed', timeout ? 'Chưa rõ n8n đã nhận chưa (hết giờ chờ).' : e instanceof Error ? e.message : 'Không gửi được n8n.');
    throw e;
  }
}

/** Callback từ Madam Sen (hoặc luồng dự phòng) cho đơn / HĐKT / POS: cập nhật dòng theo dõi nếu có. */
export async function recordOrderPushResult(db: AnyDb, code: string, r: { ok: boolean; sapoId?: string; sapoCode?: string; message: string }) {
  const [row] = await db.select().from(sapoOrderStatuses).where(eq(sapoOrderStatuses.quoteNumber, code)).limit(1);
  if (!row || !orderPushMeta(row.payloadJson)) return false;
  const set = r.ok
    ? { status: 'created', sapoOrderId: r.sapoId!, sapoOrderCode: r.sapoCode || code, message: r.message.slice(0, 500), updatedAt: new Date().toISOString() }
    : { status: 'failed', message: (r.message || 'Madam Sen báo lỗi tạo đơn Sapo.').slice(0, 500), updatedAt: new Date().toISOString() };
  await db.update(sapoOrderStatuses).set(set).where(and(eq(sapoOrderStatuses.quoteNumber, code), isNull(sapoOrderStatuses.sapoOrderId)));
  return true;
}

export interface SapoFallbackItem {
  type: 'order' | 'hdkt' | 'pos' | 'web' | 'receipt';
  code: string; status: string; message: string; since: string; crmId: string; payload: unknown;
}

const parse = (v: string | null) => { try { return JSON.parse(v || 'null'); } catch { return null; } };

/**
 * Hàng chờ dự phòng phần bán hàng: lần giao Madam Sen đã báo lỗi / chưa rõ kết quả, hoặc đang chờ quá `cutoff` mà chưa có liên kết Sapo.
 * Bỏ chứng từ đã huỷ hoặc đã có đơn Sapo. Chỉ đọc.
 */
export async function salesSapoFallbackItems(db: AnyDb, cutoff: string, limit = 100): Promise<SapoFallbackItem[]> {
  const rows = await db.select().from(sapoOrderStatuses).where(and(isNull(sapoOrderStatuses.sapoOrderId), or(
    inArray(sapoOrderStatuses.status, ['failed', 'unknown', 'error']),
    and(inArray(sapoOrderStatuses.status, ['requesting', 'updating']), lt(sapoOrderStatuses.updatedAt, cutoff)),
  ))).orderBy(asc(sapoOrderStatuses.updatedAt)).limit(limit * 2);
  const orderIds = new Set<string>(), webIds = new Set<string>();
  const metas = rows.map(r => {
    const m = parse(r.payloadJson);
    if (m?.kind === ORDER_PUSH_KIND && typeof m.orderId === 'string') orderIds.add(m.orderId);
    else if (m?.kind === 'web-sapo' && typeof m.webOrderId === 'string') webIds.add(m.webOrderId);
    return m;
  });
  const orders = new Map(orderIds.size ? (await db.select({ id: salesOrders.id, status: salesOrders.status, sapoOrderId: salesOrders.sapoOrderId })
    .from(salesOrders).where(inArray(salesOrders.id, [...orderIds]))).map(o => [o.id, o]) : []);
  const webs = new Map(webIds.size ? (await db.select({ id: webStoreOrders.id, status: webStoreOrders.status, ghnStatus: webStoreOrders.ghnStatus })
    .from(webStoreOrders).where(inArray(webStoreOrders.id, [...webIds]))).map(o => [o.id, o]) : []);
  const items: SapoFallbackItem[] = [];
  rows.forEach((r, i) => {
    const m = metas[i];
    if (m?.kind === ORDER_PUSH_KIND) {
      const o = orders.get(m.orderId);
      if (!o || o.status === 'cancelled' || o.sapoOrderId) return;
      items.push({ type: m.source, code: r.quoteNumber, status: r.status, message: r.message ?? '', since: r.updatedAt, crmId: o.id, payload: m.payload ?? null });
    } else if (m?.kind === 'web-sapo') {
      const o = webs.get(m.webOrderId);
      if (!o || webOrderBucket(o.status, o.ghnStatus) === 'cancelled') return;
      items.push({ type: 'web', code: r.quoteNumber, status: r.status, message: r.message ?? '', since: r.updatedAt, crmId: 'web:' + o.id, payload: m.payload ?? null });
    }
  });
  return items.slice(0, limit);
}
