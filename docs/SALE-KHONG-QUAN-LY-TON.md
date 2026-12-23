# Đơn / HĐKT Sale không quản lý tồn

Anh Thái chốt ngày 22/12/2026: đơn hàng và HĐKT sinh từ **báo giá mẫu Sale** (số SALE…) không xử lý nguồn hàng, không quản lý tồn kho. Được bán khi không có tồn, được xác nhận xuất mà không cần nhập.

## Cơ chế

`sales_orders.stock_mode`: `managed` (mặc định, như cũ) hoặc `untracked`. Server tự đặt `untracked` khi lập đơn / HĐKT từ báo giá có `template = 'sale'`. Client không gửi được giá trị này.

| Bước | Đơn `untracked` |
|---|---|
| Kế hoạch nguồn hàng từ báo giá | Bỏ qua, không tạo phiếu kế hoạch |
| Giữ hàng (báo giá Sale, đơn) | Không giữ; `holds_stock = false` |
| Duyệt | Không bắt chọn kho bán |
| Xác nhận đóng hàng | Vẫn chụp ảnh / kiểm đếm, **không chọn kho, không ghi sổ kho** |
| Cổng giao hàng / hoàn thành (STOCK_NOT_PACKED) | Không áp dụng |
| Đẩy đơn Sapo | Không đẩy (Sapo sẽ tự trừ tồn); form tạo đơn / HĐKT tự chọn "Không" |
| Trả hàng | Chỉ giảm công nợ / hoàn tiền; **không nhập lại kho**, không cần căn cứ nhập |
| Báo cáo đối soát kho | Không báo thiếu xuất |

Kho thật vẫn giữ nguyên quy tắc: không bao giờ âm, phải nhập trước khi xuất (docs/MANDATORY-WAREHOUSE-ISSUE.md).

## Đổi chế độ

`POST /orders/:id/stock-mode {mode, reason}`: chỉ Manager, lý do ≥ 5 ký tự, ghi `audit_logs`.

- Sang `untracked`: chỉ đơn từ báo giá Sale, chưa có bút toán kho thật (xuất theo phiếu, trừ kiểu cũ, nhập trả). Phần giữ hàng đang có được huỷ.
- Về `managed`: chỉ khi chưa có phiếu đã đóng và chưa có chuyến đang giao / đã giao.

Nếu đơn Sale thực tế lấy hàng từ kho thật, Manager chuyển đơn về `managed` trước khi đóng hàng để sổ kho trừ đúng.

## Migration 20261222090000

Thêm cột + ràng buộc, rồi chuyển các đơn Sale CRM chưa huỷ và chưa có bút toán kho sang `untracked`, huỷ phần giữ hàng của các đơn đó và của báo giá Sale, ghi nhật ký. Đơn Sale đã có bút toán kho giữ `managed`. Chạy lại an toàn. Anh / Codex chạy trên production trước khi deploy; cổng `scripts/sql/assert-sale-untracked-stock.sql` chặn deploy nếu chưa chạy.
