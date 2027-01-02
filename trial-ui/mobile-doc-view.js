/**
 * Bước 4 — xem báo giá trên điện thoại (≤850px, khung app): mở báo giá là trang xem trước chỉ đọc, thanh nút ở đáy,
 * bấm "Sửa" mới hiện form. Không gọi API mới, không thêm route: dữ liệu lấy từ báo giá form vừa tải,
 * các nút ở đáy bấm hộ đúng nút gốc của form (cùng quyền, cùng trạng thái khoá).
 */
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const vnd = n => Math.round(Number(n) || 0).toLocaleString('vi-VN') + ' ₫';
const num = n => (Number(n) || 0).toLocaleString('vi-VN', { maximumFractionDigits: 3 });
const printIcon = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M7 9V3h10v6 M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2 M7 14h10v7H7z"/></svg>';
const phoneIcon = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg>';

/** Báo giá đang xem theo hash: chỉ #/quotes/<id> (không phải "new", không có đường con). */
export function quoteViewId(hash) {
  const m = /^#\/quotes\/([^/?#]+)$/.exec(String(hash || ''));
  return m && m[1] !== 'new' ? decodeURIComponent(m[1]) : '';
}
/** Nhãn và tông màu trạng thái duyệt (giống nhãn trong form). */
export function approvalLabel(status) {
  return status === 'approved' ? ['Đã duyệt', 'ok'] : status === 'draft' ? ['Nháp', ''] : ['Chờ duyệt', 'wait'];
}
/** Số điện thoại để gọi: chỉ chữ số và dấu + đầu; không đủ số thì không có nút Gọi. */
export function telHref(phone) {
  const first = String(phone || '').split(/[,;/]/)[0].trim();
  const digits = first.replace(/(?!^\+)[^\d]/g, '');
  return digits.replace(/\D/g, '').length >= 8 ? 'tel:' + digits : '';
}
const dmy = iso => /^\d{4}-\d{2}-\d{2}/.test(String(iso || '')) ? String(iso).slice(0, 10).split('-').reverse().join('/') : '';

/** Nội dung trang xem (chuỗi HTML, mọi giá trị đã thoát ký tự). */
export function quoteViewHtml(m) {
  const [label, tone] = approvalLabel(m.approval);
  const rows = (m.rows || []).filter(r => r && (String(r.name || '').trim() || String(r.sku || '').trim()));
  const tel = telHref(m.phone), date = dmy(m.date);
  const sub = [m.tax > 0 ? 'Đã gồm VAT' : '', date ? 'ngày ' + date : ''].filter(Boolean).join(' · ');
  const kv = (k, v) => `<div class="crm-doc-kv"><span>${esc(k)}</span><b>${esc(v)}</b></div>`;
  return `<div class="crm-doc-card">
<div class="crm-doc-top"><span class="crm-doc-pill ${tone}">${esc(label)}</span>${m.revision ? `<span class="crm-doc-meta">Phiên bản ${esc(m.revision)}</span>` : ''}</div>
<h2 class="crm-doc-customer">${esc(m.customer || 'Chưa có khách hàng')}</h2>
<p class="crm-doc-total">${esc(vnd(m.total))}</p>${sub ? `<p class="crm-doc-sub">${esc(sub)}</p>` : ''}
</div>
<h3 class="crm-doc-sec">Khách hàng</h3>
<div class="crm-doc-list">${m.contact ? kv('Người liên hệ', m.contact) : ''}${m.phone ? `<div class="crm-doc-kv"><span>Điện thoại</span>${tel ? `<a class="crm-doc-call" href="${esc(tel)}">${phoneIcon}<span>${esc(m.phone)}</span></a>` : `<b>${esc(m.phone)}</b>`}</div>` : ''}${!m.contact && !m.phone ? '<p class="crm-doc-empty">Chưa có người liên hệ.</p>' : ''}</div>
<h3 class="crm-doc-sec">Sản phẩm (${rows.length})</h3>
<div class="crm-doc-list">${rows.length ? rows.map(r => `<div class="crm-doc-line"><div><b>${esc(r.name || r.sku)}</b><small>${esc(num(r.qty))}${r.unit ? ' ' + esc(r.unit) : ''} × ${esc(vnd(r.price))}</small></div><span>${esc(vnd(r.amount))}</span></div>`).join('') : '<p class="crm-doc-empty">Chưa có sản phẩm.</p>'}</div>`;
}

/**
 * Gắn trang xem vào form báo giá. model() trả dữ liệu báo giá form đang giữ (null khi chưa tải xong / có thay đổi chưa lưu).
 * sync() gọi mỗi khi form cập nhật nút (sau khi tải, lưu, duyệt…) và khi đổi trang.
 */
export function installQuoteView({ doc = document, form, model }) {
  const win = doc.defaultView, media = win.matchMedia('(max-width: 850px)');
  const root = doc.documentElement, editing = new Set();
  let view = null, bar = null, sig = '', openId = '';
  const $ = id => doc.getElementById(id);
  const usable = el => !!el && !el.hidden && !el.disabled && !el.closest('[hidden]:not(.menu)');
  function ensure() {
    if (view) return;
    view = doc.createElement('section'); view.className = 'crm-doc-view'; view.setAttribute('aria-label', 'Xem báo giá');
    const head = form.querySelector(':scope > .editor-head');
    (head || form.firstElementChild)?.after(view);
    bar = doc.createElement('div'); bar.className = 'crm-doc-bar'; bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Thao tác báo giá');
    bar.innerHTML = `<button type="button" class="crm-doc-icon" data-doc="print" aria-label="In báo giá">${printIcon}</button><button type="button" class="crm-doc-btn" data-doc="edit">Sửa</button><button type="button" class="crm-doc-btn primary" data-doc="main"></button>`;
    view.after(bar);
    bar.addEventListener('click', e => {
      const b = e.target.closest('[data-doc]'); if (!b || b.disabled) return;
      const act = b.dataset.doc;
      if (act === 'edit') { editing.add(openId); sync(); win.scrollTo?.(0, 0); doc.querySelector('#workspace > .main')?.scrollTo?.(0, 0); return; }
      if (act === 'print') $('print-quote')?.click();
      if (act === 'main') $(b.dataset.target)?.click();
    });
  }
  function drawBar() {
    const print = bar.querySelector('[data-doc="print"]'), main = bar.querySelector('[data-doc="main"]'), edit = bar.querySelector('[data-doc="edit"]');
    const download = $('quote-download'), make = $('quote-make'), approve = $('approve-quote'), submit = $('submit-quote');
    print.hidden = !download || download.disabled;
    // Nút chính: đã duyệt → Tạo / Xem đơn hàng; người duyệt → Duyệt; nháp → Gửi duyệt; còn lại chỉ có Sửa.
    let target = null, text = '';
    if (make && !make.hidden && !download?.disabled) { target = make; text = /^Xem/.test(make.textContent.trim()) ? 'Xem đơn hàng' : make.disabled ? make.textContent.trim() : 'Tạo đơn hàng'; }
    else if (usable(approve)) { target = approve; text = approve.textContent.trim(); }
    else if (submit && !submit.hidden) { target = submit; text = submit.textContent.trim(); }
    main.hidden = !target; main.disabled = !!target?.disabled; main.textContent = text; main.dataset.target = target?.id || '';
    edit.classList.toggle('primary', !target);
  }
  function sync() {
    const id = quoteViewId(win.location.hash);
    if (id !== openId) { editing.delete(openId); openId = id; }
    const m = id && media.matches && root.classList.contains('crm-app-frame') && !editing.has(id) ? model() : null;
    const on = !!(m && m.id === id);
    root.classList.toggle('crm-doc-viewing', on);
    if (!on) { if (view) { view.hidden = true; bar.hidden = true; } return; }
    ensure();
    const next = JSON.stringify(m);
    if (next !== sig) { sig = next; view.innerHTML = quoteViewHtml(m); }
    view.hidden = false; bar.hidden = false; drawBar();
  }
  // Form báo đã cập nhật nút (sau khi tải, lưu, duyệt…): vẽ lại sau khi nút gốc đổi xong.
  form.addEventListener('crm-quote-actions', () => win.queueMicrotask(sync));
  win.addEventListener('hashchange', sync);
  media.addEventListener?.('change', sync);
  return { sync, editing: id => editing.has(id) };
}

/** Chi tiết đơn hàng / HĐKT đang mở theo hash (#/orders/<id>, #/contracts/<id>; không phải đơn web). */
export function orderViewId(hash) {
  const m = /^#\/(orders|contracts)\/([^/?#]+)$/.exec(String(hash || ''));
  return m && !/^web(%3A|:)/i.test(m[2]) ? decodeURIComponent(m[2]) : '';
}
/** Phần trăm đã thu (0–100). */
export function paidShare(paid, total) {
  const p = Number(paid), t = Number(total);
  return Number.isFinite(p) && Number.isFinite(t) && t > 0 ? Math.max(0, Math.min(100, Math.round(p / t * 100))) : 0;
}
/** Thẻ tóm tắt đầu trang chi tiết đơn: trạng thái, nguồn, khách, tổng tiền, đã thu / còn phải thu. */
export function orderSummaryHtml(m) {
  const date = dmy(m.date), pct = paidShare(m.paid, m.total);
  const sub = ['Đã gồm VAT', date ? 'ngày ' + date : ''].filter(Boolean).join(' · ');
  const bal = Number(m.balance) || 0;
  return `<div class="crm-doc-top"><span class="crm-doc-pill ${esc(m.tone || '')}">${esc(m.status || '')}</span>${m.source ? `<span class="crm-doc-meta">${esc(m.source)}</span>` : ''}</div>
<h2 class="crm-doc-customer">${esc(m.customer || '')}</h2>
<p class="crm-doc-total">${esc(vnd(m.total))}</p><p class="crm-doc-sub">${esc(sub)}</p>
<div class="crm-doc-paid" role="img" aria-label="Đã thu ${pct}%"><i style="width:${pct}%"></i></div>
<div class="crm-doc-paid-row"><span>Đã thu <b>${esc(vnd(m.paid))}</b></span><span class="${bal > 0 ? 'due' : ''}">${bal < 0 ? 'Khách trả dư' : 'Còn'} <b>${esc(vnd(Math.abs(bal)))}</b></span></div>`;
}

/** Tóm tắt + thanh nút ở đáy cho chi tiết đơn hàng / HĐKT. render(model) gọi sau khi trang đơn vẽ xong. */
export function installOrderView({ doc = document, view }) {
  const win = doc.defaultView, media = win.matchMedia('(max-width: 850px)'), root = doc.documentElement;
  let card = null, bar = null, model = null;
  const q = sel => view.querySelector(sel);
  const usable = el => !!el && !el.hidden && el.getClientRects !== undefined && !el.closest('[hidden]');
  function ensure() {
    if (card) return;
    card = doc.createElement('section'); card.className = 'crm-doc-card crm-order-summary'; card.setAttribute('aria-label', 'Tóm tắt đơn');
    q(':scope > .editor-head')?.after(card);
    bar = doc.createElement('div'); bar.className = 'crm-doc-bar crm-order-bar'; bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Thao tác đơn');
    bar.innerHTML = `<button type="button" class="crm-doc-icon" data-doc="print" aria-label="In / tải đơn">${printIcon}</button><button type="button" class="crm-doc-btn" data-doc="pay">Thu tiền</button><button type="button" class="crm-doc-btn primary" data-doc="main"></button>`;
    view.append(bar);
    bar.addEventListener('click', e => {
      const b = e.target.closest('[data-doc]'); if (!b || b.disabled) return;
      const target = b.dataset.doc === 'print' ? q('#order-print') : b.dataset.doc === 'pay' ? q('#order-new-payment') : doc.getElementById(b.dataset.target) || q(b.dataset.selector || '#none');
      target?.click();
    });
  }
  function drawBar() {
    const print = bar.querySelector('[data-doc="print"]'), pay = bar.querySelector('[data-doc="pay"]'), main = bar.querySelector('[data-doc="main"]');
    const printer = q('#order-print'), payer = q('#order-new-payment');
    print.hidden = !usable(printer); print.disabled = !!printer?.disabled;
    pay.hidden = !usable(payer); pay.disabled = !!payer?.disabled;
    const pack = q('[data-pack-print-for]'), confirm = q('#order-confirm'), submit = q('#order-submit');
    let target = null, text = '';
    if (usable(confirm)) { target = confirm; text = confirm.textContent.trim(); }
    else if (usable(submit)) { target = submit; text = 'Gửi duyệt'; }
    else if (usable(pack) && !pack.disabled) { target = pack; text = 'Phiếu đóng gói'; }
    main.hidden = !target; main.disabled = !!target?.disabled; main.textContent = text;
    main.dataset.target = target?.id || ''; main.dataset.selector = target && !target.id ? '[data-pack-print-for]' : '';
    if (!target && !pay.hidden) pay.classList.add('primary'); else pay.classList.remove('primary');
  }
  function sync() {
    const id = orderViewId(win.location.hash);
    const on = !!(model && id && (model.ids || [model.id]).includes(id) && media.matches && root.classList.contains('crm-app-frame') && !view.hidden && q('#web-order-content')?.hidden !== false);
    root.classList.toggle('crm-order-viewing', on);
    if (!on) { if (card) { card.hidden = true; bar.hidden = true; } return; }
    ensure();
    card.innerHTML = orderSummaryHtml(model); card.hidden = false; bar.hidden = false; drawBar();
  }
  // Nút của trang đơn vẽ lại / đổi trạng thái khoá sau khi tải: theo dõi để thanh đáy luôn khớp.
  const actions = q('#order-actions');
  if (actions) new win.MutationObserver(() => { if (root.classList.contains('crm-order-viewing')) drawBar(); }).observe(actions, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'hidden'] });
  win.addEventListener('hashchange', () => { if (!orderViewId(win.location.hash)) model = null; sync(); });
  media.addEventListener?.('change', sync);
  return { render(m) { model = m; sync(); }, sync };
}
