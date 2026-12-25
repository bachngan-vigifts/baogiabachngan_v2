import { and, asc, eq, inArray, isNull, lt, ne, or } from 'drizzle-orm';
import type { AnyDb } from '../../../core/db/client.ts';
import { receiptJobs, supplierReceipts } from '../schema.ts';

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
