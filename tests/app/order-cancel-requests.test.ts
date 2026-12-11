import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { setup } from '../helpers/pos-fixture.ts';
import { createTestDb } from '../helpers/postgres.ts';
import { salesOrders } from '../../src/modules/sales/schema.ts';
import { webStoreOrders } from '../../src/modules/sales/pos-schema.ts';
import { orderCancelRequests } from '../../src/modules/sales/cancel-request-schema.ts';

const ask = (f: any, targetType: string, targetId: string, reason = 'Khách đổi ý, xin huỷ', who = f.emp) =>
  f.call('/cancel-requests', who, 'POST', { key: crypto.randomUUID(), targetType, targetId, reason });
const decide = (f: any, id: string, approve: boolean, note = '', who = f.mgr) => f.call('/cancel-requests/' + id + '/decide', who, 'POST', { approve, note });

test('POS bill: staff cannot cancel alone; Manager approves once, only the requester uses it', async () => {
  const f = await setup(), s = await f.open();
  const a = await f.call('/pos/checkout', f.emp, 'POST', f.cart(s.id, { saleFlow: 'deposit' }));
  assert.equal(a.status, 201, JSON.stringify(a.data));
  const cancel = (who = f.emp) => f.call('/pos/order-flows/' + a.data.id + '/cancel', who, 'POST', { key: crypto.randomUUID(), shiftId: s.id, reason: 'Khách không nhận', kind: 'return' });

  let r = await cancel();
  assert.equal(r.status, 403); assert.equal(r.data.code, 'CANCEL_NEEDS_MANAGER');
  const req = await ask(f, 'pos_order', a.data.id);
  assert.equal(req.status, 201, JSON.stringify(req.data)); assert.equal(req.data.status, 'pending');
  assert.equal((await ask(f, 'pos_order', a.data.id, 'Lần hai')).data.code, 'CANCEL_REQUEST_OPEN', 'one open request per bill');
  r = await cancel();
  assert.equal(r.data.code, 'CANCEL_PENDING_MANAGER');
  assert.equal((await decide(f, req.data.id, true, '', f.emp)).status, 403, 'staff cannot approve');
  assert.equal((await decide(f, req.data.id, false, '')).status, 400, 'reject needs a note');

  const approvals = (await f.call('/approvals', f.mgr)).data;
  const item = approvals.items.find((x: any) => x.id === 'cancel:' + req.data.id);
  assert.ok(item, 'pending request shows in Manager approvals'); assert.equal(item.link, '#/orders/' + encodeURIComponent(a.data.id));

  assert.equal((await decide(f, req.data.id, false, 'Khách đã đồng ý nhận')).data.status, 'rejected');
  assert.equal((await cancel()).data.code, 'CANCEL_NEEDS_MANAGER', 'rejected request does not allow cancelling');
  const again = await ask(f, 'pos_order', a.data.id);
  assert.equal((await decide(f, again.data.id, true)).data.status, 'approved');
  assert.equal(((await f.db.select().from(salesOrders).where(eq(salesOrders.id, a.data.id)))[0]!).status === 'cancelled', false, 'approval alone does not cancel');

  r = await cancel();
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const [used] = await f.db.select().from(orderCancelRequests).where(eq(orderCancelRequests.id, again.data.id));
  assert.equal(used!.status, 'used'); assert.ok(used!.usedAt);
  assert.equal((await f.db.select().from(salesOrders).where(eq(salesOrders.id, a.data.id)))[0]!.status, 'cancelled');
  const view = (await f.call('/cancel-requests?targetType=pos_order&targetId=' + a.data.id, f.emp)).data;
  assert.equal(view.request.status, 'used'); assert.equal(view.viewerIsManager, false);
});

test('Manager still cancels directly without a request', async () => {
  const f = await setup(), s = await f.open();
  const a = await f.call('/pos/checkout', f.emp, 'POST', f.cart(s.id, { saleFlow: 'deposit' }));
  const r = await f.call('/pos/order-flows/' + a.data.id + '/cancel', f.mgr, 'POST', { key: crypto.randomUUID(), shiftId: s.id, reason: 'Manager huỷ', kind: 'return' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal((await f.db.select().from(orderCancelRequests)).length, 0);
});

test('website order: staff cancel is blocked until approved; an approval is not consumed by a failed cancel', async () => {
  const f = await setup(); await f.open();
  const id = 'web-cancel-1', stamp = '2026-12-10T03:00:00.000Z';
  await f.db.insert(webStoreOrders).values({ id, source: 'lock', externalId: id, orderNo: 'WEBX1', registerId: f.registerId, status: 'on-hold', total: 100000, currency: 'VND', orderedAt: stamp, updatedAt: stamp });
  const cancel = () => f.call('/pos/web-orders/' + id + '/action', f.emp, 'POST', { action: 'cancel', reason: 'Khách đổi ý' });
  let r = await cancel();
  assert.equal(r.status, 403); assert.equal(r.data.code, 'CANCEL_NEEDS_MANAGER');
  const req = await ask(f, 'web_order', id);
  assert.equal(req.status, 201, JSON.stringify(req.data));
  const approvals = (await f.call('/approvals', f.mgr)).data;
  assert.equal(approvals.items.find((x: any) => x.id === 'cancel:' + req.data.id).link, '#/orders/' + encodeURIComponent('web:' + id));
  assert.equal((await decide(f, req.data.id, true)).data.status, 'approved');
  r = await cancel();
  assert.notEqual(r.status, 403, 'approval lets the staff member past the gate');
  assert.notEqual(r.status, 200, 'fixture has no website bridge, so the cancel itself fails');
  const [row] = await f.db.select().from(orderCancelRequests).where(eq(orderCancelRequests.id, req.data.id));
  assert.equal(row!.status, 'approved', 'failed cancel keeps the approval for a retry');
  assert.equal((await f.call('/cancel-requests/' + req.data.id + '/withdraw', f.emp, 'POST', {})).status, 409, 'approved request cannot be withdrawn');
});

test('cancel request input, scope and idempotency', async () => {
  const f = await setup(), s = await f.open();
  const a = await f.call('/pos/checkout', f.emp, 'POST', f.cart(s.id, { saleFlow: 'deposit' }));
  assert.equal((await ask(f, 'pos_order', a.data.id, 'x')).status, 400);
  assert.equal((await ask(f, 'quote', a.data.id)).status, 400);
  assert.equal((await ask(f, 'pos_order', 'missing')).status, 404);
  const key = crypto.randomUUID(), body = { key, targetType: 'pos_order', targetId: a.data.id, reason: 'Khách đổi ý' };
  const first = await f.call('/cancel-requests', f.emp, 'POST', body);
  assert.equal(first.status, 201);
  assert.equal((await f.call('/cancel-requests', f.emp, 'POST', body)).data.replayed, true, 'retry returns the same request');
  assert.equal((await f.call('/cancel-requests', f.emp, 'POST', { ...body, reason: 'Khác' })).status, 409);
  assert.equal((await f.call('/cancel-requests/' + first.data.id + '/withdraw', f.emp, 'POST', {})).data.status, 'withdrawn');
  assert.equal((await ask(f, 'pos_order', a.data.id)).status, 201, 'withdrawn request frees the bill for a new one');
});

test('cancel request migration is repeatable and its read-only gate rejects missing parts', async () => {
  const { client } = await createTestDb();
  const migration = readFileSync(new URL('../../migrations/postgres/20261211090000_order_cancel_requests.sql', import.meta.url), 'utf8');
  const gate = readFileSync(new URL('../../scripts/sql/assert-order-cancel-requests.sql', import.meta.url), 'utf8');
  await client.exec(migration);
  await client.exec('BEGIN READ ONLY'); await client.exec(gate); await client.exec('ROLLBACK');
  for (const mutation of ['DROP INDEX uq_cancel_request_open', 'ALTER TABLE order_cancel_requests DISABLE ROW LEVEL SECURITY', 'ALTER TABLE order_cancel_requests DROP CONSTRAINT chk_cancel_request_used']) {
    await client.exec('BEGIN'); await client.exec(mutation); await client.exec('SAVEPOINT gate');
    await assert.rejects(client.exec(gate));
    await client.exec('ROLLBACK TO SAVEPOINT gate'); await client.exec('ROLLBACK');
  }
});
