import assert from 'node:assert/strict';
import test from 'node:test';
// @ts-ignore browser module
import {original,cleanTemplate,readTemplate} from '../../trial-ui/quote-print-editor.js';

test('template defaults and overrides only contain print labels, never business data',()=>{
 for(const type of ['HRC','B2B','VIGIFTS'])for(const format of ['a4','quick','sale']){
  const data=original(type,format);
  assert.deepEqual(cleanTemplate({...data,notes:'private',total:0,rows:[],customer:'private'}),data);
  assert.deepEqual(cleanTemplate({...data,lead:'',intro:''}).intro,'');
 }
});
test('reject unsafe or invalid browser overrides',()=>{
 const data=original('B2B','a4');
 for(const value of [{title:' '},{signer:''},{color:['#932239']},{intro:'<img onerror=x>'},{title:'a'.repeat(41)},{color:'red;background:url(x)'}]){
  assert.throws(()=>cleanTemplate({...data,...value}));
 }
});
test('separate user, quote type and export mode, default on unavailable storage',()=>{
 const template={...original('HRC','a4'),title:'Báo giá mới'};
 const prev=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 try{
  let key='';
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem(k:string){
   key ||= k;
   return k===key?JSON.stringify(template):'broken';
  }}});
  assert.deepEqual(readTemplate('u','HRC','a4'),template);
  assert.equal(readTemplate('v','HRC','a4'),null);
  assert.equal(readTemplate('u','B2B','a4'),null);
  assert.equal(readTemplate('u','HRC','sale'),null);
  assert.equal(readTemplate('u','HRC','quick'),null);
  Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){throw Error('blocked');}});
  assert.equal(readTemplate('u','HRC','a4'),null);
 }finally{if(prev)Object.defineProperty(globalThis,'localStorage',prev);else Reflect.deleteProperty(globalThis,'localStorage');}
});

test('Sale and standard quotes never read each other’s A4, quick or Sale PDF settings',()=>{
 const prev=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 const seen=new Set<string>();
 try{
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem(k:string){
    seen.add(k);
    return k.startsWith('bn-quote-print-v1/')?JSON.stringify(original('B2B','quick')):null;
  }}});
  for(const doc of [undefined,'sale']) for(const type of ['B2B','VIGIFTS','HRC'])
   for(const output of ['quick','sale','a4'])for(const manager of ['first','second'])
    assert.equal(readTemplate(manager,type,output,doc),null);
  assert.equal(seen.size,36);
 }finally{if(prev)Object.defineProperty(globalThis,'localStorage',prev);else Reflect.deleteProperty(globalThis,'localStorage');}
});
