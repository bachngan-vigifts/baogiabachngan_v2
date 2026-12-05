import {test} from 'node:test';
import assert from 'node:assert/strict';
import {customerRefundMemo} from './refund-bank-memo.ts';

test('web refund requires a single complete order reference following the refund purpose',()=>{
  for (const memo of ['HOÀN TIỀN ĐƠN #33821','Hoan khach don: 33821','Hoàn tiền cho khách hàng 33821'.normalize('NFD')]) {
    assert.equal(customerRefundMemo(memo,'#33821'),true,memo);
  }
  for (const memo of ['Hoàn đơn 338210','Hoàn đơn DH-33821','Hoàn đơn 33821-1','Hoàn đơn 33821/2',
    'Hoàn đơn 33821 33822','Hoàn đơn 33821 chi NCC','Chi lương 33821','Thanh toán NCC 33821','33821','Hoàn khách']) {
    assert.equal(customerRefundMemo(memo,'33821'),false,memo);
  }
});

test('structured web bank memo requires the exact numeric order and complete bank suffix',()=>{
  const memo='Chuyển hoàn tiền web 89123-123456-23:59:59 ABCD1234EFGH5678';
  assert.equal(customerRefundMemo(memo,'89123'),true);
  assert.equal(customerRefundMemo(memo,null,'pos-crm'),false);
  assert.equal(customerRefundMemo(memo,'8912'),false);
  for(const invalid of [
    memo.replace('89123','89123-1'),memo.replace('89123','89123 89124'),memo.replace(' web',''),
    memo.replace('123456','12345'),memo.replace('23:59:59','24:00:00'),memo.replace('23:59:59','12:60:00'),
    memo.replace('23:59:59','12:34:60'),memo.slice(0,-1),memo+'9',memo.replace('ABCD','ÁBCD'),
    memo+' NCC',memo+' lương',memo.replace(' web',' NCC web'),memo+' 89124',
  ]) assert.equal(customerRefundMemo(invalid,'89123'),false,invalid);
});

test('POS/CRM accepts an unnumbered refund but a stated order requires its original number',()=>{
  for(const original of [null,'','POS-123']) assert.equal(customerRefundMemo('Hoàn tiền khách',original,'pos-crm'),true);
  for(const original of [null,'','POS-12','POS-1234','TH-123']) assert.equal(customerRefundMemo('Hoàn đơn POS-123',original,'pos-crm'),false);
  assert.equal(customerRefundMemo('Hoàn đơn POS-123','POS-123','pos-crm'),true);
});
