import {test} from 'node:test';import assert from 'node:assert/strict';
// @ts-expect-error Native browser JS; pure workbook projection exercised below.
import {dashboardExportSheets} from '../../trial-ui/dashboard-export.js';
test('Excel grouping preserves numbers, distinct owners, raw lines and one total per document',()=>{
 const d={from:'2026-12',to:'2026-12',scope:'company',generatedAt:'2026-12-02',documents:[{id:'1',orderNo:'DH1',contractNo:'HD1',date:'2026-12-01',ownerId:'a',ownerName:'Trùng tên',branchId:'x',branchName:'Quầy X',subtotal:100,total:108},{id:'2',orderNo:'DH2',date:'2026-12-02',ownerId:'b',ownerName:'Trùng tên',branchId:'x',branchName:'Quầy X',subtotal:200,total:216}],lines:[{orderId:'1',sku:'=1+1',name:'Sản phẩm',unit:'Cái',qty:1,deliveredQty:1,amount:50,taxRate:8},{orderId:'1',sku:'=1+1',name:'Sản phẩm',unit:'Cái',qty:1,deliveredQty:0,amount:50,taxRate:8}]};
 const sheets=dashboardExportSheets(d),by=(n:string)=>sheets.find((s:any)=>s.name===n)!;
 assert.equal(by('Theo nhân viên').rows.length,2);assert.equal(by('Theo chi nhánh').rows[0][4],324);assert.equal(by('Theo ngày').rows.length,2);
 assert.equal(by('Theo sản phẩm').rows[0][4],2);assert.equal(by('Theo sản phẩm').rows[0][7],1);assert.equal(by('Theo sản phẩm').rows[0][0],'=1+1');
 assert.equal(by('Chi tiết chứng từ').rows[0][2],'HD1');assert.equal(by('Chi tiết chứng từ').rows.length,2);assert.equal(by('Chi tiết sản phẩm').rows.length,2);
 assert.equal(dashboardExportSheets(d,'staff').length,4);assert.equal(dashboardExportSheets({...d,documents:[],lines:[]}).length,7);
});
