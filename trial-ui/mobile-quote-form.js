/**
 * Bước 5 — form báo giá trên điện thoại (≤850px, khung app): mỗi dòng hàng gọn thành thẻ (tên, đơn giá, thành tiền, nút − / +),
 * bấm thẻ mở tấm sửa ở đáy (chính các ô nhập của dòng: số lượng, đơn giá, CK, ĐVT, xoá dòng); khách hàng đã chọn gọn thành một thẻ,
 * bấm để đổi. Không đổi cách tính tiền: nút − / + chỉ ghi số mới vào đúng ô Số lượng rồi báo "input" như người dùng gõ.
 */
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const minus = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M5 12h14"/></svg>';
const plus = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
const chevron = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';

/** Form báo giá đang mở theo hash: báo giá mới hoặc #/quotes/<id>. */
export function quoteFormRoute(hash) {
  return /^#\/quotes\/[^/?#]+$/.test(String(hash || ''));
}
/** Số lượng sau khi bấm − / +: bước 1, không xuống dưới 1 (muốn bỏ dòng thì dùng Xoá dòng). */
export function stepQty(value, delta) {
  const v = Number.isFinite(value) ? value : 0;
  return Math.max(1, Math.round((v + delta) * 1000) / 1000);
}
/** Chữ viết tắt cho ô tròn của khách: bỏ tiền tố công ty, lấy chữ đầu 2 từ đầu. */
export function initials(name) {
  const words = String(name || '').trim()
    .replace(/^(công ty|cty|cong ty)\s+(tnhh|cổ phần|cp|tm|mtv|hd|dv)?(\s+(một thành viên|mtv|thương mại|dịch vụ|tm|dv|sx))*\s*/i, '')
    .split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w));
  const pick = words.slice(0, 2).map(w => w.match(/[\p{L}\p{N}]/u)[0]).join('');
  return pick.toLocaleUpperCase('vi-VN') || '?';
}
/** Thẻ khách đã chọn (chuỗi HTML, đã thoát ký tự). */
export function customerCardHtml({ customer, contact, phone }) {
  const sub = [contact, phone].filter(v => String(v || '').trim()).join(' · ');
  return `<span class="crm-qf-avatar" aria-hidden="true">${esc(initials(customer))}</span><span class="crm-qf-cust"><b>${esc(customer)}</b><small>${esc(sub ? sub + ' · ' : '')}bấm để đổi khách</small></span>${chevron}`;
}

export function installQuoteForm({ doc = document, form, parse, format }) {
  const win = doc.defaultView, media = win.matchMedia('(max-width: 850px)'), root = doc.documentElement;
  const list = form.querySelector('#line-list');
  const custCard = form.querySelector('[name="customer"]')?.closest('.card');
  let backdrop = null, custBtn = null, custOpen = false, lastHash = '', busy = false;
  const active = () => media.matches && root.classList.contains('crm-app-frame') && quoteFormRoute(win.location.hash) && !root.classList.contains('crm-doc-viewing');
  const field = name => form.querySelector(`[name="${name}"]`);
  const text = (tr, sel) => (tr.querySelector(sel)?.textContent || '').replace(/\s+/g, ' ').trim();

  function openRow(tr) {
    for (const o of list.querySelectorAll('tr.crm-line-open')) if (o !== tr) closeRow(o, false);
    tr.classList.add('crm-line-open'); tr.classList.remove('crm-line-compact');
    if (!tr.querySelector(':scope > td.crm-line-done')) {
      const td = doc.createElement('td'); td.className = 'crm-line-done';
      td.innerHTML = '<button type="button" class="btn primary" data-line-done>Xong</button>';
      tr.append(td);
    }
    // Nền mờ nằm cùng bảng với dòng đang mở (cùng lớp xếp chồng), để tấm sửa luôn nằm trên nền.
    if (!backdrop) {
      backdrop = doc.createElement('tr'); backdrop.className = 'crm-line-backdrop'; backdrop.setAttribute('aria-hidden', 'true');
      backdrop.addEventListener('click', () => { const o = list.querySelector('tr.crm-line-open'); if (o) closeRow(o, true); });
    }
    if (backdrop.parentNode !== list) list.append(backdrop);
    backdrop.hidden = false; root.classList.add('crm-line-sheet-open');
  }
  function closeRow(tr, blur) {
    if (blur && tr.contains(doc.activeElement)) doc.activeElement.blur(); // ô số định dạng lại khi rời ô, như trên máy tính
    tr.classList.remove('crm-line-open'); tr.querySelector(':scope > td.crm-line-done')?.remove();
    if (!list.querySelector('tr.crm-line-open')) { if (backdrop) backdrop.hidden = true; root.classList.remove('crm-line-sheet-open'); }
    decorate(tr);
  }
  function decorate(tr) {
    const name = tr.querySelector('[data-k="name"]'), qty = tr.querySelector('[data-k="qty"]');
    if (!name || !qty) return;
    let td = tr.querySelector(':scope > td.crm-line-sum');
    if (!td) {
      td = doc.createElement('td'); td.className = 'crm-line-sum';
      td.innerHTML = `<button type="button" class="crm-line-main" data-line-open><b></b><small></small><span class="crm-line-amount"></span></button><span class="crm-line-step"><button type="button" class="crm-step" data-step="-1" aria-label="Bớt 1">${minus}</button><output></output><button type="button" class="crm-step" data-step="1" aria-label="Thêm 1">${plus}</button></span>`;
      tr.prepend(td);
    }
    const label = name.value.trim() || text(tr, '[data-k="sku"]') || 'Dòng chưa có tên';
    const price = text(tr, '.col-after') || (tr.querySelector('[data-k="price"]')?.value ? tr.querySelector('[data-k="price"]').value + ' đ' : '');
    const set = (sel, v) => { const n = td.querySelector(sel); if (n.textContent !== v) n.textContent = v; };
    set('.crm-line-main b', label);
    set('.crm-line-main small', [price, 'sửa giá, chiết khấu'].filter(Boolean).join(' · '));
    set('.crm-line-amount', text(tr, '.line-total'));
    set('output', qty.value || '0');
    const locked = qty.disabled || qty.readOnly || !!form.inert;
    for (const b of td.querySelectorAll('[data-step]')) b.disabled = locked || (b.dataset.step === '-1' && (parse(qty.value) || 0) <= 1);
    td.querySelector('[data-line-open]').setAttribute('aria-label', `Sửa dòng ${label}`);
    // Dòng trống (vừa thêm) hoặc đang có ô sai thì mở đủ ô tại chỗ để gõ.
    const compact = !tr.classList.contains('crm-line-open') && !!name.value.trim() && !tr.querySelector('.invalid') && !(tr.contains(doc.activeElement) && !doc.activeElement.closest('.crm-line-sum'));
    tr.classList.toggle('crm-line-compact', compact);
  }
  function drawCustomer() {
    if (!custCard) return;
    const customer = field('customer')?.value.trim() || '';
    const collapse = active() && !!customer && !custOpen && !custCard.querySelector(':invalid, .invalid') && !custCard.contains(doc.activeElement);
    if (!custBtn) {
      custBtn = doc.createElement('button'); custBtn.type = 'button'; custBtn.className = 'crm-qf-custbtn';
      custBtn.addEventListener('click', () => { custOpen = true; drawCustomer(); field('customer')?.focus(); });
      custCard.querySelector('.card-title-row')?.after(custBtn);
    }
    custCard.classList.toggle('crm-qf-collapsed', collapse);
    custBtn.hidden = !collapse;
    if (collapse) { const html = customerCardHtml({ customer, contact: field('contact')?.value, phone: field('phone')?.value }); if (custBtn.innerHTML !== html) custBtn.innerHTML = html; custBtn.setAttribute('aria-label', 'Đổi khách hàng ' + customer); }
  }
  function sync() {
    if (busy) return; busy = true;
    try {
      const on = active();
      if (win.location.hash !== lastHash) { lastHash = win.location.hash; custOpen = false; }
      root.classList.toggle('crm-qf', on);
      if (!on) { for (const o of list.querySelectorAll('tr.crm-line-open')) closeRow(o, false); if (custCard) { custCard.classList.remove('crm-qf-collapsed'); if (custBtn) custBtn.hidden = true; } return; }
      for (const tr of list.querySelectorAll(':scope > tr[data-i]')) decorate(tr);
      if (!list.querySelector('tr.crm-line-open') && backdrop && !backdrop.hidden) { backdrop.hidden = true; root.classList.remove('crm-line-sheet-open'); }
      drawCustomer();
    } finally { busy = false; }
  }
  list.addEventListener('click', e => {
    if (!root.classList.contains('crm-qf')) return;
    const step = e.target.closest('[data-step]');
    if (step) {
      const tr = step.closest('tr'), qty = tr.querySelector('[data-k="qty"]');
      if (!qty || step.disabled) return;
      qty.value = format(stepQty(parse(qty.value), Number(step.dataset.step)));
      qty.dispatchEvent(new win.Event('input', { bubbles: true }));
      qty.dispatchEvent(new win.Event('change', { bubbles: true }));
      decorate(tr); return;
    }
    if (e.target.closest('[data-line-open]')) { openRow(e.target.closest('tr')); return; }
    if (e.target.closest('[data-line-done]')) closeRow(e.target.closest('tr'), true);
  });
  // Ô của dòng gọn được focus bằng phím / bởi form (vd. sau khi chọn sản phẩm): mở tấm sửa để thấy ô đó.
  list.addEventListener('focusin', e => {
    const tr = e.target.closest('tr[data-i]');
    if (tr && root.classList.contains('crm-qf') && tr.classList.contains('crm-line-compact') && !e.target.closest('.crm-line-sum')) openRow(tr);
  });
  list.addEventListener('input', () => win.queueMicrotask(sync));
  // Form vừa nạp báo giá khác / báo giá mới (giá trị đặt bằng code, không có sự kiện input): vẽ lại.
  form.addEventListener('crm-quote-actions', () => win.queueMicrotask(sync));
  form.addEventListener('input', e => { if (custCard?.contains(e.target)) return; win.queueMicrotask(sync); });
  custCard?.addEventListener('focusout', () => win.setTimeout(() => { if (!custCard.contains(doc.activeElement) && !doc.querySelector('#customer-suggest:not([hidden])')) { custOpen = false; drawCustomer(); } }, 200));
  // Lưu khi khách còn gọn mà có ô sai: mở lại để thấy lỗi.
  form.addEventListener('submit', () => { if (custCard?.querySelector(':invalid')) { custOpen = true; drawCustomer(); } }, true);
  new win.MutationObserver(recs => { if (recs.some(r => !r.target.closest?.('.crm-line-sum, .crm-line-done'))) win.queueMicrotask(sync); })
    .observe(list, { childList: true, subtree: true, characterData: true });
  new win.MutationObserver(() => win.queueMicrotask(sync)).observe(root, { attributes: true, attributeFilter: ['class'] });
  win.addEventListener('hashchange', sync);
  media.addEventListener?.('change', sync);
  win.addEventListener('keydown', e => { if (e.key === 'Escape') { const o = list.querySelector('tr.crm-line-open'); if (o) closeRow(o, true); } });
  sync();
  return { sync };
}
