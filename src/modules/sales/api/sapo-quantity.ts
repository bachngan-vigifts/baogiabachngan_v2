import { asc, eq } from 'drizzle-orm';
import { AppError } from '../../../core/errors.ts';
import type { StaffEnv } from '../../staff/api/auth-routes.ts';
import { sapoOrderStatuses } from '../../integrations/schema.ts';
import { withSapoSession } from '../../integrations/api/sapo-pull.ts';
import { salesContracts, salesOrderLines, salesOrders } from '../schema.ts';
import type { OrderLineDraft } from '../domain/sales.ts';

/**
 * SỬA SỐ LƯỢNG ĐƠN SAPO ĐÃ LIÊN KẾT khi Manager đổi số lượng trên báo giá (docs/integrations/SAPO-QUANTITY-N8N-V1.md).
 *  - Mặc định TẮT: chỉ chạy khi có đủ SAPO_ORDER_UPDATE_WEBHOOK_URL + SAPO_ORDER_UPDATE_WEBHOOK_TOKEN. Tắt → báo giá vẫn bị chặn như cũ.
 *  - Chỉ lưu khi đơn Sapo CÒN NHÁP (hỏi Sapo ngay trước khi lưu, ngoài giao dịch). Hết nháp / không đọc được → chặn, CRM không lệch Sapo.
 *  - Luồng n8n RIÊNG, không dùng chung webhook tạo / huỷ đơn: hai webhook đó luôn giao việc "tạo đơn nháp".
 *  - Yêu cầu được ghi cùng giao dịch lưu báo giá, gửi sau commit; gửi lỗi vẫn thấy trên đơn và gửi lại được.
 *  - Trước khi sửa Sapo, bên nhận phải "claim": yêu cầu cũ bị từ chối, số lượng lấy từ CRM chứ không từ webhook.
 *  - Chỉ báo "đã khớp" khi số lượng đọc lại từ Sapo đúng từng mã.
 */
type Db = StaffEnv['db'];
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
type Order = typeof salesOrders.$inferSelect;
type Row = typeof sapoOrderStatuses.$inferSelect;
interface Item { sku: string; name: string; unit: string; quantity: number }
interface Meta { kind: 'order-sapo-quantity'; requestId: string; orderId: string; orderRevision: number; requestedBy: string; requestedAt: string; items: Item[] }

const PENDING_MS = 30 * 60_000, UNSENT_MS = 2 * 60_000;
const keyOf = (orderId: string) => 'qty:' + orderId;
const nowIso = () => new Date().toISOString();
const metaOf = (row: Pick<Row, 'payloadJson'> | undefined): Meta | null => {
  try { const m = JSON.parse(row?.payloadJson || 'null'); return m?.kind === 'order-sapo-quantity' ? m : null; } catch { return null; }
};
const age = (row: Row) => Date.now() - Date.parse(row.updatedAt);
const waiting = (row: Row) => ['updating', 'processing'].includes(row.status) ? age(row) < PENDING_MS : row.status === 'requesting' && age(row) < UNSENT_MS;

function target(env: StaffEnv) {
  const cfg = env.sapoOrderUpdate;
  if (!cfg || cfg.webhookToken.length < 32) return null;
  try {
    const url = new URL(cfg.webhookUrl);
    return url.protocol === 'https:' && url.hostname === 'n8nthai.moarchvn.com' && url.pathname.startsWith('/webhook/') && !url.username && !url.password
      ? { url: url.href, token: cfg.webhookToken } : null;
  } catch { return null; }
}

/** Mọi thông tin bán hàng trừ số lượng (và thành tiền tính từ số lượng). */
const fixedKey = (lines: readonly OrderLineDraft[]) => JSON.stringify(lines.map(l =>
  JSON.stringify([l.sku, l.name, l.unit, l.unitPrice, l.taxRate, l.listUnitPrice, l.discountType, l.discountValue])).sort());
export const onlyQuantityChanged = (prior: readonly OrderLineDraft[], next: readonly OrderLineDraft[]) => fixedKey(prior) === fixedKey(next);

/** Lý do không tự sửa được đơn Sapo; rỗng = sửa được. */
async function problem(tx: Db | Tx, order: Order, lines: readonly { sku: string; qty: number }[]) {
  if (order.channel !== 'crm' || !order.sapoOrderId) return 'Đơn chưa có mã đơn Sapo để cập nhật.';
  if (order.status === 'cancelled') return 'Đơn đã huỷ.';
  if (order.invoiceStatus !== 'none') return 'Đơn đã yêu cầu hoặc phát hành hoá đơn.';
  const [contract] = await tx.select({ signed: salesContracts.signedDate, status: salesContracts.status }).from(salesContracts).where(eq(salesContracts.orderId, order.id)).limit(1);
  if (contract && contract.status !== 'cancelled' && (contract.signed || contract.status !== 'draft')) return 'HĐKT đã ký.';
  const shipped = await tx.select({ qty: salesOrderLines.deliveredQty }).from(salesOrderLines).where(eq(salesOrderLines.orderId, order.id));
  if (['delivering', 'delivered'].includes(order.status) || shipped.some(l => l.qty > 0)) return 'Đơn đã giao hàng.';
  const skus = lines.map(l => l.sku.trim());
  if (!skus.length || skus.some(s => !s)) return 'Có dòng chưa có mã SKU.';
  if (new Set(skus).size !== skus.length) return 'Có mã SKU nằm trên nhiều dòng.';
  if (lines.some(l => !Number.isFinite(l.qty) || l.qty <= 0)) return 'Số lượng phải lớn hơn 0.';
  return '';
}

/** Kết quả hỏi Sapo cho đúng một mã đơn; `reason` rỗng = đơn còn nháp. */
export interface SapoDraftCheck { sapoOrderId: string; reason: string }
const SAPO_CHECK_MS = 12_000;
/**
 * Đọc trạng thái đơn trên Sapo bằng phiên đã lưu (CHỈ ĐỌC). Gọi NGOÀI giao dịch để không giữ khoá khi chờ Sapo.
 * Chỉ `draft` là được sửa; trạng thái khác, thiếu, sai đơn hoặc lỗi đọc đều thành lý do chặn.
 */
export async function checkSapoDraft(env: StaffEnv, order: Order): Promise<SapoDraftCheck | undefined> {
  const id = order.sapoOrderId ?? '';
  if (!target(env) || !/^\d{1,20}$/.test(id)) return undefined;
  const result = (reason: string) => ({ sapoOrderId: id, reason });
  try {
    const { order: found } = await withSapoSession({ env }, api => api.get(`/orders/${id}.json`), SAPO_CHECK_MS);
    if (!found || String(found.id) !== id || typeof found.status !== 'string') return result('Không đọc được trạng thái đơn trên Sapo.');
    return result(found.status.trim().toLowerCase() === 'draft' ? '' : 'Đơn trên Sapo không còn là đơn nháp.');
  } catch (e) {
    if (e instanceof AppError && e.code === 'SAPO_HTTP_404') return result('Không tìm thấy đơn trên Sapo.');
    return result(`Chưa kiểm tra được đơn trên Sapo: ${e instanceof AppError ? e.message : 'lỗi kết nối.'}`);
  }
}
/** Lý do chặn theo kết quả hỏi Sapo; chưa hỏi hoặc hỏi nhầm đơn cũng là chặn. */
const draftProblem = (order: Order, check: SapoDraftCheck | undefined) =>
  !check || check.sapoOrderId !== order.sapoOrderId ? 'Chưa kiểm tra được trạng thái đơn trên Sapo. Tải lại rồi thử lại.' : check.reason;

/** Gọi trong giao dịch lưu báo giá, sau khi khoá đơn. Không ném lỗi = được lưu. */
export async function markSapoReview(tx: Tx, order: Order, by: string) {
  const quoteNumber = keyOf(order.id);
  const [row] = await tx.select().from(sapoOrderStatuses).where(eq(sapoOrderStatuses.quoteNumber, quoteNumber)).for('update');
  if (row && ['requesting','updating','processing','unknown'].includes(row.status))
    throw new AppError(409,'Cần xác minh lần cập nhật Sapo đang chờ trước khi sửa.','SAPO_QUANTITY_PENDING');
  const state = { quoteNumber, status:'review', sapoOrderId:order.sapoOrderId, sapoOrderCode:order.sapoOrderCode,
    message:'CRM đã thay đổi. Kiểm tra sản phẩm, số lượng, giá và VAT trên Sapo.',
    payloadJson:JSON.stringify({kind:'manual-review',by,orderId:order.id}), updatedAt:nowIso() };
  await tx.insert(sapoOrderStatuses).values(state).onConflictDoUpdate({target:sapoOrderStatuses.quoteNumber,set:state});
}

export async function assertSapoQuantityEdit(tx: Tx, env: StaffEnv | undefined, order: Order, role: string, prior: readonly OrderLineDraft[], next: readonly OrderLineDraft[], vatChanged: boolean, draft: SapoDraftCheck | undefined) {
  const deny = (message: string) => { throw new AppError(409, message, 'QUOTE_SAPO_LINKED'); };
  if (!env || !target(env)) deny('Đơn đã liên kết Sapo. Chưa hỗ trợ đồng bộ thay đổi sản phẩm, số lượng, giá, chiết khấu hoặc VAT từ báo giá.');
  if (vatChanged || !onlyQuantityChanged(prior, next)) deny('Đơn đã liên kết Sapo. Chỉ đồng bộ được số lượng; chưa hỗ trợ đổi sản phẩm, giá, chiết khấu hoặc VAT từ báo giá.');
  if (role !== 'manager') deny('Đơn đã liên kết Sapo. Chỉ Manager được đổi số lượng.');
  const reason = await problem(tx, order, next);
  if (reason) deny(`${reason} Không tự sửa được số lượng trên Sapo.`);
  const [row] = await tx.select().from(sapoOrderStatuses).where(eq(sapoOrderStatuses.quoteNumber, keyOf(order.id))).for('update');
  if (row?.status==='review') deny('Đơn đang cần đối soát thủ công với Sapo.');
  if (row && waiting(row)) deny('Sapo đang cập nhật lần sửa số lượng trước. Chờ xong rồi sửa tiếp.');
  const blocked = draftProblem(order, draft);
  if (blocked) deny(`${blocked} Báo giá chưa được lưu.`);
}

/** Ghi yêu cầu mới theo số lượng hiện tại của đơn; ghi đè yêu cầu cũ nên bên nhận không claim được bản cũ. */
async function queue(tx: Tx, order: Order, by: string) {
  const lines = await tx.select().from(salesOrderLines).where(eq(salesOrderLines.orderId, order.id)).orderBy(asc(salesOrderLines.lineNo));
  const reason = await problem(tx, order, lines);
  if (reason) throw new AppError(409, `${reason} Không tự sửa được số lượng trên Sapo.`, 'QUOTE_SAPO_LINKED');
  const now = nowIso();
  const meta: Meta = { kind: 'order-sapo-quantity', requestId: crypto.randomUUID(), orderId: order.id, orderRevision: order.revision, requestedBy: by, requestedAt: now,
    items: lines.map(l => ({ sku: l.sku.trim(), name: l.name, unit: l.unit, quantity: l.qty })) };
  const state = { quoteNumber: keyOf(order.id), status: 'requesting', sapoOrderId: order.sapoOrderId, sapoOrderCode: order.sapoOrderCode, message: 'Đang gửi yêu cầu sửa số lượng Sapo.', payloadJson: JSON.stringify(meta), updatedAt: now };
  await tx.insert(sapoOrderStatuses).values(state).onConflictDoUpdate({ target: sapoOrderStatuses.quoteNumber, set: state });
}

export function quantitiesChanged(prior: readonly OrderLineDraft[], next: readonly OrderLineDraft[]) {
  const key = (lines: readonly OrderLineDraft[]) => JSON.stringify(lines.map(l => JSON.stringify([l.sku, l.qty])).sort());
  return key(prior) !== key(next);
}

/** Sau khi đơn đã nhận số lượng mới từ báo giá, vẫn trong giao dịch lưu. */
export async function queueSapoQuantity(tx: Tx, quoteId: string, by: string, prior: readonly OrderLineDraft[], next: readonly OrderLineDraft[]) {
  if (!quantitiesChanged(prior, next)) return;
  const [order] = await tx.select().from(salesOrders).where(eq(salesOrders.quoteId, quoteId)).limit(1);
  if (!order || !(order.sapoOrderId || order.sapoOrderCode || order.sapoPushedAt)) return;
  const [current] = await tx.select().from(sapoOrderStatuses).where(eq(sapoOrderStatuses.quoteNumber,keyOf(order.id))).limit(1);
  if (current?.status !== 'review') await queue(tx, order, by);
}

/** Chỉ đổi trạng thái nếu vẫn là yêu cầu đó và bên nhận chưa kịp claim / báo kết quả. */
async function settleSend(db: Db, orderId: string, requestId: string, status: string, message: string) {
  await db.transaction(async tx => {
    const [row] = await tx.select().from(sapoOrderStatuses).where(eq(sapoOrderStatuses.quoteNumber, keyOf(orderId))).for('update');
    if (row?.status !== 'requesting' || metaOf(row)?.requestId !== requestId) return;
    await tx.update(sapoOrderStatuses).set({ status, message, updatedAt: nowIso() }).where(eq(sapoOrderStatuses.quoteNumber, row.quoteNumber));
  });
}

/** Gửi yêu cầu đang chờ của đơn sang n8n. Lỗi gửi được ghi lại, không làm hỏng việc đã lưu trên CRM. */
export async function dispatchSapoQuantity(env: StaffEnv, orderId: string) {
  const [row] = await env.db.select().from(sapoOrderStatuses).where(eq(sapoOrderStatuses.quoteNumber, keyOf(orderId))).limit(1);
  const meta = metaOf(row);
  if (row?.status !== 'requesting' || !meta) return sapoQuantityState(env, orderId);
  const to = target(env);
  if (!to) { await settleSend(env.db, orderId, meta.requestId, 'failed', 'Chưa cấu hình luồng n8n sửa số lượng Sapo.'); return sapoQuantityState(env, orderId); }
  let status = 'updating', message = 'Đã giao Madam Sen sửa số lượng trên Sapo. Đang chờ kết quả.';
  try {
    const res = await (env.sapoWebhookFetch ?? fetch)(to.url, {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(15_000),
      headers: { 'content-type': 'application/json', accept: 'application/json', authorization: 'Bearer ' + to.token },
      body: JSON.stringify({ schema_version: 1, event: 'crm_update_sapo_order_quantity', action: 'update_quantity', request_id: meta.requestId, crm_order_id: orderId,
        sapo_order_id: row.sapoOrderId, sapo_order_code: row.sapoOrderCode, items: meta.items }),
    });
    const result = await res.json().catch(() => ({})) as { success?: boolean };
    if (!res.ok || result.success !== true) { status = 'failed'; message = `n8n không nhận yêu cầu sửa số lượng (${res.status}). Sapo chưa đổi.`; }
  } catch { status = 'unknown'; message = 'Chưa rõ n8n đã nhận yêu cầu chưa. Kiểm tra số lượng trên Sapo trước khi gửi lại.'; }
  await settleSend(env.db, orderId, meta.requestId, status, message);
  return sapoQuantityState(env, orderId);
}
export async function dispatchSapoQuantityOfQuote(env: StaffEnv, quoteId: string) {
  const [order] = await env.db.select({ id: salesOrders.id }).from(salesOrders).where(eq(salesOrders.quoteId, quoteId)).limit(1);
  return order ? dispatchSapoQuantity(env, order.id) : null;
}

/** Trạng thái cho giao diện; null = đơn chưa từng sửa số lượng qua Sapo. */
export async function sapoQuantityState(env: StaffEnv, orderId: string) {
  const [row] = await env.db.select().from(sapoOrderStatuses).where(eq(sapoOrderStatuses.quoteNumber, keyOf(orderId))).limit(1);
  if (row?.status==='review') return {status:'review',updatedAt:row.updatedAt,canRetry:false,message:row.message || ''};
  if (!row || !metaOf(row)) return null;
  const busy = waiting(row), done = row.status === 'updated';
  return { status: done ? 'updated' : busy ? 'updating' : 'failed', updatedAt: row.updatedAt, canRetry: !done && !busy && !!target(env),
    message: done || busy || ['failed', 'unknown'].includes(row.status) ? row.message ?? '' : 'Quá thời gian chờ, chưa có kết quả từ Sapo. Kiểm tra đơn Sapo trước khi gửi lại.' };
}

export async function retrySapoQuantity(env: StaffEnv, orderId: string, by: string) {
  if (!target(env)) throw new AppError(503, 'Chưa cấu hình luồng n8n sửa số lượng Sapo.', 'SAPO_WEBHOOK_MISSING');
  const [before] = await env.db.select().from(salesOrders).where(eq(salesOrders.id, orderId)).limit(1);
  const draft = before && await checkSapoDraft(env, before);
  await env.db.transaction(async tx => {
    const [order] = await tx.select().from(salesOrders).where(eq(salesOrders.id, orderId)).for('update');
    const [row] = await tx.select().from(sapoOrderStatuses).where(eq(sapoOrderStatuses.quoteNumber, keyOf(orderId))).for('update');
    if (!order || !row || !metaOf(row)) throw new AppError(404, 'Đơn chưa có yêu cầu sửa số lượng Sapo.');
    if (row.status === 'updated') throw new AppError(409, 'Số lượng trên Sapo đã khớp.', 'SAPO_QUANTITY_DONE');
    if (waiting(row)) throw new AppError(409, 'Sapo đang cập nhật. Chờ kết quả trước khi gửi lại.', 'SAPO_QUANTITY_PENDING');
    const blocked = draftProblem(order, draft);
    if (blocked) throw new AppError(409, `${blocked} Chưa gửi lại.`, 'QUOTE_SAPO_LINKED');
    await queue(tx, order, by);
  });
  return dispatchSapoQuantity(env, orderId);
}

type Body = Record<string, unknown>;
const str = (v: unknown, max = 200) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '').trim().slice(0, max);
/** Khoá đơn rồi khoá yêu cầu, đúng thứ tự như khi lưu báo giá. */
async function current(tx: Tx, body: Body) {
  const requestId = str(body.request_id), orderId = str(body.crm_order_id);
  if (!requestId || !orderId) throw new AppError(400, 'Thiếu request_id hoặc crm_order_id.');
  const [order] = await tx.select().from(salesOrders).where(eq(salesOrders.id, orderId)).for('update');
  const [row] = await tx.select().from(sapoOrderStatuses).where(eq(sapoOrderStatuses.quoteNumber, keyOf(orderId))).for('update');
  const meta = metaOf(row);
  if (!order || !row || !meta || meta.requestId !== requestId) throw new AppError(409, 'Yêu cầu đã cũ hoặc không tồn tại. Không sửa đơn Sapo.', 'SAPO_QUANTITY_STALE');
  return { order, row, meta };
}

/** Bên nhận gọi NGAY TRƯỚC khi sửa Sapo; trả số lượng chuẩn từ CRM. */
export async function claimSapoQuantity(env: StaffEnv, body: Body) {
  return env.db.transaction(async tx => {
    const { order, row, meta } = await current(tx, body);
    if (!['requesting', 'updating', 'unknown', 'processing'].includes(row.status)) throw new AppError(409, 'Yêu cầu đã kết thúc. Không sửa đơn Sapo.', 'SAPO_QUANTITY_STALE');
    const reason = await problem(tx, order, meta.items.map(i => ({ sku: i.sku, qty: i.quantity })))
      || (order.sapoOrderId !== row.sapoOrderId ? 'Đơn CRM đã liên kết sang đơn Sapo khác.' : '');
    if (reason) {
      await tx.update(sapoOrderStatuses).set({ status: 'failed', message: `${reason} Sapo chưa đổi.`, updatedAt: nowIso() }).where(eq(sapoOrderStatuses.quoteNumber, row.quoteNumber));
      return { ok: false, message: reason };
    }
    await tx.update(sapoOrderStatuses).set({ status: 'processing', message: 'Madam Sen đang sửa số lượng trên Sapo.', updatedAt: nowIso() }).where(eq(sapoOrderStatuses.quoteNumber, row.quoteNumber));
    return { ok: true, request_id: meta.requestId, crm_order_id: order.id, sapo_order_id: row.sapoOrderId, sapo_order_code: row.sapoOrderCode, items: meta.items };
  });
}

/** `ok` = CRM đã nhận báo cáo (bên gửi thôi gửi lại); đã khớp hay chưa nằm ở `status`. */
export async function finishSapoQuantity(env: StaffEnv, body: Body) {
  return env.db.transaction(async tx => {
    const { row, meta } = await current(tx, body);
    if (row.status === 'updated') return { ok: true, status: 'updated' };
    const save = async (status: string, message: string) => {
      await tx.update(sapoOrderStatuses).set({ status, message: message.slice(0, 500), updatedAt: nowIso() }).where(eq(sapoOrderStatuses.quoteNumber, row.quoteNumber));
      return { ok: true, status, message };
    };
    if (body.status !== 'updated') return save('failed', str(body.message, 400) || 'Madam Sen báo chưa sửa được số lượng trên Sapo.');
    // "Đã sửa" chỉ tính khi đọc lại đúng đơn và đúng từng mã; thừa, thiếu hoặc lặp mã đều là chưa khớp.
    const read = Array.isArray(body.items) ? body.items as Body[] : [];
    const got = new Map(read.map(i => [str(i?.sku), i?.quantity]));
    const same = str(body.sapo_order_id) === row.sapoOrderId && read.length === meta.items.length && meta.items.every(i => got.get(i.sku) === i.quantity);
    return same ? save('updated', 'Số lượng trên Sapo đã khớp với CRM.') : save('failed', 'Số lượng đọc lại từ Sapo không khớp với CRM. Kiểm tra đơn Sapo.');
  });
}
