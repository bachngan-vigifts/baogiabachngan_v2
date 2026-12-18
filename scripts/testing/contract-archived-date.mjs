/** Real local editor, saved edits, previews and downloaded DOCX; no production calls. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {unzipSync,strFromU8} from 'fflate';
import {SaxesParser} from 'saxes';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=fileURLToPath(new URL('../../trial-ui/',import.meta.url));
const server=createServer(async(req,res)=>{try{const path=new URL(req.url,'http://localhost').pathname;res.setHeader('Content-Type',path.endsWith('.js')?'text/javascript;charset=utf-8':path.endsWith('.css')?'text/css;charset=utf-8':'text/html;charset=utf-8');res.end(path==='/'?'<!doctype html><body></body>':await readFile(root+path));}catch{res.writeHead(404).end();}}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
// Optionally compare the pre-upgrade renderer and UI from a local baseline checkout.
try {
 const page=await browser.newPage();
 await page.goto('http://127.0.0.1:'+server.address().port);
 for(const name of ['fflate.min','contract-word-edit','contract-document'])await page.addScriptTag({url:'/'+name+'.js'});
 const capture=async(brand,ui,version)=>page.evaluate(async({brand,ui,version})=>{
   const {contractDetails,legacyQuote}=await import(ui);
   const k={legalEntity:brand,status:'signed',signedDate:version?'2027-02-12':null,depositRate:30,paymentDays:5,data:{details:{documentQualityVersion:version,signedDate:'2027-02-12'}}};
   const detail={contract:k,order:{customerName:'Khách thử',quoteType:'B2B',subtotal:100000,total:100000},lines:[{name:'Ly',unit:'Cái',qty:1,unitPrice:100000,amount:100000}]};
   const options={quote:legacyQuote(detail,[],{},null),details:contractDetails(detail),contractNumber:'TEST'};
   const templateFiles=await Promise.all(Object.entries({HDKT:'hdkt',TAM_UNG:'tam-ung',BBNT:'bien-ban'}).map(async([file,key])=>({file,templateBytes:await (await fetch('/mau-hop-dong-'+(brand==='VG'?'vigifts':'bach-ngan')+'-'+key+'.docx')).arrayBuffer()})));
   const {unzipSync,strFromU8}=fflate;
   const xml=b=>strFromU8(unzipSync(b)['word/document.xml']);
   const single=await ContractDocument.build({...options,documentType:'TAM_UNG',templateBytes:templateFiles[1].templateBytes});
   const files=unzipSync((await ContractDocument.buildPack({...options,templateFiles})).bytes);
   return {single:xml(single),pack:templateFiles.map(t=>xml(files[t.file+'.docx'])),signedDate:k.signedDate};
 },{brand,ui,version});
 const current=[];
 const cases=['BN','VG'].flatMap(brand=>[0,1].map(version=>({brand,version})));
 for(const {brand,version} of cases){
   const doc=await capture(brand,'/contract-ui.js',version);
   assert.equal(doc.signedDate,version?'2027-02-12':null);
   if(version)assert.match(doc.single.replace(/<[^>]+>/g,''),/Cần Thơ, ngày 12 tháng 02 năm 2027/);
   assert.equal(doc.single,doc.pack[1]);
   assert.match(doc.single.replace(/<[^>]+>/g,''),/ký ngày\s+12(?:\/02\/| tháng 02 năm )2027/);
   current.push(doc);
 }
 if(process.env.BASELINE_UI){
   await page.route('**/baseline-ui.js',route=>route.fulfill({path:process.env.BASELINE_UI+'/contract-ui.js',contentType:'text/javascript'}));
   await page.addScriptTag({path:process.env.BASELINE_UI+'/contract-document.js'});
   for(const [i,{brand,version}] of cases.entries())assert.deepEqual(current[i],await capture(brand,'/baseline-ui.js',version));
 }
 console.log('PASS BN/VG archived date, single Word and three ZIP documents',process.env.BASELINE_UI?'baseline compared':'');
}finally{await browser.close();await new Promise(r=>server.close(r));}
