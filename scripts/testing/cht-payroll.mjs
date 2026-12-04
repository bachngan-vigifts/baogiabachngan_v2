/** CHT payroll UI regression on actual router/PGlite, fake data only. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {setup} from '../../tests/helpers/pos-fixture.ts';
import {hrSalaryProfiles} from '../../src/modules/hr/schema.ts';
import {incomingShipments,incomingShipmentLines,supplierReceipts,supplierReceiptLines} from '../../src/modules/suppliers/schema.ts';
import {storeManagers} from '../../src/modules/store/schema.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const f=await setup(),root=fileURLToPath(new URL('../../trial-ui/',import.meta.url));
await f.db.insert(hrSalaryProfiles).values({memberId:'emp',effectiveMonth:'2026-11',payrollGroup:'bn',positionLabel:'CHT',baseSalary:4758000,teamBonus:true,updatedBy:'mgr',updatedAt:'2026-11-01T00:00:00Z'});
await f.db.insert(storeManagers).values({memberId:'emp',registerId:f.registerId,assignedBy:'mgr',assignedAt:'2026-11-01T00:00:00Z'});
await f.db.insert(incomingShipments).values({id:'salein-po',ticketNumber:'PO_TEST_AUTO',warehouse:'Kho POS',createdBy:'mgr',createdAt:'2026-11-01T00:00:00Z',updatedAt:'2026-11-01T00:00:00Z'});
await f.db.insert(incomingShipmentLines).values({id:'salein-line',shipmentId:'salein-po',lineNo:1,sku:'00123',unit:'cái',quantity:10,price:20000000,purchaseDiscount:10});
await f.db.insert(supplierReceipts).values({id:'salein-receipt',shipmentId:'salein-po',receiptNo:'PNH_TEST_AUTO',receivedDate:'2026-11-05',receivedBy:'emp',warehouse:'Kho POS',clientKey:'salein-receipt',createdAt:'2026-11-05T00:00:00Z'});
await f.db.insert(supplierReceiptLines).values({receiptId:'salein-receipt',lineId:'salein-line',sku:'00123',goodQty:10});
const server=createServer(async(req,res)=>{try{
 const u=new URL(req.url,'http://localhost');
 if(u.pathname.startsWith('/api/staff/')){
  const chunks=[];for await(const chunk of req)chunks.push(chunk);
  const body=chunks.length?JSON.parse(Buffer.concat(chunks).toString()):undefined,token=req.headers.authorization?.replace(/^Bearer /,'');
  const r=await f.call(u.pathname.slice('/api/staff'.length)+u.search,token?'__Host-bn-session='+token:'',req.method,body);
  res.writeHead(r.status,{'content-type':'application/json'}).end(JSON.stringify(r.data));return;
 }
 const path=u.pathname==='/'?'/index.html':u.pathname;let bytes=await readFile(root+path);
 if(path.endsWith('.html'))bytes=Buffer.from(bytes.toString().replace('<head>','<head><meta name="bn-api" content="/api/staff">'));
 res.setHeader('content-type',path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.ttf')?'font/ttf':'text/html;charset=utf-8');res.end(bytes);
}catch(e){res.writeHead(500).end(e.message);}}).listen(0,'127.0.0.1');
await new Promise(r=>server.once('listening',r));
const origin='http://127.0.0.1:'+server.address().port,out='/workspace/scratch/cht-payroll';await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']}),results=[];
try{
 for(const width of [1440,390]){
  const context=await browser.newContext({viewport:{width,height:1000},locale:'vi-VN'});
  await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  const user=(await f.call('/me',f.mgr)).data.user;
  await context.addInitScript(({user,token})=>{localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));},{user,token:f.mgr.split('=')[1]});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/#/payroll?month=2026-11');
  await page.locator('#pr-quick').waitFor();
  const button=page.locator('[data-act="store-manager-payroll"]');
  if(!await button.isVisible()){const more=page.locator('#payroll-board [data-mobile-toolbar-toggle]');if(await more.count())await more.click();}
  await button.click();
  const dlg=page.locator('dialog[open]').filter({hasText:'Duyệt Sale-in / H_QL'});
  const fillMoney=async(name,value)=>{const input=dlg.locator('[name="'+name+'"]');const label=input.locator('..');await label.locator('[data-money-proxy]').fill(value);};
  assert.equal(await dlg.locator('[name="saleInAmount"]').inputValue(),'180000000');
  await dlg.locator('summary').filter({hasText:'Chứng từ và dòng hàng'}).click();
  await dlg.getByRole('link',{name:'PNH_TEST_AUTO'}).waitFor();
  if(width===390){await fillMoney('saleInAmount','160000000');await dlg.locator('[name="adjustmentReason"]').fill('Đối chiếu giảm phần hàng không tính thưởng');}
  if(width===1440){await fillMoney('saleInAmount','1');await dlg.getByRole('button',{name:'Dùng số tự tính',exact:true}).click();assert.equal(await dlg.locator('[name="saleInAmount"]').inputValue(),'180000000');assert.match(await dlg.locator('[name="saleInAmount"]').locator('..').locator('[data-money-proxy]').inputValue(),/180.*000.*000/);}
  for(let i=0;i<4;i++)await dlg.locator('[name="score'+i+'"]').fill('0.25');
  await fillMoney('variance',width===1440?'0':'1');
  await dlg.locator('[name="reconciliationConfirmed"]').check();
  await dlg.locator('[name="evidence"]').fill('PNH giả 180tr / kiểm kho giả / đủ 4 điểm');
  await dlg.screenshot({path:out+'/review-'+width+'.png'});
  await dlg.getByRole('button',{name:'Duyệt và cập nhật lương tạm tính'}).click();
  await dlg.waitFor({state:'detached'});
  const b=(await f.call('/hr/payroll/2026-11',f.mgr)).data.rows.find(r=>r.member.id==='emp').payslip;
  assert.equal(b.income.find(l=>l.key==='saleInBonus').amount,width===1440?900000:400000);
  assert.deepEqual(errors,[]);results.push({width,autoFilled:true,amount:b.income.find(l=>l.key==='saleInBonus').amount});
  await context.close();
 }
 await writeFile(out+'/results.json',JSON.stringify(results,null,2));console.log(JSON.stringify(results));
}finally{await browser.close();server.close();await f.client.close();}
