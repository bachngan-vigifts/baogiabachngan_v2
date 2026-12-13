import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { contractNumberForSigningDay, contractPeriod } from './document-number-date.ts';

test('preserves the sequence and seller/customer codes across a year boundary', () => {
  assert.equal(contractNumberForSigningDay('12-103/31122026/HĐKT/VG-CT19','2027-01-02'),'01-103/02012027/HĐKT/VG-CT19');
});
test('same signing day keeps the assigned number', () => {
  assert.equal(contractNumberForSigningDay('02-01/11022026/HĐKT/BN-T01','2026-02-11'),'02-01/11022026/HĐKT/BN-T01');
});
test('does not reinterpret legacy and order numbers as standard contracts', () => {
  for (const value of ['HD-2019-X', 'DH_123_31122026']) assert.equal(contractNumberForSigningDay(value,'2027-01-02'),null);
});

test('rejects impossible dates, invalid series and a mismatched seller', () => {
  for (const no of ['02-01/31022026/HĐKT/BN-A','12-01/01112026/HĐKT/BN-A','02-00/11022026/HĐKT/BN-A','02-01/11022026/HĐKT/VG-A','02-01/11022026/HĐKT/BN-'])
    assert.equal(contractPeriod(no,'BN'),null);
  assert.equal(contractPeriod('02-01/29022028/HĐKT/BN-A','BN')?.date,'2028-02-29');
});
