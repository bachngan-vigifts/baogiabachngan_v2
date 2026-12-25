import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {orderNotesFromQuote,orderDeliveryAddress,syncOrderDeliveryNotes,orderRecipient} from '../../src/modules/sales/domain/order-notes.ts';

const src=readFileSync(new URL('../../trial-ui/order-create.js',import.meta.url),'utf8').replace(/^import .*;\n/,'').replace('export function initOrderCreate','globalThis.initOrderCreate = function');
function fixture(staff:boolean){
 const fields=Object.fromEntries(['orderNo','customerName','orderDate','deliveryDate','deliveryAddress','receiverName','receiverPhone','note','pushSapo'].map(k=>[k,{value:'',dataset:{},addEventListener(){}}]));
 let submitHandler:Function,closeHandler:Function;
 const panel={disabled:false,setAttribute(){},removeAttribute(){},querySelector(){return null}};
 const form={elements:fields,querySelector:(s:string)=>s==='fieldset.sapo-push-choice'?panel:null,reset(){for(const f of Object.values(fields))f.value='';fields.pushSapo!.value='yes'},reportValidity:()=>true,addEventListener(_k:string,f:Function){submitHandler=f}};
 const dialog={open:false,showModal(){this.open=true},close(){this.open=false;closeHandler?.()},addEventListener(_k:string,f:Function){closeHandler=f}};
 const submit={disabled:false,className:''},send={disabled:false,hidden:false};
 const elems:Record<string,any>={'#order-create-dialog':dialog,'#order-create-form':form,'#order-create-submit':submit,'#order-create-send':send,'#order-create-status':{},'#order-create-error':{},'#order-create-quote':{}};
 let configReady:()=>void=()=>{},sapoCalls=0;
 const posts:any[]=[];
 const ctx:any={orderNotesFromQuote,orderDeliveryAddress,syncOrderDeliveryNotes,orderRecipient};runInNewContext(src,ctx);
 const ui=ctx.initOrderCreate({$: (id:string)=>elems[id],todayIso:()=> '2026-12-25',canSubmitForApproval:()=>staff,confirmBox:async()=>true,
  chooseSapo:async()=>{sapoCalls++;throw Error('Sale must not call Sapo')},
  api:async(p:string)=>{if(p==='/orders/create-config'){await new Promise<void>(r=>configReady=r);return {version:2,noteMaxLength:20000,recipientFields:true}}
   if(p.startsWith('/orders/next-no'))return {orderNo:'DH_LAB'};
   return {data:{template:'sale',quoteNo:'LAB',customer:'Lab'}};}});
 const choose=()=>ui.choose({quoteId:'q'},async(body:any,location:any,push:boolean)=>{posts.push({body,location,push});return {id:'draft'}});
 return {choose,fields,submit,send,panel,posts,finish:()=>configReady(),sapoCalls:()=>sapoCalls,submitForm:(button:any)=>submitHandler({preventDefault(){},submitter:button})};
}
for(const mode of ['staff-send','staff-draft','manager']){
 test('Sale + gửi duyệt: '+mode+' giữ Có/Không và không gọi Sapo',async()=>{
  const f=fixture(mode!=='manager'),pending=f.choose();
  assert.equal(f.submit.disabled,true);assert.equal(f.send.disabled,true);assert.equal(f.panel.disabled,true);
  await f.submitForm(f.send);assert.equal(f.posts.length,0);
  f.finish();await new Promise(r=>setImmediate(r));
  assert.equal(f.submit.disabled,false);assert.equal(f.send.disabled,false);assert.equal(f.panel.disabled,false);
  assert.equal(f.send.hidden,mode==='manager');assert.equal(f.fields.pushSapo!.value,'no');
  f.fields.pushSapo!.value=mode==='staff-draft'?'no':'yes';
  await f.submitForm(mode==='staff-send'||mode==='manager'?f.send:f.submit);
  const result=await pending;
  assert.equal(result.id,'draft');assert.equal(result.submitNow,mode==='staff-send');
  assert.equal(f.posts.length,1);assert.equal(f.posts[0].body.saleChoiceOnly,true);
  assert.equal(f.posts[0].push,mode!=='staff-draft');assert.equal(f.posts[0].location,null);assert.equal(f.sapoCalls(),0);
 });
}
