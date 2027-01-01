/**
 * Test hành vi Đợt 1 khung app điện thoại (PR #1158), 7 điểm anh Thái yêu cầu. Router thật + PGlite mới (dữ liệu mẫu),
 * không gọi production; mọi request ngoài localhost bị chặn.
 *  BROWSERS=chromium,webkit  (webkit chạy như iPhone 13)   UI_SOURCE=<trial-ui khác để đo "trước">
 *  OUT=<file json kết quả>  BASELINE=<json của lần chạy trên main để so chiều cao thẻ>  PERF_ORDERS=500 (chỉ chạy đo hiệu năng)
 *  PLAYWRIGHT_MODULE, CHROMIUM_PATH, CHROMIUM_ARGS như các script kiểm khác.
 * Thoát mã 1 nếu có điều kiện không đạt (trừ khi chỉ đo hiệu năng / đo "trước").
 */
const perfOrders=Number(process.env.PERF_ORDERS||0);
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {setup} from '../../tests/helpers/pos-fixture.ts';
import {customers} from '../../src/modules/customers/schema.ts';
import {approveFixtureOrder} from '../../tests/helpers/approval-cost-fixture.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=process.env.UI_SOURCE||fileURLToPath(new URL('../../trial-ui/',import.meta.url));
const phase=process.env.AUDIT_PHASE||'after',strict=process.env.AUDIT_STRICT==='1';
const f=await setup(),ok=(r,status=200)=>{assert.equal(r.status,status,JSON.stringify(r.data));return r.data;};
const customerId='shell-customer',emptyCustomerId='shell-customer-empty';
await f.db.insert(customers).values([
 {id:customerId,name:'CÔNG TY TNHH THƯƠNG MẠI DỊCH VỤ QUÀ TẶNG PHƯỚC ĐỨC MIỀN NAM',contact:'Anh Minh',phone:'0903123218',email:'minh@example.invalid',address:'12 Nguyễn Huệ, Cần Thơ',taxCode:'0101234567',customerCode:'BN-CUZN04196',search:'phuoc duc anh minh',sourceVersion:0,syncedAt:''},
 {id:emptyCustomerId,name:'Chị Lan',contact:'',phone:'',email:'',address:'',taxCode:'',customerCode:'',search:'chi lan',sourceVersion:0,syncedAt:''},
]);
async function quote(no,who=f.mgr){return ok(await f.call('/quotes',who,'POST',{type:'HRC',quoteNo:no,date:'2026-12-30',customer:'CÔNG TY TNHH THƯƠNG MẠI DỊCH VỤ QUÀ TẶNG PHƯỚC ĐỨC MIỀN NAM',customerId,contact:'Anh Minh',phone:'0903123218',vat:8,rows:[{sku:'00123',name:'Bộ trà Hoàng Cung 0.65L men trắng chỉ vàng',unit:'Bộ',qty:2,price:185000,taxRate:8},{sku:'LY-X',name:'Khăn lụa Hoàng Cung',unit:'Cái',qty:1,price:85000,taxRate:8}]}),201);}
const draftQuote=await quote('HRC_BG_DRAFT_30122026',f.emp);
const q=await quote('HRC_BG_001_30122026');ok(await f.call('/quotes/'+q.id+'/approve',f.mgr,'POST',{revision:1}));
const contract=ok(await f.call('/contracts',f.mgr,'POST',{quoteId:q.id,legalEntity:'BN',depositRate:30}),201);
const oq=await quote('HRC_BG_002_30122026');ok(await f.call('/quotes/'+oq.id+'/approve',f.mgr,'POST',{revision:1}));
const order=ok(await f.call('/orders',f.mgr,'POST',{quoteId:oq.id}),201);
// Đơn đã duyệt → có dòng Công nợ để đo chiều cao thẻ.
await approveFixtureOrder(f,'/orders/'+order.id+'/status',f.mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true});
ok(await f.call('/tasks',f.mgr,'POST',{title:'Gọi xác nhận đơn cho Anh Minh',assigneeId:'mgr',dueDate:'2026-12-31'}),201);
const user=ok(await f.call('/me',f.mgr)).user,token=f.mgr.split('=')[1];
const writes=[];
const server=createServer(async(req,res)=>{try{
 const u=new URL(req.url,'http://localhost'),path=u.pathname;
 if(path.startsWith('/api/staff/')){
  const route=u.pathname.slice('/api/staff'.length)+u.search;
  let body;const chunks=[];for await(const chunk of req)chunks.push(chunk);if(chunks.length)body=JSON.parse(Buffer.concat(chunks).toString());
  if(req.method!=='GET')writes.push({path:route,method:req.method,at:Date.now()});
  const auth=req.headers.authorization?.replace(/^Bearer /,'')||'',r=await f.call(route,auth?'__Host-bn-session='+auth:'',req.method,body);
  // Đo hiệu năng: nhân danh sách Đơn hàng thành PERF_ORDERS thẻ (chỉ dữ liệu trả về trình duyệt, không ghi DB).
  if(perfOrders&&req.method==='GET'&&route.startsWith('/orders?')&&Array.isArray(r.data?.orders)&&r.data.orders.length){const base=r.data.orders;r.data.orders=Array.from({length:perfOrders},(_,k)=>({...base[k%base.length],id:base[k%base.length].id+'-p'+k,orderNo:'DH_'+String(k+1).padStart(4,'0')}));r.data.total=perfOrders;}
  const data={...r.data};if(r.cookie)data.sessionToken=r.cookie.split('=')[1];if(route==='/logout')data.sessionToken='';
  res.writeHead(r.status,{'content-type':'application/json'}).end(JSON.stringify(data));return;
 }
 res.setHeader('Content-Type',path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.ttf')?'font/ttf':path.endsWith('.svg')?'image/svg+xml':'text/html;charset=utf-8');
 let data=await readFile(root+(path==='/'?'index.html':path));
 if(path==='/'||path==='/index.html')data=Buffer.from(data.toString().replace('<head>','<head><meta name="bn-api" content="/api/staff">'));
 res.end(data);
}catch(e){res.writeHead(e.code==='ENOENT'?404:500).end(String(e.message));}}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const origin='http://127.0.0.1:'+server.address().port;


const profSummary=prof=>{const byId=new Map(prof.nodes.map(n=>[n.id,n]));const parent=new Map();for(const n of prof.nodes)for(const c of n.children||[])parent.set(c,n.id);
 const file=u=>(u||'').split('/').pop().split('?')[0]||'(native)';const self={};const inShell=new Map();
 const has=id=>{if(inShell.has(id))return inShell.get(id);let x=id,r=false;while(x!=null){if(file(byId.get(x).callFrame.url)==='app-shell.js'){r=true;break;}x=parent.get(x);}inShell.set(id,r);return r;};
 let run=0,maxRun=0,t=0;for(let i=0;i<prof.samples.length;i++){const d=(prof.timeDeltas[i+1]??0)/1000;const n=byId.get(prof.samples[i]);const f=file(n.callFrame.url);self[f]=(self[f]||0)+d;if(has(n.id)){run+=d;maxRun=Math.max(maxRun,run);}else run=0;t+=d;}
 const top=Object.entries(self).filter(([k])=>/\.js$/.test(k)).sort((a,b)=>b[1]-a[1]).slice(0,6).map(([k,v])=>[k,Math.round(v)]);
 return {appShellMs:Math.round(self['app-shell.js']||0),appShellTotalMs:Math.round(prof.samples.reduce((a,id,i)=>a+(has(id)?(prof.timeDeltas[i+1]??0)/1000:0),0)),appShellLongestMs:Math.round(maxRun),top};};
const pw=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const names=(process.env.BROWSERS||'chromium').split(',');
const out=process.env.OUT||'/tmp/app-shell-behavior.json';
const baseline=process.env.BASELINE?JSON.parse(await readFile(process.env.BASELINE,'utf8')):null;
const result={source:root,checks:[],metrics:{}};
const check=(name,pass,detail)=>{result.checks.push({name,pass:!!pass,detail});console.log((pass?'ĐẠT ':'KHÔNG ĐẠT ')+name+(detail!==undefined?' · '+JSON.stringify(detail):''));};
async function launch(name){
 if(name==='chromium')return pw.chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:(process.env.CHROMIUM_ARGS||'').split(' ').filter(Boolean)}:{});
 return pw[name].launch();
}
async function session(browser,name,{width=390,height=844}={}){
 const device=name==='webkit'?pw.devices['iPhone 13']:{viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:2};
 const context=await browser.newContext({...device,...(name==='webkit'?{}:{viewport:{width,height}}),locale:'vi-VN'});
 await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
 await context.addInitScript(({token,user})=>{localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));},{token,user});
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(origin+'/index.html#/home');await page.locator('#workspace').waitFor({state:'visible'});await page.waitForTimeout(700);
 return {context,page,errors};
}
async function open(page,hash,wait=900){await page.evaluate(h=>{location.hash=h;},hash);await page.waitForTimeout(wait);await page.waitForLoadState('networkidle').catch(()=>{});await page.waitForTimeout(250);}
const shotDir=process.env.SHOT_DIR||'';
if(shotDir)await mkdir(shotDir,{recursive:true});
try{
 for(const name of names){
  const browser=await launch(name);
  try{
   if(perfOrders){
    if(name!=='chromium')continue;
    // 7. Hiệu năng: 500 thẻ Đơn hàng, 390px, CPU chậm 4 lần.
    const {context,page}=await session(browser,name);
    const cdp=await context.newCDPSession(page);await cdp.send('Performance.enable');await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
    await page.evaluate(()=>{window.__long=[];new PerformanceObserver(l=>{for(const e of l.getEntries())window.__long.push(Math.round(e.duration));}).observe({type:'longtask',buffered:true});});
    const metrics=async()=>Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.filter(m=>['ScriptDuration','LayoutCount','RecalcStyleCount','LayoutDuration','TaskDuration'].includes(m.name)).map(m=>[m.name,m.value]));
    const diff=(a,b)=>Object.fromEntries(Object.keys(b).map(k=>[k,Math.round((b[k]-a[k])*(k.endsWith('Duration')?1000:1))]));
    await cdp.send('Profiler.enable');await cdp.send('Profiler.setSamplingInterval',{interval:500});await cdp.send('Profiler.start');let m0=await metrics();await open(page,'#/orders',2500);await page.waitForFunction(n=>document.querySelectorAll('#orders-list > tr').length>=n,perfOrders,{timeout:180000,polling:500}).catch(async()=>console.log('rows',await page.locator('#orders-list > tr').count()));await page.waitForTimeout(1500);let m1=await metrics();const profLoad=profSummary((await cdp.send('Profiler.stop')).profile);await cdp.send('Profiler.start');
    const load=diff(m0,m1),longLoad=await page.evaluate(()=>window.__long.splice(0));
    await page.locator('#orders-search').fill('DH_01');await page.waitForTimeout(3000);const m2=await metrics();
    const filter=diff(m1,m2),longFilter=await page.evaluate(()=>window.__long.splice(0));
    const profFilter=profSummary((await cdp.send('Profiler.stop')).profile);
    result.metrics.perf={profLoad,profFilter,cards:await page.locator('#orders-list > tr').count(),load,longLoad,filter,longFilter};
    console.log(JSON.stringify(result.metrics.perf));
    await context.close();continue;
   }
   const {context,page,errors}=await session(browser,name);
   const W=await page.evaluate(()=>innerWidth);
   if(name==='chromium'){
    // 2. Chiều cao trung bình một thẻ (390px).
    const cards={};
    for(const [k,hash,sel] of [['orders','#/orders','#orders-list > tr'],['receivables','#/receivables','#receivables-list > tr'],['tasks','#/tasks','#tasks-list .task-row']]){
     await open(page,hash,1200);
     const hs=await page.evaluate(s=>[...document.querySelectorAll(s)].filter(n=>n.getClientRects().length&&!n.querySelector('.skeleton')).map(n=>n.getBoundingClientRect().height),sel);
     cards[k]={n:hs.length,avg:hs.length?Math.round(hs.reduce((a,b)=>a+b,0)/hs.length*10)/10:0};
     if(shotDir)await page.screenshot({path:`${shotDir}/${k}-390.png`});
    }
    result.metrics.cards=cards;
    if(baseline?.metrics?.cards)for(const k of Object.keys(cards)){const b=baseline.metrics.cards[k];check(`2. thẻ ${k}: chiều cao tăng ≤ 4px so với main`,cards[k].n>0&&b?.n>0&&cards[k].avg-b.avg<=4,{main:b,branch:cards[k]});}
    else console.log('cards',JSON.stringify(cards));
    // 1. Liên kết: hai liên kết liền nhau không chồng vùng bấm; liên kết đứng riêng cao ≥ 44.
    for(const hash of ['#/customers/'+customerId,'#/orders/'+order.id,'#/finance','#/receivables','#/tasks','#/contracts']){
     await open(page,hash,1200);
     const r=await page.evaluate(()=>{
      const view=[...document.querySelectorAll('main>.view')].find(v=>!v.hidden);const bad=[],standalone=[];
      for(const a of view?.querySelectorAll('a[href]')||[]){
       if(!a.getClientRects().length||a.closest('[hidden]'))continue;
       for(const rect of a.getClientRects()){
        const x=rect.left+Math.min(rect.width/2,20);if(x<0||x>innerWidth)continue;
        for(const y of [rect.top+0.5,rect.bottom-0.5]){if(y<0||y>innerHeight)continue;const e=document.elementFromPoint(x,y);const link=e?.closest('a[href]');if(link&&link!==a&&!a.contains(link))bad.push(a.textContent.trim().slice(0,24)+' × '+link.textContent.trim().slice(0,24));}
        // Điểm ngay trên / dưới ranh giới chữ của liên kết (±2px) không được rơi vào liên kết khác ở dòng kề.
       }
       if(a.matches('dd > a:only-child, .fn-explain ~ a'))standalone.push({t:a.textContent.trim().slice(0,24),h:Math.round(a.getBoundingClientRect().height)});
      }
      return {bad,standalone};
     });
     check('1. '+hash.split('/')[1]+': không có hai liên kết chồng vùng bấm',!r.bad.length,r.bad.slice(0,5));
     if(r.standalone.length)check('1. '+hash.split('/')[1]+': liên kết đứng riêng cao ≥ 44',r.standalone.every(s=>s.h>=44),r.standalone);
     if(shotDir&&/customers|orders/.test(hash))await page.screenshot({path:`${shotDir}/${hash.split('/')[1]}-detail-390.png`});
    }
    // 2. Header giữ như PR #1156.
    await open(page,'#/orders',900);
    check('2. header không áp quy tắc mới (cao như main)',!baseline||baseline.metrics.header===undefined||Math.abs((await page.evaluate(()=>document.querySelector('.topbar').getBoundingClientRect().height))-baseline.metrics.header)<1);
    result.metrics.header=await page.evaluate(()=>document.querySelector('.topbar').getBoundingClientRect().height);
   }
   // 4. Ô ngày: cùng một giá trị hiện đúng, không đè chữ, value yyyy-mm-dd, FormData đúng; setAttribute('value') vẽ lại.
   await open(page,'#/quotes/new',1500);
   const d=await page.evaluate(async()=>{
    const form=document.createElement('form');form.id='date-probe';form.innerHTML='<label>Ngày<input type="date" name="d"></label><label>Tháng<input type="month" name="m"></label>';
    document.querySelector('#view-editor')?.prepend(form);await new Promise(r=>setTimeout(r,700));
    const [date,month]=form.querySelectorAll('input');date.value='2027-01-03';month.value='2027-01';await new Promise(r=>setTimeout(r,80));
    const s=getComputedStyle(date);const fd=new FormData(form);
    const first={face:date.dataset.crmDateFace||null,monthFace:month.dataset.crmDateFace||null,value:date.value,fd:fd.get('d'),fdMonth:fd.get('m'),fill:s.webkitTextFillColor,faceFont:date.dataset.crmDateKey||''};
    const fresh=document.createElement('input');fresh.type='date';fresh.name='x';form.append(fresh);await new Promise(r=>setTimeout(r,700));
    fresh.setAttribute('value','2027-02-15');await new Promise(r=>setTimeout(r,700));
    date.scrollIntoView({block:'center'});await new Promise(r=>setTimeout(r,100));
    const e=document.elementFromPoint(date.getBoundingClientRect().left+date.getBoundingClientRect().width/2,date.getBoundingClientRect().top+date.getBoundingClientRect().height/2);
    const out={...first,attrFace:fresh.dataset.crmDateFace||null,attrValue:fresh.value,hitIsInput:e===date,font:getComputedStyle(date).fontFamily,empty:(()=>{const n=document.createElement('input');n.type='date';form.append(n);return n;})()&&null};
    await new Promise(r=>setTimeout(r,700));out.emptyFace=form.lastElementChild.dataset.crmDateFace||null;
    return out;
   });
   result.metrics['date-'+name]=d;
   if(shotDir)await page.locator('#date-probe').screenshot({path:`${shotDir}/date-${name}.png`}).catch(()=>{});
   check(`4. ${name}: value vẫn yyyy-mm-dd, FormData đúng`,d.value==='2027-01-03'&&d.fd==='2027-01-03'&&d.fdMonth==='2027-01',d);
   check(`4. ${name}: bấm giữa ô trúng chính ô (mở lịch của máy)`,d.hitIsInput);
   if(name==='webkit'){
    // iPhone: không bật chữ vẽ nền, giữ ô ngày của máy → không thể có hai lớp chữ.
    check('4. webkit (iPhone 13): giữ ô ngày mặc định, không bật chữ vẽ nền',d.face===null&&!/^(transparent|rgba\(0, 0, 0, 0\))$/.test(d.fill||''),d);
   }else{
    check(`4. ${name}: hiện 03/01/2027 và 01/2027, chữ gốc đã ẩn`,d.face==='03/01/2027'&&d.monthFace==='01/2027'&&/^(transparent|rgba\(0, 0, 0, 0\))$/.test(d.fill),d);
    check(`4. ${name}: setAttribute('value') vẽ lại chữ`,d.attrFace==='15/02/2027',d.attrFace);
    check(`4. ${name}: ô trống hiện chữ gợi ý ngày/tháng/năm`,d.emptyFace==='ngày/tháng/năm',d.emptyFace);
    check(`4. ${name}: chữ vẽ dùng font của ô`,d.faceFont.includes(d.font),{font:d.font});
   }
   if(name==='chromium'){
    // 5. Thanh dưới: mở Bán hàng sau khi sang Kho → dòng "Tiếp tục: …"; bấm về đúng màn; Back/Forward/F5 đúng.
    await open(page,'#/quotes/new',1200);await open(page,'#/orders/'+order.id,1500);const orderHash=await page.evaluate(()=>location.hash);
    await open(page,'#/deliveries',1200);
    await page.locator('.crm-mobile-nav [data-mobile-nav-group=sell]').click();await page.waitForTimeout(400);
    const sheet=await page.evaluate(()=>{const s=document.querySelector('.crm-nav-sheet');const first=s?.querySelector('.crm-nav-sheet-list > *');return {open:!!s?.open,first:first?.textContent.trim()||'',href:first?.getAttribute('href')||''};});
    check('5. bấm Bán hàng vẫn mở bảng chọn trang',sheet.open,sheet);
    check('5. dòng đầu bảng là "Tiếp tục: <tiêu đề màn>" và trỏ đúng màn đã nhớ',/^Tiếp tục: DH_/.test(sheet.first)&&sheet.href===orderHash,sheet);
    if(await page.locator('.crm-nav-sheet .crm-nav-continue').count())await page.locator('.crm-nav-sheet .crm-nav-continue').click();else{await page.keyboard.press('Escape');await open(page,orderHash,1200);}
    await page.waitForTimeout(1200);
    const cur=()=>page.evaluate(()=>[location.hash,[...document.querySelectorAll('.crm-mobile-nav>[aria-current=page]')].map(n=>n.dataset.mobileNavGroup).join(',')]);
    let [h,c]=await cur();check('5. bấm "Tiếp tục" về đúng màn, ô Bán hàng tô sáng',h===orderHash&&c==='sell',[h,c]);
    await page.goBack();await page.waitForTimeout(1000);[h,c]=await cur();check('5. Back về Lịch giao, ô Kho tô sáng',h==='#/deliveries'&&c==='stock',[h,c]);
    await page.goForward();await page.waitForTimeout(1000);[h,c]=await cur();check('5. Forward về lại đơn, ô Bán hàng tô sáng',h===orderHash&&c==='sell',[h,c]);
    await page.reload();await page.locator('#workspace').waitFor({state:'visible'});await page.waitForTimeout(1200);[h,c]=await cur();check('5. F5 giữ đúng màn và ô tô sáng',h===orderHash&&c==='sell',[h,c]);
    // Form tạo mới không được nhớ; màn chi tiết báo không tìm thấy thì bị xoá khỏi bộ nhớ.
    await open(page,'#/quotes/new',1500);await open(page,'#/cash',1200);
    const memo=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('crm-nav-last:sell')||'null'));
    check('5. không nhớ form tạo mới (#/quotes/new)',memo?.hash===orderHash,memo);
    await open(page,'#/orders/khong-co-don-nay',2500);await open(page,'#/cash',1200);
    const memo2=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('crm-nav-last:sell')||'null'));
    check('5. màn không tìm thấy không được nhớ',memo2?.hash!=='#/orders/khong-co-don-nay',memo2);
    if(shotDir){await page.locator('.crm-mobile-nav [data-mobile-nav-group=sell]').click();await page.waitForTimeout(400);await page.screenshot({path:`${shotDir}/nav-continue-390.png`});await page.keyboard.press('Escape');}
    // 6. Số tiền không ngắt giữa chữ số ở 360px, trang không cuộn ngang.
    const narrow=await session(browser,name,{width:360,height:800});
    const broken=[];let hscroll=[];
    for(const hash of ['#/orders','#/orders/'+order.id,'#/receivables','#/contracts','#/quotes/'+draftQuote.id,'#/customers/'+customerId,'#/home','#/cashbook','#/finance','#/payroll']){
     await open(narrow.page,hash,1200);
     const r=await narrow.page.evaluate(()=>{const bad=[];const w=document.createTreeWalker(document.querySelector('main'),NodeFilter.SHOW_TEXT);let n;
      while((n=w.nextNode())){const t=n.textContent;const re=/-?\d{1,3}(?:\.\d{3})+(?:,\d+)?\s?(?:đ|₫)?/g;let m;while((m=re.exec(t))){const r=document.createRange();r.setStart(n,m.index);r.setEnd(n,m.index+m[0].replace(/\s?(đ|₫)$/,'').length);const rects=[...r.getClientRects()].filter(x=>x.width>0);if(!rects.length)continue;const tops=new Set(rects.map(x=>Math.round(x.top)));if(tops.size>1)bad.push(m[0]);}}
      return {bad,sw:document.documentElement.scrollWidth,W:innerWidth};});
     if(r.bad.length)broken.push(hash+': '+r.bad.slice(0,3).join(', '));if(r.sw>r.W)hscroll.push(hash+' '+r.sw);
    }
    // Số hàng tỷ trong thẻ hẹp nhất có thể.
    await open(narrow.page,'#/orders',1200);
    const big=await narrow.page.evaluate(()=>{const cell=document.querySelector('#orders-list td.num > b');if(!cell)return null;cell.textContent='1.234.567.890 đ';const r=document.createRange();r.selectNodeContents(cell);return new Set([...r.getClientRects()].filter(x=>x.width>0).map(x=>Math.round(x.top))).size;});
    check('6. 360px: không có số tiền nào ngắt dòng giữa chữ số',!broken.length&&big===1,{broken,big});
    check('6. 360px: không trang nào cuộn ngang',!hscroll.length,hscroll);
    // 3. Dải mất mạng ở 360px, giả lập tai thỏ 47px.
    await narrow.page.addStyleTag({content:':root{--crm-safe-top:47px!important}'});
    await open(narrow.page,'#/orders',900);
    const pos=()=>narrow.page.evaluate(()=>{const r=n=>n?.getBoundingClientRect();const bar=document.querySelector('.crm-offline-bar'),top=document.querySelector('.topbar'),view=[...document.querySelectorAll('main>.view')].find(v=>!v.hidden);const first=view?.querySelector('.page-head,h1,h2');return {bar:!bar||bar.hidden?null:{bottom:Math.round(r(bar).bottom),text:bar.textContent},top:Math.round(r(top).top),topBottom:Math.round(r(top).bottom),first:first?Math.round(r(first).top):null,launcher:(()=>{const l=document.querySelector('#approval-launcher');return l&&l.getClientRects().length?Math.round(r(l).top):null;})()};});
    const online=await pos();
    await narrow.context.setOffline(true);await narrow.page.evaluate(()=>dispatchEvent(new Event('offline')));await narrow.page.waitForTimeout(400);
    const off=await pos();
    if(shotDir)await narrow.page.screenshot({path:`${shotDir}/offline-360.png`});
    await narrow.context.setOffline(false);await narrow.page.evaluate(()=>dispatchEvent(new Event('online')));await narrow.page.waitForTimeout(400);
    const back=await pos();
    check('3. dải mất mạng ghi "Mất mạng – chưa lưu được"',off.bar?.text==='Mất mạng – chưa lưu được',off.bar);
    check('3. dải không che header (tai thỏ 47px)',off.bar&&off.top>=off.bar.bottom-0.5&&(off.launcher===null||off.launcher>=off.bar.bottom-0.5),{online,off});
    check('3. header không che nội dung',off.first===null||off.first>=off.topBottom-0.5,off);
    check('3. có mạng lại về đúng vị trí cũ',JSON.stringify(back)===JSON.stringify(online),{online,back});
    await narrow.context.close();
   }
   check(`${name}: không lỗi trang`,!errors.length,errors.slice(0,3));
   await context.close();
  }finally{await browser.close();}
 }
}finally{
 await writeFile(out,JSON.stringify(result,null,1));
 server.close();await f.client.close();
}
const failed=result.checks.filter(c=>!c.pass);
console.log(failed.length?`app-shell-behavior: ${failed.length} điều kiện không đạt`:'app-shell-behavior: đạt');
if(failed.length&&process.env.STRICT!=='0')process.exitCode=1;
