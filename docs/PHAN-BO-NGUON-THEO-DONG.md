# Giai đoạn 1 – Phân bổ nguồn theo dòng đơn (thiết kế, chờ duyệt)

Lộ trình tinh gọn đơn hàng / HĐKT: giai đoạn 0 là #1057. Tài liệu này chỉ là thiết kế: chưa có code và chưa có migration. Giai đoạn 2 (tạo nháp mua NCC, xin hàng, điều chuyển từ hồ sơ) dùng lại cấu trúc này, làm ở PR riêng.

## 1. Hiện trạng (đã đọc code `main`)

| Phần | Lưu theo | Ghi chú |
|---|---|---|
| Giữ hàng tại kho (`order_stock_holds`) | **dòng đơn** | Đã có khoá giữ hàng, hạn, huỷ, tiêu hao khi xuất |
| Phiếu đóng gói, chuyến giao, phiếu trả | **dòng đơn** | `order_line_id` |
| Kế hoạch nguồn từ báo giá (`saveQuoteStockPlan`) | **SKU** | Gộp SKU rồi rải lần lượt vào các dòng; lưu thành phiếu đóng gói nháp có `plan_source` |
| Liên kết đơn mua NCC ↔ đơn bán (`supplier_order_sources`) | **SKU + chứng từ** | Không biết dòng nào; không có trạng thái huỷ theo đơn bán |
| Điều chuyển (`stock_transfer_lines`) | **SKU** | Không liên kết đơn bán |
| Đơn mua NCC | — | Có `approval_status`, `submitted_at`, `supplier_status` (pending/confirmed), `arrival_date`, dòng có `credited_qty` |

Hệ quả: hai dòng cùng SKU nhưng khác logo bị ghép nhầm. Một đơn mua có thể bị nhiều đơn bán coi là của mình (tính trùng). Huỷ đơn bán không giải phóng phần đã đặt cho đơn đó.

## 2. Bảng mới `order_line_sources`

Mỗi dòng ghi: **một lượng của một dòng đơn bán được cam kết từ một dòng nguồn cụ thể.**

| Cột | Ý nghĩa |
|---|---|
| `id`, `order_id`, `order_line_id`, `sku` | Dòng đơn bán (SKU chụp lại để kiểm khớp) |
| `kind` | `purchase` (dòng đơn mua NCC) · `transfer` (dòng phiếu điều chuyển) |
| `source_line_id` | `incoming_shipment_lines.id` hoặc `stock_transfer_lines.id` |
| `qty` | > 0, bội 0,001 |
| `status` | `active` · `released` (huỷ phân bổ) · `fulfilled` (hàng đã về kho bán và đã chuyển thành giữ hàng hoặc đã xuất) |
| `released_reason`, `released_by/at`, `fulfilled_at` | Lịch sử, không xoá dòng |
| `created_by/at`, `client_key` | Chống gửi lặp: unique (`created_by`, `client_key`) |

Hàng **đã có tại kho** không ghi vào bảng này mà dùng `order_stock_holds` như hiện nay, để không có hai nơi giữ cùng một hàng.

Ràng buộc kiểm ở server, trong transaction:
1. Tổng phân bổ `active` + giữ hàng còn hiệu lực + đã xuất của một dòng đơn ≤ lượng dòng đơn còn phải giao.
2. Tổng phân bổ `active` + `fulfilled` vào một dòng nguồn, gộp mọi đơn bán, ≤ sức chứa của dòng nguồn: đơn mua là `quantity − credited_qty`; điều chuyển là `qty`, hoặc `received_qty` khi đã nhận.
3. SKU dòng nguồn phải trùng SKU dòng đơn. Điều chuyển phải về đúng kho bán của đơn. Đơn mua phải nhận về đúng kho bán, hoặc là giao thẳng từ NCC.
4. Đơn Sale `untracked`: chỉ được `purchase`, không giữ kho, không điều chuyển.

## 3. Chống phân bổ vượt khi hai người cùng thao tác

Mỗi lệnh phân bổ khoá theo thứ tự cố định rồi mới tính lại sức chứa:
1. Khoá dòng `sales_orders` (`FOR UPDATE`).
2. Khoá chung theo từng dòng nguồn, sắp theo id (`pg_advisory_xact_lock(hashtext('source-line:'||id))`).

Thứ tự này giống cách giữ hàng và xuất kho đang làm, để không bị deadlock. Gửi lại cùng `client_key` thì trả kết quả cũ, không phân bổ thêm.

## 4. Vòng đời

| Sự kiện | Xử lý (cùng transaction với sự kiện) |
|---|---|
| Huỷ đơn / HĐKT | `released` mọi phân bổ `active`, lý do "Huỷ đơn" |
| Sửa đơn giảm số lượng dưới lượng đã phân bổ | **Chặn**, báo cần huỷ bớt phân bổ trước. Không tự cắt |
| NCC giảm hoặc huỷ dòng mua (`credited_qty` tăng, huỷ đơn mua) | Không tự cắt phân bổ của đơn nào. Đánh dấu dòng nguồn **thiếu** (tổng phân bổ > sức chứa); Việc tiếp theo của các đơn liên quan báo "NCC giảm X, chọn lại nguồn". Đơn mua bị huỷ hẳn thì `released` kèm lý do |
| Huỷ hoặc từ chối phiếu điều chuyển | `released` |
| Hàng về kho bán (nhận đơn mua / nhận điều chuyển) | Mặc định chỉ cảnh báo "Hàng đã về, bấm Giữ hàng". Tuỳ chọn 1b (chờ anh chốt): tự tạo giữ hàng cho đúng dòng và lượng đã phân bổ, rồi `fulfilled` |
| Xuất kho / giao | Không đổi phân bổ; lượng còn phải giao giảm thì ràng buộc 1 tự đúng |
| Trả hàng giao lại | Lượng còn phải giao tăng; không tự phân bổ lại |

Không thêm cron: mọi cập nhật chạy trong lệnh gốc (huỷ, sửa, nhận hàng, đổi trạng thái điều chuyển hoặc đơn mua).

## 5. Bảng độ phủ nguồn trong hồ sơ (mỗi dòng đơn)

| Chỉ tiêu | Cách tính |
|---|---|
| Nhu cầu | lượng dòng − đã giao ròng (trừ hàng trả để giao lại) |
| Đã xuất | `crmStockFulfilment` |
| Đã giữ tại kho | `order_stock_holds` còn hiệu lực |
| Điều chuyển đã duyệt / đang chuyển | phân bổ `transfer` có phiếu `approved` / `shipped` |
| NCC đã xác nhận, kịp hạn | phân bổ `purchase`: đơn mua đã duyệt, `supplier_status = confirmed`, `arrival_date` ≤ ngày giao dự kiến − **N ngày đệm** |
| NCC đã xác nhận, trễ | như trên nhưng `arrival_date` trễ hơn |
| Đang chờ (duyệt mua, NCC chưa xác nhận, điều chuyển chờ duyệt) | phần còn lại của phân bổ `active` |
| **Chưa có nguồn bảo đảm** | Nhu cầu − đã xuất − đã giữ − điều chuyển đã duyệt − NCC xác nhận kịp hạn |
| **Cần lập thêm** | Chưa có nguồn bảo đảm − đang chờ (không âm) |

Ví dụ 1.000 ly: 300 giữ, 200 điều chuyển đã duyệt, 150 NCC xác nhận kịp hạn, 100 chờ duyệt mua → chưa bảo đảm 350, cần lập thêm 250. Giai đoạn 2 chỉ cho tạo nháp mua tối đa bằng số "cần lập thêm".

## 6. API (chỉ đọc khi mở hồ sơ, không chạy trên danh sách)

- `GET /orders/:id/sourcing`: độ phủ từng dòng, các phân bổ, và nguồn có thể chọn (dòng đơn mua cùng SKU còn sức chứa, phiếu điều chuyển về kho bán chưa xong). Một lần gọi, đọc gộp, không gọi riêng từng dòng.
- `POST /orders/:id/sourcing/allocations` `{clientKey, orderLineId, kind, sourceLineId, qty, expectedRevision}`.
- `POST /orders/:id/sourcing/allocations/:allocationId/release` `{reason}` (bắt buộc ≥ 5 ký tự).
- Mọi thao tác ghi `audit_logs`. Quyền kiểm ở server (mục 8).

Danh sách đơn và Việc tiếp theo trên danh sách giữ nguyên ở giai đoạn này, để không tăng tải Supabase. Chỉ thêm một cờ "nguồn thiếu" khi đo thấy rẻ.

## 7. Dữ liệu cũ (migration chỉ thêm file mới)

- Tạo bảng, index (`order_line_id`, `source_line_id` + `status`, unique `client_key`), CHECK, bật RLS.
- Chuyển từ `supplier_order_sources` loại `order` **chỉ khi rõ ràng**: đơn còn hiệu lực, có đúng một dòng cùng SKU, lượng không vượt ràng buộc 1–2. Trường hợp mơ hồ (nhiều dòng cùng SKU, vượt sức chứa, nguồn là báo giá) chỉ đưa vào báo cáo chỉ đọc để Admin phân bổ tay. Không đoán.
- `supplier_order_sources` giữ nguyên làm lịch sử "đơn mua lập vì chứng từ nào".
- Kế hoạch nguồn từ báo giá (`plan_source` trên phiếu nháp) giữ nguyên ở giai đoạn 1. Giai đoạn 2 chuyển sang dùng phân bổ.

## 8. Cần anh chốt

1. **Ai được phân bổ / huỷ phân bổ?** Đề xuất: người phụ trách đơn và Sale Admin được giao hồ sơ được phân bổ vào nguồn **đã có**. Nhóm Mua hàng phân bổ đơn mua. Kho phân bổ điều chuyển. Manager làm được tất cả. Huỷ phân bổ của người khác: chỉ Manager.
2. **Hàng về kho bán có tự giữ hàng cho đơn đã phân bổ không (1b)?** Đề xuất: có, chỉ khi kho nhận đúng kho bán của đơn và đơn còn hiệu lực. Nếu anh muốn an toàn trước thì làm sau.
3. **"Kịp hạn" là về trước ngày giao bao nhiêu ngày?** Đề xuất N = 2 ngày.
4. **Đơn Sale `untracked`** chỉ phân bổ đơn mua NCC (giao thẳng hoặc về kho rồi giao), không giữ, không điều chuyển: anh xác nhận.

## 9. Kiểm thử bắt buộc (PR giai đoạn 1)

- Hai dòng cùng SKU khác logo: phân bổ riêng từng dòng, không ghép.
- Hai người phân bổ cùng lúc vào dòng nguồn còn 100: tổng không vượt 100; gửi lặp `client_key` không tăng.
- Huỷ đơn B: 350 trở về sức chứa còn lại; đơn A, C giữ nguyên.
- NCC giảm 1.000 → 800: không tự cắt; ba đơn báo thiếu; Manager huỷ bớt thì hết báo.
- Sửa đơn giảm dưới lượng đã phân bổ: bị chặn.
- Đơn Sale: từ chối `transfer`, nhận `purchase`.
- Quyền: nhân viên ngoài phạm vi đơn → 404; sai vai trò → 403.
- Migration: chuyển đúng trường hợp rõ ràng, bỏ qua trường hợp mơ hồ, chạy lại an toàn.
