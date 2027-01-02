// Service worker nhận Web Push (như public/push-sw.js của web cũ). Nội dung thông báo được máy chủ mã hoá gửi kèm
// (web mới đăng nhập bằng mã phiên trong tab nên service worker không tự gọi API như web cũ).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil((async () => {
  // Bỏ bộ nhớ đệm vỏ app của phiên bản cũ (đổi SHELL_CACHE là xoá sạch bản lưu trên mọi máy ở lần mở sau).
  for (const key of await caches.keys().catch(() => [])) if (key.startsWith('bn-shell-') && key !== SHELL_CACHE) await caches.delete(key).catch(() => {});
  await self.clients.claim();
})()));

// ── Mở CRM khi mất mạng (bước 7b, cách A): chỉ lưu VỎ APP (trang HTML, JS, CSS, icon, font), KHÔNG lưu dữ liệu API.
// Luôn lấy bản mới từ mạng trước (có mạng thì y như không có tệp nền, cài bản mới là dùng ngay);
// chỉ khi mạng lỗi mới trả bản đã lưu của đúng URL đó. Lưu kèm kiểm tra loại nội dung, để không bao giờ trả trang HTML
// thay cho file JS / CSS (lỗi 05/11/2026). Dữ liệu API đi qua máy chủ khác nguồn (Supabase) nên không đi qua đây.
const SHELL_CACHE = 'bn-shell-v1';
const SHELL_MAX = 400; // vỏ app hiện ~200 file; dư chỗ cho một lần đổi phiên bản
const ASSET = /\.(js|css|png|svg|ico|woff2?|ttf|webmanifest)$/i;
const shellKind = (method, url, mode, origin) => {
  if (method !== 'GET') return '';
  let u; try { u = new URL(url); } catch { return ''; }
  if (u.origin !== origin || /^\/(api|functions|rest|auth)\//.test(u.pathname) || /\/push-sw\.js$/.test(u.pathname)) return '';
  if (mode === 'navigate') return 'page';
  return ASSET.test(u.pathname) ? 'asset' : '';
};
/** Chỉ lưu bản trả về đúng loại: trang là HTML; .js là JavaScript; .css là CSS; còn lại không phải HTML. */
const shellTypeOk = (kind, url, type) => {
  const t = String(type || '').toLowerCase(), path = new URL(url).pathname;
  if (kind === 'page') return t.includes('text/html');
  if (/\.js$/i.test(path)) return t.includes('javascript');
  if (/\.css$/i.test(path)) return t.includes('text/css');
  return !t.includes('text/html');
};
async function keep(request, response, kind) {
  try {
    if (!response.ok || response.redirected || response.type !== 'basic' || response.status !== 200) return;
    if (!shellTypeOk(kind, request.url, response.headers.get('content-type'))) return;
    const cache = await caches.open(SHELL_CACHE);
    await cache.put(kind === 'page' ? pageKey(request.url) : request, response);
    const keys = await cache.keys();
    for (const old of keys.slice(0, Math.max(0, keys.length - SHELL_MAX))) await cache.delete(old);
  } catch { /* đầy bộ nhớ / trình duyệt chặn: chạy như không lưu */ }
}
// Trang lưu theo đường dẫn (bỏ ?…), vì "#/…" không gửi lên máy chủ: mở lại app khi mất mạng dùng bản trang đã lưu.
const pageKey = url => { const u = new URL(url); u.search = ''; if (u.pathname.endsWith('/')) u.pathname += 'index.html'; return u.href; };
// Trang vừa mở báo danh sách file nó đã tải (trước khi tệp nền chạy, các file này chưa qua đây): lưu bản chưa có.
// Chỉ nhận URL cùng nguồn và đúng loại vỏ app (shellKind), tối đa 200 file.
async function warm(urls) {
  const cache = await caches.open(SHELL_CACHE).catch(() => null);
  if (!cache || !Array.isArray(urls)) return;
  for (const [i, url] of urls.slice(0, 200).entries()) {
    const kind = shellKind('GET', String(url), i === 0 ? 'navigate' : '', self.location.origin);
    if (!kind) continue;
    const key = kind === 'page' ? pageKey(url) : url;
    if (await cache.match(key)) continue;
    try { const res = await fetch(url, {credentials: 'same-origin'}); await keep(new Request(url), res, kind); } catch { /* mất mạng giữa chừng: lần sau lưu tiếp */ }
  }
}
self.addEventListener('fetch', event => {
  const req = event.request;
  const kind = shellKind(req.method, req.url, req.mode, self.location.origin);
  if (!kind || req.headers.has('range')) return; // để trình duyệt tự xử lý như trước
  event.respondWith((async () => {
    try {
      const res = await fetch(req);
      event.waitUntil(keep(req, res.clone(), kind));
      return res;
    } catch (err) {
      const cache = await caches.open(SHELL_CACHE).catch(() => null);
      const hit = cache && (kind === 'page' ? await cache.match(pageKey(req.url)) : await cache.match(req));
      if (hit) return hit;
      throw err; // chưa từng lưu: lỗi mạng như khi không có tệp nền
    }
  })());
});

// Số đỏ trên icon app khi app đang đóng: trang (alert.js) báo con số đúng mỗi khi mở; mỗi thông báo đẩy cộng thêm 1.
// Lưu trong IndexedDB vì service worker có thể bị tắt giữa hai lần nhận push.
const idb = (mode, fn) => new Promise((resolve, reject) => {
  const open = indexedDB.open('bn-sw', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('kv');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const tx = open.result.transaction('kv', mode), req = fn(tx.objectStore('kv'));
    tx.oncomplete = () => { open.result.close(); resolve(req?.result); };
    tx.onerror = () => { open.result.close(); reject(tx.error); };
  };
});
const getBadge = () => idb('readonly', st => st.get('badge')).then(v => Number(v) || 0).catch(() => 0);
const putBadge = n => idb('readwrite', st => st.put(n, 'badge')).catch(() => {});
async function showBadge(n) { try { if (n > 0) await self.navigator.setAppBadge?.(n); else await self.navigator.clearAppBadge?.(); } catch { /* không hỗ trợ */ } }
self.addEventListener('message', event => {
  if (event.data?.type === 'bn-badge') event.waitUntil(putBadge(Number(event.data.count) || 0));
  if (event.data?.type === 'bn-shell-warm') event.waitUntil(warm(event.data.urls));
});

self.addEventListener('push', event => {
  event.waitUntil((async () => {
    let note = {};
    try { note = event.data ? event.data.json() : {}; } catch { /* nội dung lỗi: dùng tiêu đề mặc định */ }
    // Báo cho các tab đang mở: trang tự làm mới dữ liệu ngay.
    try {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windows) client.postMessage({ type: 'bn-notification', note });
    } catch { /* bỏ qua */ }
    const n = (await getBadge()) + 1;
    await putBadge(n); await showBadge(n);
    await self.registration.showNotification(note.title || 'Có cập nhật mới', {
      body: note.body || 'Mở để xem chi tiết.', tag: note.id || 'bach-ngan', renotify: true, silent: false, vibrate: [120, 60, 120],
      icon: 'icons/icon-192.png', badge: 'icons/badge-96.png', data: { url: note.url || '/', id: note.id || '' },
    });
  })());
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const target = new URL(event.notification.data?.url || '/', self.location.origin);
    const url = target.origin === self.location.origin ? target.href : self.location.origin + '/';
    const windows = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter(c => new URL(c.url).origin === self.location.origin);
    // Trang nhân viên (index.html) và trang khách (customer.html) dùng chung service worker: ưu tiên cửa sổ cùng trang với thông báo,
    // tránh mở thông báo của nhân viên trong tab trang khách (và ngược lại).
    const page = p => (p.replace(/\/+$/, '').split('/').pop() || 'index.html').replace(/\.html$/, '') || 'index';
    const client = windows.find(c => page(new URL(c.url).pathname) === page(target.pathname)) || (page(target.pathname) === 'index' ? windows.find(c => page(new URL(c.url).pathname) !== 'customer') : null);
    if (client) { await client.focus(); return client.navigate(url); }
    return self.clients.openWindow(url);
  })());
});
