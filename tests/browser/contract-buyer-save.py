"""Chromium fixture for the quote save handler with a deferred linked-order lookup."""
from pathlib import Path
from playwright.sync_api import sync_playwright

source = (Path(__file__).resolve().parents[2] / 'trial-ui/app.js').read_text()
save = source[source.index('let saving = false;\nasync function saveQuote'):source.index("qf.addEventListener('submit', e => { e.preventDefault(); saveQuote")]
lookup = source[source.index('function refreshQuoteDocument(id)'):source.index("$('#quote-make').dataset.noBusy")]
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/chromium', args=['--no-sandbox'])
    page = browser.new_page()
    page.set_content('<main id="view-editor"><input id="ship-rate"><input id="ship-extra"><button id="save-quote">Lưu</button><button id="save-quote-m">Lưu</button><p id="quote-error"></p></main>')
    page.add_script_tag(content="""
      const $=s=>document.querySelector(s), isManager=()=>true, updateQuoteActions=()=>{$('#save-quote').disabled=saving};
      const editor={id:'Q',revision:7,customerId:'B',base:{customerId:'A'}};
      let editorLoadSequence=1, quoteEditVersion=0;
      const collectQuote=()=>({customerId:editor.customerId,customer:'Buyer B',notes:'Địa điểm giao hàng: Cùng tòa nhà',rows:[{}]});
      const validateQuote=()=>'', toast=()=>{}, writes=[];
      async function api(path,method,body){
        if(method==='PUT'){writes.push(body);throw Error('Fixture stops after recording PUT');}
        return new Promise((ok,fail)=>{window.reply=ok;window.reject=fail;});
      }
    """ + lookup + save + """
      $('#save-quote').onclick=()=>saveQuote();
      window.begin=()=>{refreshQuoteDocument('Q');$('#save-quote').click()};
    """)
    page.evaluate('begin()')
    assert 'Đang kiểm tra' in page.locator('#quote-error').inner_text()
    assert page.evaluate('writes.length') == 0
    page.evaluate("reject(Error('offline'))")
    page.wait_for_function("document.querySelector('#quote-error').textContent.includes('thử lại')")
    page.click('#save-quote')
    page.once('dialog', lambda dialog: dialog.dismiss())
    page.evaluate("reply({order:{id:'K'}})")
    page.wait_for_function('!saving')
    assert page.evaluate('writes.length') == 0
    page.click('#save-quote')
    page.once('dialog', lambda dialog: dialog.accept('Cùng tòa nhà'))
    page.evaluate("reply({order:{id:'K'}})")
    assert page.evaluate('writes[0].deliveryConfirmation') == {'buyerId':'B','address':'Cùng tòa nhà'}
    page.evaluate('begin();quoteEditVersion++;editor.customerId="C";reply({order:{id:"K"}})')
    page.wait_for_function('!saving')
    assert page.evaluate('writes.length') == 1
    page.evaluate('begin();reply({order:null})')
    page.wait_for_function('writes.length===2')
    assert page.evaluate('writes[1].deliveryConfirmation===undefined && writes[1].data.customerId==="C"')
    browser.close()
