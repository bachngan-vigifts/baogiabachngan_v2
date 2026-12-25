import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

test('Sale miễn toàn đơn: đổi số cần đóng chỉ tính lại phần tự động, giữ nguồn đã chọn', () => {
  const source = readFileSync(new URL('../../trial-ui/app.js', import.meta.url), 'utf8');
  const need = {value:'6'}, wh = {value:'6', dataset:{}}, other = {value:'0'};
  const warning = {hidden:true}, summary = {dataset:{whName:'Kho A'}, firstElementChild:{textContent:''}};
  const fields = new Map<string,unknown>([
    ['[data-need]',need], ['[data-wh]',wh], ['.pack-warn',warning], ['.pack-ok',summary],
  ]);
  const row = {querySelector:(key:string)=>fields.get(key)};
  const code = source.slice(source.indexOf('function balanceUntrackedPackRow('), source.indexOf('function balancePackRows('));
  const update = runInNewContext(code+';balanceUntrackedPackRow', {
    parseNum:Number, fmtNum:String, chosenEarly:()=>[], $$:()=>[other],
  });
  for (const n of ['3','6']) {
    need.value=n;
    update(row,need);
    assert.equal(wh.value,n);
    assert.equal(warning.hidden,true);
    assert.match(summary.firstElementChild.textContent,/không quản lý tồn/);
  }
  other.value='2';
  update(row,other);
  assert.equal(wh.value,'4');
  need.value='1';
  update(row,need);
  assert.equal(wh.value,'0');
  assert.equal(other.value,'2');
  assert.equal(warning.hidden,false);
  wh.value='1';
  update(row,wh);
  need.value='6';
  update(row,need);
  assert.equal(wh.value,'1');
  assert.equal(warning.hidden,false);
});
