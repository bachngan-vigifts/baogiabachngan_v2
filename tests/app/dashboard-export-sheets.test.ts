import {test} from 'node:test';import assert from 'node:assert/strict';
// @ts-expect-error Native browser JS; pure workbook projection exercised below.
import {dashboardExportSheets} from '../../trial-ui/dashboard-export.js';
test('Excel grouping preserves numbers, distinct owners, raw lines and one total per document',()=>{
 const d={from:'2026-12',to:'2026-12',scope:'company',generatedAt:'2026-12-02',documents:[{id:'1',orderNo:'DH1',contractNo:'HD1',date:'2026-12-01',ownerId:'a',ownerName:'Trùng tên',branchId:'x',branchName:'Quầy X',subtotal:100,total:108},{id:'2',orderNo:'DH2',date:'2026-12-02',ownerId:'b',ownerName:'Trùng tên',branchId:'x',branchName:'Quầy X',subtotal:200,total:216}],lines:[{orderId:'1',sku:'=1+1',name:'Sản phẩm',unit:'Cái',qty:1,deliveredQty:1,amount:50,taxRate:8},{orderId:'1',sku:'=1+1',name:'Sản phẩm',unit:'Cái',qty:1,deliveredQty:0,amount:50,taxRate:8}]};
 const summary={staff:d.documents.map(o=>({id:o.ownerId,name:o.ownerName,count:1,subtotal:o.subtotal,total:o.total})),branch:[{id:'x',name:'Quầy X',count:2,subtotal:300,total:324}],time:d.documents.map(o=>({id:o.date,name:o.date,count:1,subtotal:o.subtotal,total:o.total})),count:2,total:324};
 const full={...d,summary,detailScope:{basis:'Quyền đọc đơn',excludedCount:0,products:'Theo quyền đọc đơn'}};
 const sheets=dashboardExportSheets(full),by=(n:string)=>sheets.find((s:any)=>s.name===n)!;
 assert.equal(by('Theo nhân viên').rows.length,2);assert.equal(by('Chi nhánh - quầy POS').rows[0][4],324);assert.equal(by('Theo ngày').rows.length,2);
 assert.equal(by('Theo sản phẩm').rows[0][4],2);assert.equal(by('Theo sản phẩm').rows[0][7],1);assert.equal(by('Theo sản phẩm').rows[0][0],'=1+1');
 assert.equal(by('Chi tiết chứng từ').rows[0][2],'HD1');assert.equal(by('Chi tiết chứng từ').rows.length,2);assert.equal(by('Chi tiết sản phẩm').rows.length,2);
 const restricted=dashboardExportSheets({...full,documents:[],lines:[],detailScope:{...full.detailScope,excludedCount:2}});assert.equal(restricted.find((s:any)=>s.name==='Chi tiết chứng từ')!.rows.length,0);assert.equal(restricted.find((s:any)=>s.name==='Chi nhánh - quầy POS')!.rows[0][4],324);
 assert.equal(dashboardExportSheets(full,'staff').length,4);assert.equal(dashboardExportSheets({...full,documents:[],lines:[]}).length,7);
});
