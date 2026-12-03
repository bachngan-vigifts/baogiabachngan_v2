// Local fixture only: exercise the export button without production data.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const source=await readFile(new URL('../../trial-ui/contract-list-export.js',import.meta.url));
const html='<button id="export">Xuất Excel</button>'+['search','entity','owner','date-by','from','to'].map(id=>`<input id="contracts-${id}">`).join('')+'<div id="contracts-status-tabs"><button class="chip active" data-status="confirmed"></button></div><div id="contracts-filters"><button class="chip active" data-invoice="requested"></button></div>';
const server=createServer((req,res)=>{res.setHeader('Content-Type',req.url==='/module.js'?'text/javascript':'text/html');res.end(req.url==='/module.js'?source:html);});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
try{
 for(const width of [1366,390]){
 const page=await browser.newPage({viewport:{width,height:844}});await page.goto(`http://127.0.0.1:${server.address().port}`);
 await page.evaluate(async()=>{
  for(const [id,v] of Object.entries({search:'Khách test',entity:'VG',owner:'employee', 'date-by':'signed',from:'2026-11-01',to:'2026-11-30'}))document.querySelector('#contracts-'+id).value=v;
  window.mode='normal';window.saved=[];window.errors=[];
  const {bindContractExport}=await import('/module.js');
  bindContractExport({button:document.querySelector('#export'),api:async path=>{window.path=path;if(window.mode==='error')throw Error('Không có quyền');return {total:window.mode==='overflow'?501:window.mode==='empty'?0:1,contracts:window.mode==='empty'?[]:[{contractNo:'HD001',customerName:'Khách test',legalEntity:'VG',value:100000,depositRate:30,depositAmount:30000,debtCounts:true,receivable:{paid:30000,balance:70000},createdAt:'2026-11-01T18:00:00Z'}]};},downloadExcel:async(name,sheets)=>window.saved.push({name,sheets}),toast:text=>window.errors.push(text)});
 });
 await page.locator('#export').click();
 const data=await page.evaluate(()=>({path:window.path,saved:window.saved}));const q=new URL(data.path,'http://test').searchParams;
 assert.equal(q.get('limit'),'500');assert.equal(q.get('offset'),'0');assert.equal(q.get('invoice'),'requested');assert.equal(q.get('owner'),'employee');assert.equal(q.get('status'),'confirmed');assert.equal(q.get('q'),'Khách test');assert.equal(q.get('entity'),'VG');assert.equal(q.get('dateBy'),'signed');assert.equal(q.get('from'),'2026-11-01');assert.equal(q.get('to'),'2026-11-30');
 const row=data.saved[0].sheets[0].rows[0];assert.equal(row[7],'2026-11-02');assert.equal(row[9],100000);assert.equal(row[12],30000);assert.equal(row[13],70000);
 for(const mode of ['overflow','empty','error']){await page.evaluate(m=>window.mode=m,mode);await page.locator('#export').click();assert.equal(await page.evaluate(()=>window.saved.length),1);assert.equal(await page.locator('#export').isEnabled(),true);}
 assert.equal(await page.evaluate(()=>window.errors.length),3);await page.close();
 }
 console.log('PASS desktop/mobile: filters, export numeric amounts, Vietnam date, empty/overflow/permission errors');
}finally{await browser.close();server.close();}
