import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setup} from '../helpers/pos-fixture.ts';
import {posRegisters,webStoreOrders as web} from '../../src/modules/sales/pos-schema.ts';
// @ts-expect-error browser module, shared invoice line renderer
import {webInvoiceLine} from '../../trial-ui/web-order-invoice-line.js';

const esc=(s:unknown)=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const invoiceMeta=[{key:'_lnl_ghn_order_code',value:''},{key:'_claw_lnl_invoice_required',value:'yes'},{key:'_claw_lnl_invoice_company',value:'CÔNG TY TNHH XUÂN TIÊN'},
 {key:'_claw_lnl_invoice_tax_code',value:'0312345678'},{key:'_claw_lnl_invoice_address',value:'12 Hai Bà Trưng, Ninh Kiều, Cần Thơ'},{key:'_claw_lnl_invoice_email',value:'ketoan@xuantien.vn'},{key:'_claw_lnl_invoice_note',value:'Xuất theo giá đã giảm'}];

async function fixture(){
 const f=await setup();await f.db.update(posRegisters).set({name:'CỬA HÀNG LOCKNLOCK CẦN THƠ'}).where(eq(posRegisters.id,f.registerId));
 const body={id:22578,number:'22578',status:'processing',total:'216000',currency:'VND',billing:{first_name:'XUÂN TIÊN',phone:'0901234567',email:'khach@gmail.com'},line_items:[{sku:'00123',name:'Ly sứ',quantity:2,subtotal:'200000',subtotal_tax:'16000',total:'200000',total_tax:'16000'}]};
 const sync=(extra:object={})=>f.call('/integrations/woocommerce/lock/order?token=test-lock-token','','POST',{...body,...extra});
 const row=async()=>{const r=await f.call('/orders?flow=order&source=web',f.mgr);assert.equal(r.status,200,JSON.stringify(r.data));return r.data.orders[0];};
 return {...f,sync,row};
}

test('company invoice typed at web checkout appears on the order list, detail and invoice task',async()=>{
 const f=await fixture();assert.equal((await f.sync({meta_data:invoiceMeta})).status,200);
 const o=await f.row();
 assert.equal(o.billingSource,'web');
 assert.deepEqual(o.billing,{name:'CÔNG TY TNHH XUÂN TIÊN',taxCode:'0312345678',address:'12 Hai Bà Trưng, Ninh Kiều, Cần Thơ',email:'ketoan@xuantien.vn'});
 assert.equal(o.sourceInvoiceNote,'Xuất theo giá đã giảm');
 assert.equal(o.invoiceEmail,'ketoan@xuantien.vn');
 const d=(await f.call('/orders/'+encodeURIComponent(o.id),f.mgr)).data;
 assert.equal(d.document.billing.taxCode,'0312345678');assert.equal(d.document.billingSource,'web');
 const line=webInvoiceLine(o,esc);
 assert.match(line,/HĐ công ty:/);assert.match(line,/CÔNG TY TNHH XUÂN TIÊN/);assert.match(line,/MST 0312345678/);assert.match(line,/ketoan@xuantien\.vn/);assert.match(line,/title="Địa chỉ xuất HĐ: 12 Hai Bà Trưng/);
});

test('staff edits win, a resync keeps them; meta without a request clears only the web data; status-only events keep it',async()=>{
 const f=await fixture();await f.sync({meta_data:invoiceMeta});let o=await f.row();
 const saved={name:'Công ty CRM sửa',taxCode:'1801234567',address:'Địa chỉ CRM',email:'crm@x.vn',revision:0};
 const put=await f.call('/orders/'+encodeURIComponent(o.id)+'/web-billing',f.mgr,'PUT',saved);assert.equal(put.status,200,JSON.stringify(put.data));
 await f.sync({meta_data:invoiceMeta});o=await f.row();
 assert.equal(o.billingSource,'crm');assert.equal(o.billing.name,'Công ty CRM sửa');assert.equal(o.billing.taxCode,'1801234567');
 const g=await fixture();await g.sync({meta_data:invoiceMeta});
 await g.sync({status:'completed'});assert.equal((await g.row()).billingSource,'web','webhook without meta_data keeps the web invoice');
 await g.sync({meta_data:[{key:'_lnl_ghn_order_code',value:''}]});
 const cleared=await g.row();assert.equal(cleared.billingSource,'none');assert.equal(cleared.billing.name,'XUÂN TIÊN');
 assert.equal(webInvoiceLine(cleared,esc),'<small class="order-invoice-line personal">HĐ cá nhân</small>');
 const [stored]=await g.db.select().from(web);assert.equal(JSON.parse(stored!.crmEditSnapshot).sourceInvoice,undefined);
});

test('the invoice line escapes text and is empty for CRM orders',()=>{
 assert.equal(webInvoiceLine({external:false},esc),'');
 const html=webInvoiceLine({external:true,customerName:'A',billingSource:'web',billing:{name:'<b>X</b>',taxCode:'',address:'',email:''}},esc);
 assert.match(html,/&lt;b&gt;X&lt;\/b&gt;/);assert.match(html,/Chưa có MST/);
});
