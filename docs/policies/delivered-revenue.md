# Doanh số theo ngày giao thành công

Anh Thái chốt ngày 01/12/2026. Bản hiện tại (PR 1) **chạy song song để đối chiếu, chưa áp vào phiếu lương**.

## Quy tắc
- **Mốc:** tham số lương `deliveredRevenueFrom` (Thiết lập lương → Doanh số theo ngày giao), mặc định `202612`. `0` = tắt.
- **Đơn trước mốc** (ngày đơn trước tháng mốc, tức các đơn đã duyệt trong tháng 11/2026): giữ cách cũ, tính vào tháng của ngày đơn. Cách mới **không tính lại**, kể cả khi giao xong sau mốc. CRM không lưu ngày duyệt đơn nên dùng ngày đơn làm mốc; Anh Thái đồng ý.
- **Đơn từ mốc:** mỗi chuyến giao "Đã giao" ghi nhận phần giá trị hàng của chuyến đó vào tháng giao thành công, theo giờ Việt Nam. Phần giá trị = giá trị cả đơn × tỷ lệ thành tiền dòng (chưa VAT) của hàng đã giao trong chuyến.
  - CRM: giá trị cả đơn = chưa VAT trừ hoa hồng khách, cùng cách KPI doanh số net hiện hành. Đơn chưa đối chiếu được hoa hồng ghi "chưa đối chiếu", không cộng.
  - POS bán tại quầy (không có chuyến giao, đơn đã giao): ngày bán.
  - POS ship COD: ngày GHN báo giao thành công.
  - Khách đến lấy: CRM chỉ chuyển đơn sang "Đã giao" qua chuyến giao, nên ngày chuyển "Đã giao" là ngày của chuyến đó. Đơn CRM "Đã giao" mà không có chuyến giao được liệt kê ở mục cần kiểm tra.
  - Giao thất bại, huỷ: không tính. Đơn huỷ: không tính.
  - Hàng trả sau giao (phiếu trả đã duyệt, `after_delivery`): trừ vào tháng duyệt phiếu trả, theo giá trị chưa VAT; với CRM nhân thêm tỷ lệ net/chưa VAT của đơn.
- **Sale:** người phụ trách đơn CRM. **Sale Admin giữ cách cũ** (theo ngày đơn, khi là người tạo đơn hoặc được giao hỗ trợ).
- **NVBH:** CRM của nhân viên thuộc bảng lương cửa hàng (ML / Lock) + POS của quầy được cấu hình cho cửa hàng.
- **Giao trễ:** mặc định theo ngày giao thực tế. Manager được ghi nhận tay sang tháng khác (PR 2).
- **Chống sai số (rà ngày 01/12/2026):**
  - Ngày giao nhập trước ngày đơn: ghi nhận vào ngày đơn và báo ở mục cần kiểm tra (không để rơi vào tháng trước mốc hoặc tháng đã chốt).
  - Các đợt giao chia theo lũy kế: tổng các đợt đúng bằng giá trị đơn, không lệch đồng do làm tròn, và không vượt 100% kể cả khi dữ liệu giao vượt số lượng đơn (có báo).
  - Đơn POS / CRM đã giao nhưng không có chuyến giao thành công, và đơn đã huỷ nhưng có hàng đã giao: không ghi nhận, liệt kê ở mục cần kiểm tra để xử lý (lập phiếu trả hoặc kiểm tra lại đơn).
- **Đã duyệt, chờ giao:** phần giá trị đơn CRM sau mốc chưa có chuyến giao thành công nào.

## Bản 2 (09/12/2026, migration `20261209090000_delivered_revenue_web_overrides.sql`)
- **Đơn web (tính cho NVBH theo quầy):** ngày ghi nhận = lần đầu đơn chuyển "Hoàn tất" (`web_store_orders.delivered_at`). Trigger trong DB ghi ngày này cho mọi đường cập nhật (webhook GHN, kiểm GHN định kỳ, cầu nối web Lock, cửa hàng bấm hoàn tất); cập nhật sau không đổi ngày đầu tiên.
  - Giá trị = tiền hàng chưa VAT (giỏ CRM đã sửa nếu có, không thì dòng hàng web); giảm giá cả đơn chia vào dòng; không gồm phí ship, phí khác. Dòng không tách thuế (web bán giá đã gồm VAT) quy về chưa VAT theo thuế suất của quầy.
  - Đơn hoàn tất trước migration: lấy ngày cập nhật cuối làm ngày **ước tính** và báo ở mục cần kiểm tra; nếu sai tháng, Manager chuyển tháng cho đơn đó.
  - Đơn đã hoàn tất rồi bị huỷ / hoàn tiền: không ghi nhận, báo để kiểm tra. Hoàn tiền một phần (SePay) chưa trừ ở bản này.
  - Đơn web chỉ tính cho cửa hàng, không tính cho Sale. Cột "Cách cũ" của cửa hàng chưa gồm web.
- **Manager chuyển tháng:** chuyển một lần ghi nhận (chuyến giao, bán tại quầy, phiếu trả, đơn web) sang tháng khác; bắt buộc lý do. Máy chủ tự tìm lần ghi nhận, không nhận ngày hay số tiền từ trình duyệt. Không chuyển về trước tháng bắt đầu hoặc trước tháng của đơn. Mỗi lần ghi nhận chỉ có một lần chuyển còn hiệu lực; huỷ thì giữ dòng, ghi người huỷ và lý do (lịch sử đầy đủ, có nhật ký).

## Chưa có
- **Áp vào phiếu lương / quỹ cửa hàng:** PR 3, sau khi Anh Thái đối chiếu số tháng 12/2026. Khi đó cần chặn chuyển tháng vào / ra khỏi tháng đã chốt lương.

## Xem số
Lương tháng → **Đối chiếu DS theo ngày giao** (chỉ Manager): cửa hàng ML / Lock và từng Sale, cách cũ so với theo ngày giao, phần chờ giao, danh sách từng lần ghi nhận. API `GET /api/staff/hr/delivered-revenue/:month`; chuyển tháng `POST /api/staff/hr/delivered-revenue/overrides`, huỷ `POST …/overrides/:id/void` (chỉ Manager).

## Kiểm tra
`tests/app/delivered-revenue.test.ts`: mốc chuyển đổi, giao nhiều chuyến qua hai tháng, ranh giới 23:30 / 00:30 giờ Việt Nam, giao thất bại, đơn huỷ, chờ giao, POS tại quầy, POS COD, hàng trả, Sale Admin giữ cách cũ, chỉ Manager, tắt bằng tham số, không ghi dữ liệu; đơn web (trigger ngày hoàn tất, chưa VAT, ước tính, hoàn tiền), chuyển tháng (quyền, lý do, kiểm tháng, huỷ, lịch sử). Chỉ dữ liệu giả (PGlite).
