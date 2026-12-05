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
