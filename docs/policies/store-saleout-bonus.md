# Quỹ thưởng Sale-out cửa hàng

Theo ảnh chính sách cuối anh Thái xác nhận ngày 30/11/2026:
- Dưới 85% chỉ tiêu: không thưởng.
- Từ 85% đến dưới 100%: quỹ bằng 0,5% doanh số thực tế.
- Từ 100% đến hết 120%: quỹ bằng 1% doanh số thực tế.
- Trên 120%: quỹ bằng 1,5% doanh số thực tế.

Các mốc là quỹ CHUNG từng cửa hàng, không phải thưởng một người. Nguồn CRM + POS và tham số mốc/rate theo tháng giữ nguyên. Chỉ tiêu nguồn hiện tại là 300 triệu; hàm phân bổ nhận target từ nguồn, không tự chia chỉ tiêu theo đầu người.

Phân bổ quỹ theo hệ số CHT 1,5; NVBH 1,0. Danh sách hưởng theo hồ sơ lương hiệu lực tháng (hoặc mặc định theo chức vụ): nhóm bn/lock, bật teamBonus, không thử việc, không xóa; giữ người nghỉ có hồ sơ lương như luồng bảng lương hiện có. CHT xác định bằng phân công store_managers. Người mở ca bán hộ vẫn đóng góp doanh số quầy nhưng không tự gia nhập nhóm hưởng. Không tự gán CHT ngoài nhóm lương vào nhóm khác.

Quỹ làm tròn một lần đến đồng; chia lấy phần nguyên, phân bổ số đồng còn lại theo phần lẻ giảm dần, hòa thì theo ID ổn định. Không phụ thuộc thứ tự danh sách hoặc người đang xem. Với 310.252.962đ và 1 CHT + 3 NVBH: quỹ 3.102.530đ; CHT 1.034.177đ; mỗi NVBH 689.451đ, tổng khớp quỹ.

Dashboard và bảng lương tạm tính dùng cùng phân bổ từ teamPayrollBreakdown. Cache dashboard đổi phiên bản để không dùng kết quả chia đều cũ. Phiếu lương confirmed/paid tiếp tục đọc snapshot đã chốt; không migration hoặc ghi lại dữ liệu thật. Các công thức thưởng nguồn nhập tay cũ khi chưa cấu hình nguồn cửa hàng giữ nguyên.

Giới hạn: phân công CHT và trạng thái nhân sự hiện chưa có lịch sử hiệu lực theo tháng; việc xem lại tháng cũ chưa chốt dùng phân công hiện tại, cùng giới hạn nguồn dashboard cũ. Chưa đối chiếu danh sách hưởng của từng cửa hàng thật. Nếu không có người hưởng, hiện quỹ chưa phân bổ và cảnh báo, không giả lập số người chia.

Kiểm tra: tests/app/store-bonus-allocation.test.ts, dashboard-store.test.ts, payroll-team-revenue.test.ts; trình duyệt local qua scripts/testing/dashboard-store-bonus.mjs (API/router/PGlite thật, chỉ dữ liệu thử, chặn mạng ngoài localhost).
