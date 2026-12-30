# Nút "Hỏi AI" (trợ lý hướng dẫn CRM)

Thay trang **Chat cùng AI** cũ (`#/ai-chat`, câu hỏi công khai, Claw trả lời qua n8n).

## Nhân viên thấy gì
- Nút tròn **Hỏi AI** nổi trên mọi trang sau khi đăng nhập. Kéo bằng chuột hoặc ngón tay; thả ra nút nép cạnh trái/phải gần nhất, không đè nút tin nhắn / tra giá, chừa thanh dưới điện thoại. Vị trí nhớ theo máy (`localStorage` `crm.aiHelpFab.v1`, chỉ lưu cạnh + tỉ lệ chiều cao).
- Bấm nút mở khung hỏi đáp (điện thoại: toàn màn hình; Esc hoặc × để đóng). Mỗi người chỉ thấy câu hỏi của mình.
- Link cũ `#/ai-chat` mở khung này, giữ trang đang xem. Menu "Chat cùng AI" và lối tắt trong khung Tin nhắn đã bỏ.

## AI chỉ trả lời, không làm thay
- `POST /ai-chat/questions` gọi Claude bằng `@anthropic-ai/sdk` (`src/modules/ai-chat/api/claude.ts`) **không có `tools`, `tool_choice`, MCP hay server tool** – mô hình chỉ trả chữ. Máy chủ chỉ lưu câu hỏi/câu trả lời vào `ai_chat_questions`; không có đường nào để AI gọi API nghiệp vụ.
- Quy tắc + kiến thức CRM: `src/modules/ai-chat/domain/guide.ts` (`HELP_RULES`, `CRM_GUIDE`). Sửa nội dung hướng dẫn ở `CRM_GUIDE`.
- Gửi kèm tên trang đang mở (lấy từ tiêu đề trang) và tối đa 3 câu hỏi–trả lời gần nhất của chính người hỏi.
- Bộ lọc nhạy cảm giữ nguyên: câu có mật khẩu, token, số điện thoại, dãy số 9–12 chữ số, lương thưởng… bị chặn (422) và không gửi đi.
- Lỗi nhà cung cấp / AI từ chối: câu hỏi lưu trạng thái `failed` kèm lời nhắn, nhân viên thấy "chưa trả lời được".
- Callback n8n cũ (`/integrations/ai-chat/:id/result`) giữ lại cho câu hỏi cũ còn chờ.

## Cấu hình (secret Edge Function, người quản trị tự thêm)
- `AI_HELP_ANTHROPIC_API_KEY` – bắt buộc. Thiếu thì nút vẫn hiện nhưng gửi câu hỏi báo "Trợ lý AI chưa được cấu hình".
- `AI_HELP_MODEL` – tuỳ chọn, mặc định `claude-opus-5-6` (cần chế độ lưu dữ liệu 30 ngày của tài khoản API). Có bật `fallbacks: "default"` (beta `server-side-fallback-2026-07-01`) để khi bị từ chối nhầm thì thử mô hình dự phòng.
- Mức `effort: low` cho câu trả lời nhanh; phí tính theo lượt hỏi trên tài khoản API.

## Kiểm thử
```sh
node --import tsx --test tests/app/ai-chat.test.ts tests/app/ai-help-ui.test.ts tests/app/mobile-nav-order.test.ts tests/architecture.test.ts
```
