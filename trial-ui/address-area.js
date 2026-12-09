// Chuẩn hoá địa chỉ giao: nhãn "Phường · khu vực cũ" và hộp chọn phường / xã hiện hành khi CRM đọc sai hoặc chưa đọc được.
// Máy chủ đọc địa chỉ theo danh mục GSO 2025 (src/modules/customers/domain/address-area.ts); lần chọn tay áp cho mọi chứng từ cùng địa chỉ.
const SOURCE = { exact: 'tự đọc', converted: 'đổi từ địa chỉ cũ', manual: 'đã chọn tay' };
export function areaChip(a, address, esc) {
  if (!address) return '';
  if (a?.wardName) return `<button type="button" class="chip small area-chip" data-area-address="${esc(address)}" title="${esc(SOURCE[a.status] || '')} · bấm để sửa">${esc(a.wardName)}${a.area ? ` · ${esc(a.area)}` : ''}</button>`;
  return `<button type="button" class="chip small warn area-chip" data-area-address="${esc(address)}" title="Chọn phường / xã để gom chuyến theo khu vực">⚠ Chưa rõ phường${a?.provinceName ? ` · ${esc(a.provinceName)}` : ''}</button>`;
}
/** Hộp chọn tỉnh → phường / xã (có ô tìm, không dấu). Trả về kết quả đã lưu hoặc null nếu bỏ qua. */
export async function pickAddressArea({ api, esc, toast }, address, current = null) {
  const { provinces } = await api('/address-areas/provinces');
  const dlg = document.createElement('dialog'); dlg.className = 'modal narrow address-area-picker';
  dlg.innerHTML = `<form method="dialog"><div class="modal-head"><h2>Phường / xã giao hàng</h2><button type="button" class="icon-btn" data-close aria-label="Đóng">×</button></div>
   <div class="modal-body"><p class="muted small">${esc(address)}</p>
    <label>Tỉnh / thành<select name="province">${provinces.map(p => `<option value="${esc(p.code)}">${esc(p.name)}</option>`).join('')}</select></label>
    <label>Tìm phường / xã<input name="q" autocomplete="off" placeholder="Gõ tên phường, xã hoặc quận cũ"></label>
    <label>Phường / xã *<select name="ward" size="8" required></select></label></div>
   <div class="modal-foot"><button type="button" class="btn secondary" data-close>Bỏ qua</button><button type="submit" class="btn primary">Lưu</button></div></form>`;
  document.body.append(dlg);
  const f = dlg.querySelector('form'), fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase();
  let wards = [];
  const draw = () => { const q = fold(f.q.value.trim()); f.ward.innerHTML = wards.filter(w => !q || fold(w.name + ' ' + w.area).includes(q)).map(w => `<option value="${esc(w.code)}">${esc(w.name)}${w.area ? ' · ' + esc(w.area) : ''}</option>`).join(''); if (current?.wardCode) f.ward.value = current.wardCode; };
  const load = async () => { f.ward.innerHTML = '<option disabled>Đang tải…</option>'; wards = (await api('/address-areas/wards?province=' + encodeURIComponent(f.province.value))).wards; draw(); };
  f.province.value = provinces.find(p => p.name === current?.provinceName)?.code || '79';
  f.province.onchange = () => load().catch(ex => toast(ex.message, 'err')); f.q.oninput = draw;
  await load();
  return new Promise(resolve => {
    const done = v => { dlg.close(); dlg.remove(); resolve(v); };
    dlg.querySelectorAll('[data-close]').forEach(b => b.onclick = () => done(null)); dlg.oncancel = e => { e.preventDefault(); done(null); };
    f.onsubmit = async e => {
      e.preventDefault(); if (!f.ward.value) { toast('Chọn phường / xã.', 'err'); return; }
      try { done(await api('/address-areas', 'PUT', { address, wardCode: f.ward.value })); } catch (ex) { toast(ex.message, 'err'); }
    };
    dlg.showModal();
  });
}
