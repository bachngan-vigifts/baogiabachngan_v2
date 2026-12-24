import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
// @ts-expect-error UI is native JS.
import {createPurchaseOrders} from '../../trial-ui/purchase-order-create.js';
const ui=readFileSync(new URL('../../trial-ui/purchases.js',import.meta.url),'utf8');

test('Lập đơn: "Tạo & gửi duyệt" gửi submit:true; đổi lựa chọn là mã thao tác khác',async()=>{
 const calls:any[]=[],store=new Map<string,string>(),storage={getItem:(k:string)=>store.get(k)??null,setItem:(k:string,v:string)=>{store.set(k,v);},removeItem:(k:string)=>{store.delete(k);}};
 const api=async(path:string,method:string,body:any)=>{calls.push({path,method,body});throw Object.assign(new Error('mất mạng'),{status:0});};
 const orders=[{supplierId:'s',lines:[{sku:'A',quantity:1}]}];
 await createPurchaseOrders(api,orders,storage,{submit:true}).catch(()=>{});
 await createPurchaseOrders(api,orders,storage).catch(()=>{});
 assert.equal(calls[0].body.submit,true);assert.equal(calls[1].body.submit,undefined);
 assert.notEqual(calls[0].body.clientKey,calls[1].body.clientKey,'lưu nháp và gửi duyệt không dùng chung mã');
});

test('Form lập / sửa nháp có hai nút: gửi duyệt (chính) và lưu nháp',()=>{
 assert.match(ui,/o\.isManager \? 'Tạo đơn mua' : 'Tạo & gửi duyệt'/);
 assert.match(ui,/createPurchaseOrders\(api, orders, undefined, \{ submit: submitNow \}\)/);
 assert.match(ui,/canSubmit \? 'Lưu & gửi duyệt' : 'Lưu nháp'/);
 assert.match(ui,/submitNow \? \{ \.\.\.body, submit: true \} : body/);
});
