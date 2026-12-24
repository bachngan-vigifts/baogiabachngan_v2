import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cleanWordEdits} from '../../src/modules/quotes/domain/quotation-schema.ts';
import {setupLiquidation} from '../helpers/liquidation-fixture.ts';
import {salesContracts,salesOrders,salesOrderLines} from '../../src/modules/sales/schema.ts';
import {eq} from 'drizzle-orm';
const edit={index:2,hash:'a'.repeat(64),text:'Nội dung thử',align:'both',lineSpacing:1.5,indent:720,list:'bullet',runs:[{text:'Nội dung ',bold:true,fontFamily:'Arial',fontSize:14,color:'b91c1c'},{text:'thử',italic:true,underline:true,strike:false}]} as const;
test('structured Word formatting round-trips without accepting HTML/CSS or inconsistent text',()=>{
 const [saved]=cleanWordEdits([edit]);assert.equal(saved!.runs![0]!.color,'B91C1C');assert.equal(saved!.lineSpacing,1.5);assert.equal(saved!.list,'bullet');
 for(const change of [{runs:[{text:'Khác'}]},{runs:'<script>'},{fontSize:200},{fontSize:NaN},{fontSize:12.3},{fontFamily:'url(https://outside.invalid)'},{color:'red'},{lineSpacing:20},{indent:-1},{list:'image'},{runs:[{text:edit.text,bold:'yes'}]}])assert.throws(()=>cleanWordEdits([{...edit,...change}]));
 const [clean]=cleanWordEdits([{...edit,html:'<script>x</script>',runs:[{text:edit.text,html:'<img src=x>',style:'position:fixed',bold:true}]}]);
 assert.doesNotMatch(JSON.stringify(clean),/script|position:fixed|<img/);
 assert.deepEqual(cleanWordEdits([{index:1,hash:'b'.repeat(64),text:'Bản cũ',bold:false}]),[{index:1,hash:'b'.repeat(64),text:'Bản cũ',bold:false}]);
});
test('Manager saves formatted contract edits with revision checks; approved-contract employee and malformed updates stay blocked',async()=>{
 const f=await setupLiquidation();const [before]=await f.db.select().from(salesContracts).where(eq(salesContracts.id,'liq-contract'));
 const url='/contracts/liq-contract',body={revision:before!.revision,details:{details:{representativeTitle:'Giám đốc',issuePlace:'Cần Thơ',handoverYear:2026},edits:{HDKT:[edit],TAM_UNG:[],BBNT:[]}}};
 assert.equal((await f.call(url,f.emp,'PUT',body)).status,403);
 for(const bad of [body,{revision:before!.revision},{status:'draft'},{details:{details:{documentQualityVersion:1}}}]){
  assert.equal((await f.call(url,f.mgr,'PUT',bad)).status,409);
  assert.deepEqual((await f.db.select().from(salesContracts).where(eq(salesContracts.id,'liq-contract')))[0],before);
 }
 await f.db.update(salesContracts).set({status:'draft',signedDate:null}).where(eq(salesContracts.id,'liq-contract'));
 assert.equal((await f.call(url,f.mgr,'PUT',{...body,details:{edits:{HDKT:[{...edit,runs:[{text:'Không khớp'}]}]}}})).status,400);
 const saved=await f.call(url,f.mgr,'PUT',body);assert.equal(saved.status,200,JSON.stringify(saved.data));
 const [after]=await f.db.select().from(salesContracts).where(eq(salesContracts.id,'liq-contract'));const data=JSON.parse(after!.data);
 assert.equal(data.details.issuePlace,'Cần Thơ');assert.equal(data.details.handoverYear,2026);assert.equal(data.edits.HDKT[0].runs[0].bold,true);assert.equal(data.edits.HDKT[0].runs[0].color,'B91C1C');assert.equal(after!.value,before!.value);assert.equal(after!.depositAmount,before!.depositAmount);
 assert.equal((await f.call(url,f.mgr,'PUT',body)).status,409);
});

test('only Manager changes document version; employees retain draft editing and omitted versions cannot downgrade',async()=>{
 const f=await setupLiquidation();
 await f.db.update(salesOrders).set({status:'draft'}).where(eq(salesOrders.id,'liq-order'));
 await f.db.update(salesContracts).set({status:'draft',signedDate:null,data:JSON.stringify({details:{representativeTitle:'Cũ'},edits:{}})}).where(eq(salesContracts.id,'liq-contract'));
 const url='/contracts/liq-contract';
 const read=async()=>(await f.db.select().from(salesContracts).where(eq(salesContracts.id,'liq-contract')))[0]!;
 const save=async(cookie:string,details:unknown)=>f.call(url,cookie,'PUT',{revision:(await read()).revision,confirmUnissued:true,details});
 assert.equal((await save(f.emp,{details:{representativeTitle:'Nhân viên sửa nháp',documentQualityVersion:0}})).status,200);
 const before=await read();
 const denied=await save(f.emp,{details:{representativeTitle:'Không được lưu',documentQualityVersion:1}});
 assert.equal(denied.status,403);assert.match(JSON.stringify(denied.data),/Chỉ Manager/);assert.deepEqual(await read(),before);
 assert.equal((await save(f.mgr,{details:{documentQualityVersion:1}})).status,409);
 assert.deepEqual(await read(),before);
 const {quotations}=await import('../../src/modules/quotes/schema.ts');
 await f.db.insert(quotations).values({id:'first-source',creatorId:'emp',quoteNo:'BG_1',quoteType:'B2B',customer:'Khách thử',data:JSON.stringify({rows:[{name:'Dịch vụ hoàn tất',qty:1}]}),createdAt:f.stamp,updatedAt:f.stamp});
 await f.db.update(salesOrders).set({quoteId:'first-source'}).where(eq(salesOrders.id,'liq-order'));
 assert.equal((await f.call(url,f.mgr,'PUT',{revision:before.revision,details:{details:{documentQualityVersion:1}}})).data.code,'CONTRACT_ISSUE_UNCONFIRMED');
 assert.deepEqual(await read(),before);
 assert.equal((await save(f.mgr,{details:{documentQualityVersion:1}})).status,200);
 for(const payload of [{details:{representativeTitle:'Sửa bình thường',documentQualityVersion:1}},{details:{representativeTitle:'Client cũ'}},{edits:{HDKT:[]}},null]){
  assert.equal((await save(f.emp,payload)).status,200);assert.equal(JSON.parse((await read()).data).details.documentQualityVersion,1);
 }
 assert.equal((await save(f.emp,{details:{documentQualityVersion:0}})).status,403);
 assert.equal((await save(f.emp,{details:{documentQualityVersion:null}})).status,400);
 assert.equal((await save(f.mgr,{details:{documentQualityVersion:0}})).status,200);
 const employee=await f.call('/orders/liq-order',f.emp),manager=await f.call('/orders/liq-order',f.mgr);
 assert.equal(employee.data.contract.canChangeDocumentVersion,false);assert.equal(manager.data.contract.canChangeDocumentVersion,true);
 const rev=(await read()).revision;
 assert.equal((await save(f.mgr,{details:{advanceRequestDate:'2027-02-31'}})).status,400);
 assert.equal((await read()).revision,rev);
 assert.equal((await save(f.mgr,{details:{advanceRequestDate:'2027-02-12'}})).status,200);
 assert.equal((await save(f.emp,{details:{representativeTitle:'Giám đốc'}})).status,200);
 const ready=await read();
 assert.equal(ready.signedDate,null);
 assert.equal(JSON.parse(ready.data).details.advanceRequestDate,'2027-02-12');
 const issue={revision:ready.revision,markPackageIssued:true};
 assert.equal((await f.call(url,f.emp,'PUT',issue)).status,403);
 assert.equal((await f.call(url,f.mgr,'PUT',{...issue,revision:rev})).status,409);
 assert.equal((await f.call(url,f.mgr,'PUT',issue)).status,409);
 assert.deepEqual(await read(),ready);
 assert.equal((await f.call(url,f.mgr,'PUT',{revision:ready.revision,plannedSigningDate:'2027-02-08'})).status,200);
 assert.equal((await f.call(url,f.mgr,'PUT',{...issue,revision:(await read()).revision})).status,200);
 const issued=await read();
 assert.ok(JSON.parse(issued.data).packageIssue.actorId);
 assert.equal((await save(f.mgr,{details:{documentQualityVersion:1}})).data.code,'CONTRACT_DOCUMENT_LOCKED');
 assert.deepEqual(await read(),issued);
});

test('Manager upgrade validates persisted duplicate descriptions atomically; failed upgrade keeps legacy data and draft edits',async()=>{
 const {quotations}=await import('../../src/modules/quotes/schema.ts');
 const f=await setupLiquidation(),url='/contracts/liq-contract';
 const rows=[{name:'Dịch vụ hoàn tất',unit:'',qty:1,printDescription:'In logo thứ nhất'},{name:'Dịch vụ hoàn tất',unit:'',qty:1,printDescription:'In logo thứ hai'}];
 await f.db.insert(quotations).values({id:'upgrade-source',creatorId:'emp',quoteNo:'BG_UPGRADE',quoteType:'B2B',customer:'Khách thử',data:JSON.stringify({rows}),createdAt:f.stamp,updatedAt:f.stamp});
 await f.db.update(salesOrders).set({status:'draft',quoteId:'upgrade-source'}).where(eq(salesOrders.id,'liq-order'));
 await f.db.update(salesContracts).set({status:'draft',signedDate:null,quoteId:'upgrade-source',data:JSON.stringify({details:{documentQualityVersion:0,representativeTitle:'Chỉnh sửa cũ phải giữ'}})}).where(eq(salesContracts.id,'liq-contract'));
 const read=async()=>(await f.db.select().from(salesContracts).where(eq(salesContracts.id,'liq-contract')))[0]!;
 await f.db.insert(salesOrderLines).values({id:'second-service',orderId:'liq-order',lineNo:2,sku:'',name:'Dịch vụ hoàn tất',qty:1,unitPrice:100,amount:100});
 const before=await read();
 const denied=await f.call(url,f.mgr,'PUT',{revision:before.revision,details:{details:{documentQualityVersion:1,representativeTitle:'Không được ghi'},rows:[]}});
 assert.equal(denied.status,409);assert.match(JSON.stringify(denied.data),/trùng sản phẩm/);assert.deepEqual(await read(),before);
 assert.equal((await f.call(url,f.emp,'PUT',{revision:before.revision,details:{details:{documentQualityVersion:0,representativeTitle:'Sale vẫn sửa nháp'}}})).status,200);
 for(const invalid of [[],[{name:'Khác',qty:1}],['A','B'].map(manualDescription=>({name:'Dịch vụ hoàn tất',qty:1,manualDescription}))]){
  await f.db.update(quotations).set({data:JSON.stringify({rows:invalid})}).where(eq(quotations.id,'upgrade-source'));
  const snapshot=await read();
  assert.equal((await f.call(url,f.mgr,'PUT',{revision:snapshot.revision,confirmUnissued:true,details:{details:{documentQualityVersion:1}}})).status,409);
  assert.deepEqual(await read(),snapshot);
 }
 await f.db.delete(salesOrderLines).where(eq(salesOrderLines.id,'second-service'));
 await f.db.update(quotations).set({data:JSON.stringify({rows:[rows[0]]})}).where(eq(quotations.id,'upgrade-source'));
 const valid=await f.call(url,f.mgr,'PUT',{revision:(await read()).revision,confirmUnissued:true,details:{details:{documentQualityVersion:1,representativeTitle:'Bản mới hợp lệ'}}});
 assert.equal(valid.status,200,JSON.stringify(valid.data));assert.equal(JSON.parse((await read()).data).details.documentQualityVersion,1);
 assert.equal((await f.call(url,f.emp,'PUT',{revision:(await read()).revision,confirmUnissued:true,details:{details:{representativeTitle:'Sale sửa bản mới'}}})).status,200);
 assert.equal(JSON.parse((await read()).data).details.documentQualityVersion,1);
});

test('Manager amends collections with revision and history, preserving existing receipts and issued terms',async()=>{
 const {customerPayments,deliveries}=await import('../../src/modules/sales/schema.ts');
 const {contractDetails}=await import('../../trial-ui/contract-ui.js' as string);
 const f=await setupLiquidation(),url='/contracts/liq-contract';
 await f.db.update(salesContracts).set({depositRate:30,depositAmount:30,paymentDays:5}).where(eq(salesContracts.id,'liq-contract'));
 const read=async()=>(await f.call('/orders/liq-order',f.mgr)).data;
 await f.db.update(salesOrders).set({status:'delivered'}).where(eq(salesOrders.id,'liq-order'));
 await f.db.insert(deliveries).values({id:'trip-issued',deliveryNo:'GH-ISSUED',orderId:'liq-order',plannedDate:'2026-11-01',status:'delivered',deliveredAt:'2026-11-01',createdBy:'emp',createdAt:f.stamp,updatedAt:f.stamp});
 const first=await read();
 const change={revision:first.contract.revision,depositRate:40,paymentDays:7};
 assert.equal(first.contract.canEditFinancial,true);
 assert.equal(first.contract.canEdit,false);
 assert.equal((await f.call(url,f.emp,'PUT',change)).status,403);
 assert.equal((await f.call(url,f.mgr,'PUT',{depositRate:40})).status,409);
 assert.equal((await f.call(url,f.mgr,'PUT',{...change,details:{collectionChanges:[]}})).status,409);
 assert.deepEqual((await read()).contract,first.contract);
 assert.equal((await f.call(url,f.mgr,'PUT',change)).status,200);
 const second=await read();
 const entry=second.contract.data.collectionChanges[0];
 assert.deepEqual(entry.before,{depositRate:30,paymentDays:5});
 assert.deepEqual(entry.after,{depositRate:40,paymentDays:7});
 assert.ok(entry.actorId && Date.parse(entry.at));assert.equal(entry.revision,change.revision+1);
 const deposit=second.schedules.find((r:any)=>r.kind==='deposit');
 assert.equal(deposit.amount,40);
 assert.equal(second.schedules.find((r:any)=>r.kind==='balance').dueDate,'2026-11-08');
 assert.deepEqual(second.deliveries,first.deliveries);
 await f.db.update(customerPayments).set({scheduleId:deposit.id,amount:10}).where(eq(customerPayments.id,'liq-paid'));
 const paid=await f.db.select().from(customerPayments);
 const update={revision:second.contract.revision,depositRate:45};
 const results=await Promise.all([update,update].map(body=>f.call(url,f.mgr,'PUT',body)));
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 const third=await read();
 assert.equal(third.contract.data.collectionChanges.length,2);
 assert.equal(third.schedules.find((r:any)=>r.id===deposit.id).amount,45);
 assert.deepEqual(await f.db.select().from(customerPayments),paid);
 assert.deepEqual(contractDetails(third),contractDetails(first));
});

for(const legalEntity of ['BN','VG'] as const)test(legalEntity+' signing locks exact source notes, rejects missing, stale and duplicate choices atomically',async()=>{
 const {quotations}=await import('../../src/modules/quotes/schema.ts');
 const {legacyQuote}=await import('../../trial-ui/contract-ui.js' as string);
 const f=await setupLiquidation(),url='/contracts/liq-contract';
 const rows=['Logo A','Logo B'].map((manualDescription,i)=>({sku:'LY',name:'Ly',unit:'Cái',qty:1+i,manualDescription}));
 await f.db.insert(quotations).values({id:'sign-q',creatorId:'emp',quoteNo:'BG_SIGN',quoteType:'B2B',customer:'Thử',revision:5,data:JSON.stringify({rows}),createdAt:f.stamp,updatedAt:f.stamp});
 await f.db.update(salesOrders).set({quoteId:'sign-q'}).where(eq(salesOrders.id,'liq-order'));
 await f.db.update(salesContracts).set({legalEntity,status:'draft',signedDate:null,quoteId:'sign-q',data:JSON.stringify({plannedSigningDate:'2027-02-10',details:{documentQualityVersion:1}})}).where(eq(salesContracts.id,'liq-contract'));
 await f.db.update(salesOrderLines).set({sku:'LY',name:'Ly',unit:'Cái',qty:2,unitPrice:25,amount:50}).where(eq(salesOrderLines.id,'liq-service'));
 await f.db.insert(salesOrderLines).values({id:'second-ly',orderId:'liq-order',lineNo:2,sku:'LY',name:'Ly',unit:'Cái',qty:1,unitPrice:50,amount:50});
 const read=async()=>{const d=(await f.call('/orders/liq-order',f.mgr)).data;return {contract:d.contract,order:d.order,schedules:d.schedules,lines:d.lines}};
 const before=await read();
 const sourceChoices=[{lineId:'liq-service',index:1},{lineId:'second-ly',index:0}];
 const payload={revision:before.contract.revision,quoteRevision:5,status:'signed',signedDate:'2027-02-12',sourceChoices};
 const attempt=async(extra:object)=>f.call(url,f.mgr,'PUT',{...payload,...extra});
 for(const bad of [{revision:0},{quoteRevision:4},{sourceChoices:[]},{sourceChoices:[sourceChoices[0]]},{sourceChoices:sourceChoices.map(c=>({...c,index:0}))},{sourceChoices:[sourceChoices[0],sourceChoices[0]]}]){
  assert.equal((await attempt(bad)).status,409);assert.deepEqual(await read(),before);
 }
 for(const invalid of [[],rows.map(r=>({...r,sku:'OTHER'}))]){
  await f.db.update(quotations).set({data:JSON.stringify({rows:invalid})}).where(eq(quotations.id,'sign-q'));
  const untouched=await read();assert.equal((await attempt({})).status,409);assert.deepEqual(await read(),untouched);
 }
 await f.db.update(quotations).set({data:JSON.stringify({rows})}).where(eq(quotations.id,'sign-q'));
 const result=await attempt({});assert.equal(result.status,200,JSON.stringify(result.data));
 const signed=await read();assert.equal(signed.contract.revision,before.contract.revision+1);
 assert.equal(signed.contract.data.signedSource.revision,5);
 const rendered=legacyQuote(signed,[],{},null);
 assert.deepEqual(rendered.items.map((l:any)=>[l.description,l.quantity,l.price_after_discount]),[['Logo B',2,25],['Logo A',1,50]]);
 assert.equal((await attempt({})).status,409);assert.deepEqual(await read(),signed);
});
