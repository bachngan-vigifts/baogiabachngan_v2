import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { createTestDb } from '../helpers/postgres.ts';
import { seedStaff, PASSWORD } from '../helpers/staff-fixture.ts';
import { createAppRouter } from '../../src/app/router.ts';
import { customers } from '../../src/modules/customers/schema.ts';
import { warehouses } from '../../src/modules/catalog/schema.ts';
import { warehouseSellers } from '../../src/modules/inventory/schema.ts';
import { salesOrders } from '../../src/modules/sales/schema.ts';
import { sapoOrderStatuses } from '../../src/modules/integrations/schema.ts';
import { sapoFallbackQueue } from '../../src/app/sapo-fallback-queue.ts';

/**
 * LUỒNG DỰ PHÒNG Madam Sen: mỗi lần giao n8n tạo đơn Sapo được ghi lại; lỗi / chưa rõ / treo quá 30 phút vào hàng chờ
 * GET /integrations/sapo/fallback-queue (token sapo-sync, chỉ đọc) kèm đúng payload đã giao; callback tạo xong thì rời hàng chờ.
 */
const origin = 'https://trial.test', SECRET = 's'.repeat(40);
type Raw = Record<string, any>;

async function setup() {
  const hookMode = { fail: false, timeout: false };
  const { db, d1 } = await createTestDb(); await seedStaff(d1);
  const router = createAppRouter();
  const hooks: { url: string; body: Raw }[] = [], sapoCalls: string[] = [];
  const sapoWebhookFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    hooks.push({ url: String(input), body: JSON.parse(String(init?.body ?? '{}')) });
    if (hookMode.timeout) throw new Error('timeout');
    if (hookMode.fail) return Response.json({ success: false, message: 'Madam Sen bận' }, { status: 500 });
    return Response.json({ success: true, runId: `run-${hooks.length}` });
  }) as typeof fetch;
  // Mọi lượt gọi thẳng Sapo admin bị ghi lại: luồng đơn hàng không được gọi tới.
  const sapoFetch = (async (input: string | URL | Request) => { sapoCalls.push(String(input)); return new Response('{}', { status: 500 }); }) as typeof fetch;
  const env = { db, passwordIterations: 1000, sapoSyncToken: SECRET, sapoFetch, sapoOrderMode: 'n8n' as const, sapoWebhookFetch };
  const call = async (path: string, cookie = '', method = 'GET', body?: object) => {
    const res = await router.handle(new Request(origin + '/api/staff' + path, { method, headers: { origin, 'content-type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined }), env);
    return { status: res.status, data: await res.json() as any, cookie: res.headers.get('set-cookie')?.split(';')[0] ?? '' };
  };
  const callback = async (body: Raw) => router.handle(new Request(origin + '/api/staff/integrations/sapo/order-status', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${SECRET}` }, body: JSON.stringify(body) }), env);
  const login = async (email: string) => (await call('/login', '', 'POST', { email, password: PASSWORD })).cookie;
  const mgr = await login('mgr@x.vn'), emp = await login('emp@x.vn');
  await db.insert(customers).values({ id: '501', name: 'Công ty Hoàng Long', contact: 'Chị Lan', phone: '0901', email: '', address: '1 Lê Lợi', search: '', taxCode: '0101234567', customerCode: 'HL01', sourceVersion: 0, syncedAt: '' });
  await db.insert(warehouses).values({ id: 'test-sales-wh', name: 'Kho bán thử', sapoLocation: 'KHO VIGIFTS' });
  await db.insert(warehouseSellers).values({ warehouseId: 'test-sales-wh', positionId: 'sale' });
  const ROWS = [{ name: 'Bình giữ nhiệt', sku: 'LHC', unit: 'cái', qty: 10, price: 200000, taxRate: 8 }, { name: 'Hộp quà mới', sku: 'HQ-NEW', unit: 'hộp', qty: 5, price: 100000, taxRate: 8 }];
  /** Báo giá đã duyệt của emp (người phụ trách = emp). */
  const makeQuote = async (quoteNo: string, rows: object[] = ROWS) => {
    const q = await call('/quotes', emp, 'POST', { type: 'B2B', quoteNo, customer: 'Công ty Hoàng Long', customerId: '501', customerTaxCode: '0101234567', contact: 'Chị Lan', phone: '0901', vat: 8, date: '2026-10-09', rows });
    assert.equal(q.status, 201, JSON.stringify(q.data));
    assert.equal((await call(`/quotes/${q.data.id}/approve`, mgr, 'POST', { revision: 1 })).status, 200);
    return q.data.id as string;
  };
  const orderCount = async () => (await db.select({ id: salesOrders.id }).from(salesOrders)).length;
  return { db, hooks, hookMode, sapoCalls, router, env, call, callback, mgr, emp, makeQuote, orderCount };
}

const queue = async (s: Awaited<ReturnType<typeof setup>>, auth = `Bearer ${SECRET}`, qs = '') => {
  const res = await s.router.handle(new Request(origin + '/api/staff/integrations/sapo/fallback-queue' + qs, { headers: { authorization: auth } }), s.env);
  return { status: res.status, data: await res.json() as any };
};

test('dự phòng Sapo: n8n lỗi → đơn vào hàng chờ kèm payload; Madam Sen báo lỗi qua callback → hàng chờ; tạo xong → rời hàng chờ', async () => {
  const s = await setup();
  assert.equal((await queue(s, 'Bearer ' + 'x'.repeat(40))).status, 401, 'sai token bị từ chối');
  assert.equal((await queue(s, '')).status, 401);

  // 1) Giao n8n thành công: đang chờ liên kết, chưa vào hàng chờ (chưa quá 30 phút).
  const ok = await s.call('/orders', s.emp, 'POST', { quoteId: await s.makeQuote('B2B_FB_001'), warehouseId: 'test-sales-wh' });
  assert.equal(ok.status, 201, JSON.stringify(ok.data));
  const [tracked] = await s.db.select().from(sapoOrderStatuses).where(eq(sapoOrderStatuses.quoteNumber, ok.data.sapo.code));
  assert.equal(tracked?.status, 'updating');
  assert.equal((await queue(s)).data.count, 0);
  // Quá 30 phút vẫn chưa có liên kết → vào hàng chờ.
  const later = await sapoFallbackQueue(s.db as any, Date.now() + 31 * 60_000);
  assert.deepEqual(later.items.map((i: any) => [i.type, i.code, i.status]), [['order', ok.data.sapo.code, 'updating']]);
  assert.equal((later.items[0] as any).payload.idempotency_key, `order:${ok.data.sapo.code}`);
  assert.equal((later.items[0] as any).payload.items.length, 2, 'payload giống hệt bản đã giao Madam Sen');

  // 2) Madam Sen báo lỗi qua callback → vào hàng chờ ngay, giữ lý do.
  const failed = await s.callback({ quote_number: ok.data.sapo.code, status: 'failed', message: 'Không tìm thấy SKU HQ-NEW trên Sapo' });
  assert.equal(failed.status, 200, await failed.text());
  let q = (await queue(s)).data;
  assert.deepEqual(q.items.map((i: any) => [i.type, i.status, i.message]), [['order', 'failed', 'Không tìm thấy SKU HQ-NEW trên Sapo']]);
  assert.equal(q.items[0].crmId, ok.data.id);

  // 3) n8n trả lỗi khi sinh HĐKT → lần gửi lỗi được ghi `failed`.
  s.hookMode.fail = true;
  const k = await s.call('/contracts', s.emp, 'POST', { quoteId: await s.makeQuote('B2B_FB_002'), warehouseId: 'test-sales-wh', legalEntity: 'BN', depositRate: 30, paymentDays: 15 });
  s.hookMode.fail = false;
  const kRows = await s.db.select().from(sapoOrderStatuses);
  const kRow = kRows.find(r => r.quoteNumber !== ok.data.sapo.code);
  // HĐKT đã lưu trước khi gửi n8n; n8n lỗi thì API báo lỗi nhưng chứng từ vẫn còn → đúng việc của luồng dự phòng.
  assert.equal(k.data.code, 'SAPO_WEBHOOK_FAILED', JSON.stringify(k.data));
  assert.equal(kRow?.status, 'failed');
  assert.match(kRow!.message ?? '', /Madam Sen bận/);
  q = (await queue(s)).data;
  assert.deepEqual(q.items.map((i: any) => i.type).sort(), ['hdkt', 'order']);
  assert.equal(q.items.find((i: any) => i.type === 'hdkt').payload.idempotency_key, `hdkt:${kRow!.quoteNumber}`);

  // 4) Tạo thay xong, báo về bằng callback cũ → đơn liên kết Sapo, rời hàng chờ; callback lỗi sau đó không ghi đè.
  assert.equal((await s.callback({ quote_number: ok.data.sapo.code, status: 'created', sapo_order_id: 9901, sapo_order_code: 'SON9901' })).status, 200);
  assert.equal((await s.call(`/orders/${ok.data.id}`, s.emp)).data.order.sapoOrderId, '9901');
  const [done] = await s.db.select().from(sapoOrderStatuses).where(eq(sapoOrderStatuses.quoteNumber, ok.data.sapo.code));
  assert.deepEqual([done?.status, done?.sapoOrderId], ['created', '9901']);
  await s.callback({ quote_number: ok.data.sapo.code, status: 'failed', message: 'muộn' });
  assert.equal((await s.db.select().from(sapoOrderStatuses).where(eq(sapoOrderStatuses.quoteNumber, ok.data.sapo.code)))[0]?.status, 'created');
  assert.ok(!(await queue(s)).data.items.some((i: any) => i.code === ok.data.sapo.code));
  assert.deepEqual(s.sapoCalls, [], 'hàng chờ chỉ đọc, không gọi Sapo');
});

test('dự phòng Sapo: hết giờ chờ n8n → chưa rõ (unknown) vào hàng chờ; đơn đã huỷ bị loại', async () => {
  const s = await setup();
  const made = await s.call('/orders', s.emp, 'POST', { quoteId: await s.makeQuote('B2B_FB_010'), warehouseId: 'test-sales-wh', pushSapo: false });
  assert.equal(made.status, 201, JSON.stringify(made.data));
  s.hookMode.timeout = true;
  const push = await s.call(`/orders/${made.data.id}/sapo`, s.emp, 'POST', {});
  s.hookMode.timeout = false;
  assert.equal(push.data.code, 'SAPO_WEBHOOK_TIMEOUT');
  let q = (await queue(s)).data;
  assert.deepEqual(q.items.map((i: any) => [i.type, i.status]), [['order', 'unknown']]);
  await s.db.update(salesOrders).set({ status: 'cancelled' }).where(eq(salesOrders.id, made.data.id));
  q = (await queue(s)).data;
  assert.equal(q.count, 0, 'đơn đã huỷ không cần tạo thay');
  assert.equal((await queue(s, `Bearer ${SECRET}`, '?staleMinutes=1')).data.staleMinutes, 30, 'ngưỡng ngoài 5..1440 phút giữ mặc định');
});
