from playwright.sync_api import sync_playwright
from pathlib import Path
script=Path('trial-ui/store-reports.js').read_text()
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for size in [(1366,768),(390,844)]:
  page=b.new_page(viewport=dict(zip(('width','height'),size)))
  page.route('https://fixture.test/**',lambda r:r.fulfill(body=script,content_type='text/javascript') if r.request.url.endswith('/ui.js') else r.fulfill(body='',content_type='text/html'))
  page.goto('https://fixture.test/')
  page.evaluate("""async()=>{let mod=await import('/ui.js');window.saved=[];let app=mod.initStoreReports({root:document.body,toast:()=>{},esc:x=>String(x??''),money:String,userId:()=>'',api:async(u,m,body)=>{
  if(u==='/store/status')return {canReview:true,canAssign:true,stocktakeReviewFields:true,labels:{kinds:{},reviews:{}},reviewFor:{stocktake:['stocktake_incomplete']}};
  if(m==='POST'){saved.push(body);return {}}
  if(u.includes('/draft?'))return {report:{id:'r',review:'stocktake_incomplete',reviewReason:'Thiếu mã A',reviewEvidence:'Phiếu 12',reviewNote:'Thiếu mã A\\nChứng từ: Phiếu 12',state:{state:'on_time'},data:{facts:{surplus:{},shortage:{},scope:{},damaged:{}}}}};
  return {files:[]}
  }});await app.start();window.openReview=()=>app.openReport('r','stocktake','2026-11') }""")
  for _ in range(2):
   page.evaluate('openReview()')
   page.locator('[data-review]').click()
   page.wait_for_selector('dialog[open]',state='detached')
  assert page.evaluate('saved')==[dict(review='stocktake_incomplete',note='Thiếu mã A',evidence='Phiếu 12')]*2
  print(size,'PASS')
  page.close()
 b.close()
