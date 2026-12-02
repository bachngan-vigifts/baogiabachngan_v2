# Xuất Excel từ Tổng quan

Năm nút dưới bộ lọc: Nhân viên, Chi nhánh, Thời gian, Sản phẩm, Toàn bộ. Kỳ từ/đến tháng và nhóm/nhân viên hiện tại đi cùng yêu cầu xuất. Mỗi file có Thông tin, bảng tổng hợp được chọn, Chi tiết chứng từ và Chi tiết sản phẩm; Toàn bộ có đủ bốn bảng tổng hợp. Excel có AutoFilter, số lượng/tiền giữ kiểu số.

Nguồn: GET /dashboard/export, dữ liệu mới tại thời điểm xuất trong một snapshot read-only. Không dùng cache 30 phút. Cùng quy tắc khối doanh số Tổng quan: ngày đơn trong kỳ, người phụ trách, không hủy; nháp chỉ được tính khi có HĐKT signed/completed. Không coi đây là doanh số KPI, doanh số ngày giao, công nợ hay thưởng. HĐKT hiển thị số HĐKT, mã đơn hệ thống ghi riêng.

Chi nhánh sử dụng quầy POS của ca bán, cùng ánh xạ của danh sách đơn; không có quầy thì VIGIFTS / CRM. Kho là cột riêng, không suy đoán nhóm lương. Thời gian tổng hợp theo ngày trong kỳ đã chọn. Nhân viên gom theo ID, không gom nhầm người trùng tên. Sản phẩm gom mã + đơn vị + thuế suất; dòng không mã gom theo tên. Thành tiền dòng giữ theo dữ liệu nguồn, không tự phân bổ phí/giảm giá cấp đơn, trả hàng hoặc hoa hồng; không lặp tổng đơn trên từng dòng sản phẩm. Do đó tổng dòng có thể khác tổng đơn.

Quyền dùng dashboardFilters: Manager/dashboard.all theo phạm vi toàn công ty; người còn lại chỉ thấy chứng từ của mình, không mở rộng theo đồng nghiệp/khách dùng chung. Lọc nhân viên/nhóm khác bị từ chối từ API. Không xuất giá vốn, ghi chú nội bộ hoặc dữ liệu lương.

Giới hạn an toàn: 12 tháng, 20.000 chứng từ, 100.000 dòng sản phẩm. Vượt giới hạn báo lỗi yêu cầu thu hẹp bộ lọc, không xuất phần đầu rồi coi là đầy đủ. Dữ liệu trống vẫn tạo file có tiêu đề và phạm vi.

Kiểm thử: dashboard.test.ts, dashboard-export-sheets.test.ts, dashboard-export-pos.test.ts và scripts/testing/dashboard-exports.mjs (màn Tổng quan thật với router/PGlite, PC/mobile, tải và đọc lại XLSX). Dữ liệu giả, chặn kết nối ngoài. Không cần migration; phát hành API trước UI. Chưa kiểm với dữ liệu production hoặc tải cực đại trên điện thoại thật.
