# Bảng công việc hằng ngày

Mở **Công việc → Bảng hằng ngày**. Chọn **Của tôi**, **Việc nhóm**, hoặc **Tất cả** trong phạm vi quyền hiện có; lọc người nhận để xem theo bộ phận. Manager thấy các bộ phận, nhân viên chỉ thấy công việc được phép xem.

| Nhóm | Điều kiện | Người xử lý | Kết thúc |
|---|---|---|---|
| Chuẩn bị giao hàng | Đơn xác nhận/đang giao có ngày dự kiến trong 3 ngày tới hoặc đã trễ | Người phụ trách đơn, phối hợp Sale Admin/Kho | Giao xong hoặc hủy |
| Phiếu giao chưa xác nhận | Phiếu chưa có bằng chứng xác nhận, kể cả phiếu đã mang trạng thái đã giao | Người được giao phiếu; nếu thiếu dùng người phụ trách đơn; nếu vẫn thiếu đưa nhóm Kho | Xác nhận trên phiếu hoặc hủy |
| Đơn/HĐKT chưa thanh lý | Đơn CRM đã giao xong, chưa có yêu cầu thanh lý được duyệt | Người phụ trách đơn/HĐKT | Thanh lý được duyệt |
| Công nợ đến hạn | Còn tiền đến hạn hôm nay hoặc quá hạn, đã trừ khoản thu và điều chỉnh trả hàng | Người phụ trách + Kế toán | Không còn khoản đến hạn chưa thu |
| Hóa đơn chưa xuất | Theo điều kiện yêu cầu hóa đơn hiện có, không tự coi mọi đơn là phải xuất | Kế toán | Theo luồng hóa đơn hiện có |

Mỗi việc có người nhận, hạn, ưu tiên, trạng thái và liên kết chứng từ. Dùng các autoKey ổn định, không tạo lại một bản mỗi ngày. Việc xác nhận phiếu giao/thanh lý/công nợ không được hoàn thành bằng tay để che việc chưa xử lý ở chứng từ.

Không thêm cron, migration hoặc vòng polling. Dùng cơ chế đồng bộ công việc hiện tại khi mở/làm mới trang. Nút Làm mới cập nhật từ chứng từ gốc. Bảng hằng ngày phân trang 500 việc, ưu tiên khẩn/cao rồi hạn cũ trước khi phân trang; nút Trước/Sau xem tiếp. Phạm vi quyền giữ nguyên, số đếm hiển thị tổng/đang hiển thị.

Thanh lý đơn thường sử dụng bảng kết quả của PR #910 nếu đã có. Khi chưa có bảng của #910, không sinh việc thanh lý đơn thường. Cần triển khai luồng #910 cùng bảng tương ứng; không tự tạo bảng hoặc tự duyệt từ bảng việc. HĐKT dùng kết quả thanh lý hiện có. Không tự duyệt thanh lý.

## Rủi ro mở lần đầu (fixture, chưa đổi chính sách)

GET /tasks dùng bộ đồng bộ hiện có có thể ghi task và thông báo, không phải thao tác chỉ đọc. Fixture có 35 phiếu giao từ năm 2020 chưa xác nhận tạo 35 task xác nhận. Không có bảng #910: 0 task thanh lý đơn thường; có bảng: 1 task thanh lý cho đơn cũ đã giao. Cả hai trường hợp ghi 30 thông báo trong fixture. Đọc/làm mới lại không nhân đôi task hoặc thông báo.

Chưa áp dụng ngày cắt dữ liệu cũ, chưa tắt hay giảm thông báo lần đầu. Cần chủ hệ thống quyết định cách đưa việc cũ vào sử dụng trước rollout; không tự suy diễn rằng dữ liệu cũ đã xử lý. Fixture không có subscription/secrets để gửi Web Push ra ngoài.
