"""Manager weekly board and detail, using only local fixture responses."""
from pathlib import Path
from playwright.sync_api import sync_playwright

ui = Path(__file__).resolve().parents[2] / 'trial-ui'
with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path='/usr/bin/chromium', args=['--no-sandbox'])
    page = browser.new_page()
    def serve(route):
        file = route.request.url.rsplit('/', 1)[-1]
        if file in ('weekly-reports.js', 'weekly-workspace.js'):
            route.fulfill(body=(ui / file).read_text(), content_type='text/javascript')
        else:
            route.fulfill(body='<main></main>', content_type='text/html')
    page.route('https://fixture.test/**', serve)
    page.goto('https://fixture.test/')
    page.evaluate("""async () => {
      const {initWeeklyReports} = await import('/weekly-reports.js');
      const period='2026-11-30', stamp='2026-12-07T02:14:00Z';
      const facts={from:period,to:'2026-12-06',role:'sale'};
      window.week={period,state:'not_due',draftAt:stamp};
      window.detail={kind:'weekly',period,deadline:stamp,factsAt:stamp,facts,member:{id:'staff',name:'Sale'},
        canEdit:false,canSubmit:false,canReview:false,versions:[],blockers:[],reviewLabels:{pending:'Chờ duyệt'},
        draft:{inputs:{},updatedAt:stamp}};
      const api=async path=>{
        if(path.includes('/week?'))return detail;
        if(path.includes('/review?'))return {weeks:[period],people:[{id:'staff',name:'Sale',weeks:[week]}]};
        if(path.includes('/actions'))return {actions:[]};
        return {canReview:true};
      };
      window.app=initWeeklyReports({api,root:document.querySelector('main'),esc:String,money:String});
    }""")
    for state, label in [('not_due','Chưa tới hạn'),('missing','Chưa nộp – quá hạn')]:
        page.evaluate("async state=>{week.state=state;await app.show('month=2026-12')}", state)
        cell = page.locator('td').filter(has=page.get_by_role('button', name='Nháp', exact=False))
        assert label in cell.inner_text()
    page.evaluate("app.openWeek(detail.period,'staff')")
    assert 'Bản nháp · chỉ xem' in page.locator('.wrw-manual .wrw-pane-title, #wrw-pane-manual .wrw-pane-title').inner_text()
    page.evaluate("""async()=>{detail.report={review:'pending',submittedAt:detail.deadline,data:{facts:detail.facts,inputs:{}}};
      detail.draft=null;await app.openWeek(detail.period,'staff')}""")
    assert 'Nội dung đã nộp' in page.locator('#wrw-pane-manual .wrw-pane-title').inner_text()
    browser.close()
