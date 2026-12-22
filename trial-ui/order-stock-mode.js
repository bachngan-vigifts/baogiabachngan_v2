/**
 * CHẾ ĐỘ KHO CỦA ĐƠN / HĐKT (chi tiết đơn CRM) – API POST /orders/:id/stock-mode, docs/SALE-KHONG-QUAN-LY-TON.md.
 * Đơn Sale: không quản lý tồn (không rà nguồn, không giữ hàng, xác nhận đóng không trừ kho, trả hàng không nhập kho).
 * Manager đổi chế độ, bắt buộc lý do; server kiểm điều kiện (chưa có bút toán kho / chưa đóng, giao). DOM dựng bằng textContent.
 */
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = String(text); return n; };

export function showOrderStockMode({ api, toast, root, order, isManager = () => false, onChanged = () => {}, isCurrent = () => true }) {
  const untracked = order.stockMode === 'untracked', sale = String(order.quoteNo || '').toUpperCase().startsWith('SALE');
  if (!untracked && !(sale && isManager())) { root.replaceChildren(); root.hidden = true; return; }
  root.hidden = false;
  const box = el('div', 'order-stock-mode');
  box.append(el('h2', 'card-title', 'Chế độ kho'));
  box.append(el('p', untracked ? 'small' : 'muted small', untracked
    ? 'Không quản lý tồn (đơn Sale): bán khi không có tồn, xác nhận đóng hàng không trừ kho, trả hàng không nhập lại kho.'
    : 'Đơn Sale đang quản lý tồn như đơn thường.'));
  if (isManager() && order.status !== 'cancelled') {
    const to = untracked ? 'managed' : 'untracked';
    const open = el('button', 'btn secondary small', untracked ? 'Chuyển sang quản lý tồn' : 'Bỏ quản lý tồn (đơn Sale)'); open.type = 'button';
    open.addEventListener('click', () => {
      const form = el('div', 'stock-mode-form'), label = el('label', '', 'Lý do'), reason = document.createElement('textarea');
      reason.maxLength = 1000; reason.required = true; label.append(reason);
      const ok = el('button', 'btn primary small', 'Xác nhận'), cancel = el('button', 'btn secondary small', 'Huỷ'); ok.type = cancel.type = 'button';
      cancel.addEventListener('click', () => form.remove());
      ok.addEventListener('click', async () => {
        if (!isCurrent()) return;
        if (reason.value.trim().length < 5) { toast('Ghi lý do (ít nhất 5 ký tự).', 'err'); reason.focus(); return; }
        ok.disabled = cancel.disabled = true;
        try {
          const r = await api('/orders/' + encodeURIComponent(order.id) + '/stock-mode', 'POST', { mode: to, reason: reason.value.trim() });
          toast(to === 'untracked' ? 'Đã bỏ quản lý tồn' + (r.releasedHolds ? `, huỷ ${r.releasedHolds} dòng giữ hàng.` : '.') : 'Đã chuyển sang quản lý tồn.');
          onChanged();
        } catch (e) { toast(e.message, 'err'); ok.disabled = cancel.disabled = false; }
      });
      form.append(el('p', 'muted small', to === 'untracked'
        ? 'Chỉ đổi được khi đơn chưa có bút toán kho thật. Phần giữ hàng đang có sẽ được huỷ.'
        : 'Chỉ đổi được khi đơn chưa xác nhận đóng hàng và chưa giao.'), label, ok, cancel);
      open.after(form); reason.focus();
    });
    box.append(open);
  }
  root.replaceChildren(box);
}
