// Production form entry points, synthetic API responses, no banking or CRM connections.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const { chromium }=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
try {
 for(const width of [1366,390]) for(const flow of ['pos','crm','finalize','quick','ghn','correct']){
  const page=await browser.newPage({viewport:{width,height:860}});
  page.setDefaultTimeout(3500);
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin!=='http://localhost')return route.abort();
   if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/pos.css">'});
   const file=new URL('../../trial-ui'+url.pathname,import.meta.url);
   return route.fulfill({contentType:url.pathname.endsWith('.css')?'text/css':'text/javascript',body:await readFile(file)});
  });
  await page.goto('http://localhost');
  await page.evaluate(async flow=>{
   window.posts=[]; window.reads=[];window.mode='active';
   const refund={id:'r',returnNo:'R',status:'processing',reason:'Fixture',receivedAt:'2026-01-01',refundableAfterReceive:100,total:100,lines:[],refunds:[],allocations:[]};
   const detail={order:{id:'o',orderNo:'O',status:'cancelled',total:100},registerId:'reg',returns:[refund],account:{paid:100,available:100},lines:[],warehouses:[],drawers:[{id:'d',name:'Két thử'}],canApprove:flow==='finalize',canRefund:true,manager:true};
   const api=async(path,method,body)=>{
    if(method==='POST'){posts.push({path,body});return {status:'completed'};}
    reads.push(path);
    if(path==='/refund-evidence/readiness')return {version:1,mode:window.mode};
    if(path.includes('/refund-evidence'))return {version:1,mode:window.mode,allowExternal:true,candidates:[{id:'bank1',label:'05/12 · 100 đ · Test'}]};
    if(path.endsWith('quick-cancel'))return {orderNo:'O',method:'transfer',amount:100,revision:1,lines:[],ghn:[],shifts:[{id:'s',memberName:'Thử',openedAt:'2026-01-01'}]};
    return detail;
   };
   const args={api,orderId:'o',toast(){},onChanged(){},money:String};
   if(flow==='pos')await (await import('/pos-returns.js')).openPosReturns({...args,shift:{id:'s',registerId:'reg'},register:{id:'reg'}});
   else if(flow==='crm'||flow==='finalize')await (await import('/crm-returns.js')).openCrmReturns(args);
   else if(flow==='correct')document.body.append((await import('/crm-returns.js')).refundCorrectionForm({id:'f',refundNo:'F',amount:100,method:'cash'},{api,onDone(){},onBack(){}}));
   else await (await import('/pos-quick-cancel.js')).openPosQuickCancel({...args,ghn:flow==='ghn'});
  },flow);
  const btn=name=>page.getByRole('button',{name,exact:true});
  if(flow==='pos'){
   await page.getByLabel('Phương thức hoàn tiền').selectOption('transfer');
   await page.getByLabel('Tham chiếu chuyển khoản').fill('TEST');
   await page.getByLabel('Tôi xác nhận đã thực trả').check();
  }else if(flow==='crm'||flow==='finalize'){
   await btn(flow==='crm'?'Hoàn tiền':'Duyệt & hoàn tất').click();
   await page.getByLabel('Két ghi nhận').selectOption('d');
   await page.getByLabel('Mã giao dịch chuyển khoản').fill('TEST');
   if(flow==='finalize')await page.getByRole('checkbox').check();
  }else if(flow==='correct'){
   await page.getByLabel('Lý do sửa').fill('Lý do thử nghiệm');
   await page.getByLabel('Mã giao dịch chuyển khoản').fill('TEST');
  }else{
   await page.getByLabel('Lý do huỷ').fill('Hủy thử nghiệm');
   await page.getByLabel('Mã giao dịch đã chuyển hoàn tiền').fill('TEST');
   await page.getByRole('checkbox').check();
  }
  const save=btn({pos:'Xác nhận đã hoàn tiền',crm:'Kiểm tra hoàn tiền',finalize:'Duyệt & hoàn tất',ghn:'Xác nhận huỷ nhanh',quick:'Huỷ đơn · hoàn tiền · nhập kho',correct:'Xác nhận sửa phiếu'}[flow]);
  await save.click();
  assert.equal(await page.evaluate(()=>posts.length),0);
  const kind=page.getByLabel('Nguồn chứng từ');
  await kind.selectOption('external');
  if(flow==='pos'||flow==='crm'||flow==='finalize'){
   const amount=page.getByLabel(/Số tiền (thực hoàn|hoàn cho khách)/);
   await amount.fill('50');
   assert.equal(await kind.inputValue(),'');
   await amount.fill('100');
  }
  await kind.selectOption('sepay');
  await page.getByLabel('Giao dịch tiền ra SePay').selectOption('bank1');
  await save.click();
  if(flow==='crm')await btn('Đã hoàn tiền').click();
  await page.waitForFunction(()=>posts.length===1);
  const {body}=await page.evaluate(()=>posts[0]);
  const evidence=flow==='finalize'?body.refund:body;
  assert.equal(evidence.evidenceKind,'sepay');assert.equal(evidence.sepayDebitId,'bank1');
  const endpoints={pos:'/pos/returns/r/refund-evidence?shiftId=s&amount=100',crm:'/orders/o/returns/r/refund-evidence?drawerId=d&amount=100',finalize:'/orders/o/returns/r/refund-evidence?drawerId=d&amount=100&action=finalize',ghn:'/pos/orders/o/ghn-quick-cancel/refund-evidence?shiftId=s',quick:'/pos/orders/o/quick-cancel/refund-evidence?shiftId=s',correct:'/refunds/f/correct/refund-evidence'};
  assert((await page.evaluate(()=>reads)).includes(endpoints[flow]));
  console.log('PASS',width,flow);await page.close();
 }
}finally{await browser.close();}
