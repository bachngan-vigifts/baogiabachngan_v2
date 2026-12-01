// Gửi lại đơn web Lock bị thiếu sang CRM qua đúng cổng webhook "Cập nhật đơn" đang cấu hình trên web
// (cùng nội dung WooCommerce gửi; CRM ghi theo mã đơn nên gửi lại không tạo trùng).
// MODE=dry (mặc định): chỉ in số đơn/trạng thái sẽ gửi. MODE=apply: gửi. ORDER_IDS: danh sách ID đơn WooCommerce, tối đa 200.
// Không in URL nhận (có token), không in thông tin khách.
import { woo, redact } from './web-lock-woo.mjs';
const MODE = process.env.MODE === 'apply' ? 'apply' : 'dry';
const ids = [...new Set(String(process.env.ORDER_IDS || '').split(/[\s,]+/).filter(Boolean))];
if (!ids.length || ids.length > 200 || ids.some(x => !/^\d+$/.test(x))) throw new Error('ORDER_IDS phải là 1–200 ID số, cách nhau bằng dấu phẩy.');
const hooks = await woo('/webhooks', { per_page: 100 });
if (!hooks.ok) throw new Error('Không đọc được webhook: ' + hooks.status);
const hook = hooks.body.find(h => h.topic === 'order.updated' && h.status === 'active' && /\/integrations\/woocommerce\/lock\/order\?/.test(h.delivery_url || ''));
if (!hook) throw new Error('Không thấy webhook "order.updated" đang bật gửi về CRM.');
let sent = 0, failed = 0;
for (const id of ids) {
  const r = await woo(`/orders/${id}`);
  if (!r.ok) { console.log(`#${id}: không đọc được (${r.status})`); failed++; continue; }
  const o = r.body;
  if (MODE === 'dry') { console.log(`#${o.number} (id ${o.id}) ${o.status} tạo ${o.date_created_gmt}: sẽ gửi`); continue; }
  const res = await fetch(hook.delivery_url, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'CRM missed-order resend', 'x-wc-webhook-topic': 'order.updated' }, body: JSON.stringify(o), signal: AbortSignal.timeout(60_000) });
  const ok = res.status >= 200 && res.status < 300;
  console.log(`#${o.number} (id ${o.id}) ${o.status}: ${ok ? 'đã vào CRM' : 'LỖI ' + res.status + ' ' + redact((await res.text()).slice(0, 120))}`);
  ok ? sent++ : failed++;
  await new Promise(r => setTimeout(r, 500));
}
console.log(MODE === 'dry' ? `Chạy thử: ${ids.length - failed} đơn sẽ gửi, ${failed} lỗi đọc.` : `Đã gửi ${sent}, lỗi ${failed}.`);
process.exit(failed ? 1 : 0);
