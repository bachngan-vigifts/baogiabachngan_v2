const labels={ready_to_pick:'Chờ lấy hàng',picking:'Đang lấy hàng',money_collect_picking:'Đang thu tiền khi lấy',picked:'Đã lấy hàng',storing:'Đang ở kho',transporting:'Đang vận chuyển',sorting:'Đang phân loại',delivering:'Đang giao hàng',money_collect_delivering:'Đang giao và thu tiền',delivered:'Đã giao thành công',delivery_fail:'Giao chưa thành công',delivery_failed:'Giao chưa thành công',waiting_to_return:'Chờ hoàn hàng',return:'Chuyển hoàn',returning:'Đang hoàn hàng',return_transporting:'Đang vận chuyển hoàn',return_sorting:'Đang phân loại hoàn',returned:'Đã hoàn hàng',return_fail:'Hoàn hàng chưa thành công',cancel:'Đã huỷ',cancelled:'Đã huỷ',exception:'Cần kiểm tra',damage:'Hư hỏng',lost:'Thất lạc'};
export const ghnStatusLabel=value=>labels[String(value||'').toLowerCase()]||value||'Chưa cập nhật trạng thái GHN';
/** Carrier snapshot only. Rendering never calls GHN or infers delivery from manual status. */
export function ghnOrderSummary(shipments=[],esc=String){return shipments.map(s=>`<small class="ghn-order-tracking"><a href="#/deliveries?deliveryId=${esc(encodeURIComponent(s.id))}">GHN ${esc(s.trackingCode)}</a><span>${esc(ghnStatusLabel(s.trackingStatus))}</span></small>`).join('');}

export function webCodReconciliation(order){
  const settlement=order.orderCodSettlement;
  if(!settlement)return 'Đối soát COD của đơn web: chưa xác minh khoản GHN chuyển về.';
  const money=value=>Number(value).toLocaleString('vi-VN')+' đ';
  return 'Đối soát COD của đơn web (chưa xác minh vận đơn): thực nhận '+money(settlement.net)+' · phí đã cấn trừ '+money(settlement.fee)+' · tổng đã đối chiếu '+money(settlement.net+settlement.fee)+'.';
}

export function posCodSettlementText(trip){
  if(!trip.codSettlement)return '';
  const {net,fee}=trip.codSettlement;
  return 'Đối soát COD · Thực nhận: '+net.toLocaleString('vi-VN')+' đ · Phí GHN đã cấn trừ: '+fee.toLocaleString('vi-VN')+' đ';
}
