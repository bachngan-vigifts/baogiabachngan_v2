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
        page.evaluate("""async () => {
          const {initStocktake} = await import('/stocktake-workspace.js');
          window.calls = [];
          const api = async (url, method, body) => {
            if (url === '/me') return {user:{name:'NVBH LOCK',role:'employee',positionId:'sales-lock'}};
            if (url === '/inventory/status') return {canManage:true,canApproveAdjustment:false,
              stocktakeLimit:300,defaultWarehouseId:'w',warehouses:[{id:'w',name:'Lock'}]};
            if (url.startsWith('/inventory/stocktakes?')) return {sheets:[],total:0};
            calls.push([url, method, body]);
            return {products:[{sku:'00123',name:'Ly',unit:'cái',expectedQty:10}]};
          };
          await initStocktake({root:document.querySelector('main'),api,userId:()=> 'lock'}).load();
        }""")
        page.get_by_role('button', name='Kiểm kho', exact=True).click()
        expect(page.get_by_role('button', name='Hoàn thành')).to_be_disabled()
        feedback = page.locator('.st-feedback')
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
        print(width, 'PASS')
        page.close()
    browser.close()
