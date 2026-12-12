/** Synthetic bank data + real CRM router; every browser request outside localhost is blocked. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {setupSepay} from '../../tests/helpers/sepay-fixture.ts';
import {customerPayments,salesContracts} from '../../src/modules/sales/schema.ts';
import {posRegisters,webStoreOrders} from '../../src/modules/sales/pos-schema.ts';
import {warehouses} from '../../src/modules/catalog/schema.ts';
import {employees,positionPermissions} from '../../src/modules/staff/schema.ts';
import {eq} from 'drizzle-orm';
import {vietnamDate} from '../../src/modules/sales/domain/sales.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const root=fileURLToPath(new URL('../../trial-ui/',import.meta.url));
const f=await setupSepay(), day=vietnamDate().iso;
const server=createServer(async(req,res)=>{try{
 const u=new URL(req.url,'http://local');
 if(u.pathname.startsWith('/api/staff/')){
  const chunks=[];for await(const c of req)chunks.push(c);const path=u.pathname.slice('/api/staff'.length)+u.search,token=req.headers.authorization?.replace(/^Bearer /,'');
  const result=await f.call(path,token?'__Host-bn-session='+token:'',req.method,chunks.length?JSON.parse(Buffer.concat(chunks).toString()):undefined);
  res.writeHead(result.status,{'content-type':'application/json','cache-control':'no-store','server-timing':'region;desc="ap-northeast-2"'}).end(JSON.stringify(result.data));return;
 }
 const path=u.pathname==='/'?'/index.html':u.pathname;
 let body=await readFile(root+path);if(path==='/index.html')body=Buffer.from(body.toString().replace('<head>','<head><meta name="bn-api" content="/api/staff">'));
 res.writeHead(200,{'cache-control':'no-store','content-type':path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.ttf')?'font/ttf':'text/html;charset=utf-8'}).end(body);
}catch(e){res.writeHead(500).end(e.message);}}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});

try {
 const [reg]=await f.db.select().from(posRegisters).where(eq(posRegisters.id,f.registerId));
 await f.db.insert(warehouses).values({id:'scope-ml',name:'Showroom Minh Long',kind:'stock'});
 await f.db.insert(posRegisters).values({...reg,id:'scope-other',warehouseId:'scope-ml',name:'Minh Long',bankAccount:'654321'});
 await f.db.update(employees).set({positionId:'sales-ml'}).where(eq(employees.id,'emp'));
 await f.db.insert(positionPermissions).values(['page.sepay','sepay.reconcile-incoming'].map(permission=>({positionId:'sales-ml',permission}))).onConflictDoNothing();
 for(const [no,legalEntity,warehouseId] of [['SAME','BN','pos-wh'],['FOREIGN','VG','pos-wh'],['OTHER','BN','scope-ml'],['MISSING','BN',null],['ADVANCE','BN','pos-wh'],['CANCELLED','BN','pos-wh']]){
   const status = no==='CANCELLED' ? 'cancelled' : ['SAME','ADVANCE'].includes(no) ? 'draft' : 'confirmed';
   const o=await f.order(no,{warehouseId,status,total:no==='SAME'?160000:100000});
   if(no==='SAME') await f.db.insert(customerPayments).values({id:crypto.randomUUID(),orderId:o.id,amount:60000,method:'transfer',paidAt:f.stamp,createdBy:'mgr',createdAt:f.stamp});
   await f.db.insert(salesContracts).values({id:crypto.randomUUID(),orderId:o.id,contractNo:no,legalEntity,status:no==='ADVANCE'?'draft':'signed',createdAt:f.stamp,updatedAt:f.stamp,createdBy:'mgr'});
 }
 const shift=await f.open(f.mgr);
 for(const status of ['draft','cancelled','confirmed'])
   await f.order('POS-'+status,{channel:'pos',status,shiftId:shift.id});
 const unpaid=JSON.stringify({version:1,coupons:[],fees:[],shipping:[],payment:{paidAt:null}});
 const seedWeb=async(no,extra={})=>{
   await f.db.insert(webStoreOrders).values({id:no,source:'lock',externalId:no,orderNo:no,registerId:f.registerId,
     status:'processing',total:100000,currency:'VND',orderedAt:f.stamp,updatedAt:f.stamp,financialSnapshot:unpaid,...extra});
 };
 await seedWeb('WEB-OK');
 await seedWeb('WEB-USD',{currency:'USD'});
 await seedWeb('WEB-NO-CODE',{orderNo:''});
 await seedWeb('WEB-NO-SOURCE-ID',{externalId:''});
 await seedWeb('WEB-NO-EVIDENCE',{financialSnapshot:''});
 await seedWeb('WEB-OTHER-STORE',{registerId:'scope-other'});
 for(const status of ['cancelled','failed','refunded','trash','lnl-returning','lnl-returned'])
   await seedWeb('WEB-'+status,{status:'wc-'+status,ghnStatus:'delivered'});
 await seedWeb('WEB-GHN-RETURN',{ghnStatus:'returned'});
 await seedWeb('WEB-GHN-LOST',{ghnStatus:'lost'});
 for(const delta of [-10000,-9999,9999,10000]) await seedWeb('WEB-DIFF-'+delta,{total:100000+delta});
 await f.incoming('Tien kiem thu',100000,{transactionDate:day+' 10:00:00'});
 for(const width of [1440,390]){
   for(const scenario of ['unique','shared','unknown','narrow']){
     await f.db.update(posRegisters).set({bankAccount:scenario==='shared'?'123456':'654321'}).where(eq(posRegisters.id,'scope-other'));
     await f.db.update(posRegisters).set({bankAccountName:scenario==='unknown'?'':'BACH NGAN'}).where(eq(posRegisters.id,f.registerId));
     const cookie=scenario==='narrow'?f.emp:f.mgr;
     const user=(await f.call('/me',cookie)).data.user;
     const ctx=await browser.newContext({viewport:{width,height:900}});
     await ctx.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
     await ctx.addInitScript(({token,user})=>{localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));},{token:cookie.split('=')[1],user});
     const p=await ctx.newPage();
     await p.goto(origin+'/#/sepay?from='+day+'&to='+day+'&status=all&entity='+(scenario==='unknown'?'unassigned':'bach-ngan'));
     await p.locator('[data-open]').first().click();
     const panel=p.locator('[data-debt-results]');
     if(scenario==='unique'){
       await panel.locator('[data-choose]').first().waitFor();
       const labels=await panel.locator('button b').allTextContents();
       assert.deepEqual(labels.slice(0,3).sort(),['POS-confirmed','SAME','WEB-OK']);
       assert.deepEqual(labels.slice(3).sort(),['WEB-DIFF--9999','WEB-DIFF-9999']);
     }else{
       await panel.getByText(/Chưa xác định/).waitFor();
       assert.equal(await panel.locator('[data-choose]').count(),0);
     }
     if(scenario==='unique'){
       await p.locator('[name=orderQuery]').fill('WEB-USD');
       await p.locator('[data-order-results]').getByText('WEB-USD',{exact:true}).waitFor();
     }
     await p.locator('[name=orderQuery]').fill('ADVANCE');
     await p.locator('[data-order-results]').locator('button[data-choose]').filter({hasText:'ADVANCE'}).waitFor();
     await ctx.close();console.log(width,scenario,'ok');
   }
 }
}finally{await browser.close();server.close();}
