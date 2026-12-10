/**
 * XẾP XE – trang #/trips (quyền "Xếp xe"; máy chủ kiểm tra lại).
 * Mọi chuyến là xe thuê đối tác ngoài. Gom điểm giao khách, gửi xưởng in, lấy hàng Minh Long theo ngày + khu vực để thuê ít chuyến nhất.
 * Giao khách chỉ được dời sớm tối đa 2 ngày; dời ngày thì máy chủ báo Sale phụ trách.
 */
const KIND = { delivery: 'Giao khách', workshop_slip: 'Gửi xưởng in', supplier_order: 'Lấy hàng NCC', early_pickup: 'Lấy hàng trước' };
const vnToday = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const ddmm = d => d ? d.slice(8, 10) + '/' + d.slice(5, 7) : '—';
const key = s => s.kind + ':' + s.refId;
const fold = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
/** Nơi lấy hàng: NCC (đơn mua / lấy hàng trước) hoặc xưởng in. Giao khách thì không có. */
const sourceOf = s => s.kind === 'delivery' ? '' : s.title;
const fmtKg = w => w == null ? '' : (Math.round(w * 10) / 10).toLocaleString('vi-VN') + ' kg';

export function initDeliveryTrips({ api, root, toast, esc, money }) {
  const WINDOW = 7; // chỉ xem lịch giao trong ± 7 ngày quanh hôm nay (máy chủ cũng giới hạn như vậy)
  const st = { from: addDays(vnToday(), -WINDOW), to: addDays(vnToday(), WINDOW), data: null, picked: new Set(), busy: false, f: { area: '', kind: '', source: '', q: '' } };
  root.innerHTML = `<div class="page-head"><div><h1>Xếp xe giao / lấy hàng</h1><p class="muted">Chuyến xe thuê đối tác. Gom điểm cùng khu vực, cửa sổ ngày giao nhau để thuê ít chuyến nhất. Chỉ hiện lịch giao / lấy hàng trong ± 7 ngày quanh hôm nay. Giao khách được dời sớm tối đa 2 ngày, không dời trễ.</p></div></div>
    <div class="trips-range"><label class="trips-date"><span>Từ ngày</span><input type="date" data-from></label><label class="trips-date"><span>Đến ngày</span><input type="date" data-to></label><button type="button" class="btn secondary" data-reload>Xem</button><button type="button" class="btn secondary" data-places>Địa chỉ kho</button>
      <span class="trips-sep" aria-hidden="true"></span>
      <label class="trips-date"><span>Khu vực</span><select data-f="area"><option value="">Tất cả khu vực</option></select></label>
      <label class="trips-date"><span>Loại việc</span><select data-f="kind"><option value="">Tất cả</option>${Object.entries(KIND).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
      <label class="trips-date"><span>NCC / xưởng</span><select data-f="source"><option value="">Tất cả</option></select></label>
      <label class="trips-date trips-q"><span>Tìm địa chỉ / khách / mã</span><input type="search" data-f="q" placeholder="vd: Gò Vấp, Lý Thường Kiệt, DH-…"></label>
      <button type="button" class="btn ghost small" data-clear hidden>Bỏ lọc</button></div>
    <div data-suggest></div>
    <div class="trips-board"><section class="card"><div class="row between wrap"><h2>Chưa xếp xe <span class="muted" data-free-count></span></h2><button type="button" class="btn primary" data-new disabled>Lập chuyến từ điểm đã chọn</button></div><div data-free></div></section>
    <section class="card"><h2>Chuyến trong ngày đã chọn</h2><div data-trips></div></section></div>`;
  const $ = s => root.querySelector(s);
  for (const el of [$('[data-from]'), $('[data-to]')]) { el.min = st.from; el.max = st.to; }
  $('[data-from]').value = st.from; $('[data-to]').value = st.to;

  const stopLine = (s, extra = '') => `<div class="trip-stop"><div class="trip-stop-head"><span class="trip-kind">${esc(KIND[s.kind])}</span><b>${esc(s.docNo)}</b>${s.orderNo ? `<span class="muted">${esc(s.orderNo)}</span>` : ''}<span class="trip-date">Hẹn ${ddmm(s.date)}</span>${s.window ? `<span class="muted">chạy được ${ddmm(s.window.from)}–${ddmm(s.window.to)}</span>` : ''}</div>
    <div class="trip-stop-who">${esc(s.title)}${s.phone ? ' · ' + esc(s.phone) : ''}</div><div class="muted trip-stop-addr">${s.kind === 'delivery' ? 'Giao tới: ' : s.kind === 'workshop_slip' ? 'Giao tới xưởng: ' : 'Lấy tại: '}${esc(s.address || '—')}${s.weight != null ? ' · ' + fmtKg(s.weight) : ''}</div>${s.route ? `<div class="trip-route">→ ${esc(s.route)}</div>` : ''}${extra}</div>`;

  /** Danh sách chọn Khu vực / NCC lấy theo dữ liệu đang xem; giữ lựa chọn cũ nếu còn. */
  function fillOptions(stops) {
    const opts = (sel, values, all) => { const cur = st.f[sel.dataset.f]; sel.innerHTML = `<option value="">${all}</option>` + values.map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join('');
      if (cur && !values.includes(cur)) st.f[sel.dataset.f] = ''; sel.value = st.f[sel.dataset.f]; };
    const uniq = a => [...new Set(a.filter(Boolean))].sort((x, y) => x.localeCompare(y, 'vi'));
    opts($('[data-f="area"]'), uniq(stops.map(s => s.area.label)), 'Tất cả khu vực');
    opts($('[data-f="source"]'), uniq(stops.map(sourceOf)), 'Tất cả');
  }
  function render() {
    const d = st.data; if (!d) return;
    fillOptions(d.stops);
    const f = st.f, q = fold(f.q).trim(), free = d.stops.filter(s => (!f.area || s.area.label === f.area) && (!f.kind || s.kind === f.kind) && (!f.source || sourceOf(s) === f.source)
      && (!q || fold([s.address, s.title, s.docNo, s.orderNo, s.phone, s.area.label, s.area.wardName, s.route].join(' ')).includes(q))), groups = new Map();
    for (const s of free) { const g = s.area.label; groups.set(g, [...(groups.get(g) || []), s]); }
    const filtered = free.length !== d.stops.length;
    $('[data-free-count]').textContent = filtered ? `(${free.length}/${d.stops.length} theo bộ lọc)` : `(${free.length})`;
    $('[data-clear]').hidden = !(f.area || f.kind || f.source || f.q);
    $('[data-free]').innerHTML = free.length ? [...groups].sort((a, b) => b[1].length - a[1].length).map(([label, list]) => `<details open class="trip-area"><summary><b>${esc(label)}</b> · ${list.length} điểm</summary>
      ${list.sort((a, b) => a.date.localeCompare(b.date)).map(s => `<label class="trip-pick">${`<input type="checkbox" data-pick="${esc(key(s))}"${st.picked.has(key(s)) ? ' checked' : ''}>`}${stopLine(s)}</label>`).join('')}</details>`).join('')
      : `<p class="muted">${filtered ? 'Không có điểm nào khớp bộ lọc.' : 'Không còn điểm nào chưa xếp trong khoảng ngày này.'}</p>`;
    $('[data-new]').disabled = !st.picked.size;
    const shown = new Set(free.map(key)), sug = d.suggestions.map((g, i) => [g, i]).filter(([g]) => !filtered || g.stops.some(x => shown.has(key(x))));
    $('[data-suggest]').innerHTML = sug.length ? `<section class="card trips-suggest"><h2>Gợi ý gom chuyến</h2>${sug.map(([g, i]) => `<div class="row between wrap"><span><b>${ddmm(g.date)}</b> · ${esc(g.areaLabel)} · ${g.stops.length} điểm</span><button type="button" class="btn secondary small" data-use="${i}">Lập chuyến này</button></div>`).join('')}</section>` : '';
    $('[data-trips]').innerHTML = d.trips.length ? d.trips.map(t => `<article class="trip-card"><div class="trip-card-head"><div class="trip-title"><b>${esc(t.tripNo)}</b><span>${ddmm(t.planDate)}</span><span>${esc(t.partner)}${t.vehicle ? ' · ' + esc(t.vehicle) : ''}</span><b class="trip-cost">${money(t.cost)}</b>${t.status === 'done' ? '<span class="pill ok">Đã chạy</span>' : ''}</div>
      <div class="trip-actions">${t.status === 'planned' ? `<button type="button" class="btn secondary small" data-add="${esc(t.id)}"${st.picked.size ? '' : ' disabled'}>Thêm điểm đã chọn</button><button type="button" class="btn secondary small" data-edit="${esc(t.id)}">Sửa</button>${st.llm && !t.booking?.active ? `<button type="button" class="btn primary small" data-book="${esc(t.id)}">Đặt Lalamove</button>` : ''}` : ''}
      <button type="button" class="btn secondary small" data-print="${esc(t.id)}">In lệnh chuyến</button>${t.status === 'planned' ? `<button type="button" class="btn secondary small" data-done="${esc(t.id)}">Đã chạy xong</button><button type="button" class="btn danger-outline small" data-cancel="${esc(t.id)}">Huỷ chuyến</button>` : ''}</div></div>
      ${t.booking ? bookingBlock(t) : t.driverName || t.driverPhone ? `<div class="muted">Tài xế: ${esc(t.driverName)} ${esc(t.driverPhone)}</div>` : ''}
      <ol>${t.stops.map(s => `<li>${stopLine(s, `<div class="muted">Phần tiền chuyến: ${money(s.costShare)}${s.moved ? ' · <b class="warn">Ngày giao đã bị đổi ngoài bảng xếp xe – kiểm lại</b>' : ''}${s.open ? '' : ' · đã xong / đã đóng'}</div>`)}</li>`).join('')}</ol></article>`).join('')
      : '<p class="muted">Chưa có chuyến.</p>';
  }

  async function load() {
    st.from = $('[data-from]').value || vnToday(); st.to = $('[data-to]').value || st.from;
    try { st.data = await api(`/delivery-trips?from=${st.from}&to=${st.to}`); if (st.data.range) { st.from = st.data.range.from; st.to = st.data.range.to; $('[data-from]').value = st.from; $('[data-to]').value = st.to; } if (st.data.window) for (const el of [$('[data-from]'), $('[data-to]')]) { el.min = st.data.window.from; el.max = st.data.window.to; } const ok = new Set(st.data.stops.map(key)); for (const k of [...st.picked]) if (!ok.has(k)) st.picked.delete(k); render(); }
    catch (e) { toast(e.message, 'err'); }
  }

  const stopsOf = keys => keys.map(k => st.data.stops.find(s => key(s) === k)).filter(Boolean);
  /** Hộp lập / sửa chuyến. `stops` = danh sách điểm theo thứ tự chạy (có thể đổi thứ tự / bỏ bớt). */
  function tripDialog(trip, stops, defDate) {
    const dlg = document.createElement('dialog'); dlg.className = 'modal trip-dialog';
    const list = [...stops];
    const latest = list.reduce((m, s) => !m || s.window.to < m ? s.window.to : m, ''), date = trip?.planDate || defDate || latest || st.from;
    dlg.innerHTML = `<form method="dialog"><div class="modal-head"><h2>${trip ? 'Sửa ' + esc(trip.tripNo) : 'Lập chuyến xe thuê'}</h2><button type="button" class="icon-btn" data-close aria-label="Đóng">×</button></div>
      <div class="modal-body"><div class="form-grid cols-2"><label>Ngày chạy <input type="date" name="planDate" required></label><label>Đối tác xe <input name="partner" list="trip-partners" required maxlength="120" placeholder="Lalamove, xe tải thuê, chành…"><datalist id="trip-partners"></datalist></label>
      <label>Loại xe / biển số <input name="vehicle" maxlength="120"></label><label>Tiền thuê chuyến (đ) <input name="cost" inputmode="numeric" required></label>
      <label>Tài xế <input name="driverName" maxlength="120"></label><label>SĐT tài xế <input name="driverPhone" maxlength="30" inputmode="tel"></label></div>
      <label class="trip-note">Ghi chú <textarea name="note" rows="2" maxlength="1000"></textarea></label>
      <section class="trip-llm" data-llm hidden></section>
      <h3>Thứ tự điểm dừng</h3><ol data-list></ol><p class="muted">Tiền chuyến chia theo cân nặng nếu mọi điểm đều có cân, không thì chia đều; phần của điểm giao khách được ghi vào phí giao.</p></div>
      <div class="modal-foot"><button type="button" class="btn secondary" data-close>Đóng</button><button class="btn primary" value="save">${trip ? 'Lưu chuyến' : 'Lập chuyến'}</button></div></form>`;
    document.body.append(dlg);
    const f = dlg.querySelector('form');
    f.planDate.value = date; f.partner.value = trip?.partner || ''; f.vehicle.value = trip?.vehicle || ''; f.cost.value = trip ? String(trip.cost) : '';
    f.driverName.value = trip?.driverName || ''; f.driverPhone.value = trip?.driverPhone || ''; f.note.value = trip?.note || '';
    api('/shipping-carriers').then(r => { const dl = dlg.querySelector('datalist'); for (const c of r.carriers || []) dl.append(Object.assign(document.createElement('option'), { value: c.name })); }).catch(() => {});
    const llm = llmPanel(dlg.querySelector('[data-llm]'), { getStops: () => list, getPlanDate: () => f.planDate.value,
      onUse: (q, veh) => { f.partner.value = 'Lalamove'; f.vehicle.value = veh.slice(0, 120); f.cost.value = String(q.total); toast('Đã điền đối tác, loại xe và tiền thuê từ Lalamove'); } });
    const draw = () => { dlg.querySelector('[data-list]').innerHTML = list.map((s, i) => `<li>${stopLine(s)}<div class="row gap"><button type="button" class="btn secondary small" data-up="${i}"${i ? '' : ' disabled'} aria-label="Lên trước">↑</button><button type="button" class="btn secondary small" data-down="${i}"${i < list.length - 1 ? '' : ' disabled'} aria-label="Xuống sau">↓</button><button type="button" class="btn danger-outline small" data-drop="${i}">Bỏ khỏi chuyến</button></div></li>`).join(''); };
    draw();
    dlg.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.close !== undefined) { dlg.close(); dlg.remove(); return; }
      const i = Number(b.dataset.up ?? b.dataset.down ?? b.dataset.drop);
      if (b.dataset.up) [list[i - 1], list[i]] = [list[i], list[i - 1]];
      else if (b.dataset.down) [list[i + 1], list[i]] = [list[i], list[i + 1]];
      else if (b.dataset.drop) list.splice(i, 1);
      else return;
      llm.reset('Đã đổi điểm dừng – bấm lấy giá lại.');
      draw();
    });
    f.addEventListener('submit', async e => {
      e.preventDefault(); if (st.busy) return;
      if (!list.length) return toast('Chuyến cần ít nhất một điểm. Muốn bỏ chuyến thì bấm Huỷ chuyến.', 'err');
      const cost = Number(String(f.cost.value).replace(/[^\d]/g, ''));
      const body = { planDate: f.planDate.value, partner: f.partner.value, vehicle: f.vehicle.value, driverName: f.driverName.value, driverPhone: f.driverPhone.value, cost, note: f.note.value, stops: list.map(s => ({ kind: s.kind, refId: s.refId })) };
      st.busy = true;
      try {
        const r = trip ? await api('/delivery-trips/' + trip.id, 'PUT', { ...body, revision: trip.revision }) : await api('/delivery-trips', 'POST', body);
        toast((trip ? 'Đã lưu ' : 'Đã lập ') + r.tripNo); dlg.close(); dlg.remove();
        for (const s of list) st.picked.delete(key(s));
        await load();
      } catch (err) { toast(err.message, 'err'); } finally { st.busy = false; }
    });
    dlg.showModal();
  }

  /**
   * Khối Lalamove dùng chung (giống luồng đặt xe trên trang Lalamove):
   *  1. Lộ trình: điểm lấy hàng (chọn nhanh kho) → từng điểm giao (sửa địa chỉ gửi tài xế, chọn từ gợi ý bản đồ) → điểm về (tuỳ chọn).
   *  2. Kiểm tra lộ trình → hiện giá từng loại xe, chọn xe.  3. Dịch vụ thêm theo loại xe (bốc xếp 1 / 2 chiều…), tự lấy giá lại.
   *  4. (Đặt xe) Giao ngay / hẹn giờ, người gửi, liên hệ từng điểm, ghi chú, POD / SMS / tối ưu tuyến → Đặt xe.
   * opts: getStops() → điểm theo thứ tự; getPlanDate(); onUse(quote, xe) (chế độ báo giá); trip + onBooked (chế độ đặt xe).
   */
  function llmPanel(host, opts) {
    const book = !!opts.trip, ls = (k, v) => { try { if (v === undefined) return localStorage.getItem('trips.' + k) || ''; localStorage.setItem('trips.' + k, v); } catch { return ''; } return ''; };
    host.innerHTML = `<h3>${book ? 'Đặt xe Lalamove' : 'Báo giá Lalamove'} <span class="muted" data-llm-env></span></h3>
      <div class="llm-step"><h4>1. Lộ trình</h4><div class="llm-route" data-route></div>
      <p class="muted" data-no-places hidden>Chưa có địa chỉ kho để chọn nhanh – bấm "Địa chỉ kho" trên đầu trang để nhập.</p>
      ${book ? '<label class="llm-inline llm-opt"><input type="checkbox" data-k="optimize"> Để Lalamove tự sắp thứ tự điểm giao cho rẻ nhất</label>' : ''}
      <button type="button" class="btn secondary" data-check>Kiểm tra lộ trình &amp; xem giá các xe</button>
      <div class="muted" data-route-msg aria-live="polite"></div></div>
      <div class="llm-step"><h4>2. Chọn loại xe</h4><div class="llm-cars" role="radiogroup" aria-label="Loại xe" data-cars></div></div>
      <div class="llm-step" data-specials hidden><h4>3. Dịch vụ thêm</h4><div data-sp></div></div>
      ${book ? `<div class="llm-step"><h4>Thời gian lấy hàng</h4><div class="llm-when"><label class="llm-inline"><input type="radio" name="when-${opts.trip.id}" value="now" data-when checked> Giao ngay</label><label class="llm-inline"><input type="radio" name="when-${opts.trip.id}" value="later" data-when> Hẹn giờ</label><input type="datetime-local" data-k="pickupAt" disabled aria-label="Giờ lấy hàng"></div></div>
      <div class="llm-step"><h4>Người gửi &amp; ghi chú</h4><div class="form-grid cols-2"><label>Tên người gửi <input data-k="senderName" maxlength="100" placeholder="vd Kho VIGIFTS – Anh Nam"></label><label>SĐT người gửi <input data-k="senderPhone" maxlength="30" inputmode="tel"></label></div>
      <label class="trip-note">Ghi chú cho tài xế <input data-k="note" maxlength="300" placeholder="vd hàng dễ vỡ, gọi trước 15 phút"></label>
      <div class="trip-llm-opts"><label><input type="checkbox" data-k="pod" checked> Tài xế chụp ảnh xác nhận giao (POD)</label><label><input type="checkbox" data-k="sms"> Lalamove nhắn SMS link theo dõi cho người nhận</label></div></div>` : ''}
      <div class="llm-total" data-out aria-live="polite"></div>`;
    const $k = k => host.querySelector(`[data-k="${k}"]`), out = host.querySelector('[data-out]'), msg = host.querySelector('[data-route-msg]');
    let quote = null, services = [], places = [], prices = new Map(), routeOk = false, qTimer = 0, seq = 0, mapKind = '';
    const edits = new Map(); // ref → { address, at, name, phone } người dùng đã sửa (giữ khi đổi thứ tự điểm)
    const svcKey = () => host.querySelector('[data-cars] input:checked')?.value || '';
    const svc = () => services.find(x => x.key === svcKey());
    const chosen = () => [...host.querySelectorAll('[data-sp] input:checked')].map(i => i.value).filter(Boolean);
    const vehText = () => [svc()?.name || svcKey(), ...chosen().map(n => svc()?.specials.find(x => x.name === n)?.label || n)].join(' + ');
    const PREC = { exact: ['ok', '✓ Đã định vị'], street: ['warn', '≈ Gần đúng theo tên đường'], area: ['warn', '≈ Gần đúng theo phường'], none: ['bad', '✗ Không tìm thấy – sửa địa chỉ hoặc chọn gợi ý'] };

    // ---- 1. Lộ trình
    function rowsOf() {
      const stops = opts.getStops();
      return [{ ref: 'start', kind: 'start', title: 'Điểm lấy hàng', address: ls('llmStart') },
        ...stops.map(s => ({ ref: key(s), kind: s.kind, title: `${s.title} (${s.docNo})`, phone: s.phone, address: s.address || '', doc: s })),
        { ref: 'end', kind: 'end', title: 'Điểm về cuối (tuỳ chọn)', address: ls('llmEnd') }];
    }
    function drawRoute() {
      const rows = rowsOf();
      host.querySelector('[data-route]').innerHTML = rows.map((r, i) => {
        const e = edits.get(r.ref), mark = r.ref === 'start' ? 'A' : r.ref === 'end' ? '⌂' : String(i);
        return `<div class="llm-pt" data-ref="${esc(r.ref)}"><span class="llm-dot ${r.ref === 'start' ? 'a' : r.ref === 'end' ? 'z' : ''}" aria-hidden="true">${mark}</span>
          <div class="llm-pt-body"><div class="llm-pt-head"><b>${esc(r.title)}</b>${r.doc ? `<span class="muted">${esc(KIND[r.kind])}</span>` : ''}<span class="llm-st" data-st></span></div>
          <div class="llm-addr"><input data-addr maxlength="300" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-label="Địa chỉ ${esc(r.title)}" placeholder="${r.ref === 'start' ? 'Gõ địa chỉ hoặc chọn kho' : r.ref === 'end' ? 'Bỏ trống nếu không quay về' : 'Gõ địa chỉ để hiện gợi ý'}"><ul class="llm-sugg" role="listbox" hidden></ul></div>
          ${r.doc && e?.address != null && e.address !== r.address ? `<div class="muted">Địa chỉ trên chứng từ: ${esc(r.address)} (chỉ đổi địa chỉ gửi tài xế)</div>` : ''}
          ${book && r.doc ? `<div class="llm-contact"><input data-name maxlength="100" aria-label="Tên người nhận" placeholder="Tên người nhận"><input data-phone maxlength="30" inputmode="tel" aria-label="SĐT người nhận" placeholder="SĐT người nhận"></div>` : ''}</div></div>`;
      }).join('');
      for (const r of rows) {
        const row = host.querySelector(`.llm-pt[data-ref="${CSS.escape(r.ref)}"]`), e = edits.get(r.ref) || {}, inp = row.querySelector('[data-addr]');
        inp.value = e.address ?? r.address; inp._at = e.at || null;
        if (row.querySelector('[data-name]')) { row.querySelector('[data-name]').value = e.name ?? r.title; row.querySelector('[data-phone]').value = e.phone ?? (r.phone || ''); }
        addrBox(row, r);
        if (e.prec) setStatus(r.ref, e.prec);
      }
    }
    function setStatus(ref, prec) {
      const el = host.querySelector(`.llm-pt[data-ref="${CSS.escape(ref)}"] [data-st]`); if (!el) return;
      const [cls, text] = PREC[prec] || ['', '']; el.className = 'llm-st ' + cls; el.textContent = text;
      const e = edits.get(ref) || {}; e.prec = prec; edits.set(ref, e);
    }
    /** Ô địa chỉ có danh sách gợi ý: kho (chọn nhanh) + gợi ý bản đồ. Chọn → lưu toạ độ, không phải tìm lại. */
    function addrBox(row, r) {
      const inp = row.querySelector('[data-addr]'), ul = row.querySelector('.llm-sugg');
      let items = [], active = -1, timer = 0;
      const save = () => { const e = edits.get(r.ref) || {}; e.address = inp.value; e.at = inp._at; edits.set(r.ref, e); if (r.ref === 'start') ls('llmStart', inp.value); if (r.ref === 'end') ls('llmEnd', inp.value); };
      const close = () => { ul.hidden = true; inp.setAttribute('aria-expanded', 'false'); active = -1; };
      const show = list => {
        items = list; active = -1;
        ul.innerHTML = list.map((x, i) => `<li role="option" id="sg-${esc(r.ref)}-${i}" data-i="${i}">${x.kho ? '<span class="llm-tag">Kho</span>' : ''}<b>${esc(x.main || x.label)}</b>${x.secondary ? `<small>${esc(x.secondary)}</small>` : ''}</li>`).join('');
        ul.hidden = !list.length; inp.setAttribute('aria-expanded', String(!!list.length));
      };
      const khoFor = q => (r.doc ? [] : places).filter(p => !q || fold(p.address + ' ' + p.name).includes(fold(q))).map(p => ({ kho: true, label: p.address, main: p.name, secondary: p.address }));
      async function pick(x) {
        close(); inp.value = x.label; inp._at = null; save();
        if (x.lat) inp._at = { lat: x.lat, lng: x.lng };
        else if (x.placeId) { try { const d = await api('/delivery-trips/address-place?id=' + encodeURIComponent(x.placeId)); inp._at = { lat: d.lat, lng: d.lng }; } catch (err) { toast(err.message, 'err'); } }
        save(); if (inp._at) setStatus(r.ref, 'exact'); changed(true);
      }
      inp.addEventListener('focus', () => { if (!inp.value.trim()) show(khoFor('')); });
      inp.addEventListener('blur', () => setTimeout(close, 150));
      inp.addEventListener('input', () => {
        inp._at = null; save(); setStatus(r.ref, ''); changed(true); clearTimeout(timer);
        const q = inp.value.trim(), kho = khoFor(q).slice(0, 4); show(kho);
        if (q.length < 3) return;
        timer = setTimeout(async () => {
          try { const d = await api('/delivery-trips/address-suggest?q=' + encodeURIComponent(q)); if (inp.value.trim() === q && document.activeElement === inp) show([...kho, ...d.suggestions]); } catch { /* gợi ý lỗi: vẫn gõ tay được */ }
        }, 300);
      });
      inp.addEventListener('keydown', e => {
        if (ul.hidden || !items.length) return;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); active = (active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; }
        else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); return pick(items[active]); }
        else if (e.key === 'Escape') { e.preventDefault(); return close(); }
        else return;
        ul.querySelectorAll('li').forEach((li, i) => li.classList.toggle('on', i === active));
        inp.setAttribute('aria-activedescendant', active >= 0 ? `sg-${r.ref}-${active}` : '');
      });
      ul.addEventListener('mousedown', e => { const li = e.target.closest('li'); if (li) { e.preventDefault(); pick(items[Number(li.dataset.i)]); } });
      for (const k of ['name', 'phone']) row.querySelector(`[data-${k}]`)?.addEventListener('input', ev => { const x = edits.get(r.ref) || {}; x[k] = ev.target.value; edits.set(r.ref, x); });
    }
    const routeBody = () => {
      const points = {}; let start = '', end = '';
      for (const r of rowsOf()) {
        const row = host.querySelector(`.llm-pt[data-ref="${CSS.escape(r.ref)}"]`); if (!row) continue;
        const inp = row.querySelector('[data-addr]'), v = inp.value.trim(), p = {};
        if (r.ref === 'start') start = v; else if (r.ref === 'end') end = v; else if (v !== r.address.trim()) p.address = v;
        if (inp._at) Object.assign(p, inp._at);
        if (book && r.doc) { const n = row.querySelector('[data-name]').value.trim(), ph = row.querySelector('[data-phone]').value.trim(); if (n && n !== r.title) p.name = n; if (ph !== (r.phone || '')) p.phone = ph; }
        if (Object.keys(p).length) points[r.ref] = p;
      }
      return { start, end, points, planDate: opts.getPlanDate(), stops: opts.getStops().map(s => ({ kind: s.kind, refId: s.refId })),
        ...(book ? { optimize: $k('optimize').checked, pickupNow: host.querySelector('[data-when]:checked')?.value !== 'later', pickupAt: $k('pickupAt').value } : {}) };
    };
    async function checkRoute() {
      if (!opts.getStops().length) return toast('Chuyến chưa có điểm nào.', 'err');
      const btn = host.querySelector('[data-check]'); btn.disabled = true; msg.textContent = 'Đang tìm vị trí từng điểm trên bản đồ…';
      try {
        const d = await api('/delivery-trips/lalamove/locate', 'POST', routeBody());
        for (const p of d.points) {
          setStatus(p.ref, p.precision);
          const inp = host.querySelector(`.llm-pt[data-ref="${CSS.escape(p.ref)}"] [data-addr]`);
          if (inp && p.precision !== 'none' && !inp._at) { inp._at = { lat: p.lat, lng: p.lng }; const e = edits.get(p.ref) || {}; e.address = inp.value; e.at = inp._at; edits.set(p.ref, e); }
        }
        const bad = d.points.filter(p => p.precision === 'none'), rough = d.points.filter(p => p.precision === 'street' || p.precision === 'area');
        routeOk = !bad.length && d.points.length >= 2;
        if (bad.length) { msg.innerHTML = `<span class="err">${bad.length} điểm chưa tìm được vị trí – sửa địa chỉ hoặc chọn từ gợi ý rồi kiểm tra lại.</span>`; return; }
        if (d.points.length < 2) { msg.innerHTML = '<span class="err">Cần ít nhất 2 điểm: nhập điểm lấy hàng (kho).</span>'; return; }
        msg.textContent = (rough.length ? `${rough.length} điểm vị trí gần đúng – nên chọn từ gợi ý cho giá chuẩn. ` : 'Lộ trình đã định vị đủ. ') + 'Đang hỏi giá các loại xe…';
        const pr = await api('/delivery-trips/lalamove/prices', 'POST', routeBody());
        prices = new Map(pr.prices.map(p => [p.serviceType, p])); drawCars();
        msg.textContent = (rough.length ? `${rough.length} điểm vị trí gần đúng – nên chọn từ gợi ý cho giá chuẩn. ` : 'Lộ trình đã định vị đủ. ') + 'Chọn loại xe bên dưới.';
        if (svcKey()) requote();
      } catch (err) { routeOk = false; msg.innerHTML = `<span class="err">${esc(err.message)}</span>`; }
      finally { btn.disabled = false; }
    }
    function changed(route) {
      quote = null; out.innerHTML = '';
      if (route) { routeOk = false; if (prices.size) { prices = new Map(); drawCars(); } msg.textContent = 'Đã đổi lộ trình – bấm "Kiểm tra lộ trình & xem giá các xe".'; }
      else if (routeOk) requote();
    }

    // ---- 2. Xe  3. Dịch vụ thêm
    function drawCars() {
      const cur = svcKey() || ls('llmService');
      host.querySelector('[data-cars]').innerHTML = services.map(x => {
        const p = prices.get(x.key);
        return `<label class="llm-car" title="${esc(x.raw || '')}"><input type="radio" name="car-${host.dataset.uid}" value="${esc(x.key)}"${x.key === cur ? ' checked' : ''}>
          <span class="llm-car-name">${esc(x.name)}</span><span class="llm-car-price">${p ? (p.total != null ? money(p.total) : '<span class="err">Không nhận</span>') : ''}</span>
          <span class="llm-car-desc">${esc(x.description || '')}${p?.distanceKm != null ? ' · ' + p.distanceKm + ' km' : ''}${p?.error ? ' · ' + esc(p.error) : ''}</span></label>`;
      }).join('');
    }
    const PARENT = { LOADING: 'Bốc xếp', DOOR_TO_DOOR: 'Giao tận cửa', INSURANCE: 'Bảo hiểm' };
    function drawSpecials() {
      const sp = svc()?.specials || [], groups = new Map();
      for (const x of sp) { const g = x.parent && x.max === 1 ? x.parent : '_' + x.name; groups.set(g, [...(groups.get(g) || []), x]); }
      host.querySelector('[data-specials]').hidden = !sp.length;
      host.querySelector('[data-sp]').innerHTML = [...groups].map(([g, list]) => g.startsWith('_')
        ? `<label class="llm-sp" title="${esc(list[0].description)}"><input type="checkbox" value="${esc(list[0].name)}"> <span>${esc(list[0].label)}</span></label>`
        : `<fieldset class="llm-sp-group"><legend>${esc(PARENT[g] || list[0].label.replace(/\s*\d.*$/, '') || g)}</legend><label class="llm-sp"><input type="radio" name="sp-${host.dataset.uid}-${esc(g)}" value="" checked> <span>Không cần</span></label>
          ${list.map(x => `<label class="llm-sp" title="${esc(x.description)}"><input type="radio" name="sp-${host.dataset.uid}-${esc(g)}" value="${esc(x.name)}"> <span>${esc(x.label)}</span></label>`).join('')}</fieldset>`).join('');
    }
    host.dataset.uid = Math.random().toString(36).slice(2, 8);
    host.querySelector('[data-cars]').addEventListener('change', () => { ls('llmService', svcKey()); drawSpecials(); changed(false); });
    host.querySelector('[data-sp]').addEventListener('change', () => changed(false));
    $k('optimize')?.addEventListener('change', () => changed(true));
    host.querySelectorAll('[data-when]').forEach(r => r.addEventListener('change', () => { $k('pickupAt').disabled = host.querySelector('[data-when]:checked').value !== 'later'; if (!$k('pickupAt').disabled && !$k('pickupAt').value) $k('pickupAt').value = new Date(Date.now() + 7 * 3600_000 + 3600_000).toISOString().slice(0, 16); changed(false); }));
    $k('pickupAt')?.addEventListener('change', () => changed(false));

    // ---- Giá chi tiết + đặt xe
    const body = () => ({ ...routeBody(), serviceType: svcKey(), specialRequests: chosen(),
      ...(book ? { sender: { name: $k('senderName').value, phone: $k('senderPhone').value }, note: $k('note').value, pod: $k('pod').checked, sms: $k('sms').checked } : {}) });
    function requote() { clearTimeout(qTimer); qTimer = setTimeout(getQuote, 250); }
    async function getQuote() {
      if (!routeOk || !svcKey()) return;
      const my = ++seq; out.innerHTML = '<p class="muted">Đang lấy giá…</p>';
      try {
        if (book) { ls('senderName', $k('senderName').value); ls('senderPhone', $k('senderPhone').value); }
        const q = await api('/delivery-trips/lalamove/quote', 'POST', body()); if (my !== seq) return;
        quote = q;
        out.innerHTML = `<div class="llm-total-row"><div><div class="trip-llm-price"><b>${money(q.total)}</b>${q.distanceKm != null ? ` · ${q.distanceKm} km` : ''}</div><div class="muted">${esc(vehText())}${q.scheduleAt ? ' · hẹn lấy ' + esc(new Date(q.scheduleAt).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })) : book ? ' · giao ngay' : ''}</div>
          ${Object.keys(q.breakdown || {}).length ? `<div class="muted">${Object.entries(q.breakdown).map(([k, v]) => esc(BREAK[k] || k) + ': ' + money(v)).join(' · ')}</div>` : ''}
          ${q.env === 'sandbox' ? '<div class="muted">Key thử nghiệm (sandbox): giá chỉ để kiểm tra.</div>' : ''}</div>
          ${book ? `<button type="button" class="btn primary" data-book>Đặt xe ${money(q.total)}</button>` : '<button type="button" class="btn secondary" data-use>Dùng giá này cho chuyến</button>'}</div>`;
      } catch (err) { if (my === seq) { quote = null; out.innerHTML = `<p class="err">${esc(err.message)}</p>`; } }
    }
    async function placeOrder(btn) {
      if (!quote) return;
      if (!confirm(`Đặt xe Lalamove ${money(quote.total)} cho chuyến ${opts.trip.tripNo}?${quote.env === 'sandbox' ? ' (thử nghiệm)' : ' Lalamove sẽ trừ tiền ví khi tài xế nhận đơn.'}`)) return;
      btn.disabled = true; out.insertAdjacentHTML('beforeend', '<p class="muted" data-wait>Đang đặt xe…</p>');
      try { const r = await api('/delivery-trips/' + opts.trip.id + '/lalamove/book', 'POST', { ...body(), expectedTotal: quote.total }); opts.onBooked?.(r); }
      catch (err) { host.querySelector('[data-wait]')?.remove(); out.insertAdjacentHTML('beforeend', `<p class="err">${esc(err.message)}</p>`); if (/vừa đổi/.test(err.message)) requote(); }
      finally { btn.disabled = false; }
    }
    host.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.check !== undefined) { e.stopPropagation(); return checkRoute(); }
      if (b.dataset.use !== undefined && quote) { e.stopPropagation(); return opts.onUse?.(quote, vehText()); }
      if (b.dataset.book !== undefined) { e.stopPropagation(); return placeOrder(b); }
    });

    if (book) { $k('senderName').value = ls('senderName'); $k('senderPhone').value = ls('senderPhone'); }
    api('/delivery-trips/lalamove').then(r => {
      if (!r.enabled || !r.services.length) return;
      host.hidden = false; mapKind = r.map;
      host.querySelector('[data-llm-env]').textContent = (r.env === 'sandbox' ? '(thử nghiệm – không gọi xe thật, không mất tiền)' : '') + (r.map === 'osm' ? ' · bản đồ OpenStreetMap (thiếu nhiều địa chỉ VN – nên bật Goong)' : '');
      services = r.services; drawCars();
      if (!svcKey() && services[0]) host.querySelector('[data-cars] input').checked = true;
      drawSpecials();
    }).catch(() => {});
    api('/delivery-trips/places').then(r => { places = (r.places || []).filter(p => p.address); host.querySelector('[data-no-places]').hidden = places.length > 0; }).catch(() => {});
    drawRoute();
    return { reset: () => { drawRoute(); changed(true); } };
  }
  const BREAK = { base: 'Cước cơ bản', extraMileage: 'Phụ phí km', surcharge: 'Phụ phí', specialRequests: 'Dịch vụ thêm', priorityFee: 'Tip', multiStopSurcharge: 'Phụ phí nhiều điểm', vat: 'VAT', minimumSurcharge: 'Phụ phí tối thiểu', totalBeforeOptimization: 'Trước tối ưu', totalExcludePriorityFee: 'Chưa gồm tip', coupon: 'Mã giảm giá' };

  /** Hộp đặt xe Lalamove cho chuyến đã lưu. */
  function bookDialog(t) {
    const dlg = document.createElement('dialog'); dlg.className = 'modal trip-dialog llm-dialog';
    dlg.innerHTML = `<div class="modal-head"><h2>Đặt Lalamove – ${esc(t.tripNo)}</h2><button type="button" class="icon-btn" data-close aria-label="Đóng">×</button></div>
      <div class="modal-body"><section class="trip-llm" data-llm hidden></section><p class="muted" data-off>Đang tải Lalamove…</p></div>
      <div class="modal-foot"><button type="button" class="btn secondary" data-close>Đóng</button></div>`;
    document.body.append(dlg);
    const host = dlg.querySelector('[data-llm]');
    llmPanel(host, { trip: t, getStops: () => t.stops, getPlanDate: () => t.planDate, onBooked: async r => {
      dlg.close(); dlg.remove();
      toast('Đã đặt Lalamove ' + money(r.booking.total) + (r.booking.total !== r.tripCost ? ' – tiền chuyến đang ghi ' + money(r.tripCost) + ', bấm Sửa để cập nhật nếu cần' : ''));
      await load();
    } });
    new MutationObserver(() => { dlg.querySelector('[data-off]').hidden = !host.hidden; }).observe(host, { attributes: true });
    setTimeout(() => { if (host.hidden) dlg.querySelector('[data-off]').textContent = 'Chưa bật Lalamove (thiếu key trên máy chủ) hoặc không tải được danh sách xe.'; }, 8000);
    dlg.addEventListener('click', e => { if (e.target.closest('[data-close]')) { dlg.close(); dlg.remove(); } });
    dlg.showModal();
  }

  /** Khối theo dõi đơn Lalamove trên thẻ chuyến. */
  function bookingBlock(t) {
    const b = t.booking; if (!b) return '';
    const tone = b.status === 'COMPLETED' ? 'ok' : b.active ? 'info' : 'muted';
    return `<div class="trip-booking" data-booking="${esc(t.id)}"><div class="row gap wrap"><b>Lalamove${b.env === 'sandbox' ? ' (thử nghiệm)' : ''}</b><span class="pill ${tone}">${esc(b.statusLabel)}</span>
      <span>${money(b.total)}${b.priorityFee ? ' (gồm tip ' + money(b.priorityFee) + ')' : ''}${b.distanceKm != null ? ' · ' + b.distanceKm + ' km' : ''}</span><span class="muted">${esc(b.vehicle)}</span></div>
      ${b.driver ? `<div>Tài xế: <b>${esc(b.driver.name)}</b>${b.driver.phone ? ` · <a href="tel:${esc(b.driver.phone)}">${esc(b.driver.phone)}</a>` : ''}${b.driver.plate ? ' · Biển số <b>' + esc(b.driver.plate) + '</b>' : ''}</div>` : ''}
      ${b.scheduleAt ? `<div class="muted">Hẹn lấy hàng: ${esc(new Date(b.scheduleAt).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' }))}</div>` : ''}
      ${b.active && b.total !== t.cost ? `<div class="warn">Tiền chuyến đang ghi ${money(t.cost)} khác giá Lalamove ${money(b.total)} – bấm Sửa để cập nhật nếu cần.</div>` : ''}
      ${b.cancelReason ? `<div class="muted">Lý do huỷ: ${esc(b.cancelReason)}</div>` : ''}
      <div class="row gap wrap">${b.shareLink ? `<a class="btn secondary small" href="${esc(b.shareLink)}" target="_blank" rel="noopener">Xem bản đồ theo dõi</a><button type="button" class="btn secondary small" data-copy="${esc(b.shareLink)}">Chép link gửi khách</button>` : ''}
      ${b.active ? `<button type="button" class="btn secondary small" data-refresh="${esc(t.id)}">Cập nhật</button>${b.status === 'ASSIGNING_DRIVER' ? `<button type="button" class="btn secondary small" data-tip="${esc(t.id)}">Thêm tip</button>` : ''}<button type="button" class="btn danger-outline small" data-llm-cancel="${esc(t.id)}">Huỷ đơn Lalamove</button>` : ''}</div></div>`;
  }

  /** Nhập địa chỉ từng kho một lần – dùng để chọn nhanh điểm xuất phát / điểm về và hiện "Chở về: kho – địa chỉ". */
  async function placesDialog() {
    let r; try { r = await api('/delivery-trips/places'); } catch (e) { return toast(e.message, 'err'); }
    const dlg = document.createElement('dialog'); dlg.className = 'modal trip-dialog';
    dlg.innerHTML = `<form method="dialog"><div class="modal-head"><h2>Địa chỉ kho</h2><button type="button" class="icon-btn" data-close aria-label="Đóng">×</button></div>
      <div class="modal-body"><p class="muted">Ghi đủ số nhà, đường, phường, tỉnh để Lalamove tìm đúng vị trí. Nhân viên chọn nhanh ở ô "Điểm xuất phát" / "Điểm về".</p>
      <div class="trip-places">${(r.places || []).map(p => `<label>${esc(p.name)}<input data-id="${esc(p.id)}" maxlength="300" placeholder="Chưa nhập địa chỉ"></label>`).join('') || '<p class="muted">Chưa có kho nào.</p>'}</div></div>
      <div class="modal-foot"><button type="button" class="btn secondary" data-close>Đóng</button><button class="btn primary">Lưu địa chỉ</button></div></form>`;
    document.body.append(dlg);
    for (const p of r.places || []) dlg.querySelector(`input[data-id="${CSS.escape(p.id)}"]`).value = p.address || '';
    dlg.addEventListener('click', e => { if (e.target.closest('[data-close]')) { dlg.close(); dlg.remove(); } });
    dlg.querySelector('form').addEventListener('submit', async e => {
      e.preventDefault();
      const places = [...dlg.querySelectorAll('input[data-id]')].map(i => ({ id: i.dataset.id, address: i.value }));
      try { const x = await api('/delivery-trips/places', 'PUT', { places }); toast(x.changed ? `Đã lưu ${x.changed} địa chỉ kho` : 'Không có gì thay đổi'); dlg.close(); dlg.remove(); await load(); }
      catch (err) { toast(err.message, 'err'); }
    });
    dlg.showModal();
  }

  function printTrip(t) {
    const rows = t.stops.map((s, i) => `<tr><td>${i + 1}</td><td>${esc(KIND[s.kind])}<br>${esc(s.docNo)}${s.orderNo ? '<br>' + esc(s.orderNo) : ''}</td><td>${esc(s.title)}<br>${esc(s.phone)}</td><td>${esc(s.address)}${s.route ? '<br><b>' + esc(s.route) + '</b>' : ''}</td><td>${s.weight != null ? fmtKg(s.weight) : ''}</td><td></td></tr>`).join('');
    const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${esc(t.tripNo)}</title><style>@page{size:A4;margin:12mm}body{font:12px Arial,sans-serif}h1{font-size:18px;text-align:center}table{border-collapse:collapse;width:100%}th,td{border:1px solid #777;padding:5px;vertical-align:top;text-align:left}tr{break-inside:avoid}.sig{display:flex;justify-content:space-around;margin-top:28px;height:90px}</style></head><body>
      <b>BÁCH NGÂN</b><h1>LỆNH CHUYẾN ${esc(t.tripNo)}</h1><p>Ngày chạy: <b>${ddmm(t.planDate)}</b> · Đối tác: <b>${esc(t.partner)}</b> ${esc(t.vehicle)} · Tài xế: ${esc(t.driverName)} ${esc(t.driverPhone)}</p>
      <table><thead><tr><th>#</th><th>Việc</th><th>Người nhận / NCC</th><th>Địa chỉ</th><th>Cân</th><th>Ký nhận</th></tr></thead><tbody>${rows}</tbody></table>${t.note ? `<p>Ghi chú: ${esc(t.note)}</p>` : ''}
      <div class="sig"><div><b>Người xếp chuyến</b></div><div><b>Tài xế</b></div></div></body></html>`;
    const frame = document.createElement('iframe'); frame.title = 'Bản in ' + t.tripNo; frame.style.cssText = 'position:fixed;width:1px;height:1px;left:-10000px;border:0';
    frame.onload = () => { const w = frame.contentWindow; w.addEventListener('afterprint', () => frame.remove(), { once: true }); w.focus(); w.print(); };
    frame.srcdoc = html; document.body.append(frame); setTimeout(() => frame.remove(), 300000);
  }

  root.addEventListener('input', e => { const k = e.target.dataset?.f; if (k !== 'q') return; st.f.q = e.target.value; render(); });
  root.addEventListener('change', e => {
    const fk = e.target.dataset?.f; if (fk && fk !== 'q') { st.f[fk] = e.target.value; return render(); }
    const k = e.target.dataset?.pick; if (k === undefined) return;
    if (e.target.checked) st.picked.add(k); else st.picked.delete(k);
    $('[data-new]').disabled = !st.picked.size; root.querySelectorAll('[data-add]').forEach(b => { b.disabled = !st.picked.size; });
  });
  root.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b || !st.data) { if (b?.dataset.reload !== undefined) load(); return; }
    const trip = id => st.data.trips.find(t => t.id === id);
    if (b.dataset.reload !== undefined) return load();
    if (b.dataset.places !== undefined) return placesDialog();
    if (b.dataset.clear !== undefined) { st.f = { area: '', kind: '', source: '', q: '' }; $('[data-f="q"]').value = ''; $('[data-f="kind"]').value = ''; return render(); }
    if (b.dataset.new !== undefined) return tripDialog(null, stopsOf([...st.picked]));
    if (b.dataset.use) { const g = st.data.suggestions[Number(b.dataset.use)]; return tripDialog(null, stopsOf(g.stops.map(key)), g.date); }
    if (b.dataset.edit) return tripDialog(trip(b.dataset.edit), trip(b.dataset.edit).stops);
    if (b.dataset.add) { const t = trip(b.dataset.add); return tripDialog(t, [...t.stops, ...stopsOf([...st.picked])]); }
    if (b.dataset.print) return printTrip(trip(b.dataset.print));
    if (b.dataset.book) return bookDialog(trip(b.dataset.book));
    if (b.dataset.copy) { try { await navigator.clipboard.writeText(b.dataset.copy); toast('Đã chép link theo dõi – dán gửi khách qua Zalo / SMS'); } catch { prompt('Chép link theo dõi:', b.dataset.copy); } return; }
    if (b.dataset.refresh) { try { await api('/delivery-trips/' + b.dataset.refresh + '/lalamove/refresh', 'POST', {}); await load(); } catch (err) { toast(err.message, 'err'); } return; }
    if (b.dataset.tip) {
      const v = Number(String(prompt('Thêm tip cho tài xế (đ) để tìm xe nhanh hơn:', '20000') || '').replace(/[^\d]/g, '')); if (!v) return;
      try { await api('/delivery-trips/' + b.dataset.tip + '/lalamove/tip', 'POST', { amount: v }); toast('Đã thêm tip ' + money(v)); await load(); } catch (err) { toast(err.message, 'err'); } return;
    }
    if (b.dataset.llmCancel) {
      const reason = prompt('Lý do huỷ đơn Lalamove? (chuyến vẫn giữ, có thể đặt lại)'); if (!reason?.trim()) return;
      try { await api('/delivery-trips/' + b.dataset.llmCancel + '/lalamove/cancel', 'POST', { reason }); toast('Đã huỷ đơn Lalamove'); await load(); } catch (err) { toast(err.message, 'err'); } return;
    }
    if (b.dataset.done || b.dataset.cancel) {
      const id = b.dataset.done || b.dataset.cancel, cancel = !!b.dataset.cancel;
      const reason = cancel ? prompt('Lý do huỷ chuyến? Các chuyến giao chưa giao sẽ trả về ngày hẹn cũ.') : '';
      if (cancel && !reason?.trim()) return;
      if (!cancel && !confirm('Đánh dấu chuyến đã chạy xong? Từng điểm giao khách vẫn xác nhận "Đã giao" ở Lịch giao hàng.')) return;
      try { await api('/delivery-trips/' + id + '/status', 'POST', { status: cancel ? 'cancelled' : 'done', reason: reason || '' }); toast(cancel ? 'Đã huỷ chuyến' : 'Đã ghi chuyến chạy xong'); await load(); }
      catch (err) { toast(err.message, 'err'); }
    }
  });
  $('[data-from]').addEventListener('change', () => { if ($('[data-to]').value < $('[data-from]').value) $('[data-to]').value = $('[data-from]').value; });
  // Lalamove bật chưa (để hiện nút "Đặt Lalamove"); đơn đang chạy tự cập nhật mỗi 30 giây khi trang đang mở.
  api('/delivery-trips/lalamove').then(r => { st.llm = !!r.enabled; render(); }).catch(() => {});
  setInterval(async () => {
    if (root.hidden || root.closest('[hidden]') || document.hidden || !st.data) return;
    const live = st.data.trips.filter(t => t.booking?.active);
    if (!live.length) return;
    for (const t of live) { try { await api('/delivery-trips/' + t.id + '/lalamove/refresh', 'POST', {}); } catch { /* lần sau thử lại */ } }
    await load();
  }, 30_000);
  return { show: load };
}
