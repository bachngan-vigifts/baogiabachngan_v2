import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {after,totals,manualLineDescription,lineAmount,money2} from '../../src/modules/quotes/domain/quote-math.ts';
// @ts-ignore browser module
import {canvasDocument} from '../../trial-ui/quote-print-preview.js';
// @ts-ignore browser module
import {original,cleanTemplate,readTemplate,labelCss} from '../../trial-ui/quote-print-editor.js';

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

test('formatting keeps only known differences from the approved look',()=>{
 const data=original('B2B','a4');
 assert.deepEqual(cleanTemplate({...data,styles:{title:{bold:true,align:'center',scale:100},intro:{}}}),data);
 assert.deepEqual(cleanTemplate({...data,styles:{title:{align:'left',scale:120,font:'x'},other:{bold:true}}}).styles,{title:{align:'left',scale:120}});
 for(const styles of [null,[],'x',{title:{scale:500}},{title:{scale:'120'}},{intro:{align:'left;color:red'}},{signer:{bold:'yes'}}])
  assert.throws(()=>cleanTemplate({...data,styles}),JSON.stringify(styles));
 assert.equal(labelCss(null,'title'),'');
 assert.equal(labelCss({...data,color:'#932239',styles:{title:{bold:false,scale:120}}},'title'),'color:#932239;font-weight:400;font-size:21.6pt');
});

const root=new URL('../../trial-ui/',import.meta.url);
const c:any={Uint8Array,ArrayBuffer,TextEncoder,TextDecoder,setTimeout,clearTimeout,Buffer,Intl,QuoteMath:{after,totals,lineAmount,money2,manualLineDescription}};
for(const file of ['pdf-lib.min.js','fontkit.umd.min.js','quote-seller-identity.js','hrc-pdf.js','editable-pdf.js'])runInNewContext(readFileSync(new URL(file,root),'utf8'),c);
const bytes=['TimesNewRoman.ttf','TimesNewRomanBold.ttf'].map(f=>new Uint8Array(readFileSync(new URL('fonts/'+f,root))));
const PNG='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const image={dataUrl:PNG,width:1,height:1};
const quote=(type:string)=>({type,vat:8,quoteNo:'BG-TEST',date:'2026-12-30',customer:'Khách kiểm thử',owner:'Nhân viên thử',ownerPhone:'0900000000',notes:'Thanh toán theo thỏa thuận',
 rows:Array.from({length:12},(_,i)=>({name:'Bộ trà thử '+i,sku:'SP'+i,unit:'Bộ',qty:2,price:100000,discount:5,discountType:'percent',printFee:0}))});

test('the preview draws exactly the text of the exported PDF and locates every editable label',async()=>{
 for(const type of ['HRC','B2B','VIGIFTS'])for(const layout of [null,{...original(type,'a4'),intro:'Lời cảm ơn riêng',styles:{title:{align:'right',bold:false,scale:120},intro:{italic:true,align:'center'},signer:{scale:80}}}]){
  const state=quote(type),images=state.rows.map(()=>image),exported:string[]=[],shown:string[]=[];
  const proto=c.PDFLib.PDFPage.prototype,draw=proto.drawText;
  proto.drawText=function(value:string,options:any){exported.push(value);return draw.call(this,value,options);};
  let pages:number;
  try{pages=(await c.PDFLib.PDFDocument.load(await c.EditableQuotePdf.create({state,images,banner:image,layout,resources:{fonts:bytes}}))).getPageCount();}finally{proto.drawText=draw;}
  const doc=await c.PDFLib.PDFDocument.create();doc.registerFontkit(c.fontkit);
  const fonts={regular:await doc.embedFont(bytes[0],{subset:true}),bold:await doc.embedFont(bytes[1],{subset:true})};
  const context=new Proxy({},{get:(_,k)=>k==='fillText'?(value:string)=>shown.push(value):()=>{},set:()=>true});
  const preview=canvasDocument({fonts,width:620,createCanvas:(width:number,height:number)=>({width,height,getContext:()=>context})});
  const fields:any[]=[];
  await c.EditableQuotePdf.create({state,images,banner:image,layout,preview,onField:(f:any)=>fields.push(f),resources:{fonts:['regular','bold']}});
  assert.equal(preview.pages.length,pages);assert.ok(pages>1);assert.deepEqual(shown,exported);
  assert.deepEqual(fields.map(f=>f.name),['title','intro','lead','signer'],type);
  for(const f of fields)assert.ok(f.x>=0&&f.y>=0&&f.x+f.w<=1&&f.y+f.h<=1&&f.page===(f.name==='signer'?pages-1:0),type+' '+JSON.stringify(f));
 }
});
