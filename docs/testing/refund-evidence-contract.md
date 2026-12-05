# Hợp đồng bộ chọn chứng từ hoàn tiền v1

Các URL bên dưới dùng tiền tố API staff hiện có. Dùng phiên đăng nhập của người thao tác. Mọi GET đều chỉ đọc.

| Ngữ cảnh | GET | Tham số |
|---|---|---|
| Kiểm tra phiên bản | `/refund-evidence/readiness` | Không có |
| Hoàn phiếu trả POS | `/pos/returns/{returnId}/refund-evidence` | `shiftId`, `amount` |
| Hủy nhanh tại quầy | `/pos/orders/{orderId}/quick-cancel/refund-evidence` | `shiftId` |
| Hủy nhanh đơn GHN | `/pos/orders/{orderId}/ghn-quick-cancel/refund-evidence` | `shiftId` |
| Hoàn phiếu trả CRM | `/orders/{orderId}/returns/{returnId}/refund-evidence` | `drawerId`, `amount`. Thêm `action=finalize` ở màn hình duyệt và hoàn tất |
| Sửa phiếu tiền mặt sang chuyển khoản | `/refunds/{refundId}/correct/refund-evidence` | Không có |

`amount` là số nguyên VND dương. Dùng ID phiếu/đơn trong màn hình hiện tại. Server kiểm tra quan hệ đơn–phiếu, ca, két, quyền và hạn mức. Luồng hủy nhanh và sửa phiếu lấy số tiền từ chứng từ. Luồng GHN còn xác minh trạng thái vận đơn theo điều kiện hủy nhanh.

Readiness trả `{version:1, mode:"active"|"legacy"|"unavailable"}`. Các GET theo chứng từ trả thêm `allowExternal:boolean` và `candidates:Array<{id:string,label:string}>`. Nhãn gồm mã SePay, thời gian Việt Nam và số tiền. ID là khóa nội bộ của dòng sao kê. Danh sách tối đa 20 dòng mới nhất trong 14 ngày, cùng số tiền và tài khoản xác định được từ quầy/két. Tài khoản dùng chung ngoài phạm vi đã xác minh trả danh sách rỗng. Quyền chọn ngoài SePay lấy theo quyền hoàn chuyển khoản của thao tác hiện tại. Quyền xem tiền ra và đối soát SePay là điều kiện bổ sung cho lựa chọn SePay.

Ở `active`, truyền thẳng kết quả vào `picker.setOptions`. Gửi `evidenceKind:"external"` hoặc `evidenceKind:"sepay",sepayDebitId:<id>` bên cạnh trường tham chiếu hiện có; khi finalize, các trường thuộc đối tượng `refund`. Nếu API báo lỗi, đổi ngữ cảnh hoặc nhận kết quả cũ sau khi đổi số tiền, bỏ kết quả và reset lựa chọn. Danh sách đọc không giữ chỗ; server kiểm tra và giữ chỗ khi ghi.

## Thứ tự phát hành đề xuất

1. Áp migration chạy trong transaction với cờ v1 mặc định tắt. Bản đang chạy vẫn ghi phiếu chuyển khoản với tham chiếu cũ. DB giữ nguyên nguồn chưa phân loại và chặn ghi liên kết hoàn web.
2. Phát hành server và đủ các màn hình cùng phiên bản. UI mới phải đọc readiness trước khi gửi lựa chọn. Thiếu endpoint, sai phiên bản, lỗi mạng, `legacy` hoặc `unavailable` thì khóa luồng mới. Không gửi lựa chọn mới tới server cũ vì server cũ có thể bỏ qua trường lạ.
3. Chỉ sau kiểm tra đầy đủ các màn hình, triển khai hết các instance API và làm mới tài nguyên client mới cập nhật bản ghi `refund_evidence_rollout` v1 sang active trong đợt phát hành được duyệt. DB khóa bản ghi khi ghi phiếu để phân cách giao dịch đang chạy tại thời điểm kích hoạt.
4. Sau kích hoạt, client cũ gửi hoàn chuyển khoản thiếu loại chứng từ bị từ chối; UI hiện tại cần tải lại khi nhận `409 REFUND_UI_REFRESH_REQUIRED`. Trước kích hoạt, server từ chối payload có loại chứng từ bằng `503 REFUND_EVIDENCE_NOT_READY`. Không thử lại bằng cách bỏ trường. Khi cần khôi phục sau kích hoạt, giữ sổ khóa và phiên bản API tương thích, dừng luồng mới ở UI trong lúc sửa. Không hạ cờ để mở lại luồng nhập tự do.
