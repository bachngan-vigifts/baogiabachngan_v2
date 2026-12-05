import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq,sql} from 'drizzle-orm';
import {setup} from '../helpers/pos-fixture.ts';
import {storeManagerSaleIn} from '../../src/app/store-manager-sale-in.ts';
import {incomingShipments,incomingShipmentLines,supplierGoodsReturns,supplierReceipts,supplierReceiptLines,suppliers} from '../../src/modules/suppliers/schema.ts';
import {stockTransfers,stockTransferLines,stockMoves} from '../../src/modules/inventory/schema.ts';
import {warehouses,productPrices} from '../../src/modules/catalog/schema.ts';
import {posRegisters} from '../../src/modules/sales/pos-schema.ts';
import {storeManagers} from '../../src/modules/store/schema.ts';
import {hrSalaryProfiles} from '../../src/modules/hr/schema.ts';
const at='2026-11-02T01:00:00Z',month='2026-11';
async function seed(){const f=await setup();
 await f.db.insert(incomingShipments).values({id:'p',ticketNumber:'PO_TEST',warehouse:'Kho POS',createdBy:'mgr',createdAt:at,updatedAt:at});
 await f.db.insert(incomingShipmentLines).values({id:'l',shipmentId:'p',lineNo:1,sku:'00123',unit:'cái',quantity:100,price:100000,purchaseDiscount:10,confirmedPurchaseDiscount:20,printFee:0});
 const receipt=async(id:string,date:string,qty:number,extra:Record<string,unknown>={})=>{await f.db.insert(supplierReceipts).values({id,shipmentId:'p',receiptNo:id,receivedDate:date,receivedBy:'emp',warehouse:'Kho POS',clientKey:id,createdAt:at,...extra});await f.db.insert(supplierReceiptLines).values({receiptId:id,lineId:'l',sku:'00123',goodQty:qty,damagedQty:2});};
 return {...f,receipt};}
test('auto Sale-in counts good receipt quantities by receiving month, net returns, excluding cancellations and missing prices',async()=>{
 const f=await seed();await f.receipt('r1','2026-11-05',4);await f.receipt('r2','2026-11-06',6);await f.receipt('old','2026-10-31',3);await f.receipt('cancel','2026-11-06',7,{cancelledAt:at});
 await f.db.update(supplierReceiptLines).set({returnedGoodQty:1}).where(eq(supplierReceiptLines.receiptId,'r1'));
 let a=await storeManagerSaleIn(f.db,month,f.registerId);assert.equal(a.amount,9*80000);assert.equal(a.rows.length,2);assert.equal(a.complete,true);
 const version=a.version;await f.db.update(incomingShipmentLines).set({price:null}).where(eq(incomingShipmentLines.id,'l'));
 // Thiếu giá trên đơn NCC: giá bán lẻ trước VAT − CK mua của thương hiệu.
 a=await storeManagerSaleIn(f.db,month,f.registerId);assert(a.amount>0);assert.match(a.rows[0]!.basis,/giá bán lẻ trước VAT − CK mua/);assert.equal(a.complete,true);assert.notEqual(a.version,version);
 await f.db.delete(productPrices).where(eq(productPrices.sku,'00123'));
 a=await storeManagerSaleIn(f.db,month,f.registerId);assert.equal(a.amount,0);assert.equal(a.complete,false);assert.equal(a.rows[0]!.amount,null);
});
test('warehouse IDs win over stale receipt names; shared warehouses cannot duplicate CHT attribution; only actual transfer-in in VN month is listed',async()=>{
 const f=await seed();await f.receipt('r','2026-11-05',4);
 await f.db.insert(warehouses).values({id:'other-wh',name:'Kho khác',kind:'stock'});
 await f.db.insert(stockMoves).values({id:'mr',sku:'00123',warehouseId:'other-wh',qty:4,kind:'receipt',refType:'supplier_receipt',refId:'r',createdBy:'mgr',createdAt:at});
 assert.equal((await storeManagerSaleIn(f.db,month,f.registerId)).amount,0);
 await f.db.insert(stockTransfers).values({id:'t',transferNo:'T_TEST',fromWarehouseId:'other-wh',toWarehouseId:'pos-wh',status:'done',requestedBy:'mgr',doneAt:'2026-10-31T17:00:00Z',createdAt:at,updatedAt:at});
 await f.db.insert(stockTransferLines).values({id:'tl',transferId:'t',sku:'00123',unit:'cái',qty:10,receivedQty:2});
 await f.db.insert(stockMoves).values({id:'mt',sku:'00123',warehouseId:'pos-wh',qty:2,kind:'transfer_in',refType:'stock_transfer',refId:'t',createdBy:'mgr',createdAt:'2026-10-31T17:00:00Z'});
 const a=await storeManagerSaleIn(f.db,month,f.registerId);assert.equal(a.rows.length,1);assert.equal(a.rows[0]!.quantity,2);assert.match(a.rows[0]!.basis,/Chưa có đơn NCC: giá bán lẻ/,'no historical purchase cost falls back to retail − brand purchase discount, never zero');
 assert.equal(a.rows[0]!.date,'2026-11-01');
 await f.db.insert(suppliers).values({id:'s',name:'NCC thử',nameKey:'ncc thu',createdBy:'mgr',createdAt:at,updatedAt:at});
 await f.db.update(incomingShipments).set({source:'supplier-order',supplierId:'s',approvedAt:'2026-10-01T00:00:00Z'}).where(eq(incomingShipments.id,'p'));
 assert.equal((await storeManagerSaleIn(f.db,month,f.registerId)).amount,160000,'actual quantity × historical price, not ordered quantity');
 await f.db.update(incomingShipments).set({approvedAt:'2026-12-01T00:00:00Z'}).where(eq(incomingShipments.id,'p'));
 assert.match((await storeManagerSaleIn(f.db,month,f.registerId)).rows[0]!.basis,/Chưa có đơn NCC/,'future purchase prices cannot value an earlier transfer');
 const [reg]=await f.db.select().from(posRegisters).where(eq(posRegisters.id,f.registerId));
 await f.db.insert(posRegisters).values({...reg!,id:'other-reg',warehouseId:'other-wh',name:'Quầy khác'});
 assert.equal((await storeManagerSaleIn(f.db,month,'other-reg')).amount,320000,'receipt belongs to its ledger warehouse, not receiver or text name');
 await f.db.insert(posRegisters).values({...reg!,id:'shared',name:'Cùng kho'});
 assert.equal((await storeManagerSaleIn(f.db,month,f.registerId)).rows.length,1,'a register without CHT (test register) does not make the warehouse shared');
 // Two CHTs on one warehouse: each document belongs to the CHT who created it; nobody else's documents are counted twice.
 await f.db.insert(storeManagers).values([{registerId:f.registerId,memberId:'emp',assignedBy:'mgr',assignedAt:at},{registerId:'shared',memberId:'mgr',assignedBy:'mgr',assignedAt:at}]);
 const emp=await storeManagerSaleIn(f.db,month,f.registerId);assert.equal(emp.amount,0);assert.equal(emp.rows.length,0);assert.equal(emp.complete,false);
 assert.match(emp.warnings.join(' '),/chỉ tính chứng từ do CHT này lập; 1 chứng từ do người khác lập chưa tính cho CHT nào \(T_TEST\)/);
 const own=await storeManagerSaleIn(f.db,month,'shared');assert.equal(own.rows.length,1);assert.equal(own.rows[0]!.number,'T_TEST');
 await f.db.update(stockTransfers).set({requestedBy:'emp'}).where(eq(stockTransfers.id,'t'));
 assert.equal((await storeManagerSaleIn(f.db,month,f.registerId)).rows[0]!.number,'T_TEST','creator decides attribution');
 assert.equal((await storeManagerSaleIn(f.db,month,'shared')).rows.length,0);
 await f.db.delete(storeManagers).where(eq(storeManagers.registerId,f.registerId));
 assert.match((await storeManagerSaleIn(f.db,month,f.registerId)).warnings[0]!,/chưa có CHT/);
});
test('approval detects changed source, records automatic vs adjusted values and requires correction evidence',async()=>{
 const f=await seed();await f.receipt('r','2026-11-05',4);
 await f.db.insert(storeManagers).values({registerId:f.registerId,memberId:'emp',assignedBy:'mgr',assignedAt:'2026-10-01T00:00:00Z'});
 await f.db.insert(hrSalaryProfiles).values({memberId:'emp',effectiveMonth:'2026-10',payrollGroup:'lock',positionLabel:'CHT',baseSalary:5200000,updatedBy:'mgr',updatedAt:at});
 const path='/hr/store-manager-payroll/'+month,read=async()=>{const r=await f.call(path,f.mgr);assert.equal(r.status,200,JSON.stringify(r.data));return r.data.rows[0];};
 const r=await read();assert.equal(r.auto.amount,320000);
 const assessment={saleInAmount:r.auto.amount,scores:[.25,.25,.25,.25],variance:0,fraudConfirmed:false,reconciliationConfirmed:true,evidence:'Kiểm tra các phiếu mẫu'};
 await f.receipt('r2','2026-11-07',1);
 assert.equal((await f.call(path,f.mgr,'PUT',{memberId:'emp',version:r.version,assessment})).status,409);
 const fresh=await read();assert.equal((await f.call(path,f.mgr,'PUT',{memberId:'emp',version:fresh.version,assessment})).status,400);
 assert.equal((await f.call(path,f.mgr,'PUT',{memberId:'emp',version:fresh.version,assessment,adjustmentReason:'Loại hàng không thuộc quỹ tháng'})).status,200);
 const saved=await read();assert.equal(saved.assessment.saleInAmount,320000);assert.equal(saved.assessment.auto.amount,400000);assert.match(saved.assessment.adjustmentReason,/Loại/);
 assert.equal((await f.call(path,f.emp)).status,403);
});
test('supplier returns in a later month reduce the return month, never the (possibly locked) receiving month',async()=>{
 const f=await seed();await f.receipt('oct','2026-10-20',5);await f.receipt('nov','2026-11-05',4);
 const ret=async(id:string,receiptId:string,date:string,quantity:number,mode='credit')=>{
  await f.db.insert(supplierGoodsReturns).values({id,shipmentId:'p',receiptId,mode:mode as never,returnedDate:date,reason:'Lỗi',items:JSON.stringify([{lineId:'l',sku:'00123',quantity}]),clientKey:id,requestHash:id,createdBy:'mgr',createdAt:at});
  if(mode!=='close')await f.db.execute(sql`update supplier_receipt_lines set returned_good_qty=returned_good_qty+${quantity} where receipt_id=${receiptId}`);
 };
 await ret('x1','oct','2026-11-10',2);   // trả trong 11 hàng nhận 10 → trừ tháng 11
 await ret('x2','nov','2026-11-20',1);   // trả cùng tháng nhận → giảm dòng nhận tháng 11
 await ret('x3','nov','2026-12-03',1);   // trả sang tháng 12 → tháng 11 giữ nguyên, trừ tháng 12
 await ret('x4','oct','2026-11-11',0.5,'close'); // huỷ phần chưa nhận: không phải hàng trả
 const oct=await storeManagerSaleIn(f.db,'2026-10',f.registerId);assert.equal(oct.amount,5*80000,'October keeps the full receipt');
 const nov=await storeManagerSaleIn(f.db,month,f.registerId);
 assert.deepEqual(nov.rows.map(r=>[r.source,r.quantity]),[['receipt',3],['return',-2]]);
 assert.equal(nov.amount,(3-2)*80000);assert.match(nov.rows[1]!.basis,/trừ vào Sale-in tháng trả/);
 const dec=await storeManagerSaleIn(f.db,'2026-12',f.registerId);
 assert.deepEqual(dec.rows.map(r=>[r.source,r.quantity,r.amount]),[['return',-1,-80000]]);assert.equal(dec.amount,0,'Sale-in never goes negative');
});
