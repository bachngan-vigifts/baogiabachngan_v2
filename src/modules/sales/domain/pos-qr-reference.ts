import { documentDate } from '../../../core/document-number.ts';
/** Server-owned reservation in the existing QR cart JSON; legacy requests have no reserved number. */
export function reservedPosOrderNo(cart: string): string | null {
  try {
    const value: unknown = JSON.parse(cart).reservedOrderNo;
    if (typeof value !== 'string') return null;
    const old = /^POS_(\d{4})(\d{2})(\d{2})_\d{3,}$/.exec(value), current = /^POS_(?:(?:LOCK|ML)_)?\d{3,}_(\d{2})(\d{2})(\d{4})$/.exec(value);
    if (!old && !current) return null;
    documentDate(old ? `${old[1]}-${old[2]}-${old[3]}` : `${current![3]}-${current![2]}-${current![1]}`);
    return value;
  } catch { return null; }
}
/** Số đơn QR đã cấp: có mã cửa hàng (POS_LOCK_/POS_ML_) hoặc số chung POS_ của quầy không thuộc cửa hàng (vd Sale Admin). */
export const POS_ISSUED_ORDER_NO = /^POS_(?:(?:LOCK|ML)_)?\d{3,}_\d{8}$/;
/** POS_LOCK_001_23112026 → POS_LOCK; POS_001_23112026 → POS. So khớp đúng tiền tố của quầy, không chỉ phần đầu chuỗi. */
export const posOrderNoPrefix = (orderNo: string) => orderNo.replace(/_\d{3,}_\d{8}$/, '');
export function posQrContent(request: { id: string; cart: string }): string {
  const orderNo = reservedPosOrderNo(request.cart);
  return orderNo ? `Thanh toán đơn ${orderNo}` : 'POS ' + request.id.replaceAll('-', '').slice(0, 12);
}
export const normalizePosReference = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
export function matchesPosQrReference(request: { id: string; cart: string }, normalized: string): boolean {
  const orderNo = reservedPosOrderNo(request.cart);
  const token = normalizePosReference(orderNo || 'POS ' + request.id.replaceAll('-', '').slice(0, 12));
  if (!orderNo) return normalized.includes(token); // QR issued before order-number reservations.
  let offset = normalized.indexOf(token);
  while (offset >= 0) {
    const after = normalized[offset + token.length] || '';
    if (!after || !(orderNo ? /[0-9]/ : /[A-F0-9]/).test(after)) return true;
    offset = normalized.indexOf(token, offset + token.length);
  }
  return false;
}

// Ngân hàng bỏ dấu "_": POSML00123112026 → POS_ML_001_23112026 (có mã cửa hàng), POS00123112026 → POS_001_23112026.
export const posQrOrderNumbers = (normalized: string): string[] => [...new Set((normalized.match(/POS(?:LOCK|ML)?[0-9]{11,}/g) || []).flatMap(token => {
  const store = /^POS(LOCK|ML)/.exec(token)?.[1], digits = token.slice(store ? 3 + store.length : 3);
  // Ngân hàng có thể gắn số liền sau mã (vd "POSLOCK00226122026.159063909" → bỏ dấu thành một dãy số):
  // thử mọi điểm cắt, chỉ giữ số thứ tự ≥ 3 chữ số + ngày ddmmyyyy hợp lệ.
  if (store) return Array.from({ length: digits.length - 10 }, (_, i) => digits.slice(0, 11 + i))
    .filter(part => /^20[2-9][0-9]$/.test(part.slice(-4)))
    .map(part => `POS_${store}_${part.slice(0, -8)}_${part.slice(-8)}`)
    .filter(no => reservedPosOrderNo(JSON.stringify({ reservedOrderNo: no })) != null);
  return [`POS_${digits.slice(0, 8)}_${digits.slice(8)}`, `POS_${digits.slice(0, -8)}_${digits.slice(-8)}`]
    .filter(no => reservedPosOrderNo(JSON.stringify({ reservedOrderNo: no })) != null);
}))];

/**
 * Nội dung chuyển khoản → các dạng đã chuẩn hoá để dò mã QR POS: cả chuỗi, và từng đoạn giữa các dấu câu
 * (ngân hàng hay nối số tài khoản / mã giao dịch bằng dấu chấm ngay sau mã: "…POSLOCK00226122026.159063909 tai ACB").
 */
const REFERENCE_BREAK = /[.,;:/\\|()[\]{}#+=*'"!?]+/;
export const posReferenceForms = (content: string): string[] =>
  [...new Set([normalizePosReference(content), ...content.split(REFERENCE_BREAK).map(normalizePosReference)].filter(Boolean))];
export const posQrOrderNumbersInContent = (content: string): string[] => {
  // Ưu tiên mã nằm gọn trong một đoạn (có dấu câu ngăn cách): dãy số dính phía sau không còn tạo mã giả.
  const [whole, ...parts] = posReferenceForms(content), exact = [...new Set(parts.flatMap(posQrOrderNumbers))];
  return exact.length ? exact : posQrOrderNumbers(whole ?? '');
};
export const matchesPosQrReferenceInContent = (request: { id: string; cart: string }, content: string): boolean =>
  posReferenceForms(content).some(form => matchesPosQrReference(request, form));
