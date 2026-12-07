import {test} from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error Native browser JS.
import {approvalProductTable} from '../../trial-ui/approval-product-table.js';
const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const format={esc,fmtNum:String,money:(v:number)=>`${v} đ`};

test('Bảng chung giữ từng dòng và tách tồn theo kho, thiếu dữ liệu không suy ra bằng 0',()=>{
 const lines=[{sku:'A',name:'<img src=x>',qty:2,unit:'Cái',unitPrice:123456.5,taxRate:8},{sku:'A',name:'Dòng trùng mã',qty:3,unit:'Cái',unitPrice:200,taxRate:0},{sku:'',name:'Hàng nhập tay',qty:1,unitPrice:10,taxRate:8}];
 const html=approvalProductTable({lines,warehouses:[{id:'w1',name:'Kho <1>',lines:[{sku:'A',stock:4,need:5}]},{id:'w2',name:'Kho 2',lines:[{sku:'A',stock:10,need:5}]}],label:'HĐKT',total:100},format);
 assert.equal((html.match(/data-approval-product=/g)||[]).length,3);
 assert.ok(html.includes('123456.5 đ'));assert.ok(html.includes('&lt;img src=x&gt;'));assert.ok(!html.includes('<img'));
 assert.ok(html.includes('Kho &lt;1&gt;'));assert.ok(html.includes('Kho 2'));
 assert.ok(html.includes('Thiếu hàng'));assert.ok(html.includes('Đủ hàng'));assert.ok(html.includes('Chưa có dữ liệu'));
 assert.ok(!html.includes('×'));assert.ok(!html.includes('tồn 14'));
});

test('Không cấu hình kho vẫn hiện sản phẩm và báo thiếu dữ liệu, không tạo số tồn giả',()=>{
 const html=approvalProductTable({lines:[{sku:'B',name:'Bình',qty:1,unitPrice:100,taxRate:8}],warehouses:[],label:'đơn',total:108},format);
 assert.ok(html.includes('Bình'));assert.ok(html.includes('Chưa cấu hình kho bán'));assert.ok(html.includes('Giá trị đơn (gồm VAT)'));
});

test('Mã lặp nhiều dòng cộng nhu cầu nhưng không nhân tồn kho',()=>{
 const html=approvalProductTable({lines:[{sku:'A',name:'A',qty:2,unitPrice:1,taxRate:8}],warehouses:[{name:'Kho',lines:[{sku:'A',stock:4,need:2},{sku:'A',stock:4,need:3}]}],label:'đơn',total:2},format);
 assert.ok(html.includes('<strong>4</strong>'));assert.ok(html.includes('Cần 5'));assert.ok(html.includes('Thiếu hàng'));assert.ok(!html.includes('<strong>8</strong>'));
});


test('Supply plans are attached by line ID, not repeated for duplicate SKUs, and escaped',()=>{
 const html=approvalProductTable({lines:[{id:'l1',sku:'A',name:'A',qty:3,unit:'cái',unitPrice:1,taxRate:8},{id:'l2',sku:'A',name:'A',qty:2,unitPrice:1,taxRate:8}],sourcePlan:[{orderLineId:'l1',sku:'A',qty:1,planSource:'stock',warehouseName:'Kho 1',slipNo:'DG1',status:'draft'},{orderLineId:'l1',sku:'A',qty:2,planSource:'purchase',sourceNote:'NCC <script>',slipNo:'DG2',status:'sent'}],label:'đơn',total:5},format);
 assert.equal((html.match(/DG1/g)||[]).length,1);assert.equal((html.match(/DG2/g)||[]).length,1);assert.ok(html.includes('Lấy kho'));assert.ok(html.includes('Đặt NCC'));assert.ok(html.includes('NCC &lt;script&gt;'));assert.ok(!html.includes('<script>'));assert.ok(html.includes('Chưa có kế hoạch nguồn hàng'));
});


test('legacy SKU supply is shown once outside duplicate product rows, never assigned to a line',()=>{
 const lines=[{id:'l1',sku:'A',name:'First',qty:2},{id:'l2',sku:'A',name:'Second',qty:3}];
 const html=approvalProductTable({lines,sourcePlan:[{sku:'a',qty:5,unit:'cái',slipNo:'LEGACY-ONLY',planSource:'purchase',status:'draft'}],label:'đơn',total:500},format);
 assert.equal((html.match(/LEGACY-ONLY/g)||[]).length,1);assert.equal((html.match(/Đặt NCC · 5 cái/g)||[]).length,1);
 assert.ok(!html.slice(0,html.indexOf('</tbody>')).includes('LEGACY-ONLY'));
 assert.ok(html.includes('Nguồn chung theo SKU · chưa phân bổ từng dòng'));assert.ok(html.includes('500 đ'));
});
