import {assignedReturns} from '../helpers/assigned-returns.ts';
import {postMoves} from '../../src/modules/inventory/api/ledger.ts';
import {markProgress} from '../../src/modules/sales/api/progress.ts';
import {salesContracts,salesOrders,salesOrderLines,deliveryLines,deliveries,customerPayments,paymentSchedules} from '../../src/modules/sales/schema.ts';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {createTestDb} from '../helpers/postgres.ts';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setupWarehouseOps} from '../helpers/warehouse-approval-fixture.ts';
import {quotations} from '../../src/modules/quotes/schema.ts';
import {employees} from '../../src/modules/staff/schema.ts';
import {canEditQuotation,canShareQuotation,canReassignQuotation,quotationEditScope} from '../../src/modules/quotes/domain/access.ts';
async function fixture(contract=false){
 const f=await setupWarehouseOps();
 const q=await f.call('/quotes',f.emp,'POST',{type:'HRC',quoteNo:'HANDOFF',date:'2026-11-21',customer:'Khách kiểm thử',customerTaxCode:'1800000001',vat:8,rows:[{sku:'00123',name:'Ly',unit:'Cái',qty:2,price:1000}]});assert.equal(q.status,201,JSON.stringify(q.data));
 assert.equal((await f.call('/quotes/'+q.data.id+'/approve',f.mgr,'POST',{revision:1})).status,200);
 const o=await f.call(contract?'/contracts':'/orders',f.emp,'POST',{quoteId:q.data.id,warehouseId:'pos-wh',pushSapo:false,...(contract?{legalEntity:'BN'}:{})});assert.equal(o.status,201,JSON.stringify(o.data));
 return {...f,qid:q.data.id,oid:o.data.orderId||o.data.id,path:'/orders/'+(o.data.orderId||o.data.id)+'/sale-admin-assignment'};
}
test('giao và bỏ giao là độc lập, giữ người bán; retry không ghi trùng, stale khác đích bị chặn',async()=>{
 const f=await fixture(),before=(await f.call('/orders/'+f.oid,f.mgr)).data.order;
 const metadata=await f.call(f.path,f.emp);assert.equal(metadata.status,200);assert.equal(metadata.data.canAssign,true);assert.ok(metadata.data.candidates.some((p:any)=>p.id==='ops-admin'&&p.eligible));
 assert.equal((await f.call('/orders/'+f.oid,f.sa)).data.order.canEdit,false);
 const assign=await f.call(f.path,f.emp,'POST',{assigneeId:'ops-admin',revision:0});assert.equal(assign.status,200,JSON.stringify(assign.data));assert.equal(assign.data.revision,1);
 const after=(await f.call('/orders/'+f.oid,f.sa)).data.order;assert.equal(after.canEdit,true);assert.equal(after.ownerId,before.ownerId);assert.equal(after.createdBy,before.createdBy);
 const source=await f.call('/quotes/'+f.qid,f.sa);assert.equal(source.status,200);assert.equal(source.data.editRequest.canEditApproved,true);
 const changed=await f.call('/quotes/'+f.qid,f.sa,'PUT',{revision:source.data.revision,data:{...source.data.data,note:'Sale Admin xử lý'}});assert.equal(changed.status,200,JSON.stringify(changed.data));assert.equal((await f.call('/quotes/'+f.qid,f.mgr)).data.approvalStatus,'draft');
 const q=(await f.db.select().from(quotations).where(eq(quotations.id,f.qid)))[0]!;assert.equal(q.assigneeId,'emp');assert.equal(q.creatorId,'emp');
 assert.equal((await f.call(f.path,f.emp,'POST',{assigneeId:'ops-admin',revision:0})).data.replayed,true);
 assert.equal((await f.call(f.path,f.emp,'POST',{assigneeId:null,revision:0})).status,409);
 assert.equal((await f.call(f.path,f.emp,'POST',{assigneeId:null,revision:1})).status,200);
 assert.equal((await f.call('/orders/'+f.oid,f.sa)).data.order.canEdit,false);
 assert.equal((await f.call(f.path,f.emp,'POST',{assigneeId:null,revision:2})).data.revision,3,'Không giao cũng là lựa chọn được lưu');
});
test('chặn người nhận sai vai trò, người gọi không có quyền; giao không mở quyền huỷ/duyệt',async()=>{
 const f=await fixture();
 for(const assigneeId of ['mgr','emp','ncc','missing'])assert.equal((await f.call(f.path,f.emp,'POST',{assigneeId,revision:0})).status,400);
 assert.equal((await f.call(f.path,f.sa,'POST',{assigneeId:'ops-admin',revision:0})).status,403);
 await f.db.update(employees).set({active:false}).where(eq(employees.id,'ops-admin'));assert.equal((await f.call(f.path,f.emp,'POST',{assigneeId:'ops-admin',revision:0})).status,400);
 await f.db.update(employees).set({active:true,deletedAt:new Date().toISOString()}).where(eq(employees.id,'ops-admin'));assert.equal((await f.call(f.path,f.emp,'POST',{assigneeId:'ops-admin',revision:0})).status,400);
 await f.db.update(employees).set({deletedAt:null}).where(eq(employees.id,'ops-admin'));
 assert.equal((await f.call(f.path,f.emp,'POST',{assigneeId:'ops-admin',revision:0})).status,200);
 assert.equal((await f.call('/orders/'+f.oid+'/status',f.sa,'PUT',{status:'cancelled'})).status,403);
 assert.equal((await f.call('/quotes/'+f.qid+'/approve',f.sa,'POST',{revision:1})).status,403);
 await f.db.update(employees).set({positionId:'sales-ml'}).where(eq(employees.id,'ops-admin'));
 assert.equal((await f.call('/orders/'+f.oid,f.sa)).data.order?.canEdit??false,false,'đổi chức vụ thu hồi quyền giao');
});
test('quyền giao chỉ theo đúng hồ sơ/role; không cho chia sẻ, giao lại hoặc xoá bằng scope edit hạn chế',()=>{
 const m={id:'sa',role:'employee' as const,positionId:'sale-admin',active:true},q={id:'q',creatorId:'seller',assigneeId:'seller',supportAssigneeId:'sa'};
 assert.equal(canEditQuotation(m,q),true);assert.equal(canShareQuotation(m,q),false);assert.equal(canReassignQuotation(m,q),false);
 assert.equal(canEditQuotation({...m,active:false},q),false);assert.equal(canEditQuotation({...m,positionId:'sales-lock'},q),false);assert.equal(canEditQuotation(m,{...q,supportAssigneeId:null}),false);
 assert.match(quotationEditScope(m).sql,/support_assignee_id/);assert.doesNotMatch(quotationEditScope(m,false).sql,/support_assignee_id/);
});

test('HĐKT kế thừa người xử lý từ báo giá; sửa nháp được, không tự huỷ và không đổi người bán',async()=>{
 const f=await fixture(true);
 assert.equal((await f.call(f.path,f.emp,'POST',{assigneeId:'ops-admin',revision:0})).status,200);
 const d=(await f.call('/orders/'+f.oid,f.sa)).data;assert.equal(d.contract.canEdit,true);assert.equal(d.contract.canEditFinancial,false);
 const edited=await f.call('/contracts/'+d.contract.id,f.sa,'PUT',{revision:d.contract.revision,deliveryAddress:'Địa chỉ xử lý mới'});assert.equal(edited.status,200,JSON.stringify(edited.data));
 assert.equal((await f.call('/contracts/'+d.contract.id,f.sa,'PUT',{status:'cancelled'})).status,403);
 assert.equal((await f.call('/orders/'+f.oid,f.mgr)).data.order.ownerId,'emp');
});

test('hai thao tác giao khác nhau cùng phiên bản: chỉ một thắng, không ghi đè lựa chọn mới',async()=>{
 const f=await fixture();const results=await Promise.all([f.call(f.path,f.emp,'POST',{assigneeId:'ops-admin',revision:0}),f.call(f.path,f.emp,'POST',{assigneeId:null,revision:0})]);
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);assert.equal((await f.call(f.path,f.emp)).data.revision,1);
});

test('schema guard chạy chỉ đọc và chặn thiếu FK mà không tự sửa schema',async()=>{
 const {client}=await createTestDb(),gate=readFileSync(new URL('../../scripts/sql/assert-sale-admin-handoff.sql',import.meta.url),'utf8');
 await client.exec('BEGIN READ ONLY;'+gate+'ROLLBACK;');
 await client.exec('ALTER TABLE staff_quotations DROP CONSTRAINT staff_quotations_support_assignee_id_fkey');
 await assert.rejects(client.exec(gate),/Missing Sale Admin handoff foreign key/);
});

test('người nhận hợp lệ ngoài 200 ứng viên đầu vẫn được giao; đủ quyền kiểm trực tiếp',async()=>{
 const f=await fixture(),at=new Date().toISOString();
 await f.db.insert(employees).values(Array.from({length:205},(_,i)=>({id:'candidate-'+i,email:`candidate-${i}@x.vn`,name:'AAA '+String(i).padStart(3,'0'),role:'employee' as const,positionId:'sale-admin',active:true,createdAt:at})));
 await f.db.update(employees).set({name:'ZZZ Sale Admin'}).where(eq(employees.id,'ops-admin'));
 const list=(await f.call(f.path,f.emp)).data.candidates;assert.equal(list.length,200);assert.equal(list.some((p:any)=>p.id==='ops-admin'),false);
 const assigned=await f.call(f.path,f.emp,'POST',{assigneeId:'ops-admin',revision:0});assert.equal(assigned.status,200,JSON.stringify(assigned.data));
 const {positionPermissions}=await import('../../src/modules/staff/schema.ts');const {and}=await import('drizzle-orm');
 await f.db.delete(positionPermissions).where(and(eq(positionPermissions.positionId,'sale-admin'),eq(positionPermissions.permission,'page.contracts')));
 // A different target at the same revision must be revalidated, not accepted through the display list.
 assert.equal((await f.call(f.path,f.emp,'POST',{assigneeId:'candidate-204',revision:1})).status,400);
});

test('tìm và phân trang ứng viên vượt 200, giới hạn trang và giữ phạm vi hồ sơ',async()=>{
 const f=await fixture(),at=new Date().toISOString();
 await f.db.insert(employees).values(Array.from({length:205},(_,i)=>({id:'page-'+i,email:`page-${i}@x.vn`,name:'AAA '+String(i).padStart(3,'0'),role:'employee' as const,positionId:'sale-admin',active:true,createdAt:at})));
 await f.db.update(employees).set({name:'ZZZ Người cuối'}).where(eq(employees.id,'ops-admin'));
 const first=await f.call(f.path,f.emp);assert.equal(first.status,200);assert.equal(first.data.candidates.length,200);assert.equal(first.data.candidatePage.hasMore,true);assert.equal(first.data.candidatePage.nextOffset,200);
 const second=await f.call(f.path+'?candidateOffset=200',f.emp);assert.equal(second.status,200);assert.equal(second.data.candidatePage.hasMore,false);assert.ok(second.data.candidates.some((p:any)=>p.id==='ops-admin'));
 assert.equal(new Set([...first.data.candidates,...second.data.candidates].map((p:any)=>p.id)).size,206);
 const found=await f.call(f.path+'?candidateSearch='+encodeURIComponent('zzz người'),f.emp);assert.deepEqual(found.data.candidates.map((p:any)=>p.id),['ops-admin']);
 const wildcard=await f.call(f.path+'?candidateSearch=%25',f.emp);assert.deepEqual(wildcard.data.candidates,[],'tìm % là ký tự literal');
 for(const query of ['candidateOffset=-1','candidateOffset=1.2','candidateOffset=100001','candidateSearch='+('x'.repeat(101))])assert.equal((await f.call(f.path+'?'+query,f.emp)).status,400);
 assert.equal((await f.call(f.path+'?candidateSearch=AAA',f.ncc)).status,403);
 assert.equal((await f.call(f.path+'?candidateOffset=200','')).status,401);
 assert.equal((await f.call(f.path,f.emp,'POST',{assigneeId:'ops-admin',revision:0})).status,200);
});

for (const contract of [false,true]) test('Phân công theo báo giá, độc lập người bán · '+(contract?'HĐKT':'Đơn hàng'), async()=>{
 const f=await fixture(contract), path='/orders/assigned-to-me', kind=contract?'contract':'order';
 const list=async()=>{const r=await f.call(contract?'/contracts':'/orders?flow=order',f.mgr);
   return (r.data.contracts||r.data.orders).find((x:any)=>(x.orderId||x.id)===f.oid);};
 assert.equal((await f.call(path,f.emp)).status,403);
 assert.equal((await f.call(path+'?admin=unassigned',f.sa)).data.total,0);
 assert.equal((await list()).supportName,null);
 assert.equal((await f.call(f.path,f.emp,'POST',{assigneeId:'ops-admin',revision:0})).status,200);
 assert.equal((await list()).supportName,'Sale Admin kiểm thử');
 const r=await f.call(path+'?q=HANDOFF&kind='+kind,f.sa);
 assert.equal(r.status,200,JSON.stringify(r.data));
 assert.deepEqual(r.data.rows.map((x:any)=>x.id),[f.oid]);
 assert.equal(r.data.total,1);assert.deepEqual(r.data.admins,[]);
 assert.equal((await f.call(path+'?status=draft',f.sa)).data.total,0);
 assert.equal((await f.call(path+'?kind='+(contract?'order':'contract'),f.sa)).data.total,0);
 assert.equal((await f.call(path+'?admin=ops-admin',f.mgr)).data.total,1);
 await f.db.insert(employees).values({id:'other-admin',name:'Admin khác',email:'other-admin@x.vn',role:'employee',positionId:'sale-admin',createdAt:new Date().toISOString()});
 assert.equal((await f.call(f.path,f.emp,'POST',{assigneeId:'other-admin',revision:1})).status,200);
 assert.equal((await f.call(path+'?admin=other-admin&status=all',f.sa)).data.total,0);
 assert.equal((await list()).supportName,'Admin khác');
 assert.equal((await f.call(f.path,f.emp,'POST',{assigneeId:null,revision:2})).status,200);
 assert.equal((await f.call(path+'?status=all',f.sa)).data.total,0);
 assert.equal((await f.call(path+'?admin=unassigned&q=HANDOFF',f.mgr)).data.total,1);
});

test('Gợi ý trên hồ sơ được giao theo chuyến và phiếu thu còn hiệu lực',async()=>{
  const f=await fixture(),orderId=f.oid,now=new Date().toISOString();
  const [order]=await f.db.update(salesOrders).set({status:'confirmed'}).where(eq(salesOrders.id,orderId)).returning();
  const createdBy=order!.ownerId;
  await f.call(f.path,f.emp,'POST',{assigneeId:'ops-admin',revision:0});
  const read=async()=>{
    const r=await f.call('/orders/assigned-to-me?status=all',f.sa);
    assert.equal(r.status,200);
    const row=r.data.rows.find((x:any)=>x.id===orderId);
    assert.equal('debt' in row || 'held' in row || 'slips' in row,false);
    return row.next.action;
  };
  await postMoves(f.db,createdBy,[
    {warehouseId:'pos-wh',sku:'00123',kind:'opening',qty:2,refType:'opening',refId:'assigned-test'},
    {warehouseId:'pos-wh',sku:'00123',kind:'sale',qty:-2,refType:'sales_order',refId:orderId},
  ]);
  const trip={orderId,createdBy,createdAt:now,updatedAt:now,plannedDate:'2026-12-22'};
  await f.db.insert(deliveries).values([
    {...trip,id:'first',deliveryNo:'FIRST',status:'delivered'},
    {...trip,id:'second',deliveryNo:'SECOND',status:'planned'},
  ]);
  const [quote]=await f.db.select().from(quotations).where(eq(quotations.id,f.qid));
  const data=JSON.parse(quote!.data);
  data.rows[0].printDescription='In logo thử';
  await f.db.update(quotations).set({data:JSON.stringify(data)}).where(eq(quotations.id,f.qid));
  assert.match(await read(),/in mẫu/);
  await markProgress(f.db,orderId,['sample'],'task',createdBy);
  assert.match(await read(),/sản xuất/);
  await markProgress(f.db,orderId,['production'],'task',createdBy);
  assert.match(await read(),/theo lịch/);
  await f.db.update(deliveries).set({status:'cancelled'}).where(eq(deliveries.id,'second'));
  assert.match(await read(),/số lượng/);
  await f.db.update(salesOrders).set({status:'delivered'}).where(eq(salesOrders.id,orderId));
  await f.db.delete(paymentSchedules).where(eq(paymentSchedules.orderId,orderId));
  await f.db.insert(paymentSchedules).values({id:'balance',orderId,kind:'balance',amount:order!.total,createdAt:now});
  await f.db.insert(customerPayments).values({id:'payment',orderId,amount:1000,createdBy,createdAt:now,paidAt:now,method:'cash'});
  const [line]=await f.db.update(salesOrderLines).set({deliveredQty:1}).where(eq(salesOrderLines.orderId,orderId)).returning();
  await f.db.insert(deliveryLines).values({deliveryId:'first',orderLineId:line!.id,qty:1});
  assert.equal(await read(),'Cần kiểm tra dữ liệu');
  await f.db.update(salesOrderLines).set({deliveredQty:2}).where(eq(salesOrderLines.id,line!.id));
  await f.db.insert(deliveryLines).values({deliveryId:'second',orderLineId:line!.id,qty:1});
  // A cancelled second trip cannot substantiate the 2/2 on the order.
  assert.equal(await read(),'Cần kiểm tra dữ liệu');
  await f.db.insert(deliveries).values({...trip,id:'third',deliveryNo:'THIRD',carrier:'Khách tự lấy tại kho',status:'delivered'});
  assert.equal(await read(),'Cần kiểm tra dữ liệu');
  await f.db.insert(deliveryLines).values({deliveryId:'third',orderLineId:line!.id,qty:1});
  assert.match(await read(),/phần còn lại/);
  await f.db.update(customerPayments).set({amount:order!.total}).where(eq(customerPayments.id,'payment'));
  await f.db.update(paymentSchedules).set({amount:order!.total+100}).where(eq(paymentSchedules.orderId,orderId));
  assert.equal(await read(),'Cần kiểm tra dữ liệu');
  await f.db.update(paymentSchedules).set({amount:order!.total}).where(eq(paymentSchedules.orderId,orderId));
  assert.match(await read(),/thanh lý/);
  await f.db.update(customerPayments).set({voidedAt:now,voidedBy:createdBy,voidReason:'Phiếu thử'}).where(eq(customerPayments.id,'payment'));
  assert.equal(await read(),'Theo dõi thu tiền');
  await f.db.insert(customerPayments).values({id:'part',orderId,amount:1300,createdBy,createdAt:now,paidAt:now,method:'cash'});
  const {credit,refund,voidRefund}=await assignedReturns(f.db,orderId,createdBy);
  await credit('R1',500);
  await refund('RF1','R1',400);
  await refund('RF2','R1',200);
  assert.equal(await read(),'Cần kiểm tra dữ liệu');
  await credit('R2',600,100);
  await credit('void',700,0,true);
  // Total credit now exceeds the refund, but R1 is still oversettled.
  assert.equal(await read(),'Cần kiểm tra dữ liệu');
  await voidRefund('RF2');
  await refund('RF3','R1',100);
  await refund('RF4','R2',600);
  assert.match(await read(),/phần còn lại/);
  await refund('RF5','void',1);
  assert.equal(await read(),'Cần kiểm tra dữ liệu');
  await voidRefund('RF5');
  assert.match(await read(),/phần còn lại/);
});

test('HĐKT ký cọc 50% thiếu lịch hoặc thiếu dòng cọc phải kiểm tra trước khi xử lý',async()=>{
  const f=await fixture(true),orderId=f.oid,createdAt=new Date().toISOString();
  await f.call(f.path,f.emp,'POST',{assigneeId:'ops-admin',revision:0});
  const [o]=await f.db.update(salesOrders).set({status:'confirmed'}).where(eq(salesOrders.id,orderId)).returning();
  const amount=Math.round(o!.total/2);
  await f.db.update(salesContracts).set({status:'signed',signedDate:'2026-12-22',depositRate:50,depositAmount:amount}).where(eq(salesContracts.orderId,orderId));
  const action=async()=> (await f.call('/orders/assigned-to-me',f.sa)).data.rows[0].next.action;
  await f.db.delete(paymentSchedules).where(eq(paymentSchedules.orderId,orderId));
  assert.equal(await action(),'Cần kiểm tra dữ liệu');
  await f.db.insert(paymentSchedules).values({id:'rest',kind:'balance',orderId,createdAt,amount:o!.total});
  assert.equal(await action(),'Cần kiểm tra dữ liệu');
  await f.db.update(paymentSchedules).set({amount:o!.total-amount}).where(eq(paymentSchedules.id,'rest'));
  await f.db.insert(paymentSchedules).values({id:'dep',kind:'deposit',orderId,createdAt,amount});
  assert.equal(await action(),'Kiểm tra khoản cọc');
});

for (const contract of [false,true]) test('Phân công sau chuyển giao lại sang giảm công nợ #1049 · '+(contract?'HĐKT':'đơn hàng'),async()=>{
  const f=await fixture(contract),orderId=f.oid,now=new Date().toISOString();
  await f.call(f.path,f.emp,'POST',{assigneeId:'ops-admin',revision:0});
  const [o]=await f.db.update(salesOrders).set({status:'delivered',invoiceStatus:'none'}).where(eq(salesOrders.id,orderId)).returning();
  const createdBy=o!.ownerId;
  if(contract) await f.db.update(salesContracts).set({status:'signed',signedDate:'2026-12-22',depositRate:0,depositAmount:0})
    .where(eq(salesContracts.orderId,orderId));
  await f.db.delete(paymentSchedules).where(eq(paymentSchedules.orderId,orderId));
  await f.db.insert(paymentSchedules).values({id:'sched',kind:'balance',orderId,amount:o!.total,createdAt:now});
  const [line]=await f.db.update(salesOrderLines).set({deliveredQty:2}).where(eq(salesOrderLines.orderId,orderId)).returning();
  await postMoves(f.db,createdBy,[{warehouseId:'pos-wh',sku:'00123',kind:'sale',qty:-2,refType:'sales_order',refId:orderId}]);
  await f.db.insert(deliveries).values({id:'done',deliveryNo:'DONE',orderId,plannedDate:'2026-12-22',status:'delivered',deliveredAt:now,createdAt:now,updatedAt:now,createdBy});
  await f.db.insert(deliveryLines).values({deliveryId:'done',orderLineId:line!.id,qty:2});
  const paid=contract?1000:0;
  if(paid) await f.db.insert(customerPayments).values({id:'paid',amount:paid,method:'cash',orderId,createdBy,createdAt:now,paidAt:now});
  const path='/orders/'+orderId;
  const post=async(suffix:string,body:object,status=200)=>{
    const r=await f.call(path+'/returns'+suffix,f.mgr,'POST',body);
    assert.equal(r.status,status,JSON.stringify(r.data));return r.data;
  };
  const check=async(due:number,received:number,label:RegExp)=>{
    const detail=(await f.call(path,f.mgr)).data.receivable;
    assert.deepEqual([detail.due,detail.paid,detail.balance],[due,received,due-received]);
    const row=(await f.call('/orders/assigned-to-me?status=all',f.sa)).data.rows.find((x:any)=>x.id===orderId);
    assert.match(row.next.action,label,JSON.stringify(row.next));
    assert.ok(!('credit' in row || 'debt' in row));
  };
  const r=await post('',{key:crypto.randomUUID(),warehouseId:'pos-wh',reason:'Nhận để giao lại',
    lines:[{orderLineId:line!.id,qty:2,disposition:'restock'}]},201);
  await check(o!.total,paid,/đổi trả/);
  await post('/'+r.id+'/approve',{});
  await post('/'+r.id+'/receive',{confirmed:true});
  await post('/'+r.id+'/credit',{confirmed:true,reason:'Khách trả toàn bộ'});
  if (paid) {
    await check(0,paid,/Đối chiếu tiền cần hoàn/);
    const {refund}=await assignedReturns(f.db,orderId,createdBy);
    await refund('refund',r.id,paid);
    await post('/'+r.id+'/complete',{});
  }
  await check(0,0,/thanh lý/);
  await f.db.update(salesOrders).set({invoiceStatus:'requested'}).where(eq(salesOrders.id,orderId));
  await check(0,0,/hoá đơn/);
  await f.db.update(paymentSchedules).set({amount:o!.total+100}).where(eq(paymentSchedules.orderId,orderId));
  await check(100,0,/kiểm tra dữ liệu/);
});

test('Phân công · cùng khách, trùng tên Admin, đã giao, huỷ và tạo lại, phân trang theo ID', async()=>{
 const f=await fixture(true);
 const [q]=await f.db.select().from(quotations).where(eq(quotations.id,f.qid));
 const [o]=await f.db.select().from(salesOrders).where(eq(salesOrders.id,f.oid));
 const name='Sale Admin kiểm thử';
 await f.db.insert(employees).values({id:'second',name,email:'second@example.test',role:'employee',positionId:'sale-admin',createdAt:new Date().toISOString()});
 await f.db.update(quotations).set({supportAssigneeId:'ops-admin'}).where(eq(quotations.id,f.qid));
 await f.db.update(salesOrders).set({customerName:'Cát An Sa',status:'delivered'}).where(eq(salesOrders.id,f.oid));
 for(const [id,admin] of [['one','ops-admin'],['two','ops-admin'],['other','second'],['none',null]] as const){
   await f.db.insert(quotations).values({...q!,id,quoteNo:'BG_'+id,supportAssigneeId:admin});
   await f.db.insert(salesOrders).values({...o!,id,quoteId:id,quoteNo:'BG_'+id,orderNo:'DH_'+id,customerName:'Cát An Sa',status:'draft',submittedAt:id==='two'?o!.createdAt:null});
 }
 await f.db.insert(salesOrders).values({...o!,id:'old',quoteId:'one',quoteNo:'BG_one',orderNo:'DH_old',customerName:'Cát An Sa',status:'cancelled'});
 const read=async(cookie:string,filters:string)=>{
   const r=await f.call('/orders/assigned-to-me?q=cat+an+sa&'+filters,cookie);
   assert.equal(r.status,200,JSON.stringify(r.data));
   return r.data;
 };
 const ids=(d:any)=>d.rows.map((r:any)=>r.id).sort();
 const mine=await read(f.sa,'status=noncancelled&admin=second');
 assert.deepEqual(ids(mine),[f.oid,'one','two'].sort());
 assert.deepEqual(mine.admins,[]);
 assert.ok(mine.rows.every((r:any)=>r.adminId==='ops-admin'&&r.adminName===name&&!('resultCount' in r)));
 const base='status=noncancelled&admin=ops-admin';
 assert.deepEqual(ids(await read(f.mgr,base)),ids(mine));
 const pages=await Promise.all([0,1,2,3].map(n=>read(f.mgr,base+'&limit=1&offset='+n)));
 assert.ok(pages.every(p=>p.total===3));
 assert.deepEqual(pages.flatMap(ids).sort(),ids(mine));
 assert.deepEqual(ids(await read(f.mgr,'status=noncancelled&admin=second')),['other']);
 assert.deepEqual(ids(await read(f.mgr,'status=noncancelled&admin=unassigned')),['none']);
 assert.deepEqual(ids(await read(f.sa,'status=all')),['old',...ids(mine)].sort());
 assert.deepEqual(ids(await read(f.sa,'status=active')),['one','two']);
 assert.deepEqual(ids(await read(f.sa,'status=unsubmitted')),['one']);
 assert.deepEqual(ids(await read(f.sa,'status=draft')),['two']);
 assert.deepEqual(ids(await read(f.sa,'status=noncancelled&kind=contract')),[f.oid]);
 assert.deepEqual(ids(await read(f.sa,'status=noncancelled&kind=order')),['one','two']);
});
