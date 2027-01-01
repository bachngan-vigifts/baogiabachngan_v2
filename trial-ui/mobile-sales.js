// Đợt 2 — khung danh sách Bán hàng trên điện thoại (≤ 850px): dải tab trang con, thanh "đã thu" trên thẻ đơn / HĐKT.
// Chỉ đổi cách bày: dùng lại liên kết, nút và sự kiện có sẵn; không gọi API mới, không thêm route.
// Dải tab theo đúng nhóm "Bán hàng" của thanh dưới (mapping #1156): Công nợ thuộc ô Tiền nên không nằm ở đây.
export const SALES_TABS = [
  ['quotes', 'Báo giá'], ['orders', 'Đơn hàng'], ['contracts', 'HĐKT'], ['products', 'Sản phẩm'], ['pos', 'Bán nhanh'],
];
// Trang danh sách có dải tab (Bán nhanh là màn công cụ riêng, chỉ là một tab để chuyển sang).
const LIST_KEYS = new Set(['quotes', 'orders', 'contracts', 'products']);
// Trang danh sách có nút "Bộ lọc" đặt cạnh ô tìm (kể cả Công nợ của ô Tiền).
const FILTER_BESIDE_SEARCH = ['quotes', 'orders', 'contracts', 'receivables'];

/** Trang danh sách Bán hàng của hash (chỉ danh sách, không phải chi tiết / form). */
export function salesListKey(hash) {
  const m = /^#\/([^/?]+)(?:\?|$)/.exec(String(hash || ''));
  return m && LIST_KEYS.has(m[1]) ? m[1] : '';
}

/** Phần trăm đã thu (0–100, làm tròn). Không có số liệu thì trả về null. */
export function paidPercent(paid, balance) {
  const p = Number(paid), b = Number(balance);
  if (!Number.isFinite(p) || !Number.isFinite(b) || p < 0 || b < 0 || p + b <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((p / (p + b)) * 100)));
}

/** Thuộc tính data gắn lên dòng đơn / HĐKT để thẻ điện thoại vẽ thanh đã thu (chuỗi rỗng khi không có số liệu). */
export function paidAttr(receivable, status) {
  if (!receivable || status === 'cancelled') return '';
  const pct = paidPercent(receivable.paid, receivable.balance);
  return pct === null ? '' : ` data-paid-pct="${pct}"`;
}

export function installMobileSales(doc = document) {
  const win = doc.defaultView;
  const media = win.matchMedia('(max-width: 850px)');
  const allowed = key => {
    const link = doc.querySelector(`a.nav[data-nav="${key}"]`);
    return !!link && !link.hidden && !link.closest('[hidden]');
  };

  function tabsFor(view, key) {
    let nav = view.querySelector(':scope > .crm-sales-tabs');
    if (!nav) {
      nav = doc.createElement('nav');
      nav.className = 'crm-sales-tabs';
      nav.setAttribute('aria-label', 'Trang Bán hàng');
      for (const [k, label] of SALES_TABS) {
        const a = doc.createElement('a');
        a.href = '#/' + k; a.dataset.salesTab = k; a.textContent = label;
        nav.append(a);
      }
      view.prepend(nav);
    }
    for (const a of nav.querySelectorAll('a')) {
      const k = a.dataset.salesTab;
      a.hidden = !allowed(k);
      if (k === key) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
    return nav;
  }

  // Nút "Bộ lọc" (do khung lọc chung tạo ở đầu trang) chuyển sang cạnh ô tìm: ô tìm + nút Lọc trên một hàng.
  function filterBesideSearch() {
    if (!media.matches) return;
    for (const key of FILTER_BESIDE_SEARCH) {
      const view = doc.getElementById('view-' + key);
      const trigger = view?.querySelector('.page-head > .crm-filter-trigger');
      const search = view?.querySelector('.search');
      if (!trigger || !search || !search.parentElement) continue;
      search.parentElement.classList.add('crm-search-row');
      search.after(trigger);
    }
  }

  function syncTabs() {
    filterBesideSearch();
    const key = salesListKey(win.location.hash);
    if (!media.matches || !key) return;
    const view = doc.getElementById('view-' + key);
    if (!view) return;
    const nav = tabsFor(view, key);
    // Tab đang mở phải nhìn thấy được (dải cuộn ngang khi màn hẹp).
    const current = nav.querySelector('[aria-current]');
    if (current && nav.scrollWidth > nav.clientWidth) {
      const a = current.offsetLeft, b = a + current.offsetWidth;
      if (a < nav.scrollLeft) nav.scrollLeft = a - 12;
      else if (b > nav.scrollLeft + nav.clientWidth) nav.scrollLeft = b - nav.clientWidth + 12;
    }
  }

  // Thanh đã thu: một ô riêng cuối dòng (máy tính ẩn ô này, bảng không đổi). Chỉ xét dòng vừa thêm (MutationObserver addedNodes).
  const LISTS = ['orders-list', 'contracts-list'];
  function paidBar(row) {
    const pct = row.dataset.paidPct;
    if (pct === undefined || row.querySelector(':scope > .crm-paid-bar')) return;
    const cell = doc.createElement('td');
    cell.className = 'crm-paid-bar';
    cell.setAttribute('role', 'img');
    cell.setAttribute('aria-label', `Đã thu ${pct}%`);
    cell.style.setProperty('--paid', pct + '%');
    cell.append(doc.createElement('i'));
    row.append(cell);
  }
  const listObserver = new win.MutationObserver(records => {
    for (const r of records) for (const n of r.addedNodes) if (n.nodeType === 1 && n.tagName === 'TR') paidBar(n);
  });
  for (const id of LISTS) {
    const list = doc.getElementById(id);
    if (!list) continue;
    listObserver.observe(list, { childList: true });
    for (const row of list.children) paidBar(row);
  }

  win.addEventListener('hashchange', syncTabs);
  media.addEventListener?.('change', syncTabs);
  // Quyền (liên kết thanh bên) nạp sau khi đăng nhập: đồng bộ lại khi trang hiện ra.
  const viewObserver = new win.MutationObserver(syncTabs);
  const headObserver = new win.MutationObserver(filterBesideSearch);
  for (const key of new Set([...LIST_KEYS, ...FILTER_BESIDE_SEARCH])) {
    const view = doc.getElementById('view-' + key);
    if (view) viewObserver.observe(view, { attributes: true, attributeFilter: ['hidden'] });
    // Nút Bộ lọc được khung lọc chung thêm vào đầu trang sau khi trang dựng xong.
    const head = view?.querySelector('.page-head');
    if (head) headObserver.observe(head, { childList: true });
  }
  syncTabs();
}
