"""Offline integration. Set CHROMIUM to override Playwright's default executable."""
import os
from pathlib import Path
import subprocess
from playwright.sync_api import sync_playwright

php = """
define('ABSPATH',1);
function add_filter(){} function add_action(){} function is_admin(){return false;}
function apply_filters($k,$v){return $v;} function wp_json_encode($v){return json_encode($v);}
function is_checkout(){return true;}
require 'lnl-email-typo-guard.php';
Lnl_Email_Typo_Guard::print_script();
"""
script = subprocess.check_output(['php','-r',php],cwd=Path(__file__).parent,text=True)
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
    for width in (390,1280):
        page = browser.new_page(viewport={'width':width,'height':820})
        page.route('**/*',lambda route: route.abort())
        page.set_default_timeout(1800)
        page.set_content('<meta charset=utf-8><main></main>'+script)
        page.wait_for_load_state()
        hint = page.locator('.lnl-email-hint')
        field = page.locator('input')
        for wrapper,key,name in [
            ('form class=checkout','billing_email','billing_email'),
            ('form class=woocommerce-form-register','reg_email','email'),
            ('form class=woocommerce-EditAccountForm','account_email','account_email'),
            ('div id=claw-lnl-logo-modal><div id=claw-lnl-quote-form','claw-lnl-quote-email','email')
        ]:
            page.evaluate("html=>document.querySelector('main').innerHTML=html",
                          f'<{wrapper}><input type=email id={key} name={name} aria-describedby=prior>')
            field.fill('demo@gamil.com')
            field.press('Tab')
            assert hint.is_visible()
            field.focus()
            hint.locator('button').click()
            assert field.input_value()=='demo@gmail.com' and field.get_attribute('aria-describedby')=='prior'
        field.fill('example@gamil.com')
        field.press('Tab')
        assert hint.is_visible()
        field.evaluate("i=>{i.type='password';i.value='private@gamil.com'}")
        assert not hint.count() and 'private@' not in page.locator('body').inner_text()
        for attr in ('readonly','disabled','type','hidden','name','form','aria-disabled','aria-readonly'):
            page.evaluate("""()=>document.querySelector('main').innerHTML='<form class=checkout><input type=email id=billing_email name=billing_email></form>'""")
            field.fill('test@gmai.com')
            field.press('Tab')
            assert hint.is_visible()
            field.evaluate("""(i,attr)=>{
                const btn=document.querySelector('.lnl-email-hint button');
                i.setAttribute(attr,attr==='type'?'password':'true');
                i.value='private@gamil.com';
                btn.click();
            }""",attr)
            assert field.input_value()=='private@gamil.com' and not hint.count()
            field.dispatch_event('change')
            assert not hint.count()
        for form,kind,name in [('newsletter','email','billing_email'),('checkout','password','billing_email'),
                               ('checkout','hidden','billing_email'),('checkout','text','billing_email'),
                               ('checkout','email','newsletter_email'),('newsletter','password','secret_email')]:
            page.evaluate("html=>document.querySelector('main').innerHTML=html",
                          f'<form class={form}><input type={kind} id=billing_email name={name} value="private@gamil.com"></form>')
            field.dispatch_event('blur')
            assert not hint.count() and 'private@' not in page.locator('body').inner_text()
        print('PASS',width,'four dynamic forms, eight changes before click, six exclusions')
        page.close()
    browser.close()
