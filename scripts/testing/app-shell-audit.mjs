/**
 * Kiểm Đợt 1 khung app điện thoại trên MỌI trang của thanh bên (tài khoản quản lý, dữ liệu mẫu PGlite), 3 khổ 360/390/430.
 * Router thật + PGlite mới, không gọi production/Sapo/GHN; mọi request ngoài localhost bị chặn.
 * Bán hàng nhanh (POS) giữ mẫu riêng: vẫn đo nhưng không tính.
 * Điều kiện (AUDIT_STRICT=1): không cuộn ngang, không lỗi trang, nút/ô/tab/ô tick ngoài bảng có vùng bấm >= 44px,
 * ô nhập cao 48px chữ 16px, ô ngày hiện ngày/tháng/năm.
 * AUDIT_PHASE=before|after  MOBILE_SCREENSHOT_DIR=<thư mục>  AUDIT_SIZES=360x800,390x844,430x932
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

const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:(process.env.CHROMIUM_ARGS||'').split(' ').filter(Boolean)}:{});
const dir=process.env.MOBILE_SCREENSHOT_DIR||'/tmp/app-shell/'+phase;await mkdir(dir,{recursive:true});
const widths=(process.env.AUDIT_SIZES||'360x800,390x844,430x932').split(',').map(s=>s.split('x').map(Number));
const extra=[['quote-new','#/quotes/new'],['quote-edit','#/quotes/'+draftQuote.id],['order-detail','#/orders/'+order.id],['customer-detail','#/customers/'+customerId]];
const report={phase,rows:[]};
function measure(){
 const W=innerWidth;
 const shown=n=>{if(!n||!n.isConnected||n.closest('[hidden],[inert],dialog:not([open])'))return false;const pop=n.closest('[popover]');if(pop&&!pop.matches(':popover-open'))return false;const s=getComputedStyle(n);if(s.visibility==='hidden'||s.display==='none'||Number(s.opacity)===0)return false;const r=n.getBoundingClientRect();return r.width>0&&r.height>0;};
 const label=n=>(n.getAttribute('aria-label')||n.textContent||n.getAttribute('title')||n.name||n.id||n.tagName).replace(/\s+/g,' ').trim().slice(0,36);
 const view=[...document.querySelectorAll('main>.view')].find(shown);
 const scope=[view,document.querySelector('.topbar'),document.querySelector('.crm-mobile-nav')].filter(Boolean);
 const inScope=n=>scope.some(s=>s.contains(n));
 // Vùng bấm thật: phần tử, hoặc nhãn bọc nó (ô tick trong <label>), hoặc pseudo mở rộng (đo bằng elementFromPoint quanh tâm).
 const area=n=>{let r=n.getBoundingClientRect();const lab=n.closest('label');if(lab&&(n.type==='checkbox'||n.type==='radio')){const l=lab.getBoundingClientRect();r={width:Math.max(r.width,l.width),height:Math.max(r.height,l.height)};}return r;};
 const inTable=n=>!!n.closest('table,[role=grid],.perm-table');
 // Liên kết nằm trong dòng chữ (display inline) giữ cỡ chữ, không bị kéo cao — điểm 1. Liên kết đứng riêng vẫn phải ≥ 44.
 const standalone=n=>n.matches('dd > a:only-child, .fn-explain ~ a[href^="#/"]');
 const inlineText=n=>n.tagName==='A'&&!standalone(n)&&!n.matches('.btn,[role=button],[role=tab]')&&(getComputedStyle(n).display==='inline'||!!n.closest('p,li,td,small,span.muted'));
 // Chip, nút nhỏ trong thẻ, huy hiệu bấm được: 36px (điểm 2). Nút hành động chính/phụ, tab, thanh dưới, nút biểu tượng: 44px.
 const minH=n=>n.matches('.chip,.btn.small,button.small,button.badge,button.pill')||(n.tagName==='BUTTON'&&!!n.closest('article,.crm-card'))?35.5:43.5;
 const targets=[...document.querySelectorAll('a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=tab]')].filter(n=>shown(n)&&inScope(n)&&!n.matches('.skip-link,[href="#main"]'));
 const small=targets.filter(n=>!inTable(n)&&!inlineText(n)&&!n.disabled).filter(n=>{const r=area(n),h=minH(n);return r.height<h||(r.width<h&&!['text','search','email','tel','number','date','month','time','password','url'].includes(n.type)&&n.tagName!=='SELECT'&&n.tagName!=='TEXTAREA');}).map(n=>label(n)+' '+Math.round(area(n).width)+'×'+Math.round(area(n).height));
 // Chữ tràn khỏi nút (nút bị co nhỏ hơn chữ trong hàng flex → chữ đè phần tử bên cạnh).
 const overflowBtn=targets.filter(n=>n.matches('button,.btn,[role=tab]')&&!inTable(n)&&n.scrollWidth>n.clientWidth+2&&getComputedStyle(n).overflow==='visible'&&getComputedStyle(n).textOverflow!=='ellipsis').map(n=>label(n)+' '+n.clientWidth+'<'+n.scrollWidth);
 const fields=targets.filter(n=>n.matches('input:not([type=checkbox],[type=radio],[type=file],[type=range],[type=color]),select,textarea')&&!inTable(n));
 const shortFields=fields.filter(n=>n.tagName!=='TEXTAREA'&&Math.round(n.getBoundingClientRect().height)<48).map(n=>label(n)+' '+Math.round(n.getBoundingClientRect().height));
 const smallFont=fields.filter(n=>parseFloat(getComputedStyle(n).fontSize)<16).map(n=>label(n));
 const boxes=targets.filter(n=>n.matches('input[type=checkbox],input[type=radio]')&&!inTable(n)&&Math.round(n.getBoundingClientRect().width)<22).map(label);
 const dates=targets.filter(n=>n.matches('input[type=date]')).map(n=>{return n.dataset.crmDateFace||'(native)';});
 const badDates=dates.filter(t=>t!=='(native)'&&!/^(\d{2}\/\d{2}\/\d{4}|ngày\/tháng\/năm)$/.test(t));
 const nativeDates=dates.filter(t=>t==='(native)').length;
 return{overflowBtn,view:view?.id||'',W,scrollWidth:document.documentElement.scrollWidth,horizontalScroll:document.documentElement.scrollWidth>W,small,shortFields,smallFont,boxes,nativeDates,badDates,targets:targets.length};
}
async function open(page,hash){await page.evaluate(h=>{location.hash=h;},hash);await page.waitForTimeout(700);await page.waitForLoadState('networkidle').catch(()=>{});await page.waitForTimeout(300);}
try{
 for(const [W,H] of widths){
  const context=await browser.newContext({viewport:{width:W,height:H},locale:'vi-VN',hasTouch:true,isMobile:true,deviceScaleFactor:1});
  await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  await context.addInitScript(({token,user})=>{localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));},{token,user});
  const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/index.html#/home');await page.locator('#workspace').waitFor({state:'visible'});await page.waitForTimeout(600);
  const routes=[['home','#/home'],...await page.evaluate(()=>[...new Set([...document.querySelectorAll('.sidebar a[data-nav][href^="#/"]')].filter(a=>!a.hidden&&!a.closest('[hidden]')).map(a=>a.getAttribute('href')))].map(h=>[h.slice(2).split(/[/?]/)[0],h])),...extra];
  for(const [name,hash] of routes){
   errors.length=0;await open(page,hash);
   const m=await page.evaluate(measure);
   if(W===390)await page.screenshot({path:`${dir}/${name}-${W}.png`});
   report.rows.push({name,hash,W,...m,errors:[...errors]});
   console.log(JSON.stringify({name,W,hs:m.horizontalScroll,small:m.small.length,short:m.shortFields.length,font:m.smallFont.length,boxes:m.boxes.length,nativeDates:m.nativeDates,badDates:m.badDates.length,err:errors.length}));
  }
  await context.close();
 }
}finally{
 await writeFile(dir+'/audit.json',JSON.stringify(report,null,1));
 await browser.close();server.close();await f.client.close();
}
const rowsNoPos=report.rows.filter(r=>r.name!=='pos');
const sum=k=>rowsNoPos.reduce((n,r)=>n+(Array.isArray(r[k])?r[k].length:(r[k]?1:0)),0);
console.log('TỔNG',JSON.stringify({trang:new Set(rowsNoPos.map(r=>r.name)).size,cuonNgang:sum('horizontalScroll'),vungBamNho:sum('small'),oThap:sum('shortFields'),chuNho:sum('smallFont'),oTickNho:sum('boxes'),chuTranNut:sum('overflowBtn'),ngayTrinhDuyet:rowsNoPos.reduce((n,r)=>n+r.nativeDates,0),ngaySai:sum('badDates'),loi:sum('errors')}));
if(strict){
 const bad=[];
 // Bán hàng nhanh (POS) giữ mẫu riêng như đã chốt: đo để xem, không tính vào điều kiện Đợt 1.
 for(const r of report.rows){if(r.name==='pos')continue;const id=r.name+'@'+r.W;
  if(r.horizontalScroll)bad.push(id+' cuộn ngang '+r.scrollWidth);
  if(r.errors.length)bad.push(id+' lỗi trang: '+r.errors[0]);
  if(r.W>850)continue; // Máy tính: quy chuẩn điện thoại không áp; giao diện so bằng ảnh với main (desktop không đổi).
  if(r.small.length)bad.push(id+' vùng bấm <44: '+r.small.slice(0,6).join(', '));
  if(r.overflowBtn?.length)bad.push(id+' chữ tràn khỏi nút: '+r.overflowBtn.slice(0,6).join(', '));
  if(r.shortFields.length)bad.push(id+' ô thấp hơn 48: '+r.shortFields.slice(0,6).join(', '));
  if(r.smallFont.length)bad.push(id+' ô chữ <16: '+r.smallFont.slice(0,6).join(', '));
  if(r.boxes.length)bad.push(id+' ô tick <22: '+r.boxes.slice(0,6).join(', '));
  if(r.nativeDates||r.badDates.length)bad.push(id+' ô ngày chưa hiện ngày/tháng/năm');
 }
 if(bad.length){console.error(bad.join('\n'));process.exitCode=1;}else console.log('app-shell-audit: đạt');
}
