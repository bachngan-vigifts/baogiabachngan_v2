/** Real local editor, saved edits, previews and downloaded DOCX; no production calls. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {unzipSync,strFromU8} from 'fflate';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=fileURLToPath(new URL('../../trial-ui/',import.meta.url));
const server=createServer(async(req,res)=>{try{const path=new URL(req.url,'http://localhost').pathname;res.setHeader('Content-Type',path.endsWith('.js')?'text/javascript;charset=utf-8':path.endsWith('.css')?'text/css;charset=utf-8':'text/html;charset=utf-8');res.end(path==='/'?'<!doctype html><body></body>':await readFile(root+path));}catch{res.writeHead(404).end();}}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
try{for(const width of [1440,390])for(const brand of ['BN','VG'])for(const auto of [false,true]){
 const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+server.address().port);
 for(const f of ['style.css','typography.css','mobile-design.css'])await page.addStyleTag({url:'/'+f});await page.addScriptTag({url:'/hrc-pdf.js'});
 await page.evaluate(async ({brand,auto})=>{
  const {openContractDocs}=await import('/contract-ui.js');
  const line={sku:'A',name:'Sản phẩm trùng',unit:'Bộ',qty:1,unitPrice:100000,amount:100000,taxRate:8};
  const detail={order:{id:'o',quoteId:'q',quoteType:brand==='VG'?'VIGIFTS':'B2B',quoteNo:'BG_TEST',customerName:'KHÁCH THỬ',address:'Đồng Tháp',subtotal:200000,tax:16000,total:216000},contract:{id:'k',contractNo:'LOCAL-LEGACY',legalEntity:brand,canEdit:true,canEditFinancial:false,canChangeDocumentVersion:true,quoteRevision:7,revision:1,status:'draft',signedDate:null,depositRate:50,paymentDays:5,data:{details:{documentQualityVersion:1,signedDate:'2026-12-09'}}},lines:[{...line,id:'a'},{...line,id:'b'}]};
  const rows=detail.lines.map((l,i)=>({...l,manualDescription:'Logo '+(i+1)}));
  if(auto){
   for(const [i,l] of detail.lines.entries()){
    Object.assign(l,{qty:i?33:15,unitPrice:i?723900:703900});
    l.amount=l.qty*l.unitPrice;
    Object.assign(rows[1-i],{qty:l.qty,price:721000,discount:10,printFee:i?75000:55000});
   }
   detail.order.subtotal=detail.lines.reduce((sum,l)=>sum+l.amount,0);
   detail.order.tax=detail.order.subtotal*0.08;
   detail.order.total=detail.order.subtotal+detail.order.tax;
  }
  globalThis.writes=[];
  const api=async(path,method,body)=>{
   if(method!=='PUT'){
    if(detail.contract.status==='signed')throw Error('Không được đọc lại báo giá sau ký');
    return {revision:7,data:{rows}};
   }
   writes.push(body);
   detail.contract.data.signedSource={mapped:body.sourceChoices.map(({lineId,index})=>({lineId,index,notes:rows[index]}))};
   Object.assign(detail.contract,{status:'signed',signedDate:body.signedDate});
   return {detail};
  };
  globalThis.openDocs=signing=>openContractDocs({detail,api,toast:msg=>globalThis.message=msg,signing});
  await openDocs(true);
 },{brand,auto});
 const ready=()=>page.waitForFunction(()=>document.querySelector('.contract-docs')?.getAttribute('aria-busy')==='false');
 await ready();
 const selects=page.locator('[data-notes] select');
 const frame=page.frameLocator('.cd-frame');
 if(auto){
  assert.equal(await selects.count(),0);
  assert.match(await frame.locator('body').innerText(),/Logo 2[\s\S]*Logo 1/);
 } else {
 assert.equal(await selects.count(),2);
 await frame.getByRole('button',{name:'Chọn dòng báo giá'}).click();
 assert.ok(await selects.first().evaluate(s=>s===document.activeElement));
 await page.locator('[data-confirm-sign]').click();
 for(const sel of [selects.first(),selects.last()])await sel.selectOption('0');
 await page.locator('[data-refresh]').click();await ready();
 await page.locator('[data-confirm-sign]').click();
 assert.equal(await page.evaluate(()=>writes.length),0);
 await selects.first().selectOption('1');
 await frame.getByRole('button',{name:'Cập nhật bản xem'}).click();await ready();
 }
 page.once('dialog',d=>d.accept());await page.locator('[data-confirm-sign]').click();
 await page.waitForFunction(()=>writes.length===1);
 const [body]=await page.evaluate(()=>writes);
 assert.equal(body.revision,1);assert.equal(body.quoteRevision,7);
 assert.deepEqual(body.sourceChoices,[{lineId:'a',index:1},{lineId:'b',index:0}]);
 await page.evaluate(()=>openDocs(false));await ready();
 const preview=await page.frameLocator('.cd-frame').locator('body').innerText();
 const xml=bytes=>strFromU8(unzipSync(bytes)['word/document.xml']);
 const download=async query=>{const pending=page.waitForEvent('download');await page.locator(query).click();return readFile(await(await pending).path())};
 const single=xml(await download('[data-one]'));
 const files=unzipSync(await download('[data-zip]'));
 assert.equal(single,xml(files['HDKT.docx']));
 for(const item of [preview,single,xml(files['BBNT.docx'])])assert.ok(item.includes('Logo 2') && item.indexOf('Logo 2')<item.indexOf('Logo 1'));
 assert.doesNotMatch(xml(files['TAM_UNG.docx']).replace(/<[^>]+>/g,''),/Cần Thơ, ngày/);
 assert.deepEqual(errors,[]);await page.close();console.log('PASS signing',brand,width,auto?'automatic':'manual');
}}finally{await browser.close();server.close()}
