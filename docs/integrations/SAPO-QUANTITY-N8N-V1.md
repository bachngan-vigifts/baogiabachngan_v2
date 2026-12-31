# Sửa số lượng đơn Sapo từ báo giá (v1)

Trạng thái: **nháp, chưa bật**. Chưa cấu hình secret, chưa chạy với n8n / Madam Sen / Sapo thật.

Manager đổi số lượng trên báo giá → CRM lưu báo giá + đơn / HĐKT → n8n → Madam Sen sửa đúng đơn Sapo đã liên kết → đọc lại → báo CRM.

## Phạm vi
- Chỉ số lượng. Đổi sản phẩm, giá, chiết khấu, VAT vẫn bị chặn (`QUOTE_SAPO_LINKED`).
- Chỉ Manager; đơn CRM có `sapo_order_id`; chưa giao, chưa yêu cầu hoá đơn, HĐKT chưa ký; mỗi SKU nằm trên một dòng.
- **Đơn Sapo phải còn nháp.** Ngay trước khi lưu (và khi gửi lại), CRM đọc `GET /orders/<id>.json` bằng phiên Sapo đã lưu, chỉ nhận `order.status = "draft"`. Trạng thái khác, sai đơn, hết phiên hoặc Sapo không trả lời → chặn, báo giá không được lưu. Cần đối chiếu giá trị `draft` với đơn thật trước khi bật.
- Đang chờ kết quả (tối đa 30 phút) thì chưa đổi số lượng tiếp được.

## Bật / tắt
Tắt khi thiếu một trong hai secret của Edge Function; khi tắt, CRM chặn y như trước:
- `SAPO_ORDER_UPDATE_WEBHOOK_URL` = `https://n8nthai.moarchvn.com/webhook/crm-sapo-order-quantity-v1`
- `SAPO_ORDER_UPDATE_WEBHOOK_TOKEN`: mã riêng ≥ 32 ký tự. Không dùng lại `SAPO_SYNC_TOKEN`.

Luồng n8n: `sapo-quantity-n8n-v1.json`. Tách hẳn hai luồng tạo đơn, vì hai luồng đó luôn giao việc "tạo đơn nháp". Cần chọn hai credential kiểu Header Auth, không ghi mã vào node:
1. Node **Webhook**: `Authorization` = `Bearer <SAPO_ORDER_UPDATE_WEBHOOK_TOKEN>`.
2. Node **Giao Madam Sen**: `Authorization` = `Bearer <mã hook của OpenClaw>`.

## Việc giao Madam Sen: `scripts/sapo_order_quantity_from_crm_v1.js`
Đọc từ stdin `{"request_id","crm_order_id"}`. Gọi CRM bằng `Authorization: Bearer SAPO_SYNC_TOKEN` (đọc từ kho secret, không in ra log), gốc `https://taceqfnsorewelsbdckg.supabase.co/functions/v1/baogia-v2-api/api/staff/integrations/sapo/order-quantity` (tên miền giao diện CRM không nhận các địa chỉ này):

1. `POST /claim` với hai mã trên, **ngay trước khi sửa**. Không phải HTTP 200 và `ok: true` → dừng, không đụng Sapo.
2. Mở đúng đơn theo `sapo_order_id` nhận từ claim. Không tìm theo tên hay mã khác. Không thấy đơn → báo `failed`. **Không bao giờ tạo đơn mới.**
3. Trước khi sửa, kiểm tra: đơn chưa huỷ, chưa xuất kho / giao hàng, chưa có hoá đơn; danh sách SKU trên Sapo trùng đúng danh sách `items`. Khác → báo `failed`, không sửa.
4. Đặt số lượng từng SKU bằng `items[].quantity` (số tuyệt đối, không cộng trừ). Giữ nguyên giá, chiết khấu, thuế, khách, kho, trạng thái.
5. Tải lại đơn từ Sapo rồi `POST /result`:

```json
{"request_id":"…","crm_order_id":"…","status":"updated","sapo_order_id":"…","items":[{"sku":"…","quantity":3}]}
```

`items` là **số đọc lại từ Sapo** (kiểu số), không chép lại số đã nhận. Lỗi: `{"request_id":"…","crm_order_id":"…","status":"failed","message":"lý do ngắn"}`.

CRM trả `{"ok":true,"status":"updated"|"failed"}`: `ok` = đã nhận báo cáo, không gửi lại nữa; `status` = kết luận của CRM.

CRM chỉ ghi "Sapo đã khớp" khi đúng mã đơn và đúng từng SKU. HTTP 409 = yêu cầu đã cũ: dừng, không thử lại.

## Thử trước khi bật
1. Chạy script với một đơn **nháp** thử trên Sapo, gồm cả trường hợp sai mã đơn và lệch SKU.
2. Chọn credential, bật luồng n8n, rồi đặt hai secret của Edge Function.
3. Đổi số lượng một báo giá thử, đối chiếu CRM và Sapo. Muốn tắt: xoá `SAPO_ORDER_UPDATE_WEBHOOK_URL`.

Trạng thái lưu ở `sapo_order_statuses` với khoá `qty:<id đơn>`; không cần migration. Code: `src/modules/sales/api/sapo-quantity.ts`; test: `tests/app/sapo-quantity.test.ts`.
