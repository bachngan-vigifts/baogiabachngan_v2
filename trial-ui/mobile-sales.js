// Bước 3 — danh sách Bán hàng trên điện thoại (≤ 850px): ô tìm + Bộ lọc một hàng, thanh "đã thu" trên thẻ đơn / HĐKT.
// Dải tab trang con do khung app (app-frame.js, .crm-group-tabs) vẽ; module này không vẽ tab.
// Chỉ đổi cách bày: dùng lại liên kết, nút và sự kiện có sẵn; không gọi API mới, không thêm route.
// Công nợ thuộc ô Tiền nên không nằm trong bước này.
const LIST_KEYS = new Set(['quotes', 'orders', 'contracts', 'products']);
// Trang danh sách có nút "Bộ lọc" đặt cạnh ô tìm.
const FILTER_BESIDE_SEARCH = ['quotes', 'orders', 'contracts'];

/** Trang danh sách Bán hàng của hash (chỉ danh sách, không phải chi tiết / form; Bán nhanh và Công nợ không tính). */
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

  function sync() { filterBesideSearch(); }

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

  win.addEventListener('hashchange', sync);
  media.addEventListener?.('change', sync);
  // Trang hiện ra sau khi dựng: đồng bộ lại.
  const viewObserver = new win.MutationObserver(sync);
  const headObserver = new win.MutationObserver(filterBesideSearch);
  for (const key of new Set([...LIST_KEYS, ...FILTER_BESIDE_SEARCH])) {
    const view = doc.getElementById('view-' + key);
    if (view) viewObserver.observe(view, { attributes: true, attributeFilter: ['hidden'] });
    // Nút Bộ lọc được khung lọc chung thêm vào đầu trang sau khi trang dựng xong.
    const head = view?.querySelector('.page-head');
    if (head) headObserver.observe(head, { childList: true });
  }
  sync();
}
