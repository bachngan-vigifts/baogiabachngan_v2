// Yêu cầu huỷ bill POS / đơn web: nhân viên xin, Manager duyệt hoặc từ chối. Máy chủ kiểm tra lại mọi quyền.
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = String(text); return n; };
const when = (v) => v ? new Date(v).toLocaleString('vi-VN') : '';

/**
 * Returns { allowed, panel }. `allowed`: the viewer may cancel now (Manager, or own request approved).
 * `panel`: what to show instead of / above the cancel controls. `onCancelNow` (optional) is offered once approved.
 * `kind`: none | request (staff may ask) | pending | approved | decide (Manager has a request to approve or reject).
 */
export async function cancelGate({ api, toast = () => {}, targetType, targetId, onChanged = () => {}, onCancelNow }) {
  const q = new URLSearchParams({ targetType, targetId });
  const d = await api('/cancel-requests?' + q);
  const r = d.request, box = el('section', 'pos-flow-card cancel-request');
  box.setAttribute('aria-live', 'polite');
  const err = el('p', 'error'); err.setAttribute('role', 'alert');
  const btn = (text, cls, fn) => {
    const b = el('button', cls, text); b.type = 'button';
    b.onclick = async () => { if (b.disabled) return; b.disabled = true; err.textContent = ''; try { await fn(); } catch (e) { err.textContent = e.message || 'Chưa thực hiện được.'; } finally { b.disabled = false; } };
    return b;
  };
  const refresh = async () => { await onChanged(); };
  const actions = (...bs) => { const row = el('div', 'cancel-request-actions'); row.append(...bs); return row; };
  if (d.viewerIsManager) {
    if (r?.status !== 'pending') return { allowed: true, panel: null, kind: 'none' };
    const note = el('textarea'); note.rows = 2; note.maxLength = 1000; note.placeholder = 'Ghi chú (bắt buộc khi từ chối)';
    note.setAttribute('aria-label', 'Ghi chú duyệt huỷ');
    box.append(el('h3', '', 'Yêu cầu huỷ chờ duyệt'), el('p', '', `${r.requestedByName || 'Nhân viên'} · ${when(r.requestedAt)}`), el('p', 'pos-note', 'Lý do: ' + r.reason), note,
      actions(
        btn('Duyệt huỷ', 'btn primary danger-bg', async () => { await api('/cancel-requests/' + encodeURIComponent(r.id) + '/decide', 'POST', { approve: true, note: note.value }); toast('Đã duyệt yêu cầu huỷ.', 'ok'); await refresh(); }),
        btn('Từ chối', 'btn secondary', async () => { if (note.value.trim().length < 3) throw new Error('Nhập lý do từ chối (ít nhất 3 ký tự).'); await api('/cancel-requests/' + encodeURIComponent(r.id) + '/decide', 'POST', { approve: false, note: note.value }); toast('Đã từ chối yêu cầu huỷ.', 'ok'); await refresh(); })),
      err);
    return { allowed: true, panel: box, kind: 'decide' };
  }
  if (r?.status === 'approved' && r.requestedBy === d.viewerId) {
    box.append(el('h3', '', 'Manager đã duyệt huỷ'), el('p', 'pos-note', 'Lý do: ' + r.reason + (r.decisionNote ? ' · Manager: ' + r.decisionNote : '')));
    if (onCancelNow) box.append(btn('Huỷ đơn ngay', 'btn danger', onCancelNow));
    else box.append(el('p', 'pos-note', 'Mở Bán hàng nhanh để thực hiện huỷ.'));
    box.append(err);
    return { allowed: true, panel: box, kind: 'approved' };
  }
  if (r && ['pending', 'approved'].includes(r.status)) {
    box.append(el('h3', '', r.status === 'pending' ? 'Đang chờ Manager duyệt huỷ' : 'Đơn đã có yêu cầu huỷ được duyệt'), el('p', 'pos-note', `${r.requestedByName || ''} · ${when(r.requestedAt)} · Lý do: ${r.reason}`));
    if (r.status === 'pending' && r.requestedBy === d.viewerId)
      box.append(btn('Rút yêu cầu', 'btn secondary', async () => { await api('/cancel-requests/' + encodeURIComponent(r.id) + '/withdraw', 'POST', {}); await refresh(); }));
    box.append(err);
    return { allowed: false, panel: box, kind: 'pending' };
  }
  const reason = el('textarea'); reason.rows = 3; reason.maxLength = 1000; reason.placeholder = 'Ví dụ: Khách đổi ý, hết hàng, trùng đơn…';
  reason.setAttribute('aria-label', 'Lý do xin huỷ đơn');
  const key = crypto.randomUUID();
  box.append(el('h3', '', 'Xin Manager huỷ đơn'), el('p', 'pos-note', 'Nhân viên không tự huỷ đơn POS / đơn web. Gửi lý do, Manager duyệt xong bạn mới huỷ được.'));
  if (r?.status === 'rejected') box.append(el('p', 'error', 'Lần trước Manager từ chối: ' + (r.decisionNote || '')));
  box.append(reason, btn('Gửi yêu cầu huỷ cho Manager', 'btn primary', async () => {
    if (reason.value.trim().length < 3) throw new Error('Nhập lý do huỷ (ít nhất 3 ký tự).');
    await api('/cancel-requests', 'POST', { key, targetType, targetId, reason: reason.value });
    toast('Đã gửi yêu cầu huỷ. Chờ Manager duyệt.', 'ok'); await refresh();
  }), err);
  return { allowed: false, panel: box, kind: 'request' };
}
