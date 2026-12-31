/** Nút nổi (chat + nhắc việc) ẩn khi cuộn xuống, hiện khi cuộn lên, ở 1440/1366/390. Chạy với `npm run ui:dev` (PGlite, dữ liệu giả). */
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const base=process.env.BASE_URL||'http://localhost:8787',out=process.env.SHOT_DIR||'',tag=process.env.SHOT_TAG||'',check=!process.env.NO_ASSERT;
if(out)await mkdir(out,{recursive:true});
const browser=await chromium.launch();
const errors=[];
try{
 for(const [width,height] of [[1440,900],[1366,768],[390,844]]){
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:out?2:1});
  page.on('pageerror',e=>errors.push(width+': '+e.message));
  let auth;page.on('request',r=>{const h=r.headers().authorization;if(h&&r.url().includes('/api/'))auth??={h};});
  await page.goto(base+'/');await page.fill('#email','mgr@x.vn');await page.fill('#password','mat-khau-12345');await page.click('#login-button');
  await page.waitForSelector('#workspace:not([hidden])');await page.waitForFunction(()=>!document.querySelector('#reminder-launcher')?.hidden);
  if(width===1440&&auth){ // đủ dòng để trang Báo giá phải cuộn
   for(let i=0;i<30;i++)await page.evaluate(([h,i])=>fetch(location.origin+'/api/staff/quotes',{method:'POST',headers:{authorization:h,'content-type':'application/json'},body:JSON.stringify({type:'B2B',quoteNo:'FAB-'+i+'-'+Math.random().toString(36).slice(2,7),customer:'Khách thử '+i,vat:8,rows:[{sku:'FAB',name:'Hàng thử',unit:'Cái',qty:1,price:1000}]})}).then(r=>r.status),[auth.h,i]).then(s=>{if(s!==201)throw Error('tạo báo giá thử: '+s);});
  }
  await page.goto(base+'/#/quotes');await page.waitForTimeout(1500);
  await page.addStyleTag({content:'#toasts{display:none!important}'}); // toast "Kết nối chậm" của máy dev nằm đè góc phải dưới, không phải nút nổi
  // Trước khi cuộn: nút nổi đè lên vùng của dòng cuối nhìn thấy (bằng chứng cho việc cần ẩn)
  if(width>850)console.log(width,'chưa cuộn: tâm nút nổi trúng nút nổi',await page.evaluate(()=>{const r=document.querySelector('#chat-launcher').getBoundingClientRect();return !!document.elementFromPoint(r.x+28,r.y+28)?.closest('#chat-launcher');}));
  const scroller=await page.evaluateHandle(()=>{const m=document.querySelector('.main');return m&&m.scrollHeight>m.clientHeight+80&&getComputedStyle(m).overflowY!=='visible'?m:document.scrollingElement;});
  const state=()=>page.evaluate(()=>{const b=[...document.querySelectorAll('#chat-launcher,#quick-lookup,.crm-fab-trigger')].filter(x=>!x.hidden&&getComputedStyle(x).display!=='none');return{tucked:document.body.classList.contains('chat-fab-tucked'),shown:b.map(x=>getComputedStyle(x).pointerEvents!=='none'&&!x.inert),n:b.length};});
  const scrollTo=async y=>{await scroller.evaluate((el,y)=>el.scrollTo(0,y),y);await page.waitForTimeout(350);};
  const s0=await state();if(out&&tag)await page.screenshot({path:`${out}/${tag}-${width}-dau-trang.png`});
  const max=await scroller.evaluate(el=>el.scrollHeight-el.clientHeight);
  console.log(width,'cuộn tối đa',max,'nút',s0);
  if(check){assert.ok(!s0.tucked&&s0.shown.every(Boolean),width+': chưa cuộn thì nút hiện');}
  await scrollTo(Math.min(400,max-40));
  const s1=await state();
  // Nút dòng cuối bảng Báo giá trong khung nhìn: elementFromPoint không trúng nút nổi
  const hit=await page.evaluate(()=>{const fab=[...document.querySelectorAll('#chat-launcher,#quick-lookup,.crm-fab-trigger')].filter(x=>!x.hidden&&getComputedStyle(x).display!=='none');return fab.map(f=>{const r=f.getBoundingClientRect();const el=document.elementFromPoint(r.x+r.width/2,Math.min(innerHeight-2,r.y+r.height/2));return !!el?.closest('#chat-launcher,#quick-lookup,.crm-fab-trigger');});});
  if(out&&tag)await page.screenshot({path:`${out}/${tag}-${width}-cuon-xuong.png`});
  console.log(width,'cuộn xuống',s1,'điểm nút nổi còn bắt chuột',hit);
  if(check&&max>120){assert.ok(s1.tucked&&s1.shown.every(x=>!x),width+': cuộn xuống thì nút ẩn, không bấm được');assert.ok(hit.every(x=>!x),width+': elementFromPoint không trúng nút nổi');}
  await scrollTo(Math.min(400,max-40)-200);const s2=await state();console.log(width,'cuộn lên',s2);
  if(check)assert.ok(!s2.tucked&&s2.shown.every(Boolean),width+': cuộn lên thì nút hiện lại');
  if(check){ // mở chat rồi cuộn: không ẩn
   // Điện thoại: 1 nút nổi mở menu nhỏ (mobile-shell.js); máy tính: nút chat như cũ.
   if(width<=850){await page.click('.crm-fab-trigger');await page.click('#crm-fab-menu .crm-shell-item:has-text("Tin nhắn")');}else{await page.click('#chat-launcher');await page.click('#quick-chat');}
   await page.waitForSelector('#view-chat:not([hidden])');
   await scrollTo(0);await scrollTo(Math.min(400,max-40));const s3=await state();console.log(width,'chat mở + cuộn',s3);
   assert.ok(!s3.tucked,width+': chat đang mở thì không ẩn');
  }
  await page.close();
 }
 if(check)assert.deepEqual(errors,[]);
 console.log('OK');
}finally{await browser.close();}
