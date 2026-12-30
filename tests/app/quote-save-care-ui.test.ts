import {quoteSaveSource} from '../helpers/quote-save-source.ts';
import{test}from'node:test';import assert from'node:assert/strict';import{readFileSync}from'node:fs';import{runInNewContext}from'node:vm';
const source=readFileSync(new URL('../../trial-ui/app.js',import.meta.url),'utf8');
const save=quoteSaveSource(source);
function harness(){
 const elements:Record<string,any>={},requests:any[]=[],offers:any[]=[],toasts:string[]=[];
 const el=(key:string)=>elements[key]||=( {textContent:'',hidden:key==='#conflict-banner',disabled:false,valid:true,validationMessage:'Cước không hợp lệ',checkValidity(){return this.valid;},focus(){this.focused=true;},scrollIntoView(){}} );
 const data={quoteNo:'BG-TEST',customerId:'c1',customer:'Khách kiểm thử',rows:[{name:'Ly',price:100,qty:1}]};
 const ctx:any={window:{prompt:()=>''},$:el,$$:()=>[],editorLoadSequence:1,location:{hash:'#/quotes/q1'},editor:{id:'q1',revision:1,base:data,approval:{status:'draft'},dirty:true},
  isManager:()=>true,can:()=>true,collectQuote:()=>data,validateQuote:()=>'',qf:{querySelector:()=>null},
  api:async(p:string,m:string,b:any)=>{requests.push({p,m,b});return{id:'q1',revision:2,data,approvalStatus:'draft'};},
  fillEditor:(id:string,rev:number,doc:any)=>Object.assign(ctx.editor,{id,revision:rev,base:doc,dirty:false}),
  setMobileQuoteStep(){},quoteDeviceDraft:{saved(){}},loadQuotes(){},loadCustomers(){},loadBadges:async()=>{},toast:(m:string)=>toasts.push(m),updateQuoteActions(){},
  initQuoteCarePrompt:()=>({offer:async(saved:any,options:any)=>{offers.push(saved);assert.equal(options.isCurrent(),true);return false;}}),
 };
 runInNewContext(save+'\nglobalThis.saveForTest=saveQuote;',ctx);return{ctx,requests,offers,toasts,el};
}
test('Manual save offers follow-up only after a successful persisted quote; skipping does not undo the save',async()=>{
 const h=harness();assert.equal(await h.ctx.saveForTest({promptCare:true}),true);assert.equal(h.requests.length,1);assert.equal(h.requests[0].p,'/quotes/q1');assert.deepEqual({...h.offers[0]},{id:'q1',revision:2});assert.equal(h.ctx.editor.dirty,false);
});
test('Internal saves and missing care permission do not interrupt the calling workflow',async()=>{
 for(const mode of ['internal','no-permission']){const h=harness();if(mode==='no-permission')h.ctx.can=()=>false;assert.equal(await h.ctx.saveForTest(mode==='internal'?{}:{promptCare:true}),true);assert.equal(h.offers.length,0);}
});
test('Reminder failure never reports a saved quote as failed or opens quote-conflict banner',async()=>{
 const h=harness();h.ctx.initQuoteCarePrompt=()=>({offer:async()=>{throw Object.assign(Error('Care unavailable'),{status:409});}});
 assert.equal(await h.ctx.saveForTest({promptCare:true}),true);assert.equal(h.ctx.editor.revision,2);assert.equal(h.ctx.editor.dirty,false);assert.equal(h.el('#conflict-banner').hidden,true);assert.ok(h.toasts.some(t=>t.includes('Báo giá đã lưu. Chưa mở được lịch')));
});
test('Failed validation/save or response belonging to an abandoned editor never opens a care popup',async()=>{
 for(const mode of ['validation','save','navigation']){const h=harness();if(mode==='validation')h.ctx.validateQuote=()=> 'Thiếu thông tin';if(mode==='save')h.ctx.api=async()=>{throw Error('Save failed');};if(mode==='navigation')h.ctx.api=async()=>{h.ctx.location.hash='#/customers';return{id:'q1',revision:2,data:{quoteNo:'BG-TEST'}};};await h.ctx.saveForTest({promptCare:true});assert.equal(h.offers.length,0,mode);}
});

test('Invalid shipping blocks persistence and care without bypassing the validation guard',async()=>{
 for(const id of ['#ship-rate','#ship-extra']){const h=harness();h.el(id).valid=false;await h.ctx.saveForTest({promptCare:true});assert.equal(h.requests.length,0);assert.equal(h.offers.length,0);assert.equal(h.el(id).focused,true);assert.deepEqual(h.toasts,['Cước không hợp lệ']);}
});

test('all templates ask on save, reject old placeholders, permit blank, preserve literal notes and cancel',async()=>{
 for(const kind of ['HRC','B2B','VIGIFTS','sale'])for(const old of ['Theo thoả thuận.','Theo thỏa thuận.']){
  const h=harness(),source={...h.ctx.editor.base,type:kind==='sale'?'B2B':kind,template:kind,notes:'- Địa chỉ giao hàng: '+old+'\n- Ghi chú riêng: OK'};
  h.ctx.collectQuote=()=>structuredClone(source);
  const answers=[old,'Chưa xác định',''],initial:string[]=[];
  h.ctx.window.prompt=(_:string,v:string)=>{initial.push(v);return answers.shift()??null;};
  await h.ctx.saveForTest();
  assert.deepEqual(initial,['','','']);
  assert.equal(h.requests[0].b.data.notes,'- Địa chỉ giao hàng: \n- Ghi chú riêng: OK');
  await h.ctx.saveForTest();assert.equal(h.requests.length,1);
  h.ctx.window.prompt=()=> 'Khu $&';
  await h.ctx.saveForTest();assert.equal(h.requests[1].b.data.notes,'- Địa chỉ giao hàng: Khu $&\n- Ghi chú riêng: OK');
 }
});

test('PUT sends the resolved order only for Manager and preserves the delivery confirmation',async()=>{
 for(const mode of ['manager','employee','loading','error','unlinked']){
  const h=harness();
  h.ctx.isManager=()=>mode!=='employee';
  Object.assign(h.ctx.editor,{
   document:mode==='unlinked'?null:{id:'order-1'},
   documentLoading:mode==='loading',documentError:mode==='error'
  });
  h.ctx.window.prompt=()=> 'Kho thử';
  assert.equal(await h.ctx.saveForTest({promptCare:true}),true,mode);
  assert.equal(h.requests.length,1);
  const {m,b}=h.requests[0];
  assert.equal(m,'PUT');
  const body=JSON.parse(JSON.stringify(b));
  assert.equal(Object.hasOwn(body,'linkedOrderId'),mode==='manager',mode);
  if(mode==='manager')assert.equal(body.linkedOrderId,'order-1');
  assert.deepEqual(body.deliveryConfirmation,{buyerId:'c1',address:'Kho thử',fromQuotePrompt:true});
  assert.equal(h.offers.length,1);
 }
});
