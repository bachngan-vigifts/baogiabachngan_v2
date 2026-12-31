import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseWooSourceInvoice, readWebSourceInvoice, webEffectiveBilling } from './web-order-source-invoice.ts';

const meta = (o: Record<string, unknown>) => Object.entries(o).map(([key, value]) => ({ key, value }));

test('reads the Lock checkout company invoice fields and trims them', () => {
  assert.deepEqual(parseWooSourceInvoice(meta({
    _claw_lnl_invoice_required: 'yes', _claw_lnl_invoice_company: '  CÔNG TY TNHH ABC\n',
    _claw_lnl_invoice_tax_code: '0312345678', _claw_lnl_invoice_address: '12 Hai Bà Trưng, Cần Thơ',
    _claw_lnl_invoice_email: 'ketoan@abc.vn', _claw_lnl_invoice_note: '',
  })), { company: 'CÔNG TY TNHH ABC', taxCode: '0312345678', address: '12 Hai Bà Trưng, Cần Thơ', email: 'ketoan@abc.vn', note: '' });
});

test('no company invoice request means null; billing.company alone still counts', () => {
  assert.equal(parseWooSourceInvoice(meta({ _lnl_ghn_order_code: 'X', is_vat_exempt: 'no' })), null);
  assert.equal(parseWooSourceInvoice(meta({ _claw_lnl_invoice_required: 'no', _claw_lnl_invoice_company: '' })), null);
  assert.equal(parseWooSourceInvoice([], { company: 'Cty Minh Long' })?.company, 'Cty Minh Long');
  assert.equal(parseWooSourceInvoice(meta({ _claw_ml_invoice_tax_code: '1801234567' }))?.taxCode, '1801234567');
  assert.equal(parseWooSourceInvoice('bad' as unknown), null);
});

test('values are length-limited and non-text values are ignored', () => {
  const r = parseWooSourceInvoice(meta({ _claw_lnl_invoice_required: 'yes', _claw_lnl_invoice_company: 'A'.repeat(900), _claw_lnl_invoice_tax_code: { x: 1 } }))!;
  assert.equal(r.company.length, 500);
  assert.equal(r.taxCode, '');
});

test('staff-edited billing wins over the web, which wins over delivery details', () => {
  const fallback = { name: 'Khách A', taxCode: '', address: 'Địa chỉ giao', email: 'a@x.vn' };
  const source = readWebSourceInvoice({ sourceInvoice: { company: 'Cty Web', taxCode: '0312345678', address: '', email: '' } });
  assert.deepEqual(webEffectiveBilling(undefined, null, fallback), { billing: fallback, billingSource: 'none' });
  assert.deepEqual(webEffectiveBilling(undefined, source, fallback), { billing: { name: 'Cty Web', taxCode: '0312345678', address: 'Địa chỉ giao', email: 'a@x.vn' }, billingSource: 'web' });
  const saved = { name: 'Cty CRM', taxCode: '1801234567', address: 'HĐ', email: 'hd@x.vn' };
  assert.deepEqual(webEffectiveBilling(saved, source, fallback), { billing: saved, billingSource: 'crm' });
  assert.equal(readWebSourceInvoice({ sourceInvoice: [] }), null);
  assert.equal(readWebSourceInvoice(null), null);
});
