# Nhận webhook SyncTime vào CRM

## Phạm vi hiện tại

Ảnh cấu hình của SyncTime cho phép đẩy realtime tới URL riêng, kèm Header và HMAC tùy chọn. Chưa có tài liệu payload hoặc cách ký HMAC của nhà cung cấp. Đầu nhận giữ JSON nguồn và chuẩn hóa đúng envelope `source=synctime`, `company_id`, `logs[]` đã đối chiếu. Chỉ nhận ngày từ **2026-12-01** vào nhật ký; không tự duyệt ngày công hay chốt lương.

Mỗi log dùng khóa công ty + ID; giờ địa phương phải khớp ISO +07:00. Gói chưa đúng schema được giữ để đối chiếu, không suy đoán. Lượt quẹt chuẩn hóa vẫn chưa phải ngày công đã duyệt. SyncTime Client vẫn phải đồng bộ dữ liệu từ máy lên SyncTime trước.

## Triển khai

Chạy hai migration theo thứ tự trước khi đưa API/giao diện lên:

1. `migrations/postgres/20261017075411_synctime_webhook_inbox.sql`
2. `migrations/postgres/20261017075450_supabase_access_synctime_webhook.sql`

Cả hai bảng bật RLS, thu hồi quyền PUBLIC/anon/authenticated; chỉ backend truy cập. Mã nhận được tạo ở CRM, không cần thêm secret vào Edge Functions. Triển khai API và UI từ cùng PR. Đây là các file tạo qua Supabase CLI, SQL/schema snapshot sinh từ Drizzle theo cách quản lý migration hiện tại của repo.

## Điền form phía SyncTime

Trong CRM, Manager vào **Bảng lương → Chấm công từ máy → Nhận webhook từ SyncTime** và bấm **Tạo mã kết nối**. Mã chỉ hiện ở lần tạo này, không lưu trong localStorage hoặc URL; DB chỉ lưu hash.

- **Tên hiển thị:** `CRM Bách Ngân`.
- **Bật đẩy realtime:** bật.
- **URL webhook:** sao chép ô URL trong CRM. API hiện tại nhận tại `https://taceqfnsorewelsbdckg.supabase.co/functions/v1/baogia-v2-api/api/staff/integrations/synctime/webhook` **sau khi bản này được triển khai**.
- **Header thêm:** sao chép toàn bộ dòng `Authorization: Bearer ...` CRM vừa tạo. Đây là mã riêng của CRM, không phải khóa SyncTime Client ở màn hình Cấu hình SyncTime API.
- **HMAC secret:** để trống; bản này xác thực bằng Bearer qua HTTPS. Chưa triển khai thuật toán chữ ký khi chưa có đặc tả header/chuỗi ký/timestamp từ SyncTime.
- **Nguồn log:** chọn các nguồn thực tế cần chuyển (Máy ADMS, SyncTime API, USB); Nhập tay/app chỉ chọn nếu doanh nghiệp muốn lấy cả nguồn đó.
- **Map mã nhân viên:** để trống ở bước đầu, giữ nguyên mã nguồn để đối chiếu. Không tự đổi thành mã nhân viên CRM khi chưa xác minh.

Sau đó bấm Lưu trong SyncTime. Khi gửi một log thử hợp lệ, quay lại CRM bấm Cập nhật trạng thái rồi Xem gói mẫu. Tất cả API tạo/đổi/ngắt mã và xem gói đều chỉ Manager, có kiểm tra Origin như các thao tác quản trị khác.

## Quy tắc đầu nhận

- Chỉ POST JSON object hoặc array, tối đa 128 KiB, UTF-8 hợp lệ. Không nhận cookie phiên CRM thay cho mã webhook. Mã Sapo cũng không được dùng để xác thực SyncTime.
- Mỗi phút tối đa 120 yêu cầu đã xác thực; vượt giới hạn trả 429, cần gửi lại sau. Không lưu header bí mật.
- Trả HTTP 200 và `status=success` chỉ khi đã lưu DB; `processing=attendance_review_required` kèm số mục đã nhập/bị bỏ qua; ngày công vẫn chờ duyệt. Nếu lỗi DB thì không ACK thành công, SyncTime cần retry.
- Gói có cùng JSON đã lưu không ghi thêm (hash của văn bản JSON gốc, giữ nguyên cả mã số lớn, **không phải** dedup mã log nghiệp vụ). Một log được bọc lại trong event/timestamp mới vẫn có thể thành gói khác; cần schema thật để dedup nghiệp vụ ở bước chuẩn hóa.
- Lưu gói trong 30 ngày để đối chiếu; dọn gói cũ khi tiếp nhận gói mới. Thống kê ở CRM là số gói lưu, không phải số lượt quẹt hay ngày công. Không có cron dọn riêng khi không có gói mới.
- GET trạng thái không trả khóa hoặc payload. Chỉ Manager chủ động mở gói mẫu mới nhận payload qua API quản trị, UI hiển thị bằng textContent.
- Bấm Đổi mã làm mã cũ mất hiệu lực; phải cập nhật Header thêm phía SyncTime. Bấm Ngắt nhận webhook thu hồi mã mà không xóa gói đã nhận.

Không bấm Lưu cấu hình phía SyncTime trước khi API mới đã triển khai và mã nhận được tạo. Đã đối chiếu envelope từ gói thực tế. Bản chuẩn hóa được kiểm thử bằng dữ liệu giả; ghép mã và duyệt công thật vẫn do Manager thực hiện.

## Duyệt công từ tháng 12/2026

Bảng lương → chọn tháng từ 12/2026 → Chấm công từ máy → Duyệt công SyncTime.

1. **Đọc gói đã nhận**: xử lý lại hộp nhận còn trong thời hạn 30 ngày. Bỏ qua lượt trước 01/12/2026; chạy lại không nhân đôi. Webhook lưu gói gốc trước rồi mới chuẩn hóa (giao dịch riêng): chuẩn hóa lỗi vẫn ACK, gói vẫn ở hộp nhận để đọc lại. Lượt trùng mã nhưng khác nội dung (ví dụ máy sửa giờ) được giữ bản cũ và đếm là xung đột để đối chiếu, không chặn cả gói. Không cần migration mới.
2. **Ghép nhân viên**: Manager chọn mã công ty/máy với nhân viên CRM đang hoạt động; không tự đoán theo tên, không tự đổi mã đã ghép sang người khác.
3. Xem ngày và các lượt quẹt. Chỉ cộng phút khi có chuỗi vào(0)/ra(1) đầy đủ, cùng máy. Trạng thái 255, tăng ca, thiếu lượt không được suy thành thời gian làm hoặc đủ công. Chưa có quy tắc đủ/nửa công được xác nhận nên Manager phải đối chiếu ca.
4. Chọn 1 / 0,5 / 0 công, nhập căn cứ và **Duyệt ngày công**. Chỉ ngày đã kết thúc. API đọc lại bằng phiên bản dữ liệu; chặn khi đổi lượt/mapping/công/phiếu lương. Dùng khóa chung với chốt lương. Không ghi đè công đã có, không thay tổng công nhập tay, không sửa phiếu đã chốt. Bấm lại không ghi trùng.
5. Tải lại bảng lương: công được cộng từ `hr_attendance` khi tổng công ở chế độ Tự động. Ô nhập nhanh hiển thị thêm số công đang tính để phân biệt với giá trị nhập tay.

Mã nguồn không gán ai vào mã máy thật hoặc duyệt ngày công thật khi triển khai. Cần Manager xác nhận ghép mã và căn cứ ca. Quy tắc tự đề xuất đủ/nửa công chưa áp dụng khi chưa có lịch ca/ngưỡng do doanh nghiệp chốt. Dữ liệu tháng 11 giữ nguyên.
