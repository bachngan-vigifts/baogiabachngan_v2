/** Local UI regression: "Giá nhập và NCC · Báo giá Sale" supplier picker + existing "Thêm NCC" drawer. All API calls are mocked. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,extname} from 'node:path';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright'),root=fileURLToPath(new URL('../../',import.meta.url));
const html=`<!doctype html><html class="app-shell" lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/trial-ui/style.css"><link rel="stylesheet" href="/trial-ui/suppliers.css"><link rel="stylesheet" href="/trial-ui/mobile-design.css"><link rel="stylesheet" href="/trial-ui/dialog-layout.css"><link rel="stylesheet" href="/trial-ui/ui-font.css">
<main id="view-suppliers"></main><script type="module">
import {reviewPurchaseCosts} from '/trial-ui/purchase-cost-review.js';import {initSuppliers} from '/trial-ui/suppliers.js';
const db=[{id:'s1',name:'Công ty Minh Long',phone:'0281111111',active:true,contacts:[{kind:'order',name:'Chị Lan',email:'lan@ml.vn',phone:'0901111111'}]},{id:'s2',name:'Gốm Sứ Bình Dương',phone:'0274222222',active:true,contacts:[]}];
window.calls=[];
const api=async(path,method='GET',body)=>{calls.push({path,method,body});
 if(path.startsWith('/suppliers?'))return {suppliers:db.map(({contacts,...s})=>({...s,contacts:contacts.length,accounts:0,orders:0}))};
 if(path==='/suppliers'&&method==='POST'){const s={id:'s'+(db.length+1),name:body.name,phone:body.phone,active:true,contacts:body.contacts};db.push(s);const {contacts,...supplier}=s;return {supplier,contacts,accounts:[],orders:0};}
 const m=path.match(/^\\/suppliers\\/([^/]+)$/);if(m){const {contacts,...supplier}=db.find(s=>s.id===decodeURIComponent(m[1]));return {supplier,contacts,accounts:[],orders:0};}
 if(path==='/supplier-account-candidates')return {accounts:[]};throw Error('unexpected '+path);};
const sup=initSuppliers({api,root:document.querySelector('#view-suppliers'),toast:()=>{},confirmBox:async()=>true,canLinkAccounts:()=>true});
window.result=null;
window.start=()=>reviewPurchaseCosts([
 {sku:'KNCTTX',name:'KỶ NIỆM CHƯƠNG KNCTTX',qty:2,price:250000},
 {sku:'MLG-JASMINE',name:'Bộ trà Minh Long Jasmine Hoàng Cung men ngọc viền vàng 24K quà tặng doanh nghiệp in logo khách hàng',qty:10,price:1850000},
 {sku:'LY-SU',name:'Ly sứ trắng',qty:5,price:80000}],[],{onlyMissing:true,approval:true,sale:true,
 suppliers:{list:()=>api('/suppliers?active=1').then(d=>d.suppliers),detail:id=>api('/suppliers/'+encodeURIComponent(id)),create:host=>sup.createIn(host)}}).then(r=>{window.result=r;});
window.ready=true;
</script>`;
const server=createServer(async(req,res)=>{try{const p=new URL(req.url,'http://localhost').pathname,file=resolve(root,'.'+p);if(p!=='/'&&!file.startsWith(resolve(root,'trial-ui')+'/')){res.writeHead(404).end();return;}res.setHeader('Content-Type',{'.js':'text/javascript','.css':'text/css'}[extname(p)]||'text/html');res.end(p==='/'?html:await readFile(file));}catch{res.writeHead(404).end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}:{}),out=process.env.SCREENSHOT_DIR||'/tmp/purchase-cost-supplier-picker';await mkdir(out,{recursive:true});const results=[];
try{for(const [width,height] of [[1440,900],[1366,768],[390,844]]){
 const page=await browser.newPage({viewport:{width,height}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:'+server.address().port+'/');await page.waitForFunction(()=>window.ready);await page.evaluate(()=>{window.start();});
 const dialog=page.locator('.purchase-cost-dialog[open]');await dialog.waitFor();
 const pick=n=>dialog.getByRole('combobox',{name:'Chọn NCC đang có dòng '+n}),info=n=>dialog.getByRole('textbox',{name:'Thông tin NCC dòng '+n});
 // Supplier list is loaded once for all rows.
 await pick(1).fill('minh');await dialog.getByRole('option',{name:/Công ty Minh Long/}).waitFor();
 assert.equal(await page.evaluate(()=>calls.filter(c=>c.path.startsWith('/suppliers?')).length),1);
 if(width!==1366)await page.screenshot({path:`${out}/list-open-${width}.png`});
 await pick(1).press('ArrowDown');await pick(1).press('Enter');
 await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Thông tin NCC dòng 1');
 assert.equal(await info(1).inputValue(),'Công ty Minh Long · Liên hệ: Chị Lan · ĐT: 0901111111');
 await info(1).press('End');await info(1).pressSequentially(' (giao kho Q7)');
 // Escape on an open list closes only the list.
 await pick(2).fill('gốm');await dialog.getByRole('option',{name:/Gốm Sứ Bình Dương/}).waitFor();await pick(2).press('Escape');
 assert.equal(await dialog.getByRole('listbox').count(),0);assert.equal(await dialog.isVisible(),true);
 await pick(2).fill('zzz');await dialog.getByText('Không thấy NCC phù hợp',{exact:false}).waitFor();
 await info(2).fill('NCC lẻ chị Hoa 0912 345 678');
 // Existing "Thêm NCC" drawer opens on top of the popup; Escape closes only the drawer.
 const add=dialog.getByRole('button',{name:'Thêm NCC mới cho dòng 3'}),drawer=page.locator('.purchase-cost-dialog .sup-drawer:not([hidden])');
 await add.click();await drawer.waitFor();
 assert.equal(await page.evaluate(()=>document.activeElement?.name),'name');
 await page.keyboard.press('Escape');await drawer.waitFor({state:'detached'});
 assert.equal(await dialog.isVisible(),true);assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('aria-label')),'Thêm NCC mới cho dòng 3');
 assert.equal(await info(2).inputValue(),'NCC lẻ chị Hoa 0912 345 678');
 await add.click();await drawer.waitFor();await drawer.locator('[name=name]').fill('NCC Mới Tạo '+width);await drawer.locator('[name=phone]').fill('0987654321');
 if(width!==1366)await page.screenshot({path:`${out}/add-drawer-${width}.png`});
 await drawer.getByRole('button',{name:'Thêm nhà cung cấp'}).click();await drawer.waitFor({state:'detached'});
 assert.equal(await info(3).inputValue(),'NCC Mới Tạo '+width+' · ĐT: 0987654321');assert.equal(await dialog.isVisible(),true);
 assert.equal(await page.locator('#view-suppliers > .sup-drawer').count(),1,'drawer moves back to the suppliers page');
 // Layout: no horizontal scroll; supplier box wide enough and not clipped.
 const m=await page.evaluate(()=>{const wrap=document.querySelector('.purchase-cost-table-wrap'),ta=[...document.querySelectorAll('.purchase-cost-supplier textarea')];return {wrapScroll:wrap.scrollWidth>wrap.clientWidth+1,pageScroll:document.documentElement.scrollWidth>innerWidth,widths:ta.map(t=>Math.round(t.getBoundingClientRect().width)),clipped:ta.some(t=>t.scrollHeight>t.clientHeight+1),font:getComputedStyle(ta[0]).fontSize,addH:Math.round(document.querySelector('.purchase-cost-supplier-add').getBoundingClientRect().height)};});
 assert.equal(m.wrapScroll,false);assert.equal(m.pageScroll,false);assert.equal(m.clipped,false);assert.ok(Math.min(...m.widths)>=(width>640?240:300),'supplier box width '+m.widths);
 if(width<=640){assert.equal(m.font,'16px');assert.ok(m.addH>=44);}
 for(const n of [1,2,3])await dialog.getByRole('textbox',{name:'CK hoặc giá nhập dòng '+n}).fill('30');
 await dialog.getByRole('button',{name:'Lưu giá mua & duyệt',exact:true}).click();await page.waitForFunction(()=>window.result);
 const sent=await page.evaluate(()=>window.result.map(r=>r.supplierInfo));
 assert.deepEqual(sent,['Công ty Minh Long · Liên hệ: Chị Lan · ĐT: 0901111111 (giao kho Q7)','NCC lẻ chị Hoa 0912 345 678','NCC Mới Tạo '+width+' · ĐT: 0987654321']);
 assert.ok(await page.evaluate(()=>window.result.every(r=>!('supplierId' in r))));
 assert.deepEqual(errors,[]);results.push({width,...m});await page.close();
}}finally{await browser.close();server.close();}
console.log(JSON.stringify({ok:true,results,screenshots:out}));
