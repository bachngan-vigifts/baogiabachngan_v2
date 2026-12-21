import {loadBarcodeLibrary, startBarcodeCamera} from './barcode-camera.js';
import {qrImage} from './qr-image.js';

// Never derive a trusted store from a scanned code or an order field.
async function orderPrefix(api) {
  try {
    const {sapoBase} = await api('/packing-qr-config');
    if (/^https:\/\/[a-z0-9.-]+\/admin$/i.test(sapoBase)) return sapoBase + '/orders/';
  } catch { /* CRM-only QR remains available when configuration cannot be read. */ }
  return null;
}

function sapoOrder(text, prefix) {
  return !!prefix && typeof text === 'string' && text.startsWith(prefix) && /^[0-9]+$/.test(text.slice(prefix.length));
}
const packingPath = /^#\/packing\/[a-zA-Z0-9_-]+(?:\?deliverySlip=1)?$/;
const deliveryPath = /^#\/(?:orders|contracts)\/[a-zA-Z0-9_-]+\?deliverySlip=[a-zA-Z0-9_-]+$/;
const allowedSlip = hash => packingPath.test(hash) || deliveryPath.test(hash);
export function scanTarget(text, origin = location.origin, prefix = null) {
  if (sapoOrder(text, prefix)) return text;
  const hash = text.slice(origin.length + 1);
  return text.startsWith(origin + '/') && allowedSlip(hash) ? hash : null;
}

export async function packingCodes(api) {
  const [{BrowserQRCodeSvgWriter}, prefix] = await Promise.all([loadBarcodeLibrary(), orderPrefix(api)]);
  const writer = new BrowserQRCodeSvgWriter();
  return ({kind, slipId, deliveryId, orderId, contractOrder, sapoUrl}) => {
    let hash = '';
    if (slipId) hash = '#/packing/' + encodeURIComponent(slipId) + (kind === 'delivery' ? '?deliverySlip=1' : '');
    else if (orderId && deliveryId) hash = '#/' + (contractOrder ? 'contracts' : 'orders') + '/' + encodeURIComponent(orderId) + '?deliverySlip=' + encodeURIComponent(deliveryId);
    return {
      crm: allowedSlip(hash) ? qrImage(writer, location.origin + '/' + hash) : '',
      unavailable: !prefix || (!!sapoUrl && !sapoOrder(sapoUrl, prefix)),
      sapo: sapoOrder(sapoUrl, prefix) ? qrImage(writer, sapoUrl) : ''
    };
  };
}

export async function scanPackingCode(api, session) {
  if (!session || session.aborted) return;
  const dlg = document.createElement('dialog');
  dlg.className = 'modal';
  dlg.innerHTML = `<div class="modal-head"><h2>Quét nhanh QR</h2><button class="icon-btn" aria-label="Đóng">×</button></div>
    <div class="modal-body"><video muted playsinline style="width:100%;max-height:55vh;background:#122032;border-radius:10px"></video>
    <p role="status">Đưa một mã phiếu ĐG, phiếu giao hàng hoặc đơn Sapo vào giữa khung hình.</p></div>`;
  const controller = new AbortController();
  const {signal} = controller;
  const close = () => { controller.abort(); dlg.close(); dlg.remove(); };
  session.addEventListener('abort', close, {once:true, signal});
  dlg.querySelector('button').onclick = close;
  dlg.oncancel = close;
  dlg.onclose = () => { controller.abort(); dlg.remove(); };
  window.addEventListener('hashchange', close, {signal});
  window.addEventListener('pagehide', close, {signal});
  document.addEventListener('visibilitychange', () => { if (document.hidden) close(); }, {signal});
  document.body.append(dlg);
  dlg.showModal();
  const status = dlg.querySelector('p');
  const prefix = await orderPrefix(api);
  if (signal.aborted) return;
  if (!prefix) status.textContent = 'Chưa xác minh được cửa hàng Sapo. Chỉ quét được phiếu CRM.';
  startBarcodeCamera(dlg.querySelector('video'), text => {
    if (signal.aborted) return;
    const target = scanTarget(text, location.origin, prefix);
    if (!target) {
      status.textContent = 'Mã không thuộc phiếu ĐG, phiếu giao hàng hoặc đơn Sapo của cửa hàng. Hãy quét mã khác.';
      return;
    }
    close();
    location.assign(target);
  }, {signal, continuous:true, qrOnly:true}).catch(error => {
    if (!signal.aborted) status.textContent = error.name === 'NotAllowedError'
      ? 'Hãy cho phép CRM dùng camera trong cài đặt trình duyệt rồi mở lại máy quét.'
      : 'Không mở được camera. ' + error.message;
  });
}
