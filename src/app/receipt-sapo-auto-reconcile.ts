import type { AnyDb } from '../core/db/client.ts';
import type { Router } from '../core/http/router.ts';
import { json, readJson } from '../core/http/router.ts';
import { AppError } from '../core/errors.ts';
import type { SessionState, StaffEnv } from '../modules/staff/api/auth-routes.ts';
import { DEFAULT_SAPO_BASE } from '../modules/integrations/api/sapo-client.ts';
import { withSapoSession } from '../modules/integrations/api/sapo-pull.ts';
import { linkReceiptFromSapo, receiptsToAutoReconcile } from '../modules/suppliers/api/receipt-sapo-fallback.ts';
import { matchSapoPurchaseOrder, type SapoPurchaseOrderLite } from '../modules/suppliers/domain/receipt-sapo-match.ts';

/**
 * "TỰ ĐỐI SOÁT VỚI SAPO" (Manager): với phiếu nhập NCC Madam Sen đã lỗi / treo, CRM dùng phiên Sapo đã lưu để CHỈ ĐỌC
 * đơn nhập Sapo theo mã phiếu, và chỉ gắn liên kết khi khớp chắc chắn (mã PNH + crm_receipt_id trong ghi chú, đúng một phiếu nhập kho).
 * Không tạo / sửa gì trên Sapo; không đổi tồn / tiền. Mỗi lần tối đa 60 phiếu; `offset` = số phiếu đã bỏ qua ở các lượt trước. `dryRun` chỉ xem trước.
 */
const STALE_MINUTES = 30;

export function registerReceiptSapoAutoReconcile(router: Router<StaffEnv>) {
  router.post('/supplier-receipts/sapo-auto-reconcile', async c => {
    const m = (c.state.session as SessionState).member;
    if (m.role !== 'manager') throw new AppError(403, 'Chỉ Manager được tự đối soát phiếu nhập với Sapo.');
    const body = await readJson(c.req, 2_000), dryRun = body.dryRun === true;
    const limit = Math.min(60, Math.max(1, Math.floor(Number(body.limit) || 40)));
    // Phiếu bỏ qua vẫn ở lại danh sách; giao diện gửi số đã bỏ qua để lượt sau đọc tiếp.
    const offset = Math.min(5_000, Math.max(0, Math.floor(Number(body.offset) || 0)));
    const db = c.env.db as AnyDb, cutoff = new Date(Date.now() - STALE_MINUTES * 60_000).toISOString();
    const candidates = await receiptsToAutoReconcile(db, cutoff, limit, offset);
    const base = c.env.sapoAdminBase || DEFAULT_SAPO_BASE;
    const linked: { receiptNo: string; sapoCode: string; sapoUrl: string }[] = [], skipped: { receiptNo: string; reason: string }[] = [];
    if (candidates.length) await withSapoSession(c, async api => {
      for (const r of candidates) {
        const found = await api.get(`/purchase_orders.json?limit=10&query=${encodeURIComponent(r.receiptNo)}`);
        const orders = Array.isArray(found.purchase_orders) ? found.purchase_orders as SapoPurchaseOrderLite[] : [];
        const match = matchSapoPurchaseOrder(r, orders, base);
        if (!match.ok) { skipped.push({ receiptNo: r.receiptNo, reason: match.reason }); continue; }
        if (dryRun) { linked.push({ receiptNo: r.receiptNo, sapoCode: match.receiptCode, sapoUrl: match.url! }); continue; }
        const refused = await linkReceiptFromSapo(db, r.id, { purchaseOrderId: match.purchaseOrderId, receiptId: match.receiptId, receiptCode: match.receiptCode, url: match.url! }, m.id, cutoff);
        if (refused) skipped.push({ receiptNo: r.receiptNo, reason: refused });
        else linked.push({ receiptNo: r.receiptNo, sapoCode: match.receiptCode, sapoUrl: match.url! });
      }
    });
    return json({ dryRun, checked: candidates.length, linked, skipped, more: candidates.length === limit });
  }, 'business');
}
