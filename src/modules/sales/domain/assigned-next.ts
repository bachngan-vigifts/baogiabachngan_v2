import type { Receivable } from './sales.ts';
import type { salesOrders, salesContracts, deliveries, packingSlips } from '../schema.ts';

type Context = {
  status: typeof salesOrders.$inferSelect.status;
  submittedAt: string | null;
  contractStatus: typeof salesContracts.$inferSelect.status | null;
  invoiceStatus: typeof salesOrders.$inferSelect.invoiceStatus;
  liquidation: string | null;
  held: boolean;
  debt?: Receivable;
  trips: (typeof deliveries.$inferSelect.status)[];
  slips: Pick<typeof packingSlips.$inferSelect,'status'|'source'|'planSource'>[];
};

// Guidance only. Approval, stock, collection and liquidation checks stay in the detail screens.
export function assignedNext(c: Context) {
  const hint = (stage:string, action:string, detail:string) => ({stage,action,detail});
  const doc = c.contractStatus ? 'HĐKT' : 'đơn hàng';
  if (c.status==='cancelled' || c.contractStatus==='cancelled') return hint('Đã huỷ','Không cần xử lý','');
  if (c.status==='draft') return c.submittedAt
    ? hint('Phê duyệt','Theo dõi duyệt '+doc,'Kiểm tra yêu cầu bổ sung')
    : hint('Hồ sơ','Kiểm tra và trình duyệt','Rà soát bản in '+doc);
  if (c.trips.includes('failed')) return hint('Giao hàng','Xử lý chuyến giao thất bại','Kiểm tra lý do trước khi hẹn lại');
  if (c.trips.includes('in_transit')) return hint('Giao hàng','Theo dõi chuyến đang giao','Xác nhận khi khách nhận hàng');
  if (c.contractStatus==='draft') return hint('Hồ sơ','In HĐKT nếu chưa có bản ký','Theo dõi xác nhận ký');
  const debt = c.debt;
  if (c.held) return hint('Thanh toán','Đối chiếu tiền đang giữ','Xác nhận với kế toán trước khi thu thêm');
  if (c.status!=='delivered' && debt && debt.deposit>debt.depositPaid && debt.balance>0)
    return hint('Đặt cọc','Kiểm tra khoản cọc','Đối chiếu phần còn thiếu với kế toán');
  const slips = c.slips.filter(s=>s.status!=='cancelled');
  if (c.status!=='delivered' || c.trips.includes('planned')) {
    if (c.status==='delivered') return hint('Giao hàng','Đối chiếu lịch giao còn mở','Đơn đã báo giao xong');
    if (slips.some(s=>s.status==='draft' && (s.planSource==='purchase'||s.source==='supplier')))
      return hint('Nguồn hàng','Kiểm tra đơn mua NCC','Đặt hàng nếu chưa có đơn mua');
    if (slips.some(s=>s.status==='sent')) return hint('Đóng gói','Theo dõi kho soạn hàng','Kiểm tra số lượng thực lấy');
    if (slips.some(s=>s.status==='draft')) return hint('Đóng gói','Kiểm tra phiếu và gửi kho','Đối chiếu nguồn hàng');
    if (c.trips.includes('planned')) return hint('Giao hàng','Chuẩn bị giao theo lịch','Kiểm tra hàng và điểm giao');
    if (c.trips.includes('delivered')) return hint('Giao hàng','Đối chiếu số lượng đã giao','Lên lịch đợt tiếp nếu còn hàng');
    if (c.status==='delivering') return hint('Giao hàng','Kiểm tra tiến độ giao','Đối chiếu các chuyến của đơn');
    if (slips.length) return hint('Lịch giao','Lên lịch giao hàng','Xác nhận ngày và điểm giao');
    return hint('Nguồn hàng',c.contractStatus?'Kiểm tra nguồn hàng':'In đơn hàng nếu cần','Kiểm tồn và đặt hàng NCC nếu thiếu');
  }
  if (!debt || debt.due<=0 || debt.balance<0) return hint('Thanh toán','Đối chiếu công nợ','Kiểm tra lịch thu và các phiếu đã ghi');
  if (debt.balance>0) return hint('Thanh toán',debt.paid>0?'Theo dõi thu phần còn lại':'Theo dõi thu tiền',
    debt.overdue>0?'Có khoản quá hạn':'Đối chiếu theo lịch thanh toán');
  if (c.invoiceStatus==='requested') return hint('Hoá đơn','Theo dõi xuất hoá đơn','Kiểm tra với kế toán');
  if (c.liquidation==='approved') return hint('Thanh lý','Đã duyệt thanh lý','');
  if (c.liquidation==='pending') return hint('Thanh lý','Theo dõi duyệt thanh lý','');
  return hint('Thanh lý','Kiểm tra điều kiện thanh lý','Đối chiếu chứng từ giao nhận và xuất kho');
}
