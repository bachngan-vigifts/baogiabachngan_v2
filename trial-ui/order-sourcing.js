/**
 * NGUỒN HÀNG THEO DÒNG ĐƠN (chi tiết đơn / HĐKT CRM) – API GET /orders/:id/sourcing, docs/PHAN-BO-NGUON-THEO-DONG.md.
 * Mỗi dòng: cần giao, đã có (giữ / đã xuất), điều chuyển đã duyệt, NCC kịp hạn, đang chờ, còn thiếu, cần lập thêm.
 * Thao tác: gắn nguồn có sẵn, xin điều chuyển, lập nháp đơn mua NCC (phân bổ ngay cho dòng, cùng giao dịch với chứng từ). Máy chủ kiểm quyền và giới hạn.
 * DOM dựng bằng createElement / textContent.
 */
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = String(text); return n; };
const num = v => Number(v || 0).toLocaleString('vi-VN', { maximumFractionDigits: 3 });
const STATE = {
  transfer_confirmed: 'Điều chuyển đã duyệt', transfer_pending: 'Điều chuyển chờ duyệt', purchase_on_time: 'NCC đã xác nhận, kịp hạn',
  purchase_late: 'NCC hẹn trễ', purchase_pending: 'Đơn mua chờ duyệt / NCC chưa xác nhận', source_short: 'Nguồn bị huỷ / giảm',
};
const field = (label, input) => { const l = el('label', 'sourcing-field', label); l.append(input); return l; };
const numberInput = (value, max) => { const i = document.createElement('input'); i.type = 'number'; i.min = '0.001'; i.step = 'any'; i.inputMode = 'decimal'; i.value = String(value || ''); if (max) i.max = String(max); return i; };
const select = options => { const s = document.createElement('select'); for (const [v, t] of options) { const o = document.createElement('option'); o.value = v; o.textContent = t; s.append(o); } return s; };

export async function showOrderSourcing({ api, toast, root, orderId, isCurrent = () => true, onChanged = () => {} }) {
  let busy = false, suppliers = null;
  const base = '/orders/' + encodeURIComponent(orderId) + '/sourcing';
  const act = async (btn, fn) => {
    if (busy || !isCurrent()) return; busy = true; btn.disabled = true;
    try { await fn(); await draw(); onChanged(); } catch (e) { toast(e.message, 'err'); btn.disabled = false; } finally { busy = false; }
  };
  /** Một biểu mẫu nhỏ ngay dưới dòng; mở biểu mẫu khác thì đóng biểu mẫu cũ. */
  const openForm = (host, title, fields, submitText, onSubmit) => {
    root.querySelectorAll('.sourcing-form').forEach(f => f.remove());
    const form = el('div', 'sourcing-form'), ok = el('button', 'btn primary small', submitText), cancel = el('button', 'btn secondary small', 'Huỷ');
    ok.type = cancel.type = 'button';
    cancel.addEventListener('click', () => form.remove());
    ok.addEventListener('click', () => act(ok, onSubmit));
    form.append(el('p', 'small', title), ...fields, el('div', 'sourcing-actions'));
    form.lastChild.append(ok, cancel);
    host.append(form); fields[0]?.querySelector('input,select')?.focus();
  };
  const key = () => crypto.randomUUID();

  async function draw() {
    if (!isCurrent()) return;
    let d; try { d = await api(base); } catch (e) { if (isCurrent()) root.replaceChildren(el('p', 'muted small', e.message)); return; }
    if (!isCurrent()) return;
    const box = el('div', 'order-sourcing');
    box.append(el('h2', 'card-title', 'Nguồn hàng'));
    if (d.untracked) { root.replaceChildren(); root.hidden = true; return; }
    root.hidden = false;
    if (!d.lines.length) { box.append(el('p', 'muted small', 'Đơn không có mã hàng cần nguồn.')); root.replaceChildren(box); return; }
    box.append(el('p', 'muted small', `Kịp hạn = hàng về trước ngày giao ít nhất 2 ngày. Hàng về ${d.warehouseName || 'kho bán'} sẽ tự giữ cho dòng đã gắn nguồn.`));
    for (const l of d.lines) {
      const card = el('section', 'sourcing-line'), head = el('div', 'sourcing-head');
      head.append(el('b', '', `${l.name} (${l.sku})`), el('span', l.unsecured > 0 ? 'pill warn' : 'pill ok', l.unsecured > 0 ? `Còn thiếu ${num(l.unsecured)} ${l.unit}` : 'Đủ nguồn'));
      const stats = el('dl', 'sourcing-stats');
      for (const [label, value] of [['Cần giao', l.remaining], ['Đã giữ / đã xuất', l.held + l.issuedPending], ['Điều chuyển đã duyệt', l.transferConfirmed], ['NCC kịp hạn', l.purchaseOnTime], ['Đang chờ', l.pending], ...(l.plannedPacking ? [['Đã lập phiếu, chưa giữ', l.plannedPacking]] : []), ['Cần lập thêm', l.toAdd]]) {
        const row = el('div'); row.append(el('dt', '', label), el('dd', '', num(value))); stats.append(row);
      }
      card.append(head, stats);
      for (const w of l.warnings) card.append(el('p', 'warn small', w));
      const mine = d.allocations.filter(a => a.orderLineId === l.lineId && a.status === 'active');
      if (mine.length) {
        const list = el('ul', 'plain-list sourcing-allocs');
        for (const a of mine) {
          const li = el('li');
          li.append(el('span', '', `${a.kind === 'purchase' ? 'Đơn mua' : 'Điều chuyển'} ${a.label || ''}: ${num(a.qty - a.fulfilledQty)} ${l.unit}`), el('small', a.state === 'source_short' || a.state === 'purchase_late' ? 'warn' : 'muted', ' · ' + (STATE[a.state] || '')));
          if (a.canRelease) {
            const b = el('button', 'btn link small', 'Huỷ gắn'); b.type = 'button';
            b.addEventListener('click', () => {
              const reason = document.createElement('textarea'); reason.maxLength = 500;
              openForm(li, 'Huỷ gắn nguồn này cho dòng đơn?', [field('Lý do', reason)], 'Xác nhận huỷ', async () => {
                if (reason.value.trim().length < 5) throw new Error('Ghi lý do (ít nhất 5 ký tự).');
                await api(base + '/allocations/' + encodeURIComponent(a.id) + '/release', 'POST', { reason: reason.value.trim() }); toast('Đã huỷ gắn nguồn.');
              });
            });
            li.append(b);
          }
          list.append(li);
        }
        card.append(list);
      }
      const actions = el('div', 'sourcing-actions'), need = l.toAdd > 0 ? l.toAdd : 0;
      const candidates = d.candidates.filter(x => x.sku.toLowerCase() === l.sku.toLowerCase());
      if (need > 0 && candidates.length) {
        const b = el('button', 'btn secondary small', 'Gắn nguồn có sẵn'); b.type = 'button';
        b.addEventListener('click', () => {
          const src = select(candidates.map(x => [x.kind + '|' + x.sourceLineId, `${x.kind === 'purchase' ? 'Đơn mua' : 'Điều chuyển'} ${x.label} · còn ${num(x.free)}${x.arrivalDate ? ' · về ' + x.arrivalDate.split('-').reverse().join('/') : ''} · ${STATE[x.state] || ''}`]));
          const qty = numberInput(Math.min(need, candidates[0].free));
          openForm(card, 'Gắn nguồn đã có cho dòng này', [field('Nguồn', src), field('Số lượng', qty)], 'Gắn nguồn', async () => {
            const [kind, sourceLineId] = src.value.split('|');
            await api(base + '/allocations', 'POST', { clientKey: key(), orderLineId: l.lineId, kind, sourceLineId, qty: Number(qty.value) }); toast('Đã gắn nguồn.');
          });
        });
        actions.append(b);
      }
      const from = d.transferFrom.filter(w => Number(w.stock[l.sku] || 0) > 0);
      if (need > 0 && from.length && d.warehouseId) {
        const b = el('button', 'btn secondary small', 'Xin điều chuyển'); b.type = 'button';
        b.addEventListener('click', () => {
          const wh = select(from.map(w => [w.warehouseId, `${w.name} · có ${num(w.stock[l.sku])}`]));
          const qty = numberInput(Math.min(need, from[0].stock[l.sku])), reason = document.createElement('input'); reason.value = `Hàng cho ${d.orderNo}`; reason.maxLength = 500;
          openForm(card, `Xin chuyển hàng về ${d.warehouseName || 'kho bán'} (phiếu chờ duyệt)`, [field('Lấy từ kho', wh), field('Số lượng', qty), field('Lý do', reason)], 'Gửi xin hàng', async () => {
            const n = Number(qty.value);
            await api('/stock-transfers', 'POST', { clientKey: key(), fromWarehouseId: wh.value, toWarehouseId: d.warehouseId, reason: reason.value, lines: [{ sku: l.sku, qty: n }],
              allocations: [{ orderId, orderLineId: l.lineId, sku: l.sku, qty: n }] });
            toast('Đã gửi phiếu xin hàng và gắn cho dòng đơn.');
          });
        });
        actions.append(b);
      }
      if (need > 0 && d.canPurchase) {
        const b = el('button', 'btn secondary small', 'Lập nháp đơn mua NCC'); b.type = 'button';
        b.addEventListener('click', async () => {
          try { suppliers ||= (await api('/suppliers?active=1')).suppliers || []; } catch (e) { toast(e.message, 'err'); return; }
          if (!suppliers.length) { toast('Chưa có nhà cung cấp đang hoạt động.', 'err'); return; }
          const sup = select(suppliers.map(s => [s.id, s.name])), qty = numberInput(need);
          openForm(card, `Lập đơn mua nháp (chưa gửi NCC), nhận về ${d.warehouseName || 'kho bán'}`, [field('Nhà cung cấp', sup), field('Số lượng', qty)], 'Lập nháp', async () => {
            const n = Number(qty.value);
            await api('/purchase-orders', 'POST', { clientKey: key(), orders: [{ supplierId: sup.value, receivingWarehouseId: d.warehouseId || null, warehouse: d.warehouseName || 'Kho bán',
              note: `Lập từ ${d.orderNo}`, lines: [{ sku: l.sku, name: l.name, unit: l.unit, quantity: n, sources: [{ type: 'order', id: orderId, quantity: n, orderLineId: l.lineId }] }] }] });
            toast('Đã lập đơn mua nháp và gắn cho dòng đơn. Gửi duyệt ở trang Đơn mua.');
          });
        });
        actions.append(b);
      }
      if (actions.childElementCount) card.append(actions);
      box.append(card);
    }
    root.replaceChildren(box);
  }
  await draw();
}
