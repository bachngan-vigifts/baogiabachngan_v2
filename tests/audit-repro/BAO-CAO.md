# AUDIT ĐỘC LẬP — Phân bổ nguồn hàng, giữ hàng, mua NCC, xin trước, nhập/xuất/giao (CRM Bách Ngân)

- Mã nguồn: `main` @ `029c197a` (29/12/2026). Không sửa code nghiệp vụ, không ghi dữ liệu thật.
- Production: **chỉ đọc** (SELECT) qua Supabase, số liệu lúc khoảng 10:30–11:30 UTC ngày 29/12/2026.
- Thử nghiệm: **PostgreSQL 16 thật, chạy cô lập** trong container (mỗi bài một database mới, pool 20 kết nối, `TEST_PG_URL`). Các bài tái hiện nằm ở `tests/audit-repro/*.test.ts` (chưa commit).

---

## 0. Kết luận ngắn

**Hệ thống CHƯA đủ an toàn để vận hành phần "xin giao trước / đặt NCC theo đơn" như hiện nay.** Phần giữ hàng tại kho và xuất kho thật vẫn đứng vững: test có sẵn và test mới chạy song song trên PostgreSQL thật đều không thấy âm kho, không lấn hàng đã giữ, không xuất hai lần. Các lỗi nằm ở **tầng liên kết nguồn**:

1. **P0 — Phiếu xin giao trước (PXH) không trừ lượng đã bị PXH khác chiếm.** PO 8.000 có thể nhận 10.000 cam kết, cả khi thao tác lần lượt lẫn đồng thời. Production hiện có **33 dòng đơn mua bị xin vượt tổng SL đặt, thừa 12.270 sản phẩm**. SKU 581586000 của DH_013 là một trong số đó.
2. **P0 — PXH không liên kết với đơn bán hay dòng đơn.** Không có cột hoặc bảng nào cho biết một PXH phục vụ đơn nào, nên không truy vết được PXH_001/PXH_002 thuộc đơn nào. Người dùng xin trùng mà hệ thống không phát hiện.
3. **P1 — Nguồn hàng của đơn chỉ là ghi chú văn bản.** Có 419 đơn đang có "KẾ HOẠCH NGUỒN HÀNG"; **416 đơn không có một dòng `order_line_sources` nào**. Cả hệ thống chỉ có 9 dòng nguồn, thuộc 7 đơn. Trạng thái "Nháp" ghi cứng trong ghi chú nên không bao giờ cập nhật: PXH_005 đã xoá mà vẫn hiện "Nháp 4.600".
4. **P1 — Hàng về giữ theo thứ tự duyệt đơn (FIFO), không theo đơn đã đặt mua.** Hàng mua cho đơn Y bị giữ cho đơn X. Đã tái hiện; production có 2 lượt giữ, 43 sản phẩm, đi sai đơn.
5. **P1 — Phiếu đóng gói nháp với nguồn "Đặt NCC / Điều chuyển" chiếm tồn vật lý** dù hàng chưa về. Hàng có thật trong kho nhưng đơn khác bị báo còn 0. Production có 16 đơn, 22.789 sản phẩm ở trạng thái này; thêm 11 đơn, 566 sản phẩm theo nguồn điều chuyển.
6. **P1 — Liên kết nghiệp vụ cất trong `audit_logs`**: đóng gói nối với PXH (`packing-early-plan`) và phiếu nối với chuyến giao (`packing-trip`). Không có khoá ngoại, không có ràng buộc. Toàn bộ 24 phiếu nháp "hàng đang về" đang mở **đều không có liên kết này**, nên không giữ được nguồn NCC nào.

---

## 1. Sơ đồ quy trình

### 1.1 Hiện tại (đã kiểm chứng trên code + dữ liệu)

```
Báo giá ──(trình duyệt, quote-sourcing.js)──► tạo NGAY các chứng từ độc lập, TRƯỚC khi có đơn:
   │        • POST /purchase-orders   (DMH, supplier_order_sources: type=quote, KHÔNG có dòng đơn)
   │        • POST /purchase-early-requests (PXH "chung", KHÔNG có đơn / dòng đơn)
   │        • POST /stock-transfers
   │        → ghép thành CHUỖI VĂN BẢN "KẾ HOẠCH NGUỒN HÀNG …" lưu vào sales_orders.note
   ▼
Sinh đơn/HĐKT (POST /orders, body.stockPlan) ──► saveQuoteStockPlan: tạo packing_slips nháp
   │        (plan_source = stock|purchase|transfer|incoming, sourceNote = text) — chia theo SKU, gán dòng theo thứ tự lineNo
   ▼
Duyệt đơn ──► holdOrderStock: giữ tồn tại kho bán (order_stock_holds), không quan tâm plan_source
   ▼
PXH: draft → submitted → NCC/Manager accepted   (purchase_early_request_allocations → incoming_shipment_lines)
   │   Kiểm lượng = SL đặt − đã nhận  (KHÔNG trừ PXH khác, KHÔNG trừ order_line_sources)
   ▼
Phiếu đóng gói "giao trước" ──► liên kết PXH chỉ qua audit_logs('packing-early-plan')
   ▼
Nhập kho (supplier_receipts) ── có earlyRequestId: chứng minh hàng của PXH
   │                          └ không có: hàng "chung"; topUpWaitingOrders giữ FIFO theo approvedAt
   ▼
Xác nhận đóng gói = XUẤT KHO (stock_moves issue) ──► lịch giao (deliveries) → đang giao → đã giao
     (huỷ lịch giao KHÔNG huỷ xuất kho; phiếu đã xuất vẫn được tính — đúng)
```

### 1.2 Đề xuất

```
Báo giá ──► "Kế hoạch nguồn" chỉ là NHÁP trong báo giá (không tạo chứng từ thật)
   ▼
Sinh đơn/HĐKT  ═══ MỘT giao dịch DB ═══
   │   • tạo đơn + dòng đơn
   │   • tạo nguồn THẬT theo từng dòng: order_line_sources(kind=stock|purchase|transfer|early, order_line_id, source_line_id, qty)
   │   • nếu cần tạo DMH/PXH/điều chuyển → tạo TRONG cùng giao dịch, idempotency key = (quote_id, revision)
   ▼
Ngân sách nguồn duy nhất cho mỗi dòng đơn mua (incoming_shipment_lines):
   capacity = SL đặt − nhận thường không gắn đơn − Σ cam kết còn mở (PXH chưa bị từ chối + order_line_sources active)
   ▼
Nhập kho: ưu tiên chuyển cam kết → giữ hàng cho ĐÚNG order_line_id; phần dư mới FIFO
   ▼
Đóng gói/xuất/giao như hiện tại (đang đúng), đọc trạng thái nguồn từ bảng, không từ ghi chú
```

---

## 2. Bảng lỗi

| # | Mức | Loại | Mô tả | Vị trí | Bằng chứng |
|---|---|---|---|---|---|
| 1 | **P0** | Nghiệp vụ + đồng thời | PXH tính "còn về" = SL đặt − đã nhận, **không trừ** phân bổ của PXH khác (nháp, chờ, đã chấp nhận) và cam kết `order_line_sources`. Khoá `early-sku:` chỉ xếp hàng chứ không chặn trùng. | `src/modules/suppliers/api/early-request-routes.ts:146-185` (`replaceDraftLines`), `src/modules/suppliers/api/incoming-stock.ts:29` (`left`), cùng `submitEarlyDraft` và `respondEarlyLine` (không kiểm lại capacity). Bảng `purchase_early_request_allocations` | Repro A1/A2: PO 8.000 → **10.000** đã chấp nhận (lần lượt) và 10.000 (đồng thời). Production: **33 dòng PO**, thừa **12.270**. Ví dụ: DMH_20261128_002 / 01357224603 đặt 3.512, xin 7.530; DMH_20261016_053 / 581586000 đặt 3.000, xin 3.841 |
| 2 | **P0** | Liên kết dữ liệu | PXH không có `order_id` / `order_line_id`. `purchase_early_request_lines` unique theo `(request_id, sku)`, nên cùng SKU của hai dòng đơn không tách được. | `src/modules/suppliers/early-request-schema.ts:14-18`. Chỉ khi tạo từ phiếu đóng gói (`packingLineId`) mới có liên kết, và liên kết đó nằm trong audit_logs | PXH_001_29122026 (Lê Minh Thái, 841) và PXH_002_29122026 (Nguyễn Xuân Hoa, 900 + 3.000 mã 031199000): audit chỉ có `lines/scope`, **không có đơn nào** |
| 3 | P1 | Liên kết dữ liệu + hiển thị | Kế hoạch nguồn từ báo giá chỉ lưu thành văn bản trong `sales_orders.note` và phiếu đóng gói nháp với `sourceNote` dạng chữ. Không tạo `order_line_sources`. Trạng thái "· Nháp" ghi cứng lúc tạo. | `trial-ui/quote-sourcing.js:107,155-157,204-206`, `trial-ui/source-summary.js:1-60` (đọc ghi chú bằng regex), `src/modules/sales/api/quote-sourcing-routes.ts:59-107` | DH_013: ghi chú vẫn "Phiếu xin giao trước chung · Nháp" trỏ PXH_005 đã xoá 29/12 09:37. Production: 20 đơn mở có 62 tham chiếu PXH trong ghi chú; **6 trỏ phiếu đã xoá**, 4 phiếu đã gửi nhưng vẫn hiện "Nháp". 416/419 đơn không có nguồn theo dòng |
| 4 | P1 | Nghiệp vụ | Hàng nhập về được giữ theo thứ tự `approvedAt` của mọi đơn đang chờ cùng SKU tại kho, **bỏ qua** `supplier_order_sources` (PO lập cho báo giá/đơn nào) | `src/modules/sales/api/order-hold-store.ts:110-136` (`topUpWaitingOrders`, dòng 118) | Repro `arrival-fifo`: PO lập cho Y, nhập 1.000 → **X (không đặt mua) giữ 1.000, Y giữ 0**. Production: 2/15 lượt giữ khi hàng về đi sai đơn (DH_002_20122026, DH_005_28122026; 43 sp) |
| 5 | P1 | Nghiệp vụ (chặn sai) | Phiếu đóng gói nháp có `plan_source` purchase/transfer bị tính như phần **đã cam kết tồn vật lý** tại kho bán | `src/modules/sales/api/packing-commitments.ts:52-75` (nhánh `else` ở dòng 57-60 cộng `group.qty` mọi plan khác 'incoming') | Repro `plan-purchase-blocks-stock2`: X đặt NCC 1.000, không giữ; kho có 1.000 thật → Y thấy `available: 0`. Production: 16 đơn / 22.789 sp (purchase) + 11 đơn / 566 sp (transfer) đang ở dạng này |
| 6 | P1 | Liên kết dữ liệu | Liên kết đóng gói↔PXH (`packing-early-plan`), phiếu↔chuyến (`packing-trip`), phiếu tách (`early-request-split-child`) **lưu trong audit_logs** và được đọc lại làm dữ liệu nghiệp vụ | `src/modules/suppliers/api/packing-early-budget.ts:27-36,161`; `src/modules/sales/api/packing-commitments.ts:31`; `src/modules/sales/api/packing-routes.ts:87,112-115` | Phiếu "incoming" sinh từ báo giá **không có** bản ghi này: cả 24/24 phiếu nháp incoming đang mở (15 đơn, 7.799 sp) không giữ được phần nào của PO và cũng không chứng minh được nguồn khi xuất |
| 7 | P1 | Nghiệp vụ | Phiếu nhập thường được nhận hết phần còn lại của PO, dù PXH đã được NCC chấp nhận. Chỉ PXH có phiếu đóng gói liên kết mới được dành chỗ. Sau đó PXH còn "phải nhận = 0", phần đã hứa cho đơn rơi vào FIFO (lỗi #4) | `packing-early-budget.ts:85-112` (`checkReceiptCapacity` chỉ dùng `packingClaims`) | Repro E: PXH 1.300 accepted → nhập thường 8.000 **được nhận**; PXH nhận 0, `receivedElsewhere 8000`. Không bị nhập 9.300 |
| 8 | P1 | Liên kết | Hai hệ thống nguồn song song (`order_line_sources` purchase và PXH allocation) không đồng bộ. PXH tự chọn PO khác với nguồn đã gắn | `early-request-routes.ts` (`resolveEarlyOrderSources` chọn theo lượng còn) và `source-allocation.ts` | DH_003_23122026: nguồn dòng trỏ DMH_20261016_013 (1.300), phiếu xin/đóng gói trỏ DMH_20261016_014. Đơn phải huỷ DG_002, xuất lại từ kho (DG_003, DG_007) và huỷ 4/6 lịch giao |
| 9 | P1 | Liên kết + orphan | Chứng từ tạo từ báo giá **trước** khi sinh đơn, trong các request riêng. Nếu sinh đơn thất bại hoặc F5/Back thì chứng từ bị bỏ lại. Khoá idempotency sinh mới mỗi lần mở dialog | `trial-ui/quote-sourcing.js:34,151` (`crypto.randomUUID()` theo phiên dialog) | DMH_20261225_007 → huỷ sau 15 phút → DMH_20261225_008 cùng nội dung. Production: **7 DMH (1.946 sp) gắn 6 báo giá chưa có đơn còn hiệu lực**, đã quá 3 ngày |
| 10 | P2 | Nghiệp vụ | Kế hoạch từ báo giá gộp theo SKU rồi rải vào dòng đơn theo `lineNo`. Không chọn được dòng khi cùng SKU khác logo/giá/ngày | `quote-sourcing-routes.ts:29-30,70,100-104` | Đọc code (stock-plan cộng dồn theo SKU; giao diện không có dòng) |
| 11 | P2 | Nghiệp vụ | Khi duyệt, đơn có kế hoạch "Đặt NCC" vẫn tự giữ hết tồn thật tại kho. Kế hoạch nguồn không ảnh hưởng ưu tiên | `order-hold-store.ts` (`holdOrderStock` khi duyệt) | Repro `plan-purchase-blocks-stock`: X kế hoạch purchase 1.000 nhưng giữ 1.000 tồn thật |
| 12 | P2 | Toàn vẹn | `order_stock_holds` không có CHECK `qty >= 0` hay unique `(order_line_id, client_key)`. Chống ghi lặp khi hàng về chỉ dựa vào code | `src/modules/sales/schema.ts:400-424` | Đọc schema |
| 13 | P2 | Hiển thị | Các con số Codex ghi trước đó đã cũ: 140419000 hiện **giữ 2.000** (1.400 + 600 từ 2 phiếu nhập 29/12), không phải 1.400 | — | Truy vấn `order_stock_holds` DH_013 |

**Các phần đã kiểm và đang đúng** (không phải lỗi):
- Giữ hàng tại kho: 2.564 / 1.510 / 1.500 không lấn nhau.
- Xuất kho đồng thời với huỷ: 53 test có sẵn, gồm các chế độ `parallel` và `race`, đều qua trên PostgreSQL thật.
- Xuất từng phần.
- Hủy lịch giao rồi lập lại (H): không xuất lần hai, không bị kẹt (repro `h-redelivery`).
- Phiếu nhập không vượt PO (E): không thành 9.300.
- Dòng Sale miễn quản lý tồn (J): `sale-mixed-lifecycle` qua.

---

## 3. Trả lời các câu hỏi bắt buộc

| Câu hỏi | Trả lời (đã kiểm chứng) |
|---|---|
| Sinh đơn từ báo giá có thực sự tạo DMH/PXH/điều chuyển? | **Có tạo chứng từ thật, nhưng do trình duyệt tạo trước, ngoài giao dịch sinh đơn.** Đơn chỉ nhận văn bản ghi chú và phiếu đóng gói nháp. Không có liên kết DB giữa đơn và các chứng từ đó, trừ `supplier_order_sources` của DMH gắn theo báo giá |
| Tự gắn nguồn vào đúng orderLineId? | **Không.** `order_line_sources` không được tạo (416/419 đơn). Phiếu đóng gói nháp gắn dòng theo thứ tự `lineNo` |
| Chỉ lưu URL/chuỗi mô tả? | **Có**: `sales_orders.note` (URL `#/purchases/…`, `request=…`), `packing_slips.source_note` |
| Tạo nguồn xong mà sinh đơn lỗi thì có mồ côi? | **Có** (7 DMH / 1.946 sp hiện còn) |
| Back/F5/mất mạng/bấm hai lần? | Bấm lại **trong cùng dialog** dùng lại khoá, nên an toàn. **F5, Back hoặc mở lại dialog** sẽ tạo khoá mới, nên tạo trùng (DMH_007 rồi DMH_008) |
| Đã đặt từ báo giá, sinh đơn rồi đặt lại có tính trùng? | Đặt NCC: **không trùng**, `purchase-store.ts:370-390` gộp báo giá với đơn. Xin trước (PXH): **có trùng**, không có kiểm tra |
| Xin trước có trừ khả dụng của đơn khác? | **Không** (lỗi #1). Chỉ PXH có phiếu đóng gói liên kết mới được trừ |
| Các trạng thái được tính thế nào? | PXH: nháp, chờ và đã chấp nhận đều **không** được trừ khỏi lượng còn về khi lập PXH khác. Bị từ chối hoặc đã xoá thì bỏ. DMH đã huỷ bị loại (`cancelledAt`). `supplier_order_sources` của DMH đã huỷ vẫn `cancelled_quantity = 0`, nhưng các truy vấn có lọc `isNull(cancelledAt)` |
| Có trừ hai lần PO + PXH + phiếu nhập + giữ hàng? | `purchaseUsage` cố tình dùng max(đã nhận, đã giữ) nên **không trừ hai lần**. Ngược lại, có lỗi **không trừ lần nào** (PXH) |
| Hàng nhập có giữ đúng đơn đã đăng ký? | **Không bảo đảm** (lỗi #4, #7) |
| Huỷ lịch giao có mất liên kết phiếu đã xuất? | **Không**. Phiếu đã xuất vẫn được tính cho lịch mới (repro H) |
| Huỷ PXH/DMH, màn hình đơn có cập nhật? | **Không**, ghi chú vẫn ghi "Nháp" (lỗi #3). Lượng giữ thật thì tính từ bảng nên đúng |
| Có trường hợp hàng đủ thực tế mà vẫn bị chặn? | **Có** (lỗi #5) |
| Có trường hợp chưa nhập mà cho xuất từ nguồn NCC? | **Không thấy**. Xuất kho luôn cần tồn thật. Phiếu "giao trước" cần phiếu nhập có `earlyRequestId` (`checkEarlyIssue`) |
| Gắn lại phiếu nhập có sẵn mà không nhập lần hai? | Có route đối soát (`/supplier-receipts/:id/reconcile-sapo`, liên kết Sapo), không ghi sổ kho. Kịch bản F **chưa tái hiện** bằng test (xem mục 7) |
| CRM, POS và Sapo có dùng chung ngân sách tồn? | **CRM và POS dùng chung** (`packingPlanInputs` dùng cho cả hai). **Sapo không chung**: đơn nháp Sapo không giữ tồn trên CRM và ngược lại |

---

## 4. Đối chiếu đơn thực tế (production, chỉ đọc)

### DH_013_25122026 (0b73c7b3…, kho catalog-warehouse-1 = KHO VIGIFTS, đã duyệt)

| SKU | Đặt | Đã xuất (sổ kho) | Đang giữ | Nguồn theo dòng | Ghi chú |
|---|---|---|---|---|---|
| 031199000 | 3.000 | **3.000** (DG_019, 28/12; tồn trước đó 4.486, không lấn giữ của đơn khác) | 0 | không có | Ngày 29/12 có điều chỉnh +2.999 rồi −2.999 trên DG_019, tổng bằng 0 |
| 581586000 | 1.000 | 0 | **0** | không có | Kho VIGIFTS còn **159**, không bị ai giữ. DG_020 và DG_021 đã huỷ |
| 581885000 | 5.000 | **800** (DG_022, 25/12) | **4.200** (từ phiếu nhập cf912b69, 29/12) | không có | DG_023 (purchase 4.200) đã huỷ |
| 140419000 | 2.000 | 0 | **2.000** (1.400 + 600 từ 2 phiếu nhập 29/12) | không có | Khác số Codex ghi (1.400) |

- **DMH_20261225_007** (huỷ, cũ) và **DMH_20261225_008** (đã duyệt) có cùng nội dung: 581885000 × 4.200 và 140419000 × 1.400. Cả hai `supplier_order_sources` loại `quote` HRC_BG_003_24122026, không gắn dòng đơn.
- **PXH_005_25122026** = 3.000 + 900 + 100 + 200 + 400 = **4.600**, đã xoá 29/12 09:37. Ghi chú đơn vẫn ghi "· Nháp". Đây là lỗi hiển thị do nguồn chỉ là chữ trong ghi chú.
- **GH_005_28122026** đã huỷ. 3.800 đã xuất vẫn được tính. Lập lịch giao mới **không** xuất lần hai (repro H).

### SKU 581586000 / DMH_20261016_053 (dòng 7e77c75a…)

- Đặt 3.000, đã nhận 2.100, toàn bộ qua **PXH_001_17112026** (accepted 2.100). Còn về **900**.
- **PXH_001_29122026** (nháp, Lê Minh Thái, 09:40): 841 và **PXH_002_29122026** (nháp, Nguyễn Xuân Hoa, 10:30): 900. Tổng 1.741, gấp gần hai lần 900. **Cả hai đều không gắn đơn nào.**
- Toàn hệ thống chỉ có **một** dòng đơn còn thiếu mã này: DH_013, thiếu 1.000. Mà 841 + 159 tồn tại kho VIGIFTS = 1.000, và 900 + 100 (DMH_20261203_003) = 1.000 theo ghi chú. Hai nhân viên rất có thể **đang xin trùng cho cùng DH_013**. Cần người lập xác nhận, hệ thống không tự kết luận được.
- **Chưa phiếu nào khoá được nguồn.** Nếu cả hai được gửi và NCC chấp nhận, hệ thống vẫn cho qua (lỗi #1).
- PXH_002 còn xin **3.000 mã 031199000** từ DMH_20261016_052. DH_013 đã xuất đủ 3.000 mã này. Phải xác minh PXH_002 phục vụ đơn nào, vì các đơn khác còn thiếu mã này là DH_20261010_001 (1.450), DH_007_26112026 (600) và DH_005_18122026 (200, kho khác).

### DH_003_23122026 (153009000, đặt 2.810)

Nguồn theo dòng là DMH_20261016_013 × 1.300 (đã `released`). Phiếu xin trước và phiếu đóng gói DG_002 lại trỏ DMH_20261016_014. DG_002 bị huỷ 2 phút sau khi gửi, và được xuất bằng DG_003 (1.300, từ tồn kho, 25/12). Hàng PXH về ngày 26/12 (PNH_20261226_005, có earlyRequestId), rồi xuất DG_007 (1.300, 29/12). **Tổng xuất 2.810, đã giao 2.810: đơn đã xong.** Tất cả trục trặc đến từ lỗi #8: hai nguồn trỏ hai PO khác nhau, khiến người dùng phải huỷ 4/6 lịch giao.

---

## 5. Kết quả tái hiện (PostgreSQL 16 cô lập)

| Kịch bản | Kết quả | Mong đợi | Thực tế |
|---|---|---|---|
| **A** PO 8.000, 2 × 5.000 (lần lượt và đồng thời) | **LỖI P0** | Phiếu thứ hai bị chặn ở 3.000 | Cả hai 201 → gửi 200 → chấp nhận 200; tổng **10.000** |
| B Kho 2.564, A giữ 1.510, B xuất 1.500 | Đạt | Không lấn | Test có sẵn `packing-shared-holds` (12 chế độ, gồm `parallel` và `race`) đều qua |
| C 2.810 = 1.510 kho + 1.300 giao trước, nhập và xuất từng phần | Đạt về sổ kho, **kẹt về liên kết** | — | `packing-early*`, `crm-early-receipts` qua. Dữ liệu thật DH_003 cho thấy kẹt do lỗi #8 |
| D Cùng SKU nhiều dòng | **P2** (đọc code) | Gán đúng dòng | Kế hoạch gộp theo SKU, gán theo `lineNo` |
| E PO 8.000, PXH 1.300, nhập thường toàn bộ | Không vượt, **mất cam kết** | Không thành 9.300; cam kết PXH được giữ | Không thành 9.300. PXH nhận 0, nhập thường lấy hết (lỗi #7) |
| F Xuất hết từ phiếu nhập A, nhập B rồi gắn lại A | **Chưa tái hiện** | — | Code `receipts()` khớp theo `receiptId + earlyRequestId`, không theo tồn tổng. Chưa viết test |
| G Xuất đồng thời với huỷ nhập/PXH/giữ/chuyển kho | Đạt | Không âm, không lệch | Có khoá `stock_holds` / `supplier_order_sources` / ledger. Test có sẵn trên PostgreSQL thật qua |
| H Đã xuất 3.800, huỷ lịch, lập lại | Đạt | Không xuất lần hai | Tồn vẫn 1.200. Đóng gói lại bị chặn ("còn 0"). Lịch mới chuyển sang "đang giao" thành công (HTTP 200) |
| I Nhiều kho, pháp nhân, hết hạn giữ, đơn cũ | Một phần | — | Ràng buộc kho và pháp nhân có trong `checkEarlyIssue`. Lỗi #4 xảy ra cùng kho. Đơn cũ thiếu liên kết là phổ biến (lỗi #3) |
| J Dòng Sale miễn quản lý tồn | Đạt | Không bút toán | `sale-mixed-lifecycle` qua |
| K Double-click, retry, tab cũ | Một phần | — | API có idempotency key và revision. Trùng xảy ra ở mức giao diện (F5) và ở PXH (A2) |
| Bổ sung: hàng về cho đơn đã đặt mua | **LỖI P1** | Giữ cho Y | Giữ cho X 1.000, Y 0 |
| Bổ sung: kế hoạch "Đặt NCC" chặn tồn thật | **LỖI P1** | Y giữ được 1.000 | Y `available: 0` |

Lệnh chạy:

```
TEST_PG_URL=postgres://postgres@127.0.0.1:55432/postgres node --import tsx --test tests/audit-repro/*.test.ts
```

---

## 6. Truy vấn chỉ đọc để rà toàn hệ thống

```sql
-- R1. Dòng đơn mua bị PXH xin vượt tổng SL đặt (lỗi #1). Hiện: 33 dòng, thừa 12.270
with early as (select a.purchase_line_id line_id, sum(a.quantity) q, string_agg(distinct r.ticket_number, ',') tickets
  from purchase_early_request_allocations a join purchase_early_request_lines l on l.id=a.request_line_id
  join purchase_early_requests r on r.id=l.request_id where r.deleted_at is null and a.status<>'rejected' group by 1)
select s.ticket_number, sl.sku, sl.quantity ordered, e.q claimed, e.tickets
from incoming_shipment_lines sl join incoming_shipments s on s.id=sl.shipment_id join early e on e.line_id=sl.id
where s.cancelled_at is null and e.q > sl.quantity + 0.001 order by e.q - sl.quantity desc;

-- R2. Hàng về bị giữ cho đơn không phải đơn đặt mua (lỗi #4). Hiện: 2 lượt, 43 sp
with h as (select h.*, split_part(h.client_key,':',3) receipt_id from order_stock_holds h where h.client_key like 'arr:receipt:%')
select o.order_no, h.sku, h.qty, s.ticket_number from h join supplier_receipts r on r.id=h.receipt_id
join incoming_shipments s on s.id=r.shipment_id join sales_orders o on o.id=h.order_id
where exists(select 1 from supplier_order_sources so where so.shipment_id=r.shipment_id and so.sku=h.sku)
  and not exists(select 1 from supplier_order_sources so where so.shipment_id=r.shipment_id and so.sku=h.sku
      and ((so.source_type='order' and so.source_id=o.id) or (so.source_type='quote' and so.source_id=o.quote_id)));

-- R3. Phiếu đóng gói nháp chiếm tồn dù nguồn chưa về (lỗi #5, #6)
select ps.plan_source, count(distinct ps.order_id) orders, sum(pl.qty) qty,
  count(distinct ps.id) filter (where al.id is null and ps.plan_source='incoming') incoming_without_link
from packing_slips ps join packing_slip_lines pl on pl.slip_id=ps.id join sales_orders o on o.id=ps.order_id
left join audit_logs al on al.id=ps.id and al.action='packing-early-plan'
where ps.status in ('draft','sent') and o.status in ('confirmed','delivering','draft') and o.channel='crm' and ps.source='warehouse'
group by 1;

-- R4. Ghi chú đơn trỏ PXH đã xoá (lỗi #3). Hiện: 6/62 tham chiếu, 20 đơn
with refs as (select o.order_no, (regexp_matches(o.note,'request=([0-9a-f-]{36})','g'))[1] rid
  from sales_orders o where o.note like '%KẾ HOẠCH NGUỒN HÀNG%' and o.status not in ('cancelled','delivered'))
select refs.order_no, r.ticket_number, r.status, r.deleted_at from refs join purchase_early_requests r on r.id=refs.rid where r.deleted_at is not null;

-- R5. DMH mồ côi theo báo giá (lỗi #9). Hiện: 7 DMH, 1.946 sp
select s.ticket_number, so.source_no, so.sku, so.quantity-so.cancelled_quantity qty
from supplier_order_sources so join incoming_shipments s on s.id=so.shipment_id
where so.source_type='quote' and s.cancelled_at is null and s.created_at < (now()-interval '3 days')::text
  and not exists(select 1 from sales_orders o where o.quote_id=so.source_id and o.status<>'cancelled');

-- R6. Đơn dùng kế hoạch nguồn bằng ghi chú nhưng không có nguồn theo dòng. Hiện: 416/419
select count(*) filter (where not exists(select 1 from order_line_sources s where s.order_id=o.id)) from sales_orders o
where o.note like '%KẾ HOẠCH NGUỒN HÀNG%' and o.status<>'cancelled';
```

---

## 7. Hướng xử lý an toàn cho DH_013_25122026 (thao tác tay, cần người phụ trách xác nhận)

1. **581885000 và 140419000 đã giữ đủ** (4.200 và 2.000). Lập lịch giao rồi đóng gói và xuất bình thường. Không lập thêm đơn mua.
2. **031199000 đã xuất 3.000.** Lập lịch giao mới cho 3.000, dùng lại phiếu DG_019 đã xuất; hệ thống không bắt xuất lại.
3. **581586000 (thiếu 1.000):**
   - Hỏi **Lê Minh Thái** (PXH_001, 841) và **Nguyễn Xuân Hoa** (PXH_002, 900) xem phiếu nào thật sự cho DH_013. **Xoá một phiếu nháp**, đừng gửi cả hai.
   - Phương án gợi ý: giữ PXH_001 841 và giữ tay 159 đang có tại KHO VIGIFTS (`/orders/:id/holds`), tổng 1.000. Hoặc giữ PXH_002 900 và xin 100 từ DMH_20261203_003, theo kế hoạch cũ.
   - Gửi NCC **sau** khi đã xoá phiếu trùng.
4. **Dòng 031199000 × 3.000 trong PXH_002:** xác minh phục vụ đơn nào. Nếu là cho DH_013 thì **bỏ dòng đó**, vì DH_013 đã xuất đủ.
5. Không sửa `sales_orders.note` bằng SQL. Nếu cần, Sale cập nhật lại phần ghi chú kế hoạch trên giao diện để bỏ dòng "PXH_005 · Nháp" đã xoá.
6. Không cần migration hay sửa sổ kho cho đơn này. Tồn và giữ hàng hiện **khớp** sổ kho.

---

## 8. Kế hoạch sửa tận gốc

| Bước | Nội dung | Migration | Tương thích và hoàn tác |
|---|---|---|---|
| 1 (P0, làm ngay) | Tính capacity PXH = SL đặt − nhận − Σ phân bổ PXH khác (chưa bị từ chối, chưa xoá, phần chưa nhận) − Σ `order_line_sources` active còn mở. Kiểm ở lưu nháp, gửi và chấp nhận (`respondEarlyLine` kiểm lại lần cuối). Giữ advisory lock `early-sku:` và thêm lock theo `purchase_line_id` | Không | Phiếu cũ đang vượt (33 dòng) chỉ cảnh báo và chặn lần gửi hoặc chấp nhận tiếp. Không tự sửa dữ liệu. Hoàn tác = revert PR |
| 2 (P0) | Thêm `purchase_early_request_lines.order_line_id` (nullable) và bỏ unique `(request_id, sku)`, đổi thành `(request_id, sku, order_line_id)`. Màn hình xin trước bắt buộc chọn dòng đơn khi tạo từ đơn | Có (thêm cột, đổi index) | Phiếu cũ để `null`, hiển thị "chưa gắn đơn". Hoàn tác: cột nullable, giữ được |
| 3 (P1) | Chuyển liên kết `packing-early-plan` / `packing-trip` từ audit_logs sang bảng `packing_slip_sources` (slip_id, allocation_id, po_line_id, order_line_id, qty, received_before) có khoá ngoại | Có (bảng mới + backfill **chỉ đọc** audit để INSERT) | Đọc song song bảng mới và audit trong 1 phiên bản, rồi bỏ đọc audit |
| 4 (P1) | Sinh đơn từ báo giá tạo `order_line_sources` **trong cùng giao dịch**: purchase gắn với dòng DMH, early gắn với allocation PXH, transfer gắn với dòng điều chuyển. Ghi chú chỉ để hiển thị. `source-summary.js` đọc trạng thái từ API | Không (bảng đã có) | Đơn cũ vẫn hiển thị ghi chú, kèm nút "Gắn nguồn đã có" |
| 5 (P1) | `topUpWaitingOrders`: trước FIFO, giữ cho các đơn có `supplier_order_sources` hoặc `order_line_sources` trên đúng PO và dòng đã nhận | Không | Lượt giữ cũ giữ nguyên |
| 6 (P1) | `packingCommitments`: phiếu nháp plan purchase/transfer **không** tính vào cam kết tồn vật lý cho tới khi hàng về hoặc chuyển xong | Không | Có thể làm sau bước 4 |
| 7 (P1) | Quote-sourcing: idempotency key = `quote_id + revision + loại nguồn`, lưu server-side. Không tạo chứng từ trước khi bấm "Sinh đơn" (hoặc tạo nháp gắn báo giá rồi gắn lại đơn trong cùng giao dịch) | Không | — |
| 8 (P2) | CHECK `order_stock_holds.qty >= 0`; unique `(order_line_id, client_key)` where client_key not null | Có (assert trước: không có dòng vi phạm) | — |

**Kiểm thử hồi quy cần thêm:**
- Repro A1/A2: hiện **đỏ**, phải chuyển xanh.
- `arrival-fifo`, `e-early-then-normal-receipt` (bổ sung assert cam kết PXH), `plan-purchase-blocks-stock2`.
- PXH từ đơn có `order_line_id`, cùng SKU hai dòng (D).
- F (gắn lại phiếu nhập đã tiêu thụ).
- Toàn bộ `packing-*`, `early-*`, `order-hold-*` chạy cả PGlite và `TEST_PG_URL`.

---

## 9. Giới hạn của lần audit này

- **Chưa tái hiện F** bằng test, mới đọc code. I mới tái hiện một phần: chưa test đa pháp nhân hay giữ hàng hết hạn.
- Không thực hiện thao tác UI thật: F5/Back giữa các bước dialog chỉ được suy ra từ code `quote-sourcing.js`.
- Số liệu production là ảnh chụp lúc khoảng 11:00 UTC 29/12, nên có thể đổi khi nhân viên tiếp tục thao tác.
- Không đọc dữ liệu Sapo cho phần tồn (CRM và Sapo không dùng chung ngân sách). Không gọi ghi Sapo, GHN hay SePay.
