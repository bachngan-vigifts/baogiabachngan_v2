// @ts-nocheck
import {vatIdentity} from '../../trial-ui/catalogue/vat-identity.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {defaultState,validateProduct,quotePrice,restoreState,makeSlides} from '../../trial-ui/catalogue/core.js';
import {defaultQuotePolicy,cleanQuotePolicy} from '../../trial-ui/catalogue/quote-pricing.js';
import {cleanCatalogueQuote} from '../../src/modules/catalog/domain/catalogue-quote.ts';
import {setupWarehouseWork} from '../helpers/warehouse-work-fixture.ts';
function fixture(){const s=defaultState();s.products=[validateProduct({id:'tea',name:'Bộ trà',sku:'001',brand:'Minh Long',category:'Bộ trà',regular:200000,discount:10,fee:15000,override:188888,qty:2}),validateProduct({id:'cup',name:'Ly',sku:'002',brand:'Minh Long',category:'Bộ trà',regular:100000,discount:0,fee:0,qty:3})];s.selected=['tea','cup'];return s;}
test('quote-only policy keeps old/manual prices until enabled, respects contact/bundles and leaves shared products unchanged',()=>{
 const s=fixture(),original=structuredClone(s.products);assert.equal(quotePrice(s.products[0],s),188888);
 s.settings.quotePolicy={...defaultQuotePolicy(),discount:25,printFee:10000,shipping:2000,gift:3000,coffee:1000};
 assert.equal(quotePrice(s.products[0],s),166000);assert.equal(quotePrice(s.products[1],s),91000);
 assert.deepEqual(s.products,original);assert.equal(defaultState().settings.quotePolicy,undefined);
 s.settings.bundle10=true;s.settings.bundle10Ids=['tea'];assert.equal(quotePrice(s.products[0],s),1660000);
 s.products[0].priceOnRequest=true;assert.equal(quotePrice(s.products[0],s),0);
 s.settings.quotePolicy.enabled=false;assert.equal(quotePrice(s.products[1],s),100000);
});
test('cost margin includes all costs, missing cost falls back visibly to list/discount, and saved snapshots retain policy without drift',()=>{
 const s=fixture();s.settings.quotePolicy={...defaultQuotePolicy(),basis:'cost',margin:20,discount:10,printFee:10000,shipping:2000,gift:3000,coffee:1000,costs:{tea:104000,removed:99}};
 assert.equal(quotePrice(s.products[0],s),150000);assert.equal(quotePrice(s.products[1],s),106000);
 const clean=cleanCatalogueQuote(s),restored=restoreState(clean);assert.deepEqual(clean.settings.quotePolicy.costs,{tea:104000});
 assert.equal(quotePrice(restored.products[0],restored),150000);assert.equal(quotePrice(restored.products[1],restored),106000);
 assert.ok(makeSlides(restored).length>0);assert.equal(quotePrice(s.products[0],fixture()),188888);
});
test('invalid policy, unbounded costs and excessive computed prices fail on browser and API',()=>{
 for(const patch of [{margin:100},{discount:-1},{shipping:Infinity},{coffee:-1},{costs:{tea:NaN}},{basis:'unknown'}]){
  const s=fixture();s.settings.quotePolicy={...defaultQuotePolicy(),...patch};assert.throws(()=>cleanQuotePolicy(s.settings.quotePolicy));assert.throws(()=>cleanCatalogueQuote(s));assert.throws(()=>restoreState(s));
 }
 const s=fixture();s.settings.quotePolicy={...defaultQuotePolicy(),basis:'cost',margin:95,costs:{tea:1e10}};assert.throws(()=>quotePrice(s.products[0],s));assert.throws(()=>cleanCatalogueQuote(s));
});
test('shared quote create/open/update preserves distinct policies without modifying the original quote',async()=>{
 const f=await setupWarehouseWork(),a=fixture(),b=fixture(),id=crypto.randomUUID(),other=crypto.randomUUID();
 a.settings.quotePolicy={...defaultQuotePolicy(),discount:15,shipping:3000};b.settings.quotePolicy={...defaultQuotePolicy(),basis:'cost',costs:{tea:100000},margin:25};
 for(const [key,state]of [[id,a],[other,b]])assert.equal((await f.call('/catalogue-quotes',f.cookies.emp,'POST',{id:key,clientKey:crypto.randomUUID(),state})).status,200);
 const first=await f.call('/catalogue-quotes/'+id,f.cookies.emp),second=await f.call('/catalogue-quotes/'+other,f.cookies.emp);
 assert.equal(first.data.state.settings.quotePolicy.discount,15);assert.equal(second.data.state.settings.quotePolicy.margin,25);
 second.data.state.settings.quotePolicy.margin=30;
 assert.equal((await f.call('/catalogue-quotes/'+other,f.cookies.emp,'PUT',{revision:second.data.revision,clientKey:crypto.randomUUID(),state:second.data.state})).status,200);
 assert.equal((await f.call('/catalogue-quotes/'+id,f.cookies.emp)).data.state.settings.quotePolicy.discount,15);
});
test('customer canvas/PPT uses the quote price and never exports cost or margin metadata',async()=>{
 globalThis.Image=class{set src(value){queueMicrotask(()=>this.onerror?.());}};globalThis.document={fonts:{ready:Promise.resolve()}};
 const {drawSlide}=await import('../../trial-ui/catalogue/render.js');
 const s=fixture();s.settings.cover=s.settings.dividers=s.settings.closing=false;s.settings.quotePolicy={...defaultQuotePolicy(),basis:'cost',margin:20,printFee:16000,costs:{tea:104000}};
 for(const layout of [4,6,8]){
  s.settings.productsPerPage=layout;const slide=makeSlides(s)[0],fields=[],notes=[],texts=[];
  const ctx={scale(){},fillRect(){},beginPath(){},roundRect(){},fill(){},stroke(){},fillText(){},measureText(t){return{width:t.length*6}}};
  await drawSlide({getContext:()=>ctx},slide,s,1,1,{addShape(){},addText(t){texts.push(t)},addNotes(t){notes.push(t)}},1,fields);
  assert.ok(fields.some(f=>f.original==='150.000đ'));assert.ok(texts.some(t=>t==='150.000đ'));
  assert.ok(!JSON.stringify({texts,notes}).includes('104000'));assert.ok(!JSON.stringify({texts,notes}).includes('margin'));assert.ok(!JSON.stringify({texts,notes}).includes('giá vốn'));
 }
});
test('merged exports preserve each source policy, including repeated product IDs',async()=>{
 const {mergeQuoteSnapshots}=await import('../../trial-ui/catalogue/quote-merge.js');
 const a=fixture(),b=fixture();a.settings.quotePolicy={...defaultQuotePolicy(),discount:25};b.settings.quotePolicy={...defaultQuotePolicy(),basis:'cost',costs:{tea:104000},printFee:16000,margin:20};
 const merged=restoreState(cleanCatalogueQuote(mergeQuoteSnapshots([{state:a},{state:b}]))),pages=makeSlides(merged).filter(p=>p.type==='products');
 const teaPrices=pages.flatMap(page=>page.items.filter(p=>p.id==='tea').map(p=>quotePrice(p,page.sourceState)));
 assert.deepEqual(teaPrices,[150000,150000]);
 const cupPrices=pages.flatMap(page=>page.items.filter(p=>p.id==='cup').map(p=>quotePrice(p,page.sourceState)));
 assert.deepEqual(cupPrices,[75000,116000]);
});
test('quote fee VAT follows selected base, survives restore, and missing evidence cannot be saved',()=>{
 const s=fixture(),p=s.products[0];p.regular=746000;
 const v={identity:vatIdentity(p),kind:'list',base:p.regular,source:'',basis:'gross',rate:8};
 const policy=s.settings.quotePolicy={...defaultQuotePolicy(),discount:48,printFee:8000,feeVat:{tea:v}};
 s.selected=['tea'];
 for(const [basis,rate,expected] of [['net',null,395920],['gross',8,396560],['gross',10,396720],['gross',0,395920]]){
  Object.assign(v,{basis,rate});assert.equal(quotePrice(p,s),expected);
  const reopened=restoreState(cleanCatalogueQuote(s));assert.equal(quotePrice(reopened.products[0],reopened),expected);
 }
 Object.assign(policy,{basis:'cost',costs:{tea:100000},shipping:1000,gift:500,coffee:500});
 Object.assign(v,{kind:'cost',base:100000,rate:10});assert.equal(quotePrice(p,s),138750);
 delete policy.feeVat.tea;assert.ok(Number.isNaN(quotePrice(p,s)));assert.throws(()=>cleanCatalogueQuote(s));
 Object.assign(policy,{printFee:0,shipping:0,gift:0,coffee:0});assert.equal(quotePrice(p,s),125000);
});
test('contradictory SKU tax requires confirmation even on a VAT-labelled policy', async()=>{
 const {crmProductFacts}=await import('../../trial-ui/catalogue/crm-product-data.js');
 const sku={sku:'A',prices:{retail:746000},taxable:false,taxOut:8};
 const facts=crmProductFacts(sku,'retail','Bình','Giá lẻ VAT');
 assert.equal(facts.listVat.rate,null);
 assert.equal(facts.listVat.basis,null);
 const zero=crmProductFacts({...sku,taxOut:0},'retail','Bình','Giá lẻ VAT');
 assert.equal(zero.listVat.rate,0);assert.equal(zero.listVat.basis,'gross');
});
test('VAT basis decision table compares the selected price list and SKU independently',async()=>{
 const {crmProductFacts}=await import('../../trial-ui/catalogue/crm-product-data.js');
 for(const [label,policy] of [['Giá sỉ đã gồm VAT','gross'],['Giá sỉ chưa bao gồm VAT','net'],['Giá sỉ',null]]){
  for(const [taxBasis,sku] of [['Giá đã bao gồm thuế','gross'],['Giá chưa bao gồm thuế','net'],['',null]]){
   const row=crmProductFacts({sku:'test',taxBasis,taxable:true,taxOut:8,prices:{p:746000}},'p','Bình',label);
   assert.equal(row.listVat.basis,policy&&sku&&policy!==sku?null:policy||sku,label+' / '+taxBasis);
   assert.equal(row.listVat.rate,8);
  }
 }
});
test('manual VAT follows the SKU and source of the confirmation through save and reopen',()=>{
 const s=fixture(),p=s.products[0];s.selected=[p.id];p.regular=746000;
 const v={identity:vatIdentity(p),basis:'gross',rate:8,kind:'list',base:p.regular,source:''};
 s.settings.quotePolicy={...defaultQuotePolicy(),discount:48,printFee:8000,feeVat:{[p.id]:v}};
 for(const patch of [{sku:'B'},{sku:''},{url:'https://example.org/item'},{crmSku:'B'},{listVat:{sku:p.sku,regular:p.regular,policyId:'retail',policyName:'VAT',rate:10,basis:'gross'}}]){
  const changed={...p,...patch};assert.ok(Number.isNaN(quotePrice(changed,s)));
  assert.throws(()=>cleanCatalogueQuote({...s,products:[changed]}),/VAT/);
 }
 const saved=restoreState(cleanCatalogueQuote(s));assert.equal(quotePrice(saved.products[0],saved),396560);
 p.sku=' abc ';v.identity=vatIdentity(p);p.sku='ABC';assert.equal(quotePrice(p,s),396560);
 p.sku='';s.settings.quotePolicy.printFee=0;assert.equal(quotePrice(p,s),387920);
});
test('mixed VAT displays separate totals after restore; custom notes survive',async()=>{
 const {totalsByVat,vatLabel,displayQuoteNote}=await import('../../trial-ui/catalogue/core.js');
 const s=fixture();for(const p of s.products){p.regular=100000;p.qty=1;}
 s.products[1].regular=108000;
 const [net,gross]=s.products;
 const entry=(p,basis)=>({basis,rate:8,kind:'list',base:p.regular,source:'',identity:vatIdentity(p)});
 s.settings.quotePolicy={...defaultQuotePolicy(),printFee:15000,feeVat:{tea:entry(net,'net'),cup:entry(gross,'gross')}};
 const reopened=restoreState(cleanCatalogueQuote(s));
 assert.deepEqual([...totalsByVat(reopened.products,reopened)],[['Chưa VAT',115000],['Đã gồm VAT',124200]]);
 assert.equal(displayQuoteNote('Ghi chú riêng'),'Ghi chú riêng');
 assert.doesNotMatch(displayQuoteNote('Giá đã bao gồm thuế VAT, chi phí in ấn và chi phí vận chuyển.'),/đã bao gồm/);
 delete s.settings.quotePolicy;assert.equal(vatLabel(net,s),'Chưa rõ VAT');
});
test('merged pages keep source-specific VAT labels for repeated product IDs',async()=>{
 const {mergeQuoteSnapshots}=await import('../../trial-ui/catalogue/quote-merge.js');
 const {vatLabel}=await import('../../trial-ui/catalogue/core.js');
 const sources=['net','gross'].map(basis=>{
  const state=fixture();state.settings.quotePolicy={...defaultQuotePolicy(),printFee:100,feeVat:Object.fromEntries(state.products.map(p=>[p.id,{identity:vatIdentity(p),base:p.regular,source:'',kind:'list',basis,rate:8}]))};return {state};
 });
 const merged=restoreState(cleanCatalogueQuote(mergeQuoteSnapshots(sources)));
 const labels=makeSlides(merged).filter(s=>s.type==='products').map(s=>vatLabel(s.items[0],s.sourceState));
 assert.deepEqual(labels,['Chưa VAT','Đã gồm VAT']);
});
test('edited VAT claims follow each source page, while neutral notes and consistent claims pass',async()=>{
 const {vatNoteWarning}=await import('../../trial-ui/catalogue/vat-note.js');
 const {mergeQuoteSnapshots}=await import('../../trial-ui/catalogue/quote-merge.js');
 const s=fixture();s.settings.dividers=false;
 const entry=(p,basis)=>({basis,rate:8,kind:'list',base:p.regular,source:'',identity:vatIdentity(p)});
 s.settings.quotePolicy={...defaultQuotePolicy(),feeVat:Object.fromEntries(s.products.map(p=>[p.id,entry(p,'gross')]))};
 for(const note of ['Tất cả đơn giá đã bao gồm VAT','Giá  ĐÃ GỒM  thuế GTGT','Đã gồm V.A.T','Giá đã có thuế','Đơn giá trên đã bao gồm thuế giá trị gia tăng','GIÁ ĐÃ\n GỒM G.T.G.T']){
  s.meta.note=note;assert.equal(vatNoteWarning(s),'');
  s.settings.quotePolicy.feeVat.tea.basis='net';assert.ok(vatNoteWarning(restoreState(cleanCatalogueQuote(s))));s.settings.quotePolicy.feeVat.tea.basis='gross';
 }
 for(const note of ['Giá chưa VAT','Đơn giá ko gồm VAT','Không VAT']){s.meta.note=note;assert.ok(vatNoteWarning(s));}
 s.meta.note='Giao hàng sau khi xuất hóa đơn VAT';assert.equal(vatNoteWarning(s),'');
 for(const note of ['VAT tính theo quy định riêng','Giá đã gồm VAT nhưng chưa gồm thuế','Giá chưa bao gồm thuế giá trị gia tăng']){
  s.meta.note=note;assert.ok(vatNoteWarning(s));
 }
 for(const v of Object.values(s.settings.quotePolicy.feeVat))v.basis='net';
 s.meta.note='Đơn giá trên KHÔNG BAO GỒM THUẾ';assert.equal(vatNoteWarning(s),'');
 s.meta.note='Không thuế';assert.ok(vatNoteWarning(s));
 for(const note of ['Giao vật tư tại kho thuê','Giá đã bao gồm thuế VAT, chi phí in ấn và chi phí vận chuyển.']){
  s.meta.note=note;assert.equal(vatNoteWarning(s),'');assert.equal(s.meta.note,note);
 }
 for(const v of Object.values(s.settings.quotePolicy.feeVat))v.basis='gross';
 const other=structuredClone(s);other.meta.note='Giá chưa VAT';
 const merged=restoreState(cleanCatalogueQuote(mergeQuoteSnapshots([{state:s},{state:other}])));assert.ok(vatNoteWarning(merged));
 delete s.settings.quotePolicy;s.meta.note='Không VAT';assert.ok(vatNoteWarning(s));
});
