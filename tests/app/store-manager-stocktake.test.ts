import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setup} from '../helpers/pos-fixture.ts';
import {storeManagerStocktake,isStocktakeExempt} from '../../src/app/store-manager-stocktake.ts';
import {stockMoves,inventoryAdjustments} from '../../src/modules/inventory/schema.ts';
import {stocktakeStates} from '../../src/modules/inventory/stocktake-schema.ts';
import {storeManagers} from '../../src/modules/store/schema.ts';
import {hrSalaryProfiles} from '../../src/modules/hr/schema.ts';
import {products} from '../../src/modules/catalog/schema.ts';
const month='2026-11';
async function seed(){
 const f=await setup();let n=0;
 // Bỏ dòng tồn đầu kỳ của fixture (ghi theo ngày chạy test) để kết quả không đổi theo ngày chạy.
 await f.db.delete(stockMoves).where(eq(stockMoves.refId,'opening-pos'));
 const move=(sku:string,qty:number,createdAt:string,kind='receipt',refType='supplier_receipt')=>f.db.insert(stockMoves).values({id:'m'+(++n),sku,warehouseId:'pos-wh',qty,kind:kind as never,refType:refType as never,refId:'ref'+n,createdBy:'mgr',createdAt});
 await move('A',5,'2026-10-15T03:00:00Z','opening','opening');
 await move('B',3,'2026-10-10T03:00:00Z');await move('B',-3,'2026-10-20T03:00:00Z','sale','pos_order');
 await move('C',4,'2026-11-10T03:00:00Z');
 await move('D',2,'2026-11-11T03:00:00Z');await move('D',-2,'2026-11-12T03:00:00Z','reverse');
 await move('E',1,'2026-10-31T17:30:00Z','transfer_in','stock_transfer'); // 01/11 giờ VN
 await move('F',1,'2026-11-30T17:30:00Z'); // 01/12 giờ VN: tháng sau
 const sheet=async(id:string,skus:string[],status:'pending'|'approved'|'rejected',reviewedAt:string|null,counted=true)=>{
  await f.db.insert(inventoryAdjustments).values({id,refNo:'KK-'+id,clientKey:'key-'+id,payloadHash:'h'.repeat(64),warehouseId:'pos-wh',reason:'',status,createdBy:'mgr',createdAt:'2026-11-01T00:00:00Z',reviewedBy:reviewedAt?'mgr':null,reviewedAt,
   lines:JSON.stringify(skus.map(sku=>({sku,expectedQty:2,countedQty:counted?1:null,source:status==='approved'?'stocktake':'stocktake-draft',qty:counted?-1:0})))});
  await f.db.insert(stocktakeStates).values({adjustmentId:id,revision:1,costs:JSON.stringify({A:1000,C:2000})});
 };
 return {...f,sheet};
}
test('stocktake passes only when balanced sheets in the VN month cover month-end stock plus SKUs received that month',async()=>{
 const f=await seed();
 let r=await storeManagerStocktake(f.db,month,'pos-wh');
 assert.equal(r.passed,false);assert.equal(r.score,0);assert.deepEqual(r.missing,['A','C','E'],'zero-balance, reversed and next-month SKUs are not required');
 assert.equal(r.openingCount,3,'on hand at month end: A, C, E');assert.equal(r.receivedCount,2);
 await f.sheet('s1',['A','C'],'approved','2026-11-20T03:00:00Z');
 await f.sheet('draft',['E'],'pending',null);
 await f.sheet('cancelled',['E'],'rejected','2026-11-21T03:00:00Z');
 await f.sheet('late',['E'],'approved','2026-11-30T17:30:00Z');
 r=await storeManagerStocktake(f.db,month,'pos-wh');
 assert.equal(r.passed,false,'draft, cancelled and next-month sheets do not count');assert.deepEqual(r.missing,['E']);assert.equal(r.counted,2);
 assert.equal(r.shortageValue,3000,'reference shortage at the balanced cost snapshot');
 const before=r.version;
 await f.sheet('s2',['E'],'approved','2026-11-25T03:00:00Z');
 r=await storeManagerStocktake(f.db,month,'pos-wh');
 assert.equal(r.passed,true);assert.equal(r.score,.25);assert.equal(r.missingCount,0);assert.deepEqual(r.docs.map(d=>d.refNo),['KK-s1','KK-s2']);assert.notEqual(r.version,before);
});
test('a sheet with uncounted lines does not cover those SKUs',async()=>{
 const f=await seed();await f.sheet('s',['A','C','E'],'approved','2026-11-20T03:00:00Z',false);
 assert.deepEqual((await storeManagerStocktake(f.db,month,'pos-wh')).missing,['A','C','E']);
});
test('from 12/2026 CHT approval uses the automatic stocktake score; earlier months stay manual',async()=>{
 const f=await seed();
 await f.db.insert(storeManagers).values({registerId:f.registerId,memberId:'emp',assignedBy:'mgr',assignedAt:'2026-10-01T00:00:00Z'});
 await f.db.insert(hrSalaryProfiles).values({memberId:'emp',effectiveMonth:'2026-10',payrollGroup:'lock',positionLabel:'CHT',baseSalary:5200000,updatedBy:'mgr',updatedAt:'2026-10-01T00:00:00Z'});
 const read=async(m:string)=>{const r=await f.call('/hr/store-manager-payroll/'+m,f.mgr);assert.equal(r.status,200,JSON.stringify(r.data));return r.data.rows[0];};
 const put=(m:string,row:any,s3:number)=>f.call('/hr/store-manager-payroll/'+m,f.mgr,'PUT',{memberId:'emp',version:row.version,assessment:{saleInAmount:row.auto.amount,scores:row.auto.scores.applied?[row.auto.scores.stock.score,row.auto.scores.cash.score,row.auto.scores.attendance.score,s3]:[.25,.25,.25,s3],variance:0,fraudConfirmed:false,reconciliationConfirmed:true,evidence:'Biên bản kiểm kho'},adjustmentReason:'Đối chiếu nguồn'});
 // Tháng 11: chưa áp dụng, Manager chấm tay dù chưa kiểm đủ.
 let nov=await read(month);assert.equal(nov.auto.stocktake.applied,false);assert.equal(nov.auto.stocktake.passed,false);
 assert.equal((await put(month,nov,.2)).status,200);nov=await read(month);assert.equal(nov.bonus.factor,.95);
 // Tháng 12: mã còn tồn A, C, E và F (nhận 01/12).
 const dec='2026-12';let row=await read(dec);assert.equal(row.auto.stocktake.applied,true);assert.equal(row.auto.stocktake.missingCount,4);
 const bad=await put(dec,row,.25);assert.equal(bad.status,400);assert.equal(bad.data.code,'STOCKTAKE_SCORE_AUTO');
 assert.equal((await put(dec,row,0)).status,200);row=await read(dec);assert.equal(row.bonus.factor,.75);assert.equal(row.assessment.auto.stocktake.passed,false);
 await f.sheet('all',['A','C','E','F'],'approved','2026-12-03T03:00:00Z');
 row=await read(dec);assert.equal(row.auto.stocktake.score,.25);
 assert.equal((await put(dec,row,0)).status,400,'stale manual zero is rejected once the stocktake passes');
 assert.equal((await put(dec,row,.25)).status,200);row=await read(dec);assert.equal(row.bonus.factor,1);
});

test('packaging, paper bags and print fees are never required for the stocktake',async()=>{
 for(const p of [{name:'Túi giấy đỏ - nhỏ (TGDON)'},{name:'TÚI GIẤY BHXH'},{name:'Phí in logo dĩa (ILGD)'},{name:'PHÍ IN LOGO (ILG)'},{name:'IN TÚI GIẤY (INTUI)'},{name:'In Thiệp (ML- TCM)'},{name:'Hộp giấy Carton - Trắng',brand:'Bao bì'}])assert.equal(isStocktakeExempt(p),true,p.name);
 for(const p of [{name:'Bộ trà 0.8 L - Camellia',brand:'MINH LONG'},{name:'Hộp cơm Lock',brand:'Lock'},{name:'Bình in hoa văn'}])assert.equal(isStocktakeExempt(p),false,p.name);
 const f=await seed();
 await f.db.insert(products).values([{sku:'TG1',name:'Túi giấy Kraft nâu',brand:'',unit:'cái',updatedAt:'2026-10-01T00:00:00Z'},{sku:'ILG1',name:'Phí in logo lên chén',brand:'',unit:'lần',updatedAt:'2026-10-01T00:00:00Z'}]);
 await f.db.insert(stockMoves).values([{id:'tg',sku:'TG1',warehouseId:'pos-wh',qty:40,kind:'opening',refType:'opening',refId:'o-tg',createdBy:'mgr',createdAt:'2026-10-01T00:00:00Z'},{id:'il',sku:'ILG1',warehouseId:'pos-wh',qty:3,kind:'receipt',refType:'supplier_receipt',refId:'r-il',createdBy:'mgr',createdAt:'2026-11-03T00:00:00Z'}]);
 await f.sheet('s',['A','C','E'],'approved','2026-11-20T03:00:00Z');
 const r=await storeManagerStocktake(f.db,month,'pos-wh');assert.equal(r.passed,true);assert.equal(r.exemptCount,2);assert.equal(r.required,3);
});
