# Thanh lý đơn hàng

Đơn CRM/POS không kèm HĐKT có trạng thái thanh lý riêng trong thẻ Đơn hàng. Đơn kèm HĐKT tiếp tục sử dụng luồng Thanh lý HĐKT.

Người phụ trách/người tạo, Kế toán hoặc Manager có quyền xem đơn được gửi hồ sơ: xác nhận hồ sơ gốc, hoàn tất dịch vụ, kèm một ảnh. Chỉ Manager xét duyệt; đề nghị xuất hiện trong danh sách chờ duyệt nhóm Đơn hàng và có thông báo dẫn về đơn.

Trước khi gửi và duyệt, API kiểm tra đơn có nội dung, đã duyệt/còn hiệu lực, giao đủ và đóng các chuyến giao, xuất đủ đúng kho, tất toán thu/hoàn tiền, không còn hồ sơ trả hàng mở và hoá đơn yêu cầu đã phát hành. POS kiểm chứng sổ kho trực tiếp/phiếu giao/đóng gói, cộng theo SKU và tính cả bút toán đảo. Không tự ghi tồn, thu tiền, giao hàng hoặc đổi trạng thái đơn để đáp ứng điều kiện. Nội dung/nghĩa vụ thay đổi sẽ chặn duyệt hồ sơ cũ hoặc đổi nhãn đã duyệt sang Cần rà soát.

Hồ sơ, ảnh, lịch sử và audit lưu ở `order_liquidation_requests`, tách khỏi `contract_liquidation_requests`. Không thay nguồn tính thưởng Sale Admin: facts đơn hàng vẫn `liquidatedAt=null`, `liquidationValid=false`, không phát sinh thưởng thanh lý 10.000đ. Không thay doanh số/thưởng sao hoặc phiếu lương đã chốt.

## Phát hành

1. Theo DUYỆT MIGRATION, áp dụng `20261201090000_order_liquidation_review.sql` trước phát hành API/UI. Migration chỉ thêm bảng, index, ràng buộc và RLS; không backfill/chỉnh đơn thật.
2. Gate chỉ đọc `scripts/sql/assert-order-liquidation.sql` được đăng ký trong deploy API và phải qua. Khi thiếu bảng, các API thanh lý trả 503, danh sách chờ duyệt hiện có vẫn hoạt động.
3. Nếu rollback mã, giữ nguyên bảng và ảnh đã ghi, không drop lịch sử. Khoá ngoại và API xoá hẳn ngăn xoá đơn có hồ sơ.

## Xác minh cục bộ

- `node --no-wasm-code-gc --import tsx --test --test-concurrency=1 tests/app/order-liquidation.test.ts tests/app/contract-liquidation.test.ts`
- `PLAYWRIGHT_MODULE=... node --no-wasm-code-gc --import tsx scripts/testing/order-liquidation.mjs`
- UI dùng router thật/PGlite, dữ liệu và ảnh thử; chặn kết nối ngoài. PC 1280 và mobile 390: gửi ảnh, mất phản hồi/gửi lại cùng intent, Manager duyệt, nghĩa vụ đổi làm mất nhãn đã thanh lý.

Chưa chạy migration/deploy production, chưa thanh lý đơn thật, chưa kiểm thông báo push production.
