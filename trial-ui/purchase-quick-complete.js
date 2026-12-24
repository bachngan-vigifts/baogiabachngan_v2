// HOÀN THÀNH NHANH đơn mua NCC (chỉ Manager): chạy liền các bước có sẵn – duyệt giá → ghi nhận NCC đã xác nhận → nhận đủ hàng vào kho.
// KHÔNG ghi thanh toán. Mỗi bước gọi đúng API thường (máy chủ kiểm quyền / số liệu như khi bấm tay); bước nào lỗi thì dừng,
// các bước trước giữ nguyên (đơn ở đúng trạng thái đã làm được), mở lại đơn để làm tiếp bằng tay.
import { supplierOrderNumberProblem, requiresSupplierOrderNumber } from './supplier-order-number.js';
import { sendOnce } from './request-keys.js';

/** Các bước còn phải chạy cho đơn `v` (theo trạng thái hiện tại). */
export function quickSteps(v) {
  const steps = [];
  if (v.state === 'draft') steps.push('approve');
  if (!v.confirmedAt) steps.push('confirm');
  if ((v.progress?.missing ?? 0) > 0) steps.push('receive');
  return steps;
}
/** Hiện nút khi: Manager, đơn chưa huỷ / chưa nhận đủ, còn hàng phải nhận. */
export const canQuickComplete = (v, isManager) => !!isManager && !v.cancelledAt && !v.remainderClosedAt && !['cancelled', 'received'].includes(v.state) && (v.progress?.missing ?? 0) > 0;
/** Dòng chưa có giá mua (bước duyệt cần đủ giá). */
export const linesMissingPrice = v => v.state === 'draft' ? v.lines.filter(l => l.price === null || l.price === undefined || l.price === '') : [];

const LABEL = { approve: 'Duyệt giá (giá đang có trên đơn, lịch trả mặc định, không cọc)', confirm: 'Ghi nhận NCC đã xác nhận', receive: 'Nhận đủ hàng vào kho (tất cả đạt)' };

export function openQuickComplete({ api, order, warehouses, today, toast, onDone }) {
  const v = order, el = (t, c, x) => { const n = document.createElement(t); if (c) n.className = c; if (x !== undefined) n.textContent = x; return n; };
  const dlg = el('dialog', 'modal purchase-quick-complete'), form = el('form'), head = el('div', 'modal-head'), body = el('div', 'modal-body'), foot = el('div', 'modal-foot');
  dlg.dataset.mobileActions = 'off';
  head.append(el('h2', '', 'Hoàn thành nhanh · ' + v.ticketNumber));
  const steps = quickSteps(v), missingPrice = linesMissingPrice(v);
  const list = el('ol', 'quick-steps'); const items = new Map(steps.map(s => { const li = el('li', '', LABEL[s]); list.append(li); return [s, li]; }));
  body.append(el('p', '', 'Chạy liền các bước dưới đây. Không ghi thanh toán: công nợ NCC giữ nguyên để Kế toán ghi khi trả tiền.'), list);
  const err = el('p', 'danger-text small'); err.setAttribute('role', 'alert');
  const field = (label, control) => { const l = el('label', 'field'); l.append(el('span', '', label), control); return l; };
  const grid = el('div', 'form-grid two');
  const internal = Object.assign(el('input'), { type: 'text', maxLength: 100, value: v.internalNo || '' });
  if (steps.includes('approve') || steps.includes('confirm')) grid.append(field('Số đơn phía NCC' + (requiresSupplierOrderNumber(v.supplier?.name) ? ' *' : ''), internal));
  const wh = el('select'), date = Object.assign(el('input'), { type: 'date', value: today(), max: today() }), sapo = Object.assign(el('input'), { type: 'checkbox', checked: false });
  if (steps.includes('receive')) {
    wh.required = true; wh.append(Object.assign(el('option', '', '— Chọn kho nhận —'), { value: '' }));
    for (const w of warehouses || []) wh.append(Object.assign(el('option', '', w.name), { value: w.name, selected: w.id === v.receivingWarehouseId }));
    const sapoLabel = el('label', 'pur-choice span-2'); sapoLabel.append(sapo, el('span', '', ' Tạo phiếu nhập hàng Sapo'));
    grid.append(field('Kho nhận *', wh), field('Ngày nhận', date), sapoLabel);
  }
  body.append(grid);
  // Nhận đủ hàng chỉ khi người thao tác đã kiểm thực tế – không tự đánh dấu vì đơn đã duyệt. Thiếu / hỏng thì nhận từng phần.
  const checked = Object.assign(el('input'), { type: 'checkbox', checked: false });
  if (steps.includes('receive')) {
    const cl = el('label', 'pur-choice quick-physical-check'); cl.append(checked, el('span', '', ' Tôi đã kiểm thực tế: hàng về đủ số lượng, không hỏng, không còn phần chưa rõ. Thiếu hoặc hỏng thì dùng "Nhận hàng" từng phần.'));
    body.append(cl);
  }
  if (missingPrice.length) body.append(el('p', 'warn-text small', `Chưa có giá mua: ${missingPrice.slice(0, 8).map(l => l.sku).join(', ')}${missingPrice.length > 8 ? '…' : ''}. Nhập giá ở "Duyệt giá" trước, hoặc dùng hoàn thành nhanh sau khi đã đủ giá.`));
  body.append(err);
  const ok = el('button', 'btn primary', 'Hoàn thành'), cancel = el('button', 'btn secondary', 'Đóng');
  ok.type = 'submit'; cancel.type = 'button'; ok.disabled = !!missingPrice.length;
  cancel.onclick = () => dlg.close();
  foot.append(cancel, ok); form.append(head, body, foot); dlg.append(form);
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg); dlg.showModal();

  let current = v, changed = false;
  form.addEventListener('submit', async e => {
    e.preventDefault(); err.textContent = '';
    const problem = steps.some(s => s !== 'receive') ? supplierOrderNumberProblem(current.supplier?.name, internal.value, true) : '';
    if (problem) { err.textContent = problem; internal.focus(); return; }
    if (steps.includes('receive') && !wh.value) { err.textContent = 'Chọn kho nhận hàng.'; wh.focus(); return; }
    if (steps.includes('receive') && !checked.checked) { err.textContent = 'Xác nhận đã kiểm thực tế hàng về đủ, không hỏng trước khi nhận đủ vào kho.'; checked.focus(); return; }
    ok.disabled = cancel.disabled = true;
    const path = s => `/purchase-orders/${encodeURIComponent(current.id)}/${s}`;
    for (const step of quickSteps(current)) {
      const li = items.get(step); if (li) li.className = 'running';
      try {
        if (step === 'approve') current = await api(path('approve'), 'POST', { revision: current.revision, internalNo: internal.value.trim(), payment: { deposit: { mode: 'none' } },
          lines: current.lines.map(l => ({ lineId: l.id, price: l.price, purchaseDiscount: Number(l.purchaseDiscount || 0), taxRate: Number(l.taxRate || 0) })) });
        else if (step === 'confirm') current = await api(path('confirm'), 'POST', { revision: current.revision, internalNo: internal.value.trim(), note: 'Hoàn thành nhanh' });
        else {
          const lines = current.lines.filter(l => l.missing > 0).map(l => ({ lineId: l.id, goodQty: l.missing, damagedQty: 0, note: '' }));
          const content = { id: current.id, quick: true, createSapo: sapo.checked, receivedDate: date.value, warehouse: wh.value, lines };
          current = await sendOnce('supplier-receipt', content, clientKey => api(path('receipts'), 'POST', { clientKey, createSapo: sapo.checked, receivedDate: date.value, warehouse: wh.value, note: 'Hoàn thành nhanh', lines }));
        }
        changed = true; if (li) li.className = 'done';
      } catch (ex) {
        if (li) li.className = 'failed';
        err.textContent = `Dừng ở bước "${LABEL[step]}": ${ex.message || 'lỗi không rõ'}. Các bước trước đã lưu; mở lại đơn để làm tiếp.`;
        cancel.disabled = false; cancel.textContent = 'Đóng';
        if (changed) onDone?.(null);
        return;
      }
    }
    toast('Đã hoàn thành đơn mua tới bước nhận hàng (chưa ghi thanh toán).');
    dlg.close(); onDone?.(current);
  });
}
