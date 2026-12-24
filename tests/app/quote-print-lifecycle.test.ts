import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

const js = await readFile(new URL('../../trial-ui/print-page.js', import.meta.url), 'utf8');

function fixture() {
  const window = Object.assign(new EventTarget(), {print: () => {}});
  const fire = (name:string) => window.dispatchEvent(new Event(name));
  const sheet = {childNodes: new Set<object>(), classList: new Set<string>()};
  const fill = () => {
    sheet.childNodes.clear();
    const node = {parentNode:sheet, remove(){ sheet.childNodes.delete(node); }};
    sheet.childNodes.add(node);
    return node;
  };
  const document = {
    title:'CRM', getElementById:()=>sheet, head:{append(){}},
    createElement:()=>({dataset:{}, remove(){}}),
  };
  const timers = new Map<() => void,number>();
  const api = runInNewContext(js.replaceAll('export function','function')+'\n;({printSheet,clearQuotePrint,resetPrintSheet})',{
    window, document, setTimeout(fn:()=>void,ms:number){ timers.set(fn,ms); return fn; },
    clearTimeout(fn:()=>void){timers.delete(fn);},
  });
  const print = () => api.printSheet({quote:true,title:'v3'});
  const first = fill();
  window.print = () => {
    fire('beforeprint');
    assert.ok(sheet.childNodes.has(first));
    assert.equal(document.title,'v3');
  };
  return {window, fire, sheet, fill, document, timers, api, print};
}
test('In nhanh: hủy hoặc in xong dọn bản đã duyệt, kể cả Ctrl+P ngay lập tức',()=>{
  for(const immediate of [false,true]){
    const f=fixture();
    f.print(); f.fire('afterprint');
    if(immediate) f.fire('beforeprint');
    else for(const [fn,ms] of f.timers) if(ms===500) fn();
    assert.equal(f.sheet.childNodes.size,0);
    assert.equal(f.document.title,'CRM');
  }
});
test('Thiếu afterprint: in lại, thoát, đổi quyền, phiên bản và hết hạn đều dọn bản in',()=>{
  for(const event of ['beforeprint','pagehide','hashchange','session','version','timeout']){
    const f=fixture();
    f.print();
    if(event==='session') f.api.resetPrintSheet();
    else if(event==='version') f.api.clearQuotePrint();
    else if(event==='timeout') [...f.timers.keys()][0]!();
    else f.fire(event);
    assert.equal(f.sheet.childNodes.size,0,event);
    assert.equal(f.document.title,'CRM');
  }
});
test('Trình duyệt từ chối in hoặc ném lỗi không để lại báo giá',()=>{
  const f=fixture();
  f.window.print=()=>{};
  f.print();assert.equal(f.sheet.childNodes.size,0);
  f.fill();f.window.print=()=>{throw Error('blocked')};
  assert.throws(f.print,/blocked/);assert.equal(f.sheet.childNodes.size,0);
});
test('Dọn trễ báo giá không xóa nội dung phiếu đóng gói/giao hàng mới',()=>{
  const f=fixture();
  f.print(); f.fire('afterprint');
  const next=f.fill();
  f.window.print=()=>f.fire('beforeprint');
  f.api.printSheet({title:'Phiếu'});
  for(const fn of f.timers.keys()) fn();
  f.api.clearQuotePrint();
  assert.ok(f.sheet.childNodes.has(next));
  assert.equal(f.document.title,'Phiếu');
});
