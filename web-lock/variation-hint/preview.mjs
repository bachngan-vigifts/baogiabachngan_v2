import {chromium} from '/tmp/qv-info/node_modules/playwright/index.mjs';
import {readFileSync} from 'node:fs';
import {mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const code=readFileSync('web-lock/variation-hint/lnl-variation-hint.php','utf8');
const css=code.match(/<style[^>]*>([\s\S]*?)<\/style>/)[1],js=code.match(/<script[^>]*>([\s\S]*?)<\/script>/)[1];
await mkdir('hint-preview',{recursive:true});
const browser=await chromium.launch({headless:true});
try{for(const width of [1356,390]){
 const p=await browser.newPage({viewport:{width,height:1014},isMobile:width===390,hasTouch:width===390});
 let writes=0;const ajax=[];
 await p.route('**/*',async route=>{
 const r=route.request(),u=new URL(r.url()),body=r.postData()||'';
 if(/admin-ajax|wc-ajax/.test(u.href))ajax.push({path:u.pathname,endpoint:u.searchParams.get('wc-ajax'),action:new URLSearchParams(body).get('action')||u.searchParams.get('action')});
 if(u.searchParams.has('add-to-cart')||u.searchParams.has('lnl_buy')||/wc-ajax=(?:lnl_add_to_cart|add_to_cart|checkout)/.test(u.href)||(!['GET','HEAD'].includes(r.method())&&!/get_variation|get_refreshed_fragments/.test(u.href+body))){if(u.hostname==='locknlockonline.com'){writes++;console.log('BLOCKED_SITE_REQUEST',u.pathname,u.searchParams.get('wc-ajax'),new URLSearchParams(body).get('action'));}return route.abort();}
 if(r.resourceType()==='document'&&u.hostname==='locknlockonline.com'){const res=await route.fetch();return route.fulfill({response:res,body:(await res.text()).replace('</body>','<style>'+css+'</style><script>'+js+'</script></body>')});}return route.continue();
 });
 await p.goto('https://locknlockonline.com/san-pham/binh-giu-nhiet-locknlock-lhc4131/',{waitUntil:'domcontentloaded',timeout:90000});
 const f=p.locator('.product-info form.variations_form').first();
 await p.locator('.lnl-variation-hint').waitFor({state:'attached'});
 await f.locator('select[name="attribute_pa_mau-sac"]').evaluate(s=>{s.value='';jQuery(s).trigger('change');});
 await p.waitForTimeout(2000);console.log('MOBILE_DIAG',width,JSON.stringify(await p.evaluate(()=>Array.from(document.querySelectorAll('.lnl-variation-guard,.product-info .single_add_to_cart_button,.product-info .ux-buy-now-button,.claw-lnl-logo-calc__open')).map(b=>({class:b.className,hidden:b.hidden,rect:{w:b.getBoundingClientRect().width,h:b.getBoundingClientRect().height},root:b.closest('.product-info')?.className})))));await p.waitForFunction(()=>document.querySelectorAll('.lnl-variation-guard:not([hidden])').length===3);
 const baselineWrites=writes;
 for(let i=0;i<3;i++){const proxy=p.locator('.lnl-variation-guard').nth(i);await proxy.scrollIntoViewIfNeeded();await proxy.click();assert.match(await p.locator('.lnl-variation-hint').textContent(),/Vui lòng chọn màu sắc/);}
 await p.locator('.lnl-variation-guard').first().focus();await p.keyboard.press('Enter');
 assert.equal(writes,baselineWrites,'Missing-choice clicks produce no write requests');
 await p.screenshot({path:'hint-preview/missing-'+width+'.png'});
 await f.locator('.ux-swatch[data-value="nga"]').click();
 await p.waitForFunction(()=>Number(document.querySelector('.product-info [name="variation_id"]').value)>0);
 await p.waitForFunction(()=>document.querySelectorAll('.lnl-variation-guard:not([hidden])').length===0);
 assert(await p.locator('.lnl-variation-hint').isHidden());
 for(const state of ['loading','out-of-stock']){
 await f.evaluate((f,state)=>{f.querySelector('[name="variation_id"]').value='0';f.querySelector('.single_add_to_cart_button').disabled=true;jQuery(f).trigger('hide_variation');},state);
 await p.waitForTimeout(100);assert(await p.locator('.lnl-variation-hint').isHidden());assert.equal(await p.locator('.lnl-variation-guard:not([hidden])').count(),0);
 }
 await p.screenshot({path:'hint-preview/selected-'+width+'.png'});
 console.log('HINT_PREVIEW_OK',JSON.stringify({width,threeActions:true,keyboard:true,selectedClears:true,loadingAndOutOfStock:'DOM fixtures only; selected attribute retained',ajax,blockedBackgroundWrites:baselineWrites}));
 await p.close();
}}finally{await browser.close();}
