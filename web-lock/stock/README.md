# Tồn kho Lock

Bản nháp cập nhật thủ công cho quản lý trong CRM tại #/inventory. Chỉ dùng trên staging trước khi duyệt. Không cài tự động, không có tác vụ ghi nền.

- Dùng cùng bí mật ngẫu nhiên riêng BN_LOCK_STOCK_TOKEN (tối thiểu 32 ký tự) ở Edge Function và hằng PHP ngoài repo. Không dùng khóa đơn hàng. Cài plugin trên Lock. Địa chỉ đích và tên miền được cố định theo Lock, khi kiểm thử dùng bản cấu hình trỏ riêng tới staging cả hai đầu.
- Mặc định chỉ xem. Đối chiếu tồn quản lý riêng của sản phẩm đơn và biến thể, SKU chính xác, tổng các kho stock đang active, không trừ giữ chỗ. Mã không có dữ liệu không thành 0. Không đưa sản phẩm cho đặt hàng trước hoặc kế thừa tồn vào lô ghi.
- Excel .xlsx một trang tính, hai cột SKU (văn bản), Tồn kho (số nguyên). Mỗi SKU một dòng, file chỉ thay thế các mã được nêu. Không sửa sổ CRM. Lần cập nhật CRM tiếp theo có thể thay số nhập từ file.
- Chỉ thử BN_LOCK_STOCK_WRITE=true trên staging biệt lập. Kiểm tra SKU trùng, hết hàng, giá trị 0, đơn đồng thời, lỗi mạng giữa các lô, đọc lại sau ghi. So sánh trước khi ghi chưa khóa được thay đổi xen giữa từ WooCommerce. Cần giải quyết cạnh tranh ghi, kiểm tra phân quyền và log trước khi bật thật. Không tự thử lại khi mất phản hồi.

Nút Excel nằm trong WooCommerce → Tồn kho Lock. Cài cả thư mục plugin gồm PHP, excel.js và bản xlsx.full.min.js dùng chung với CRM. Trình duyệt quản trị gửi đúng SKU và số lượng đến REST cùng miền với nonce WordPress, không chuyển file hoặc khóa tích hợp sang CRM. Nút ở CRM chỉ cập nhật từ tổng kho.
