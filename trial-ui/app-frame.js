// Khung app theo bản chạy thử đã duyệt (điện thoại ≤ 850px). Chỉ đổi cách bày: mọi nút mới bấm đúng nút gốc (.click()),
// không thêm route, không gọi API mới. Máy tính không đổi. Chỉ cài khi khung #1156 đã cài xong (html.crm-shell-ready);
// nếu không, giữ nguyên giao diện hiện tại.
//  - Header: trang đầu mục không có nút quay lại / tiêu đề nhỏ (tiêu đề lớn nằm ở đầu trang, hiện lại trên header khi cuộn);
//    bên phải cố định Tra giá và tồn kho, Tin nhắn, Chuông (đã gộp Cần duyệt). Bỏ nút ⋯; Tài khoản, Nhắc chăm sóc, Bài tập thở vào "Thêm".
//  - Bỏ nút nổi tin nhắn; một nút nổi "Tạo…" theo trang (bấm nút tạo gốc của trang), thu còn dấu + khi cuộn xuống.
//  - Dải tab trang con của nhóm (Bán hàng: Báo giá, Đơn hàng…) ở đầu trang.
//  - Chi tiết, form: ẩn thanh dưới, header có nút quay lại và tiêu đề.
import {MOBILE_NAV_GROUPS, navKeyForHash} from './mobile-design.js';

/** Trang đầu mục (danh sách, bảng điều khiển): #/trang hoặc #/trang?lọc; trang chủ. Còn lại là chi tiết / form. */
export function isTopLevel(hash) {
  const h = String(hash || '');
  return h === '' || h === '#' || h === '#/' || /^#\/[^/?]+(\?.*)?$/.test(h) && !/^#\/(new|edit)\b/.test(h);
}

/** Nhóm chức năng của trang (theo thanh dưới / Thêm). */
export function groupOf(key) {
  return MOBILE_NAV_GROUPS.find(g => g.keys.includes(key)) || null;
}

/** Nhãn nút nổi từ nút tạo gốc: bỏ ký hiệu "+", "＋" ở đầu, gọn khoảng trắng. */
export function createLabel(text) {
  return String(text || '').replace(/^[\s+＋]+/, '').replace(/\s+/g, ' ').trim();
}

const SVG = {
  lookup: '<circle cx="11" cy="11" r="7"/><path d="m16.5 16.5 4 4"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  account: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  care: '<circle cx="10" cy="10" r="7"/><path d="M10 6v4l3 2M18 15v6M15 18h6"/>',
  breath: '<path d="M5 21c.5-4.5 2.5-8 7-10M9 18c6.218-.38 9.5-3.5 11-13-6 0-10.5 2.5-11.5 8"/>',
};
const NAMES = {pos: 'Bán nhanh', quotes: 'Báo giá', orders: 'Đơn hàng', contracts: 'HĐKT', receivables: 'Công nợ', 'shift-reports': 'Báo cáo ca'};

export function installAppFrame(doc = document) {
  const win = doc.defaultView, root = doc.documentElement;
  if (!root.classList.contains('crm-shell-ready') || root.classList.contains('crm-app-frame')) return false;
  const $ = s => doc.querySelector(s);
  const make = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  const icon = name => { const n = doc.createElementNS('http://www.w3.org/2000/svg', 'svg'); n.setAttribute('viewBox', '0 0 24 24'); n.setAttribute('aria-hidden', 'true'); n.innerHTML = SVG[name]; return n; };
  const shown = n => !!n && !n.hidden && !n.closest('[hidden]:not(#contact-actions)');
  const media = win.matchMedia('(max-width: 850px)');
  const topRight = $('.topbar .topbar-right');
  if (!topRight) return false;

  // 1) Header: Tra giá và tồn kho · Tin nhắn trước chuông.
  const headButton = (cls, label, name, target) => {
    const b = make('button', 'icon-btn crm-frame-head ' + cls); b.type = 'button'; b.setAttribute('aria-label', label); b.title = label; b.append(icon(name));
    b.addEventListener('click', () => $(target)?.click());
    return b;
  };
  const lookup = headButton('crm-frame-lookup', 'Tra giá và tồn kho', 'lookup', '#quick-lookup');
  const chat = headButton('crm-frame-chat', 'Tin nhắn', 'chat', '#quick-chat');
  const chatBadge = make('b', 'crm-shell-badge crm-frame-badge'); chatBadge.hidden = true; chat.append(chatBadge);
  const bell = $('#staff-bell');
  topRight.insertBefore(lookup, bell || topRight.firstChild);
  topRight.insertBefore(chat, bell || topRight.firstChild);

  // 2) Nút nổi "Tạo…" theo trang.
  const fab = make('button', 'crm-create-fab'); fab.type = 'button'; fab.hidden = true;
  const fabText = make('span', 'crm-create-fab-label');
  fab.append(icon('plus'), fabText);
  doc.body.append(fab);
  let fabSource = null;
  fab.addEventListener('click', () => fabSource?.click());

  // 3) Dải tab trang con của nhóm, theo quyền (liên kết thanh bên đang hiện).
  const allowed = key => { const a = doc.querySelector(`.sidebar [data-nav="${key}"]`); return !!a && !a.hidden && !a.closest('[hidden]'); };

  function currentView() { return [...doc.querySelectorAll('main > .view')].find(v => !v.hidden) || null; }

  function syncTabs(view, key) {
    for (const old of doc.querySelectorAll('.crm-group-tabs')) if (old.parentElement !== view) old.remove();
    // Dải tab chỉ cho 3 ô chính của thanh dưới (Bán hàng, Kho, Tiền) như bản chạy thử; nhóm trong "Thêm" đã có bảng chọn riêng.
    const g = key && groupOf(key)?.primary ? groupOf(key) : null;
    // Bán nhanh (màn công cụ riêng) đứng cuối dải như bản chạy thử.
    const items = g ? g.keys.filter(k => allowed(k) || k === key).sort((a, b) => (a === 'pos') - (b === 'pos')) : [];
    let tabs = view?.querySelector(':scope > .crm-group-tabs');
    if (!view || !isTopLevel(win.location.hash) || items.length < 2 || !items.includes(key)) { tabs?.remove(); return; }
    const sig = items.join(',');
    if (!tabs || tabs.dataset.sig !== sig) {
      tabs?.remove();
      tabs = make('nav', 'crm-group-tabs'); tabs.dataset.sig = sig; tabs.setAttribute('aria-label', 'Trang trong nhóm ' + g.label);
      for (const k of items) {
        const src = doc.querySelector(`.sidebar [data-nav="${k}"]`);
        const a = make('a', '', NAMES[k] || src?.querySelector('span:last-of-type')?.textContent?.trim() || src?.textContent.trim() || k);
        a.href = src?.getAttribute('href') || '#/' + k; a.dataset.groupTab = k;
        tabs.append(a);
      }
      view.prepend(tabs);
    }
    if (view.firstElementChild !== tabs) view.prepend(tabs); // trang tự vẽ lại phần đầu thì dải tab vẫn đứng đầu
    for (const a of tabs.querySelectorAll('a')) {
      if (a.dataset.groupTab === key) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
    const cur = tabs.querySelector('[aria-current]');
    if (cur && tabs.scrollWidth > tabs.clientWidth) {
      const a = cur.offsetLeft, b = a + cur.offsetWidth;
      if (a < tabs.scrollLeft) tabs.scrollLeft = a - 16; else if (b > tabs.scrollLeft + tabs.clientWidth) tabs.scrollLeft = b - tabs.clientWidth + 16;
    }
  }

  function syncFab(view) {
    const top = isTopLevel(win.location.hash);
    const src = top && view ? [...view.querySelectorAll(':scope > .page-head :is(.btn-add,[data-mobile-create])')].find(n => shown(n) && (n.dataset.crmFabSource !== undefined || n.getClientRects().length > 0)) : null;
    if (fabSource && fabSource !== src) delete fabSource.dataset.crmFabSource;
    fabSource = src || null;
    if (fabSource) {
      fabSource.dataset.crmFabSource = '';
      const label = createLabel(fabSource.getAttribute('aria-label') || fabSource.textContent);
      if (fabText.textContent !== label) fabText.textContent = label;
      fab.setAttribute('aria-label', label);
    }
    fab.hidden = !fabSource;
  }

  // Tiêu đề lớn ở đầu trang; cuộn qua thì header hiện lại tên trang.
  let titleWatch = null, watchedTitle = null;
  function syncTitle(view) {
    const h1 = isTopLevel(win.location.hash) ? view?.querySelector(':scope > .page-head h1, :scope > header h1, :scope h1') : null;
    if (h1 === watchedTitle) return;
    titleWatch?.disconnect(); watchedTitle = h1; root.classList.remove('crm-title-docked');
    if (!h1 || !('IntersectionObserver' in win)) return;
    titleWatch = new win.IntersectionObserver(([e]) => root.classList.toggle('crm-title-docked', !e.isIntersecting && e.boundingClientRect.top < 80), {threshold: 0});
    titleWatch.observe(h1);
  }

  function sync() {
    if (!media.matches) { fab.hidden = true; return; }
    const view = currentView(), key = navKeyForHash(win.location.hash);
    root.classList.toggle('crm-detail-route', !isTopLevel(win.location.hash));
    syncTabs(view, key);
    syncFab(view);
    syncTitle(view);
    lookup.hidden = !shown($('#quick-lookup'));
    chat.hidden = !shown($('#chat-launcher'));
    const n = Number(String($('#nav-chat-count')?.textContent || '').replace(/\D/g, '')) || 0;
    const visibleCount = shown($('#nav-chat-count')) ? n : 0;
    chatBadge.hidden = !visibleCount; chatBadge.textContent = visibleCount > 99 ? '99+' : String(visibleCount);
    chat.setAttribute('aria-label', visibleCount ? `Tin nhắn · ${visibleCount} mới` : 'Tin nhắn');
  }

  // Nút nổi thu còn dấu + khi cuộn xuống, hiện lại nhãn khi cuộn lên.
  const scroller = $('#workspace > .main');
  let lastY = 0;
  scroller?.addEventListener('scroll', () => {
    const y = scroller.scrollTop;
    if (Math.abs(y - lastY) > 8) { fab.classList.toggle('crm-create-fab-mini', y > lastY && y > 60); lastY = y; }
  }, {passive: true});

  // 4) "Thêm": đầu bảng có Tài khoản, Nhắc chăm sóc nhanh, Bài tập thở (trước đây trong nút ⋯).
  const sheet = $('.crm-nav-sheet');
  function moreItems() {
    if (!sheet || sheet.dataset.group !== 'more' || !sheet.open) return;
    const list = sheet.querySelector('.crm-nav-sheet-list');
    if (!list || list.querySelector('.crm-frame-more')) return;
    const box = make('div', 'crm-frame-more');
    const item = (name, label, target, href) => {
      const a = href ? make('a', 'crm-frame-more-item') : make('button', 'crm-frame-more-item');
      if (href) { a.href = href; a.target = '_blank'; a.rel = 'noopener'; } else a.type = 'button';
      a.append(icon(name), make('span', '', label));
      a.addEventListener('click', e => {
        if (href) return;
        e.preventDefault(); e.stopPropagation(); sheet.close(); $(target)?.click();
      });
      return a;
    };
    box.append(item('account', 'Tài khoản của tôi', '#account-button-m'));
    if (shown($('#reminder-launcher'))) box.append(item('care', 'Nhắc chăm sóc nhanh', '#reminder-launcher'));
    if (shown($('#breathing-open'))) box.append(item('breath', 'Bài tập thở', null, 'breathing.html'));
    list.prepend(box);
  }
  if (sheet) new win.MutationObserver(moreItems).observe(sheet, {attributes: true, attributeFilter: ['open', 'data-group']});
  if (sheet) new win.MutationObserver(moreItems).observe(sheet, {childList: true, subtree: true});

  let frame = 0;
  const schedule = () => { if (!frame) frame = win.requestAnimationFrame(() => { frame = 0; sync(); }); };
  win.addEventListener('hashchange', schedule);
  media.addEventListener?.('change', schedule);
  // Trang hiện ra / đầu trang dựng lại nút tạo / quyền thanh bên nạp xong / số tin nhắn: chỉ theo dõi các chỗ này.
  const watch = new win.MutationObserver(schedule);
  for (const v of doc.querySelectorAll('main > .view')) watch.observe(v, {attributes: true, attributeFilter: ['hidden'], childList: true});
  for (const h of doc.querySelectorAll('main > .view > .page-head')) watch.observe(h, {childList: true, subtree: true, attributes: true, attributeFilter: ['hidden']});
  for (const sel of ['.sidebar', '#chat-launcher', '#quick-lookup', '#nav-chat-count']) { const n = $(sel); if (n) watch.observe(n, {subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden']}); }
  root.classList.add('crm-app-frame');
  sync();
  return true;
}
