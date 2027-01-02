// Bước 7: thẻ "Dùng CRM như app" ở Trang chủ trên điện thoại (≤ 850px), nằm dưới Nhóm chức năng.
//  - Chưa thêm CRM ra màn hình chính: hướng dẫn thêm (Android có nút Cài app khi trình duyệt cho phép; iPhone: Chia sẻ → Thêm vào MH chính).
//  - Chưa bật thông báo trên máy này: nút "Bật thông báo" bấm đúng nút "Bật thông báo trên máy này" sẵn có trong chuông.
// Đã cài và đã bật thì không hiện. Bấm × thì ẩn 14 ngày. Không gọi API mới.

const HIDE_KEY = 'bn-app-card-hidden';
const HIDE_MS = 14 * 86_400_000;

/** Máy đang mở CRM từ màn hình chính (app đã cài). */
export function isInstalled(win = window) {
  try { if (win.matchMedia('(display-mode: standalone)').matches || win.matchMedia('(display-mode: fullscreen)').matches) return true; } catch { /* bỏ qua */ }
  return win.navigator?.standalone === true;
}

/** iPhone / iPad (kể cả iPad báo là máy Mac). */
export function isIos(nav = navigator) {
  return /iPhone|iPad|iPod/.test(nav.userAgent || '') || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
}

/**
 * Thẻ cần hiện những phần nào.
 * push: 'ask' (chưa hỏi quyền), 'off' (không hỗ trợ / đã chặn / đã bật) — chỉ 'ask' mới hiện nút.
 * iPhone mở bằng Safari thường không có thông báo đẩy: chỉ hướng dẫn thêm ra màn hình chính.
 */
export function cardParts({installed, ios, canPrompt, push, hiddenAt = 0, now = Date.now()}) {
  if (hiddenAt && now - hiddenAt < HIDE_MS) return null;
  const install = installed ? null : canPrompt ? 'prompt' : ios ? 'ios' : 'android';
  const notify = push === 'ask';
  return install || notify ? {install, notify} : null;
}

export function installAppCard(doc = document) {
  const win = doc.defaultView, root = doc.documentElement;
  if (!win || root.dataset.crmAppCard !== undefined) return false;
  root.dataset.crmAppCard = '';
  const media = win.matchMedia('(max-width: 850px)');
  let deferred = null;
  // Android (Chrome): trình duyệt báo có thể cài → giữ lại để thẻ có nút "Cài app" (không hiện dải cài của trình duyệt).
  win.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; schedule(); });
  win.addEventListener('appinstalled', () => { deferred = null; schedule(); });

  const store = {
    get() { try { return Number(win.localStorage.getItem(HIDE_KEY)) || 0; } catch { return 0; } },
    set() { try { win.localStorage.setItem(HIDE_KEY, String(Date.now())); } catch { /* chặn lưu trữ */ } },
  };
  const pushState = () => {
    if (!('serviceWorker' in win.navigator) || !('PushManager' in win) || !('Notification' in win)) return 'off';
    return win.Notification.permission === 'default' ? 'ask' : 'off';
  };

  let card = null;
  function build(parts) {
    const box = doc.createElement('section');
    box.className = 'crm-app-card'; box.setAttribute('aria-labelledby', 'crm-app-card-title');
    const rows = [];
    if (parts.install === 'prompt') rows.push('<p>Thêm CRM ra màn hình chính để mở nhanh, toàn màn như app.</p><button type="button" class="btn primary" data-app-install>Cài app</button>');
    else if (parts.install === 'ios') rows.push('<p>Thêm CRM ra màn hình chính: bấm <b>Chia sẻ</b> ở thanh dưới Safari, chọn <b>Thêm vào MH chính</b>, rồi mở CRM từ biểu tượng đó. iPhone chỉ nhận thông báo khi mở theo cách này.</p>');
    else if (parts.install === 'android') rows.push('<p>Thêm CRM ra màn hình chính: bấm <b>⋮</b> của trình duyệt, chọn <b>Thêm vào màn hình chính</b> hoặc <b>Cài đặt ứng dụng</b>.</p>');
    if (parts.notify) rows.push('<p>Bật thông báo để biết ngay khi có việc cần duyệt, đơn mới, tin nhắn.</p><button type="button" class="btn secondary" data-app-push>Bật thông báo</button>');
    box.innerHTML = `<header><h2 id="crm-app-card-title">Dùng CRM như app</h2><button type="button" class="icon-btn" data-app-card-close aria-label="Ẩn thẻ này">×</button></header>${rows.map(r => `<div class="crm-app-card-row">${r}</div>`).join('')}`;
    box.querySelector('[data-app-card-close]').addEventListener('click', () => { store.set(); box.remove(); card = null; });
    box.querySelector('[data-app-install]')?.addEventListener('click', async () => {
      const e = deferred; if (!e) return;
      deferred = null;
      try { e.prompt(); await e.userChoice; } catch { /* người dùng đóng hộp cài */ }
      schedule();
    });
    box.querySelector('[data-app-push]')?.addEventListener('click', () => {
      // Dùng đúng nút sẵn có trong chuông (hỏi quyền ngay trong lần bấm này, rồi đăng ký với máy chủ như cũ).
      doc.querySelector('#staff-bell [data-enable-push]')?.click();
      win.setTimeout(schedule, 1500);
    });
    box.dataset.sig = JSON.stringify(parts);
    return box;
  }

  function sync() {
    const home = doc.querySelector('#view-home');
    const anchor = home?.querySelector(':scope > .home-functions');
    const parts = media.matches && home && !home.hidden && anchor && root.classList.contains('crm-app-frame') && !doc.querySelector('.push-hint')
      ? cardParts({installed: isInstalled(win), ios: isIos(win.navigator), canPrompt: !!deferred, push: pushState(), hiddenAt: store.get()})
      : null;
    if (!parts) { card?.remove(); card = null; return; }
    if (!card || card.dataset.sig !== JSON.stringify(parts)) { card?.remove(); card = build(parts); }
    if (card.previousElementSibling !== anchor) anchor.after(card); // Trang chủ vẽ lại thì thẻ vẫn nằm ngay dưới Nhóm chức năng
  }
  let frame = 0;
  const schedule = () => { if (!frame) frame = win.requestAnimationFrame(() => { frame = 0; sync(); }); };
  win.addEventListener('hashchange', schedule);
  media.addEventListener?.('change', schedule);
  const home = doc.querySelector('#view-home');
  if (home) new win.MutationObserver(recs => { if (recs.some(r => !card || !card.contains(r.target))) schedule(); }).observe(home, {childList: true, attributes: true, attributeFilter: ['hidden']});
  new win.MutationObserver(schedule).observe(doc.body, {childList: true}); // dải gợi ý iPhone (.push-hint) hiện / đóng
  new win.MutationObserver(schedule).observe(root, {attributes: true, attributeFilter: ['class']});
  schedule();
  return true;
}

/**
 * Bước 7b (cách A): cài tệp nền push-sw.js cho mọi máy (trước đây chỉ máy đã bật thông báo), để mất mạng vẫn mở được CRM
 * từ bản vỏ app đã lưu. Tệp nền luôn lấy bản mới từ mạng trước, không lưu dữ liệu API. Cài sau khi trang tải xong để không chậm lúc mở.
 */
export function registerShellWorker(win = window) {
  const sw = win.navigator?.serviceWorker;
  if (!sw || !win.isSecureContext) return false;
  const go = () => {
    sw.register('push-sw.js').then(() => sw.ready).then(reg => {
      // Báo tệp nền các file vỏ app trang này đã tải, để lần mở khi mất mạng có đủ bản lưu.
      const origin = win.location.origin;
      const files = (win.performance?.getEntriesByType?.('resource') || []).map(e => e.name).filter(u => u.startsWith(origin + '/'));
      reg.active?.postMessage({type: 'bn-shell-warm', urls: [win.location.href.split('#')[0], ...new Set(files)]});
    }).catch(() => { /* trình duyệt chặn: chạy như trước */ });
  };
  if (win.document.readyState === 'complete') go(); else win.addEventListener('load', go, {once: true});
  return true;
}
