# Web Lock (locknlockonline.com)

Mã nguồn WordPress/WooCommerce đề xuất cho web Lock: plugin nhỏ, snippet và script đồng bộ. Thư mục này không tự triển khai lên web. Mỗi thay đổi được cài lên web thật chỉ sau khi anh Thái duyệt.

- Agent phụ trách: `.claude/agents/woocommerce-web.md`.
- Đọc cấu trúc web (chỉ GET): workflow "Đọc cấu trúc Web Lock" (`.github/workflows/probe-woo-lock-structure.yml`). Workflow dùng các secret `WC_BASE_URL`, `WC_CONSUMER_KEY`, `WC_CONSUMER_SECRET`.
- Mã cầu nối GHN và CRM đã có: `handoff/lock-ghn-wordpress/`.
- Sửa web: viết kế hoạch vào `web-lock/changes/<tên>.json`, rồi chạy workflow "Sửa web Lock" (`woo-lock-apply.yml`). Lượt `dry-run` chỉ xem trước; lượt `apply` mới ghi, kèm sao lưu và kế hoạch hoàn tác trong artifact.

## Gửi đơn sang CRM ngay khi đặt hàng (`mu-plugins/crm-order-push.php`, 12/2026)
Đơn "Tạm giữ" (chuyển khoản, thanh toán dạng khối) không được WooCommerce bắn webhook khi tạo, nên không sang CRM (bù 17 đơn ngày 01/12 bằng workflow "Gửi lại đơn web Lock thiếu sang CRM").
Plugin này gửi đơn qua chính webhook `order.updated` đang bật ngay khi khách đặt xong (chạy sau khi trang đã trả về cho khách). Đổi trạng thái về sau vẫn do webhook WooCommerce gửi.
Cài / gỡ: Actions → "Plugin gửi đơn web Lock sang CRM" (dry-run | apply | rollback). Gỡ = xoá đúng 1 file.
