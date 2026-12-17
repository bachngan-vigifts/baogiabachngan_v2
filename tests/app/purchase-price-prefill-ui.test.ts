import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {defaultCostDiscount,netPrice,normalize} from '../../src/modules/quotes/domain/quote-math.ts';

const source=readFileSync(new URL('../../trial-ui/purchases.js',import.meta.url),'utf8');
const start=source.indexOf('  async function prefillCosts(');
const end=source.indexOf('\n  }',start)+4;
// Exercise the actual form logic; inject the same exports as its browser module import.
const prefill=source.slice(start,end).replace("await import('./quote-math.js')",'math');
const product=(extra:Record<string,unknown>={})=>({sku:'LINK-1',brand:'Healthycook',name:'Nồi Ceres',taxable:true,taxOut:8,
  prices:[{policyId:'retail',price:1_000_000},{policyId:'vat',price:1_080_000}],...extra});
const line=(extra:Record<string,unknown>={})=>({l:{sku:'LINK-1',price:null,taxRate:null},p:{value:''},dc:{value:'0'},tx:{value:'8'},...extra});
async function fill(rows:any[],products:any[],pref='retail',fail=false){
  const hint={textContent:''},calls:string[]=[];
  const c={math:{defaultCostDiscount,netPrice,normalize},price:new Map(rows.map((r,i)=>[i,r])),hint,
    localStorage:{getItem:()=>pref},api:async(path:string)=>{calls.push(path);if(fail)throw Error('offline');return{products,policies:[{id:'retail',name:'Giá bán lẻ'},{id:'vat',name:'Giá lẻ +VAT'}]};}};
  await runInNewContext(prefill+';prefillCosts(price,hint)',c);
  return{hint:hint.textContent,calls};
}

test('linked Healthycook and existing Healthy Cook share the established 25% rule',async()=>{
  for(const brand of ['Healthycook','HEALTHY COOK','healthy  cook']){
    const row=line();await fill([row],[product({brand})]);
    assert.deepEqual([row.p.value,row.dc.value,row.tx.value],['1000000','25','8']);
  }
  for(const brand of ['Unhealthycook','Healthycookware']){
    const row=line();await fill([row],[product({brand})]);assert.equal(row.dc.value,'0');
  }
  const row=line();await fill([row],[product({brand:'Minh Long',name:'Nồi Healthycook'})]);
  assert.equal(row.dc.value,'25');
  assert.equal(defaultCostDiscount({brand:'Healthy Cook'}),15,'quote cost defaults are independent');
});
test('VAT-inclusive reference is converted once; non-taxable reference stays unchanged',async()=>{
  const row=line();await fill([row],[product({prices:[{policyId:'vat',price:1080000}]})],'vat');assert.equal(row.p.value,'1000000');
  const untaxed=line();await fill([untaxed],[product({taxable:false,prices:[{policyId:'vat',price:1080000}]})],'vat');
  assert.equal(untaxed.p.value,'1080000');assert.equal(untaxed.tx.value,'0');
});
test('saved purchase prices and discounts are not overwritten with catalogue suggestions',async()=>{
  const row=line({l:{sku:'LINK-1',price:900000,taxRate:8},p:{value:'900000'},dc:{value:'0'}});
  let suggested:number|null=null;
  const result=await fill([{...row,suggestDiscount:(value:number|null)=>{suggested=value;}}],[product()]);
  assert.deepEqual(result.calls,['/products?skus=LINK-1']);
  assert.equal(suggested,25);
  assert.deepEqual([row.p.value,row.dc.value],['900000','0']);
});
test('unsaved manual price and nonzero discount survive an in-flight catalogue response',async()=>{
  const row=line({p:{value:'900000'},dc:{value:'5'}});await fill([row],[product()]);
  assert.deepEqual([row.p.value,row.dc.value],['900000','5']);
});
test('missing list price falls back to purchase cost without brand discount; missing both stays blank',async()=>{
  for(const prices of [[],[{policyId:'retail',price:0}]]){
    const row=line({fallbackCost:420000});await fill([row],[product({brand:'Lock&Lock',prices})]);
    assert.equal(row.p.value,'420000');assert.equal(row.dc.value,'0');
  }
  const row=line();await fill([row],[]);assert.equal(row.p.value,'');
});
test('retail default ignores remembered quote policy and wins over purchase cost',async()=>{
 const row=line({fallbackCost:400000});await fill([row],[product()],'vat');assert.equal(row.p.value,'1000000');
});
test('manual zero discount and tax survive delayed suggestions',async()=>{
 const row=line({dc:{value:'0',dataset:{manual:'1'}},tx:{value:'0',dataset:{manual:'1'}}});
 await fill([row],[product()]);assert.equal(row.dc.value,'0');assert.equal(row.tx.value,'0');
});
test('failed catalogue request leaves fields editable and explains manual entry',async()=>{
  const row=line();const result=await fill([row],[],undefined,true);
  assert.equal(row.p.value,'');assert.match(result.hint,/Không lấy được giá niêm yết/);
});

test('saved zero and nonzero discounts are preserved; discounted fallback cannot take another discount',async()=>{
 for(const discount of [0,15,58]){
  const row=line({l:{sku:'LINK-1',price:null,taxRate:null,purchaseDiscount:discount},dc:{value:String(discount)}});
  await fill([row],[product()]);assert.equal(row.dc.value,String(discount));
  const fallback=line({l:{sku:'LINK-1',price:null,purchaseDiscount:discount},dc:{value:String(discount)},fallbackCost:420000});
  const result=await fill([fallback],[product({prices:[]})]);assert.equal(fallback.p.value,discount?'':'420000');assert.equal(fallback.dc.value,String(discount));
  if(discount)assert.match(result.hint,/giá nhập đã trừ CK/);
 }
});
test('inclusive list price requires known sales VAT, never infers it from purchase VAT',async()=>{
 for(const taxable of [true,false])for(const taxOut of [null,undefined,NaN]){
  const row=line();const result=await fill([row],[product({taxable,taxOut,taxIn:8,prices:[{policyId:'vat',price:799000}]})]);
  assert.equal(row.p.value,'');assert.match(result.hint,/chưa xác định VAT/);
 }
 const row=line();await fill([row],[product({prices:[{policyId:'vat',price:799000}]})]);assert.equal(row.p.value,'739815');
});
test('edited fields including cleared price are not filled by late suggestions',async()=>{
 const row=line({p:{value:'',dataset:{manual:'1'}},dc:{value:'7',dataset:{manual:'1'}},tx:{value:'5',dataset:{manual:'1'}}});
 await fill([row],[product()]);assert.deepEqual([row.p.value,row.dc.value,row.tx.value],['','7','5']);
 const fallback=line({dc:{value:'7',dataset:{manual:'1'}},fallbackCost:420000});await fill([fallback],[product({prices:[]})]);assert.equal(fallback.p.value,'');assert.equal(fallback.dc.value,'7');
});

test('saved purchase lines use each SKU’s brand without changing the draft', async()=>{
  const suggestions = new Map<string,number|null>();
  const brands = ['Minh Long','Lys','Lock&Lock','Hoàng Cung','Khác'];
  const products = brands.map((brand,i)=>product({sku:'SKU'+i,brand}));
  const rows = products.map(({sku})=>line({
    l:{sku,price:655500,purchaseDiscount:7}, p:{value:'655500'}, dc:{value:'7'},
    suggestDiscount:(discount:number|null)=>suggestions.set(sku,discount)
  }));
  await fill(rows,products.reverse());
  assert.deepEqual([...suggestions.values()],[25,19,58,27,null]);
  assert.ok(rows.every(row=>row.dc.value==='7' && row.p.value==='655500'));
});
