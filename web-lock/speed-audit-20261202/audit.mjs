import {chromium} from '/tmp/lock-speed/node_modules/playwright/index.mjs';
import {mkdir,writeFile} from 'node:fs/promises';
await mkdir('speed-evidence',{recursive:true});
const browser=await chromium.launch({headless:true});
const results=[];
try {
 const discovery=await browser.newPage();
 await discovery.goto('https://locknlockonline.com/',{waitUntil:'domcontentloaded',timeout:90000});
 const links=await discovery.evaluate(()=>({
 category:Array.from(document.querySelectorAll('a[href]')).map(a=>a.href).find(h=>/\/danh-muc-san-pham\//.test(h)),
 product:document.querySelector('.product-small .name a')?.href||document.querySelector('.product-small a.woocommerce-LoopProduct-link')?.href
 }));
 console.log('DISCOVERY',JSON.stringify(links));await discovery.close();
 const pages=[['category','https://locknlockonline.com/danh-muc/binh-nuoc/binh-nuoc-mang-di/binh-giu-nhiet/'],['LHC4131','https://locknlockonline.com/san-pham/binh-giu-nhiet-locknlock-lhc4131/?attribute_pa_mau-sac=nga']];
 for(const [kind,url]of pages){
 for(const mobile of [false,true]){
 const context=await browser.newContext({viewport:{width:mobile?390:1440,height:1000},isMobile:mobile,hasTouch:mobile});
 const page=await context.newPage();
 await page.addInitScript(()=>{
 window.auditPerf={lcp:[],long:[],cls:0};
 new PerformanceObserver(l=>l.getEntries().forEach(e=>window.auditPerf.lcp.push({time:e.startTime,url:e.url,tag:e.element?.tagName,text:e.element?.textContent?.slice(0,100)}))).observe({type:'largest-contentful-paint',buffered:true});
 new PerformanceObserver(l=>l.getEntries().forEach(e=>window.auditPerf.long.push({time:e.startTime,duration:e.duration}))).observe({type:'longtask',buffered:true});
 new PerformanceObserver(l=>l.getEntries().forEach(e=>{if(!e.hadRecentInput)window.auditPerf.cls+=e.value})).observe({type:'layout-shift',buffered:true});
 });
 for(const pass of ['cold-browser','warm-browser']){
 const errors=[],network=[],failed=[];const start=Date.now();
 const onerror=e=>errors.push(e.message);
 const onresp=async r=>{if(r.status()>=400)network.push({url:r.url(),status:r.status()});};
 const onfail=r=>failed.push({url:r.url(),error:r.failure()?.errorText});
 page.on('pageerror',onerror);page.on('response',onresp);page.on('requestfailed',onfail);
 let response,error;
 try{response=await page.goto(url,{waitUntil:'load',timeout:90000});}catch(e){error=e.message;}
 await page.waitForTimeout(10000);
 const data=await page.evaluate(()=>{
 const n=performance.getEntriesByType('navigation')[0];
 const rr=performance.getEntriesByType('resource').map(r=>({url:r.name,type:r.initiatorType,start:Math.round(r.startTime),duration:Math.round(r.duration),ttfb:Math.round(r.responseStart-r.requestStart),transfer:r.transferSize,encoded:r.encodedBodySize}));
 const groups={};rr.forEach(r=>{(groups[r.url]??=[]).push(r)});
 return {nav:n?{ttfb:n.responseStart,dns:n.domainLookupEnd-n.domainLookupStart,connect:n.connectEnd-n.connectStart,serverWait:n.responseStart-n.requestStart,download:n.responseEnd-n.responseStart,dcl:n.domContentLoadedEventEnd,load:n.loadEventEnd,transfer:n.transferSize,encoded:n.encodedBodySize}:null,
 paint:performance.getEntriesByType('paint').map(p=>({name:p.name,time:p.startTime})),perf:window.auditPerf,
 count:rr.length,knownTransfer:rr.reduce((s,r)=>s+r.transfer,0),slowest:[...rr].sort((a,b)=>b.duration-a.duration).slice(0,15),largest:[...rr].sort((a,b)=>b.transfer-a.transfer).slice(0,12),
 ajax:rr.filter(r=>/admin-ajax|wc-ajax|wp-json/.test(r.url)),
 duplicates:Object.entries(groups).filter(([u,rs])=>rs.length>1).map(([u,rs])=>({url:u,count:rs.length,starts:rs.map(r=>r.start)})),
 scripts:Array.from(document.scripts).filter(s=>s.src).map(s=>s.src),
 images:{total:document.images.length,loaded:Array.from(document.images).filter(i=>i.complete&&i.naturalWidth>0).length,nonLazy:Array.from(document.images).filter(i=>i.loading!=='lazy').length},
 dom:document.getElementsByTagName('*').length,resources:rr};
 });
 const headers=response?await response.allHeaders():{};
 const safeHeaders=Object.fromEntries(Object.entries(headers).filter(([k])=>/^(cf-cache-status|cf-ray|age|cache-control|server-timing|x-litespeed-cache|x-litespeed-cache-control|content-encoding|content-length|server|vary|x-cache)$/.test(k)));
 const result={kind,url,mobile,pass,status:response?.status(),elapsed:Date.now()-start,error,headers:safeHeaders,...data,errors,network,failed};
 results.push(result);
 await writeFile('speed-evidence/'+kind+'-'+mobile+'-'+pass+'.json',JSON.stringify(result,null,2));
 await page.screenshot({path:'speed-evidence/'+kind+'-'+mobile+'-'+pass+'.png'});
 const {resources,scripts,...summary}=result;console.log('SPEED_RESULT',JSON.stringify(summary));
 page.off('pageerror',onerror);page.off('response',onresp);page.off('requestfailed',onfail);
 }
 await context.close();
 }
 }
 await writeFile('speed-evidence/all.json',JSON.stringify({measuredAt:new Date().toISOString(),location:'GitHub-hosted Ubuntu runner; exact geography not guaranteed',throttling:'none',results},null,2));
}finally{await browser.close();}
