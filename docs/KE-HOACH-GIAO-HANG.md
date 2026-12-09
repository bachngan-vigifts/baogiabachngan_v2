# Kế hoạch giao hàng – gom chuyến tối ưu chi phí

Mục tiêu: gom chuyến giao khách, chuyến lấy hàng nhà máy Minh Long và hàng gửi / nhận ở xưởng in khi lịch trùng ngày hoặc lệch ±1–2 ngày. AI gợi ý cách gom; người lập kế hoạch bấm áp dụng.

## Đã chốt với Anh Thái (09/12/2026)
1. **Bắt buộc nhập chi phí:** xác nhận "Đã giao" phải có ai chở + chi phí thực tế của chuyến (> 0; chỉ "Khách tự lấy" được 0 đ). Vận đơn GHN lấy phí từ hãng nên không hỏi.
2. **Địa chỉ chuẩn hoá:** mọi địa chỉ giao quy về phường / xã hiện hành (34 tỉnh, 2 cấp từ 01/07/2025) + "khu vực" là quận / huyện cũ chiếm phần lớn phường đó (vd Phường Hạnh Thông → Gò Vấp) để gom theo vùng quen thuộc.
3. **Xưởng in:** ngày của việc gửi / lấy hàng ở xưởng = ngày giao trên đơn hàng / HĐKT.

## Bước 1 (PR này, cần migration `20261209100000_address_areas.sql`)
- `src/modules/sales/domain/delivery-cost.ts`: luật chi phí; `PUT /deliveries/:id/status` áp khi "Đã giao". Không gửi chi phí thì giữ chi phí đã nhập lúc lên lịch (kho không xem được số này); chưa có thì báo `DELIVERY_COST_REQUIRED`.
- Hộp "Xác nhận đã giao" có ô Ai chở + Chi phí chuyến. Bỏ nút "Đã giao" nhanh ở Sơ đồ quy trình (cần nhập chi phí).
- `src/modules/customers/domain/address-area.ts` + `data/admin-units-2025.json` (danh mục GSO, xem `data/NOTICE-admin-units.md`): đọc địa chỉ mới và địa chỉ cũ (đổi phường / quận cũ sang phường mới, kể cả phường đã sáp nhập trước 2025). Chỉ nhận đoạn có tiền tố Phường / Xã / Quận…; không chắc thì để người dùng chọn.
- Bảng `address_areas`: lần nhân viên chọn tay phường / xã cho một địa chỉ; áp cho mọi chứng từ cùng địa chỉ (không phân biệt dấu, hoa thường).
- Trang Lịch giao: mỗi chuyến có nhãn "Phường · khu vực"; chưa rõ thì nhãn cảnh báo, bấm để chọn.

## Các bước sau
2. **Bảng kế hoạch:** gom ba nguồn việc thành "điểm dừng" (chuyến giao; đơn mua / phiếu lấy hàng trước Minh Long theo ngày hàng về / ngày lấy; phiếu đóng gói gửi xưởng in theo ngày giao của đơn), xếp chuyến, in phiếu chạy xe.
3. **Gợi ý gom chuyến:** thuật toán trên máy chủ (cùng khu vực, khoảng ngày cho phép, tải trọng, chi phí lịch sử theo khu vực / đơn vị chở) + AI đọc ghi chú tự do và giải thích gợi ý. AI chỉ gợi ý, không tự dời lịch; dời ngày báo Sale phụ trách, có lịch sử.

## Còn cần Anh Thái chốt
Đội xe (số xe, tải trọng, chi phí / chuyến), Minh Long tự chở hay mình lên lấy, đơn nào không được dời ngày, ai lập kế hoạch và ai được bấm áp dụng gợi ý.
