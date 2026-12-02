// Local DOM/API fixture; no live QR or bank transaction.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const source=await readFile(new URL('../../trial-ui/pos-deposit-qr.js',import.meta.url));
const server=createServer((req,res)=>{res.setHeader('Content-Type',req.url==='/module.js'?'text/javascript':'text/html');res.end(req.url==='/module.js'?source:'<label>Khách hàng<input id="customer"></label><input id="amount" value="115500"><select id="method"><option value="transfer">Chuyển khoản</option></select><input id="confirmed" type="checkbox"><div id="root"></div>');});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
try{for(const width of [1366,390]){
 const page=await browser.newPage({viewport:{width,height:900}});await page.goto(`http://127.0.0.1:${server.address().port}`);
 await page.evaluate(async()=>{
  const {depositQrControls}=await import('/module.js');window.posts=[];
  const el=(tag,cls='',text='')=>{const n=document.createElement(tag);n.className=cls;n.textContent=text;return n;};
  const button=(text,cls,fn)=>{const b=el('button',cls,text);b.type='button';b.onclick=fn;return b;};
  const payload=()=>({shiftId:'shift',customerId:document.querySelector('#customer').value});
  const identity=JSON.stringify({owner:'u',cart:payload(),total:384999,amount:115500});
  const ui=depositQrControls({el,button,modal:()=>{const dlg=el('dialog'),body=el('div');dlg.append(body);document.body.append(dlg);return {dlg,body,show:()=>dlg.showModal(),close:()=>dlg.close()};},
   api:async(path,method,body)=>{if(path==='/pos/qr'){window.posts.push(body);if(!body.customerId)throw Object.assign(Error('Vui lòng chọn hoặc tạo khách hàng cụ thể trước khi thanh toán.'),{status:400,code:'POS_DEPOSIT_QR_NOT_CREATED'});return {id:'fixture',amount:115500,content:'FIXTURE ONLY',url:'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',expiresAt:new Date(Date.now()+60000).toISOString()};}if(path.endsWith('/status'))return {paid:false,consumed:false};if(path.endsWith('/share-options'))return {options:[]};throw Error(path);},
   money:String,input:document.querySelector('#amount'),method:document.querySelector('#method'),confirmed:document.querySelector('#confirmed'),total:()=>384999,payload,owner:()=> 'u',changed:()=>{},restore:{creationAttempt:{identity,body:{...payload(),depositAmount:115500,key:'original-uncertain-key'}}}});
  document.querySelector('#root').append(ui.box);
 });
 await page.getByRole('button',{name:'Kiểm tra kết quả tạo QR',exact:true}).click();
 assert.match(await page.locator('#root .pos-note').innerText(),/chọn hoặc tạo khách hàng/);
 await page.locator('#customer').fill('fixture-customer');
 await page.getByRole('button',{name:'Tạo / gửi mã thanh toán',exact:true}).click();
 await page.locator('dialog[open] img').waitFor();
 const posts=await page.evaluate(()=>window.posts);assert.equal(posts.length,2);assert.equal(posts[0].key,'original-uncertain-key');assert.notEqual(posts[1].key,posts[0].key);assert.equal(posts[1].customerId,'fixture-customer');assert.equal(posts[1].depositAmount,115500);
 assert.equal(await page.locator('#confirmed').isChecked(),false);
 await page.close();
}console.log('PASS desktop/mobile: restore uncertain attempt → definitive rejection → correct customer → one-click QR popup, no paid claim');}
finally{await browser.close();server.close();}
