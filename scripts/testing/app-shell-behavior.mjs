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
// Mục 2 (PR tiếp theo): đơn hàng tỷ đồng (dữ liệu mẫu thật qua API, không chèn phần tử giả) để đo số tiền dài ở 360px.
const bigQuote=ok(await f.call('/quotes',f.mgr,'POST',{type:'HRC',quoteNo:'HRC_BG_003_30122026',date:'2026-12-30',customer:'CÔNG TY TNHH THƯƠNG MẠI DỊCH VỤ QUÀ TẶNG PHƯỚC ĐỨC MIỀN NAM',customerId,contact:'Anh Minh',phone:'0903123218',vat:8,rows:[{sku:'00123',name:'Bộ trà Hoàng Cung 0.65L men trắng chỉ vàng',unit:'Bộ',qty:6000,price:185000,taxRate:8},{sku:'LY-X',name:'Khăn lụa Hoàng Cung',unit:'Cái',qty:1500,price:85000,taxRate:8}]}),201);
ok(await f.call('/quotes/'+bigQuote.id+'/approve',f.mgr,'POST',{revision:1}));
const bigOrder=ok(await f.call('/orders',f.mgr,'POST',{quoteId:bigQuote.id}),201);
await approveFixtureOrder(f,'/orders/'+bigOrder.id+'/status',f.mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true});
// Mục 5: đơn có nhiều mã chứng từ (BG, DH, 4 phiếu xuất) để mã xuống 2 dòng trong cùng khối ở 360px.
const docQuote=ok(await f.call('/quotes',f.mgr,'POST',{type:'HRC',quoteNo:'HRC_BG_004_30122026',date:'2026-12-30',customer:'CÔNG TY TNHH THƯƠNG MẠI DỊCH VỤ QUÀ TẶNG PHƯỚC ĐỨC MIỀN NAM',customerId,contact:'Anh Minh',phone:'0903123218',vat:8,rows:[{sku:'00123',name:'Ly sứ',unit:'cái',qty:4,price:185000,taxRate:8}]}),201);
ok(await f.call('/quotes/'+docQuote.id+'/approve',f.mgr,'POST',{revision:1}));
const docOrder=ok(await f.call('/orders',f.mgr,'POST',{quoteId:docQuote.id}),201);
await approveFixtureOrder(f,'/orders/'+docOrder.id+'/status',f.mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true});
const docLines=ok(await f.call('/orders/'+docOrder.id,f.mgr)).lines||[];
const slipResults=[];
for(let k=0;k<4&&docLines[0];k++){
 const trip=await f.call('/deliveries',f.mgr,'POST',{orderId:docOrder.id,plannedDate:'2027-01-0'+(k+2),lines:[{orderLineId:docLines[0].id,qty:1}]});
 const r=trip.status===201?await f.call('/orders/'+docOrder.id+'/packing',f.mgr,'POST',{allocations:[{orderLineId:docLines[0].id,qty:1,source:'warehouse'}]}):trip;
 slipResults.push(r.status===201?'ok':r.status+' '+JSON.stringify(r.data).slice(0,120));
}
console.log('phiếu xuất mẫu cho mục 5:',slipResults.join(' | '));
// Mục 2: Sổ quỹ có phiếu thật (qua API) để đo số tiền ở 360px.
{const {cashEntryKind}=await import(new URL('../../trial-ui/cash-entry-presets.js',import.meta.url).href);await f.open();
 const cashResults=[];for(const [name,amount,reason] of [['Văn phòng phẩm',12_500_000,'Mua giấy in và mực cho văn phòng'],['Văn phòng phẩm',150_000,'Mua bút']]){const r=await f.call('/cash/entries',f.emp,'POST',{key:crypto.randomUUID(),kind:cashEntryKind(name,'out'),entryName:name,amount,reason});cashResults.push(r.status);}
 console.log('phiếu sổ quỹ mẫu cho mục 2:',cashResults.join(' | '));}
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

// ─── Khung app theo bản chạy thử (header, dải tab, nút nổi "Tạo…", chi tiết ẩn thanh dưới, Thêm có Tài khoản).
async function appFrame(browser,name){
 const {context,page,errors}=await session(browser,name);
 const vis=sel=>page.evaluate(sel=>{const n=document.querySelector(sel);if(!n)return false;const r=n.getBoundingClientRect();const s=getComputedStyle(n);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none';},sel);
 await open(page,'#/quotes',1400);
 const top=await page.evaluate(()=>({tabs:[...document.querySelectorAll('#view-quotes > .crm-group-tabs a')].map(a=>a.textContent),cur:document.querySelector('#view-quotes > .crm-group-tabs [aria-current]')?.textContent||null,
  fab:document.querySelector('.crm-create-fab:not([hidden])')?.textContent.trim()||null,srcHidden:(()=>{const n=document.querySelector('[data-crm-fab-source]');return !!n&&!n.getClientRects().length;})(),
  h1:parseFloat(getComputedStyle(document.querySelector('#view-quotes .page-head h1')).fontSize)}));
 check(`K. ${name} Báo giá: header không có nút quay lại`,!(await vis('#page-back')));
 check(`K. ${name} Báo giá: header có Tra giá và Tin nhắn`,(await vis('.crm-frame-lookup'))&&((await vis('.crm-frame-chat'))||!(await page.evaluate(()=>!!document.querySelector('#chat-launcher:not([hidden])')))));
 check(`K. ${name} Báo giá: tiêu đề lớn 28px, dải tab nhóm Bán hàng, tab Báo giá đang mở, Bán nhanh cuối dải`,top.h1===28&&top.cur==='Báo giá'&&top.tabs[0]==='Báo giá'&&top.tabs.at(-1)==='Bán nhanh',top);
 check(`K. ${name} Báo giá: nút nổi "Tạo báo giá" thay nút tạo ở đầu trang`,top.fab==='Tạo báo giá'&&top.srcHidden,top);
 check(`K. ${name}: không còn nút nổi tin nhắn`,!(await vis('.crm-fab-trigger')));
 await page.locator('.crm-create-fab').click();await page.waitForTimeout(1200);
 check(`K. ${name}: bấm nút nổi mở hộp Tạo báo giá như nút gốc`,await page.evaluate(()=>!!document.querySelector('#new-quote-dialog')?.open));
 await page.keyboard.press('Escape');await page.waitForTimeout(300);
 // Chi tiết: ẩn thanh dưới, có nút quay lại trên header, không lặp nút quay lại trong trang.
 await open(page,'#/orders/'+order.id,1500);
 check(`K. ${name} chi tiết đơn: ẩn thanh dưới, header có nút quay lại`,!(await vis('.crm-mobile-nav'))&&(await vis('#page-back')));
 check(`K. ${name} chi tiết đơn: không lặp nút "‹ Đơn đặt hàng" trong trang`,!(await vis('#order-back')));
 // Ô Bán hàng đang mở: từ chi tiết bấm… (thanh dưới ẩn ở chi tiết) → kiểm ở danh sách: bấm lại ô đang mở cuộn lên đầu, không đổi trang.
 await open(page,'#/orders',1400);
 await page.evaluate(()=>document.querySelector('#workspace > .main').scrollTo(0,400));await page.waitForTimeout(300);
 await page.locator('.crm-mobile-nav [data-mobile-nav-group=sell]').click();await page.waitForTimeout(900);
 const st=await page.evaluate(()=>[location.hash,document.querySelector('#workspace > .main').scrollTop]);
 check(`K. ${name}: bấm lại ô Bán hàng đang mở thì cuộn lên đầu, giữ trang`,st[0]==='#/orders'&&st[1]<5,st);
 // Ô Kho vào thẳng trang (không mở bảng chọn).
 await page.locator('.crm-mobile-nav [data-mobile-nav-group=stock]').click();await page.waitForTimeout(1200);
 const k=await page.evaluate(()=>[location.hash,!!document.querySelector('.crm-nav-sheet')?.open,document.querySelector('.crm-mobile-nav [aria-current=page]')?.dataset.mobileNavGroup]);
 check(`K. ${name}: bấm ô Kho vào thẳng trang của Kho, không mở bảng chọn`,k[1]===false&&k[2]==='stock'&&k[0]!=='#/orders',k);
 // Thêm: bảng chọn có Tài khoản ở đầu.
 await page.locator('.crm-mobile-nav [data-mobile-nav-group=more]').click();await page.waitForTimeout(500);
 const more=await page.evaluate(()=>[...document.querySelectorAll('.crm-nav-sheet .crm-frame-more-item')].map(n=>n.textContent.trim()));
 check(`K. ${name}: "Thêm" có Tài khoản của tôi ở đầu`,more[0]==='Tài khoản của tôi',more);
 if(shotDir){await page.screenshot({path:`${shotDir}/frame-them-${name}.png`});}
 await page.keyboard.press('Escape');await page.waitForTimeout(300);
 if(shotDir)for(const [k2,h] of [['home','#/home'],['quotes','#/quotes'],['orders','#/orders'],['order-detail','#/orders/'+order.id],['kho','#/kho'],['cashbook','#/cashbook']]){await open(page,h,1300);await page.screenshot({path:`${shotDir}/frame-${k2}-${name}.png`});}
 check(`K. ${name}: không lỗi trang`,!errors.length,errors.slice(0,3));
 await context.close();
}
// ─── Đợt 2: khung danh sách Bán hàng (dải tab theo nhóm Bán hàng, dải trạng thái một hàng, ô tìm + Bộ lọc, một dòng tổng, thẻ gọn, thanh đã thu).
async function sales(browser,name){
 const {context,page,errors}=await session(browser,name);
 const pages=[['quotes','#/quotes','Báo giá'],['orders','#/orders','Đơn hàng'],['contracts','#/contracts','HĐKT'],['products','#/products','Sản phẩm']];
 for(const [key,hash,label] of pages){
  await open(page,hash,1400);
  const r=await page.evaluate(key=>{
   const view=document.getElementById('view-'+key),nav=view.querySelector(':scope > .crm-group-tabs');
   const tabs=nav?[...nav.querySelectorAll('a')].filter(a=>a.getClientRects().length):[];
   const cur=nav?.querySelector('[aria-current]');const nb=nav?.getBoundingClientRect(),cb=cur?.getBoundingClientRect();
   return {count:view.querySelectorAll('.crm-group-tabs,.crm-sales-tabs').length,tabs:tabs.map(a=>a.textContent),tops:[...new Set(tabs.map(a=>Math.round(a.getBoundingClientRect().top)))].length,minH:Math.min(...tabs.map(a=>a.getBoundingClientRect().height)),
    current:cur?.textContent||null,currentVisible:!!(cb&&nb&&cb.left>=nb.left-1&&cb.right<=nb.right+1),hscroll:document.documentElement.scrollWidth>innerWidth};
  },key);
  check(`Đ2. ${name} ${key}: một dải tab Bán hàng (của khung app), có Báo giá · Đơn hàng · HĐKT, tab đang mở là "${label}"`,r.count===1&&['Báo giá','Đơn hàng','HĐKT'].every(t=>r.tabs.includes(t))&&r.current===label,r);
  check(`Đ2. ${name} ${key}: tab một hàng, cao ≥ 44, tab đang mở nằm trong vùng nhìn thấy, không cuộn ngang trang`,r.tops===1&&r.minH>=44&&r.currentVisible&&!r.hscroll,r);
 }
 // Bấm tab chuyển đúng trang (dùng liên kết có sẵn, không thêm route).
 await open(page,'#/orders',1200);
 await page.locator('#view-orders > .crm-group-tabs a[href="#/contracts"]').click();await page.waitForTimeout(900);
 check(`Đ2. ${name}: bấm tab HĐKT sang #/contracts`,await page.evaluate(()=>location.hash)==='#/contracts');
 // Dải trạng thái, một dòng tổng, ô tìm + Bộ lọc.
 for(const [key,hash,strip,stats] of [['quotes','#/quotes','#quote-status-filter','#view-quotes > .stats'],['orders','#/orders','#orders-status-tabs','#orders-stats'],['contracts','#/contracts','#contracts-status-tabs','#contracts-stats']]){
  await open(page,hash,1400);
  const r=await page.evaluate(({key,strip,stats})=>{
   const rows=sel=>{const ns=[...document.querySelectorAll(sel)].filter(n=>n.getClientRects().length);return {n:ns.length,rows:new Set(ns.map(n=>Math.round(n.getBoundingClientRect().top))).size};};
   const view=document.getElementById('view-'+key),t=view.querySelector('.crm-filter-trigger'),s=view.querySelector('.search');
   const tb=t?.getBoundingClientRect(),sb=s?.getBoundingClientRect();
   return {strip:strip?rows(strip+' > .chip'):null,stats:rows(stats+' > .stat'),statsH:Math.round(document.querySelector(stats)?.getBoundingClientRect().height||0),
    filter:!!(tb&&sb&&tb.height&&Math.abs((tb.top+tb.bottom)/2-(sb.top+sb.bottom)/2)<6&&t.parentElement===s.parentElement),hscroll:document.documentElement.scrollWidth>innerWidth};
  },{key,strip,stats});
  if(strip)check(`Đ2. ${name} ${key}: dải trạng thái hiện ngoài bảng lọc, một hàng`,r.strip.n>=3&&r.strip.rows===1,r.strip);
  check(`Đ2. ${name} ${key}: số tổng trên một hàng (thay khối 2×2)`,r.stats.n>=2&&r.stats.rows===1&&r.statsH<=72,{...r.stats,h:r.statsH});
  check(`Đ2. ${name} ${key}: nút Bộ lọc cùng hàng với ô tìm`,r.filter,r);
  check(`Đ2. ${name} ${key}: không cuộn ngang`,!r.hscroll);
 }
 // Thẻ đơn / HĐKT: mã·ngày và trạng thái cùng hàng; tình trạng tiền và số tiền cùng hàng; thanh đã thu đúng tỷ lệ.
 for(const [key,hash,list] of [['orders','#/orders','#orders-list'],['contracts','#/contracts','#contracts-list']]){
  await open(page,hash,1400);
  const r=await page.evaluate(list=>[...document.querySelectorAll(list+' > tr.crm-list-card')].filter(n=>n.getClientRects().length).map(row=>{
   const b=s=>row.querySelector(':scope > '+s)?.getBoundingClientRect();const mid=x=>x?(x.top+x.bottom)/2:null;
   const meta=b('.crm-card-meta'),st=b('.crm-card-status'),sub=b('.crm-card-substatus'),amt=b('.crm-card-amount'),bar=row.querySelector(':scope > td.crm-paid-bar');
   const fill=bar?.firstElementChild?.getBoundingClientRect(),bb=bar?.getBoundingClientRect();
   return {line1:!!(meta&&st&&st.top<meta.bottom&&meta.top<st.bottom),line3:!!(sub&&amt&&amt.top<sub.bottom&&sub.top<amt.bottom),
    pct:Number(row.dataset.paidPct),drawn:bb&&bb.width?Math.round(fill.width/bb.width*100):null,barFull:bb?Math.round(bb.width)>=Math.round(row.getBoundingClientRect().width)-30:false};
  }),list);
  check(`Đ2. ${name} ${key}: thẻ có mã·ngày và trạng thái cùng hàng`,r.length>0&&r.every(c=>c.line1),r);
  check(`Đ2. ${name} ${key}: tình trạng tiền và số tiền cùng hàng`,r.length>0&&r.every(c=>c.line3),r);
  check(`Đ2. ${name} ${key}: thanh đã thu ngang cả thẻ, vẽ đúng tỷ lệ`,r.length>0&&r.every(c=>Number.isFinite(c.pct)&&c.barFull&&Math.abs(c.drawn-c.pct)<=2),r);
 }
 if(shotDir)for(const [k,h] of [['quotes','#/quotes'],['orders','#/orders'],['contracts','#/contracts'],['products','#/products']]){await open(page,h,1200);await page.screenshot({path:`${shotDir}/dot2-${k}-${name}.png`});}
 check(`Đ2. ${name}: không lỗi trang`,!errors.length,errors.slice(0,3));
 await context.close();
 // Máy tính 1280px: không có phần tử Đợt 2 nào hiện.
 if(name==='chromium'){
  const desk=await browser.newContext({viewport:{width:1280,height:800},locale:'vi-VN'});
  await desk.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  await desk.addInitScript(({token,user})=>{localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));},{token,user});
  const dp=await desk.newPage();await dp.goto(origin+'/index.html#/orders');await dp.locator('#workspace').waitFor({state:'visible'});await dp.waitForTimeout(1500);
  const shown=await dp.evaluate(()=>[...document.querySelectorAll('.crm-group-tabs,td.crm-paid-bar,.crm-filter-trigger')].filter(n=>n.getClientRects().length).length);
  check('Đ2. máy tính 1280px: không hiện dải tab, thanh đã thu, nút Bộ lọc điện thoại',shown===0,shown);
  await desk.close();
 }
}
// ─── Bước 4: báo giá / đơn mở ở trang xem chỉ đọc, thanh nút ở đáy; "Sửa" mới hiện form. Máy tính không đổi.
async function detail(browser,name){
 const {context,page,errors}=await session(browser,name);
 const state=()=>page.evaluate(()=>{
  const vis=n=>!!n&&n.getClientRects().length>0,bar=document.querySelector('.crm-doc-bar:not(.crm-order-bar)');
  const btns=bar?[...bar.querySelectorAll('button')].filter(vis):[];const bb=bar?.getBoundingClientRect();
  return {viewing:document.documentElement.classList.contains('crm-doc-viewing'),view:vis(document.querySelector('.crm-doc-view')),
   panels:[...document.querySelectorAll('#quote-form .quote-mobile-panel,#quote-form .quote-mobile-steps')].filter(vis).length,
   bar:btns.map(b=>b.textContent.trim()||b.getAttribute('aria-label')),minH:Math.min(...btns.map(b=>b.getBoundingClientRect().height)),
   barBottom:bb?Math.round(innerHeight-bb.bottom):null,total:document.querySelector('.crm-doc-total')?.textContent||'',hscroll:document.documentElement.scrollWidth>innerWidth};
 });
 await open(page,'#/quotes/'+q.id,1600);
 let r=await state();
 check(`Đ4. ${name}: mở báo giá là trang xem, form (các bước, thẻ nhập) ẩn`,r.viewing&&r.view&&r.panels===0,r);
 check(`Đ4. ${name}: trang xem có tổng tiền gồm VAT`,/491\.400/.test(r.total),r.total);
 check(`Đ4. ${name}: thanh đáy có In, Sửa và nút chính, cao ≥ 48, sát đáy, không cuộn ngang`,r.bar.length===3&&r.bar.includes('Sửa')&&r.minH>=48&&r.barBottom===0&&!r.hscroll,r);
 if(shotDir)await page.screenshot({path:`${shotDir}/dot4-bao-gia-${name}.png`});
 await page.click('.crm-doc-bar [data-doc="edit"]');await page.waitForTimeout(400);
 r=await state();
 check(`Đ4. ${name}: bấm Sửa thì hiện form cũ, ẩn trang xem`,!r.viewing&&!r.view&&r.panels>0,r);
 await open(page,'#/quotes',900);await open(page,'#/quotes/'+q.id,1400);
 r=await state();
 check(`Đ4. ${name}: mở lại báo giá thì về trang xem`,r.viewing&&r.view,r);
 await open(page,'#/quotes/new',1200);
 r=await state();
 check(`Đ4. ${name}: báo giá mới vẫn mở form, không có trang xem`,!r.viewing&&!r.view,r);
 await open(page,'#/orders/'+order.id,1800);
 const o=await page.evaluate(()=>{
  const vis=n=>!!n&&n.getClientRects().length>0,bar=document.querySelector('.crm-order-bar');
  const btns=bar?[...bar.querySelectorAll('button')].filter(vis):[];
  return {viewing:document.documentElement.classList.contains('crm-order-viewing'),summary:vis(document.querySelector('.crm-order-summary')),
   inline:[...document.querySelectorAll('#order-actions > *')].filter(vis).map(b=>b.textContent.trim()),bar:btns.map(b=>b.textContent.trim()||b.getAttribute('aria-label')),
   minH:Math.min(...btns.map(b=>b.getBoundingClientRect().height)),hscroll:document.documentElement.scrollWidth>innerWidth};
 });
 check(`Đ4. ${name}: chi tiết đơn có thẻ tóm tắt và thanh đáy (In, Thu tiền), cao ≥ 48`,o.viewing&&o.summary&&o.bar.includes('Thu tiền')&&o.minH>=48&&!o.hscroll,o);
 check(`Đ4. ${name}: đầu trang đơn chỉ còn nút ⋮ Thao tác`,o.inline.length===1&&/Thao tác/.test(o.inline[0]),o.inline);
 if(shotDir)await page.screenshot({path:`${shotDir}/dot4-don-hang-${name}.png`});
 await page.click('#order-actions .mobile-action-trigger');await page.waitForTimeout(300);
 const menu=await page.evaluate(()=>[...document.querySelectorAll('#order-actions .mobile-action-list button')].filter(b=>b.getClientRects().length).map(b=>b.textContent.trim()));
 check(`Đ4. ${name}: menu ⋮ của đơn vẫn có đủ In / Tải, Huỷ đơn, Lịch sử`,['In / Tải đơn hàng','Huỷ đơn','Lịch sử'].every(t=>menu.includes(t)),menu);
 await page.click('#order-actions .mobile-action-heading .icon-btn');await page.waitForTimeout(300);
 await page.click('.crm-order-bar [data-doc="pay"]');await page.waitForTimeout(700);
 const dlg=await page.evaluate(()=>[...document.querySelectorAll('dialog[open]')].map(d=>d.textContent.replace(/\s+/g,' ').trim().slice(0,40)));
 check(`Đ4. ${name}: nút Thu tiền ở đáy mở đúng hộp thu tiền của đơn`,dlg.some(t=>/Thu tiền/.test(t)),dlg);
 check(`Đ4. ${name}: không lỗi trang`,!errors.length,errors.slice(0,3));
 await context.close();
 if(name==='chromium'){
  const desk=await browser.newContext({viewport:{width:1280,height:800},locale:'vi-VN'});
  await desk.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  await desk.addInitScript(({token,user})=>{localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));},{token,user});
  const dp=await desk.newPage();await dp.goto(origin+'/index.html#/quotes/'+q.id);await dp.locator('#workspace').waitFor({state:'visible'});await dp.waitForTimeout(1500);
  const a=await dp.evaluate(()=>[...document.querySelectorAll('.crm-doc-view,.crm-doc-bar,.crm-order-summary')].filter(n=>n.getClientRects().length).length);
  await dp.evaluate(h=>{location.hash=h;},'#/orders/'+order.id);await dp.waitForTimeout(1800);
  const b=await dp.evaluate(()=>({extra:[...document.querySelectorAll('.crm-doc-view,.crm-doc-bar,.crm-order-summary,.mobile-action-trigger')].filter(n=>n.getClientRects().length).length,inline:[...document.querySelectorAll('#order-actions > button')].filter(n=>n.getClientRects().length).length}));
  check('Đ4. máy tính 1280px: báo giá và đơn không có trang xem, thanh đáy, thẻ tóm tắt; nút đầu trang đơn vẫn nằm tại chỗ',a===0&&b.extra===0&&b.inline>=3,{a,...b});
  await desk.close();
 }
}
// ─── Bước 5: form báo giá trên điện thoại: dòng hàng gọn + nút − / +, tấm sửa ở đáy, thẻ khách hàng. Máy tính không đổi.
async function quoteForm(browser,name){
 const {context,page,errors}=await session(browser,name);
 // Báo giá mới (mở trước khi sửa báo giá khác, để không dính bản nháp chưa lưu).
 await open(page,'#/quotes/new',1400);
 await page.evaluate(()=>document.activeElement?.blur());await page.waitForTimeout(200);
 const fresh=await page.evaluate(()=>({btn:!!document.querySelector('.crm-qf-custbtn')?.getClientRects().length,fields:!!document.querySelector('#quote-form [name="customer"]')?.getClientRects().length,hscroll:document.documentElement.scrollWidth>innerWidth}));
 check(`Đ5. ${name}: báo giá mới chưa có khách: hiện đủ ô nhập khách, không cuộn ngang`,!fresh.btn&&fresh.fields&&!fresh.hscroll,fresh);
 await open(page,'#/quotes/'+q.id,1600);
 // Trang xem (bước 4) không còn mũi tên quay lại lặp ở đầu trang.
 const back=await page.evaluate(()=>!!document.querySelector('#quote-form > .editor-head > a.back')?.getClientRects().length);
 check(`Đ5. ${name}: trang xem báo giá không có mũi tên quay lại lặp ở đầu trang`,!back,back);
 await page.click('.crm-doc-bar [data-doc="edit"]');await page.waitForTimeout(500);
 await page.evaluate(()=>document.activeElement?.blur());await page.waitForTimeout(200);
 const rowState=()=>page.evaluate(()=>{
  const vis=n=>!!n&&n.getClientRects().length>0,rows=[...document.querySelectorAll('#line-list > tr[data-i]')];
  return {qf:document.documentElement.classList.contains('crm-qf'),rows:rows.map(tr=>({compact:tr.classList.contains('crm-line-compact'),open:tr.classList.contains('crm-line-open'),
   shown:[...tr.children].filter(vis).map(td=>td.className),qty:tr.querySelector('[data-k="qty"]').value,amount:tr.querySelector('.crm-line-amount')?.textContent||'',
   step:Math.min(...[...tr.querySelectorAll('.crm-step')].filter(vis).map(b=>b.getBoundingClientRect().height))})),
   total:document.querySelector('#sum-total')?.textContent||'',dirty:vis(document.querySelector('#editor-dirty')),hscroll:document.documentElement.scrollWidth>innerWidth};
 });
 let r=await rowState();
 check(`Đ5. ${name}: mỗi dòng hàng là một thẻ gọn (chỉ thẻ tóm tắt), nút − / + cao ≥ 44, không cuộn ngang`,r.qf&&r.rows.length===2&&r.rows.every(x=>x.compact&&x.shown.length===1&&x.shown[0]==='crm-line-sum'&&x.step>=44)&&!r.hscroll,r);
 await page.click('#line-list > tr[data-i="0"] [data-step="1"]');await page.waitForTimeout(300);
 r=await rowState();
 check(`Đ5. ${name}: bấm + tăng đúng ô Số lượng, tính lại thành tiền và tổng (3 × 185.000; tổng 691.200 gồm VAT)`,r.rows[0].qty==='3'&&/555\.000/.test(r.rows[0].amount)&&/691\.200/.test(r.total)&&r.dirty,r);
 await page.click('#line-list > tr[data-i="0"] [data-step="-1"]');await page.waitForTimeout(300);
 r=await rowState();
 check(`Đ5. ${name}: bấm − về lại 2, tổng về 491.400`,r.rows[0].qty==='2'&&/491\.400/.test(r.total),{qty:r.rows[0].qty,total:r.total});
 const minusAtOne=await page.evaluate(()=>document.querySelector('#line-list > tr[data-i="1"] [data-step="-1"]').disabled);
 check(`Đ5. ${name}: số lượng 1 thì nút − khoá (xoá dòng nằm trong tấm sửa)`,minusAtOne,minusAtOne);
 await page.click('#line-list > tr[data-i="0"] .crm-line-main');await page.waitForTimeout(400);
 const sheet=await page.evaluate(()=>{const tr=document.querySelector('#line-list > tr.crm-line-open'),b=tr?.getBoundingClientRect(),bd=document.querySelector('#line-list > tr.crm-line-backdrop');
  const vis=n=>!!n&&n.getClientRects().length>0;
  return {open:!!tr,bottom:b&&Math.round(innerHeight-b.bottom),fixed:tr&&getComputedStyle(tr).position,backdrop:vis(bd),fields:['qty','price','discount'].filter(k=>vis(tr?.querySelector(`[data-k="${k}"]`))),del:vis(tr?.querySelector('[data-del]')),done:vis(tr?.querySelector('[data-line-done]'))};});
 check(`Đ5. ${name}: bấm thẻ mở tấm sửa ở đáy có Số lượng, Đơn giá, CK, nút Xoá dòng và Xong, nền mờ phía sau`,sheet.open&&sheet.bottom===0&&sheet.fixed==='fixed'&&sheet.backdrop&&sheet.fields.length===3&&sheet.del&&sheet.done,sheet);
 if(shotDir)await page.screenshot({path:`${shotDir}/dot5-tam-sua-${name}.png`});
 await page.fill('#line-list > tr.crm-line-open [data-k="price"]','200000');await page.waitForTimeout(200);
 await page.click('#line-list > tr.crm-line-open [data-line-done]');await page.waitForTimeout(400);
 r=await rowState();
 check(`Đ5. ${name}: sửa đơn giá trong tấm rồi bấm Xong: dòng gọn lại, thành tiền 400.000, tổng 523.800`,r.rows[0].compact&&!r.rows[0].open&&/400\.000/.test(r.rows[0].amount)&&/523\.800/.test(r.total),r);
 const cust=await page.evaluate(()=>{const b=document.querySelector('.crm-qf-custbtn');return {shown:!!b?.getClientRects().length,text:b?.textContent.replace(/\s+/g,' ').trim(),fields:!!document.querySelector('#quote-form [name="contact"]')?.getClientRects().length};});
 check(`Đ5. ${name}: khách đã chọn gọn thành một thẻ (tên, người liên hệ · điện thoại)`,cust.shown&&!cust.fields&&/PHƯỚC ĐỨC|PHƯ/.test(cust.text)&&/Anh Minh · 0903123218/.test(cust.text),cust);
 if(shotDir){await page.evaluate(()=>{document.querySelector('.crm-qf-custbtn').scrollIntoView({block:'start'});document.querySelector('#workspace > .main')?.scrollBy(0,-90);});await page.waitForTimeout(300);await page.screenshot({path:`${shotDir}/dot5-form-${name}.png`});}
 await page.click('.crm-qf-custbtn');await page.waitForTimeout(300);
 const custOpen=await page.evaluate(()=>({fields:!!document.querySelector('#quote-form [name="contact"]')?.getClientRects().length,focus:document.activeElement?.name}));
 check(`Đ5. ${name}: bấm thẻ khách mở lại đủ ô, con trỏ ở ô tên khách`,custOpen.fields&&custOpen.focus==='customer',custOpen);
 check(`Đ5. ${name}: không lỗi trang`,!errors.length,errors.slice(0,3));
 await context.close();
 if(name==='chromium'){
  const desk=await browser.newContext({viewport:{width:1280,height:800},locale:'vi-VN'});
  await desk.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  await desk.addInitScript(({token,user})=>{localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));},{token,user});
  const dp=await desk.newPage();await dp.goto(origin+'/index.html#/quotes/'+q.id);await dp.locator('#workspace').waitFor({state:'visible'});await dp.waitForTimeout(1800);
  const d=await dp.evaluate(()=>({extra:[...document.querySelectorAll('.crm-line-sum,.crm-line-backdrop,.crm-qf-custbtn')].filter(n=>n.getClientRects().length).length,cells:[...document.querySelectorAll('#line-list > tr[data-i="0"] > td')].filter(n=>n.getClientRects().length).length,qf:document.documentElement.classList.contains('crm-qf')}));
  check('Đ5. máy tính 1280px: bảng dòng hàng và ô khách như cũ, không có thẻ gọn / tấm sửa',d.extra===0&&d.cells>=6&&!d.qf,d);
  await desk.close();
 }
}
// ─── Bước 6: Kho (Quét mã lớn, nút quản lý vào ⋮), Tiền · Sổ quỹ (tồn quỹ lớn, Thu / Chi tiền cạnh nhau), Thêm (hàng gọn). Máy tính không đổi.
async function khoTien(browser,name){
 const {context,page,errors}=await session(browser,name);
 await open(page,'#/kho',1600);
 const k=await page.evaluate(()=>{const vis=n=>!!n&&n.getClientRects().length>0,a=document.querySelector('#view-kho .ww-scan'),b=a?.getBoundingClientRect();
  return {scan:vis(a),href:a?.getAttribute('href'),h:b&&Math.round(b.height),title:vis(document.querySelector('#view-kho .ww-head h1')),inline:[...document.querySelectorAll('#view-kho .ww-head-actions > *')].filter(vis).map(n=>n.textContent.trim()),hscroll:document.documentElement.scrollWidth>innerWidth};});
 check(`Đ6. ${name}: Kho có lối tắt Quét mã lớn (mở Tra tồn / Quét mã), tên trang lặp đã ẩn, không cuộn ngang`,k.scan&&k.href==='#/stock-lookup'&&k.h>=64&&!k.title&&!k.hscroll,k);
 check(`Đ6. ${name}: nút quản lý Kho gom vào ⋮ Thao tác`,k.inline.length===1&&/Thao tác/.test(k.inline[0]),k.inline);
 await page.click('#view-kho .ww-head-actions .mobile-action-trigger');await page.waitForTimeout(300);
 const km=await page.evaluate(()=>[...document.querySelectorAll('#view-kho .ww-head-actions .mobile-action-list button')].filter(b=>b.getClientRects().length).map(b=>b.textContent.trim()));
 check(`Đ6. ${name}: menu ⋮ của Kho đủ Xem hiệu suất, Phân công việc tự sinh, Việc thủ công, Cài đặt ca & thưởng`,['Xem hiệu suất','Phân công việc tự sinh','Việc thủ công','Cài đặt ca & thưởng'].every(t=>km.includes(t)),km);
 await page.keyboard.press('Escape');await page.waitForTimeout(200);
 if(shotDir)await page.screenshot({path:`${shotDir}/dot6-kho-${name}.png`});
 await open(page,'#/cash',1600);
 const c=await page.evaluate(()=>{const vis=n=>!!n&&n.getClientRects().length>0,ov=document.querySelector('#view-cash .cash-overview'),first=ov?.querySelector('.cash-stat');
  const inc=document.querySelector('#view-cash .cash-in'),out=document.querySelector('#view-cash .cash-out'),ib=inc?.getBoundingClientRect(),ob=out?.getBoundingClientRect();
  return {dupTabs:vis(document.querySelector('nav.thu-chi-tabs')),title:vis(document.querySelector('#view-cash .cash-title')),wide:first&&ov&&Math.abs(first.getBoundingClientRect().width-ov.getBoundingClientRect().width)<2,big:first&&parseFloat(getComputedStyle(first.querySelector('strong')).fontSize),
   inOut:vis(inc)&&vis(out)&&Math.abs(ib.top-ob.top)<2,h:Math.min(ib?.height||0,ob?.height||0),hscroll:document.documentElement.scrollWidth>innerWidth};});
 check(`Đ6. ${name}: Sổ quỹ bỏ tab và tên lặp, Tồn quỹ là thẻ rộng số lớn`,!c.dupTabs&&!c.title&&c.wide&&c.big>=28,c);
 check(`Đ6. ${name}: Thu tiền và Chi tiền cạnh nhau, cao ≥ 48, không cuộn ngang`,c.inOut&&c.h>=48&&!c.hscroll,c);
 if(shotDir)await page.screenshot({path:`${shotDir}/dot6-tien-${name}.png`});
 // Màn điện thoại rộng (500px): các nút vẫn vừa một hàng nhưng chỉ Thu tiền, Chi tiền nằm ngoài, còn lại vào ⋮.
 await page.setViewportSize({width:500,height:900});await open(page,'#/cash',1400);
 const w=await page.evaluate(()=>[...document.querySelectorAll('#view-cash .cash-tools:has(> .cash-in) > *')].filter(n=>n.getClientRects().length).map(n=>n.textContent.replace(/\s+/g,' ').trim()));
 check(`Đ6. ${name}: màn 500px: hàng nút Sổ quỹ chỉ có Thu tiền, Chi tiền và ⋮ Thao tác`,w.length===3&&/Thu tiền/.test(w[0])&&/Chi tiền/.test(w[1])&&/Thao tác/.test(w[2]),w);
 await page.setViewportSize({width:390,height:844});
 await open(page,'#/home',1200);
 await page.evaluate(()=>[...document.querySelectorAll('nav button')].find(x=>/Thêm/.test(x.textContent))?.click());await page.waitForTimeout(600);
 const m=await page.evaluate(()=>{const items=[...document.querySelectorAll('.crm-nav-sheet .crm-frame-more > .crm-frame-more-item')].filter(n=>n.getClientRects().length);
  return items.map(n=>({h:Math.round(n.getBoundingClientRect().height),dir:getComputedStyle(n).flexDirection,text:n.textContent.trim()}));});
 check(`Đ6. ${name}: đầu bảng Thêm là hàng gọn (Tài khoản của tôi …), cao ≤ 64`,m.length>=1&&m[0].text==='Tài khoản của tôi'&&m.every(x=>x.dir==='row'&&x.h>=44&&x.h<=64),m);
 if(shotDir)await page.screenshot({path:`${shotDir}/dot6-them-${name}.png`});
 check(`Đ6. ${name}: không lỗi trang`,!errors.length,errors.slice(0,3));
 await context.close();
 if(name==='chromium'){
  const desk=await browser.newContext({viewport:{width:1280,height:800},locale:'vi-VN'});
  await desk.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  await desk.addInitScript(({token,user})=>{localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));},{token,user});
  const dp=await desk.newPage();await dp.goto(origin+'/index.html#/kho');await dp.locator('#workspace').waitFor({state:'visible'});await dp.waitForTimeout(1800);
  const a=await dp.evaluate(()=>({scan:!!document.querySelector('.ww-scan')?.getClientRects().length,title:!!document.querySelector('#view-kho .ww-head h1')?.getClientRects().length,inline:[...document.querySelectorAll('#view-kho .ww-head-actions > button')].filter(n=>n.getClientRects().length).length}));
  await dp.evaluate(h=>{location.hash=h;},'#/cash');await dp.waitForTimeout(1800);
  const b=await dp.evaluate(()=>({title:!!document.querySelector('#view-cash .cash-title')?.getClientRects().length}));
  check('Đ6. máy tính 1280px: Kho không có lối tắt Quét mã lớn, tên trang và nút quản lý nằm tại chỗ; Sổ quỹ vẫn có tên trang',!a.scan&&a.title&&a.inline>=4&&b.title,{...a,...b});
  await desk.close();
 }
}
// ─── Bước 7: cử chỉ kiểu app (kéo tải lại, vuốt mép trái quay lại, kéo bảng trượt để đóng) và thẻ "Dùng CRM như app" ở Trang chủ.
// Cử chỉ chạm chỉ thử trên Chromium (WebKit của Playwright trên Linux không tạo được sự kiện chạm giả).
const TOUCH=()=>{window.__gesture=async(x0,y0,x1,y1,{steps=8,mid=null}={})=>{
 const target=document.elementFromPoint(x0,y0)||document.body;let blocked=false,seen=null;
 const fire=(type,x,y)=>{const t=new Touch({identifier:7,target,clientX:x,clientY:y,pageX:x,pageY:y});
  const ev=new TouchEvent(type,{bubbles:true,cancelable:true,composed:true,touches:type==='touchend'?[]:[t],targetTouches:type==='touchend'?[]:[t],changedTouches:[t]});
  target.dispatchEvent(ev);if(type==='touchmove'&&ev.defaultPrevented)blocked=true;};
 fire('touchstart',x0,y0);
 for(let i=1;i<=steps;i++){fire('touchmove',x0+(x1-x0)*i/steps,y0+(y1-y0)*i/steps);await new Promise(r=>setTimeout(r,16));}
 if(mid)seen=mid();
 fire('touchend',x1,y1);return {blocked,seen,target:target.className||target.tagName};};};
async function appFeel(browser,name){
 const {context,page,errors}=await session(browser,name);
 await open(page,'#/home',1400);
 // iPhone mở bằng Safari thường: dải nhắc sẵn có (.push-hint) hiện trước; đóng dải thì thẻ mới hiện, để không nhắc hai lần cùng lúc.
 const iosBar=await page.evaluate(()=>!!document.querySelector('.push-hint'));
 if(iosBar){const dup=await page.evaluate(()=>!!document.querySelector('#view-home .crm-app-card'));check(`Đ7. ${name}: khi dải nhắc iPhone đang hiện thì chưa hiện thẻ (không nhắc hai lần)`,!dup,dup);await page.click('.push-hint button');await page.waitForTimeout(400);}
 const h=await page.evaluate(()=>{const f=document.querySelector('#view-home > .home-functions'),c=document.querySelector('#view-home > .crm-app-card');
  return {functions:!!f&&f.getClientRects().length>0,card:!!c&&c.getClientRects().length>0,after:c?.previousElementSibling===f,text:c?.textContent.replace(/\s+/g,' ').trim(),push:typeof Notification==='undefined'?'none':Notification.permission};});
 check(`Đ7. ${name}: Trang chủ giữ Nhóm chức năng, thẻ "Dùng CRM như app" nằm ngay dưới`,h.functions&&h.card&&h.after&&/Dùng CRM như app/.test(h.text)&&/màn hình chính|MH chính/.test(h.text),h);
 if(shotDir)await page.screenshot({path:`${shotDir}/dot7-trang-chu-${name}.png`});
 await page.click('#view-home .crm-app-card [data-app-card-close]');await page.waitForTimeout(300);
 const gone=await page.evaluate(()=>({card:!!document.querySelector('#view-home .crm-app-card'),saved:Number(localStorage.getItem('bn-app-card-hidden'))>0}));
 await open(page,'#/quotes',900);await open(page,'#/home',900);
 const still=await page.evaluate(()=>!!document.querySelector('#view-home .crm-app-card'));
 check(`Đ7. ${name}: bấm × ẩn thẻ, quay lại Trang chủ không hiện lại`,!gone.card&&gone.saved&&!still,{...gone,still});
 const meta=await page.evaluate(()=>[...document.querySelectorAll('meta[name="theme-color"]')].map(m=>[m.content,m.media||'']));
 check(`Đ7. ${name}: màu thanh trạng thái trên điện thoại là trắng như header`,meta[0]?.[0]==='#ffffff'&&/max-width: 850px/.test(meta[0]?.[1])&&meta[1]?.[0]==='#152238',meta);
 if(name==='chromium'){
  await page.addInitScript(TOUCH);await page.evaluate(TOUCH);
  // 1) Kéo xuống đầu danh sách Đơn hàng: hiện vòng tải lại, thả ra thì trang tải lại danh sách (GET /orders).
  await open(page,'#/orders',1600);
  const req=page.waitForRequest(r=>new URL(r.url()).pathname.endsWith('/orders')&&r.method()==='GET',{timeout:5000}).then(()=>true,()=>false);
  const p=await page.evaluate(()=>window.__gesture(195,300,195,520,{mid:()=>({on:document.querySelector('.crm-pull')?.classList.contains('is-on'),armed:document.querySelector('.crm-pull')?.classList.contains('is-armed')})}));
  const reloaded=await req;
  check(`Đ7. ${name}: kéo xuống đầu danh sách Đơn hàng hiện vòng tải lại và tải lại danh sách`,p.seen?.on&&p.seen?.armed&&p.blocked&&reloaded,{...p,reloaded});
  await page.waitForTimeout(700);
  const pulled=await page.evaluate(()=>document.querySelector('.crm-pull')?.classList.contains('is-on'));
  check(`Đ7. ${name}: tải lại xong thì vòng tải lại ẩn`,!pulled,pulled);
  // Kéo ngắn thì không tải lại; cuộn giữa danh sách thì không bắt cử chỉ.
  const short=page.waitForRequest(r=>new URL(r.url()).pathname.endsWith('/orders')&&r.method()==='GET',{timeout:1500}).then(()=>true,()=>false);
  await page.evaluate(()=>window.__gesture(195,300,195,340));
  check(`Đ7. ${name}: kéo ngắn không tải lại`,!(await short),null);
  // 2) Vuốt mép trái ở chi tiết đơn: quay lại danh sách như bấm nút quay lại.
  const href=await page.evaluate(()=>[...document.querySelectorAll('#view-orders a[href^="#/orders/"]')].find(a=>a.getClientRects().length)?.getAttribute('href'));
  if(href){
   await page.evaluate(h=>{location.hash=h;},href);await page.waitForTimeout(1600);
   const b=await page.evaluate(()=>window.__gesture(4,420,180,424,{mid:()=>document.querySelector('.crm-edge-back')?.classList.contains('is-armed')}));
   await page.waitForTimeout(900);
   const after=await page.evaluate(()=>location.hash);
   check(`Đ7. ${name}: vuốt mép trái ở chi tiết đơn quay lại danh sách`,b.seen&&!after.startsWith(href),{href,after,b});
   // Vuốt từ giữa màn (không phải mép) thì không quay lại.
   await page.evaluate(h=>{location.hash=h;},href);await page.waitForTimeout(1400);
   await page.evaluate(()=>window.__gesture(120,420,300,424));await page.waitForTimeout(600);
   const stay=await page.evaluate(()=>location.hash);
   check(`Đ7. ${name}: vuốt ngang giữa màn không quay lại`,stay===href,{href,stay});
  }else check(`Đ7. ${name}: có đơn mẫu để thử vuốt quay lại`,false,null);
  // 3) Kéo bảng "Thêm" xuống để đóng; kéo ngắn thì bảng trả về chỗ cũ.
  await open(page,'#/home',900);
  const openMore=()=>page.evaluate(()=>[...document.querySelectorAll('nav button')].find(x=>/Thêm/.test(x.textContent))?.click());
  await openMore();await page.waitForTimeout(600);
  const top=await page.evaluate(()=>Math.round(document.querySelector('dialog.crm-nav-sheet[open]')?.getBoundingClientRect().top||0));
  const follow=await page.evaluate(t=>window.__gesture(195,t+20,195,t+60,{steps:10,mid:()=>Math.round(document.querySelector('dialog.crm-nav-sheet').getBoundingClientRect().top)}),top);await page.waitForTimeout(400);
  const kept=await page.evaluate(()=>{const d=document.querySelector('dialog.crm-nav-sheet');return {open:d?.open,transform:d?.style.translate};});
  await page.evaluate(t=>window.__gesture(195,t+20,195,t+220,{steps:10}),top);await page.waitForTimeout(500);
  const closed=await page.evaluate(()=>!document.querySelector('dialog.crm-nav-sheet')?.open);
  check(`Đ7. ${name}: kéo bảng Thêm xuống đủ xa thì đóng, kéo ngắn thì bảng trả về`,top>=0&&follow.seen>=top+30&&kept.open&&!kept.transform&&closed,{top,follow:follow.seen,kept,closed});
  if(shotDir){await openMore();await page.waitForTimeout(500);await page.evaluate(t=>{const d=document.querySelector('dialog.crm-nav-sheet[open]');d.classList.add('crm-sheet-dragging');d.style.translate='0 70px';},top);
   await page.screenshot({path:`${shotDir}/dot7-keo-bang-${name}.png`});await page.keyboard.press('Escape');await page.waitForTimeout(300);}
  // 4) Ảnh vòng kéo tải lại đang kéo.
  if(shotDir){await open(page,'#/orders',1200);await page.evaluate(()=>{const p=document.querySelector('.crm-pull');p.classList.add('is-on','is-armed');p.style.setProperty('--crm-pull','70px');p.style.setProperty('--crm-pull-turn','1');});
   await page.screenshot({path:`${shotDir}/dot7-keo-tai-lai-${name}.png`});await page.evaluate(()=>{const p=document.querySelector('.crm-pull');p.classList.remove('is-on','is-armed');p.style.removeProperty('--crm-pull');});}
 }
 check(`Đ7. ${name}: không lỗi trang`,!errors.length,errors.slice(0,3));
 await context.close();
 if(name==='chromium'){
  const desk=await browser.newContext({viewport:{width:1280,height:800},locale:'vi-VN'});
  await desk.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  await desk.addInitScript(({token,user})=>{localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));},{token,user});
  const dp=await desk.newPage();await dp.goto(origin+'/index.html#/home');await dp.locator('#workspace').waitFor({state:'visible'});await dp.waitForTimeout(1800);
  const a=await dp.evaluate(()=>({card:!!document.querySelector('.crm-app-card')?.getClientRects().length,pull:!!document.querySelector('.crm-pull')?.getClientRects().length,edge:!!document.querySelector('.crm-edge-back')?.getClientRects().length}));
  check('Đ7. máy tính 1280px: không có thẻ "Dùng CRM như app", vòng tải lại, mũi tên vuốt',!a.card&&!a.pull&&!a.edge,a);
  await desk.close();
 }
}
// ─── Bước 7b (cách A): mất mạng vẫn mở lại được CRM từ vỏ app đã lưu (tệp nền push-sw.js), dữ liệu không lưu thêm.
async function offlineShell(browser,name){
 if(name!=='chromium')return; // WebKit của Playwright trên Linux không giả lập mất mạng cho tệp nền
 const {context,page,errors}=await session(browser,name);
 await open(page,'#/orders',1600);await page.waitForTimeout(2500);
 const sw=await page.evaluate(async()=>{const c=await caches.open('bn-shell-v1');const keys=(await c.keys()).map(r=>r.url);
  return {ctrl:!!navigator.serviceWorker.controller,n:keys.length,html:keys.some(u=>/index\.html$/.test(u)),api:keys.some(u=>/\/api\//.test(u)),js:keys.filter(u=>/\.js(\?|$)/.test(u)).length};});
 check(`Đ7b. ${name}: tệp nền đã cài cho máy chưa bật thông báo, lưu trang và file vỏ app, không lưu API`,sw.ctrl&&sw.html&&sw.js>=20&&!sw.api,sw);
 await context.setOffline(true);
 await page.reload({waitUntil:'domcontentloaded'}).catch(()=>{});await page.waitForTimeout(4500);
 const off=await page.evaluate(()=>({ws:!document.querySelector('#workspace')?.hidden,startup:!document.querySelector('#app-startup')?.hidden,bar:!document.querySelector('.crm-offline-bar')?.hidden,h1:document.querySelector('main > .view:not([hidden]) h1')?.textContent?.trim()}));
 check(`Đ7b. ${name}: mất mạng mở lại CRM vẫn hiện khung app và trang đang xem, có dải Mất mạng`,off.ws&&!off.startup&&off.bar&&/Đơn/.test(off.h1||''),off);
 if(shotDir)await page.screenshot({path:`${shotDir}/dot7b-mat-mang-${name}.png`});
 await context.setOffline(false);
 await page.reload({waitUntil:'domcontentloaded'});await page.locator('#workspace').waitFor({state:'visible'});await page.waitForTimeout(2500);
 const on=await page.evaluate(()=>({bar:!document.querySelector('.crm-offline-bar')?.hidden,cards:document.querySelectorAll('#view-orders a[href^="#/orders/"]').length}));
 check(`Đ7b. ${name}: có mạng lại thì tải dữ liệu mới như thường, hết dải Mất mạng`,!on.bar&&on.cards>0,on);
 await context.close();
}
const shotDir=process.env.SHOT_DIR||'';
if(shotDir)await mkdir(shotDir,{recursive:true});
// ─── PR tiếp theo sau #1156/#1158: mục 1 (không có Popover), 2 (số tiền 1 dòng), 5 (vùng bấm mã chứng từ), 6 (menu ⋯ khi mất mạng), 7 (đổi trang từ bảng thanh dưới).
const NO_POPOVER=()=>{for(const k of ['showPopover','hidePopover','togglePopover','popover'])delete HTMLElement.prototype[k];};
// Ném lỗi ở lần tạo biểu tượng thứ 9 bên trong mobile-shell.js (sau khi header ⋯ đã gắn vào trang, trước khi nút nổi xong).
const THROW_IN_SHELL=()=>{const orig=Document.prototype.createElementNS;let n=0;window.__shellThrew=false;Document.prototype.createElementNS=function(...a){if(/mobile-shell\.js/.test(new Error().stack||'')&&++n===9){window.__shellThrew=true;throw new Error('lỗi thử trong cài menu');}return orig.apply(this,a);};};
async function ctxAt(browser,name,{width=390,height=844,init=null}={}){
 const device=name==='webkit'?{...pw.devices['iPhone 13'],viewport:{width,height}}:{viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:2};
 const context=await browser.newContext({...device,locale:'vi-VN'});
 await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
 await context.addInitScript(({token,user})=>{localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));},{token,user});
 if(init)await context.addInitScript(init);
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(origin+'/index.html#/orders');await page.locator('#workspace').waitFor({state:'visible'});await page.waitForTimeout(1500);
 return {context,page,errors};
}
const SHELL_PROBE=()=>{
 const shown=n=>{if(!n||!n.isConnected)return false;const s=getComputedStyle(n);if(s.display==='none'||s.visibility==='hidden')return false;const r=n.getBoundingClientRect();return r.width>0&&r.height>0;};
 const at=n=>{const r=n.getBoundingClientRect();return document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);};
 const hit=n=>{if(!shown(n))return false;const e=at(n);return !!e&&(e===n||n.contains(e));};
 const desc=e=>e?e.tagName.toLowerCase()+(e.id?'#'+e.id:'')+(typeof e.className==='string'&&e.className?'.'+e.className.trim().split(/\s+/)[0]:''):null;
 const one=sel=>{const n=document.querySelector(sel);if(!n)return {exists:false};const h=hit(n);return {exists:true,hiddenAttr:n.hidden,shown:shown(n),hit:h,...(!h&&shown(n)?{coveredBy:desc(at(n))}:{})};};
 return {ready:document.documentElement.classList.contains('crm-shell-ready'),threw:window.__shellThrew??null,popover:'showPopover' in HTMLElement.prototype,
  headMore:one('.crm-head-more'),fab:one('.crm-fab-trigger'),headMenu:!!document.querySelector('#crm-head-menu'),fabMenu:!!document.querySelector('#crm-fab-menu'),
  bellTotal:!!document.querySelector('.crm-bell-total'),bellApprovals:!!document.querySelector('.crm-bell-approvals'),bellBadge:one('#staff-bell .bell-badge'),
  chat:one('#chat-launcher'),lookup:one('#quick-lookup'),approval:one('#approval-launcher'),account:one('#account-button-m'),home:one('.topbar .home-entry'),back:one('#page-back'),
  frame:document.documentElement.classList.contains('crm-app-frame'),frameLookup:one('.crm-frame-lookup'),frameChat:one('.crm-frame-chat'),createFab:one('.crm-create-fab'),
  appShell:!!document.querySelector('.crm-offline-bar'),sw:document.documentElement.scrollWidth,W:innerWidth};
};
// Đường vào Tài khoản → Đăng xuất: hiện và bấm trúng (không bấm Đăng xuất thật).
async function accountPath(page){
 // Khung app: Tài khoản nằm đầu bảng "Thêm" (thanh dưới).
 const viaMore=await page.evaluate(()=>document.documentElement.classList.contains('crm-app-frame'));
 const viaMenu=!viaMore&&await page.locator('.crm-head-more').isVisible().catch(()=>false);
 // Bấm như người dùng; nếu Playwright không chờ được phần tử "ổn định" (WebKit) thì bấm thẳng phần tử và ghi lại.
 let fallback=false;const tap=async loc=>{try{await loc.click({timeout:5000});}catch{fallback=true;await loc.evaluate(n=>n.click());}};
 if(viaMore){await tap(page.locator('.crm-mobile-nav [data-mobile-nav-group=more]'));await page.waitForTimeout(400);await tap(page.locator('.crm-nav-sheet .crm-frame-more-item',{hasText:'Tài khoản'}));}
 else if(viaMenu){await tap(page.locator('.crm-head-more'));await page.waitForTimeout(300);await tap(page.locator('#crm-head-menu .crm-shell-item',{hasText:'Tài khoản'}));}
 else if(await page.locator('#account-button-m').isVisible().catch(()=>false))await tap(page.locator('#account-button-m'));
 else return {via:'none',logout:false};
 await page.waitForTimeout(300);
 const logout=await page.evaluate(()=>{const n=document.querySelector('#logout');if(!n||n.closest('[hidden]'))return false;const r=n.getBoundingClientRect();if(!r.width)return false;const e=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return e===n||n.contains(e);});
 await page.keyboard.press('Escape');await page.mouse.click(5,300);await page.waitForTimeout(200);
 return {via:viaMore?'Thêm → Tài khoản':viaMenu?'menu ⋯':'nút Tài khoản',logout,...(fallback?{clickFallback:true}:{})};
}
async function shellCase(browser,name,width,mode){
 const init=mode==='b'?NO_POPOVER:mode==='c'?THROW_IN_SHELL:null;
 const {context,page,errors}=await ctxAt(browser,name,{width,height:width>400?932:width>380?844:800,init});
 // iPhone (Safari không phải app đã thêm vào màn hình chính): dải gợi ý "Thêm vào MH chính" nằm đè đầu trang tới khi bấm ×.
 // Có từ trước, không thuộc PR này: đóng như người dùng rồi mới kiểm nút.
 const pushHint=await page.locator('.push-hint button').count();if(pushHint){await page.locator('.push-hint button').evaluate(b=>b.click());await page.waitForTimeout(200);}
 const p=await page.evaluate(SHELL_PROBE);p.pushHint=!!pushHint;const acc=await accountPath(page);
 if(shotDir&&width===390)await page.screenshot({path:`${shotDir}/shell-${mode}-${name}-390.png`});
 await context.close();
 const oldVisible=['chat','lookup','approval'].filter(k=>p[k].exists&&!p[k].hiddenAttr);
 const newSet=p.headMore.shown||p.fab.shown;
 const oldSet=oldVisible.some(k=>p[k].shown);
 let pass,why;
 // Khung app: header có Tra giá, Tin nhắn (bấm trúng); không còn nút ⋯, không còn nút nổi tin nhắn; Tài khoản → Đăng xuất qua "Thêm".
 if(mode==='a'){pass=p.frame&&p.frameLookup.hit&&(!p.chat.exists||p.chat.hiddenAttr||p.frameChat.hit)&&!p.headMore.shown&&!p.fab.shown&&!oldSet&&!p.account.shown&&acc.logout&&p.sw<=p.W;why={frameLookup:p.frameLookup,frameChat:p.frameChat,headMore:p.headMore,fab:p.fab,old:oldVisible.map(k=>[k,p[k].shown]),acc};}
 else{const oldOk=oldVisible.every(k=>p[k].shown&&p[k].hit);
  // Nút Trở lại (nếu đang hiện) không bị chuông vàng đè.
  pass=oldOk&&!p.frame&&(!p.back.shown||p.back.hit)&&!newSet&&!p.headMenu&&!p.fabMenu&&!p.bellTotal&&!p.bellApprovals&&p.account.shown&&p.account.hit&&acc.logout&&p.sw<=p.W&&(mode!=='c'||p.threw===true)&&p.appShell;
  why={oldVisible:oldVisible.map(k=>[k,p[k]]),account:p.account,back:p.back,newSet,dở:{headMenu:p.headMenu,fabMenu:p.fabMenu,bellTotal:p.bellTotal},acc,threw:p.threw,appShell:p.appShell,sw:p.sw,errors:errors.slice(0,2)};}
 result.metrics.shell??={};result.metrics.shell[`${mode}-${name}-${width}`]={...p,acc,errors:errors.slice(0,3)};
 return {pass,why};
}
async function followup(browser,name){
 const label={a:'có Popover',b:'không có Popover',c:'lỗi khi cài menu'};
 // Mục 1: a) có Popover, b) xoá showPopover/popover, c) ném lỗi trong hàm cài menu.
 for(const width of name==='webkit'?[390]:[360,390,430])for(const mode of name==='webkit'?['a','b']:['a','b','c']){
  const r=await shellCase(browser,name,width,mode);check(`M1${mode}. ${name} ${width}px ${label[mode]}: ${mode==='a'?'khung app: Tra giá, Tin nhắn trên header, không ⋯, không nút nổi tin nhắn, Thêm → Tài khoản → Đăng xuất được':'nút cũ hiện đủ, bấm được, không menu dở, không 2 bộ nút'}`,r.pass,r.why);
 }
 // Mục 7: thời gian từ lúc bấm một trang trong bảng thanh dưới tới khi đổi hash; Back/Forward đúng từng màn.
 {const {context,page}=await ctxAt(browser,name,{width:390,height:844});const times=[];let backOk=true;const trail=[];
  // Khung app: ô Bán hàng / Kho / Tiền vào thẳng trang; bảng chọn trang chỉ còn ở ô "Thêm".
  for(const [from,group,to] of [['#/deliveries','more','#/customers'],['#/customers','more','#/tasks'],['#/tasks','more','#/suppliers']]){
   await open(page,from,1000);
   const link=page.locator(`.crm-mobile-nav [data-mobile-nav-group=${group}]`);if(!await link.count()){times.push({from,to,ms:null,skip:'không có ô '+group});continue;}
   await link.click();await page.waitForTimeout(400);
   const target=page.locator(`.crm-nav-sheet-list a[href="${to}"]:not(.crm-nav-continue)`).first();if(!await target.count()){times.push({from,to,ms:null,skip:'không có '+to});await page.keyboard.press('Escape');continue;}
   await page.evaluate(()=>{window.__navT=null;const t0=performance.now();window.__navT0=t0;addEventListener('hashchange',()=>{window.__navT=Math.round(performance.now()-window.__navT0);},{once:true});document.addEventListener('pointerdown',()=>{window.__navT0=performance.now();},{once:true,capture:true});});
   await target.click();await page.waitForFunction(()=>window.__navT!==null,null,{timeout:3000}).catch(()=>{});
   const ms=await page.evaluate(()=>window.__navT);times.push({from,to,ms});await page.waitForTimeout(600);trail.push(from,to);
  }
  // Back lùi đúng từng màn (không dừng ở mục history thừa của bảng đã đóng), Forward đi lại đúng.
  const seen=[];for(let i=0;i<3;i++){await page.goBack();await page.waitForTimeout(700);seen.push(await page.evaluate(()=>location.hash));}
  const fwd=[];for(let i=0;i<2;i++){await page.goForward();await page.waitForTimeout(700);fwd.push(await page.evaluate(()=>location.hash));}
  await context.close();
  result.metrics['navSheet-'+name]={times,back:seen,forward:fwd};
  const measured=times.filter(t=>t.ms!==null);
  check(`M7. ${name}: chọn trang trong bảng "Thêm" đổi hash < 300ms (không chờ hết 400ms)`,measured.length>0&&measured.every(t=>t.ms<300),times);
  check(`M7. ${name}: Back lùi đúng từng màn, Forward đi lại đúng`,seen.join()===['#/tasks','#/customers','#/deliveries'].join()&&fwd.join()===['#/customers','#/tasks'].join(),{back:seen,forward:fwd});
 }
 if(name!=='chromium')return;
 // Máy tính 1280px không đổi: vị trí/kích thước từng phần tử đang hiện giống hệt bản main.
 {const {context,page}=await ctxAt(browser,name,{width:1280,height:800});const desk={};
  for(const hash of ['#/home','#/orders','#/orders/'+order.id,'#/quotes/'+draftQuote.id,'#/quotes/new','#/contracts','#/receivables','#/cashbook','#/payroll','#/customers/'+customerId,'#/tasks']){
   await open(page,hash,1500);
   const rects=()=>page.evaluate(()=>{const out=[];let i=0;for(const n of document.body.querySelectorAll('*')){i++;if(n.closest('script,style,svg *,.toasts'))continue;const r=n.getBoundingClientRect();if(!r.width||!r.height)continue;const st=getComputedStyle(n);if(st.visibility==='hidden')continue;out.push(n.tagName+(n.id?'#'+n.id:'')+(typeof n.className==='string'&&n.className?'.'+n.className.trim().split(/\s+/)[0]:'')+'@'+[r.left,r.top,r.width,r.height].map(v=>Math.round(v*10)/10).join(','));}return out;});
   // Đo 2 lần: trang tự đổi giữa hai lần đo (giờ tương đối, thứ tự việc…) thì ghi "không ổn định", không so với main.
   const k=hash.split('/')[1]+(hash.split('/')[2]?'-detail':''),one=await rects();await page.waitForTimeout(800);const two=await rects();
   desk[k]=one.join('|')===two.join('|')?one:['(không ổn định)'];
  }
  await context.close();
  result.metrics.desktop=Object.fromEntries(Object.entries(desk).map(([k,v])=>[k,v.length]));result.desktopRects=desk;
  if(baseline?.desktopRects){const diff=[];for(const [k,v] of Object.entries(desk)){const b=baseline.desktopRects[k]||[];if(v[0]==='(không ổn định)'||b[0]==='(không ổn định)'){result.metrics.desktopUnstable=[...(result.metrics.desktopUnstable||[]),k];continue;}if(v.join('|')!==b.join('|')){const i=v.findIndex((x,j)=>x!==b[j]);diff.push(k+': '+v.length+' vs '+b.length+' phần tử, khác đầu tiên '+(v[i]||'-')+' ≠ '+(b[i]||'-'));}}
   check('Máy tính 1280px: vị trí và kích thước mọi phần tử giống hệt main (11 trang)',!diff.length,diff.slice(0,5));}
 }
 // Mục 2: số tiền không xuống dòng giữa số và "đ" hay giữa chữ số, ở 360px, dữ liệu mẫu thật (không chèn phần tử giả).
 {const {context,page}=await ctxAt(browser,name,{width:360,height:800});const pages={};const broken=[],hscroll=[];
  const targets=[['Đơn hàng','#/orders'],['Đơn hàng (chi tiết, tỷ)','#/orders/'+bigOrder.id],['Công nợ','#/receivables'],['Báo giá (chi tiết)','#/quotes/'+bigQuote.id],['Báo giá (form)','#/quotes/'+draftQuote.id],['HĐKT','#/contracts'],['HĐKT (chi tiết)','#/contracts/'+contract.id],['Sổ quỹ','#/cashbook'],['Lương','#/payroll'],['Trang chủ','#/home'],['Tài chính & KPI','#/finance']];
  for(const [label,hash] of targets){
   await open(page,hash,1500);
   const r=await page.evaluate(()=>{const bad=[];let n,count=0;const main=document.querySelector('#crm-main');/* trang đăng nhập cũng có <main> (ẩn) */const w=document.createTreeWalker(main,NodeFilter.SHOW_TEXT);
    const vis=t=>{const e=t.parentElement;return e&&!e.closest('[hidden],dialog:not([open]),script,style,option')&&e.getClientRects().length;};
    while((n=w.nextNode())){if(!vis(n))continue;const t=n.textContent;const re=/-?\d{1,3}(?:\.\d{3})+(?:,\d+)?(?:[ \u00a0\u202f]?(?:đ|₫))?/g;let m;
     while((m=re.exec(t))){const r=document.createRange();r.setStart(n,m.index);r.setEnd(n,m.index+m[0].length);const rects=[...r.getClientRects()].filter(x=>x.width>0);if(!rects.length)continue;count++;
      const tops=new Set(rects.map(x=>Math.round(x.top)));if(tops.size>1){const el=n.parentElement;bad.push(m[0].replace(/\u00a0/g,'⍽')+' ['+el.tagName.toLowerCase()+(el.className?'.'+String(el.className).split(' ')[0]:'')+']');}}}
    return {bad,count,sw:document.documentElement.scrollWidth,W:innerWidth};});
   pages[label]={count:r.count,broken:r.bad.length};if(r.bad.length)broken.push(label+': '+r.bad.slice(0,4).join(', '));if(r.sw>r.W)hscroll.push(label+' '+r.sw);
   if(shotDir&&/tỷ|Công nợ|Sổ quỹ|Lương/.test(label))await page.screenshot({path:`${shotDir}/money-${label.replace(/[^a-zA-Zà-ỹ]+/g,'-')}-360.png`,fullPage:false});
  }
  result.metrics.money360=pages;
  if(shotDir){await open(page,'#/finance',1500);await page.locator('.fn-metric strong',{hasText:/\d\.\d{3}\.\d{3}\.\d{3}/}).first().evaluate(n=>n.scrollIntoView({block:'center'})).catch(()=>{});await page.screenshot({path:`${shotDir}/money-tai-chinh-360.png`});}
  await context.close();
  if(shotDir){const c390=await ctxAt(browser,name,{width:390,height:844});await open(c390.page,'#/finance',1500);await c390.page.locator('.fn-metric strong',{hasText:/\d\.\d{3}\.\d{3}\.\d{3}/}).first().evaluate(n=>n.scrollIntoView({block:'center'})).catch(()=>{});await c390.page.screenshot({path:`${shotDir}/money-tai-chinh-390.png`});await c390.context.close();}
  check('M2. 360px: không số tiền nào xuống dòng giữa số và "đ" hoặc giữa các chữ số',!broken.length,{broken,pages});
  check('M2. 360px: không trang nào cuộn ngang',!hscroll.length,hscroll);
 }
 // Mục 5: mã chứng từ trong khối tiến trình: điểm ở mép trên/dưới của từng mã phải trả về chính mã đó.
 {const {context,page}=await ctxAt(browser,name,{width:360,height:800});const bad=[],blocks=[];
  for(const hash of ['#/orders/'+docOrder.id,'#/orders/'+order.id,'#/contracts/'+contract.id]){
   await open(page,hash,1800);
   const r=await page.evaluate(async()=>{const out={bad:[],blocks:[]};
    for(const box of document.querySelectorAll('main .progress-doc-links')){if(!box.getClientRects().length)continue;box.scrollIntoView({block:'center'});await new Promise(r=>setTimeout(r,60));
     const links=[...box.querySelectorAll('a')];const lines=new Set(links.flatMap(a=>[...a.getClientRects()].map(x=>Math.round(x.top))));out.blocks.push({links:links.length,lines:lines.size,text:box.textContent.trim().slice(0,80)});
     for(const a of links)for(const rect of a.getClientRects()){const x=rect.left+Math.min(rect.width/2,20);for(const [edge,y] of [['trên',rect.top+1],['dưới',rect.bottom-1]]){const e=document.elementFromPoint(x,y);const got=e?.closest('a');if(got!==a)out.bad.push(a.textContent.trim()+' mép '+edge+' → '+(got?got.textContent.trim():e?.tagName));}}}
    return out;});
   bad.push(...r.bad.map(b=>hash.split('/')[1]+': '+b));blocks.push(...r.blocks);
   if(shotDir&&hash.includes(docOrder.id))await page.screenshot({path:`${shotDir}/doc-links-360.png`});
  }
  await context.close();result.metrics.docLinks={blocks,bad};
  check('M5. 360px: có khối mã chứng từ xuống ≥ 2 dòng để kiểm',blocks.some(b=>b.lines>=2),blocks);
  check('M5. 360px: mép trên/dưới của từng mã trả về chính mã đó (vùng nới không chồng)',blocks.length>0&&!bad.length,bad.slice(0,6));
 }
 // Mục 6: mất mạng, 360px, tai thỏ 47px: menu ⋯ nằm ngay dưới header, không đè.
 {const {context,page}=await ctxAt(browser,name,{width:360,height:800});
  await page.addStyleTag({content:':root{--crm-safe-top:47px!important}'});await open(page,'#/orders',900);
  const measure=async()=>{const m={};if(await page.locator('.crm-head-more').isVisible()){await page.locator('.crm-head-more').click();await page.waitForTimeout(250);
    Object.assign(m,await page.evaluate(()=>{const t=document.querySelector('.topbar').getBoundingClientRect(),h=document.querySelector('#crm-head-menu')?.getBoundingClientRect();return {topbarTop:Math.round(t.top),topbarBottom:Math.round(t.bottom),menuTop:h?Math.round(h.top):null};}));
    await page.locator('#crm-head-menu .crm-shell-item',{hasText:'Tài khoản'}).click();await page.waitForTimeout(250);
    m.accountTop=await page.evaluate(()=>{const a=document.querySelector('#account-menu');return a&&!a.hidden?Math.round(a.getBoundingClientRect().top):null;});
    await page.mouse.click(5,400);await page.keyboard.press('Escape');await page.waitForTimeout(200);}
   else if(await page.evaluate(()=>document.documentElement.classList.contains('crm-app-frame'))){
    // Khung app: Tài khoản mở từ "Thêm".
    m.frame=true;Object.assign(m,await page.evaluate(()=>{const t=document.querySelector('.topbar').getBoundingClientRect();return {topbarTop:Math.round(t.top),topbarBottom:Math.round(t.bottom)};}));
    await page.locator('.crm-mobile-nav [data-mobile-nav-group=more]').click();await page.waitForTimeout(400);
    await page.locator('.crm-nav-sheet .crm-frame-more-item',{hasText:'Tài khoản'}).click();await page.waitForTimeout(300);
    m.accountTop=await page.evaluate(()=>{const a=document.querySelector('#account-menu');return a&&!a.hidden?Math.round(a.getBoundingClientRect().top):null;});
    await page.mouse.click(5,400);await page.keyboard.press('Escape');await page.waitForTimeout(200);}
   return m;};
  const online=await measure();
  await context.setOffline(true);await page.evaluate(()=>dispatchEvent(new Event('offline')));await page.waitForTimeout(400);
  const off=await measure();
  if(shotDir&&await page.locator('.crm-head-more').isVisible()){await page.locator('.crm-head-more').click();await page.waitForTimeout(250);await page.screenshot({path:`${shotDir}/offline-menu-360.png`});await page.keyboard.press('Escape');}
  await context.setOffline(false);await page.evaluate(()=>dispatchEvent(new Event('online')));await page.waitForTimeout(400);
  const back=await measure();await context.close();
  result.metrics.offlineMenu={online,off,back};
  check('M6. mất mạng 360px (tai thỏ 47px): menu ⋯ nằm ngay dưới header, không đè (khung app: không còn ⋯)',off.frame?off.menuTop===undefined:off.menuTop!=null&&off.menuTop>=off.topbarBottom-0.5&&off.menuTop-off.topbarBottom<=12,{online,off});
  check('M6. mất mạng 360px: menu Tài khoản cũng nằm dưới header, không đè',off.accountTop!=null&&off.accountTop>=off.topbarBottom-0.5&&off.accountTop-off.topbarBottom<=12,{online,off});
  check('M6. có mạng lại: menu ⋯ về vị trí cũ',JSON.stringify(back)===JSON.stringify(online),{online,back});
 }
}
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
        for(const y of [rect.top+0.5,rect.bottom-0.5]){if(y<0||y>innerHeight)continue;const e=document.elementFromPoint(x,y);const link=e?.closest('a[href]');if(link&&link!==a&&!a.contains(link)&&!link.closest('.crm-mobile-nav,.topbar'))bad.push(a.textContent.trim().slice(0,24)+' × '+link.textContent.trim().slice(0,24));}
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
    { const hh=await page.evaluate(()=>document.querySelector('.topbar').getBoundingClientRect().height); check('2. header khung app cao 52px (main '+(baseline?.metrics?.header??'?')+'px)',Math.abs(hh-52)<1,hh); }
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
    // 5. Thanh dưới (khung app): ô Bán hàng vào thẳng màn đã nhớ của ô (chi tiết đơn), ô đang mở tô sáng; Back/Forward/F5 đúng.
    await open(page,'#/quotes/new',1200);await open(page,'#/orders/'+order.id,1500);const orderHash=await page.evaluate(()=>location.hash);
    await open(page,'#/deliveries',1200);
    const sellHref=await page.locator('.crm-mobile-nav [data-mobile-nav-group=sell]').getAttribute('href');
    check('5. ô Bán hàng trỏ thẳng màn đã nhớ (không mở bảng chọn)',sellHref===orderHash,sellHref);
    await page.locator('.crm-mobile-nav [data-mobile-nav-group=sell]').click();await page.waitForTimeout(1200);
    const sheetOpen=await page.evaluate(()=>!!document.querySelector('.crm-nav-sheet')?.open);
    const cur=()=>page.evaluate(()=>[location.hash,[...document.querySelectorAll('.crm-mobile-nav>[aria-current=page]')].map(n=>n.dataset.mobileNavGroup).join(',')]);
    let [h,c]=await cur();check('5. bấm Bán hàng về đúng màn đã nhớ, ô Bán hàng tô sáng, không mở bảng',h===orderHash&&c==='sell'&&!sheetOpen,[h,c,sheetOpen]);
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

    // 6. Số tiền không ngắt giữa chữ số ở 360px, trang không cuộn ngang.
    const narrow=await session(browser,name,{width:360,height:800});
    const broken=[];let hscroll=[];
    for(const hash of ['#/orders','#/orders/'+order.id,'#/receivables','#/contracts','#/quotes/'+draftQuote.id,'#/customers/'+customerId,'#/home','#/cashbook','#/finance','#/payroll']){
     await open(narrow.page,hash,1200);
     const r=await narrow.page.evaluate(()=>{const bad=[];const w=document.createTreeWalker(document.querySelector('#crm-main'),NodeFilter.SHOW_TEXT);let n;
      while((n=w.nextNode())){const t=n.textContent;const re=/-?\d{1,3}(?:\.\d{3})+(?:,\d+)?\s?(?:đ|₫)?/g;let m;while((m=re.exec(t))){const r=document.createRange();r.setStart(n,m.index);r.setEnd(n,m.index+m[0].replace(/\s?(đ|₫)$/,'').length);const rects=[...r.getClientRects()].filter(x=>x.width>0);if(!rects.length)continue;const tops=new Set(rects.map(x=>Math.round(x.top)));if(tops.size>1)bad.push(m[0]);}}
      return {bad,sw:document.documentElement.scrollWidth,W:innerWidth};});
     if(r.bad.length)broken.push(hash+': '+r.bad.slice(0,3).join(', '));if(r.sw>r.W)hscroll.push(hash+' '+r.sw);
    }
    // Số hàng tỷ: đơn mẫu thật (bigOrder) có trong danh sách, không chèn phần tử giả.
    check('6. 360px: không có số tiền nào ngắt dòng giữa chữ số',!broken.length,{broken});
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
   try{await followup(browser,name);}catch(e){check(`${name}: bộ test mục 1–7 chạy hết, không lỗi`,false,String(e.message).split('\n')[0]);}
   try{await appFrame(browser,name);}catch(e){check(`${name}: bộ test khung app chạy hết, không lỗi`,false,String(e.message).split('\n')[0]);}
   try{await sales(browser,name);}catch(e){check(`${name}: bộ test Đợt 2 chạy hết, không lỗi`,false,String(e.message).split('\n')[0]);}
   try{await detail(browser,name);}catch(e){check(`${name}: bộ test bước 4 chạy hết, không lỗi`,false,String(e.message).split('\n')[0]);}
   try{await quoteForm(browser,name);}catch(e){check(`${name}: bộ test bước 5 chạy hết, không lỗi`,false,String(e.message).split('\n')[0]);}
   try{await khoTien(browser,name);}catch(e){check(`${name}: bộ test bước 6 chạy hết, không lỗi`,false,String(e.message).split('\n')[0]);}
   try{await offlineShell(browser,name);}catch(e){check(`${name}: bộ test bước 7b chạy hết, không lỗi`,false,String(e.message).split('\n')[0]);}
   try{await appFeel(browser,name);}catch(e){check(`${name}: bộ test bước 7 chạy hết, không lỗi`,false,String(e.message).split('\n')[0]);}
  }finally{await browser.close();}
 }
}finally{
 await writeFile(out,JSON.stringify(result,null,1));
 server.close();await f.client.close();
}
const failed=result.checks.filter(c=>!c.pass);
console.log(failed.length?`app-shell-behavior: ${failed.length} điều kiện không đạt`:'app-shell-behavior: đạt');
if(failed.length&&process.env.STRICT!=='0')process.exitCode=1;
