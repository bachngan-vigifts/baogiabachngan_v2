# Xác minh quầy khi kỳ lương đã chốt một phần

Dành cho Manager xử lý phiếu còn mở có mã lỗi `STORE_RECONCILIATION_PENDING`. Đọc nhật ký kỳ và nhóm để lấy ID của lần nhập doanh số gần nhất và ID sự kiện cấu hình quầy. Kiểm tra số đã lưu, thời điểm ghi và ID quầy gốc trước khi yêu cầu xác minh. Nếu lần nhập thiếu ID quầy, API hỗ trợ chứng cứ cấu hình có hiệu lực ngay trong tháng đó, ghi trước lần nhập. Cấu hình kế thừa, thời điểm trùng nhau hoặc thiếu chứng cứ cần quản trị viên rà lịch sử riêng.

Trong phiên Manager, gửi `PUT /api/staff/hr/months/{YYYY-MM}/store-revenue/{lock|bn}/verify-register` với `amount` là số nguyên đã lưu, `registerId` là ID quầy gốc, `writeId` là ID nhật ký nhập và `mappingId` là ID nhật ký cấu hình. Máy chủ kiểm tra lại bốn giá trị trong cùng khóa giao dịch với thao tác chốt lương. Yêu cầu hợp lệ bổ sung nhật ký xác minh gắn với lần nhập ban đầu. Phản hồi `created: false` cho biết yêu cầu trùng đã được xử lý.

Đọc lại phiếu còn mở, kiểm tra cơ sở thưởng rồi mới thực hiện quy trình chốt thông thường. Tổng quan hiển thị thời điểm nhập gốc. Thời điểm xác minh và người xác minh nằm ở nhật ký `hr-store-register-verified`. Với HTTP 409, giữ nguyên phiếu và chuyển hai tham chiếu cùng lý do cho quản trị viên. HTTP 503 cho biết cơ sở dữ liệu chưa có cấu trúc đối soát của #957.
