/**
 * MÀN HÌNH ĐẶT XE LALAMOVE (toàn màn hình) – bố cục và thứ tự thao tác theo trang đặt xe Lalamove để nhân viên quen tay:
 *   Bên trái: Bước 1 "Lộ trình & loại xe" (điểm lấy hàng → các điểm giao → điểm về; xe kèm giá; dịch vụ thêm ngay dưới xe đang chọn)
 *             Bước 2 "Chi tiết đơn" (thời gian lấy hàng, người gửi / người nhận, ghi chú tài xế, POD / SMS, tóm tắt giá).
 *   Bên phải: bản đồ, ghim từng điểm (kéo ghim để chỉnh vị trí chính xác).   Dưới cùng: tổng tiền + Tiếp theo / Đặt xe.
 * Hình xe / màu là của CRM (không dùng logo, hình ảnh Lalamove). Máy chủ kiểm quyền, kiểm giá lại ngay trước khi đặt.
 * opts: { api, toast, esc, money, kind, title, trip?, ensureTrip?(quote, xe), getStops(), planDate, onUse?(quote, xe), onBooked?(r) }
 *   - trip hoặc ensureTrip: đặt xe; ensureTrip lưu yêu cầu riêng một lần; server chỉ tạo chuyến thật sau xác nhận.
 */
const fold = v => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase();
const keyOf = s => s.kind + ':' + s.refId;
const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem('trips.' + k) || ''; localStorage.setItem('trips.' + k, v); } catch { /* trình duyệt chặn lưu */ } return ''; };
const BREAK = { base: 'Cước cơ bản', extraMileage: 'Phụ phí km', surcharge: 'Phụ phí', specialRequests: 'Dịch vụ thêm', priorityFee: 'Tip', multiStopSurcharge: 'Phụ phí nhiều điểm', vat: 'VAT', minimumSurcharge: 'Phụ phí tối thiểu', totalBeforeOptimization: 'Trước tối ưu', totalExcludePriorityFee: 'Chưa gồm tip', coupon: 'Mã giảm giá' };
const PREC = { exact: ['ok', 'Đã định vị'], pin: ['ok', 'Đã ghim trên bản đồ'], street: ['warn', 'Gần đúng theo tên đường – nên chọn gợi ý / kéo ghim'], area: ['warn', 'Gần đúng theo phường – nên chọn gợi ý / kéo ghim'], none: ['bad', 'Không tìm thấy – sửa địa chỉ hoặc chọn gợi ý'] };
const PARENT = { LOADING: 'Bốc xếp', DOOR_TO_DOOR: 'Giao tận cửa', INSURANCE: 'Bảo hiểm' };

/** Hình xe đơn giản (tự vẽ). */
function carIcon(key) {
  const k = key.toUpperCase(), s = 'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"';
  if (/MOTOR|BIKE/.test(k)) return `<svg viewBox="0 0 48 32" aria-hidden="true"><circle cx="10" cy="23" r="6" ${s}/><circle cx="38" cy="23" r="6" ${s}/><path d="M10 23h11l7-10h6l4 10M28 13l-3-5h-5M17 13h9" ${s}/><rect x="14" y="5" width="10" height="7" rx="1.5" ${s}/></svg>`;
  if (/PICKUP/.test(k)) return `<svg viewBox="0 0 48 32" aria-hidden="true"><path d="M3 22V15h17V8h10l6 7h8v7z" ${s}/><circle cx="12" cy="23" r="4" ${s}/><circle cx="36" cy="23" r="4" ${s}/></svg>`;
  if (/TRUCK|LORRY|1000|1500|2000/.test(k) && !/VAN/.test(k)) return `<svg viewBox="0 0 48 32" aria-hidden="true"><path d="M2 5h27v17H2zM29 11h9l7 7v4H29z" ${s}/><circle cx="10" cy="24" r="4" ${s}/><circle cx="37" cy="24" r="4" ${s}/></svg>`;
  return `<svg viewBox="0 0 48 32" aria-hidden="true"><path d="M3 22V8a2 2 0 0 1 2-2h25l9 7 6 2v7z" ${s}/><path d="M30 6v8h9" ${s}/><circle cx="12" cy="23" r="4" ${s}/><circle cx="36" cy="23" r="4" ${s}/></svg>`;
}

let leafletPromise;
function loadLeaflet() {
  if (globalThis.L?.map) return Promise.resolve(globalThis.L);
  return leafletPromise ||= new Promise((resolve, reject) => {
    if (!document.querySelector('link[data-leaflet]')) { const l = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: new URL('./vendor/leaflet-1.9.4/leaflet.css', import.meta.url).href }); l.dataset.leaflet = '1'; document.head.append(l); }
    const sc = Object.assign(document.createElement('script'), { src: new URL('./vendor/leaflet-1.9.4/leaflet.js', import.meta.url).href });
    sc.onload = () => globalThis.L?.map ? resolve(globalThis.L) : reject(Error('map'));
    sc.onerror = () => { leafletPromise = null; sc.remove(); reject(Error('map')); };
    document.head.append(sc);
  });
}

export function openLalamove(o) {
  const { api, toast, esc, money } = o, book = !!(o.trip || o.ensureTrip), stops = o.getStops();
  const dlg = document.createElement('dialog'); dlg.className = 'llb';
  dlg.setAttribute('aria-label', book ? 'Đặt xe Lalamove ' + (o.trip?.tripNo || '') : 'Báo giá Lalamove');
  dlg.innerHTML = `<header class="llb-head"><button type="button" class="llb-icon" data-back aria-label="Quay lại" hidden>←</button><h2>${esc(o.title)}</h2><span class="llb-env" data-env></span><button type="button" class="llb-icon" data-close aria-label="Đóng">×</button></header>
    <div class="llb-body"><aside class="llb-panel">
      <ol class="llb-steps"><li class="on" data-stepdot="1"><span>1</span> Lộ trình &amp; loại xe</li>${book ? '<li data-stepdot="2"><span>2</span> Chi tiết đơn</li>' : ''}</ol>
      <section data-step="1">
        <div class="llb-card"><h3>Lộ trình</h3><div class="llb-route" data-route></div>
          <div class="llb-links"><button type="button" class="llb-link" data-addend>+ Thêm điểm về cuối</button>${book ? '<label class="llb-check"><input type="checkbox" data-optimize> Tối ưu lộ trình (Lalamove tự sắp thứ tự cho rẻ nhất)</label>' : ''}</div>
          <p class="llb-msg" data-msg aria-live="polite"></p></div>
        <div class="llb-card"><h3>Loại xe</h3><button type="button" class="llb-link" data-retry>Lấy lại giá</button><div class="llb-cars" role="radiogroup" aria-label="Loại xe" data-cars><p class="muted">Đang tải danh sách xe…</p></div></div>
      </section>
      ${book ? `<section data-step="2" hidden>
        <div class="llb-card"><h3>Thời gian lấy hàng</h3><div class="llb-seg" role="radiogroup"><label><input type="radio" name="llb-when" value="now" checked> Ngay bây giờ</label><label><input type="radio" name="llb-when" value="later"> Đặt lịch</label></div>
          <input type="datetime-local" data-pickup hidden aria-label="Giờ lấy hàng"></div>
        <div class="llb-card"><h3>Thông tin liên hệ</h3><div class="llb-contact"><b>Người gửi (điểm lấy hàng)</b><input data-sname maxlength="100" placeholder="Tên người gửi" aria-label="Tên người gửi"><input data-sphone maxlength="30" inputmode="tel" placeholder="Số điện thoại" aria-label="SĐT người gửi"></div><div data-recv></div></div>
        <div class="llb-card"><h3>Ghi chú cho tài xế</h3><textarea data-note rows="2" maxlength="300" placeholder="VD: hàng dễ vỡ, gọi trước 15 phút, lên tầng 3"></textarea></div>
        <div class="llb-card"><h3>Tuỳ chọn</h3><label class="llb-check"><input type="checkbox" data-pod checked> Tài xế chụp ảnh xác nhận giao hàng (POD)</label><label class="llb-check"><input type="checkbox" data-sms> Gửi SMS link theo dõi cho người nhận</label></div>
        <div class="llb-card"><h3>Tóm tắt đơn</h3><div data-summary></div></div>
      </section>` : ''}
    </aside><div class="llb-map" data-map role="region" aria-label="Bản đồ lộ trình"><p class="llb-map-off" data-mapoff>Đang tải bản đồ…</p></div></div>
    <footer class="llb-foot"><div class="llb-total"><span class="muted">Tổng cộng</span><b data-total>—</b><button type="button" class="llb-link" data-showbreak hidden>Chi tiết giá</button><div class="llb-break" data-break hidden></div></div>
      <button type="button" class="btn primary llb-next" data-next disabled>${book ? 'Tiếp theo' : 'Dùng giá này cho chuyến'}</button></footer>`;
  document.body.append(dlg);
  const $ = s => dlg.querySelector(s), $$ = s => [...dlg.querySelectorAll(s)];
  let services = [], places = [], prices = new Map(), quote = null, step = 1, showEnd = !!ls('llmEnd');
  let expiryTimer = 0, checkTimer = 0, quoteTimer = 0, seq = 0, cseq = 0, routeOk = false, placing = false, closed = false, mapPoints = [], map = null, Lf = null, layer = null;
  const at = new Map(), prec = new Map(); // ref → toạ độ đã chốt / mức chính xác

  // ---------- Lộ trình
  const rows = () => [{ ref: 'start', title: 'Điểm lấy hàng', address: ls('llmStart') },
    ...stops.map(s => ({ ref: keyOf(s), title: s.title, sub: `${o.kind[s.kind] || ''} · ${s.docNo}`, address: s.address || '', phone: s.phone || '', doc: true })),
    ...(showEnd ? [{ ref: 'end', title: 'Điểm về cuối', address: ls('llmEnd') }] : [])];
  function drawRoute() {
    const list = rows(), old = new Map($$('.llb-pt').map(el => [el.dataset.ref, el.querySelector('[data-addr]').value]));
    $('[data-route]').innerHTML = list.map((r, i) => `<div class="llb-pt" data-ref="${esc(r.ref)}"><span class="llb-dot ${r.ref === 'start' ? 'a' : r.ref === 'end' ? 'z' : ''}" aria-hidden="true">${r.ref === 'start' ? '' : r.ref === 'end' ? '⌂' : i}</span>
      <div class="llb-pt-main"><div class="llb-addr"><input data-addr maxlength="300" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-label="${esc(r.title)}" placeholder="${r.ref === 'start' ? 'Địa điểm lấy hàng (gõ hoặc chọn kho)' : r.ref === 'end' ? 'Địa điểm về cuối' : 'Địa điểm giao hàng'}"><ul class="llb-sugg" role="listbox" hidden></ul></div>
      <div class="llb-pt-sub"><span>${esc(r.ref === 'start' || r.ref === 'end' ? r.title : r.title + ' · ' + r.sub)}</span><span class="llb-st" data-st></span></div></div>
      ${r.ref === 'end' ? '<button type="button" class="llb-icon sm" data-rmend aria-label="Bỏ điểm về cuối">×</button>' : ''}</div>`).join('');
    for (const r of list) {
      const row = $(`.llb-pt[data-ref="${CSS.escape(r.ref)}"]`), inp = row.querySelector('[data-addr]');
      inp.value = old.get(r.ref) ?? r.address; addrBox(row, r); setStatus(r.ref);
    }
  }
  function setStatus(ref, p) {
    if (p !== undefined) { if (p) prec.set(ref, p); else prec.delete(ref); }
    const el = $(`.llb-pt[data-ref="${CSS.escape(ref)}"] [data-st]`); if (!el) return;
    const [cls, text] = PREC[prec.get(ref)] || ['', '']; el.className = 'llb-st ' + cls; el.textContent = text;
  }
  function addrBox(row, r) {
    const inp = row.querySelector('[data-addr]'), ul = row.querySelector('.llb-sugg');
    let items = [], active = -1, timer = 0, dirty = false, pickSeq = 0;
    const remember = () => { if (r.ref === 'start') ls('llmStart', inp.value); if (r.ref === 'end') ls('llmEnd', inp.value); };
    const close = () => { ul.hidden = true; inp.setAttribute('aria-expanded', 'false'); active = -1; };
    const show = list => { items = list; active = -1;
      ul.innerHTML = list.map((x, i) => `<li role="option" id="llb-${esc(r.ref)}-${i}" data-i="${i}"><span class="llb-pin" aria-hidden="true"></span><span>${x.kho ? '<em class="llb-tag">Kho</em>' : ''}<b>${esc(x.main || x.label)}</b>${x.secondary ? `<small>${esc(x.secondary)}</small>` : ''}</span></li>`).join('');
      ul.hidden = !list.length; inp.setAttribute('aria-expanded', String(!!list.length)); };
    const khoFor = q => (r.doc ? [] : places).filter(p => !q || fold(p.address + ' ' + p.name).includes(fold(q))).map(p => ({ kho: true, label: p.address, main: p.name, secondary: p.address }));
    async function pick(x) {
      const request = ++pickSeq; routeChanged(false); close(); inp.value = x.label; remember(); dirty = false; at.delete(r.ref);
      if (x.lat) at.set(r.ref, { lat: x.lat, lng: x.lng });
      else if (x.placeId) { try { const d = await api('/delivery-trips/address-place?id=' + encodeURIComponent(x.placeId)); if (request !== pickSeq || closed) return; at.set(r.ref, { lat: d.lat, lng: d.lng }); } catch (err) { toast(err.message, 'err'); } }
      setStatus(r.ref, at.has(r.ref) ? 'exact' : ''); routeChanged(true);
    }
    inp.addEventListener('focus', () => { if (!inp.value.trim()) show(khoFor('')); });
    inp.addEventListener('blur', () => { setTimeout(close, 150); if (dirty) { dirty = false; routeChanged(true); } });
    inp.addEventListener('input', () => {
      pickSeq++; dirty = true; at.delete(r.ref); setStatus(r.ref, ''); remember(); routeChanged(false); clearTimeout(timer);
      const q = inp.value.trim(), kho = khoFor(q).slice(0, 4); show(kho);
      if (q.length < 3) return;
      timer = setTimeout(async () => { try { const d = await api('/delivery-trips/address-suggest?q=' + encodeURIComponent(q)); if (inp.value.trim() === q && document.activeElement === inp) show([...kho, ...d.suggestions]); } catch { /* vẫn gõ tay được */ } }, 300);
    });
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter' && (ul.hidden || active < 0)) { e.preventDefault(); close(); if (dirty) { dirty = false; routeChanged(true); } return; }
      if (ul.hidden || !items.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); active = (active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; }
      else if (e.key === 'Enter') { e.preventDefault(); return pick(items[active]); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return close(); }
      else return;
      ul.querySelectorAll('li').forEach((li, i) => li.classList.toggle('on', i === active));
      inp.setAttribute('aria-activedescendant', active >= 0 ? `llb-${r.ref}-${active}` : '');
    });
    ul.addEventListener('pointerdown', e => { const li = e.target.closest('li'); if (li) { e.preventDefault(); pick(items[Number(li.dataset.i)]); } });
  }
  const val = s => $(s)?.value ?? '';
  function body() {
    const points = {}; let start = '', end = '';
    for (const r of rows()) {
      const v = val(`.llb-pt[data-ref="${CSS.escape(r.ref)}"] [data-addr]`).trim(), p = {};
      if (r.ref === 'start') start = v; else if (r.ref === 'end') end = v; else if (v !== r.address.trim()) p.address = v;
      if (at.has(r.ref)) Object.assign(p, at.get(r.ref));
      if (book && r.doc) {
        const n = val(`[data-rname="${CSS.escape(r.ref)}"]`).trim(), ph = val(`[data-rphone="${CSS.escape(r.ref)}"]`).trim();
        if (n && n !== `${r.title}`) p.name = n; if ($(`[data-rphone="${CSS.escape(r.ref)}"]`) && ph !== r.phone) p.phone = ph;
      }
      if (Object.keys(p).length) points[r.ref] = p;
    }
    const later = book && $('input[name="llb-when"]:checked')?.value === 'later';
    return { start, end, points, planDate: o.planDate, stops: stops.map(s => ({ kind: s.kind, refId: s.refId })), optimize: !!$('[data-optimize]')?.checked,
      serviceType: svcKey(), specialRequests: chosen(),
      ...(book ? { pickupNow: !later, pickupAt: later ? val('[data-pickup]') : '', sender: { name: val('[data-sname]'), phone: val('[data-sphone]') }, note: val('[data-note]'), pod: !!$('[data-pod]')?.checked, sms: !!$('[data-sms]')?.checked } : {}) };
  }
  /** Lộ trình đổi: xoá giá cũ; `now` = kiểm tra lại ngay (đã chọn gợi ý / rời ô / kéo ghim). */
  function routeChanged(now) {
    routeOk = false; quote = null; prices = new Map(); mapPoints = []; layer?.clearLayers(); seq++; cseq++; clearTimeout(quoteTimer); drawCars(); drawTotal();
    clearTimeout(checkTimer); if (now) checkTimer = setTimeout(checkRoute, 250);
  }
  async function checkRoute() {
    const my = ++cseq, msg = $('[data-msg]');
    if (!val('.llb-pt[data-ref="start"] [data-addr]').trim() && stops.length < 2) { msg.innerHTML = '<span class="warn">Nhập địa điểm lấy hàng (hoặc chọn kho) để xem giá.</span>'; return; }
    msg.textContent = 'Đang tìm vị trí trên bản đồ…';
    try {
      const d = await api('/delivery-trips/lalamove/locate', 'POST', body()); if (my !== cseq) return;
      for (const p of d.points) { if (p.precision !== 'none' && !at.has(p.ref)) at.set(p.ref, { lat: p.lat, lng: p.lng }); if (!prec.has(p.ref) || prec.get(p.ref) !== 'pin') setStatus(p.ref, p.precision); }
      drawMap(d.points);
      const bad = d.points.filter(p => p.precision === 'none');
      if (bad.length) { msg.innerHTML = `<span class="bad">${bad.length} điểm chưa tìm được vị trí – sửa địa chỉ hoặc chọn từ gợi ý.</span>`; return; }
      if (d.points.length < 2) { msg.innerHTML = '<span class="warn">Cần ít nhất 2 điểm: nhập địa điểm lấy hàng.</span>'; return; }
      msg.textContent = 'Đang lấy giá các loại xe…';
      const pr = await api('/delivery-trips/lalamove/prices', 'POST', body()); if (my !== cseq) return;
      prices = new Map(pr.prices.map(p => [p.serviceType, p])); routeOk = true; drawCars();
      const km = pr.prices.find(p => p.distanceKm != null)?.distanceKm;
      msg.textContent = km != null ? `Quãng đường khoảng ${km} km` : '';
      requote();
    } catch (err) { if (my === cseq) msg.innerHTML = `<span class="bad">${esc(err.message)}</span>`; }
  }

  // ---------- Xe + dịch vụ thêm (hiện ngay dưới xe đang chọn)
  const svcKey = () => $('[data-cars] input[name="llb-car"]:checked')?.value || '';
  const svc = () => services.find(x => x.key === svcKey());
  const chosen = () => $$('[data-cars] [data-spx]:checked').map(i => i.value).filter(Boolean);
  const vehText = () => [svc()?.name || svcKey(), ...chosen().map(n => svc()?.specials.find(x => x.name === n)?.label || n)].join(' + ');
  function specialsHtml(s) {
    const groups = new Map();
    for (const x of s.specials) { const g = x.parent && x.max === 1 ? x.parent : '_' + x.name; groups.set(g, [...(groups.get(g) || []), x]); }
    if (!groups.size) return '';
    return `<div class="llb-sp"><b>Dịch vụ bổ sung</b>${[...groups].map(([g, list]) => g.startsWith('_')
      ? `<label class="llb-check" title="${esc(list[0].description)}"><input type="checkbox" data-spx value="${esc(list[0].name)}"> ${esc(list[0].label)}</label>`
      : `<div class="llb-sp-group" role="radiogroup" aria-label="${esc(PARENT[g] || g)}"><span>${esc(PARENT[g] || list[0].label.replace(/\s*\d.*$/, '') || g)}</span><label class="llb-chip"><input type="radio" data-spx name="llb-sp-${esc(g)}" value="" checked> Không cần</label>${list.map(x => `<label class="llb-chip" title="${esc(x.description)}"><input type="radio" data-spx name="llb-sp-${esc(g)}" value="${esc(x.name)}"> ${esc(x.label)}</label>`).join('')}</div>`).join('')}</div>`;
  }
  function drawCars() {
    if (!services.length) return;
    const wanted = svcKey() || ls('llmService'), cur = services.some(s => s.key === wanted) ? wanted : services[0].key, keep = chosen();
    $('[data-cars]').innerHTML = services.map(s => { const p = prices.get(s.key), on = s.key === cur;
      return `<div class="llb-car${on ? ' on' : ''}"><label><input type="radio" name="llb-car" value="${esc(s.key)}"${on ? ' checked' : ''}><span class="llb-car-img">${carIcon(s.key)}</span>
        <span class="llb-car-txt"><b>${esc(s.name)}</b><small>${esc(s.description || '')}</small></span>
        <span class="llb-car-price">${p ? p.total != null ? money(p.total) : '<span class="bad">Không nhận</span>' : routeOk ? '' : '<span class="muted">—</span>'}</span></label>
        ${p?.error ? `<small class="bad llb-car-err">${esc(p.error)}</small>` : ''}${on ? specialsHtml(s) : ''}</div>`; }).join('');
    for (const v of keep) { const i = $(`[data-cars] [data-spx][value="${CSS.escape(v)}"]`); if (i) i.checked = true; }
  }
  $('[data-cars]').addEventListener('change', e => {
    if (e.target.name === 'llb-car') { for (const input of $$('[data-spx]')) input.checked = false; ls('llmService', svcKey()); drawCars(); $('[data-cars] .llb-car.on')?.scrollIntoView({ block: 'nearest' }); }
    requote();
  });

  // ---------- Giá
  function requote() { if (closed || placing) return; clearTimeout(expiryTimer); seq++; quote = null; drawTotal(); clearTimeout(quoteTimer); if (routeOk && svcKey()) quoteTimer = setTimeout(getQuote, 200); }
  async function getQuote() {
    const my = ++seq; $('[data-total]').textContent = 'Đang tính…';
    try { const q = await api('/delivery-trips/lalamove/quote', 'POST', body()); if (my !== seq) return; quote = q; clearTimeout(expiryTimer); if (q.expiresAt) expiryTimer = setTimeout(requote, Math.max(0, Date.parse(q.expiresAt) - Date.now())); drawTotal(); }
    catch (err) { if (my === seq) { quote = null; drawTotal(); $('[data-total]').innerHTML = `<span class="bad llb-err">${esc(err.message)}</span>`; } }
  }
  function drawTotal() {
    const q = quote, br = $('[data-break]');
    $('[data-total]').textContent = q ? money(q.total) : '—';
    $('[data-showbreak]').hidden = !q; if (!q) br.hidden = true;
    br.innerHTML = q ? `${Object.entries(q.breakdown || {}).map(([k, v]) => `<div><span>${esc(BREAK[k] || k)}</span><span>${money(v)}</span></div>`).join('')}<div class="llb-break-sum"><span>Tổng</span><span>${money(q.total)}</span></div>${q.env === 'sandbox' ? '<p class="muted">Key thử nghiệm: giá chỉ để kiểm tra.</p>' : ''}` : '';
    const next = $('[data-next]'); next.disabled = !q || placing;
    next.textContent = placing ? 'Đang đặt xe…' : !book ? 'Dùng giá này cho chuyến' : step === 1 ? 'Tiếp theo' : q ? 'Đặt xe ' + money(q.total) : 'Đặt xe';
    if (step === 2) drawSummary();
  }
  function drawSummary() {
    const q = quote, el = $('[data-summary]'); if (!el) return;
    el.innerHTML = q ? `<dl class="llb-sum"><dt>Xe</dt><dd>${esc(vehText())}</dd><dt>Lộ trình</dt><dd>${rows().filter(r => r.ref !== 'end' || val('.llb-pt[data-ref="end"] [data-addr]').trim()).length} điểm${q.distanceKm != null ? ' · ' + q.distanceKm + ' km' : ''}</dd>
      <dt>Lấy hàng</dt><dd>${q.scheduleAt ? esc(new Date(q.scheduleAt).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' })) : 'Ngay bây giờ'}</dd><dt>Tổng tiền</dt><dd><b>${money(q.total)}</b></dd></dl>` : '<p class="muted">Đang tính giá…</p>';
  }

  // ---------- Bản đồ
  async function initMap() {
    try {
      Lf = await loadLeaflet(); if (!dlg.isConnected) return;
      map = Lf.map($('[data-map]'), { zoomControl: true, attributionControl: true }).setView([10.776, 106.70], 12);
      Lf.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(map);
      layer = Lf.layerGroup().addTo(map); $('[data-mapoff]')?.remove(); drawMap(mapPoints);
      setTimeout(() => map?.invalidateSize(), 50);
    } catch { const off = $('[data-mapoff]'); if (off) off.textContent = 'Không tải được bản đồ – vẫn đặt xe bình thường.'; }
  }
  function drawMap(points) {
    mapPoints = points;
    if (!map || !layer) return;
    layer.clearLayers();
    const version = cseq;
    const ok = points.filter(p => p.precision !== 'none'), list = rows(), latlngs = [];
    for (const p of ok) {
      const ll = at.get(p.ref) || p, idx = list.findIndex(r => r.ref === p.ref);
      const html = `<span class="llb-mk ${p.ref === 'start' ? 'a' : p.ref === 'end' ? 'z' : ''}"><i>${p.ref === 'start' ? 'A' : p.ref === 'end' ? '⌂' : idx}</i></span>`;
      const m = Lf.marker([Number(ll.lat), Number(ll.lng)], { draggable: true, keyboard: true, title: p.address, alt: p.address, icon: Lf.divIcon({ className: 'llb-mk-wrap', html, iconSize: [30, 38], iconAnchor: [15, 36] }) }).addTo(layer);
      m.bindTooltip(esc(p.address), { direction: 'top', offset: [0, -30] });
      m.on('dragend', () => { if (version !== cseq || closed) return; const g = m.getLatLng(); at.set(p.ref, { lat: g.lat.toFixed(6), lng: g.lng.toFixed(6) }); setStatus(p.ref, 'pin'); routeChanged(true); });
      latlngs.push([Number(ll.lat), Number(ll.lng)]);
    }
    if (latlngs.length > 1) Lf.polyline(latlngs, { color: '#e8590c', weight: 3, dashArray: '6 6', opacity: .8 }).addTo(layer);
    if (latlngs.length) map.fitBounds(latlngs, { padding: [40, 40], maxZoom: 15 });
  }

  // ---------- Bước 2 + điều hướng
  function gotoStep(n) {
    step = n;
    for (const s of $$('[data-step]')) s.hidden = Number(s.dataset.step) !== n;
    for (const d of $$('[data-stepdot]')) d.classList.toggle('on', Number(d.dataset.stepdot) <= n);
    $('[data-back]').hidden = n === 1;
    if (n === 2 && !$('[data-recv]').children.length) {
      $('[data-recv]').innerHTML = rows().filter(r => r.doc).map((r, i) => `<div class="llb-contact"><b>Người nhận ${i + 1} · ${esc(r.sub)}</b><input data-rname="${esc(r.ref)}" maxlength="100" aria-label="Tên người nhận ${i + 1}" placeholder="Tên người nhận"><input data-rphone="${esc(r.ref)}" maxlength="30" inputmode="tel" aria-label="SĐT người nhận ${i + 1}" placeholder="Số điện thoại"></div>`).join('');
      for (const r of rows().filter(x => x.doc)) { $(`[data-rname="${CSS.escape(r.ref)}"]`).value = r.title; $(`[data-rphone="${CSS.escape(r.ref)}"]`).value = r.phone; }
      $('.llb-panel').scrollTop = 0;
    }
    drawTotal();
  }
  async function place(btn) {
    if (!quote || placing) return;
    if (quote.expiresAt && Date.parse(quote.expiresAt) <= Date.now()) { requote(); toast('Giá đã hết hạn, đang lấy giá mới.', 'err'); return; }
    if (!val('[data-sname]').trim() || !val('[data-sphone]').trim()) { toast('Nhập tên và số điện thoại người gửi.', 'err'); $('[data-sname]').focus(); return; }
    if (!confirm(`Đặt xe Lalamove ${money(quote.total)} cho chuyến ${o.trip?.tripNo || 'mới (chỉ ghi chuyến khi đặt thật đã xác nhận)'}?${quote.env === 'sandbox' ? ' (thử nghiệm)' : ' Lalamove sẽ trừ tiền ví khi tài xế nhận đơn.'}`)) return;
    ls('senderName', val('[data-sname]')); ls('senderPhone', val('[data-sphone]'));
    placing = true; drawTotal(); $('.llb-body').inert = true;
    const payload = { ...body(), expectedTotal: quote.total, expectedEnv: quote.env }, selectedQuote = quote, vehicle = vehText();
    try { if (!o.trip) o.trip = await o.ensureTrip(selectedQuote, vehicle); const path = o.trip.intentId ? '/delivery-trips/lalamove/intents/' + o.trip.intentId + '/book' : '/delivery-trips/' + o.trip.id + '/lalamove/book'; const r = await api(path, 'POST', payload); placing = false; close(); o.onBooked?.(r); }
    catch (err) { placing = false; $('.llb-body').inert = false; toast(err.message, 'err'); if (/vừa đổi/.test(err.message)) requote(); else drawTotal(); }
  }
  function close() { if (placing) return; closed = true; clearTimeout(expiryTimer); seq++; cseq++; clearTimeout(checkTimer); clearTimeout(quoteTimer); try { map?.remove(); } catch { /* bỏ qua */ } dlg.close(); dlg.remove(); o.onClosed?.(); }

  dlg.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || placing) return;
    if (b.dataset.close !== undefined) return close();
    if (b.dataset.retry !== undefined) return routeChanged(true);
    if (b.dataset.back !== undefined) return gotoStep(1);
    if (b.dataset.addend !== undefined) { showEnd = true; b.hidden = true; drawRoute(); routeChanged(false); $('.llb-pt[data-ref="end"] [data-addr]').focus(); return; }
    if (b.dataset.rmend !== undefined) { showEnd = false; ls('llmEnd', ''); at.delete('end'); prec.delete('end'); $('[data-addend]').hidden = false; drawRoute(); return routeChanged(true); }
    if (b.dataset.showbreak !== undefined) { const br = $('[data-break]'); br.hidden = !br.hidden; b.textContent = br.hidden ? 'Chi tiết giá' : 'Ẩn chi tiết'; return; }
    if (b.dataset.next !== undefined) { if (!quote) return; if (!book) { close(); return o.onUse?.(quote, vehText()); } return step === 1 ? gotoStep(2) : place(b); }
  });
  dlg.addEventListener('cancel', e => { e.preventDefault(); close(); });
  $('[data-optimize]')?.addEventListener('change', () => routeChanged(true));
  for (const r of $$('input[name="llb-when"]')) r.addEventListener('change', () => {
    const later = $('input[name="llb-when"]:checked').value === 'later', p = $('[data-pickup]');
    p.hidden = !later; if (later && !p.value) p.value = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 16);
    requote();
  });
  $('[data-pickup]')?.addEventListener('change', requote);
  if (book) { $('[data-sname]').value = ls('senderName'); $('[data-sphone]').value = ls('senderPhone'); }
  $('[data-addend]').hidden = showEnd;

  drawRoute(); dlg.showModal(); $('[data-close]').focus({ preventScroll: true }); $('.llb-panel').scrollTop = 0; initMap();
  Promise.all([
    api('/delivery-trips/lalamove').then(r => {
      if (closed) return; if (!r.enabled || !r.services.length) { $('[data-cars]').innerHTML = '<p class="bad">Chưa bật Lalamove trên máy chủ.</p>'; return; }
      services = r.services; drawCars();
      $('[data-env]').textContent = r.env === 'sandbox' ? 'Thử nghiệm – không gọi xe thật' : 'Đặt xe thật – có tính phí';
    }),
    api('/delivery-trips/places').then(r => { places = (r.places || []).filter(p => p.address); }).catch(() => {}),
  ]).then(() => { if (!closed) checkRoute(); }).catch(err => toast(err.message, 'err'));
  return { close };
}
