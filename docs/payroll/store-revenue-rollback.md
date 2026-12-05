# Quay lại phiên bản trước khi có đối soát doanh số

Trước khi chuyển API, tạm ngừng truy cập bảng lương và các tác vụ ghi/chốt lương, chờ giao dịch đang chạy kết thúc. Chạy `psql -v ON_ERROR_STOP=1 -f scripts/sql/check-store-revenue-rollback.sql` trên đúng database khi phiên bản mới vẫn phục vụ. Giữ trạng thái tạm ngừng đến khi hoàn tất chuyển phiên bản. Bất kỳ lỗi nào đều phải dừng bước chuyển.

Nếu có cờ đối soát, bản cũ có thể tính thưởng theo doanh số CRM + POS và ghi đè số đã lưu khi cập nhật kỳ. Giữ API hiện tại hoặc phát hành bản sửa tiếp theo có hỗ trợ cờ. Giữ nguyên các cờ, doanh số, nhật ký và phiếu đã chốt. Chỉ quay lại bản cũ sau khi phép kiểm tra thành công. Giữ các cột bổ sung khi quay lại.

## Triển khai API trước khi có đủ cột

Bảng lương và luồng lưu số liệu tháng hiện có hoạt động trên schema cũ. Thao tác lưu đối soát kiểm tra cả hai cột ngay trong giao dịch. Khi thiếu cột, API trả HTTP 503 với mã `STORE_RECONCILIATION_SCHEMA_PENDING`. Sau khi cập nhật schema, yêu cầu kế tiếp tự nhận diện được hai cột. Đối chiếu này chỉ áp dụng cho chức năng đối soát cửa hàng.
