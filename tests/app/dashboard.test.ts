import { eq,sql } from 'drizzle-orm';
import { employees } from '../../src/modules/staff/schema.ts';
import { afterEach, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTestDb } from '../helpers/postgres.ts';
import { seedStaff, PASSWORD } from '../helpers/staff-fixture.ts';
import { createAppRouter } from '../../src/app/router.ts';
import { customers, customerStaff } from '../../src/modules/customers/schema.ts';
import { salesContracts, salesOrders } from '../../src/modules/sales/schema.ts';
import { customerActivities } from '../../src/modules/care/schema.ts';
import { quotations } from '../../src/modules/quotes/schema.ts';
import { sapoHealthMonitorState } from '../../src/modules/integrations/schema.ts';
import { dashboardFilters } from '../../src/modules/dashboard/domain/filters.ts';

const now = '2026-09-20T10:00:00.000Z';
const month = '?from=2026-09&to=2026-09';
// Fixed care records must not age as CI's wall clock advances. Date only; real async timers keep running.
const dashboardClock = Date.parse('2026-10-21T16:59:59.000Z');
beforeEach(() => mock.timers.enable({ apis: ['Date'], now: dashboardClock }));
afterEach(() => mock.timers.reset());
async function fixture() {
  const { db, d1 } = await createTestDb(); await seedStaff(d1);
  const router = createAppRouter();
  const call = async (path: string, cookie = '', method = 'GET') => {
    const body = method === 'POST' && path === '/login' ? JSON.stringify({ email: cookie, password: PASSWORD }) : undefined;
    const r = await router.handle(new Request('https://trial.test/api/staff' + path, { method,
      headers: { origin: 'https://trial.test', 'content-type': 'application/json', cookie: body ? '' : cookie }, body }), { db, passwordIterations: 1000 });
    return { status: r.status, data: await r.json() as any, cookie: r.headers.get('set-cookie')?.split(';')[0] ?? '' };
  };
  const mgr = (await call('/login', 'mgr@x.vn', 'POST')).cookie, emp = (await call('/login', 'emp@x.vn', 'POST')).cookie, ncc = (await call('/login', 'ncc@x.vn', 'POST')).cookie;
  await db.insert(customers).values(['one', 'two', 'never'].map(id => ({ id, name: id, contact: '', phone: '', email: '', address: '', search: '', sourceVersion: 0, syncedAt: '' })));
  await db.insert(customers).values({ id: '123', name: 'Sapo', contact: '', phone: '', email: '', address: '', search: '', sourceVersion: 1, syncedAt: now });
  await db.insert(customerStaff).values([{ customerId: 'one', memberId: 'emp', role: 'owner', createdAt: now }, { customerId: 'two', memberId: 'mgr', role: 'owner', createdAt: now }, { customerId: 'never', memberId: 'emp', role: 'owner', createdAt: now }]);
  const quote = (id: string, owner: string) => ({ id, creatorId: owner, quoteNo: id, quoteType: 'HRC' as const, customer: 'C', quoteDate: '2026-09-10', data: '{}', createdAt: now, updatedAt: now });
  await db.insert(quotations).values([quote('q1', 'emp'), quote('q2', 'emp'), quote('q3', 'mgr')]);
  const order = (id: string, ownerId = 'emp', total = 1, status: 'confirmed' | 'draft' | 'cancelled' = 'confirmed') => ({ id, orderNo: id, quoteType: 'HRC' as const, customerName: 'C', ownerId, createdBy: 'mgr', orderDate: '2026-09-10', status, total, createdAt: now, updatedAt: now });
  await db.insert(salesOrders).values([...Array.from({ length: 1001 }, (_, i) => order('o' + i)),
    { ...order('signed', 'emp', 200, 'draft'), quoteId: 'q1' }, order('draft', 'emp', 999, 'draft'), order('cancel', 'emp', 888, 'cancelled'), order('mgr-order', 'mgr', 300)]);
  await db.insert(salesContracts).values({ id: 'contract', orderId: 'signed', contractNo: 'contract', status: 'signed', createdBy: 'mgr', value: 200, legalEntity: 'BN', createdAt: now, updatedAt: now });
  const activity = (id: string, customerId: string, ownerId: string, result: 'consulting' | 'negotiating' | 'won' | 'lost', expectedRevenue: number, occurredAt: string) => ({ id, customerId, ownerId, type: 'call' as const, result, expectedRevenue, occurredAt, content: 'Call', createdAt: occurredAt, updatedAt: occurredAt });
  await db.insert(customerActivities).values([
    activity('a1', 'one', 'emp', 'consulting', 100, '2026-09-01T03:00:00Z'),
    activity('a2', 'one', 'emp', 'negotiating', 150, '2026-09-20T03:00:00Z'),
    activity('a3', 'two', 'mgr', 'lost', 900, '2026-09-20T03:00:00Z'),
    // Own log on somebody else's customer is hidden in employee dashboard.
    activity('a4', 'two', 'emp', 'consulting', 700, '2026-09-21T03:00:00Z'),
    // Excluded from September, but included in October (VN local date boundary).
    activity('oct', 'one', 'emp', 'won', 200, '2026-09-30T17:30:00Z'),
  ]);
  await db.insert(sapoHealthMonitorState).values({ id: 'pull', data: JSON.stringify({ ok: true, finishedAt: now, error: 'NOT_FOR_RESPONSE' }), updatedAt: now });
  return { db, call, mgr, emp, ncc };
}

test('dashboard: server permissions, all-company manager / employee restricted to own data, read-only endpoints', async () => {
  const { call, mgr, emp, ncc } = await fixture();
  assert.equal((await call('/dashboard/revenue' + month)).status, 401);
  assert.equal((await call('/dashboard/revenue' + month, ncc)).status, 403);
  assert.equal((await call('/dashboard/revenue' + month + '&owner=mgr', emp)).status, 403);
  assert.equal((await call('/dashboard/revenue' + month + '&group=warehouse', emp)).status, 403);
  assert.equal((await call('/dashboard/revenue', mgr, 'POST')).status, 405);
  const mine = await call('/dashboard/revenue' + month, emp); assert.equal(mine.status, 200, JSON.stringify(mine.data));
  assert.equal(mine.data.scope, 'self'); assert.ok(mine.data.employees.some((x: any) => x.id === 'emp')); assert.ok(mine.data.employees.every((x: any) => x.groupId === 'sale')); assert.deepEqual(mine.data.groups, []);
  assert.equal(mine.data.summary.actual, 1201); assert.equal(mine.data.summary.expected, 150); assert.equal(mine.data.summary.pipeline, 150);
  assert.equal(mine.data.summary.closeRate, 50); assert.equal(mine.data.summary.lost, 0);
  assert.deepEqual(mine.data.neglected.customers.map((x: any) => x.id).sort(), ['never']);
  assert.equal(mine.data.lastSyncedAt, now); assert.ok(!JSON.stringify(mine.data).includes('NOT_FOR_RESPONSE'));
  const all = await call('/dashboard/revenue' + month, mgr); assert.equal(all.status, 200, JSON.stringify(all.data));
  assert.equal(all.data.summary.actual, 1501); assert.equal(all.data.summary.orders, 1003); assert.equal(all.data.summary.lost, 1);
  assert.equal(all.data.summary.expected, 850); assert.equal(all.data.summary.pipeline, 850);
  assert.equal(all.data.groups.reduce((s: number, r: any) => s + r.actual, 0), 1501);
  assert.equal(all.data.months[0].actual, 1501);
  const filtered = await call('/dashboard/revenue' + month + '&owner=emp', mgr); assert.equal(filtered.data.summary.actual, 1201);
});

test('dashboard: period snapshots avoid duplicate follow-ups, month boundaries VN, stable customer pagination', async () => {
  const { db, call, emp, mgr } = await fixture();
  const total = await call('/dashboard/revenue?from=2026-09&to=2026-10', emp);
  assert.equal(total.status, 200, JSON.stringify(total.data)); assert.equal(total.data.summary.expected, 200, 'period latest snapshot, not 150 + 200');
  assert.equal(total.data.summary.pipeline, 0, 'won exits pipeline');
  assert.deepEqual(total.data.months.map((r: any) => r.expected), [150, 200]);
  await db.insert(customers).values(Array.from({ length: 30 }, (_, i) => ({ id: 'page-' + i, name: 'Customer ' + i, contact: '', phone: '', email: '', address: '', search: '', sourceVersion: 0, syncedAt: '' })));
  // Khách chưa có người phụ trách (vd. khách Sapo '123') không tính "lâu chưa chăm sóc" ở phạm vi toàn công ty.
  await db.insert(customerStaff).values(Array.from({ length: 30 }, (_, i) => ({ customerId: 'page-' + i, memberId: 'mgr', role: 'owner' as const, createdAt: now })));
  const first = (await call('/dashboard/revenue' + month, mgr)).data.neglected;
  const second = (await call('/dashboard/revenue' + month + '&page=2', mgr)).data.neglected;
  assert.equal(first.total, 31); assert.equal(first.customers.length, 25); assert.equal(second.customers.length, 6);
  assert.equal(new Set([...first.customers, ...second.customers].map((x: any) => x.id)).size, 31);
  assert.ok(![...first.customers, ...second.customers].some((x: any) => x.id === '123'), 'khách chưa phân công không vào danh sách');
  assert.equal((await call('/dashboard/revenue?from=2026-01&to=2027-01', mgr)).status, 400);
  assert.equal((await call('/dashboard/revenue?from=oops', mgr)).status, 400);
});

test('dashboard: pipeline bỏ khách để quá lâu không cập nhật', async () => {
  const { db, call, emp } = await fixture();
  // Khách 'never' được ghi "đang tư vấn" từ tháng 5, sau đó không cập nhật: tháng 5–6 còn trong pipeline, tháng 9 thì không.
  await db.insert(customerActivities).values({ id: 'old', customerId: 'never', ownerId: 'emp', type: 'call', result: 'consulting', expectedRevenue: 500, occurredAt: '2026-05-10T03:00:00Z', content: 'Call', createdAt: '2026-05-10T03:00:00Z', updatedAt: '2026-05-10T03:00:00Z' });
  assert.equal((await call('/dashboard/revenue?from=2026-06&to=2026-06', emp)).data.summary.pipeline, 500);
  assert.equal((await call('/dashboard/revenue' + month, emp)).data.summary.pipeline, 150, 'quá 90 ngày không cập nhật thì rời pipeline');
});

test('dashboard: role defense and new UI has no HTML injection or token persistence', () => {
  const member = { id: 'emp', active: true, role: 'employee' as const, positionId: 'sale' };
  assert.equal(dashboardFilters(new URLSearchParams(), member, '2026-10-11').owner, 'emp');
  assert.throws(() => dashboardFilters(new URLSearchParams(), { ...member, positionId: 'supplier' }, '2026-10-11'), /quyền/);
  const ui = readFileSync(new URL('../../trial-ui/dashboard.js', import.meta.url), 'utf8');
  assert.doesNotMatch(ui, /innerHTML|insertAdjacentHTML|localStorage|sessionStorage/);
});


test('dashboard: ranking and employee selector match staff page, deleted history stays in company totals', async () => {
  const { db, call, mgr } = await fixture();
  const before = (await call('/dashboard/revenue' + month, mgr)).data;
  await db.update(employees).set({ deletedAt: now, active: false }).where(eq(employees.id, 'emp'));
  // refresh=1: đọc lại sau khi sửa dữ liệu (bỏ bản tính sẵn 30 phút).
  const res = await call('/dashboard/revenue' + month + '&refresh=1', mgr);
  assert.equal(res.status, 200, JSON.stringify(res.data));
  const staff = (await call('/admin/members', mgr)).data.members.filter((m: any) => ['employee', 'manager'].includes(m.role));
  const ids = (rows: any[]) => rows.map(r => r.id).sort();
  assert.deepEqual(ids(res.data.employees), ids(staff));
  assert.deepEqual(ids(res.data.filters.employees), ids(staff));
  assert.ok(res.data.employees.some((m: any) => m.id === 'off' && !m.active), 'locked but not deleted still exists on staff page');
  assert.equal(res.data.summary.actual, before.summary.actual, 'historical revenue is not lost');
  assert.deepEqual(res.data.months, before.months);
  assert.deepEqual(res.data.groups, before.groups);
  const filtered = (await call('/dashboard/revenue' + month + '&owner=mgr', mgr)).data;
  assert.deepEqual(ids(filtered.employees), ['mgr']);
  assert.deepEqual(ids(filtered.filters.employees), ids(staff), 'selector keeps full visible roster when filtered');
});


test('dashboard: đồng nghiệp cùng chức vụ và khách được chia sẻ không mở rộng số liệu cá nhân', async () => {
  const { db, call, emp, mgr } = await fixture();
  const before = (await call('/dashboard/revenue' + month, emp)).data;
  await db.insert(customers).values({ id: 'peer-customer', name: 'Khách đồng nghiệp', contact: '', phone: '', email: '', address: '', search: '', sourceVersion: 0, syncedAt: '' });
  await db.insert(customerStaff).values([{ customerId: 'peer-customer', memberId: 'new', role: 'owner', createdAt: now }, { customerId: 'peer-customer', memberId: 'emp', role: 'shared', createdAt: now }]);
  await db.insert(salesOrders).values({ id: 'peer-order', orderNo: 'PEER', quoteType: 'HRC', customerName: 'Khách đồng nghiệp', customerId: 'peer-customer', ownerId: 'new', createdBy: 'new', orderDate: '2026-09-10', status: 'confirmed', total: 12345, createdAt: now, updatedAt: now });
  await db.insert(customerActivities).values({ id: 'peer-care', customerId: 'peer-customer', ownerId: 'new', type: 'call', result: 'negotiating', expectedRevenue: 45678, occurredAt: '2026-09-20T03:00:00Z', content: 'Của đồng nghiệp', createdAt: now, updatedAt: now });
  const mine = (await call('/dashboard/revenue' + month + '&refresh=1', emp)).data;
  assert.deepEqual(mine.summary, before.summary);
  assert.deepEqual(mine.employees.map((x: any) => x.id), ['emp']);
  assert.ok(!mine.neglected.customers.some((x: any) => x.id === 'peer-customer'));
  assert.equal((await call('/dashboard/revenue' + month + '&owner=new', emp)).status, 403);
  assert.equal((await call('/dashboard/revenue' + month + '&group=sale', emp)).status, 403);
  const all = (await call('/dashboard/revenue' + month + '&refresh=1', mgr)).data;
  assert.equal(all.summary.actual, 1501 + 12345);
  assert.ok(all.employees.some((x: any) => x.id === 'new' && x.actual === 12345));
});


test('dashboard: neglected customers change at Vietnam midnight, independent of UTC day', async () => {
  const {call,mgr}=await fixture();
  const before=(await call('/dashboard/revenue'+month,mgr)).data.neglected;
  assert.equal(before.total,1);
  assert.deepEqual(before.customers.map((c:any)=>c.id),['never']);
  // Same UTC date, but 00:00 on 22 October in Vietnam makes 21 September care overdue.
  mock.timers.setTime(Date.parse('2026-10-21T17:00:00.000Z'));
  const after=(await call('/dashboard/revenue'+month,mgr)).data.neglected;
  assert.equal(after.total,2);
  assert.deepEqual(after.customers.map((c:any)=>c.id).sort(),['never','two']);
});

test('dashboard export: scoped full document set matches revenue, separates product rows and excludes draft/cancelled',async()=>{
 const {call,db,mgr,emp,ncc}=await fixture();
 const {salesOrderLines}=await import('../../src/modules/sales/schema.ts');
 await db.insert(salesOrderLines).values([{id:'export-a',orderId:'o0',lineNo:1,sku:'A',name:'=SUM(A1:A2)',unit:'Cái',qty:2,amount:0.5},{id:'export-b',orderId:'o0',lineNo:2,sku:'B',name:'B',qty:1,amount:0.5},{id:'private-line',orderId:'mgr-order',lineNo:1,sku:'PRIVATE',name:'Private',qty:1,amount:300}]);
 assert.equal((await call('/dashboard/export'+month)).status,401);
 assert.equal((await call('/dashboard/export'+month,ncc)).status,403);
 assert.equal((await call('/dashboard/export'+month+'&owner=mgr',emp)).status,403);
 assert.equal((await call('/dashboard/export'+month+'&group=sale',emp)).status,403);
 const mine=await call('/dashboard/export'+month,emp);assert.equal(mine.status,200,JSON.stringify(mine.data));
 assert.equal(mine.data.documents.length,1002);assert.equal(mine.data.documents.reduce((n:number,o:any)=>n+o.total,0),1201);
 assert.equal(mine.data.lines.length,2);assert.ok(!JSON.stringify(mine.data).includes('PRIVATE'));
 assert.equal(mine.data.documents.find((o:any)=>o.id==='signed').contractNo,'contract');assert.ok(!mine.data.documents.some((o:any)=>['draft','cancel'].includes(o.id)));
 const all=await call('/dashboard/export'+month,mgr);assert.equal(all.data.documents.length,1003);assert.equal(all.data.documents.reduce((n:number,o:any)=>n+o.total,0),1501);
 assert.equal(all.data.lines.length,3);assert.ok(all.data.documents.every((o:any)=>o.branchName==='VIGIFTS / CRM'));
 const filtered=await call('/dashboard/export'+month+'&owner=emp',mgr);assert.equal(filtered.data.documents.length,mine.data.documents.length);
 assert.equal((await call('/dashboard/export?from=2026-10&to=2026-10',mgr)).data.documents.length,0);
 assert.equal((await call('/dashboard/export?from=2025-01&to=2026-12',mgr)).status,400);
});


test('dashboard.all exposes aggregates but never expands order/customer/product detail permissions',async()=>{
 const {call,db,mgr}=await fixture();
 await db.execute(sql`insert into staff_positions(id,name,data_scope) values('dash-reader','Chỉ đơn cá nhân','own')`);
 await db.execute(sql`insert into staff_position_permissions(position_id,permission) values('dash-reader','page.dashboard'),('dash-reader','dashboard.all'),('dash-reader','page.orders')`);
 await db.update(employees).set({positionId:'dash-reader'}).where(eq(employees.id,'emp'));
 await db.execute(sql`update sales_orders set customer_name='PRIVATE-CUSTOMER' where id='mgr-order'`);
 await db.execute(sql`insert into sales_order_lines(id,order_id,line_no,sku,name,qty,amount) values('secret-line','mgr-order',1,'SECRET-SKU','SECRET-PRODUCT',1,300)`);
 const emp=(await call('/login','emp@x.vn','POST')).cookie;
 assert.equal((await call('/orders/mgr-order',emp)).status,404);
 const r=await call('/dashboard/export'+month,emp);assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(r.data.summary.total,1501);assert.equal(r.data.summary.count,1003);assert.equal(r.data.documents.length,1002);assert.equal(r.data.detailScope.excludedCount,1);
 for(const secret of ['PRIVATE-CUSTOMER','SECRET-SKU','SECRET-PRODUCT','mgr-order'])assert.ok(!JSON.stringify(r.data).includes(secret),secret);
 const other=await call('/dashboard/export'+month+'&owner=mgr',emp);assert.equal(other.data.summary.total,300);assert.equal(other.data.documents.length,0);assert.equal(other.data.lines.length,0);
 const manager=await call('/dashboard/export'+month,mgr);assert.equal(manager.data.documents.length,1003);assert.equal(manager.data.lines.length,1);
 await db.execute(sql`delete from staff_position_permissions where position_id='dash-reader' and permission='page.orders'`);
 const noPage=(await call('/login','emp@x.vn','POST')).cookie;
 const none=await call('/dashboard/export'+month,noPage);assert.equal(none.data.summary.total,1501);assert.equal(none.data.documents.length,0);assert.equal(none.data.lines.length,0);
 await db.update(employees).set({positionId:'accounting'}).where(eq(employees.id,'emp'));
 const accounting=(await call('/login','emp@x.vn','POST')).cookie;
 assert.equal((await call('/orders/mgr-order',accounting)).status,200);
 const acc=await call('/dashboard/export'+month,accounting);assert.equal(acc.data.documents.length,1003);assert.equal(acc.data.lines.length,1);
});
