/** Real local editor, saved edits, previews and downloaded DOCX; no production calls. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {eq} from 'drizzle-orm';
if(process.env.TEST_PG_URL)throw Error('Only isolated local fixtures are allowed.');
async function readFixtures(ui){
 const fromRoot=path=>import(new URL('../'+path,pathToFileURL(ui+'/')));
 const {setupLiquidation}=await fromRoot('tests/helpers/liquidation-fixture.ts');
 const {quotations}=await fromRoot('src/modules/quotes/schema.ts');
 const {salesContracts}=await fromRoot('src/modules/sales/schema.ts');
 const f=await setupLiquidation(),cases=[];
 try {
  const rows=[{name:'Dịch vụ hoàn tất',qty:1}];
  await f.db.insert(quotations).values({id:'archive',creatorId:'emp',quoteNo:'BG_ARCHIVE',quoteType:'B2B',customer:'Thử',createdAt:f.stamp,updatedAt:f.stamp,
   data:JSON.stringify({rows,contractDocument:{details:{signedDate:'2027-02-17'}}})});
  for(const brand of ['BN','VG'])for(const origin of ['legacy','contract','source']){
   const version=origin==='legacy'?0:1;
   const signedDate=origin==='contract'?'2027-02-12':null;
   const details=origin==='source'?{}:{signedDate:'2027-02-12'};
   const data=JSON.stringify({details:{documentQualityVersion:version,...details}});
   await f.db.update(salesContracts).set({quoteId:'archive',legalEntity:brand,signedDate,data}).where(eq(salesContracts.id,'liq-contract'));
   const response=await f.call('/orders/liq-order',f.mgr);
   assert.equal(response.status,200);
   const {contract,order,lines}=response.data;
   assert.equal(contract.sourceTerms.signedDate,'2027-02-17');
   assert.equal(contract.signedDate,signedDate);
   assert.deepEqual(contract.data,JSON.parse(data));
   cases.push({brand,version,origin,detail:{contract,order,lines},rows});
  }
  return cases;
 } finally {await f.client.close();}
}
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=fileURLToPath(new URL('../../trial-ui/',import.meta.url));
const server=createServer(async(req,res)=>{try{const path=new URL(req.url,'http://localhost').pathname;res.setHeader('Content-Type',path.endsWith('.js')?'text/javascript;charset=utf-8':path.endsWith('.css')?'text/css;charset=utf-8':'text/html;charset=utf-8');res.end(path==='/'?'<!doctype html><body></body>':await readFile(root+path));}catch{res.writeHead(404).end();}}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
// Optionally compare the pre-upgrade renderer and UI from a local baseline checkout.
try {
 const page=await browser.newPage();
 await page.goto('http://127.0.0.1:'+server.address().port);
 for(const name of ['fflate.min','contract-word-edit','contract-document'])await page.addScriptTag({url:'/'+name+'.js'});
 const capture=async(fixture,ui)=>page.evaluate(async({brand,ui,detail,rows})=>{
   const {contractDetails,legacyQuote}=await import(ui);
   const k=detail.contract;
   const options={quote:legacyQuote(detail,rows,{},null),details:contractDetails(detail),contractNumber:'TEST'};
   const templateFiles=await Promise.all(Object.entries({HDKT:'hdkt',TAM_UNG:'tam-ung',BBNT:'bien-ban'}).map(async([file,key])=>({file,templateBytes:await (await fetch('/mau-hop-dong-'+(brand==='VG'?'vigifts':'bach-ngan')+'-'+key+'.docx')).arrayBuffer()})));
   const {unzipSync,strFromU8}=fflate;
   const xml=b=>strFromU8(unzipSync(b)['word/document.xml']);
   const single=await ContractDocument.build({...options,documentType:'TAM_UNG',templateBytes:templateFiles[1].templateBytes});
   const files=unzipSync((await ContractDocument.buildPack({...options,templateFiles})).bytes);
   return {single:xml(single),pack:templateFiles.map(t=>xml(files[t.file+'.docx'])),signedDate:k.signedDate};
 },{...fixture,ui});
 const current=[];
 const cases=await readFixtures(root);
 for(const fixture of cases){
   const {brand,version,origin}=fixture;
   const doc=await capture(fixture,'/contract-ui.js');
   assert.equal(doc.signedDate,fixture.detail.contract.signedDate);
   const day=origin==='source'?'17':'12';
   const text=doc.single.replace(/<[^>]+>/g,'');
   if(version)assert.ok(text.includes('Cần Thơ, ngày '+day+' tháng 02 năm 2027'),brand+' '+origin+' missing header');
   assert.equal(doc.single,doc.pack[1]);
   assert.match(text,new RegExp('ký ngày\\s+'+day+'(?:/02/| tháng 02 năm )2027'));
   current.push(doc);
 }
 if(process.env.BASELINE_UI){
   const baseline=await readFixtures(process.env.BASELINE_UI);
   await page.route('**/baseline-ui.js',route=>route.fulfill({path:process.env.BASELINE_UI+'/contract-ui.js',contentType:'text/javascript'}));
   await page.addScriptTag({path:process.env.BASELINE_UI+'/contract-document.js'});
   for(const [i,fixture] of baseline.entries()){
     assert.deepEqual(current[i],await capture(fixture,'/baseline-ui.js'),fixture.brand+' '+fixture.origin);
     console.log('MATCH',fixture.brand,fixture.origin);
   }
 }
 console.log('PASS BN/VG archived date, single Word and three ZIP documents',process.env.BASELINE_UI?'baseline compared':'');
}finally{await browser.close();await new Promise(r=>server.close(r));}
