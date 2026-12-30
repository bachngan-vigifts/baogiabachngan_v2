// Local Chromium smoke test of the actual order source buttons. All network routes intercepted.
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=new URL('../../trial-ui/',import.meta.url);
const origin='https://fixture.test';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
try{
 for(const width of [390,1280]){
  const page=await browser.newPage({viewport:{width,height:890},serviceWorkers:'block'});
  const errors=[],posts=[];
  page.on('pageerror',e=>{console.error(e.message);errors.push(e.message)});
  page.setDefaultTimeout(4000);
  let mode,changed;
  await page.route('**/*',async r=>{
   const req=r.request(),u=new URL(req.url());
   if(u.origin!==origin)return r.abort();
   if(!u.pathname.startsWith('/api/staff/')){
    const file=new URL(u.pathname.slice(1)||'index.html',root);
    if(!file.href.startsWith(root.href))return r.abort();
    if(file.pathname.endsWith('/index.html'))return r.fulfill({contentType:'text/html; charset=utf-8',body:(await readFile(file,'utf8')).replace('<head>','<head><meta name="bn-api" content="/api/staff">')});
    return r.fulfill({path:fileURLToPath(file)}).catch(()=>r.abort());
   }
   const path=u.pathname.slice(10),json=data=>r.fulfill({json:data,headers:{'server-timing':'region;desc="ap-northeast-2"'}});
   const lines=(mode==='ambiguous'?[4,6]:[2,3]).map((qty,i)=>({id:i?'B':'A',sku:mode==='duplicate'?'SAME':i?'B':'A',name:i?'Ấm':'Ly',unit:'Cái',qty,left:qty,deliveredQty:0,unitPrice:1000,amount:1000*qty}));
   const schedule=(id,room)=>({id,deliveryNo:'GH-'+id,plannedDate:'2030-01-01',version:'v1',room});
   const split=['split','manual','duplicate'].includes(mode);
   const schedules=mode==='new'||(mode==='cancel'&&changed)?[]:[
    schedule('X',split?{A:2}:{A:2,B:3}),schedule('Y',split?{B:3}:mode==='ambiguous'?{A:2,B:3}:{C:1})];
   if(mode==='stale'&&changed)schedules[0].version='v2';
   if(path==='/orders/'+mode)return json({order:{id:mode,channel:'crm',status:'confirmed',orderNo:'DH-TEST',customerName:'Khách mô phỏng',warehouseId:'wh',quoteType:'B2B',total:5000,orderDate:'2026-12-01'},
    lines,receivable:{balance:5000,paid:0},deliveries:schedules.map(t=>({...t,status:'planned',lines:Object.entries(t.room).map(([orderLineId,qty])=>({orderLineId,qty}))})),payments:[],schedules:[]});
   if(path.endsWith('/sourcing'))return json({warehouseName:'Kho thử',warehouseId:'wh',allocations:[],candidates:[],transferFrom:[],lines:lines.map(x=>({...x,lineId:x.id,remaining:x.qty,toAdd:x.qty,held:0,pending:0,issuedPending:0,transferConfirmed:0,purchaseOnTime:0,warnings:[]}))});
   if(path.endsWith('/packing')){
    if(req.method()==='POST'){posts.push(req.postDataJSON());return json({sentToWarehouse:true,slips:[{}]})}
    return json({lines,schedules,slips:[],canRequest:true,delivery:{customer:{address:'Địa chỉ thử'}},stockAvailability:lines.map(l=>({sku:l.sku,warehouseId:'wh',available:changed&&mode==='short'?0:10}))});
   }
   return json({user:{id:'mgr',role:'manager',name:'Kiểm thử',email:'tester@example.invalid'},total:0,all:0,lines:[],holds:[],members:[],positions:[],orders:[],quotes:[],customers:[],tasks:[],counts:{total:0},products:[],items:[],warehouses:[],notifications:[],deliveries:[],inventory:[],policies:[]});
  });
  await page.addInitScript(()=>location.origin==='https://fixture.test'&&localStorage.setItem('bn-v2-session','fixture'));
  for(mode of ['split','same','ambiguous','manual','new','duplicate','stale','cancel','short']){
   changed=false;posts.length=0;
   await page.goto(origin+'/#/orders/'+mode);
   const loc=s=>page.locator(s);
   await loc('#work-tab-packing').click();
   const buttons=loc('#order-source-tools button').filter({hasText:'Đóng gói'});
   await buttons.first().waitFor({state:'visible'});
   const labels=await buttons.allTextContents();
   if(process.env.REPRO){
    assert.equal(labels.length,1);await buttons.first().click();await loc('#pack-save').click();
    await loc('#pack-dialog').waitFor({state:'hidden'});console.log('BEFORE',width,labels,JSON.stringify(posts));break;
   }
   if(['split','ambiguous','duplicate'].includes(mode))assert.equal(labels.length,2,labels.join(','));
   if(mode==='same')assert.match(labels.join(''),/2 mã · GH-X/);
   if(mode==='split')assert.deepEqual(labels.map(s=>s.match(/1 mã · GH-[XY]/)?.[0]).sort(),['1 mã · GH-X','1 mã · GH-Y']);
   if(process.env.EVIDENCE&&['split','same'].includes(mode)){
    await loc('#order-source-tools').evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
    await page.screenshot({path:process.env.EVIDENCE+'/'+width+'-'+mode+'.png'});
   }
   changed=true;
   if(mode==='manual')await loc('#order-pack').click();
   else if(mode==='ambiguous')await buttons.filter({hasText:'GH-Y'}).click();
   else await buttons.first().click();
   if(['stale','cancel','short'].includes(mode)){
    await loc('.toast').filter({hasText:/vừa đổi|vừa thay đổi/}).first().waitFor();
    assert.equal(await loc('#pack-dialog').isVisible(),false);
   }else{
    await loc('#pack-dialog').waitFor();
    const select=loc('[name=existingTrip]');
    if(mode==='manual'){
      await select.selectOption('X');await loc('#pack-save').click();
      await loc('#pack-error').filter({hasText:/tách phiếu/}).waitFor();
      await loc('#pack-dialog [data-close]').first().click();
    }else{
      if(mode==='duplicate')await select.selectOption('X');
      await loc('#pack-save').click();await loc('#pack-dialog').waitFor({state:'hidden'});
      assert.equal(posts.length,1);
      const p=posts[0];
      assert.equal(p.sendToWarehouse,true);
      assert.deepEqual(p.allocations.map(x=>[x.orderLineId,x.qty]),['split','duplicate'].includes(mode)?[['A',2]]:[['A',2],['B',3]]);
      if(mode==='new'){assert.ok(p.schedule.plannedDate);assert.equal(p.existingTrip,undefined)}
      else{assert.equal(p.schedule,undefined);assert.deepEqual(p.existingTrip,{id:mode==='ambiguous'?'Y':'X',version:'v1'})}
    }
   }
   if(['stale','cancel','short','manual'].includes(mode))assert.equal(posts.length,0);
   assert.deepEqual(errors,[]);
   console.log('PASS',width,mode);
   await page.goto('about:blank');
  }
  await page.close();
 }
}finally{await browser.close()}
