import { AppError } from '../../../core/errors.ts';
import { fold } from '../../../core/text/fold.ts';

/** Khách tự đến lấy (cửa hàng / kho / nhà máy): không phát sinh chi phí chở, được nhập 0 đ. */
export function isCustomerPickup(carrier: string) {
  const name = fold(carrier);
  if (/\b(ghn|ghtk|lalamove|grab|viettel post|xe cong ty|chanh xe|giao ho|giao hang|van chuyen)\b/.test(name)) return false;
  return /\bkhach\b.*\blay\b|\btu lay\b/.test(name);
}

/**
 * Bắt buộc khi xác nhận "Đã giao" (trừ vận đơn GHN – phí lấy từ hãng): ai chở và chi phí thực tế của chuyến.
 * Chi phí phải > 0, trừ khi khách tự lấy. Xe công ty: nhập chi phí ước tính của chuyến (xăng, công tài xế…), dùng cho lợi nhuận và kế hoạch giao.
 */
export function deliveryCostInput(body: Record<string, unknown>, current: { carrier: string; shippingFee: number }) {
  const raw = body.carrier === undefined || body.carrier === null ? current.carrier : body.carrier;
  if (typeof raw !== 'string') throw new AppError(400, 'Đơn vị chở không hợp lệ.');
  const carrier = raw.trim().slice(0, 200);
  if (!carrier) throw new AppError(400, 'Chọn ai chở chuyến này (xe công ty, Lalamove, chành…) trước khi xác nhận đã giao.', 'DELIVERY_COST_REQUIRED');
  // Không gửi chi phí → giữ chi phí đã nhập lúc lên lịch (kho không xem được số này); chưa có thì bắt buộc nhập.
  const value = body.shippingFee === undefined || body.shippingFee === null || body.shippingFee === '' ? (current.shippingFee > 0 ? current.shippingFee : null) : body.shippingFee;
  if (value === null) throw new AppError(400, 'Nhập chi phí thực tế của chuyến giao trước khi xác nhận đã giao.', 'DELIVERY_COST_REQUIRED');
  const fee = typeof value === 'number' ? value : typeof value === 'string' && /^\s*\d+(\.\d+)?\s*$/.test(value) ? Number(value) : NaN;
  if (!Number.isFinite(fee) || fee < 0 || fee > 1e10) throw new AppError(400, 'Chi phí giao hàng không hợp lệ.');
  if (fee === 0 && !isCustomerPickup(carrier)) throw new AppError(400, 'Chi phí chuyến giao phải lớn hơn 0 (chỉ khách tự lấy mới được 0 đ).', 'DELIVERY_COST_REQUIRED');
  return { carrier, shippingFee: Math.round(fee) };
}
