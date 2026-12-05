import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setup} from '../helpers/pos-fixture.ts';
import {attendanceScore,cashScore,stockScore} from '../../src/app/store-manager-auto-scores.ts';
import {posShifts} from '../../src/modules/sales/pos-schema.ts';
import {cashReconciliations} from '../../src/modules/sales/cash-schema.ts';
import {hrAttendance,hrSalaryProfiles} from '../../src/modules/hr/schema.ts';
import {storeManagers} from '../../src/modules/store/schema.ts';
import {stockMoves,stockTransfers} from '../../src/modules/inventory/schema.ts';
import {warehouses} from '../../src/modules/catalog/schema.ts';
import {incomingShipments,supplierReceipts} from '../../src/modules/suppliers/schema.ts';
const month='2026-12',now=new Date('2027-01-10T00:00:00Z');
async function seed(){
 const f=await setup();const opened=await f.open(f.emp);
 const [base]=await f.db.select().from(posShifts).where(eq(posShifts.id,opened.id));
 // Ca gốc: ngày 01/12, kết ca 19:00 giờ VN cùng ngày.
 await f.db.update(posShifts).set({businessDate:'2026-12-01',openedAt:'2026-12-01T01:00:00Z',closedAt:'2026-12-01T12:00:00Z',countedCash:0,expectedCash:0,cashDifference:0,reportSnapshot:'{}'}).where(eq(posShifts.id,base!.id));
 let n=0;
 const shift=async(date:string,closedAt:string|null,diff=0)=>{const id='s'+(++n);
  await f.db.insert(posShifts).values({...base!,id,openKey:id,previousShiftId:null,businessDate:date,openedAt:date+'T01:00:00Z',closedAt,countedCash:closedAt?100000+diff:null,expectedCash:closedAt?100000:null,cashDifference:closedAt?diff:null,
   differenceReason:diff?'Đếm sai':'',differenceReasonCode:diff?'counting':'',reportSnapshot:closedAt?'{}':null});return id;};
 return {...f,base:base!,shift};
}
test('Sổ quỹ: unexplained cash differences and late or missing closes are error shifts; 0 → 0,25, 1–2 → 0,125, 3+ → 0',async()=>{
 const f=await seed();
 assert.equal((await cashScore(f.db,month,f.registerId,now)).score,.25);
 await f.shift('2026-12-02','2026-12-02T16:59:00Z');            // 23:59 VN cùng ngày: đúng hạn
 await f.shift('2026-12-03','2026-12-03T17:30:00Z');            // 00:30 VN ngày 04: trễ
 const diff=await f.shift('2026-12-04','2026-12-04T12:00:00Z',-50000);
 await f.db.insert(cashReconciliations).values({id:'rc',reconciliationNo:'DS-1',drawerId:f.base.cashDrawerId,shiftId:diff,closedBy:'emp',expectedCash:100000,countedCash:50000,difference:-50000,reasonCode:'counting',createdAt:'2026-12-04T12:00:00Z',updatedAt:'2026-12-04T12:00:00Z'});
 let r=await cashScore(f.db,month,f.registerId,now);
 assert.equal(r.issueCount,2);assert.equal(r.score,.125);assert.match(r.issues.map(i=>i.detail).join(' | '),/kết ca trễ ngày 2026-12-04.*lệch -50\.000đ chưa giải trình \(DS-1\)/);
 await f.db.update(cashReconciliations).set({status:'explained',explanation:'Nhầm mệnh giá'}).where(eq(cashReconciliations.id,'rc'));
 assert.equal((await cashScore(f.db,month,f.registerId,now)).issueCount,1,'an explained difference is no longer an error');
 await f.shift('2026-12-05',null);                               // ngày đã qua mà chưa kết ca
 await f.shift('2026-12-06','2026-12-07T05:00:00Z');
 r=await cashScore(f.db,month,f.registerId,now);assert.equal(r.issueCount,3);assert.equal(r.score,0);
 assert.equal((await cashScore(f.db,'2026-11',f.registerId,now)).issueCount,0,'other months are not counted');
});
test('Nhân sự: each past day with a shift at the register needs an HR attendance row for that person',async()=>{
 const f=await seed();await f.shift('2026-12-02','2026-12-02T12:00:00Z');
 let r=await attendanceScore(f.db,month,f.registerId,now);assert.equal(r.score,0);assert.equal(r.issueCount,2);
 await f.db.insert(hrAttendance).values([{memberId:'emp',workDate:'2026-12-01',status:'present',updatedAt:now.toISOString()},{memberId:'emp',workDate:'2026-12-02',status:'half',updatedAt:now.toISOString()}]);
 r=await attendanceScore(f.db,month,f.registerId,now);assert.equal(r.score,.25);assert.equal(r.issueCount,0);
 // Ca hôm nay chưa bắt chấm.
 assert.equal((await attendanceScore(f.db,month,f.registerId,new Date('2026-12-02T03:00:00Z'))).issueCount,0);
});
test('Tồn kho & đặt hàng: negative month-end stock and arrivals confirmed later than 2 days each cost half',async()=>{
 const f=await seed();const wh='pos-wh';
 assert.equal((await stockScore(f.db,month,wh,now)).score,.25);
 await f.db.insert(stockMoves).values({id:'neg',sku:'NEG',warehouseId:wh,qty:-2,kind:'sale',refType:'pos_order',refId:'o',createdBy:'mgr',createdAt:'2026-12-10T03:00:00Z'});
 let r=await stockScore(f.db,month,wh,now);assert.equal(r.score,.125);assert.match(r.issues[0]!.detail,/NEG: tồn âm -2/);
 await f.db.insert(stockMoves).values({id:'fix',sku:'NEG',warehouseId:wh,qty:2,kind:'adjust',refType:'adjustment',refId:'a',createdBy:'mgr',createdAt:'2027-01-02T03:00:00Z'});
 assert.equal((await stockScore(f.db,month,wh,now)).score,.125,'month-end balance decides, not a fix in the next month');
 await f.db.insert(warehouses).values({id:'from',name:'Kho tổng',kind:'stock'});
 const t=(id:string,shippedAt:string,doneAt:string|null)=>f.db.insert(stockTransfers).values({id,transferNo:'DC-'+id,fromWarehouseId:'from',toWarehouseId:wh,status:doneAt?'done':'shipped',requestedBy:'mgr',shippedAt,doneAt,createdAt:shippedAt,updatedAt:shippedAt});
 await t('ok','2026-12-05T03:00:00Z','2026-12-07T02:00:00Z');
 assert.equal((await stockScore(f.db,month,wh,now)).score,.125);
 await t('late','2026-12-08T03:00:00Z','2026-12-10T04:00:00Z');
 r=await stockScore(f.db,month,wh,now);assert.equal(r.score,0);assert.match(r.issues.map(i=>i.detail).join(' '),/DC-late: nhận sau 49 giờ/);
 // Kho mới: phiếu chưa nhận quá 2 ngày và phiếu nhận NCC ghi trễ.
 await f.db.insert(warehouses).values({id:'w2',name:'Kho 2',kind:'stock'});
 await f.db.insert(stockTransfers).values({id:'open',transferNo:'DC-open',fromWarehouseId:'from',toWarehouseId:'w2',status:'shipped',requestedBy:'mgr',shippedAt:'2026-12-30T03:00:00Z',createdAt:'2026-12-30T03:00:00Z',updatedAt:'2026-12-30T03:00:00Z'});
 assert.equal((await stockScore(f.db,month,'w2',new Date('2027-01-01T00:00:00Z'))).score,.25,'still inside 2 days at evaluation time');
 assert.equal((await stockScore(f.db,month,'w2',now)).score,.125,'a transfer still not received more than 2 days after shipping is late, even across month end');
 await f.db.insert(incomingShipments).values({id:'p',ticketNumber:'PO',warehouse:'Kho 2',createdBy:'mgr',createdAt:'2026-12-01T00:00:00Z',updatedAt:'2026-12-01T00:00:00Z'});
 await f.db.insert(supplierReceipts).values({id:'rc',shipmentId:'p',receiptNo:'PN-1',receivedDate:'2026-12-10',receivedBy:'emp',warehouse:'Kho 2',clientKey:'rc',createdAt:'2026-12-13T03:00:00Z'});
 await f.db.insert(stockMoves).values({id:'in',sku:'X',warehouseId:'w2',qty:1,kind:'receipt',refType:'supplier_receipt',refId:'rc',createdBy:'mgr',createdAt:'2026-12-13T03:00:00Z'});
 r=await stockScore(f.db,month,'w2',now);assert.match(r.issues.map(i=>i.detail).join(' '),/PN-1: nhận ngày 2026-12-10, ghi phiếu sau 3 ngày/);
});
test('from 12/2026 CHT approval must use the three automatic scores; November stays manual',async()=>{
 const f=await seed();await f.shift('2026-12-03','2026-12-04T05:00:00Z');
 await f.db.insert(storeManagers).values({registerId:f.registerId,memberId:'emp',assignedBy:'mgr',assignedAt:'2026-10-01T00:00:00Z'});
 await f.db.insert(hrSalaryProfiles).values({memberId:'emp',effectiveMonth:'2026-10',payrollGroup:'lock',positionLabel:'CHT',baseSalary:5200000,updatedBy:'mgr',updatedAt:'2026-10-01T00:00:00Z'});
 const read=async(m:string)=>{const r=await f.call('/hr/store-manager-payroll/'+m,f.mgr);assert.equal(r.status,200,JSON.stringify(r.data));return r.data.rows[0];};
 const put=(m:string,row:any,scores:number[])=>f.call('/hr/store-manager-payroll/'+m,f.mgr,'PUT',{memberId:'emp',version:row.version,assessment:{saleInAmount:row.auto.amount,scores,variance:0,fraudConfirmed:false,reconciliationConfirmed:true,evidence:'Đối chiếu ca'},adjustmentReason:'Đối chiếu nguồn'});
 let row=await read(month);const s=row.auto.scores;
 assert.equal(s.applied,true);assert.equal(s.cash.score,.125);assert.equal(s.attendance.score,0);
 const bad=await put(month,row,[.25,.25,.25,row.auto.stocktake.score]);assert.equal(bad.status,400);assert.equal(bad.data.code,'AUTO_SCORE_MISMATCH');
 assert.equal((await put(month,row,[s.stock.score,s.cash.score,s.attendance.score,row.auto.stocktake.score])).status,200);
 row=await read(month);assert.equal(row.assessment.auto.scores.cash.score,.125);
 const nov=await read('2026-11');assert.equal(nov.auto.scores.applied,false);
 assert.equal((await put('2026-11',nov,[.25,.25,.25,.25])).status,200,'November is still scored by the Manager');
});
