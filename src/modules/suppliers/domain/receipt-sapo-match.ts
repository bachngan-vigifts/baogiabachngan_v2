/**
 * TỰ ĐỐI SOÁT PHIẾU NHẬP với đơn nhập Sapo mà Madam Sen đã tạo nhưng không báo được về CRM.
 * Chỉ nhận khi CHẮC CHẮN: đúng mã PNH, ghi chú có đúng `crm_receipt_id`, đơn nhập không huỷ và có đúng một phiếu nhập kho.
 * Hàm thuần: không gọi mạng / DB.
 */
export interface SapoPurchaseOrderLite {
  id: number | string; code?: string | null; note?: string | null; status?: string | null;
  receipts?: { id?: number | string | null; code?: string | null; status?: string | null }[] | null;
}
export type ReceiptSapoMatch =
  | { ok: true; purchaseOrderId: string; receiptId: string; receiptCode: string }
  | { ok: false; reason: string };

export function matchSapoPurchaseOrder(receipt: { id: string; receiptNo: string }, orders: SapoPurchaseOrderLite[], base: string): ReceiptSapoMatch & { url?: string } {
  const tag = `crm_receipt_id=${receipt.id}`;
  const hits = orders.filter(o => (o.code ?? '').trim() === receipt.receiptNo && (o.note ?? '').split(/[\s|]+/).includes(tag));
  if (!hits.length) return { ok: false, reason: 'Không thấy đơn nhập Sapo đúng mã phiếu và mã CRM.' };
  const live = hits.filter(o => o.status !== 'cancelled');
  if (!live.length) return { ok: false, reason: 'Đơn nhập Sapo tương ứng đã huỷ.' };
  if (live.length > 1) return { ok: false, reason: `Có ${live.length} đơn nhập Sapo cùng mã; cần người chọn.` };
  const po = live[0]!, receipts = (po.receipts ?? []).filter(r => r.status !== 'cancelled' && r.id != null && r.code);
  if (!receipts.length) return { ok: false, reason: 'Đơn nhập Sapo chưa có phiếu nhập kho.' };
  if (receipts.length > 1) return { ok: false, reason: 'Đơn nhập Sapo có nhiều phiếu nhập kho; cần người chọn.' };
  const purchaseOrderId = String(po.id), r = receipts[0]!;
  if (!/^[1-9]\d*$/.test(purchaseOrderId) || !/^[1-9]\d*$/.test(String(r.id))) return { ok: false, reason: 'ID Sapo không hợp lệ.' };
  return { ok: true, purchaseOrderId, receiptId: String(r.id), receiptCode: String(r.code).trim(), url: `${base.replace(/\/+$/, '')}/purchase_orders/${purchaseOrderId}` };
}
