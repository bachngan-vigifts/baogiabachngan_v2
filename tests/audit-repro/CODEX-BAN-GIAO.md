# BÀN GIAO CHO CODEX — Sửa liên kết nguồn hàng (xin giao trước / đặt NCC / giữ hàng khi về)

Repository: `bachngan-vigifts/baogiabachngan_v2`.
- Code tại thời điểm audit: `main` @ `029c197a`.
- Báo cáo audit đầy đủ và test tái hiện nằm ở nhánh **`claude/audit-nguon-hang-repro`**: `tests/audit-repro/BAO-CAO.md` và `tests/audit-repro/*.test.ts`.
- Đọc báo cáo trước. **Không mặc định báo cáo đúng**: chạy lại các test tái hiện để tự xác nhận.

## 0. Quy tắc bắt buộc của dự án

- **Nhánh và merge:**
  - Mỗi việc làm trên một nhánh `claude/...` hoặc `codex/...` riêng và mở PR. **Không đẩy thẳng lên main.** Chỉ merge khi chủ dự án yêu cầu rõ.
  - Mỗi PR chỉ sửa một việc. Merge khi CI xanh: 4 shard test, `tsc --noEmit`, `npm run ui:build`.
  - Không rebase hay force-push nhánh của người khác; dùng merge commit.
- **Migration:** chỉ thêm file mới. Cổng kiểm tra chỉ đọc `scripts/sql/assert-*.sql`. **Không tự chạy migration production.**
- **Dữ liệu production:**
  - Không truy vấn hay dùng dữ liệu production để kiểm thử. Muốn đọc production phải xin phép trước.
  - Không sửa dữ liệu tiền, tồn kho, đơn hàng hay quyền trên production.
  - Không gửi NCC thật, không gọi Sapo, GHN, SePay thật.
- **Code:**
  - Kiểm quyền ở server. Không nối chuỗi SQL từ input.
  - Thư mục `domain/` không import DB. Giữ nguyên `tests/architecture.test.ts`.
- **Kiểm thử đồng thời:** chạy trên PostgreSQL thật:
  `TEST_PG_URL=postgres://user@host:port/postgres node --import tsx --test <file>`.
  PGlite chỉ có một kết nối, nên không phát hiện được lỗi đồng thời.
- **Nguyên tắc nghiệp vụ:**
  - Một sản phẩm vật lý chỉ được nhập một lần.
  - Không phân bổ vượt nhu cầu của dòng đơn, cũng không vượt lượng nguồn còn lại.
  - Nguồn NCC đã duyệt **chưa phải** tồn kho vật lý.
  - Không tự gán nguồn theo SKU khi có nhiều khả năng.
  - Không đổi lịch sử chứng từ đã ghi sổ.
  - Thiếu dữ liệu truy vết thì yêu cầu người dùng xác nhận, không tự suy diễn.

## 1. Những phần ĐANG ĐÚNG — không được làm hỏng

Đã kiểm trên PostgreSQL thật. Bộ test có sẵn và test mới đều qua:

- Giữ hàng tại kho không lấn nhau (kho 2.564, đã giữ 1.510, xuất 1.500): `tests/app/packing-shared-holds.test.ts` (12 chế độ, có song song).
- Xuất kho đồng thời với hủy nhập, hủy PXH hoặc hủy giữ hàng: `packing-early*.test.ts`, `crm-early-receipts.test.ts`, `order-hold-arrival.test.ts`.
- Đã xuất rồi hủy lịch giao và lập lịch lại: không xuất lần hai, không bị kẹt (`tests/audit-repro/h-redelivery.test.ts`).
- Phiếu nhập không vượt SL đặt của PO (không thành 9.300).
- Dòng Sale không quản lý tồn không phát sinh bút toán kho (`sale-mixed-lifecycle.test.ts`).
- `purchaseUsage` không trừ hai lần một nguồn (lấy max của đã nhận và đã giữ).

## 2. Danh sách việc cần sửa (theo thứ tự PR)

### PR 1 — P0: Chặn phiếu xin giao trước (PXH) vượt lượng còn về

**Lỗi:**
- Lượng "còn về" được tính bằng `SL đặt − đã nhận` (`src/modules/suppliers/api/incoming-stock.ts:29`). Giá trị này dùng trong `replaceDraftLines` (`src/modules/suppliers/api/early-request-routes.ts:146-185`) khi lưu nháp, gửi phiếu và tạo file.
- Phép tính **không trừ** phần các PXH khác đã chiếm (nháp, chờ, đã chấp nhận) và cũng **không trừ** `order_line_sources` kind=purchase đang active.
- `respondEarlyLine` (lúc NCC hoặc Manager chấp nhận) không kiểm lại lượng.
- Khoá `early-sku:` chỉ bắt các thao tác chạy lần lượt, không chặn được việc xin trùng.

**Bằng chứng:**
- `tests/audit-repro/a-early-overclaim.test.ts` (A1 lần lượt, A2 đồng thời): PO 8.000 vẫn nhận **10.000** cam kết đã chấp nhận.
- Production ngày 29/12 có 33 dòng PO bị xin vượt SL đặt, tổng thừa 12.270 sản phẩm.

**Cần làm:**
- Viết hàm dùng chung `earlyCapacity(tx, purchaseLineIds)`. Mỗi dòng PO trả về `SL đặt − hàng đạt đã nhận ròng − Σ cam kết còn mở`, trong đó cam kết còn mở gồm:
  - PXH khác **chưa nhận hết**: phân bổ có status khác rejected, phiếu chưa xoá, trừ phần đã nhận bằng phiếu nhập mang đúng `earlyRequestId` của chính phiếu đó.
  - `order_line_sources` purchase active: `qty − fulfilled_qty`.
  - Phần còn chưa nhận của các phiếu đóng gói đã gắn PXH, như cách `packingClaims` / `purchaseUsage` đang tính. **Không đếm hai lần** với phân bổ PXH của chính phiếu đó.
- Gọi `earlyCapacity` ở cả ba chỗ: lưu nháp, gửi (`submitEarlyDraft`) và chấp nhận (`respondEarlyLine`). Khi tính, phải loại trừ phân bổ của chính phiếu đang sửa.
- Khoá theo thứ tự cố định. Advisory lock `source-line:purchase:<lineId>` (cùng khoá với `lockPackingSources`) trước, rồi đến `FOR UPDATE` trên `incoming_shipments`.
- Với **phiếu cũ đã vượt**: không tự sửa dữ liệu. Chặn gửi hoặc chấp nhận thêm, báo lỗi rõ với mã `EARLY_CAPACITY_EXCEEDED`, kèm lượng còn lại và danh sách các PXH đang chiếm.
- Tùy chọn cho nháp: vẫn cho lưu với `allowUnresolvedSources`, nhưng hiển thị cảnh báo; không chặn ở bước này.

**Tiêu chí xong:**
- A1 và A2 chuyển sang xanh: phiếu thứ hai chỉ được tối đa 3.000, hoặc bị báo 409.
- Toàn bộ `early-*`, `packing-early*`, `crm-early-receipts`, `purchase-*` vẫn xanh trên cả PGlite và `TEST_PG_URL`.
- Có test chạy đồng thời 3–5 request trên PostgreSQL thật.

### PR 2 — P0: Gắn PXH với đơn bán và dòng đơn

**Lỗi:**
- `purchase_early_request_lines` không có cột `order_id` hay `order_line_id`, và đang có unique `(request_id, sku)` (`src/modules/suppliers/early-request-schema.ts:14-18`).
- Liên kết với đơn chỉ có khi PXH được tạo từ phiếu đóng gói (`packingLineId`), và liên kết đó lại nằm trong `audit_logs`.
- Hậu quả: PXH_001_29122026 (841) và PXH_002_29122026 (900) xin cùng nguồn mà không biết thuộc đơn nào.

**Cần làm:**
- Migration mới:
  - Thêm cột `order_line_id text null references sales_order_lines(id)`.
  - Bỏ unique `(request_id, sku)`, thay bằng `(request_id, sku, coalesce(order_line_id,''))`.
  - Thêm file `scripts/sql/assert-*.sql` kiểm tra trước khi chạy.
- API tạo PXH nhận `orderLineId` (tùy chọn) và kiểm:
  - quyền xem đơn (`orderScopeFor`);
  - dòng phải là dòng được quản lý tồn;
  - SKU khớp;
  - lượng không vượt phần dòng đơn còn thiếu, sau khi trừ phần đã giữ, đã có nguồn và đã xuất.
- Khi tạo PXH cho một dòng đơn, cảnh báo hoặc chặn nếu dòng đó đã có PXH khác còn mở. Đây là chỗ chặn được trường hợp xin trùng như DH_013.
- Giao diện xin trước hiển thị "Cho đơn / dòng nào". Phiếu cũ (order_line_id rỗng) hiện "Chưa gắn đơn" và có nút gắn.

### PR 3 — P1: Chuyển liên kết nghiệp vụ ra khỏi `audit_logs`

**Lỗi:** các liên kết nghiệp vụ sau đang được ghi vào `audit_logs` rồi đọc lại làm dữ liệu:
- `packing-early-plan` (phiếu đóng gói ↔ phân bổ PXH ↔ dòng PO): `src/modules/suppliers/api/packing-early-budget.ts:27-36,161` và `src/modules/sales/api/packing-commitments.ts:31`;
- `packing-trip`: `src/modules/sales/api/packing-routes.ts:87,112-115`;
- `early-request-split-child`.

Các bản ghi này không có khoá ngoại và không có ràng buộc. Production có 24 trên 24 phiếu nháp nguồn "hàng đang về" không có liên kết, nên không giữ được nguồn NCC và cũng không chứng minh được nguồn khi xuất.

**Cần làm:**
- Tạo bảng mới `packing_slip_sources` gồm các cột: `slip_id`, `allocation_id`, `po_line_id`, `order_line_id`, `qty`, `received_before`, `created_by`, `created_at`. Có FK và unique `(slip_id, allocation_id)`.
- Backfill bằng INSERT … SELECT từ audit_logs, chạy trong migration mới.
- Chạy song song trong 1 phiên bản: ghi vào cả bảng mới lẫn audit, đọc từ bảng mới. Phiên bản sau mới bỏ phần ghi vào audit.
- Làm tương tự cho `packing-trip`, có thể dùng `packing_slip_trips`.

### PR 4 — P1: Sinh đơn từ báo giá phải tạo nguồn theo từng dòng, trong cùng một giao dịch

**Lỗi:**
- `trial-ui/quote-sourcing.js` (dòng 34, 107, 151-157, 204-206) tạo DMH, PXH và điều chuyển ngay từ trình duyệt, trước khi có đơn. Kết quả chỉ được ghép thành chữ trong `sales_orders.note`.
- `trial-ui/source-summary.js` đọc lại ghi chú đó bằng regex. Trạng thái "· Nháp" ghi cứng lúc tạo nên không bao giờ cập nhật.
- `saveQuoteStockPlan` (`src/modules/sales/api/quote-sourcing-routes.ts:59-107`) chỉ tạo phiếu đóng gói nháp có ghi chú chữ. Nó gộp theo SKU rồi tự rải vào các dòng theo thứ tự `lineNo`.
- Production: 416 trên 419 đơn có kế hoạch nguồn nhưng không có dòng `order_line_sources` nào. Có 7 DMH mồ côi (1.946 sản phẩm). DMH_20261225_007 và _008 bị tạo trùng.

**Cần làm:**
- Báo giá chỉ lưu **kế hoạch nháp theo từng dòng báo giá**, không tạo chứng từ thật. Khoá idempotency phía server = `quote_id + revision`.
- `POST /orders` (sinh đơn hoặc HĐKT): trong **cùng một giao dịch** phải:
  - tạo đơn và các dòng đơn;
  - tạo hoặc gắn DMH, PXH, điều chuyển;
  - ghi `order_line_sources` đúng `order_line_id`. Dùng kind=purchase cho dòng DMH, thêm kind=`early` cho phân bổ PXH (migration enum), kind=transfer cho dòng điều chuyển.
- Nếu sinh đơn lỗi thì rollback toàn bộ, không để lại chứng từ mồ côi.
- Hiển thị bảng nguồn theo từng dòng, đọc từ API thay vì từ ghi chú:

  `Mã hàng | SL đặt | Đã giữ | Điều chuyển | Đã đặt NCC | Xin trước | Đã nhập | Đã xuất | Đã giao | Còn thiếu | Thao tác`

  Mỗi chứng từ có link mở ra, kèm lịch sử. Có nút "Gắn nguồn đã có", nút này phải kiểm lượng như PR 1.
- Đơn cũ: giữ nguyên ghi chú, thêm nhãn "Ghi chú cũ, trạng thái có thể đã đổi". Không tự chuyển ghi chú thành nguồn khi có nhiều khả năng.
- Cùng một SKU nằm ở nhiều dòng (khác logo, giá hoặc ngày giao) thì kế hoạch phải chọn theo **dòng**, không gộp theo SKU.

### PR 5 — P1: Hàng về phải ưu tiên giữ cho đúng đơn đã đặt mua

**Lỗi:** `topUpWaitingOrders` (`src/modules/sales/api/order-hold-store.ts:110-136`) chỉ xếp các đơn đang chờ theo `approvedAt` và bỏ qua `supplier_order_sources` / `order_line_sources` của PO.

**Bằng chứng:** `tests/audit-repro/arrival-fifo.test.ts`. PO được lập cho đơn Y; khi nhập 1.000 thì đơn X (duyệt trước, không đặt mua) giữ 1.000, đơn Y giữ 0. Production có 2 lượt như vậy, 43 sản phẩm.

**Cần làm:**
- Khi nhận hàng, trước bước FIFO, giữ hàng cho các dòng đơn có nguồn trên đúng dòng PO vừa nhập, theo thứ tự `order_line_sources` > nguồn theo đơn > nguồn theo báo giá. Phần còn dư mới chia theo FIFO.
- Phiếu nhập thường không được nuốt phần PXH đã được chấp nhận. Mở rộng `checkReceiptCapacity` (`packing-early-budget.ts:85-112`) để dành chỗ cho cả PXH accepted chưa nhận, không chỉ PXH đã có phiếu đóng gói. Bằng chứng: `tests/audit-repro/e-early-then-normal-receipt.test.ts`, PXH 1.300 nhận 0 và `receivedElsewhere` = 8.000.

### PR 6 — P1: Phiếu nháp nguồn "Đặt NCC" / "Điều chuyển" không được chiếm tồn vật lý

**Lỗi:** trong `packingCommitments` (`src/modules/sales/api/packing-commitments.ts:52-75`), mọi plan khác `incoming` đều được cộng `group.qty` vào phần cam kết tồn tại kho.

**Bằng chứng:** `tests/audit-repro/plan-purchase-blocks-stock2.test.ts`. Đơn X có kế hoạch đặt NCC 1.000 và không giữ gì; kho có thật 1.000; đơn Y lại thấy `available: 0`. Production có 16 đơn, 22.789 sản phẩm (purchase) và 11 đơn, 566 sản phẩm (transfer).

**Cần làm:**
- Chỉ plan `stock` mới tính là cam kết tồn tại kho.
- Plan `purchase` và `transfer` chỉ tính phần **đã về hoặc đã chuyển xong**, tức phần đã thành giữ hàng hoặc có phiếu nhập / điều chuyển đúng nguồn.
- Kiểm lại POS. POS dùng chung `packingPlanInputs`, nên phải có test cho POS.
- Lưu ý liên quan (P2): khi duyệt, đơn có kế hoạch "Đặt NCC" vẫn tự giữ hết tồn thật. Cần quyết định nghiệp vụ trước khi sửa: giữ đúng theo kế hoạch, hay giữ tối đa như hiện nay.

### PR 7 — P2: Ràng buộc dữ liệu

- `order_stock_holds`: thêm CHECK `qty >= 0`, và unique một phần `(order_line_id, client_key) where client_key is not null`. Kèm file assert trước khi chạy, xác nhận không có dòng vi phạm.
- Viết test kịch bản F: đã xuất hết 2 bộ từ phiếu nhập A, sau đó nhập 2 bộ từ phiếu B. Không được dùng tồn của B để gắn lại cho A. Audit mới đọc code ở phần này, chưa có test.

## 3. Dữ liệu thật cần xử lý tay (KHÔNG sửa bằng SQL)

**DH_013_25122026** (`0b73c7b3-6187-4cc0-b6ea-a0472b5c439c`), số liệu lúc 18:00 ngày 29/12:
- 031199000: đã xuất 3.000 (DG_019). Chỉ cần lập lịch giao mới.
- 581885000: đã giữ 4.200, đã xuất 800. 140419000: đã giữ đủ 2.000. Đóng gói và giao bình thường.
- 581586000: thiếu 1.000, chưa giữ gì; KHO VIGIFTS đang có 159 cái chưa ai giữ.
  - PXH_001_29122026 (Lê Minh Thái, 841) và PXH_002_29122026 (Nguyễn Xuân Hoa, 900) cùng xin 900 cái còn về của DMH_20261016_053.
  - Phải hỏi người lập rồi **xoá một phiếu nháp** trước khi gửi NCC.
- PXH_002 còn xin 3.000 mã 031199000. Cần xác minh phiếu này cho đơn nào, vì DH_013 đã xuất đủ mã này.

**33 dòng PO bị xin vượt:** liệt kê bằng truy vấn R1 trong báo cáo. Đưa danh sách cho Manager rà từng phiếu. Không tự xoá.

## 4. Truy vấn chỉ đọc

Truy vấn R1–R6 trong `tests/audit-repro/BAO-CAO.md`, mục 6. Chỉ chạy trên production khi chủ dự án cho phép.

## 5. Cách chạy test tái hiện

```bash
git fetch origin claude/audit-nguon-hang-repro
git checkout origin/claude/audit-nguon-hang-repro -- tests/audit-repro
# PostgreSQL 16 cục bộ (ví dụ cổng 55432, trust)
TEST_PG_URL=postgres://postgres@127.0.0.1:55432/postgres node --import tsx --test tests/audit-repro/*.test.ts
```

- Đang ĐỎ (chứng minh lỗi): A1, A2, arrival-fifo.
- `plan-purchase-blocks-*` và `e-early-*` mới chỉ ghi log. Khi sửa, cần thêm assert cho các bài này.
- Mỗi PR phải chuyển bài test liên quan sang xanh và chép bài đó vào `tests/app/` với tên chuẩn.

## 6. Thứ tự đề xuất và rủi ro

Thứ tự: PR 1 → PR 2 → PR 5 → PR 6 → PR 3 → PR 4 → PR 7.

- PR 1 và PR 6 không cần migration, rủi ro thấp, nên làm ngay.
- PR 2 và PR 3 cần migration thêm cột hoặc bảng nullable. Hoàn tác được bằng cách bỏ phần đọc cột mới.
- PR 4 thay đổi luồng làm việc của Sale. Cần chủ dự án duyệt giao diện trước khi code.
