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

## Chưa có trong PR 1
- **Đơn web (tính cho NVBH):** CRM chưa lưu ngày giao thành công của đơn web, chỉ lưu trạng thái GHN hiện tại. PR 2 thêm cột ngày giao (migration, chạy sau `DUYỆT MIGRATION`).
- **Manager ghi nhận tay:** PR 2 thêm bảng ghi nhận có lý do và lịch sử (migration).
- **Áp vào phiếu lương / quỹ cửa hàng:** PR 3, sau khi Anh Thái đối chiếu số tháng 12/2026.

## Xem số
Lương tháng → **Đối chiếu DS theo ngày giao** (chỉ Manager): cửa hàng ML / Lock và từng Sale, cách cũ so với theo ngày giao, phần chờ giao, danh sách từng lần ghi nhận. API `GET /api/staff/hr/delivered-revenue/:month`, chỉ đọc.

## Kiểm tra
`tests/app/delivered-revenue.test.ts`: mốc chuyển đổi, giao nhiều chuyến qua hai tháng, ranh giới 23:30 / 00:30 giờ Việt Nam, giao thất bại, đơn huỷ, chờ giao, POS tại quầy, POS COD, hàng trả, Sale Admin giữ cách cũ, chỉ Manager, tắt bằng tham số, không ghi dữ liệu. Chỉ dữ liệu giả (PGlite).
