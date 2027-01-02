/** Trạng thái sửa số lượng trên đơn Sapo đã liên kết. Máy chủ quyết định trạng thái và quyền gửi lại. */
const LABEL = { review: ['Cần đối soát Sapo', 'warn'], updating: ['Đang cập nhật Sapo', 'warn'], updated: ['Sapo đã khớp số lượng', 'ok'], failed: ['Sapo chưa khớp số lượng', 'danger'] };

/** Câu báo sau khi lưu báo giá; null = lần lưu này không đụng tới Sapo. */
export function sapoQuantityToast(state) {
  if (state?.status==='review') return {text:'Đã lưu trên CRM. Cần đối soát với Sapo. '+state.message,type:'err'};
  if (!state || state.status === 'updated') return null;
  return state.status === 'updating' ? { text: 'Đang cập nhật số lượng trên Sapo. Xem kết quả ở đơn hàng.' } : { text: 'CRM đã lưu, nhưng Sapo chưa đổi: ' + state.message, type: 'err' };
}

export function sapoQuantityStatus({ order, manager, api, onSaved, toast }) {
  const state = order.sapoQuantity, [label, tone] = LABEL[state?.status] || [];
  if (!label) return null;
  const box = document.createElement('span'); box.className = 'sapo-quantity';
  const pill = document.createElement('span'); pill.className = 'pill ' + tone; pill.textContent = label; pill.title = state.message || '';
  box.append(pill);
  if (state.status !== 'failed') return box;
  const why = document.createElement('span'); why.className = 'muted small'; why.textContent = state.message || ''; box.append(' ', why);
  if (state.canRetry && manager && order.status !== 'cancelled') {
    const retry = document.createElement('button'); retry.type = 'button'; retry.className = 'btn secondary small'; retry.textContent = 'Gửi lại số lượng sang Sapo';
    retry.addEventListener('click', async () => {
      if (retry.disabled) return;
      retry.disabled = true;
      try {
        const { sapoQuantity } = await api('/orders/' + encodeURIComponent(order.id) + '/sapo-quantity', 'POST', {});
        const note = sapoQuantityToast(sapoQuantity); if (note) toast(note.text, note.type);
        await onSaved();
      } catch (e) { toast(e.message, 'err'); }
      finally { retry.disabled = false; }
    });
    box.append(' ', retry);
  }
  return box;
}
