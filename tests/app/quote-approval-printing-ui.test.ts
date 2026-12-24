import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
// @ts-expect-error UI is native JS.
import {printingCostRows,reviewQuotePrinting} from '../../trial-ui/quote-approval-printing.js';
const esc=(s:string)=>String(s).replace(/[<>]/g,c=>c==='<'?'&lt;':'&gt;');
const money=(n:number)=>n.toLocaleString('vi-VN')+' đ';

test('Duyệt báo giá hỏi chi phí in cho dòng có in chưa có giá xưởng; bỏ qua dòng không in và dòng đã có giá',()=>{
 const rows=[{name:'Ly in logo',qty:100,printFee:3500},{name:'Hộp',qty:100},{name:'Bình',qty:50,printFee:2000,printing:{unitPrice:1500,workshop:'Minh Long'}},{name:'Ly hết',qty:0,printFee:3000},{name:'Ly 0',qty:10,printFee:1000,printing:{unitPrice:0}}];
 assert.deepEqual(printingCostRows({type:'B2B',rows}).map((t:any)=>t.index),[0,4]);
 assert.deepEqual(printingCostRows({type:'B2B',rows:[{name:'Hộp',qty:5}]}),[]);
 // Báo giá cũ chỉ có tổng chi phí in → không hỏi lại.
 assert.deepEqual(printingCostRows({type:'B2B',rows:[{name:'Ly',qty:5,printFee:1000}],printing:{totalCost:500000}}),[]);
});

test('Ô để trống = chưa biết (không lưu); số hợp lệ lưu vào dòng kèm xưởng mặc định; huỷ trả null',async()=>{
 const rows=[{name:'<b>Ly</b>',qty:100,printFee:3500},{name:'Ly 2',qty:20,printFee:1000,printing:{unitPrice:0,workshop:'Trọng Tín',workshopExplicit:true}}];
 const targets=printingCostRows({type:'B2B',rows});
 let seen:any;
 const edits=await reviewQuotePrinting({type:'B2B',rows,targets,esc,money,verifyBox:async(o:any)=>{
  seen=o;
  assert.ok(o.fields.includes('&lt;b&gt;Ly'));assert.ok(!o.fields.includes('<b>Ly'));
  assert.ok(o.fields.includes('thu khách 3.500 đ/sp'));
  assert.ok(o.validate({'printing-0':'-5','printing-1':''}).includes('từ 0'));
  assert.equal(o.validate({'printing-0':'','printing-1':''}),'');
  return {'printing-0':'2200','printing-1':''};
 }});
 assert.equal(seen.ok,'Lưu chi phí in và duyệt');
 assert.equal(edits.length,1);assert.equal(edits[0].index,0);assert.equal(edits[0].printing.unitPrice,2200);assert.ok(edits[0].printing.workshop);
 const kept=await reviewQuotePrinting({type:'B2B',rows,targets,esc,money,verifyBox:async()=>({'printing-0':'','printing-1':'0'})});
 assert.deepEqual(kept[0],{index:1,printing:{unitPrice:0,workshop:'Trọng Tín',workshopExplicit:true}});
 assert.equal(await reviewQuotePrinting({type:'B2B',rows,targets,esc,money,verifyBox:async()=>null}),null);
});

test('Nút duyệt báo giá của Manager mở bước chi phí in rồi lưu trước khi gọi /approve',()=>{
 const app=readFileSync(new URL('../../trial-ui/app.js',import.meta.url),'utf8');
 const start=app.indexOf("$('#approve-quote').addEventListener"),block=app.slice(start,app.indexOf("$('#reject-quote')",start));
 assert.ok(block.includes('printingCostRows(')&&block.includes('reviewQuotePrinting('));
 assert.ok(block.indexOf('reviewQuotePrinting(')<block.indexOf("'/approve'"));
 assert.ok(block.indexOf('saveQuote()')<block.indexOf("'/approve'"));
});
