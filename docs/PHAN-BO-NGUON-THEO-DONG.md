# Giai đoạn 1 – Phân bổ nguồn theo dòng đơn (thiết kế, anh Thái đã chốt 23/12/2026)

Lộ trình tinh gọn đơn hàng / HĐKT: giai đoạn 0 là #1057. Đã triển khai ở PR giai đoạn 1: `src/modules/suppliers/api/source-allocation.ts`, migration `20261223090000_order_line_sources.sql`, cổng `scripts/sql/assert-order-line-sources.sql`. Giai đoạn 2 (tạo nháp mua NCC, xin hàng, điều chuyển từ hồ sơ) dùng lại cấu trúc này, làm ở PR riêng.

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
4. Đơn Sale `untracked`: **không phân bổ** (bỏ qua quản lý xuất nhập kho, docs/SALE-KHONG-QUAN-LY-TON.md).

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
| Hàng về kho bán (nhận đơn mua / nhận điều chuyển) | **Tự tạo giữ hàng** cho đúng dòng và lượng đã phân bổ (tối đa lượng thực nhận, đơn còn hiệu lực, kho nhận = kho bán), rồi `fulfilled`. Kho nhận khác kho bán: không giữ, chỉ cảnh báo |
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
| NCC đã xác nhận, kịp hạn | phân bổ `purchase`: đơn mua đã duyệt, `supplier_status = confirmed`, `arrival_date` ≤ ngày giao dự kiến − **2 ngày** |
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

## 8. Quyết định của anh Thái (23/12/2026)

1. **Quyền phân bổ:** ai có quyền sinh đơn / HĐKT đều được phân bổ và huỷ phân bổ cho đơn mình xem được (kiểm phạm vi đơn ở server). Manager làm được tất cả. Huỷ phân bổ của người khác: em đề xuất chỉ người tạo phân bổ hoặc Manager (chờ anh xác nhận nếu muốn khác).
2. **Hàng về đúng kho bán:** tự giữ hàng cho đơn đã phân bổ.
3. **Kịp hạn:** hàng về trước ngày giao dự kiến ít nhất 2 ngày.
4. **Đơn Sale:** bỏ qua quản lý xuất nhập kho, không phân bổ, không hiện bảng độ phủ nguồn.

## 9. Kiểm thử bắt buộc (PR giai đoạn 1)

- Hai dòng cùng SKU khác logo: phân bổ riêng từng dòng, không ghép.
- Hai người phân bổ cùng lúc vào dòng nguồn còn 100: tổng không vượt 100; gửi lặp `client_key` không tăng.
- Huỷ đơn B: 350 trở về sức chứa còn lại; đơn A, C giữ nguyên.
- NCC giảm 1.000 → 800: không tự cắt; ba đơn báo thiếu; Manager huỷ bớt thì hết báo.
- Sửa đơn giảm dưới lượng đã phân bổ: bị chặn.
- Đơn Sale: mọi phân bổ bị từ chối.
- Quyền: nhân viên ngoài phạm vi đơn → 404; sai vai trò → 403.
- Migration: chuyển đúng trường hợp rõ ràng, bỏ qua trường hợp mơ hồ, chạy lại an toàn.

## 10. Ghi chú triển khai

- Bảng nằm ở module `suppliers` (được phép đọc đơn bán, kho, đơn mua). Sales và inventory gọi qua hook nối ở `src/app/router.ts`: `orderSourceHooks` (huỷ đơn, sửa dòng) và `transferSourceHooks` (điều chuyển).
- Thứ tự khoá khi nhận hàng có phân bổ: khoá giữ hàng → sổ kho (như xác nhận xuất kho), tránh deadlock.
- Giữ hàng tự tạo khi hàng về mang `client_key = src:<phân bổ>:<phiếu>`. Huỷ phiếu nhận NCC thì huỷ đúng các dòng giữ đó và mở lại phân bổ.
- Giai đoạn này chưa có giao diện; giao diện làm ở bước sau (Codex 3).
