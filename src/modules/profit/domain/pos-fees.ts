/**
 * PHÍ ĐƠN POS cho phân tích lợi nhuận (giai đoạn 2 · PR-B) – hàm thuần.
 *  - Thu của khách: phí dịch vụ + phí ship trên bill POS (`posSnapshot.fees`), quy về CHƯA VAT, trừ phần đã hoàn khi trả hàng
 *    (phiếu trả có hiệu lực công nợ; số hoàn gồm VAT → quy theo tỉ lệ chưa VAT của bill).
 *  - Chi trả GHN: `posSnapshot.ghn.fee` – số GHN báo lúc tạo vận đơn (GIẢ ĐỊNH: đã gồm VAT, tính nguyên số vì chưa khấu trừ thuế đầu vào).
 *  - Chống tính hai lần: đơn CRM trừ phí ship qua lịch giao (`deliveries.shippingFee`, chỉ khi báo giá ghi bên bán trả); đơn POS
 *    không có báo giá nên phần đó luôn 0 → chỉ dùng `ghn.fee` ở đây. Phiếu chi sổ quỹ trả GHN (nếu có) KHÔNG tính là chi phí ở PR-D.
 *  - Phí in / khắc / gói quà: là doanh thu khi Manager đã nhập giá vốn phần đó (trừ đi); chưa nhập → chưa tính (đơn "chờ duyệt phí").
 *  - Phí quẹt thẻ / cổng thanh toán: CRM chưa ghi nhận thanh toán thẻ → chưa có dữ liệu, không tự đoán tỉ lệ.
 */
import { snapshotPosFees } from '../../sales/domain/pos-fees.ts';

export interface PosFeeService { name: string; quantity: number; subtotal: number }
/**
 * `feeRevenue` = phí dịch vụ + phí ship khách trả (chưa VAT, đã trừ phần hoàn) = `serviceRevenue` + `shippingRevenue`.
 * Phí dịch vụ (in / khắc / gói quà…) chỉ được tính khi Manager đã duyệt giá vốn của phần này (bảng pos_service_fee_costs).
 */
export interface PosFeeFacts { feeRevenue: number; serviceRevenue: number; shippingRevenue: number; services: PosFeeService[]; carrierFee: number; carrierKnown: boolean }
export function posFeeFacts(snapshotJson: string | null | undefined, refundedFeesGross: number): PosFeeFacts {
  let snap: { fees?: never; ghn?: { fee?: unknown; orderCode?: unknown } } = {};
  try { snap = JSON.parse(snapshotJson || '{}') ?? {}; } catch { snap = {}; }
  let feeRevenue = 0, serviceRevenue = 0, services: PosFeeService[] = [];
  if (snap.fees) {
    const f = snapshotPosFees(snap as never), net = f.subtotal, gross = f.total;
    const refundNet = gross > 0 ? Math.min(net, Math.max(0, refundedFeesGross) * net / gross) : 0;
    feeRevenue = Math.max(0, Math.round(net - refundNet));
    // Phần hoàn chia đều theo tỉ lệ giữa phí dịch vụ và phí ship.
    serviceRevenue = net > 0 ? Math.min(feeRevenue, Math.max(0, Math.round(f.service.subtotal * (net - refundNet) / net))) : 0;
    services = f.services.filter(x => x.subtotal > 0).map(x => ({ name: x.name, quantity: x.quantity, subtotal: x.subtotal }));
  }
  const fee = Number(snap.ghn?.fee);
  const carrierKnown = !!snap.ghn && Number.isFinite(fee) && fee >= 0;
  return { feeRevenue, serviceRevenue, shippingRevenue: feeRevenue - serviceRevenue, services, carrierFee: carrierKnown ? Math.round(fee) : 0, carrierKnown };
}
