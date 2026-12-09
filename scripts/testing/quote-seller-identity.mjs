/** Local real CRM router/PGlite; never edits a production quote. */
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {setup} from '../../tests/helpers/pos-fixture.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const f=await setup(),user=(await f.call('/me',f.mgr)).data.user,token=f.mgr.split('=')[1];
const root=fileURLToPath(new URL('../../trial-ui/',import.meta.url));let writes=0;
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),path=u.pathname;
 if(path.startsWith('/api/staff/')){let body;const chunks=[];for await(const chunk of req)chunks.push(chunk);if(chunks.length)body=JSON.parse(Buffer.concat(chunks).toString());
 if(req.method==='PUT'&&path.startsWith('/api/staff/quotes/'))writes++;
 const bearer=req.headers.authorization?.replace(/^Bearer /,'')||'';const r=await f.call(path.slice('/api/staff'.length)+u.search,bearer?'__Host-bn-session='+bearer:'',req.method,body);
 res.writeHead(r.status,{'content-type':'application/json'}).end(JSON.stringify(r.data));return;}
 let data=await readFile(root+(path==='/'?'index.html':path));if(path==='/'||path==='/index.html')data=Buffer.from(data.toString().replace('<head>','<head><meta name="bn-api" content="/api/staff">'));
 res.setHeader('content-type',path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.ttf')?'font/ttf':'text/html');res.end(data);
 }catch(e){res.writeHead(500).end(e.message);}}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
try{for(const width of [390,1280])for(const [type,template] of [['VIGIFTS',''],['B2B','sale'],['B2B','']]){
 const q=await f.call('/quotes',f.mgr,'POST',{type,...(template?{template}:{}),quoteNo:'IDENTITY_'+width+'_'+type+'_'+template,date:'2026-12-09',customer:'Khách kiểm thử',vat:8,notes:'Ghi chú riêng của khách',rows:[{name:'Hàng thử',qty:1,price:100000}]});assert.equal(q.status,201,JSON.stringify(q.data));
 const context=await browser.newContext({viewport:{width,height:844}});await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
 await context.addInitScript(({token,user})=>{localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));},{token,user});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(origin+'/#/quotes/'+q.data.id);await page.locator('#line-list tr').first().waitFor();
 const owner=type==='VIGIFTS'?'CÔNG TY TNHH SẢN XUẤT THƯƠNG MẠI QUẢNG CÁO VIGIFTS':'CÔNG TY TNHH SẢN XUẤT THƯƠNG MẠI BÁCH NGÂN';
 const notes='Chủ tài khoản: '+owner+'\nSố tài khoản: 123456 tại ngân hàng riêng\nGhi chú riêng của khách';
 await page.locator('#quote-form [name=notes]').fill(notes);
 const response=page.waitForResponse(r=>r.url().includes('/api/staff/quotes/'+q.data.id)&&r.request().method()==='PUT');await page.keyboard.press('Control+s');assert.equal((await response).status(),200);
 await page.reload();await page.locator('#line-list tr').first().waitFor();assert.equal(await page.locator('#quote-form [name=notes]').inputValue(),notes);
 for(const src of ['pdf-lib.min.js','fontkit.umd.min.js','quote-seller-identity.js','hrc-pdf.js','editable-pdf.js'])await page.addScriptTag({url:origin+'/'+src});
 const doc=(await f.call('/quotes/'+q.data.id,f.mgr)).data.data;
 const result=await page.evaluate(async doc=>{
  const bytes=await EditableQuotePdf.create({state:doc,images:[null]});
  let blocked=false;try{await EditableQuotePdf.create({state:{...doc,notes:'Chủ tài khoản: CÔNG TY KHÁC'},images:[null]});}catch(e){blocked=e.message.includes('chủ tài khoản');}
  return {length:bytes.length,blocked};
 },doc);assert(result.length>1000);assert(result.blocked);assert.deepEqual(errors,[]);
 console.log(JSON.stringify({width,type,template,savedReopened:true,pdf:result}));await context.close();
}}finally{await browser.close();server.close();await f.client.close();}
