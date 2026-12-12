import {test} from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore browser module
import {orderOpenHref,savedPosMode,mountSavedPosOrder} from '../../trial-ui/pos-saved-order.js';
class E{
 children:E[]=[];text='';className='';disabled=false;onclick?:()=>Promise<void>;
 constructor(public tag:string){}
 set textContent(v:string){this.text=String(v);}get textContent():string{return this.text+this.children.map(n=>n.textContent).join('');}
 append(...n:E[]){this.children.push(...n);}replaceChildren(...n:E[]){this.children=n;}
 addEventListener(){}all():E[]{return this.children.flatMap(n=>[n,...n.all()]);}
}
test('orders navigation uses authoritative POS channel, keeps CRM/web and permission fallback',()=>{
 assert.equal(orderOpenHref({id:'a b',channel:'pos'}),'#/pos?orderId=a%20b');
 for(const o of [{id:'p',channel:'crm',orderNo:'POS_LOCK_fake'},{id:'p',channel:'pos',external:true}])assert.equal(orderOpenHref(o),'#/orders/p');
 assert.equal(orderOpenHref({id:'p',channel:'pos'},false),'#/orders/p');
 assert.equal(savedPosMode({fulfillmentMode:'cod'}),'delivery');
 assert.equal(savedPosMode({posSnapshot:'{"saleFlow":"deposit"}'}),'grid');
 assert.equal(savedPosMode({posSnapshot:'invalid'}),'scan');
});
test('saved POS loads without writes, shows existing totals and only offers COD receipt for delivered unpaid shipments',async()=>{
 const previous=globalThis.document;globalThis.document={createElement:(t:string)=>new E(t)} as any;
 try{for(const status of ['planned','delivered']){
 const root=new E('root'),calls:string[]=[],d={order:{id:'p',channel:'pos',orderNo:'POS_1',customerName:'Khách',total:100,fulfillmentMode:'cod',status:'confirmed'},lines:[{sku:'A',name:'SP',qty:1,total:100}],schedules:[],payments:[{amount:20}],receivable:{balance:80},deliveries:[{id:'s',status,codAmount:80,deliveryNo:'GH1'}]};
 await mountSavedPosOrder({root,id:'p',api:async(path:string,method?:string)=>{assert.equal(method,undefined);calls.push(path);return d;},toast:()=>{},go:()=>{}});
 assert.deepEqual(calls,['/orders/p']);assert.match(root.textContent,/Còn phải thu: 80/);assert.match(root.textContent,/In lại bill/);
 assert.equal(root.all().some(n=>n.textContent==='Thu COD · GH1'),status==='delivered');
 assert.equal(root.all().some(n=>n.textContent==='THANH TOÁN'),false);
 }
 const root=new E('root');await assert.rejects(()=>mountSavedPosOrder({root,id:'crm',api:async()=>({order:{channel:'crm'}})}),/không phải đơn POS/);
 }finally{globalThis.document=previous;}
});
test('opening a settled COD bill reads the recorded shipment and its active payout receipts',async()=>{
 const previous=globalThis.document;globalThis.document={createElement:(t:string)=>new E(t)} as any;
 try{
  const root=new E('root'),paths:string[]=[];
  await mountSavedPosOrder({root,id:'fixture',toast:()=>{},go:()=>{},api:async(path:string,method?:string)=>{
   assert.equal(method,undefined);paths.push(path);
   return {order:{id:'fixture',channel:'pos',fulfillmentMode:'cod',status:'delivered',total:100000},lines:[],schedules:[],
    receivable:{balance:0},deliveries:[{status:'delivered',carrier:'GHN',trackingCode:'TEST',trackingStatus:'delivered',codSettlement:{net:94000,fee:6000},codAmount:100000}],
    payments:[{amount:94000,paymentSource:'sepay_allocation',reference:'GHN TEST · SePay 1'},{amount:6000,paymentSource:'ghn_fee_offset',reference:'GHN TEST'},
     {amount:900,paymentSource:'ghn_fee_offset',reference:'GHN TEST',voidedAt:'2026-01-01'}]};
  }});
  assert.deepEqual(paths,['/orders/fixture']);assert.match(root.textContent,/GHN TEST · Đã giao thành công/);
  assert.match(root.textContent,/Thực nhận: 94.000 đ/);assert.match(root.textContent,/đã cấn trừ: 6.000 đ/);
  assert.doesNotMatch(root.textContent,/900 đ|Thu COD ·/);
 }finally{globalThis.document=previous;}
});
// @ts-ignore browser renderer
import {buildPosPrint} from '../../trial-ui/pos-print.js';
test('reprinted saved bill uses current receipts instead of stale initial COD amount',()=>{
 const doc={createElement:(tag:string)=>new E(tag)},bill={orderNo:'POS_TEST',createdAt:'2026-12-03',method:'cod',total:100,lines:[],codAmount:100,depositAmount:0,currentSettlement:{paid:100,balance:0}};
 const printed=buildPosPrint(doc,bill).textContent;
 assert.match(printed,/ĐÃ THU ĐỦ/);assert.match(printed,/Đã thực nhận100 đ/);assert.match(printed,/Còn phải thu0 đ/);assert.doesNotMatch(printed,/Còn lại thu COD|CHƯA THU/);
});

test('K80 shows the ledger balance due for refund without claiming a payout',()=>{
 const doc={createElement:(tag:string)=>new E(tag)};
 const bill={createdAt:'2026-12-03',total:100,lines:[],paid:false,qr:{amount:100,content:'fixture',url:'https://img.vietqr.io/fixture'}};
 for(const [balance,expected] of [[-20,'Còn phải hoàn20 đ'],[10,'Còn phải thu10 đ'],[null,'Chưa xác minh']] as const){
  const printed=buildPosPrint(doc,{...bill,currentSettlement:{paid:120,balance}}).textContent;
  assert.ok(printed.includes(expected));
  assert.doesNotMatch(printed,/ĐÃ THU ĐỦ|Đã hoàn|QUÉT MÃ QR/);
 }
});
