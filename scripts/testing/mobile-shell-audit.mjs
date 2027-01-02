/**
 * Kiểm khung giao diện điện thoại (header, nút nổi, thanh hành động, bottom nav, nhóm điều hướng, form Báo giá).
 * Router thật + PGlite mới (dữ liệu mẫu), không gọi production/Sapo/GHN; mọi request ngoài localhost bị chặn.
 * AUDIT_PHASE=before|after  MOBILE_SCREENSHOT_DIR=<thư mục>  AUDIT_STRICT=1 → lỗi nếu vi phạm điều kiện sau sửa.
 * Ghi <dir>/audit.json: số liệu từng route × khổ, bảng route → nhóm nav, danh sách hành động mỗi trang.
 */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {setup} from '../../tests/helpers/pos-fixture.ts';
import {customers} from '../../src/modules/customers/schema.ts';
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
  const data={...r.data};if(r.cookie)data.sessionToken=r.cookie.split('=')[1];if(route==='/logout')data.sessionToken='';
  res.writeHead(r.status,{'content-type':'application/json'}).end(JSON.stringify(data));return;
 }
 res.setHeader('Content-Type',path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.ttf')?'font/ttf':path.endsWith('.svg')?'image/svg+xml':'text/html;charset=utf-8');
 let data=await readFile(root+(path==='/'?'index.html':path));
 if(path==='/'||path==='/index.html')data=Buffer.from(data.toString().replace('<head>','<head><meta name="bn-api" content="/api/staff">'));
 res.end(data);
}catch(e){res.writeHead(e.code==='ENOENT'?404:500).end(String(e.message));}}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
const dir=process.env.MOBILE_SCREENSHOT_DIR||'/tmp/mobile-shell/'+phase;await mkdir(dir,{recursive:true});
// Route tối thiểu theo yêu cầu + 1 trang mở từ "Thêm" (Chăm sóc khách).
const routes=[['home','#/home'],['quotes','#/quotes'],['quote-new','#/quotes/new'],['quote-edit','#/quotes/'+draftQuote.id],['orders','#/orders'],['order-detail','#/orders/'+order.id],['contracts','#/contracts'],['customers','#/customers'],['customer-detail','#/customers/'+customerId],['receivables','#/receivables'],['deliveries','#/deliveries'],['stock-moves','#/stock-moves'],['stocktake','#/stocktake'],['cash','#/cash'],['cashbook','#/cashbook'],['tasks','#/tasks'],['pos','#/pos'],['payroll','#/payroll'],['care','#/care']];
const widths=(process.env.AUDIT_SIZES||'360x800,390x844,430x932,1280x800').split(',').map(s=>s.split('x').map(Number));
const report={phase,rows:[],navTable:[],actions:{},flows:{},errors:[]};
// Chạy trong trang: số liệu bố cục của route đang mở.
function measure(){
 const W=innerWidth,H=innerHeight,shown=n=>{if(!n||!n.isConnected||n.closest('[hidden],[inert],dialog:not([open])'))return false;const pop=n.closest('[popover]');if(pop&&!pop.matches(':popover-open'))return false;const s=getComputedStyle(n);if(s.visibility==='hidden'||Number(s.opacity)===0)return false;const r=n.getBoundingClientRect();return r.width>0&&r.height>0;};
 const label=n=>(n.getAttribute('aria-label')||n.textContent||n.getAttribute('title')||n.id||n.tagName).replace(/\s+/g,' ').trim().slice(0,40);
 const R=n=>{const r=n.getBoundingClientRect();return{x:Math.round(r.left),y:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height)};};
 const hit=(a,b)=>a.x<b.x+b.w-1&&b.x<a.x+a.w-1&&a.y<b.y+b.h-1&&b.y<a.y+a.h-1;
 const view=[...document.querySelectorAll('main>.view')].find(shown);
 const clipped=n=>{for(let p=n.parentElement;p&&p!==document.body;p=p.parentElement){const s=getComputedStyle(p);if(/(auto|scroll|hidden|clip)/.test(s.overflowX))return true;}return false;};
 const interactive=[...document.querySelectorAll('a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button]')].filter(shown);
 const outside=interactive.filter(n=>{const r=n.getBoundingClientRect();return(r.right>W+1||r.left<-1)&&!clipped(n);}).map(n=>({label:label(n),...R(n)}));
 const outsideClipped=interactive.filter(n=>{const r=n.getBoundingClientRect();return(r.right>W+1||r.left<-1)&&clipped(n);}).length;
 const topbar=document.querySelector('.topbar');const topShown=shown(topbar);
 const headerItems=topShown?interactive.filter(n=>topbar.contains(n)):[];
 const fixedTop=topShown?interactive.filter(n=>!topbar.contains(n)&&getComputedStyle(n).position==='fixed'&&hit(R(n),R(topbar))):[];
 const head=[...headerItems,...fixedTop];const headerOverlaps=[];for(let i=0;i<head.length;i++)for(let j=i+1;j<head.length;j++)if(!head[i].contains(head[j])&&!head[j].contains(head[i])&&hit(R(head[i]),R(head[j])))headerOverlaps.push(label(head[i])+' × '+label(head[j]));
 const title=document.querySelector('#breadcrumb');const titleShown=shown(title);const lh=titleShown?parseFloat(getComputedStyle(title).lineHeight)||16:0;
 const bells=[...document.querySelectorAll('#staff-bell .bell,#approval-launcher,.crm-bell')].filter(shown).map(label);
 const navItems=[...document.querySelectorAll('.crm-mobile-nav>a,.crm-mobile-nav>button')].filter(shown);
 const nav=document.querySelector('.crm-mobile-nav');const navRect=shown(nav)?R(nav):null;
 const navCurrent=navItems.filter(n=>n.getAttribute('aria-current')==='page').map(n=>n.dataset.mobileNavGroup||label(n));
 const sideActive=[...document.querySelectorAll('.sidebar [data-nav].active,.sidebar [data-home-link].active')].filter(n=>!n.hidden).map(n=>n.dataset.nav||'home');
 const fabs=[...document.querySelectorAll('#chat-launcher,#quick-lookup,#approval-launcher,.crm-fab-trigger,.mobile-action-trigger')].filter(n=>shown(n)&&getComputedStyle(n).position==='fixed'&&!document.body.classList.contains('chat-fab-tucked')||n.matches('.crm-fab-trigger')&&shown(n));
 const saveButtons=[...document.querySelectorAll('#view-editor button,#view-editor [type=submit]')].filter(n=>shown(n)&&/^(Lưu|Lưu & gửi duyệt|Lưu nháp|Lưu thay đổi)/.test(n.textContent.trim())).map(n=>({label:label(n),...R(n)}));
 const fixedSave=[...document.querySelectorAll('button')].filter(n=>shown(n)&&/^Lưu/.test(n.textContent.trim())&&n.closest('.mobile-savebar,.crm-savebar,.modal-foot,.sup-drawer-foot-sticky'));
 const fabCover=[];for(const fab of fabs){const fr=R(fab);if(navRect&&hit(fr,navRect))fabCover.push(label(fab)+' × bottom nav');for(const s of fixedSave)if(hit(fr,R(s)))fabCover.push(label(fab)+' × '+label(s));if(topShown&&hit(fr,R(topbar)))fabCover.push(label(fab)+' × header');}
 const small=[...headerItems,...navItems,...fabs].filter(n=>{const r=n.getBoundingClientRect();return r.width<43.5||r.height<43.5;}).map(n=>({label:label(n),...R(n)}));
 const text=view?.innerText||'';
 return{view:view?.id||'',W,H,scrollWidth:document.documentElement.scrollWidth,horizontalScroll:document.documentElement.scrollWidth>W,outside,outsideClipped,
  header:topShown?{h:R(topbar).h,title:titleShown?title.textContent.trim():'',titleLines:titleShown?Math.round(title.getBoundingClientRect().height/lh):0,titleWidth:titleShown?R(title).w:0,items:headerItems.map(label),fixedOverTop:fixedTop.map(label),overlaps:headerOverlaps}:null,
  bells,nav:{count:navItems.length,labels:navItems.map(label),groups:navItems.map(n=>n.dataset.mobileNavGroup||''),current:navCurrent,shown:!!navRect},sideActive,
  fabs:fabs.map(n=>({label:label(n),...R(n)})),fabCover,saveButtons,smallTargets:small,
  notFound:/Không tìm thấy/.test(text),toLocale:/toLocaleString/.test(text)};
}
// Mọi hành động của trang: gồm cả nút trong menu ⋮/⋯ (đóng), không tính nút bị hidden/disabled bởi nghiệp vụ.
function inventory(){
 const view=[...document.querySelectorAll('main>.view')].find(n=>!n.hidden);if(!view)return[];
 const scope=[view,document.querySelector('.topbar')];
 const out=new Set();for(const s of scope)for(const n of s?.querySelectorAll('button,a[href],[role=menuitem]')||[]){if(n.closest('[hidden]')||n.matches('.mobile-action-trigger,.crm-more-trigger,.crm-filter-trigger,.crm-inline-filter-toggle,.icon-btn[aria-label="Đóng"]'))continue;const t=(n.getAttribute('aria-label')||n.textContent).replace(/\s+/g,' ').trim();if(t&&t.length<60)out.add(n.id?'#'+n.id:t);}
 return[...out].sort();
}
async function open(page,hash){await page.evaluate(h=>{location.hash=h;},hash);await page.waitForTimeout(700);await page.waitForLoadState('networkidle').catch(()=>{});await page.waitForTimeout(250);}
try{
 for(const [W,H] of widths){
  const context=await browser.newContext({viewport:{width:W,height:H},locale:'vi-VN',hasTouch:W<=850,isMobile:W<=850,deviceScaleFactor:W<=850?2:1});
  await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  await context.addInitScript(({token,user})=>{localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));},{token,user});
  const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.goto(origin+'/index.html#/home');await page.locator('#workspace').waitFor({state:'visible'});await page.waitForTimeout(600);
  for(const [name,hash] of routes){
   errors.length=0;await open(page,hash);
   const m=await page.evaluate(measure);
   await page.screenshot({path:`${dir}/${name}-${W}.png`});
   // Cuộn xuống cuối: nút nổi có che dòng cuối không.
   const last=await page.evaluate(()=>{const s=document.scrollingElement;s.scrollTo(0,s.scrollHeight);const main=document.querySelector('.main');main?.scrollTo(0,main.scrollHeight);return new Promise(r=>setTimeout(()=>{
    const shown=n=>n.getClientRects().length&&!n.closest('[hidden]');const fabs=[...document.querySelectorAll('#chat-launcher,#quick-lookup,#approval-launcher,.crm-fab-trigger,.mobile-action-trigger')].filter(n=>shown(n)&&getComputedStyle(n).position==='fixed'&&getComputedStyle(n).opacity!=='0');
    const view=[...document.querySelectorAll('main>.view')].find(n=>!n.hidden);const items=[...(view?.querySelectorAll('a[href],button,input,select')||[])].filter(n=>shown(n)&&getComputedStyle(n).position!=='fixed'&&!n.closest('.mobile-savebar,.crm-savebar'));
    const hit=(a,b)=>a.left<b.right-1&&b.left<a.right-1&&a.top<b.bottom-1&&b.top<a.bottom-1;const out=[];
    const painted=(n,fr)=>{const r=n.getBoundingClientRect(),x=(Math.max(r.left,fr.left)+Math.min(r.right,fr.right))/2,y=(Math.max(r.top,fr.top)+Math.min(r.bottom,fr.bottom))/2;const prev=fab=>fab.style.pointerEvents;return document.elementsFromPoint(x,y).some(e=>e===n||n.contains(e));};
    for(const fab of fabs){const fr=fab.getBoundingClientRect();for(const n of items)if(hit(fr,n.getBoundingClientRect())&&painted(n,fr))out.push((fab.id||fab.className)+' × '+(n.getAttribute('aria-label')||n.textContent).replace(/\s+/g,' ').trim().slice(0,30));}
    r(out);},350));});
   if(W===390)report.actions[name]=await page.evaluate(inventory);
   report.rows.push({name,hash,W,H,...m,fabOverLastRow:last,errors:[...errors]});
   console.log(JSON.stringify({name,W,hs:m.horizontalScroll,out:m.outside.length,bells:m.bells.length,nav:m.nav.count,cur:m.nav.current,fabs:m.fabs.length,cover:m.fabCover.length+last.length,small:m.smallTargets.length}));
   await page.evaluate(()=>{document.scrollingElement.scrollTo(0,0);document.querySelector('.main')?.scrollTo(0,0);});
  }
  if(W===390){
   // Bảng route → nhóm nav (mọi trang trong sidebar được phép).
   report.navTable=await page.evaluate(async()=>{const m=await import('/mobile-design.js');const keys=[...document.querySelectorAll('.sidebar [data-nav]')].filter(a=>!a.hidden&&!a.closest('[hidden]')).map(a=>a.dataset.nav);const groups=m.groupMobileNav(keys);return keys.map(k=>({key:k,label:document.querySelector(`.sidebar [data-nav="${k}"] span`)?.textContent.trim(),group:groups.find(g=>g.items.includes(k))?.label||'',inFooter:groups.findIndex(g=>g.items.includes(k))}));});
   // POS từ trang khác, Back/Forward, F5.
   const cur=()=>page.evaluate(()=>[...document.querySelectorAll('.crm-mobile-nav>[aria-current=page]')].map(n=>n.dataset.mobileNavGroup).join(',')+'|nav:'+(document.querySelector('.crm-mobile-nav')?.hidden?'hidden':'shown')+'|side:'+[...document.querySelectorAll('.sidebar [data-nav].active')].map(n=>n.dataset.nav).join(','));
   const flow=[];
   await open(page,'#/receivables');flow.push(['receivables',await cur()]);
   await open(page,'#/pos');flow.push(['pos from receivables',await cur()]);
   await page.goBack();await page.waitForTimeout(800);flow.push(['back',await page.evaluate(()=>location.hash),await cur()]);
   await page.goForward();await page.waitForTimeout(800);flow.push(['forward',await page.evaluate(()=>location.hash),await cur()]);
   await open(page,'#/deliveries');await page.reload();await page.locator('#workspace').waitFor({state:'visible'});await page.waitForTimeout(900);flow.push(['reload deliveries',await cur()]);
   await open(page,'#/quotes');await open(page,'#/pos');await page.reload();await page.locator('#workspace').waitFor({state:'visible'});await page.waitForTimeout(900);flow.push(['reload pos',await cur()]);
   report.flows.nav=flow;
   // Form Báo giá: số nút Lưu, bấm Lưu 2 lần nhanh.
   await open(page,'#/quotes/'+draftQuote.id);
   // Điện thoại (bước 4): báo giá đã lưu mở ở trang xem; bấm "Sửa" ở thanh đáy để vào form như người dùng.
   const editBtn=page.locator('.crm-doc-bar [data-doc="edit"]:visible');
   if(await editBtn.count()){report.flows.quoteViewFirst=true;await editBtn.click();await page.waitForTimeout(400);}
   // Sửa 1 ô ghi chú (không đụng số báo giá/tiền) để có thay đổi cần lưu.
   const note=page.locator('#view-editor textarea:visible').first();
   if(await note.count()){await note.fill('Ghi chú kiểm thử '+Date.now());await note.blur();}
   const before=writes.length;
   const save=page.locator('#view-editor button:visible').filter({hasText:/^Lưu/}).last();
   const dialogs=[];
   if(await save.count()){
    report.flows.quoteSaveButton=await save.evaluate(b=>({id:b.id,text:b.textContent.trim(),disabled:b.disabled,dirty:!document.querySelector('#editor-dirty')?.hidden}));
    await save.evaluate(b=>{b.click();b.click();});await page.waitForTimeout(800);
    // Hộp xác nhận nghiệp vụ (nếu có) chỉ bấm Đồng ý một lần.
    for(let i=0;i<3;i++){const ok=page.locator('dialog[open] #confirm-ok:visible,dialog[open] .modal-foot .btn.primary:visible').first();if(!await ok.count())break;dialogs.push(await page.locator('dialog[open]').first().innerText().then(t=>t.slice(0,80)));await ok.click();await page.waitForTimeout(900);}
    await page.waitForTimeout(800);
   }
   const toastText=await page.evaluate(()=>[...document.querySelectorAll('.toast,.toasts > *')].map(n=>n.textContent.trim()).filter(Boolean).slice(-2));
   report.flows.quoteSave={dialogs,error:await page.locator('#quote-error').innerText().catch(()=>''),toast:toastText,visible:await page.locator('#view-editor button:visible').filter({hasText:/^Lưu/}).count(),writes:writes.slice(before).map(w=>w.method+' '+w.path.split('?')[0])};
   await page.keyboard.press('Escape');
  }
  await context.close();
 }
}finally{
 await writeFile(dir+'/audit.json',JSON.stringify(report,null,1));
 await browser.close();server.close();await f.client.close();
}
if(strict){
 const bad=[];
 for(const r of report.rows){
  const mobile=r.W<=480,id=r.name+'@'+r.W;
  if(r.horizontalScroll)bad.push(id+' cuộn ngang');
  if(r.outside.length)bad.push(id+' nút ra ngoài: '+r.outside.map(o=>o.label).join(', '));
  if(mobile&&r.name!=='pos'){
   if(r.bells.length>1)bad.push(id+' '+r.bells.length+' chuông');
   if(r.header&&r.header.titleLines>1)bad.push(id+' tiêu đề xuống dòng');
   if(r.header?.overlaps.length)bad.push(id+' header chồng: '+r.header.overlaps.join('; '));
   if(r.nav.shown&&r.nav.count!==5)bad.push(id+' bottom nav '+r.nav.count+' ô');
   if(r.fabs.length>1)bad.push(id+' '+r.fabs.length+' nút nổi');
   if(r.fabCover.length||r.fabOverLastRow.length)bad.push(id+' nút nổi che: '+[...r.fabCover,...r.fabOverLastRow].join('; '));
   if(r.smallTargets.length)bad.push(id+' vùng bấm <44: '+r.smallTargets.map(s=>s.label+' '+s.w+'×'+s.h).join(', '));
  }
 }
 const nav=Object.fromEntries((report.flows.nav||[]).map(([k,...v])=>[k,v.join(' ')]));
 if(!/^money/.test(nav.receivables||''))bad.push('Công nợ không tô nhóm Tiền: '+nav.receivables);
 if(!/^stock/.test(nav['reload deliveries']||''))bad.push('Lịch giao không tô nhóm Kho: '+nav['reload deliveries']);
 if(report.flows.quoteSave?.visible!==1)bad.push('Form Báo giá có '+report.flows.quoteSave?.visible+' nút Lưu');
 const quoteWrites=(report.flows.quoteSave?.writes||[]).filter(w=>/^(PUT \/quotes\/[^/?]+|POST \/quotes)$/.test(w));
 if(quoteWrites.length!==1)bad.push('Bấm Lưu 2 lần tạo '+quoteWrites.length+' request lưu báo giá: '+quoteWrites.join(', '));
 if(bad.length){console.error(bad.join('\n'));process.exitCode=1;}else console.log('mobile-shell-audit: đạt');
}
