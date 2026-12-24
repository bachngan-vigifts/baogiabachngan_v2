import { test } from 'node:test';
import assert from 'node:assert/strict';
import { totalLockStock } from '../../src/modules/inventory/api/lock-stock.ts';

test('Lock uses one effective balance per active warehouse and SKU',()=>{
  const a={sku:'001',quantity:3,warehouseId:'A'};
  const b={...a,warehouseId:'B',quantity:5};
  const sums=totalLockStock([a,b,{...a,warehouseId:'closed'},{...b,sku:'002',quantity:0}],['A','B']);
  assert.equal(sums.get('001'),8);
  assert.equal(sums.get('002'),0);
  assert.equal(sums.has('003'),false);
  assert.throws(()=>totalLockStock([a,a],['A']));
  assert.throws(()=>totalLockStock([{...a,quantity:1.2}],['A']));
});
