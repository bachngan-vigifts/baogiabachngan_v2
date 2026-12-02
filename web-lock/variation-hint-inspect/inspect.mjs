import {chromium} from '/tmp/lock-speed/node_modules/playwright/index.mjs';
const b=await chromium.launch({headless:true});
try{const p=await b.newPage();await p.goto('https://locknlockonline.com/san-pham/binh-giu-nhiet-locknlock-lhc4131/?attribute_pa_mau-sac=nga',{waitUntil:'domcontentloaded',timeout:90000});await p.waitForTimeout(8000);
console.log('FORM_INSPECT',JSON.stringify(await p.evaluate(()=>{
const f=document.querySelector('form.variations_form');
return {form:f?.outerHTML.slice(0,35000),buttons:Array.from(document.querySelectorAll('.product-info button,.product-info a')).filter(e=>/mua ngay|giỏ hàng|khắc|logo/i.test(e.textContent)).map(e=>({html:e.outerHTML,parent:e.parentElement.outerHTML.slice(0,5000),css:{pointerEvents:getComputedStyle(e).pointerEvents,opacity:getComputedStyle(e).opacity}})),
scripts:Array.from(document.scripts).filter(s=>!s.src&&/khắc|lnl_buy|buy_now|buy-now|engraving|print.price/i.test(s.textContent)).map(s=>({id:s.id,text:s.textContent.slice(0,20000)}))};})));
}finally{await b.close();}
