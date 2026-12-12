import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInThisContext} from 'node:vm';
import {eq} from 'drizzle-orm';
import {setupLiquidation} from '../helpers/liquidation-fixture.ts';
import {customers,customerContacts} from '../../src/modules/customers/schema.ts';
import {salesOrders,salesContracts} from '../../src/modules/sales/schema.ts';
import {zipSync,unzipSync,strToU8,strFromU8} from 'fflate';
runInThisContext(readFileSync('trial-ui/fflate.min.js','utf8'));runInThisContext(readFileSync('trial-ui/contract-document.js','utf8'));
const doc=(globalThis as any).ContractDocument;
test('split Word loop renders every same-SKU line; absent loop blocks rather than silently deleting details',async()=>{
 for(const brand of ['bach-ngan','vigifts']){
  const files=unzipSync(readFileSync(`trial-ui/mau-hop-dong-${brand}-hdkt.docx`));
  const original=strFromU8(files['word/document.xml']!);
  assert.ok(original.includes('Related Chi tiết đơn hàngs'));
  files['word/document.xml']=strToU8(original.replace('Related Chi tiết đơn hàngs','Related Chi</w:t></w:r><w:r><w:t xml:space="preserve"> tiết đơn hàngs'));
  const quote={quote_type:brand==='vigifts'?'VIGIFTS':'B2B',quote_date:'2026-12-12',customer:{name:'Khách giả'},subtotal:300,tax:24,vat_amount:24,total:324,items:[1,2].map(n=>({sku:'SAME',name:'Sản phẩm '+n,quantity:n,unit:'Cái',price_after_discount:100,line_total:n*100,tax_percent:8}))};
  const options={quote,contractNumber:'TEST',templateBytes:zipSync(files),details:{depositRate:30,paymentDays:5}};
  const result=strFromU8(unzipSync(await doc.build(options))['word/document.xml']!);
  for(const n of [1,2])assert.ok(result.includes('Sản phẩm '+n));assert.ok(result.includes('324'));assert.ok(result.includes('24'));
  files['word/document.xml']=strToU8(original.replace('Start: [Related Chi tiết đơn hàngs]','Broken loop'));
  await assert.rejects(doc.build({...options,templateBytes:zipSync(files)}),/thiếu dòng lặp/);
 }
});
test('draft order detail exposes only its customer contacts after order scope; signed contract stays isolated',async()=>{
 const f=await setupLiquidation();
 await f.db.insert(customers).values([{id:'client-a',name:'Khách A',contact:'',phone:'',email:'',address:'',search:'',sourceVersion:1,syncedAt:f.stamp,createdAt:f.stamp},{id:'client-b',name:'Khách B',contact:'',phone:'',email:'',address:'',search:'',sourceVersion:1,syncedAt:f.stamp,createdAt:f.stamp}]);
 await f.db.insert(customerContacts).values([{id:'a',customerId:'client-a',name:'Người A',title:'Giám đốc',createdBy:'mgr',createdAt:f.stamp,updatedAt:f.stamp},{id:'b',customerId:'client-b',name:'Người B',title:'Sai khách',createdBy:'mgr',createdAt:f.stamp,updatedAt:f.stamp}]);
 await f.db.update(salesOrders).set({customerId:'client-a',contact:'Người A'}).where(eq(salesOrders.id,'liq-order'));
 await f.db.update(salesContracts).set({status:'draft',signedDate:null}).where(eq(salesContracts.id,'liq-contract'));
 const r=await f.call('/orders/liq-order',f.mgr);assert.equal(r.status,200);assert.deepEqual(r.data.contract.representativeContacts,[{id:'a',name:'Người A',title:'Giám đốc'}]);
 assert.equal((await f.call('/orders/liq-order',f.other)).status,404);
 await f.db.update(salesContracts).set({status:'signed',signedDate:'2026-12-12'}).where(eq(salesContracts.id,'liq-contract'));
 assert.deepEqual((await f.call('/orders/liq-order',f.mgr)).data.contract.representativeContacts,[]);
});
test('contact defaults respect exact identity, ambiguity, saved overrides, intentional clear and signed snapshots',async()=>{
 // @ts-ignore Browser module is tested directly without changing its runtime imports.
 const {contractDetails}=await import('../../trial-ui/contract-ui.js');
 const base={order:{contact:'An'},contract:{status:'draft',data:{},representativeContacts:[{id:'a',name:'An',title:'Giám đốc'},{id:'b',name:'Bình',title:'Kế toán'}]}};
 assert.equal(contractDetails(base).representativeTitle,'Giám đốc');
 for(const title of ['', 'Chức vụ riêng'])assert.equal(contractDetails({...base,contract:{...base.contract,data:{details:{representativeTitle:title}}}}).representativeTitle,title);
 assert.equal(contractDetails({...base,contract:{...base.contract,data:{details:{representativeName:'Bình'}}}}).representativeTitle,'Kế toán');
 assert.equal(contractDetails({...base,contract:{...base.contract,data:{details:{representativeName:''}}}}).representativeTitle,'');
 assert.equal(contractDetails({...base,contract:{...base.contract,status:'signed'}}).representativeTitle,'');
 assert.equal(contractDetails({...base,contract:{...base.contract,representativeContacts:[...base.contract.representativeContacts,{id:'c',name:'An',title:'Không rõ'}]}}).representativeTitle,'');
});
test('legacy descriptions follow unique full identity, not position/SKU, and reject indistinguishable conflicting notes',async()=>{
 // @ts-ignore Browser module.
 const {contractProductDescriptions:map}=await import('../../trial-ui/contract-ui.js');
 const a={sku:'SAME',name:'Mẫu A',unit:'Cái',qty:2,price:100,printDescription:'In A',packagingDescription:'Hộp A'},b={...a,name:'Mẫu B',printDescription:'In B',packagingDescription:'Hộp B'};
 assert.deepEqual(map([b,a],[a,b]).map((r:any)=>r.print_description),['In B','In A']);
 const same={...b,name:a.name};
 assert.throws(()=>map([a,same],[same,a]),/Cần đối chiếu/);
 assert.throws(()=>map([{...a,name:'Không khớp'}],[a,b]),/Cần đối chiếu/);
 assert.deepEqual(map([a,a],[a,a]).map((r:any)=>r.print_description),['In A','In A']);
 assert.deepEqual(map([a],[]),[{description:'',bundle_contents:'',print_description:'',packaging_description:''}]);
});

test('manual contract identity uses order creation normalization and preserves supplemental description',async()=>{
 const {orderLinesFromQuote}=await import('../../src/modules/sales/domain/sales.ts');
 // @ts-ignore Browser module.
 const {contractProductDescriptions:map}=await import('../../trial-ui/contract-ui.js');
 const card={manualLine:true,sku:'OLD-CARD',name:'Thiệp cảm ơn',unit:'Tờ',qty:1,price:100,manualDescription:'Giấy mỹ thuật màu kem'};
 const cup={sku:'CUP',name:'Ly',unit:'Cái',qty:1,price:100,printDescription:'In logo'};
 for(const rows of [[card],[card,cup],[card,{...card,name:'Thiệp khác',manualDescription:'Giấy trắng'}]]){
   const lines=orderLinesFromQuote({rows} as any).reverse();
   const notes=map(lines,rows);
   assert.equal(notes[lines.findIndex(l=>l.name===card.name)].description,card.manualDescription);
   assert.equal(lines.find(l=>l.name===card.name)?.sku,'');
 }
 const duplicate={...card,manualDescription:'Giấy đỏ'};
 assert.throws(()=>map(orderLinesFromQuote({rows:[card,duplicate]} as any).reverse(),[card,duplicate]),/Cần đối chiếu/);
});
