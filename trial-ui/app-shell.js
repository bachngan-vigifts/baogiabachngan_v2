/**
 * Đợt 1 khung app điện thoại (≤ 850px): phần chung cho mọi trang, không đổi nghiệp vụ.
 * - Ô ngày / ô tháng: trên Android và Chrome hiện dd/mm/yyyy (03/01/2027, 01/2027) dù máy đặt ngôn ngữ nào; ô gốc giữ nguyên
 *   (value yyyy-mm-dd, sự kiện, FormData). Chữ hiển thị vẽ làm nền của chính ô (font của ô) nên không đổi bố cục.
 *   Chỉ bật khi trình duyệt có ::-webkit-datetime-edit, không phải iPhone/iPad, và kiểm được chữ gốc đã ẩn;
 *   nếu không, giữ ô ngày mặc định của máy (không bao giờ hai lớp chữ đè nhau hoặc ô trống).
 *   iPhone và iPad luôn giữ ô ngày của máy: ngày hiện theo vùng (Region) cài trên máy, có thể không phải dd/mm/yyyy.
 * - Chuyển trang hiện dần; tắt khi máy bật "Giảm chuyển động".
 * - Mất mạng: dải tối trên cùng; khung app dời xuống đúng chiều cao dải (--crm-offline-h, đo bằng ResizeObserver).
 * Vùng bấm do CSS quyết định theo selector cố định (app-shell.css); file này không đo kích thước phần tử.
 * Trang Bán hàng nhanh (POS) giữ mẫu riêng.
 */
// Lấy lúc chạy trong trình duyệt (test Node chỉ nạp các hàm thuần).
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
export const datePlaceholder = type => type === 'month' ? 'tháng/năm' : 'ngày/tháng/năm';
/** iPhone, iPad (kể cả iPadOS báo là Macintosh có cảm ứng): ô ngày của iOS không dùng ::-webkit-datetime-edit như Chrome. */
export function isAppleTouch(ua, maxTouchPoints = 0) { return /iP(hone|ad|od)/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1); }
/** Có bật chữ ngày/tháng/năm vẽ nền không: cần ::-webkit-datetime-edit và không phải thiết bị cảm ứng của Apple. */
export function dateFaceAllowed({ supportsDatetimeEdit, ua, maxTouchPoints }) { return !!supportsDatetimeEdit && !isAppleTouch(ua, maxTouchPoints); }

const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
function faceImage(text, font, color) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="24"><text x="0" y="17" font-family="${esc(font.family)}" font-size="${font.size}" font-weight="${font.weight}" fill="${color}">${esc(text)}</text></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
const TRANSPARENT = /^(transparent|rgba\(0, 0, 0, 0\))$/;

export function installAppShell() {
  const media = matchMedia('(max-width: 850px)');
  const allowed = dateFaceAllowed({ supportsDatetimeEdit: globalThis.CSS?.supports?.('selector(::-webkit-datetime-edit)'), ua: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints || 0 });
  let verified = allowed; // tắt hẳn nếu một ô cho thấy chữ gốc không ẩn được
  const seen = new WeakSet();
  const idle = cb => (globalThis.requestIdleCallback ? requestIdleCallback(cb, { timeout: 300 }) : setTimeout(cb, 50));

  // Gom đọc (computed style) cho cả lô rồi mới ghi, để không xen kẽ đọc–ghi.
  function paintAll(inputs) {
    const reads = inputs.filter(i => i.hasAttribute('data-crm-date-face')).map(input => {
      const s = getComputedStyle(input);
      return { input, text: dateFace(input.type, VALUE.get.call(input)), font: { family: s.fontFamily, size: parseFloat(s.fontSize) || 16, weight: s.fontWeight }, hidden: TRANSPARENT.test(s.webkitTextFillColor || s.color) };
    });
    for (const r of reads) {
      if (!r.hidden) { verified = false; restore(r.input); continue; } // không kiểm chứng được chữ gốc đã ẩn: trả về ô mặc định
      const shown = r.text || datePlaceholder(r.input.type), color = !r.text || r.input.disabled ? '#8a94a3' : '#24344b';
      const key = shown + '|' + color + '|' + r.font.family + r.font.size + r.font.weight;
      if (r.input.dataset.crmDateKey === key) continue;
      r.input.dataset.crmDateKey = key; r.input.dataset.crmDateFace = shown;
      r.input.style.setProperty('--crm-date-face', faceImage(shown, r.font, color));
    }
  }
  const paint = input => paintAll([input]);
  function enhance(input) {
    if (input.hasAttribute('data-crm-date-face') || skip(input)) return false;
    input.setAttribute('data-crm-date-face', '');
    // Code gán value / valueAsDate trực tiếp (không phát sự kiện) vẫn cập nhật chữ hiển thị.
    Object.defineProperty(input, 'value', { configurable: true, get() { return VALUE.get.call(this); }, set(v) { VALUE.set.call(this, v); paint(this); } });
    if (AS_DATE) Object.defineProperty(input, 'valueAsDate', { configurable: true, get() { return AS_DATE.get.call(this); }, set(v) { AS_DATE.set.call(this, v); paint(this); } });
    return true;
  }
  function restore(input) {
    if (!input.hasAttribute('data-crm-date-face')) return;
    delete input.value; delete input.valueAsDate;
    input.removeAttribute('data-crm-date-face'); delete input.dataset.crmDateFace; delete input.dataset.crmDateKey;
    input.style.removeProperty('--crm-date-face');
  }
  // Chỉ xét ô mới thêm (addedNodes); quét lại cả trang khi đổi route hoặc đổi khổ màn hình.
  let pending = new Set(), full = false, queued = false;
  function flush() {
    queued = false;
    const wasFull = full; full = false;
    const list = wasFull ? [...document.querySelectorAll(SELECTOR)] : [...pending].filter(n => n.isConnected);
    pending = new Set();
    if (!media.matches || !verified) { for (const i of document.querySelectorAll('input[data-crm-date-face]')) restore(i); return; }
    const fresh = [];
    // Ô đã xét thì bỏ qua, trừ khi thuộc tính của nó vừa đổi (seen bị gỡ ở MutationObserver) hoặc đang quét lại cả trang.
    for (const i of list) { if (!wasFull && seen.has(i) && i.hasAttribute('data-crm-date-face')) continue; seen.add(i); enhance(i); fresh.push(i); }
    paintAll(fresh);
  }
  const queue = () => { if (!queued) { queued = true; idle(flush); } };
  const collect = n => { if (n.nodeType !== 1) return; if (n.matches(SELECTOR)) pending.add(n); else if (n.firstElementChild) for (const i of n.querySelectorAll(SELECTOR)) pending.add(i); };
  new MutationObserver(changes => {
    let any = false;
    for (const c of changes) {
      // setAttribute('value'|'disabled'|'type') trên ô ngày: vẽ lại chữ.
      if (c.type === 'attributes') { if (c.target.matches?.(SELECTOR)) { pending.add(c.target); seen.delete(c.target); any = true; } continue; }
      for (const n of c.addedNodes) { const before = pending.size; collect(n); if (pending.size !== before) any = true; }
    }
    if (any) queue();
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled', 'type', 'value'] });
  for (const type of ['input', 'change']) document.addEventListener(type, e => { if (e.target.matches?.('input[data-crm-date-face]')) paint(e.target); }, true);
  document.addEventListener('reset', () => setTimeout(() => paintAll([...document.querySelectorAll('input[data-crm-date-face]')])), true);
  const rescan = () => { full = true; queue(); };
  media.addEventListener('change', rescan);
  window.addEventListener('hashchange', rescan);

  // Chuyển trang: màn mới hiện dần, chỉ khi đổi sang màn khác (không chạy khi lọc, đổi tab trong cùng màn).
  const currentView = () => [...document.querySelectorAll('main > .view')].find(v => !v.hidden);
  let lastView = currentView()?.id || '';
  window.addEventListener('hashchange', () => setTimeout(() => {
    const view = currentView(); if (!view || view.id === lastView) return;
    lastView = view.id; if (!media.matches || location.hash.startsWith('#/pos')) return;
    view.classList.remove('crm-view-enter'); void view.offsetWidth; view.classList.add('crm-view-enter');
    view.addEventListener('animationend', () => view.classList.remove('crm-view-enter'), { once: true });
  }, 30));

  // Mất mạng: dải tối trên cùng; khung app dời xuống đúng chiều cao thật của dải; có mạng lại thì về chỗ cũ.
  const bar = document.createElement('div');
  bar.className = 'crm-offline-bar'; bar.setAttribute('role', 'status'); bar.hidden = true;
  bar.textContent = 'Mất mạng – chưa lưu được';
  document.body.append(bar);
  const root = document.documentElement;
  const setOffset = () => root.style.setProperty('--crm-offline-h', (bar.hidden ? 0 : bar.offsetHeight) + 'px');
  if ('ResizeObserver' in window) new ResizeObserver(setOffset).observe(bar);
  const net = () => { const off = navigator.onLine === false; bar.hidden = !off; document.body.classList.toggle('crm-offline', off); setOffset(); };
  window.addEventListener('online', net); window.addEventListener('offline', net); net();

  rescan();
  return { refresh: rescan };
}
