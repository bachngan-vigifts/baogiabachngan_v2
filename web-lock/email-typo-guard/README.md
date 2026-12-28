# Bắt lỗi gõ sai đuôi email (web Lock)

Bản thử, **chưa cài lên web thật**. Chỉ cài khi anh Thái duyệt.

## Vì sao
Thư chào mừng/xác nhận đơn của web Lock và Minh Long bị trả về (08–12/2026) vì khách gõ sai đuôi: `gmail.con` (4 khách web Lock), `gmail.com0`, `mail.com` thay cho `gmail.com`; bên Minh Long có `gkail.com`, `gmaill.com`. Loại "hộp thư đầy" và "tài khoản không tồn tại" (đuôi đúng) không bắt được bằng cách này.

## Làm gì
- **Gợi ý ngay dưới ô email** (khi khách rời ô): "Có phải bạn muốn nhập ten@gmail.com? [Sửa giúp tôi]". Bấm là ô được sửa. Chạy ở trang Tài khoản (đăng ký, sửa thông tin), Thanh toán và trang sản phẩm (popup in/khắc logo). Không chặn bấm nút ở trình duyệt.
- **Máy chủ chỉ chặn** các đuôi trong FAKE_TLDS hoặc .com kèm chữ số ở cuối. Đã đối chiếu danh mục [IANA](https://data.iana.org/TLD/tlds-alpha-by-domain.txt) phiên bản 2026122800. Rà lại trước phát hành nếu danh sách thay đổi.
- **Chỉ gợi ý** với mọi tên miền trong TYPOS, kể cả gamil.com, gmai.com, gmail.cm và gmaill.com. Giữ nguyên email đến khi khách chủ động chọn sửa.
- Không đụng địa chỉ công ty/riêng (`congty.vn`…), không gọi mạng, không lưu dữ liệu.

## Chưa bao gồm
- Form yêu cầu in/khắc logo chỉ có gợi ý ở trình duyệt; muốn máy chủ chặn thì phải thêm vào snippet của form đó.
- Checkout dạng block (web đang dùng checkout cổ điển `form.checkout`).
- Kiểm tra DNS/MX của đuôi lạ (bắt được web rác, nhưng có rủi ro chặn nhầm khi DNS hosting chập chờn).

## Cài / gỡ (khi đã duyệt)
- Cách 1 – Code Snippets: tạo snippet mới, dán nội dung `lnl-email-typo-guard.php` (bỏ dòng `<?php` đầu), chọn "Run everywhere", bật. Gỡ = tắt snippet.
- Cách 2 – mu-plugin: chép file vào `wp-content/mu-plugins/`. Gỡ = xoá đúng 1 file.
- Không xoá cache toàn trang. Tài khoản và Thanh toán không cache nên có ngay; trang sản phẩm (popup logo) có gợi ý sau lượt làm mới cache theo lịch, hoặc purge riêng vài trang cần thử.

## Kiểm thử
```
php web-lock/email-typo-guard/test.php
node web-lock/email-typo-guard/test-js.mjs
```
`cases.json` là bộ case chung cho PHP và JS (địa chỉ giả, chỉ lấy mẫu đuôi email).

### Giới hạn giao diện 0.3.0

Chỉ gợi ý cho email đăng ký WooCommerce, thanh toán, sửa tài khoản và email yêu cầu báo giá trong popup in logo. Bỏ qua mật khẩu, ô ẩn, chỉ đọc, bị vô hiệu hóa và biểu mẫu nhận tin. Kiểm tra lại khi bấm sửa. Chạy thêm `python test-browser.py` với Playwright, Chromium và PHP CLI.
