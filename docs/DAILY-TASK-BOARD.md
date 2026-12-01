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

Không thêm cron, migration hoặc vòng polling. Dùng cơ chế đồng bộ công việc hiện tại khi mở/làm mới trang. Nút Làm mới cập nhật từ chứng từ gốc. Giới hạn danh sách 500 việc và phạm vi quyền giữ nguyên; số đếm hiển thị tổng/đang hiển thị.

Thanh lý đơn thường sử dụng bảng kết quả của PR #910 nếu đã có. Khi chưa triển khai #910, vẫn hiện việc chuẩn bị thanh lý nhưng không tự tạo bảng hay giả định đã được duyệt. HĐKT dùng kết quả thanh lý hiện có. Không tự duyệt thanh lý.
