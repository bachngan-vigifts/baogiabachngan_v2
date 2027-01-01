/**
 * Đợt 1 khung app điện thoại (≤ 850px): phần chung cho mọi trang, không đổi nghiệp vụ.
 * - Ô ngày / ô tháng luôn hiện ngày/tháng/năm (03/01/2027, 01/2027) dù máy đặt ngôn ngữ nào; ô gốc giữ nguyên
 *   (value yyyy-mm-dd, sự kiện, FormData), chữ hiển thị vẽ làm nền của chính ô nên không đổi bố cục trang.
 * - Liên kết đứng riêng và nút chữ rất ngắn có vùng bấm ≥ 44px (chỉ gắn lớp, CSS quyết định cỡ).
 * - Chuyển trang hiện dần; tắt khi máy bật "Giảm chuyển động".
 * - Mất mạng: dải tối trên cùng nói rõ, tự ẩn khi có mạng lại.
 * Trang Bán hàng nhanh (POS) giữ mẫu riêng.
 */
// Lấy lúc chạy trong trình duyệt (test Node chỉ nạp dateFace).
const proto = () => globalThis.HTMLInputElement?.prototype;
const VALUE = proto() && Object.getOwnPropertyDescriptor(proto(), 'value');
const AS_DATE = proto() && Object.getOwnPropertyDescriptor(proto(), 'valueAsDate');
const SELECTOR = 'input[type=date],input[type=month]';
const skip = n => !!n.closest('#view-pos,.pos-modal');

/** yyyy-mm-dd → dd/mm/yyyy; yyyy-mm → mm/yyyy; giá trị lạ → '' (hiện chữ gợi ý). */
export function dateFace(type, value) {
  const v = String(value || '');
  if (type === 'month') { const m = /^(\d{4})-(\d{2})$/.exec(v); return m ? `${m[2]}/${m[1]}` : ''; }
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v); return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}
const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
function faceImage(text, color) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="140" height="22"><text x="0" y="16" font-family="Arial,Helvetica,sans-serif" font-size="16" fill="${color}">${esc(text)}</text></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
function paint(input) {
  if (!input.hasAttribute('data-crm-date-face')) return;
  const text = dateFace(input.type, VALUE.get.call(input));
  const shown = text || (input.type === 'month' ? 'mm/yyyy' : 'dd/mm/yyyy');
  const color = !text ? '#8a94a3' : input.disabled ? '#8a94a3' : '#24344b';
  if (input.dataset.crmDateFace === shown && input.dataset.crmDateColor === color) return;
  input.dataset.crmDateFace = shown; input.dataset.crmDateColor = color;
  input.style.setProperty('--crm-date-face', faceImage(shown, color));
}
function enhance(input) {
  if (input.hasAttribute('data-crm-date-face') || skip(input)) return;
  input.setAttribute('data-crm-date-face', '');
  // Code gán value / valueAsDate trực tiếp (không phát sự kiện) vẫn cập nhật chữ hiển thị.
  Object.defineProperty(input, 'value', { configurable: true, get() { return VALUE.get.call(this); }, set(v) { VALUE.set.call(this, v); paint(this); } });
  if (AS_DATE) Object.defineProperty(input, 'valueAsDate', { configurable: true, get() { return AS_DATE.get.call(this); }, set(v) { AS_DATE.set.call(this, v); paint(this); } });
  paint(input);
}
function restore(input) {
  if (!input.hasAttribute('data-crm-date-face')) return;
  delete input.value; delete input.valueAsDate;
  input.removeAttribute('data-crm-date-face'); delete input.dataset.crmDateFace; delete input.dataset.crmDateColor;
  input.style.removeProperty('--crm-date-face');
}

export function installAppShell() {
  const media = matchMedia('(max-width: 850px)');
  let frame = 0;
  const currentView = () => [...document.querySelectorAll('main > .view')].find(v => !v.hidden);
  const scan = () => {
    frame = 0;
    for (const input of document.querySelectorAll(SELECTOR)) media.matches ? enhance(input) : restore(input);
    for (const input of document.querySelectorAll('input[data-crm-date-face]')) paint(input); // bật/tắt disabled
  };
  const schedule = () => { if (!frame) frame = requestAnimationFrame(scan); };
  // Vùng bấm ≥ 44: liên kết đứng riêng và nút chữ rất ngắn ("Hạn") của màn đang mở. Chỉ gắn lớp, CSS quyết định cỡ.
  let tapTimer = 0;
  const tapTargets = () => {
    tapTimer = 0; if (!media.matches) return;
    const view = currentView(); if (!view || view.id === 'view-pos') return;
    for (const a of view.querySelectorAll('a[href]:not(.btn,.crm-tap-inline,.crm-tap-block)')) {
      if (a.closest('table,[role=grid],.crm-mobile-nav,[hidden]')) continue;
      const r = a.getBoundingClientRect(); if (!r.width || r.height >= 43.5) continue;
      a.classList.add(getComputedStyle(a).display === 'inline' ? 'crm-tap-inline' : 'crm-tap-block');
    }
    for (const b of view.querySelectorAll('button:not(.crm-tap-wide,.icon-btn)')) {
      if (b.closest('table,[role=grid],[hidden]')) continue;
      const r = b.getBoundingClientRect(); if (r.width && r.width < 43.5) b.classList.add('crm-tap-wide');
    }
  };
  // Gom lại (không dời mãi): trang có đồng hồ / tự làm mới đổi DOM liên tục vẫn được quét sau 150ms.
  const scheduleTaps = () => { if (!tapTimer) tapTimer = setTimeout(tapTargets, 150); };
  new MutationObserver(changes => {
    if (changes.some(c => c.type === 'attributes' || [...c.addedNodes].some(n => n.nodeType === 1 && (n.matches(SELECTOR) || n.querySelector?.(SELECTOR))))) schedule();
    if (changes.some(c => c.type === 'childList' && c.target.closest?.('main'))) scheduleTaps();
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled', 'type', 'hidden'] });
  for (const type of ['input', 'change']) document.addEventListener(type, e => { if (e.target.matches?.('input[data-crm-date-face]')) paint(e.target); }, true);
  document.addEventListener('reset', () => setTimeout(() => { for (const input of document.querySelectorAll('input[data-crm-date-face]')) paint(input); }), true);
  media.addEventListener('change', () => { schedule(); scheduleTaps(); });
  window.addEventListener('hashchange', scheduleTaps);

  // Chuyển trang: màn mới hiện dần, chỉ khi đổi sang màn khác (không chạy khi lọc, đổi tab trong cùng màn).
  let lastView = '';
  window.addEventListener('hashchange', () => setTimeout(() => {
    const view = currentView(); if (!view || view.id === lastView) return;
    lastView = view.id; if (!media.matches || location.hash.startsWith('#/pos')) return;
    view.classList.remove('crm-view-enter'); void view.offsetWidth; view.classList.add('crm-view-enter');
    view.addEventListener('animationend', () => view.classList.remove('crm-view-enter'), { once: true });
  }, 30));
  lastView = currentView()?.id || '';

  // Mất mạng: dải tối trên cùng; có mạng lại thì ẩn. Nút ghi vẫn để máy chủ từ chối như hiện nay.
  const bar = document.createElement('div');
  bar.className = 'crm-offline-bar'; bar.setAttribute('role', 'status'); bar.hidden = true;
  bar.textContent = 'Đang mất mạng. Dữ liệu trên màn có thể chưa mới, thao tác lưu sẽ chưa gửi được.';
  document.body.append(bar);
  const net = () => { const off = navigator.onLine === false; bar.hidden = !off; document.body.classList.toggle('crm-offline', off); };
  window.addEventListener('online', net); window.addEventListener('offline', net); net();

  scan(); scheduleTaps();
  return { refresh: () => { schedule(); scheduleTaps(); } };
}
