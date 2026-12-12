/**
 * XẾP XE – trang #/trips (quyền "Xếp xe"; máy chủ kiểm tra lại).
 * Mọi chuyến là xe thuê đối tác ngoài. Gom điểm giao khách, gửi xưởng in, lấy hàng Minh Long theo ngày + khu vực để thuê ít chuyến nhất.
 * Giao khách chỉ được dời sớm tối đa 2 ngày; dời ngày thì máy chủ báo Sale phụ trách.
 */
import { openLalamove } from './lalamove-book.js';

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
    <section class="card"><h2>Yêu cầu Lalamove</h2><p class="muted">Yêu cầu thử nghiệm và chưa xác nhận tách khỏi chuyến thật. Không đặt lại khi chưa rõ kết quả.</p><div data-intents></div></section><div data-suggest></div>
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
    // API maps early_pickup.date directly from the request's pickupDate.
    // Prioritize after filtering, once per point, independently of area size.
    const today = vnToday(), nearFrom = addDays(today, -3), nearTo = addDays(today, 3), priority = [];
    for (const s of free) {
      if (s.kind === 'early_pickup' && s.date && s.date >= nearFrom && s.date <= nearTo) priority.push(s);
      else { const g = s.area.label; groups.set(g, [...(groups.get(g) || []), s]); }
    }
    const filtered = free.length !== d.stops.length;
    $('[data-free-count]').textContent = filtered ? `(${free.length}/${d.stops.length} theo bộ lọc)` : `(${free.length})`;
    $('[data-clear]').hidden = !(f.area || f.kind || f.source || f.q);
    const group = (label, list, urgent = false) => `<details open class="trip-area"${urgent ? ' data-priority' : ''}><summary><b>${esc(label)}</b> · ${list.length} điểm</summary>
      ${list.sort((a, b) => (a.date || '').localeCompare(b.date || '')).map(s => `<label class="trip-pick"><input type="checkbox" data-pick="${esc(key(s))}"${st.picked.has(key(s)) ? ' checked' : ''}>${stopLine(s)}</label>`).join('')}</details>`;
    $('[data-free]').innerHTML = free.length ?
      (priority.length ? group(`Ưu tiên lấy hàng trước · Hẹn ${ddmm(nearFrom)}–${ddmm(nearTo)}`, priority, true) : '') +
      [...groups].sort((a, b) => b[1].length - a[1].length).map(([label, list]) => group(label, list)).join('')
      : `<p class="muted">${filtered ? 'Không có điểm nào khớp bộ lọc.' : 'Không còn điểm nào chưa xếp trong khoảng ngày này.'}</p>`;
    $('[data-new]').disabled = !st.picked.size;
    const shown = new Set(free.map(key)), sug = d.suggestions.map((g, i) => [g, i]).filter(([g]) => !filtered || g.stops.some(x => shown.has(key(x))));
    $('[data-suggest]').innerHTML = sug.length ? `<section class="card trips-suggest"><h2>Gợi ý gom chuyến</h2>${sug.map(([g, i]) => `<div class="row between wrap"><span><b>${ddmm(g.date)}</b> · ${esc(g.areaLabel)} · ${g.stops.length} điểm</span><button type="button" class="btn secondary small" data-use="${i}">Lập chuyến này</button></div>`).join('')}</section>` : '';
    $('[data-trips]').innerHTML = d.trips.length ? d.trips.map(t => `<article class="trip-card"><div class="trip-card-head"><div class="trip-title"><b>${esc(t.tripNo)}</b><span>${ddmm(t.planDate)}</span><span>${esc(t.partner)}${t.vehicle ? ' · ' + esc(t.vehicle) : ''}</span><b class="trip-cost">${money(t.cost)}</b>${t.status === 'done' ? '<span class="pill ok">Đã chạy</span>' : ''}</div>
      <div class="trip-actions">${t.status === 'planned' ? `<button type="button" class="btn secondary small" data-add="${esc(t.id)}"${st.picked.size ? '' : ' disabled'}>Thêm điểm đã chọn</button><button type="button" class="btn secondary small" data-edit="${esc(t.id)}">Sửa</button>${st.llm && st.llmEnv === 'production' && !t.booking?.active ? `<button type="button" class="btn primary small" data-book="${esc(t.id)}">Đặt Lalamove</button>` : ''}` : ''}
      <button type="button" class="btn secondary small" data-print="${esc(t.id)}">In lệnh chuyến</button>${t.status === 'planned' ? `<button type="button" class="btn secondary small" data-done="${esc(t.id)}">Đã chạy xong</button><button type="button" class="btn danger-outline small" data-cancel="${esc(t.id)}">Huỷ chuyến</button>` : ''}</div></div>
      ${t.booking ? bookingBlock(t) : t.driverName || t.driverPhone ? `<div class="muted">Tài xế: ${esc(t.driverName)} ${esc(t.driverPhone)}</div>` : ''}
      <ol>${t.stops.map(s => `<li>${stopLine(s, `<div class="muted">Phần tiền chuyến: ${money(s.costShare)}${s.moved ? ' · <b class="warn">Ngày giao đã bị đổi ngoài bảng xếp xe – kiểm lại</b>' : ''}${s.open ? '' : ' · đã xong / đã đóng'}</div>`)}</li>`).join('')}</ol></article>`).join('')
      : '<p class="muted">Chưa có chuyến.</p>';
  }

  async function load() {
    st.from = $('[data-from]').value || vnToday(); st.to = $('[data-to]').value || st.from;
    try { st.data = await api(`/delivery-trips?from=${st.from}&to=${st.to}`); if (st.data.range) { st.from = st.data.range.from; st.to = st.data.range.to; $('[data-from]').value = st.from; $('[data-to]').value = st.to; } if (st.data.window) for (const el of [$('[data-from]'), $('[data-to]')]) { el.min = st.data.window.from; el.max = st.data.window.to; } await loadIntents(); const ok = new Set(st.data.stops.map(key)); for (const k of [...st.picked]) if (!ok.has(k)) st.picked.delete(k); render(); }
    catch (e) { toast(e.message, 'err'); }
  }


  async function loadIntents() {
    const {intents=[]} = await api('/delivery-trips/lalamove/intents');
    const labels={prepared:'Chưa gửi',pending:'Đang chờ kết quả',unknown:'Chưa rõ kết quả — không đặt lại',rejected:'Nhà xe từ chối',confirmed:'Nhà xe đã xác nhận',applied:'Đã tạo chuyến thật'};
    $('[data-intents]').innerHTML=intents.length?intents.map(i=>`<div class="trip-booking"><b>${i.env==='sandbox'?'Thử nghiệm':'Đặt thật'} · ${esc(i.state==='confirmed'&&i.env==='production'?'Nhà xe xác nhận · chưa tạo chuyến':labels[i.state]||i.state)}</b><div>Mã yêu cầu: ${esc(i.id)}</div>${i.quotationId?`<div>Mã báo giá Lalamove: ${esc(i.quotationId)}</div>`:''}${i.booking?.orderId?`<div>Mã Lalamove: ${esc(i.booking.orderId)}</div>`:''}${i.tripNo?`<div>Chuyến: ${esc(i.tripNo)}</div>`:''}<p>${esc(i.guidance||'')}</p><button type="button" class="btn secondary small" data-intent-refresh="${esc(i.id)}">Tra cứu kết quả</button>${i.booking?.shareLink?` <a href="${esc(i.booking.shareLink)}" target="_blank" rel="noopener">Theo dõi Lalamove</a>`:''}</div>`).join(''):'<p class="muted">Chưa có yêu cầu.</p>';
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
      ${st.llm ? '<div class="trip-llm"><button type="button" class="btn secondary" data-llm-open>Xem giá &amp; đặt xe Lalamove</button><span class="muted"> Chọn xe, nhập liên hệ và xác nhận đặt ngay trong CRM. Chỉ tạo chuyến và ghi phí sau khi nhà xe xác nhận đặt thật. Thử nghiệm không đổi lịch giao hoặc phí.</span></div>' : ''}
      <h3>Thứ tự điểm dừng</h3><ol data-list></ol><p class="muted">Tiền chuyến chia theo cân nặng nếu mọi điểm đều có cân, không thì chia đều; phần của điểm giao khách được ghi vào phí giao.</p></div>
      <div class="modal-foot"><button type="button" class="btn secondary" data-close>Đóng</button><button class="btn primary" value="save">${trip ? 'Lưu chuyến' : 'Lập chuyến'}</button></div></form>`;
    document.body.append(dlg);
    const f = dlg.querySelector('form');
    f.planDate.value = date; f.partner.value = trip?.partner || ''; f.vehicle.value = trip?.vehicle || ''; f.cost.value = trip ? String(trip.cost) : '';
    f.driverName.value = trip?.driverName || ''; f.driverPhone.value = trip?.driverPhone || ''; f.note.value = trip?.note || '';
    api('/shipping-carriers').then(r => { const dl = dlg.querySelector('datalist'); for (const c of r.carriers || []) dl.append(Object.assign(document.createElement('option'), { value: c.name })); }).catch(() => {});
    dlg.querySelector('[data-llm-open]')?.addEventListener('click', () => {
      if (!list.length) return toast('Chuyến chưa có điểm nào.', 'err');
      if (trip) return toast('Lưu thay đổi chuyến, sau đó chọn Đặt Lalamove trên thẻ chuyến.', 'err');
      const operationId = crypto.randomUUID();
      openLalamove({ api, toast, esc, money, kind: KIND, title: 'Đặt xe Lalamove', trip, getStops: () => [...list], planDate: f.planDate.value,
        ensureTrip: async (q, veh) => {
          const body = { planDate: f.planDate.value, partner: 'Lalamove', vehicle: veh.slice(0, 120), cost: q.total, driverName: f.driverName.value, driverPhone: f.driverPhone.value, note: f.note.value, stops: list.map(s => ({ kind: s.kind, refId: s.refId })) };
          const saved = await api('/delivery-trips/lalamove/intents', 'POST', { operationId, expectedEnv:q.env, plan:{...body,cost:0} });
          dlg.close(); dlg.remove(); load().catch(err => toast(err.message, 'err')); return { intentId:saved.id };
        },
        onBooked: async r => { toast(r.env === 'sandbox' ? 'Đã đặt thử nghiệm; không tạo chuyến hay ghi phí thật.' : r.tripId ? 'Nhà xe đã xác nhận; đã tạo chuyến và ghi phí.' : 'Đã lưu kết quả; tra cứu yêu cầu trước khi xử lý tiếp.'); await load(); }, onClosed: load });
    });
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

  /** Màn hình đặt xe Lalamove (giống trang Lalamove) cho chuyến đã lưu. */
  function bookDialog(t) {
    openLalamove({ api, toast, esc, money, kind: KIND, title: 'Đặt xe Lalamove – ' + t.tripNo, trip: t, getStops: () => t.stops, planDate: t.planDate, onBooked: async r => {
      toast('Đã đặt Lalamove ' + money(r.booking.total) + (r.booking.total !== r.tripCost ? ' – tiền chuyến đang ghi ' + money(r.tripCost) + ', bấm Sửa để cập nhật nếu cần' : ''));
      await load();
    } });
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
      ${b.active ? `<button type="button" class="btn secondary small" data-refresh="${esc(t.id)}">Cập nhật</button>${!b.orderId?.startsWith('pending:') ? `<button type="button" class="btn danger-outline small" data-llm-cancel="${esc(t.id)}">Huỷ đơn Lalamove</button>` : '<span class="warn">Đối chiếu mã chuyến với Lalamove / hỗ trợ trước khi xử lý tiếp.</span>'}` : ''}</div></div>`;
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
    if (b.dataset.intentRefresh) { try { await api('/delivery-trips/lalamove/intents/'+b.dataset.intentRefresh+'/refresh','POST',{}); await loadIntents(); } catch(err) { toast(err.message,'err'); } return; }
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
  api('/delivery-trips/lalamove').then(r => { st.llm = !!r.enabled; st.llmEnv = r.env; render(); }).catch(() => {});
  setInterval(async () => {
    if (root.hidden || root.closest('[hidden]') || document.hidden || !st.data) return;
    const live = st.data.trips.filter(t => t.booking?.active);
    if (!live.length) return;
    for (const t of live) { try { await api('/delivery-trips/' + t.id + '/lalamove/refresh', 'POST', {}); } catch { /* lần sau thử lại */ } }
    await load();
  }, 30_000);
  return { show: load };
}
