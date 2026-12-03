import {contractTest as test,assert} from '../TEST_TEMPLATE.ts';
import {readFileSync} from 'node:fs';
import {eq} from 'drizzle-orm';
import {splitDeliveryFixture} from '../helpers/split-delivery-fixture.ts';
import {setup} from '../helpers/pos-fixture.ts';
import {createTestDb} from '../helpers/postgres.ts';
import {salesOrders} from '../../src/modules/sales/schema.ts';

// Ngày duyệt đơn / HĐKT (migration 20261201090000). Chỉ dữ liệu giả.
const iso=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

test('approving a draft CRM order records the approval time once; the order detail returns it',async()=>{
 const f=await splitDeliveryFixture(),[row]=await f.db.select().from(salesOrders).where(eq(salesOrders.id,f.id));
 assert.match(row!.approvedAt??'',iso);
 const detail=await f.call('/orders/'+f.id,f.mgr);assert.equal(detail.status,200);
 assert.equal((detail.data.order??detail.data).approvedAt,row!.approvedAt);
 // Lưu lại đơn hoặc đổi trạng thái khác không làm mất / đổi ngày duyệt đầu tiên.
 await f.db.update(salesOrders).set({status:'draft'}).where(eq(salesOrders.id,f.id));
 await f.db.update(salesOrders).set({status:'confirmed'}).where(eq(salesOrders.id,f.id));
 assert.equal((await f.db.select().from(salesOrders).where(eq(salesOrders.id,f.id)))[0]!.approvedAt,row!.approvedAt);
});

test('POS sales are approved at checkout',async()=>{
 const f=await setup(),shift=await f.open();
 const sale=await f.call('/pos/checkout',f.emp,'POST',f.cart(shift.id));assert.equal(sale.status,201,JSON.stringify(sale.data));
 const [row]=await f.db.select().from(salesOrders).where(eq(salesOrders.id,sale.data.id));
 assert.match(row!.approvedAt??'',iso);
});

test('read-only release gate passes after the migration and fails without the column',async()=>{
 const gate=readFileSync(new URL('../../scripts/sql/assert-sales-order-approved-at.sql',import.meta.url),'utf8');
 const {client}=await createTestDb();
 await client.exec('BEGIN TRANSACTION READ ONLY');await client.exec(gate);await client.exec('ROLLBACK');
 await client.exec('ALTER TABLE sales_orders DROP COLUMN approved_at');
 await assert.rejects(client.exec(gate),/20261201100000_sales_order_approved_at\.sql/);
 const workflow=readFileSync(new URL('../../.github/workflows/deploy-api.yml',import.meta.url),'utf8');
 assert.ok(workflow.includes('scripts/sql/assert-sales-order-approved-at.sql'),'gate wired into API deployment');
});
