# Kiểm trạng thái kho của vận đơn GHN đã giao

Fixture trong `tests/app/web-ghn-direct-sync.test.ts` tạo một đơn mỗi shop, cho GHN báo giao đủ và để trống dòng xuất kho. Sau đó fixture bổ sung một sản phẩm hợp lệ trên mỗi đơn.

| Shop | Đường gọi | Lần đầu | Lặp khi đã giao | Sau khi sửa dòng hàng |
|---|---|---|---|---|
| LocknLock | Callback | Báo mã đơn Lock đang chặn | Vẫn báo chặn đúng đơn | Hết chặn, một lần xuất |
| Minh Long | Callback | Báo mã đơn Minh Long đang chặn | Vẫn báo chặn đúng đơn | Hết chặn, một lần xuất |
| LocknLock | Đồng bộ trực tiếp | Có lỗi kho đính kèm mã đơn | Cả lượt thường và lượt kiểm lại vận đơn đã giao đều thấy lỗi | Hết chặn, một lần xuất |
| Minh Long | Đồng bộ trực tiếp | Có lỗi kho đính kèm mã đơn | Cả lượt thường và lượt kiểm lại vận đơn đã giao đều thấy lỗi | Hết chặn, một lần xuất |
| LocknLock | Tác vụ phân trang | Kết quả cuối báo chặn | Hoàn tất vòng phân trang vẫn thấy đơn chặn | Hết chặn, một lần xuất |
| Minh Long | Tác vụ phân trang | Kết quả cuối báo chặn | Hoàn tất vòng phân trang vẫn thấy đơn chặn | Hết chặn, một lần xuất |

`checked` đếm vận đơn được hỏi GHN. Lượt thường có thể trả `checked: 0` và `ok: false` khi đơn đã giao còn bị chặn ở kho. `attempt_error` là lỗi phát sinh trong lượt xử lý. `stock_blocked` lấy từ trạng thái kho đang lưu khi tạo phản hồi. Danh sách `blockedOrders` chứa tối đa 20 đơn, có mã đơn, mã vận đơn, shop và lý do. `blockedOrdersTruncated` cho biết còn đơn ngoài danh sách. Callback chỉ đọc các đơn khớp mã vận đơn đã kiểm shop. Lượt đồng bộ hai shop đọc cả các đơn đã kết thúc. Việc đọc danh sách không ghi sổ kho.
