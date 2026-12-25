/**
 * "Tự đối soát với Sapo" (Manager) – phiếu nhập NCC Madam Sen đã tạo trên Sapo nhưng không báo được về CRM.
 * Mở: xem trước (dryRun) danh sách sẽ gắn / bỏ qua kèm lý do → bấm "Gắn liên kết" mới ghi. Server chỉ đọc Sapo.
 * API: POST /supplier-receipts/sapo-auto-reconcile (src/app/receipt-sapo-auto-reconcile.ts).
 */
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = String(text); return n; };
const btn = (text, cls, onClick) => { const b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', onClick); return b; };

function list(title, rows, render) {
  const box = el('section', 'pur-reconcile-group');
  box.append(el('h3', '', `${title} (${rows.length})`));
  if (!rows.length) { box.append(el('p', 'muted small', '—')); return box; }
  const ul = el('ul', 'pur-reconcile-list');
  for (const r of rows) { const li = el('li'); render(li, r); ul.append(li); }
  box.append(ul); return box;
}

export function openSapoAutoReconcile({ api, toast, onDone }) {
  const dlg = el('dialog', 'modal pur-reconcile'), head = el('div', 'modal-head'), body = el('div', 'modal-body'), foot = el('div', 'modal-foot');
  const t = el('div'); t.append(el('span', 'eyebrow', 'Sapo'), el('h2', '', 'Tự đối soát phiếu nhập với Sapo'));
  const x = btn('×', 'icon-btn', () => dlg.close()); x.setAttribute('aria-label', 'Đóng'); head.append(t, x);
  let nextDry = false;
  const run = btn('Gắn liên kết', 'btn primary', () => go(nextDry)); run.disabled = true;
  foot.append(btn('Đóng', 'btn secondary', () => dlg.close()), run);
  dlg.append(head, body, foot); dlg.addEventListener('close', () => dlg.remove()); document.body.append(dlg); dlg.showModal();
  let changed = false, offset = 0;
  async function go(dryRun) {
    run.disabled = true; body.replaceChildren(el('p', 'muted', dryRun ? 'Đang đọc Sapo để xem trước…' : 'Đang gắn liên kết…'));
    try {
      const d = await api('/supplier-receipts/sapo-auto-reconcile', 'POST', { dryRun, offset });
      const intro = el('p', 'muted small', dryRun
        ? `Đã kiểm ${d.checked} phiếu lỗi / treo. Chỉ gắn khi đơn nhập Sapo đúng mã phiếu và mã CRM, có đúng một phiếu nhập kho. Không tạo hay sửa gì trên Sapo.`
        : `Đã kiểm ${d.checked} phiếu.`);
      body.replaceChildren(intro,
        list(dryRun ? 'Sẽ gắn liên kết' : 'Đã gắn liên kết', d.linked, (li, r) => { const a = el('a', '', r.sapoCode); a.href = r.sapoUrl; a.target = '_blank'; a.rel = 'noopener noreferrer'; li.append(`${r.receiptNo} → `, a); }),
        list('Bỏ qua (cần người xem)', d.skipped, (li, r) => li.append(el('strong', '', r.receiptNo), ` · ${r.reason}`)));
      if (!dryRun) { offset += d.skipped.length; changed = changed || d.linked.length > 0; if (d.linked.length) toast(`Đã gắn liên kết Sapo cho ${d.linked.length} phiếu nhập.`); }
      // Xem trước → "Gắn liên kết"; đã gắn mà còn phiếu → "Làm tiếp" (xem trước lượt sau).
      if (dryRun) { nextDry = false; run.textContent = 'Gắn liên kết'; run.disabled = !d.linked.length; }
      else if (d.more) { nextDry = true; run.textContent = 'Làm tiếp'; run.disabled = false; }
      else run.hidden = true;
    } catch (e) { body.replaceChildren(el('p', 'error', e.message || 'Không đối soát được.')); }
  }
  dlg.addEventListener('close', () => { if (changed) onDone?.(); });
  go(true);
  return dlg;
}
