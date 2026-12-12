import {test} from 'node:test';
import assert from 'node:assert/strict';

// Minimal browser stubs: the publish queue logic does not render anything in these tests.
const el=():Record<string,unknown>=>({className:'',append(){},addEventListener(){},querySelector:()=>null,querySelectorAll:()=>[],classList:{add(){},remove(){},toggle(){}},style:{},dataset:{},close(){},showModal(){},remove(){}});
const g=globalThis as Record<string,unknown>;
g.document??={createElement:el,body:el(),addEventListener(){},querySelector:()=>null};
g.window??={addEventListener(){}};
g.Image??=class{};
g.localStorage??={getItem:()=>null,setItem(){}};
const realInterval=globalThis.setInterval;

async function setup(serverErrors:(ids:string[])=>{clientId:string;error:string}[],down=false){
 // @ts-expect-error Browser module.
 const {createSharedLibrary}=await import('../../trial-ui/catalogue/shared-library.js');
 const calls:{path:string;method:string;ids?:string[]}[]=[],queue=new Map<string,unknown>();
 const products=[{id:'p-deleted',name:'Đã xoá',brand:'Lock',category:'Hộp',regular:1000,sharedId:'',sharedPendingFor:''},{id:'p-ok',name:'Mới',brand:'Lock',category:'Hộp',regular:2000,sharedId:'',sharedPendingFor:''}];
 const api=async(path:string,method='GET',body?:{products:{clientId:string}[]})=>{
  const ids=body?.products?.map(p=>p.clientId);calls.push({path,method,ids});
  if(method==='POST'){if(down)throw Error('CRM 503');const errors=serverErrors(ids!);return{products:ids!.filter(id=>!errors.some(e=>e.clientId===id)).map((clientId,i)=>({clientId,id:String(i).repeat(64),revision:1,product:{}})),errors};}
  return{memberId:'emp',products:[],total:0,offset:0,limit:60,facets:{}};
 };
 globalThis.setInterval=(()=>0) as unknown as typeof setInterval;
 const lib=createSharedLibrary({api,identity:()=> 'token-1234567890abcdef',getProducts:()=>products,getSelected:()=>[],priceOf:()=>1000,getPricing:()=>({lockDiscount:0,minhDiscount:0,fee:0}),
  onPick(){},onPickMany(){},onPublished:(row:{clientId:string;id:string})=>{const p=products.find(p=>p.id===row.clientId);if(p){p.sharedId=row.id;p.sharedPendingFor='';}},
  pin:(id:string,owner:string)=>{const p=products.find(p=>p.id===id);if(p)p.sharedPendingFor=owner;},
  pending:async()=>[...queue.values()],savePending:async(_o:string,id:string,v:unknown)=>{queue.set(id,v);},removePending:async(_o:string,id:string)=>{queue.delete(id);},
  getBulkPending:async()=>[],putBulkPending:async()=>{},toast(){}});
 globalThis.setInterval=realInterval;
 return{lib,calls,queue,products};
}
const posts=(calls:{method:string}[])=>calls.filter(c=>c.method==='POST').length;
const wait=(ms:number)=>new Promise(r=>setTimeout(r,ms));

test('a server-rejected product is not resent on every local save',async()=>{
 const {lib,calls,queue,products}=await setup(()=>[{clientId:'p-deleted',error:'Mã đã xoá khỏi thư viện.'}]);
 await lib.bootstrap();
 assert.equal(posts(calls),1,'first publish sends both products once');
 assert.equal(products.find(p=>p.id==='p-ok')!.sharedId.length,64);
 assert.equal(queue.size,0,'rejected item leaves the persistent queue');
 assert.match(lib.getStatus().error,/Làm mới/);
 for(let i=0;i<20;i++)lib.schedulePublish();
 await wait(700);
 assert.equal(posts(calls),1,'edits after the rejection make no further CRM calls');
});

test('a failed send backs off instead of retrying on each edit',async()=>{
 const {lib,calls,queue}=await setup(()=>[],true);
 await lib.bootstrap();
 assert.equal(posts(calls),1);assert.match(lib.getStatus().error,/Chưa lưu dùng chung/);assert.equal(queue.size,2,'a failed send keeps both products queued for a later retry');
 for(let i=0;i<20;i++)lib.schedulePublish();
 await wait(700);
 assert.equal(posts(calls),1,'retry waits for the back-off or Làm mới');
});

test('nothing unshared means local saves never call CRM',async()=>{
 const {lib,calls,products}=await setup(()=>[]);
 for(const p of products)p.sharedId='x'.repeat(64);
 for(let i=0;i<20;i++)lib.schedulePublish();
 await wait(700);
 assert.equal(calls.length,0);
});
