import { and, asc, eq, inArray, isNull, lt, ne, or, sql } from 'drizzle-orm';
import type { AnyDb } from '../../../core/db/client.ts';
import { receiptJobs, supplierOrderEvents, supplierReceipts } from '../schema.ts';
import { lockReceiptForWrite, receiptLink } from './receipt-outbox.ts';

/**
 * Hàng chờ dự phòng phiếu nhập hàng NCC: việc Madam Sen tạo phiếu nhập Sapo đã lỗi / cần xem lại, hoặc treo quá `cutoff`.
 * Bỏ phiếu đã huỷ, không cần Sapo hoặc đã có phiếu Sapo. Chỉ đọc (docs/DONG-BO-SAPO.md mục 4).
 */
export async function receiptSapoFallbackItems(db: AnyDb, cutoff: string, limit = 100) {
  const rows = await db.select({ job: receiptJobs, receiptNo: supplierReceipts.receiptNo }).from(receiptJobs)
    .innerJoin(supplierReceipts, eq(supplierReceipts.id, receiptJobs.receiptId))
    .where(and(
      isNull(supplierReceipts.cancelledAt), eq(supplierReceipts.createSapo, true), ne(supplierReceipts.sapoStatus, 'done'), eq(supplierReceipts.sapoReceiptId, ''),
      or(inArray(receiptJobs.status, ['failed', 'needs_review']), and(inArray(receiptJobs.status, ['queued', 'processing', 'callback_pending']), lt(receiptJobs.updatedAt, cutoff))),
    )).orderBy(asc(receiptJobs.updatedAt)).limit(limit);
  return rows.map(({ job, receiptNo }) => {
    let payload: unknown = null; try { payload = JSON.parse(job.payload); } catch { /* giữ null */ }
    return { type: 'receipt' as const, code: receiptNo, status: job.status, message: job.lastError, since: job.updatedAt, crmId: job.receiptId, attempts: job.attempts, payload };
  });
}

/** Phiếu có thể tự đối soát: chưa huỷ, cần Sapo, chưa có liên kết, job không đang chạy và đã lỗi / cần xem lại / treo quá `cutoff`. */
export async function receiptsToAutoReconcile(db: AnyDb, cutoff: string, limit = 40, offset = 0) {
  return db.select({ id: supplierReceipts.id, receiptNo: supplierReceipts.receiptNo }).from(receiptJobs)
    .innerJoin(supplierReceipts, eq(supplierReceipts.id, receiptJobs.receiptId))
    .where(and(
      isNull(supplierReceipts.cancelledAt), eq(supplierReceipts.createSapo, true), ne(supplierReceipts.sapoStatus, 'done'), isNull(supplierReceipts.sapoVerifiedAt),
      eq(supplierReceipts.sapoReceiptId, ''), eq(supplierReceipts.sapoPurchaseOrderId, ''),
      or(inArray(receiptJobs.status, ['failed', 'needs_review']), and(inArray(receiptJobs.status, ['queued', 'processing', 'callback_pending']), lt(receiptJobs.updatedAt, cutoff))),
    )).orderBy(asc(receiptJobs.updatedAt), asc(receiptJobs.receiptId)).limit(limit).offset(offset);
}

/**
 * Ghi liên kết Sapo đã xác minh (do Manager bấm "Tự đối soát với Sapo"). Kiểm lại trong giao dịch: phiếu vẫn chưa có liên kết,
 * job không còn lease / đang giao, phiếu Sapo chưa gắn cho phiếu CRM khác. Chỉ ghi trường liên kết + job + nhật ký; không đổi tồn / tiền.
 */
export async function linkReceiptFromSapo(db: AnyDb, receiptId: string, link: { purchaseOrderId: string; receiptId: string; receiptCode: string; url: string }, actorId: string, cutoff: string) {
  return db.transaction(async tx => {
    const r = await lockReceiptForWrite(tx, receiptId);
    if (!r || r.cancelledAt || !r.createSapo) return 'Phiếu đã huỷ hoặc không cần Sapo.';
    if (r.sapoVerifiedAt || r.sapoStatus === 'done' || r.sapoPurchaseOrderId || r.sapoReceiptId || r.sapoReceiptCode || r.sapoReceiptUrl) return 'Phiếu đã có liên kết Sapo.';
    const [j] = await tx.select().from(receiptJobs).where(eq(receiptJobs.receiptId, receiptId)).for('update');
    const now = new Date().toISOString();
    if (!j) return 'Phiếu chưa có job Sapo.';
    if ((j.leaseUntil && j.leaseUntil > now) || (j.dispatchUntil && j.dispatchUntil > now)) return 'Madam Sen đang xử lý phiếu này.';
    if (!['failed', 'needs_review'].includes(j.status) && j.updatedAt >= cutoff) return 'Phiếu vừa gửi, chờ Madam Sen.';
    if (j.status === 'done') return 'Job đã xong.';
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'sapo-receipt:' + link.receiptId}))`);
    const [other] = await tx.select({ id: supplierReceipts.id }).from(supplierReceipts).where(eq(supplierReceipts.sapoReceiptId, link.receiptId)).limit(1);
    if (other && other.id !== receiptId) return 'Phiếu Sapo đã gắn với phiếu CRM khác.';
    const before = receiptLink(r);
    const after = { sapoPurchaseOrderId: link.purchaseOrderId, sapoReceiptId: link.receiptId, sapoReceiptCode: link.receiptCode, sapoReceiptUrl: link.url, sapoVerifiedAt: now, sapoStatus: 'done' as const, sapoUpdatedAt: now };
    await tx.update(supplierReceipts).set({ ...after, sapoNote: 'Đã xác minh phiếu Sapo khi Manager bấm tự đối soát.', sapoUpdatedBy: actorId }).where(eq(supplierReceipts.id, receiptId));
    await tx.update(receiptJobs).set({ status: 'done', lastError: '', leaseUntil: null, leaseToken: null, dispatchToken: null, dispatchUntil: null, updatedAt: now }).where(eq(receiptJobs.receiptId, receiptId));
    await tx.insert(supplierOrderEvents).values({ id: crypto.randomUUID(), shipmentId: r.shipmentId, at: now, actorId, action: 'sapo_reconcile',
      summary: `${r.receiptNo}: tự đối soát Sapo ${link.receiptCode}`, data: JSON.stringify({ receiptId, before, after, source: 'auto_reconcile' }) });
    return null;
  });
}
