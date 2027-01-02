// Bước 7: cảm giác app thật trên điện thoại (≤ 850px, khung app đã cài). Chỉ thêm cử chỉ, không đổi nghiệp vụ:
//  - Kéo xuống ở đầu danh sách để tải lại (gọi đúng hàm làm mới dữ liệu sẵn có của trang).
//  - Vuốt từ mép trái ở màn chi tiết / form để quay lại (bấm đúng nút quay lại trên header, nên form đang sửa vẫn được hỏi như cũ).
//  - Kéo bảng trượt từ dưới (bảng chọn trang, Bộ lọc, menu ⋮, tấm sửa dòng hàng) xuống để đóng.
//  - Rung nhẹ khi cử chỉ đủ xa (Android; iPhone không rung từ web). Máy bật "Giảm chuyển động" thì không có hiệu ứng trượt.
// Máy tính không đổi. Không gọi API mới, không thêm route.

export const PULL_TRIGGER = 64;  // px kéo (đã giảm lực) để tải lại
export const BACK_TRIGGER = 90;  // px vuốt ngang để quay lại
export const EDGE = 24;          // vùng mép trái bắt đầu vuốt
export const SHEET_TRIGGER = 90; // px kéo bảng trượt xuống để đóng

/** Khoảng kéo hiện trên màn (kéo càng xa càng nặng tay, như app thật). */
export function pullDistance(dy) {
  if (!(dy > 0)) return 0;
  return Math.min(110, Math.round(dy * 0.5));
}

/** Cử chỉ theo phương nào: chỉ nhận khi đã đi đủ 8px và rõ phương (dọc / ngang). */
export function gestureAxis(dx, dy) {
  const ax = Math.abs(dx), ay = Math.abs(dy);
  if (Math.max(ax, ay) < 8) return '';
  return ax > ay * 1.2 ? 'x' : ay > ax * 1.2 ? 'y' : '';
}

/** Có đóng bảng trượt không: kéo đủ xa, hoặc vuốt nhanh xuống (> 0,6 px/ms) và đã kéo ít nhất 30px. */
export function shouldCloseSheet(dy, ms) {
  if (dy >= SHEET_TRIGGER) return true;
  return dy >= 30 && ms > 0 && dy / ms > 0.6;
}

const SHEETS = 'dialog.crm-sheet[open], .crm-filter-sheet:popover-open, .mobile-action-list:popover-open, html.crm-qf #line-list tr.crm-line-open';

export function installAppFeel({ doc = document, refresh, busy = () => false } = {}) {
  const win = doc.defaultView, root = doc.documentElement;
  if (!win || root.dataset.crmAppFeel !== undefined) return false;
  root.dataset.crmAppFeel = '';
  const media = win.matchMedia('(max-width: 850px)');
  const calm = win.matchMedia('(prefers-reduced-motion: reduce)');
  const buzz = ms => { try { win.navigator.vibrate?.(ms); } catch { /* iPhone không rung từ web */ } };
  const on = () => media.matches && root.classList.contains('crm-app-frame');
  const overlayOpen = () => !!doc.querySelector('dialog[open], :popover-open, .chat-panel:not([hidden]), .sup-drawer:not([hidden])') || root.classList.contains('crm-line-sheet-open');
  const typing = t => !!t?.closest?.('input, textarea, select, [contenteditable="true"]');
  const scroller = () => doc.querySelector('#workspace > .main');
  const shown = n => !!n && !n.hidden && n.getClientRects().length > 0;

  // Vòng chỉ báo "kéo để tải lại" (dưới header) và mũi tên "quay lại" (mép trái): chỉ tạo ở lần chạm đầu trên điện thoại,
  // để máy tính không thêm phần tử nào vào trang.
  let pull = null, pullNote = null, edge = null;
  function ensureUi() {
    if (pull) return;
    pull = doc.createElement('div');
    pull.className = 'crm-pull'; pull.setAttribute('aria-hidden', 'true');
    pull.innerHTML = '<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/></svg>';
    pullNote = doc.createElement('div');
    pullNote.className = 'sr-only'; pullNote.setAttribute('role', 'status');
    edge = doc.createElement('div');
    edge.className = 'crm-edge-back'; edge.setAttribute('aria-hidden', 'true');
    edge.innerHTML = '<svg viewBox="0 0 24 24"><path d="m15 5-7 7 7 7"/></svg>';
    doc.body.append(pull, pullNote, edge);
  }

  let g = null; // cử chỉ đang chạy
  let loading = false;

  function startPull(t, e) {
    if (loading || root.classList.contains('crm-detail-route') || win.location.hash.startsWith('#/pos') || overlayOpen() || busy()) return null;
    const main = scroller();
    if (!main || !main.contains(e.target) || main.scrollTop > 0) return null;
    return {kind: 'pull', x0: t.clientX, y0: t.clientY, main, armed: false, d: 0};
  }
  function startBack(t) {
    if (t.clientX > EDGE || !root.classList.contains('crm-detail-route') || overlayOpen()) return null;
    const btn = doc.querySelector('.topbar .page-back');
    if (!shown(btn) || btn.disabled) return null;
    return {kind: 'back', x0: t.clientX, y0: t.clientY, btn, armed: false, d: 0};
  }
  function startSheet(t, e) {
    const sheet = e.target.closest?.(SHEETS);
    if (!sheet) return null;
    const r = sheet.getBoundingClientRect();
    // Chỉ bảng nằm sát đáy màn (bảng trượt từ dưới) và chỉ khi chạm phần đầu bảng (thanh kéo / tiêu đề), để không phá cuộn trong bảng.
    if (r.bottom < win.innerHeight - 24 || t.clientY - r.top > 72) return null;
    return {kind: 'sheet', x0: t.clientX, y0: t.clientY, t0: Date.now(), sheet, d: 0};
  }

  doc.addEventListener('touchstart', e => {
    g = null;
    if (!on() || e.touches.length !== 1 || typing(e.target)) return;
    const t = e.touches[0];
    g = startSheet(t, e) || startBack(t) || startPull(t, e);
    if (g) ensureUi();
  }, {passive: true, capture: true});

  doc.addEventListener('touchmove', e => {
    if (!g || e.touches.length !== 1) return;
    const t = e.touches[0], dx = t.clientX - g.x0, dy = t.clientY - g.y0;
    if (!g.axis) {
      g.axis = gestureAxis(dx, dy);
      if (!g.axis) return;
      const want = g.kind === 'back' ? 'x' : 'y';
      if (g.axis !== want || (want === 'y' && dy < 0) || (want === 'x' && dx < 0)) { g = null; return; }
    }
    if (g.kind === 'pull') {
      if (g.main.scrollTop > 0) { reset(); return; }
      g.d = pullDistance(dy);
      if (e.cancelable) e.preventDefault(); // không để trang nảy theo tay khi đang kéo tải lại
      pull.classList.add('is-on');
      pull.style.setProperty('--crm-pull', g.d + 'px');
      pull.style.setProperty('--crm-pull-turn', Math.min(1, g.d / PULL_TRIGGER).toFixed(2));
      const armed = g.d >= PULL_TRIGGER;
      if (armed && !g.armed) buzz(8);
      g.armed = armed; pull.classList.toggle('is-armed', armed);
    } else if (g.kind === 'back') {
      g.d = Math.max(0, dx);
      if (e.cancelable) e.preventDefault();
      edge.classList.add('is-on');
      edge.style.setProperty('--crm-edge', Math.min(72, Math.round(g.d * 0.6)) + 'px');
      const armed = g.d >= BACK_TRIGGER;
      if (armed && !g.armed) buzz(8);
      g.armed = armed; edge.classList.toggle('is-armed', armed);
    } else {
      g.d = Math.max(0, dy);
      if (e.cancelable) e.preventDefault();
      g.sheet.classList.add('crm-sheet-dragging');
      g.sheet.style.translate = `0 ${g.d}px`; // `translate` riêng: popup chuẩn khoá transform (dialog-layout.css)
    }
  }, {passive: false, capture: true});

  function reset() {
    g = null;
    if (!pull) return;
    pull.classList.remove('is-on', 'is-armed'); pull.style.removeProperty('--crm-pull');
    edge.classList.remove('is-on', 'is-armed'); edge.style.removeProperty('--crm-edge');
  }

  function closeSheet(sheet) {
    if (sheet.matches('dialog')) {
      // Giống Esc: phát `cancel`; trang chặn được (đang bận) thì giữ bảng.
      if (sheet.dispatchEvent(new win.Event('cancel', {cancelable: true})) && sheet.open) sheet.close();
    } else if (sheet.matches('tr')) {
      doc.querySelector('html.crm-qf #line-list tr.crm-line-backdrop')?.click();
    } else if (sheet.matches(':popover-open')) sheet.hidePopover();
  }

  async function runRefresh() {
    loading = true; pull.classList.add('is-on', 'is-loading'); pull.style.setProperty('--crm-pull', PULL_TRIGGER + 'px');
    pullNote.textContent = 'Đang tải lại…';
    const started = Date.now();
    try { await refresh?.(); } catch { /* lỗi đã hiện ở trang */ }
    // Vòng quay tối thiểu 0,4 giây để người dùng thấy đã tải lại.
    const rest = 400 - (Date.now() - started);
    if (rest > 0) await new Promise(r => win.setTimeout(r, rest));
    pull.classList.remove('is-on', 'is-loading', 'is-armed'); pull.style.removeProperty('--crm-pull');
    pullNote.textContent = 'Đã tải lại';
    loading = false;
  }

  doc.addEventListener('touchend', () => {
    const cur = g; g = null;
    if (!cur) return;
    if (cur.kind === 'pull') {
      if (cur.armed && !busy()) { runRefresh(); return; }
      reset();
    } else if (cur.kind === 'back') {
      const go = cur.armed && shown(cur.btn) && !cur.btn.disabled;
      reset();
      if (go) cur.btn.click();
    } else {
      const sheet = cur.sheet;
      sheet.classList.remove('crm-sheet-dragging');
      if (shouldCloseSheet(cur.d, Date.now() - cur.t0)) {
        buzz(8);
        sheet.style.translate = '';
        closeSheet(sheet);
      } else if (cur.d > 0) {
        // Chưa đủ xa: trả bảng về chỗ cũ (có hiệu ứng nếu máy không tắt chuyển động).
        if (!calm.matches) { sheet.classList.add('crm-sheet-settle'); win.setTimeout(() => sheet.classList.remove('crm-sheet-settle'), 220); }
        sheet.style.translate = '';
      }
    }
  }, {capture: true});
  doc.addEventListener('touchcancel', () => {
    if (g?.kind === 'sheet') { g.sheet.classList.remove('crm-sheet-dragging'); g.sheet.style.translate = ''; }
    reset();
  }, {capture: true});
  return true;
}
