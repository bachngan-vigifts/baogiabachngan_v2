import assert from 'node:assert/strict';
import {test} from 'node:test';
// @ts-ignore Browser module.
import {contractProductDescriptions as match} from '../../trial-ui/contract-ui.js';

const a={name:'Bộ trà',sku:'SAME',unit:'Bộ',qty:15,unitPrice:703900};
const b={...a,qty:33,unitPrice:723900};
const first={...a,price:721000,discount:10,printFee:55000,bundleContents:'In 01 vị trí'};
const second={...b,price:721000,discount:10,printFee:75000,bundleContents:'In 02 vị trí'};

test('Draft uses exact identity, quantity and effective unit price regardless of source order',()=>{
 for(const type of ['B2B','VIGIFTS']){
  const result=match([a,b],[second,first],true,new Map(),false,type);
  assert.deepEqual(result.map((r:any)=>r.bundle_contents),[first.bundleContents,second.bundleContents]);
 }
 assert.throws(()=>match([a,b],[second,first],false),/đối chiếu/);
 assert.throws(()=>match([a,b],[second,first],true,new Map(),false,'HRC'),/đối chiếu/);
});

test('Ambiguous rows cannot take an already resolved source, including during signing',()=>{
 const c={...b},third={...second,bundleContents:'In khác'};
 const resolve=(choices:Map<object,object>)=>match([a,b,c],[third,first,second],true,choices,true,'B2B');
 assert.throws(()=>resolve(new Map()),(e:any)=>{
  assert.deepEqual(e.noteConflict.peers,[b,c]);
  assert.deepEqual(e.noteConflict.candidates,[third,second]);
  return true;
 });
 for(const duplicate of [first,third])assert.throws(()=>resolve(new Map([[b,third],[c,duplicate]])),/đối chiếu/);
 assert.deepEqual(resolve(new Map([[b,third],[c,second]])).map((r:any)=>r.bundle_contents),
  [first.bundleContents,third.bundleContents,second.bundleContents]);
});

test('Never infer a renamed line, changed price or changed quantity by elimination',()=>{
 for(const change of [{name:'Khác'},{unitPrice:703901},{qty:16}]){
  assert.throws(()=>match([{...a,...change},b],[first,second],true,new Map(),false,'B2B'),/đối chiếu/);
 }
});
