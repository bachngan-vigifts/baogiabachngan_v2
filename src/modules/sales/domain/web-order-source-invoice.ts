/**
 * Thông tin xuất hoá đơn công ty KHÁCH NHẬP Ở CHECKOUT WEBSITE (nguồn), khác với
 * accounting.billing do nhân viên CRM sửa. Checkout Lock (Open Claw) lưu ở meta
 * `_claw_lnl_invoice_*`; nhận cả tiền tố `_claw_<site>_invoice_*` và billing.company.
 * Thứ tự hiển thị: CRM đã sửa > khách nhập trên web > mặc định theo khách giao hàng.
 */
export type WebSourceInvoice = { company: string; taxCode: string; address: string; email: string; note: string };
export type WebBilling = { name: string; taxCode: string; address: string; email: string };
export type WebBillingSource = 'crm' | 'web' | 'none';

const FIELDS = ['required', 'company', 'tax_code', 'address', 'email', 'note'] as const;
const KEY = /^_claw_[a-z0-9]+_invoice_(required|company|tax_code|address|email|note)$/;
const clean = (v: unknown, max: number) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '')
  .replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** null = khách không yêu cầu hoá đơn công ty (không có ô tick và không nhập tên/MST). */
export function parseWooSourceInvoice(meta: unknown, billing: Record<string, unknown> = {}): WebSourceInvoice | null {
  const found: Partial<Record<(typeof FIELDS)[number], unknown>> = {};
  if (Array.isArray(meta)) for (const row of meta) {
    if (!row || typeof row !== 'object') continue;
    const m = KEY.exec(String((row as Record<string, unknown>).key ?? ''));
    if (m && found[m[1] as (typeof FIELDS)[number]] === undefined) found[m[1] as (typeof FIELDS)[number]] = (row as Record<string, unknown>).value;
  }
  const required = ['yes', '1', 'true', 'on'].includes(clean(found.required, 10).toLowerCase());
  const out = {
    company: clean(found.company, 500) || clean(billing.company, 500),
    taxCode: clean(found.tax_code, 100),
    address: clean(found.address, 2000),
    email: clean(found.email, 500),
    note: clean(found.note, 1000),
  };
  if (!required && !out.company && !out.taxCode) return null;
  return out;
}

export function readWebSourceInvoice(snapshot: unknown): WebSourceInvoice | null {
  const v = snapshot && typeof snapshot === 'object' ? (snapshot as Record<string, unknown>).sourceInvoice : undefined;
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const s = v as Record<string, unknown>;
  const out = { company: clean(s.company, 500), taxCode: clean(s.taxCode, 100), address: clean(s.address, 2000), email: clean(s.email, 500), note: clean(s.note, 1000) };
  return out.company || out.taxCode ? out : null;
}

export function webEffectiveBilling(
  saved: WebBilling | undefined,
  source: WebSourceInvoice | null,
  fallback: WebBilling,
): { billing: WebBilling; billingSource: WebBillingSource } {
  if (saved) return { billing: saved, billingSource: 'crm' };
  if (source) return {
    billing: { name: source.company || fallback.name, taxCode: source.taxCode, address: source.address || fallback.address, email: source.email || fallback.email },
    billingSource: 'web',
  };
  return { billing: fallback, billingSource: 'none' };
}
