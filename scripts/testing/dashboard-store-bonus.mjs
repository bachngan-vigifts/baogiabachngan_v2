/** Real local dashboard/router/PGlite: shared store fund and weighted allocation; no external requests. */
import assert from 'node:assert/strict';import {createServer} from 'node:http';import {readFile,mkdir} from 'node:fs/promises';import {fileURLToPath} from 'node:url';
import {setup} from '../../tests/helpers/pos-fixture.ts';
import {eq} from 'drizzle-orm';
import {employees} from '../../src/modules/staff/schema.ts';
import {posRegisters,posShifts} from '../../src/modules/sales/pos-schema.ts';
import {salesOrders} from '../../src/modules/sales/schema.ts';
import {hrSalaryProfiles} from '../../src/modules/hr/schema.ts';
import {storeManagers} from '../../src/modules/store/schema.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright'),month=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Ho_Chi_Minh'}).slice(0,7),f=await setup();
const now=month+'-06T01:00:00Z',path='/hr/team-revenue-sources/'+month;
const [reg]=await f.db.select().from(posRegisters).where(eq(posRegisters.id,f.registerId));
await f.db.insert(posRegisters).values({...reg,id:'ml-bonus',name:'Minh Long kiểm thử'});
assert.equal((await f.call(path,f.mgr,'PUT',{bnRegisterId:'ml-bonus',lockRegisterId:f.registerId,bonusMode:'tiers',reason:'Kiểm thử quỹ thưởng',version:(await f.call(path,f.mgr)).data.version})).status,200);
await f.open(f.mgr);const [shift]=await f.db.select().from(posShifts);
await f.db.insert(posShifts).values({...shift,id:'bonus-shift',registerId:'ml-bonus',memberId:'emp',openKey:'bonus-shift',closedAt:shift.openedAt,countedCash:500000,expectedCash:500000,cashDifference:0,reportSnapshot:'{}'});
await f.db.insert(hrSalaryProfiles).values({memberId:'emp',effectiveMonth:month,payrollGroup:'bn',positionLabel:'CHT',teamBonus:true,updatedBy:'mgr',updatedAt:now});
await f.db.insert(storeManagers).values({registerId:'ml-bonus',memberId:'emp',assignedBy:'mgr',assignedAt:now});
for(const id of ['NVBH A','NVBH B','NVBH C'])await f.db.insert(employees).values({id,name:id,email:id.replaceAll(' ','')+'@test.vn',role:'employee',positionId:'sales-ml',createdAt:now});
await f.db.insert(salesOrders).values({id:'bonus-sale',orderNo:'BONUS-TEST',quoteType:'HRC',customerName:'Khách thử',ownerId:'mgr',createdBy:'mgr',orderDate:month+'-06',status:'confirmed',subtotal:310252962,total:310252962,channel:'pos',shiftId:'bonus-shift',createdAt:now,updatedAt:now});
const root=fileURLToPath(new URL('../../trial-ui/',import.meta.url)),out='/tmp/dashboard-store-bonus';await mkdir(out,{recursive:true});
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost');if(u.pathname.startsWith('/api/staff/')){
 const chunks=[];for await(const c of req)chunks.push(c);const token=req.headers.authorization?.replace(/^Bearer /,'');const r=await f.call(u.pathname.slice(10)+u.search,token?'__Host-bn-session='+token:'',req.method,chunks.length?JSON.parse(Buffer.concat(chunks).toString()):undefined);
 res.writeHead(r.status,{'content-type':'application/json','server-timing':'region;desc="ap-northeast-2"'}).end(JSON.stringify(r.data));return;}
 const p=u.pathname==='/'?'/index.html':u.pathname;let b=await readFile(root+p);if(p.endsWith('.html'))b=Buffer.from(b.toString().replace('<head>','<head><meta name="bn-api" content="/api/staff">'));
 res.setHeader('content-type',p.endsWith('.js')?'text/javascript':p.endsWith('.css')?'text/css':p.endsWith('.ttf')?'font/ttf':'text/html;charset=utf-8');res.end(b);
}catch(e){res.writeHead(404).end(e.message);}}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage']}),user=(await f.call('/me',f.mgr)).data.user;
try{for(const width of [1440,390]){
 const context=await browser.newContext({viewport:{width,height:1100},locale:'vi-VN'});await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
 await context.addInitScript(({user,token})=>{localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));},{user,token:f.mgr.split('=')[1]});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(origin+'/#/dashboard');
 const store=page.locator('.dash-store-one').filter({hasText:'Minh Long kiểm thử'});await store.waitFor();
 const text=await store.innerText();for(const expected of ['Quỹ thưởng cửa hàng','3.102.530','1.034.177','689.451','Quỹ thưởng tại mốc','4,5'])assert.ok(text.includes(expected),expected);
 assert.doesNotMatch(text,/chia đều|Thưởng tối thiểu \/ người/);assert.equal(await store.locator('.dash-store-people tbody tr').count(),5);assert.deepEqual(errors,[]);
 await store.scrollIntoViewIfNeeded();await page.screenshot({path:out+'/dashboard-'+width+'.png'});console.log('PASS '+width+'px: store fund and weighted shares shown on real dashboard/router with synthetic data');await context.close();
}
}finally{await browser.close();server.close();await f.client.close();}
