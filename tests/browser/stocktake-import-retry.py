"""Run from repo root with Python Playwright and local Chromium."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

root = Path('trial-ui').resolve()


def serve(route):
    path = route.request.url.removeprefix('https://fixture.test/')
    if not path:
        return route.fulfill(content_type='text/html', body='<main></main>')
    file = (root / path).resolve()
    if file.is_relative_to(root) and file.is_file():
        return route.fulfill(path=file)
    route.abort()


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM', '/usr/bin/chromium'))
    for width in [1366, 390, 320]:
        page = browser.new_page(viewport={'width': width, 'height': 780})
        page.route('**/*', serve)
        page.goto('https://fixture.test/')
        start = """async () => {
          const {initStocktake} = await import('/stocktake-workspace.js');
          window.calls = [];
          const api = async (url, method, body) => {
            if (url === '/me') return {user:{name:'NVBH LOCK',role:'employee',positionId:'sales-lock'}};
            if (url === '/inventory/status') return {canManage:true,canApproveAdjustment:false,
              stocktakePeriods:['2027-01','2026-12'],stocktakeImportLimit:900,stocktakeLimit:300,defaultWarehouseId:'w',warehouses:[{id:'w',name:'Lock'}]};
            if (url.startsWith('/inventory/stocktakes?')) return {sheets:[],total:0};
            calls.push([url, method, body]);
            if(url==='/inventory/stocktakes'){
              throw Object.assign(Error('Thêm ít nhất 1 mã trước khi lưu.'),{status:400,code:'STOCKTAKE_EMPTY'});
            }
            if(url==='/inventory/stocktakes/import'){
              if(!sessionStorage.sent){sessionStorage.sent=JSON.stringify(body);throw Error('Mất phản hồi');}
              if(sessionStorage.sent!==JSON.stringify(body))throw Error('Đổi nội dung khi thử lại');
              return {reportPeriod:body.reportPeriod,sheets:[{refNo:'A'},{refNo:'B'},{refNo:'C'}]};
            }
            return {products:body.skus.map(sku=>({sku,name:'Ly',unit:'cái',expectedQty:10}))};
          };
          await initStocktake({root:document.querySelector('main'),api,confirmBox:async()=>true,userId:()=> 'lock'}).load();
        }"""
        page.evaluate(start)
        page.get_by_role('button', name='Kiểm kho', exact=True).click()
        expect(page.get_by_role('button', name='Hoàn thành')).to_be_disabled()
        feedback = page.locator('.st-feedback')
        save = page.get_by_role('button', name='Lưu tạm', exact=True)
        expect(save).to_be_disabled(timeout=1500)
        page.keyboard.press('Control+s')
        expect(feedback).to_contain_text('ít nhất 1 mã')
        assert page.evaluate('calls') == []
        # Reopen an old unresolved empty save, with the original key and local note.
        page.evaluate("""() => {
          const body={key:'original-001',warehouseId:'w',reportPeriod:'2027-01',lines:[],note:'LOCK'};
          const pending={operation:'save',owner:'lock',path:'/inventory/stocktakes',method:'POST',body};
          localStorage.setItem('bn-stocktake-workspace:lock',JSON.stringify({v:1,dirty:false,notes:[],
            editor:{...body,id:null,revision:0,refNo:''},pending}));
        }""")
        page.reload()
        page.evaluate(start)
        assert page.evaluate('calls') == []
        page.get_by_role('button', name='Kiểm tra lại lần gửi').click()
        expect(feedback).to_contain_text('ít nhất 1 mã')
        expect(page.get_by_role('button', name='Kiểm tra lại lần gửi')).to_have_count(0)
        expect(page.get_by_label('Ghi chú phiếu kiểm')).to_have_value('LOCK')
        expect(save).to_be_disabled()
        assert page.evaluate('calls.splice(0)')[0][2]['key']=='original-001'
        assert not page.evaluate("JSON.parse(localStorage.getItem('bn-stocktake-workspace:lock'))?.pending")
        for button, header in [('Chọn file dữ liệu', 'Sai'), ('Nhập file', 'Mã hàng')]:
            with page.expect_file_chooser() as picker:
                page.get_by_role('button', name=button, exact=True).click()
            picker.value.set_files(dict(name='kiem.csv', mimeType='text/csv',
                                        buffer=f'{header},Thực tế\n00123,0'.encode()))
            if header == 'Sai':
                expect(feedback).to_contain_text('File cần cột')
                assert page.evaluate('calls') == []
        expect(page.locator('dialog tbody')).to_contain_text('00123')
        page.get_by_role('button', name='Nhập dữ liệu').click()
        expect(page.locator('.st-editor-table tbody')).to_contain_text('00123')
        expect(feedback).to_contain_text('Đã nhập 1 mã')
        expect(feedback.locator('.st-error')).to_have_count(0)
        assert page.evaluate('calls') == [['/inventory/stocktake-products', 'POST',
                                           {'warehouseId': 'w', 'skus': ['00123']}]]
        expect(save).to_be_enabled()
        page.get_by_role('button', name='Bỏ 00123').click()
        expect(save).to_be_disabled()
        rows = ['Mã hàng,Thực tế'] + [f'LOCK-{i},0' for i in range(729)]
        rows[302] = 'LOCK-301,'
        with page.expect_file_chooser() as picker:
            page.get_by_role('button', name='Nhập file', exact=True).click()
        picker.value.set_files(dict(name='lock.csv', mimeType='text/csv', buffer='\n'.join(rows).encode()))
        dialog = page.locator('dialog[open]')
        expect(dialog).to_contain_text('729 mã · 3 phiếu (300 + 300 + 129) · 1 chưa đếm')
        apply = dialog.get_by_role('button', name='Lưu 3 phiếu tạm')
        expect(apply).to_be_disabled()
        dialog.get_by_label('Kỳ kiểm kê').select_option('2026-12')
        apply.click()
        expect(feedback).to_contain_text('Chưa rõ kết quả')
        first = page.evaluate("calls.filter(x=>x[0]==='/inventory/stocktakes/import')")
        assert len(first)==1
        page.reload()
        page.evaluate(start)
        assert page.evaluate('calls') == []
        expect(feedback).to_contain_text('Lần gửi trước chưa rõ kết quả')
        page.get_by_role('button', name='Kiểm tra lại lần gửi').click()
        expect(feedback).to_contain_text('Đã lưu 3 phiếu tạm kỳ 2026-12')
        attempts = first + page.evaluate("calls.filter(x=>x[0]==='/inventory/stocktakes/import')")
        assert len(attempts) == 2 and attempts[0] == attempts[1]
        body = attempts[0][2]
        assert body['reportPeriod'] == '2026-12' and body['warehouseId'] == 'w'
        assert body['lines'][301]['countedQty'] is None and body['lines'][300]['countedQty'] == 0
        assert len({row['sku'] for row in body['lines']}) == 729
        print(width, 'PASS')
        page.close()
    browser.close()
