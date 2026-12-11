# Kế hoạch giao hàng – gom chuyến tối ưu chi phí

Mục tiêu: gom chuyến giao khách, chuyến lấy hàng nhà máy Minh Long và hàng gửi / nhận ở xưởng in khi lịch trùng ngày hoặc lệch ±1–2 ngày. AI gợi ý cách gom; người lập kế hoạch bấm áp dụng.

## Đã chốt với Anh Thái (09/12/2026)
1. **Bắt buộc nhập chi phí:** xác nhận "Đã giao" phải có ai chở + chi phí thực tế của chuyến (> 0; chỉ "Khách tự lấy" được 0 đ). Vận đơn GHN lấy phí từ hãng nên không hỏi.
2. **Địa chỉ chuẩn hoá:** mọi địa chỉ giao quy về phường / xã hiện hành (34 tỉnh, 2 cấp từ 01/07/2025) + "khu vực" là quận / huyện cũ chiếm phần lớn phường đó (vd Phường Hạnh Thông → Gò Vấp) để gom theo vùng quen thuộc.
3. **Xưởng in:** ngày của việc gửi / lấy hàng ở xưởng = ngày giao trên đơn hàng / HĐKT.

## Bước 1 (đã xong – PR #985, migration `20261209100000_address_areas.sql` đã chạy)
- `src/modules/sales/domain/delivery-cost.ts`: luật chi phí; `PUT /deliveries/:id/status` áp khi "Đã giao". Không gửi chi phí thì giữ chi phí đã nhập lúc lên lịch (kho không xem được số này); chưa có thì báo `DELIVERY_COST_REQUIRED`.
- Hộp "Xác nhận đã giao" có ô Ai chở + Chi phí chuyến. Bỏ nút "Đã giao" nhanh ở Sơ đồ quy trình (cần nhập chi phí).
- `src/modules/customers/domain/address-area.ts` + `data/admin-units-2025.json` (danh mục GSO, xem `data/NOTICE-admin-units.md`): đọc địa chỉ mới và địa chỉ cũ (đổi phường / quận cũ sang phường mới, kể cả phường đã sáp nhập trước 2025). Chỉ nhận đoạn có tiền tố Phường / Xã / Quận…; không chắc thì để người dùng chọn.
- Bảng `address_areas`: lần nhân viên chọn tay phường / xã cho một địa chỉ; áp cho mọi chứng từ cùng địa chỉ (không phân biệt dấu, hoa thường).
- Trang Lịch giao: mỗi chuyến có nhãn "Phường · khu vực"; chưa rõ thì nhãn cảnh báo, bấm để chọn.

## Bước 2 – Xếp xe thuê (cần migration `20261210090000_delivery_trips.sql`)
Đã chốt thêm (09/12/2026): **không có xe riêng, mọi chuyến thuê đối tác ngoài** (Lalamove, xe tải thuê, chành…). Mục tiêu: thuê ít chuyến nhất, tổng tiền thấp nhất.
Giả định đang áp (Anh Thái đổi được): hàng Minh Long mình thuê xe lên nhà máy lấy; giao khách được dời **sớm hơn tối đa 2 ngày**, không dời trễ (muốn trễ thì Sale đổi ngày hẹn với khách trước); Manager + Sale Admin (quyền mới "Xếp xe" – `deliveries.plan`) được xếp chuyến.
- Bảng `delivery_trips` (một lần thuê xe: ngày, đối tác, xe, tài xế, tiền thuê) + `delivery_trip_stops` (tham chiếu chứng từ gốc, mỗi chứng từ một chuyến). Điểm dừng lấy từ: chuyến giao chưa giao (trừ vận đơn GHN), phiếu đóng gói gửi xưởng in (ngày = ngày giao của đơn), đơn mua NCC Minh Long đã duyệt chưa nhận (ngày hàng về), phiếu lấy hàng trước có phân bổ Minh Long (ngày lấy).
- Cửa sổ ngày: giao khách / gửi xưởng = [hẹn − 2, hẹn]; lấy hàng NCC = ngày ± 1.
- Lập / sửa chuyến: chuyến giao khách nhận ngày = ngày chuyến, bên chở = đối tác, phí = phần tiền chuyến (chia theo cân nặng nếu mọi điểm có cân, không thì chia đều) → "Đã giao" có sẵn chi phí. Dời ngày thì báo trong app cho nhân viên phụ trách đơn. Bỏ khỏi chuyến / huỷ chuyến thì trả lại đúng ngày hẹn, bên chở, phí cũ.
- Gợi ý gom (chưa dùng AI): cùng khu vực (quận / huyện cũ trong tỉnh) và cửa sổ ngày giao nhau. Địa chỉ chưa rõ khu vực không gom tự động.
- Trang **Xếp xe** (`#/trips`): điểm chưa xếp theo khu vực, gợi ý, chuyến trong khoảng ngày; in lệnh chuyến cho tài xế.

## Các bước sau
3. **Gợi ý gom chuyến nâng cao:** tải trọng xe, chi phí lịch sử theo khu vực / đối tác + AI đọc ghi chú tự do và giải thích gợi ý. AI chỉ gợi ý, không tự dời lịch; dời ngày báo Sale phụ trách, có lịch sử.

## Còn cần Anh Thái chốt
Đơn nào không được dời ngày; các giả định ở Bước 2 (Minh Long mình lên lấy, dời sớm tối đa 2 ngày, Sale Admin được xếp chuyến).
