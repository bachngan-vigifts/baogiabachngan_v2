/**
 * Dòng "thông tin xuất hoá đơn" dưới số đơn web trên trang Đơn hàng.
 * billingSource: 'crm' = nhân viên đã sửa, 'web' = khách nhập ở checkout, 'none' = chưa có (HĐ cá nhân).
 * Địa chỉ xuất HĐ và ghi chú của khách để ở title (rê chuột) cho dòng gọn.
 */
export function webInvoiceLine(o, esc) {
  if (!o?.external) return '';
  const b = o.billing || {}, name = String(b.name || '').trim(), tax = String(b.taxCode || '').trim();
  const company = o.billingSource && o.billingSource !== 'none' && (tax || (name && name !== String(o.customerName || '').trim()));
  if (!company) return '<small class="order-invoice-line personal">HĐ cá nhân</small>';
  const tip = [b.address ? 'Địa chỉ xuất HĐ: ' + b.address : '', o.sourceInvoiceNote ? 'Khách ghi: ' + o.sourceInvoiceNote : '',
    o.billingSource === 'web' ? 'Khách nhập khi đặt trên web' : 'Đã chỉnh trên CRM'].filter(Boolean).join('\n');
  return `<small class="order-invoice-line company" title="${esc(tip)}"><span class="order-invoice-label">HĐ công ty:</span> <b>${esc(name || '—')}</b>${tax ? ` · MST ${esc(tax)}` : ' · <span class="order-invoice-missing">Chưa có MST</span>'}</small>`
    + (b.email ? `<small class="order-invoice-mail">${esc(b.email)}</small>` : '');
}
