/**
 * Quét mã ở bước "Lấy hàng" của phiếu đóng gói (#/packing/<id>): mỗi lần quét khớp cộng 1 vào ô "SL thực lấy".
 * Chỉ điền ô nhập trên màn hình; điều kiện xác nhận và dữ liệu gửi lên /confirm vẫn do app.js (drawSlipGate) đọc từ ô.
 * Camera dùng chung barcode-camera.js (BarcodeDetector, iPhone dùng bộ đọc có sẵn trong vendor); ô nhập tay luôn có
 * cho máy quét USB/Bluetooth dạng bàn phím.
 */
import { startBarcodeCamera } from './barcode-camera.js';

/** Bỏ mọi khoảng trắng, không phân biệt hoa thường. */
export const normalizeCode = v => String(v ?? '').replace(/\s+/g, '').toUpperCase();

/** Giá trị đang có trong ô: trống hoặc không phải số → 0 (cùng cách đọc số với drawSlipGate). */
export const pickedValue = raw => {
  const s = String(raw ?? '').trim();
  return /^\d+(?:[.,]\d+)?$/.test(s) ? Number(s.replace(',', '.')) : 0;
};

/**
 * rows: [{ codes: string[], qty: number, current: number, name: string }].
 * Trả về { kind: 'empty' } | { kind: 'unknown', code } | { kind: 'full', row } | { kind: 'added', row, value }.
 * Nhiều dòng cùng mã (cùng SKU tách dòng): cộng vào dòng đầu tiên còn thiếu.
 */
export function applyScan(rows, raw) {
  const code = normalizeCode(raw);
  if (!code) return { kind: 'empty' };
  const hits = rows.filter(r => r.codes.some(c => c && normalizeCode(c) === code));
  if (!hits.length) return { kind: 'unknown', code: String(raw).trim() };
  const row = hits.find(r => r.current + 1 <= r.qty);
  return row ? { kind: 'added', row, value: row.current + 1 } : { kind: 'full', row: hits[0] };
}

const fmt = n => Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 3 });

/** Các dòng đang hiển thị: mã = SKU (và mã vạch nếu dữ liệu dòng phiếu có sẵn), số cần lấy lấy từ data-qty của ô. */
function rowsOf(root, lines) {
  return [...root.querySelectorAll('.pick-count')].map(field => {
    const line = lines.find(l => l.id === field.dataset.line) || {};
    const extra = Array.isArray(line.barcodes) ? line.barcodes : line.barcode ? [line.barcode] : [];
    return { field, name: line.name || '', codes: [line.sku, ...extra], qty: Number(field.dataset.qty), current: pickedValue(field.value) };
  });
}

/** Toast ngắn: thay toast quét trước đó thay vì xếp chồng khi quét liên tục. */
function say(toast, text, kind) {
  const box = document.getElementById('toasts');
  box?.querySelectorAll('.toast[data-pick-scan]').forEach(t => t.remove());
  toast(text, kind);
  if (box?.lastElementChild) box.lastElementChild.dataset.pickScan = '';
}

/** Một lần quét/gõ mã. Trả về kết quả của applyScan (để kiểm thử). */
export function scanPickCode(raw, { root, lines, toast, live }) {
  const result = applyScan(rowsOf(root, lines), raw);
  if (result.kind === 'empty') return result;
  let text;
  if (result.kind === 'added') {
    const { field, name, qty } = result.row;
    field.value = String(result.value);
    // Đúng sự kiện như khi gõ tay để tiến độ, gợi ý thiếu/dư và nút xác nhận cập nhật.
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
    const row = field.closest('.pick-row');
    if (row) {
      row.classList.remove('pick-flash'); void row.offsetWidth; row.classList.add('pick-flash');
      clearTimeout(row.pickFlash); row.pickFlash = setTimeout(() => row.classList.remove('pick-flash'), 1000);
      row.scrollIntoView?.({ block: 'nearest' });
    }
    text = `+1 ${name} (${fmt(result.value)}/${fmt(qty)})`;
    const short = `+1 ${result.row.codes[0] || name} · ${fmt(result.value)}/${fmt(qty)}`;
    try { navigator.vibrate?.(40); } catch { /* iPhone không rung từ web */ }
    say(toast, short);
  } else if (result.kind === 'full') {
    const { name, qty, current } = result.row;
    text = `Đã đủ ${name} (${fmt(current)}/${fmt(qty)})`;
    try { navigator.vibrate?.([60, 40, 60]); } catch { /* bỏ qua */ }
    say(toast, text, 'err');
  } else {
    text = `Mã ${result.code} không có trong phiếu`;
    try { navigator.vibrate?.([60, 40, 60]); } catch { /* bỏ qua */ }
    say(toast, text, 'err');
  }
  if (live) { live.textContent = ''; live.textContent = text; }
  return result;
}

/** Hộp quét liên tục bằng camera; đóng bằng nút Đóng, Esc hoặc Back (dialog-history chung). */
export function openPickScanCamera(onCode) {
  const dlg = document.createElement('dialog');
  dlg.className = 'scan-dialog pick-scan-dialog';
  dlg.setAttribute('aria-label', 'Quét mã bằng camera');
  dlg.innerHTML = '<p>Đưa mã vạch vào giữa khung hình. Mỗi lần quét cộng 1.</p><video muted playsinline></video><p class="muted small" role="status"></p><button type="button" class="btn secondary big-btn">Dừng quét</button>';
  const video = dlg.querySelector('video'), note = dlg.querySelector('[role=status]'), stopBtn = dlg.querySelector('button');
  const ctrl = new AbortController();
  const close = () => { ctrl.abort(); if (dlg.open) dlg.close(); };
  dlg.addEventListener('close', () => { ctrl.abort(); dlg.remove(); });
  stopBtn.addEventListener('click', close);
  document.body.append(dlg); dlg.showModal();
  // pauseMs: chống đếm trùng khi mã còn nằm trong khung (~800ms).
  startBarcodeCamera(video, onCode, { continuous: true, pauseMs: 800, keepWarmMs: 60000, signal: ctrl.signal })
    .catch(e => { if (!ctrl.signal.aborted) note.textContent = (e?.name === 'NotAllowedError' ? 'Chưa cho phép camera.' : e?.message || 'Không mở được camera.') + ' Dùng ô nhập mã.'; });
  return close;
}
