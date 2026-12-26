/**
 * Tồn chi tiết theo kho trên trang Sản phẩm: Tồn kho · Đang giao dịch · Đang về · Có thể bán.
 * Bấm số "Đang giao dịch" / "Đang về" để mở danh sách chứng từ liên quan ngay dưới dòng kho.
 * API: GET /products/:sku/stock-detail (src/app/product-stock-detail.ts). DOM dựng bằng textContent.
 */
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = String(text); return n; };
const num = n => n == null ? '—' : Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 3 });
const KIND = { order: 'Đơn hàng', contract: 'HĐKT', quote: 'Báo giá giữ', packing: 'Đóng gói chờ xuất · Đơn', purchase: 'Đặt hàng NCC', transfer: 'Điều chuyển' };
const dmy = iso => iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '';

function docList(docs, empty) {
  if (!docs.length) return el('p', 'muted small', empty);
  const ul = el('ul', 'pd-stock-docs');
  for (const d of docs) {
    const li = el('li'), a = el('a', '', `${KIND[d.kind] || d.kind} ${d.no || ''}`.trim());
    a.href = d.href;
    const who = d.customer || d.party || '';
    const extra = [who, d.date ? 'hẹn ' + dmy(d.date) : '', d.expiresAt ? 'giữ đến ' + dmy(d.expiresAt) : ''].filter(Boolean).join(' · ');
    li.append(a, el('span', 'muted', extra ? ' · ' + extra : ''), el('b', 'pd-stock-doc-qty', num(d.qty)));
    ul.append(li);
  }
  return ul;
}

export async function mountProductStockDetail(host, { api, sku }) {
  host.replaceChildren(el('p', 'muted small', 'Đang tải tồn chi tiết…'));
  let d;
  try { d = await api('/products/' + encodeURIComponent(sku) + '/stock-detail'); }
  catch (e) { host.replaceChildren(el('p', 'error', e.message || 'Không tải được tồn chi tiết.')); return null; }
  const wrap = el('div', 'table-wrap'), table = el('table', 'data-table pd-stock-table'), thead = el('thead'), tr = el('tr'), body = el('tbody');
  for (const [label, cls] of [['Kho', ''], ['Tồn kho', 'num'], ['Đang giao dịch', 'num'], ['Đang về', 'num'], ['Có thể bán', 'num']]) tr.append(el('th', cls, label));
  thead.append(tr); table.append(thead, body); wrap.append(table);
  let openKey = '';
  const rows = [...d.warehouses.map(w => ({ ...w, key: w.id })),
    ...(d.unassigned.heldDocs.length || d.unassigned.incoming > 0 ? [{ key: '_unassigned', name: 'Chưa gắn kho', onHand: null, held: d.unassigned.heldDocs.reduce((n, x) => n + x.qty, 0), incoming: d.unassigned.incoming, sellable: null, heldDocs: d.unassigned.heldDocs, incomingDocs: d.unassigned.incomingDocs, note: 'Giữ chung chưa gắn kho được tính một lần trong tổng khả dụng; mỗi kho riêng chỉ chịu phần kho khác không đủ che. Đơn mua chưa chọn kho nhận.' }] : [])];
  function draw() {
    body.replaceChildren();
    for (const w of rows) {
      const row = el('tr');
      row.append(el('td', '', w.name));
      row.append(el('td', 'num', num(w.onHand)));
      for (const kind of ['held', 'incoming']) {
        const td = el('td', 'num'), value = w[kind], key = w.key + ':' + kind;
        if (value > 0) {
          const b = el('button', 'link-btn' + (openKey === key ? ' is-open' : ''), num(value));
          b.type = 'button'; b.setAttribute('aria-expanded', String(openKey === key));
          b.title = kind === 'held' ? 'Xem đơn / HĐKT / báo giá đang giữ' : 'Xem đơn mua / điều chuyển đang về';
          b.addEventListener('click', () => { openKey = openKey === key ? '' : key; draw(); });
          td.append(b);
        } else td.textContent = num(value);
        row.append(td);
      }
      row.append(el('td', 'num' + (w.sellable != null && w.sellable <= 0 ? ' danger-text' : ''), num(w.sellable)));
      body.append(row);
      if (openKey.startsWith(w.key + ':')) {
        const kind = openKey.slice(w.key.length + 1), detail = el('tr', 'pd-stock-detail'), cell = el('td');
        cell.colSpan = 5;
        cell.append(el('strong', '', kind === 'held' ? 'Hàng đang giao dịch' : 'Hàng đang về'));
        if (w.note) cell.append(el('p', 'muted small', w.note));
        if (kind === 'incoming' && !d.canSeeIncomingDocs) cell.append(el('p', 'muted small', 'Chi tiết đơn mua / điều chuyển chỉ hiện cho người phụ trách mua hàng.'));
        else cell.append(docList(kind === 'held' ? w.heldDocs : w.incomingDocs, kind === 'held'
          ? 'Phần giữ của POS / báo giá dồn về kho này; không có đơn gắn kho cụ thể.' : 'Không có chứng từ.'));
        detail.append(cell); body.append(detail);
      }
    }
    const foot = el('tr', 'pd-stock-total');
    foot.append(el('th', '', 'Tổng khả dụng chung'), el('th', 'num', num(d.totals.onHand)), el('th', 'num', num(d.totals.held)), el('th', 'num', num(d.totals.incoming)), el('th', 'num', num(d.totals.sellable)));
    body.append(foot);
  }
  draw();
  host.replaceChildren(el('p', 'muted small', 'Mỗi kho: có thể bán nếu chỉ xuất từ kho đó. Tổng: số có thể bán đồng thời trong các kho đang xem, tính giữ chung một lần (không cộng các cột khả dụng riêng). Hàng đang về chưa tính vào có thể bán. Bấm số để xem chứng từ.'), wrap);
  return d;
}
