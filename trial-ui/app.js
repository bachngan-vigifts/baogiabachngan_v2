import {followsVat,setRowVat,vatHint,displayTotals,vatGroups} from './quote-vat.js';
/* #1121 · Đồng bộ URL tra nhanh, báo giá và giao diện di động. */
import {editTemplate,readTemplate,labelCss} from './quote-print-editor.js';
import {createQuotePreview} from './quote-print-preview.js';
import { sourceSummaryHtml } from './source-summary.js';
import {quoteSellerNotes} from './quote-seller-notes.js';
import {approvalDateFields,mountApprovalDate,validApprovalDate} from './approval-delivery-date.js';
import {mountOrderPaymentQr} from './order-payment-qr.js';
import {orderOpenHref} from './pos-saved-order.js';
import {webInvoiceLine} from './web-order-invoice-line.js';
import {contractsQuery,bindContractExport} from './contract-list-export.js';
import {paidAttr} from './mobile-sales.js';
import {installQuoteView,installOrderView} from './mobile-doc-view.js';
import {installQuoteForm} from './mobile-quote-form.js';
import {openPriceImport} from './product-price-import.js';
import { initSapoBrowserConnect } from './sapo-browser-connect.js';
import {openSaleAdminHandoff} from './sale-admin-handoff.js';
import {initQrPhoneReceiver} from './pos-qr-phone.js';
import { fetchCatalogSnapshot } from './catalog-snapshot-loader.js';
import {requestOrderApproval,submissionSummary} from './order-submit.js';
import {printingCostRows,reviewQuotePrinting} from './quote-approval-printing.js';
import {createProductionFiles,mountProductionFiles} from './production-files.js';
import {initProductBrandFilter} from './product-brand-filter.js';
import {initWarehouseAssignment} from './warehouse-assignment.js';
import {initBulkQuoteDiscount,discountProduct} from './quote-bulk-discount.js';
import {saleLineHead,quoteProductLink,saleLineCell,saleDesignProblem,createSalePriceSuggestions,fetchSaleSuggestions} from './sale-quote-layout.js';
import {deliveryTone,deliveryIsOverdue,fulfilmentLegend,fulfilmentBadge,compactFulfilmentTable} from './fulfilment-display.js';
import {initWarehouseWorkspace} from './warehouse-workspace.js';
import { createNotificationFeed } from './notification-feed.js';
import {productThumbnailUrl,noteThumbnailFailure} from './product-images.js';
import {bindQuoteEditRequests} from './quote-edit-requests.js';
import {initOrderProducts} from './order-products.js';
import { createDeliveryCalendar, renderDeliveryProducts } from './delivery-calendar.js';
import {initCustomerCenter} from './customer-center.js';
import {openProvinceSharing} from './customer-province-sharing.js';
import {orderListExportSheets} from './order-list-export.js';
import {initWebOrderDocument,webDocumentMode} from './web-order-document.js';
import {renderWebOrderDetail} from './web-order-detail.js';
import {mountCashCollections} from './cash-collections.js';
import {returnStateText} from './order-return-summary.js';
import {mountContractLiquidation} from './contract-liquidation.js';
import { initQuoteStockWarnings } from './quote-stock-warning.js';
import { parseSkuQuantities, pasteRows } from './quote-paste.js';
import { hasCustomerListFilters, customerListQuery, fillCustomerProvinces, fillCustomerOwners, bindCustomerListFilters, updateCustomerFilterSummary } from './customer-list-filters.js';
import { openAppsheetCustomers } from './appsheet-customers.js';
import {openPriceLabels} from './price-labels.js';
import {ghnOrderSummary,posCodSettlementText} from './ghn-order-summary.js';
import {initProductDetail} from './product-detail.js';
import { createPageBack } from './page-back.js';
import { installQuickLookup } from './quick-lookup.js';
import { installChatFab } from './mobile-chat-fab.js';
import { navKeyForRoute } from './mobile-design.js';
import { bindForgotPassword } from './forgot-password.js';
import { mountTurnstile } from './turnstile.js';
import { apiFetch, writeFailureMessage, UNKNOWN_OUTCOME, readApiJson, invalidResponseError } from './api-transport.js';
import { createRequestPriority, isBackgroundRequest } from './request-priority.js';
import { recordApi, openSpeedDialog } from './speed-log.js';
import { createApiRegion, createRegionCanary, requestWithRegion } from './api-region.js';
import { createDbPoolCanary, runLoadTest } from './db-pool-canary.js';
import { createPageCache, isCacheable, isPassiveWrite } from './page-cache.js';
import { createCustomerSearch } from './customer-search.js';
import { openDueRepair } from './due-repair.js';
import { sendOnce } from './request-keys.js';
import { bindQuoteDeviceDraft } from './quote-device-draft.js';
import { createSessionResume } from './session-resume.js';
import { openMobileQuoteCapture } from './mobile-quote-capture.js';
import { createApprovalFeed } from './approval-feed.js';
import { initApprovalLauncher } from './approval-launcher.js';
import { installBusyButtons, withBusy } from './busy-buttons.js';
import { bindCustomerDuplicateCheck } from './customer-duplicate-check.js';
import { initReceivingCalendar } from './receiving-calendar.js';
import { documentSequence, nextDocumentNumber } from './document-number.js';
import { orderRecipient } from './order-notes.js';
import { customerFormFields } from './customer-form-fields.js';
import { initCustomerFormSteps } from './customer-form-steps.js';
import { bindCustomerTypeOptions } from './customer-type-options.js';
import { customerCreateProfile } from './customer-create-profile.js';
import { initPackingSupplierChoices } from './packing-supplier-choices.js';
import { initPackingEarlyRequest } from './packing-early-request.js';
import { reviewPurchaseCosts, missingPurchaseCost } from './purchase-cost-review.js';
import { confirmApprovalDebt, prepareOrderCosts } from './approval-preflight.js';
import { approvalProductTable } from './approval-product-table.js';
import { openPosOrderFlows } from './pos-order-flow.js';
import { openPosReturns } from './pos-returns.js';
import { openCrmReturns } from './crm-returns.js';
import { cancelGate } from './cancel-request.js';
import { openPosQuickCancel } from './pos-quick-cancel.js';
import { openBarcodeImport } from './barcode-import.js';
import { posOrderEditor, posCodReceipt, posPaymentText, posGhnEditNotice } from './pos-order-edit.js';
import { renderOrderLineDetails } from './order-line-details.js';
import { initCash } from './cash.js';
import { initShiftReports } from './shift-reports.js';
import { initPos } from './pos.js';
import { shortageRows, downloadShortagePdf } from './stock-shortage-pdf.js';
import { bindStockCheckFilter } from './stock-check-filter.js';
import { downloadExcel } from './sheet-export.js';
import { orderSapoAction } from './order-sapo.js';
import { sapoQuantityStatus, sapoQuantityToast } from './order-sapo-quantity.js';
import { initOrderPrintForm } from './order-print-form.js';
import { initQuoteSourcing } from './quote-sourcing.js';
import { initOrderCreate } from './order-create.js';
import { initDashboard } from './dashboard.js';
import { initProfit } from './profit.js';
import { initDeliveryTrips } from './delivery-trips.js';
import { initFeedback } from './feedback.js';
import { initAiChat } from './ai-chat.js';
import { initStoreReports } from './store-reports.js';
import { initWeeklyReports } from './weekly-reports.js';
import { initFlowMap } from './flow-map.js';
import { initSuppliers } from './suppliers.js';
import { initPurchases } from './purchases.js';
import { initEarlyRequestPage } from './early-request-page.js';
import { installSidebarGroups } from './sidebar-groups.js';
// Bách Ngân · Báo giá – giao diện dùng thử v2 (JS thuần, không cần build).
// Tính tiền dùng đúng hàm của máy chủ: quote-math.js được sinh từ src/modules/quotes/domain/quote-math.ts.
import { hydrateSnapshot, matchRanges, searchProducts as searchCatalog } from './product-search.js';
import { defaultPaymentTerms, withPaymentNotes } from './quote-payment.js';
import { setupNotifications } from './notify.js';
import { setupDataRefresh } from './auto-refresh.js';
import { installAppFeel } from './app-feel.js';
import { printSheet, resetPrintSheet, clearQuotePrint } from './print-page.js';
import { createPager } from './pager.js';
import { showAudit } from './audit-ui.js';
import { watchCsp } from './csp-report.js';
import { verifyBox, duePill, allocatePayments, installmentStatus } from './verify.js';
import { scanPickCode, openPickScanCamera } from './pick-scan.js';
import { orderReference, orderPrintData, orderSheetHtml, readEdits, downloadOrderExcel, sellerOf, SELLERS, SLIP_KINDS, packingPrintData, deliveryPrintData, transferPrintData, slipSheetHtml } from './order-print.js';
import { openContractDocs, validContractDate } from './contract-ui.js';
import { initTasks } from './tasks.js';
import { initCare } from './care.js';
import {initQuoteCarePrompt} from './quote-care-prompt.js';
import { initChat } from './chat.js';
import { setupPulse } from './pulse.js';
import { initInventory } from './inventory.js';
import { initStocktake } from './stocktake-workspace.js';
import { initTransfers, initStockMoves, initSellerConfig } from './stock-ops.js';
import { showOrderHolds } from './order-holds.js';
import { showOrderStockMode } from './order-stock-mode.js';
import { showOrderSourcing } from './order-sourcing.js';
import { initPermissions } from './permissions.js';
import { initKhoHome, initStockLookup } from './kho.js';
import { initCustomerDetail } from './customer-detail.js';
import { initProductAdmin } from './product-admin.js';
import { initProductActions } from './product-actions.js';
import { openSapoStockImport } from './sapo-stock-import.js';
import { initSapoPush } from './sapo-push.js';
import { initAvatars, avAttr, pickAvatar, primeAvatar } from './avatars.js';
import { initMemberDetail } from './member-detail.js';
import { initPayroll } from './payroll.js';
import {openSelfRevenueTargets} from './revenue-target-requests.js';
import { initMoneyInputs } from './money-input.js';
import { areaChip, pickAddressArea } from './address-area.js';
import { quoteStockSku, manualLineDescription, manualLineNote, totals, after, lineAmount, money2, profit, commissionOf, discounted, normalize, netPrice, defaultCostDiscount, purchasePrice, costModeOf, parsePurchaseCost, applyPurchaseCost, syncPurchaseCost, printingInfo, customerDiscount, printingWorkshops as DEFAULT_WORKSHOPS, brandDiscountKey } from './quote-math.js';
// Ô số tiền tự có dấu chấm ngăn cách khi gõ (money-input.js); code vẫn đọc số chưa định dạng từ ô gốc.
initMoneyInputs();
installBusyButtons(); // nút gửi API ghi tự khoá + vòng xoay đang xử lý (busy-buttons.js)

const API = document.querySelector('meta[name="bn-api"]')?.content
  || 'https://taceqfnsorewelsbdckg.supabase.co/functions/v1/baogia-v2-api/api/staff';
const SESSION_KEY = 'bn-v2-session';

// ---------------------------------------------------------------- tiện ích
const $ = s => document.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
installSidebarGroups();
const esc = v => String(v ?? '').normalize('NFC').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const vnd = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 });
const money = v => vnd.format(Math.round(Number(v) || 0));
// Đơn giá trên bản in luôn có 2 số lẻ (150.000,00 ₫); thành tiền và tổng vẫn làm tròn.
const unitVnd = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const unitMoney = v => unitVnd.format(Number(v) || 0);
const shortMoney = v => {
  const n = Number(v) || 0, a = Math.abs(n);
  if (a >= 1e9) return (n / 1e9).toLocaleString('vi-VN', { maximumFractionDigits: 2 }) + ' tỷ';
  if (a >= 1e6) return (n / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' tr';
  return money(n);
};
const fmtNum = (v, digits = 2) => Number.isFinite(v) ? new Intl.NumberFormat('vi-VN', { maximumFractionDigits: digits }).format(v) : '';
/** Đọc số kiểu Việt Nam: "1.250.000", "1,5", "12.5", "185000đ". Trả NaN nếu không hợp lệ. */
function parseNum(s) {
  let t = String(s ?? '').trim().replace(/[\s₫%]|đ|vnd/gi, '');
  if (!t) return 0;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  return /^-?\d*\.?\d+$/.test(t) ? Number(t) : NaN;
}
const todayIso = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const fmtDate = iso => { if (!iso) return ''; const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
function ago(iso) {
  const t = new Date(iso).getTime(); if (!t) return '';
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'vừa xong';
  if (s < 3600) return Math.floor(s / 60) + ' phút trước';
  if (s < 86400) return Math.floor(s / 3600) + ' giờ trước';
  if (s < 7 * 86400) return Math.floor(s / 86400) + ' ngày trước';
  return new Date(iso).toLocaleDateString('vi-VN');
}
const initials = name => String(name || '?').trim().split(/\s+/).slice(-2).map(w => w[0]).join('').toUpperCase() || '?';
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()));

// ---------------------------------------------------------------- hình ảnh
// Ảnh Google Drive: dùng ảnh thu nhỏ (link chia sẻ /file/d/<id> không hiển thị trực tiếp được), lỗi thì thử lh3.
const driveId = v => (String(v || '').match(/\/d\/([\w-]{10,})/) || String(v || '').match(/[?&]id=([\w-]{10,})/) || [])[1] || '';
const isDrive = v => { try { const h = new URL(v).hostname; return h === 'drive.google.com' || h === 'docs.google.com'; } catch { return false; } };
const displayImage = v => { const s = String(v || '').trim(), id = isDrive(s) && driveId(s); return id ? `https://drive.google.com/thumbnail?id=${id}&sz=w600` : s; };
const fallbackImage = v => { const id = isDrive(v) && driveId(v); return id ? `https://lh3.googleusercontent.com/d/${id}=w600` : ''; };
const PLACEHOLDER = '<svg viewBox="0 0 24 24"><path d="M4 5h16v14H4z M4 15l4-4 4 4 3-3 5 5 M15 9h.01"/></svg>';
/** Ảnh được phép lưu trong báo giá (như máy chủ kiểm tra): https hoặc ảnh JPEG/PNG/WebP nhúng. */
const savableImage = v => /^https:\/\//i.test(v || '') || /^data:image\/(jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(v || '');
// Chỉ nhận ảnh https:// hoặc data:image (như trang khách) – ảnh từ Sapo / file nhập có thể là URL bất kỳ.
const imgTag = (url, cls = 'thumb') => {
  if (!/^(https:\/\/|data:image\/)/i.test(url || '')) return `<span class="${cls}">${PLACEHOLDER}</span>`;
  const original = displayImage(url), source = cls.includes('big') ? original : productThumbnailUrl(original);
  const fallback = source !== original ? original : fallbackImage(url);
  return `<img class="${cls}" src="${esc(source)}" data-fallback="${esc(fallback)}" alt="" loading="lazy" decoding="async" ${cls.includes('big') ? '' : 'width="64" height="64"'} referrerpolicy="no-referrer">`;
};
// Ảnh lỗi: thử nguồn dự phòng một lần, sau đó thay bằng biểu tượng.
document.addEventListener('error', e => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.classList.contains('thumb')) return;
  if (img.dataset.fallback) { noteThumbnailFailure(img.currentSrc || img.src); img.src = img.dataset.fallback; img.dataset.fallback = ''; return; }
  const span = document.createElement('span'); span.className = img.className + ' broken'; span.title = 'Không tải được ảnh'; span.innerHTML = PLACEHOLDER;
  img.replaceWith(span);
}, true);
/** Thu nhỏ ảnh tải lên thành JPEG (mặc định cạnh dài ≤ 800px, ≤ ~180 KB) để lưu trong báo giá. */
function compressImage(file, steps = [[800, .8], [640, .72], [480, .65], [360, .6]], limit = 240000, tooBig = 'Ảnh quá lớn. Vui lòng dùng link ảnh Google Drive.') {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không đọc được file ảnh.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('File không phải ảnh hợp lệ.'));
      img.onload = () => {
        try {
          for (const [max, q] of steps) {
            const scale = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
            c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
            c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
            const url = c.toDataURL('image/jpeg', q);
            if (url.startsWith('data:image/jpeg;base64,') && url.length <= limit) return resolve(url);
          }
          reject(new Error(tooBig));
        } catch { reject(new Error('Không nén được ảnh. Vui lòng chọn lại.')); }
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/** Số tiền bằng chữ (đồng). */
function moneyWords(value) {
  const n = Math.round(Math.abs(Number(value) || 0));
  if (!n) return 'Không đồng';
  const D = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
  const read3 = (x, full) => {
    const h = Math.floor(x / 100), t = Math.floor(x / 10) % 10, u = x % 10, out = [];
    if (full || h) out.push(D[h] + ' trăm');
    if (t > 1) { out.push(D[t] + ' mươi'); if (u === 1) out.push('mốt'); else if (u === 4) out.push('tư'); else if (u === 5) out.push('lăm'); else if (u) out.push(D[u]); }
    else if (t === 1) { out.push('mười'); if (u === 5) out.push('lăm'); else if (u) out.push(D[u]); }
    else if (u) { if (full || h) out.push('lẻ'); out.push(D[u]); }
    return out.join(' ');
  };
  const below1e9 = (x, started) => {
    const out = [];
    [[Math.floor(x / 1e6) % 1000, 'triệu'], [Math.floor(x / 1e3) % 1000, 'nghìn'], [x % 1000, '']].forEach(([g, unit]) => {
      if (!g) return;
      out.push(read3(g, started) + (unit ? ' ' + unit : '')); started = true;
    });
    return out.join(' ');
  };
  const read = (x, started) => {
    const ty = Math.floor(x / 1e9), rest = x % 1e9, parts = [];
    if (ty) parts.push(read(ty, started) + ' tỷ');
    if (rest) parts.push(below1e9(rest, started || ty > 0));
    return parts.join(' ');
  };
  const s = read(n, false);
  return s.charAt(0).toUpperCase() + s.slice(1) + ' đồng';
}

// ---------------------------------------------------------------- thông báo & xác nhận
function toast(text, kind = 'ok') {
  const el = document.createElement('div');
  el.className = 'toast ' + kind; el.textContent = text;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), kind === 'err' ? 6000 : 3500);
  window.dispatchEvent(new Event('ui:toast')); // mở khoá nút xuất file đang chờ (busy-buttons.js)
}
// Lỗi giao diện ngoài dự kiến: hiện lên màn hình để người dùng chụp gửi lại (không im lặng).
let lastUiError = '';
function reportUiError(err) {
  const msg = String(err?.message || err || 'Lỗi không rõ');
  if (msg === lastUiError || /ResizeObserver|Script error/i.test(msg)) return;
  lastUiError = msg; setTimeout(() => { lastUiError = ''; }, 5000);
  toast('Lỗi giao diện: ' + msg, 'err');
}
window.addEventListener('error', e => { if (e.error || e.message) reportUiError(e.error || e.message); });
window.addEventListener('unhandledrejection', e => reportUiError(e.reason));
/**
 * Hộp xác nhận. Chống bấm nhầm cho thao tác xoá / huỷ (`danger`):
 *  - con trỏ đặt sẵn ở nút "Không" (Enter / chạm đúp không xoá nhầm);
 *  - nút xoá khoá `delay` ms đầu (đếm ngược) để kịp đọc;
 *  - `typeToConfirm`: phải gõ đúng mã (vd số báo giá) mới bấm được – dùng cho dữ liệu quan trọng, không khôi phục được.
 */
const foldText = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/\s+/g, '');
function confirmBox(text, { title = 'Xác nhận', ok = 'Đồng ý', danger = false, delay = danger ? 1500 : 0, typeToConfirm = '', mobileAllowed = false } = {}) {
  const dlg = $('#confirm-dialog'), okBtn = $('#confirm-ok'), cancelBtn = $('#confirm-cancel'), wrap = $('#confirm-type'), input = $('#confirm-type-input');
  if(mobileAllowed){dlg.setAttribute('data-mobile-confirmation-page','');okBtn.classList.remove('mobile-desktop-only');cancelBtn.classList.remove('mobile-desktop-only');}else dlg.removeAttribute('data-mobile-confirmation-page');
  $('#confirm-title').textContent = title; $('#confirm-text').textContent = text;
  okBtn.classList.toggle('danger-bg', danger); cancelBtn.textContent = danger ? 'Không, giữ lại' : 'Huỷ';
  wrap.hidden = !typeToConfirm; input.value = '';
  if (typeToConfirm) $('#confirm-type-code').textContent = typeToConfirm;
  let wait = Math.ceil(delay / 1000), timer = 0;
  const typed = () => !typeToConfirm || foldText(input.value) === foldText(typeToConfirm);
  const draw = () => { okBtn.textContent = wait > 0 ? `${ok} (${wait})` : ok; okBtn.disabled = wait > 0 || !typed(); };
  draw();
  if (wait > 0) timer = setInterval(() => { wait--; draw(); if (wait <= 0) clearInterval(timer); }, 1000);
  return new Promise(resolve => {
    const done = v => { clearInterval(timer); dlg.close();dlg.removeAttribute('data-mobile-confirmation-page'); okBtn.onclick = cancelBtn.onclick = input.oninput = input.onkeydown = null; okBtn.disabled = false; okBtn.textContent = ok; resolve(v); };
    okBtn.onclick = () => { if (!okBtn.disabled) done(true); }; cancelBtn.onclick = () => done(false);
    input.oninput = draw; input.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); if (!okBtn.disabled) done(true); } };
    dlg.oncancel = e => { e.preventDefault(); done(false); };
    dlg.showModal(); (typeToConfirm ? input : danger ? cancelBtn : okBtn).focus();
  });
}
$$('[data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));
/** Hộp nhập lý do (trả lại báo giá…): trả chuỗi đã nhập (≥ 3 ký tự), hoặc null khi bấm Huỷ. */
function reasonBox({ title, text = '', placeholder = '', ok = 'Gửi', deliveryAddress }) {
  const dlg = document.createElement('dialog'); dlg.className = 'modal narrow';
  dlg.innerHTML = `<form method="dialog"><div class="modal-head"><h2></h2></div><div class="modal-body"><p class="muted"></p>
    <textarea name="reason" rows="3" required minlength="3" maxlength="500" style="width:100%"></textarea></div>
    <div class="modal-foot"><button type="button" class="btn secondary" data-act="no">Huỷ</button><button class="btn primary" data-act="ok"></button></div></form>`;
  dlg.querySelector('h2').textContent = title; dlg.querySelector('.modal-body > p').textContent = text;
  const input = dlg.querySelector('textarea'); input.placeholder = placeholder; input.setAttribute('aria-label', title); dlg.querySelector('[data-act=ok]').textContent = ok;
  const isAddress = deliveryAddress !== undefined;
  if (isAddress) {
    input.required = false;
    input.minLength = 0;
    input.maxLength = 2000;
    input.value = deliveryAddress;
  }
  document.body.append(dlg);
  return new Promise(resolve => {
    const done = v => { dlg.close(); dlg.remove(); resolve(v); };
    dlg.querySelector('form').onsubmit = e => { e.preventDefault(); const v = input.value.trim(); if (isAddress || v.length >= 3) done(v); else input.reportValidity(); };
    dlg.querySelector('[data-act=no]').onclick = () => done(null);
    dlg.oncancel = e => { e.preventDefault(); done(null); };
    dlg.showModal(); input.focus();
  });
}
/**
 * Hộp chụp ảnh xác nhận (đã giao hàng, hàng NCC bị hỏng…): 0–3 ảnh nén JPEG. `min` = số ảnh bắt buộc.
 * Trả mảng data URL, hoặc null khi bấm Huỷ.
 */
/** `cost` (xác nhận "Đã giao", trừ GHN): bắt buộc ai chở + chi phí thực tế; kết quả trả về mảng ảnh kèm `.cost = {carrier, shippingFee}`. */
function photoBox({ title, text = '', min = 1, max = 3, ok = 'Lưu', cost = null }) {
  const dlg = document.createElement('dialog'); dlg.className = 'modal narrow photo-box';
  dlg.innerHTML = `<div class="modal-head"><h2></h2></div><div class="modal-body"><p class="muted"></p>
    ${cost ? `<div class="form-grid ship-cost"><label>Ai chở *<input name="carrier" list="ship-cost-carriers" maxlength="200" autocomplete="off" placeholder="Xe công ty, Lalamove, chành…"></label>
      <label>Chi phí chuyến (đ) *<input name="fee" inputmode="numeric" autocomplete="off" placeholder="VD 150.000"></label>
      <datalist id="ship-cost-carriers"><option value="Xe công ty"><option value="Lalamove"><option value="Khách tự lấy"></datalist>
      <p class="small muted">Chi phí thực tế của chuyến (xe công ty: xăng + công tài xế ước tính). Chỉ "Khách tự lấy" được để 0 đ. Để trống nếu đã nhập lúc lên lịch.</p></div>` : ''}
    <label class="btn secondary big-btn pick-photo">📷 Chụp / chọn ảnh<input type="file" accept="image/*" capture="environment" multiple hidden></label>
    <div class="pack-photos"></div><p class="small muted photo-box-hint"></p></div>
    <div class="modal-foot"><button type="button" class="btn secondary" data-act="no">Huỷ</button><button type="button" class="btn primary" data-act="ok"></button></div>`;
  dlg.querySelector('h2').textContent = title; dlg.querySelector('.modal-body > p').textContent = text; dlg.querySelector('[data-act=ok]').textContent = ok;
  document.body.append(dlg);
  const photos = [], box = dlg.querySelector('.pack-photos'), okBtn = dlg.querySelector('[data-act=ok]'), hint = dlg.querySelector('.photo-box-hint');
  const draw = () => {
    box.innerHTML = photos.map((u, i) => `<span class="pack-photo"><img src="${esc(u)}" alt="Ảnh ${i + 1}"><button type="button" class="icon-btn danger" data-i="${i}" aria-label="Bỏ ảnh ${i + 1}">×</button></span>`).join('');
    okBtn.disabled = photos.length < min;
    hint.textContent = photos.length < min ? `Cần ít nhất ${min} ảnh.` : `${photos.length}/${max} ảnh.`;
  };
  draw();
  dlg.querySelector('input[type=file]').addEventListener('change', async e => {
    const files = [...e.target.files]; e.target.value = '';
    for (const f of files) {
      if (photos.length >= max) { toast(`Tối đa ${max} ảnh.`, 'err'); break; }
      try { photos.push(await compressImage(f, [[1280, .72], [1024, .68], [800, .62], [640, .6]], 450000, 'Ảnh quá lớn, chụp lại giúp.')); } catch (ex) { toast(ex.message, 'err'); }
    }
    draw();
  });
  box.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) { photos.splice(Number(b.dataset.i), 1); draw(); } });
  const carrierInput = dlg.querySelector('[name=carrier]'), feeInput = dlg.querySelector('[name=fee]');
  if (cost) {
    carrierInput.value = cost.carrier || ''; feeInput.value = cost.fee > 0 ? Number(cost.fee).toLocaleString('vi-VN') : '';
    api('/shipping-carriers').then(r => { const list = dlg.querySelector('datalist'); for (const c of r.carriers || []) list.append(Object.assign(document.createElement('option'), { value: c.name })); }).catch(() => {});
  }
  return new Promise(resolve => {
    const done = v => { dlg.close(); dlg.remove(); resolve(v); };
    okBtn.onclick = () => {
      if (!cost) return done([...photos]);
      const carrier = carrierInput.value.trim(), fee = Number(feeInput.value.replace(/[^\d]/g, '')), pickup = ['khach tu lay','khach ghe lay','khach len nm lay'].includes(carrier.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/\s+/g,' '));
      if (!carrier) { toast('Nhập ai chở chuyến này.', 'err'); carrierInput.focus(); return; }
      // Để trống: máy chủ giữ chi phí đã nhập lúc lên lịch (nếu có), chưa có thì báo bắt buộc nhập.
      if (feeInput.value.trim() !== '' && !(fee > 0 || pickup && fee === 0)) { toast(pickup ? 'Nhập chi phí (0 nếu khách tự lấy).' : 'Chi phí chuyến giao phải lớn hơn 0.', 'err'); feeInput.focus(); return; }
      done(Object.assign([...photos], { cost: { carrier, ...(feeInput.value.trim() === '' ? {} : { shippingFee: fee }) } }));
    };
    dlg.querySelector('[data-act=no]').onclick = () => done(null);
    dlg.oncancel = e => { e.preventDefault(); done(null); };
    dlg.showModal();
  });
}

// ---------------------------------------------------------------- gọi API
let token = '';
// Giữ đăng nhập sau khi đóng app / tab: lưu ở localStorage (sessionStorage bị xoá mỗi lần đóng, nhất là app trên iPhone).
// Máy chủ tự gia hạn phiên khi còn dùng; chỉ bấm Đăng xuất, đổi mật khẩu hoặc bỏ app quá 7 ngày mới phải đăng nhập lại.
try { token = localStorage.getItem(SESSION_KEY) || sessionStorage.getItem(SESSION_KEY) || ''; if (token) { localStorage.setItem(SESSION_KEY, token); sessionStorage.removeItem(SESSION_KEY); } } catch { /* trình duyệt chặn lưu trữ */ }
const saveToken = t => { const next=t||'';if(next!==token||!next){sessionResume.clear();clearPageCache();}token=next;try { if (token) localStorage.setItem(SESSION_KEY, token); else { localStorage.removeItem(SESSION_KEY); sessionStorage.removeItem(SESSION_KEY); } } catch { /* bỏ qua */ } };
const sessionResume=createSessionResume({storage:()=>localStorage,readToken:()=>token,verify:()=>api('/me'),open:openWorkspace,refresh:refreshWorkspaceUser});

const requestPriority = createRequestPriority();
createApiRegion(); // ép vùng tự học đã tắt (sự cố 30/10) – gọi để xoá vùng cũ còn lưu trên máy
// Thử pooler có kiểm soát (Manager bật trên máy mình trong "Đo tốc độ"); máy chủ chưa có secret thử thì bỏ qua header.
const dbPoolCanary = createDbPoolCanary();
// isManager / state khai báo sau: lượt gọi sớm lúc khởi động (trước khi có state) không gửi header thử.
const managerPoolHeaders = () => { try { return isManager() ? dbPoolCanary.headers() : {}; } catch { return {}; } };
const regionCanary = createRegionCanary({ onDisabled: () => toast('Kết nối chậm – đã tạm chuyển máy chủ dự phòng, sẽ tự kiểm tra lại kết nối.', 'err') });
// Mạng có lại / quay lại tab: lượt đọc kế tiếp thử lại máy chủ cạnh CSDL ngay (không chờ hết thời gian chờ).
window.addEventListener('online', () => regionCanary.wake());
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') regionCanary.wake(); });
/** Một lượt GET đo tải (không qua hàng đợi ưu tiên / bộ đệm / thử lại): chọn pooler hay kết nối trực tiếp cho riêng lượt này. */
async function dbPoolProbe(path, { pool = false } = {}) {
  const started = performance.now();
  const res = await fetch(API + path, { headers: { authorization: 'Bearer ' + token, ...(regionCanary.enabled() ? { 'x-region': regionCanary.current() } : {}), ...(pool ? { 'x-db-pool': 'pooler' } : {}) } });
  await res.text();
  return { ms: performance.now() - started, status: res.status, timing: res.headers.get('server-timing') || '' };
}
// Đổi tài khoản / đăng xuất: xoá bộ đệm (cả bản lưu trên máy) – saveToken có thể chạy trước khi dòng dưới được khởi tạo.
function clearPageCache() { try { pageCache.clear(); } catch { /* chưa khởi tạo */ } }
const pageCache = createPageCache({ storage: { local: () => localStorage, session: () => sessionStorage } }); // trang mở lại hiện ngay, giữ qua tải lại trang (page-cache.js)
// Tìm khách ở hai ô chọn khách: kết quả đã có / lọc được trên máy thì hiện ngay, còn lại mới hỏi máy chủ (customer-search.js).
const customerSearch = createCustomerSearch({ api });
class ApiError extends Error { constructor(message, status, code) { super(message); this.status = status; this.code = code; } }
/** Gọi API; lời gọi ghi khoá nút vừa bấm tới khi xong (busy-buttons.js – chống bấm trùng, có vòng xoay đang xử lý). */
function api(path, method = 'GET', body, { fresh = false, isCurrent } = {}) {
  // Trang đã mở gần đây: hiện ngay bản đệm, tải bản mới ở nền, khác thì vẽ lại (page-cache.js).
  if (isCacheable(path, method)) {
    const access = state.packingSession?.signal;
    const session = token, hit = !fresh && pageCache.get(path, session);
    if (hit) { if (!hit.recent) revalidate(path, session, location.hash); return Promise.resolve(hit.data); }
    return withBusy(method, apiRequest(path, method, body, isCurrent), path).then(data => { if (session === token && !access?.aborted && (!isCurrent || isCurrent())) pageCache.set(path, session, data); return data; });
  }
  const request = withBusy(method, apiRequest(path, method, body), path);
  // Mọi lệnh ghi (kể cả lỗi – có thể máy chủ đã lưu) làm bản đệm cũ đi: lần mở sau lấy dữ liệu mới.
  if (method !== 'GET' && !isPassiveWrite(path)) { const stale = () => { pageCache.clear(); customerSearch.clear(); }; request.then(stale, stale); }
  return request;
}
/** Tải bản mới của trang đang hiện từ bản đệm; khác bản đệm và vẫn đang ở trang đó thì làm mới trang. */
function revalidate(path, session, hash) {
  const access = state.packingSession?.signal;
  apiRequest(path).then(data => {
    if (session !== token || access?.aborted) return;
    if (pageCache.set(path, session, data) && location.hash === hash) dataRefresh.changed();
  }).catch(e => {
    // Mất quyền / bản ghi đã xoá: bỏ bản đệm và vẽ lại trang (trang tự báo lỗi hoặc chuyển đi) thay vì giữ dữ liệu cũ.
    // Phiên hết hạn (401): bỏ bản đệm; màn hình đăng nhập đã được apiRequest mở.
    if (!access?.aborted && session === token && [401, 403, 404, 410].includes(e?.status)) { pageCache.drop(path); if (e.status !== 401 && location.hash === hash) dataRefresh.changed(); }
    /* mạng lỗi / 5xx: giữ bản đang hiện, lần sau thử lại */
  });
}
async function apiRequest(path, method = 'GET', body, isCurrent, cache) {
  const headers = { 'content-type': 'application/json' };
  const requestRoute = location.hash;
  const requestToken = token;
  if (requestToken) headers.authorization = 'Bearer ' + requestToken;
  let res;
  // Trang đang mở tải trước; số đếm menu, chuông, nhịp kiểm tra… chờ một nhịp (request-priority.js).
  // Máy chủ cạnh CSDL (mặc định bật, api-region.js): thêm header x-region; lỗi là tắt và giữ tắt trên máy này.
  let sentAt = 0, sentWall = 0;
  // Đo tốc độ: từng lần gửi thật (thử lại khi quá giờ / 502–504, chuyển máy chủ dự phòng) – để không gộp chúng vào "mạng".
  const attempts = [];
  const send = (regionHeaders, readPolicy) => requestPriority.run(isBackgroundRequest(path, method), () => { if (!sentAt) { sentAt = performance.now(); sentWall = Date.now(); } const region = !!regionHeaders?.['x-region']; return apiFetch(API + path, { method, ...(cache ? {cache} : {}), headers: { ...headers, ...regionHeaders, ...managerPoolHeaders() }, body: body === undefined ? undefined : JSON.stringify(body) }, { ...readPolicy, onAttempt: a => attempts.push({ ...a, region }) }); });
  try { res = await requestWithRegion(regionCanary, send, {read: method === 'GET'}); }
  catch {
    throw method === 'GET' ? new ApiError('Chưa kết nối được máy chủ. Vui lòng kiểm tra mạng rồi thử lại.', 0) : new ApiError(writeFailureMessage(body), 0, UNKNOWN_OUTCOME);
  }
  const headersAt = performance.now();
  // Thân không đọc được (HTML, JSON cụt, rỗng) → null; xử lý bên dưới, không bao giờ trả như dữ liệu thành công.
  const data = await readApiJson(res);
  recordApi({ path, method, ms: performance.now() - sentAt, status: res.status, serverTiming: res.headers?.get('server-timing'), readMs: performance.now() - headersAt, attempts, wallMs: Date.now() - sentWall }); // menu → Đo tốc độ
  // Phản hồi của phiên cũ không được xoá / thay thế phiên vừa đăng nhập.
  const sameSession = requestToken === token;
  // Phản hồi thuộc phiên trước (vừa đổi tài khoản): không trả dữ liệu cho phiên mới. Mã 409 (không phải 0) để màn hình không coi là
  // "chưa rõ đã lưu" rồi gửi lại lệnh của người trước bằng tài khoản mới.
  if (!sameSession) throw new ApiError('Phiên đăng nhập đã thay đổi; kết quả thuộc phiên trước.', 409, 'STALE_SESSION');
  if (!data) {
    if (res.status === 401 && requestToken && !['/login', '/activate', '/password', '/logout'].includes(path)) showAuth('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
    // Lệnh ghi: có thể máy chủ đã lưu hoặc lệnh chưa tới máy chủ → "chưa rõ" như mất mạng (giữ form, giữ mã chống lặp).
    throw invalidResponseError(method, res.status, body, (message, code, status) => new ApiError(message, status, code));
  }
  if (sameSession && data.sessionToken !== undefined) saveToken(data.sessionToken);
  if (!res.ok) {
    if (res.status === 401 && requestToken && sameSession && !['/login', '/activate', '/password', '/logout'].includes(path)) { showAuth('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'); }
    throw new ApiError(data.error || 'Không thực hiện được thao tác.', res.status, data.code);
  }
  if (state.user && sameSession && (!isCurrent || isCurrent())) {
    if (method !== 'GET' && /^\/(quotes|orders|contracts|purchase-orders|stock-transfers|customers|products|cash|pos)(\/|\?|$)/.test(path)) approvalUi?.scheduleRefresh();
    if(method!=='GET'&&state.user?.role==='manager'&&/^\/(packing|stock-transfers|purchase-orders|purchase-early-requests)(\/|$)/.test(path))globalThis.dispatchEvent?.(new CustomEvent('crm:warehouse-source-written',{detail:{path,method,data,body}}));
    if (method === 'GET') dataRefresh.observe(path, data, requestRoute);
    else if (/^\/(quotes|orders|contracts|deliveries|payments|stock-requests|stock-transfers|packing|purchase-orders|purchase-early-requests|supplier-receipts|supplier-payments|customers|products|tasks|care|customer-care|admin\/members|hr|payroll)(\/|\?|$)/.test(path)) dataRefresh.afterWrite(); // một lần làm mới (gồm số đếm menu) sau ~1 giây, không đọc lại 7–20 API nối đuôi
  }
  return data;
}
// CSP chỉ báo cáo: vi phạm gửi về máy chủ khi đã đăng nhập.
watchCsp(r => { if (!token) return false; api('/csp-report', 'POST', r).catch(() => {}); return true; });

initAvatars(api); // ô nào có data-av tự hiện ảnh đại diện

// ---------------------------------------------------------------- trạng thái
let approvalUi = null;
const state = {
  user: null, quotes: null, customers: null, members: null, positions: [],
  quoteFilter: { q: '', type: '', owner: '', status: '', employee: '', from: '', to: '', sort: 'created' },
  customerQuery: '', customerTotal: 0, memberQuery: '', memberStatus: '',
  products: null, productTotal: 0, productQuery: '', productBrand: '', productBrands: [], productWarehouse: '', productMinStock: '', policies: [], warehouses: [], selected: new Map(),
};
const isManager = () => state.user?.role === 'manager';
const canUpdateProducts = () => ['manager', 'employee'].includes(state.user?.role);
/** Phê duyệt (báo giá, khách mới, sản phẩm mới, đơn / HĐKT, đơn mua NCC): Manager hoặc người được Manager bật cờ "Được duyệt". Máy chủ kiểm lại. */
const canApprove = () => isManager() || state.user?.approver === true;
/** Tài khoản Kho (chức vụ "warehouse"): chỉ các trang cần cho kho – Công việc, Lịch giao hàng, Phiếu đóng gói, Sản phẩm, Tin nhắn. */
const isWarehouse = () => state.user?.role === 'employee' && state.user?.positionId === 'warehouse';
/**
 * Quyền theo chức vụ (trang Phân quyền – máy chủ trả trong /me, kiểm tra lại ở mọi API). Manager luôn có mọi quyền.
 * Máy chủ chưa có bảng quyền (chưa chạy migration 0065) thì dùng đúng quyền cũ theo chức vụ.
 */
const OFFICE_PAGES = ['page.quotes', 'page.orders', 'page.order-products', 'page.contracts', 'page.deliveries', 'page.receivables', 'page.customers', 'page.care', 'page.stock-requests', 'page.dashboard', 'page.flow', 'page.purchases'];
const legacyPerms = () => isWarehouse() ? ['page.deliveries', 'page.purchases', 'page.packing', 'page.stock-lookup', 'purchases.receive']
  : state.user?.positionId === 'accounting' ? [...OFFICE_PAGES, 'page.sepay', 'purchases.prices', 'purchases.pay', 'suppliers.edit'] : OFFICE_PAGES;
const can = key => isManager() || (Array.isArray(state.user?.perms) ? state.user.perms : legacyPerms()).includes(key);
/** Trang (#/…) → quyền cần có. Trang không có ở đây (Công việc, Sản phẩm…) ai cũng vào được. */
const PAGE_PERM = {
  sepay: 'page.sepay', 'product-custody':'page.product-custody', cash: 'page.cash', pos: 'pos.sell', 'shift-reports': 'pos.sell',
  quotes: 'page.quotes', editor: 'page.quotes', orders: 'page.orders', 'order-products':'page.order-products', contracts: 'page.contracts', receiving: 'page.purchases', deliveries: 'page.deliveries', trips: 'deliveries.plan', receivables: 'page.receivables', cashbook: 'page.cashbook',
  customers: 'page.customers', customer: 'page.customers', care: 'page.care', 'stock-requests': 'page.stock-requests', dashboard: 'page.dashboard', flow: 'page.flow',
  purchases: 'page.purchases', 'early-requests': 'purchases.early-view', packing: 'page.packing', 'stock-lookup': 'page.stock-lookup', inventory: 'inventory.view', stocktake: 'inventory.view', suppliers: 'suppliers.edit', permissions: 'perm.manage',
};
/** Giá bán: người làm báo giá / đơn / HĐKT (khớp máy chủ – Kho không nhận giá). */
const seesPrices = () => isManager() || can('page.quotes') || can('page.orders') || can('page.contracts');
const canAccounting = () => isManager() || state.user?.role === 'employee' && state.user?.positionId === 'accounting';
const canPurchasePage=()=>isManager()||['accounting','sale-admin','sales-ml','sales-lock'].includes(state.user?.positionId)&&can('page.purchases');
const canPage = view => view==='assigned' ? (isManager() || (state.user?.role==='employee' && state.user.positionId==='sale-admin')) && can('page.orders') && can('page.contracts') :
  view==='receiving'?(isWarehouse()?can('purchases.receive'):canPurchasePage()):['purchases','early-requests'].includes(view)?canPurchasePage()&&(!PAGE_PERM[view]||can(PAGE_PERM[view])):view === 'accounting' ? canAccounting() : view === 'finance' ? isManager() : view === 'order' ? can('page.orders') || can('page.contracts') || can('page.receivables') : !PAGE_PERM[view] || can(PAGE_PERM[view]);
/** Link "#/<trang>/<id>" mở được với quyền hiện tại (cùng cách `route()` đổi trang chi tiết) – không thì hiện chữ, không đưa người dùng về trang chủ. */
const linkAllowed = hash => {
  const [view, id] = String(hash).replace(/^#\//, '').split(/[/?]/);
  const detail = id && view === 'quotes' ? 'editor' : id && (view === 'orders' || view === 'contracts') ? 'order' : id && view === 'customers' ? 'customer' : id && view === 'packing' ? 'packing-slip' : view;
  return canPage(detail);
};
/** Danh bạ NCC: Manager và chức vụ có quyền "Danh bạ NCC" (mặc định Kế toán; máy chủ kiểm lại). */
const canEditSuppliers = () => can('suppliers.edit');
/** Kết quả huỷ vận đơn GHN kèm khi huỷ đơn / chuyến Ship COD quầy Lock (máy chủ: pos-ghn-cancel.ts). */
const ghnCancelNote = r => !r?.ghnCancel ? '' : (r.ghnCancel.cancelled.length ? ` Đã huỷ vận đơn GHN ${r.ghnCancel.cancelled.join(', ')}.` : '')
  + (r.ghnCancel.errors.length ? ` Chưa huỷ được trên GHN: ${r.ghnCancel.errors.map(e => e.code + ' – ' + e.message).join('; ')}. Huỷ trên trang GHN.` : '');
const KHO_HOME = '#/kho';
/** Kế toán: chức vụ "accounting". */
const isAccountant = () => state.user?.role === 'employee' && state.user?.positionId === 'accounting';
/** NVBH ML/LOCK có lối tắt POS trên Trang chủ khi được cấp quyền bán hàng. */
const isCounterSales = () => state.user?.role === 'employee' && ['sales-ml', 'sales-lock'].includes(state.user?.positionId) && can('pos.sell');
/** Nhân viên Kho vào không gian công việc riêng; các chức vụ khác giữ Trang chủ chung. */
const homeHash = () => isWarehouse() ? KHO_HOME : '#/home';
let loginToHome = false;

// ---------------------------------------------------------------- đăng nhập / kích hoạt
bindForgotPassword({button:$('#forgot-password'),api,email:()=>$('#email').value});
// Chống bot ở đăng nhập (chỉ khi máy chủ đã bật Turnstile).
const loginBot = mountTurnstile({ api, before: $('#login-button'), action: 'login' });
const hashParams = () => new URLSearchParams(location.hash.slice(1));
let activation = /(^|&)token=/.test(location.hash.slice(1)) ? hashParams().get('token') : null;

function showAuth(message = '', { keepToken = false } = {}) {
  if (typeof productBrandFilter !== 'undefined') productBrandFilter?.close();
  const auth = $('#auth'), opening = auth.hidden;
  if (typeof shiftReportsUi !== 'undefined') shiftReportsUi?.close();
  if (typeof financeUi !== 'undefined') financeUi?.close();
  if (typeof sepayUi !== 'undefined') sepayUi?.close();
  if (typeof accountingUi !== 'undefined') accountingUi?.close();
  if (typeof suppliersUi !== 'undefined') suppliersUi?.close();
  if(typeof khoHomeUi!=='undefined')khoHomeUi?.close();
  if(typeof warehouseAssignmentUi!=='undefined')warehouseAssignmentUi?.close();
  stocktakeUi?.close();
  state.packingSession?.abort();
  state.user = null; dataRefresh?.stop(); if (!keepToken) saveToken('');
  homeUi?.reset(); homeReminderUi?.reset(); homeNotifications?.clear(); notifier?.reset(); tasksUi?.resetQuick();
  $('#workspace').hidden = true; $('#auth').hidden = false; $('#chat-launcher').hidden = true; $('#reminder-launcher').hidden = true; approvalUi?.stop(); if (typeof storeUi !== 'undefined') storeUi?.stop(); if (chatUi) chatUi.hide(); if (typeof pulse !== 'undefined') pulse.stop(); if (typeof qrPhoneUi !== 'undefined') qrPhoneUi?.stop();
  $('#auth-error').textContent = message;
  if (!activation) { $('#auth-title').textContent = 'Đăng nhập nhân viên'; }
  // Chỉ tự đặt con trỏ khi vừa mở form; không giành focus người dùng đã chọn.
  if (opening) setTimeout(() => {
    if (auth.hidden || auth.contains(document.activeElement)) return;
    ($('#email').value ? $('#password') : $('#email')).focus();
  }, 0);
}
function setupActivationForm() {
  $('#auth-title').textContent = 'Đặt mật khẩu';
  $('#auth-note').textContent = 'Chào mừng! Đặt mật khẩu cho tài khoản của anh/chị (từ 8 ký tự).';
  $('#login-button').textContent = 'Kích hoạt & đăng nhập';
  $('#password').autocomplete = 'new-password';
  $('#password2-label').hidden = false; $('#password2').required = true;
  const email = hashParams().get('email');
  if (email) { $('#email').value = email; $('#email').readOnly = true; }
}
$('#show-password').addEventListener('change', e => { for (const id of ['#password', '#password2']) $(id).type = e.target.checked ? 'text' : 'password'; });
$('#login-form').addEventListener('submit', async e => {
  e.preventDefault();
  const email = $('#email').value.trim(), password = $('#password').value, err = $('#auth-error');
  err.textContent = '';
  if (!/^\S+@\S+\.\S+$/.test(email)) { err.textContent = 'Vui lòng nhập email hợp lệ.'; return; }
  if (password.length < 8) { err.textContent = 'Mật khẩu cần ít nhất 8 ký tự.'; return; }
  if (activation && password !== $('#password2').value) { err.textContent = 'Hai lần nhập mật khẩu chưa khớp.'; return; }
  const btn = $('#login-button'); btn.disabled = true;
  try {
    if (activation) {
      await api('/activate', 'POST', { token: activation, password });
      activation = null; history.replaceState(null, '', location.pathname + '#/quotes');
    }
    await api('/login', 'POST', { email, password, turnstileToken: loginBot.token() });
    $('#password').value = ''; $('#password2').value = '';
    await enter();
  } catch (ex) { err.textContent = ex.message; loginBot.reset(); }
  finally { btn.disabled = false; }
});

async function enter() {
  loginToHome = true;
  try { await sessionResume.resume({useCache:false}); }
  finally { loginToHome = false; }
}
// /me exposes positionName as position. POS also scopes store access by this name.
function workspaceAccess(user) {
  const perms = Array.isArray(user?.perms) ? [...new Set(user.perms)].sort() : null;
  return JSON.stringify([user?.id,user?.role,user?.positionId,user?.position,perms,user?.approver,user?.dataScope,user?.departmentId]);
}
function applyWorkspaceUser(user) {
  if (state.user && workspaceAccess(state.user) !== workspaceAccess(user)) {
    state.packingSession?.abort();
    clearPageCache();
  }
  if (user.role === 'supplier' || user.positionId === 'supplier') {
    location.replace('supplier.html');
    return;
  }
  if (user.role === 'customer' || user.positionId === 'customer') { location.replace('customer.html'); return; } // tài khoản khách: chỉ trang khách hàng
  if (!state.packingSession || state.packingSession.signal.aborted) {
    state.packingSession = new AbortController();
    state.packingSession.signal.addEventListener('abort', clearAssigned, {once:true});
    state.packingSession.signal.addEventListener('abort', clearPackingSession, {once:true});
  }
  state.user = user;
  $('[data-nav=assigned]').hidden = !canPage('assigned');
  $('[data-nav=assigned] span').textContent = isManager() ? 'Phân công Sale Admin' : 'Đơn hàng / HĐKT của tôi';
  $$('[data-assigned-link]').forEach(link => {
    link.hidden = !canPage('assigned');
    link.textContent = isManager() ? 'Phân công Sale Admin' : 'Được giao cho tôi';
  });
  $('#workspace').dataset.homeHref = homeHash();
  $('#auth').hidden = true; $('#workspace').hidden = false; $('#reminder-launcher').hidden = false;
  $('#user-name').textContent = $('#menu-name').textContent = user.name;
  $('#menu-email').textContent = user.email;
  $('#user-role').textContent = user.position || (user.role === 'manager' ? 'Manager' : 'Nhân viên');
  $('#user-avatar').textContent = $('#account-button-m').textContent = initials(user.name);
  showOwnAvatar(user.avatar);
  $$('.manager-only').forEach(el => el.hidden = !isManager());
  $('#my-sales-targets').hidden=!['sale','sale-admin'].includes(user.positionId);
  // Kho: Trang kho + thanh dưới riêng (Trang chủ · Đóng gói · Nhận hàng · Giao hàng · Tra tồn).
  $$('.kho-nav, .kho-only').forEach(el => el.hidden = !isWarehouse());
  // Menu theo quyền của chức vụ (trang Phân quyền): mục nào chức vụ chưa được cấp thì ẩn.
  $('[data-nav=accounting]').hidden = !canAccounting();
  $$('[data-nav]').forEach(el => { const k = PAGE_PERM[el.dataset.nav]; if (k && !(el.classList.contains('kho-only') && !isWarehouse())) el.hidden = !canPage(el.dataset.nav); });
  $$('.ww-nav').forEach(el=>el.hidden=!(isManager()||isWarehouse()));
  $$('.perm-admin-only').forEach(el => el.hidden = !can('perm.manage'));
  $$('[data-nav=tasks]').forEach(el => { if (isWarehouse()) el.hidden = true; });
  document.body.classList.toggle('role-warehouse', isWarehouse());
  document.body.classList.toggle('role-accounting', isAccountant());
  return true;
}
function openWorkspace(user) {
  if(!applyWorkspaceUser(user))return;
  const directDocument = /^#\/[^/?]+\/(?!new(?:[/?]|$))[^/?]+/.test(location.hash);
  if ((loginToHome && !directDocument) || !/^#\//.test(location.hash)) history.replaceState(null, '', location.pathname + homeHash());
  currentHash = location.hash;
  route();
  loadAll();
  notifier.start(); dataRefresh.start(); pulse.start(); qrPhoneView().start();
  // Không chụp mốc /quotes, /orders, /contracts lúc mở app (3 lượt đọc nặng mỗi lần mở, /orders ~270 KB): dữ liệu của trang đang
  // xem đã có mốc qua observe(); nhịp /pulse báo có thay đổi thì tick() so sánh đúng các đường dẫn đó và tải lại trang.
}
function refreshWorkspaceUser(user) {
  const previous=workspaceAccess(state.user);
  if(!applyWorkspaceUser(user))return;
  if(previous!==workspaceAccess(user)){homeNotifications?.clear();notifier?.reset();notifier?.start();route();loadAll();}
}

// ---------------------------------------------------------------- tài khoản
function toggleAccountMenu(force) {
  const menu = $('#account-menu'), open = force ?? menu.hidden;
  menu.hidden = !open; $('#account-button').setAttribute('aria-expanded', String(open));
}
$('#account-button').addEventListener('click', e => { e.stopPropagation(); toggleAccountMenu(); });
$('#account-button-m').addEventListener('click', e => { e.stopPropagation(); toggleAccountMenu(); });
document.addEventListener('click', e => { if (!e.target.closest('#account-menu')) toggleAccountMenu(false); });
$('#speed-check').addEventListener('click', () => { toggleAccountMenu(false); openSpeedDialog({ toast, canary: isManager() ? regionCanary : null, dbPool: isManager() ? { canary: dbPoolCanary, runLoad: opts => runLoadTest(dbPoolProbe, opts) } : null }); });
$('#send-feedback').addEventListener('click', () => { toggleAccountMenu(false); feedbackView().openNew(); });
$('#logout').addEventListener('click', async () => {
  const session = token, user = state.user;
  toggleAccountMenu(false);
  if (stocktakeUi?.hasDraft() && !await stocktakeUi.beforeLeave()) return;
  if (editor.dirty && !await confirmBox('Báo giá đang sửa chưa được lưu. Vẫn đăng xuất?', { ok: 'Đăng xuất' })) return;
  if (session !== token || user !== state.user) return;
  editor.dirty = false;
  state.packingSession?.abort();
  quoteDeviceDraft.logout();
  try { await api('/logout', 'POST', {}); } catch (e) { if (e.code === 'STALE_SESSION') return; /* vẫn thoát phiên hiện tại khi mất mạng */ }
  // /logout có thể đã xoá token của chính phiên này; không xoá phiên mới đăng nhập.
  if (user !== state.user || (token && token !== session)) return;
  state.quotes = state.customers = state.members = state.products = null;state.memberLoadError='';
  showAuth(); $('#auth-note').textContent = 'Đã đăng xuất.';
});
function showOwnAvatar(key) { for (const el of [$('#user-avatar'), $('#account-button-m')]) { if (key) el.dataset.av = key; else delete el.dataset.av; } }
/** Chọn ảnh → thu nhỏ → gửi lên; trả mã ảnh mới (null nếu bỏ chọn). */
async function uploadAvatar(path) {
  const image = await pickAvatar(); if (!image) return null;
  const { avatar } = await api(path, 'PUT', { image });
  primeAvatar(avatar, image);
  return avatar;
}
$('#my-profile').addEventListener('click', () => { toggleAccountMenu(false); go('#/members/' + encodeURIComponent(state.user.id)); });
$('#my-sales-targets').addEventListener('click',async()=>{
 toggleAccountMenu(false);
 const year=new Intl.DateTimeFormat('en',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric'}).format(new Date());
 try{await openSelfRevenueTargets({api,esc,toast,confirmBox},year);}catch(e){toast(e.message,'err');}
});
$('#my-bank').addEventListener('click', () => { toggleAccountMenu(false); go('#/members/' + encodeURIComponent(state.user.id) + '?tab=bank'); });
$('#change-avatar').addEventListener('click', async () => {
  toggleAccountMenu(false);
  try {
    const key = await uploadAvatar('/avatar'); if (!key) return;
    state.user.avatar = key; showOwnAvatar(key);
    const me = state.members?.find(m => m.id === state.user.id); if (me) { me.avatar = key; renderMembers(); }
    toast('Đã đổi ảnh đại diện.');
  } catch (ex) { toast(ex.message, 'err'); }
});
$('#change-password').addEventListener('click', () => {
  toggleAccountMenu(false);
  $('#password-form').reset(); $('#password-error').textContent = '';
  $('#password-dialog').showModal();
});
$('#password-form').addEventListener('submit', async e => {
  e.preventDefault();
  const f = new FormData(e.target), err = $('#password-error');
  err.textContent = '';
  if (String(f.get('password')).length < 8) { err.textContent = 'Mật khẩu mới cần ít nhất 8 ký tự.'; return; }
  if (f.get('password') !== f.get('password2')) { err.textContent = 'Hai lần nhập mật khẩu mới chưa khớp.'; return; }
  const btn = $('#save-password'); btn.disabled = true;
  try {
    await api('/password', 'POST', { currentPassword: f.get('currentPassword'), password: f.get('password') });
    $('#password-dialog').close();
    showAuth(); $('#auth-note').textContent = 'Đã đổi mật khẩu. Vui lòng đăng nhập lại bằng mật khẩu mới.';
  } catch (ex) { err.textContent = ex.message; }
  finally { btn.disabled = false; }
});

// ---------------------------------------------------------------- tải dữ liệu
// Điện thoại: đo chiều cao thật của menu dưới và thanh "Tổng thanh toán / Lưu" (đổi theo cỡ chữ, vùng an toàn iPhone)
// để thanh lưu nằm sát trên menu và nút chat nổi không đè lên nút nào.
if ('ResizeObserver' in window) {
  const rootStyle = document.documentElement.style;
  const track = (sel, name) => { const el = document.querySelector(sel); if (el) new ResizeObserver(() => { if (el.offsetHeight) rootStyle.setProperty(name, el.offsetHeight + 'px'); }).observe(el); };
  track('.bottom-nav', '--nav-h'); track('.mobile-savebar', '--savebar-h');
}
let navigationBadgeRequest = 0;
/** `known`: số đếm đã có (từ GET /badges) → không gọi máy chủ. */
async function loadNavigationBadges(known) {
  const request = ++navigationBadgeRequest, user = state.user;
  try {
    const counts = known || await api('/navigation-counts');
    if (request !== navigationBadgeRequest || user !== state.user) return;
    for (const [name, id] of [['receiving', 'nav-receiving-count'], ['packing', 'nav-packing-count'], ['deliveries', 'nav-deliveries-count'], ['purchases', 'nav-purchase-count'], ['cash', 'nav-cash-count'], ['transfers', 'nav-transfer-count']]) {
      const badge = document.getElementById(id); if (!badge) continue;
      const count = Number(counts[name] || 0); badge.textContent = count.toLocaleString('vi-VN'); badge.hidden = count <= 0;
    }
  } catch { /* Keep last known badges during a temporary connection failure. */ }
}
async function loadAll() {
  clearGlobalError();
  if (location.hash.split('?')[0] === '#/home') {
    // Home never preloads full quotes/customers/members/catalog or the 500-row task board.
    loadBadges({startChat:true}); $('#chat-launcher').hidden=false;
    approvalView().start(); storeView().start(); weeklyView().start();
    return;
  }
  // Chỉ tải dữ liệu của trang chức vụ được cấp quyền (máy chủ chặn phần còn lại) – tránh báo lỗi đỏ khi mở app.
  // Danh sách báo giá / khách / nhân viên dùng ở nhiều chỗ nên luôn tải, nhưng nếu đang mở trang khác thì chờ trang đó tải xong.
  const page = location.hash.replace(/^#\/?/, '').split(/[/?]/)[0] || 'quotes';
  const later = (home, load) => home.includes(page) ? load() : requestPriority.idle().then(() => state.user ? load() : undefined);
  // Đang ở trang Báo giá thì route() đã tải; trang khác thì tải sẵn lúc rảnh.
  const jobs = [can('page.quotes') && page !== 'quotes' && later([], loadQuotes), can('page.customers') && later(['customers'], loadCustomers)].filter(Boolean);
  // Ô đồng bộ Sapo chỉ hiện ở trang Nhân viên: tải khi mở trang đó (route), không tải lúc mở app.
  if (isManager()) jobs.push(later(['staff', 'members'], loadMembers));
  loadBadges({ startChat: true }); $('#chat-launcher').hidden = false; approvalView().start(); storeView().start(); weeklyView().start();
  loadCatalogSnapshot(); // tải sẵn danh mục để "Tìm nhanh sản phẩm" lọc ngay khi gõ (không chờ)
  await Promise.all(jobs);
  // Tải sẵn bảng Công việc lúc rảnh: lần bấm đầu vào trang Công việc hiện ngay (sau đó vẫn tải bản mới ở nền).
  setTimeout(() => { if (state.user) tasksView().prefetch(); }, 2500);
}
// A background list must not mark an unrelated page as disconnected.
const globalErrorPage = () => location.hash.replace(/^#\/?/, '').split('?')[0] || 'quotes';
let globalErrorOwner = '';
function showGlobalError(message, page) {
  if (globalErrorPage() !== page) return;
  globalErrorOwner = page;
  const el = $('#global-error'); el.textContent = message; el.hidden = false;
}
function clearGlobalError(page) {
  if (page && globalErrorOwner !== page) return;
  globalErrorOwner = '';
  const el = $('#global-error'); el.hidden = true; el.textContent = '';
}
// Báo giá: lọc, sắp xếp, phân trang trên máy chủ (GET /quotes); trang này chỉ giữ các báo giá của trang đang xem.
const quotePager = createPager($('#quote-pager'), 'quotes', () => loadQuotes(), 50);
let quoteReq = 0;
async function loadQuotes() {
  if (!can('page.quotes')) return;
  const req = ++quoteReq, f = state.quoteFilter;
  const status = $('#quote-list-status'), retry = $('#quote-list-retry');
  status.textContent = 'Đang tải báo giá…';
  retry.hidden = true;
  $('#quote-empty').hidden = true;
  $('#quote-table').setAttribute('aria-busy', 'true');
  try {
    const d = await api(`/quotes?limit=${quotePager.limit}&offset=${quotePager.offset}&q=${encodeURIComponent(f.q)}&type=${encodeURIComponent(f.type)}&owner=${encodeURIComponent(f.owner)}&sort=${encodeURIComponent(f.sort)}&status=${encodeURIComponent(f.status)}&employee=${encodeURIComponent(f.employee)}&from=${encodeURIComponent(f.from)}&to=${encodeURIComponent(f.to)}&month=${todayIso().slice(0, 7)}`);
    if (req !== quoteReq) return;
    // Báo giá đã sinh đơn hàng / HĐKT → nút xem chứng từ (thay chỗ nhãn loại báo giá).
    const ids = d.quotes.map(q => q.id);
    const docs = ids.length ? (await api('/quote-docs?ids=' + encodeURIComponent(ids.join(','))).catch(() => ({ docs: {} }))).docs : {};
    if (req !== quoteReq) return;
    state.quotes = d.quotes;
    state.quoteMeta = d;
    $('#quote-employee').innerHTML = '<option value="">Tất cả nhân viên</option>' + (d.filterEmployees || []).map(e => `<option value="${esc(e.id)}">${esc(e.name)}</option>`).join('');
    $('#quote-employee').value = f.employee;
    state.quoteDocs = docs;
    clearGlobalError('quotes');
    status.textContent = (d.total ?? d.quotes.length).toLocaleString('vi-VN') + ' báo giá';
  } catch (e) {
    if (req !== quoteReq) return;
    status.textContent = 'Chưa tải được danh sách báo giá.';
    if (e.status !== 401) {
      retry.hidden = false;
      showGlobalError(e.message, 'quotes');
    }
    if (!state.quotes?.length) $('#quote-table').hidden = true;
    return;
  } finally {
    if (req === quoteReq) $('#quote-table').removeAttribute('aria-busy');
  }
  renderQuotes();
}
// Danh bạ có thể hàng nghìn khách: tìm và phân trang trên máy chủ.
let customerReq = 0, customerPager;
async function loadCustomers() {
  if (!can('page.customers') || !updateCustomerFilterSummary($)) return;
  const req = ++customerReq;
  customerPager ||= createPager($('#customer-pager'), 'customers', () => loadCustomers(), 50);
  try {
    const d = await api('/customers?' + customerListQuery($, {limit:customerPager.limit,offset:customerPager.offset,query:state.customerQuery}));
    if (req !== customerReq) return;
    $('#customer-retail-chip').hidden = !d.canListRetail;
    $('#customer-kind-field').hidden = !d.canListRetail;
    if (!d.canListRetail) { $('#customer-retail').checked = false; $('#customer-kind').value = ''; }
    fillCustomerOwners($('#customer-owner'), d.filterOptions?.owners);
    fillCustomerProvinces($('#customer-province'),d.filterOptions?.provinces);state.customerProvinces=d.filterOptions?.provinces||[];
    $('#customer-share-province').hidden=!isManager();
    updateCustomerFilterSummary($);
    state.customers = d.customers; state.customerQuoteCounts = null;
    state.customerTotal = d.total ?? d.customers.length;
    loadCustomerQuoteCounts(req);
    if (!state.customerQuery && !hasCustomerListFilters($)) state.customerGrandTotal = state.customerTotal;
    clearGlobalError('customers');
    $('#customer-pending-count').textContent = d.pendingCount || 0; $('#customer-pending-chip').hidden = !d.pendingCount && !$('#customer-pending').checked;
  } catch (e) { if (req !== customerReq) return; state.customers = state.customers || []; if (e.status !== 401) showGlobalError(e.message, 'customers'); }
  renderCustomers(); renderStats(); loadCustomerDuplicates();
}
// Khách trùng mã số thuế (Manager): đếm + gộp.
let customerDups = null;
async function loadCustomerDuplicates() {
  if (!isManager()) { $('#customer-dup-chip').hidden = true; return; }
  try { customerDups = await api('/customer-duplicates'); } catch { customerDups = null; }
  $('#customer-dup-count').textContent = customerDups?.total || 0; $('#customer-dup-chip').hidden = !customerDups?.total;
}
function renderCustomerDuplicates() {
  const groups = customerDups?.groups || [];
  $('#dup-list').innerHTML = groups.length ? groups.map(g => `<section class="dup-group"><h3>MST ${esc(g.taxCode)}</h3>${g.customers.map(c => `
    <div class="dup-row${c.keep ? ' keep' : ''}"><span class="dup-tag${c.keep ? " keep" : ""}">${c.keep ? 'Giữ lại' : 'Gộp & xoá'}</span>
      <div><b>${esc(c.name)}</b><small>${esc([c.contact ? 'Liên hệ: ' + c.contact : 'Không có người liên hệ', c.phone, c.email].filter(Boolean).join(' · '))}</small>
      <small>${c.contacts} người liên hệ · ${c.refs} chứng từ / lịch sử${c.hasOwner ? ' · có phụ trách' : ''}${/^\d+$/.test(c.id) ? ' · từ Sapo' : ''}</small></div>
      ${c.keep ? '' : `<button type="button" class="btn secondary small" data-dup-keep="${esc(c.id)}" data-dup-tax="${esc(g.taxCode)}">Giữ khách này</button>`}</div>`).join('')}</section>`).join('')
    : '<p class="muted">Không còn khách trùng mã số thuế.</p>';
  $('#dup-merge-all').disabled = !groups.length; $('#dup-error').textContent = '';
}
$('#customer-dup-chip').addEventListener('click', () => { renderCustomerDuplicates(); $('#dup-dialog').showModal(); });
$('#dup-list').addEventListener('click', e => {
  const b = e.target.closest('[data-dup-keep]'); if (!b) return;
  const g = customerDups.groups.find(x => x.taxCode === b.dataset.dupTax);
  g.keepId = b.dataset.dupKeep; g.customers.forEach(c => { c.keep = c.id === g.keepId; });
  renderCustomerDuplicates();
});
$('#dup-merge-all').addEventListener('click', async () => {
  const groups = customerDups?.groups || []; if (!groups.length) return;
  const n = groups.reduce((s, g) => s + g.customers.length - 1, 0);
  if (!await confirmBox(`Gộp ${n} khách trùng vào ${groups.length} khách giữ lại? Bản trùng sẽ bị xoá, không hoàn tác được.`, { title: 'Gộp khách trùng MST', ok: 'Gộp', danger: true })) return;
  const btn = $('#dup-merge-all'); btn.disabled = true;
  try {
    for (const g of groups) await api('/customer-duplicates/merge', 'POST', { keepId: g.keepId, dropIds: g.customers.filter(c => !c.keep).map(c => c.id) });
    $('#dup-dialog').close(); toast(`Đã gộp ${n} khách trùng.`); loadCustomers();
  } catch (e) { $('#dup-error').textContent = e.message; btn.disabled = false; await loadCustomerDuplicates(); renderCustomerDuplicates(); }
});
async function loadMembers() {
  state.memberLoadError='';
  try { const d = await api('/admin/members'); state.members = d.members; state.positions = d.positions; state.memberDepartments = d.departments || []; clearGlobalError('staff'); }
  catch (e) { state.memberLoadError=e.message||'Không tải được danh sách nhân viên.'; if (e.status !== 401) showGlobalError(e.message, 'staff'); }
  renderMembers();
}
// Tình trạng đồng bộ Sapo → app (sản phẩm, khách hàng, nhân viên): Sapo đẩy sang, hoặc app tự lấy bằng phiên Sapo của Manager.
const viTime = iso => new Date(iso).toLocaleString('vi-VN');
async function loadSapoSync() {
  let d; try { d = await api('/admin/sapo-sync'); } catch { $('#sapo-sync').hidden = true; return; }
  const n = v => Number(v || 0).toLocaleString('vi-VN'), at = iso => iso ? 'Lần cuối ' + viTime(iso) : 'Chưa nhận dữ liệu';
  const s = d.session || {}, p = d.pull || {}, queued = ['queued','running'].includes(p.job?.status), pullFailed = p.job?.status === 'failed' || p.ok === false && !p.stale;
  $('#sapo-sync').hidden = false;
  $('#sync-state').textContent = !d.configured ? 'Chưa bật' : !s.connected ? 'Chưa kết nối' : s.expired ? 'Phiên hết hạn' : queued ? 'Đang chờ / xử lý' : pullFailed ? 'Lỗi' : 'Đang chạy';
  $('#sync-state').classList.toggle('warn', !!(s.expired || pullFailed));
  $('#sync-note').textContent = !d.configured ? 'Cần cài mã SAPO_SYNC_TOKEN'
    : !s.connected ? 'Bấm "Kết nối Sapo" để bắt đầu'
    : queued ? 'Yêu cầu đã được lưu; CRM đang đồng bộ từng phần, không cần giữ trang mở.'
    : s.expired || pullFailed ? (p.error || 'Cần kết nối lại Sapo')
    : p.finishedAt && !p.stale ? 'Đồng bộ lúc ' + viTime(p.finishedAt) : 'Kết nối lúc ' + viTime(s.updatedAt);
  $('#sapo-connect').textContent = s.connected ? 'Kết nối lại' : 'Kết nối Sapo';
  $('#sapo-connect').hidden = !d.configured; $('#sapo-pull').hidden = !d.configured || !s.connected; $('#sapo-disconnect').hidden = !s.connected;
  $('#sync-products').textContent = n(d.products.count); $('#sync-products-at').textContent = at(d.products.lastSyncedAt);
  $('#sync-customers').textContent = n(d.customers.count); $('#sync-customers-at').textContent = at(d.customers.lastSyncedAt);
  $('#sync-staff').textContent = n(d.staff.count); $('#sync-staff-note').textContent = d.staff.linked ? `+ ${n(d.staff.linked)} đã khớp tài khoản web` : 'Hồ sơ mới cần cấp liên kết';
  const docs = d.docs || {}, dc = k => n(docs[k]?.count);
  $('#sync-docs').textContent = n(['purchase_order', 'stock_transfer', 'stock_adjustment'].reduce((t, k) => t + Number(docs[k]?.count || 0), 0));
  $('#sync-docs-note').textContent = `Nhập hàng ${dc('purchase_order')} · Điều chuyển ${dc('stock_transfer')} · Kiểm hàng ${dc('stock_adjustment')}` + (p.warnings?.length && !p.stale ? ' · Chưa đọc được: ' + p.warnings.map(w => w.split(':')[0]).join(', ') : '');
}
const sapoBrowserConnect = initSapoBrowserConnect({
  dialog: $('#sapo-dialog'), api, isManager, sessionKey: () => token,
  connected: async () => { $('#sapo-dialog').close(); toast('Đã kết nối Sapo.'); await loadSapoSync(); },
  busyChanged: busy => { $('#save-sapo').disabled = busy; $('#sapo-disconnect').disabled = busy; },
});
$('#sapo-connect').addEventListener('click', () => { sapoBrowserConnect.reset(); $('#sapo-form').reset(); $('#sapo-error').textContent = ''; $('#sapo-dialog').showModal(); });
$('#sapo-form').addEventListener('submit', async e => {
  e.preventDefault();
  if (sapoBrowserConnect.busy()) return;
  const btn = $('#save-sapo'), err = $('#sapo-error'), cookie = String(new FormData(e.target).get('cookie') || '').trim();
  err.textContent = '';
  if (!/(^|;\s*)(_admin_session_id|sapo-admin)=/.test(cookie)) { err.textContent = 'Chuỗi cookie cần có sapo-admin (hoặc _admin_session_id). Kiểm tra lại bước 3.'; return; }
  btn.disabled = true; $('#sapo-browser-connect').disabled = true;
  try { await api('/admin/sapo-session', 'POST', { cookie }); $('#sapo-dialog').close(); toast('Đã kết nối Sapo.'); await loadSapoSync(); }
  catch (ex) { err.textContent = ex.message; }
  finally { btn.disabled = false; $('#sapo-browser-connect').disabled = sapoBrowserConnect.busy(); }
});
$('#sapo-disconnect').addEventListener('click', async () => {
  if (sapoBrowserConnect.busy()) return;
  if (!await confirmBox('App sẽ ngừng tự lấy dữ liệu từ Sapo cho tới khi kết nối lại.', { title: 'Ngắt kết nối Sapo?', ok: 'Ngắt kết nối', danger: true })) return;
  try { await api('/admin/sapo-session', 'DELETE', {}); $('#sapo-dialog').close(); toast('Đã ngắt kết nối Sapo.'); await loadSapoSync(); } catch (ex) { toast(ex.message, 'error'); }
});
$('#sapo-pull').addEventListener('click', async () => {
  const btn = $('#sapo-pull'); btn.disabled = true; btn.textContent = 'Đang đồng bộ…';
  try {
    const r = await api('/admin/sapo-pull', 'POST', {}), x = r.results || {};
    if (r.queued) { toast('Đã đưa yêu cầu đồng bộ vào hàng đợi. CRM sẽ xử lý từng phần; xem trạng thái đồng bộ để theo dõi.'); return; }
    const docs = ['purchase_order', 'stock_transfer', 'stock_adjustment'].reduce((t, k) => t + (x[k]?.created || 0) + (x[k]?.updated || 0), 0);
    toast(`Đã đồng bộ: ${(x.products?.created || 0) + (x.products?.updated || 0)} sản phẩm, tồn kho ${(x.stock?.created || 0) + (x.stock?.updated || 0)} mã, ${x.customers?.applied || 0} khách hàng, ${(x.staff?.created || 0) + (x.staff?.linked || 0)} nhân viên mới, ${docs} chứng từ kho (nhập hàng, điều chuyển, kiểm hàng).`
      + (r.warnings?.length ? ' Chưa đọc được: ' + r.warnings.join('; ') : ''));
    loadMembers(); state.products = null; loadCustomers();
  } catch (ex) { toast(ex.message, 'error'); }
  finally { btn.disabled = false; btn.textContent = 'Đồng bộ ngay'; loadSapoSync(); }
});

// ---------------------------------------------------------------- điều hướng
var posUi = null;
var qrPhoneUi = null;
const qrPhoneView = () => qrPhoneUi ||= initQrPhoneReceiver({api,user:()=>state.user,toast});
var cashUi = null;
const cashView = () => cashUi ||= initCash({api,root:$('#view-cash'),toast,user:()=>state.user,go,onShiftClosed:async()=>{await loadNavigationBadges();if(location.hash.startsWith('#/pos'))await posUi?.load();},onChanged:()=>{loadNavigationBadges();tasksView().badge();}});
// Bán hàng nhanh tìm trên danh mục tải sẵn như trang Sản phẩm: chỉ mã có giá ở bảng giá đang chọn (máy chủ vẫn lọc lại).
const posLocalSearch = (q, policy) => {
  if (!catalog.items) return null;
  // Ô tìm trống (mở quầy / xoá ô): cả danh mục theo thứ tự sẵn có – quầy hiện ngay rồi chỉ hỏi máy chủ giá / tồn của trang đang xem
  // (/pos/catalog?skus=), không bắt máy chủ bỏ dấu + xếp hạng toàn bộ sản phẩm mỗi lần mở quầy.
  const found = q ? searchCatalog(catalog.items, { q }) || [] : catalog.items;
  // Bản danh mục không giá (người không xem giá): không lọc theo giá tại chỗ – máy chủ vẫn chỉ trả mã có giá.
  const priced = catalog.items.some(p => p.prices?.[policy] != null);
  // Trả sẵn tên / giá / ảnh để quầy hiện kết quả ngay; tồn có thể bán vẫn lấy từ máy chủ (/pos/catalog?skus=).
  return (priced ? found.filter(p => p.prices?.[policy] != null) : found)
    .map(p => ({ sku: p.sku, name: p.name, unit: p.unit, brand: p.brand, imageUrl: p.imageUrl, price: p.prices?.[policy] ?? null }));
};
// Kiểm tra nhanh đã có danh mục chưa (không dựng cả danh sách chỉ để biết có hay không).
posLocalSearch.ready = () => !!catalog.items;
const posView = () => posUi ||= initPos({ api, root: $('#view-pos'), toast, user: () => state.user, confirmBox, go, onCloseShift:()=>cashView().closeCurrent(), localSearch: posLocalSearch, matchRanges });
var shiftReportsUi = null;
const shiftReportsView = () => shiftReportsUi ||= initShiftReports({api,root:$('#view-shift-reports'),go});
let receivingUi,receivingIdentity;
const receivingView = () => {
  const identity=state.user?.id+':'+isWarehouse();
  if(!receivingUi||identity!==receivingIdentity){
    const host=document.createElement('div');$('#view-receiving').replaceChildren(host);
    receivingUi=initReceivingCalendar({api,root:host,confirmBox,warehouse:isWarehouse});receivingIdentity=identity;
  }
  return receivingUi;
};
var financeUi = null, financeLoading = null;
async function financeView(query) {
 const hash=location.hash, who=state.user?.id;
 try { const {initFinance}=await (financeLoading ||= import('./finance.js'));
  if(!isManager()||state.user?.id!==who||location.hash!==hash)return;
  financeUi ||= initFinance({api,root:$('#view-finance'),go});
  await financeUi.show(query);
 } catch(e) {financeLoading=null;if(location.hash===hash)toast(e.message,'err');}
}
var sepayUi=null,sepayLoading=null;
async function sepayView(query){const hash=location.hash,userId=state.user?.id;try{const {initSepay}=await(sepayLoading ||= import('./sepay.js'));if(location.hash!==hash||!state.user||state.user.id!==userId||!canPage('sepay')||$('#workspace').hidden)return;sepayUi ||= initSepay({api,root:$('#view-sepay'),go,canOpenOrders:()=>canPage('order')});await sepayUi.show(query);}catch(e){sepayLoading=null;if(location.hash===hash)toast(e.message,'err');}}
var accountingUi=null,accountingLoading=null;
async function accountingView(){const hash=location.hash,userId=state.user?.id;try{const {initAccounting}=await(accountingLoading ||= import('./accounting.js'));if(location.hash!==hash||state.user?.id!==userId||!canAccounting()||$('#workspace').hidden)return;accountingUi ||= initAccounting({api,root:$('#view-accounting')});await accountingUi.show();}catch(e){accountingLoading=null;if(location.hash===hash)toast(e.message,'err');}}
const VIEWS = { assigned:'Phân công đơn hàng / HĐKT', accounting:'Không gian kế toán', sepay:'Thanh toán SePay', finance:'Tài chính & KPI', home: 'Trang chủ', 'product-custody':'Hàng bảo hành & mượn mẫu', 'shift-reports':'Báo cáo ca', 'order-products':'Sản phẩm theo đơn', feedback: 'Góp ý phần mềm', 'ai-chat':'Chat cùng AI', 'store-reports': 'Báo cáo CHT', 'weekly-reports': 'Báo cáo tuần', 'monthly-reports': 'Báo cáo tháng', receiving:'Nhận hàng NCC', transfers: 'Điều chuyển kho', 'stock-moves': 'Sổ kho', cash: 'Sổ quỹ', pos: 'Bán hàng nhanh', permissions: 'Phân quyền', kho: 'Kho của tôi', 'stock-lookup': 'Tra tồn', inventory: 'Cân bằng kho', stocktake: 'Kiểm kê hàng', flow: 'Sơ đồ quy trình', suppliers: 'Nhà cung cấp', purchases: 'Đơn mua NCC', dashboard: 'Tổng quan', profit: 'Phân tích lợi nhuận', tasks: 'Công việc', quotes: 'Báo giá', orders: 'Đơn đặt hàng', contracts: 'HĐKT', deliveries: 'Lịch giao hàng', trips: 'Xếp xe', receivables: 'Công nợ', cashbook: 'Sổ thu / chi', 'stock-requests': 'Khách hỏi tồn', products: 'Sản phẩm', customers: 'Khách hàng', staff: 'Nhân viên', editor: 'Báo giá', order: 'Đơn đặt hàng', customer: 'Khách hàng', product: 'Sản phẩm', member: 'Nhân viên', payroll: 'Bảng lương', packing: 'Phiếu đóng gói', care: 'Giao dịch & chăm sóc' };
installChatFab();
const pageBack=createPageBack({button:$('#page-back'),history:window.history,hash:()=>location.hash,user:()=>state.user?.id,home:homeHash,
 canVisit:hash=>{const [path]=hash.slice(2).split('?'),[page,id]=path.split('/');return canPage(id&&page==='quotes'?'editor':id&&['orders','contracts'].includes(page)?'order':id&&page==='customers'?'customer':id&&page==='members'?'member':id&&page==='packing'?'packing-slip':page);},
 label:hash=>VIEWS[hash.slice(2).split(/[/?]/)[0]]||'Trang trước',go:hash=>go(hash)});
let currentHash = location.hash, suppressHash = false, stocktakeExitPending = false;
window.addEventListener('hashchange', async () => {
  if (activation || !state.user) return;
  if (suppressHash) { suppressHash = false; return; }
  const target = location.hash;
  if (currentHash.startsWith('#/stocktake') && target !== currentHash && stocktakeUi?.hasDraft()) {
    history.replaceState(null, '', currentHash);
    if (stocktakeExitPending) return;
    stocktakeExitPending = true;
    try { if (await stocktakeUi.beforeLeave() && state.user) location.hash = target; }
    finally { stocktakeExitPending = false; }
    return;
  }
  if (editor.dirty && currentHash.startsWith('#/quotes/') && target !== currentHash) {
    suppressHash = true; location.hash = currentHash;
    if (!await confirmBox('Báo giá có thay đổi chưa lưu. Rời trang sẽ mất các thay đổi này.', { title: 'Rời khỏi báo giá?', ok: 'Rời trang', danger: true })) return;
    editor.dirty = false; location.hash = target; return;
  }
  const previous = currentHash;
  currentHash = target; route();
  if (target === '#/quotes' && previous.startsWith('#/quotes/') && !$('#view-quotes').hidden) {
    const link = $('#quote-list').querySelector('[href="' + CSS.escape(previous) + '"]');
    (link || $('#quote-search')).focus();
  } else if (previous === '#/quotes' && !$('#view-editor').hidden) {
    $('#editor-title').focus();
  }
});
window.addEventListener('beforeunload', e => { if (editor.dirty || stocktakeUi?.hasDraft()) { e.preventDefault(); e.returnValue = ''; } });

let lastRoutedHash = '';
VIEWS['early-requests'] = 'Lấy hàng trước';
VIEWS.approve = 'Duyệt đơn / HĐKT';
/** Thu chi = Sổ thu / chi (tất cả) + Sổ quỹ (két cửa hàng): hai tab ở đầu hai trang cho người được vào cả hai. */
function thuChiTabs(view) {
  for (const n of $$('.thu-chi-tabs')) n.remove();
  if (!['cash', 'cashbook'].includes(view) || !can('page.cash') || !can('page.cashbook')) return;
  const nav = document.createElement('nav'); nav.className = 'chips thu-chi-tabs'; nav.setAttribute('aria-label', 'Thu chi');
  for (const [k, text] of [['cashbook', 'Tất cả thu chi'], ['cash', 'Két cửa hàng (Sổ quỹ)']]) {
    const a = document.createElement('a'); a.className = 'chip' + (k === view ? ' active' : ''); a.href = '#/' + k; a.textContent = text;
    if (k === view) a.setAttribute('aria-current', 'page');
    nav.append(a);
  }
  $('#view-' + view).before(nav);
}
$('.crm-skip').addEventListener('click', event => {
  event.preventDefault();
  $('#crm-main').focus();
});
function route() {
  if (globalErrorPage() !== globalErrorOwner) clearGlobalError();
  // #/chat/<id> (bấm thông báo tin nhắn): mở khung chat nổi, giữ nguyên trang đang xem.
  const chatMatch = /^#\/chat(?:\/([\w-]+))?/.exec(location.hash);
  if (chatMatch) { chatView().show(chatMatch[1]); history.replaceState(null, '', lastRoutedHash || homeHash()); if (lastRoutedHash) return; }
  document.querySelectorAll('dialog.product-card').forEach(dlg => { dlg.close(); dlg.remove(); });
  if (lastRoutedHash.startsWith('#/packing/') && location.hash !== lastRoutedHash) discardSlipDraft();
  lastRoutedHash = location.hash;
  const [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  const [page = 'quotes', id, sub] = path.split('/');
  if(page==='products'&&!id){const legacySku=new URLSearchParams(query).get('sku');if(legacySku){currentHash='#/products/'+encodeURIComponent(legacySku);history.replaceState(null,'',currentHash);return route();}}
  // #/members/<id>?month=YYYY-MM: hồ sơ nhân viên (Manager xem mọi người; nhân viên chỉ xem của mình – máy chủ kiểm tra).
  let view = VIEWS[page] && page !== 'approve' ? page : page === 'members' && id ? 'member' : 'home';
  if(view==='home'&&(page!=='home'||isWarehouse())){currentHash=homeHash();history.replaceState(null,'',location.pathname+currentHash);return route();}
  if ((view === 'staff' || view === 'payroll') && !isManager()) { history.replaceState(null, '', homeHash()); return route(); }
  // Trang chức vụ chưa được cấp quyền (link cũ, thông báo…): về trang mở đầu. Báo giá / đơn / khách có mã thì xét theo trang chi tiết.
  const detail = id && view === 'quotes' ? 'editor' : id && (view === 'orders' || view === 'contracts') ? 'order' : id && view === 'customers' ? 'customer' : id && view === 'packing' ? 'packing-slip' : view;
  if (!canPage(detail) && location.hash.split('?')[0] !== homeHash()) { toast('Chức vụ của bạn chưa được cấp quyền vào trang này.', 'err'); history.replaceState(null, '', homeHash()); return route(); }
  if (view === 'quotes' && id) view = 'editor';
  if (view === 'orders' && id) view = 'order';
  // HĐKT là luồng riêng: #/contracts/<id> mở trang chi tiết HĐKT (dùng chung khung trang với đơn hàng, nội dung theo HĐKT).
  if (view === 'contracts' && id) view = 'order';
  // #/orders/<id>/approve, #/contracts/<id>/approve: trang duyệt riêng (không popup).
  if (view === 'order' && sub === 'approve') view = 'approve';
  if (view === 'customers' && id) view = 'customer';
  if (view === 'products' && id) view = 'product';
  for (const v of Object.keys(VIEWS)) $('#view-' + v).hidden = v !== view;
  // Route → mục được tô sáng: bảng chung với menu chân trang điện thoại (mobile-design.js).
  const navKey = view === 'home' ? 'home' : navKeyForRoute(page, id);
  $$('[data-nav]').forEach(a => {
    const active = a.dataset.nav === navKey;
    a.classList.toggle('active', active);
    if (active) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  $$('[data-home-link]').forEach(a => a.classList.toggle('active', view === 'home'));
  const viewTitle = view === 'customers' && new URLSearchParams(query).get('tab') === 'center' ? 'Trung tâm khách hàng' : VIEWS[view];
  $('#breadcrumb').textContent = view === 'editor' ? (id === 'new' ? 'Tạo báo giá' : 'Sửa báo giá') : view === 'approve' ? (page === 'contracts' ? 'Duyệt HĐKT' : 'Duyệt đơn') : view === 'order' && page === 'contracts' ? 'HĐKT' : viewTitle;
  pageBack.record();
  document.title = (view === 'editor' ? $('#breadcrumb').textContent : viewTitle) + ' · Bách Ngân';
  window.scrollTo(0, 0); document.querySelector('.main')?.scrollTo(0, 0); // điện thoại: vùng nội dung tự cuộn
  if (view === 'home') showHome(); else homeUi?.hide();
  if (view === 'editor') openEditor(id);
  else if (editor.loading) {
    // Invalidate the abandoned load here. Its finally must not unlock a later editor.
    ++editorLoadSequence;
    editor.loading = false;
    qf.inert = false;
  }
  thuChiTabs(view);
  if (view === 'cash') cashView().load().catch(e=>toast(e.message,'err'));
  if (view !== 'shift-reports') shiftReportsUi?.close();
  if (view === 'shift-reports') shiftReportsView().show(query);
  if (view !== 'finance') financeUi?.close();
  if (view === 'finance') financeView(query);
  if (view !== 'sepay') sepayUi?.close();
  if (view === 'sepay') sepayView(query);
  if (view !== 'accounting') accountingUi?.close();
  if (view === 'accounting') accountingView();
  if (view === 'pos') posView().load();
  if (view === 'product') productDetail().show(decodeURIComponent(id),query);
  if(view==='product-custody')custodyView().then(ui=>ui.load(id||''));else custodyUi?.close();
  if (view === 'products' && !state.products) loadProducts();
  if (view === 'products') {
    productAdmin().loadPending(); legacyImagesBox();
  }
  // Mở app từ Trang chủ thì chưa có danh sách nhân viên / chức vụ: tải khi vào trang Nhân viên (hộp Thêm nhân viên cần chức vụ).
  if (view === 'staff' && isManager()) { loadSapoSync(); loadMembers(); }
  // Như Đơn hàng / HĐKT: vào trang danh sách Báo giá là tải. Mở app ở Trang chủ không tải sẵn báo giá (loadAll trả sớm),
  // nên trước đây bấm sang Báo giá chỉ thấy khung chờ mãi tới khi có nhịp làm mới.
  if (view === 'quotes') loadQuotes();
  if (view === 'assigned') loadAssigned();
  if (view === 'orders') loadOrders();
  if (view === 'contracts') loadContracts();
  if (view === 'receiving') receivingView().load();
  if (view === 'deliveries') loadDeliveries();
  if (view === 'order-products') productOrdersView().load();
  if(view!=='order-products')productOrdersUi?.close();
  if(view!=='deliveries')shipmentCalendarUi?.close();
  if (view === 'receivables') loadReceivables();
  if (view === 'cashbook') loadCashbook();
  if (view === 'stock-requests') loadStockRequests(id);
  if (view === 'tasks') {const target=location.hash,who=state.user?.id;tasksView().load(id,query).then(()=>{if(new URLSearchParams(query).get('new')==='1'&&location.hash===target&&state.user?.id===who)return tasksView().openNew();}).catch(e=>toast(e.message,'err'));}
  if (view === 'dashboard') dashboardView().load();
  if (view === 'profit') profitView().show();
  if (view === 'trips') tripsView().show();
  if (view === 'feedback') feedbackView().show(id ? decodeURIComponent(id) : '');
  if (view === 'ai-chat') aiChatView().show();
  if (view === 'store-reports') storeView().show(query);
  if (view === 'weekly-reports') weeklyView().show(query);
  if (view === 'monthly-reports') monthlyView().show(query);
  if (view === 'flow') flowView().load();
  if (view !== 'suppliers') suppliersUi?.close();
  if (view === 'suppliers') { suppliersView().load(); if (new URLSearchParams(query).get('new') === '1') suppliersView().openNew(); else if (id) suppliersView().open(decodeURIComponent(id)); }
  if (view === 'purchases') purchasesView().show(id ? decodeURIComponent(id) : '', query);
  if (view === 'early-requests') earlyRequestPage().show(id ? decodeURIComponent(id) : '', query);
  if (view === 'inventory') inventoryView().load();
  if (view === 'stocktake') stocktakeView().load(); else stocktakeUi?.close();
  if (view === 'transfers') transfersView().load(id);
  if (view === 'stock-moves') stockMovesView().show(query);
  if (view === 'permissions') { permissionsView().load(); sellerConfigView().load(); }
  if (view === 'kho') khoHome().load(); else khoHomeUi?.hide();
  if (view === 'stock-lookup') stockLookup().load(new URLSearchParams(query).get('q')||'');
  if (view === 'care') careView().load(id ? decodeURIComponent(id) : '');
  // Consume QR intent only on navigation, never on background data refresh.
  const slipMatch = /^deliverySlip=([a-zA-Z0-9_-]+)$/.exec(query);
  if (view === 'order') openOrder(id, null, slipMatch?.[1]);
  if (view === 'approve') openApproval(decodeURIComponent(id), page);
  if (view === 'customers') customerScreen(query);
  else centerUi?.invalidate();
  if (view === 'customer') customerDetail().open(decodeURIComponent(id));
  if (view === 'member') memberDetail().open(decodeURIComponent(id), new URLSearchParams(query).get('month') || '', new URLSearchParams(query).get('tab') || '');
  if (view === 'payroll') payrollBoard().open(new URLSearchParams(query).get('month') || '');
  if (view === 'packing') openPacking(id ? decodeURIComponent(id) : '', slipMatch?.[1] === '1');
  hideProductSuggest();
}
const go = hash => { if (location.hash === hash) route(); else location.hash = hash; };

// ---------------------------------------------------------------- danh sách báo giá
const skeleton = cols => Array.from({ length: 4 }, () => `<tr class="skeleton">${'<td><span></span></td>'.repeat(cols)}</tr>`).join('');
function renderStats() {
  const all = state.quotes, m = state.quoteMeta;
  if (!all || !m) return;
  $('#stat-count').textContent = m.total.toLocaleString('vi-VN');
  $('#stat-count-note').textContent = m.total === m.all ? 'Tất cả báo giá' : `Lọc từ ${m.all.toLocaleString('vi-VN')} báo giá`;
  // Giá trị: máy chủ cộng sẵn khi số báo giá khớp lọc vừa phải; nhiều quá thì cộng trang đang xem.
  $('#stat-value').textContent = shortMoney(m.value ?? all.reduce((s, q) => s + q.total, 0));
  $('#stat-value-note').textContent = m.value === null ? 'Trang đang xem · gồm VAT' : 'Đã gồm VAT';
  $('#stat-month').textContent = (m.month?.count ?? 0).toLocaleString('vi-VN');
  $('#stat-month-value').textContent = m.month?.count ? shortMoney(m.month.value) : 'Chưa có báo giá';
  $('#stat-customers').textContent = state.customerGrandTotal !== undefined ? state.customerGrandTotal.toLocaleString('vi-VN') : '–';
  $('#nav-quote-count').textContent = m.all;
}
/** Cột "Đơn / HĐKT" của danh sách báo giá: đã sinh đơn / HĐKT → nút xem; chưa → nhãn loại báo giá như cũ. */
function quoteDocCell(q) {
  const k = state.quoteDocs?.[q.id];
  if (!k) return `<span class="pill type-${esc(q.quoteType)}">${q.template === 'sale' ? 'Sale' : esc(q.quoteType)}</span>`;
  const label = k.contractNo ? 'Xem HĐKT' : 'Xem đơn hàng', no = k.contractNo || k.orderNo;
  return `<a class="btn ghost small quote-doc-btn" data-doc-link href="#/${k.contractNo ? 'contracts' : 'orders'}/${esc(encodeURIComponent(k.orderId))}" title="${esc((k.contractNo ? 'HĐKT ' : 'Đơn hàng ') + no)}">${label}<small>${esc(no)}</small></a>`;
}
const mobileQuoteOwners=new Map();let mobileOwnerObserver,ownerActive=0;const ownerQueue=[];
function hydrateMobileQuoteOwners(){
  if(!matchMedia('(max-width: 850px)').matches||!('IntersectionObserver' in window))return;
  const pump=()=>{while(ownerActive<2&&ownerQueue.length){ownerActive++;const job=ownerQueue.shift();if(state.user?.id!==job.user){ownerActive--;job.resolve('Chưa xác minh');continue;}api('/quotes/'+encodeURIComponent(job.id)).then(r=>job.resolve(String(r.data?.owner||'').trim()||'Chưa ghi')).catch(()=>{mobileQuoteOwners.delete(job.key);job.resolve('Chưa xác minh');}).finally(()=>{ownerActive--;pump();});}};
  mobileOwnerObserver ||= new IntersectionObserver(entries=>{for(const entry of entries){if(!entry.isIntersecting)continue;const node=entry.target;mobileOwnerObserver.unobserve(node);const id=node.dataset.mobileQuoteId,user=state.user.id,key=user+':'+id+':'+node.dataset.mobileQuoteUpdated;
    if(!mobileQuoteOwners.has(key)){mobileQuoteOwners.set(key,new Promise(resolve=>ownerQueue.push({id,user,key,resolve})));if(mobileQuoteOwners.size>200)mobileQuoteOwners.delete(mobileQuoteOwners.keys().next().value);pump();}
    mobileQuoteOwners.get(key).then(name=>{if(node.isConnected&&state.user?.id===user)node.textContent='Phụ trách bản in: '+name;});
  }},{rootMargin:'100px'});
  for(const node of document.querySelectorAll('.mobile-quote-owner'))mobileOwnerObserver.observe(node);
}
function renderQuotes() {
  const tbody = $('#quote-list');
  const focusedQuote = document.activeElement.closest('[data-quote-link]')?.getAttribute('href');
  if (!state.quotes) { tbody.innerHTML = skeleton(7); return; }
  $('#quote-owner').hidden = !state.quoteMeta?.hasOthers;
  const list = state.quotes;
  renderStats(); quotePager.render(state.quoteMeta?.total ?? list.length);
  $('#view-quotes').dataset.resultCount=String(state.quoteMeta?.total??list.length);
  tbody.innerHTML = list.map(q => `
    <tr class="clickable" data-open="${esc(q.id)}">
      <td class="first"><a class="strong" data-quote-link href="#/quotes/${esc(encodeURIComponent(q.id))}">${esc(q.quoteNo)}</a><small>${q.lineCount ?? ''} sản phẩm · phiên bản ${esc(q.revision)} · ${q.approvalStatus === 'approved' ? '<span class="pill ok">Đã duyệt</span>' : q.approvalStatus === 'draft' ? '<span class="pill">Nháp</span>' : '<span class="pill warn">Chờ duyệt</span>'}${q.fromCustomer ? ' · <span class="pill blue">Khách gửi</span>' : q.mine ? '' : ' · <span class="pill blue">Được chia sẻ</span>'}</small></td>
      <td data-label="Khách">${esc(q.customer) || '<span class="muted">—</span>'}${q.contact || q.phone ? `<small>${esc([q.contact, q.phone].filter(Boolean).join(' · '))}</small>` : ''}</td>
      <td data-label="Đơn / HĐKT">${quoteDocCell(q)}</td>
      <td data-label="Ngày"><span class="quote-desktop-date">${fmtDate(q.quoteDate) || '—'}</span><span class="mobile-quote-owner" data-mobile-quote-id="${esc(q.id)}" data-mobile-quote-updated="${esc(q.updatedAt)}">Phụ trách: đang tải…</span></td>
      <td class="right num">${money(q.total)}</td>
      <td data-label="Cập nhật" title="${esc(new Date(q.updatedAt).toLocaleString('vi-VN'))}">${ago(q.updatedAt)}</td>
      <td class="actions-cell"><div class="row-actions">
        <button class="icon-btn" data-buy="${esc(q.id)}" title="Đặt hàng NCC" aria-label="Đặt hàng NCC cho ${esc(q.quoteNo)}"><svg viewBox="0 0 24 24"><path d="M3 7h11v9H3z M14 10h4l3 3v3h-7 M7 19a1.5 1.5 0 1 0 0-.01 M17 19a1.5 1.5 0 1 0 0-.01 M6 11h5 M9 9l2 2-2 2"/></svg></button>
        <button class="icon-btn" data-dup="${esc(q.id)}" title="Nhân bản" aria-label="Nhân bản ${esc(q.quoteNo)}"><svg viewBox="0 0 24 24"><path d="M9 9h11v11H9z M5 15H4V4h11v1"/></svg></button>
        <button class="icon-btn" data-open="${esc(q.id)}" title="Mở" aria-label="Mở ${esc(q.quoteNo)}"><svg viewBox="0 0 24 24"><path d="M9 18l6-6-6-6"/></svg></button>
      </div></td>
    </tr>`).join('');
  const empty = $('#quote-empty'), none = !state.quoteMeta?.all;
  empty.hidden = list.length > 0;
  $('#quote-empty-title').textContent = none ? 'Chưa có báo giá' : 'Không có báo giá phù hợp';
  $('#quote-empty-text').textContent = none ? 'Tạo báo giá đầu tiên để bắt đầu làm việc.' : 'Thử từ khoá khác hoặc bỏ bớt bộ lọc.';
  $('#quote-empty-action').hidden = !none;
  $('#quote-table').hidden = list.length === 0;
  if (focusedQuote) tbody.querySelector('[href="' + CSS.escape(focusedQuote) + '"]')?.focus();
  hydrateMobileQuoteOwners();
}
$('#quote-list').addEventListener('click', e => {
  const dup = e.target.closest('[data-dup]');
  if (dup) { e.stopPropagation(); duplicateFromList(dup.dataset.dup); return; }
  const buy = e.target.closest('[data-buy]');
  if (buy) { e.stopPropagation(); go('#/purchases/new?type=quote&id=' + encodeURIComponent(buy.dataset.buy)); return; }
  if (e.target.closest('[data-doc-link], [data-quote-link]')) return; // nút xem đơn / HĐKT: theo link, không mở báo giá
  const open = e.target.closest('[data-open]');
  if (open) go('#/quotes/' + encodeURIComponent(open.dataset.open));
});
$('#quote-list-retry').addEventListener('click', () => {
  $('#quote-search').focus();
  loadQuotes();
});
let quoteTimer;
const reloadQuotes = () => { quotePager.reset(); loadQuotes(); };
$('#quote-search').addEventListener('input', e => { state.quoteFilter.q = e.target.value; clearTimeout(quoteTimer); quoteTimer = setTimeout(reloadQuotes, 250); });
$('#quote-sort').addEventListener('change', e => { state.quoteFilter.sort = e.target.value; reloadQuotes(); });
$('#quote-owner').addEventListener('change', e => { state.quoteFilter.owner = e.target.value; reloadQuotes(); });
for (const field of ['employee', 'from', 'to']) $('#quote-' + field).addEventListener('change', e => { state.quoteFilter[field] = e.target.value; reloadQuotes(); });
$('#quote-status-filter').addEventListener('click', e => {
  const chip = e.target.closest('[data-status]'); if (!chip) return;
  state.quoteFilter.status = chip.dataset.status;
  $$('#quote-status-filter .chip').forEach(c => { c.classList.toggle('active', c === chip); c.setAttribute('aria-pressed', String(c === chip)); });
  reloadQuotes();
});
$('#quote-clear-filters').addEventListener('click', () => {
  clearTimeout(quoteTimer);
  Object.assign(state.quoteFilter, {q: '', type: '', owner: '', status: '', employee: '', from: '', to: '', sort: 'created'});
  for (const field of ['search', 'owner', 'employee', 'from', 'to']) $('#quote-' + field).value = '';
  $('#quote-sort').value = 'created';
  $$('#type-filter .chip').forEach(c => c.classList.toggle('active', c.dataset.type === ''));
  $$('#quote-status-filter .chip').forEach(c => { const active = c.dataset.status === ''; c.classList.toggle('active', active); c.setAttribute('aria-pressed', String(active)); });
  reloadQuotes();
});
$('#type-filter').addEventListener('click', e => {
  const chip = e.target.closest('.chip'); if (!chip) return;
  $$('#type-filter .chip').forEach(c => c.classList.toggle('active', c === chip));
  state.quoteFilter.type = chip.dataset.type; reloadQuotes();
});

// ---------------------------------------------------------------- soạn báo giá
/** Danh mục sản phẩm tải sẵn về trình duyệt (xem loadCatalogSnapshot). */
const catalog = { version: '', observedAt: null, items: null, checkedAt: 0, loading: null };
const editor = { id: null, revision: 0, base: {}, rows: [], type: 'B2B', dirty: false, customerId: '', pending: null, loading: false, approval: null };
const qf = $('#quote-form');
const field = name => qf.elements.namedItem(name);
const MOBILE_QUOTE_STEPS = ['info', 'products', 'review'];
function setMobileQuoteStep(step, scroll = true) {
  if (!MOBILE_QUOTE_STEPS.includes(step)) step = 'info';
  qf.dataset.mobileStep = step;
  const index = MOBILE_QUOTE_STEPS.indexOf(step);
  $$('.quote-mobile-steps [data-quote-step]', qf).forEach((b, i) => {
    b.setAttribute('aria-current', i === index ? 'step' : 'false');
    b.classList.toggle('done', i < index);
  });
  $('#quote-step-back').disabled = index === 0;
  $('#quote-step-next').hidden = index === MOBILE_QUOTE_STEPS.length - 1;
  $('#save-quote-m').hidden = false;
  $('#m-step-label').textContent = `Bước ${index + 1}/3 · ${['Thông tin', 'Sản phẩm', 'Kiểm tra'][index]}`;
  if (scroll && matchMedia('(max-width: 850px)').matches) $('#view-editor').scrollIntoView({ block: 'start' });
}
$('.quote-mobile-steps').addEventListener('click', e => {
  const b = e.target.closest('[data-quote-step]'); if (b) setMobileQuoteStep(b.dataset.quoteStep);
});
$('#quote-step-back').addEventListener('click', () => setMobileQuoteStep(MOBILE_QUOTE_STEPS[Math.max(0, MOBILE_QUOTE_STEPS.indexOf(qf.dataset.mobileStep) - 1)]));
$('#quote-step-next').addEventListener('click', () => setMobileQuoteStep(MOBILE_QUOTE_STEPS[Math.min(2, MOBILE_QUOTE_STEPS.indexOf(qf.dataset.mobileStep) + 1)]));
$('#quote-mobile-more').addEventListener('click', e => {
  e.stopPropagation();
  const open = qf.classList.toggle('quote-mobile-actions-open');
  e.currentTarget.setAttribute('aria-expanded', String(open));
});
document.addEventListener('click', e => {
  if (!e.target.closest('.quote-actions, #quote-mobile-more')) {
    qf.classList.remove('quote-mobile-actions-open');
    $('#quote-mobile-more').setAttribute('aria-expanded', 'false');
  }
});
/** Ghi chú & điều kiện mặc định theo loại báo giá – lấy nguyên từ web báo giá cũ (`public/quote-notes.js`). */
const QUOTE_NOTES = {
  HRC: '- Tổng thanh toán đã bao gồm thuế VAT theo từng sản phẩm.\n- Báo giá có hiệu lực 7 ngày kể ngày ký.\n- Phương thức thanh toán: Chuyển khoản.\n- Đơn vị bán hàng: CÔNG TY TNHH SẢN XUẤT THƯƠNG MẠI BÁCH NGÂN\n- Mã số thuế: 1801686576\n- Số tài khoản: 579268 tại Ngân hàng TMCP Á Châu - Chi Nhánh Cần Thơ\n- Thời gian giao hàng: Cập nhật cụ thể sau khi thống nhất chốt đơn hàng.\n- Địa chỉ giao hàng:\n- Thanh toán: 100% giá trị hợp đồng trong vòng 30 ngày kể từ ngày nhận được hàng và hóa đơn GTGT.\nTrân trọng kính chào.',
  B2B: '- Tổng giá trị thanh toán đã bao gồm thuế VAT theo từng sản phẩm.\n- Giá trên chỉ có hiệu lực trong 30 ngày.\n- Thời gian giao hàng: Cập nhật cụ thể sau khi thống nhất chốt đơn hàng.\n- Địa chỉ giao hàng:\n- Phương thức thanh toán: Chuyển khoản.\n- Đơn vị bán hàng: CÔNG TY TNHH SẢN XUẤT THƯƠNG MẠI BÁCH NGÂN\n- Mã số thuế: 1801686576\n- Số tài khoản: 579268 tại Ngân hàng TMCP Á Châu - Chi Nhánh Cần Thơ\n- Bên Mua sẽ tiến hành tạm ứng 30% trị giá hợp đồng ngay sau khi Hợp đồng ký kết.\n- 70% trị giá còn lại của hợp đồng sẽ thanh toán trước khi nhận hàng.\nHy vọng bảng chào giá đáp ứng được yêu cầu của Quý Khách hàng.\nTrân trọng kính chào.',
  VIGIFTS: '- Tổng giá trị thanh toán đã bao gồm thuế VAT theo từng sản phẩm.\n- Giá trên chỉ có hiệu lực trong vòng 7 ngày kể từ ngày gửi chào giá.\n- Thời gian giao hàng: Cập nhật cụ thể sau khi thống nhất chốt đơn hàng.\n- Địa chỉ giao hàng:\n- Phương thức thanh toán: Chuyển khoản.\nTài khoản: CÔNG TY TNHH SẢN XUẤT THƯƠNG MẠI QUẢNG CÁO VIGIFTS.\nSố tài khoản: 159063909 tại Ngân Hàng TMCP Á Châu, CN Cần Thơ.\n+ Bên Mua sẽ tiến hành tạm ứng 50% trị giá hợp đồng ngay sau khi Hợp đồng ký kết.\n+ 50% trị giá còn lại của hợp đồng sẽ thanh toán khi nhận đầy đủ hàng hoá và chứng từ kèm theo.\nHy vọng bảng chào giá đáp ứng được yêu cầu của Quý Khách hàng.\nTrân trọng kính chào,',
};
const defaultNotes = type => quoteSellerNotes(withPaymentNotes(QUOTE_NOTES[type] || QUOTE_NOTES.HRC, defaultPaymentTerms(type), 0, moneyWords),type);
function syncPaymentNotes(total = displayTotals(currentDoc(),totals).total) {
  if (editor.base.paymentTerms && !editor.base.paymentNotesManual) field('notes').value = withPaymentNotes(field('notes').value, editor.base.paymentTerms, total, moneyWords);
}
/** Ngày giao dự kiến là nguồn cho dòng thời gian giao hàng; giữ nguyên các ghi chú khác. */
function notesWithDeliveryDate(notes, date) {
  const text = String(notes || '');
  const formatted = fmtDate(date);
  const fallback = 'Cập nhật cụ thể sau khi thống nhất chốt đơn hàng.';
  if (formatted) {
    const line = '- Thời gian giao hàng: giao hàng ngày ' + formatted + '.';
    return /^[ \t]*[-–•]?[ \t]*Thời gian giao hàng:[^\r\n]*/im.test(text)
      ? text.replace(/^([ \t]*[-–•]?[ \t]*Thời gian giao hàng:)[^\r\n]*/im, '$1 giao hàng ngày ' + formatted + '.')
      : text + (text && !text.endsWith('\n') ? '\n' : '') + line;
  }
  // Xoá ngày đã chọn: chỉ đưa dòng tự sinh về mặc định, không xoá ghi chú tự viết.
  return text.replace(/^([ \t]*[-–•]?[ \t]*Thời gian giao hàng:)[ \t]*giao hàng ngày \d{2}\/\d{2}\/\d{4}\.?[ \t]*$/im, '$1 ' + fallback);
}
function syncDeliveryNotes() {
  field('notes').value = notesWithDeliveryDate(field('notes').value, field('deliveryDate').value);
}

const bankPolicy = globalThis.QuoteSellerIdentity;
function updateBankWarning() {
  $('#quote-bank-confirm').hidden = true;
  $('#quote-bank-prompt').textContent = '';
  $('#quote-bank-apply').onclick = null;
  const notes = field('notes').value, type = editor.type;
  const source = bankPolicy.templateBankLine(notes);
  if (!source || source.key !== editor.base.defaultBankSource) delete editor.base.defaultBankSource;
  let message = '';
  try { bankPolicy.assertPaymentOwner({type,notes}); } catch (e) { message = e.message; }
  $('#quote-bank-warning').hidden = !message;
  $('#quote-bank-message').textContent = message;
  $('#quote-bank-reset').hidden = !message || !bankPolicy.bankCorrection(notes,type);
}
// Capture the editor and session once. Check again after asynchronous rendering,
// immediately before handing bytes to the browser. Never refresh the form here.
function quoteExportGuard() {
  const { id, revision, base } = editor;
  const session = token, user = workspaceAccess(state.user), route = location.hash, version = quoteEditVersion;
  const stale = () => Error('Báo giá hoặc quyền truy cập đã thay đổi. Tải lại báo giá và kiểm tra trước khi xuất.');
  function checkLocal() {
    if (!state.user?.id || user !== workspaceAccess(state.user) || session !== token || location.hash !== route ||
        editor.loading || saving || editor.base !== base || editor.id !== id || editor.revision !== revision ||
        quoteEditVersion !== version || approvalBlock()) throw stale();
  }
  return async () => {
    checkLocal();
    let fresh;
    try {
      fresh = await apiRequest('/quotes/' + encodeURIComponent(id), 'GET', undefined, () => false, 'no-store');
    } catch {
      throw Error('Không xác minh được phiên bản và quyền truy cập. Tải lại báo giá trước khi xuất.');
    }
    checkLocal();
    const data = fresh?.data;
    if (fresh?.id !== id || !Number.isInteger(revision) || fresh.revision !== revision ||
        fresh.approvalStatus !== 'approved' || !data || data.type !== base.type ||
        data.template !== base.template || data.quoteNo !== base.quoteNo ||
        (data.notes ?? '') !== (base.notes ?? '') || !data.rows?.length) throw stale();
    bankPolicy.assertPaymentOwner(data);
    return data;
  };
}
function checkExportBank(data) {
  clearQuotePrint();
  try { bankPolicy.assertPaymentOwner(data); return true; }
  catch (error) {
    setMobileQuoteStep('review', false);
    updateBankWarning();
    const warning = $('#quote-bank-warning');
    const notes = field('notes');
    const reset = $('#quote-bank-reset');
    if (notes.disabled) {
      reset.hidden = true;
      $('#quote-bank-message').textContent += ' Liên hệ Manager hoặc yêu cầu quyền sửa báo giá đã duyệt.';
    } else if (!reset.hidden) {
      reset.focus({preventScroll:true});
    } else {
      $('#quote-bank-message').textContent += ' Kiểm tra từng dòng thanh toán trong Ghi chú báo giá rồi lưu lại.';
    }
    warning.scrollIntoView({block:'center',behavior:'instant'});
    toast(error.message, 'err');
    return false;
  }
}
$('#quote-bank-keep').addEventListener('click', updateBankWarning);
$('#quote-bank-reset').addEventListener('click', () => {
  const notes = field('notes'), before = notes.value, type = editor.type, base = editor.base;
  const source = bankPolicy.bankCorrection(before,type);
  if (!source || notes.disabled) return;
  const target = bankPolicy.sellerFor(type);
  $('#quote-bank-prompt').textContent = 'Thay dòng “' + source.line + '” bằng tài khoản của ' + target.name + ' — ' + target.bank + '? Các ghi chú khác sẽ được giữ nguyên.';
  $('#quote-bank-reset').hidden = true;
  $('#quote-bank-confirm').hidden = false;
  $('#quote-bank-apply').onclick = () => {
    if (notes.disabled || base !== editor.base || type !== editor.type || before !== notes.value) return updateBankWarning();
    notes.value = source.after;
    base.defaultBankSource = bankPolicy.templateBankLine(notes.value)?.key;
    updateBankWarning();
    markDirty();
    toast('Đã sửa trên màn hình. Lưu báo giá và kiểm tra trạng thái duyệt trước khi tải lại.');
  };
});
$('#reset-notes').addEventListener('click', async () => {
  const notes = field('notes');
  if (notes.value.trim() && notes.value !== notesWithDeliveryDate(defaultNotes(editor.type), field('deliveryDate').value) && !await confirmBox('Thay nội dung ghi chú hiện tại bằng ghi chú mặc định?', { ok: 'Thay' })) return;
  notes.value = defaultNotes(editor.type);
  editor.base.defaultBankSource = bankPolicy.templateBankLine(notes.value)?.key;
  updateBankWarning();
  editor.base.paymentNotesManual = false;
  editor.base.paymentTerms ||= defaultPaymentTerms(editor.type);
  syncPaymentNotes(); syncDeliveryNotes(); markDirty();
});
/** Kiểm tra điều khoản thanh toán (dùng chung hộp Tạo báo giá và hộp Điều khoản thanh toán). '' = hợp lệ. */
function termsError(depositRate, balanceTerm) {
  if (!Number.isFinite(depositRate) || depositRate < 0 || depositRate > 100) return 'Tỷ lệ đặt cọc phải từ 0 đến 100%.';
  if (depositRate < 100 && (!balanceTerm || balanceTerm.length > 500 || /^[+-]?\d+(?:[.,]\d+)?\s*(?:ngày)?$/i.test(balanceTerm) && (!/^\d+\s*(?:ngày)?$/i.test(balanceTerm) || parseInt(balanceTerm, 10) > 3650)))
    return 'Nhập thời hạn thanh toán phần còn lại: số ngày (0–3650) hoặc điều kiện bằng chữ.';
  return '';
}
/**
 * Hộp "Điều khoản thanh toán" trên báo giá (Manager xem lại khi duyệt, hoặc người lập khi còn sửa được): tỷ lệ cọc, hạn thanh toán phần còn lại,
 * chiết khấu (khách có CK riêng → áp lại CK theo thương hiệu; không thì CK toàn bảng cho mọi dòng). Ghi chú thanh toán tự cập nhật; bấm Lưu báo giá để lưu.
 */
$('#edit-terms').addEventListener('click', async () => {
  const t = editor.base.paymentTerms || defaultPaymentTerms(editor.type);
  let profile = null;
  if (editor.customerId) profile = await api('/customers/' + encodeURIComponent(editor.customerId)).catch(() => null);
  const credit = profile?.customer?.creditLimit, brand = brandDiscountText(profile?.discounts || editor.brandDiscounts);
  const dlg = document.createElement('dialog'); dlg.className = 'modal narrow';
  dlg.innerHTML = `<form method="dialog" novalidate><div class="modal-head"><div><span class="eyebrow">Báo giá ${esc(field('quoteNo').value || '')}</span><h2>Điều khoản thanh toán</h2></div><button type="button" class="icon-btn" data-x aria-label="Đóng">×</button></div>
    <div class="modal-body"><div class="form-grid cols-2">
      <label>Tỷ lệ đặt cọc (%)<input name="rate" inputmode="decimal" value="${esc(t.depositRate ?? '')}"></label>
      <label>Thời hạn thanh toán phần còn lại<input name="term" list="nq-payment-options" maxlength="500" value="${esc(t.balanceTerm ?? '')}"></label>
      ${credit != null ? `<p class="muted small span-2">Giới hạn công nợ của ${esc(profile.customer.name || 'khách')}: ${money(credit)}</p>` : ''}
      <p class="muted small span-2">Áp dụng sẽ tạo lại dòng thanh toán trong ghi chú, thay phần thanh toán đã nhập tay.</p>
      <p class="muted small span-2">Nhập số ngày tính từ ngày giao hàng (0 = ngay sau giao), hoặc điều kiện bằng chữ. Đặt cọc 100% = thanh toán toàn bộ trước khi giao hàng.</p>
      ${isSaleEditor() ? '' : brand ? `<label class="span-2 check-line"><input type="checkbox" name="brand"> Áp lại CK riêng của khách cho các dòng (${esc(brand)})</label>`
        : `<label class="span-2">Chiết khấu toàn bảng (%)<input name="disc" inputmode="decimal" placeholder="Để trống = giữ CK từng dòng"></label>`}
    </div><p class="error" data-err role="alert"></p></div>
    <div class="modal-foot"><button type="button" class="btn secondary" data-x>Huỷ</button><button class="btn primary">Áp dụng</button></div></form>`;
  document.body.append(dlg); dlg.showModal();
  const close = () => { dlg.close(); dlg.remove(); };
  dlg.querySelectorAll('[data-x]').forEach(b => b.addEventListener('click', close));
  dlg.addEventListener('cancel', close);
  dlg.querySelector('form').addEventListener('submit', e => {
    e.preventDefault();
    const f = e.target.elements, rateText = f.rate.value.trim(), depositRate = rateText ? parseNum(rateText) : NaN, balanceTerm = f.term.value.trim();
    const discText = f.disc?.value.trim() || '', disc = discText ? parseNum(discText) : null, err = termsError(depositRate, balanceTerm);
    if (err || (disc !== null && !(disc >= 0 && disc <= 100))) { dlg.querySelector('[data-err]').textContent = err || 'Chiết khấu toàn bảng phải từ 0 đến 100%.'; return; }
    editor.base.paymentTerms = { depositRate, balanceTerm };
    editor.base.paymentNotesManual = false;
    const pct = r => f.brand?.checked ? customerDiscount(r.brand, profile.discounts, 'percent') : disc;
    if (f.brand?.checked || disc !== null) for (const r of editor.rows) {
      if (simpleManualLine(r)) continue;
      const p = pct(r); if (!(p > 0) && !(disc !== null)) continue; // áp lại CK khách: dòng ngoài 3 thương hiệu giữ nguyên
      r.discount = r.discountType === 'amount' ? Math.round((Number(r.price) || 0) * p / 100) : p;
    }
    renderLines(); syncPaymentNotes(); markDirty(); close();
    toast('Đã cập nhật điều khoản – bấm "Lưu báo giá" để lưu.');
  });
});
const PACKAGING_DEFAULT = 'theo tiêu chuẩn nhà sản xuất';

/**
 * Số báo giá tự sinh: HRC_BG_001_06102026, B2B_BG_002_06102026, VG_BG_001_06102026 (đếm theo loại + ngày trên TOÀN CÔNG TY).
 * Số kế tiếp lấy từ máy chủ (GET /quotes/next-no, `refreshQuoteNo`) vì nhân viên chỉ thấy báo giá của mình; lúc lưu máy chủ
 * vẫn kiểm lại – số tự sinh bị người khác lấy trước thì tự đổi sang số kế tiếp còn trống.
 */
const QUOTE_PREFIX = { HRC: 'HRC', B2B: 'B2B', VIGIFTS: 'VG', SALE: 'SALE' };
const isSaleEditor = () => editor.base?.template === 'sale';
const editorQuoteChoice = () => isSaleEditor() ? 'SALE' : editor.type;
const quoteKind = type => `${QUOTE_PREFIX[type] || 'B2B'}_BG`;
const quoteSeriesKey = (type, date) => `${quoteKind(type)}|${date}`;
const quoteLegacyHead = (type, date) => `${quoteKind(type)}${date.replaceAll('-', '')}_`;
const serverQuoteNo = new Map();
function nextQuoteNo(type = 'B2B', date = todayIso()) {
  date = date || todayIso();
  const prefix = quoteKind(type), legacy = quoteLegacyHead(type, date);
  const local = nextDocumentNumber(prefix, date, (state.quotes || []).map(q => q.quoteNo || ''), legacy);
  const remote = serverQuoteNo.get(quoteSeriesKey(type, date));
  return (documentSequence(remote || '', prefix, date, legacy) || 0) > (documentSequence(local, prefix, date, legacy) || 0) ? remote : local;
}
async function refreshQuoteNo(type, date) {
  date = date || todayIso();
  try { const r = await api(`/quotes/next-no?type=${encodeURIComponent(type)}&date=${encodeURIComponent(date)}`); serverQuoteNo.set(quoteSeriesKey(type, date), r.quoteNo); } catch { /* số tạm; máy chủ kiểm lại lúc lưu */ }
}
const isAutoQuoteNo = (no, type, date) => {
  date = date || todayIso();
  return documentSequence(no, quoteKind(type), date, quoteLegacyHead(type, date)) != null;
};
/** Báo giá mới chưa lưu: cập nhật số tự sinh theo máy chủ (nếu người dùng chưa tự gõ số). */
async function syncEditorQuoteNo() {
  if (editor.id) return;
  const type = editorQuoteChoice(), date = field('date').value || todayIso();
  await refreshQuoteNo(type, date);
  const f = field('quoteNo');
  if (!editor.id && editorQuoteChoice() === type && isAutoQuoteNo(f.value.trim(), type, date)) f.value = nextQuoteNo(type, date);
}
/** Chiết khấu toàn bảng chọn lúc tạo báo giá: áp cho mọi dòng mới (vẫn sửa riêng từng dòng được). */
const defaultLineDiscount = () => editor.defaultDiscount > 0 ? { discount: editor.defaultDiscount, discountType: 'percent' } : {};
const blankRow = () => ({ id: uid(), name: '', sku: '', unit: '', qty: 1, price: 0, discount: 0, discountType: editor.discountMode || 'percent', printFee: 0, packagingDescription: PACKAGING_DEFAULT, ...defaultLineDiscount() });
function newQuoteData(extra = {}) {
  const choice = extra.type || 'B2B', type = choice === 'SALE' ? 'B2B' : choice, date = extra.date || todayIso();
  const paymentTerms = extra.paymentTerms || defaultPaymentTerms(type);
  return { type, quoteNo: nextQuoteNo(choice, date), date, vat: 8, customer: '', owner: state.user?.name || '', ownerPhone: state.user?.phone || '', notes: quoteSellerNotes(withPaymentNotes(QUOTE_NOTES[type] || QUOTE_NOTES.HRC, paymentTerms, 0, moneyWords),type), notesVersion: 2, paymentTerms, ...(!Object.hasOwn(extra, "notes") ? {defaultBankSource:type === "VIGIFTS" ? "VG" : "BN"} : {}), ...extra, type, ...(choice === 'SALE' ? {template: 'sale'} : {}), rows: extra.rows || [] };
}

let editorLoadSequence = 0;
async function openEditor(id) {
  const sequence = ++editorLoadSequence, requestedHash = location.hash;
  const current = () => sequence === editorLoadSequence && location.hash === requestedHash;
  $('#quote-error').textContent = ''; $('#conflict-banner').hidden = true; $('#quote-customer-memory-status').hidden = true;
  if (id === 'new') {
    editor.loading = false; qf.inert = false;
    const pending = editor.pending; editor.pending = null;
    editor.defaultDiscount = Number(pending?.defaultDiscount) || 0;
    if (pending) delete pending.defaultDiscount;
    fillEditor(null, 0, pending || newQuoteData());
    if (pending) markDirty();
    syncEditorQuoteNo();
    // Focusing the customer on mobile scrolls the draft and hides the lookup launcher.
    if (!(pending?.rows?.length && matchMedia('(max-width: 850px)').matches)) {
      setTimeout(() => { if (current() && !qf.contains(document.activeElement)) (pending?.customer ? field('quoteNo') : field('customer')).focus(); }, 50);
    }
    return;
  }
  if (editor.id === id && !editor.loading && editor.dirty) return; // quay lại đúng báo giá đang sửa
  editor.loading = true;
  $('#editor-title').textContent = 'Đang tải báo giá…';
  qf.inert = true;
  try {
    const q = await api('/quotes/' + encodeURIComponent(id));
    if (!current() || editor.dirty) return;
    fillEditor(q.id, q.revision, q.data, q);
  } catch (e) {
    if (!current()) return;
    toast(e.message, 'err');
    if (e.status !== 401) { editor.dirty = false; go('#/quotes'); }
  } finally { if (current()) { editor.loading = false; qf.inert = false; updateQuoteActions(); } }
}

function fillEditor(id, revision, data, meta = {}) {
  // Lưu xong (cùng báo giá) thì giữ nguyên mục lợi nhuận / cột giá nhập đang mở; mở báo giá khác thì đóng lại.
  const keepProfit = !!id && (editor.id === id || (!editor.id && saving));
  editor.approval = id ? { status: meta.approvalStatus || 'pending', at: meta.approvedAt || '', by: meta.approvedByName || '', canApprove: meta.canApprove ?? (keepProfit ? editor.approval?.canApprove : undefined), fromCustomer: meta.fromCustomer ?? (keepProfit ? editor.approval?.fromCustomer : false), canEdit: meta.canEdit ?? (keepProfit ? editor.approval?.canEdit : undefined), editRequest: meta.editRequest ?? (keepProfit && editor.revision === revision ? editor.approval?.editRequest : null) } : null;
  clearQuotePrint();
  editor.id = id; editor.revision = revision; editor.base = structuredClone(data);
  editor.type = ['B2B', 'HRC', 'VIGIFTS'].includes(data.type) ? data.type : 'B2B';
  editor.customerId = data.customerId || ''; editor.customerName = data.customerId ? data.customer : ''; loadBrandDiscounts();
  editor.rows = (data.rows || []).map(r => ({ ...r, id: r.id || uid(), discountType: r.discountType || 'percent' }));
  setMobileQuoteStep('info', false);
  qf.reset();
  for (const name of ['quoteNo', 'date', 'owner', 'ownerPhone', 'customer', 'contact', 'phone', 'email', 'customerTaxCode', 'customerAddress', 'notes', 'internalNote'])
    field(name).value = data[name] ?? '';
  field('deliveryDate').value = data.deliveryDate || data.delivery_date || '';
  syncDeliveryNotes();
  field('vat').value = fmtNum(Number(data.vat ?? 8));
  editor.discountMode = data.discountMode || editor.rows[0]?.discountType || 'percent';
  if (!keepProfit) editor.showCostFields = false;
  setProfit(keepProfit && editor.showProfit);
  setType(data.template === 'sale' ? 'SALE' : editor.type, false);
  $('#editor-title').textContent = id ? data.quoteNo || 'Báo giá' : 'Tạo báo giá';
  $('#editor-revision').hidden = !id; $('#editor-revision').textContent = 'Phiên bản ' + revision;
  $('#duplicate-quote').hidden = !id;
  $('#breadcrumb').textContent = id ? data.quoteNo || 'Sửa báo giá' : 'Tạo báo giá';
  $$('input, textarea', qf).forEach(i => i.classList.remove('invalid'));
  renderLines(); updateContactsButton();
  editor.dirty = false; $('#editor-dirty').hidden = true;
  refreshQuoteDocument(id); refreshQuoteHold(id);
  updateQuoteActions();
  fillMissingImages();
  quoteDeviceDraft.offer();
}
const quoteDeviceDraft=bindQuoteDeviceDraft({form:qf,user:()=>state.user?.id,id:()=>editor.id,revision:()=>editor.revision,dirty:()=>editor.dirty,readData:collectQuote,restore:data=>{fillEditor(editor.id,editor.revision,data);markDirty();}});
let quoteEditVersion = 0;
function markDirty() { quoteEditVersion++; if (!editor.dirty) { editor.dirty = true; $('#editor-dirty').hidden = false; updateQuoteActions(); } quoteDeviceDraft.schedule(); }
qf.addEventListener('input', e => {
  if (e.target.name === 'notes') { editor.base.paymentNotesManual = true; updateBankWarning(); renderQuoteVat(); }
  markDirty();
  if (e.target.name === 'deliveryDate') { syncDeliveryNotes(); renderQuoteVat(); }
  if (e.target.name === 'vat') { const v = parseNum(e.target.value); e.target.classList.toggle('invalid', !(v >= 0 && v <= 100)); calculate(); }
  if (['customer', 'phone'].includes(e.target.name)) {
    if (editor.customerName && e.target.name === 'customer' && e.target.value.trim() !== editor.customerName) { editor.customerId = ''; editor.customerName = ''; editor.base.customerCode = ''; editor.brandDiscounts = null; }
    updateContactsButton();
  }
  if (e.target.name === 'quoteNo') $('#editor-title').textContent = e.target.value || 'Báo giá';
});
field('vat').addEventListener('blur', e => { const v = parseNum(e.target.value); if (v >= 0) e.target.value = fmtNum(v); });

function setType(choice, dirty = true) {
  const sale = choice === 'SALE', type = sale ? 'B2B' : choice, oldChoice = editorQuoteChoice();
  if (dirty && sale && !isSaleEditor() && editor.rows.length) return toast('Chọn mẫu Sale trước khi thêm sản phẩm. Tạo báo giá Sale mới để giữ nguyên giá và ảnh của báo giá hiện tại.', 'err');
  const notes = field('notes');
  if (dirty && !notes.value.trim()) {
    notes.value = defaultNotes(type);
    editor.base.defaultBankSource = bankPolicy.templateBankLine(notes.value)?.key;
  } else if (dirty && editor.base.defaultBankSource) {
    const updated = bankPolicy.switchBank(notes.value,editor.base.defaultBankSource,type);
    if (updated !== notes.value) {
      notes.value = updated;
      editor.base.defaultBankSource = bankPolicy.templateBankLine(updated)?.key;
    }
  }
  notes.value=quoteSellerNotes(notes.value,type);
  syncDeliveryNotes();
  // Báo giá chưa lưu còn số tự sinh của loại cũ thì đổi sang tiền tố của loại mới.
  const reNumber = dirty && !editor.id && isAutoQuoteNo(field('quoteNo').value.trim(), oldChoice, field('date').value);
  if (reNumber) field('quoteNo').value = nextQuoteNo(choice, field('date').value);
  editor.type = type;
  updateBankWarning();
  if (dirty && !$('#quote-bank-warning').hidden) toast($('#quote-bank-message').textContent,'err');
  if (sale) { editor.base.template = 'sale'; editor.defaultDiscount = 0; } else delete editor.base.template;
  qf.classList.toggle('type-sale', sale);
  if (reNumber) syncEditorQuoteNo();
  $$('#type-seg button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === choice)));
  $('#type-hint').textContent = sale ? 'Cho lưu nháp khi thiếu ảnh; bắt buộc đủ ảnh thiết kế riêng trước khi gửi duyệt, duyệt và xuất file. Thành tiền = SL × (Giá bán + Phí in), chưa VAT. Giá TB tham khảo từ đơn được xem trong 6 tháng, chưa VAT và phí in; không tự thay giá bán.' : type === 'HRC' ? 'Báo giá HRC: không có cột phí in.' : 'Phí in (F7) được cộng vào giá sau chiết khấu.';
  qf.classList.toggle('type-hrc', type === 'HRC');
  if (dirty) { markDirty(); }
  renderLines();
}
$('#type-seg').addEventListener('click', e => { const b = e.target.closest('button'); if (b && b.dataset.value !== editorQuoteChoice()) setType(b.dataset.value); });
// Manager: "Xem lợi nhuận tạm tính" mở mục "Lợi nhuận nhanh" như web cũ; nút "Xem giá nhập" trong mục đó mới hiện 2 cột CK mua vào / Giá nhập.
function setProfit(on) {
  editor.showProfit = on && ['manager','employee'].includes(state.user?.role);
  $('#profit-card').hidden = !editor.showProfit;
  if(!isManager()){for(const id of ['sum-cost','sum-gross','sum-margin'])$('#'+id).textContent='';$('#printing-head').replaceChildren();$('#printing-rows').replaceChildren();}
  $('#toggle-profit').textContent = isManager() ? (editor.showProfit ? 'Ẩn lợi nhuận tạm tính' : 'Xem lợi nhuận tạm tính') : (editor.showProfit ? 'Ẩn tổng hợp báo giá' : 'Xem tổng hợp báo giá');
  $('#profit-title').textContent = isManager() ? 'Lợi nhuận nhanh' : 'Tổng hợp báo giá';
  $('#toggle-profit').setAttribute('aria-expanded', String(editor.showProfit));
  refreshCostToggle();
}
function refreshCostToggle() {
  const b = $('#toggle-cost-fields');
  b.textContent = editor.showCostFields ? 'Ẩn giá nhập' : 'Xem giá nhập'; b.setAttribute('aria-pressed', String(!!editor.showCostFields));
}
$('#toggle-profit').addEventListener('click', () => { setProfit(!editor.showProfit); renderLines(); });
$('#toggle-cost-fields').addEventListener('click', () => {
  if (!isManager()) return;
  editor.showCostFields = !editor.showCostFields; refreshCostToggle(); renderLines();
  toast(editor.showCostFields ? 'Đã hiện cột giá nhập' : 'Đã ẩn cột giá nhập');
});

// ----- dòng sản phẩm (cột theo web cũ: HRC không có Phí in; B2B/VIGIFTS có Phí in F7, Bộ gồm, Mô tả in ấn, Đóng gói)
const NUM_FIELDS = { qty: 4, price: 2, discount: 2, printFee: 2 };
// Dòng thêm trống chỉ tính SL × đơn giá, kể cả sau khi chèn hình/nhập mã.
// Giữ điều khiển cho dòng cũ có CK/phí in để không âm thầm thay đổi số tiền đã lưu.
const simpleManualLine = r => (r.manualLine === true || !String(r.sku || '').trim()) && !Number(r.discount) && !Number(r.printFee);
const showCostCols = () => !!editor.showCostFields && isManager();
function lineHead() {
  if (isSaleEditor()) return saleLineHead();
  const modes = new Set(editor.rows.map(r => r.discountType || 'percent'));
  const mode = modes.size > 1 ? 'mixed' : [...modes][0] || editor.discountMode || 'percent';
  const disc = `<span class="disc-head">CK (F6)<select id="discount-mode" aria-label="Đơn vị chiết khấu cả cột">${mode === 'mixed' ? '<option value="mixed" selected disabled>Nhiều loại</option>' : ''}<option value="percent" ${mode === 'percent' ? 'selected' : ''}>%</option><option value="amount" ${mode === 'amount' ? 'selected' : ''}>đ/SP</option></select></span>`;
  const hrc = editor.type === 'HRC';
  return `<tr><th class="col-idx">STT</th><th class="col-img">Hình ảnh</th><th class="col-product">${hrc ? 'Sản phẩm / Mã hàng' : 'Tên hàng / Mã hàng'}</th><th class="col-unit">ĐVT</th><th class="col-qty">Số lượng</th><th class="col-price">Đơn giá <span class="quote-vat-label">(-VAT)</span></th><th class="col-disc">${disc}</th>${hrc ? '' : '<th class="col-print">Phí in (F7)</th>'}<th class="col-after right">${hrc ? 'Đơn giá CK' : 'Giá sau CK'} <span class="quote-vat-label">(-VAT)</span></th><th class="col-total right">Thành tiền <span class="quote-vat-label">(-VAT)</span></th>${showCostCols() ? '<th class="col-pd">Giá nhập / CK mua</th><th class="col-cost right">Giá nhập</th>' : ''}<th class="col-act"><span class="sr-only">Xoá</span></th></tr>`;
}
function packingSpec(r) {
  const n = v => Number(v).toLocaleString('vi-VN', { maximumFractionDigits: 3 }), parts = [];
  if (Number(r.perCarton) > 0) parts.push(`${n(r.perCarton)} ${r.unit || 'cái'}/thùng`);
  if (Number(r.cartonWeight) > 0) parts.push(`nặng ${n(r.cartonWeight)} kg/thùng`);
  return parts.join('; ');
}
function lineCell(r, i) {
  if (isSaleEditor()) return saleLineCell(r, i, {esc, fmtNum, image: imgTag, average: sku => salePriceSuggestions.view(sku, {esc, money})});
  const n = (k, label, extra = '') => `<input class="num-input" inputmode="decimal" data-k="${k}" value="${r[k] === '' ? '' : fmtNum(Number(r[k] || 0), NUM_FIELDS[k])}" aria-label="${label} dòng ${i + 1}" ${extra}>`;
  const costMode = costModeOf(r), costValue = costMode === 'manual' ? r.costPrice : r.purchaseDiscount;
  const hrc = editor.type === 'HRC';
  const meta = [r.brand, r.pattern, r.pricePolicy, Number.isFinite(r.taxRate) ? `VAT ${fmtNum(r.taxRate)}%` : ''].filter(Boolean).join(' · ');
  const text = (k, label, ph) => `<label class="sub-field${k === 'manualDescription' ? ' manual-note' : ''}"><span>${label}</span><input data-k="${k}" value="${esc(r[k] ?? '')}" placeholder="${ph}" maxlength="2000"></label>`;
  const custom = manualLineDescription(r) !== null;
  if(custom && r.manualDescription === undefined) r.manualDescription = manualLineNote(r);
  if (!custom && !hrc && r.packagingDescription === undefined) r.packagingDescription = PACKAGING_DEFAULT;
  const manual = simpleManualLine(r);
  return `<tr data-i="${i}" class="${manual ? 'manual-line' : ''}">
    <td class="col-idx">${i + 1}</td>
    <td class="col-img"><button type="button" class="img-btn" data-image title="${r.image ? 'Đổi hình' : 'Chèn hình'}">${r.image ? imgTag(r.image) : `<span class="thumb add">${PLACEHOLDER}<small>Chèn hình</small></span>`}</button></td>
    <td class="col-product" data-label="Sản phẩm">
      <textarea class="name-input" data-k="name" rows="1" placeholder="${manual ? 'Tên phụ phí / nội dung thêm…' : 'Gõ tên hoặc mã để tìm sản phẩm…'}" maxlength="4000" aria-label="Tên sản phẩm dòng ${i + 1}">${esc(r.name)}</textarea>
      ${custom ? '' : `<div class="sku-line"><input class="plain sku-input" data-k="sku" value="${esc(r.sku)}" placeholder="Mã hàng" maxlength="4000" aria-label="Mã hàng dòng ${i + 1}"><span class="quote-stock-warning" data-stock-warning hidden role="img" aria-label="">!</span>${r.sku ? '<button type="button" class="link-btn" data-stock title="Tồn các kho + lịch sử 20 giao dịch gần nhất">Tồn kho · Lịch sử</button>' : ''}</div>`}
      <span data-product-link>${quoteProductLink(r.sku, esc)}</span>
      ${!custom && meta ? `<div class="product-meta">${esc(meta)}</div>` : ''}
      ${!custom && hrc && packingSpec(r) ? `<div class="product-meta">Đóng gói: ${esc(packingSpec(r))}</div>` : ''}
      ${custom ? '<small class="muted">Phụ phí · Không kiểm tồn / xuất kho</small>' : ''}
      ${custom ? text('manualDescription', 'Mô tả phụ', 'Nội dung bổ sung (không bắt buộc)') : hrc ? '' : text('bundleContents', 'Bộ gồm', 'Ví dụ: 01 ly + 01 nắp') + text('printDescription', 'Mô tả in ấn', 'Ví dụ: in logo màu tại 01 vị trí') + text('packagingDescription', 'Đóng gói', PACKAGING_DEFAULT)}
    </td>
    <td class="col-unit" data-label="ĐVT"><input class="plain" data-k="unit" value="${esc(r.unit)}" placeholder="—" maxlength="40" aria-label="Đơn vị tính dòng ${i + 1}"></td>
    <td class="col-qty" data-label="Số lượng">${n('qty', 'Số lượng')}</td>
    <td class="col-price" data-label="Đơn giá (-VAT)"><div class="unit-field">${n('price', 'Đơn giá')}<b>đ</b></div></td>
    <td class="col-disc" data-label="CK (F6)">${manual ? '' : `<div class="unit-field">${n('discount', 'Chiết khấu')}<b>${r.discountType === 'amount' ? 'đ' : '%'}</b></div>`}</td>
    ${hrc ? '' : `<td class="col-print" data-label="Phí in (F7)">${manual ? '' : `<div class="unit-field">${n('printFee', 'Phí in')}<b>đ</b></div>`}</td>`}
    <td class="col-after num-cell" data-label="${hrc ? 'Đơn giá CK' : 'Giá sau CK'} (-VAT)"></td>
    <td class="line-total" data-label="Thành tiền (-VAT)"></td>
    ${showCostCols() ? `<td class="col-pd" data-label="Giá nhập / CK mua"><select data-cost-mode aria-label="Cách nhập giá vốn dòng ${i + 1}"><option value="discount"${costMode === 'discount' ? ' selected' : ''}>CK mua vào %</option><option value="manual"${costMode === 'manual' ? ' selected' : ''}>Giá trực tiếp</option></select><div class="unit-field"><input class="num-input" inputmode="text" data-k="purchaseCost" value="${Number.isFinite(costValue) ? fmtNum(costValue, 2) : ''}" placeholder="${costMode === 'manual' ? 'VD: 160k' : 'VD: 58%'}" aria-label="Giá nhập hoặc CK mua dòng ${i + 1}"><b data-cost-unit>${costMode === 'manual' ? 'đ' : '%'}</b></div></td><td class="col-cost num-cell" data-label="Giá nhập"></td>` : ''}
    <td class="line-actions"><button type="button" class="icon-btn danger" data-del title="Xoá dòng" aria-label="Xoá dòng ${i + 1}">×</button></td>
  </tr>`;
}
// Ẩn / hiện phần mô tả chi tiết của mỗi dòng (chỉ ẩn trên màn hình; dữ liệu, PDF, Excel giữ nguyên).
// Nhớ lựa chọn trên máy này (localStorage; không đọc được thì mặc định hiện).
const SUBS_KEY = 'bn-quote-hide-subs';
function applySubs(hide) {
  $('.lines-wrap').classList.toggle('hide-subs', hide);
  const b = $('#toggle-subs'); b.textContent = hide ? 'Hiện mô tả' : 'Ẩn mô tả'; b.setAttribute('aria-pressed', String(hide));
}
try { applySubs(localStorage.getItem(SUBS_KEY) === '1'); } catch { applySubs(false); }
$('#toggle-subs').addEventListener('click', () => {
  const hide = !$('.lines-wrap').classList.contains('hide-subs'); applySubs(hide);
  try { localStorage.setItem(SUBS_KEY, hide ? '1' : '0'); } catch { /* chế độ riêng tư: chỉ nhớ trong lượt này */ }
});
const salePriceSuggestions = createSalePriceSuggestions({api, changed: () => {
  if (!isSaleEditor() || $('#view-editor').hidden) return;
  $$('#line-list tr[data-i]').forEach(tr => { const row = editor.rows[Number(tr.dataset.i)], cell = tr.querySelector('.col-average'); if (cell && row) cell.innerHTML = salePriceSuggestions.view(row.sku, {esc, money}); });
}});
// Ô tên sản phẩm tự cao theo nội dung: trình duyệt có `field-sizing: content` thì CSS lo; trình duyệt cũ thì đặt chiều cao ở đây.
function fitNameInputs(list = $$('#line-list textarea.name-input')) {
  if (typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content')) return;
  for (const t of list) { if (t.tagName !== 'TEXTAREA') continue; t.style.height = 'auto'; t.style.height = t.scrollHeight + t.offsetHeight - t.clientHeight + 'px'; }
}
function renderLines(focus) {
  $('#line-head').innerHTML = lineHead();
  // Báo giá chưa có sản phẩm: thay dòng trống số 1 bằng lời mời "+ Thêm sản phẩm".
  $('#line-list').innerHTML = editor.rows.length ? editor.rows.map(lineCell).join('')
    : `<tr class="line-empty"><td colspan="${$$('#line-head th').length || 1}"><button type="button" class="add-first" data-add-first>＋ Thêm sản phẩm</button></td></tr>`;
  $('#bulk-discount').disabled=quoteDiscountLocked()||!editor.rows.some(discountProduct);
  $('#line-count').textContent = `(${editor.rows.length})`;
  $('#m-line-count').textContent = `${editor.rows.length} sản phẩm`;
  if ($('#shipping-card').open) renderShippingRows();
  qf.classList.toggle('type-hrc', editor.type === 'HRC');
  $('#toggle-subs').hidden = editor.type === 'HRC';
  $('#bulk-discount').hidden = isSaleEditor();
  if (isSaleEditor()) salePriceSuggestions.request(state.user?.id || '', editor.rows); // HRC không có 3 dòng mô tả
  calculate();
  fitNameInputs();
  if (focus !== undefined) $(`#line-list tr[data-i="${focus}"] [data-k="name"]`)?.focus();
}
function validateRowInput(input, r) {
  const k = input.dataset.k, v = parseNum(input.value);
  let ok = Number.isFinite(v) && v >= 0;
  if (k === 'discount') ok = ok && (r.discountType === 'amount' ? v <= Number(r.price || 0) : v <= 100);
  input.classList.toggle('invalid', !ok);
  return ok ? v : null;
}
/** Dòng theo CK tính lại từ đơn giá; dòng giá thủ công giữ nguyên. */
function syncCost(r) {
  syncPurchaseCost(r);
}
$('#line-head').addEventListener('change', e => {
  if (e.target.id !== 'discount-mode') return;
  const mode = e.target.value;
  for (const r of editor.rows) {
    if ((r.discountType || 'percent') === mode) continue;
    const v = Number(r.discount) || 0;
    r.discount = mode === 'amount' ? Number(r.price || 0) * v / 100 : (r.price ? v / r.price * 100 : 0);
    r.discountType = mode;
  }
  editor.discountMode = mode; markDirty(); renderLines();
});
function costInput(input, r) {
  const parsed = parsePurchaseCost(input.value, costModeOf(r));
  input.classList.toggle('invalid', parsed === null);
  if (!parsed) return false;
  applyPurchaseCost(r, parsed);
  const tr = input.closest('tr');
  tr.querySelector('[data-cost-mode]').value = parsed.mode;
  tr.querySelector('[data-cost-unit]').textContent = parsed.mode === 'manual' ? 'đ' : '%';
  input.placeholder = parsed.mode === 'manual' ? 'VD: 160k' : 'VD: 58%';
  return true;
}
$('#line-list').addEventListener('change', e => {
  const select = e.target.closest('[data-cost-mode]'); if (!select || !isManager()) return;
  const tr = select.closest('tr'), r = editor.rows[tr.dataset.i], mode = select.value;
  applyPurchaseCost(r, { mode, value: mode === 'manual' && Number.isFinite(r.costPrice) ? r.costPrice : null });
  markDirty(); renderLines();
  $(`#line-list tr[data-i="${tr.dataset.i}"] [data-k="purchaseCost"]`)?.focus();
});
$('#line-list').addEventListener('input', e => {
  const input = e.target.closest('[data-k]'); if (!input) return;
  const r = editor.rows[input.closest('tr').dataset.i], k = input.dataset.k;
  if (k === 'purchaseCost') { if (!isManager()) return; costInput(input, r); }
  else if (k in NUM_FIELDS) {
    const v = validateRowInput(input, r);
    r[k] = input.value.trim() === '' && ['price','qty','discount'].includes(k) ? '' : v ?? 0;
    if (k === 'price') { const d = input.closest('tr').querySelector('[data-k="discount"]'); if (d) validateRowInput(d, r); }
    syncCost(r);
  } else {
    // Tên sản phẩm là ô nhiều dòng (để hiện đủ tên dài) nhưng giá trị vẫn là một dòng như ô nhập cũ.
    if (k === 'name' && /[\r\n]/.test(input.value)) input.value = input.value.replace(/\s*[\r\n]+\s*/g, ' ');
    r[k] = input.value;
    if (k === 'sku') input.closest('tr').querySelector('[data-product-link]').innerHTML = quoteProductLink(r.sku, esc);
    if (k === 'name') fitNameInputs([input]);
  }
  markDirty(); calculate();
});
$('#line-list').addEventListener('focusout', e => {
  const cost = e.target.closest('[data-k="purchaseCost"]');
  if (cost && !cost.classList.contains('invalid')) {
    const r = editor.rows[cost.closest('tr').dataset.i], value = costModeOf(r) === 'manual' ? r.costPrice : r.purchaseDiscount;
    cost.value = Number.isFinite(value) ? fmtNum(value, 2) : ''; return;
  }
  const input = e.target.closest('[data-k]'); if (!input || !(input.dataset.k in NUM_FIELDS) || input.classList.contains('invalid')) return;
  const r = editor.rows[input.closest('tr').dataset.i], k = input.dataset.k;
  input.value = r[k] === '' ? '' : fmtNum(Number(r[k] || 0), NUM_FIELDS[k]);
});
let selectedLine = 0;
$('#line-list').addEventListener('focusin', e => {
  const tr = e.target.closest('tr[data-i]'); if (tr) selectedLine = Number(tr.dataset.i);
  if (e.target.classList?.contains('num-input')) setTimeout(() => e.target.select(), 0);
});
$('#line-list').addEventListener('keydown', e => {
  // Enter → xuống ô cùng cột ở dòng dưới; ở dòng cuối thì thêm dòng trống.
  if (e.key !== 'Enter' || !e.target.matches('input, textarea.name-input')) return;
  e.preventDefault();
  const tr = e.target.closest('tr'), i = Number(tr.dataset.i);
  if (i === editor.rows.length - 1) addLine(); else $(`#line-list tr[data-i="${i + 1}"] [data-k="${e.target.dataset.k}"]`)?.focus();
});
// F6: chiết khấu, F7: phí in của dòng đang chọn (như web cũ).
document.addEventListener('keydown', e => {
  if (!['F6', 'F7'].includes(e.key) || e.ctrlKey || e.altKey || e.metaKey || $('#view-editor').hidden || document.querySelector('dialog[open]')) return;
  e.preventDefault();
  const tr = $(`#line-list tr[data-i="${selectedLine}"]`) || $('#line-list tr');
  const input = tr?.querySelector(`[data-k="${e.key === 'F6' ? 'discount' : 'printFee'}"]`);
  if (!input) { toast(tr?.classList.contains('manual-line') ? 'Dòng thêm trống chỉ nhập số lượng và đơn giá.' : e.key === 'F7' ? 'Phí in có trên báo giá B2B và Vigifts.' : 'Thêm sản phẩm trước khi nhập chiết khấu.', 'err'); return; }
  input.focus(); input.select(); input.scrollIntoView({ block: 'nearest' });
});
$('#line-list').addEventListener('click', async e => {
  if (e.target.closest('[data-add-first]')) return $('#pick-products').click();
  const tr = e.target.closest('tr'); if (!tr) return;
  const i = Number(tr.dataset.i), rows = editor.rows;
  if (e.target.closest('[data-stock]')) return showProductCard(rows[i].sku, rows[i].name);
  if (e.target.closest('[data-image]')) return openImage(i);
  if (!e.target.closest('[data-del]')) return;
  const r = rows[i];
  if ((r.name || r.price) && !await confirmBox(`Xoá dòng "${r.name || 'sản phẩm ' + (i + 1)}"?`, { ok: 'Xoá', danger: true, delay: 0 })) return;
  rows.splice(i, 1);
  markDirty(); renderLines();
});
/** 4 kho xem nhanh trên báo giá, đúng thứ tự web cũ (`quoteWebWarehouses` trong lib/product-catalog.mjs). */
const QUOTE_WAREHOUSES = ['MINH LONG - LOCKNLOCK CẦN THƠ', 'KHO VIGIFTS', 'NCC', 'Hàng chờ về'];
/** Tồn kho của một mã (đúng 4 kho xem nhanh như web cũ; tên kho không khớp thì hiện mọi kho). */
async function stockHtml(sku) {
  const d = await api('/products?skus=' + encodeURIComponent(sku));
  const p = d.products.find(x => normalize(x.sku) === normalize(sku));
  if (!p) return { html: '<p class="muted">Chưa tìm thấy mã hàng này trong dữ liệu tồn kho hiện tại.</p>', product: null };
  const byName = new Map(d.warehouses.map(w => [normalize(w.name), w]));
  const list = (QUOTE_WAREHOUSES.some(n => byName.has(normalize(n))) ? QUOTE_WAREHOUSES.map(n => byName.get(normalize(n)) || { name: n }) : d.warehouses)
    .filter(w => hasSupplierStock(p) || !(w.kind === 'supplier' || normalize(w.name) === normalize('NCC')));
  const rows = list.map(w => { const v = w.id ? p.stock?.[w.id] : undefined; return `<div><span>${esc(w.name)}</span><strong>${v === undefined || v === null ? '—' : fmtNum(Number(v))}</strong></div>`; }).join('');
  const at = p.stockUpdatedAt || d.observedAt;
  return { product: p, html: `<div class="inventory-list">${rows}</div><p class="muted small">Cập nhật tồn gần nhất: ${esc(at ? new Date(at).toLocaleString('vi-VN') : 'Chưa có thời điểm cập nhật')}</p>` };
}
document.addEventListener('click', e => { const b = e.target.closest('[data-product-card]'); if (b) { if(location.hash.startsWith('#/quotes/')||location.hash.startsWith('#/pos'))showProductCard(b.dataset.productCard,b.dataset.name);else go('#/products/'+encodeURIComponent(b.dataset.productCard)); } });
/** Loại biến động trong lịch sử sản phẩm: nhãn, màu, chiều (+ nhập / − xuất). Cùng khoá với PRODUCT_MOVE_KINDS ở máy chủ. */
const MOVE_UI = {
  sale: ['Bán', 'order', ''], delivery: ['Giao hàng', 'debt', '−'], purchase: ['Nhập hàng', 'stock', '+'], transfer: ['Điều chuyển', 'delivery', ''],
  adjustment: ['Cân bằng kho', 'purchase', '±'], customer_return: ['Khách trả hàng', 'contract', '+'], supplier_return: ['Trả hàng NCC', 'quote', '−'],
};
/**
 * Thẻ sản phẩm: tồn các kho + LỊCH SỬ SẢN PHẨM (20 giao dịch gần nhất: bán, xuất kho, nhập hàng, điều chuyển, cân bằng kho, trả hàng).
 * Mở khi bấm vào sản phẩm ở trang Sản phẩm, hoặc "Tồn kho · Lịch sử" ở dòng báo giá.
 */
var productDetailUi=null;
function productDetail(){return productDetailUi ||= initProductDetail({api,root:$('#product-detail'),go,esc,money,fmtDate,canEdit:canUpdateProducts,onEdit:(sku,d)=>{if(seesPrices())state.policies=d.prices.map(p=>({id:p.policyId,name:p.name}));productAdmin().openEdit(sku);},userId:()=>state.user?.id});}
async function showProductCard(sku, name) {
  const dlg = document.createElement('dialog'); dlg.className = 'modal wide product-card';
  dlg.innerHTML = `<div class="modal-head"><div><span class="eyebrow">Sản phẩm · ${esc(sku)}</span><h2>${esc(name || sku)}</h2></div><button type="button" class="icon-btn" data-x aria-label="Đóng">×</button></div>
    <div class="modal-body"><h3 class="pc-title">Tồn kho hiện tại</h3><div data-stock-box><p class="muted">Đang tải tồn kho…</p></div>
      <div class="pc-head"><h3 class="pc-title">Lịch sử nhập / xuất kho <small class="muted">· số lượng +/− và tồn trước → sau</small></h3><select class="pc-wh" data-ledger-wh aria-label="Lọc theo kho"><option value="">Tất cả kho</option></select></div><div data-ledger><p class="muted">Đang tải sổ kho…</p></div>
      <div class="pc-head"><h3 class="pc-title">Lịch sử bán &amp; chứng từ <small class="muted">· 20 giao dịch gần nhất</small></h3><div class="chips pc-filter" data-filter></div></div><div data-history><p class="muted">Đang tải lịch sử…</p></div></div>
    <div class="modal-foot"><button type="button" class="btn secondary" data-x>Đóng</button>${canUpdateProducts() ? '<button type="button" class="btn secondary" data-update-product-card>Cập nhật sản phẩm</button>' : ''}<a class="btn primary" href="#/products/${encodeURIComponent(sku)}">Xem trang chi tiết</a></div>`;
  document.body.append(dlg); dlg.showModal();
  const close = () => { dlg.close(); };
  dlg.querySelector('[data-update-product-card]')?.addEventListener('click', () => { close(); productAdmin().openEdit(sku); });
  dlg.addEventListener('close', () => {
    const params = new URLSearchParams(location.hash.split('?')[1] || '');
    if (location.hash.startsWith('#/products?') && params.get('sku') === sku) {
      params.delete('sku');
      history.replaceState(null, '', location.pathname + location.search + '#/products' + (params.size ? '?' + params : ''));
    }
  });
  dlg.querySelectorAll('[data-x]').forEach(b => b.addEventListener('click', close)); dlg.addEventListener('close', () => dlg.remove());
  stockHtml(sku).then(r => {
    if (!dlg.isConnected) return;
    dlg.querySelector('[data-stock-box]').innerHTML = r.html;
    if (!name && r.product?.name) dlg.querySelector('h2').textContent = r.product.name;
  }).catch(ex => { if (!dlg.isConnected) return; dlg.querySelector('[data-stock-box]').innerHTML = `<p class="error">${esc(ex.message)}</p>`; });
  productLedger(dlg, sku, close);
  const box = dlg.querySelector('[data-history]');
  let d;
  try { d = await api('/products/' + encodeURIComponent(sku) + '/history'); } catch (ex) { box.innerHTML = `<p class="error">${esc(ex.message)}</p>`; return; }
  if (!d.history.length) { box.innerHTML = '<p class="muted">Chưa có giao dịch nào cho mã này (bán, xuất kho, nhập hàng, điều chuyển, cân bằng kho, trả hàng).</p>'; return; }
  const kinds = [...new Set(d.history.map(h => h.kind))];
  let filter = '';
  const qtyCell = h => { const m = MOVE_UI[h.kind] || ['', '', '']; const sign = m[2] === '±' ? (h.qty > 0 ? '+' : h.qty < 0 ? '−' : '') : m[2]; const tone = sign === '+' ? 'paid-text' : sign === '−' ? 'danger-text' : '';
    return `<b class="${tone}">${sign}${fmtNum(Math.abs(h.qty))}</b>${h.unit ? ' ' + esc(h.unit) : ''}`; };
  // Lịch sử đầy đủ: trang đầu 20 dòng, "Xem thêm" nạp phát sinh cũ hơn (GET …/history?before=).
  let loadingMore = false;
  const more = async () => {
    if (loadingMore || !d.nextCursor) return; loadingMore = true;
    try { const n = await api('/products/' + encodeURIComponent(sku) + '/history?before=' + encodeURIComponent(d.nextCursor)); d.history.push(...n.history); d.nextCursor = n.nextCursor; render(); }
    catch (ex) { toast(ex.message, 'err'); } finally { loadingMore = false; }
  };
  const render = () => {
    const rows = d.history.filter(h => !filter || h.kind === filter);
    box.innerHTML = (d.sales ? `<div class="stats sh-stats">${[['Giá bán gần nhất', d.sales.last], ['Thấp nhất', d.sales.min], ['Cao nhất', d.sales.max], ['Trung bình', d.sales.avg]].map(([k, v]) => `<article class="stat"><small>${k}</small><strong>${money(v)}</strong></article>`).join('')}</div>` : '')
      + `<div class="table-wrap"><table class="data-table pc-table"><thead><tr><th>Thời gian</th><th>Loại</th><th>Chứng từ</th><th>Khách / NCC · Kho</th><th class="right">Số lượng</th><th class="right">Đơn giá</th></tr></thead><tbody>
      ${rows.map(h => `<tr><td>${fmtDate(h.occurredAt)}<small>${new Date(h.occurredAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}</small></td>
        <td><span class="pill src ${MOVE_UI[h.kind]?.[1] || ''}">${esc(MOVE_UI[h.kind]?.[0] || h.kind)}</span>${h.status ? `<small>${esc(h.status)}</small>` : ''}</td>
        <td>${h.link && linkAllowed(h.link) ? `<a href="${esc(h.link)}" data-close-card>${esc(h.refCode)}</a>` : esc(h.refCode) || '—'}</td>
        <td>${esc(h.partner) || '<span class="muted">—</span>'}${h.location ? `<small>${esc(h.location)}</small>` : ''}${h.note ? `<small>${esc(h.note)}</small>` : ''}</td>
        <td class="right">${qtyCell(h)}</td><td class="right num">${h.unitPrice === null || h.unitPrice === undefined ? '—' : money(h.unitPrice)}</td></tr>`).join('')}</tbody></table></div>
      <p class="muted small">Bán: đơn đặt hàng đã xác nhận (đơn giá sau CK, chưa VAT) · Giao hàng: chuyến giao "Đã giao" (chưa phải bút toán xuất kho; xem Lịch sử nhập / xuất kho bên trên) · Nhập hàng, điều chuyển, cân bằng kho, trả hàng: chứng từ kho đồng bộ từ Sapo.</p>`;
    if (d.nextCursor) { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ghost small'; b.textContent = 'Xem thêm phát sinh cũ'; b.addEventListener('click', more); box.append(b); }
    box.querySelectorAll('[data-close-card]').forEach(a => a.addEventListener('click', close));
  };
  const chipsBox = dlg.querySelector('[data-filter]');
  chipsBox.innerHTML = kinds.length > 1 ? [['', 'Tất cả'], ...kinds.map(k => [k, MOVE_UI[k]?.[0] || k])].map(([k, l]) => `<button type="button" class="chip" data-k="${esc(k)}" aria-pressed="${k === filter}">${esc(l)}</button>`).join('') : '';
  chipsBox.addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (!b) return; filter = b.dataset.k; chipsBox.querySelectorAll('[data-k]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); render(); });
  render();
}
/**
 * Thẻ sản phẩm – SỔ KHO CỦA MÃ (GET /stock-moves?sku=): mỗi lần nhập / xuất một dòng, mới nhất trước:
 * thời gian, chứng từ (link), diễn giải, kho, tồn trước, số lượng +/−, tồn sau (của mã ở kho đó), người làm. Lọc kho, "Xem thêm" 20 dòng / lần.
 */
function productLedger(dlg, sku, close) {
  const box = dlg.querySelector('[data-ledger]'), whSel = dlg.querySelector('[data-ledger-wh]');
  let page = 1, rows = [], total = 0, seq = 0;
  const signed = v => `<b class="${v > 0 ? 'paid-text' : 'danger-text'}">${v > 0 ? '+' : '−'}${fmtNum(Math.abs(v), 3)}</b>`;
  const draw = () => {
    if (!rows.length) { box.innerHTML = '<p class="muted">Chưa có phát sinh sổ kho cho mã này' + (whSel.value ? ' ở kho đã chọn' : '') + ' (nhập NCC, bán / xuất kho, điều chuyển, trả hàng, điều chỉnh).</p>'; return; }
    box.innerHTML = `<div class="pc-ledger">${rows.map(m => `<div class="pc-led-row">
        <div class="pc-led-main">${m.link && linkAllowed(m.link) ? `<a href="${esc(m.link)}" data-close-card>${esc(m.refNo || m.kindLabel)}</a>` : `<b>${esc(m.refNo) || '—'}</b>`}
          <small>${esc(m.description || m.kindLabel)} · ${esc(m.warehouse)}</small>${m.note ? `<small>${esc(m.note)}</small>` : ''}
          <small>${fmtDate(m.at)} ${new Date(m.at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}${m.by ? ' · ' + esc(m.by) : ''}</small></div>
        <div class="pc-led-qty"><span><small>Tồn trước</small>${fmtNum(m.balanceBefore, 3)}</span><span><small>${m.qty > 0 ? 'Nhập' : 'Xuất'}</small>${signed(m.qty)}</span><span><small>Tồn sau</small><b>${fmtNum(m.balanceAfter, 3)}</b></span></div>
      </div>`).join('')}</div>
      <p class="muted small">${rows.length}/${total} phát sinh · Tồn trước / sau là tồn của mã tại đúng kho đó.</p>${rows.length < total ? '<button type="button" class="btn secondary small" data-more>Xem thêm</button>' : ''}`;
    box.querySelectorAll('[data-close-card]').forEach(a => a.addEventListener('click', close));
    box.querySelector('[data-more]')?.addEventListener('click', e => { e.target.disabled = true; e.target.textContent = 'Đang tải…'; page++; load(); });
  };
  const load = async () => {
    const mine = ++seq, q = new URLSearchParams({ sku, page: String(page), size: '20' });
    if (whSel.value) q.set('warehouseId', whSel.value);
    try {
      const d = await api('/stock-moves?' + q);
      if (mine !== seq || !dlg.isConnected) return;
      if (whSel.options.length === 1) for (const w of d.warehouses) whSel.append(new Option(w.name, w.id));
      rows = page === 1 ? d.moves : [...rows, ...d.moves]; total = d.total; draw();
    } catch (ex) { if (mine === seq && dlg.isConnected) box.innerHTML = `<p class="error">${esc(ex.message)}</p>`; }
  };
  whSel.addEventListener('change', () => { page = 1; rows = []; box.innerHTML = '<p class="muted">Đang tải sổ kho…</p>'; load(); });
  load();
}
// ----- hình của dòng (HRC: hình sản phẩm; B2B/VIGIFTS: maquette) – link ảnh hoặc tải ảnh lên, như web cũ
let imageTarget = null, imageSession = 0, productImage = '';
let pendingImage = '', pendingDesignKey = '', imageGeneration = 0, imageBusy = false;
function drawImagePreview() { $('#image-preview').innerHTML = pendingImage ? imgTag(pendingImage, 'thumb big') : '<span class="muted">Chưa có ảnh</span>'; $('#image-remove').hidden = !pendingImage; }
function openImage(i) {
  imageGeneration++; imageBusy = false; $('#image-save').disabled = false;
  for (const id of ['image-url','image-file','image-remove','image-use-product']) $('#'+id).disabled = false;
  imageTarget = editor.rows[i]; const session = ++imageSession;
  pendingImage = !isSaleEditor() || imageTarget.designImage === true ? imageTarget.image || '' : '';
  pendingDesignKey = pendingImage ? imageTarget.designImageKey || '' : '';
  productImage = ''; $('#image-use-product').disabled = true;
  $('#image-product-preview').innerHTML = '';
  $('#image-product-status').textContent = imageTarget.sku ? 'Đang tìm ảnh sản phẩm…' : 'Dòng này chưa có mã sản phẩm.';

  $('#image-title').textContent = isSaleEditor() ? 'Ảnh thiết kế riêng cho sản phẩm' : editor.type === 'HRC' ? 'Hình sản phẩm' : 'Maquette';
  $('#image-url').value = pendingImage.startsWith('data:') ? '' : pendingImage; $('#image-error').textContent = '';
  drawImagePreview(); $('#image-dialog').showModal();
  if (imageTarget.sku) loadImageProduct(imageTarget, session);
}
async function loadImageProduct(row, session) {
  const current = () => session === imageSession && imageTarget === row && editor.rows.includes(row) && $('#image-dialog').open;
  try {
    const cached = catalog.items?.find(p => p.sku === row.sku);
    const product = cached || (await api('/products?skus=' + encodeURIComponent(row.sku))).products.find(p => p.sku === row.sku);
    if (!current()) return;
    productImage = savableImage(product?.imageUrl) ? product.imageUrl : '';
    $('#image-product-preview').innerHTML = productImage ? imgTag(productImage, 'thumb big') : '';
    $('#image-product-status').textContent = productImage ? 'Ảnh sản phẩm ' + row.sku + ' — chỉ dùng khi bạn chọn.' : 'Sản phẩm chưa có ảnh.';
    $('#image-use-product').disabled = !productImage || imageBusy;
  } catch {
    if (current()) $('#image-product-status').textContent = 'Không tải được ảnh sản phẩm. Bạn vẫn có thể dán link hoặc tải ảnh mới.';
  }
}
$('#image-use-product').addEventListener('click', () => {
  if (!productImage || imageBusy || !imageTarget || !$('#image-dialog').open) return;
  imageGeneration++; pendingImage = productImage; pendingDesignKey = '';
  $('#image-url').value = productImage; $('#image-error').textContent = '';
  $('#image-save').disabled = false; drawImagePreview();
});
$('#image-dialog').addEventListener('close', () => {
  imageGeneration++; imageSession++; imageTarget = null; productImage = ''; imageBusy = false;
});

$('#image-url').addEventListener('input', e => {
  const v = e.target.value.trim(); pendingDesignKey = ''; imageGeneration++; $('#image-save').disabled = false; $('#image-error').textContent = '';
  if (!v) { pendingImage = ''; drawImagePreview(); return; }
  if (!/^https:\/\//i.test(v)) { $('#image-error').textContent = 'Link ảnh phải bắt đầu bằng https://'; return; }
  pendingImage = v; drawImagePreview();
});
$('#image-file').addEventListener('change', async e => {
  const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
  $('#image-error').textContent = 'Đang xử lý ảnh…';
  const stamp = ++imageGeneration; $('#image-save').disabled = true;
  try { const image = await compressImage(file); if (stamp !== imageGeneration || !$('#image-dialog').open) return; pendingImage = image; pendingDesignKey = ''; $('#image-url').value = ''; $('#image-error').textContent = ''; drawImagePreview(); }
  catch (ex) { if (stamp === imageGeneration) $('#image-error').textContent = ex.message; }
  finally { if (stamp === imageGeneration) $('#image-save').disabled = false; }
});
$('#image-remove').addEventListener('click', () => { imageGeneration++; $('#image-save').disabled = false; pendingDesignKey = ''; pendingImage = ''; $('#image-url').value = ''; drawImagePreview(); });
$('#image-save').addEventListener('click', async () => {
  const r = imageTarget, stamp = imageGeneration, sequence = editorLoadSequence, sale = isSaleEditor(); if (!r || imageBusy) return;

  if ($('#image-url').value.trim() && !/^https:\/\//i.test($('#image-url').value.trim())) { $('#image-error').textContent = 'Link ảnh phải bắt đầu bằng https://'; return; }
  imageBusy = true; $('#image-save').disabled = true;
  for (const id of ['image-url','image-file','image-remove','image-use-product']) $('#'+id).disabled = true;
  try {
    let image = pendingImage, key = pendingDesignKey;
    // Private quote attachments; never update the public product image or catalogue.
    if (sale && image.startsWith('data:') && !key) { const uploaded = await api('/quotes/design-images', 'POST', {image}); image = uploaded.imageUrl; key = uploaded.key; }
    if (stamp !== imageGeneration || sequence !== editorLoadSequence || !editor.rows.includes(r) || !$('#image-dialog').open) return;
    if (image) r.image = image; else delete r.image;
    if (key) r.designImageKey = key; else delete r.designImageKey;
    if (sale) r.designImage = !!image;
    $('#image-dialog').close(); markDirty(); renderLines();
  } catch (error) { if (stamp === imageGeneration) $('#image-error').textContent = error.message; }
  finally { if (stamp === imageGeneration) { imageBusy = false; $('#image-save').disabled = false; for (const id of ['image-url','image-file','image-remove']) $('#'+id).disabled = false; $('#image-use-product').disabled = !productImage; } }
});
/** Dòng có mã hàng nhưng chưa có ảnh (vd báo giá cũ): lấy ảnh từ danh mục, như imageMap của web cũ. */
async function fillMissingImages() {
  if (isSaleEditor()) return;
  const skus = [...new Set(editor.rows.filter(r => r.sku && !r.image).map(r => r.sku))].slice(0, 300);
  if (!skus.length) return;
  try {
    const sourceRows = editor.rows, d = await api('/products?skus=' + encodeURIComponent(skus.join(',')));
    if (editor.rows !== sourceRows || isSaleEditor()) return;
    const bySku = new Map(d.products.filter(p => savableImage(p.imageUrl)).map(p => [p.sku, p.imageUrl]));
    let changed = false;
    for (const r of editor.rows) if (r.sku && !r.image && bySku.has(r.sku)) { r.image = bySku.get(r.sku); changed = true; }
    if (changed) renderLines();
  } catch { /* không có ảnh thì giữ nguyên */ }
}

function addLine() {
  if (editor.rows.length >= 300) return toast('Báo giá tối đa 300 dòng.', 'err');
  editor.rows.push({ ...blankRow(), manualLine: true, manualDescription: '', packagingDescription: '', discount: 0, printFee: 0 }); markDirty(); renderLines(editor.rows.length - 1);
}
$('#add-line').addEventListener('click', addLine);

function linkedManagerOrder(){
  return isManager() && !editor.documentLoading && !editor.documentError ? editor.document?.id : undefined;
}
function vatLock(){
  if(!linkedManagerOrder() && (editor.document || editor.base?.contractDocument?.contractNumber)) return 'Đã có đơn hàng / HĐKT. Không đổi VAT tại báo giá.';
  if(editor.id && (editor.documentLoading || editor.documentError)) return editor.documentLoading?'Đang kiểm tra đơn liên kết…':'Chưa kiểm tra được đơn liên kết. Tải lại báo giá.';
  if(editor.approval?.canEdit===false || (editor.approval?.status==='approved' && !isManager() && !editor.approval.editRequest?.canEditApproved)) return 'Cần quyền sửa báo giá để đổi VAT.';
  if(editor.loading || qf.inert || saving) return 'Đang xử lý báo giá…';
  return '';
}
function renderQuoteVat(){
  const vat=parseNum(field('vat').value), rows=editor.rows.filter(r=>followsVat(r,vat));
  const lock=vatLock(), fixed=editor.rows.length-rows.length;
  const warning=$('#vat-payment-warning'), terms=editor.base?.paymentTerms;
  const breakdown=$('#vat-breakdown');
  breakdown.hidden=!editor.base?.vatChoice;
  if (!breakdown.hidden) {
    const doc=currentDoc(), total=displayTotals(doc,totals).total;
    const groups=vatGroups(doc,totals);
    const parts=groups.length>1 ? groups.map(g=>'VAT '+g.rate+'% '+money(g.tax)) : [];
    const rate=editor.base.contractDocument?.details?.depositRate ?? terms?.depositRate;
    if (Number.isFinite(rate)) {
      const deposit=Math.round(total*rate/100);
      parts.push('Cọc dự kiến '+fmtNum(rate)+'% '+money(deposit),'Còn lại '+money(total-deposit));
    }
    breakdown.textContent=parts.join(' · ');
  }
  warning.hidden=!editor.base?.vatChoice || !(editor.base.paymentNotesManual || !terms);
  if(!warning.hidden){
    warning.querySelector('span').textContent='Kiểm tra số tiền cọc cố định và phần còn lại trong ghi chú.';
    $('#vat-check-terms').disabled=!!lock;
  }
  for(const b of $$('[data-quote-vat]')){
    const rate=Number(b.dataset.quoteVat);
    b.disabled=!!lock||!rows.length;
    b.setAttribute('aria-pressed',String(rows.length>0 && rows.every(r=>(r.taxRate??vat)===rate)));
  }
  $('#quote-vat-hint').textContent=lock||(!rows.length ? (fixed?'Các dòng có thuế suất riêng, giữ nguyên VAT.':'Thêm sản phẩm để chọn VAT.') :
    (fixed?'Giữ nguyên '+fixed+' dòng có thuế suất riêng. ':'')+vatHint(rows,field('deliveryDate').value));
}
$('#vat-check-terms').addEventListener('click',()=>{if(!vatLock())$('#edit-terms').click();});
$('#quote-vat-options').addEventListener('click',e=>{
  const button=e.target.closest('[data-quote-vat]');
  if(!button || button.disabled || vatLock())return;
  const rate=Number(button.dataset.quoteVat), vat=parseNum(field('vat').value);
  const rows=editor.rows.filter(r=>followsVat(r,vat));
  if(![8,10].includes(rate)||!rows.some(r=>(r.taxRate??vat)!==rate))return;
  if(linkedManagerOrder()){
    if(!window.confirm('Đổi VAT sang '+rate+'% cho các dòng áp dụng? Khi lưu, CRM sẽ cập nhật cả đơn hàng / HĐKT và các kỳ thu liên quan.'))return;
  } else if(editor.approval?.status==='approved' && !window.confirm('Đổi VAT dự kiến sang '+rate+'% trên báo giá đã duyệt? Khi lưu sẽ tạo phiên bản mới. '+(isManager()?'Manager giữ trạng thái duyệt nếu đủ điều kiện.':'Bạn phải gửi duyệt lại.')))return;
  if(vat===8||vat===10) field('vat').value=String(rate);
  editor.base.vatChoice=rate;
  for(const r of rows)setRowVat(r,rate);
  markDirty(); renderLines();
});
function currentDoc() {
  return { type: editor.type, vatChoice:editor.base.vatChoice, vat: parseNum(field('vat').value) || 0, rows: editor.rows, shipping: editor.base.shipping, printing: editor.base.printing };
}
let quoteStockWarnings;
function refreshQuoteStockWarnings() {
  if (isSaleEditor()) return;
  if (!quoteStockWarnings) quoteStockWarnings = initQuoteStockWarnings({
    root: $('#line-list'), getRows: () => editor.rows, skuOf: quoteStockSku,
    ensureHolds: () => loadHolds(),
    fetchProducts: async skus => { const data = await api('/products?skus=' + encodeURIComponent(skus.join(','))); applyCatalogMeta(data); return data.products; },
    available: product => state.holdsLoaded && state.warehouses.some(w => w.kind === 'stock' && product.stock?.[w.id] != null && Number.isFinite(Number(product.stock[w.id]))) ? availableStock(product, editor.id || '') : null,
    format: fmtNum,
  });
  quoteStockWarnings.refresh();
}
function calculate() {
  refreshQuoteStockWarnings();
  const doc = currentDoc(), t = displayTotals(doc,totals);
  // Dòng trống có sẵn SL 1. Chỉ cộng khi đã nhập tên hoặc mã hàng.
  const totalQty = doc.rows.reduce((sum, row) => {
    const qty = Number(row.qty);
    return (row.name?.trim() || row.sku?.trim()) && Number.isFinite(qty) && qty > 0 ? sum + qty : sum;
  }, 0);
  $('#quote-total-qty').textContent = '· Tổng số lượng ' + fmtNum(totalQty, 12);
  syncPaymentNotes(t.total);
  editor.rows.forEach((r, i) => {
    const tr = $(`#line-list tr[data-i="${i}"]`); if (!tr) return;
    const unit = after(r, doc);
    const afterCell = tr.querySelector('.col-after'); if (afterCell) afterCell.textContent = fmtNum(unit) + ' đ';
    tr.querySelector('.line-total').textContent = unitMoney(lineAmount(r, doc));
    const cost = tr.querySelector('.col-cost'); if (cost) cost.textContent = Number.isFinite(r.costPrice) ? money(r.costPrice) : '—';
  });
  if ($('#shipping-card').open) renderShippingSummary();
  $('#sum-subtotal').textContent = money(t.subtotal);
  renderQuoteVat();
  $('#sum-tax-label').textContent = t.label;
  $('#sum-tax').textContent = money(t.tax);
  $('#sum-total').textContent = $('#m-total').textContent = money(t.total);
  $('#words-total').textContent = t.total > 0 ? 'Bằng chữ: ' + moneyWords(t.total) + '.' : '';
  if (editor.showProfit) renderProfit(doc);
  return t;
}

// ----- Lợi nhuận tạm tính (port refreshProfit / refreshPrintingCosts / updatePurchaseCosts của web cũ)
let workshopList = DEFAULT_WORKSHOPS.map(name => ({ name })), workshopLoad = null, workshopTarget = '';
function renderProfit(doc = currentDoc()) {
  const ship = shippingCalc(editor.rows, shipOpts()), manager = isManager(), p = manager ? profit(doc, ship.fee) : null, payer = shipOpts().payer || 'receiver';
  if (manager) renderPrintingCosts(doc); else $('#profit-printing').hidden = true;
  $('#sum-revenue').textContent = money(p ? p.revenue : totals(doc).subtotal);
  const commission = doc.rows.reduce((sum,r)=>sum+commissionOf(r),0);
  $('#sum-commission').textContent = Number.isFinite(commission) ? money(commission) : editor.id ? 'Chưa xác minh' : '0 ₫';
  $('#open-commission').disabled = commissionLocked(); $('#open-commission').textContent = 'CK khách (tiền cà phê) ›';
  $('#sum-cost').textContent = p ? money(p.cost) : '';
  $('#sum-shipping').textContent = manager&&Number.isFinite(doc.shipping?.cost)?money(p.shippingCost)+' (chi phí đã khai báo)':ship.fee===null?'Chưa có cước dự toán':money(ship.fee);
  $$('input[name="profitShippingPayer"]').forEach(i => { i.checked = i.value === payer; });
  $('#profit-shipping-hint').hidden = !manager || payer !== 'sender' || ship.fee !== null;
  $('#sum-gross').textContent = p ? money(p.gross) : ''; $('#sum-gross').className = p && p.gross < 0 ? 'neg' : '';
  $('#sum-margin').textContent = p ? fmtNum(p.margin, 1) + '%' : ''; $('#sum-margin').classList.toggle('neg', !!p && p.margin < 0);
  $('#profit-privacy-note').textContent = manager ? 'Giá nhập, chi phí in gia công và lợi nhuận chỉ Manager xem được.' : 'Nhập CK khách theo từng mã; không có CK thì nhập 0. Giá nhập và lợi nhuận chỉ Manager xem được.';
}
/**
 * CK cho khách ("tiền cà phê"): popup theo từng mã hàng – đơn giá sau CK (không phí in), SL, CK theo % hoặc đ/SP, tiền CK.
 * Lưu ở `row.commission` {mode, value, excluded}; lợi nhuận gộp trừ tổng CK (quote-math `commissionOf`).
 */
const commissionLocked = () => editor.loading || qf.inert || editor.approval?.canEdit===false || (editor.approval?.status==='approved'&&!isManager()&&!editor.approval?.editRequest?.canEditApproved);
let commissionSubmitting=false;
const commissionRows = () => editor.rows.filter(r => (r.name || '').trim() || (r.sku || '').trim() || Number(r.price));
function renderCommission() {
  const rows = commissionRows(), active = rows.filter(r => !isManager()||!r.commission?.excluded), off = rows.filter(r => isManager()&&r.commission?.excluded);
  const host = $('#commission-rows'), typing = host.contains(document.activeElement) && document.activeElement.matches('[data-commission-value]');
  if (typing) host.querySelectorAll('[data-commission-total]').forEach(el => { const r = editor.rows.find(x => x.id === el.dataset.commissionTotal); if (r) el.textContent = money(commissionOf(r)); });
  else host.innerHTML = active.length ? active.map(r => `<tr data-commission-id="${esc(r.id)}"><td><b>${esc(r.sku || 'Chưa có mã')}</b><small>${esc(r.name || '')}</small></td>
      <td class="right num" data-label="Đơn giá sau CK">${money(discounted(r))}</td><td class="right" data-label="SL">${fmtNum(Number(r.qty || 0))}</td>
      <td><div class="commission-input"><input class="num-input" type="number" inputmode="decimal" min="0" step="any" data-commission-value aria-label="CK cho khách ${esc(r.sku || r.name || '')}" value="${r.commission?.value ?? ''}" placeholder="0">
        <select data-commission-mode aria-label="Kiểu CK"><option value="percent"${r.commission?.mode !== 'amount' ? ' selected' : ''}>%</option><option value="amount"${r.commission?.mode === 'amount' ? ' selected' : ''}>đ/SP</option></select></div></td>
      <td class="right num" data-label="Tiền CK"><b data-commission-total="${esc(r.id)}">${money(commissionOf(r))}</b></td>
      <td><button type="button" class="icon-btn" data-commission-exclude ${!isManager()?'hidden':''} title="Không tính CK cho dòng này" aria-label="Bỏ dòng ${esc(r.sku || r.name || '')}">×</button></td></tr>`).join('')
    : '<tr><td colspan="6" class="muted">Không có dòng nào tính CK.</td></tr>';
  $('#commission-total').textContent = money(rows.reduce((s, r) => s + commissionOf(r), 0));
  $('#commission-excluded').innerHTML = off.length ? `<p class="muted small">Không tính CK: ${off.map(r => `<button type="button" class="chip" data-commission-include="${esc(r.id)}" title="Tính CK lại cho dòng này">${esc(r.sku || r.name || 'Dòng')} ↺</button>`).join(' ')}</p>` : '';
}
const commissionRowOf = el => editor.rows.find(x => x.id === el.closest('[data-commission-id]')?.dataset.commissionId);
function commissionChanged() { markDirty(); renderCommission(); renderProfit(); }
$('#open-commission').addEventListener('click', () => { if (commissionLocked()) return; commissionSubmitting=false; $('#commission-form button.btn.primary').textContent='Xong'; renderCommission(); $('#commission-dialog').showModal(); });
$('#commission-rows').addEventListener('input', e => {
  if (!e.target.matches('[data-commission-value]')) return;
  const r = commissionRowOf(e.target); if (!r) return;
  const mode = r.commission?.mode === 'amount' ? 'amount' : 'percent';
  r.commission = { ...r.commission, mode, value: Number(e.target.value), excluded: false };
  if(e.target.value.trim()==='')r.commission=null;
  commissionChanged();
});
$('#commission-rows').addEventListener('change', e => {
  if (!e.target.matches('[data-commission-mode]')) return;
  const r = commissionRowOf(e.target); if (!r) return;
  const mode = e.target.value === 'amount' ? 'amount' : 'percent';
  r.commission = { ...r.commission, mode, ...(r.commission?.value!=null?{value:r.commission.value}:{}), excluded: false };
  commissionChanged();
});
$('#commission-rows').addEventListener('click', e => {
  if (!e.target.closest('[data-commission-exclude]')) return;
  const r = commissionRowOf(e.target); if (!r) return;
  r.commission = { mode: r.commission?.mode === 'amount' ? 'amount' : 'percent', value: Number(r.commission?.value) || 0, excluded: true };
  commissionChanged();
});
$('#commission-excluded').addEventListener('click', e => {
  const b = e.target.closest('[data-commission-include]'); if (!b) return;
  const r = editor.rows.find(x => x.id === b.dataset.commissionInclude); if (!r) return;
  r.commission = { ...r.commission, excluded: false }; commissionChanged();
});
$('#commission-all-apply').addEventListener('click', () => {
  if($('#commission-all-value').value.trim()==='')return toast('Nhập CK; không có CK thì nhập 0.','err');
  const mode = $('#commission-all-mode').value === 'amount' ? 'amount' : 'percent', value = Math.min(mode === 'percent' ? 100 : 1e12, Math.max(0, Number($('#commission-all-value').value) || 0));
  for (const r of commissionRows()) if (!r.commission?.excluded) r.commission = { mode, value, excluded: false };
  commissionChanged();
});

/** Mỗi dòng có `printing` {xưởng, đơn giá in}; báo giá cũ chỉ có tổng chi phí in thì dồn vào dòng đầu (như initializePrintingLines). */
function initPrintingLines() {
  const rows = editor.rows, legacy = editor.base.printing, first = rows.find(r => Number(r.qty) > 0), hasLines = rows.some(r => r.printing);
  for (const r of rows) {
    if (!r.printing) r.printing = { unitPrice: !hasLines && r === first && legacy?.totalCost > 0 ? legacy.totalCost / r.qty : 0, workshop: legacy?.workshop || '', workshopExplicit: legacy?.workshopExplicit === true };
    if (!r.printing.workshopExplicit) r.printing.workshop = printingInfo({ type: editor.type, rows: [{ ...r, qty: 1, printFee: 1 }] }).defaultWorkshop;
  }
}
function loadWorkshops() {
  if (workshopLoad || !isManager()) return;
  workshopLoad = api('/printing-workshops').then(d => { workshopList = d.workshops || workshopList; if (editor.showProfit) renderPrintingCosts(); })
    .catch(() => { $('#printing-status').textContent = 'Chưa tải được danh sách xưởng dùng chung. Có thể chọn các xưởng mặc định hoặc thêm xưởng mới.'; });
}
function workshopOptions(selected) {
  const names = [...new Set([...workshopList.map(w => w.name), selected].filter(Boolean))];
  return '<option value="__add__">+ Thêm xưởng in mới</option>' + names.map(n => `<option value="${esc(n)}" ${n === selected ? 'selected' : ''}>${esc(n)}</option>`).join('');
}
function renderPrintingCosts(doc = currentDoc()) {
  const section = $('#profit-printing');
  section.hidden = !isManager() || !printingInfo(doc).enabled; if (section.hidden) return;
  initPrintingLines(); loadWorkshops();
  const host = $('#printing-rows'), multiple = editor.rows.length >= 2;
  // Đang gõ đơn giá in thì chỉ cập nhật cột tổng, không vẽ lại ô đang nhập.
  if (host.contains(document.activeElement) && document.activeElement.matches('[data-printing-unit]')) {
    host.querySelectorAll('[data-printing-total]').forEach(el => { const r = editor.rows.find(x => x.id === el.dataset.printingTotal); if (r) el.textContent = money(Math.round(r.printing.unitPrice * r.qty)); });
    return;
  }
  $('#printing-head').innerHTML = `<tr>${multiple ? '<th>Mã hàng</th>' : ''}<th>Xưởng in</th><th>SL</th><th>Đơn giá in (đ/SP)</th><th class="right">Tổng chi phí in</th></tr>`;
  host.innerHTML = editor.rows.map((r, i) => `<tr data-printing-id="${esc(r.id)}">${multiple ? `<td><b>${esc(r.sku || 'Chưa có mã')}</b><br><small class="muted">${esc(r.name || 'Dòng ' + (i + 1))}</small></td>` : ''}<td><select data-printing-workshop aria-label="Xưởng in dòng ${i + 1}">${workshopOptions(r.printing.workshop)}</select></td><td>${fmtNum(Number(r.qty || 0))}</td><td><input class="num-input" type="number" inputmode="decimal" min="0" max="1000000000000" step="any" data-printing-unit aria-label="Đơn giá in dòng ${i + 1}" value="${r.printing.unitPrice || ''}" placeholder="0"></td><td class="right"><b data-printing-total="${esc(r.id)}">${money(Math.round(r.printing.unitPrice * r.qty))}</b></td></tr>`).join('');
}
$('#printing-rows').addEventListener('input', e => {
  if (!e.target.matches('[data-printing-unit]')) return;
  const r = editor.rows.find(x => x.id === e.target.closest('tr').dataset.printingId); if (!r) return;
  r.printing = { ...r.printing, unitPrice: Math.min(1e12, Math.max(0, Number(e.target.value) || 0)) };
  markDirty(); renderProfit();
});
$('#printing-rows').addEventListener('change', e => {
  if (!e.target.matches('[data-printing-workshop]')) return;
  const r = editor.rows.find(x => x.id === e.target.closest('tr').dataset.printingId); if (!r) return;
  if (e.target.value === '__add__') {
    workshopTarget = r.id; $('#workshop-form').reset(); $('#workshop-error').textContent = '';
    e.target.value = r.printing.workshop; $('#workshop-dialog').showModal(); $('#workshop-form [name=name]').focus(); return;
  }
  r.printing = { ...r.printing, workshop: e.target.value, workshopExplicit: true };
  markDirty(); renderProfit();
});
$('#workshop-form').addEventListener('submit', async e => {
  e.preventDefault();
  const form = e.target, btn = form.querySelector('button.primary'); btn.disabled = true; $('#workshop-error').textContent = '';
  try {
    const { workshop } = await api('/printing-workshops', 'POST', Object.fromEntries(new FormData(form)));
    workshopList = [...workshopList.filter(w => w.id !== workshop.id), workshop];
    const r = editor.rows.find(x => x.id === workshopTarget);
    if (r) { r.printing = { ...r.printing, workshop: workshop.name, workshopExplicit: true }; markDirty(); }
    $('#workshop-dialog').close(); renderProfit(); toast('Đã thêm xưởng in vào danh sách dùng chung');
  } catch (err) { $('#workshop-error').textContent = err.message || 'Chưa lưu được xưởng in.'; }
  finally { btn.disabled = false; }
});
$$('input[name="profitShippingPayer"]').forEach(i => i.addEventListener('change', () => {
  if (!isManager() || !i.checked) return;
  editor.base.shipping = { divisor: 5000, rate: 0, extra: 0, ...shipOpts(), payer: i.value };
  markDirty(); renderProfit();
}));
/** Review each SKU before saving; preserve existing percentages and manual unit costs. */
async function refreshPurchaseCosts({ onlyMissing = false, approval = false } = {}) {
  const btn = $('#refresh-profit-costs'); if (!isManager() || btn.disabled) return;
  const targetId=editor.id, targetRevision=editor.revision, sourceRows=editor.rows;
  btn.disabled = true; btn.textContent = 'Đang tải CK…';
  try {
    const selectedRows=onlyMissing?sourceRows.filter(r=>missingPurchaseCost(r)||(isSaleEditor()&&!String(r.supplierInfo||'').trim())):sourceRows;
    if(!selectedRows.length)return true;
    const skus=[...new Set(selectedRows.map(r=>(r.sku||'').trim()).filter(Boolean))],found=[];
    try { for(let i=0;i<skus.length;i+=200)found.push(...(await api('/products?skus='+encodeURIComponent(skus.slice(i,i+200).join(',')))).products); }
    catch { /* Review can use the product information already saved on each row. */ }
    if(editor.id!==targetId || editor.revision!==targetRevision || editor.rows!==sourceRows)return false;
    btn.textContent='Đang kiểm tra CK…';
    // Supplier directory needs the same suppliers.edit permission the server checks; the quote still stores plain text.
    const suppliers=isSaleEditor()&&canEditSuppliers()?{list:()=>api('/suppliers?active=1').then(d=>d.suppliers),detail:id=>api('/suppliers/'+encodeURIComponent(id)),create:host=>suppliersView().createIn(host)}:null;
    const edits=await reviewPurchaseCosts(sourceRows,found,{onlyMissing,approval,sale:isSaleEditor(),suppliers});
    if(!edits)return false;
    if(editor.id!==targetId || editor.revision!==targetRevision || editor.rows!==sourceRows)throw new Error('Báo giá đang xem đã thay đổi. Vui lòng kiểm tra CK lại.');
    for(const entry of edits){applyPurchaseCost(sourceRows[entry.index],entry);if(entry.supplierInfo!==undefined)sourceRows[entry.index].supplierInfo=entry.supplierInfo;}
    editor.showCostFields=true;refreshCostToggle();markDirty();renderLines();
    await saveQuote();
    if(editor.dirty)throw new Error('Chưa lưu được CK mua vào lên hệ thống.');
    toast('Đã lưu CK / giá mua theo từng mã.');return true;
  } catch(err){toast(err.message||'Chưa lưu được CK mua vào.','err');return false;}
  finally{btn.disabled=false;btn.textContent='Cập nhật CK mua vào';}
}
$('#refresh-profit-costs').addEventListener('click',refreshPurchaseCosts);

// ----- hộp "Tạo báo giá mới" (như web cũ, gọn hơn): mẫu, khách hàng, ngày, số báo giá, chiết khấu toàn bảng
const nq = { type: 'HRC', customer: null, autoNo: '', brandDiscounts: null, onCustomerChange: () => { nqApplyTerms(); nqBrandDiscounts(); } };
/** Tên + % CK theo thương hiệu của khách (trang chi tiết khách hàng); '' nếu khách chưa thiết lập. */
const brandDiscountText = d => [['minhLong', 'Minh Long'], ['lys', 'Lys'], ['lock', 'Lock&Lock']].filter(([k]) => typeof d?.[k] === 'number').map(([k, t]) => `${t} ${fmtNum(d[k])}%`).join(' · ');
/** Khách đã có CK riêng: ẩn ô "Chiết khấu toàn bảng", báo CK sẽ tự áp theo thương hiệu (Minh Long / Lys / Lock&Lock) khi thêm sản phẩm. */
async function nqBrandDiscounts() {
  const c = nq.customer, id = c?.id; nq.brandDiscounts = null;
  const show = text => { if (nq.type === 'SALE') { $('#nq-discount-field').hidden = $('#nq-discount-help').hidden = $('#nq-brand-discounts').hidden = true; return; } $('#nq-discount-field').hidden = $('#nq-discount-help').hidden = !!text; $('#nq-brand-discounts').hidden = !text; $('#nq-brand-discounts').textContent = text ? `Khách có chiết khấu riêng: ${text}. Tự áp đúng theo thương hiệu khi thêm sản phẩm.` : ''; };
  show('');
  if (!id) return;
  try { const { discounts } = await api(`/customers/${encodeURIComponent(id)}/discounts`); if (nq.customer?.id !== id) return; nq.brandDiscounts = discounts; show(brandDiscountText(discounts)); } catch { /* không có CK riêng */ }
}
function nqSetType(type, fetchServer = true) {
  const date = $('#nq-date').value || todayIso(), no = $('#nq-no');
  const keepAuto = !no.value.trim() || no.value.trim() === nq.autoNo;
  nqApplyTerms();
  nq.type = type; $('#nq-type-name').textContent = type === 'SALE' ? 'Sale' : type === 'VIGIFTS' ? 'Vigifts' : type;
  nqBrandDiscounts();
  $$('#nq-type button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === type)));
  nq.autoNo = nextQuoteNo(type, date); if (keepAuto) no.value = nq.autoNo;
  // Lấy số kế tiếp trên toàn công ty rồi điền lại (nếu người dùng chưa tự gõ số).
  if (fetchServer) refreshQuoteNo(type, date).then(() => { if (nq.type === type && ($('#nq-date').value || todayIso()) === date) nqSetType(type, false); });
}
/** Điền điều khoản thanh toán: của khách đã chọn (nếu khách có đặt riêng), không thì mặc định cọc 30% / 5 ngày. Hiện giới hạn công nợ của khách. */
function nqApplyTerms() {
  const d = defaultPaymentTerms(nq.type), c = nq.customer;
  if (!nq.paymentTouched) { $('#nq-deposit-rate').value = c?.depositRate ?? d.depositRate; $('#nq-payment-term').value = c?.paymentTerm || d.balanceTerm; }
  const depositPolicy = $('#nq-deposit-policy'), paymentPolicy = $('#nq-payment-policy');
  depositPolicy.hidden = c?.depositRate == null;
  depositPolicy.textContent = c?.depositRate != null ? `Chính sách khách hàng: đặt cọc ${fmtNum(c.depositRate)}%.` : '';
  const term = String(c?.paymentTerm ?? '').trim();
  paymentPolicy.hidden = !term;
  paymentPolicy.textContent = term ? `Chính sách khách hàng: ${/^\d+$/.test(term) ? (Number(term) === 0 ? 'thanh toán ngay sau khi giao hàng' : `thanh toán sau ${term} ngày kể từ ngày giao hàng`) : term}.` : '';
  const credit = $('#nq-credit');
  credit.hidden = !(c && c.creditLimit != null);
  credit.textContent = c && c.creditLimit != null ? `Giới hạn công nợ của ${c.name}: ${money(c.creditLimit)}` : '';
}
async function openNewQuote() {
  if (editor.dirty && currentHash.startsWith('#/quotes/')) {
    if (!await confirmBox('Báo giá đang sửa có thay đổi chưa lưu. Tạo báo giá mới sẽ bỏ các thay đổi này.', { title: 'Bỏ thay đổi chưa lưu?', ok: 'Tạo báo giá mới', danger: true })) return;
    editor.dirty = false;
  }
  nq.customer = null; nq.autoNo = ''; nq.resetCustomerSearch?.(); nqBrandDiscounts();
  nq.paymentTouched = false;
  $('#new-quote-form').reset(); $('#nq-error').textContent = '';
  $('#nq-date').value = todayIso(); $('#nq-no').value = '';
  nqSetType(nq.type);
  $('#new-quote-dialog').showModal();
  // Máy tính: đặt sẵn con trỏ vào ô khách hàng; điện thoại thì không (tránh bật bàn phím che hộp).
  if (matchMedia('(pointer: fine)').matches) $('#nq-customer').focus(); else $('#nq-date').blur();
}
document.addEventListener('click', e => {
  const a = e.target.closest('[data-new-quote]'); if (!a) return;
  e.preventDefault(); openNewQuote();
});
$('#nq-type').addEventListener('click', e => { const b = e.target.closest('button'); if (b) nqSetType(b.dataset.value); });
$('#nq-date').addEventListener('change', () => nqSetType(nq.type));
for (const id of ['#nq-deposit-rate', '#nq-payment-term']) $(id).addEventListener('input', () => { nq.paymentTouched = true; });
/** Bật/tắt vòng xoay "đang tìm" trên ô tìm khách hàng. */
const comboBusy = (input, on) => input.closest('.combo')?.classList.toggle('busy', on);
{
  const input = $('#nq-customer'), list = $('#nq-suggest'); let items = [], timer, req = 0;
  const hide = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); };
  const reset = nq.resetCustomerSearch = () => {
    clearTimeout(timer); req++; items = []; list.replaceChildren(); hide(); comboBusy(input, false);
  };
  const draw = found => {
    items = found;
    list.innerHTML = found.length ? found.map((c, i) => `<li role="option" data-i="${i}"><b>${esc(c.name)}</b><small>${esc([c.contact, c.phone, c.taxCode && 'MST ' + c.taxCode].filter(Boolean).join(' · '))}</small></li>`).join('')
      : `<li class="none">Không có trong danh bạ – vẫn tạo được, điền thông tin khách trong báo giá.</li>`;
    list.hidden = false; input.setAttribute('aria-expanded', 'true');
  };
  input.addEventListener('input', () => {
    nq.customer = null; reset(); nq.onCustomerChange?.();
    const ticket = req, query = input.value;
    const ready = query.trim() ? customerSearch.local(query) : null;
    if (ready) { draw(ready); return; } // đã có trên máy: hiện ngay, không gọi máy chủ
    comboBusy(input, true);
    timer = setTimeout(async () => {
      let found = [];
      try { found = query.trim() ? await customerSearch.remote(query) : (await api(`/customers?limit=8&usable=1&q=`)).customers; } catch { /* để trống */ }
      if (ticket !== req || query !== input.value || !$('#new-quote-dialog').open) return;
      comboBusy(input, false);
      if (document.activeElement !== input) return;
      draw(found);
    }, query.trim() ? 120 : 180);
  });
  input.addEventListener('blur', () => { clearTimeout(timer); req++; comboBusy(input, false); setTimeout(hide, 150); });
  list.addEventListener('mousedown', e => { if (e.target.closest('li[data-i]')) e.preventDefault(); });
  list.addEventListener('click', e => {
    const li = e.target.closest('li[data-i]'), customer = li && items[li.dataset.i];
    if (!customer || list.hidden) return;
    e.preventDefault(); nq.customer = customer; input.value = customer.name; reset();
    nq.onCustomerChange?.();
  });
}
$('#new-quote-form').addEventListener('submit', e => {
  e.preventDefault();
  // Khách có CK riêng theo thương hiệu: không dùng CK toàn bảng (ô đã ẩn).
  const err = $('#nq-error'), date = $('#nq-date').value, no = $('#nq-no').value.trim(), discText = $('#nq-discount-field').hidden ? '' : $('#nq-discount').value.trim(), disc = discText ? parseNum(discText) : 0;
  err.textContent = '';
  if (!date || !no) { err.textContent = 'Vui lòng nhập ngày và số báo giá.'; return; }
  if (!(disc >= 0 && disc <= 100)) { err.textContent = 'Chiết khấu toàn bảng phải từ 0 đến 100%.'; return; }
  const rateText = $('#nq-deposit-rate').value.trim(), depositRate = rateText ? parseNum(rateText) : NaN, balanceTerm = $('#nq-payment-term').value.trim();
  if (!Number.isFinite(depositRate) || depositRate < 0 || depositRate > 100) { err.textContent = 'Tỷ lệ đặt cọc phải từ 0 đến 100%.'; return; }
  if (depositRate < 100 && (!balanceTerm || balanceTerm.length > 500 || /^[+-]?\d+(?:[.,]\d+)?\s*(?:ngày)?$/i.test(balanceTerm) && (!/^\d+\s*(?:ngày)?$/i.test(balanceTerm) || parseInt(balanceTerm, 10) > 3650))) { err.textContent = 'Nhập thời hạn thanh toán: số ngày từ 0 đến 3650 hoặc nội dung như “Thanh toán trước khi giao hàng”.'; return; }
  const paymentTerms = { depositRate, balanceTerm };
  const typed = $('#nq-customer').value.trim(), c = nq.customer?.name === typed ? nq.customer : null;
  const customer = c ? { customerId: c.id, customer: c.name, contact: c.contact || '', phone: c.phone || '', email: c.email || '', customerTaxCode: c.taxCode || '', customerAddress: c.address || '', customerCode: c.customerCode || '' } : typed ? { customer: typed } : {};
  editor.defaultDiscount = disc;
  editor.pending = { ...newQuoteData({ type: nq.type, date, quoteNo: no, paymentTerms, ...customer, rows: [] }), defaultDiscount: disc };
  $('#new-quote-dialog').close();
  if (location.hash === '#/quotes/new') route(); else go('#/quotes/new');
});

// ----- đóng thùng & phí vận chuyển (port Shipping.calculate của web cũ)
const PACK_FIELDS = ['perCarton', 'cartonWeight', 'cartonLength', 'cartonWidth', 'cartonHeight'];
function shippingCalc(rows, opt = {}) {
  const groups = []; let cartons = 0, kg = 0, m3 = 0, billable = 0, missing = 0;
  const divisor = Number(opt.divisor) || 5000;
  for (const r of rows) {
    const qty = Number(r.qty); if (!(qty > 0)) continue;
    const n = Number(r.perCarton), w = Number(r.cartonWeight), l = Number(r.cartonLength), b = Number(r.cartonWidth), h = Number(r.cartonHeight);
    if (!Number.isInteger(n) || n <= 0) { missing++; continue; } // có SP/thùng là đếm được thùng; kg và kích thước chỉ ảnh hưởng cước
    const hasW = w > 0, hasDim = [l, b, h].every(v => v > 0);
    const full = Math.floor(qty / n), rest = qty - full * n, count = qty / n, unit = String(r.unit || 'cái').trim() || 'cái';
    const note = [full ? `${full} thùng x ${n} ${unit}` : '', rest ? `lẻ ${fmtNum(rest)} ${unit}` : ''].filter(Boolean).join(' + ');
    groups.push({ sku: r.sku, name: r.name, qty, count, note, kg: hasW ? w : null, dims: hasDim ? [l, b, h] : null });
    cartons += count;
    if (hasW) kg += count * w;
    if (hasDim) m3 += count * l * b * h / 1e6;
    if (hasW || hasDim) billable += count * Math.max(hasW ? w : 0, hasDim ? l * b * h / divisor : 0);
    if (!hasW || !hasDim) missing++;
  }
  const rate = Number(opt.rate) || 0, extra = Number(opt.extra) || 0;
  // Đơn giá 0đ + phụ phí = cước trọn gói, không cần kg/kích thước.
  const fee = rate === 0 && extra > 0 ? Math.ceil(extra) : !missing && cartons && rate > 0 ? Math.ceil(billable * rate + extra) : null;
  return { groups, cartons, kg, m3, billable, missing, fee };
}
const shipOpts = () => editor.base.shipping || {};
function renderShippingRows() {
  $('#ship-rows').innerHTML = editor.rows.map((r, i) => (r.name || r.sku) ? `<tr><td>${esc(r.sku || '—')}<br><small class="muted">${esc(r.name || '')}</small></td><td>${fmtNum(Number(r.qty) || 0)}</td>${PACK_FIELDS.map(k =>
    `<td><input class="num-input" type="number" min="0" step="${k === 'perCarton' ? 1 : 'any'}" data-pack="${k}" data-i="${i}" value="${Number(r[k]) > 0 ? r[k] : ''}" placeholder="Chưa có" aria-label="${k} ${esc(r.sku || r.name || '')}"></td>`).join('')}</tr>` : '').join('')
    || '<tr><td colspan="7" class="muted">Chưa có sản phẩm.</td></tr>';
  const o = shipOpts();
  $('#ship-divisor').value = o.divisor || 5000; $('#ship-rate').value = Number(o.rate) > 0 ? o.rate : ''; $('#ship-extra').value = Number(o.extra) > 0 ? o.extra : '';
  renderShippingSummary();
}
function renderShippingSummary() {
  const c = shippingCalc(editor.rows, shipOpts()), shown = v => v > 0 ? fmtNum(v, 3) : '—';
  $('#ship-summary').textContent = `${fmtNum(c.cartons, 3)} thùng · ${fmtNum(c.kg, 3)} kg dự toán · ${fmtNum(c.m3, 3)} m³ · ${fmtNum(c.billable, 3)} kg tính cước${c.missing ? ` · ${c.missing} dòng còn thiếu dữ liệu cước` : ''}`;
  $('#ship-fee').textContent = ['#ship-rate','#ship-extra'].some(id=>!$(id).checkValidity()) ? 'Số tiền không hợp lệ: kiểm tra cước/phụ phí.' : c.fee === null ? 'Chưa đủ dữ liệu hoặc chưa nhập đơn giá' : money(c.fee);
  $('#ship-groups').innerHTML = c.groups.map(g => `<tr><td>${esc(g.sku || '—')}<br><small class="muted">${esc(g.name || '')}</small></td><td>${fmtNum(g.qty)}</td><td>${fmtNum(g.count, 3)}</td><td>${esc(g.note)}</td><td>${g.dims ? g.dims.map(shown).join(' × ') : '— × — × —'}</td><td>${shown(g.kg)}</td></tr>`).join('')
    || '<tr><td colspan="6" class="muted">Nhập SP/thùng để tính số thùng.</td></tr>';
}
$('#ship-rows').addEventListener('change', e => {
  const el = e.target.closest('[data-pack]'); if (!el) return;
  let v = Number(el.value);
  if (el.value === '' || !Number.isFinite(v) || v < 0 || v > 1e6 || (el.dataset.pack === 'perCarton' && !Number.isInteger(v))) { if (el.value !== '') toast('Quy cách không hợp lệ (SP/thùng phải là số nguyên).', 'err'); el.value = ''; v = 0; }
  editor.rows[Number(el.dataset.i)][el.dataset.pack] = v; markDirty(); renderShippingSummary();
});
for (const [id, key] of [['#ship-divisor', 'divisor'], ['#ship-rate', 'rate'], ['#ship-extra', 'extra']]) for(const event of key === 'divisor' ? ['change'] : ['input','change']) $(id).addEventListener(event, e => {
  let v = Number(e.target.value); if (!Number.isFinite(v) || v < 0 || v > 1e12) v = 0;
  if (key === 'divisor') v = Math.max(1, v || 5000);
  editor.base.shipping = { divisor: 5000, rate: 0, extra: 0, payer: 'receiver', ...shipOpts(), [key]: v };
  markDirty(); renderShippingSummary();
});
$('#shipping-card').addEventListener('toggle', e => { if (e.target.open) renderShippingRows(); });
$('#fill-packing').addEventListener('click', async () => {
  const skus = [...new Set(editor.rows.map(r => (r.sku || '').trim()).filter(Boolean))];
  if (!skus.length) return toast('Báo giá chưa có mã sản phẩm để tra quy cách.', 'err');
  let found = [];
  try { for (let i = 0; i < skus.length; i += 200) found.push(...(await api('/products?skus=' + encodeURIComponent(skus.slice(i, i + 200).join(',')))).products); }
  catch (e) { return toast(e.message, 'err'); }
  const bySku = new Map(found.map(p => [p.sku, p])); let count = 0;
  for (const r of editor.rows) { const p = bySku.get((r.sku || '').trim()); if (!p) continue; for (const k of PACK_FIELDS) if (!(Number(r[k]) > 0) && Number(p[k]) > 0) { r[k] = Number(p[k]); count++; } }
  if (count) markDirty();
  renderShippingRows(); toast(count ? `Đã điền ${count} ô quy cách từ danh mục.` : 'Danh mục không có thêm quy cách cho các mã này.');
});

// ----- khách hàng trong báo giá
const suggest = $('#customer-suggest'), searchInput = field('customer');
let suggestIndex = -1, suggestItems = [];
let suggestTimer, suggestReq = 0;
function showSuggest() {
  clearTimeout(suggestTimer); const req = ++suggestReq, query = searchInput.value;
  suggestItems = []; suggestIndex = -1; suggest.replaceChildren(); hideSuggest();
  const ready = query.trim() ? customerSearch.local(query) : null;
  if (ready) { drawSuggest(ready); return; } // đã có trên máy: hiện ngay
  comboBusy(searchInput, true);
  suggestTimer = setTimeout(async () => {
    let items = [];
    try { items = query.trim() ? await customerSearch.remote(query) : (await api(`/customers?limit=8&usable=1&q=`)).customers; } catch { /* hiện thông báo trống */ }
    if (req !== suggestReq || query !== searchInput.value) return;
    comboBusy(searchInput, false);
    if (document.activeElement !== searchInput) return;
    drawSuggest(items);
  }, query.trim() ? 120 : 180);
}
function drawSuggest(items) {
    suggestItems = items; suggestIndex = items.length ? 0 : -1;
    suggest.innerHTML = items.length
      ? items.map((c, i) => `<li role="option" data-i="${i}" aria-selected="${i === suggestIndex}"><b>${esc(c.name)}</b><small>${esc([c.contact, c.phone, c.taxCode && 'MST ' + c.taxCode].filter(Boolean).join(' · ') || c.address || '')}</small></li>`).join('')
      : `<li class="none">${searchInput.value.trim() ? 'Không có trong danh bạ. Điền tiếp thông tin bên dưới; khách được lưu khi lưu báo giá.' : 'Danh bạ đang trống.'}</li>`;
    suggest.hidden = false; searchInput.setAttribute('aria-expanded', 'true');
}
function hideSuggest() { suggest.hidden = true; searchInput.setAttribute('aria-expanded', 'false'); }
function pickCustomer(c) {
  editor.customerId = c.id; editor.customerName = c.name; loadBrandDiscounts();
  field('customer').value = c.name; field('contact').value = c.contact || ''; field('phone').value = c.phone || '';
  field('email').value = c.email || ''; field('customerTaxCode').value = c.taxCode || ''; field('customerAddress').value = c.address || '';
  editor.base.customerCode = c.customerCode || '';
  hideSuggest(); markDirty(); updateContactsButton();
  toast('Đã điền thông tin ' + c.name);
}
searchInput.addEventListener('focus', () => { if (!editor.customerId) showSuggest(); });
searchInput.addEventListener('input', showSuggest);
searchInput.addEventListener('blur', () => { clearTimeout(suggestTimer); suggestReq++; comboBusy(searchInput, false); setTimeout(hideSuggest, 150); });
searchInput.addEventListener('keydown', e => {
  if (suggest.hidden) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault(); if (!suggestItems.length) return;
    suggestIndex = (suggestIndex + (e.key === 'ArrowDown' ? 1 : -1) + suggestItems.length) % suggestItems.length;
    $$('li', suggest).forEach((li, i) => li.setAttribute('aria-selected', String(i === suggestIndex)));
  } else if (e.key === 'Enter') { e.preventDefault(); if (suggestItems[suggestIndex]) pickCustomer(suggestItems[suggestIndex]); }
  else if (e.key === 'Escape') hideSuggest();
});
suggest.addEventListener('mousedown', e => { const li = e.target.closest('li[data-i]'); if (li) { e.preventDefault(); pickCustomer(suggestItems[li.dataset.i]); } });
function updateContactsButton() {
  const name = field('customer').value.trim();
  $('#save-to-contacts').hidden = !name || !!editor.customerId;
}
$('#save-to-contacts').addEventListener('click', async () => {
  const body = { name: field('customer').value.trim(), contact: field('contact').value.trim(), phone: field('phone').value.trim().slice(0, 40), email: field('email').value.trim(), taxCode: field('customerTaxCode').value.trim(), address: field('customerAddress').value.trim() };
  const btn = $('#save-to-contacts'); btn.disabled = true;
  try {
    const { id } = await api('/customers', 'POST', body);
    editor.customerId = id; editor.customerName = body.name; markDirty();
    updateContactsButton(); loadCustomers();
    toast('Đã lưu ' + body.name + ' vào danh bạ.');
  } catch (e) { toast(e.message, 'err'); }
  finally { btn.disabled = false; }
});

const quoteDiscountLocked=()=>isSaleEditor()||editor.loading||qf.inert||(!!editor.id&&(editor.approval?.canEdit===false||editor.approval?.status==='approved'&&!isManager()&&!editor.approval?.editRequest?.canEditApproved));
initBulkQuoteDiscount({button:$('#bulk-discount'),dialog:$('#bulk-discount-dialog'),getRows:()=>editor.rows,isLocked:quoteDiscountLocked,context:()=>editorLoadSequence+':'+(editor.id||'new'),apply:result=>{editor.rows=result.rows;editor.discountMode='percent';markDirty();renderLines();toast('Đã cập nhật CK cho '+result.count+' dòng. Bấm Lưu báo giá để ghi nhận.');}});
// ----- dán từ Excel: SKU + số lượng, thông tin và chính sách lấy từ dữ liệu CRM.
const parsePaste = text => parseSkuQuantities(text, parseNum);
let pasteBusy = false, pasteGeneration=0;
function resetPasteDialog(){pasteGeneration++;pasteBusy=false;$('#paste-text').value='';$('#paste-text').disabled=false;$('#paste-preview').textContent='';$('#paste-apply').disabled=false;$('#paste-apply').textContent='Thêm vào báo giá';}
$('#paste-dialog').addEventListener('close',resetPasteDialog);
$('#paste-lines').addEventListener('click', () => {
  resetPasteDialog(); $('#paste-dialog').showModal();
});
$('#paste-text').addEventListener('input', e => {
  try { const rows=parsePaste(e.target.value);$('#paste-preview').textContent=rows.length?`Nhận được ${rows.length} dòng. Giá và chiết khấu theo chính sách hiện tại; ô thiếu để nhập tay.`:''; }
  catch(error){$('#paste-preview').textContent=error.message;}
});
$('#paste-form').addEventListener('submit', async e => {
  e.preventDefault();if(pasteBusy)return;
  const preview=$('#paste-preview'),button=$('#paste-apply'),text=$('#paste-text'),dialog=$('#paste-dialog');
  let items;
  try{items=parsePaste(text.value);}catch(error){preview.textContent=error.message;return;}
  if(!items.length){preview.textContent='Dán cột Mã hàng và Số lượng từ Excel.';return;}
  if(items.length>300){preview.textContent='Báo giá tối đa 300 dòng.';return;}
  const generation=pasteGeneration;
  const context={sequence:editorLoadSequence,id:editor.id,customerId:editor.customerId,policy:preferredPolicy,discount:editor.defaultDiscount,mode:editor.discountMode};
  const current=()=>generation===pasteGeneration&&dialog.open&&context.sequence===editorLoadSequence&&context.id===editor.id&&context.customerId===editor.customerId&&context.policy===preferredPolicy&&context.discount===editor.defaultDiscount&&context.mode===editor.discountMode;
  pasteBusy=true;button.disabled=true;text.disabled=true;button.textContent='Đang tìm mã hàng…';preview.textContent='Đang lấy thông tin sản phẩm và chính sách…';
  try{
    const wanted=new Set(items.map(item=>item.sku).filter(Boolean));
    const products=(catalog.items||[]).filter(product=>wanted.has(product.sku));
    const found=new Set(products.map(product=>product.sku)),missing=[...wanted].filter(sku=>!found.has(sku));
    const lookup=missing.length?api('/products?skus='+encodeURIComponent(missing.join(','))):Promise.resolve(null);
    const [data]=await Promise.all([lookup,loadBrandDiscounts({strict:true})]);
    if(!current()){if(generation===pasteGeneration&&dialog.open)preview.textContent='Báo giá, khách hàng hoặc chính sách đã đổi. Bấm thêm lại để áp đúng chính sách.';return;}
    if(data){products.push(...data.products);if(!state.policies.length&&data.policies)state.policies=data.policies;}
    const {rows,warnings}=pasteRows(items,products,{blankRow,rowFromProduct});
    if(!addRowsToQuote(rows)){preview.textContent='Báo giá tối đa 300 dòng.';return;}
    dialog.close();toast(`Đã thêm ${rows.length} dòng.${warnings.length?' Có '+warnings.length+' dòng cần nhập tay thông tin/giá.':''}`);
  }catch(error){if(current())preview.textContent=error.message;}
  finally{if(generation===pasteGeneration){pasteBusy=false;button.disabled=false;text.disabled=false;button.textContent='Thêm vào báo giá';}}
});

// ----- lưu
function collectQuote() {
  syncPaymentNotes();
  syncDeliveryNotes();
  const f = name => field(name).value.trim();
  const data = { ...editor.base };
  delete data.delivery_date;
  Object.assign(data, {
    type: editor.type, discountMode: editor.discountMode === 'amount' ? 'amount' : 'percent', notesVersion: 2, quoteNo: f('quoteNo'), date: f('date'), vat: parseNum(field('vat').value),
    customer: f('customer'), customerId: editor.customerId || '', contact: f('contact'), phone: f('phone'), email: f('email'),
    customerTaxCode: f('customerTaxCode'), customerAddress: f('customerAddress'), owner: f('owner'), ownerPhone: f('ownerPhone'),
    notes: field('notes').value, internalNote: field('internalNote').value,
    rows: editor.rows.filter(r => (r.name || '').trim() || Number(r.price) || (r.sku || '').trim()).map(r => {
      const row = { ...r, name: (r.name || '').trim(), sku: (r.sku || '').trim(), unit: (r.unit || '').trim() };
      if (!Number.isFinite(r.costPrice)) delete row.costPrice;
      if (!Number.isFinite(row.taxRate)) delete row.taxRate;
      return row;
    }),
  });
  if (f('deliveryDate')) data.deliveryDate = f('deliveryDate'); else delete data.deliveryDate;
  return data;
}
function validateQuote(data) {
  const problems = [];
  const mark = (name, bad) => { field(name).classList.toggle('invalid', bad);field(name).dispatchEvent?.(new CustomEvent('crm-field-validity',{bubbles:true,detail:{invalid:bad}})); if (bad) problems.push(name); };
  mark('quoteNo', !data.quoteNo); mark('customer', !data.customer); mark('date', !data.date);
  mark('vat', !(data.vat >= 0 && data.vat <= 100));
  if (problems.length) return 'Vui lòng điền đủ các ô được đánh dấu đỏ.';
  if (!data.rows.length) return 'Vui lòng thêm ít nhất một sản phẩm.';
  if (data.template === 'sale' && data.rows.some(r => Number(r.discount || 0))) return 'Mẫu Sale dùng giá bán thực tế, không dùng chiết khấu ẩn.';
  if ($$('#line-list input.invalid').length) return 'Có số liệu sản phẩm chưa hợp lệ (ô đỏ). Chiết khấu % tối đa 100, chiết khấu tiền không vượt đơn giá.';
  const unnamed = data.rows.findIndex(r => !r.name);
  if (unnamed >= 0) return `Dòng sản phẩm số ${editor.rows.indexOf(editor.rows.find(r => r.id === data.rows[unnamed].id)) + 1} chưa có tên.`;
  const incomplete = data.rows.findIndex(r => r.price === '' || r.qty === '' || r.discount === '');
  if (incomplete >= 0) return `Dòng ${incomplete + 1}: nhập tay số lượng, đơn giá và chiết khấu còn trống (nhập 0 nếu không chiết khấu).`;
  return '';
}
let quoteCarePrompt;
const quoteCareAfterSave=()=>quoteCarePrompt ||=initQuoteCarePrompt({api,toast,onChanged:()=>{if(state.user)void loadBadges().catch(()=>{});}});
let saving = false;
/** Ghi địa chỉ giao hàng vào dòng "Địa chỉ giao hàng" của ghi chú (thêm dòng nếu chưa có). */
function setDeliveryAddressNote(notes, address) {
  const line = '- Địa chỉ giao hàng: ' + address;
  const text = String(notes || '');
  if (/^[ \t]*[-+–•]?[ \t]*Địa (?:chỉ|điểm) giao hàng[ \t]*[:：]/im.test(text))
    return text.replace(/^[ \t]*[-+–•]?[ \t]*Địa (?:chỉ|điểm) giao hàng[ \t]*[:：][^\r\n]*/im, () => line);
  return text.trim() ? text.replace(/\s*$/, '\n') + line : line;
}
async function saveQuote({promptCare=false}={}) {
  for(const id of ['#ship-rate','#ship-extra'])if(!$(id).checkValidity()){toast($(id).validationMessage,'err');$(id).focus();return null;}
  if (saving) return;
  if (editor.id && !isManager() && editor.approval?.status === 'approved' && !editor.approval?.editRequest?.canEditApproved) return toast('Báo giá đã duyệt. Gửi yêu cầu và chờ Manager cho phép sửa.', 'err');
  const err = $('#quote-error'); err.textContent = '';
  const data = collectQuote(), problem = validateQuote(data);
  if (problem) {
    const invalid = qf.querySelector('.invalid'), panel = invalid?.closest('[data-quote-panel]');
    setMobileQuoteStep(panel?.dataset.quotePanel || (data.rows.length ? 'products' : 'products'));
    err.textContent = problem; toast(problem, 'err'); invalid?.focus(); return;
  }
  const saveSequence = editorLoadSequence, saveHash = location.hash, wasNew = !editor.id, deviceDraftId=editor.id;
  saving = true; $('#save-quote').disabled = $('#save-quote-m').disabled = true;
  try {
    const customerFields = ['customer','contact','phone','email','customerTaxCode','customerAddress'].filter(k => data[k] !== (editor.base?.[k] || ''));
    let deliveryConfirmation;
    let linkedOrder = null;
    if (editor.id && data.customerId !== editor.base?.customerId) {
      const revision = editor.revision, editVersion = quoteEditVersion;
      err.textContent = 'Đang kiểm tra đơn hàng / HĐKT liên kết trước khi lưu…';
      linkedOrder = await (editor.documentLoading ? editor.documentPromise : refreshQuoteDocument(editor.id));
      if (saveSequence !== editorLoadSequence || location.hash !== saveHash || editor.id !== deviceDraftId || $('#view-editor').hidden) return;
      if (revision !== editor.revision || editVersion !== quoteEditVersion || (editor.customerId || '') !== (data.customerId || '')) {
        err.textContent = 'Báo giá đã thay đổi trong lúc kiểm tra. Bấm Lưu để kiểm tra lại.';
        return;
      }
      if (linkedOrder === undefined || editor.documentError) {
        err.textContent = 'Chưa kiểm tra được đơn hàng / HĐKT liên kết. Bấm Lưu để thử lại.';
        return;
      }
      err.textContent = '';
    }
    {
      // Nhân viên phải xác nhận địa chỉ giao hàng mỗi lần lưu. Mặc định lấy từ dòng "Địa chỉ giao hàng" trong ghi chú.
      const genericPlace = value => /^(?:theo thoa thuan|chua (?:co|nhap|xac dinh)|cap nhat sau)[.!]?$/.test(
        String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/đ/g,'d').trim().replace(/\s+/g,' '));
      const addressLabels = String(data.notes||'').match(/^[ \t]*[-+–•]?[ \t]*Địa (?:chỉ|điểm) giao hàng[ \t]*[:：]/gim);
      if (addressLabels?.length>1) throw Error('Có nhiều dòng địa chỉ giao hàng. Giữ một dòng đúng trước khi lưu.');
      const stored = String(data.contractDocument?.details?.deliveryAddress||'').trim();
      const currentPlace = String(data.notes || '').match(/^[ \t]*[-+–•]?[ \t]*Địa (?:chỉ|điểm) giao hàng[ \t]*[:：][ \t]*([^\r\n]*)/im)?.[1]?.trim()
        || '';
      const changingBuyer = editor.id && data.customerId !== editor.base?.customerId;
      const noteAddress = genericPlace(currentPlace) ? '' : currentPlace;
      const confirmed = genericPlace(stored) ? '' : stored;
      if (!changingBuyer && confirmed && noteAddress && confirmed!==noteAddress)
        throw Error('Địa chỉ ghi chú khác địa chỉ hồ sơ. Kiểm tra lại trước khi lưu.');
      const initial = changingBuyer ? '' : confirmed || noteAddress;
      const addressVersion = quoteEditVersion, addressRevision = editor.revision;
      let answer = initial, retry = false;
      do {
        answer = await reasonBox({
          title: 'Xác nhận địa chỉ giao hàng',
          text: (data.customer || 'Khách hàng') + ' · ' + (retry ? 'Nhập địa chỉ cụ thể, không ghi “Theo thỏa thuận”. ' : '') + 'Để trống nếu chưa xác định.',
          deliveryAddress: retry ? '' : initial, ok: 'Xác nhận'
        });
        retry = answer !== null && genericPlace(answer);
      } while (retry);
      if (answer === null) { saving = false; updateQuoteActions(); return; }
      const address = answer.trim();
      if (address.length>2000 || /[\r\n]/.test(address)) throw Error('Nhập địa chỉ trên một dòng, tối đa 2.000 ký tự.');
      if (!changingBuyer && confirmed && address!==confirmed && !await confirmBox('Thay địa chỉ đã lưu trong hồ sơ báo giá “'+confirmed+'” bằng “'+(address||'Chưa xác định')+'”?')) return;
      if (saveSequence !== editorLoadSequence || location.hash !== saveHash) return;
      if (addressVersion !== quoteEditVersion || addressRevision !== editor.revision)
        throw Error('Báo giá vừa thay đổi. Vui lòng kiểm tra và lưu lại.');
      if (currentPlace!==address || !addressLabels) data.notes = setDeliveryAddressNote(data.notes, address);
      if (data.contractDocument?.details) data.contractDocument = { ...data.contractDocument, details: { ...data.contractDocument.details, deliveryAddress: address } };
      if (editor.id) deliveryConfirmation = {buyerId:data.customerId||'',address,fromQuotePrompt:true};
    }
    const updateLinkedQuote = async () => {
      const path = '/quotes/' + encodeURIComponent(editor.id);
      const version = quoteEditVersion;
      const payload = { revision: editor.revision, data, rememberCustomer: true, customerFields, deliveryConfirmation, linkedOrderId: linkedManagerOrder() };
      try { return await api(path, 'PUT', payload); }
      catch (err) {
        if (err.code !== 'QUOTE_SAPO_LINKED' || !payload.linkedOrderId || saveSequence !== editorLoadSequence || location.hash !== saveHash) throw err;
        if (!await confirmBox('Lưu thay đổi vào báo giá và đơn hàng / HĐKT trên CRM? Sapo sẽ giữ nguyên. Anh/chị cần đối soát đơn trên Sapo sau khi lưu.')) throw err;
        if (version !== quoteEditVersion || saveSequence !== editorLoadSequence || location.hash !== saveHash || editor.revision !== payload.revision || payload.linkedOrderId !== linkedManagerOrder())
          throw Error('Báo giá vừa thay đổi. Kiểm tra và lưu lại.');
        return api(path, 'PUT', {...payload, manualSapoReview:true});
      }
    };
    const saved = editor.id
      ? await updateLinkedQuote()
      : await api('/quotes', 'POST', { ...data, rememberCustomer: true, customerFields });
    if (saveSequence !== editorLoadSequence || location.hash !== saveHash) { toast('Đã lưu ' + saved.data.quoteNo); loadQuotes(); return; }
    const keepApproval = !wasNew && saved.approvalStatus === 'approved' ? { approvedAt: editor.approval?.at, approvedByName: editor.approval?.by } : {};
    fillEditor(saved.id, saved.revision, saved.data, { ...keepApproval, approvalStatus: saved.approvalStatus });
    $('#quote-customer-memory-status').textContent = saved.customerMemory?.message || '';
    $('#quote-customer-memory-status').hidden = !saved.customerMemory?.message;
    quoteDeviceDraft.saved(deviceDraftId);
    if (wasNew) { suppressHash = true; location.hash = '#/quotes/' + encodeURIComponent(saved.id); currentHash = location.hash; }
    if (saved.approvalRevoked) toast('Đã lưu. Báo giá chuyển về "Nháp" – bấm "Gửi duyệt" để Manager duyệt lại.');
    else if (saved.approvalStatus === 'pending') toast((wasNew ? 'Đã tạo báo giá ' + saved.data.quoteNo : 'Đã lưu phiên bản ' + saved.revision) + ' · đang đợi Manager duyệt.');
    else if (saved.approvalStatus === 'draft') toast((wasNew ? 'Đã lưu nháp ' + saved.data.quoteNo : 'Đã lưu phiên bản ' + saved.revision) + ' · bấm "Gửi duyệt" khi xong.');
    else toast(wasNew ? 'Đã tạo báo giá ' + saved.data.quoteNo : 'Đã lưu phiên bản ' + saved.revision);
    const sapoNote = sapoQuantityToast(saved.sapoQuantity); if (sapoNote) toast(sapoNote.text, sapoNote.type);
    loadQuotes(); if (saved.customerMemory && saved.customerMemory.status !== 'skipped') loadCustomers();
    if(promptCare&&can('page.care')){try{await quoteCareAfterSave().offer({id:saved.id,revision:saved.revision},{isCurrent:()=>editor.id===saved.id&&editor.revision===saved.revision&&!$('#view-editor').hidden&&location.hash==='#/quotes/'+encodeURIComponent(saved.id)});}catch(ex){toast('Báo giá đã lưu. Chưa mở được lịch chăm sóc: '+ex.message,'err');}}
    return true;
  } catch (e) {
    if (saveSequence !== editorLoadSequence || location.hash !== saveHash) { toast(e.message, 'err'); return; }
    if (e.status === 409) {
      $('#conflict-text').textContent = e.message + ' Thay đổi của anh/chị chưa được lưu.';
      $('#conflict-banner').hidden = false; $('#conflict-banner').scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else { err.textContent = e.message; toast(e.message, 'err'); }
  } finally { saving = false; updateQuoteActions(); }
}
qf.addEventListener('submit', e => { e.preventDefault(); saveQuote({promptCare:true}); });
$('#save-quote-m').addEventListener('click', async e => { e.preventDefault(); const usedEditPermission=editor.approval?.status==='approved'&&!!editor.approval?.editRequest?.canEditApproved; const saved=await saveQuote({promptCare:true}); if(saved===true&&!$('#view-editor').hidden&&location.hash==='#/quotes/'+encodeURIComponent(editor.id)&&!usedEditPermission&&!editor.dirty&&editor.id&&editor.approval?.status==='draft'&&!saleDesignProblem(collectQuote()))await submitQuoteForApproval(); });
$('#reload-quote').addEventListener('click', async () => {
  if (!await confirmBox('Tải bản mới nhất sẽ bỏ các thay đổi chưa lưu của anh/chị.', { ok: 'Tải lại', danger: true })) return;
  editor.dirty = false; openEditor(editor.id);
});
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && !$('#view-editor').hidden) { e.preventDefault(); saveQuote({promptCare:true}); }
  if (e.key === '/' && !e.target.closest('input, textarea, select') && !document.querySelector('dialog[open]')) {
    const s = $('#view-quotes').hidden ? ($('#view-customers').hidden ? $('#member-search') : $('#customer-search')) : $('#quote-search');
    if (s && !s.closest('[hidden]')) { e.preventDefault(); s.focus(); }
  }
});

// ----- nhân bản
function cloneData(data) {
  const copy = structuredClone(data);
  if(copy.template==='sale')for(const row of copy.rows)if(row.designImageKey&&!row.designImageKey.startsWith('quote-designs/'+state.user.id+'/')&&!isManager()){delete row.designImageKey;row.image='';row.designImage=false;}
  delete copy.contractDocument; delete copy.careStatus; delete copy.careDueDate; delete copy.careClosedAt;
  return { ...copy, quoteNo: nextQuoteNo(copy.template === 'sale' ? 'SALE' : copy.type, todayIso()), date: todayIso(), rows: copy.rows.map(r => ({ ...r, id: uid() })) };
}
$('#duplicate-quote').addEventListener('click', async () => {
  if (editor.dirty && !await confirmBox('Báo giá hiện tại có thay đổi chưa lưu. Bản sao sẽ gồm cả các thay đổi này, còn báo giá gốc không được lưu.', { ok: 'Tiếp tục' })) return;
  editor.pending = cloneData(collectQuote()); editor.dirty = false;
  go('#/quotes/new'); toast('Đã tạo bản sao. Kiểm tra rồi bấm Lưu.');
});
async function duplicateFromList(id) {
  try { const q = await api('/quotes/' + encodeURIComponent(id)); editor.pending = cloneData(q.data); go('#/quotes/new'); toast('Đã tạo bản sao ' + q.data.quoteNo + '. Kiểm tra rồi bấm Lưu.'); }
  catch (e) { toast(e.message, 'err'); }
}

// ----- PDF theo 3 mẫu của web cũ (HRC / B2B / VIGIFTS): hrc-pdf.js (bố cục) + editable-pdf.js (pdf-lib, chữ chọn được).
// Thư viện PDF + font Times New Roman (~3,6 MB) chỉ tải khi bấm tải PDF.
// scriptAsset(): đánh dấu để bước triển khai gắn số phiên bản (scripts/stamp-ui-version.ts) – bản mới không dùng lại script cũ trong cache.
const scriptAsset = src => src;
const PDF_SCRIPTS = [scriptAsset('pdf-lib.min.js'), scriptAsset('fontkit.umd.min.js'), scriptAsset('quote-seller-identity.js'), scriptAsset('hrc-pdf.js'), scriptAsset('editable-pdf.js')];
let pdfReady = null;
function loadPdfTools() {
  if (pdfReady) return pdfReady;
  pdfReady = PDF_SCRIPTS.reduce((chain, src) => chain.then(() => new Promise((resolve, reject) => {
    const el = document.createElement('script'); el.src = src; el.onload = resolve;
    el.onerror = () => { el.remove(); reject(new Error('Không tải được bộ tạo PDF. Kiểm tra mạng rồi thử lại.')); };
    document.head.appendChild(el);
  })), Promise.resolve()).then(() => {
    if (typeof globalThis.EditableQuotePdf?.create !== 'function'
      || typeof globalThis.EditableQuotePdf?.hrcRows !== 'function'
      || typeof globalThis.HrcPdf?.createPages !== 'function') {
      throw new Error('Bộ tạo PDF chưa đồng bộ phiên bản. Tải lại trang rồi thử lại.');
    }
    // hrc-pdf.js thay globalThis.HrcPdf: giữ đọc số tiền bằng chữ của app (dùng chung cho HĐKT, Excel).
    globalThis.HrcPdf = { ...globalThis.HrcPdf, amountInWords: n => moneyWords(n) };
    globalThis.QuoteMath = { ...(globalThis.QuoteMath || {}), totals:doc=>displayTotals(doc,totals), after, lineAmount, money2, manualLineDescription };
  }).catch(error => {
    pdfReady = null;
    throw error;
  });
  return pdfReady;
}
const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let pdfBusy = false;
/** Ảnh để HIỂN THỊ (không đọc nội dung): như thẻ <img> của bản in nhanh – trình duyệt gửi kèm phiên web cũ, Drive đổi sang ảnh thật. */
function loadDisplayImage(src) {
  return new Promise(resolve => {
    if (!src) return resolve(null);
    const list = [...new Set([displayImage(src), fallbackImage(src), src].filter(Boolean))];
    const next = () => {
      const u = list.shift(); if (!u) return resolve(null);
      const img = new Image(); const t = setTimeout(() => { img.src = ''; next(); }, 12000);
      img.onload = () => { clearTimeout(t); resolve(img); }; img.onerror = () => { clearTimeout(t); next(); }; img.src = u;
    };
    next();
  });
}
let templateFonts = null;
/** Font Times New Roman cho bản vẽ canvas (máy không có sẵn font, vd Android). */
function loadTemplateFonts() {
  return templateFonts ||= Promise.all([['fonts/TimesNewRoman.ttf', 'normal'], ['fonts/TimesNewRomanBold.ttf', 'bold']].map(([u, w]) => {
    const f = new FontFace('Times New Roman', `url(${u})`, { weight: w }); document.fonts.add(f); return f.load().catch(() => null);
  }));
}
/**
 * Bản in theo MẪU WEB CŨ (HRC / B2B / VIGIFTS): vẽ bằng chính bộ dựng trang của web cũ (hrc-pdf.js) lên canvas A4 rồi in qua
 * trình duyệt – ảnh hiển thị như in nhanh nên luôn có, kể cả ảnh chỉ xem được khi đăng nhập web cũ.
 */
async function printQuoteTemplate(state, verify, layout) {
  globalThis.QuoteSellerIdentity.assertPaymentOwner(state);
  await Promise.all([loadPdfTools(), loadTemplateFonts()]);
  const images = await Promise.all(state.rows.map(r => loadDisplayImage(r.image)));
  const banner = await loadCanvasImage(state.type === 'VIGIFTS' ? 'vigifts-letterhead.png' : 'hrc-letterhead.jpg');
  const data = state.type === 'HRC' ? { ...state, rows: globalThis.EditableQuotePdf.hrcRows(state) } : state;
  const pages = globalThis.HrcPdf.createPages({ layout, state: data, images, banner, createCanvas: (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h }) });
  await verify();
  resetPrintSheet();
  $('#print-sheet').replaceChildren(...pages);
  // Mỗi canvas đã là một trang A4 đủ lề → in lề 0; canvas co theo vùng in (Safari vẫn giữ lề riêng thì cũng không bị cắt).
  printSheet({ quote: true, page: { size: 'A4', margin: '0' }, cls: 'canvas-pages', title: `${state.quoteNo || 'Bao-gia'}`.replace(/[^\w.-]+/g, '-') });
}
async function downloadQuotePdf(hideDiscount) {
  const block = approvalBlock(); if (block) return toast(block, 'err');
  if (pdfBusy) return;
  const d = collectQuote(); if (!d.rows.length) return toast('Chưa có sản phẩm để xuất PDF.', 'err');
  if (!checkExportBank(d)) return;
  // iPhone chặn mở tab sau khi chờ: mở tab trống ngay lúc bấm rồi đổ PDF vào sau (như web cũ).
  const tab = isIos() ? window.open('about:blank', '_blank') : null;
  if (tab) tab.document.body.innerHTML = '<p style="font:16px Arial;padding:24px">Đang tạo file PDF, vui lòng chờ…</p>';
  pdfBusy = true; toast('Đang tạo file PDF…');
  try {
    const verify = quoteExportGuard();
    await verify();
    await loadPdfTools();
    const layout=printLayout(d,'a4');
    const state = { ...d, ...(d.type === 'HRC' ? { hideHrcDiscountColumn: !!hideDiscount } : {}), ...(d.type === 'B2B' ? { hideB2bDiscountColumn: !!hideDiscount } : {}) };
    const images = await loadQuoteImages(d.rows);
    // Ảnh máy chủ không đọc được nội dung (vd ảnh web cũ khi chưa cài secret LEGACY_STAFF_*): KHÔNG báo lỗi mà in theo đúng
    // mẫu PDF bằng trình duyệt, lấy ảnh y như "In nhanh" (thẻ <img>, cùng nguồn ảnh – trình duyệt tự gửi phiên web cũ)
    // → hộp in mở ra, chọn "Lưu dưới dạng PDF". Cùng bố cục, cùng cột (kể cả bản ẩn cột CK).
    if (d.rows.some((r, i) => r.image && !images[i])) {
      if (tab && !tab.closed) tab.close();
      await printQuoteTemplate(state, verify, layout);
      toast('Đã mở bản in theo mẫu PDF (ảnh lấy như In nhanh): chọn "Lưu dưới dạng PDF" / "Save as PDF" để tải file.');
      return;
    }
    const banner = await loadCanvasImage(d.type === 'VIGIFTS' ? 'vigifts-letterhead.png' : 'hrc-letterhead.jpg');
    const bytes = await globalThis.EditableQuotePdf.create({ state, images, banner, layout });
    
    await verify();
    // Tên file không dấu: vài trình duyệt / máy bỏ tên có dấu và lưu thành "download".
    const clean = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, c => c === 'đ' ? 'd' : 'D').replace(/[\\/:*?"<>|]+/g, ' ').trim();
    const name = `${clean(d.quoteNo)} - ${clean(d.customer)} - ${(d.date || todayIso()).split('-').reverse().join('-')}.pdf`;
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    if (tab && !tab.closed) { tab.location.href = url; toast('Đã mở PDF – bấm Chia sẻ để lưu hoặc gửi.'); }
    else { const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); toast('Đã tải file PDF A4.'); }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (ex) { console.error(ex); if (tab && !tab.closed) tab.close(); toast(ex?.message || 'Không thể tạo PDF. Vui lòng thử lại.', 'err'); }
  finally { pdfBusy = false; }
}
$('#pdf-quote').addEventListener('click', () => downloadQuotePdf(false));
$('#quote-history').addEventListener('click', () => editor.id && showAudit({ api, toast, entityType: 'quotes', entityId: editor.id, title: 'Báo giá ' + (collectQuote().quoteNo || '') }));
$('#pdf-quote-nock').addEventListener('click', () => downloadQuotePdf(true));

// ----- in tem giá cho các sản phẩm trong báo giá (giá niêm yết bán lẻ + VAT của danh mục, không dùng giá trong báo giá)
$('#quote-price-labels').addEventListener('click', async e => {
  if (!seesPrices()) return toast('Chưa có quyền xem giá để in tem.', 'err');
  const rows = collectQuote().rows.filter(r => String(r.sku || '').trim());
  const qty = new Map(); for (const r of rows) { const sku = String(r.sku).trim(); qty.set(sku, (qty.get(sku) || 0) + Math.max(0, Math.round(Number(r.qty) || 0))); }
  const skus = [...qty.keys()];
  if (!skus.length) return toast('Báo giá chưa có mã sản phẩm để in tem.', 'err');
  if (skus.length > 300) return toast('Báo giá có hơn 300 mã; chọn bớt sản phẩm ở trang Sản phẩm để in tem.', 'err');
  const b = $('#quote-download'); b.disabled = true;
  try { await openPriceLabels({ api, skus, skipUnavailable: true, title: 'In tem giá · ' + (collectQuote().quoteNo || 'báo giá'), copiesFor: sku => qty.get(sku) || 1 }); }
  catch (error) { toast(error.message, 'err'); }
  finally { b.disabled = false; }
});

// ----- in nhanh trên trình duyệt
/** HTML bản In nhanh; `layout` = mẫu riêng (null = mẫu gốc). Dùng chung cho in và xem trước. */
function quickQuoteHtml(d, layout) {
  const doc = { type: d.type, vat: d.vat, vatChoice:d.vatChoice, rows: d.rows }, t = displayTotals(doc,totals);
  const showPrint = d.type !== 'HRC' && d.rows.some(r => Number(r.printFee) > 0);
  const showDisc = d.rows.some(r => Number(r.discount) > 0);
  const showTax = new Set(d.rows.map(r => Number.isFinite(r.taxRate) ? r.taxRate : d.vat)).size > 1;
  const showImg = d.rows.some(r => r.image);
  const cols = 6 + (showImg ? 1 : 0) + (showDisc ? 1 : 0) + (showPrint ? 1 : 0) + (showTax ? 1 : 0);
  const label = name => { const css = labelCss(layout, name); return ` data-qpe="${name}"${css ? ` style="${css}"` : ''}`; };
  return `
    <div class="ps-head">
      <div class="ps-brand"><span class="ps-mark">${d.type === 'VIGIFTS' ? 'VG' : 'BN'}</span><div><b>${esc(bankPolicy.sellerFor(d.type).name)}</b><br><small>MST ${esc(bankPolicy.sellerFor(d.type).tax)}</small></div></div>
      <div class="ps-meta">Số: <b>${esc(d.quoteNo)}</b><br>Ngày: ${fmtDate(d.date)}${d.deliveryDate ? `<br>Giao dự kiến: ${fmtDate(d.deliveryDate)}` : ''}</div>
    </div>
    <h1${label('title')}>${esc(layout?.title||'BẢNG BÁO GIÁ')}</h1>
    <p class="ps-sub">Kính gửi: ${esc(d.customer)}</p>
    ${['intro','lead'].filter(name=>layout?.[name]).map(name=>`<p${label(name)}>${esc(layout[name])}</p>`).join('')}
    <div class="ps-info">
      ${d.contact ? `<p>Người liên hệ: <b>${esc(d.contact)}</b></p>` : ''}${d.phone ? `<p>Điện thoại: ${esc(d.phone)}</p>` : ''}
      ${d.email ? `<p>Email: ${esc(d.email)}</p>` : ''}${d.customerTaxCode ? `<p>MST: ${esc(d.customerTaxCode)}</p>` : ''}
      ${d.customerAddress ? `<p style="grid-column:1/-1">Địa chỉ: ${esc(d.customerAddress)}</p>` : ''}
    </div>
    <table class="ps-table">
      <thead><tr><th>STT</th>${showImg ? '<th>Hình ảnh</th>' : ''}<th>Sản phẩm</th><th>ĐVT</th><th>SL</th><th>Đơn giá</th>${showDisc ? '<th>Chiết khấu</th>' : ''}${showPrint ? '<th>Phí in</th>' : ''}${showTax ? '<th>VAT</th>' : ''}<th>Thành tiền</th></tr></thead>
      <tbody>${d.rows.map((r, i) => `<tr>
        <td class="c">${i + 1}</td>${showImg ? `<td class="c">${r.image ? `<img class="ps-img" src="${esc(displayImage(r.image))}" alt="" referrerpolicy="no-referrer">` : ''}</td>` : ''}<td>${esc(r.name)}${r.sku ? `<br><small>Mã: ${esc(r.sku)}</small>` : ''}</td><td class="c">${esc(r.unit)}</td>
        <td class="n">${fmtNum(Number(r.qty), 4)}</td><td class="n">${unitMoney(r.price)}</td>
        ${showDisc ? `<td class="n">${Number(r.discount) > 0 ? (r.discountType === 'amount' ? unitMoney(r.discount) : fmtNum(Number(r.discount)) + '%') : ''}</td>` : ''}
        ${showPrint ? `<td class="n">${Number(r.printFee) > 0 ? unitMoney(r.printFee) : ''}</td>` : ''}
        ${showTax ? `<td class="n">${fmtNum(Number.isFinite(r.taxRate) ? r.taxRate : d.vat)}%</td>` : ''}
        <td class="n">${unitMoney(lineAmount(r, doc))}</td></tr>`).join('')}
        <tr class="ps-total"><td colspan="${cols - 1}" class="n">Cộng tiền hàng</td><td class="n">${money(t.subtotal)}</td></tr>
        <tr class="ps-total"><td colspan="${cols - 1}" class="n">${esc(t.label)}</td><td class="n">${money(t.tax)}</td></tr>
        <tr class="ps-total grand"><td colspan="${cols - 1}" class="n">TỔNG CỘNG</td><td class="n">${money(t.total)}</td></tr>
      </tbody>
    </table>
    <p class="ps-words">Bằng chữ: ${esc(moneyWords(t.total))}.</p>
    ${d.notes.trim() ? `<div class="ps-notes"><b>Ghi chú:</b>\n${esc(d.notes.trim())}</div>` : ''}
    <div class="ps-sign"><div><p><b>XÁC NHẬN CỦA KHÁCH HÀNG</b></p><p><i>(Ký, ghi rõ họ tên)</i></p><div class="space"></div></div>
      <div><p><b${label('signer')}>${esc(layout?.signer||'NGƯỜI LẬP BÁO GIÁ')}</b></p><p><i>(Ký, ghi rõ họ tên)</i></p><div class="space"></div><p><b>${esc(d.owner)}</b>${d.ownerPhone ? `<br>${esc(d.ownerPhone)}` : ''}</p></div></div>`;
}
$('#print-quote').addEventListener('click', async () => {
  const block = approvalBlock(); if (block) return toast(block, 'err');
  const d = collectQuote();
  if (!d.rows.length) { toast('Chưa có sản phẩm để in.', 'err'); return; }
  if (!checkExportBank(d)) return;
  const verify = quoteExportGuard();
  try { await verify(); } catch (error) { return toast(error.message, 'err'); }
  const html = quickQuoteHtml(d, printLayout(d,'quick'));
  resetPrintSheet();
  $('#print-sheet').innerHTML = html;
  // Bản demo chạy trong khung không cho mở hộp thoại in → xem trước bản in trên màn hình.
  if (window.BN_DEMO) { $('#print-preview-body').replaceChildren(...$('#print-sheet').childNodes); $('#print-preview').addEventListener('close', () => $('#print-preview-body').replaceChildren(), {once:true}); $('#print-preview').showModal(); return; }
  printSheet({ quote: true, title: `Bao-gia-${d.quoteNo}`.replace(/[^\w.-]+/g, '-') });
});

// ---------------------------------------------------------------- sản phẩm
const POLICY_KEY = 'bn-price-policy';
let preferredPolicy = '';
try { preferredPolicy = localStorage.getItem(POLICY_KEY) || ''; } catch { /* bỏ qua */ }
// Sapo/import policy IDs vary; exclude retail VAT by normalized name only for quotes.
const quotePolicies = (policies=state.policies) => policies.filter(p => !/^gia(ban)?levat$/.test(String(p.name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')));
const quotePolicy = () => (quotePolicies().find(p => p.id === preferredPolicy) || quotePolicies()[0])?.id || '';
const currentPolicy = () => (state.policies.find(p => p.id === preferredPolicy) || state.policies[0])?.id || '';
/** Giá theo bảng giá đang chọn; nếu trống thì lấy bảng giá đầu tiên có giá. */
const priceOf = (p, policyId) => {
  const v = Array.isArray(p.prices) ? p.prices.find(x => x.policyId === policyId)?.price : p.prices?.[policyId];
  return Number.isFinite(v) ? v : null;
};
/** Giá niêm yết theo bảng giá đang chọn (null = bảng giá này chưa có giá, như bản cũ). */
const productPrice = p => priceOf(p, currentPolicy());
/** Tồn khả dụng = tổng các kho thật (không tính NCC và hàng chờ về). */
/** Hàng đang treo (GET /stock-holds): sku → [{ qty, quoteId, quoteNo, customer, expiresAt }] của báo giá giữ 5 ngày,
 *  và [{ qty, quoteId, orderId, orderNo, contractNo, customer }] của đơn / HĐKT giữ đến khi giao / huỷ. Tải lại tối đa 30 giây/lần. */
let holdsAt = 0, holdsReq = null;
state.holds = new Map();
state.holdsLoaded = false;
function loadHolds(force = false) {
  if (!force && Date.now() - holdsAt < 30000) return holdsReq || Promise.resolve(state.holdsLoaded);
  holdsAt = Date.now();
  return holdsReq = api('/stock-holds').then(r => { const m = new Map(); for (const h of r.holds) (m.get(h.sku) ?? m.set(h.sku, []).get(h.sku)).push(h); state.holds = m; state.holdsLoaded = true; return true; })
    .catch(() => { holdsAt = 0; state.holdsLoaded = false; return false; }).finally(() => { holdsReq = null; });
}
/** Số đang treo của một mã (bỏ phần treo cho chính báo giá `exceptQuote`). */
const heldQty = (sku, exceptQuote = '') => (state.holds.get(sku) || []).filter(h => h.quoteId !== exceptQuote).reduce((t, h) => t + h.qty, 0);
/** Ô "Đang treo": số + link báo giá / đơn / HĐKT đang giữ (bấm mở). */
const holdLink = h => h.orderId
  ? `<a href="${docHref(h.orderId, h.contractNo)}" title="${esc(h.customer)} · ${fmtNum(h.qty)} · giữ theo đơn (tối đa có thể bán)">${esc(h.contractNo ? 'HĐKT ' + h.contractNo : h.orderNo)}</a>`
  : `<a href="#/quotes/${esc(h.quoteId)}" title="${esc(h.customer)} · ${fmtNum(h.qty)} · giữ đến ${esc(new Date(h.expiresAt).toLocaleString('vi-VN'))}">${esc(h.quoteNo)}</a>`;
const heldCell = (sku, exceptQuote = '') => {
  const list = (state.holds.get(sku) || []).filter(h => h.quoteId !== exceptQuote);
  return list.length ? `${fmtNum(heldQty(sku, exceptQuote))}<small>${list.map(holdLink).join(', ')}</small>` : '<span class="muted">—</span>';
};
const stockTotal = p => state.warehouses.filter(w => w.kind === 'stock').reduce((s, w) => s + (Number(p.stock?.[w.id]) || 0), 0);
/** Tồn khả dụng = tổng kho thật − đang treo cho báo giá khác (treo tự hết khi quá hạn 5 ngày). */
const availableStock = (p, exceptQuote = '') => stockTotal(p) - heldQty(p.sku, exceptQuote);
const stockDetail = p => state.warehouses.filter(w => p.stock?.[w.id] !== undefined).map(w => `${w.name}: ${fmtNum(Number(p.stock[w.id]))}`).join('\n');
const thumb = p => imgTag(p.imageUrl);
function applyCatalogMeta(d) {
  if (d.policies) state.policies = d.policies;
  if (d.warehouses) state.warehouses = d.warehouses;
  const stockWarehouses = state.warehouses.filter(w => w.kind === 'stock');
  if (state.productWarehouse && !stockWarehouses.some(w => w.id === state.productWarehouse)) state.productWarehouse = '';
  const warehouse = $('#product-warehouse');
  warehouse.innerHTML = '<option value="">Tất cả kho</option>' + stockWarehouses.map(w => `<option value="${esc(w.id)}">${esc(w.name)}</option>`).join('');
  warehouse.value = state.productWarehouse;
  const sel = $('#product-policy');
  sel.innerHTML = state.policies.map(p => `<option value="${esc(p.id)}">Bảng giá: ${esc(p.name)}</option>`).join('');
  sel.value = currentPolicy(); sel.hidden = state.policies.length < 2;
  $('#product-price-head').textContent = state.policies.find(p => p.id === currentPolicy())?.name || 'Giá';
  $('#product-sub').textContent = d.observedAt ? `Danh mục cập nhật lúc ${new Date(d.observedAt).toLocaleString('vi-VN')}. Chọn sản phẩm để tạo báo giá nhanh.` : 'Danh mục, giá bán và tồn kho để chọn nhanh khi lập báo giá.';
}
let productReq = 0, brandsLoaded = false;
let productPager;
/**
 * Trang Sản phẩm lọc NGAY trên danh mục đã tải sẵn (GET /catalog-snapshot, cùng quy tắc khớp + xếp hạng với máy chủ – product-rank.ts):
 * gõ là ra, không chờ máy chủ quét bỏ dấu cả danh mục. Chưa có bản chụp, hoặc bản chụp không có kết quả (quét mã vạch, sản phẩm vừa thêm)
 * thì hỏi máy chủ như trước.
 */
function localProducts() {
  // Lọc tồn tối thiểu theo kho (GET /products?minStock=) tính ở máy chủ trước phân trang – không lọc tại chỗ.
  if (!catalog.items || state.productMinStock !== '') return null;
  const found = searchCatalog(catalog.items, { q: state.productQuery }) || [];
  const brands = state.productBrands || (state.productBrand ? [state.productBrand] : []);
  const list = brands.length ? found.filter(p => brands.includes(p.brand)) : found;
  return list.length || !state.productQuery.trim() ? list : null;
}
async function loadProducts() {
  loadHolds().then(() => { if (state.products) renderProducts?.(); });
  const req = ++productReq;
  productPager ||= createPager($('#product-pager'), 'products', () => loadProducts(), 50);
  const local = localProducts();
  if (local) {
    state.products = local.slice(productPager.offset, productPager.offset + productPager.limit); state.productTotal = local.length;
    clearGlobalError('products');
    renderProducts(); loadProductBrands(); return;
  }
  state.products = null; renderProducts();
  try {
    const params = productFilterParams(); params.set('limit', productPager.limit); params.set('offset', productPager.offset);
    const d = await api('/products?' + params);
    if (req !== productReq) return;
    applyCatalogMeta(d);
    state.products = d.products; state.productTotal = d.total; clearGlobalError('products');
  } catch (e) { if (req !== productReq) return; state.products = state.products || []; if (e.status !== 401) showGlobalError(e.message, 'products'); }
  renderProducts(); loadProductBrands();
}
let productBrandFilter;
function productFilterParams() {
  const params = new URLSearchParams(); if (state.productQuery) params.set('q', state.productQuery);
  for (const brand of state.productBrands || (state.productBrand ? [state.productBrand] : [])) params.append('brand', brand);
  if (state.productMinStock !== '') {params.set('minStock', state.productMinStock);params.set('stockWarehouse', state.productWarehouse);}
  return params;
}
function loadProductBrands() {
  productBrandFilter ||= initProductBrandFilter($('#product-brand'));
  if (!brandsLoaded) {
    brandsLoaded = true;
    api('/product-brands').then(d => {
      $('#product-brand').innerHTML = '<option value="">Mọi thương hiệu</option>' + d.brands.map(b => `<option value="${esc(b.name)}">${esc(b.name)} (${b.count})</option>`).join('');
      productBrandFilter.setValues(state.productBrands || (state.productBrand ? [state.productBrand] : []));
    }).catch(() => { brandsLoaded = false; });
  }
}
/** Thêm sản phẩm + duyệt sản phẩm mới (trial-ui/product-admin.js). */
$('#barcode-import').addEventListener('click', () => openBarcodeImport({ api, isManager, toast }).catch(e => toast(e.message, 'err')));
var productAdminUi = null; // eslint-disable-line no-var
/**
 * Ảnh sản phẩm còn nằm trên web cũ (chỉ xem được khi đăng nhập web cũ → PDF / Excel không chèn được): Manager bấm chuyển
 * sang kho ảnh mới, chạy từng đợt 20 mã tới khi hết (API /catalog/legacy-images, src/modules/integrations/api/legacy-images.ts).
 */
let legacyRunning = false;
async function legacyImagesBox() {
  const box = $('#legacy-images');
  if (!isManager()) { box.hidden = true; return; }
  let st; try { st = await api('/catalog/legacy-images'); } catch { box.hidden = true; return; }
  if (!st.remaining) { box.hidden = true; return; }
  box.hidden = false;
  box.innerHTML = `<div><b>Còn ${fmtNum(st.remaining)} sản phẩm dùng ảnh trên web cũ</b>
      <small>Ảnh này chỉ xem được khi đăng nhập web cũ nên file PDF / Excel báo giá không chèn được. Chuyển một lần sang kho ảnh mới là xong.</small>
      ${st.configured ? '' : '<small class="error">Chưa cấu hình: cần secret LEGACY_STAFF_EMAIL / LEGACY_STAFF_PASSWORD (tài khoản web cũ) trên Supabase và chạy migration 0042.</small>'}
      <small data-progress></small></div>
    <button type="button" class="btn primary small" data-legacy-run${st.configured ? '' : ' disabled'}>${legacyRunning ? 'Đang chuyển…' : 'Chuyển ảnh từ web cũ'}</button>`;
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-legacy-run]'); if (!b || legacyRunning) return;
  legacyRunning = true; b.disabled = true; b.textContent = 'Đang chuyển…';
  const progress = () => document.querySelector('#legacy-images [data-progress]');
  let after = '', moved = 0, failed = [], legacySession = null, pauses = 0;
  const memberId = state.user?.id;
  try {
    for (;;) {
      const r = await api('/catalog/legacy-images/migrate', 'POST', { limit: 20, after, legacySession });
      moved += r.migrated; failed = failed.concat(r.failed); after = r.next || after;
      legacySession = r.legacySession || null;
      const p = progress(); if (p) p.textContent = `Đã chuyển ${fmtNum(moved)} ảnh · còn ${fmtNum(r.remaining)}${failed.length ? ` · ${failed.length} ảnh lỗi` : ''}`;
      if (r.paused) {
        if (++pauses > 3) throw new Error('Web cũ vẫn giới hạn đăng nhập (429). Ảnh đã chuyển được giữ nguyên; thử lại sau.');
        const resumeAt = Date.now() + Math.max(1, Number(r.retryAfter) || 900) * 1000;
        while (Date.now() < resumeAt) {
          if (state.user?.id !== memberId) return;
          const waiting = progress(); if (waiting) waiting.textContent = 'Web cũ giới hạn đăng nhập (429). Tự tiếp tục sau ' + Math.ceil((resumeAt - Date.now()) / 1000) + ' giây. Đã chuyển ' + fmtNum(moved) + ' ảnh.';
          await new Promise(resolve => setTimeout(resolve, 1000));
        }
        continue;
      }
      if (state.user?.id !== memberId) return;
      if (r.finished || !r.next) break;
    }
    toast(`Đã chuyển ${fmtNum(moved)} ảnh sang kho mới.` + (failed.length ? ` ${failed.length} ảnh lỗi (vd ${failed[0].sku}: ${failed[0].error}) – giữ link cũ.` : ''), failed.length ? 'err' : 'ok');
    state.products = null; // tải lại danh mục để thấy link ảnh mới
  } catch (ex) { toast(ex.message, 'err'); }
  finally { legacyRunning = false; legacyImagesBox(); }
});
/** Popup chọn kho Sapo khi sinh đơn hàng / lập HĐKT (trial-ui/sapo-push.js). */
var sapoPushUi = null; // eslint-disable-line no-var
const sapoPush = () => sapoPushUi ||= initSapoPush({ api, esc, $ });
/** Báo kết quả đẩy Sapo (kèm cảnh báo: chưa khớp NV phụ trách Sapo, tổng tiền lệch…). */
function sapoToast(s) {
  if (!s) return;
  if (s.status === 'updating') toast(s.message || `Đã giao Claw tạo đơn Sapo ${s.code}.`);
  else toast(`${s.status === 'existing' ? 'Đã liên kết đơn Sapo có sẵn' : 'Đã tạo đơn nháp Sapo'} ${s.code}${s.location ? ` · ${s.location}` : ''}.`);
  for (const w of s.warnings || []) toast(w, 'err');
}
function productAdmin() {
  return productAdminUi ||= initProductAdmin({ api, toast, esc, money, confirmBox, compress: compressImage, isManager, canApprove, canUpdate: canUpdateProducts, canSeePrices: seesPrices, userId: () => state.user?.id, policies: () => state.policies || [], onChanged: () => { catalog.checkedAt = 0; catalog.items = null; brandsLoaded = false; loadProducts(); loadCatalogSnapshot(); if(location.hash.startsWith('#/products/'))productDetailUi?.refresh(); } });
}
$('#new-product').addEventListener('click', () => productAdmin().openCreate());
var productActionsUi = null;
function productActions() {
  return productActionsUi ||= initProductActions({ api, toast, esc, money, isManager, policy: currentPolicy, warehouses: () => state.warehouses || [], onChanged: () => { catalog.checkedAt = 0; catalog.items = null; loadProducts(); loadCatalogSnapshot(); } });
}
const PRODUCT_EXPORT_PREF = 'bn-product-export-columns-v1';
const productExportColumns = d => [
  { id: 'sku', label: 'Mã SKU', group: 'Cơ bản', width: 18, get: p => p.sku },
  { id: 'barcodes', label: 'Barcode', group: 'Cơ bản', width: 20, get: p => (p.barcodes || []).join(', ') },
  { id: 'name', label: 'Tên sản phẩm', group: 'Cơ bản', width: 55, get: p => p.name },
  { id: 'brand', label: 'Thương hiệu', group: 'Cơ bản', width: 18, get: p => p.brand },
  { id: 'pattern', label: 'Mẫu / phiên bản', group: 'Cơ bản', width: 20, get: p => p.pattern },
  { id: 'unit', label: 'Đơn vị tính', group: 'Cơ bản', width: 14, get: p => p.unit },
  { id: 'sapoProductId', label: 'Sapo Product ID', group: 'Sapo', width: 18, get: p => p.sapoProductId },
  { id: 'taxBasis', label: 'Loại giá / thuế', group: 'Thuế', width: 22, get: p => p.taxBasis },
  { id: 'taxIn', label: 'Thuế đầu vào (%)', group: 'Thuế', width: 16, get: p => p.taxIn },
  { id: 'taxOut', label: 'Thuế đầu ra (%)', group: 'Thuế', width: 16, get: p => p.taxOut },
  { id: 'perCarton', label: 'Số lượng / thùng', group: 'Quy cách', width: 18, get: p => p.perCarton },
  { id: 'cartonWeight', label: 'Kg / thùng', group: 'Quy cách', width: 14, get: p => p.cartonWeight },
  { id: 'cartonLength', label: 'Dài thùng (cm)', group: 'Quy cách', width: 16, get: p => p.cartonLength },
  { id: 'cartonWidth', label: 'Rộng thùng (cm)', group: 'Quy cách', width: 16, get: p => p.cartonWidth },
  { id: 'cartonHeight', label: 'Cao thùng (cm)', group: 'Quy cách', width: 16, get: p => p.cartonHeight },
  { id: 'imageUrl', label: 'Link hình ảnh', group: 'Khác', width: 45, get: p => p.imageUrl },
  { id: 'stockUpdatedAt', label: 'Cập nhật tồn lúc', group: 'Tồn kho', width: 22, get: p => p.stockUpdatedAt },
  ...(d.priced ? d.policies.map(x => ({ id: 'price:' + x.id, label: x.name, group: 'Bảng giá', width: 18, get: p => p.prices?.[x.id] ?? null })) : []),
  ...d.warehouses.map(x => ({ id: 'stock:' + x.id, label: 'Tồn · ' + x.name, group: 'Tồn kho', width: 18, get: p => p.stock?.[x.id] ?? 0 })),
  { id: 'stock:total', label: 'Tổng tồn', group: 'Tồn kho', width: 14, get: p => Object.values(p.stock || {}).reduce((a, v) => a + (Number(v) || 0), 0) },
];
async function openProductExport() {
  const dlg = document.createElement('dialog'); dlg.className = 'modal';
  const defaults = ['sku', 'barcodes', 'name', 'brand', 'unit', 'stock:total'];
  let saved = defaults; try { saved = JSON.parse(localStorage.getItem(PRODUCT_EXPORT_PREF)) || defaults; } catch { /* mặc định */ }
  const known = [
    ['sku', 'Mã SKU', 'Cơ bản'], ['barcodes', 'Barcode', 'Cơ bản'], ['name', 'Tên sản phẩm', 'Cơ bản'], ['brand', 'Thương hiệu', 'Cơ bản'],
    ['pattern', 'Mẫu / phiên bản', 'Cơ bản'], ['unit', 'Đơn vị tính', 'Cơ bản'], ['sapoProductId', 'Sapo Product ID', 'Sapo'],
    ['taxBasis', 'Loại giá / thuế', 'Thuế'], ['taxIn', 'Thuế đầu vào (%)', 'Thuế'], ['taxOut', 'Thuế đầu ra (%)', 'Thuế'],
    ['perCarton', 'Số lượng / thùng', 'Quy cách'], ['cartonWeight', 'Kg / thùng', 'Quy cách'], ['cartonLength', 'Dài thùng', 'Quy cách'],
    ['cartonWidth', 'Rộng thùng', 'Quy cách'], ['cartonHeight', 'Cao thùng', 'Quy cách'], ['imageUrl', 'Link hình ảnh', 'Khác'],
    ['stockUpdatedAt', 'Cập nhật tồn lúc', 'Tồn kho'],
    ...((seesPrices() ? state.policies : []) || []).map(x => ['price:' + x.id, x.name, 'Bảng giá']),
    ...(state.warehouses || []).map(x => ['stock:' + x.id, 'Tồn · ' + x.name, 'Tồn kho']), ['stock:total', 'Tổng tồn', 'Tồn kho'],
  ];
  const grouped = Map.groupBy ? Map.groupBy(known, x => x[2]) : known.reduce((m, x) => (m.set(x[2], [...(m.get(x[2]) || []), x]), m), new Map());
  dlg.innerHTML = `<form method="dialog"><div class="modal-head"><div><span class="eyebrow">Sản phẩm</span><h2>Xuất danh sách Excel</h2></div><button class="icon-btn" value="cancel" aria-label="Đóng">×</button></div>
    <div class="modal-body"><div class="form-grid cols-2"><label>Phạm vi<select data-scope><option value="filter">Kết quả đang lọc (${fmtNum(state.productTotal || 0)})</option><option value="all">Toàn bộ danh mục</option>${state.selected.size ? `<option value="selected">${fmtNum(state.selected.size)} sản phẩm đã chọn</option>` : ''}</select></label></div>
    <p class="muted small" data-export-scope-note></p>
    <div class="toolbar"><button type="button" class="btn ghost small" data-all>Chọn tất cả</button><button type="button" class="btn ghost small" data-none>Bỏ chọn</button><button type="button" class="btn ghost small" data-default>Mặc định</button></div>
    <div class="export-columns">${[...grouped].map(([g, xs]) => `<fieldset><legend>${esc(g)}</legend>${xs.map(x => `<label><input type="checkbox" value="${esc(x[0])}" ${saved.includes(x[0]) ? 'checked' : ''}> ${esc(x[1])}</label>`).join('')}</fieldset>`).join('')}</div>
    <p class="error" data-error></p></div><div class="modal-foot"><button class="btn secondary" value="cancel">Huỷ</button><button type="button" class="btn primary" data-export>Xuất Excel</button></div></form>`;
  document.body.append(dlg); const boxes = () => [...dlg.querySelectorAll('input[type=checkbox]')];
  const scopeNote = () => {const scope=dlg.querySelector('[data-scope]').value;dlg.querySelector('[data-export-scope-note]').textContent=scope==='filter'?'Xuất toàn bộ kết quả đang lọc, gồm các trang sau. Thương hiệu: '+(state.productBrands?.length?state.productBrands.join(' · '):'Mọi thương hiệu')+'.':scope==='all'?'Xuất toàn bộ danh mục được phép xem, không áp dụng bộ lọc trên trang.':'Chỉ xuất các mã đã chọn; không áp dụng bộ lọc thương hiệu hiện tại.';};
  dlg.querySelector('[data-scope]').addEventListener('change',scopeNote);scopeNote();
  dlg.querySelector('[data-all]').onclick = () => boxes().forEach(x => x.checked = true);
  dlg.querySelector('[data-none]').onclick = () => boxes().forEach(x => x.checked = false);
  dlg.querySelector('[data-default]').onclick = () => boxes().forEach(x => x.checked = defaults.includes(x.value));
  dlg.addEventListener('close', () => dlg.remove(), { once: true });
  dlg.querySelector('[data-export]').onclick = async e => {
    const ids = boxes().filter(x => x.checked).map(x => x.value), err = dlg.querySelector('[data-error]');
    if (!ids.length) { err.textContent = 'Chọn ít nhất một cột.'; return; }
    const b = e.currentTarget; b.disabled = true; b.textContent = 'Đang tạo file…';
    try {
      const scope = dlg.querySelector('[data-scope]').value, params = new URLSearchParams();
      if (scope === 'selected') params.set('skus', [...state.selected.keys()].join(','));
      else if (scope === 'filter') for (const [key, value] of productFilterParams()) params.append(key, value);
      const d = await api('/products-export?' + params), cols = productExportColumns(d).filter(x => ids.includes(x.id));
      localStorage.setItem(PRODUCT_EXPORT_PREF, JSON.stringify(ids));
      await downloadExcel('danh-sach-san-pham', [{ name: 'Sản phẩm', header: cols.map(x => x.label), rows: d.products.map(p => cols.map(x => x.get(p))), widths: cols.map(x => x.width), autoFilter: true }]);
      dlg.close(); toast(`Đã xuất ${fmtNum(d.products.length)} sản phẩm.`);
    } catch (ex) { err.textContent = ex.message; b.disabled = false; b.textContent = 'Xuất Excel'; }
  };
  dlg.showModal();
}
$('#product-export').addEventListener('click', openProductExport);
$('#view-products').addEventListener('click', e => {
  const action = e.target.closest('[data-product-action]')?.dataset.productAction;
  if(action === 'prices' || action === 'price-template')openPriceImport({api,esc,templateOnly:action==='price-template',onChanged:()=>{catalog.checkedAt=0;catalog.items=null;loadProducts();loadCatalogSnapshot();}}).catch(ex=>toast(ex.message,'err'));
  else if (action === 'value' || action === 'audit') productActions().report(action);
  else if (action === 'sapo-stock') openSapoStockImport({ api, isManager, toast, onChanged: () => { catalog.checkedAt = 0; catalog.items = null; loadProducts(); loadCatalogSnapshot(); } }).catch(ex => toast(ex.message, 'err'));
  else if (action === 'stock' || action === 'packing') productActions().openImport(action).catch(ex => toast(ex.message, 'err'));
});
/** Tô đậm từ khoá đang tìm (không dấu, không phân biệt hoa thường) – chuỗi đã escape. */
const markWords = (text, q) => {
  const t = String(text ?? ''), ranges = q ? matchRanges(t, q) : [];
  let out = '', i = 0;
  for (const [a, b] of ranges) { out += esc(t.slice(i, a)) + '<mark>' + esc(t.slice(a, b)) + '</mark>'; i = b; }
  return out + esc(t.slice(i));
};
function renderProducts() {
  const tbody = $('#product-list');
  if (!state.products) { tbody.innerHTML = skeleton(10); $('#product-empty').hidden = true; return; }
  const list = state.products, filtered = state.productQuery || state.productBrand || state.productMinStock !== '';
  const warehouse = state.warehouses.find(w => w.id === state.productWarehouse);
  $('#product-stock-head').textContent = warehouse ? `Tồn · ${warehouse.name}` : 'Tồn kho';
  $('#product-stock-head').title = warehouse ? 'Tồn của kho đang chọn' : 'Tồn khả dụng: tổng kho thực trừ số đang tạm giữ';
  $('#product-count').textContent = state.productTotal ? `${state.productTotal.toLocaleString('vi-VN')} sản phẩm` : '';
  tbody.innerHTML = list.map(p => {
    const price = productPrice(p), stock = state.productMinStock !== '' && p.filteredStock !== undefined ? Number(p.filteredStock) : warehouse ? (Number(p.stock?.[warehouse.id]) || 0) : availableStock(p), sel = state.selected.has(p.sku);
    // Giữ báo giá hiện chưa gắn theo kho: không trừ toàn bộ số treo vào từng kho riêng.
    const held = state.holdsLoaded ? heldQty(p.sku) : null;
    const stockHint = warehouse ? `${warehouse.name}: ${fmtNum(stock)}` : stockDetail(p);
    return `<tr class="product-compact-row">
      <td class="check-cell product-select-cell"><input type="checkbox" data-select="${esc(p.sku)}" ${sel ? 'checked' : ''} aria-label="Chọn ${esc(p.name)}"></td>
      <td class="first product-identity-cell"><button type="button" class="prod-cell prod-open" data-product-card="${esc(p.sku)}" data-name="${esc(p.name)}" title="Xem tồn kho và lịch sử sản phẩm">${thumb(p)}<span><span class="strong">${markWords(p.name, state.productQuery)}</span><small>${markWords(p.sku, state.productQuery)}${p.pattern ? ' · ' + esc(p.pattern) : ''}</small></span></button></td>
      <td class="product-brand-cell" data-label="Thương hiệu">${esc(p.brand) || '—'}</td>
      <td class="product-unit-cell" data-label="ĐVT">${esc(p.unit) || '—'}</td>
      <td class="right num product-price-cell" data-label="Giá">${!seesPrices() ? '<span class="muted">—</span>' : price === null ? '<span class="muted">Chưa có giá</span>' : money(price)}</td>
      <td class="right num product-stock-cell ${stock <= 0 ? 'stock-out' : stock < 10 ? 'stock-low' : ''}" data-label="Tồn" title="${esc(stockHint)}">${fmtNum(stock)}</td>
      <td class="right num product-held-cell" data-label="Đang tạm giữ" title="Tổng số đang giữ trên tất cả kho; báo giá có thể chưa phân kho">${stockText(held)}</td>
      <td class="right num product-incoming-cell" data-label="Hàng đang về">${incomingCell(p)}</td>
      <td class="right num product-supplier-cell" data-label="Tồn NCC">${hasSupplierStock(p) ? stockText(kindStock(p, 'supplier')) : '<span class="muted">—</span>'}</td>
      <td class="actions-cell product-actions-cell"><div class="row-actions">${canUpdateProducts() ? `<button type="button" class="btn secondary small" data-mobile-inline data-update-product="${esc(p.sku)}">Cập nhật</button>` : ''}${isManager() ? `<button type="button" class="btn ghost small danger-text" data-mobile-inline data-mobile-confirmation-page aria-label="Xoá khỏi danh mục ${esc(p.sku)}" data-remove-product="${esc(p.sku)}">Xoá</button>` : ''}${can('page.quotes') ? `<button type="button" class="btn primary small product-quote-action" data-mobile-inline data-quote-product="${esc(p.sku)}" title="Tạo báo giá với sản phẩm này">＋ Báo giá</button>` : ''}</div></td>
    </tr>`;
  }).join('');
  $('#product-empty').hidden = list.length > 0;
  $('#product-empty-title').textContent = filtered ? 'Không tìm thấy sản phẩm' : 'Chưa có dữ liệu sản phẩm';
  $('#product-empty-text').textContent = filtered ? 'Thử từ khoá khác hoặc bỏ lọc thương hiệu.' : 'Danh mục sẽ hiện ở đây sau khi nhập dữ liệu từ web cũ.';
  $('#product-table').hidden = list.length === 0;
  productPager?.render(state.productTotal);
  renderSelection();
}
function renderSelection() {
  const n = state.selected.size;
  $('#product-print-labels').hidden=!seesPrices();
  const page=state.products||[],all=$('#product-select-page'),count=page.filter(p=>state.selected.has(p.sku)).length;all.checked=!!page.length&&count===page.length;all.indeterminate=count>0&&count<page.length;all.disabled=!page.length;
  $('#product-selection').hidden = n === 0;
  $('#product-selection-text').textContent = `Đã chọn ${n} sản phẩm`;
}
/** Chiết khấu theo thương hiệu của khách đang chọn trên báo giá (trang chi tiết khách hàng) – điền sẵn CK khi thêm sản phẩm. */
async function loadBrandDiscounts({ strict = false } = {}) {
  const id = editor.customerId;
  editor.brandDiscounts = null;
  if (!id) return;
  try { const { discounts } = await api(`/customers/${encodeURIComponent(id)}/discounts`); if (editor.customerId === id) editor.brandDiscounts = discounts; } catch(error) { if(strict)throw Error('Chưa lấy được chiết khấu của khách hàng. Thử lại trước khi thêm sản phẩm.'); }
}
/**
 * Dòng báo giá từ sản phẩm trong danh mục – port `catalogChoice`/`addProduct` của bản cũ:
 * VAT dòng = thuế đầu ra (không chịu thuế → 0%); bảng giá có chữ "VAT" hoặc sản phẩm "Giá đã bao gồm thuế"
 * thì quy về giá chưa thuế; Manager được điền sẵn giá vốn theo chiết khấu mua vào mặc định của thương hiệu.
 * Trả null (kèm thông báo) nếu bảng giá chưa có giá hoặc sản phẩm chịu thuế mà chưa có thuế đầu ra.
 */
function rowFromProduct(p, { allowMissingPrice = false, lookupPolicy, freshQuote = false } = {}) {
  const policy = lookupPolicy || state.policies.find(x => x.id === quotePolicy()), raw = priceOf(p, policy?.id ?? quotePolicy());
  if (raw === null && !allowMissingPrice) { toast(`${p.sku}: bảng giá "${policy?.name || ''}" chưa có giá. Chọn bảng giá khác.`, 'err'); return null; }
  if (p.taxable && !Number.isFinite(p.taxOut)) { toast(`${p.sku}: chưa có thuế đầu ra. Cập nhật thuế trên Sapo trước.`, 'err'); return null; }
  const tax = p.taxable ? p.taxOut : 0;
  const included = /VAT/i.test(policy?.name || '') || p.taxBasis === 'Giá đã bao gồm thuế';
  const price = raw === null ? '' : netPrice(raw, tax, included);
  const row = { ...blankRow(), name: p.name, sku: p.sku, unit: p.unit || '', brand: p.brand || '', pattern: p.pattern || '', price, taxRate: tax, pricePolicy: policy?.name || '', packagingDescription: PACKAGING_DEFAULT };
  if(!freshQuote && editor.base?.vatChoice===10) setRowVat(row,10);
  // CK theo thương hiệu của khách (Minh Long / Lys / Lock) – thay CK mặc định của dòng khi khách có thiết lập.
  const brandKey = brandDiscountKey(row.brand), configured = !freshQuote && brandKey && editor.brandDiscounts?.[brandKey];
  if (freshQuote) Object.assign(row, {discount:0, discountType:'percent'});
  if(typeof configured === 'number' && Number.isFinite(configured) && configured>=0 && configured<=100){
    const brandDisc = customerDiscount(row.brand,editor.brandDiscounts,row.discountType==='amount'?'amount':'percent',price===''?0:price);
    row.discount = row.discountType==='amount'&&price===''&&configured>0?'':row.discountType==='amount'?Math.round(brandDisc):brandDisc;
  }
  if (isManager()) { const d = defaultCostDiscount(p); if (d !== null) { row.purchaseDiscount = d; if(price!=='')row.costPrice = purchasePrice(price, d); } }
  if (!freshQuote && editor.base?.template === 'sale' && location.hash.startsWith('#/quotes/')) { row.discount = 0; row.discountType = 'percent'; }
  else if (savableImage(p.imageUrl)) row.image = p.imageUrl;
  for (const k of ['perCarton', 'cartonWeight', 'cartonLength', 'cartonWidth', 'cartonHeight']) if (Number(p[k]) > 0) row[k] = Number(p[k]);
  return row;
}
const rowsFromProducts = list => list.map(rowFromProduct).filter(Boolean);
let productTimer;
const reloadProducts = () => { productPager?.reset(); loadProducts(); };
$('#product-search').addEventListener('input', e => { state.productQuery = e.target.value; clearTimeout(productTimer); productTimer = setTimeout(reloadProducts, catalog.items ? 40 : 250); });
$('#product-brand').addEventListener('change', e => { state.productBrands = [...e.target.selectedOptions].map(o => o.value).filter(Boolean); state.productBrand = state.productBrands[0] || ''; reloadProducts(); });
$('#product-warehouse').addEventListener('change', e => { state.productWarehouse = e.target.value; if(state.productMinStock !== '') reloadProducts(); else renderProducts(); });
$('#product-min-stock').addEventListener('input', e => { clearTimeout(productTimer); if(!e.target.validity.valid) return; state.productMinStock = e.target.value; productTimer = setTimeout(reloadProducts, 250); });
$('#product-policy').addEventListener('change', e => { preferredPolicy = e.target.value; try { localStorage.setItem(POLICY_KEY, preferredPolicy); } catch { /* bỏ qua */ } applyCatalogMeta({}); renderProducts(); });
$('#product-list').addEventListener('change', e => {
  const box = e.target.closest('[data-select]'); if (!box) return;
  const p = state.products.find(x => x.sku === box.dataset.select);
  if(!p)return;
  if (box.checked) state.selected.set(p.sku, p); else state.selected.delete(p.sku);
  renderSelection();
});
$('#product-list').addEventListener('click', e => {
  const remove=e.target.closest('[data-remove-product]');if(remove){productAdmin().openRemove(remove.dataset.removeProduct);return;}
  const update = e.target.closest('[data-update-product]');
  if (update) { productAdmin().openEdit(update.dataset.updateProduct); return; }
  const b = e.target.closest('[data-quote-product]'); if (!b) return;
  const rows = rowsFromProducts([state.products.find(x => x.sku === b.dataset.quoteProduct)]);
  if (!rows.length) return;
  editor.pending = newQuoteData({ rows }); go('#/quotes/new');
});
$('#product-select-page').addEventListener('change',e=>{for(const p of state.products||[]){if(e.target.checked)state.selected.set(p.sku,p);else state.selected.delete(p.sku);}renderProducts();});
$('#product-print-labels').addEventListener('click',async e=>{const b=e.currentTarget;if(!seesPrices())return; b.disabled=true;try{await openPriceLabels({api,skus:[...state.selected.keys()]});}catch(error){toast(error.message,'err');}finally{b.disabled=false;}});
$('#product-clear').addEventListener('click', () => { state.selected.clear(); renderProducts(); });
$('#product-to-quote').addEventListener('click', () => {
  const rows = rowsFromProducts([...state.selected.values()]);
  if (!rows.length) return;
  editor.pending = newQuoteData({ rows });
  state.selected.clear(); renderSelection(); go('#/quotes/new');
});

// ----- Manager nhập file danh mục (JSON từ web cũ: /api/staff/catalog)
$('#catalog-file').addEventListener('change', async e => {
  const file = e.target.files?.[0]; e.target.value = '';
  if (!file) return;
  let data;
  try { data = JSON.parse(await file.text()); } catch { toast('File không phải JSON hợp lệ.', 'err'); return; }
  const n = Array.isArray(data?.products) ? data.products.length : 0;
  if (data?.format !== 'sapo-catalog-v1' || !n) { toast('Đây không phải file danh mục của web báo giá cũ (định dạng sapo-catalog-v1).', 'err'); return; }
  if (!await confirmBox(`Nhập ${n.toLocaleString('vi-VN')} sản phẩm, ${data.pricePolicies?.length || 0} bảng giá, ${data.warehouses?.length || 0} kho từ "${file.name}"? Giá và tồn kho sẽ được cập nhật theo file; sản phẩm không có trong file sẽ bị ẩn.`, { title: 'Nhập danh mục', ok: 'Nhập' })) return;
  const label = $('#catalog-import-label'); label.classList.add('busy');
  // Gửi theo lô 500 mã; lô cuối kèm replaceAll + toàn bộ mã của file để ẩn sản phẩm không còn. Lỗi giữa chừng: chọn lại file chạy lại.
  const BATCH = 500, allSkus = data.products.map(p => p?.sku).filter(x => typeof x === 'string').map(x => x.trim());
  try {
    for (let i = 0; i < n; i += BATCH) {
      const last = i + BATCH >= n;
      await api('/admin/catalog-import', 'POST', { ...data, products: data.products.slice(i, i + BATCH), ...(last ? { replaceAll: true, allSkus } : {}) });
      $('#product-count').textContent = `Đang nhập ${Math.min(i + BATCH, n).toLocaleString('vi-VN')}/${n.toLocaleString('vi-VN')}…`;
    }
    toast(`Đã nhập ${n.toLocaleString('vi-VN')} sản phẩm.`);
    brandsLoaded = false; state.selected.clear(); catalog.checkedAt = 0; loadProducts(); loadCatalogSnapshot();
  } catch (ex) { toast(ex.message + ' Chọn lại file để nhập tiếp.', 'err'); loadProducts(); }
  finally { label.classList.remove('busy'); }
});

// ----- tìm sản phẩm ngay trong dòng báo giá (gõ tên hoặc mã SKU)
const pSuggest = $('#product-suggest');
let pTimer, pReq = 0, pItems = [], pIndex = -1, pInput = null;
function hideProductSuggest() { pSuggest.hidden = true; pItems = []; pIndex = -1; }
function placeProductSuggest() {
  if (!pInput) return;
  const r = pInput.getBoundingClientRect();
  // position: fixed → toạ độ theo màn hình (đúng cả khi trang cuộn hay chỉ vùng nội dung cuộn trên điện thoại).
  pSuggest.style.left = Math.max(8, Math.min(r.left, innerWidth - pSuggest.offsetWidth - 8)) + 'px';
  pSuggest.style.top = r.bottom + 4 + 'px';
}
function searchProducts(input) {
  pInput = input; clearTimeout(pTimer);
  const q = input.value.trim();
  if (q.length < 2) { hideProductSuggest(); return; }
  pTimer = setTimeout(async () => {
    const req = ++pReq;
    let found;
    if (catalog.items) found = (searchCatalog(catalog.items, { q }) || []).slice(0, 8); // danh mục đã tải sẵn: lọc ngay
    else {
      let d;
      try { d = await api(`/products?limit=8&q=${encodeURIComponent(q)}`); } catch { return; }
      applyCatalogMeta(d); found = d.products;
    }
    if (req !== pReq || document.activeElement !== input) return;
    pItems = found; pIndex = pItems.length ? 0 : -1;
    if (!pItems.length) { hideProductSuggest(); return; }
    pSuggest.innerHTML = pItems.map((p, i) => {
      const price = priceOf(p, quotePolicy());
      return `<li role="option" data-i="${i}" aria-selected="${i === pIndex}"><span class="prod-opt">${thumb(p)}<span class="prod-text"><b>${esc(p.name)}</b><small>${esc([p.sku, p.brand, p.unit].filter(Boolean).join(' · '))} · tồn ${fmtNum(availableStock(p))}</small></span><span class="price">${price === null ? '' : money(price)}</span></span></li>`;
    }).join('');
    pSuggest.hidden = false; placeProductSuggest();
  }, catalog.items ? 30 : 200);
}
function pickProduct(p) {
  const tr = pInput?.closest('tr'); if (!tr) return;
  const i = Number(tr.dataset.i), old = editor.rows[i], row = rowFromProduct(p);
  if (!row) return;
  editor.rows[i] = { ...row, id: old.id, qty: old.qty || 1, discount: old.discount, discountType: old.discountType, printFee: old.printFee };
  hideProductSuggest(); markDirty(); renderLines();
  $(`#line-list tr[data-i="${i}"] [data-k="qty"]`)?.focus();
}
$('#line-list').addEventListener('input', e => { if (e.target.matches('[data-k="name"], [data-k="sku"]')) searchProducts(e.target); });
$('#line-list').addEventListener('focusout', e => { if (e.target === pInput) setTimeout(hideProductSuggest, 150); });
$('#line-list').addEventListener('keydown', e => {
  if (pSuggest.hidden || e.target !== pInput) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault(); e.stopImmediatePropagation();
    pIndex = (pIndex + (e.key === 'ArrowDown' ? 1 : -1) + pItems.length) % pItems.length;
    $$('li', pSuggest).forEach((li, i) => li.setAttribute('aria-selected', String(i === pIndex)));
  } else if (e.key === 'Enter' && pItems[pIndex]) { e.preventDefault(); e.stopImmediatePropagation(); pickProduct(pItems[pIndex]); }
  else if (e.key === 'Escape') hideProductSuggest();
}, true);
pSuggest.addEventListener('mousedown', e => { const li = e.target.closest('li[data-i]'); if (li) { e.preventDefault(); pickProduct(pItems[li.dataset.i]); } });
addEventListener('resize', () => { if (!pSuggest.hidden) placeProductSuggest(); });
addEventListener('scroll', () => { if (!pSuggest.hidden) placeProductSuggest(); }, true); // cuộn bất kỳ vùng nào: ô gợi ý đi theo ô nhập

// ----- chọn sản phẩm từ danh mục ngay trong báo giá
let pickerReq = 0, pickerItems = [], pickerTotal = 0, pickerAdded = 0, pickerTimer;
let pickerDetailsExpanded = false;
const pickerRowState = new Map(); // Local inputs only; cleared for every dialog session.
/** Chỉ hàng Lock&Lock có kho NCC (tồn bên nhà cung cấp); hãng khác ẩn cho gọn. */
const hasSupplierStock = p => brandDiscountKey(p?.brand || p?.name) === 'lock'; // chưa có nhãn hiệu trên Sapo thì nhận theo tên
const kindStock = (p, kind) => { const ws = state.warehouses.filter(w => w.kind === kind && p.stock?.[w.id] !== undefined); return ws.length ? ws.reduce((t, w) => t + Number(p.stock[w.id] || 0), 0) : null; };
const stockText = v => v === null ? '—' : fmtNum(v);
/** Ô "Hàng chờ về": có số > 0 thì bấm được → hộp các đơn mua NCC đang về của mã (số đơn, NCC, ngày hẹn). */
const incomingCell = p => { const v = kindStock(p, 'incoming'); return v > 0 ? `<button type="button" class="link-btn" data-incoming-sku="${esc(p.sku)}" title="Xem các đơn mua NCC đang về">${fmtNum(v)}</button>` : stockText(v); };
document.addEventListener('click', e => { const b = e.target.closest('[data-incoming-sku]'); if (b) { e.preventDefault(); showIncoming(b.dataset.incomingSku); } });
async function showIncoming(sku) {
  const dlg = document.createElement('dialog'); dlg.className = 'modal incoming-dialog';
  dlg.innerHTML = `<div class="modal-head"><div><span class="eyebrow">Hàng chờ về</span><h2>${esc(sku)}</h2></div><button type="button" class="icon-btn" data-x aria-label="Đóng">×</button></div>
    <div class="modal-body"><p class="muted">Đang tải…</p></div><div class="modal-foot"><button type="button" class="btn secondary" data-x>Đóng</button></div>`;
  document.body.append(dlg);
  const close = () => { dlg.close(); dlg.remove(); };
  // Bấm mở đơn mua: đóng luôn các hộp đang mở (Kiểm tồn…) để thấy trang đơn mua.
  dlg.addEventListener('click', e => { if (e.target.closest('[data-x]')) close(); else if (e.target.closest('a')) { close(); $$('dialog[open]').forEach(d => d.close()); } });
  dlg.addEventListener('cancel', close); dlg.showModal();
  const body = dlg.querySelector('.modal-body');
  try {
    const p = (await api('/inventory/lookup?q=' + encodeURIComponent(sku))).products.find(x => x.sku.toLowerCase() === sku.toLowerCase());
    const orders = p?.incoming?.orders || [], dmy = d => d ? d.slice(0, 10).split('-').reverse().join('/') : '';
    body.innerHTML = !orders.length ? '<p class="muted">Không còn đơn mua NCC nào đang về cho mã này.</p>'
      : `<p class="small muted">${esc(p.name)} · tổng đang về <b>${fmtNum(p.incoming.qty)}</b></p>
        <div class="table-wrap"><table class="data-table"><thead><tr><th>Đơn mua</th><th>NCC</th><th>Ngày hẹn về</th><th class="right">Còn về</th></tr></thead><tbody>
        ${orders.map(o => `<tr><td>${o.orderId&&can('page.purchases') ? `<a href="#/purchases/${esc(encodeURIComponent(o.orderId))}">${esc(o.ticketNumber)}</a>` : esc(o.ticketNumber||'Hàng đang về')}${o.internalNo ? `<small>Số NCC ${esc(o.internalNo)}</small>` : ''}</td>
          <td>${esc(o.supplierName || '—')}</td><td>${o.arrivalDate ? esc(dmy(o.arrivalDate)) : '<span class="muted">Chưa hẹn</span>'}</td><td class="right">${fmtNum(o.qty)}</td></tr>`).join('')}
        </tbody></table></div>`;
  } catch (ex) { body.innerHTML = `<p class="error">${esc(ex.message)}</p>`; }
}
/** Bộ lọc giống "Tìm nhanh sản phẩm" của web cũ: phạm vi theo loại báo giá, nhóm, khoảng giá theo chính sách đang chọn. */
function pickerQuery(offset) {
  const v = id => $(id).value.trim(), params = new URLSearchParams({ limit: '20', offset: String(offset), q: v('#picker-search'), policy: quotePolicy() });
  if (!$('#picker-all').checked) params.set('scope', editor.type === 'VIGIFTS' ? 'other' : 'minhlong');
  if (v('#picker-group')) params.set('group', v('#picker-group'));
  if (v('#picker-min')) params.set('min', v('#picker-min'));
  if (v('#picker-max')) params.set('max', v('#picker-max'));
  return params;
}
function pickerPolicyOptions() {
  $('#picker-policy').innerHTML = quotePolicies().map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
  $('#picker-policy').value = quotePolicy();
}
// ----- Danh mục tải sẵn về trình duyệt (như web cũ): gõ là lọc ngay, không phải hỏi máy chủ mỗi lần.
const IDB = { db: 'bn-catalog', store: 'snapshot', key: 'current' };
function idb(mode, fn) {
  return new Promise((resolve, reject) => {
    try {
      const open = indexedDB.open(IDB.db, 1);
      open.onupgradeneeded = () => open.result.createObjectStore(IDB.store);
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const tx = open.result.transaction(IDB.store, mode), req = fn(tx.objectStore(IDB.store));
        tx.oncomplete = () => { open.result.close(); resolve(req?.result); };
        tx.onerror = () => { open.result.close(); reject(tx.error); };
      };
    } catch (e) { reject(e); }
  });
}
function useSnapshot(snap) {
  catalog.raw = snap; catalog.version = snap.version; catalog.observedAt = snap.observedAt; catalog.items = hydrateSnapshot(snap);
  applyCatalogMeta({ policies: snap.policies, warehouses: snap.warehouses });
}
/** Bản chụp + phần tồn kho mới (GET /catalog-snapshot trả `stockOnly`): thay cột tồn (cuối mỗi dòng) và thời điểm tồn của từng mã. */
function mergeSnapshotStock(raw, delta) {
  const stock = new Map(delta.stock.map(([sku, qty, at]) => [sku, [qty, at]])), empty = raw.warehouses.map(() => null), at = raw.columns.indexOf('stockUpdatedAt');
  return { ...raw, version: delta.version, observedAt: delta.observedAt, products: raw.products.map(row => {
    const s = stock.get(row[0]), next = [...row]; next[next.length - 1] = s ? s[0] : empty; next[at] = s ? s[1] : null; return next;
  }) };
}
/** Lấy bản chụp danh mục: bộ nhớ → IndexedDB (mở trang là có) → máy chủ (chỉ tải lại khi Sapo có thay đổi). */
function loadCatalogSnapshot({ maxAgeMs = 120000 } = {}) {
  if (catalog.loading) return catalog.loading;
  if (catalog.items && Date.now() - catalog.checkedAt < maxAgeMs) return Promise.resolve(catalog.items);
  catalog.loading = (async () => {
    if (!catalog.items) { try { const saved = await idb('readonly', st => st.get(IDB.key)); if (saved?.version) useSnapshot(saved); } catch { /* trình duyệt chặn IndexedDB */ } }
    try {
      let d = await fetchCatalogSnapshot(api,catalog.version);
      // Chỉ tồn kho đổi: ghép tồn mới vào bản đang có (không tải lại ~3 MB danh mục). Thiếu bản gốc thì tải đủ.
      if (d.stockOnly) d = catalog.raw ? mergeSnapshotStock(catalog.raw, d) : await fetchCatalogSnapshot(api);
      catalog.checkedAt = Date.now();
      if (!d.unchanged) {
        useSnapshot(d);
        idb('readwrite', st => st.put(d, IDB.key)).catch(() => {});
        if ($('#picker-dialog').open) loadPicker(); // đang mở hộp tìm thì cập nhật kết quả theo dữ liệu mới
        if (state.products && location.hash.startsWith('#/products')) loadProducts(); // trang Sản phẩm: lọc lại trên dữ liệu mới
      }
    } catch { /* lỗi mạng: dùng bản đang có, hoặc tìm qua máy chủ */ }
    return catalog.items;
  })().finally(() => { catalog.loading = null; });
  return catalog.loading;
}
let pickerShown = 20;
function pickerOptions() {
  const v = id => $(id).value.trim();
  return { q: v('#picker-search'), group: v('#picker-group'), policy: quotePolicy(), min: v('#picker-min'), max: v('#picker-max'),
    scope: $('#picker-all').checked ? '' : editor.type === 'VIGIFTS' ? 'other' : 'minhlong' };
}
async function loadPicker(more = false) {
  if(!$('#picker-dialog').open)return;
  if(!more)delete $('#picker-list').dataset.loading;
  const generation=pickerGeneration,sequence=editorLoadSequence;
  const current=()=>generation===pickerGeneration&&sequence===editorLoadSequence&&$('#picker-dialog').open&&req===pickerReq;
  const req = ++pickerReq, offset = more ? pickerItems.length : 0;
  const min = $('#picker-min').value, max = $('#picker-max').value;
  if ((min !== '' && Number(min) < 0) || (max !== '' && Number(max) < 0) || (min !== '' && max !== '' && Number(min) > Number(max))) {
    $('#picker-status').textContent = 'Giá từ phải nhỏ hơn hoặc bằng giá đến, và không được âm.'; $('#picker-list').innerHTML = ''; $('#picker-more-row').hidden = true; return;
  }
  if (catalog.items) { // lọc ngay trên máy
    pickerShown = more ? pickerShown + 20 : 20;
    const found = searchCatalog(catalog.items, pickerOptions()) || [];
    pickerItems = found.slice(0, pickerShown); pickerTotal = found.length;
    $('#picker-list').removeAttribute('aria-busy');
    renderPicker(catalog.observedAt, min, max);
    return;
  }
  if (!more) {
    // Bộ lọc/loại báo giá đổi: ẩn kết quả cũ cho tới khi có kết quả mới.
    pickerItems = []; $('#picker-list').innerHTML = ''; $('#picker-empty').hidden = true; $('#picker-more-row').hidden = true;
    $('#picker-status').textContent = 'Đang lọc sản phẩm…'; $('#picker-list').setAttribute('aria-busy', 'true');
  }
  let d;
  try { d = await api('/products?' + pickerQuery(offset)); }
  catch (e) { if (current()) { $('#picker-status').textContent = ''; $('#picker-empty').textContent = e.message; $('#picker-empty').hidden = false; } return; }
  if (!current() || catalog.items) return;
  $('#picker-list').removeAttribute('aria-busy');
  applyCatalogMeta(d);
  pickerItems = more ? [...pickerItems, ...d.products] : d.products; pickerTotal = d.total;
  renderPicker(d.observedAt, min, max);
}
/** Existing reservation rules, split into physical/held/sellable columns for this quote. */
function pickerStockColumns(p) {
  const byKind = kind => state.warehouses.some(w => w.kind === kind && p.stock?.[w.id] != null && Number.isFinite(Number(p.stock[w.id]))) ? kindStock(p, kind) : null;
  const physical = byKind('stock'), held = state.holdsLoaded ? heldQty(p.sku) : null;
  const mine = state.holdsLoaded ? (state.holds.get(p.sku) || []).filter(h => h.quoteId === (editor.id || '')).reduce((n, h) => n + h.qty, 0) : null;
  return { physical, held, mine, sellable: physical !== null && state.holdsLoaded ? availableStock(p, editor.id || '') : null,
    incoming: byKind('incoming'), supplier: hasSupplierStock(p) ? byKind('supplier') : null };
}
function renderPicker(observedAt, min, max) {
  if (!$('#picker-policy').options.length) pickerPolicyOptions();
  $('#picker-snapshot').textContent = observedAt ? `Tồn kho chụp lúc ${new Date(observedAt).toLocaleString('vi-VN')} · Đơn giá báo giá chưa VAT.` : 'Đơn giá báo giá chưa VAT.';
  if (state.holdsLoaded && editor.id && pickerItems.some(p => (state.holds.get(p.sku) || []).some(h => h.quoteId === editor.id && h.qty > 0))) $('#picker-snapshot').textContent += ' Có thể bán gồm phần báo giá này đang giữ.';
  // Background stock refresh / pagination must preserve quantities and open details.
  const inQuote = new Set(editor.rows.map(r => r.sku).filter(Boolean));
  const policy = state.policies.find(x => x.id === quotePolicy());
  $('#picker-list').innerHTML = pickerItems.map((p, i) => {
    const view = pickerRowState.get(p.sku), expanded = pickerDetailsExpanded, has = inQuote.has(p.sku), quantities = pickerStockColumns(p);
    return `<li data-i="${i}" data-sku="${esc(p.sku)}" class="picker-product ${has ? 'added' : ''} ${expanded ? 'is-expanded' : ''}">
      <span class="picker-product-name" title="${esc(p.name)}">${esc(p.name)}</span>
      <span class="picker-stock-summary">
      <span class="picker-stock" data-stock-label="Tồn" title="Tồn kho thực tế: ${stockText(quantities.physical)}" aria-label="Tồn kho ${stockText(quantities.physical)}">${stockText(quantities.physical)}</span>
      <span class="picker-held" data-stock-label="Tạm giữ" title="Tổng đang tạm giữ: ${stockText(quantities.held)}${quantities.mine ? `; báo giá này đang giữ ${fmtNum(quantities.mine)}, vẫn dùng được cho báo giá này` : ''}" aria-label="Tạm giữ ${stockText(quantities.held)}">${stockText(quantities.held)}</span>
      <span data-stock-label="Khả dụng" class="picker-sellable ${quantities.sellable !== null && quantities.sellable <= 0 ? 'danger-text' : ''}" title="Có thể bán: ${stockText(quantities.sellable)} cho báo giá này; không trừ phần chính báo giá này đang giữ" aria-label="Có thể bán ${stockText(quantities.sellable)}">${stockText(quantities.sellable)}</span>
      <span class="picker-incoming" data-stock-label="Đang về" title="Hàng đang về: ${stockText(quantities.incoming)}" aria-label="Đang về ${stockText(quantities.incoming)}">${quantities.incoming > 0 ? incomingCell(p) : stockText(quantities.incoming)}</span>
      <span class="picker-supplier" data-stock-label="NCC" title="Tồn kho nhà cung cấp: ${stockText(quantities.supplier)}" aria-label="Kho NCC ${stockText(quantities.supplier)}">${stockText(quantities.supplier)}</span>
      </span>
      <span class="picker-product-thumbnail" aria-hidden="true">${thumb(p)}</span>
      <label class="picker-quantity"><span>Số lượng</span><input class="num-input" inputmode="decimal" value="${esc(view?.qty || '1')}" aria-label="Số lượng ${esc(p.name)}"></label>
      <button type="button" class="btn secondary small pick-add" data-add="${i}" ${has ? 'disabled title="Sản phẩm đã có trong báo giá"' : ''}>${has ? '✓ Đã có' : '＋ Thêm'}</button>
      <div id="picker-detail-${i}" class="picker-product-details" ${expanded ? '' : 'hidden'}>${expanded ? pickerProductDetails(p) : ''}</div>
    </li>`;
  }).join('');
  $('#picker-status').textContent = `${fmtNum(pickerTotal)} sản phẩm phù hợp · Giá theo chính sách "${policy?.name || ''}"${$('#picker-all').checked ? '' : editor.type === 'VIGIFTS' ? ' · Sản phẩm Vigifts' : ' · Sản phẩm Minh Long'}.`;
  $('#picker-empty').hidden = pickerItems.length > 0;
  $('#picker-empty').textContent = pickerTotal ? '' : $('#picker-search').value || $('#picker-group').value || min || max ? 'Không tìm thấy sản phẩm phù hợp. Thử bỏ bớt bộ lọc hoặc tick "Tìm trên tất cả sản phẩm".' : 'Chưa có dữ liệu sản phẩm.';
  $('#picker-more-row').hidden = pickerItems.length >= pickerTotal;
}
function pickerProductDetails(p) {
  const policy = state.policies.find(x => x.id === quotePolicy()), price = priceOf(p, quotePolicy()), quantities = pickerStockColumns(p);
  const included = /VAT/i.test(policy?.name || '') || p.taxBasis === 'Giá đã bao gồm thuế';
  const vat = p.taxable ? (Number.isFinite(p.taxOut) ? `VAT ${p.taxOut}%` : 'Chưa có thuế đầu ra') : 'Không áp dụng thuế';
  return `${thumb(p)}<div><strong>${esc(p.name)}</strong>
    <span>Mã ${esc(p.sku)} · ${esc(p.unit || '—')} · Nhãn hiệu: ${esc(p.brand || 'Chưa có trên Sapo')}</span>
    <span>Giá: ${price === null ? 'Chưa có giá' : money(price)} · ${included ? 'Đã gồm VAT' : 'Chưa VAT'} · ${vat}</span>
    <span>Tồn kho: ${stockText(quantities.physical)} · Hàng đang giữ: ${stockText(quantities.held)} · Có thể bán: ${stockText(quantities.sellable)}${quantities.mine ? ` (gồm ${fmtNum(quantities.mine)} báo giá này đang giữ)` : ''}${hasSupplierStock(p) ? ` · Tồn NCC: ${stockText(quantities.supplier)}` : ''} · Hàng chờ về: ${quantities.incoming > 0 ? incomingCell(p) : stockText(quantities.incoming)}</span>
  </div>`;
}
const reloadPicker = () => { pickerReq++;pickerItems=[];$('#picker-list').innerHTML=''; clearTimeout(pickerTimer); pickerTimer = setTimeout(() => loadPicker(), catalog.items ? 30 : 250); };
let pickerGeneration=0;
function resetPickerDialog(){
  pickerGeneration++;pickerReq++;clearTimeout(pickerTimer);clearTimeout(pickerScrollTimer);
  pickerItems=[];pickerTotal=0;pickerShown=20;pickerAdded=0;pickerRowState.clear();
  pickerDetailsExpanded = false; syncPickerDetailsToggle();
  for(const id of ['picker-search','picker-group','picker-range','picker-min','picker-max'])$('#'+id).value='';
  $('#picker-all').checked=isSaleEditor();$('#picker-list').innerHTML='';$('#picker-list').scrollTop=0;delete $('#picker-list').dataset.loading;$('#picker-list').removeAttribute('aria-busy');
  $('#picker-status').textContent='Giá lọc theo chính sách đang chọn.';$('#picker-snapshot').textContent='';$('#picker-empty').textContent='';$('#picker-empty').hidden=true;$('#picker-more-row').hidden=true;$('#picker-added').textContent='';
}
$('#picker-dialog').addEventListener('close',resetPickerDialog);
/** Thêm dòng vào báo giá; dòng trống duy nhất (mới tạo) được thay luôn. */
function addRowsToQuote(rows) {
  const blank = editor.rows.length === 1 && !editor.rows[0].name && !Number(editor.rows[0].price) && !editor.rows[0].sku;
  const base = blank ? [] : editor.rows;
  if (base.length + rows.length > 300) { toast('Báo giá tối đa 300 dòng.', 'err'); return false; }
  editor.rows = [...base, ...rows]; markDirty(); renderLines(); return true;
}
$('#pick-products').addEventListener('click', () => {
  resetPickerDialog();const generation=pickerGeneration;
  pickerAdded = 0; $('#picker-added').textContent = '';
  pickerPolicyOptions();
  $('#picker-filters').hidden = true;
  $('#picker-filter-toggle').textContent = 'Xem bộ lọc ▾';
  $('#picker-filter-toggle').setAttribute('aria-expanded', 'false');
  $('#picker-dialog').showModal(); $('#picker-search').focus(); loadHolds().then(()=>{if(generation===pickerGeneration&&$('#picker-dialog').open)loadPicker();});
  loadCatalogSnapshot(); // kiểm tra nền: Sapo có dữ liệu mới thì cập nhật kết quả
});
$('#picker-search').addEventListener('input', reloadPicker);
$('#picker-filter-toggle').addEventListener('click', () => {
  const filters = $('#picker-filters'), show = filters.hidden;
  filters.hidden = !show;
  $('#picker-filter-toggle').textContent = show ? 'Ẩn bộ lọc ▴' : 'Xem bộ lọc ▾';
  $('#picker-filter-toggle').setAttribute('aria-expanded', String(show));
});
let pickerScrollTimer;
$('#picker-list').addEventListener('scroll', () => {
  clearTimeout(pickerScrollTimer);
  pickerScrollTimer = setTimeout(() => {
    const list = $('#picker-list');
    if (list.scrollTop + list.clientHeight < list.scrollHeight - 100 || pickerItems.length >= pickerTotal || list.dataset.loading === '1') return;
    list.dataset.loading = '1';
    const generation=pickerGeneration,request=pickerReq+1;
    loadPicker(true).finally(() => { if(generation===pickerGeneration&&request===pickerReq)delete list.dataset.loading; });
  }, 80);
});
$('#picker-policy').addEventListener('change', e => {
  preferredPolicy = e.target.value; try { localStorage.setItem(POLICY_KEY, preferredPolicy); } catch { /* bỏ qua */ }
  applyCatalogMeta({}); loadPicker();
});
$('#picker-all').addEventListener('change', () => loadPicker());
$('#picker-group').addEventListener('change', () => loadPicker());
$('#picker-range').addEventListener('change', e => {
  if (e.target.value === 'custom') { $('#picker-min').focus(); return; }
  const [min = '', max = ''] = e.target.value.split(':');
  $('#picker-min').value = min; $('#picker-max').value = max; loadPicker();
});
for (const id of ['#picker-min', '#picker-max']) $(id).addEventListener('input', () => { $('#picker-range').value = 'custom'; reloadPicker(); });
$('#picker-clear').addEventListener('click', () => {
  for (const id of ['#picker-search', '#picker-group', '#picker-range', '#picker-min', '#picker-max']) $(id).value = '';
  loadPicker(); $('#picker-search').focus();
});
$('#picker-more').addEventListener('click', () => loadPicker(true));
function syncPickerDetailsToggle() {
  const button = $('#picker-details-toggle');
  button.textContent = pickerDetailsExpanded ? 'Thu gọn' : 'Xem thêm';
  button.setAttribute('aria-expanded', String(pickerDetailsExpanded));
  button.setAttribute('aria-label', button.textContent + ' chi tiết tất cả sản phẩm');
}
$('#picker-details-toggle').addEventListener('click', () => {
  pickerDetailsExpanded = !pickerDetailsExpanded; syncPickerDetailsToggle();
  // Update only loaded rows in place: preserve quantities/focus and never fetch the full catalogue.
  for (const li of $('#picker-list').children) {
    const panel = li.querySelector('.picker-product-details'), p = pickerItems[li.dataset.i];
    if (!panel || !p) continue;
    if (pickerDetailsExpanded && !panel.childElementCount) panel.innerHTML = pickerProductDetails(p);
    panel.hidden = !pickerDetailsExpanded; li.classList.toggle('is-expanded', pickerDetailsExpanded);
  }
});

$('#picker-list').addEventListener('click', e => {
  const b = e.target.closest('[data-add]'); if (!b) return;
  const li = b.closest('li'), p = pickerItems[b.dataset.add];if(!p||!$('#picker-dialog').open)return;const qty = parseNum(li.querySelector('input').value);
  if (!(qty > 0)) { li.querySelector('input').classList.add('invalid'); return; }
  const row = rowFromProduct(p);
  if (!row || !addRowsToQuote([{ ...row, qty }])) return;
  pickerAdded++; li.classList.add('added'); b.textContent = '✓ Đã thêm'; b.disabled = true;
  $('#picker-added').textContent = `Đã thêm ${pickerAdded} sản phẩm vào báo giá`;
});
$('#picker-list').addEventListener('input', e => {
  if (!e.target.matches('.picker-quantity input')) return;
  const li = e.target.closest('li'), p = pickerItems[li.dataset.i];
  if (p && $('#picker-dialog').open) pickerRowState.set(p.sku, { qty: e.target.value });
});
$('#picker-list').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); e.target.closest('li').querySelector('[data-add]').click(); } });

// ---------------------------------------------------------------- khách hàng
let customerId = null, customerSaving = null;
// Phiên bản hồ sơ đang mở + bản gốc các ô lúc mở: lưu kèm phiên bản; máy chủ báo 409 nếu người khác / Sapo đã đổi hồ sơ.
let customerRevision = null, customerOpened = null, customerContactsOpened = null;
const hideCustomerConflict = () => { const box = $('#customer-conflict'); box.hidden = true; box.replaceChildren(); };
const contactsSnapshot = () => { try { return JSON.stringify(customerNewProfile.read().contacts); } catch { return null; } };
const CUSTOMER_PROFILE_FIELDS = [['name','Tên khách hàng'],['contact','Người liên hệ'],['phone','Điện thoại'],['email','Email'],['taxCode','Mã số thuế'],['customerCode','Mã khách hàng'],
  ['customerType','Loại khách'],['address','Địa chỉ'],['depositRate','Tỷ lệ đặt cọc'],['paymentTerm','Hạn thanh toán'],['paymentDays','Số ngày công nợ'],['creditLimit','Giới hạn công nợ'],['establishedDate','Ngày thành lập']];
const profileValue = v => v === null || v === undefined ? '' : String(v).trim();
const customerSnapshot = c => Object.fromEntries(CUSTOMER_PROFILE_FIELDS.map(([k]) => [k, profileValue(c?.[k])]));
/**
 * Xung đột khi lưu hồ sơ: GIỮ nội dung đang nhập, tải bản mới và gộp – ô người khác đổi mà mình không sửa thì lấy bản mới,
 * ô cả hai cùng sửa khác nhau thì liệt kê để đối chiếu (nút "Dùng bản mới" từng ô). Không tự lưu: người dùng xem rồi bấm Lưu.
 */
async function showCustomerConflict(form, isCurrent) {
  const latestFull = await api('/customers/' + encodeURIComponent(customerId) + '?refresh=1', 'GET', undefined, { fresh: true }), latest = latestFull.customer;
  if (!isCurrent()) return;
  const box = $('#customer-conflict');
  const base = customerOpened || {}, taken = [], clash = [];
  for (const [k, label] of CUSTOMER_PROFILE_FIELDS) {
    const input = form.elements.namedItem(k); if (!input) continue;
    const mine = profileValue(input.value), theirs = profileValue(latest[k]);
    if (theirs === profileValue(base[k]) || mine === theirs) continue;
    if (mine === profileValue(base[k])) { input.value = theirs; input.dispatchEvent(new Event('input', { bubbles: true })); taken.push(label); }
    else clash.push({ k, label, mine, theirs, input });
  }
  // Danh bạ người liên hệ có phiên bản riêng: người dùng chưa sửa danh bạ → nạp bản mới (giữ ô người liên hệ chính đang nhập);
  // đã sửa danh bạ → giữ nguyên và báo mở lại form để sửa danh bạ trên bản mới.
  const latestProfile = latestFull;
  let contactsNote = '';
  if (latestProfile.contactDirectoryVersion !== undefined && contactsSnapshot() !== null) {
    if (contactsSnapshot() === customerContactsOpened) {
      const main = customerFields.controls.contact.value;
      customerNewProfile.reset(state.user, false, latestProfile.contactDirectory ?? [], latestProfile.contactDirectoryVersion);
      customerFields.controls.contact.value = main; customerContactsOpened = contactsSnapshot();
    } else contactsNote = 'Danh bạ người liên hệ bạn đang sửa cũng có thể đã đổi: nếu khi lưu báo "Người liên hệ đã được cập nhật", hãy ghi lại phần danh bạ, đóng và mở lại form.';
  }
  customerRevision = latest.profileRevision ?? null; customerOpened = customerSnapshot(latest);
  customerSteps.repaint();
  box.replaceChildren();
  const p = document.createElement('p'); p.innerHTML = '<b>Hồ sơ vừa được người khác (hoặc đồng bộ Sapo) cập nhật.</b> Nội dung bạn nhập vẫn giữ nguyên.';
  box.append(p);
  if (taken.length) { const t = document.createElement('p'); t.textContent = 'Đã lấy bản mới cho các ô bạn không sửa: ' + taken.join(', ') + '.'; box.append(t); }
  if (clash.length) {
    const list = document.createElement('ul');
    for (const x of clash) {
      const li = document.createElement('li'), use = document.createElement('button');
      li.append(Object.assign(document.createElement('b'), { textContent: x.label + ': ' }), `bản mới «${x.theirs || '(trống)'}» – bạn nhập «${x.mine || '(trống)'}» `);
      use.type = 'button'; use.className = 'btn ghost small'; use.textContent = 'Dùng bản mới';
      use.addEventListener('click', () => { x.input.value = x.theirs; x.input.dispatchEvent(new Event('input', { bubbles: true })); li.remove(); customerSteps.repaint(); });
      li.append(use); list.append(li);
    }
    box.append(list);
  }
  if (contactsNote) box.append(Object.assign(document.createElement('p'), { textContent: contactsNote }));
  const end = document.createElement('p'); end.textContent = clash.length ? 'Chọn giữ phần bạn nhập hoặc "Dùng bản mới" cho từng ô, rồi bấm Lưu lại.' : 'Kiểm tra lại rồi bấm Lưu.';
  box.append(end); box.hidden = false; box.scrollIntoView?.({ block: 'nearest' });
}
/** Số báo giá của các khách trên trang đang xem (máy chủ đếm trong phạm vi người xem, so tên không dấu). */
async function loadCustomerQuoteCounts(req) {
  const names = [...new Set((state.customers || []).map(c => c.name).filter(Boolean))];
  // Không có quyền Báo giá (VD Kế toán): không đếm, cột hiện "—".
  if (!can('page.quotes')) { state.customerQuoteCounts = {}; return; }
  try {
    const d = names.length ? await api('/quotes/customer-counts?' + names.map(n => 'name=' + encodeURIComponent(n)).join('&')) : { counts: {} };
    if (req !== customerReq) return;
    state.customerQuoteCounts = d.counts; renderCustomers();
  } catch { /* cột "Báo giá" để trống */ }
}
const quoteCountOf = name => state.customerQuoteCounts?.[name];
function renderCustomers() {
  const tbody = $('#customer-list');
  if (!state.customers) { tbody.innerHTML = skeleton(10); return; }
  const list = state.customers;
  $('#customer-count').textContent = `${state.customerTotal.toLocaleString('vi-VN')} khách hàng`;
  $('#view-customers').dataset.resultCount=String(state.customerTotal);
  customerPager?.render(state.customerTotal);
  tbody.innerHTML = list.map(c => `
    <tr class="clickable" data-href="#/customers/${esc(encodeURIComponent(c.id))}">
      <td class="first"><a class="strong" href="#/customers/${esc(encodeURIComponent(c.id))}">${esc(c.name)}</a>${c.approvalStatus === 'pending' ? ' <span class="pill warn">Chờ duyệt</span>' : c.approvalStatus === 'rejected' ? ' <span class="pill danger">Bị từ chối</span>' : ''}${c.address ? `<small>${esc(c.address)}</small>` : ''}</td>
      <td data-label="Tỉnh/thành"${c.province?.name ? '' : ' class="crm-cell-empty"'}>${esc(c.province?.name)||'Chưa xác định'}</td>
      <td data-label="Liên hệ"${c.contact ? '' : ' class="crm-cell-empty"'}>${esc(c.contact) || '—'}</td>
      <td data-label="ĐT"${c.phone ? '' : ' class="crm-cell-empty"'}>${c.phone ? `<a href="tel:${esc(c.phone.replace(/[^\d+]/g, ''))}">${esc(c.phone)}</a>` : '—'}</td>
      <td data-label="Email · MST"${c.email || c.taxCode ? '' : ' class="crm-cell-empty"'}>${esc(c.email) || '—'}${c.taxCode ? `<small>MST ${esc(c.taxCode)}</small>` : ''}</td>
      <td data-label="Ngày thành lập"${c.establishedDate ? '' : ' class="crm-cell-empty"'}>${c.establishedDate ? esc(c.establishedDate.split('-').reverse().join('/')) : '—'}</td>
      <td data-label="Kỷ niệm thành lập"${c.anniversary ? '' : ' class="crm-cell-empty"'}>${c.anniversary ? `<span class="${c.anniversary.upcoming ? 'pill warn' : 'muted'}">${c.anniversary.years} năm · ${esc(c.anniversary.date.split('-').reverse().join('/'))}</span>${c.anniversary.upcoming ? `<small>${c.anniversary.daysUntil === 0 ? 'Hôm nay' : 'Còn ' + c.anniversary.daysUntil + ' ngày'} · Gợi ý liên hệ tư vấn quà tặng</small>` : ''}` : '—'}</td>
      <td data-label="Phụ trách"${c.owner || c.sharedCount ? '' : ' class="crm-cell-empty"'}>${c.owner ? esc(c.owner.name) : '<span class="muted">—</span>'}${c.sharedCount ? `<small>+${c.sharedCount} được chia sẻ</small>` : ''}</td>
      <td class="right" data-label="Báo giá">${!can('page.quotes') ? '<span class="muted">—</span>' : quoteCountOf(c.name) ?? (state.customerQuoteCounts ? 0 : '…')}</td>
      <td class="actions-cell"><div class="row-actions" data-mobile-one-inline data-mobile-actions="Thao tác khách hàng">
        ${can('page.care') && c.approvalStatus === 'approved' ? `<button type="button" class="btn ghost small" data-care-for="${esc(c.id)}" title="Ghi giao dịch cho khách này">＋ Giao dịch</button>` : ''}
        ${c.approvalStatus === 'rejected' ? `${canApprove() ? `<button class="btn primary small" data-mobile-inline data-approve-customer="${esc(c.id)}">Duyệt lại</button>` : ''}<span class="pill danger">Bị từ chối</span>`
        : c.approvalStatus === 'pending' ? `${canApprove() ? `<button class="btn primary small" data-mobile-inline data-approve-customer="${esc(c.id)}">Duyệt</button>` : ''}
        ${canApprove() || c.createdBy === state.user?.id ? `<button class="btn ghost small danger-text" data-reject-customer="${esc(c.id)}">${canApprove() ? 'Từ chối' : 'Xoá'}</button>` : '<span class="pill warn">Chờ duyệt</span>'}` : `<button class="btn ghost small" data-mobile-inline data-quote-for="${esc(c.id)}" title="Tạo báo giá cho khách này">＋ Báo giá</button>`}
        <button class="btn ghost small" data-accounts-for="${esc(c.id)}" title="Tài khoản đăng nhập trang khách hàng">Tài khoản</button>
        <button class="icon-btn" data-edit-customer="${esc(c.id)}" ${isManager() || c.owner?.id === state.user?.id ? '' : 'hidden '}title="Sửa" aria-label="Sửa ${esc(c.name)}"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z M14 6l4 4"/></svg></button>
      </div></td>
    </tr>`).join('');
  const none = !state.customerQuery && !hasCustomerListFilters($) && list.length === 0;
  $('#customer-empty').hidden = list.length > 0;
  $('#customer-empty-title').textContent = none ? 'Chưa có khách hàng' : 'Không tìm thấy khách hàng';
  $('#customer-empty-text').textContent = none ? 'Thêm khách hàng để chọn nhanh khi lập báo giá.' : 'Thử từ khoá khác hoặc xóa bộ lọc.';
  $('#customer-table').hidden = list.length === 0;
}
let customerTimer;
const reloadCustomers = () => { customerPager?.reset(); loadCustomers(); };
$('#customer-search').addEventListener('input', e => { state.customerQuery = e.target.value; clearTimeout(customerTimer); customerTimer = setTimeout(reloadCustomers, 250); });
/** Tạo báo giá mới điền sẵn thông tin khách. */
function quoteForCustomer(c) {
  editor.pending = newQuoteData({ customerId: c.id, customer: c.name, contact: c.contact || '', phone: c.phone || '', email: c.email || '', customerTaxCode: c.taxCode || '', customerAddress: c.address || '', customerCode: c.customerCode || '' });
  go('#/quotes/new');
}
$('#customer-list').addEventListener('click', e => {
  const care = e.target.closest('[data-care-for]');
  if (care) {
    const c = state.customers?.find(x => x.id === care.dataset.careFor);
    if (c && can('page.care') && c.approvalStatus === 'approved') return careView().openForm({ customer: { id: c.id, name: c.name, contact: c.contact } }, reloadCustomers);
    return;
  }
  const edit = e.target.closest('[data-edit-customer]'); if (edit) return openCustomer(edit.dataset.editCustomer);
  const accBtn = e.target.closest('[data-accounts-for]'); if (accBtn) return openAccounts(state.customers.find(x => x.id === accBtn.dataset.accountsFor));
  const qb = e.target.closest('[data-quote-for]');
  if (qb) return quoteForCustomer(state.customers.find(x => x.id === qb.dataset.quoteFor));
  const ap = e.target.closest('[data-approve-customer]'), rj = e.target.closest('[data-reject-customer]');
  if (ap || rj) return reviewCustomer(ap ? ap.dataset.approveCustomer : rj.dataset.rejectCustomer, !!ap);
  // Bấm vào dòng: mở trang chi tiết khách hàng.
  const row = e.target.closest('tr[data-href]'); if (row && !e.target.closest('a, button')) go(row.dataset.href);
});
bindCustomerListFilters($, reloadCustomers);
$('#customer-share-province').addEventListener('click',async()=>{try{await openProvinceSharing({api,esc,toast,provinces:state.customerProvinces||[],province:$('#customer-province').value,onSaved:reloadCustomers});}catch(e){toast(e.message,'err');}});
/** Người duyệt duyệt / duyệt lại khách hoặc từ chối kèm lý do (giữ hồ sơ); người tạo (không có quyền duyệt) xoá khách đang chờ duyệt. */
async function reviewCustomer(id, approve) {
  const c = state.customers?.find(x => x.id === id);
  try {
    if (approve) { await api(`/customers/${encodeURIComponent(id)}/approve`, 'POST', {}); toast('Đã duyệt khách hàng.'); }
    else if (canApprove()) {
      const reason = await reasonBox({ title: 'Từ chối khách hàng', text: `Lý do từ chối "${c?.name || 'khách hàng này'}" (người tạo sẽ thấy lý do này):`, placeholder: 'Ví dụ: sai mã số thuế, trùng khách đã có…', ok: 'Từ chối' });
      if (!reason) return;
      await api(`/customers/${encodeURIComponent(id)}/reject`, 'POST', { reason }); toast('Đã từ chối khách hàng.');
    } else {
      if (!await confirmBox(`Xoá khách hàng chờ duyệt "${c?.name || ''}"?`, { ok: 'Xoá', danger: true })) return;
      await api(`/customers/${encodeURIComponent(id)}`, 'DELETE'); toast('Đã xoá khách hàng chờ duyệt.');
      if (location.hash.startsWith('#/customers/')) go('#/customers');
    }
    await loadCustomers();
    if (location.hash.startsWith('#/customers/') && (approve || canApprove())) customerDetail().reload();
  } catch (ex) { toast(ex.message, 'err'); }
}
/** Bảng lương công ty (trial-ui/payroll.js) – Manager. */
var payrollUi = null; // eslint-disable-line no-var
const payrollBoard = () => payrollUi ||= initPayroll({ api, toast, esc, money, pill, confirmBox, userId: () => state.user?.id });
/** Trang chi tiết nhân viên (trial-ui/member-detail.js): KPI, khách, báo giá, đơn, HĐKT, giao dịch, công nợ, ngày công, lương. */
var memberUi = null; // eslint-disable-line no-var
function memberDetail() {
  return memberUi ||= initMemberDetail({ api, toast, esc, money, fmtDate, pill, payCell, confirmBox, initials, ORDER_STATUS, CONTRACT_STATUS, moneyWords,
    onEdit: async m => { if (!state.members?.some(x => x.id === m.id)) await loadMembers(); openMember(m.id); },
    onPhoto: async m => {
      const key = await uploadAvatar(m.id === state.user.id ? '/avatar' : `/admin/members/${encodeURIComponent(m.id)}/avatar`); if (!key) return false;
      if (m.id === state.user.id) { state.user.avatar = key; showOwnAvatar(key); }
      const row = state.members?.find(x => x.id === m.id); if (row) { row.avatar = key; renderMembers(); }
      toast('Đã cập nhật ảnh đại diện.'); return true;
    } });
}
/** Trang chi tiết khách hàng (trial-ui/customer-detail.js). */
var customerUi = null; // eslint-disable-line no-var
function customerDetail() {
  return customerUi ||= initCustomerDetail({ api, toast, esc, money, fmtDate, pill, payCell, confirmBox, canApprove, ORDER_STATUS, CONTRACT_STATUS, DELIVERY_STATUS,
    onEdit: c => openCustomer(c.id, c), onQuote: quoteForCustomer, onAccounts: openAccounts, onDiscount: openDiscount, onCare: (c, a, after) => careView().openForm(a ? { activity: a } : { customer: { id: c.id, name: c.name, contact: c.contact } }, after), isManager, userId: () => state.user?.id, onReview: reviewCustomer });
}
let customerOpenSeq=0, customerTaxRun=null;
function cancelCustomerLookup(){
  customerTaxRun=null;
  $('#customer-tax-fetch').disabled=false;
}
$('#customer-dialog').addEventListener('close',()=>{customerOpenSeq++;cancelCustomerLookup();});
async function openCustomer(id, known) {
  const request=++customerOpenSeq, session=token;
  try{
    // Always load the current directory before editing; a stale cached form must not replace newer contacts.
    const profile=id?await api('/customers/'+encodeURIComponent(id)+'?refresh=1'):null;
    if(request!==customerOpenSeq||session!==token)return;
    cancelCustomerLookup();customerId=id||null;customerDuplicateCheck.reset();
    $('#customer-tax-lookup').hidden=!!id;$('#customer-tax-input').value='';$('#customer-tax-status').textContent=CUSTOMER_TAX_HINT;$('#customer-tax-status').classList.remove('warn');
    const form=$('#customer-form');customerSaving=null;form.reset();$('#customer-error').textContent='';$('#save-customer').disabled=false;
    customerFields.setRequiredProfile(!id);
    const c=profile?.customer;
    customerRevision=c?.profileRevision??null;customerOpened=c?customerSnapshot(c):null;hideCustomerConflict();
    if(c)for(const k of ['name','contact','phone','email','taxCode','customerCode','customerType','address','depositRate','paymentTerm','paymentDays','creditLimit','establishedDate'])form.elements.namedItem(k).value=c[k]??'';
    customerNewProfile.reset(state.user,!id,profile?.contactDirectory??[],profile?.contactDirectoryVersion);
    customerContactsOpened=id?contactsSnapshot():null;
    customerFields.refreshAnniversary();customerTypeOptions.refresh();
    $('#customer-dialog-title').textContent=c?'Sửa khách hàng':'Thêm khách hàng';
    customerSteps.reset(!id);
    $('#customer-dialog').showModal();customerDuplicateCheck.refresh();
  }catch(ex){if(request===customerOpenSeq&&session===token)toast(ex.message,'err');}
}
const customerFields = customerFormFields({requireProfile:true,paymentDays:true,contactDirectory:true,companyLabels:true,requireCode:true});
const customerTypeOptions = bindCustomerTypeOptions({input:customerFields.controls.customerType,api});
$('#customer-fields').append(customerFields.root);
const customerNewProfile=customerCreateProfile({api,mainContact:customerFields.controls.contact});
$('#customer-new-profile').append(customerNewProfile.root);
customerFields.contactSlot.append(customerNewProfile.directory);
// Nhập theo 3 bước: Công ty → Người liên hệ → Kiểm tra và lưu (trial-ui/customer-form-steps.js).
const customerSteps=initCustomerFormSteps({dialog:$('#customer-dialog'),form:$('#customer-form'),fields:customerFields,profileRoot:$('#customer-new-profile'),taxLookup:$('#customer-tax-lookup'),note:$('#customer-required-note'),error:$('#customer-error')});
const customerDuplicateCheck = bindCustomerDuplicateCheck({
  api, root: $('#customer-fields'), exceptId: () => customerId,
  active: () => $('#customer-dialog').open,
  read: () => Object.fromEntries(['name', 'phone', 'taxCode'].map(k => [k, $('#customer-form').elements.namedItem(k).value])),
  onChoose: c => { $('#customer-dialog').close(); go('#/customers/' + encodeURIComponent(c.id)); },
});
$('#new-customer').addEventListener('click', () => openCustomer());
// Tạo nhanh khách từ MST / link trang tra cứu: máy chủ chỉ lấy số MST (kiểm tra số kiểm tra) rồi tra VietQR; điền sẵn tên, MST, địa chỉ.
// Tạo khách vẫn qua Lưu như thường (bắt buộc người liên hệ, kiểm trùng MST, khách nhân viên tạo chờ duyệt).
const CUSTOMER_TAX_HINT=$('#customer-tax-status').textContent;
for(const input of [$('#customer-tax-input'),customerFields.controls.taxCode]){
  input.addEventListener('input',()=>{
    if(!customerTaxRun)return;
    cancelCustomerLookup();
    $('#customer-tax-status').textContent=CUSTOMER_TAX_HINT;
  });
}
async function lookupCustomerTax(){
  const input=$('#customer-tax-input').value.trim(),status=$('#customer-tax-status'),btn=$('#customer-tax-fetch'),form=$('#customer-form');
  if(!input){status.textContent='Nhập mã số thuế hoặc dán link trang tra cứu.';return;}
  if(customerTaxRun||customerSaving||customerId)return;
  const run=customerTaxRun={}, seq=customerOpenSeq, session=token;
  const current=()=>customerTaxRun===run&&seq===customerOpenSeq&&session===token&&$('#customer-dialog').open;
  btn.disabled=true;status.classList.remove('warn');status.textContent='Đang tra mã số thuế…';
  try{
    const r=await api('/customer-tax-lookup','POST',{input}),el=k=>form.elements.namedItem(k),notes=[];
    if(!current())return;
    cancelCustomerLookup();
    const prevName=el('name').value.trim();
    el('name').value=r.name;el('taxCode').value=r.taxCode;if(r.address)el('address').value=r.address;
    for(const k of ['name','taxCode','address'])el(k).dispatchEvent(new Event('input',{bubbles:true}));
    customerSteps.suggestDate(r.establishedDate,notes);
    if(prevName&&prevName!==r.name)notes.push(`Đã thay tên "${prevName}".`);
    if(r.shortName||r.internationalName)notes.push('Tên viết tắt / tiếng Anh: '+[r.shortName,r.internationalName].filter(Boolean).join(' · ')+'.');
    if(!r.active){status.classList.add('warn');notes.unshift(`⚠ Tình trạng: ${r.status||'không rõ'} – kiểm tra trước khi giao dịch.`);}
    else notes.unshift(`Đã điền từ ${r.source}${r.status?' · '+r.status:''}${r.updatedAt?' · cập nhật '+new Date(r.updatedAt).toLocaleDateString('vi-VN'):''}.`);
    notes.push('Kiểm tra lại rồi bấm Tiếp tục để nhập người liên hệ.');
    status.textContent=notes.join(' ')+' ';
    // Giữ liên kết để nhân viên đối chiếu thông tin.
    const portal=document.createElement('a');portal.href='https://dangkykinhdoanh.gov.vn/vn/Pages/Trangchu.aspx';portal.target='_blank';portal.rel='noopener noreferrer';
    portal.textContent='Xem người đại diện / ngày thành lập trên Cổng ĐKKD ↗';status.append(portal);
    customerDuplicateCheck.refresh();
    // Ô người liên hệ là danh bạ (input contact ẩn): đưa con trỏ tới tên người liên hệ đầu tiên còn trống.
    if(!el('contact').value)[...$('#customer-dialog').querySelectorAll('input')].find(i=>/Tên người liên hệ/.test(i.getAttribute('aria-label')||i.closest('label')?.textContent||'')&&!i.value&&i.offsetParent)?.focus();
  }catch(ex){if(current()){status.classList.add('warn');status.textContent=ex.message;}}
  finally{if(customerTaxRun===run)cancelCustomerLookup();}
}
$('#customer-tax-fetch').addEventListener('click',lookupCustomerTax);
$('#customer-tax-input').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();lookupCustomerTax();}});
$('#customer-appsheet').addEventListener('click', () => { if (isManager()) openAppsheetCustomers({ api, esc, onSaved: loadCustomers }); });
$('#customer-anniversaries').addEventListener('click', async () => {
  const button = $('#customer-anniversaries'); button.disabled = true;
  try {
    const d = await api('/customers/anniversaries'), dlg = document.createElement('dialog'); dlg.className = 'modal wide';
    dlg.innerHTML = `<div class="modal-head"><h2>Gợi ý kỷ niệm thành lập</h2><button type="button" class="icon-btn" data-close aria-label="Đóng">×</button></div>
      <div class="modal-body"><p>Các mốc ${d.intervalYears}, ${d.intervalYears*2}, ${d.intervalYears*3}… năm trong ${d.leadDays} ngày tới, theo phạm vi khách hàng được phân quyền. Manager xem toàn công ty.</p>
      ${d.reminders.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Khách hàng</th><th>Kỷ niệm</th><th>Ngày</th><th>Gợi ý cho sale</th></tr></thead><tbody>${d.reminders.map(r => `<tr><td><a href="#/customers/${encodeURIComponent(r.id)}" data-open-customer>${esc(r.name)}</a></td><td>${r.anniversary.years} năm</td><td>${esc(r.anniversary.date.split('-').reverse().join('/'))}<small>${r.anniversary.daysUntil === 0 ? 'Hôm nay' : 'Còn '+r.anniversary.daysUntil+' ngày'}</small></td><td>${esc(r.anniversary.suggestion)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Chưa có khách hàng đến mốc kỷ niệm trong kỳ này. Bổ sung ngày thành lập trong hồ sơ khách hàng để nhận gợi ý.</p>'}
      <p class="muted small">${d.total} khách hàng phù hợp${d.total>d.reminders.length ? ' · Hiển thị 100 khách gần nhất' : ''}.</p></div>`;
    document.body.append(dlg); dlg.querySelector('[data-close]').onclick = () => dlg.close();
    dlg.querySelectorAll('[data-open-customer]').forEach(a => a.addEventListener('click', () => dlg.close()));
    dlg.addEventListener('close', () => dlg.remove()); dlg.showModal();
  } catch(e) { toast(e.message,'err'); } finally { button.disabled = false; }
});

$('#customer-form').addEventListener('submit', async e => {
  e.preventDefault();
  const data = customerFields.read();
  const err = $('#customer-error'); err.textContent = '';
  if (!data.name) { err.textContent = 'Vui lòng nhập tên khách hàng.'; e.target.elements.name.focus(); return; }
  if (data.email && !/^\S+@\S+\.\S+$/.test(data.email)) { err.textContent = 'Email chưa đúng định dạng.'; return; }
  try{Object.assign(data,customerNewProfile.read());data.contact=customerFields.controls.contact.value;}catch(ex){err.textContent=ex.message;return;}
  if(!customerId) {
    for(const [key,label] of [['customerCode','mã'],['taxCode','mã số thuế'],['address','địa chỉ']])if(!data[key]){err.textContent='Vui lòng nhập '+label+' khách hàng.';customerFields.controls[key].focus();return;}
  }
  if(e.target.reportValidity&&!e.target.reportValidity())return;
  if(customerSaving)return;
  if(customerTaxRun){err.textContent='Đang tra MST. Vui lòng đợi kết quả trước khi lưu.';return;}
  if(!customerSteps.reviewDate(data))return;
  const saveRun={};customerSaving=saveRun;
  const btn = $('#save-customer'), editId=customerId, editSeq=customerOpenSeq, session=token;
  const isCurrent=()=>editId===customerId&&editSeq===customerOpenSeq&&session===token&&$('#customer-dialog').open;
  btn.disabled = true;
  try {
    if (customerId && customerRevision !== null) data.profileRevision = customerRevision;
    const saved = await api(editId ? '/customers/' + encodeURIComponent(editId) : '/customers', editId ? 'PUT' : 'POST', data);
    if (!isCurrent()) return;
    hideCustomerConflict();
    $('#customer-dialog').close(); toast(customerId ? 'Đã cập nhật khách hàng.' : saved.approvalStatus === 'pending' ? `Đã thêm ${data.name} – chờ Manager duyệt.` : 'Đã thêm ' + data.name + '.');
    // Khách mới: mở luôn trang chi tiết để thêm người liên hệ / phân công; đang ở trang chi tiết thì tải lại.
    if (!customerId) go('#/customers/' + encodeURIComponent(saved.id));
    else if (location.hash.startsWith('#/customers/')) customerDetail().reload();
    await loadCustomers();
  } catch (ex) {
    if (!isCurrent()) return;
    // Hồ sơ hoặc danh bạ người liên hệ vừa đổi: giữ nội dung đang nhập, nạp bản mới và gộp. Danh bạ cũ mà người dùng ĐÃ sửa danh bạ
    // thì giữ thông báo cũ (đóng/mở lại form) để không thay mất phần danh bạ họ vừa sửa.
    const contactEdited = ex.code === 'CUSTOMER_CONTACT_CONFLICT' && contactsSnapshot() !== customerContactsOpened;
    if ((ex.code === 'CUSTOMER_PROFILE_CONFLICT' || ex.code === 'CUSTOMER_CONTACT_CONFLICT') && !contactEdited) { try { await showCustomerConflict(e.target,isCurrent); } catch (load) { if(isCurrent())err.textContent = ex.message + ' ' + (load.message || ''); } }
    else err.textContent = ex.message;
  }
  // busy-buttons may restore the disabled flag captured by an older POST. Reapply the current form's own save state.
  finally { if(customerSaving===saveRun)customerSaving=null;btn.disabled=!!customerSaving; }
});

// ---------------------------------------------------------------- nhân viên (Manager)
const memberStatus = m => !m.active ? 'locked' : !m.activated ? 'pending' : 'active';
const STATUS_PILL = { active: '<span class="pill ok">Đang hoạt động</span>', pending: '<span class="pill warn">Chờ kích hoạt</span>', locked: '<span class="pill off">Đã khoá</span>' };
function renderMembers() {
  const tbody = $('#member-list');
  $('#member-load-error').hidden=!state.memberLoadError;
  $('#member-load-error-message').textContent=state.memberLoadError ? 'Không tải được danh sách nhân viên. '+state.memberLoadError : '';
  if (!state.members) { tbody.innerHTML = state.memberLoadError ? '' : skeleton(7); $('#member-empty').hidden=true;$('#member-table').hidden=!!state.memberLoadError; return; }
  const pos = new Map(state.positions.map(p => [p.id, p.name])), q = normalize(state.memberQuery);
  const list = state.members.filter(m => (!state.memberStatus || memberStatus(m) === state.memberStatus) && (!q || normalize(`${m.name} ${m.email} ${m.phone} ${m.workCompany||''} ${(state.memberDepartments||[]).find(d=>d.id===m.workDepartmentId)?.name||''}`).includes(q)));
  tbody.innerHTML = list.map(m => {
    const self = m.id === state.user.id, st = memberStatus(m);
    return `<tr>
      <td class="first"><span class="row-gap"><span class="avatar"${avAttr(m.avatar)}>${esc(initials(m.name))}</span><span><a class="name-btn strong" href="#/members/${esc(encodeURIComponent(m.id))}">${esc(m.name)}</a>${self ? ' <span class="pill blue">Bạn</span>' : ''}<small>${esc(m.email)}</small></span></span></td>
      <td data-label="ĐT">${esc(m.phone) || '—'}</td>
      <td data-label="Làm việc tại">${esc(m.workCompany==='BN'?'Bách Ngân':m.workCompany==='VG'?'VIGIFTS':'Chưa chọn')}</td>
      <td data-label="Phòng ban">${esc((state.memberDepartments||[]).find(d=>d.id===m.workDepartmentId)?.name||'Chưa chọn')}${m.isLeader?' <span class="pill blue">Leader</span>':''}</td>
      <td data-label="Chức vụ">${esc(pos.get(m.positionId) || m.positionId)}${m.role === 'manager' ? ' <span class="pill">Manager</span>' : ''}
        ${m.role === 'employee' ? `<label class="approver-toggle" title="Cho phép duyệt báo giá, khách mới, sản phẩm mới, đơn / HĐKT, đơn mua NCC (chỉ Manager bật / tắt)"><input type="checkbox" data-approver="${esc(m.id)}" ${m.approver ? 'checked' : ''}> Được duyệt</label>` : ''}</td>
      <td>${STATUS_PILL[st]}</td>
      <td class="actions-cell"><div class="row-actions">${m.role!=='supplier'?`<button class="btn ghost small" data-mobile-inline data-employment="${esc(m.id)}">Đơn vị & phòng ban</button>`:''}${self ? '' : `
        ${st !== 'locked' ? `<button class="btn ghost small" data-reset="${esc(m.id)}" title="Cấp liên kết đặt lại mật khẩu">${st === 'pending' ? 'Gửi lại liên kết' : 'Đặt lại mật khẩu'}</button>` : ''}
        <button class="icon-btn" data-edit-member="${esc(m.id)}" title="Sửa" aria-label="Sửa ${esc(m.name)}"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z M14 6l4 4"/></svg></button>
        ${st === 'locked'
          ? `<button class="btn ghost small" data-unlock="${esc(m.id)}">Mở khoá</button>`
          : `<button class="icon-btn danger" data-lock="${esc(m.id)}" title="Khoá tài khoản" aria-label="Khoá ${esc(m.name)}"><svg viewBox="0 0 24 24"><path d="M6 11h12v9H6z M8 11V8a4 4 0 0 1 8 0v3"/></svg></button>`}
        <button class="icon-btn danger" data-delete-member="${esc(m.id)}" title="Xoá nhân viên" aria-label="Xoá ${esc(m.name)}"><svg viewBox="0 0 24 24"><path d="M5 7h14 M10 11v6 M14 11v6 M6 7l1 13h10l1-13 M9 7V4h6v3"/></svg></button>`}
      </div></td>
    </tr>`;
  }).join('');
  $('#member-empty').hidden = list.length > 0 || !!state.memberLoadError;
  $('#member-table').hidden = list.length === 0;
}
$('#member-retry').addEventListener('click',()=>loadMembers());
$('#member-search').addEventListener('input', e => { state.memberQuery = e.target.value; renderMembers(); });
$('#member-filter').addEventListener('click', e => {
  const chip = e.target.closest('.chip'); if (!chip) return;
  $$('#member-filter .chip').forEach(c => c.classList.toggle('active', c === chip));
  state.memberStatus = chip.dataset.status; renderMembers();
});
let memberId = null;
async function openMember(id) {
  // Chưa tải chức vụ (vd mở thẳng từ thông báo / trang khác): tải trước, tránh ô Chức vụ trống → "Chức vụ không hợp lệ".
  if (!state.positions?.length) { await loadMembers(); if (!state.positions?.length) { toast(state.memberLoadError || 'Chưa tải được danh sách chức vụ. Vui lòng thử lại.', 'err'); return; } }
  memberId = id || null;
  const form = $('#member-form'), m = id ? state.members.find(x => x.id === id) : null;
  form.reset(); $('#member-error').textContent = '';
  $('#member-position').innerHTML = state.positions.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
  if (m) { for (const k of ['name', 'email', 'phone', 'positionId']) form.elements.namedItem(k).value = m[k] || ''; form.elements.active.checked = !!m.active; }
  else form.elements.positionId.value = state.positions.find(p => p.id === 'sale')?.id || state.positions[0]?.id || '';
  $('#member-active-row').hidden = !m;
  $('#member-note').hidden = !!m;
  $('#member-photo-row').hidden = !m;
  $('#save-member').hidden = m?.id === state.user.id; // tài khoản của mình: chỉ đổi ảnh (thông tin do Manager khác sửa)
  if (m) showMemberPhoto(m);
  $('#member-dialog-title').textContent = m ? 'Chi tiết nhân viên' : 'Thêm nhân viên';
  $('#save-member').textContent = m ? 'Lưu thay đổi' : 'Tạo tài khoản';
  $('#member-dialog').showModal();
}
function showMemberPhoto(m) {
  const el = $('#member-photo'); el.textContent = initials(m.name);
  if (m.avatar) el.dataset.av = m.avatar; else delete el.dataset.av;
  $('#member-photo-remove').hidden = !m.avatar;
}
/** Ảnh đại diện nhân viên đang mở: Manager tải lên / xoá (chính mình thì dùng đường /avatar). */
async function changeMemberPhoto(remove) {
  const m = state.members.find(x => x.id === memberId); if (!m) return;
  const path = m.id === state.user.id ? '/avatar' : `/admin/members/${encodeURIComponent(m.id)}/avatar`;
  try {
    if (remove) { if (!await confirmBox(`Xoá ảnh đại diện của ${m.name}?`, { ok: 'Xoá ảnh', danger: true })) return; await api(path, 'DELETE'); m.avatar = null; }
    else { const key = await uploadAvatar(path); if (!key) return; m.avatar = key; }
    if (m.id === state.user.id) { state.user.avatar = m.avatar; showOwnAvatar(m.avatar); }
    showMemberPhoto(m); renderMembers(); toast(remove ? 'Đã xoá ảnh đại diện.' : 'Đã cập nhật ảnh đại diện.');
  } catch (ex) { toast(ex.message, 'err'); }
}
$('#member-photo-upload').addEventListener('click', () => changeMemberPhoto(false));
$('#member-photo-remove').addEventListener('click', () => changeMemberPhoto(true));
$('#new-member').addEventListener('click', () => openMember());
$('#member-form').addEventListener('submit', async e => {
  e.preventDefault();
  const form = e.target, err = $('#member-error'); err.textContent = '';
  const v = k => form.elements.namedItem(k).value.trim();
  const body = { name: v('name'), email: v('email'), phone: v('phone'), positionId: v('positionId') };
  if (!body.name || !/^\S+@\S+\.\S+$/.test(body.email)) { err.textContent = 'Nhập họ tên và địa chỉ email hợp lệ.'; return; }
  if (!body.phone) { err.textContent = 'Vui lòng nhập số điện thoại nhân viên.'; return; }
  const btn = $('#save-member'); btn.disabled = true;
  try {
    if (memberId) {
      const m = state.members.find(x => x.id === memberId);
      await api('/admin/member', 'PUT', { id: memberId, ...body, role: m.role, active: form.elements.active.checked });
      $('#member-dialog').close(); toast('Đã cập nhật ' + body.name + '.');
      if (location.hash.startsWith('#/members/')) memberDetail().reload();
    } else {
      const res = await api('/admin/members', 'POST', body);
      $('#member-dialog').close();
      showLink(res.url, 'Đã tạo tài khoản', `Gửi liên kết này cho ${body.name} để đặt mật khẩu. Liên kết chỉ dùng một lần và hết hạn sau 15 phút.`);
    }
    loadMembers();
  } catch (ex) { err.textContent = ex.message; }
  finally { btn.disabled = false; }
});
let employmentMemberId = null;
$('#member-list').addEventListener('click', e=>{
  const b=e.target.closest('[data-employment]');if(!b)return;
  const m=state.members.find(m=>m.id===b.dataset.employment);if(!m)return;
  employmentMemberId=m.id;const f=$('#member-employment-form');f.reset();
  $('#member-employment-name').textContent=m.name;
  f.elements.workCompany.value=m.workCompany||'';
  f.elements.workDepartmentId.innerHTML='<option value="">Chưa chọn phòng ban</option>'+(state.memberDepartments||[]).map(d=>`<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('');
  f.elements.workDepartmentId.value=m.workDepartmentId||'';f.elements.isLeader.checked=!!m.isLeader;
  $('#member-employment-error').textContent='';$('#member-employment-dialog').showModal();
});
$('#member-employment-form').addEventListener('submit',async e=>{
  e.preventDefault();const f=e.target,b=f.querySelector('[type="submit"]');b.disabled=true;
  try{const r=await api(`/admin/members/${encodeURIComponent(employmentMemberId)}/employment`,'PUT',{workCompany:f.elements.workCompany.value||null,workDepartmentId:f.elements.workDepartmentId.value||null,isLeader:f.elements.isLeader.checked});
    Object.assign(state.members.find(m=>m.id===employmentMemberId),r.employment);renderMembers();$('#member-employment-dialog').close();toast('Đã lưu đơn vị và phòng ban.');
  }catch(ex){$('#member-employment-error').textContent=ex.message;}finally{b.disabled=false;}
});
// Cờ "Được duyệt" (chỉ Manager – máy chủ kiểm lại ở PUT /admin/members/:id/approver).
$('#member-list').addEventListener('change', async e => {
  const box = e.target.closest('[data-approver]'); if (!box) return;
  const m = state.members.find(x => x.id === box.dataset.approver), on = box.checked;
  if (!await confirmBox(on ? `Cho ${m.name} quyền phê duyệt (báo giá, khách hàng mới, sản phẩm mới, đơn hàng / HĐKT, đơn mua NCC)?` : `Thu quyền phê duyệt của ${m.name}?`, { title: on ? 'Cấp quyền duyệt' : 'Thu quyền duyệt', ok: on ? 'Cấp quyền' : 'Thu quyền', danger: !on })) { box.checked = !on; return; }
  box.disabled = true;
  try { await api(`/admin/members/${encodeURIComponent(m.id)}/approver`, 'PUT', { approver: on }); m.approver = on; toast(on ? `Đã cho ${m.name} quyền duyệt.` : `Đã thu quyền duyệt của ${m.name}.`); }
  catch (ex) { box.checked = !on; toast(ex.message, 'err'); } finally { box.disabled = false; }
});
$('#member-list').addEventListener('click', async e => {
  const t = e.target.closest('[data-edit-member],[data-reset],[data-lock],[data-unlock],[data-delete-member]'); if (!t) return;
  const id = t.dataset.editMember || t.dataset.reset || t.dataset.lock || t.dataset.unlock || t.dataset.deleteMember, m = state.members.find(x => x.id === id);
  if (t.dataset.editMember) return openMember(id);
  try {
    if (t.dataset.reset) {
      if (!await confirmBox(`Cấp liên kết đặt mật khẩu mới cho ${m.name}? Mật khẩu cũ sẽ hết hiệu lực và ${m.name} bị đăng xuất khỏi mọi thiết bị.`, { ok: 'Cấp liên kết' })) return;
      const res = await api('/admin/reset', 'POST', { id });
      showLink(res.url, 'Liên kết đặt mật khẩu', `Gửi liên kết này cho ${m.name}. Liên kết chỉ dùng một lần và hết hạn sau 15 phút.`);
    } else if (t.dataset.lock) {
      if (!await confirmBox(`Khoá tài khoản ${m.name}? Người này sẽ bị đăng xuất và không đăng nhập được nữa.`, { title: 'Khoá tài khoản', ok: 'Khoá', danger: true })) return;
      await api('/admin/member', 'DELETE', { id }); toast('Đã khoá ' + m.name + '.');
    } else if (t.dataset.deleteMember) {
      if (!await confirmBox(`Xoá ${m.name} khỏi danh sách nhân viên? Tài khoản bị đăng xuất, không đăng nhập được nữa và email được giải phóng (tạo lại được). Báo giá, đơn… cũ vẫn giữ tên ${m.name}. Không hoàn tác được.`, { title: 'Xoá nhân viên', ok: 'Xoá nhân viên', danger: true, typeToConfirm: 'XOA' })) return;
      await api(`/admin/members/${encodeURIComponent(id)}`, 'DELETE'); toast('Đã xoá ' + m.name + '.');
    } else if (t.dataset.unlock) {
      await api('/admin/member', 'PUT', { id, name: m.name, email: m.email, phone: m.phone, positionId: m.positionId, role: m.role, active: true });
      toast('Đã mở khoá ' + m.name + '.');
    }
    loadMembers();
  } catch (ex) { toast(ex.message, 'err'); }
});
function showLink(url, title, text) {
  $('#link-title').textContent = title; $('#link-text').textContent = text; $('#link-value').value = url;
  $('#copy-link').textContent = 'Sao chép';
  $('#link-dialog').showModal(); $('#link-value').select();
}
$('#copy-link').addEventListener('click', async () => {
  const input = $('#link-value');
  try { await navigator.clipboard.writeText(input.value); } catch { input.select(); document.execCommand('copy'); }
  $('#copy-link').textContent = 'Đã chép ✓';
});

// ---------------------------------------------------------------- khởi động
$('#today').textContent = new Date().toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
renderQuotes(); renderCustomers();
if (activation) { setupActivationForm(); showAuth(); }
else if (token) resume();
else showAuth();
/**
 * Mở ngay giao diện bằng hồ sơ phiên đã lưu; /me cập nhật nền. Chưa có hồ sơ thì xác minh một lần.
 * Mất mạng/5xx không đóng giao diện đang mở; 401 vẫn thu hồi phiên như các API khác.
 */
function resume() {
  sessionResume.resume().catch(e => {
    if(state.user&&token)return;
    if (e.status === 401) return showAuth('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
    showAuth(e.message, { keepToken: true });
    const retry = document.createElement('button'); retry.type = 'button'; retry.className = 'btn secondary small'; retry.textContent = 'Thử lại';
    retry.style.marginLeft = '8px'; retry.addEventListener('click', () => { $('#auth-error').textContent = 'Đang kết nối lại…'; resume(); });
    $('#auth-error').append(retry);
    window.addEventListener('online', () => { if (!state.user && token) resume(); }, { once: true });
  });
}


// ================================================================ BÁN HÀNG: đơn đặt hàng · HĐKT · lịch giao · công nợ
// Luồng: Báo giá → Đơn đặt hàng → HĐKT → Lịch giao → Công nợ. Mọi trang đều dẫn về trang chi tiết đơn (#/orders/<id>).
/** `unsubmitted` = đơn / HĐKT nháp nhân viên chưa bấm "Gửi duyệt" (submittedAt = null). */
const ORDER_STATUS = { unsubmitted: ['Nháp – chưa gửi duyệt', 'muted'], draft: ['Chờ Manager duyệt', 'warn'], confirmed: ['Đã duyệt', 'info'], delivering: ['Đang giao', 'warn'], delivered: ['Đã giao xong', 'ok'], cancelled: ['Đã huỷ', 'muted'] };
const CONTRACT_STATUS = { draft: ['Chưa ký', 'warn'], signed: ['Đã ký', 'info'], completed: ['Hoàn tất', 'ok'], cancelled: ['Đã huỷ', 'muted'] };
const DELIVERY_STATUS = { planned: ['Chờ giao', 'warn'], in_transit: ['Đang giao', 'info'], delivered: ['Đã giao', 'ok'], failed: ['Giao lỗi', 'danger'], cancelled: ['Đã huỷ', 'muted'] };
const ghnTrackingText = x => x.trackingCode ? `GHN ${x.trackingCode}${x.trackingStatus ? ' · ' + x.trackingStatus : ''}` : '';
const DEBT_STATUS = { open: ['Còn nợ', 'warn'], overdue: ['Quá hạn', 'danger'], paid: ['Đã thu đủ', 'ok'], none: ['—', 'muted'] };
/** Trạng thái thanh toán / đặt cọc của đơn (danh sách đơn và HĐKT). */
const PAY_STATE = { unpaid: ['Chưa thanh toán', 'warn'], deposit_due: ['Chờ đặt cọc', 'warn'], deposit_paid: ['Đã cọc', 'info'], partial: ['Đã thu một phần', 'info'],
  overdue: ['Quá hạn', 'danger'], paid: ['Đã thanh toán đủ', 'ok'], none: ['Chưa có kỳ thu', 'muted'] };
function payCell(r, counts, orderStatus, what = 'Đơn') {
  if (orderStatus === 'cancelled') return `<span class="muted">${what} đã huỷ</span>`;
  if (!counts) return `<span class="pill muted">Chưa phát sinh</span><small>${what} chờ ${what === 'HĐKT' ? 'duyệt / ký' : 'xác nhận'}</small>`;
  if (!r) return '—';
  const sub = r.payState === 'paid' ? `Đã thu ${money(r.paid)}`
    : [r.deposit > 0 ? `Cọc ${money(r.depositPaid)}/${money(r.deposit)}` : r.paid > 0 ? `Đã thu ${money(r.paid)}` : '', `Còn ${money(r.balance)}`].filter(Boolean).join(' · ');
  return `${pill(PAY_STATE, r.payState)}<small>${sub}</small>${r.overdue ? `<small class="danger-text">Quá hạn ${money(r.overdue)}</small>` : ''}`;
}
/** Xuất hoá đơn của đơn / HĐKT. */
const INVOICE_STATUS = { none: ['Chưa yêu cầu', 'muted'], requested: ['Chờ xuất HĐ', 'warn'], issued: ['Đã xuất HĐ', 'ok'], handled: ['Đã xử lý việc hoá đơn', 'muted'] };
const invoiceCell = (status, no, orderStatus) => orderStatus === 'cancelled' ? '<span class="muted">—</span>'
  : status === 'issued' ? `${pill(INVOICE_STATUS, 'issued')}<small>Số ${esc(no)}</small>` : pill(INVOICE_STATUS, status || 'none');
const pill = (map, k) => { const [t, c] = map[k] || [k, '']; return `<span class="pill ${c}">${esc(t)}</span>`; };
const orderLink = (id, text) => `<a href="#/orders/${encodeURIComponent(id)}">${esc(text)}</a>`;
/** Đơn hàng và HĐKT là 2 luồng độc lập: bản ghi có HĐKT hiện "HĐKT <số>" và mở #/contracts/<id>, không bao giờ hiện số đơn. */
const docHref = (id, contractNo) => `#/${contractNo ? 'contracts' : 'orders'}/${encodeURIComponent(id)}`;
const docLink = (id, orderNo, contractNo) => `<a href="${docHref(id, contractNo)}">${esc(contractNo ? 'HĐKT ' + contractNo : orderNo)}</a>`;
/** Số chứng từ đang mở ở trang chi tiết: số HĐKT nếu là HĐKT, không thì số đơn. */
const docNo = (d = sales.detail) => d?.contract?.contractNo || d?.order?.orderNo || '';
const isContractDoc = (d = sales.detail) => !!d?.contract;
const debounce = (fn, ms = 250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
function fillList(key, rows, emptyText) {
  const view=$('#view-'+key);if(view)view.dataset.loadState='ready';
  $(`#${key}-list`).innerHTML = rows.join('');
  $(`#${key}-empty`).hidden = rows.length > 0; $(`#${key}-empty-text`).textContent = emptyText;
}
const listError = (key, e) => { const view=$('#view-'+key);if(view)view.dataset.loadState='error';$(`#${key}-list`).innerHTML = ''; $(`#${key}-empty`).hidden = false; $(`#${key}-empty-text`).textContent = e.message; };
window.addEventListener('crm-reload-current',e=>{if(!state.user)return;const reload={assigned:loadAssigned,quotes:loadQuotes,orders:loadOrders,contracts:loadContracts,customers:()=>customerScreen(location.hash.split('?')[1]||''),tasks:()=>tasksView().load(),care:()=>careView().load()}[e.detail?.view];reload?.();});

const NO_SCHEDULE = 'Lên lịch giao trước rồi mới yêu cầu đóng gói / in phiếu đóng gói, phiếu giao hàng.';
/** Nút in nhanh phiếu đóng gói / phiếu giao hàng trên dòng đơn / HĐKT (đơn đã xác nhận, chưa huỷ). */
const slipButtons = (orderId, status) => status === 'draft' || status === 'cancelled' ? ''
  : `<button type="button" class="btn ghost small" data-pack-print-for="${esc(orderId)}" title="In phiếu đóng gói">Phiếu ĐG</button><button type="button" class="btn ghost small" data-ship-print-for="${esc(orderId)}" title="In phiếu giao hàng">Phiếu GH</button>`;
// ----- danh sách đơn
function adminLabel(name) {
  return `<small>Sale Admin: ${name ? esc(name) : 'Chưa giao'}</small>`;
}
let assignedPager, assignedReq = 0;
const assignedForm = $('#assigned-filters');
function clearAssigned() {
  // Invalidate in-flight lists before changing account or permissions.
  ++ordersReq;
  ++contractsReq;
  for (const key of ['orders', 'contracts']) {
    $(`#${key}-list`).replaceChildren();
    delete $(`#view-${key}`).dataset.resultCount;
    salesListSummary(key, null);
    invoiceCount(key, 0);
  }
  ordersPager?.reset();
  contractsPager?.reset();
  fillOrderFilter('#orders-owner', 'Tất cả nhân viên', []);
  fillOrderFilter('#contracts-owner', 'Tất cả nhân viên', []);
  fillOrderFilter('#orders-branch', 'Tất cả chi nhánh', []);
  ++assignedReq;
  assignedForm.elements.q.value = '';
  assignedForm.elements.kind.value = '';
  assignedForm.elements.status.value = 'noncancelled';
  $('#assigned-admin').replaceChildren();
  $('#assigned-list').replaceChildren();
  $('#assigned-count').textContent = '';
  assignedPager?.reset();
}
async function loadAssigned(reset = false) {
  if (!state.user || !canPage('assigned') || $('#view-assigned').hidden) return;
  const req = ++assignedReq, manager = isManager();
  assignedPager ||= createPager($('#assigned-pager'), 'assigned', () => loadAssigned(), 50);
  if (reset) assignedPager.reset();
  $('#assigned-title').textContent = manager ? 'Phân công đơn hàng / HĐKT' : 'Đơn hàng / HĐKT của tôi';
  $('#assigned-hint').textContent = (manager ? 'Hồ sơ từ báo giá, theo Sale Admin hiện tại.' : 'Hồ sơ được giao cho bạn qua báo giá.') + ' Xếp theo ngày giao dự kiến, ngày sớm nhất trước.';
  $('#assigned-admin').parentElement.hidden = !manager;
  $('#assigned-admin').disabled = !manager;
  $('#assigned-pager').hidden = true;
  $('#assigned-list').textContent = 'Đang tải…';
  $('#assigned-count').textContent = '';
  $('#assigned-empty').hidden = true;
  const p = new URLSearchParams(new FormData(assignedForm));
  p.set('limit', assignedPager.limit);
  p.set('offset', assignedPager.offset);
  try {
    const d = await api('/orders/assigned-to-me?' + p, 'GET', undefined, {fresh:true, isCurrent:() => req === assignedReq});
    if (req !== assignedReq) return;
    if (!d.rows.length && assignedPager.offset) return loadAssigned(true);
    // Show a distinguishing identifier only when two visible assignees share a name.
    const admins = d.admins.map(a => {
      const peers = d.admins.filter(b => b.id !== a.id && b.name === a.name);
      if (!peers.length) return a;
      const suffix = a.id.slice(-6);
      const code = peers.some(b => b.id.endsWith(suffix)) ? a.id : suffix;
      return { ...a, name: a.name + ' · ' + code };
    });
    if (manager) {
      const options = [{id:'unassigned',name:'Chưa giao'}, ...admins];
      const selected = $('#assigned-admin');
      if (selected.value && !options.some(a => a.id === selected.value))
        options.push({id:selected.value, name:selected.selectedOptions[0].textContent});
      fillOrderFilter('#assigned-admin', 'Tất cả Sale Admin', options);
    }
    const names = new Map(admins.map(a => [a.id,a.name]));
    const assignedName = r => r.adminId ? names.get(r.adminId) || r.adminName ||
      (r.adminId === state.user.id ? state.user.name : '') || 'Chưa rõ tên' : '';
    const showHistory = ['all','cancelled'].includes(p.get('status'));
    $('#assigned-count').textContent = d.total + ' hồ sơ' + (showHistory
      ? ' · Hồ sơ đã huỷ hiển thị người đang phụ trách báo giá, kể cả khi đã lập đơn thay thế.' : '');
    assignedPager.render(d.total);
    const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
    // Việc tiếp theo: người phụ trách + hạn (quá hạn tô đỏ); liên kết phiếu nằm ngoài dòng để không lồng thẻ <a>.
    const nextMeta = n => [n.owner ? 'Phụ trách: ' + esc(n.owner) : '', n.due ? `<span class="${n.due < today ? 'assigned-due late' : 'assigned-due'}">Hạn ${esc(fmtDate(n.due))}${n.due < today ? ' · quá hạn' : ''}</span>` : ''].filter(Boolean).join(' · ');
    fillList('assigned', d.rows.map(r => `<div class="assigned-item"><a class="assigned-row" href="${esc(docHref(r.id,r.contractNo))}">
      <span><b>${r.contractNo?'HĐKT':'Đơn hàng'} · ${esc(r.contractNo||r.orderNo)}</b><small>${esc(r.quoteNo)}</small></span>
      <span>${esc(r.customerName)}<small>NV bán hàng: ${esc(r.ownerName||'—')}</small>${adminLabel(assignedName(r))}</span>
      <span>Ngày giao dự kiến<br><b>${fmtDate(r.expectedDeliveryDate)||'Chưa hẹn'}</b></span>
      <span>${pill(ORDER_STATUS,r.status==='draft'&&!r.submittedAt?'unsubmitted':r.status)}</span>
      ${r.next?`<span class="assigned-next"><span>Việc tiếp theo · ${esc(r.next.stage)}</span>
        <strong>${esc(r.next.action)}</strong>${r.next.detail?`<small>${esc(r.next.detail)}</small>`:''}${sampleNotice(r.next.sampleReminder)}${nextMeta(r.next)?`<small class="assigned-meta">${nextMeta(r.next)}</small>`:''}</span>`:''}
    </a>${r.next?.href?`<a class="assigned-next-link" href="${esc(r.next.href)}">Mở phiếu cần xử lý →</a>`:''}</div>`), 'Không có hồ sơ phù hợp với bộ lọc.');
  } catch (e) {
    if (req === assignedReq) { listError('assigned',e); assignedPager.render(0); }
  }
}
assignedForm.addEventListener('submit', e => { e.preventDefault(); loadAssigned(true); });
assignedForm.addEventListener('input', e => {
  if (e.target.name !== 'q') return;
  // Retire the old results immediately, including responses arriving during debounce.
  $('#assigned-list').textContent = 'Đang tìm…';
  $('#assigned-count').textContent = '';
  $('#assigned-pager').hidden = $('#assigned-empty').hidden = true;
  searchAssigned(++assignedReq);
});
const searchAssigned = debounce(req => { if (req === assignedReq) loadAssigned(true); });
assignedForm.addEventListener('change', e => { if(e.target.tagName==='SELECT') loadAssigned(true); });
assignedForm.addEventListener('reset', () => setTimeout(() => loadAssigned(true), 0));
$('#assigned-refresh').onclick = () => loadAssigned(true);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !$('#view-assigned').hidden) loadAssigned();
});

let ordersPager, ordersReq = 0;
const ORDER_SOURCE = { crm: 'CRM', pos: 'POS tại quầy', ghn: 'COD / GHN',web:'Đơn website' };
function ordersQuery(exportMode = false) {
  const status = $('#orders-status-tabs .chip.active')?.dataset.status || '', inv = $('#orders-filters .chip.active')?.dataset.invoice || '';
  const p = new URLSearchParams({ flow: 'order', q: $('#orders-search').value, limit: String(exportMode ? 5000 : ordersPager.limit), offset: String(exportMode ? 0 : ordersPager.offset) });
  for (const [key, value] of [['status', status], ['invoice', inv], ['source', $('#orders-source').value], ['owner', $('#orders-owner').value], ['branch', $('#orders-branch').value], ['from', $('#orders-from').value], ['to', $('#orders-to').value]]) if (value) p.set(key, value);
  if (exportMode) p.set('export', '1');
  return p.toString();
}
function fillOrderFilter(id, first, rows) {
  const select = $(id), value = select.value;
  select.replaceChildren(Object.assign(document.createElement('option'), { value: '', textContent: first }));
  for (const row of rows || []) select.append(Object.assign(document.createElement('option'), { value: row.id, textContent: row.name }));
  if ([...select.options].some(x => x.value === value)) select.value = value;
}
async function loadOrders() {
  const req = ++ordersReq;
  ordersPager ||= createPager($('#orders-pager'), 'orders', () => loadOrders(), 50);
  $('#orders-list').innerHTML = skeleton(7);
  try {
    // Đơn hàng và HĐKT là 2 luồng song song: trang này chỉ hiện đơn không có HĐKT.
    const d = await api('/orders?' + ordersQuery(), 'GET', undefined, {fresh:true, isCurrent:() => req === ordersReq});
    if (req !== ordersReq) return;
    $('#view-orders').dataset.resultCount=String(d.total??d.orders.length);
    fillOrderFilter('#orders-owner', 'Tất cả nhân viên', d.filterOptions?.owners);
    fillOrderFilter('#orders-branch', 'Tất cả chi nhánh', d.filterOptions?.branches);
    invoiceCount('orders', d.invoicePending);
    salesListSummary('orders', d.summary);
    ordersPager.render(d.total ?? d.orders.length);
    fillList('orders', d.orders.map(o => `<tr class="clickable" data-href="${esc(orderOpenHref(o,can('pos.sell')))}"${o.external&&o.paid===null?'':paidAttr(o.receivable,o.status)}>
      <td><a href="${esc(orderOpenHref(o,can('pos.sell')))}">${esc(o.orderNo)}</a><small>${esc(o.external?'Web '+o.sourceOrderNo:(o.quoteNo || 'Không từ báo giá'))} · ${fmtDate(String(o.createdAt || o.orderDate).slice(0, 10))}</small>${webInvoiceLine(o,esc)}</td>
      <td>${esc(o.customerName)}<small>${esc([o.contact, o.phone].filter(Boolean).join(' · '))}</small></td>
      <td><span class="pill ${o.orderSource === 'ghn' ? 'warn' : o.orderSource === 'pos' ? 'ok' : 'blue'}">${esc(ORDER_SOURCE[o.orderSource] || o.orderSource)}</span><small>${esc(o.branchName || '—')}</small></td>
      <td>${esc(o.ownerName || '—')}${o.quoteId ? adminLabel(o.supportName) : ''}</td>
      <td>${o.external?'<span class="pill info">'+esc(o.statusLabel)+'</span>':pill(ORDER_STATUS, (o.status === 'draft' && o.submittedAt === null ? 'unsubmitted' : o.status))}</td>
      <td class="orders-shipping-cell${o.ghnShipments?.length?' has-ghn-tracking':''}">${o.deliveryStatus ? pill(DELIVERY_STATUS, o.deliveryStatus) : o.orderSource === 'ghn' ? '<span class="pill warn">Chờ tạo vận đơn</span>' : '<span class="muted">—</span>'}<small>${esc(o.deliveryCarrier || '')}</small>${o.external?'<small>'+esc(o.ghnOrderCode||'Chưa tạo GHN')+' · '+esc(o.ghnStatus||'')+'</small>':ghnOrderSummary(o.ghnShipments,esc)}</td>
      <td>${o.external&&o.paid===null?'<span class="muted">Chưa rõ thanh toán</span>':payCell(o.receivable, o.debtCounts, o.status)}</td>
      <td class="right num"><b>${money(o.total)}</b><small>${o.external&&o.invoiceStatus==='unknown'?'Chưa có dữ liệu hoá đơn':invoiceCell(o.invoiceStatus, o.invoiceNo, o.status)}</small></td>
      <td class="actions-cell"><div class="row-actions"><button type="button" class="btn secondary small" data-order-print-for="${esc(o.id)}" title="Xem, sửa rồi in / lưu PDF / tải Excel đơn đặt hàng">In / Tải</button>${o.external?'':slipButtons(o.id, o.status)}<span data-order-sapo="${esc(o.id)}"></span>${o.sapoSourceChanged?'<small class="error">Cần đối soát Sapo</small>':''}</div></td></tr>`),
      'Chưa có đơn đặt hàng. Bấm ＋ để tạo đơn từ báo giá đã duyệt.');
    for(const row of $('#orders-list').querySelectorAll('[data-order-sapo]')){const o=d.orders.find(o=>o.id===row.dataset.orderSapo);if(!o)continue;const action=orderSapoAction({order:o,api,chooseSapo:(ref,opts)=>sapoPush().choose(ref,opts),onSaved:loadOrders,toast});if(action){action.className+=' small';row.append(action);}}
  } catch (e) { if (req === ordersReq) { salesListSummary('orders', null); listError('orders', e); ordersPager.render(0); } }
}
// ----- danh sách HĐKT
let contractsPager, contractsReq = 0;
async function loadContracts() {
  const req = ++contractsReq;
  contractsPager ||= createPager($('#contracts-pager'), 'contracts', () => loadContracts(), 50);
  $('#contracts-list').innerHTML = skeleton(9);
  try {
    const p = contractsQuery(document,{limit:contractsPager.limit,offset:contractsPager.offset});
    const d = await api('/contracts?' + p, 'GET', undefined, {fresh:true, isCurrent:() => req === contractsReq});
    if (req !== contractsReq) return;
    invoiceCount('contracts', d.invoicePending);
    $('#view-contracts').dataset.resultCount=String(d.total??d.contracts.length);
    fillOrderFilter('#contracts-owner', 'Tất cả nhân viên', d.filterOptions?.owners);
    salesListSummary('contracts', d.summary);
    contractsPager.render(d.total ?? d.contracts.length);
    // HĐKT là luồng riêng: mở #/contracts/<id>, dòng phụ là số báo giá (không hiện số đơn).
    fillList('contracts', d.contracts.map(k => `<tr class="clickable" data-href="#/contracts/${esc(k.orderId)}"${paidAttr(k.receivable,k.orderStatus)}>
      <td><a href="#/contracts/${esc(encodeURIComponent(k.orderId))}"><b>${esc(k.contractNo)}</b></a></td><td>${esc(k.customerName)}<small>${k.quoteNo ? 'Báo giá ' + esc(k.quoteNo) : ''}</small></td>
      <td>${esc(k.legalEntity)}<small>${esc(k.ownerName || '')}</small>${adminLabel(k.supportName)}</td><td>${pill(ORDER_STATUS, k.orderStatus === 'draft' && !k.submittedAt ? 'unsubmitted' : k.orderStatus)}<small>${esc(CONTRACT_STATUS[k.status]?.[0] || '')}</small></td><td>${fmtDate(k.signedDate) || '—'}</td>
      <td class="right num">${money(k.value)}</td><td class="right num">${money(k.depositAmount)}<small>${fmtNum(k.depositRate)}%</small></td><td>${payCell(k.receivable, k.debtCounts, k.orderStatus, 'HĐKT')}</td><td>${invoiceCell(k.invoiceStatus, k.invoiceNo, k.orderStatus)}</td><td class="actions-cell"><div class="row-actions"><button type="button" class="btn secondary small" data-contract-docs-for="${esc(k.orderId)}" title="Xem, sửa, tải bộ 3 file Word">Xem / Tải hồ sơ</button>${slipButtons(k.orderId, k.orderStatus)}</div></td></tr>`),
      'Chưa có HĐKT. Bấm ＋ để lập HĐKT từ báo giá đã duyệt.');
  } catch (e) { if (req === contractsReq) { salesListSummary('contracts', null); listError('contracts', e); contractsPager.render(0); } }
}
/** Tổng đơn / HĐKT theo bộ lọc trên mọi trang, không tính chứng từ đã huỷ. */
function salesListSummary(key, s) {
  const noun = key === 'orders' ? 'đơn hàng' : 'HĐKT';
  const box = $(`#${key}-stats`); if (!box) return;
  if (!s) { box.innerHTML = ''; return; }
  box.innerHTML = [[key === 'orders' ? 'Số đơn hàng' : 'Số HĐKT', fmtNum(s.count), '', s.cancelled ? `Không tính ${fmtNum(s.cancelled)} ${noun} đã huỷ` : ''], ['Doanh thu', money(s.revenue), ''], ['Tiền cọc', money(s.deposit), ''],
    ['Đã thu', money(s.paid), ''], ['Còn phải thu', money(s.remaining), s.remaining > 0 ? 'danger-text' : '',s.unknownPaymentCount?`Chưa gồm ${fmtNum(s.unknownPaymentCount)} đơn web chưa rõ thanh toán`:'']]
    .map(([t, v, c, note]) => `<article class="stat"><small>${t}</small><strong class="${c}">${v}</strong>${note ? `<span class="stat-note">${note}</span>` : ''}</article>`).join('');
}
// ----- lịch giao hàng (mặc định 7 ngày trước → 30 ngày tới)
/** Bộ lọc chi tiết Lịch giao hàng (máy chủ lọc): nhân viên phụ trách, loại chứng từ, đơn vị giao, hoá đơn. */
const DELIVERY_FILTERS = ['owner', 'kind', 'carrier', 'invoice', 'assignee', 'customer', 'product', 'receiver', 'address', 'due', 'tracking', 'confirmation', 'sort'];
let deliveriesReq = 0;
var productOrdersUi=null,shipmentCalendarUi=null;
function productOrdersView(){return productOrdersUi ||= initOrderProducts({root:$('#view-order-products'),api,go,money,canCalendar:()=>canPage('deliveries'),canOrder:row=>canPage(row.contractNo?'contracts':'orders')});}
function deliveryCalendarView(){return shipmentCalendarUi ||= createDeliveryCalendar({root:$('#deliveries-calendar'),
  quickActions:x=>x.canConfirm===true?deliveryButtons({...x,canCancel:false}):'',
  canPack:()=>canPage('packing') && can('page.deliveries'),onPack:openCalendarPacking,
  onRange:(from,to)=>{$('#deliveries-from').value=from;$('#deliveries-to').value=to;loadDeliveries();},actions:x=>deliveryButtons(x)+deliverySlipButtons(x)+deliveryConfirmation(x)+deliveryPhotos(x),orderLink:x=>!isWarehouse()&&canPage('order')?(x.contractNo?'#/contracts/':'#/orders/')+encodeURIComponent(x.orderId):null});}
async function loadDeliveries(reopenDay) {
  const returnDay = typeof reopenDay==='string' ? reopenDay : '';
  const originHash = location.hash;
  const query=location.hash.split('?')[1]||'',tab=new URLSearchParams(query).get('view')||'calendar',calendar=!['list','products'].includes(tab);
  $('#deliveries-table').hidden=tab!=='list';$('#deliveries-calendar').hidden=!calendar;$('#deliveries-product-lines').hidden=tab!=='products';
  for(const a of $$('[data-shipment-tab]')){const active=a.dataset.shipmentTab===(calendar?'calendar':tab);a.classList.toggle('active',active);if(active)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');}
  shipmentCalendarUi?.close();
  // Default to the visible month grid, including its adjacent week days.
  if (!$('#deliveries-from').value) { const [from,to]=deliveryCalendarView().range();$('#deliveries-from').value=from;$('#deliveries-to').value=to; }
  $('#deliveries-legend').replaceChildren(fulfilmentLegend(['planned','in_transit','delivered','failed','cancelled','overdue']));
  $('#deliveries-list').innerHTML = skeleton(7);
  $('#deliveries-retry').hidden=true;
  const req = ++deliveriesReq;
  $('#deliveries-filter-summary').textContent='Đang tải chuyến giao…';
  $('#deliveries-calendar').setAttribute('aria-busy','true');
  try {
    const focusId = new URLSearchParams(location.hash.split('?')[1] || '').get('deliveryId');
    const params = new URLSearchParams({ id: focusId || '', from: $('#deliveries-from').value, to: $('#deliveries-to').value, status: $('#deliveries-status .chip.active')?.dataset.status ?? '' });
    for (const k of DELIVERY_FILTERS) { const v = $('#deliveries-' + k).value; if (v) params.set(k, v); }
    if (!focusId && $('#deliveries-search').value.trim()) params.set('q',$('#deliveries-search').value.trim());
    const d = await api('/deliveries?' + params);
    if (req !== deliveriesReq) return;
    fillOrderFilter('#deliveries-owner', 'Tất cả nhân viên', d.filterOptions?.owners);
    fillOrderFilter('#deliveries-assignee', 'Tất cả người giao', d.filterOptions?.assignees);
    fillOrderFilter('#deliveries-carrier', 'Tất cả', (d.filterOptions?.carriers || []).map(c => ({ id: c, name: c })));
    const rows = d.deliveries;
    $('#deliveries-filter-summary').textContent=`${rows.length} chuyến phù hợp · ${fmtDate($('#deliveries-from').value)} – ${fmtDate($('#deliveries-to').value)}${d.truncated?' · Chỉ hiện 500 chuyến; hãy thu hẹp khoảng ngày hoặc bộ lọc để xem đầy đủ.':''}${focusId?' · Đang xem chuyến từ liên kết trực tiếp; các bộ lọc được bỏ qua.':''}`;
    deliveryCalendarView().render(rows,{truncated:d.truncated,from:focusId?rows[0]?.plannedDate:$('#deliveries-from').value,to:focusId?rows[0]?.plannedDate:$('#deliveries-to').value});
    renderDeliveryProducts($('#deliveries-product-lines'),rows,x=>deliveryCalendarView().details(x));
    fillList('deliveries', rows.map(x => `<tr class="ff-row ff-${deliveryTone(x)}">
      <td><b>${fmtDate(x.plannedDate)}</b><small>${esc(x.timeSlot)}</small></td><td>${esc(x.deliveryNo)}<small>${esc(ghnTrackingText(x) || x.carrier)}</small></td>
      <td>${esc(x.customerName)}<small>${isWarehouse() ? esc(x.contractNo ? 'HĐKT ' + x.contractNo : x.orderNo) : docLink(x.orderId, x.orderNo, x.contractNo)}${x.ownerName ? ' · ' + esc(x.ownerName) : ''}</small><small class="delivery-product-labels">${(x.products||[]).map(p=>esc(`${p.name} (${p.sku}) · ${fmtNum(p.qty)} ${p.unit}`)).join('<br>')}</small></td>
      <td>${deliveryReceiver(x)}<small>${esc(x.address || x.customerAddress || '')}</small>${areaChip(x.addressArea, x.address || x.customerAddress || '', esc)}</td>
      <td>${pill(DELIVERY_STATUS, x.status)}${deliveryConfirmation(x)}${deliveryPhotos(x)}</td>
      <td>${x.invoiceNo?.trim() ? esc(x.invoiceNo) : x.invoiceStatus === 'requested' ? '<span class="pill warn">Chờ xuất</span>' : '<span class="muted">Chưa xuất</span>'}</td><td class="actions-col">${deliveryButtons(x)}${deliverySlipButtons(x)}</td></tr>`),
      'Không có chuyến giao nào trong khoảng ngày này.');
    const list=$('#deliveries-list');
    [...list.rows].forEach((tr,i)=>{
      const x=rows[i];if(!x)return;
      const open=document.createElement('button');open.type='button';open.className='btn ghost small';open.textContent=x.deliveryNo;
      open.addEventListener('click',()=>deliveryCalendarView().details(x));tr.cells[1].firstChild.replaceWith(open);
      tr.cells[4].prepend(fulfilmentBadge(x.status));tr.cells[4].querySelector('.pill')?.remove();
      if(deliveryIsOverdue(x))tr.cells[4].prepend(fulfilmentBadge('overdue'));
    });
    compactFulfilmentTable(list.closest('table'));
    if (calendar && returnDay && originHash===location.hash && !$('#view-deliveries').hidden) deliveryCalendarView().openDay(returnDay);
  } catch (e) { if(req!==deliveriesReq)return;listError('deliveries', e);$('#deliveries-filter-summary').textContent=e.message||'Không tải được lịch giao hàng.';$('#deliveries-calendar').replaceChildren();$('#deliveries-product-lines').replaceChildren();$('#deliveries-retry').hidden=false; }
  finally { if(req===deliveriesReq)$('#deliveries-calendar').removeAttribute('aria-busy'); }
}
/** In từ lịch: GH theo đúng chuyến; ĐG chọn các phiếu của đơn vì không có liên kết 1–1 với chuyến. */
function deliverySlipButtons(x) {
  if (isWarehouse() || !canPage('order')) return '';
  return `<div class="delivery-slip-links"><button type="button" class="btn ghost small" data-ship-print-for="${esc(x.orderId)}" data-delivery-id="${esc(x.id)}" title="Xem / in phiếu giao hàng ${esc(x.deliveryNo)}">Phiếu giao hàng</button><button type="button" class="btn ghost small" data-pack-print-for="${esc(x.orderId)}" title="Chọn phiếu đóng gói của đơn / HĐKT này">Phiếu đóng gói</button></div>`;
}
/** Người nhận của chuyến giao: người nhận ghi trên chuyến, không có thì người liên hệ / SĐT của khách trên đơn (bấm để gọi). */
function deliveryReceiver(x) {
  const name = x.receiverName || x.customerContact || '', phone = x.receiverPhone || x.customerPhone || '';
  const tel = phone ? `<a href="tel:${esc(phone.replace(/[^\d+]/g, ''))}">${esc(phone)}</a>` : '';
  return [esc(name), tel].filter(Boolean).join(' · ') || '<span class="muted">—</span>';
}
// Kho: nút "Đã giao" to, không có "Huỷ" (chỉ nhân viên phụ trách / Manager huỷ chuyến – máy chủ cũng chặn).
const deliveryButtons = x => x.canConfirm!==false&&['planned', 'in_transit'].includes(x.status)
  ? `${x.status === 'planned' ? `<button class="btn ghost small" data-ship="${esc(x.id)}" data-to="in_transit">Đang giao</button>` : ''}<button class="btn ${isWarehouse() ? 'primary ship-done' : 'secondary small'}" data-ship="${esc(x.id)}" data-to="delivered" data-carrier="${esc(x.carrier||'')}" data-fee="${Number(x.shippingFee)||0}" data-ghn="${x.trackingCode&&/ghn|giao h[aà]ng nhanh/i.test(x.carrier||'')?'1':''}">${isWarehouse() ? '✅ Đã giao' : 'Đã giao'}</button>${isWarehouse()||x.canCancel===false ? '' : `<button class="btn ghost small" data-ship="${esc(x.id)}" data-to="cancelled">Huỷ</button>`}` : '';
const deliveryConfirmation=x=>x.confirmedBy&&x.confirmedAt?`<small class="ship-confirmation">Xác nhận ${esc(DELIVERY_STATUS[x.confirmedStatus]?.[0]||'giao hàng')} · ${esc(x.confirmedByName||x.confirmedBy)} · ${esc(new Date(x.confirmedAt).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'}))}</small>`:'';
/** Ảnh xác nhận đã giao (hàng đã giao / biên bản ký nhận) – bấm để xem lớn. */
const deliveryPhotos = x => x.photos?.length ? `<span class="ship-photos">${x.photos.map((u, i) => `<a href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u)}" alt="Ảnh giao hàng ${i + 1}" loading="lazy"></a>`).join('')}</span>` : '';
// ----- công nợ
/** Bộ lọc chi tiết trang Công nợ (máy chủ lọc trước khi cộng tổng). */
const RECEIVABLE_FILTERS = ['source', 'kind', 'owner', 'branch', 'invoice', 'delivery', 'from', 'to'];
let receivablesReq = 0;
async function loadReceivables() {
  $('#receivables-list').innerHTML = skeleton(9);
  try {
    const status = $('#receivables-filters .chip.active')?.dataset.status ?? '';
    const params = new URLSearchParams({ q: $('#receivables-search').value });
    if (status) params.set('status', status);
    for (const k of RECEIVABLE_FILTERS) { const v = $('#receivables-' + k).value; if (v) params.set(k, v); }
    const req = ++receivablesReq, d = await api('/receivables?' + params);
    if (req !== receivablesReq) return;
    fillOrderFilter('#receivables-owner', 'Tất cả nhân viên', d.filterOptions?.owners);
    fillOrderFilter('#receivables-branch', 'Tất cả chi nhánh', d.filterOptions?.branches);
    const a = d.totals.aging || { d30: 0, d60: 0, over60: 0 };
    $('#receivable-stats').innerHTML = [['Phải thu', d.totals.due, ''], ['Đã thu', d.totals.paid, ''], ['Còn lại', d.totals.balance, ''], ['Quá hạn', d.totals.overdue, d.totals.overdue > 0 ? 'danger-text' : '']]
      .map(([t, v, c]) => `<article class="stat"><small>${t}</small><strong class="${c}">${money(v)}</strong></article>`).join('')
      // Tuổi nợ quá hạn: 1–30 / 31–60 / trên 60 ngày.
      + (d.totals.overdue > 0 ? `<article class="stat aging-stat"><small>Tuổi nợ quá hạn</small><span><b>1–30 ngày</b> ${money(a.d30)}</span><span><b>31–60 ngày</b> ${money(a.d60)}</span>` + (a.d90 === undefined ? `<span class="${a.over60 ? 'danger-text' : ''}"><b>Trên 60 ngày</b> ${money(a.over60)}</span>` : `<span class="${a.d90 ? 'danger-text' : ''}"><b>61–90 ngày</b> ${money(a.d90)}</span><span class="${a.over90 ? 'danger-text' : ''}"><b>Trên 90 ngày</b> ${money(a.over90)}</span>`) + '</article>' : '');
    state.receivables = d.receivables;
    fillList('receivables', d.receivables.map(r => `<tr class="clickable" data-href="${docHref(r.orderId, r.contractNo)}">
      <td>${esc(r.customerName)}<small>${docLink(r.orderId, r.orderNo, r.contractNo)} · ${fmtDate(r.orderDate)}${r.ownerName ? ' · ' + esc(r.ownerName) : ''}</small></td><td>${pill(DEBT_STATUS, r.status)}</td>
      <td>${r.aging?.oldestDue ? `<span class="danger-text">Quá ${r.aging.overdueDays} ngày</span><small>hạn ${fmtDate(r.aging.oldestDue)}</small>` : r.nextDueDate ? fmtDate(r.nextDueDate) : r.status === 'paid' ? '—' : '<span class="muted">Chưa có hạn</span>'}</td>
      <td>${r.invoiceNo?.trim() ? esc(r.invoiceNo) : r.invoiceStatus === 'requested' ? '<span class="pill warn">Chờ xuất</span>' : '<span class="muted">Chưa xuất</span>'}</td>
      <td>${r.deliveryStatus ? pill(DELIVERY_STATUS, r.deliveryStatus) : '<span class="muted">—</span>'}<small>${esc(r.deliveryCarrier || '')}</small></td>
      <td class="right num">${money(r.due)}</td><td class="right num">${money(r.paid)}</td><td class="right num">${r.balance<0?`Khách trả dư ${money(-r.balance)}`:money(r.balance)}</td>
      <td class="right num ${r.overdue ? 'danger-text' : ''}">${r.overdue ? money(r.overdue) + `<button type="button" class="btn ghost small remind-btn" data-remind="${esc(r.orderId)}">Nhắc nợ</button>` : '—'}</td></tr>`),
      status === 'paid' ? 'Chưa có đơn nào đã thu đủ.' : status === 'overdue' ? 'Không có công nợ quá hạn.' : 'Không còn công nợ phải thu. Công nợ xuất hiện khi có đơn hàng / HĐKT đã duyệt.');
  } catch (e) { listError('receivables', e); }
}
for (const k of RECEIVABLE_FILTERS) $('#receivables-' + k).addEventListener('change', loadReceivables);
/** Nội dung nhắc nợ soạn sẵn từ dòng công nợ (người dùng tự gửi – không tự động gửi cho khách). */
function debtReminderText(r) {
  const doc = r.contractNo || r.orderNo, late = r.aging?.oldestDue ? `đã quá hạn ${r.aging.overdueDays} ngày (hạn ${fmtDate(r.aging.oldestDue)})` : 'đã đến hạn';
  return `Kính gửi ${r.customerName},\nKhoản thanh toán của ${r.contractNo ? 'hợp đồng' : 'đơn hàng'} ${doc} ${late}.\n`
    + `Số tiền quá hạn: ${money(r.overdue)}. Tổng còn phải thanh toán: ${money(r.balance)}.\n`
    + 'Quý khách vui lòng thanh toán hoặc phản hồi giúp nếu đã chuyển khoản. Xin cảm ơn!';
}
$('#receivables-list').addEventListener('click', e => {
  const b = e.target.closest('[data-remind]'); if (!b) return;
  const r = state.receivables?.find(x => x.orderId === b.dataset.remind); if (!r) return;
  const dlg = document.createElement('dialog'); dlg.className = 'acct-quick';
  const form = document.createElement('form'), title = document.createElement('h2'), text = document.createElement('textarea'), foot = document.createElement('div'), hint = document.createElement('p');
  form.method = 'dialog'; title.textContent = 'Nhắc nợ · ' + r.customerName; text.value = debtReminderText(r); text.rows = 7; text.setAttribute('aria-label', 'Nội dung nhắc nợ');
  hint.className = 'muted small'; hint.textContent = 'Sửa nội dung nếu cần rồi chép gửi qua Zalo / email. Hệ thống không tự gửi cho khách.';
  foot.className = 'acct-quick-foot';
  const copy = document.createElement('button'); copy.type = 'button'; copy.className = 'btn primary'; copy.textContent = 'Chép nội dung';
  copy.addEventListener('click', async () => { try { await navigator.clipboard.writeText(text.value); toast('Đã chép nội dung nhắc nợ.'); } catch { text.select(); toast('Trình duyệt chặn chép tự động – bấm giữ để chép.', 'err'); } });
  const close = document.createElement('button'); close.type = 'submit'; close.className = 'btn secondary'; close.textContent = 'Đóng';
  foot.append(close);
  const phone = String(r.phone || '').replace(/\D/g, '');
  if (phone.length >= 9) { const zalo = document.createElement('a'); zalo.className = 'btn secondary'; zalo.href = 'https://zalo.me/' + phone; zalo.target = '_blank'; zalo.rel = 'noopener'; zalo.textContent = 'Mở Zalo ' + phone; foot.append(zalo); }
  foot.append(copy); form.append(title, hint, text, foot); dlg.append(form);
  dlg.addEventListener('close', () => dlg.remove()); document.body.append(dlg); dlg.showModal(); text.focus();
});
$('#receivables-clear').addEventListener('click', () => { for (const k of RECEIVABLE_FILTERS) $('#receivables-' + k).value = ''; $('#receivables-search').value = ''; loadReceivables(); });
/** Số trên nút "Chờ xuất hoá đơn" (ẩn khi 0). */
function invoiceCount(key, n) { const c = $(`#${key}-filters [data-invoice-count]`); if (c) c.textContent = n ? String(n) : ''; }
for (const [key, reload] of [['orders', () => { ordersPager?.reset(); loadOrders(); }], ['contracts', () => { contractsPager?.reset(); loadContracts(); }]])
  $(`#${key}-filters`).addEventListener('click', e => {
    const chip = e.target.closest('.chip'); if (!chip) return;
    $$(`#${key}-filters .chip`).forEach(c => { c.classList.toggle('active', c === chip); c.setAttribute('aria-pressed', String(c === chip)); });
    reload();
  });
$('#orders-search').addEventListener('input', debounce(() => { ordersPager?.reset(); loadOrders(); }));
// HĐKT: cùng bộ lọc như trang Đơn hàng (trạng thái, nhân viên, khoảng ngày) + pháp nhân; dòng tổng chạy theo bộ lọc.
$('#contracts-status-tabs').addEventListener('click', e => {
  const chip = e.target.closest('.chip'); if (!chip) return;
  $$('#contracts-status-tabs .chip').forEach(c => { c.classList.toggle('active', c === chip); c.setAttribute('aria-pressed', String(c === chip)); });
  contractsPager?.reset(); loadContracts();
});
const CONTRACT_FILTER_IDS = ['#contracts-entity', '#contracts-owner', '#contracts-date-by', '#contracts-from', '#contracts-to'];
for (const id of CONTRACT_FILTER_IDS) $(id).addEventListener('change', () => { contractsPager?.reset(); loadContracts(); });
$('#contracts-clear').addEventListener('click', () => {
  for (const id of CONTRACT_FILTER_IDS) $(id).value = '';
  $('#contracts-date-by').value = 'created'; $('#contracts-search').value = '';
  $$('#contracts-status-tabs .chip').forEach((c, i) => { c.classList.toggle('active', i === 0); c.setAttribute('aria-pressed', String(i === 0)); });
  $$('#contracts-filters .chip').forEach((c, i) => { c.classList.toggle('active', i === 0); c.setAttribute('aria-pressed', String(i === 0)); });
  contractsPager?.reset(); loadContracts();
});
$('#orders-status-tabs').addEventListener('click', e => {
  const chip = e.target.closest('.chip'); if (!chip) return;
  $$('#orders-status-tabs .chip').forEach(c => { c.classList.toggle('active', c === chip); c.setAttribute('aria-pressed', String(c === chip)); });
  ordersPager?.reset(); loadOrders();
});
for (const id of ['#orders-source', '#orders-owner', '#orders-branch', '#orders-from', '#orders-to']) $(id).addEventListener('change', () => { ordersPager?.reset(); loadOrders(); });
$('#orders-clear').addEventListener('click', () => {
  for (const id of ['#orders-source', '#orders-owner', '#orders-branch', '#orders-from', '#orders-to']) $(id).value = '';
  $('#orders-search').value = '';
  $$('#orders-status-tabs .chip').forEach((c, i) => { c.classList.toggle('active', i === 0); c.setAttribute('aria-pressed', String(i === 0)); });
  $$('#orders-filters .chip').forEach((c, i) => { c.classList.toggle('active', i === 0); c.setAttribute('aria-pressed', String(i === 0)); });
  ordersPager?.reset(); loadOrders();
});
$('#orders-export').addEventListener('click', async e => {
  const b = e.currentTarget, label=b.textContent; b.disabled = true; b.textContent='Đang xuất…';
  try {
    const d = await api('/orders?' + ordersQuery(true));
    if (!d.orders.length) return toast('Không có đơn hàng để xuất.', 'err');
    if(d.total>d.orders.length)throw Error(`Bộ lọc có ${d.total} đơn, vượt giới hạn xuất ${d.orders.length} đơn/lần. Anh/chị thu hẹp khoảng ngày hoặc bộ lọc để xuất đủ dữ liệu.`);
    await downloadExcel('danh-sach-don-hang',orderListExportSheets(d.orders,{
      source:o=>ORDER_SOURCE[o.orderSource]||o.orderSource,
      status:o=>ORDER_STATUS[o.status === 'draft' && o.submittedAt === null ? 'unsubmitted' : o.status]?.[0]||o.status,
      delivery:o=>DELIVERY_STATUS[o.deliveryStatus]?.[0]||(o.orderSource === 'ghn' ? 'Chờ tạo vận đơn' : ''),
    }));
  } catch (ex) { toast(ex.message, 'err'); } finally { b.disabled = false; b.textContent=label; }
});
bindContractExport({button:$('#contracts-export'),api,downloadExcel,toast,labels:{
 order:k=>ORDER_STATUS[k.orderStatus==='draft'&&!k.submittedAt?'unsubmitted':k.orderStatus]?.[0]||k.orderStatus,
 contract:k=>CONTRACT_STATUS[k.status]?.[0]||k.status,
 payment:k=>PAY_STATE[k.receivable?.payState]?.[0]||'',
 invoice:k=>INVOICE_STATUS[k.invoiceStatus||'none']?.[0]||'',
}});
$('#contracts-search').addEventListener('input', debounce(() => { contractsPager?.reset(); loadContracts(); }));
$('#deliveries-search').addEventListener('input', debounce(loadDeliveries, 350));
$('#deliveries-retry').addEventListener('click', loadDeliveries);
for (const key of ['customer','product','receiver','address']) $('#deliveries-'+key).addEventListener('input', debounce(loadDeliveries, 350));
$('#receivables-search').addEventListener('input', debounce(loadReceivables));
// ---------------------------------------------------------------- Sổ thu / chi
const PAY_METHOD = { transfer: 'Chuyển khoản', cash: 'Tiền mặt', other: 'Khác' };
const CASHBOOK_STATUS = { posted: 'Đã ghi nhận', pending: 'Chờ duyệt', voided: 'Đã huỷ' };
const CASHBOOK_SOURCE = { other_income: 'Thu khác', cash_in: 'Rút két', petty_expense: 'Chi vặt', advance: 'Tạm ứng', cash_out: 'Nộp két' };
async function loadCashbook() {
  if (!$('#cashbook-from').value) { const t = todayIso(); $('#cashbook-from').value = t.slice(0, 8) + '01'; $('#cashbook-to').value = t; }
  $('#cashbook-list').innerHTML = skeleton(7);
  try {
    const d = await api(`/cashbook?from=${$('#cashbook-from').value}&to=${$('#cashbook-to').value}`);
    state.cashbook = d;
    const select = $('#cashbook-creator'), selected = select.value;
    const creators = new Map(d.entries.map(e => [cashbookCreator(e), e.createdByName || 'Không rõ người tạo']));
    if (selected && !creators.has(selected)) creators.set(selected, select.selectedOptions[0].textContent);
    select.innerHTML = '<option value="">Tất cả người tạo</option>' + [...creators].sort((a, b) => a[1].localeCompare(b[1], 'vi'))
      .map(([id, name]) => `<option value="${esc(id)}">${esc(name)}</option>`).join('');
    select.value = selected;
    renderCashbook();
  } catch (e) { $('#cashbook-stats').innerHTML = ''; listError('cashbook', e); }
}
function cashbookCreator(entry) { return entry.createdBy || entry.createdByName || '__unknown'; }
function cashbookRows() {
  const d = state.cashbook, kind = $('#cashbook-kind .chip.active')?.dataset.kind || '', method = $('#cashbook-method').value,
    status = $('#cashbook-status').value, creator = $('#cashbook-creator').value, q = normalize($('#cashbook-search').value);
  return (d?.entries || []).filter(e => (!kind || e.kind === kind) && (!method || e.method === method) && (!status || (e.status || (e.voided ? 'voided' : 'posted')) === status)
    && (!creator || cashbookCreator(e) === creator)
    && (!q || normalize(`${e.partner} ${e.docNo} ${e.reference} ${e.note} ${CASHBOOK_SOURCE[e.source] || ''}`).includes(q)));
}
function renderCashbook() {
  const d = state.cashbook; if (!d) return;
  const rows = cashbookRows(), posted = rows.filter(e => (e.status || (e.voided ? 'voided' : 'posted')) === 'posted');
  const sum = (kind, method) => posted.filter(e => e.kind === kind && (!method || e.method === method)).reduce((total, e) => total + e.amount, 0);
  const t = { in: sum('in'), out: sum('out'), net: sum('in') - sum('out') };
  const m = Object.fromEntries(['cash', 'transfer'].map(method => [method, { in: sum('in', method), out: sum('out', method) }]));
  $('#cashbook-stats').innerHTML = [['Tổng thu', t.in, 'paid-text', `CK ${money(m.transfer.in)} · TM ${money(m.cash.in)}`], ['Tổng chi', t.out, 'danger-text', `CK ${money(m.transfer.out)} · TM ${money(m.cash.out)}`],
    ['Chênh lệch thu − chi', t.net, t.net < 0 ? 'danger-text' : '', `${fmtDate(d.from)} – ${fmtDate(d.to)}`]]
    .map(([k, v, c, note]) => `<article class="stat"><small>${k}</small><strong class="${c}">${money(v)}</strong><span class="muted">${note}</span></article>`).join('');
  fillList('cashbook', rows.map(e => { const status = e.status || (e.voided ? 'voided' : 'posted'); return `<tr class="${status === 'voided' ? 'payment-voided' : ''}">
    <td>${fmtDate(e.date)}</td><td>${e.link && linkAllowed(e.link) ? `<a href="${esc(e.link)}"><b>${esc(e.docNo)}</b></a>` : `<b>${esc(e.docNo)}</b>`}</td>
    <td>${e.kind === 'in' ? '<span class="pill ok">Phiếu thu</span>' : '<span class="pill warn">Phiếu chi</span>'}<small>${esc(CASHBOOK_SOURCE[e.source] || '')}</small></td>
    <td>${esc(e.partner || '—')}<small>${esc(e.note || '')}</small></td>
    <td>${PAY_METHOD[e.method] || e.method || '—'}${e.reference ? `<small>${esc(e.reference)}</small>` : ''}</td>
    <td class="right num paid-text">${e.kind === 'in' ? money(e.amount) : '—'}</td><td class="right num danger-text">${e.kind === 'out' ? money(e.amount) : '—'}</td>
    <td>${status === 'posted' ? '<span class="pill ok">Đã ghi nhận</span>' : status === 'pending' ? '<span class="pill warn">Chờ duyệt</span>' : '<span class="pill danger">Đã huỷ</span>'}${e.voidReason ? `<small>${esc(e.voidReason)}</small>` : ''}</td>
    <td>${esc(e.createdByName)}</td></tr>`; }),
    'Không có phiếu thu / chi phù hợp với bộ lọc.');
}
for (const id of ['#cashbook-from', '#cashbook-to']) $(id).addEventListener('change', loadCashbook);
$('#cashbook-search').addEventListener('input', debounce(renderCashbook, 150));
for (const id of ['#cashbook-method', '#cashbook-status', '#cashbook-creator']) $(id).addEventListener('change', renderCashbook);
$('#cashbook-kind').addEventListener('click', e => {
  const chip = e.target.closest('.chip'); if (!chip) return;
  $$('#cashbook-kind .chip').forEach(c => { c.classList.toggle('active', c === chip); c.setAttribute('aria-pressed', String(c === chip)); });
  renderCashbook();
});
$('#cashbook-export').addEventListener('click', async e => {
  const rows = cashbookRows(), b = e.currentTarget; if (!rows.length) return toast('Không có dòng để xuất.', 'err');
  b.disabled = true;
  try {
    await downloadExcel('so-thu-chi', [{ name: 'Sổ thu chi', widths: [12, 8, 32, 20, 14, 18, 14, 14, 18, 26, 26],
      header: ['Ngày', 'Loại', 'Khách / NCC', 'Chứng từ', 'Hình thức', 'Mã giao dịch', 'Thu', 'Chi', 'Người ghi', 'Ghi chú', 'Đã huỷ (lý do)'],
      rows: rows.map(r => { const posted = (r.status || (r.voided ? 'voided' : 'posted')) === 'posted'; return [r.date, r.kind === 'in' ? 'Thu' : 'Chi', r.partner, r.docNo, PAY_METHOD[r.method] || r.method, r.reference, r.kind === 'in' && posted ? r.amount : 0, r.kind === 'out' && posted ? r.amount : 0,
        r.createdByName, r.note, r.voided ? r.voidReason || 'Đã huỷ' : '']; }) }]);
  } catch (ex) { toast(ex.message, 'err'); } finally { b.disabled = false; }
});
$('#due-repair-open').addEventListener('click', () => openDueRepair({ api, toast, confirmBox, esc, money, onDone: loadReceivables }));
$('#receivables-export').addEventListener('click', async e => {
  const rows = state.receivables || [], b = e.currentTarget; if (!rows.length) return toast('Không có dòng công nợ để xuất.', 'err');
  b.disabled = true;
  try {
    await downloadExcel('cong-no', [{ name: 'Công nợ', widths: [34, 18, 16, 14, 14, 16, 12, 14, 14, 14, 14, 14, 12, 14, 14, 14, 18],
      header: ['Khách hàng', 'Số đơn / HĐKT', 'Phụ trách', 'Ngày đặt', 'Tình trạng', 'Số hoá đơn', 'Giao hàng', 'Phải thu', 'Đã thu', 'Còn lại', 'Quá hạn', 'Hạn thu kế tiếp', 'Số ngày quá hạn', 'Quá hạn 1–30', 'Quá hạn 31–60', 'Quá hạn >60', 'Điện thoại'],
      rows: rows.map(r => [r.customerName, r.contractNo ? 'HĐKT ' + r.contractNo : r.orderNo, r.ownerName || '', r.orderDate, DEBT_STATUS[r.status]?.[0] || r.status, r.invoiceNo || '', DELIVERY_STATUS[r.deliveryStatus]?.[0] || '',
        r.due, r.paid, r.balance, r.overdue, r.nextDueDate || '', r.aging?.overdueDays || 0, r.aging?.buckets.d30 || 0, r.aging?.buckets.d60 || 0, r.aging?.buckets.over60 || 0, r.phone || '']) }]);
  } catch (ex) { toast(ex.message, 'err'); } finally { b.disabled = false; }
});
$('#receivables-filters').addEventListener('click', e => {
  const chip = e.target.closest('.chip'); if (!chip) return;
  $$('#receivables-filters .chip').forEach(c => { c.classList.toggle('active', c === chip); c.setAttribute('aria-pressed', String(c === chip)); });
  loadReceivables();
});
for (const chip of $$('#deliveries-status .chip')) chip.setAttribute('data-mobile-navigation','');
for (const id of ['#deliveries-from', '#deliveries-to', ...DELIVERY_FILTERS.map(k => '#deliveries-' + k)]) $(id).addEventListener('change', loadDeliveries);
$('#deliveries-clear').addEventListener('click', () => {
  for (const k of DELIVERY_FILTERS) $('#deliveries-' + k).value = '';
  $('#deliveries-search').value = '';
  $$('#deliveries-status .chip').forEach((c, i) => { c.classList.toggle('active', i === 0); c.setAttribute('aria-pressed', String(i === 0)); });
  loadDeliveries();
});
$('#deliveries-status').addEventListener('click', e => {
  const chip = e.target.closest('.chip'); if (!chip) return;
  $$('#deliveries-status .chip').forEach(c => { c.classList.toggle('active', c === chip); c.setAttribute('aria-pressed', String(c === chip)); });
  loadDeliveries();
});
// Bấm cả dòng để mở đơn (trừ khi bấm nút/liên kết trong dòng).
document.addEventListener('click', e => {
  const tr = e.target.closest('tr[data-href]'); if (!tr || e.target.closest('a, button')) return;
  go(tr.dataset.href);
});
// Nhãn phường / xã của địa chỉ giao: bấm để chọn hoặc sửa (áp cho mọi chuyến cùng địa chỉ).
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-area-address]'); if (!b) return;
  e.preventDefault();
  try { const saved = await pickAddressArea({ api, esc, toast }, b.dataset.areaAddress); if (saved) { toast('Đã lưu phường / xã: ' + saved.ward.name); loadDeliveries(); } } catch (ex) { toast(ex.message, 'err'); }
});
// Đổi trạng thái chuyến giao (trang Lịch giao và trang đơn).
document.addEventListener('click', async e => {
  const b = e.target.closest('button[data-ship][data-to]'); if (!b) return;
  const dayDialog = b.closest('.dc-day-dialog');
  const current = () => !dayDialog || (dayDialog.open && b.isConnected && !$('#view-deliveries').hidden);
  if (b.disabled || !current()) return;
  const to = b.dataset.to, label = DELIVERY_STATUS[to][0];
  // "Đã giao": chụp ảnh hàng đã giao hoặc biên bản ký nhận (kho bắt buộc 1 ảnh, người khác tuỳ chọn).
  let photos = [], extra = {};
  if (to === 'delivered') {
    photos = await photoBox({ title: 'Xác nhận đã giao', ok: 'Đã giao', min: isWarehouse() ? 1 : 0,
      cost: b.dataset.ghn ? null : { carrier: b.dataset.carrier || '', fee: Number(b.dataset.fee) || 0 },
      text: 'Chụp ảnh hàng đã giao hoặc biên bản có chữ ký người nhận (1–3 ảnh). Số lượng đã giao sẽ cộng vào đơn và không đổi lại được.' });
    if (!photos) return;
    extra = photos.cost || {};
  } else if (to === 'cancelled' && !await confirmBox('Huỷ chuyến giao này?', { title: label, ok: label, danger: true })) return;
  if (!current()) return;
  const controls = dayDialog ? $$('button',b.closest('article')) : [b];
  controls.forEach(button=>button.disabled=true);
  const snapshot = dayDialog ? {calendarDay:b.dataset.calendarDay,calendarVersion:b.dataset.calendarVersion} : {};
  try { const r = await api(`/deliveries/${encodeURIComponent(b.dataset.ship)}/status`, 'PUT', { status: to, ...snapshot, ...extra, ...(photos.length ? { photos } : {}) }); toast('Đã cập nhật: ' + label + ghnCancelNote(r), r?.ghnCancel?.errors?.length ? 'err' : undefined); if (!$('#view-order').hidden) openOrder(sales.order.id); else if (!$('#view-deliveries').hidden) loadDeliveries(current()?b.dataset.calendarDay:null); }
  catch (ex) {
    if(dayDialog && current()) {
      let error = dayDialog.querySelector('[role=alert]');
      if(!error){ error=document.createElement('p'); error.className='danger-text'; error.role='alert'; dayDialog.querySelector('.modal-head').after(error); }
      error.textContent=ex.message;
    } else toast(ex.message,'err');
    controls.forEach(button=>button.disabled=false);
  }
});

// ----- chi tiết đơn
const sales = { order: null, detail: null };
// ----- Thông báo (Web Push như web cũ) + trang TỰ LÀM MỚI khi khách gửi báo giá / đặt hàng / hỏi tồn
var dataRefresh = setupDataRefresh({
  read: path => api(path, 'GET', undefined, { fresh: true }), refresh: () => refreshData(),
  enabled: () => !!state.user,
  blocked: () => (location.hash.startsWith('#/shift-reports') && !!document.activeElement?.closest('.srp-filters')) || (location.hash.startsWith('#/pos') && !!posUi?.dirty()) || (!$('#view-editor').hidden && editor.dirty) || saving || !!document.querySelector('dialog[open], #order-pack[data-opening]'),
  routeKey: () => location.hash,
  // Chỉ so dữ liệu của trang đang xem (đã có mốc qua observe). Trước đây mọi trang còn đọc thêm cả /quotes, /orders, /contracts
  // sau mỗi nhịp có thay đổi: log 07/12 ~7.650 lượt/ngày (hơn nửa tải của ba danh sách) chỉ để so sánh, không hiện ra đâu.
  primaryPaths: () => location.hash.startsWith('#/cash') ? ['/cash'] : location.hash.startsWith('#/pos') ? ['/pos/options'] : isWarehouse() && !location.hash.startsWith('#/home') ? ['/packing?status=sent'] : [],
  onDeferred: () => toast('Có dữ liệu mới. Trang sẽ cập nhật sau khi anh/chị lưu thay đổi và đóng biểu mẫu.'),
  // Không tự hỏi định kỳ / khi quay lại tab: `pulse` (GET /pulse mỗi 30 giây) gọi tick() khi máy chủ báo có thay đổi.
  schedule: () => 0, cancel: () => {}, wakeOnFocus: false,
});
// Điện thoại: kéo xuống đầu danh sách để tải lại (đúng hàm làm mới của trang), vuốt mép trái quay lại, kéo bảng trượt để đóng (app-feel.js).
installAppFeel({ refresh: () => refreshData(), busy: () => saving || (!$('#view-editor').hidden && editor.dirty) || (location.hash.startsWith('#/pos') && !!posUi?.dirty()) });
var homeNotifications = createNotificationFeed({api,identity:()=>JSON.stringify([token,state.user?.role,state.user?.positionId,state.user?.perms,state.user?.approver])});
var notifier = setupNotifications({
  api:homeNotifications.read, root: $('#staff-bell'),
  onNew(notes) {
    for (const n of notes.slice(0, 3)) toast(`${n.title}: ${n.body}`);
    dataRefresh.request(); dataRefresh.tick();
  },
  onOpen(n) { const h = (n.url || '').split('#')[1]; if (h) go('#' + h); },
  isManager: () => isManager(),
  poll: false,
});
var pulse = setupPulse({ api, onData: () => dataRefresh.tick(), onTick: () => sepayUi?.refresh(), onNotify: () => notifier.check(), onChat: n => chatView().badge(n) }); // eslint-disable-line no-var -- showAuth() dừng nhịp trước khi khởi tạo xong
/** Bảng công việc (trial-ui/tasks.js) – khởi tạo khi cần (sau đăng nhập). */
var tasksUi = null; // eslint-disable-line no-var -- dùng được trước dòng này (khởi động sau đăng nhập)
var centerUi = null;
function customerScreen(query='') {
  const center=new URLSearchParams(query).get('tab')==='center';
  $('#customer-center').hidden=!center;$('#customer-directory').hidden=center;
  for(const a of $$('[data-customer-tab]')){const active=a.dataset.customerTab===(center?'center':'list');a.classList.toggle('active',active);if(active)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');}
  if(!center){centerUi?.invalidate();return loadCustomers();}
  centerUi ||= initCustomerCenter({root:$('#customer-center'),api,canCare:()=>can('page.care'),user:()=>state.user,openCare:(data,after)=>careView().openForm(data,after),toast});
  return centerUi.load();
}

/** Chăm sóc khách hàng (trial-ui/care.js). */
var careUi = null; // eslint-disable-line no-var
var dashboardUi = null;
/** Phân tích lợi nhuận: chỉ Manager (máy chủ kiểm tra lại). */
var profitUi = null;
function profitView() { return profitUi ||= initProfit({ api, root: $('#view-profit'), toast, esc, money }); }
var tripsUi = null;
function tripsView() { return tripsUi ||= initDeliveryTrips({ api, root: $('#view-trips'), toast, esc, money }); }
function dashboardView() { return dashboardUi ||= initDashboard({ api, root: $('#view-dashboard'), isManager, canOpenQuotes: () => can('page.quotes'), money, user:()=>state.user }); }
var storeUi = null;
/** Báo cáo Cửa hàng trưởng: trang #/store-reports + hộp nhắc việc 30 phút (chỉ CHT được gán). */
/** Báo cáo tuần Sale / Sale Admin: trang #/weekly-reports + nhắc tuần trước chưa nộp. */
var weeklyUi = null, monthlyUi = null;
function weeklyView() { return weeklyUi ||= initWeeklyReports({ api, root: $('#view-weekly-reports'), toast, esc, go, money, user: () => state.user }); }
function monthlyView() { return monthlyUi ||= initWeeklyReports({ api, root: $('#view-monthly-reports'), toast, esc, go, money, user: () => state.user, monthlyOnly: true }); }
function storeView() { return storeUi ||= initStoreReports({ api, root: $('#view-store-reports'), toast, esc, go, money, confirmBox, userId: () => state.user?.id }); }
var feedbackUi = null;
/** Góp ý phần mềm: trang #/feedback + nút trong menu tài khoản (mở ở mọi trang, tự ghi trang đang dùng). */
function feedbackView() { return feedbackUi ||= initFeedback({ api, root: $('#view-feedback'), toast, esc, go, fmtDate,
  compressPhoto: f => compressImage(f, [[1600, .75], [1280, .72], [1024, .68], [800, .62]], 600000, 'Ảnh quá lớn, chụp lại giúp.'), appVersion: () => $('#app-version')?.textContent || '' }); }
var aiChatUi = null;
function aiChatView() { return aiChatUi ||= initAiChat({ api, root: $('#view-ai-chat'), toast, esc, fmtDate }); }
var suppliersUi = null;
function suppliersView() { return suppliersUi ||= initSuppliers({ api, root: $('#view-suppliers'), toast, confirmBox, canLinkAccounts: isManager, identity:()=>JSON.stringify([token,state.user?.id]) }); }
var inventoryUi = null;
var khoHomeUi = null; // hoisted: unauthenticated startup can call showAuth before this section
let stockLookupUi = null;
var warehouseAssignmentUi=typeof initWarehouseAssignment==='function'?initWarehouseAssignment({api,toast,identity:()=>JSON.stringify([token,state.user?.id]),isManager:()=>state.user?.role==='manager',onSaved:()=>{if(location.hash==='#/kho')khoHome().load();}}):null;
function khoHome() { return khoHomeUi ||= initWarehouseWorkspace({api,root:$('#view-kho'),toast,identity:()=>JSON.stringify([token,state.user?.id]),assign:taskId=>warehouseAssignmentUi?.open(taskId),legacy:root=>initKhoHome({api,root,today:todayIso})}); }
function stockLookup() { return stockLookupUi ||= initStockLookup({ api, root: $('#view-stock-lookup') }); }
var stocktakeUi;
function stocktakeView() { return stocktakeUi ||= initStocktake({ api, root: $('#view-stocktake'), toast, confirmBox, userId: () => state.user?.id, createProduct: () => productAdmin().openCreate(), ensureCatalog: loadCatalogSnapshot, findProducts: q => catalog.items ? searchCatalog(catalog.items, {q}) : null }); }
function inventoryView() { return inventoryUi ||= initInventory({ api, root: $('#view-inventory'), toast, confirmBox }); }
var transfersUi = null, stockMovesUi = null, sellerConfigUi = null;
function transfersView() {
  return transfersUi ||= initTransfers({ api, root: $('#view-transfers'), toast, go, isManager, confirmBox,
    printTransfer: t => openSlipPrint({ kind: 'transfer', choices: [{ value: '', label: t.transferNo }], initial: '', build: () => transferPrintData(t, state.user?.name || '') }) });
}
function stockMovesView() { return stockMovesUi ||= initStockMoves({ api, root: $('#view-stock-moves'), toast, createPager, linkAllowed }); }
function sellerConfigView() { if (!sellerConfigUi) { const box = document.createElement('div'); $('#view-permissions').append(box); box.id = 'seller-config-box'; sellerConfigUi = initSellerConfig({ api, root: box, toast }); } return sellerConfigUi; }
var permissionsUi = null;
function permissionsView() { return permissionsUi ||= initPermissions({ api, root: $('#view-permissions'), toast, confirmBox }); }
var purchasesUi = null;
var earlyRequestUi = null;
function earlyRequestPage() { return earlyRequestUi ||= initEarlyRequestPage({api,root:$('#view-early-requests'),go,today:todayIso,toast}); }
function purchasesView() { return purchasesUi ||= initPurchases({ api, root: $('#view-purchases'), toast, confirmBox, money, go, today: todayIso, kho: isWarehouse,
  compressPhoto: f => compressImage(f, [[1280, .72], [1024, .68], [800, .62], [640, .6]], 450000, 'Ảnh quá lớn, chụp lại giúp.') }); }
// Sơ đồ quy trình: cấu hình ở flow-config.js; `openers` nối nút nhanh của khối với hộp thoại có sẵn của app.
var flowUi = null;
function flowView() {
  return flowUi ||= initFlowMap({ api, root: $('#view-flow'), go, confirmBox, toast, money, openers: {
    'new-quote': () => openNewQuote(),
    'new-customer': () => openCustomer(),
    'new-care': done => careView().openForm({}, done),
  } });
}
function careView() { return careUi ||= initCare({ api, toast, confirmBox, isManager, userId: () => state.user?.id, userName: () => state.user?.name, root: $('#view-care') }); }
function tasksView() { return tasksUi ||= initTasks({ approvalFeed: sharedApprovalFeed(), onCreated:()=>homeUi?.refresh(), api, toast, confirmBox, go, isManager, canApprove, userId: () => state.user?.id, positionId: () => state.user?.positionId, sendOnce }); }
/** Tin nhắn nội bộ (trial-ui/chat.js). */
var chatUi = null; // eslint-disable-line no-var
var approvalFeed = null;
function sharedApprovalFeed() { return approvalFeed ||= createApprovalFeed({api,userId:()=>state.user?.id,canApprove}); }
function approvalView() { return approvalUi ||= initApprovalLauncher({approvalFeed:sharedApprovalFeed(),api,button:$('#approval-launcher'),badge:$('#approval-launcher-count'),canApprove,userId:()=>state.user?.id,go}); }
$('#quick-chat').addEventListener('click', () => {
  if (!state.user) return;
  const chat=chatView();
  if ($('#view-chat').hidden) chat.show(); else chat.hide();
});
function chatView() { return chatUi ||= initChat({ api, toast, isManager, userId: () => state.user?.id, compress: compressImage }); }
/** Tải lại dữ liệu đang xem sau khi đã kiểm tra các biểu mẫu chưa lưu. */
async function refreshData() {
  if (!state.user) return;
  if(location.hash.split('?')[0]==='#/home'){await Promise.allSettled([homeUi?.refresh(),approvalView().refresh()]);return;}
  const jobs = [approvalView().refresh(), loadBadges()];
  const [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  const [page, id] = path.split('/'), params = new URLSearchParams(query);
  // Danh sách báo giá chỉ tải lại khi đang xem (vào trang là route() tải mới).
  if (page === 'quotes' && !id) jobs.push(loadQuotes());
  else if (page === 'quotes' && id) { if (!editor.dirty && id !== 'new') jobs.push(openEditor(id)); }
  else if (page === 'orders') jobs.push(id ? openOrder(id) : loadOrders());
  else if (page === 'contracts') jobs.push(id ? openOrder(id) : loadContracts());
  else if (page === 'cash') jobs.push(cashView().load());
  else if (page === 'shift-reports') jobs.push(shiftReportsView().show(location.hash.split('?')[1]||''));
  else if (page === 'pos') { if (!posUi?.dirty()) jobs.push(posView().load()); }
  else if (page === 'kho') jobs.push(khoHome().load());
  else if (page === 'transfers') jobs.push(transfersView().load(id));
  else if (page === 'receiving') jobs.push(receivingView().load());
  else if (page === 'deliveries') jobs.push(loadDeliveries());
  else if (page === 'order-products') productOrdersView().load();
  else if (page === 'receivables') jobs.push(loadReceivables());
  else if (page === 'customers') jobs.push(id ? customerDetail().open(decodeURIComponent(id)) : customerScreen(query));
  else if (page === 'products') { if(id)jobs.push(productDetail().refresh());else jobs.push(loadProducts(),productAdmin().loadPending(),loadCatalogSnapshot()); }
  else if (page === 'staff' && isManager()) jobs.push(loadMembers(), loadSapoSync());
  else if (page === 'tasks') jobs.push(tasksView().load(id));
  else if (page === 'dashboard') jobs.push(dashboardView().load());
  else if (page === 'flow') jobs.push(flowView().load());
  else if (page === 'suppliers' && canEditSuppliers()) jobs.push(suppliersView().load());
  else if (page === 'purchases') jobs.push(purchasesView().load());
  else if (page === 'early-requests') jobs.push(earlyRequestPage().refresh());
  else if (page === 'care') jobs.push(careView().load(id ? decodeURIComponent(id) : ''));
  else if (page === 'stock-requests') jobs.push(loadStockRequests(id));
  else if (page === 'packing') jobs.push(openPacking(id ? decodeURIComponent(id) : ''));
  else if (page === 'members' && id) jobs.push(memberDetail().open(decodeURIComponent(id), params.get('month') || '', params.get('tab') || ''));
  else if (page === 'payroll') jobs.push(payrollBoard().open(params.get('month') || ''));
  await Promise.allSettled(jobs);
}

// ----- Khách hỏi tồn kho: nhân viên phụ trách trả lời (khách nhận thông báo)
let stockFilter = 'open';
const stockShortageExports = new Map();
/**
 * HUY HIỆU GỘP: một lượt GET /badges thay cho 4–5 lượt (việc, menu, tin nhắn, chăm sóc, khách hỏi tồn) mỗi lần trang làm mới.
 * Phần nào máy chủ không trả được (mất quyền, lỗi) thì phần đó tự gọi API riêng như trước; cả lượt lỗi thì gọi riêng từng phần.
 */
let badgeRequest = 0;
async function loadBadges({ startChat = false } = {}) {
  const request = ++badgeRequest, user = state.user;
  const parts = ['tasks', 'navigation', 'chat', ...(can('page.care') ? ['care'] : []), ...(can('page.stock-requests') ? ['stock'] : [])];
  let got = {};
  try { got = (await api('/badges?parts=' + parts.join(','))).parts || {}; } catch { /* gọi riêng từng phần bên dưới */ }
  if (request !== badgeRequest || user !== state.user) return;
  const ok = k => got[k] && !got[k].error ? got[k] : undefined;
  const chat = ok('chat')?.unread;
  await Promise.all([
    tasksView().badge(ok('tasks')),
    loadNavigationBadges(ok('navigation')),
    startChat ? chatView().startBadge(false, chat) : chatView().badge(chat),
    parts.includes('care') && careView().badge(ok('care')),
    parts.includes('stock') && loadStockBadge(ok('stock')),
  ]);
}
async function loadStockBadge(known) {
  if (!can('page.stock-requests')) return;
  try { const n = (known || await api('/stock-requests?status=open')).requests.length; $('#nav-stock-count').hidden = !n; $('#nav-stock-count').textContent = n; } catch { /* bỏ qua */ }
}
async function loadStockRequests(focusId) {
  stockShortageExports.clear();
  const box = $('#stock-req-list'); box.innerHTML = '<p class="muted card">Đang tải…</p>';
  try {
    const { requests } = await api('/stock-requests' + (stockFilter ? '?status=' + stockFilter : ''));
    const skus = [...new Set(requests.flatMap(r => r.items.map(i => i.sku)))];
    const stock = new Map();
    await loadHolds(true);
    for (let i = 0; i < skus.length; i += 200) { const d = await api('/products?skus=' + encodeURIComponent(skus.slice(i, i + 200).join(','))); applyCatalogMeta(d); for (const p of d.products) stock.set(p.sku, p); }
    for (const request of requests) stockShortageExports.set(request.id, shortageRows(request.items, stock, availableStock));
    $('#stock-req-empty').hidden = requests.length > 0;
    $('#nav-stock-count').hidden = stockFilter !== 'open' || !requests.length; $('#nav-stock-count').textContent = requests.length;
    box.innerHTML = requests.map(r => `<article class="card stock-req ${r.id === focusId ? 'focus' : ''}" data-req="${esc(r.id)}">
      <header><div><b>${esc(r.customerName)}</b> <span class="pill ${r.status === 'open' ? 'warn' : 'ok'}">${r.status === 'open' ? 'Chờ trả lời' : 'Đã trả lời'}</span>
        <small class="muted">${esc(r.askedBy)} · ${new Date(r.createdAt).toLocaleString('vi-VN')}</small></div></header>
      <div class="row-gap end"><button type="button" class="btn secondary small" data-purchase-from title="Lập đơn mua NCC cho phần khách cần mà chưa đáp ứng">Đặt hàng NCC</button><button type="button" class="btn secondary small" data-shortage-pdf ${stockShortageExports.get(r.id)?.rows.length ? '' : 'disabled'} title="Xuất mã thiếu so với tồn khả dụng; không kèm thông tin khách hoặc giá">Tải PDF mã thiếu</button></div>
      ${r.note ? `<p class="small"><b>Khách ghi chú:</b> ${esc(r.note)}</p>` : ''}
      <div class="table-wrap"><table class="data-table"><thead><tr><th>Sản phẩm</th><th class="right">Khách cần</th>${r.items.some(i => heldQty(i.sku) > 0) ? '<th class="right">Tồn kho</th><th class="right">Đang treo</th><th class="right">Khả dụng</th>' : '<th class="right">Tồn khả dụng</th>'}${r.items.some(x => hasSupplierStock(stock.get(x.sku))) ? '<th class="right">Kho NCC</th>' : ''}<th class="right">Hàng chờ về</th><th class="right">Đáp ứng</th></tr></thead><tbody>
      ${r.items.map(i => { const anyHeld = r.items.some(x => heldQty(x.sku) > 0); const anyLock = r.items.some(x => hasSupplierStock(stock.get(x.sku))); const p = stock.get(i.sku), a = r.answerItems.find(x => x.sku === i.sku), av = p ? availableStock(p) : null;
        return `<tr><td>${esc(i.name)}<small>${esc(i.sku)} · ${esc(i.unit || '')}</small></td><td class="right">${fmtNum(i.qty)}</td>
          ${anyHeld ? `<td class="right">${p ? fmtNum(stockTotal(p)) : '—'}</td><td class="right">${heldCell(i.sku)}</td>` : ''}
          <td class="right ${av !== null && av < i.qty ? 'danger-text' : ''}">${av === null ? '—' : fmtNum(av)}</td>
          ${anyLock ? `<td class="right">${p && hasSupplierStock(p) ? stockText(kindStock(p, 'supplier')) : ''}</td>` : ''}<td class="right">${p ? incomingCell(p) : '—'}</td>
          <td class="right">${r.status === 'open' ? `<input class="num-input" inputmode="decimal" data-sku="${esc(i.sku)}" value="${av === null ? '' : Math.max(0, Math.min(i.qty, av))}" aria-label="Đáp ứng ${esc(i.name)}">` : fmtNum(a?.available ?? 0)}</td></tr>`; }).join('')}
      </tbody></table></div>
      ${r.status === 'open' ? `<label>Trả lời khách<textarea rows="2" maxlength="2000" data-answer placeholder="Ví dụ: Còn đủ hàng, giao được trong 2 ngày."></textarea></label>
        <div class="row-gap end"><button type="button" class="btn primary" data-reply>Gửi trả lời cho khách</button></div>`
        : `<p class="small"><b>Đã trả lời${r.answeredAt ? ' lúc ' + new Date(r.answeredAt).toLocaleString('vi-VN') : ''}:</b> ${esc(r.answer || '—')}</p>`}
    </article>`).join('');
    if (focusId) $(`[data-req="${CSS.escape(focusId)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  } catch (e) { box.innerHTML = `<p class="error card">${esc(e.message)}</p>`; }
}
$('#stock-req-filter').addEventListener('click', e => {
  const b = e.target.closest('[data-status]'); if (!b) return;
  stockFilter = b.dataset.status; $$('#stock-req-filter [data-status]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); loadStockRequests();
});
$('#stock-req-list').addEventListener('click', async e => {
  const buy = e.target.closest('[data-purchase-from]');
  if (buy) { go('#/purchases/new?type=stock_request&id=' + encodeURIComponent(buy.closest('[data-req]').dataset.req)); return; }
  const pdfButton = e.target.closest('[data-shortage-pdf]');
  if (pdfButton) {
    if (pdfButton.disabled) return;
    const id = pdfButton.closest('[data-req]').dataset.req, data = stockShortageExports.get(id);
    pdfButton.disabled = true;
    try { await downloadShortagePdf(data, id); } catch (ex) { toast(ex.message, 'err'); }
    finally { pdfButton.disabled = !data?.rows.length; }
    return;
  }
  const btn = e.target.closest('[data-reply]'); if (!btn) return;
  const card = btn.closest('[data-req]');
  const items = $$('input[data-sku]', card).map(i => ({ sku: i.dataset.sku, available: parseNum(i.value || '0') }));
  btn.disabled = true;
  try { await api(`/stock-requests/${encodeURIComponent(card.dataset.req)}/answer`, 'POST', { items, answer: card.querySelector('[data-answer]').value }); toast('Đã gửi trả lời cho khách.'); loadStockRequests(); }
  catch (ex) { toast(ex.message, 'err'); } finally { btn.disabled = false; }
});

// ----- Tài khoản trang khách hàng: nhân viên cấp cho khách mình phụ trách; Manager đặt chiết khấu riêng theo nhãn.
const DISCOUNT_LABELS = { minhLong: 'Minh Long', lys: 'Minh Long - Lys', lock: 'Lock&Lock' };
let accCustomer = null;
async function openAccounts(c) {
  if (!c) return;
  accCustomer = c; $('#accounts-title').textContent = c.name; $('#account-form').reset(); $('#account-error').textContent = ''; $('#account-link').hidden = true;
  $$('.manager-only', $('#accounts-dialog')).forEach(el => el.hidden = !isManager());
  $('#accounts-dialog').showModal(); await drawAccounts();
}
// Đóng hộp tài khoản khi đang ở trang chi tiết khách → tải lại thẻ "Tài khoản" (CK, SĐT, trạng thái có thể đã đổi).
$('#accounts-dialog').addEventListener('close', () => { if (customerUi && location.hash.startsWith('#/customers/')) customerUi.reload(); });
async function drawAccounts() {
  const list = $('#accounts-list'); list.innerHTML = '<li class="muted">Đang tải…</li>';
  try {
    const { accounts } = await api('/customers/' + encodeURIComponent(accCustomer.id) + '/accounts');
    list.innerHTML = accounts.length ? accounts.map(a => `<li data-member="${esc(a.memberId)}">
      <div><b>${esc(a.name)}</b> <span class="pill ${a.active ? (a.activated ? 'ok' : 'warn') : 'muted'}">${a.active ? (a.activated ? 'Đang dùng' : a.registrationPending ? 'Chờ tự đăng ký' : 'Chưa đặt mật khẩu') : 'Đã khoá'}</span>
        <small>${[a.email ? esc(a.email) : '', a.phone ? 'ĐT ' + esc(a.phone) : ''].filter(Boolean).join(' · ')}${!a.email && !a.registrationPending ? ' (đăng nhập bằng số di động)' : ''} · Phụ trách: ${esc(a.owner.name || a.owner.id)}</small>
        <small>CK riêng: ${Object.keys(DISCOUNT_LABELS).map(k => `${DISCOUNT_LABELS[k]} ${fmtNum(a.discounts[k] || 0)}%`).join(' · ')}</small></div>
      ${a.canManage ? `<div class="row-actions">${isManager() ? '<button type="button" class="btn ghost small" data-acc-discount>Đặt CK</button>' : ''}
        ${!a.registrationPending ? `<button type="button" class="btn ghost small" data-acc-phone>${a.phone ? 'Đổi SĐT' : 'Thêm SĐT'}</button>` : ''}
        <button type="button" class="btn ghost small" data-acc-reset>${a.registrationPending ? 'Cấp lại link đăng ký' : 'Đặt lại mật khẩu'}</button>
        <button type="button" class="btn ghost small" data-acc-active="${a.active ? 0 : 1}">${a.active ? 'Khoá' : 'Mở khoá'}</button></div>` : ''}
    </li>`).join('') : '<li class="muted">Khách này chưa có tài khoản. Lấy link mời bên dưới để khách tự đăng ký tài khoản.</li>';
    list._accounts = accounts;
  } catch (ex) { list.innerHTML = `<li class="error">${esc(ex.message)}</li>`; }
}
function showAccountLink(url, registration = false) {
  $('#account-link-note').textContent = registration ? 'Gửi riêng link này để khách tự đăng ký (24 giờ, dùng một lần). Tài khoản sẽ gắn đúng khách hàng này.' : 'Link đặt lại mật khẩu cho tài khoản hiện có (15 phút).';
  $('#account-link').hidden = false; $('#account-link-url').value = url;
  navigator.clipboard?.writeText(url).then(() => toast('Đã chép link vào bộ nhớ. Gửi riêng link cho đúng người nhận.')).catch(() => {});
}
const readDiscounts = f => Object.fromEntries(Object.keys(DISCOUNT_LABELS).map(k => [k, f.elements['d_' + k]?.value === '' ? 0 : parseNum(f.elements['d_' + k]?.value || '0')]));
$('#account-form').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, err = $('#account-error'); err.textContent = '';
  const body = {}, customer = accCustomer;
  if (isManager()) body.discounts = readDiscounts(f);
  try { const r = await api('/customers/' + encodeURIComponent(customer.id) + '/invitations', 'POST', body); if (accCustomer?.id !== customer.id) return; showAccountLink(r.url, true); f.reset(); await drawAccounts(); }
  catch (ex) { err.textContent = ex.message; }
});
$('#accounts-list').addEventListener('click', async e => {
  const li = e.target.closest('li[data-member]'); if (!li) return;
  const id = li.dataset.member, a = $('#accounts-list')._accounts.find(x => x.memberId === id);
  try {
    if (e.target.closest('[data-acc-phone]')) {
      const cur = a?.phone || '';
      const phone = prompt('Số điện thoại đăng nhập của tài khoản này (để trống = bỏ đăng nhập bằng số):', cur);
      if (phone === null) return;
      await api(`/customer-accounts/${encodeURIComponent(id)}`, 'PUT', { phone: phone.trim() }); toast('Đã cập nhật số điện thoại.'); return drawAccounts();
    }
    if (e.target.closest('[data-acc-reset]')) { showAccountLink((await api(`/customer-accounts/${encodeURIComponent(id)}/reset`, 'POST', {})).url, a.registrationPending); return drawAccounts(); }
    const act = e.target.closest('[data-acc-active]');
    if (act) { await api(`/customer-accounts/${encodeURIComponent(id)}`, 'PUT', { active: act.dataset.accActive === '1' }); toast(act.dataset.accActive === '1' ? 'Đã mở khoá tài khoản.' : 'Đã khoá tài khoản.'); return drawAccounts(); }
    if (e.target.closest('[data-acc-discount]')) openDiscount(a, drawAccounts);
  } catch (ex) { toast(ex.message, 'err'); }
});
/** Hộp đặt chiết khấu riêng của 1 tài khoản khách (Manager) – mở từ "Quản lý tài khoản" hoặc trang chi tiết khách; lưu xong gọi `after`. */
let discountAfter = null;
function openDiscount(a, after) {
  if (!isManager()) return toast('Chỉ Manager mới đặt được chiết khấu riêng.', 'err');
  const f = $('#discount-form'); $('#discount-name').textContent = a.name; f.dataset.member = a.memberId; discountAfter = after;
  for (const k of Object.keys(DISCOUNT_LABELS)) f.elements['d_' + k].value = a.discounts?.[k] || '';
  $('#discount-error').textContent = ''; $('#discount-dialog').showModal();
}
$('#discount-form').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  try { await api(`/customer-accounts/${encodeURIComponent(f.dataset.member)}`, 'PUT', { discounts: readDiscounts(f) }); $('#discount-dialog').close(); toast('Đã lưu chiết khấu riêng.'); discountAfter?.(); }
  catch (ex) { $('#discount-error').textContent = ex.message; }
});
$('#account-link-copy').addEventListener('click', () => { $('#account-link-url').select(); navigator.clipboard?.writeText($('#account-link-url').value).then(() => toast('Đã chép link.')).catch(() => document.execCommand('copy')); });

let orderLoadRun = 0;
let packIntent = 0;
// A tab change cancels an outstanding open even if the user returns before the reply.
function cancelPackOpen() {
  packIntent++;
  const button = $('#order-pack');
  if (!button.dataset.opening) return;
  delete button.dataset.opening; button.removeAttribute('aria-busy');
  if (button.dataset.restoreEnabled) button.disabled = false;
  delete button.dataset.restoreEnabled;
}
const webOrderUi=initWebOrderDocument({root:$('#web-order-content'),api,toast,go,onChanged:d=>openOrder(d.document.id,d),onPrint:(html,no,kind)=>{ $('#print-sheet').innerHTML=html;printSheet({page:{size:'A4 portrait',margin:'20mm 8mm 10mm 8mm'},cls:'web-order-print',title:`${kind}-${no}`.replace(/[^\w.-]+/g,'-')}); }});
/** Khung yêu cầu huỷ bill POS / đơn web: Manager duyệt hoặc từ chối; nhân viên gửi yêu cầu. Không tự huỷ ở đây. */
function appendCancelRequest(targetType,targetId,status,isCurrent,reload){
  const strip=$('#order-cancel-request');strip.replaceChildren();strip.hidden=true;
  if(status==='cancelled'||!(isManager()||can('pos.sell')))return;
  cancelGate({api,toast,targetType,targetId,onChanged:()=>{document.querySelector('dialog.cancel-request-modal')?.close();reload();}}).then(g=>{
    if(!isCurrent()||!g.panel)return;
    if(g.kind==='request'){
      // Nhân viên: chỉ một nút gọn trên hàng thao tác; bấm mới mở hộp nhập lý do (không chen ô nhập vào hàng nút).
      const b=document.createElement('button');b.type='button';b.className='btn secondary';b.textContent='Xin huỷ đơn';
      b.onclick=()=>{const dlg=document.createElement('dialog');dlg.className='modal cancel-request-modal';const close=document.createElement('button');close.type='button';close.className='btn ghost';close.textContent='Đóng';close.onclick=()=>dlg.close();
        dlg.append(g.panel,close);dlg.addEventListener('close',()=>dlg.remove(),{once:true});document.body.append(dlg);dlg.showModal();};
      $('#order-actions').append(b);return;
    }
    // Chờ duyệt / Manager cần duyệt / đã duyệt: dải riêng dưới hàng thao tác.
    strip.append(g.panel);strip.hidden=false;
  }).catch(()=>{});
}
async function openOrder(id, confirmed = null, previewTrip = '') {
  id=decodeURIComponent(id);
  const run = ++orderLoadRun, session = token, route = location.hash;
  // Invalidate the old controls before the GET. Only a new render can enable them.
  const previous = $('#order-source-tools [data-source-order]');
  if (previous) {
    if (previous.dataset.sourceOrder !== id) previous.remove();
    else if (!previous.disabled) {
      previous.disabled = true;
      const status = document.createElement('p');
      status.className = 'small muted';
      status.setAttribute('role', 'status');
      status.textContent = 'Đang tải lại nguồn hàng và lịch giao…';
      previous.prepend(status);
    }
  }
  const packButton = $('#order-pack');
  packButton.disabled = true;
  packButton.title = 'Đang tải lại hồ sơ…';
  delete packButton.dataset.opening; packButton.removeAttribute('aria-busy');
  delete packButton.dataset.restoreEnabled;
  const onContracts = location.hash.startsWith('#/contracts/');
  const workCard = $('#order-delivery-card');
  workCard.hidden = true;
  $('#order-packing').replaceChildren();
  $('#order-deliveries').replaceChildren();
  $('#order-source-tools')?.replaceChildren();
  for(const dialog of [$('#pack-dialog'), $('#delivery-dialog')]) if(dialog.open) dialog.close();
  $('#order-production-files').hidden=true;$('#order-production-files').replaceChildren();
  $('#order-holds-card').hidden = true;
  $('#order-holds-card').replaceChildren();
  $('#order-cancel-request').hidden=true;$('#order-cancel-request').replaceChildren();
  webOrderUi.invalidate();
  webDocumentMode($('#view-order'),$('#web-order-content'),false);
  $('#order-title').textContent = onContracts ? 'Đang tải HĐKT…' : 'Đang tải đơn…';
  let d;
  try { d = confirmed || await api('/orders/' + encodeURIComponent(id), 'GET', undefined, {fresh:!!previewTrip}); } catch (e) { if(run!==orderLoadRun||session!==token||route!==location.hash)return;toast(e.message, 'err'); if (e.status !== 401) go(onContracts ? '#/contracts' : '#/orders'); return; }
  if(run !== orderLoadRun || session !== token || route !== location.hash)return;
  if(d.document){
    sales.order=d.document;sales.detail=d;
    const isCurrent=()=>run===orderLoadRun&&session===token&&route===location.hash;
    orderWorkTabs(null);
    renderWebOrderDetail({root:$('#view-order'),detail:d,api,toast,isCurrent,renderInvoice,
      onReload:()=>openOrder(id),onPrint:kind=>webOrderUi.print(d,kind),
      onEdit:()=>{webDocumentMode($('#view-order'),$('#web-order-content'),true);webOrderUi.edit(d);}});
    const sapoAction=orderSapoAction({order:d.document,api,chooseSapo:(ref,opts)=>sapoPush().choose(ref,opts),onSaved:()=>openOrder(id),toast});if(sapoAction)$('#order-actions').append(sapoAction);
    if(d.document.webOrderId)appendCancelRequest('web_order',d.document.webOrderId,d.document.status,isCurrent,()=>openOrder(id));
    $('#breadcrumb').textContent=d.document.orderNo;document.title=d.document.orderNo+' · Bách Ngân';return;
  }
  sales.order = d.order; sales.detail = d;
  // HĐKT luôn ở #/contracts/<id>, đơn hàng ở #/orders/<id> (link cũ / thông báo cũ tự chuyển đúng trang).
  const want = docHref(id, d.contract?.contractNo);
  if (location.hash.split('?')[0] !== want) { history.replaceState(null, '', want); lastRoutedHash = want; currentHash = want; }
  const o = d.order, r = d.receivable, isK = !!d.contract, what = isK ? 'HĐKT' : 'đơn';
  if(o.quoteId&&o.quoteType!=='HRC'){const host=$('#order-production-files'),fileRoute=location.hash;host.hidden=false;mountProductionFiles({api,transfer:productionTransfer,host,orderId:id,isCurrent:()=>run===orderLoadRun&&session===token&&fileRoute===location.hash,esc,createForm:productionForm});}

  const ghnEditNotice = $('#order-pos-ghn-edit'); ghnEditNotice.textContent = posGhnEditNotice(d); ghnEditNotice.hidden = !ghnEditNotice.textContent;
  const ref = orderReference(o, d.contract);
  $('#order-title').textContent = ref.number; $('#breadcrumb').textContent = ref.number; document.title = ref.number + ' · Bách Ngân';
  // Đơn hàng và HĐKT là 2 luồng: đơn có HĐKT quay về trang HĐKT.
  $('#order-back').href = d.contract ? '#/contracts' : '#/orders'; $('#order-back').textContent = d.contract ? '‹ HĐKT' : '‹ Đơn đặt hàng';
  $$('[data-nav]').forEach(a => a.classList.toggle('active', a.dataset.nav === (d.contract ? 'contracts' : 'orders')));
  const stKey = (o.status === 'draft' && o.submittedAt === null ? 'unsubmitted' : o.status);
  const stockConflict = d.progress?.reconciliationRequired;
  const returnState=returnStateText(d.returnSummary,d.lines);
  $('#order-status').outerHTML = `<span class="order-status-pills" id="order-status"><span class="pill ${ORDER_STATUS[stKey]?.[1]||''}">${esc(ORDER_STATUS[stKey]?.[0]||o.status)}</span>${returnState?`<span class="pill info">${esc(returnState)}</span>`:''}${stockConflict?'<span class="pill warn">Cần đối soát xuất kho</span>':''}</span>`;
  // Liên kết các bước của đơn
  const step = (done, label, sub, href) => `<${href ? `a href="${href}"` : 'div'} class="flow-step ${done ? 'done' : ''}"><b>${esc(label)}</b><small>${esc(sub)}</small></${href ? 'a' : 'div'}>`;
  const shipped = d.lines.reduce((s, l) => s + l.deliveredQty, 0), totalQty = d.lines.reduce((s, l) => s + l.qty, 0);
  $('#order-flow').innerHTML = [
    step(!!o.quoteId, 'Báo giá', o.quoteNo || 'Không có', o.quoteId ? `#/quotes/${encodeURIComponent(o.quoteId)}` : ''),
    ...(!d.contract ? [step(true, 'Đơn đặt hàng', o.orderNo)] : []),
    step(!!d.contract, 'HĐKT', d.contract ? d.contract.contractNo : 'Chưa lập', d.contract ? '#/contracts' : ''),
    step(o.status === 'delivered', 'Giao hàng', `${fmtNum(shipped)}/${fmtNum(totalQty)} đã giao${returnState?' · '+returnState:''}${stockConflict ? ' · Chưa đủ xác nhận xuất kho' : ''}`, '#/deliveries'),
    step(r.status === 'paid', 'Công nợ', r.balance > 0 ? 'Còn ' + money(r.balance) : r.balance<0?'Còn hoàn '+money(-r.balance):'Đã thu đủ', '#/receivables'),
  ].join('<span class="flow-arrow" aria-hidden="true">›</span>');
  // Phiếu đóng gói / phiếu giao hàng / yêu cầu đóng gói chỉ dùng được khi đơn đã lên lịch giao (có chuyến chưa huỷ).
  const scheduled = d.deliveries.some(x => x.status !== 'cancelled');
  // HĐKT không có mẫu "đơn đặt hàng": nút chính là hồ sơ HĐKT (HĐKT + đề nghị tạm ứng + biên bản nghiệm thu).
  $('#order-actions').innerHTML = (isK ? '<button class="btn secondary" data-contract-docs title="Xem, sửa rồi tải HĐKT + đề nghị tạm ứng + biên bản nghiệm thu (file Word theo mẫu)">Xem / tải hồ sơ HĐKT</button>'
      : '<button class="btn secondary" id="order-print" title="Xem, sửa rồi in / lưu PDF hoặc tải Excel đơn đặt hàng">In / Tải đơn hàng</button>')
    + (o.status !== 'draft' && o.status !== 'cancelled' ? `<button class="btn secondary" data-pack-print-for="${esc(o.id)}"${scheduled ? '' : ` disabled title="${NO_SCHEDULE}"`}>In phiếu đóng gói</button><button class="btn secondary" data-ship-print-for="${esc(o.id)}"${scheduled ? '' : ` disabled title="${NO_SCHEDULE}"`}>In phiếu giao hàng</button>` : '')
    + (o.status==='draft'?(canApprove()?`<button class="btn ok" id="order-confirm" title="Kiểm tra rồi duyệt ${what}">Duyệt ${what}</button>`:'')
      + (!o.submittedAt&&o.canEdit!==false&&(o.channel||'crm')==='crm'?`<button class="btn primary" id="order-submit">Gửi yêu cầu phê duyệt</button>`:o.submittedAt&&!canApprove()?'<span class="pill warn">Chờ Manager duyệt</span>':''):'')
    + ((isManager() || (o.status === 'draft' && o.canEdit !== false && o.canCancel !== false)) && o.status !== 'cancelled' && !d.payments.some(p => !p.voidedAt) && shipped === 0 ? `<button class="btn ghost" id="order-cancel">Huỷ ${what}</button>` : '')
    + (isManager() && o.status === 'cancelled' && !d.payments.length && shipped === 0 ? `<button class="btn ghost danger-text" id="order-delete" title="Xoá hẳn ${what} đã huỷ khỏi danh sách">Xoá ${what}</button>` : '')
    + (isManager() ? '<button class="btn ghost" id="order-history" title="Ai tạo / duyệt / giao / thu tiền, lúc nào">Lịch sử</button>' : '');
  if (o.channel === 'pos' && o.status === 'cancelled' && can('pos.sell')) {
    const box = document.createElement('span'); $('#order-actions').append(box);
    // Chỉ đọc số hàng còn xuất; không tự nhập kho khi mở đơn đã huỷ.
    api('/pos/orders/' + encodeURIComponent(o.id) + '/cancelled-stock').then(summary => {
      if (!box.isConnected) return;
      if (summary.blockedReason) { box.textContent = summary.blockedReason; box.className = 'muted'; return; }
      if (!summary.lines.length) return;
      const b = document.createElement('button'); b.className = 'btn primary'; b.textContent = 'Nhận hàng hoàn về kho';
      const description = summary.lines.map(l => `${l.sku}: ${fmtNum(l.qty)} → ${l.warehouseName}`).join('\n');
      b.title = description;
      b.onclick = async () => {
        if (!await confirmBox(`Chỉ xác nhận khi đã nhận đủ hàng thực tế về đúng kho:\n${description}\nThao tác này ghi hoàn kho, không hoàn tiền. Nếu mới nhận một phần, chưa xác nhận.`, { title: 'Nhận hàng hoàn đơn ' + o.orderNo, ok: 'Đã nhận đủ hàng' })) return;
        b.disabled = true;
        try {
          const result = await api('/pos/orders/' + encodeURIComponent(o.id) + '/receive-cancelled-stock', 'POST', {});
          toast(result.replayed ? 'Hàng đã được nhập hoàn trước đó.' : 'Đã nhận hàng hoàn và ghi sổ kho.'); await openOrder(o.id);
        } catch (e) { toast(e.message, 'err'); b.disabled = false; }
      };
      box.append(b);
    }).catch(e => { if (box.isConnected) { box.textContent = e.message; box.className = 'error'; } });
  }
  if(o.channel==='crm'&&(d.lines.some(l=>l.deliveredQty>0)||d.returnSummary?.requests?.length)&&o.status!=='cancelled'){
    const b=document.createElement('button');b.type='button';b.className='btn secondary';b.dataset.mobileInline='';b.dataset.crmReturns='';b.textContent='Trả hàng / Hoàn tiền';
    b.onclick=()=>openCrmReturns({api,toast,orderId:o.id,onChanged:()=>openOrder(o.id)});$('#order-actions').append(b);
    if(new URLSearchParams(location.hash.split('?')[1]||'').get('returns')==='1'&&!document.querySelector('.pos-return-modal[open]')){const [path,query='']=location.hash.split('?'),params=new URLSearchParams(query);params.delete('returns');history.replaceState(history.state,'',path+(params.size?'?'+params:''));b.click();}
  }
  if(o.channel==='crm'&&o.quoteId){const b=document.createElement('button');b.className='btn secondary';b.dataset.mobileInline='';b.dataset.saleAdminHandoff='';b.textContent='Sale Admin xử lý';b.onclick=async()=>{const session=token;await openSaleAdminHandoff({api,orderId:o.id,documentNo:o.orderNo,isCurrent:()=>token===session});if(token===session)openOrder(o.id);};$('#order-actions').append(b);}
  if(o.channel==='pos' && can('pos.sell')){const b=document.createElement('button');b.className='btn secondary';b.textContent='Trả / Đổi / Hoàn tiền';b.onclick=async()=>{try{const opts=await api('/pos/options');await openPosReturns({api,toast,orderId:o.id,shift:opts.current,register:opts.registers.find(r=>r.id===opts.current?.registerId),onChanged:()=>openOrder(o.id)});}catch(e){toast(e.message,'err');}};$('#order-actions').append(b);}
  if(o.channel==='pos')appendCancelRequest('pos_order',o.id,o.status,()=>run===orderLoadRun&&session===token&&route===location.hash,()=>openOrder(o.id));
  if(o.channel==='pos'&&isManager()&&o.status!=='cancelled'){
    const b=document.createElement('button');b.type='button';b.className='btn danger-outline';b.textContent='Huỷ phiếu nhanh';
    b.onclick=async()=>{if(b.disabled)return;b.disabled=true;try{await openPosQuickCancel({api,toast,orderId:o.id,money,ghn:o.fulfillmentMode==='cod',onChanged:()=>openOrder(o.id)});}catch(e){toast(e.message,'err');}finally{b.disabled=false;}};$('#order-actions').append(b);
  }
  if(o.channel==='pos'&&can('pos.sell')&&['deposit','prepaid'].includes(JSON.parse(o.posSnapshot||'{}').saleFlow)){const b=document.createElement('button');b.className='btn primary';b.textContent='Cọc / Thu nốt / Trả trước';b.onclick=async()=>{try{const opts=await api('/pos/options');await openPosOrderFlows({api,toast,shift:opts.current,register:opts.registers.find(r=>r.id===opts.current?.registerId),orderId:o.id,onChanged:()=>openOrder(o.id),onReturns:id=>openPosReturns({api,toast,shift:opts.current,register:opts.registers.find(r=>r.id===opts.current?.registerId),orderId:id,onChanged:()=>openOrder(o.id)})});}catch(e){toast(e.message,'err');}};$('#order-actions').append(b);}
  if (o.channel === 'pos' && o.canEdit && o.status !== 'cancelled' && !isK) $('#order-actions').append(posOrderEditor({ api, detail: d, onSaved: () => openOrder(o.id) }));
  const sapoAction = orderSapoAction({ order: o, api, chooseSapo: (ref, opts) => sapoPush().choose(ref, opts), onSaved: () => openOrder(o.id), toast });
  if (sapoAction) $(o.lineInventory ? '#order-status' : '#order-actions').append(sapoAction);
  const sapoQuantity = sapoQuantityStatus({ order: o, manager: isManager(), api, onSaved: () => openOrder(o.id), toast });
  if (sapoQuantity) $('#order-status').append(' ', sapoQuantity);
  if (o.status !== 'cancelled' && !isWarehouse() && can('page.purchases') && !d.purchases?.length) {
    const buy = document.createElement('button'); buy.type = 'button'; buy.className = 'btn secondary'; buy.textContent = 'Đặt hàng NCC';
    buy.title = 'Lập đơn mua NCC từ các mã của ' + what + ' (hiện số còn cần đặt để tránh mua trùng)';
    buy.addEventListener('click', () => go('#/purchases/new?type=order&id=' + encodeURIComponent(o.id)));
    $('#order-actions').append(buy);
  }
  $('#order-purchases').replaceChildren(); $('#order-purchases').hidden=!d.purchases?.length;
  if (d.purchases?.length) {
    const links=$('#order-purchases');links.append(Object.assign(document.createElement('span'),{className:'muted small',textContent:'Đã đặt NCC:'}));
    for(const p of d.purchases){const a=document.createElement('a');a.className='btn secondary';a.dataset.mobileInline='';a.href='#/purchases/'+encodeURIComponent(p.id);a.textContent=p.number+(p.internalNo?' · NCC: '+p.internalNo:'');a.title=p.supplierName||'Mở đơn mua đã đặt';links.append(a);}
  }
  const shipDone = o.status === 'delivered' || o.status === 'cancelled';
  $('#order-customer').innerHTML = [['Khách hàng', o.customerName], ['Người liên hệ', o.contact], ['Điện thoại', o.phone], ['MST', o.taxCode], ['Địa chỉ', o.address], [isK ? 'Ngày lập' : 'Ngày đặt', fmtDate(o.orderDate)]]
    .filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${k === 'Khách hàng' && o.customerId && canPage('customer') ? `<a href="#/customers/${encodeURIComponent(o.customerId)}">${esc(v)}</a>` : esc(v)}</dd>`).join('')
    // Giao dự kiến tô màu theo hạn: trễ/hôm nay đỏ, ≤3 ngày cam, ≤7 ngày xanh dương, xa hơn xanh lá.
    + `<dt>Giao dự kiến</dt><dd>${duePill(o.expectedDeliveryDate, { done: shipDone, fmt: fmtDate })}</dd>`;
  $('#order-lines-title').textContent = isK ? 'Hàng trong HĐKT' : 'Hàng trong đơn';
  $('#order-debt').innerHTML = `<dl class="totals"><div><dt>Giá trị ${what} (gồm VAT)</dt><dd>${money(o.total)}</dd></div><div><dt>Đã thu</dt><dd class="${r.paid > 0 ? 'paid-text' : ''}">${money(r.paid)}</dd></div>
    <div class="grand"><dt>${r.balance<0?"Khách trả dư":"Còn phải thu"}</dt><dd>${money(Math.abs(r.balance))}</dd></div>${r.overdue ? `<div><dt class="danger-text">Quá hạn</dt><dd class="danger-text">${money(r.overdue)}</dd></div>` : ''}</dl>
    <ul class="plain-list">${allocatePayments(d.effectiveSchedules || d.schedules, r.paid).map(s => `<li class="${s.left <= 0 ? 'installment-paid' : ''}"><span>${esc(s.note || s.kind)}<small>${installmentStatus(s)}</small></span><b>${money(s.amount)}</b><small>${s.left <= 0 ? 'Đã hoàn tất' : s.dueDate ? 'Hạn ' + fmtDate(s.dueDate) : 'Hạn: sau khi giao xong'}</small></li>`).join('')}</ul>`;
  mountOrderPaymentQr({host:$('#order-debt'),order:o,balance:r.balance,held:d.cashHeld||0,allowed:!isWarehouse(),api,toast});
  orderView.render({ id: o.id, ids: [o.id, d.contract?.id].filter(Boolean), status: ORDER_STATUS[stKey]?.[0] || o.status, tone: ORDER_STATUS[stKey]?.[1] || '', source: o.quoteNo ? 'Từ ' + o.quoteNo : '', customer: o.customerName, total: o.total, paid: r.paid, balance: r.balance, date: o.orderDate });
  renderOrderLineDetails({ head: $('#order-lines-head'), body: $('#order-lines'), details: $('#order-line-details'), order: o, lines: d.lines,returnSummary:d.returnSummary });
  const k = d.contract;
  // Đơn hàng và HĐKT là 2 luồng: đơn không có HĐKT (khách có HĐ nguyên tắc) hiện ô "Đơn hàng" thay cho ô HĐKT.
  $('#order-contract-title').textContent = k ? 'HĐKT' : 'Đơn hàng';
  // Đơn hàng và HĐKT là 2 luồng độc lập: không lập HĐKT từ một đơn hàng (HĐKT lập thẳng từ báo giá).
  $('#order-contract-action').innerHTML = '';
  $('#order-contract').innerHTML = k ? `<dl class="kv"><dt>Số HĐKT</dt><dd><b>${esc(k.contractNo)}</b></dd><dt>Trạng thái</dt><dd class="contract-status-pills">${pill(CONTRACT_STATUS, k.status)} <span class="contract-liquidation-status pill muted">Chưa thanh lý</span></dd>
    <dt>Pháp nhân</dt><dd>${esc(k.legalEntity)}</dd><dt>Ngày ký</dt><dd>${fmtDate(k.signedDate) || '—'}</dd><dt>Đặt cọc</dt><dd>${fmtNum(k.depositRate)}% · ${money(k.depositAmount)}</dd>
    <dt>Thanh toán còn lại</dt><dd>${k.paymentDays} ngày sau khi giao xong</dd>${saleWarehouseRow(o)}</dl>
    <div class="row-gap"><button class="btn primary small" data-contract-docs title="Xem, sửa rồi tải HĐKT + đề nghị tạm ứng + biên bản nghiệm thu (file Word theo mẫu)">Xem / sửa / tải hồ sơ HĐKT</button>${isManager() && k.status === 'draft' && o.status !== 'draft' ? `<button class="btn secondary small" data-contract-sign="${esc(k.id)}">Đánh dấu đã ký</button>` : ''}</div><div class="contract-liquidation-actions"></div>`
    : `<dl class="kv"><dt>Số đơn</dt><dd><b>${esc(o.orderNo)}</b></dd><dt>Trạng thái</dt><dd>${o.external?'<span class="pill info">'+esc(o.statusLabel)+'</span>':pill(ORDER_STATUS, (o.status === 'draft' && o.submittedAt === null ? 'unsubmitted' : o.status))}</dd>
    ${o.external?'':'<dt>Thanh lý</dt><dd><span class="contract-liquidation-status pill muted">Chưa thanh lý</span></dd>'}<dt>Ngày đặt</dt><dd>${fmtDate(o.orderDate)}</dd><dt>Ngày duyệt</dt><dd>${o.approvedAt ? esc(new Date(o.approvedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })) : o.status === 'draft' ? 'Chưa duyệt' : o.status === 'cancelled' ? '—' : 'Chưa ghi nhận (duyệt trước 12/2026)'}</dd>${o.quoteNo ? `<dt>Từ báo giá</dt><dd>${o.quoteId ? `<a href="#/quotes/${encodeURIComponent(o.quoteId)}">${esc(o.quoteNo)}</a>` : esc(o.quoteNo)}</dd>` : ''}
    <dt>Phụ trách</dt><dd>${esc(o.ownerName || '—')}</dd>${saleWarehouseRow(o)}<dt>Giá trị (gồm VAT)</dt><dd><b>${money(o.total)}</b></dd>
    <dt>Thanh toán</dt><dd>${o.channel === 'pos' ? esc(posPaymentText(d)) : 'Theo HĐ nguyên tắc với khách'}</dd></dl>
    <div class="row-gap"><button class="btn primary small" id="order-print-card" title="Xem, sửa rồi in / lưu PDF hoặc tải Excel đơn đặt hàng">In / Tải đơn hàng</button></div><div class="contract-liquidation-actions"></div>`;
  if(d.submissionReview)$('#order-contract').insertAdjacentHTML('beforeend',submissionSummary(d.submissionReview,esc));
  if(d.purchases?.length) $('#order-contract').insertAdjacentHTML('beforeend', '<p class="small">Đơn mua NCC: ' + d.purchases.map(p => `<a class="data-link" href="#/purchases/${encodeURIComponent(p.id)}">${esc(p.number)}</a>`).join(' · ') + '</p>');
  if(!o.external)mountContractLiquidation({api,host:$('#order-contract'),contract:k||o,order:!k,compressPhoto:f=>compressImage(f,[[1280,.72],[1024,.68],[800,.62],[640,.6]],450000,'Ảnh hồ sơ quá lớn. Chụp lại rồi thử lại.'),confirmBox,toast,isCurrent:()=>sales.order?.id===o.id&&token===session&&location.hash===route});
  renderInvoice(o); renderProgress(d);
  // Ngày giao dự kiến chỉ xem ở đây; đổi ngày bằng "＋ Lên lịch giao" (ngày của chuyến giao thành ngày giao dự kiến của đơn).
  workCard.hidden = false;
  orderWorkTabs(o);
  $('#order-deliveries').innerHTML = (shipDone ? '' : `<div class="expected-row"><span class="muted small">Ngày giao dự kiến</span>
      ${o.expectedDeliveryDate ? duePill(o.expectedDeliveryDate, { fmt: fmtDate }) : '<span class="muted">Chưa có</span>'}<small class="muted">Đổi ngày giao bằng nút "＋ Lên lịch giao".</small></div>`)
    + (d.deliveries.length ? `<ul class="plain-list">${d.deliveries.map(x => `<li><span><b>${fmtDate(x.plannedDate)}</b> ${esc(x.timeSlot)} · <a href="#/deliveries?deliveryId=${encodeURIComponent(x.id)}">${esc(x.deliveryNo)}</a><small>${[ghnTrackingText(x), posCodSettlementText(x), x.lines.map(l => { const line = d.lines.find(y => y.id === l.orderLineId); return `${line?.name || ''}: ${fmtNum(l.qty)}`; }).join(' · ')].filter(Boolean).map(esc).join(' · ')}</small>${deliveryConfirmation(x)}</span>${pill(DELIVERY_STATUS, x.status)}${deliveryPhotos(x)}<span class="row-gap">${deliveryButtons(x)}</span></li>`).join('')}</ul>`
    : '<p class="muted">Chưa có lịch giao.</p>');
  const scheduledQty=id=>d.deliveries.filter(t=>['planned','in_transit'].includes(t.status)).flatMap(t=>t.lines).filter(x=>x.orderLineId===id).reduce((sum,x)=>sum+x.qty,0);
  const unscheduled=d.lines.map(l=>({line:l,qty:Math.max(0,l.qty-(l.deliveredQty||0)-scheduledQty(l.id))})).filter(x=>x.qty>0.0005);
  if(!shipDone&&unscheduled.length)$('#order-deliveries').insertAdjacentHTML('beforeend',`<p class="warn small" id="order-delivery-unscheduled">Còn hàng chưa lên lịch giao: ${unscheduled.map(x=>`${esc(x.line.name)}: ${fmtNum(x.qty)} ${esc(x.line.unit||'')}`).join(' · ')}. Chọn “＋ Lên lịch giao” khi đã chốt ngày giao khách.</p>`);
  loadOrderPacking(o.id);
  // Giữ hàng theo đơn CRM (order-holds.js): ≤ có thể bán, tự giữ khi duyệt có ngày giao, giữ thêm / huỷ / gia hạn.
  if ((o.channel || 'crm') === 'crm') {
    const modeBox = document.createElement('div'); $('#order-source-tools').append(modeBox);
    showOrderStockMode({ api, toast, root: modeBox, order: o, lines: d.lines, isManager,
      isCurrent: () => run === orderLoadRun && session === token && sales.order?.id === o.id,
      onChanged: () => openOrder(o.id) });
  }
  // Nguồn hàng theo dòng (order-sourcing.js): độ phủ nguồn, gắn nguồn, xin điều chuyển, lập nháp đơn mua NCC. Đơn Sale không quản lý tồn thì ẩn.
  if ((o.channel || 'crm') === 'crm' && o.stockMode !== 'untracked' && ['draft', 'confirmed', 'delivering'].includes(o.status)) {
    const sourceBox = document.createElement('fieldset');
    sourceBox.dataset.sourceOrder = o.id;
    sourceBox.style.cssText = 'border:0;padding:0;margin:0;min-width:0';
    $('#order-source-tools').append(sourceBox);
    showOrderSourcing({ api, toast, root: sourceBox, orderId: o.id, scheduledQty,
      // Consume the pending afterWrite refresh before offering the new stock.
      onReceipt: () => {
        pageCache.drop('/orders/' + encodeURIComponent(o.id));
        loadHolds(true);
        const refresh = dataRefresh.changed();
        if (run === orderLoadRun) {
          cancelPackOpen();
          sourceBox.disabled = true;
          sourceBox.textContent = 'Đang chờ tải lại hồ sơ. Hãy mở lại đơn trước khi đóng gói.';
          packButton.disabled = true;
        }
        return refresh;
      },
      choosePickup: o.status==='draft' ? null : choice=>openPackDialog(choice),
      isCurrent: () => run === orderLoadRun && session === token && sales.order?.id === o.id
        && sourceBox.isConnected && !sourceBox.disabled && location.hash.split('?')[0] === want,
      onChanged: () => loadHolds(true) });
  }
  if ((o.channel || 'crm') === 'crm' && o.stockMode !== 'untracked' && (isK || ['confirmed', 'delivering'].includes(o.status))) {
    const holdBox = isK ? $('#order-holds-card') : document.createElement('div');
    if (isK) holdBox.hidden = false; else $('#order-source-tools').append(holdBox);
    showOrderHolds({ api, toast, root: holdBox, orderId: o.id, isManager,
      title: isK ? 'Giữ hàng HĐKT' : 'Giữ hàng',
      isCurrent: () => run === orderLoadRun && session === token && sales.order?.id === o.id && location.hash.split('?')[0] === want,
      onChanged: () => loadHolds(true) });
  }
  $('#order-pack').hidden = !!o.legacyStock || ['cancelled', 'draft', 'delivered'].includes(o.status);
  $('#order-pack').disabled = true; $('#order-pack').title = 'Đang kiểm tra phiếu đóng gói…';
  $('#order-new-delivery').hidden = o.status === 'cancelled' || o.status === 'delivered';
  const fullyScheduled = !d.lines.some(line => line.qty - line.deliveredQty - d.deliveries.filter(x => ['planned','in_transit'].includes(x.status)).flatMap(x => x.lines).filter(x => x.orderLineId === line.id).reduce((sum,x) => sum + x.qty,0) > 1e-9);
  $('#order-new-delivery').disabled = fullyScheduled || !!o.legacyStock;
  const deliveryPanel=$('#work-panel-delivery');
  deliveryPanel?.querySelector('.legacy-stock-warning')?.remove();
  if(deliveryPanel && o.legacyStock){
    const warning=document.createElement('p');
    warning.className='legacy-stock-warning warn';
    warning.textContent=o.legacyStock.message;
    if(!o.legacyStock.blocked){
      const go=document.createElement('button');
      go.type='button';go.className='btn secondary small';go.textContent='Kiểm tra trong Đóng gói';
      go.onclick=()=>{$('#work-tab-packing').click();$('#order-source-tools').scrollIntoView({block:'center'})};
      warning.append(' ',go);
    }
    deliveryPanel.prepend(warning);
  }
  $('#order-new-delivery').title = fullyScheduled ? 'Mọi sản phẩm đã có đủ lịch giao.' : 'Tạo lịch cho phần hàng còn lại chưa lên lịch.';
  const heldCash = d.cashHeld || 0, collectableCash = Math.max(0, r.balance-heldCash);
  $('#order-new-payment').hidden = (o.channel === 'pos' && (o.fulfillmentMode === 'cod' || !can('pos.sell'))) || o.status === 'cancelled' || (o.status === 'draft' && o.channel !== 'crm') || collectableCash <= 0;
  // Tóm tắt ở đầu ô Thanh toán (khớp ô Công nợ): đã thu đủ → xanh; còn nợ → ghi rõ số còn phải thu.
  const paySummary = r.balance < 0 ? `<div class="pay-summary warn"><span>Khách trả dư / còn phải hoàn</span><b>${money(-r.balance)}</b></div>` : o.status === 'cancelled' ? '' : r.balance <= 0 && r.due > 0
    ? `<div class="pay-summary ok"><span class="pill ok">✓ Đã thanh toán đủ</span><b class="paid-text">${money(r.paid)}</b></div>`
    : `<div class="pay-summary ${r.overdue ? 'danger' : 'warn'}"><span>Còn phải thu${r.overdue ? ` <small class="danger-text">(quá hạn ${money(r.overdue)})</small>` : ''}</span><b>${money(r.balance)}</b>
       <small>Đã thu ${money(r.paid)} / ${money(r.due)}</small></div>`;
  // Phiếu đã huỷ: gạch ngang + ai huỷ, lý do (không tính vào đã thu). Manager / quyền "Huỷ phiếu thu" huỷ phiếu ghi nhầm (bắt buộc lý do).
  if(d.returnAdjustment){const n=document.createElement('p');n.className='pos-note';n.textContent='Hàng/phí đã trả: '+money(d.returnAdjustment.credit)+' · Giá trị sau trả: '+money(r.due)+' · Đã hoàn hoặc dùng đổi hàng: '+money(d.returnAdjustment.settled);$('#order-debt').append(n);}
  if(heldCash>0){const note=document.createElement('p');note.className='warn-text';note.textContent='Tiền mặt nhân viên còn giữ: '+money(heldCash)+'. Chờ Manager nhận và xác nhận; chưa hoàn tất thanh toán. Còn có thể thu thêm từ khách: '+money(collectableCash)+'.';$('#order-debt').append(note);}
  const earlyReceiptNote = o.channel === 'crm' && o.status === 'draft' ? '<p class="muted small">Có thể ghi nhận tiền đã thực thu trước khi duyệt. Tiền mặt nhân viên giữ chờ Manager xác nhận; đơn hàng / HĐKT vẫn chờ duyệt.</p>' : '';
  $('#order-payments').innerHTML = earlyReceiptNote + paySummary + (d.payments.length ? `<ul class="plain-list">${d.payments.map(p => `<li class="${p.voidedAt ? 'payment-voided' : ''}" data-payment="${esc(p.id)}"><span>${fmtDate(p.paidAt)} · ${p.paymentSource === 'pos_exchange_credit' ? 'Tiền đổi hàng' : p.method === 'cash' ? 'Tiền mặt' : p.method === 'transfer' ? 'Chuyển khoản' : 'Khác'}<small>${esc(p.reference || p.note)}</small></span><b>${money(p.amount)}</b>${p.voidedAt ? `<small class="void-note danger-text">Đã huỷ${p.voidedByName ? ' bởi ' + esc(p.voidedByName) : ''} · ${fmtDate(p.voidedAt)}: ${esc(p.voidReason)}</small>` : ''}${!p.voidedAt && d.canVoidPayment && !d.returnAdjustment && p.paymentSource!=='pos_exchange_credit' ? `<button type="button" class="btn ghost small danger-text" data-void-payment="${esc(p.id)}">Huỷ phiếu…</button>` : ''}</li>`).join('')}</ul>`
    : '<p class="muted">Chưa có phiếu thu.</p>');
  mountCashCollections({host:$('#order-payments'),rows:d.cashCollections,canConfirm:d.canConfirmCashCollection,api,confirmBox,onChanged:()=>openOrder(o.id)});
  if (o.channel === 'pos' && o.fulfillmentMode === 'cod' && o.status !== 'cancelled' && r.balance > 0 && can('pos.sell')) {
    for (const delivery of d.deliveries.filter(x => x.status === 'delivered' && x.codAmount > d.payments.filter(p => !p.voidedAt && p.deliveryId === x.id).reduce((n, p) => n + p.amount, 0)))
      $('#order-payments').append(posCodReceipt({ api, delivery, onSaved: () => openOrder(o.id) }));
  }
  if (previewTrip) printDeliveryForOrder(id, previewTrip, d).catch(e => {
    if(run===orderLoadRun && session===token) toast(e.message,'err');
  });
  const scheduleParams = new URLSearchParams(route.split('?')[1]||''), scheduleLine = scheduleParams.get('scheduleLine');
  if(scheduleLine){
    scheduleParams.delete('scheduleLine');const rest=scheduleParams.toString(),clean=location.hash.split('?')[0]+(rest?'?'+rest:'');
    history.replaceState(null,'',clean);lastRoutedHash=currentHash=clean;
    const target=d.lines.find(l=>l.id===scheduleLine),reserved=target?d.deliveries.filter(s=>['planned','in_transit'].includes(s.status)).flatMap(s=>s.lines).filter(l=>l.orderLineId===target.id).reduce((sum,l)=>sum+l.qty,0):0;
    if(target&&target.qty-target.deliveredQty-reserved>1e-9&&o.status!=='draft'&&!$('#order-new-delivery').hidden&&!$('#order-new-delivery').disabled){$('#order-new-delivery').dataset.scheduleLine=scheduleLine;$('#order-new-delivery').click();}
    else toast('Dòng hàng không còn số lượng được xếp lịch. Vui lòng kiểm tra lại đơn.','err');
  }
}
/**
 * Tiến trình sản phẩm (mọi người cùng theo dõi): Duyệt → Xuất kho → In mẫu → Sản xuất → Giao hàng (đơn không in thì bỏ In mẫu / Sản xuất).
 * Bước tự xong theo chứng từ / công việc; Manager bấm "Xong" ở một bước (xong luôn các bước trước) hoặc "Hoàn thành tất cả".
 */
const todayVn = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
function progressDocuments(d,stage){
  const order=d.order,refs=[],live=(d.packingMeta?.slips||[]).filter(s=>s.status!=='cancelled');
  const link=(href,label)=>linkAllowed(href)?`<a href="${esc(href)}">${esc(label)}</a>`:esc(label);
  if(stage==='approve')refs.push(link((d.contract?'#/contracts/':'#/orders/')+encodeURIComponent(order.id),d.contract?.contractNo||order.orderNo));
  if(['approve','sample','production'].includes(stage)&&order.quoteId)refs.push(link('#/quotes/'+encodeURIComponent(order.quoteId),order.quoteNo||'Báo giá gốc'));
  if(stage==='export')for(const slip of live)refs.push(link('#/packing/'+encodeURIComponent(slip.id),slip.slipNo));
  if(stage==='delivered')for(const ship of d.deliveries.filter(s=>s.status!=='cancelled'))refs.push(link('#/deliveries?deliveryId='+encodeURIComponent(ship.id),ship.deliveryNo));
  let actions='';
  if((isManager()||state.user?.positionId==='sale-admin')&&order.status!=='cancelled'){
    if(stage==='approve'&&order.status==='draft'){
      const target=document.getElementById('order-confirm')||document.getElementById('order-submit');if(target)actions=`<button type="button" class="btn secondary small" data-progress-action="approve">${esc(target.textContent)}</button>`;
    }
    if(stage==='export'&&!['draft','delivered'].includes(order.status)){
      const next=live.find(s=>s.status==='sent')||live.find(s=>s.status==='draft');
      if(next)actions=`<a class="btn secondary small" href="#/packing/${encodeURIComponent(next.id)}">${next.status==='sent'?'Xác nhận xuất kho':'Kiểm tra / gửi kho'}</a>`;
      else if(d.packingMeta?.canRequest)actions='<button type="button" class="btn secondary small" data-progress-action="packing">Lập phiếu xuất</button>';
    }
    if(stage==='delivered')actions=d.deliveries.filter(s=>s.status!=='cancelled').map(s=>{const buttons=deliveryButtons(s);return buttons?`<div class="progress-delivery-actions"><small>${esc(s.deliveryNo)}</small>${buttons}</div>`:'';}).join('');
  }
  return (refs.length?`<div class="progress-doc-links">${refs.join(' · ')}</div>`:'')+(actions?`<div class="progress-quick-actions">${actions}</div>`:'');
}
function sampleNotice(reminder) {
  if (!reminder) return '';
  const days = reminder.due ? Math.round((Date.parse(todayVn())-Date.parse(reminder.due))/86400000) : null;
  const deadline = days===null ? 'Cần kiểm tra ngày giao' : 'Hạn duyệt mẫu ' + fmtDate(reminder.due) + (days>0 ? ' · trễ ' + days + ' ngày' : days===0 ? ' · hôm nay' : '');
  return `<small class="sample-notice ${days>0?'danger':''}"><b>${esc(deadline)}</b> · ${esc(reminder.message)}</small>`;
}
function renderProgress(d) {
  const box = $('#order-progress'), p = d.progress;
  box.hidden = !p; if (!p) return;
  const cancelled = d.order.status === 'cancelled', canMark = (isManager()||state.user?.positionId==='sale-admin') && !cancelled;
  const stockPending=p.physicalExportRequired&&p.stages.some(s=>s.key==='export'&&!s.done);
  const by = s => s.by === 'auto' ? 'Tự động theo chứng từ' : s.by === 'task' ? `Hoàn thành việc${s.byName ? ' · ' + s.byName : ''}` : s.by === 'manual' ? `Đánh dấu${s.byName ? ' · ' + s.byName : ''}` : '';
  box.innerHTML = `<div class="card-title-row"><h2 class="card-title">Tiến trình sản phẩm</h2>
      <span class="pill ${cancelled ? 'muted' : p.done ? 'ok' : 'info'}">${esc(p.reconciliationRequired?'Chờ đối soát xuất kho':p.label)}</span>
      ${canMark && isManager() && !p.done && !stockPending ? '<button type="button" class="btn secondary small" data-progress="all" title="Đánh dấu xong tất cả các bước (chỉ tiến trình – không đổi giao hàng, công nợ)">✓ Hoàn thành tất cả</button>' : ''}</div>
    <ol class="progress-steps">${p.stages.map((s, i) => `<li data-progress-stage="${esc(s.key)}" class="${s.done ? 'done' : s.key === p.current ? 'current' : ''}">
      <span class="dot" aria-hidden="true">${s.done ? '✓' : i + 1}</span><b>${esc(s.label)}</b>
      <small>${s.key==='delivered'&&d.order.status==='delivered'?'Đã ghi nhận giao hàng'+(p.reconciliationRequired?' · Chờ đối soát xuất kho':''):s.done ? esc(by(s)) + (s.at ? ' · ' + fmtDate(s.at.slice(0, 10)) : '') : s.key === p.current ? 'Đang ở bước này' : 'Chưa tới'}${!s.done && s.due && !cancelled ? ` · <span class="${s.due < todayVn() ? 'progress-due late' : 'progress-due'}">Hạn ${fmtDate(s.due)}${s.due < todayVn() ? ' · trễ' : ''}</span>` : ''}</small>
      ${canMark && (isManager()||['sample','production'].includes(s.key)) && !s.done && !(['approve','export'].includes(s.key) && p.physicalExportRequired) && !stockPending ? `<button type="button" class="link-btn" data-progress="${esc(s.key)}" title="Đánh dấu xong bước này và các bước trước">Xong</button>` : ''}
      ${canMark && (isManager()||['sample','production'].includes(s.key)) && s.by === 'manual' ? `<button type="button" class="link-btn muted" data-progress-undo="${esc(s.key)}" title="Bỏ đánh dấu tay ở bước này và các bước sau">Bỏ</button>` : ''}
      ${progressDocuments(d,s.key)}
    </li>`).join('')}</ol>
    ${sampleNotice(p.sampleReminder)}
    ${p.reconciliationRequired?'<p class="pill warn" role="alert">Đơn đã ghi nhận giao hàng nhưng chưa đủ chứng từ xuất kho. Cần đối soát phiếu xuất và sổ kho; không đánh dấu hoàn thành thay cho xuất hàng.</p>':''}
    ${p.physicalExportRequired?'<p class="muted small">Xuất kho chỉ hoàn thành theo phiếu xác nhận xuất đủ hàng đúng kho/nguồn; đánh dấu tiến trình không thay phiếu xuất.</p>':''}
    ${p.printing ? '' : '<p class="muted small">Đơn không có phí in nên không có bước In mẫu / Sản xuất.</p>'}`;
}
$('#order-progress').addEventListener('click', async e => {
  const quick=e.target.closest('[data-progress-action]');
  if(quick&&sales.order){
    if(quick.disabled)return;quick.disabled=true;
    try{if(quick.dataset.progressAction==='approve')(document.getElementById('order-confirm')||document.getElementById('order-submit'))?.click();
      else{
        const view=orderLoadRun, intent=packIntent;
        if($('#order-pack').disabled)await loadOrderPacking(sales.order.id);
        if(view!==orderLoadRun || intent!==packIntent)return;
        if(!$('#order-pack').disabled)$('#order-pack').click();else toast('Mọi dòng đã có phiếu hoặc đơn chưa cho phép lập phiếu.','err');}}
    finally{if(quick.isConnected)quick.disabled=false;}return;
  }
  const b = e.target.closest('[data-progress], [data-progress-undo]'); if (!b || !sales.order) return;
  const undo = b.dataset.progressUndo, stage = undo || b.dataset.progress;
  if (stage === 'all' && !await confirmBox('Đánh dấu xong tất cả các bước tiến trình? Chỉ là tiến trình theo dõi – không đổi lịch giao, công nợ, hoá đơn.', { title: 'Hoàn thành tất cả', ok: 'Hoàn thành' })) return;
  b.disabled = true;
  try {
    const r = await api(`/orders/${encodeURIComponent(sales.order.id)}/progress`, 'POST', { stage, done: !undo });
    sales.detail.progress = r.progress; renderProgress(sales.detail); toast(undo ? 'Đã bỏ đánh dấu.' : 'Đã cập nhật tiến trình.');
  } catch (ex) { toast(ex.message, 'err'); b.disabled = false; }
});
/** Ô Hoá đơn của đơn: yêu cầu xuất (tự động khi giao xong / nhân viên bấm) → nhóm Kế toán nhập số hoá đơn. */
function renderInvoice(o) {
  const st = o.status === 'cancelled' ? null : o.invoiceStatus || 'none', at = v => v ? new Date(v).toLocaleString('vi-VN') : '';
  $('#order-invoice-pill').innerHTML = st ? pill(INVOICE_STATUS, st) : '';
  const form = (label) => o.canIssueInvoice ? `<form class="invoice-form" id="invoice-form"${st === 'issued' ? ' hidden' : ''}>
      <label>Số hoá đơn<input name="invoiceNo" required maxlength="200" value="${esc(o.invoiceNo || '')}" placeholder="Ví dụ: 0000123" autocomplete="off"></label>
      <label>Ngày hoá đơn<input type="date" name="invoiceDate" value="${esc(o.invoiceDate || todayIso())}"></label>
      <button class="btn primary small">${label}</button></form>` : '';
  const requested = o.invoiceRequestedAt ? `<dt>Yêu cầu</dt><dd>${o.invoiceRequestedBy ? esc(o.invoiceRequestedByName) : 'Tự động khi giao xong'} · ${at(o.invoiceRequestedAt)}${o.invoiceRequestNote ? `<small>${esc(o.invoiceRequestNote)}</small>` : ''}</dd>
    <dt>Cách xuất</dt><dd>${o.invoiceMode === 'draft' ? '<span class="pill warn">Gửi bản nháp</span>' : '<span class="pill info">Phát hành</span>'}</dd>
    <dt>Email nhận</dt><dd>${o.invoiceEmail ? esc(o.invoiceEmail) : '<span class="muted">Chưa có</span>'}</dd>` : '';
  $('#order-invoice').innerHTML = !st ? '<p class="muted">Đơn đã huỷ.</p>'
    : st === 'issued' ? `<dl class="kv"><dt>Số hoá đơn</dt><dd><b>${esc(o.invoiceNo)}</b></dd><dt>Ngày hoá đơn</dt><dd>${fmtDate(o.invoiceDate) || '—'}</dd>
        <dt>Người nhập</dt><dd>${esc(o.invoiceIssuedByName || '—')} · ${at(o.invoiceIssuedAt)}</dd>${requested}</dl>
        ${o.canIssueInvoice ? '<button type="button" class="btn ghost small" id="invoice-edit">Sửa số hoá đơn</button>' : ''}${form('Lưu số hoá đơn')}`
    : st === 'handled' ? `<p class="muted small">Việc hoá đơn đã được xử lý nhưng đơn chưa có số hoá đơn. Nhập số để lưu hồ sơ.</p>${form('Lưu số hoá đơn')}`
    : st === 'requested' ? `<dl class="kv">${requested}</dl><p class="muted small">Đã tạo việc "Xuất hoá đơn" cho nhóm Kế toán. Sau khi xuất, Kế toán hoặc nhân viên phụ trách nhập số hoá đơn vào đây.</p>
       <button type="button" class="btn ghost small" id="invoice-request" title="Đổi email nhận, cách xuất hoặc ghi chú">Sửa yêu cầu</button>${form('Đã xuất – lưu số hoá đơn')}`
    : `<p class="muted">Chưa yêu cầu xuất hoá đơn. Khi đơn giao xong, hệ thống tự yêu cầu và giao việc cho nhóm Kế toán.</p>
       ${o.status === 'draft' && !o.external ? '' : '<button type="button" class="btn secondary small" id="invoice-request" title="Tạo việc Xuất hoá đơn cho nhóm Kế toán">🧾 Yêu cầu xuất hoá đơn</button>' + form('Lưu số hoá đơn')}`;
}
document.addEventListener('click', async e => {
  if (e.target.id === 'invoice-edit') { const f = document.getElementById('invoice-form'); f.hidden = false; e.target.hidden = true; f.invoiceNo.focus(); return; }
  if (e.target.id !== 'invoice-request') return;
  // Hộp yêu cầu xuất hoá đơn của app: email nhận (mặc định email trên đơn / của khách, sửa được), cách xuất, ghi chú.
  const o = sales.order, f = $('#invoice-req-form');
  $('#invoice-req-order').textContent = `${docNo()} · ${o.customerName}`; $('#invoice-req-error').textContent = '';
  f.email.value = o.invoiceEmail || o.email || o.customerEmail || '';
  $('#invoice-req-email-hint').textContent = f.email.value ? 'Lấy từ thông tin khách hàng – sửa lại nếu khách muốn nhận ở email khác.' : 'Khách chưa có email – nhập email nhận hoá đơn.';
  f.note.value = o.invoiceStatus === 'requested' ? o.invoiceRequestNote || '' : '';
  f.querySelector(`[name=mode][value="${o.invoiceMode === 'draft' && o.invoiceStatus === 'requested' ? 'draft' : 'issue'}"]`).checked = true;
  $('#invoice-req-save').textContent = o.invoiceStatus === 'requested' ? 'Lưu thay đổi' : 'Gửi yêu cầu cho kế toán';
  $('#invoice-req-dialog').showModal(); f.email.focus();
});
$('#invoice-req-form').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, btn = $('#invoice-req-save'), email = f.email.value.trim();
  const bad = email.split(/[,;\s]+/).filter(Boolean).find(x => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x));
  if (bad) { $('#invoice-req-error').textContent = `Email "${bad}" chưa đúng.`; f.email.focus(); return; }
  if (!email && !confirm('Chưa có email nhận hoá đơn. Vẫn gửi yêu cầu?')) return;
  btn.disabled = true;
  const requestedOrder=sales.order;
  try {
    const r = await api(`/orders/${encodeURIComponent(requestedOrder.id)}/invoice-request`, 'POST', { email, note: f.note.value, mode: f.mode.value, ...(requestedOrder.external?{revision:requestedOrder.accountingRevision}:{}) });
    $('#invoice-req-dialog').close();if(sales.order?.id!==requestedOrder.id)return;toast(r.updated ? 'Đã cập nhật yêu cầu xuất hoá đơn.' : 'Đã yêu cầu xuất hoá đơn – nhóm Kế toán nhận việc.'); openOrder(requestedOrder.id); tasksView().badge();
  } catch (ex) { $('#invoice-req-error').textContent = ex.message; } finally { btn.disabled = false; }
});
document.addEventListener('submit', async e => {
  if (e.target.id !== 'invoice-form') return;
  e.preventDefault();
  const f = e.target, btn = f.querySelector('button[type="submit"],button:not([type])'); btn.disabled = true;
  try { const order=sales.order;await api(`/orders/${encodeURIComponent(order.id)}/invoice`, 'PUT', { invoiceNo: f.invoiceNo.value, invoiceDate: f.invoiceDate.value, ...(order.external?{revision:order.accountingRevision}:{}) });if(sales.order?.id!==order.id)return;toast('Đã lưu số hoá đơn.'); openOrder(order.id); tasksView().badge(); }
  catch (ex) { toast(ex.message, 'err'); btn.disabled = false; }
});
// ----- Phiếu đóng gói: "📦 Yêu cầu đóng gói" chia số lượng theo nguồn hàng → mỗi nguồn một phiếu → gửi kho → kho xác nhận kèm 1–3 ảnh.
const PACK_SOURCES = { warehouse: 'Kho', store: 'Điều chuyển từ cửa hàng', supplier: 'Nhập từ NCC', agent: 'Lấy từ đại lý', other: 'Nguồn khác' };
const PACK_STATUS = { draft: ['Nháp – chưa gửi kho', 'warn'], sent: ['Đã gửi kho', 'info'], packed: ['Kho đã đóng ✓', 'ok'], cancelled: ['Đã huỷ', 'muted'] };
const kg = v => v === null || v === undefined ? '' : `~${fmtNum(v)} kg`;
const packing = { lines: [], orderId: '', hasSchedule: false };
const packingSupplierChoices = initPackingSupplierChoices($('#pack-form'));
const packingEarlyRequest = initPackingEarlyRequest({ root: $('#pack-form'), api, lines: () => packing.lines, parseNum, toast,
  canRequest: () => can('page.purchases') && (isManager() || state.user?.positionId === 'sale-admin') });
// Reuse the original action nodes, including their handlers and permission checks.
function orderWorkTabs(order){
  const card=$('#order-delivery-card');
  const crm=order && (order.channel||'crm')==='crm';
  const title=card.querySelector('.card-title');
  let tabs=card.querySelector('.order-work-tabs');
  if(!tabs){
    tabs=document.createElement('div');
    tabs.className='order-work-tabs';
    tabs.setAttribute('role','tablist');
    tabs.setAttribute('aria-label','Giao hàng và đóng gói');
    title.after(tabs);
    for(const [key,label] of [['delivery','Giao hàng'],['packing','Đóng gói']]){
      const button=document.createElement('button');
      button.type='button';button.id='work-tab-'+key;button.textContent=label;
      button.setAttribute('role','tab');
      const panel=document.createElement('div');
      panel.id='work-panel-'+key;
      button.setAttribute('aria-controls',panel.id);
      const action=document.createElement('div');
      action.className='order-work-action';
      const list=key==='delivery'?$('#order-deliveries'):$('#order-packing');
      action.append(key==='delivery'?$('#order-new-delivery'):$('#order-pack'));
      panel.append(action);
      if(key==='packing'){
        // Older cached templates may not have the source container yet.
        const tools=$('#order-source-tools') || document.createElement('div');
        tools.id='order-source-tools';
        panel.append(tools);
      }
      panel.append(list);
      card.append(panel);tabs.append(button);
      button.onclick=()=>activate(key);
      button.onkeydown=e=>{
        if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
        e.preventDefault();
        const next=e.key==='Home'?'delivery':e.key==='End'?'packing':key==='delivery'?'packing':'delivery';
        activate(next);$('#work-tab-'+next).focus();
      };
    }
  }
  function activate(selected){
    if (card.dataset.section !== selected) cancelPackOpen();
    card.dataset.section=selected;
    for(const key of ['delivery','packing']){
      const btn=$('#work-tab-'+key),panel=$('#work-panel-'+key),active=key===selected;
      btn.tabIndex=active?0:-1;
      btn.setAttribute('aria-selected',String(active));
      panel.hidden=card.dataset.tabs==='on'&&!active;
      if(card.dataset.tabs==='on'){
        panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby',btn.id);
      }else{
        panel.removeAttribute('role');panel.removeAttribute('aria-labelledby');
      }
    }
  }
  const same=crm && card.dataset.order===order.id;
  card.dataset.order=crm?order.id:'';
  card.dataset.tabs=crm?'on':'off';
  title.hidden=!!crm;tabs.hidden=!crm;
  $('#order-source-tools').replaceChildren();
  activate(same?card.dataset.section:'delivery');
}
function syncOrderPackingButton(data) {
  const button = $('#order-pack'), full = !data.lines.some(line => line.left > 1e-9);
  if (button.dataset?.opening) delete button.dataset.restoreEnabled;
  button.disabled = !data.canRequest || full;
  button.title = full ? 'Mọi sản phẩm đã có đủ phiếu đóng gói. Huỷ phiếu cũ nếu cần lập lại.' : 'Lên lịch giao và lập phiếu trong một lần lưu; đơn một nguồn gửi kho ngay.';
}
async function loadOrderPacking(orderId) {
  const run = orderLoadRun;
  const access = state.packingSession?.signal;
  if (!access || access.aborted) return;
  const box = $('#order-packing'); box.innerHTML = '';
  let d; try { d = await api(`/orders/${encodeURIComponent(orderId)}/packing`); } catch { return; }
  if (run !== orderLoadRun || access.aborted || sales.order?.id !== orderId) return;
  packing.lines = d.lines; packing.orderId = orderId;
  if(sales.detail?.order?.id===orderId){sales.detail.packingMeta=d;renderProgress(sales.detail);}
  syncOrderPackingButton(d);
  const live = d.slips.filter(x => x.status !== 'cancelled'), drafts = live.filter(x => x.status === 'draft');
  if (!live.length) return;
  box.innerHTML = `<div class="pack-slips"><div class="card-title-row"><b>Phiếu đóng gói</b>${drafts.length > 1 ? `<button type="button" class="btn primary small" data-slip-send-all>Gửi kho ${drafts.length} phiếu nháp</button>` : ''}</div>
    <ul class="plain-list">${live.map(x => `<li><span><a href="#/packing/${esc(x.id)}"><b>${esc(x.slipNo)}</b></a> · ${esc(x.sourceLabel)}${x.sourceNote ? ': ' + esc(x.sourceNote) : ''}
      <small>${x.lines.map(l => `${esc(l.name)}: ${fmtNum(l.qty)} ${esc(l.unit)}`).join(' · ')}${x.totalWeight ? ' · ' + kg(x.totalWeight) : ''}${x.photoCount ? ` · ${x.photoCount} ảnh` : ''}</small>
      <small>${shipText(x)}</small></span>
      <span class="row-gap">${pill(PACK_STATUS, x.status)}${x.status === 'draft' ? `<button type="button" class="btn secondary small" data-slip-send="${esc(x.id)}">Gửi kho</button>` : ''}${x.status === 'draft' || x.status === 'sent' ? `<button type="button" class="btn ghost small" data-slip-cancel="${esc(x.id)}">Huỷ</button>` : ''}</span></li>`).join('')}</ul></div>`;
}
/** Giao tới + gửi xe của phiếu đóng gói (một dòng). */
const shipText = k => `${k.shipTo === 'workshop' ? '🖨️ Giao về xưởng in: ' + esc(k.shipName) : '🏠 Giao thẳng cho khách'}${k.carrierName ? ` · 🚚 Gửi xe ${esc(k.carrierName)}${k.carrierPhone ? ' (' + esc(k.carrierPhone) + ')' : ''}` : ''}`;
/** Một dòng nguồn khác kho (cửa hàng / NCC / đại lý…) trong hộp yêu cầu đóng gói. */
const packSourceRow = (qty = '', incoming = null) => `<div class="pack-src"><select data-src aria-label="Nguồn hàng">${Object.entries(PACK_SOURCES).filter(([k]) => k !== 'warehouse').map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}<option value="incoming">Hàng đang chờ về${Number(incoming) > 0 ? ` (${fmtNum(Number(incoming))})` : ''}</option></select>
  <input data-src-note maxlength="200" placeholder="Tên cửa hàng / NCC / đại lý" aria-label="Lấy từ đâu"><input class="num-input" inputmode="decimal" data-src-qty value="${qty === '' ? '' : fmtNum(qty)}" placeholder="SL" aria-label="Số lượng">
  <button type="button" class="icon-btn danger" data-src-del title="Bỏ nguồn này" aria-label="Bỏ nguồn này">×</button></div>`;
// This button owns its pending state. A generic GET unlock could restore a stale disabled flag.
$('#order-pack').dataset.noBusy = '';
$('#order-pack').addEventListener('click', () => openPackDialog());
async function openPackDialog(choice) {
  const run=orderLoadRun, access=state.packingSession?.signal, route=location.hash, session=token;
  const o = sales.order; if (!o) return;
  const btn = $('#order-pack');
  // The source shortcut already has its own read. The header button may
  // still be loading. Revalidate the selected line before opening either way.
  if (btn.hidden || (btn.disabled && !choice) || btn.dataset.opening || $('#pack-dialog').open || $('#delivery-dialog').open) return;
  const intent=++packIntent;
  const current=()=>intent===packIntent && !$('#delivery-dialog').open &&
    run===orderLoadRun && !access?.aborted && sales.order?.id===o.id && route===location.hash && session===token;
  btn.dataset.opening=String(intent); btn.setAttribute('aria-busy','true');
  if (!btn.disabled) btn.dataset.restoreEnabled='1';
  const wasDisabled=btn.disabled;
  let checked;
  btn.disabled = true;
  try {
    const d = await api(`/orders/${encodeURIComponent(o.id)}/packing?early=1`,'GET',undefined,{fresh:true}); if(!current())return;
    checked=d;
    const stockPick=choice?.stock||(choice?.stockQty?[{lineId:choice.lineId,qty:choice.stockQty}]:null);
    if(choice?.trip && !d.schedules?.some(t=>t.id===choice.trip.id && t.version===choice.trip.version &&
        stockPick.every(x=>t.room?.[x.lineId]+1e-9>=x.qty)))
      return toast('Lịch giao vừa đổi. Tải lại đơn để chọn chuyến.', 'err');
    const picked=new Map((stockPick||[]).map(x=>[x.lineId,x.qty]));
    if(choice && !stockPick && !d.lines.some(l=>l.id===choice.lineId && l.early?.some(a=>a.id===choice.id && a.fingerprint===choice.fingerprint)))
      return toast('Nguồn hàng vừa thay đổi. Mở lại đơn để kiểm tra phiếu NCC.', 'err');
    for(const pick of stockPick||[]){
      const line=d.lines.find(x=>x.id===pick.lineId);
      const stock=d.stockAvailability?.find(x=>x.sku===line?.sku && x.warehouseId===o.warehouseId);
      const other=d.lines.filter(x=>x.id!==pick.lineId && x.sku===line?.sku).reduce((n,x)=>n+(x.heldForLine||0),0);
      if(!line||!stock||(stockPick.length>1&&other>0)||pick.qty>Math.min(line.left,line.packRoom??line.left,stock.available-other,line.heldForLine||Infinity))
        return toast('Số lượng hoặc kho vừa thay đổi. Tải lại đơn để kiểm tra.','err');
      stock.available-=other;
    }
    packing.lines = d.lines;
    syncOrderPackingButton(d);
    if (!d.canRequest) return toast('Đơn chưa xác nhận, đã huỷ hoặc đã giao xong.', 'err');
    const todo = d.lines.filter(l => l.left > 1e-9 && (!stockPick || (picked.has(l.id) && (l.packRoom??l.left)>0)))
      .map(l=>({...l,left:Math.min(l.left,l.packRoom??l.left,picked.get(l.id)??Infinity)}));
    if (!todo.length) return toast('Mọi dòng hàng đã có phiếu đóng gói. Huỷ phiếu cũ nếu cần lập lại.', 'err');
    // Tồn khả dụng của kho (như trang Khách hỏi tồn): mặc định lấy từ kho tối đa bằng tồn, phần thiếu bắt buộc nhập nguồn khác.
    const skus = [...new Set(todo.map(l => l.sku).filter(Boolean))], stock = new Map();
    try { for (let i = 0; i < skus.length; i += 200) { const r = await api('/products?skus=' + encodeURIComponent(skus.slice(i, i + 200).join(','))); applyCatalogMeta(r); for (const p of r.products) stock.set(p.sku, p); } } catch { /* không có số liệu tồn: để kho = đủ */ }
    if(!current())return;
    $('#pack-order').textContent = `${docNo()} · ${o.customerName}`; $('#pack-error').textContent = ''; $('#pack-form').note.value = '';
    // Đơn CRM đã trừ kho bán lúc duyệt: số dư kho bán đã trừ phần của chính đơn → cộng lại phần chưa đóng gói, chỉ tính kho bán.
    const soldWh = d.soldWarehouseId || '', ownLeft = new Map();
    for (const l of todo) if (l.sku) ownLeft.set(l.sku, (ownLeft.get(l.sku) || 0) + l.left);
    const scopedStock=new Map((d.stockAvailability||[]).map(s=>[s.sku,s]));
    const packAv = p => soldWh ? Math.max(0, (Number(p.stock?.[soldWh]) || 0) + (ownLeft.get(p.sku) || 0))
      : Math.max(0, availableStock(p)+(state.holds.get(p.sku)||[]).filter(h=>h.orderId===o.id).reduce((sum,h)=>sum+h.qty,0));
    $('#pack-lines').innerHTML = todo.map(l => {
      if(l.inventoryPolicy==='untracked')return `<div class="pack-line" data-line="${esc(l.id)}" data-av=""><b>${esc(l.name)}</b><p class="muted small">${esc(l.sku)} · Không trừ kho</p><label>Cần đóng<input class="num-input" inputmode="decimal" data-need value="${fmtNum(l.left)}"></label><input type="hidden" data-wh value="0"></div>`;
      // Đơn / HĐKT không quản lý tồn (Sale): không đối chiếu tồn, không bắt chọn nguồn khác – lấy đủ số cần đóng.
      const p = l.sku ? stock.get(l.sku) : null, scoped=scopedStock.get(l.sku),av = o.stockMode==='untracked' ? null : scoped?scoped.available:p ? packAv(p) : null, fromStock = av === null ? l.left : Math.min(l.left, av), short = l.left - fromStock, incoming = p ? kindStock(p, 'incoming') : null;
      // Đủ tồn: chỉ hiện "Lấy từ <kho> x/x ✓", ô nhập (giá trị mặc định giữ nguyên) mở khi bấm "Sửa".
      const ok = short <= 1e-9;
      return `<div class="pack-line${ok ? ' is-ok' : ''}" ${o.stockMode==='untracked'?'data-whole-untracked':''} data-budget="${scoped && o.stockMode!=='untracked'?esc(l.sku):''}" data-line="${esc(l.id)}" data-av="${av ?? ''}" data-incoming="${incoming ?? ''}">
        <div class="pack-head"><b>${esc(l.name)}</b><small>${esc(l.sku || 'Chưa có mã')} · ${esc(l.unit || '')} · đơn ${fmtNum(l.qty)}${l.packed ? ` · đã có phiếu ${fmtNum(l.packed)}` : ''}</small></div>
        ${ok ? `<p class="pack-ok" data-wh-name="${esc(o.warehouseName || 'kho')}"><span>Lấy từ ${esc(o.warehouseName || 'kho')} ${fmtNum(fromStock)}/${fmtNum(l.left)} ✓${av === null ? (o.stockMode==='untracked' ? ' · không quản lý tồn' : ' · chưa có số tồn') : ''}</span><button type="button" class="btn ghost small" data-pack-edit aria-expanded="false">Sửa</button></p>` : ''}
        ${scoped && l.heldForLine ? `<p class="pack-incoming-hint">Đã giữ riêng cho dòng này: ${fmtNum(l.heldForLine)} ${esc(l.unit)}.</p>` : ''}
        ${l.earlyWarning ? `<p class="pack-incoming-hint" role="alert">${esc(l.earlyWarning)}</p>` : ''}
        ${l.pendingSource ? `<p class="pack-incoming-hint">Đã phân bổ ${fmtNum(l.pendingSource)} ${esc(l.unit)} đang chờ nhận. Chỉ lập phiếu cho phần còn lại.</p>` : ''}
        ${(l.blockedEarly||[]).map(a=>`<p class="pack-incoming-hint">NCC đã duyệt ${esc(a.ticket)} · ${fmtNum(a.qty)} ${esc(l.unit)}. Chỉ còn ${fmtNum(l.sourceRoom)} chưa có nguồn. Kiểm tra giữ hàng và phân bổ trước khi đổi nguồn.</p>`).join('')}
        ${!l.blockedEarly?.length && l.sourceRoom!==undefined && l.sourceRoom<l.left ? `<p class="pack-incoming-hint">Còn ${fmtNum(l.sourceRoom)} ${esc(l.unit)} chưa có nguồn. Kiểm tra phần đã giữ hoặc phân bổ trước khi đổi nguồn.</p>` : ''}
        ${(l.early||[]).map(a=>`<div class="pack-incoming-hint" data-approved="${esc(a.id)}">
          <b>NCC đã đồng ý giao trước · ${esc(a.ticket)} · ${fmtNum(a.qty)} ${esc(l.unit)}</b>
          <small>${esc(a.purchase)}${a.pickupDate?' · Ngày lấy '+esc(a.pickupDate.split('-').reverse().join('/')):''} · ${a.linked?(a.selectableTogether===false?'Cùng nguồn, không đủ cho tất cả phiếu. Chọn phiếu cần dùng.':'Đã xin từ dòng này'):'Chưa gắn với dòng đơn. Kiểm tra đúng phiếu trước khi chọn.'}</small>
          <button type="button" class="btn secondary small" data-use-approved>Dùng phiếu này</button>
          <small data-approved-info hidden>Đã chọn · Chỉ lưu nháp, chưa nhập kho và không thay đổi lượng giữ.</small></div>`).join('')}
        <div class="pack-edit"${ok ? ' hidden' : ''}><div class="pack-grid"><label>Cần đóng<input class="num-input" inputmode="decimal" data-need value="${fmtNum(l.left)}"></label>
          <label>${soldWh ? `<span title="Tồn ${esc(o.warehouseName || 'kho bán')} + phần đơn này đã trừ lúc duyệt mà chưa đóng gói">Tồn kho bán</span>` : scoped?`<span title="Tồn ${fmtNum(scoped.onHand)} − giữ cho đơn khác ${fmtNum(scoped.reservedOther)} − phần đã dành trên phiếu chưa xuất và dòng khác; không trừ phần giữ của chính đơn này">Khả dụng · ${esc(o.warehouseName || 'kho bán')}</span>`:'Tồn kho'}<span class="pack-av ${av !== null && av < l.left ? 'danger-text' : ''}">${av === null ? '—' : fmtNum(av)}</span></label>
          <label>Lấy từ kho<input class="num-input" inputmode="decimal" data-wh value="${fmtNum(fromStock)}"></label></div>
        <p class="pack-warn" ${short > 1e-9 ? '' : 'hidden'}>⚠️ Kho không đủ – nhập phần còn lại lấy từ đâu.</p>
        ${incoming > 0 && !l.earlyWarning && !l.early?.length ? `<p class="pack-incoming-hint" role="note"><b>Có hàng đang chờ về: ${fmtNum(incoming)} ${esc(p?.unit || l.unit || '')}</b><small>Tổng hàng chưa nhận từ các đơn mua NCC. Chọn “Hàng đang chờ về” rồi bấm “Xin giao trước” để lập phiếu nháp.</small></p>` : ''}
        <div data-srcs>${short > 1e-9 ? packSourceRow(short, incoming) : ''}</div>
        <button type="button" class="btn ghost small" data-src-add>＋ Thêm nguồn hàng</button></div></div>`;
    }).join('');
    for(const src of $$('#pack-lines [data-budget] .pack-src'))src.dataset.auto='1';
    balancePackRows();
    packingSupplierChoices.setSuppliers(d.supplierChoices || []);
    fillPackShip(d.delivery); fillPackSchedule(d.schedules || [], o, choice?.trip?.id);
    for(const row of $$('.pack-line',$('#pack-lines'))){
      const line=todo.find(l=>l.id===row.dataset.line);
      if(stockPick)continue;
      if(choice && choice.lineId===line.id){
        const box=$$('[data-approved]',row).find(b=>b.dataset.approved===choice.id);
        if(!box)return toast('Mở lại đơn để kiểm tra nguồn hàng.', 'err');
        box.querySelector('[data-use-approved]').click();
        if(box.dataset.chosen!=='1')return;
        continue;
      }
      const linked=(line.early||[]).filter(a=>a.linked && a.selectableTogether!==false);
      if(linked.length && linked.reduce((sum,a)=>sum+a.qty,0)<=Math.min(line.left,line.sourceRoom??line.left)){
        const ids=new Set(linked.map(a=>a.id));
        for(const box of $$('[data-approved]',row))
          if(ids.has(box.dataset.approved)) box.querySelector('[data-use-approved]').click();
      }
    }
    $('#pack-form').dataset.view=String(run);
    $('#pack-form').dataset.openKey=crypto.randomUUID();
    $('#pack-dialog').showModal();
  } catch (ex) { if(current()) toast(ex.message, 'err'); }
  finally {
    if (btn.dataset.opening === String(intent)) {
      delete btn.dataset.opening; btn.removeAttribute('aria-busy');
      delete btn.dataset.restoreEnabled;
      if (current()) {
        if (checked) syncOrderPackingButton(checked);
        else btn.disabled = wasDisabled;
      }
    }
  }
}
/** A single save can schedule the selected quantities and create the packing slips. */
function fillPackSchedule(schedules, order, selectedId) {
  packing.schedules=schedules;
  const picker=$('#pack-form').elements?.existingTrip;
  if(picker){
    picker.replaceChildren(new Option('Chọn chuyến giao',''));
    for(const t of schedules)picker.add(new Option(t.deliveryNo+' · '+fmtDate(t.plannedDate)+' '+(t.timeSlot||''),t.id));
    picker.value=selectedId || (schedules.length===1?schedules[0].id:'');
  }
  const f = $('#pack-form'); packing.hasSchedule = schedules.length > 0;
  f.createSchedule.checked = !packing.hasSchedule; f.createSchedule.disabled = !packing.hasSchedule;
  f.plannedDate.value = order.expectedDeliveryDate || todayIso(); f.timeSlot.value = ''; f.receiverName.value = orderRecipient(order).receiverName;
  $('#pack-existing-schedule').textContent = packing.hasSchedule
    ? 'Dùng lịch đã có: ' + schedules.map(x => `${x.deliveryNo} · ${fmtDate(x.plannedDate)}`).join('; ') + '. Chọn tạo lịch mới chỉ khi đây là chuyến giao khác.'
    : 'Chưa có lịch giao. Ngày giao và số lượng sẽ được lưu cùng phiếu đóng gói.';
  showPackSchedule();
}
function showPackSchedule() {
  const f = $('#pack-form');
  const picker=f.elements?.existingTrip;
  if(picker){
    picker.disabled=f.createSchedule.checked || f.shipTo.value!=='customer' || (sales.order.channel||'crm')!=='crm';
    picker.closest('label').hidden=picker.disabled;
  }
  for (const input of $('#pack-schedule-fields').querySelectorAll('input')) input.disabled = !f.createSchedule.checked;
}
/** Phần "Giao hàng" của hộp đóng gói: có phí in → mặc định về xưởng in; chọn xưởng / nhà xe trong danh sách tự điền địa chỉ, SĐT. */
let packShip = { workshops: [], carriers: [] };
function fillPackShip(dv = {}) {
  const f = $('#pack-form'); packShip = { workshops: dv.workshops || [], carriers: dv.carriers || [] };
  const opts = list => list.map(x => `<option value="${esc(x.name)}">${esc([x.phone, x.address].filter(Boolean).join(' · '))}</option>`).join('');
  $('#pack-ws-list').innerHTML = opts(packShip.workshops); $('#pack-carrier-list').innerHTML = opts(packShip.carriers);
  for (const k of ['wsName', 'wsPhone', 'wsAddress', 'carrierName', 'carrierPhone']) f[k].value = '';
  f.custAddress.value = dv.customer?.address || ''; f.custPhone.value = dv.customer?.phone || '';
  f.querySelector(`[name=shipTo][value=${dv.hasPrintFee ? 'workshop' : 'customer'}]`).checked = true;
  $('#pack-ship-hint').textContent = dv.hasPrintFee ? 'Đơn có phí in logo: mặc định giao về xưởng in để in trước khi giao khách.' : 'Đơn không có phí in: giao thẳng cho khách theo địa chỉ giao hàng.';
  showPackShip();
}
function showPackShip() {
  const to = $('#pack-form').querySelector('[name=shipTo]:checked')?.value || 'customer';
  $$('[data-ship]', $('#pack-form')).forEach(el => el.hidden = el.dataset.ship !== to);
}
function readPackShip() {
  const f = $('#pack-form'), to = f.querySelector('[name=shipTo]:checked')?.value || 'customer';
  const ship = to === 'workshop' ? { to, name: f.wsName.value.trim(), address: f.wsAddress.value.trim(), phone: f.wsPhone.value.trim() }
    : { to, address: f.custAddress.value.trim(), phone: f.custPhone.value.trim() };
  if (to === 'workshop' && !ship.name) throw new Error('Chọn hoặc gõ tên xưởng in nhận hàng.');
  return { ...ship, carrierName: f.carrierName.value.trim(), carrierPhone: f.carrierPhone.value.trim() };
}
$('#pack-form').addEventListener('change', e => { if (e.target.name === 'shipTo') showPackShip(); if (['shipTo','createSchedule'].includes(e.target.name)) showPackSchedule(); });
$('#pack-form').addEventListener('input', e => {
  const f = $('#pack-form'), pick = (list, v) => list.find(x => normalize(x.name) === normalize(v));
  if (e.target.name === 'wsName') { const w = pick(packShip.workshops, e.target.value); if (w) { f.wsAddress.value = w.address || f.wsAddress.value; f.wsPhone.value = w.phone || f.wsPhone.value; } }
  if (e.target.name === 'carrierName') { const c = pick(packShip.carriers, e.target.value); if (c) f.carrierPhone.value = c.phone || f.carrierPhone.value; }
});
/** Kiểm tra từng dòng: kho + các nguồn khác = số cần đóng; nguồn khác phải ghi rõ. Trả về danh sách phân bổ hoặc ném lỗi. */
function readPackForm() {
  balancePackRows(null,true);
  if (packingEarlyRequest.isBusy()) throw new Error('Đang lưu phiếu xin lấy trước. Vui lòng chờ.');
  const out = [];
  for (const row of $$('.pack-line', $('#pack-lines'))) {
    const line = packing.lines.find(l => l.id === row.dataset.line), name = line?.name || '';
    const need = parseNum(row.querySelector('[data-need]').value || '0'), wh = parseNum(row.querySelector('[data-wh]').value || '0');
    if (need < 0 || wh < 0) throw new Error(`Số lượng của "${name}" không hợp lệ.`);
    if (need > line.left + 1e-9) throw new Error(`"${name}" chỉ còn ${fmtNum(line.left)} chưa đóng gói.`);
    if (need <= 0) continue;
    if(line.inventoryPolicy==='untracked'){out.push({orderLineId:line.id,qty:need,source:'other',sourceNote:'Sale · Không trừ kho'});continue;}
    const av = row.dataset.av === '' ? null : Number(row.dataset.av);
    if (av !== null && wh > av + 1e-9 && !confirm(`"${name}": lấy từ kho ${fmtNum(wh)} nhưng tồn kho chỉ ${fmtNum(av)}. Vẫn lưu?`)) throw new Error('Sửa lại số lấy từ kho.');
    const srcs = $$('.pack-src', row).map(r => ({ source: r.querySelector('[data-src]').value, sourceNote: r.querySelector('[data-src-note]').value.trim(), qty: parseNum(r.querySelector('[data-src-qty]').value || '0') })).filter(x => x.qty > 0);
    if (srcs.some(x => x.source === 'incoming')) throw new Error(`"${name}": bấm "Xin giao trước" để lưu phiếu nháp. Khi hàng đã sẵn sàng, chọn lại nguồn thực tế trước khi gửi kho đóng gói.`);
    for(const a of chosenEarly(row)) srcs.push({source:'warehouse',earlyId:a.id,earlyFingerprint:a.fingerprint,sourceNote:'Chờ về · '+a.ticket+' · '+a.purchase,qty:a.qty});
    const total = wh + srcs.reduce((t, x) => t + x.qty, 0);
    if (Math.abs(total - need) > 1e-9) throw new Error(`"${name}": kho ${fmtNum(wh)} + nguồn khác ${fmtNum(total - wh)} = ${fmtNum(total)}, chưa khớp số cần đóng ${fmtNum(need)}.`);
    const missing = srcs.find(x => !x.sourceNote); if (missing) throw new Error(`"${name}": ghi rõ ${PACK_SOURCES[missing.source].toLowerCase()} nào.`);
    if (wh > 0) out.push({ orderLineId: line.id, qty: wh, source: 'warehouse' });
    for (const x of srcs) out.push({ orderLineId: line.id, ...x });
  }
  if (!out.length) throw new Error('Chưa có dòng hàng nào để đóng gói.');
  return out;
}
$('#pack-lines').addEventListener('click', e => {
  const row = e.target.closest('.pack-line'); if (!row) return;
  const button=e.target.closest('[data-use-approved]');
  if(button){
    if(packingEarlyRequest.isBusy())return;
    const box=button.closest('[data-approved]'), selected=box.dataset.chosen==='1';
    const line=packing.lines.find(l=>l.id===row.dataset.line);
    const a=line?.early?.find(x=>x.id===box.dataset.approved);
    const need=parseNum(row.querySelector('[data-need]').value||'0');
    const srcs=row.querySelector('[data-srcs]');
    const used=chosenEarly(row).reduce((sum,x)=>sum+x.qty,0);
    const remaining=need-used+(selected?a?.qty:-a?.qty);
    if(!a || !Number.isFinite(remaining) || remaining<0) return toast('Số lượng trên phiếu vượt phần cần đóng. Kiểm tra lại số lượng.','err');
    if(!selected && $$('#pack-lines [data-chosen="1"]').some(b=>b.dataset.approved===a.id))return toast('Đã chọn phiếu này ở dòng khác.','err');
    if(srcs.querySelector('[data-early-result]')?.textContent) return toast('Kiểm tra phiếu xin giao trước vừa lập trước khi đổi nguồn.','err');
    if([...srcs.querySelectorAll('[data-src-note]')].some(n=>n.value.trim()) || srcs.children.length>1 || srcs.querySelector('[data-src]')?.selectedIndex>0)
      if(!confirm('Tính lại lượng lấy từ kho và thay các nguồn nhập tay của dòng này?')) return;
    if(row.querySelector('.pack-edit').hidden) row.querySelector('[data-pack-edit]').click();
    box.dataset.chosen=selected?'0':'1';
    box.querySelector('[data-approved-info]').hidden=selected;
    button.textContent=selected?'Dùng phiếu này':'Bỏ chọn';
    srcs.replaceChildren();
    const wh=row.querySelector('[data-wh]');
    wh.value=fmtNum(Math.min(remaining,row.dataset.av===''?parseNum(wh.value):Number(row.dataset.av)));
    delete wh.dataset.manual;
    if(row.dataset.budget)balancePackRows();else wh.dispatchEvent(new Event('input',{bubbles:true}));
    $('#pack-error').textContent='';
    return;
  }
  const edit = e.target.closest('[data-pack-edit]');
  if (edit) { const box = row.querySelector('.pack-edit'), open = box.hidden; box.hidden = !open; edit.setAttribute('aria-expanded', String(open)); edit.textContent = open ? 'Thu gọn' : 'Sửa'; if (open) box.querySelector('[data-need]').focus(); return; }
  if (e.target.closest('[data-src-add]')) { row.querySelector('[data-srcs]').insertAdjacentHTML('beforeend', packSourceRow('', Number(row.dataset.incoming))); row.querySelector('.pack-src:last-child [data-src-note]').focus(); }
  if (e.target.closest('[data-src-del]')) { e.target.closest('.pack-src').remove(); balancePackRows(); }
});
function chosenEarly(row){
  const choices=packing.lines.find(l=>l.id===row.dataset.line)?.early||[];
  return choices.filter(a=>$$('[data-chosen="1"]',row).some(b=>b.dataset.approved===a.id));
}
// Legacy Sale: the warehouse field is a packing quantity, not a stock reservation.
// Follow the remaining demand until the user explicitly edits that field.
function balanceUntrackedPackRow(row, target) {
  const wh = row.querySelector('[data-wh]');
  if (target === wh) wh.dataset.manual = '1';
  const need = parseNum(row.querySelector('[data-need]').value || '0');
  const assigned = chosenEarly(row).reduce((n, a) => n + a.qty, 0)
    + $$('[data-src-qty]', row).reduce((n, field) => n + Math.max(0, parseNum(field.value || '0')), 0);
  if (!wh.dataset.manual) wh.value = fmtNum(Math.max(0, need - assigned));
  const qty = parseNum(wh.value || '0');
  const gap = need - assigned - qty;
  const warning = row.querySelector('.pack-warn');
  warning.hidden = need <= 0 || Math.abs(gap) <= 1e-9;
  warning.textContent = warning.hidden ? '' : (gap > 0
    ? 'Còn thiếu ' + fmtNum(gap) + '. Điều chỉnh lượng lấy từ kho hoặc nguồn đã chọn.'
    : 'Nguồn vượt lượng cần đóng ' + fmtNum(-gap) + '. Kiểm tra lại phân bổ.');
  const summary = row.querySelector('.pack-ok');
  summary.firstElementChild.textContent = 'Lấy từ ' + summary.dataset.whName + ' ' + fmtNum(qty) + '/' + fmtNum(need)
    + (need > 0 && warning.hidden && !assigned ? ' ✓' : '') + ' · không quản lý tồn';
}
// One scoped quantity per SKU, irrespective of artwork or number of rows.
// Edited source rows are never silently removed when an earlier row changes.
function balancePackRows(target,validate=false){
  const groups=new Map();
  for(const row of $$('.pack-line',$('#pack-lines'))){
    if (row.hasAttribute('data-whole-untracked')) {
      balanceUntrackedPackRow(row, target);
      continue;
    }
    if(!row.dataset.budget)continue;
    const group=groups.get(row.dataset.budget)||[];
    groups.set(row.dataset.budget,group);
    const wh=row.querySelector('[data-wh]');
    if(target===wh)wh.dataset.manual='1';
    if(target && row.contains(target) && target.closest('.pack-src'))delete target.closest('.pack-src').dataset.auto;
    const need=parseNum(row.querySelector('[data-need]').value||'0');
    const other=$$('.pack-src:not([data-auto])',row).reduce((n,s)=>n+Math.max(0,parseNum(s.querySelector('[data-src-qty]').value||'0')),0);
    const left=need-chosenEarly(row).reduce((n,a)=>n+a.qty,0)-other;
    const held=packing.lines.find(l=>l.id===row.dataset.line)?.heldForLine||0;
    group.push({row,wh,need,left,held,qty:need>0?parseNum(wh.value||'0'):0});
  }
  for(const [sku,rows] of groups){
    const capacity=Number(rows[0].row.dataset.av);
    // A reduced quantity on one line never releases its hold to a sibling.
    let room=capacity-rows.reduce((n,x)=>n+Math.max(x.held,x.wh.dataset.manual?x.qty:0),0);
    let remaining=capacity-rows.reduce((n,x)=>n+(x.wh.dataset.manual?Math.max(0,x.qty):0),0);
    for(const x of rows)if(!x.wh.dataset.manual){
      x.qty=Math.max(0,Math.min(remaining,x.held+Math.max(0,room),x.left));
      room-=Math.max(0,x.qty-x.held);
      remaining-=x.qty;
      x.wh.value=fmtNum(x.qty);
    }
    const total=rows.reduce((n,x)=>n+Math.max(x.held,x.qty),0);
    for(const {row,need,qty,left,held} of rows){
      const gap=left-qty, over=total-capacity;
      const warn=row.querySelector('.pack-warn');
      const ok=row.querySelector('.pack-ok');
      const label=row.querySelector('.pack-av');
      const available=Math.max(0,capacity-total+Math.max(held,qty));
      label.textContent=fmtNum(available);
      label.classList.toggle('danger-text',available<left);
      if(rows.length>1)label.title='Tồn dùng chung '+sku+': '+fmtNum(capacity)+' trước khi chia cho các dòng';
      const reason=rows.some(x=>x.row!==row && x.held>x.qty)?' Hàng giữ cho dòng khác không tự chuyển.':'';
      const problem=over>1e-9 && qty>0?'Kho thiếu '+fmtNum(over)+' cho mã '+sku+' trên tất cả các dòng. Giảm lượng lấy từ kho.'+reason
        :gap>1e-9?'Còn thiếu '+fmtNum(gap)+' · giảm lượng cần đóng hoặc chọn thêm nguồn hàng.'+reason
        :gap < -1e-9?'Nguồn vượt lượng cần đóng '+fmtNum(-gap)+'. Kiểm tra lại.':'';
      warn.hidden=!problem;
      warn.textContent=problem?'⚠️ '+problem:'';
      if(problem){
        row.querySelector('.pack-edit').hidden=false;
        row.classList.remove('is-ok');
        const edit=row.querySelector('[data-pack-edit]');
        if(edit){edit.textContent='Thu gọn';edit.setAttribute('aria-expanded','true');}
      }
      if(ok)ok.firstElementChild.textContent='Lấy từ '+ok.dataset.whName+' '+fmtNum(qty)+'/'+fmtNum(need)+(!problem && need===qty?' ✓':'');
      const auto=row.querySelector('[data-auto]');
      if(gap>1e-9){
        if(auto)auto.querySelector('[data-src-qty]').value=fmtNum(gap);
        else if(!row.querySelector('.pack-src')){
          row.querySelector('[data-srcs]').insertAdjacentHTML('beforeend',packSourceRow(gap,Number(row.dataset.incoming)));
          row.querySelector('.pack-src').dataset.auto='1';
        }
      }else auto?.remove();
      if(validate && problem)throw new Error(sku+' · '+problem);
    }
  }
}
$('#pack-lines').addEventListener('input', e => {
  if(e.target.closest('[data-whole-untracked]') || e.target.closest('.pack-line')?.dataset.budget){balancePackRows(e.target);return;}
  // Đổi số cần đóng / lấy từ kho → cảnh báo khi kho không đủ.
  const row = e.target.closest('.pack-line'); if (!row || !e.target.matches('[data-need], [data-wh]')) return;
  const need = parseNum(row.querySelector('[data-need]').value || '0'), wh = parseNum(row.querySelector('[data-wh]').value || '0');
  if(!row.querySelector('.pack-warn'))return;
  const gap=need-wh-chosenEarly(row).reduce((sum,a)=>sum+a.qty,0);
  row.querySelector('.pack-warn').hidden = gap<=1e-9;
  const ok = row.querySelector('.pack-ok'); if (ok) ok.firstElementChild.textContent = `Lấy từ ${ok.dataset.whName} ${fmtNum(wh)}/${fmtNum(need)}${Math.abs(wh - need) <= 1e-9 ? ' ✓' : ''}`;
  // Kho thiếu mà chưa có dòng nguồn khác → thêm sẵn một dòng với phần còn lại.
  if (gap > 1e-9 && !row.querySelector('.pack-src')) row.querySelector('[data-srcs]').insertAdjacentHTML('beforeend', packSourceRow(gap, Number(row.dataset.incoming)));
});
$('#pack-form').addEventListener('submit', async e => {
  e.preventDefault();
  const view=orderLoadRun, route=location.hash;
  const openKey=e.target.dataset.openKey;
  const live=()=>openKey===e.target.dataset.openKey && view===orderLoadRun && location.hash===route && $('#pack-form').dataset.view===String(view) && $('#pack-dialog').open;
  if(!live())return;
  let allocations, delivery; try { allocations = readPackForm(); delivery = readPackShip(); } catch (ex) { $('#pack-error').textContent = ex.message; return; }
  const btn = $('#pack-save'); btn.disabled = true;
  try {
    const f = $('#pack-form'), order = sales.order;
    const groups = new Set(allocations.map(x => `${x.source}\u0000${(x.sourceNote || '').trim().toLowerCase()}`));
    const schedule = f.createSchedule.checked ? { plannedDate: f.plannedDate.value, timeSlot: f.timeSlot.value,
      receiverName: f.receiverName.value, receiverPhone: delivery.to === 'customer' ? delivery.phone : orderRecipient(order).receiverPhone,
      address: delivery.to === 'customer' ? delivery.address : order.address,
      carrier: delivery.to === 'customer' ? delivery.carrierName : '', note: f.note.value } : undefined;
    const warehouse=allocations.filter(x=>x.source==='warehouse' && !x.earlyId);
    let existingTrip;
    if(!schedule && delivery.to==='customer' && (order.channel||'crm')==='crm' && warehouse.length && f.elements?.existingTrip){
      const trip=packing.schedules.find(t=>t.id===f.elements.existingTrip.value);
      if(!trip)throw Error('Chọn chuyến giao cho các dòng lấy từ kho.');
      const need=new Map();
      for(const x of warehouse)need.set(x.orderLineId,(need.get(x.orderLineId)||0)+x.qty);
      if(![...need].every(([id,n])=>trip.room?.[id]+1e-9>=n))
        throw Error('Chuyến đã chọn không đủ số lượng từng dòng. Chọn lại hoặc tách phiếu theo chuyến trong Nguồn hàng.');
      existingTrip={id:trip.id,version:trip.version};
    }
    const r = await api(`/orders/${encodeURIComponent(order.id)}/packing`, 'POST', { allocations, delivery, schedule, existingTrip, sendToWarehouse: groups.size === 1 && !allocations.some(x=>x.earlyId), note: f.note.value });
    if(!live())return;
    $('#pack-dialog').close();
    toast(allocations.some(x=>x.earlyId)?'Đã lưu nháp. Chờ nhận hàng và kiểm tra tồn trước khi gửi kho.':r.sentToWarehouse ? 'Đã lưu và gửi phiếu cho kho đóng hàng.' : `Đã lưu ${r.slips.length} phiếu nháp. Kiểm tra nguồn hàng rồi bấm "Gửi kho".`);
    openOrder(order.id);
  } catch (ex) { if(live()) $('#pack-error').textContent = ex.message; } finally { btn.disabled = false; }
});
async function sendSlip(id) { await api(`/packing/${encodeURIComponent(id)}/send`, 'POST', {}); }
document.addEventListener('click', async e => {
  const send = e.target.closest('[data-slip-send]'), all = e.target.closest('[data-slip-send-all]'), cancel = e.target.closest('[data-slip-cancel]');
  if (!send && !all && !cancel) return;
  const b = send || all || cancel; b.disabled = true;
  try {
    if (cancel) { if (!await confirmBox('Huỷ phiếu đóng gói này? Số lượng trả lại để lập phiếu khác.', { ok: 'Huỷ phiếu', danger: true })) return; await api(`/packing/${encodeURIComponent(cancel.dataset.slipCancel)}/cancel`, 'POST', {}); toast('Đã huỷ phiếu.'); }
    else if (send) { await sendSlip(send.dataset.slipSend); toast('Đã gửi kho – nhóm Kho nhận việc đóng gói.'); }
    else { const ids = $$('[data-slip-send]').map(x => x.dataset.slipSend); for (const id of ids) await sendSlip(id); toast(`Đã gửi kho ${ids.length} phiếu.`); }
    if (location.hash.startsWith('#/packing/')) openPacking(location.hash.slice(10)); else if (sales.order) openOrder(sales.order.id);
  } catch (ex) { toast(ex.message, 'err'); } finally { b.disabled = false; }
});
const PACKING_FILTER_KEY = 'packingFilter';
const PACKING_FILTERS = [['sent', 'Chưa đóng'], ['packed', 'Đã đóng'], ['all', 'Tất cả']];
const packingFilter = () => { try { const v = localStorage.getItem(PACKING_FILTER_KEY); return PACKING_FILTERS.some(([k]) => k === v) ? v : 'sent'; } catch { return 'sent'; } };
/** Bộ lọc danh sách phiếu đóng gói (giữ trong phiên): tìm số phiếu / đơn / khách, nguồn hàng, khoảng ngày giao dự kiến. */
const packingQuery = { q: '', source: '', from: '', to: '' };
$('#packing-body').addEventListener('click', e => {
  const b = e.target.closest('[data-packing-filter]');
  if (b) { try { localStorage.setItem(PACKING_FILTER_KEY, b.dataset.packingFilter); } catch { /* bỏ qua */ } openPacking(null); return; }
  if (e.target.closest('[data-packing-reset]')) { Object.assign(packingQuery, { q: '', source: '', from: '', to: '' }); openPacking(null); return; }
  if (e.target.closest('[data-packing-refresh]')) { openPacking(null); return; }
  const row = e.target.closest('[data-packing-open]');
  if (row && !e.target.closest('a,button')) location.hash = '#/packing/' + encodeURIComponent(row.dataset.packingOpen);
});
$('#packing-body').addEventListener('keydown', e => { const row = e.target.closest('[data-packing-open]'); if (row && e.key === 'Enter' && e.target === row) location.hash = '#/packing/' + encodeURIComponent(row.dataset.packingOpen); });
$('#packing-body').addEventListener('submit', e => {
  const f = e.target.closest('#packing-filter-form'); if (!f) return; e.preventDefault();
  const v = Object.fromEntries(new FormData(f));
  if (v.from && v.to && v.from > v.to) { toast('Từ ngày phải trước hoặc bằng đến ngày.', 'err'); return; }
  Object.assign(packingQuery, { q: String(v.q || '').trim(), source: v.source || '', from: v.from || '', to: v.to || '' }); openPacking(null);
});
/** Trang phiếu đóng gói (#/packing/<id>): kho xem hàng cần đóng, quy cách gợi ý, cân nặng; xác nhận kèm 1–3 ảnh. Không id: danh sách phiếu chờ đóng. */
let slipDraft = null;
function discardSlipDraft() {
  openPacking.run = null;
  packingView = null;
  if (!slipDraft) return;
  slipDraft.photos.length = 0;
  slipDraft = null;
  $('#packing-body').replaceChildren();
}
function activeSlip(draft) {
  return draft && draft === slipDraft && draft.view === packingView && draft.run === openPacking.run
    && !draft.session.aborted && draft.target === location.hash && draft.input.isConnected;
}
window.addEventListener('pagehide', discardSlipDraft);
window.addEventListener('pageshow', e => {
  if (e.persisted && state.user && location.hash.startsWith('#/packing/')) route();
});
let packingView = null; // phiếu đang mở ở #/packing/<id> (cho nút in)
function clearPackingSession() {
  orderLoadRun++;
  $('#order-delivery-card').hidden=true;
  delete $('#order-delivery-card').dataset.order;
  $('#order-deliveries').replaceChildren();
  $('#order-source-tools')?.replaceChildren();
  sales.order = sales.detail = null;
  Object.assign(packing, {lines:[],orderId:'',hasSchedule:false});
  $('#order-packing').replaceChildren();
  discardSlipDraft();
  for (const id of ['packing-title','packing-status','packing-actions','packing-body']) $('#'+id).replaceChildren();
  $('#packing-back').removeAttribute('href');
  resetPrintSheet();
  $('#print-sheet').replaceChildren();
  if (location.hash.startsWith('#/packing')) {
    $('#breadcrumb').textContent = '';
    document.title = 'Bách Ngân';
  }
}
// Reuse the complete warehouse form, including photo, count, carton and stock checks.
async function openCalendarPacking(trip) {
  const target = location.hash, signal = state.packingSession?.signal;
  if (!signal || signal.aborted || !canPage('packing') || document.querySelector('.dc-pack-dialog')) return;
  const modal = document.createElement('dialog');
  modal.className = 'modal delivery-calendar-dialog dc-pack-dialog';
  modal.dataset.mobileActions = 'off';
  modal.setAttribute('aria-labelledby','dc-pack-title');
  modal.innerHTML = '<div class="modal-head"><h2 id="dc-pack-title"></h2><button class="icon-btn" aria-label="Đóng phiếu">×</button></div><p class="danger-text" role="alert"></p><section class="modal-body">Đang tải phiếu…</section>';
  const panel = modal.querySelector('section'), title = modal.querySelector('h2'), message = modal.querySelector('[role=alert]');
  title.textContent = 'Đóng gói · '+trip.deliveryNo;
  const marker = document.createComment('packing form');
  const current = () => modal.open && !signal.aborted && target===location.hash;
  function dispose() {
    if (!modal.isConnected) return;
    if (marker.isConnected) {
      const body = $('#packing-body');
      discardSlipDraft();
      body.replaceChildren();
      marker.replaceWith(body);
    }
    window.removeEventListener('hashchange',dispose);
    window.removeEventListener('pagehide',dispose);
    signal.removeEventListener('abort',dispose);
    modal.close();
    modal.remove();
  }
  function dismiss(e) {
    e.preventDefault();
    if (!slipDraft?.saving) dispose();
  }
  modal.querySelector('button').onclick = dismiss;
  modal.oncancel = dismiss;
  modal.addEventListener('close',dispose,{once:true});
  window.addEventListener('hashchange',dispose);
  window.addEventListener('pagehide',dispose);
  signal.addEventListener('abort',dispose);
  document.body.append(modal);
  modal.showModal();
  try {
    const result = await api('/deliveries/'+encodeURIComponent(trip.id)+'/packing','GET',undefined,{fresh:true});
    if (!current()) return;
    if (result.orderId!==trip.orderId || result.date!==trip.plannedDate || result.version!==trip.updatedAt) throw Error('Chuyến đã thay đổi. Tải lại lịch giao.');
    panel.textContent = result.slips.length
      ? 'Chọn đúng phiếu của đơn '+trip.orderNo+' · '+trip.customerName+'. Kiểm tra nơi giao và toàn bộ số lượng trước khi xác nhận.'
      : 'Không có phiếu đã gửi kho xác định được riêng cho chuyến này. Kiểm tra ngày, số lượng và các chuyến trùng dòng hàng trên đơn / HĐKT.';
    for (const slip of result.slips) {
      const choice = document.createElement('button');
      choice.className = 'btn secondary dc-slip-choice';
      choice.disabled = slip.status!=='sent';
      choice.textContent = [slip.slipNo,slip.source,slip.plannedDate?fmtDate(slip.plannedDate):'Chưa ghi ngày giao',
        ...slip.items.map(i=>i.name+' × '+fmtNum(i.qty)+' '+i.unit),choice.disabled?'Đã đóng':'Mở phiếu'].join(' · ');
      choice.onclick = () => {
        if (!current() || marker.isConnected) return;
        const body = $('#packing-body');
        body.before(marker);
        panel.replaceChildren(body);
        panel.scrollTop = 0;
        title.textContent = trip.deliveryNo+' · '+slip.slipNo;
        openPacking(slip.id,false,{trip,slip,message,done(){
          if (!current()) return;
          dispose();
          loadDeliveries(trip.plannedDate);
        }}).catch(e=>{if(current()) message.textContent=e.message;});
      };
      panel.append(choice);
    }
  } catch(e) { if(current()) panel.textContent=e.message; }
}

// Tên hàng thường đã có mã trong ngoặc, ví dụ "Chén cơm (031199000) - Jas Lys": không lặp mã thêm một dòng.
const packingSkuLine = l => { const sku = String(l.sku || '').trim(); return sku && !String(l.name || '').includes(sku) ? `<small>${esc(sku)}</small>` : ''; };
const PACKING_NARROW = matchMedia('(max-width: 850px)'), PACKING_CARD_PAGE = 40;
let packingMoreCards = [];
const packingMoreButton = () => packingMoreCards.length ? `<button type="button" class="btn secondary packing-more" data-packing-more>Xem thêm ${fmtNum(Math.min(PACKING_CARD_PAGE, packingMoreCards.length))} phiếu (còn ${fmtNum(packingMoreCards.length)})</button>` : '';
document.addEventListener('click', e => {
  const more = e.target.closest?.('[data-packing-more]'); if (!more) return;
  const list = more.previousElementSibling; if (!list?.matches('.packing-cards')) return;
  list.insertAdjacentHTML('beforeend', packingMoreCards.splice(0, PACKING_CARD_PAGE).join(''));
  more.outerHTML = packingMoreButton();
});
// Xoay máy / đổi khổ cửa sổ giữa điện thoại và máy tính: vẽ lại danh sách theo khổ mới.
PACKING_NARROW.addEventListener?.('change', () => { if (/^#\/packing(?:\?|$)/.test(location.hash)) openPacking('').catch(() => {}); });
async function openPacking(id, previewDelivery = false, calendar = null) {
  discardSlipDraft();
  const target = location.hash;
  const session = state.packingSession?.signal;
  if (!session || session.aborted) return;
  const body = $('#packing-body'); body.classList.remove('kho-compact'); body.innerHTML = '<p class="muted card">Đang tải…</p>'; $('#packing-actions').innerHTML = ''; $('#packing-status').innerHTML = '';
  $('#view-packing .editor-head').hidden = !id;
  if (!id) {
    // BỐ CỤC TOÀN TRANG như các trang danh sách khác: đầu trang · chip trạng thái + khung lọc · bảng phiếu bấm được từng dòng.
    const filter = packingFilter(), q = packingQuery, mine = Symbol();
    openPacking.run = mine;
    $('#breadcrumb').textContent = 'Phiếu đóng gói'; document.title = 'Phiếu đóng gói · Bách Ngân';
    const back = isWarehouse() ? [KHO_HOME, '‹ Trang kho'] : ['#/tasks', '‹ Công việc'];
    const sources = Object.entries({ warehouse: 'Kho', store: 'Điều chuyển từ cửa hàng', supplier: 'Nhập từ NCC', agent: 'Lấy từ đại lý', other: 'Nguồn khác' });
    const top = `<div class="page-head"><div><span class="eyebrow">Kho hàng</span><h1>Phiếu đóng gói</h1><p class="muted">Phiếu Sale gửi kho để lấy hàng, đóng gói và xuất kho. Bấm một dòng để mở phiếu, tick hàng và xác nhận đã đóng.</p></div>
      <div class="head-actions row-gap"><a class="btn ghost" href="${esc(back[0])}">${esc(back[1])}</a><button type="button" class="btn secondary" data-packing-refresh>Làm mới</button></div></div>
      <section class="panel packing-list-panel"><div class="toolbar chips packing-seg" role="tablist" aria-label="Trạng thái phiếu">${PACKING_FILTERS.map(([k, t]) =>
        `<button type="button" class="chip ${k === filter ? 'active' : ''}" role="tab" data-packing-filter="${k}" aria-selected="${k === filter}">${t}</button>`).join('')}</div>
      <form class="transfer-filter-grid" id="packing-filter-form">
        <label>Tìm phiếu<input type="search" name="q" maxlength="80" value="${esc(q.q)}" placeholder="Số phiếu, số đơn / HĐKT hoặc khách…" aria-label="Tìm phiếu đóng gói"></label>
        <label>Nguồn hàng<select name="source" aria-label="Lọc nguồn hàng"><option value="">Tất cả nguồn</option>${sources.map(([k, t]) => `<option value="${k}"${k === q.source ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
        <label>Giao từ ngày<input type="date" name="from" value="${esc(q.from)}" aria-label="Giao từ ngày"></label>
        <label>Giao đến ngày<input type="date" name="to" value="${esc(q.to)}" aria-label="Giao đến ngày"></label>
        <button type="submit" class="btn primary">Lọc</button><button type="button" class="btn secondary" data-packing-reset>Xoá bộ lọc</button>
      </form>`;
    body.innerHTML = top + '<p class="muted transfer-filter-note">Đang tải phiếu…</p></section>';
    try {
      const p = new URLSearchParams({ status: filter }); for (const k of ['q', 'source', 'from', 'to']) if (q[k]) p.set(k, q[k]);
      const { slips } = await api('/packing?' + p);
      if (openPacking.run !== mine) return;
      const filtered = q.q || q.source || q.from || q.to;
      // Chỉ vẽ một kiểu: bảng (máy tính) hoặc thẻ (điện thoại). Vẽ cả hai làm trang nặng gấp đôi và chậm trên điện thoại.
      const narrow = PACKING_NARROW.matches;
      const rows = narrow ? '' : slips.map(x => `<tr class="clickable" tabindex="0" data-packing-open="${esc(x.id)}" title="${esc(x.sourceNote || '')}">
        <td class="first"><b>${esc(x.slipNo)}</b><small>${new Date(x.createdAt).toLocaleDateString('vi-VN')}</small></td>
        <td data-label="Khách hàng">${esc(x.customerName)}<small>${esc(x.contractNo ? 'HĐKT ' + x.contractNo : x.orderNo)}</small></td>
        <td data-label="Nguồn hàng">${esc(x.sourceLabel)}${x.sourceNote ? `<small>${esc(x.sourceNote)}</small>` : ''}</td>
        <td data-label="Giao dự kiến">${x.expectedDeliveryDate ? duePill(x.expectedDeliveryDate, { done: x.status === 'packed', fmt: fmtDate }) : '—'}</td>
        <td data-label="Cân nặng" class="num">${x.totalWeight ? kg(x.totalWeight) : '—'}</td>
        <td data-label="Trạng thái">${pill(PACK_STATUS, x.status)}${x.packedAt ? `<small>đóng ${new Date(x.packedAt).toLocaleDateString('vi-VN')}</small>` : ''}</td>
        <td class="actions-cell"><div class="row-actions"><a class="btn ${x.status === 'sent' ? 'primary' : 'secondary'}" href="#/packing/${esc(x.id)}">${x.status === 'sent' ? 'Đóng gói' : 'Xem phiếu'}</a></div></td></tr>`).join('');
      // Điện thoại: mỗi phiếu một thẻ, đủ khách, đơn, hạn, trạng thái và một nút lớn (không qua nút "Chi tiết").
      const cards = !narrow ? [] : slips.map(x => { const late = x.status === 'sent' && x.expectedDeliveryDate && x.expectedDeliveryDate < todayIso();
        const tone = late ? 'late' : x.status === 'sent' ? 'wait' : x.status === 'packed' ? 'ok' : 'muted';
        const label = late ? 'Trễ hạn – chờ đóng' : x.status === 'sent' ? 'Chờ đóng' : PACK_STATUS[x.status]?.[0] || x.status;
        return `<li class="packing-card" data-packing-open="${esc(x.id)}"><div class="packing-card-top"><b>${esc(x.slipNo)}</b><span class="packing-card-pill ${tone}">${esc(label)}</span></div>
        <p class="packing-card-cust">${esc(x.customerName)}</p>
        <p class="packing-card-meta"><span>${esc(x.contractNo ? 'HĐKT ' + x.contractNo : x.orderNo)}</span><span>${fmtNum(x.totalQty, 12)} sp${x.totalWeight ? ' · ' + kg(x.totalWeight) : ''}</span>${x.source !== 'warehouse' ? `<span>${esc(x.sourceLabel)}${x.sourceNote ? ': ' + esc(x.sourceNote) : ''}</span>` : ''}</p>
        <p class="packing-card-due">${x.status === 'packed' && x.packedAt ? 'Đóng ' + new Date(x.packedAt).toLocaleDateString('vi-VN') : x.expectedDeliveryDate ? 'Hạn giao ' + duePill(x.expectedDeliveryDate, { done: x.status === 'packed', fmt: fmtDate }) : 'Chưa có hạn giao'}</p>
        <a class="btn ${x.status === 'sent' ? 'primary' : 'secondary'} packing-card-btn" href="#/packing/${esc(x.id)}">${x.status === 'sent' ? 'Đóng gói' : 'Xem phiếu'}</a></li>`; });
      packingMoreCards = cards.slice(PACKING_CARD_PAGE);
      body.innerHTML = top + `<p class="muted transfer-filter-note" role="status">${slips.length ? `${fmtNum(slips.length)} phiếu${slips.length >= 200 ? ' · hiện 200 phiếu mới nhất' : ''}` : filtered ? 'Không có phiếu khớp bộ lọc.' : filter === 'packed' ? 'Chưa có phiếu nào đã đóng.' : 'Không có phiếu nào chờ đóng gói.'}</p>`
        + (!slips.length ? '' : narrow ? `<ul class="packing-cards">${cards.slice(0, PACKING_CARD_PAGE).join('')}</ul>${packingMoreButton()}`
          : `<div class="table-wrap"><table class="data-table packing-table"><thead><tr><th>Số phiếu</th><th>Khách hàng</th><th>Nguồn hàng</th><th>Giao dự kiến</th><th class="num">Cân nặng</th><th>Trạng thái</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`) + '</section>';
    } catch (e) { if (openPacking.run === mine) body.innerHTML = top + `<p class="error transfer-filter-note">${esc(e.message)}</p></section>`; }
    return;
  }
  const mine = openPacking.run = Symbol();
  let d; try { d = await api('/packing/' + encodeURIComponent(id), 'GET', undefined, {fresh:true}); } catch (e) { if (openPacking.run === mine) body.innerHTML = `<p class="error card">${esc(e.message)}</p>`; return; }
  if (session.aborted || openPacking.run !== mine || target !== location.hash) return;
  const k = d.slip, o = d.order, needsWarehouse = d.requiresWarehouseIssue ?? (k.source === 'warehouse' || d.lines.some(l => String(l.sku || '').trim()));
  if (calendar && (!d.canConfirm || k.id!==id || o.id!==calendar.trip.orderId || k.revision!==calendar.slip.revision)) {
    body.textContent='Phiếu đã thay đổi hoặc không còn quyền xác nhận. Vui lòng mở lại.';
    return;
  }
  packingView = d;
  if (!calendar) {
  $('#packing-title').textContent = k.slipNo; $('#breadcrumb').textContent = k.slipNo; document.title = k.slipNo + ' · Bách Ngân';
  $('#packing-status').innerHTML = pill(PACK_STATUS, k.status);
  $('#packing-back').href = d.canOpenOrder ? docHref(o.id, o.contractNo) : isWarehouse() ? '#/packing' : '#/tasks'; $('#packing-back').textContent = d.canOpenOrder ? (o.contractNo ? '‹ HĐKT' : '‹ Đơn hàng') : isWarehouse() ? '‹ Phiếu đóng gói' : '‹ Công việc';
  $('#packing-actions').innerHTML = (d.canCancelPacked && isManager() ? '<button type="button" class="btn danger" data-packed-cancel data-mobile-confirmation-page data-mobile-inline>Huỷ phiếu đóng gói</button>' : '') + (d.canAdjustQuantities ? '<button class="btn primary" data-packed-adjust data-mobile-confirmation-page data-mobile-inline>Điều chỉnh số lượng</button><button class="btn ghost" data-packed-history data-mobile-navigation>Lịch sử điều chỉnh</button>' : '') + '<button class="btn secondary slip-icon-btn" data-slip-print="packing" aria-label="In phiếu đóng gói" title="In phiếu đóng gói"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/></svg><span>In phiếu đóng gói</span></button><button class="btn secondary slip-icon-btn" data-slip-print="delivery" aria-label="In phiếu giao hàng" title="In phiếu giao hàng"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 6h11v10H3z"/><path d="M14 10h4l3 3v3h-7"/><circle cx="7" cy="18" r="1.6"/><circle cx="17" cy="18" r="1.6"/></svg><span>In phiếu giao hàng</span></button>' + (d.canSend ? `<button class="btn primary" data-slip-send="${esc(k.id)}">Gửi kho</button>` : '') + (d.canCancel ? `<button class="btn ghost" data-slip-cancel="${esc(k.id)}">Huỷ phiếu</button>` : '');
  }
  const at = v => v ? new Date(v).toLocaleString('vi-VN') : '';
  // "Từng bước" (bản mẫu Phieu.dc.html): đầu phiếu gọn → bước 1 lấy hàng (mỗi dòng một thẻ) → 2 chụp ảnh → 3 xuất kho; thông tin lập phiếu gập ở cuối.
  const ref = orderReference(o), tel = v => `<a href="tel:${esc(String(v).replace(/[^\d+]/g, ''))}">${esc(v)}</a>`;
  const ship = k.shipTo === 'workshop'
    ? `Giao về xưởng in: <b>${esc(k.shipName)}</b>${k.shipPhone ? ' · ' + tel(k.shipPhone) : ''}${k.shipAddress ? `<small>${esc(k.shipAddress)}</small>` : ''}`
    : `Giao thẳng cho khách${k.shipPhone || o.contact || o.phone ? ' · ' + esc(k.shipPhone || [o.contact, o.phone].filter(Boolean).join(' · ')) : ''}${k.shipAddress || o.address ? `<small>${esc(k.shipAddress || o.address)}</small>` : ''}`;
  const hasSpec = d.lines.some(l => l.suggestion || l.cartonSize), hasWeight = d.lines.some(l => l.weight) || !!k.totalWeight;
  const spec = l => [l.suggestion ? esc(l.suggestion) : '', l.cartonSize ? 'Thùng ' + esc(l.cartonSize) + (l.cartonWeight ? ' · ' + fmtNum(l.cartonWeight) + ' kg/thùng' : '') : ''].filter(Boolean).join(' · ');
  const lastStep = needsWarehouse ? 'Xuất kho' : 'Đóng xong';
  // Kho (kiểu Sapo): bấm "Đủ" từng dòng thay cho gõ SL khi lấy đủ số lượng.
  const khoTap = isWarehouse() && !!d.canConfirm;
  const sameDateButton = d.canConfirm && d.lines.length > 1 ? '<button type="button" class="btn secondary carton-same" data-carton-same>Dùng ngày in của dòng 1 cho các dòng còn trống</button>' : '';
  const more = `<details class="card slip-more"><summary>Thông tin phiếu (người lập, giờ, ghi chú)</summary><dl class="kv"><dt>Nguồn hàng</dt><dd><b>${esc(k.sourceLabel)}</b>${k.sourceNote ? ': ' + esc(k.sourceNote) : ''}</dd>
      <dt>Lập</dt><dd>${esc(k.createdByName)} · ${at(k.createdAt)}</dd>${k.sentAt ? `<dt>Gửi kho</dt><dd>${esc(k.sentByName)} · ${at(k.sentAt)}</dd>` : ''}
      ${k.packedAt ? `<dt>Kho đóng</dt><dd>${esc(k.packedByName)} · ${at(k.packedAt)}${k.packedNote ? `<small>${esc(k.packedNote)}</small>` : ''}</dd>` : ''}
      ${k.note ? `<dt>Ghi chú</dt><dd>${esc(k.note)}</dd>` : ''}</dl></details>`;
  body.innerHTML = `<section class="card slip-head"><p class="slip-cust"><b>${esc(o.customerName)}</b> · ${esc(ref.label)} ${esc(ref.number)}</p>
      <p class="slip-ship">${ship}</p>
      ${k.carrierName ? `<p class="slip-ship">Gửi xe: <b>${esc(k.carrierName)}</b>${k.carrierPhone ? ' · ' + tel(k.carrierPhone) : ''}</p>` : ''}
      <p class="slip-due">Hạn giao ${o.expectedDeliveryDate ? duePill(o.expectedDeliveryDate, { done: k.status === 'packed', fmt: fmtDate }) : '—'}</p>
      ${k.note ? `<p class="slip-note">Ghi chú của Sale: ${esc(k.note)}</p>` : ''}
      ${d.cartonCheck ? `<p class="slip-checked">Ngày đóng gói <b>${esc(fmtDate(d.cartonCheck.packingDate))}</b> · <b>${fmtNum(d.cartonCheck.total)} thùng</b> · Đã xác nhận kiểm đếm và ngày in trên thùng</p>` : ''}
      ${d.canConfirm ? `<div class="slip-progress"><div class="slip-track" aria-hidden="true"><span id="pick-bar"></span></div><p class="pick-progress" id="pick-progress"></p></div>
      <ol class="slip-steps" id="slip-steps"><li data-step="1">1. Lấy hàng</li><li data-step="2">2. Chụp ảnh</li><li data-step="3">3. ${lastStep}</li></ol>` : ''}</section>
    ${d.canConfirm ? `<section class="card slip-lines-card"><h2 class="card-title"><span class="step-no">1</span> ${khoTap ? 'Lấy hàng – lấy đủ dòng nào bấm Đủ dòng đó' : 'Lấy hàng – nhập SL thực lấy từng dòng'}</h2>
      <div class="pick-scan">${navigator.mediaDevices?.getUserMedia ? '<button type="button" class="pick-scan-btn" data-pick-scan-camera><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 7V5h3M17 5h3v2M20 17v2h-3M7 19H4v-2M8 9v6M11 9v6M14 9v6M17 9v6"/></svg>Quét mã</button>' : ''}
        <form class="pick-scan-form" id="pick-scan-form" autocomplete="off"><label class="sr-only" for="pick-scan-code">Mã vạch hoặc SKU (mỗi lần cộng 1)</label><input id="pick-scan-code" placeholder="Gõ / quét mã rồi Enter" enterkeyhint="done" autocapitalize="characters" spellcheck="false"><button type="submit" class="btn secondary">+1</button></form>
        <p class="sr-only" id="pick-scan-live" aria-live="polite"></p></div>
      <ul class="slip-lines">
      ${d.lines.map((l, i) => `<li class="pick-row"><div class="pick-info">${String(l.sku || '').trim() ? `<b class="pick-code">${esc(String(l.sku).trim())}</b>` : ''}<span class="pick-name">${esc(l.name)}</span>${packingSkuLine(l)}${spec(l) ? `<small>${spec(l)}</small>` : ''}${l.weight ? `<small>${kg(l.weight)}</small>` : ''}</div>
        <div class="pick-need"><b class="pick-qty">${fmtNum(l.qty, 12)}</b><small>${esc(l.unit)}</small></div>
        <div class="pick-actual"><label><span>SL thực lấy</span><input class="pick-count" data-line="${esc(l.id)}" data-qty="${l.qty}" inputmode="decimal" autocomplete="off" required placeholder="Nhập SL" aria-label="SL thực lấy dòng ${i+1}, ${esc(l.name)}" aria-describedby="pick-status-${i}"></label><small id="pick-status-${i}" aria-live="polite"></small>${khoTap ? `<button type="button" class="btn ghost pick-short" data-pick-short aria-label="Thiếu hàng dòng ${i+1}: nhập SL thực lấy">Thiếu</button><button type="button" class="btn secondary pick-full" data-pick-full aria-label="Đã lấy đủ ${fmtNum(l.qty, 12)} ${esc(l.unit)} dòng ${i+1}">Đủ</button>` : ''}</div>
        <label class="pick-date">Ngày in trên thùng <input type="date" class="carton-date" data-line="${esc(l.id)}" required autocomplete="off" aria-label="Ngày in trên thùng dòng ${i+1}, ${esc(l.name)}"></label>
        ${khoTap && i === 0 ? sameDateButton : ''}</li>`).join('')}</ul>
      ${khoTap ? '' : sameDateButton}
      <p class="slip-total">Tổng ${fmtNum(k.totalQty, 12)}${k.totalWeight ? ' · ' + kg(k.totalWeight) : ''}</p></section>`
    : `<section class="card"><h2 class="card-title">Hàng cần đóng</h2><div class="table-wrap"><table class="data-table"><thead><tr><th>Sản phẩm</th><th class="right">SL</th>${hasSpec ? '<th>Quy cách gợi ý</th>' : ''}${hasWeight ? '<th class="right">Cân nặng</th>' : ''}</tr></thead><tbody>
      ${d.lines.map(l => `<tr><td>${esc(l.name)}${packingSkuLine(l)}${d.cartonCheck?.printedDates[l.id]?`<small>Ngày in trên thùng: ${esc(fmtDate(d.cartonCheck.printedDates[l.id]))}</small>`:''}</td><td class="right"><b class="pick-qty">${fmtNum(l.qty, 12)}</b> ${esc(l.unit)}</td>${hasSpec ? `<td>${spec(l) || '—'}</td>` : ''}${hasWeight ? `<td class="right">${l.weight ? kg(l.weight) : '—'}</td>` : ''}</tr>`).join('')}</tbody>
      <tfoot><tr><td><b>Tổng</b></td><td class="right"><b>${fmtNum(k.totalQty, 12)}</b></td>${hasSpec ? '<td></td>' : ''}${hasWeight ? `<td class="right"><b>${k.totalWeight ? kg(k.totalWeight) : '—'}</b></td>` : ''}</tr></tfoot></table></div></section>`}
    ${d.photos.length ? `<div class="card"><h2 class="card-title">Ảnh hàng đã đóng</h2><div class="pack-photos">${d.photos.map(p => `<img src="${esc(p.dataUrl)}" alt="Ảnh hàng đã đóng" loading="lazy">`).join('')}</div></div>` : ''}
    ${d.canConfirm ? `<section class="card pack-steps">
      <h2 class="card-title"><span class="step-no">2</span> Chụp ảnh hàng đã đóng</h2>
      <p class="muted small">Chụp 1–3 ảnh (ảnh tự nén nhỏ để không đầy bộ nhớ).</p>
      <label class="btn secondary big-btn pick-photo">📷 Chụp / chọn ảnh<input type="file" id="slip-photo-input" accept="image/*" capture="environment" multiple hidden></label>
      <div class="pack-photos" id="slip-photo-preview"></div></section>
      <section class="card pack-steps"><h2 class="card-title"><span class="step-no">3</span> ${lastStep}</h2>
      ${o.stockMode === 'untracked' ? '<p class="muted small">Đơn Sale không quản lý tồn: xác nhận chỉ ghi đã đóng hàng, không trừ kho.</p>' : ''}
      ${needsWarehouse ? '<p class="muted small" id="slip-wh-hint">Hàng từ NCC, đại lý hoặc điều chuyển phải nhập đủ vào kho xuất trước khi giao.</p><label class="sr-only" for="slip-confirm-wh">Xuất từ kho</label><select id="slip-confirm-wh" class="big-select" required><option value="">— Chọn kho xuất —</option></select>' : ''}
      <fieldset class="carton-check"><legend>Kiểm tra thùng hàng</legend>
        <label>Tổng số thùng<input id="carton-total" inputmode="numeric" pattern="[0-9]+" required autocomplete="off" placeholder="Nhập số thùng thực tế"></label>
        <label><input type="checkbox" id="carton-count-ok" autocomplete="off" required> Tôi xác nhận đã kiểm đếm đủ số thùng đã nhập.</label>
        <label><input type="checkbox" id="carton-date-ok" autocomplete="off" required> Tôi xác nhận ngày đã nhập ở từng dòng đúng với ngày in trên thùng.</label>
      </fieldset>
      <label>Ghi chú (tuỳ chọn)<input id="slip-confirm-note" maxlength="1000" placeholder="Ví dụ: Đã dán tem"></label></section>` : ''}
    ${more}
    ${d.canConfirm ? `<div class="slip-bar"><p class="muted small" id="slip-confirm-hint"></p><button type="button" class="btn primary big-btn" id="slip-next" hidden></button>
      <button class="btn primary big-btn" id="slip-confirm" disabled>${needsWarehouse ? 'Xác nhận xuất kho' : 'Xác nhận đã đóng xong'}</button></div>` : ''}`;
  // Kho chỉ cần: số phiếu, mã hàng (kèm tên 1 dòng), SL, ngày in, số thùng, ảnh, ô xác nhận và ghi chú Sale (nếu có).
  body.classList.toggle('kho-compact', isWarehouse() && !!d.canConfirm);
  if (d.canConfirm) slipDraft = {
    calendar, view: d, session, target, run: mine, input: body.querySelector('#slip-photo-input'),
    photos: [], pending: null, error: false, saving: false,
  };
  drawSlipGate();
  // Mọi nguồn hàng vật lý đều chọn kho thực xuất; nguồn NCC/đại lý không thay phiếu nhập/xuất.
  const whSel = document.getElementById('slip-confirm-wh');
  if (whSel && 'fixedIssueWarehouse' in d) {
    const warehouse = d.fixedIssueWarehouse;
    whSel.disabled = true;
    const label = o.contractNo ? 'HĐKT' : 'đơn hàng';
    whSel.replaceChildren(new Option(warehouse ? warehouse.name : 'Kho xuất không khả dụng', warehouse?.id || ''));
    document.getElementById('slip-wh-hint').textContent = warehouse
      ? 'Xuất theo kho đã chọn trên ' + label + '. Hàng phải nhập đủ vào kho này trước khi giao.'
      : 'Kho trên ' + label + ' đã ngừng hoạt động hoặc bạn không có quyền xem. Vui lòng liên hệ quản lý.';
    drawSlipGate();
  } else if (whSel) api('/stock-warehouses', 'GET', undefined, {fresh:true}).then(({warehouses:list}) => {
    if (session.aborted || !whSel.isConnected) return;
    let last = ''; try { last = localStorage.getItem('bn-pack-wh') || ''; } catch { /* bỏ qua */ }
    for (const w of list) { const o = document.createElement('option'); o.value = w.id; o.textContent = w.name; whSel.append(o); }
    if (list.length === 1) whSel.value = list[0].id; else if (list.some(w => w.id === last)) whSel.value = last;
    drawSlipGate();
  }).catch(() => {});
  if (previewDelivery && target === location.hash) printFromSlip('delivery').catch(e => {
    if (!session.aborted) toast(e.message,'err');
  });
}
document.addEventListener('click',async e=>{
  const cancelPacked=e.target.closest?.('[data-packed-cancel]');
  if(cancelPacked&&packingView?.canCancelPacked&&isManager()){
    const view=packingView, {slip}=view;
    cancelPacked.disabled=true;
    try{
      const reason=await reasonBox({title:'Huỷ phiếu '+slip.slipNo,text:'Nhập lý do huỷ (ít nhất 5 ký tự). Phiếu vẫn được lưu trong lịch sử.',ok:'Tiếp tục'});
      if(reason===null||view!==packingView)return;
      if(reason.length<5)return toast('Lý do huỷ cần ít nhất 5 ký tự.','err');
      if(!await confirmBox('Huỷ '+slip.slipNo+' và hoàn lại số hàng đã trừ kho? Đơn hàng và thanh toán được giữ nguyên.',{ok:'Huỷ phiếu',danger:true,mobileAllowed:true})||view!==packingView)return;
      await api('/packing/'+encodeURIComponent(slip.id)+'/cancel-packed','POST',{revision:slip.revision,clientKey:crypto.randomUUID(),reason});
      toast('Đã huỷ phiếu '+slip.slipNo);
      if(view===packingView)await openPacking(slip.id);
    }catch(ex){toast(ex.message,'err');}finally{cancelPacked.disabled=false;}
    return;
  }
  if(e.target.closest?.('[data-packed-adjust]')&&packingView?.canAdjustQuantities){
    try{const module=await import('./packing-adjustment.js');const data=packingView;module.showPackingAdjustment({data,api,toast,esc,onSaved:()=>{if(location.hash==='#/packing/'+data.slip.id)return openPacking(data.slip.id);}});}catch(ex){toast(ex.message,'err');}
  }
  if(e.target.closest?.('[data-packed-history]')&&packingView?.canAdjustQuantities)showAudit({api,toast,entityType:'packing_slips',entityId:packingView.slip.id,title:'Lịch sử '+packingView.slip.slipNo});
});
function drawSlipPhotos(draft) {
  if (!activeSlip(draft)) return;
  const box = document.getElementById('slip-photo-preview'); if (!box) return;
  box.innerHTML = draft.photos.map((u, i) => `<span class="pack-photo"><img src="${esc(u)}" alt="Ảnh ${i + 1}"><button type="button" class="icon-btn danger" data-photo-del="${i}" aria-label="Bỏ ảnh ${i + 1}">×</button></span>`).join('');
  drawSlipGate();
}
// Đếm lại khi mở phiếu. Không dùng dấu tick đã lưu theo vị trí dòng.
function packingToday() {
  return new Date(Date.now()+7*3600000).toISOString().slice(0,10);
}
function readCartons() {
  const dates=$$('#packing-body .carton-date'), total=$('#packing-body #carton-total');
  const countOk=$('#packing-body #carton-count-ok'),dateOk=$('#packing-body #carton-date-ok');
  const validDate=f=>/^[1-9]\d{3}-\d{2}-\d{2}$/.test(f.value)&&f.validity.valid;
  const missing=dates.find(f=>!validDate(f));
  if(missing)return {target:missing,hint:'nhập ngày in trên từng thùng'};
  if(!/^\d+$/.test(total.value)||!Number.isSafeInteger(Number(total.value))||Number(total.value)<1)
    return {target:total,hint:'nhập tổng số thùng là số nguyên dương'};
  if(!countOk.checked||!dateOk.checked)return {target:!countOk.checked?countOk:dateOk,hint:'xác nhận kiểm đếm và ngày in'};
  return {value:{total:Number(total.value),packingDate:packingToday(),printedDates:Object.fromEntries(dates.map(f=>[f.dataset.line,f.value])),
    countConfirmed:countOk.checked,dateConfirmed:dateOk.checked}};
}
function drawSlipGate() {
  const draft = slipDraft;
  if (!activeSlip(draft)) return;
  const btn = document.getElementById('slip-confirm'); if (!btn) return;
  const whSel = document.getElementById('slip-confirm-wh');
  const fields = $$('.pick-count', btn.closest('section'));
  const counts = Object.create(null);
  // Màn hình Kho (không qua lịch giao): cho xác nhận đóng thiếu theo SL thực, mỗi dòng 0 < SL ≤ SL phiếu.
  const allowShort = !!document.querySelector('#packing-body.kho-compact') && !draft.calendar;
  let matched = 0, short = 0;
  for (const field of fields) {
    const raw = field.value.trim(), expected = Number(field.dataset.qty);
    const qty = /^\d+(?:[.,]\d+)?$/.test(raw) ? Number(raw.replace(',', '.')) : NaN;
    const ok = Number.isFinite(qty) && qty === expected;
    const isShort = allowShort && Number.isFinite(qty) && qty > 0 && qty < expected && Math.abs(qty - Math.round(qty * 1000) / 1000) < 1e-9;
    if (ok || isShort) { counts[field.dataset.line] = qty; matched++; if (isShort) short++; }
    field.closest('.pick-row').classList.toggle('picked', ok);
    field.closest('.pick-row').classList.toggle('short', isShort);
    field.setAttribute('aria-invalid', String(!!raw && !ok && !isShort));
    const hint = !raw ? '' : ok ? '✓ Đủ' : !Number.isFinite(qty) ? 'Nhập số hợp lệ'
      : allowShort && qty === 0 ? 'Dòng không có hàng: nhờ Sale bỏ khỏi phiếu'
      : (qty < expected ? 'Thiếu ' : 'Dư ') + fmtNum(Math.abs(expected - qty), 12);
    const status = field.closest('.pick-actual').querySelector('small');
    if (status.textContent !== hint) status.textContent = hint;
  }
  const left = fields.length - matched;
  const prog = document.getElementById('pick-progress');
  prog.textContent = 'Đã lấy đủ ' + matched + '/' + fields.length + ' dòng.';
  prog.classList.toggle('done', !left);
  const missing = [!fields.length ? 'kiểm tra lại phiếu' : left ? 'nhập đúng SL thực lấy cho ' + left + ' dòng' : '', draft.pending ? 'chờ xử lý ảnh' : draft.error ? 'chọn lại ảnh bị lỗi' : draft.photos.length ? '' : 'chụp ít nhất 1 ảnh', whSel && !whSel.value ? (whSel.disabled ? 'kiểm tra kho xuất với quản lý' : 'chọn kho xuất') : '', readCartons().hint].filter(Boolean);
  btn.disabled = missing.length > 0 || draft.saving;
  if (!btn.dataset.label) btn.dataset.label = btn.textContent;
  draft.short = short > 0;
  const label = short ? 'Xác nhận đóng thiếu (' + short + ' dòng)' : btn.dataset.label;
  if (btn.textContent !== label) btn.textContent = label;
  document.getElementById('slip-confirm-hint').textContent = missing.length ? 'Cần ' + missing.join(', ') + '.' : 'Sẵn sàng – bấm nút dưới để báo đã đóng xong.';
  drawSlipSteps(draft, btn, whSel, fields.length, matched, missing.length);
  if (!btn.disabled) return counts;
}
/** Thanh tiến độ, bước đang làm và nút chính của thanh dưới (chỉ hiển thị; điều kiện xác nhận vẫn ở drawSlipGate). */
function drawSlipSteps(draft, btn, whSel, total, matched, missing) {
  const bar = document.getElementById('pick-bar'); if (bar) bar.style.width = (total ? matched / total * 100 : 0) + '%';
  const photoReady = !draft.pending && !draft.error && draft.photos.length > 0;
  const cartons=readCartons();
  const step = !total || matched < total || cartons.target?.matches('.carton-date') ? 1 : photoReady ? 3 : 2;
  for (const li of $$('#slip-steps [data-step]')) { const n = Number(li.dataset.step); li.classList.toggle('done', n < step); if (n === step) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current'); }
  const next = document.getElementById('slip-next'); if (!next) return;
  const ready = !missing; btn.hidden = !ready; next.hidden = ready; if (ready) return;
  const pickWh = whSel && !whSel.value && !whSel.disabled;
  const [go, label] = !total ? ['', 'Kiểm tra lại phiếu'] : step === 1 && matched === total ? ['cartons','Nhập ngày in trên thùng'] : step === 1 ? ['lines', (document.querySelector('#packing-body.kho-compact .pick-full') ? 'Bấm Đủ cho ' : 'Nhập SL còn thiếu (') + (total - matched) + ' dòng' + (document.querySelector('#packing-body.kho-compact .pick-full') ? ' còn lại' : ')')] : step === 2 ? [draft.pending ? '' : 'photo', draft.pending ? 'Đang xử lý ảnh…' : 'Tiếp: Chụp ảnh'] : pickWh ? ['wh', 'Tiếp: Chọn kho xuất'] : whSel && !whSel.value ? ['', 'Liên hệ quản lý về kho xuất'] : ['cartons','Tiếp: Kiểm tra thùng hàng'];
  next.dataset.goto = go; next.textContent = label; next.disabled = !go || draft.saving;
}
document.addEventListener('click', e => {
  const next = e.target.closest?.('#slip-next'); if (!next || next.disabled) return;
  const go = next.dataset.goto;
  if (go === 'photo') { const input = document.getElementById('slip-photo-input'); if (input && !input.disabled) input.click(); return; }
  const target = go === 'cartons' ? readCartons().target : go === 'lines' ? (f => f && !f.offsetParent ? f.closest('.pick-row').querySelector('.pick-full') || f : f)($$('.pick-count').find(f => !f.closest('.pick-row').classList.contains('picked'))) : go === 'wh' ? document.getElementById('slip-confirm-wh') : null;
  if (target) { target.scrollIntoView({ block: 'center' }); target.focus(); }
});
document.addEventListener('change', e => {
  if (e.target.id === 'slip-confirm-wh') drawSlipGate();
});
// Kho bấm "Đủ": điền SL thực lấy = SL phiếu (bấm lại để bỏ).
document.addEventListener('click', e => {
  const full = e.target.closest?.('[data-pick-full]'); if (!full || !activeSlip(slipDraft)) return;
  const row = full.closest('.pick-row'), field = row?.querySelector('.pick-count'); if (!field) return;
  row.classList.remove('short-open');
  field.value = field.value.trim() === field.dataset.qty ? '' : field.dataset.qty;
  field.dispatchEvent(new Event('input', { bubbles: true }));
});
// Kho bấm "Thiếu": mở ô gõ SL thực lấy của dòng đó.
document.addEventListener('click', e => {
  const short = e.target.closest?.('[data-pick-short]'); if (!short || !activeSlip(slipDraft)) return;
  const row = short.closest('.pick-row'), field = row?.querySelector('.pick-count'); if (!field) return;
  row.classList.add('short-open');
  if (field.value.trim() === field.dataset.qty) { field.value = ''; field.dispatchEvent(new Event('input', { bubbles: true })); }
  field.focus();
});
// Chỉ điền các ô ngày còn trống; kho vẫn phải tick "ngày ở từng dòng đúng với ngày in trên thùng" trước khi xác nhận.
document.addEventListener('click', e => {
  if (!e.target.closest?.('[data-carton-same]') || !activeSlip(slipDraft)) return;
  const [first, ...rest] = $$('#packing-body .carton-date');
  if (!first?.value || !first.validity.valid) { toast('Nhập ngày in trên thùng ở dòng 1 trước.', 'err'); first?.focus(); return; }
  let filled = 0;
  for (const f of rest) if (!f.value) { f.value = first.value; f.dispatchEvent(new Event('input', { bubbles: true })); filled++; }
  toast(filled ? 'Đã điền ngày cho ' + filled + ' dòng. Kiểm tra lại với ngày in trên từng thùng.' : 'Các dòng đều đã có ngày.');
});
for (const type of ['input','change']) document.addEventListener(type, e => {
  if (!e.target.matches?.('#packing-body .pick-count, #packing-body .carton-date, .carton-check input') || !activeSlip(slipDraft)) return;
  if(e.target.matches('.pick-count,#carton-total')) $('#packing-body #carton-count-ok').checked=false;
  if(e.target.matches('.carton-date')) $('#packing-body #carton-date-ok').checked=false;
  drawSlipGate();
});
// Quét mã ở bước Lấy hàng: mỗi mã khớp cộng 1 vào ô "SL thực lấy" (pick-scan.js); không gửi gì lên máy chủ.
const pickScan = raw => { const draft = slipDraft; if (!activeSlip(draft) || draft.saving) return; const root = $('#packing-body'); scanPickCode(raw, { root, lines: draft.view.lines, toast, live: document.getElementById('pick-scan-live') }); };
document.addEventListener('submit', e => {
  if (e.target.id !== 'pick-scan-form') return;
  e.preventDefault();
  const input = document.getElementById('pick-scan-code'); pickScan(input.value); input.value = ''; input.focus();
});
document.addEventListener('click', e => { if (e.target.closest?.('[data-pick-scan-camera]') && activeSlip(slipDraft)) openPickScanCamera(pickScan); });
document.addEventListener('change', async e => {
  if (e.target.id !== 'slip-photo-input') return;
  const draft = slipDraft;
  if (!activeSlip(draft) || draft.saving || e.target !== draft.input) return;
  const files = [...draft.input.files];
  draft.input.value = '';
  if (!files.length) return;
  if (draft.photos.length >= 3) { toast('Tối đa 3 ảnh.', 'err'); return; }
  // Lần chọn mới thay thế nhóm đang nén. Chỉ thêm nhóm khi mọi ảnh đều thành công.
  const batch = draft.pending = Symbol();
  const current = () => activeSlip(draft) && draft.pending === batch;
  draft.error = false;
  drawSlipGate();
  try {
    const photos = [];
    if (files.length + draft.photos.length > 3) throw new Error('Tối đa 3 ảnh. Vui lòng chọn lại.');
    for (const f of files) {
      photos.push(await compressImage(f, [[1280, .72], [1024, .68], [800, .62], [640, .6]], 450000, 'Ảnh quá lớn, chụp lại giúp.'));
      if (!current()) return;
    }
    draft.photos.push(...photos);
  } catch (ex) {
    if (!current()) return;
    draft.error = true;
    toast(ex.message, 'err');
  } finally {
    if (current()) {
      draft.pending = null;
      drawSlipPhotos(draft);
    }
  }
});
document.addEventListener('click', async e => {
  const del = e.target.closest('[data-photo-del]');
  if (!del && e.target.id !== 'slip-confirm') return;
  const draft = slipDraft;
  if (!activeSlip(draft) || draft.saving || !$('#packing-body').contains(e.target)) return;
  if (del) {
    draft.pending = null;
    draft.error = false;
    draft.photos.splice(Number(del.dataset.photoDel), 1);
    drawSlipPhotos(draft);
    return;
  }
  const pickedCounts = drawSlipGate();
  if (!pickedCounts) return;
  const cartonCheck=readCartons().value;
  if(!cartonCheck)return;
  const cartonFields=$$('#packing-body .carton-date, .carton-check input');
  cartonFields.forEach(f=>f.disabled=true);
  const id = packingView.slip.id;
  const whSel = document.getElementById('slip-confirm-wh');
  const fields = $$('.pick-count', e.target.closest('section'));
  draft.saving = true;
  draft.input.disabled = true;
  $$('#slip-photo-preview button').forEach(button => button.disabled = true);
  e.target.disabled = true;
  fields.forEach(field => field.readOnly = true);
  if (whSel && !whSel.disabled) try { localStorage.setItem('bn-pack-wh', whSel.value); } catch { /* bỏ qua */ }
  let confirmed = false;
  const payload = {
    ...(draft.calendar ? {calendarDeliveryId:draft.calendar.trip.id,calendarDeliveryDate:draft.calendar.trip.plannedDate,calendarVersion:draft.calendar.trip.updatedAt} : {}),
    cartonCheck, pickedCounts, expectedRevision: packingView.slip.revision, ...(draft.short ? { shortConfirm: true } : {}),
    photos: [...draft.photos], note: document.getElementById('slip-confirm-note').value,
    ...(whSel ? { warehouseId: whSel.value, expectedWarehouseId: packingView.fixedIssueWarehouse?.id ?? null } : {}),
  };
  const send = overrideHolds => api(`/packing/${encodeURIComponent(id)}/confirm`, 'POST', { ...payload, ...(overrideHolds ? { overrideHolds } : {}) });
  try {
    // Hàng đang giữ cho đơn khác: Manager xuất vượt phải ghi lý do (máy chủ ghi nhật ký); người khác chỉ thấy lỗi.
    try { await send(); } catch (ex) {
      if (!activeSlip(draft)) return;
      if (ex.code !== 'HELD_FOR_OTHER_ORDER' || !isManager()) throw ex;
      const reason = prompt(ex.message + '\n\nVẫn xuất? Nhập lý do lấy hàng đang giữ cho đơn khác (ít nhất 5 ký tự):', '');
      if (!reason || !activeSlip(draft)) return;
      await send({ reason });
    }
    if (!activeSlip(draft)) return;
    confirmed = true;
    toast('Đã xác nhận đóng hàng.'); tasksView().badge();
    if (draft.calendar) draft.calendar.done();
    else if (e.target.isConnected) openPacking(id);
    return;
  } catch (ex) { if (activeSlip(draft)) { if(draft.calendar) draft.calendar.message.textContent=ex.message; else toast(ex.message, 'err'); } }
  finally {
    if (!confirmed && activeSlip(draft)) {
      draft.saving = false;
      draft.input.disabled = false;
      $$('#slip-photo-preview button').forEach(button => button.disabled = false);
      cartonFields.forEach(f=>f.disabled=false);
      fields.forEach(field => field.readOnly = false);
      if (e.target.isConnected) drawSlipGate();
    }
  }
});
/** Kho dự kiến xuất của đơn CRM (chỉ trừ khi xác nhận xuất): nháp – người sửa được đơn đổi; đã duyệt – chỉ Manager (docs/SO-KHO.md). */
function saleWarehouseRow(o) {
  if ((o.channel || 'crm') !== 'crm') return '';
  const canChange = o.status !== 'cancelled' && (o.status === 'draft' ? o.canEdit !== false : isManager());
  return `<dt>Kho bán</dt><dd>${o.warehouseName ? esc(o.warehouseName) : '<span class="muted">Chưa chọn</span>'}${canChange ? ` <button type="button" class="btn ghost small" data-order-warehouse>Đổi kho</button>` : ''}</dd>`;
}
document.addEventListener('click', async e => {
  if (!e.target.closest?.('[data-order-warehouse]') || !sales.detail) return;
  const o = sales.detail.order;
  let wh; try { wh = await api(`/orders/${encodeURIComponent(o.id)}/warehouses`); } catch (ex) { toast(ex.message, 'err'); return; }
  if (!wh.warehouses.length) { toast('Nhân viên phụ trách chưa được gán kho bán nào. Manager gán ở trang Phân quyền › Kho bán theo chức vụ.', 'err'); return; }
  const v = await verifyBox({ title: 'Kho bán ' + docNo(sales.detail), eyebrow: 'Kho dự kiến xuất hàng',
    intro: 'Duyệt đơn chỉ giữ hàng. Tồn kho chỉ giảm khi kho xác nhận xuất hàng; đổi kho dự kiến không phải thao tác xuất kho.',
    rows: wh.warehouses.map(w => [esc(w.name), w.lines.map(l => `${esc(l.sku)}: cần ${fmtNum(l.need)} · tồn ${fmtNum(l.stock)}`).join('<br>') || '—']),
    fields: `<label class="verify-field"><span>Kho bán</span><select name="warehouseId">${wh.warehouses.map(w => `<option value="${esc(w.id)}" ${w.id === wh.warehouseId ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}</select></label>`,
    ok: 'Lưu kho bán' });
  if (!v) return false;
  try { await api(`/orders/${encodeURIComponent(o.id)}/warehouse`, 'PUT', { warehouseId: v.warehouseId }); toast('Đã đổi kho bán.'); openOrder(o.id); }
  catch (ex) { toast(ex.message, 'err'); }
});
/**
 * Duyệt đơn / HĐKT trong MỘT bước: thông tin khách và giao hàng, điều khoản thanh toán, sản phẩm, chi phí nội bộ (giá nhập, in, vận chuyển)
 * và kho dự kiến trên cùng một màn. Mọi số liệu điền sẵn từ báo giá / HĐKT / phần nhân viên đã xác nhận khi gửi duyệt; chi phí sửa ở đây
 * được lưu vào báo giá ngay khi bấm Duyệt (trước khi đổi trạng thái).
 */
/** Phần đọc từ báo giá / phần gửi duyệt: yêu cầu in từng dòng, cách in, ship, ghi chú báo giá (không có giá vốn). */
function approvalQuoteInfo(info, { costsEditable = false } = {}) {
  if (!info) return '';
  const p = info.printing, sh = info.shipping, mode = { sample: 'In mẫu trước, khách duyệt rồi in hàng loạt', bulk: 'In hàng loạt (không cần mẫu)' }[p?.mode] || '';
  const printRows = (info.printRows || []).map(r => `<tr><td data-label="Sản phẩm"><b>${esc(r.name)}</b><small>${esc(r.sku)}</small></td><td data-label="SL">${fmtNum(r.qty)}</td><td data-label="Nội dung in">${r.printDescription ? esc(r.printDescription) : '<span class="muted">—</span>'}</td><td data-label="Phí in thu khách" class="num-cell">${r.printFee ? money(r.printFee) + '/sp' : '—'}</td></tr>`).join('');
  const printing = printRows || mode || p?.instructions ? `<section class="verify-page-card"><h3>In ấn</h3>
    ${mode || p?.sampleDate || p?.instructions ? `<dl class="kv verify-customer">${mode ? `<dt>Cách in</dt><dd>${esc(mode)}</dd>` : ''}${p?.sampleDate ? `<dt>Ngày gửi mẫu</dt><dd>${esc(fmtDate(p.sampleDate))}</dd>` : ''}${p?.instructions ? `<dt>Hướng dẫn in</dt><dd class="pre-line">${esc(p.instructions)}</dd>` : ''}</dl>` : ''}
    ${printRows ? `<div class="table-wrap"><table class="data-table approval-print-table"><thead><tr><th>Sản phẩm</th><th>SL</th><th>Nội dung in</th><th>Phí in thu khách</th></tr></thead><tbody>${printRows}</tbody></table></div>` : ''}</section>` : '';
  // Manager đã có khối Vận chuyển để nhập chi phí (điền sẵn từ phần gửi duyệt) → không hiện lặp.
  const shipping = sh && !costsEditable ? `<section class="verify-page-card"><h3>Vận chuyển</h3><dl class="kv verify-customer"><dt>Bên trả phí giao</dt><dd>${sh.payer === 'sender' ? 'Công ty chịu phí' : 'Khách trả / khách tự nhận'}</dd><dt>Phí giao hàng</dt><dd>${sh.fee == null ? '<span class="muted">Chưa nhập</span>' : money(sh.fee)}</dd></dl></section>` : '';
  const notes = info.notes?.trim() ? `<section class="verify-page-card"><h3>Ghi chú trên báo giá</h3><p class="verify-note pre-line">${esc(info.notes.trim())}</p></section>` : '';
  return printing + shipping + notes;
}
/** Trang duyệt riêng #/orders/<id>/approve (không popup): tải chi tiết rồi vẽ màn duyệt vào trang. */
let approvalRun = 0;
async function openApproval(id, page) {
  const run = ++approvalRun, hash = location.hash, root = $('#approve-root');
  root.innerHTML = '<p class="muted">Đang tải thông tin duyệt…</p>';
  const back = (page === 'contracts' ? '#/contracts/' : '#/orders/') + encodeURIComponent(id);
  let d;
  try { d = await api('/orders/' + encodeURIComponent(id), 'GET', undefined, { fresh: true }); }
  catch (e) { if (run === approvalRun) { toast(e.message, 'err'); go(back); } return; }
  if (run !== approvalRun || location.hash !== hash) return;
  if (d.order?.status !== 'draft') { toast(isContractDoc(d) ? 'HĐKT không còn chờ duyệt.' : 'Đơn không còn chờ duyệt.', 'err'); go(back); return; }
  sales.order = d.order; sales.detail = d;
  const approved = await verifyAndConfirmOrder(d, root);
  if (run !== approvalRun || location.hash !== hash) return;
  go(back);
  if (approved) toast(isContractDoc(d) ? 'Đã duyệt HĐKT. Báo giá của HĐKT đã được khoá.' : 'Đã duyệt đơn. Báo giá của đơn đã được khoá.');
}
async function verifyAndConfirmOrder(d = sales.detail, host = null) {
  const o = d.order;
  let debtWarningAccepted=false,costQuoteRevision=null,sourcePlan=[],review,costs;
  try {
    review = await api(`/orders/${encodeURIComponent(o.id)}/approval-preflight`);
    sourcePlan=review.sourcePlan||[];
    if (review.debt.total > 0) {
      debtWarningAccepted=await confirmApprovalDebt(review,isContractDoc(d)?'Vẫn duyệt HĐKT':'Vẫn duyệt đơn');
      if(!debtWarningAccepted)return false;
    }
    costs = await prepareOrderCosts({review,api,isManager:isManager(),esc,toast});
    if (!costs) return false;
  } catch (ex) { toast(ex.message, 'err'); return false; }
  // Kho bán (đơn CRM): duyệt giữ hàng; phiếu kho xác nhận mới trừ sổ kho. Chỉ kho người phụ trách được bán (Manager: mọi kho) – docs/SO-KHO.md.
  let wh = null;
  if ((o.channel || 'crm') === 'crm') { try { wh = await api(`/orders/${encodeURIComponent(o.id)}/warehouses`); } catch (ex) { toast(ex.message, 'err'); return false; } }
  const whPick = wh?.warehouseId || (wh?.warehouses.length === 1 ? wh.warehouses[0].id : '');
  const whField = wh && wh.warehouses.length ? `<label class="verify-field"><span>Kho dự kiến xuất hàng</span><select name="warehouseId">${wh.configured && !whPick ? '<option value="">Chọn kho</option>' : ''}${wh.warehouses.map(w => `<option value="${esc(w.id)}" ${w.id === whPick ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}</select></label>` : '';
  const label=isContractDoc(d)?'HĐKT':'đơn';
  const productReview=approvalProductTable({lines:d.lines,sourcePlan,warehouses:wh?.warehouses||[],label,total:o.total},{esc,fmtNum,money});
  const t = review.terms || {}, kv = rows => `<dl class="kv verify-customer">${rows.map(([label, value]) => `<dt>${esc(label)}</dt><dd>${value ? esc(value) : '<span class="danger-text">Chưa có</span>'}</dd>`).join('')}</dl>`;
  const termRows = [
    ['Đặt cọc', t.depositRate == null ? '' : t.kind === 'order' && t.depositRate > 0 && !t.depositScheduled ? `${t.depositRate}% theo báo giá (đơn lập trước khi áp dụng thu cọc: thu toàn bộ khi giao)` : `${t.depositRate}%${t.depositAmount ? ' · ' + money(t.depositAmount) : ''}${t.kind === 'order' && t.depositAmount ? ' – thu trong 3 ngày sau khi duyệt' : ''}`],
    ['Phần còn lại', t.balanceDays > 0 ? `Trong ${t.balanceDays} ngày sau khi giao xong` : 'Khi giao hàng'],
    ['Hình thức thanh toán', t.paymentMethod || ''],
  ];
  const orderReview = `
    <section class="verify-page-card"><h3>Khách hàng và giao hàng</h3>${kv([['Khách hàng', o.customerName], ['MST', o.taxCode], ['Người nhận / SĐT', t.receiver || [o.contact, o.phone].filter(Boolean).join(' · ')], ['Địa chỉ giao', t.deliveryAddress || o.address]])}</section>
    <section class="verify-page-card"><h3>Điều khoản thanh toán</h3>${kv(termRows)}<p class="muted small">Lấy từ ${t.kind === 'contract' ? 'HĐKT' : 'báo giá'}${t.paymentMethod ? ' và phần nhân viên xác nhận khi gửi duyệt' : ''}.</p></section>
    ${approvalQuoteInfo(review.quoteInfo, { costsEditable: costs.editable })}
    ${productReview}
    ${costs.html}
    <section class="verify-page-card"><h3>Ghi chú</h3>${sourceSummaryHtml(o.note||'') || '<p class="verify-note">'+(o.note ? esc(o.note) : '<span class="muted">Không có ghi chú</span>')+'</p>'}</section>`;
  const v = await verifyBox({
    title: isContractDoc(d)?'Duyệt HĐKT':'Duyệt đơn', eyebrow: 'Kiểm tra và duyệt trong một bước',
    subtitle:docNo(d),layout:'page',review:orderReview,host,back:host?(isContractDoc(d)?'Quay lại HĐKT':'Quay lại đơn'):'Quay lại kiểm tra',
    intro: `Thông tin đã lấy sẵn từ báo giá${isContractDoc(d)?' / HĐKT':''} và phần nhân viên xác nhận khi gửi duyệt. Chỉ sửa chỗ sai, đánh dấu đủ các mục rồi bấm duyệt.`,
    fields: approvalDateFields(t.deliveryDate || o.expectedDeliveryDate,esc)+whField,
    onMount: dlg => { mountApprovalDate(dlg); costs.onMount(dlg); },
    checks: ['Khách hàng, người nhận, số điện thoại và địa chỉ giao chính xác',
      'Sản phẩm, số lượng, đơn giá, VAT đúng yêu cầu khách; đã kiểm tra tồn kho / nguồn hàng',
      ...costs.checks,
      'Ngày giao và điều khoản thanh toán đã thống nhất với khách'],
    validate: x => costs.validate(x) || (!validApprovalDate(x.deliveryDate) ? 'Chọn ngày giao dự kiến hợp lệ.' : wh?.configured && whField && !x.warehouseId ? 'Chọn kho bán.' : ''),
    // Hiện đúng lý do máy chủ trả về (không gộp mọi lỗi 409 thành "báo giá vừa thay đổi").
    beforeConfirm: async x => { try { costQuoteRevision = await costs.save(x); return ''; } catch (ex) { return `${ex.message || 'Không lưu được chi phí.'} Thông tin đang nhập được giữ lại.`; } },
    ok: isContractDoc(d) ? 'Duyệt HĐKT' : 'Duyệt đơn',
  });
  if (!v) return;
  try {
    await api(`/orders/${encodeURIComponent(o.id)}/status`, 'PUT', { status: 'confirmed', deliveryDate:v.deliveryDate, verified: true, costWarningsReviewed: true, debtWarningAccepted,...(costQuoteRevision!=null?{costQuoteRevision}:{}), ...(v.warehouseId ? { warehouseId: v.warehouseId } : {}) });
    if (host) return true;
    toast(isContractDoc(d) ? 'Đã duyệt HĐKT. Báo giá của HĐKT đã được khoá.' : 'Đã duyệt đơn. Báo giá của đơn đã được khoá.'); openOrder(o.id); return true;
  } catch (ex) {
    if (ex.code === 'CUSTOMER_DEBT_OVERDUE') {
      return verifyAndConfirmOrder(d, host);
    }
    toast(ex.message, 'err');
    // Trang duyệt riêng: giữ người duyệt ở lại trang, tải lại số mới để sửa rồi duyệt tiếp.
    return host ? verifyAndConfirmOrder(d, host) : false;
  }
}
/** Xem trước đơn đặt hàng (mẫu đơn Minh Long), sửa trực tiếp trên phiếu rồi in / lưu PDF hoặc tải Excel. */
function openOrderPrint(detail = sales.detail) {
  const p = orderPrintData(detail, state.user?.name || '');
  const dlg = document.createElement('dialog'); dlg.className = 'modal xwide order-print-dialog';
  dlg.innerHTML = `<div class="modal-head"><div><span class="eyebrow">Đơn đặt hàng</span><h2>Xem, chỉnh sửa và tải ${esc(p.orderNo)}</h2></div><button type="button" class="icon-btn" data-x aria-label="Đóng">×</button></div>
    <div class="modal-body order-doc-body"><aside class="order-doc-form" data-order-form></aside>
      <section class="order-doc-preview"><div class="row-gap print-tools"><label class="check"><input type="checkbox" data-prices> Hiện đơn giá, thành tiền</label><span class="muted small">Sửa ở form bên trái hoặc trực tiếp trên phiếu.</span></div>
        <div class="paper ddh-paper" data-sheet></div></section></div>
    <div class="modal-foot"><button type="button" class="btn secondary" data-x>Đóng</button><button type="button" class="btn secondary" data-xlsx>Tải Excel</button><button type="button" class="btn primary" data-print>In / Lưu PDF</button></div>`;
  document.body.append(dlg);
  const sheet = dlg.querySelector('[data-sheet]'), prices = () => dlg.querySelector('[data-prices]').checked;
  const render = () => { sheet.innerHTML = orderSheetHtml(p, { prices: prices(), edit: true }); };
  render();
  const editForm = initOrderPrintForm({ host: dlg.querySelector('[data-order-form]'), data: p, beforeUpdate: () => readEdits(sheet, p), onUpdate: render });
  sheet.addEventListener('input', () => { readEdits(sheet, p); editForm.sync(); });
  dlg.querySelector('[data-prices]').addEventListener('change', () => editForm.apply());
  const close = () => { dlg.close(); dlg.remove(); };
  dlg.querySelectorAll('[data-x]').forEach(b => b.addEventListener('click', close)); dlg.addEventListener('close', () => dlg.remove());
  dlg.querySelector('[data-print]').addEventListener('click', async () => {
    editForm.apply();
    $('#print-sheet').innerHTML = orderSheetHtml(p, { prices: prices() });
    const head = $('#print-sheet .slip-letterhead');
    if (head) { try { await head.decode(); } catch { toast('Không tải được ảnh tiêu đề. Anh thử in lại.', 'err'); return; } }
    printSheet({ page: { size: 'A4 portrait', margin: head ? '20mm 10mm 10mm' : '10mm' }, cls: 'order-sheet', title: `Don-dat-hang-${p.orderNo}`.replace(/[^\w.-]+/g, '-') });
  });
  dlg.querySelector('[data-xlsx]').addEventListener('click', async e => {
    editForm.apply(); e.target.disabled = true;
    try { await downloadOrderExcel(p, { prices: prices() }); } catch (ex) { toast(ex.message, 'err'); } finally { e.target.disabled = false; }
  });
  dlg.showModal();
}
/**
 * Xem trước PHIẾU ĐÓNG GÓI / PHIẾU GIAO HÀNG (cùng kiểu mẫu đơn đặt hàng), sửa trực tiếp trên phiếu rồi in / lưu PDF.
 * `choices` = [{ value, label }] (chọn phiếu / chuyến giao), `build(value)` → dữ liệu bản in.
 */
async function openSlipPrint({ kind, choices, initial, build, verifyTrip }) {
  const session = state.packingSession?.signal, startHash = location.hash;
  if (!session || session.aborted) return;
  let makeQr;
  if (kind === 'packing') {
    const qr = await import('./packing-qr.js');
    if (session.aborted) return;
    makeQr = await qr.packingCodes(api);
    if (session.aborted || location.hash !== startHash) return;
  }
  if (verifyTrip) {
    await verifyTrip(initial);
    if (session.aborted || location.hash !== startHash) return;
  }
  const k = SLIP_KINDS[kind], dlg = document.createElement('dialog'); dlg.className = 'modal xwide order-print-dialog';
  dlg.innerHTML = `<div class="modal-head"><div><span class="eyebrow">${kind === 'packing' ? 'Phiếu đóng gói' : kind === 'transfer' ? 'Phiếu điều chuyển kho' : 'Phiếu giao hàng'}</span><h2>In ${k.title.toLowerCase()}</h2></div><button type="button" class="icon-btn" data-x aria-label="Đóng">×</button></div>
    <div class="modal-body"><div class="row-gap print-tools">${choices.length > 1 ? `<label class="inline">${kind === 'packing' ? 'Phiếu' : 'Chuyến giao'} <select data-choice>${choices.map(c => `<option value="${esc(c.value)}"${c.value === initial ? ' selected' : ''}>${esc(c.label)}</option>`).join('')}</select></label>` : ''}
      <label class="inline">Khổ giấy <select data-orient><option value="portrait">A4 dọc</option><option value="landscape">A4 ngang</option></select></label>
      <span class="muted small">Bấm vào chữ trên phiếu để sửa trước khi in.</span></div>
      <div class="paper ddh-paper" data-sheet></div></div>
    <div class="modal-foot"><button type="button" class="btn secondary" data-x>Đóng</button><button type="button" class="btn primary" data-print>In / Lưu PDF</button></div>`;
  document.body.append(dlg);
  const sheet = dlg.querySelector('[data-sheet]'), orient = dlg.querySelector('[data-orient]'); let p;
  // Khổ giấy dọc / ngang: nhớ lựa chọn lần trước trên máy này.
  try { orient.value = localStorage.getItem('slipOrient') === 'landscape' ? 'landscape' : 'portrait'; } catch { /* không có localStorage: mặc định dọc */ }
  const paper = () => sheet.classList.toggle('landscape', orient.value === 'landscape');
  orient.addEventListener('change', () => { paper(); try { localStorage.setItem('slipOrient', orient.value); } catch { /* bỏ qua */ } });
  paper();
  let renderedChoice;
  const render = v => { p = build(v); renderedChoice = v; if (makeQr) p.codes = makeQr(p); sheet.innerHTML = slipSheetHtml(p, { edit: true });
    if(kind==='delivery' && p.lines?.some(l=>l.inventoryPolicy)){
      const rows=sheet.querySelectorAll('tbody tr');
      p.lines.forEach((l,i)=>{
        const hint=document.createElement('small');
        hint.className='muted';hint.style.display='block';
        hint.textContent=l.inventoryPolicy==='managed'?'Quản lý tồn':l.inventoryPolicy==='untracked'?'Không quản lý tồn':'Cần kiểm tra';
        const cell=rows[i]?.cells[2];
        if(cell){hint.contentEditable='false';cell.append(hint)}
      });
    }
  };
  const choice = dlg.querySelector('[data-choice]'), printButton = dlg.querySelector('[data-print]');
  if (verifyTrip) printButton.dataset.noBusy = '1';
  let revision = 0;
  const block = message => {
    if (verifyTrip) $('#print-sheet .delivery-slip')?.remove();
    p = null;
    sheet.textContent = message;
    printButton.disabled = true;
  };
  render(initial ?? choices[0]?.value ?? '');
  choice?.addEventListener('change', async () => {
    const v = choice.value, run = ++revision;
    try {
      if (verifyTrip) {
        block('Đang kiểm tra chuyến giao…');
        await verifyTrip(v);
      }
      if (run !== revision || session.aborted || !dlg.open) return;
      render(v);
      printButton.disabled = false;
    } catch (err) {
      if (run === revision && !session.aborted && dlg.open) block(err.message);
    }
  });
  const close = () => { dlg.close(); dlg.replaceChildren(); dlg.remove(); };
  session.addEventListener('abort', close, {once:true});
  dlg.addEventListener('close', () => session.removeEventListener('abort', close), {once:true});
  dlg.querySelectorAll('[data-x]').forEach(b => b.addEventListener('click', close)); dlg.addEventListener('close', () => dlg.remove());
  printButton.addEventListener('click', async () => {
    if (!p || printButton.disabled) return;
    const run = revision;
    printButton.disabled = true;
    if (choice) choice.disabled = true;
    const output = $('#print-sheet');
    // Keep unverified delivery slips out of the browser's printable DOM.
    const stage = verifyTrip ? document.createElement('div') : output;
    const current = () => !session.aborted && dlg.open && run === revision;
    try {
      readEdits(sheet, p);
      if (verifyTrip) output.replaceChildren();
      stage.innerHTML = slipSheetHtml(p);
      // The print sheet is a fresh DOM tree: wait for the original banner to decode before opening print.
      await stage.querySelector('.slip-letterhead').decode().catch(() => { throw new Error('Không tải được ảnh tiêu đề. Anh thử in lại.'); });
      if (!current()) return;
      await Promise.all([...stage.querySelectorAll('.packing-code img')].map(img => img.decode()));
      if (!current()) return;
      // Recheck after decoding, immediately before handing the sheet to the browser.
      if (verifyTrip) {
        try { await verifyTrip(renderedChoice); }
        catch (err) {
          if (current()) block(err.message);
          throw err;
        }
        if (!current()) return;
      }
      if (verifyTrip) {
        if (p.deliveryId) stage.firstElementChild.dataset.tripId = p.deliveryId;
        if (p.slipId) stage.firstElementChild.dataset.sourceSlipId = p.slipId;
        output.replaceChildren(...stage.childNodes);
      }
      // Phiếu: lề trên 2 cm, trái phải 0,8 cm; khổ A4 dọc / ngang theo lựa chọn.
      printSheet({ page: { size: orient.value === 'landscape' ? 'A4 landscape' : 'A4 portrait', margin: '20mm 8mm 10mm 8mm' }, cls: 'slip-' + orient.value,
        title: `${k.file}-${p.docNo}`.replace(/[^\w.-]+/g, '-') });
    } catch (ex) { if (!session.aborted && dlg.open) toast(ex.message, 'err'); }
    finally {
      if (choice) choice.disabled = false;
      printButton.disabled = !p;
    }
  });
  dlg.showModal();
}
const sellerName = d => sellerOf(d).short;
/** Phiếu đóng gói của đơn (nhân viên phụ trách / Manager): chọn 1 phiếu đã lập, hoặc cả đơn khi chưa chia phiếu. */
async function printPackingForOrder(orderId) {
  const session = state.packingSession?.signal;
  if (!session || session.aborted) return;
  const [d, pk] = await Promise.all([api('/orders/' + encodeURIComponent(orderId)), api(`/orders/${encodeURIComponent(orderId)}/packing`)]);
  if (session.aborted) return;
  if (!pk.scheduled) throw new Error(NO_SCHEDULE);
  const live = pk.slips.filter(x => x.status !== 'cancelled').sort((a, b) => a.slipNo.localeCompare(b.slipNo));
  const choices = [...live.map(x => ({ value: x.id, label: `${x.slipNo} · ${x.sourceLabel}${x.sourceNote ? ': ' + x.sourceNote : ''} · ${PACK_STATUS[x.status]?.[0] || x.status}` })), { value: '', label: (d.contract ? 'Cả HĐKT' : 'Cả đơn') + ' (tất cả dòng hàng)' }];
  return openSlipPrint({ kind: 'packing', choices, initial: live[0]?.id || '', build: v => {
    const slip = live.find(x => x.id === v);
    return packingPrintData({ seller: sellerName(d), order: d.order, contract: d.contract, slip, lines: slip ? slip.lines : pk.lines }, state.user?.name || '');
  } });
}
/** Phiếu giao hàng của đơn: chọn từng chuyến, gộp toàn đơn hoặc chỉ phần còn lại. */
async function printDeliveryForOrder(orderId, deliveryId = '', detail = null) {
  const session = state.packingSession?.signal, startHash = globalThis.location?.hash;
  const load = () => api('/orders/' + encodeURIComponent(orderId), 'GET', undefined, { fresh: true });
  const requireTrip = (data, id) => {
    const trip = data.deliveries?.find(x => x.id === id);
    if (!trip) throw new Error('Không tìm thấy chuyến giao này. Hãy tải lại lịch giao hàng.');
    if (trip.status === 'cancelled') {
      const previous = globalThis.document?.querySelector('#print-sheet .delivery-slip');
      if (previous?.dataset.tripId === id) previous.remove();
      throw new Error('Chuyến giao ' + trip.deliveryNo + ' đã hủy. Không thể mở hoặc in phiếu giao hàng.');
    }
    return trip;
  };
  const activeTrips = data => {
    if (!data.deliveries?.length) throw new Error(NO_SCHEDULE);
    const active = data.deliveries.filter(x => x.status !== 'cancelled');
    if (!active.length) throw new Error('Tất cả chuyến giao đã hủy. Không thể in phiếu giao hàng.');
    return active;
  };
  const d = detail || await load();
  if (session?.aborted || startHash !== globalThis.location?.hash) return;
  if (deliveryId) requireTrip(d, deliveryId);
  const trips = activeTrips(d);
  // Freeze the order response before catalog image enrichment and editable preview.
  const original = JSON.parse(JSON.stringify({order:d.order, contract:d.contract, lines:d.lines, deliveries:d.deliveries}));
  await deliveryProductImages(d.lines);
  if (session?.aborted || startHash !== globalThis.location?.hash) return;
  const whole = '@whole-order';
  const choices = trips.map(x => ({ value: x.id, label: `${x.deliveryNo} · ${fmtDate(x.plannedDate)}${x.timeSlot ? ' ' + x.timeSlot : ''} · ${DELIVERY_STATUS[x.status]?.[0] || x.status}` }));
  choices.push({ value: whole, label: 'Gộp toàn đơn · Tất cả sản phẩm' });
  if (d.lines.some(l => l.qty > l.deliveredQty)) choices.push({ value: '', label: 'Chỉ hàng chưa giao' });
  const next = trips.find(x => x.status !== 'delivered');
  const model = (data, id) => {
    if (id === whole) {
      if (!data.lines.length || data.lines.some(l => !Number.isFinite(l.qty) || l.qty <= 0 ||
        !Number.isFinite(l.deliveredQty) || l.deliveredQty < 0 || l.deliveredQty > l.qty)) {
        throw new Error('Không đủ dữ liệu số lượng để in phiếu gộp toàn đơn.');
      }
      // One row per order line. Never sum planned or cancelled trips as delivered.
      return deliveryPrintData({ seller:sellerName(data), order:data.order, contract:data.contract, wholeOrder:true,
        lines:data.lines.map(l => ({ ...l, ordered:l.qty, qty:l.deliveredQty })) });
    }
    const trip = id ? requireTrip(data, id) : null;
    const byId = new Map(data.lines.map(l => [l.id, l]));
    const lines = trip ? trip.lines.map(x => {
      const l = byId.get(x.orderLineId);
      if (!l || !Number.isFinite(x.qty) || x.qty <= 0 || x.qty > l.qty) throw new Error('Số lượng chuyến giao không khớp đơn. Kiểm tra lịch trước khi in.');
      return { ...l, ordered:l.qty, qty:x.qty };
    }) : data.lines.map(l => ({ ...l, ordered:l.qty, qty:Math.max(0, Math.round((l.qty - (l.deliveredQty || 0)) * 1000) / 1000) })).filter(l => l.qty > 0);
    return deliveryPrintData({ seller:sellerName(data), order:data.order, contract:data.contract, delivery:trip, lines }, state.user?.name || '');
  };
  // Compare server-derived fields, never the user's edited sheet. A combined
  // sheet also depends on which trips remain, even if outstanding qty is unchanged.
  const snapshot = (data, id) => {
    const scope = id && id !== whole ? [requireTrip(data, id)] : activeTrips(data);
    const schedule = scope.map(t => [t.id, t.plannedDate, t.timeSlot, t.carrier, t.carrierPhone,
      t.lines.map(l => [l.orderLineId, l.qty])]).sort(([a],[b]) => a.localeCompare(b));
    return JSON.stringify([schedule, id === whole ? data.lines.map(l => l.id) : null, model(data, id)]);
  };
  const verifyTrip = async id => {
    let latest;
    try { latest = await load(); }
    catch { throw new Error('Không kiểm tra được dữ liệu giao hàng. Hãy mở lại bản xem trước để kiểm tra và in.'); }
    if (snapshot(latest, id) !== snapshot(original, id)) {
      throw new Error('Dữ liệu giao hàng đã thay đổi. Hãy mở lại bản xem trước để kiểm tra và in.');
    }
  };
  return openSlipPrint({ kind:'delivery', choices, verifyTrip, initial:deliveryId || next?.id || trips.at(-1).id, build:id => model(d,id) });
}
/** Trang phiếu đóng gói (nhóm Kho không xem được đơn): in phiếu đóng gói / phiếu giao hàng từ chính phiếu. */
async function printFromSlip(kind) {
  const session = state.packingSession?.signal;
  const hash = location.hash;
  const d = packingView; if (!d || !session || session.aborted) return;
  const seller = order => (SELLERS[order.legalEntity] || (order.quoteType === 'VIGIFTS' ? SELLERS.VG : SELLERS.BN)).short;
  const me = state.user?.name || '';
  if (kind === 'packing') return openSlipPrint({ kind, choices: [], initial: '',
    build: () => packingPrintData({ seller:seller(d.order), order:d.order, slip:d.slip, lines:d.lines }, me) });

  const id = d.slip.id;
  const model = ({ order, slip, lines }) => deliveryPrintData({
    seller: seller(order), order,
    delivery: { packingSlipId: slip.id, deliveryNo: slip.slipNo, address: slip.shipAddress || order.address,
      receiverName: slip.shipTo === 'workshop' ? slip.shipName : orderRecipient(order).receiverName,
      receiverPhone: slip.shipPhone, carrier: slip.carrierName, carrierPhone: slip.carrierPhone },
    lines: lines.map(l => ({ ...l, ordered: '' }))
  }, me);
  // Only compare source fields and the printed model. Photos and catalog
  // thumbnails loaded separately are not part of the saved delivery data.
  const snapshot = data => {
    const { slip, order, lines } = data;
    if (slip.status === 'cancelled') throw new Error('Phiếu đóng gói ' + d.slip.slipNo + ' đã hủy. Không thể mở hoặc in phiếu giao hàng.');
    if (slip.id !== id || slip.orderId !== order.id || !['draft','sent','packed'].includes(slip.status)) {
      throw new Error('Không xác minh được phiếu đóng gói nguồn. Hãy mở lại phiếu.');
    }
    return JSON.stringify([slip.id, slip.orderId, slip.status, slip.revision, slip.updatedAt, slip.shipTo,
      lines.map(l => [l.id, l.orderLineId]), model(data)]);
  };
  const previous = $('#print-sheet .delivery-slip');
  if (previous?.dataset.sourceSlipId === id) previous.remove();
  const baseline = snapshot(d);
  const preview = { ...d, lines:d.lines.map(l => ({ ...l })) };
  await deliveryProductImages(preview.lines);
  if (session.aborted || hash !== location.hash || d !== packingView) return;
  const verifySource = async () => {
    let latest;
    try { latest = await api('/packing/' + encodeURIComponent(id), 'GET', undefined, { fresh:true }); }
    catch { throw new Error('Không kiểm tra được phiếu đóng gói nguồn. Hãy mở lại phiếu để kiểm tra và in.'); }
    if (snapshot(latest) !== baseline) {
      throw new Error('Phiếu đóng gói ' + d.slip.slipNo + ' đã thay đổi. Hãy mở lại phiếu để kiểm tra trước khi in.');
    }
  };
  return openSlipPrint({ kind, choices: [], initial: '', verifyTrip:verifySource, build: () => model(preview) });
}
async function deliveryProductImages(lines) {
  const images = new Map((state.products || []).map(p => [p.sku,p.imageUrl]));
  const skus = [...new Set(lines.filter(l => !l.imageUrl).map(l => l.sku).filter(Boolean))];
  for (let i=0;i<skus.length;i+=100) {
    try { const d=await api('/products?'+new URLSearchParams({skus:skus.slice(i,i+100).join(',')}));
      for(const p of d.products) if(p.imageUrl)images.set(p.sku,p.imageUrl);
    } catch { /* Keep the sheet usable with blank image cells if the catalog is temporarily unavailable. */ }
  }
  for(const l of lines) if(!l.imageUrl)l.imageUrl=images.get(l.sku)||'';
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-pack-print-for], [data-ship-print-for], [data-slip-print]'); if (!b) return;
  e.stopPropagation();
  try {
    if (b.dataset.packPrintFor) await printPackingForOrder(b.dataset.packPrintFor);
    else if (b.dataset.shipPrintFor) await printDeliveryForOrder(b.dataset.shipPrintFor, b.dataset.deliveryId || '');
    else await printFromSlip(b.dataset.slipPrint);
  } catch (ex) { toast(ex.message, 'err'); }
});
document.addEventListener('click', async e => {
  if (e.target.closest('#order-print, #order-print-card')) openOrderPrint();
  const listPrint = e.target.closest('[data-order-print-for]');
  if (listPrint) {
    e.stopPropagation();
    try { const d=await api('/orders/' + encodeURIComponent(listPrint.dataset.orderPrintFor));if(d.document){webOrderUi.print(d,'order');}else openOrderPrint(d); } catch (ex) { toast(ex.message, 'err'); }
  }
  if (e.target.closest('[data-contract-docs]')) openContractDocs({ detail: sales.detail, api, toast, onSaved: () => openOrder(sales.order.id) });
  const listDocs = e.target.closest('[data-contract-docs-for]');
  if (listDocs) {
    e.stopPropagation();
    try { const d = await api('/orders/' + encodeURIComponent(listDocs.dataset.contractDocsFor)); openContractDocs({ detail: d, api, toast, onSaved: loadContracts }); } catch (ex) { toast(ex.message, 'err'); }
  }
  if (e.target.closest('#order-confirm')) go((isContractDoc(sales.detail) ? '#/contracts/' : '#/orders/') + encodeURIComponent(sales.detail.order.id) + '/approve');
  const sub = e.target.closest('#order-submit');
  if (sub && sales.detail?.order) {
    const o = sales.detail.order, what = sales.detail.contract ? 'HĐKT' : 'đơn hàng';
    sub.disabled = true;
    try { if(await requestOrderApproval({id:o.id,api,verifyBox,esc})){toast(`Đã gửi Manager duyệt ${what}.`);openOrder(o.id);}else sub.disabled=false; }
    catch (ex) { toast(ex.message, 'err'); sub.disabled = false; }
  }
  if (e.target.closest('#order-history')) showAudit({ api, toast, entityType: 'orders', entityId: sales.order.id, title: (isContractDoc() ? 'HĐKT ' : 'Đơn ') + docNo() });
  if (e.target.closest('#order-cancel')) {
    const w = isContractDoc() ? 'HĐKT' : 'đơn';
    if (!await confirmBox(`Huỷ ${w} ${docNo()}? ${isContractDoc() ? 'HĐKT' : 'Đơn'} huỷ không còn tính công nợ; báo giá có thể lập lại.`, { title: 'Huỷ ' + w, ok: 'Huỷ ' + w, danger: true })) return;
    try { const r = await api(`/orders/${encodeURIComponent(sales.order.id)}/status`, 'PUT', { status: 'cancelled' }); toast('Đã huỷ ' + w + '.' + ghnCancelNote(r), r?.ghnCancel?.errors?.length ? 'err' : undefined); loadHolds(true); openOrder(sales.order.id); }
    catch (ex) {
      // Chuyến đã rời kho rồi giao thất bại: Manager huỷ khi kho đã nhận lại đủ hàng – phiếu xuất được đảo về kho đã xuất (docs/SO-KHO.md).
      if (ex.code !== 'RETURN_REQUIRED' || !isManager() || (sales.order.channel || 'crm') !== 'crm') { toast(ex.message, 'err'); return; }
      if (!await confirmBox(`Chuyến giao của ${w} ${docNo()} đã rời kho. Chỉ huỷ khi mọi chuyến đang "Giao thất bại" và KHO ĐÃ NHẬN LẠI ĐỦ HÀNG. Hàng sẽ cộng lại đúng kho đã xuất; hàng hỏng lập phiếu điều chỉnh sau.`, { title: 'Huỷ sau giao thất bại', ok: 'Kho đã nhận lại đủ hàng', danger: true })) return;
      const reason = prompt('Lý do huỷ (ít nhất 5 ký tự):', 'Khách không nhận hàng'); if (!reason) return;
      try { await api(`/orders/${encodeURIComponent(sales.order.id)}/cancel-after-failed-delivery`, 'POST', { key: crypto.randomUUID(), reason, confirmedReceived: true }); toast('Đã huỷ ' + w + ', hàng đã cộng lại kho.'); loadHolds(true); openOrder(sales.order.id); }
      catch (err) { toast(err.message, 'err'); }
    }
  }
  if (e.target.closest('#order-delete')) {
    const k = isContractDoc(), w = k ? 'HĐKT' : 'đơn hàng';
    if (!await confirmBox(`Xoá hẳn ${w} ${docNo()} đã huỷ? Không khôi phục được (nhật ký thay đổi vẫn giữ lại). Đơn nháp trên Sapo (nếu có) cần xoá riêng trên Sapo.`, { title: 'Xoá ' + w, ok: 'Xoá ' + w, danger: true, typeToConfirm: docNo() || 'XOA' })) return;
    try { await api(`/orders/${encodeURIComponent(sales.order.id)}`, 'DELETE'); toast('Đã xoá ' + w + '.'); go(k ? '#/contracts' : '#/orders'); } catch (ex) { toast(ex.message, 'err'); }
  }
  const sign = e.target.closest('[data-contract-sign]');
  if (sign && sales.detail?.contract?.id===sign.dataset.contractSign && isManager()) {
    const id=sales.order.id,session=token,route=location.hash;
    openContractDocs({detail:sales.detail,api,toast,signing:true,onSaved:detail=>{
      if(session===token&&route===location.hash)openOrder(id,detail);
    }});
  }
});
/**
 * Lập HĐKT THẲNG TỪ BÁO GIÁ (luồng độc lập với Đơn hàng – không sinh đơn hàng trước): điền pháp nhân, cọc, hạn thanh toán…
 * → dùng lựa chọn tạo đơn Sapo trên form, không hỏi lại trong luồng n8n (POST /contracts { quoteId }).
 */
let contractTarget = null;
async function openContractForm(t) {
  contractTarget = t;
  const f = $('#contract-form'); f.reset(); $('#contract-error').textContent = '';
  $('#contract-order-no').textContent = `báo giá ${t.quoteNo}${t.customer ? ' · ' + t.customer : ''}`;
  f.signedDate.value = todayIso(); f.deliveryAddress.value = ''; f.legalEntity.value = t.quoteType === 'VIGIFTS' ? 'VG' : 'BN';
  f.contractNo.value = ''; f.contractNo.dataset.auto = '';
  const choicePanel = f.elements.pushSapo[0].closest('fieldset');
  choicePanel.disabled = true;
  choicePanel.setAttribute('aria-busy','true');
  choicePanel.querySelector('[data-sale-choice]')?.remove();
  const legend = choicePanel.querySelector('legend');
  legend.textContent = 'Đang tải lựa chọn Sapo…';
  $('#contract-dialog').showModal();
  // Nhân viên: "Lập HĐKT & gửi duyệt" (nút chính) – lập xong mở luôn phần gửi duyệt. Manager lập thì duyệt trực tiếp.
  const send=f.querySelector('[data-contract-send]');send.hidden=isManager();f.querySelector('[data-contract-create]').className=send.hidden?'btn primary':'btn secondary';
  f.querySelectorAll('[data-contract-create],[data-contract-send]').forEach(b=>b.disabled=true);t.sourcing=null;
  previewContractNo();
  try{const [sourcing,production,quote]=await Promise.all([initQuoteSourcing({api,confirmBox,host:$('#contract-sourcing'),quoteId:t.quoteId,isCurrent:()=>contractTarget===t}),productionForm({host:$('#contract-production-files'),quoteId:t.quoteId,isCurrent:()=>contractTarget===t}),api('/quotes/'+encodeURIComponent(t.quoteId))]);
    if(contractTarget!==t)return;
    t.sale = quote.data.template === 'sale';
    orderCreate().configureSapoChoice(f,t.sale);
    legend.textContent = 'Tạo đơn trên Sapo?';
    choicePanel.removeAttribute('aria-busy');
    choicePanel.disabled = false;
    t.sourcing=sourcing;t.production=production;f.querySelectorAll('[data-contract-create],[data-contract-send]').forEach(b=>b.disabled=false);}catch(ex){if(contractTarget===t){legend.textContent='Chưa tải được lựa chọn Sapo';choicePanel.removeAttribute('aria-busy');$('#contract-error').textContent=ex.message;}}
}
/** Điền số HĐKT tự sinh (theo pháp nhân); người dùng đã sửa số thì giữ số đã sửa. */
async function previewContractNo() {
  const f = $('#contract-form'), t = contractTarget, input = f.contractNo; if (!t) return;
  const untouched = !input.value.trim() || input.value === input.dataset.auto;
  try {
    const r = await api(`/contracts/next-no?quoteId=${encodeURIComponent(t.quoteId)}&legalEntity=${encodeURIComponent(f.legalEntity.value)}`);
    if (contractTarget !== t) return;
    input.placeholder = r.error || 'Nhập số HĐKT';
    if (untouched || !input.value.trim()) input.value = r.contractNo || '';
    input.dataset.auto = r.contractNo || '';
    // Cọc / số ngày theo báo giá (ô còn trống thì máy chủ cũng tự lấy theo báo giá khi lập).
    f.paymentMethod.placeholder = r.terms?.paymentMethod || 'Chuyển khoản';
    if (r.terms?.signedDate && f.signedDate.value === todayIso()) f.signedDate.value = r.terms.signedDate;
    if (r.terms?.deliveryAddress && !t.deliveryAddressEdited && !f.deliveryAddress.value) f.deliveryAddress.value = r.terms.deliveryAddress;
    if (r.terms?.depositRate != null && !f.depositRate.value.trim()) f.depositRate.value = String(r.terms.depositRate);
    if (r.terms?.paymentDays != null && !f.paymentDays.value.trim()) f.paymentDays.value = String(r.terms.paymentDays);
  } catch (ex) { input.placeholder = 'Nhập số HĐKT'; }
}
$('#contract-form').deliveryAddress.addEventListener('input',()=>{if(contractTarget)contractTarget.deliveryAddressEdited=true;});
$('#contract-form').legalEntity.addEventListener('change', previewContractNo);
$('#contract-form').addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target, err = $('#contract-error'); err.textContent = '';
  const submitNow = !isManager() && !!e.submitter?.matches?.('[data-contract-send]');
  if (!validContractDate(f.signedDate.value)) {
    err.textContent = 'Ngày dự kiến ký không hợp lệ. Vui lòng chọn lại ngày.';
    f.signedDate.focus();
    return;
  }
  const target = contractTarget; if (!target?.sourcing || target.busy) return;
  const choicePanel = f.elements.pushSapo[0].closest('fieldset');
  const pushSapo = f.elements.pushSapo.value === 'yes';
  // Ô trống = theo báo giá (máy chủ tự lấy); nhập sai thì báo, không tự thành 0.
  const rateText = f.depositRate.value.trim(), daysText = f.paymentDays.value.trim(), rate = rateText ? parseNum(rateText) : undefined;
  if (rateText && !(rate >= 0 && rate <= 100)) { err.textContent = 'Tỷ lệ đặt cọc phải từ 0 đến 100%.'; return; }
  if (daysText && (!/^\d+$/.test(daysText) || +daysText > 3650)) { err.textContent = 'Hạn thanh toán còn lại phải là số ngày (0–3650).'; return; }
  const body = { quoteId: target.quoteId, debtWarningAccepted: target.debtWarningAccepted === true, legalEntity: f.legalEntity.value, depositRate: rate, paymentDays: daysText ? +daysText : undefined,
    plannedSigningDate: f.signedDate.value, paymentMethod: f.paymentMethod.value.trim() || undefined, deliveryAddress: target.deliveryAddressEdited || f.deliveryAddress.value ? f.deliveryAddress.value : undefined };
  // Giữ số tự sinh → máy chủ cấp số kế tiếp lúc lập (tránh trùng nếu người khác vừa lấy số); đã sửa → gửi số đã sửa.
  const no = f.contractNo.value.trim();
  if (no && no !== f.contractNo.dataset.auto) body.contractNo = no;
  try {
    Object.assign(body,target.sourcing.read());target.busy=true;choicePanel.disabled=true;f.querySelectorAll('[data-contract-create],[data-contract-send]').forEach(b=>b.disabled=true);
    Object.assign(body,await target.sourcing.prepare());
    if(target.production)Object.assign(body,await target.production.prepare());
    if(contractTarget!==target)return;
    // Use the form's choice once; only a direct Sapo connection may still need a warehouse.
    const r = target.sale
      ? await api('/contracts','POST',{...body,saleChoiceOnly:true,pushSapo})
      : await sapoPush().choose({ quoteId: target.quoteId }, { title: 'Lập HĐKT', action: 'Lập HĐKT + đơn Sapo',
      pushSapo, isCurrent: () => contractTarget === target,
      run: (loc, push) => api('/contracts', 'POST', { ...body, ...(loc ? { sapoLocationId: loc } : {}), pushSapo: push === true }) });
    if (!r || contractTarget!==target) return;
    $('#contract-dialog').close(); contractTarget = null; toast('Đã lập HĐKT ' + r.contractNo); sapoToast(r.sapo); loadHolds(true); // HĐKT giữ hàng thay báo giá
    if (submitNow) await submitCreatedDocument(r.orderId, 'HĐKT ' + r.contractNo, false);
    await handoffCreatedDocument(r.orderId,r.contractNo);target.done?.(); go('#/contracts/' + encodeURIComponent(r.orderId));
  } catch (ex) { if (contractTarget===target) err.textContent = ex.message; }
  finally {
    target.busy=false;
    if (contractTarget===target) {
      choicePanel.disabled=false;
      f.querySelectorAll('[data-contract-create],[data-contract-send]').forEach(b=>b.disabled=false);
    }
  }
});
$('#contract-dialog').addEventListener('close',()=>{contractTarget=null;});
$('#order-new-delivery').addEventListener('click', () => {
  if ($('#pack-dialog').open || $('#delivery-dialog').open) return;
  cancelPackOpen();
  const focusLine=$('#order-new-delivery').dataset.scheduleLine;delete $('#order-new-delivery').dataset.scheduleLine;
  const f = $('#delivery-form'), d = sales.detail, o = d.order; f.reset(); $('#delivery-error').textContent = '';
  $('#delivery-order-no').textContent = o.orderNo; f.plannedDate.value = o.expectedDeliveryDate && o.expectedDeliveryDate >= todayIso() ? o.expectedDeliveryDate : todayIso();
  const recipient = orderRecipient(o); f.receiverName.value = recipient.receiverName; f.receiverPhone.value = recipient.receiverPhone; f.address.value = o.address || '';
  const pending = id => d.deliveries.filter(x => ['planned', 'in_transit'].includes(x.status)).flatMap(x => x.lines).filter(l => l.orderLineId === id).reduce((s, l) => s + l.qty, 0);
  $('#delivery-lines').innerHTML = d.lines.map(l => { const left = Math.max(0, l.qty - l.deliveredQty - pending(l.id)); return `<tr><td>${esc(l.name)}<small>${esc(l.unit)}${o.lineInventory?(l.inventoryPolicy==='managed'?' · Quản lý tồn':' · Không quản lý tồn'):''}</small></td><td class="right">${fmtNum(left)}</td>
    <td class="right"><input class="num-input" inputmode="decimal" data-line="${esc(l.id)}" value="${left && (!focusLine||focusLine===l.id) ? fmtNum(left) : ''}" ${left ? '' : 'disabled'} aria-label="Số lượng giao ${esc(l.name)}"></td></tr>`; }).join('');
  // Mỗi lần mở form một mã chống gửi lặp: bấm lại / mạng gửi lại cùng nội dung trả chuyến đã tạo, không tạo trùng.
  $('#delivery-form').dataset.view=String(orderLoadRun);
  $('#delivery-form').dataset.clientKey = crypto.randomUUID();
  $('#delivery-dialog').showModal();
});
$('#delivery-form').addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target, err = $('#delivery-error'); err.textContent = '';
  const key=f.dataset.clientKey, route=location.hash;
  const live=()=>key===f.dataset.clientKey && route===location.hash && f.dataset.view===String(orderLoadRun) && $('#delivery-dialog').open;
  if(!live())return;
  const lines = $$('#delivery-lines input[data-line]').map(i => ({ orderLineId: i.dataset.line, qty: parseNum(i.value) })).filter(l => l.qty > 0);
  if (!lines.length) { err.textContent = 'Nhập số lượng giao cho ít nhất một sản phẩm.'; return; }
  try {
    await api('/deliveries', 'POST', { orderId: sales.order.id, expectedLineInventory:sales.order.lineInventory, plannedDate: f.plannedDate.value, timeSlot: f.timeSlot.value, receiverName: f.receiverName.value, receiverPhone: f.receiverPhone.value,
      address: f.address.value, carrier: f.carrier.value, shippingFee: parseNum(f.shippingFee.value) || 0, note: f.note.value, lines, clientKey: f.dataset.clientKey });
    if(!live())return;
    $('#delivery-dialog').close(); toast('Đã lên lịch giao.'); openOrder(sales.order.id);
  } catch (ex) { if(live()) err.textContent = ex.message; }
});
function updatePaymentCashNote() {
  const cash=$('#payment-form').method.value==='cash' && sales.detail?.canCollectCashWithoutDrawer===true;
  const other=$('#payment-form').method.value==='other';$('#payment-other-reason').hidden=!other;$('#payment-form').note.required=other;
  const held=cash&&!isManager(),note=$('#payment-cash-note');note.hidden=!cash;
  note.textContent=held?'Tiền mặt nhân viên còn giữ. Chỉ khi Manager thực nhận và xác nhận mới hoàn tất thanh toán, giảm công nợ.':'Ghi nhận tiền mặt Manager đã thực nhận, giảm công nợ; không cộng vào két cửa hàng.';
  $('#payment-form .modal-foot .btn.primary').textContent=held?'Ghi nhận tiền nhân viên giữ':'Lưu phiếu thu';
}
$('#payment-form').method.addEventListener('change', updatePaymentCashNote);
$('#order-new-payment').addEventListener('click', () => {
  const f = $('#payment-form'), r = sales.detail.receivable; f.reset(); $('#payment-pos-confirm').hidden=sales.order.channel!=='pos'; f.confirmed.required=sales.order.channel==='pos'; f.method.querySelector('option[value=other]').disabled=sales.order.channel==='pos'||!isManager(); $('#payment-error').textContent = '';
  $('#payment-title').textContent = 'Thu tiền ' + (docNo() || sales.order.orderNo); f.amount.value = fmtNum(Math.max(0,r.balance-(sales.detail.cashHeld||0))); f.paidAt.value = todayIso(); f.paidAt.max = todayIso();
  updatePaymentCashNote();
  $('#payment-dialog').showModal();
});
$('#payment-form').addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target, err = $('#payment-error'), btn = f.querySelector('.modal-foot .btn.primary'); err.textContent = '';
  if (btn?.disabled) return;
  if (btn) btn.disabled = true; // chống bấm hai lần ghi trùng phiếu thu
  try {
    // Mã theo nội dung (request-keys.js): mạng rớt sau khi đã lưu, đóng hộp mở lại nhập y hệt → không ghi thu lần hai.
    const content = { orderId: sales.order.id, amount: parseNum(f.amount.value), paidAt: f.paidAt.value, method: f.method.value, reference: f.reference.value, ...(f.method.value==='other'?{note:f.note.value.trim()}:{}) };
    if(content.note!==undefined&&content.note.length<10){err.textContent='Ghi rõ lý do thu hình thức "Khác" (ít nhất 10 ký tự).';return;}
    const result=await sendOnce('payment', content, key => api('/payments', 'POST', { key, confirmed:f.confirmed.checked, ...content }));
    $('#payment-dialog').close(); toast(result?.status==='held'?'Đã ghi nhận tiền mặt nhân viên còn giữ; chờ Manager xác nhận.':'Đã ghi nhận thanh toán.'); openOrder(sales.order.id);
  } catch (ex) { err.textContent = ex.message; } finally { if (btn) btn.disabled = false; }
});
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-void-payment]'); if (!b) return;
  const li = b.closest('li'); if (li.querySelector('.void-form')) return;
  const f = document.createElement('form'); f.className = 'void-form';
  f.innerHTML = '<input name="reason" required minlength="3" placeholder="Lý do huỷ, VD: ghi nhầm số tiền" aria-label="Lý do huỷ phiếu thu"><button class="btn small danger-outline">Huỷ phiếu thu</button><button type="button" class="btn ghost small" data-void-cancel>Thôi</button><small class="danger-text" role="alert"></small>';
  li.append(f); f.reason.focus();
  f.querySelector('[data-void-cancel]').addEventListener('click', () => f.remove());
  f.addEventListener('submit', async ev => {
    ev.preventDefault(); const ok = f.querySelector('.danger-outline'); ok.disabled = true;
    const id=sales.order.id,session=token,route=location.hash;
    try { const result=await api(`/payments/${encodeURIComponent(b.dataset.voidPayment)}/void`, 'POST', { reason: f.reason.value, returnDetail:true }); if(session!==token||route!==location.hash)return;toast('Đã huỷ phiếu thu.'); openOrder(id,result.detail); }
    catch (ex) { f.querySelector('small').textContent = ex.message; ok.disabled = false; }
  });
});
// ----- Thanh nút báo giá như web cũ: Sinh HĐKT · Tạo đơn hàng · Tải báo giá · Lưu · Duyệt · Xoá
/** Lý do chưa dùng được các nút cần báo giá đã duyệt (null = dùng được). */
function approvalBlock() {
  if (isSaleEditor()) { const problem = saleDesignProblem({template: 'sale', rows: editor.rows}); if (problem) return problem; }
  if (!editor.id) return 'Lưu báo giá trước.';
  if (editor.dirty) return 'Lưu thay đổi trước.';
  if (editor.approval?.status === 'draft') return 'Báo giá còn nháp – bấm "Gửi duyệt" để Manager duyệt.';
  if (editor.approval?.status !== 'approved') return 'Báo giá đang đợi Manager duyệt.';
  return null;
}
const quoteEditUi=bindQuoteEditRequests({button:$('#request-quote-edit'),api,
 getContext:()=>({id:editor.id,revision:editor.revision,approved:editor.approval?.status==='approved',manager:isManager(),canRequest:state.user?.role==='employee'&&editor.approval?.canEdit!==false,editRequest:editor.approval?.editRequest}),
 reload:async id=>{if(location.hash.split('?')[0]==='#/quotes/'+id)await openEditor(id);},
});
// Điện thoại (bước 4): báo giá đã lưu mở ở trang xem chỉ đọc; dữ liệu lấy từ báo giá form vừa tải, không gọi thêm API.
function quoteViewModel() {
  if (!editor.id || editor.loading || editor.dirty) return null;
  const doc = currentDoc(), t = displayTotals(doc, totals);
  return { id: editor.id, revision: editor.revision, approval: editor.approval?.status || 'pending', customer: field('customer').value, contact: field('contact').value, phone: field('phone').value, date: field('date').value, total: t.total, tax: t.tax,
    rows: editor.rows.map(r => { const price = after(r, doc); return { name: r.name || '', sku: r.sku || '', qty: Number(r.qty) || 0, unit: r.unit || '', price, amount: lineAmount(r, doc) }; }) };
}
const quoteView = installQuoteView({ form: qf, model: quoteViewModel });
const orderView = installOrderView({ view: $('#view-order') });
installQuoteForm({ form: qf, parse: parseNum, format: v => fmtNum(v, NUM_FIELDS.qty) });
function updateQuoteActions() {
  qf.dispatchEvent?.(new Event('crm-quote-actions')); // trang xem báo giá trên điện thoại vẽ lại theo nút mới
  const saved = !!editor.id, approved = editor.approval?.status === 'approved', mgr = isManager(), block = approvalBlock();
  const readOnly = saved && editor.approval?.canEdit === false; // xem được, không sửa được (máy chủ cũng chặn)
  const locked = (saved && approved && !mgr && !editor.approval?.editRequest?.canEditApproved) || readOnly;
  quoteEditUi.render();
  for (const el of qf.querySelectorAll('.editor-grid input, .editor-grid select, .editor-grid textarea, .editor-grid button, .card input, .card select, .card textarea, .card button')) {
    if (locked && !el.disabled) { el.dataset.approvalLock = '1'; el.disabled = true; }
    else if (!locked && el.dataset.approvalLock) { delete el.dataset.approvalLock; el.disabled = false; }
  }
  renderQuoteVat();
  $('#save-quote').disabled = $('#save-quote-m').disabled = saving || locked;
  $('#bulk-discount').disabled=locked||editor.loading||qf.inert||!editor.rows.some(discountProduct);
  const pill = $('#editor-approval');
  const draft = editor.approval?.status === 'draft';
  pill.hidden = !saved; pill.className = 'pill ' + (approved ? 'ok' : draft ? '' : 'warn');
  pill.textContent = approved ? 'Đã duyệt' : draft ? 'Nháp' : 'Chờ duyệt';
  pill.title = approved && editor.approval.by ? `Duyệt bởi ${editor.approval.by}${editor.approval.at ? ' lúc ' + new Date(editor.approval.at).toLocaleString('vi-VN') : ''}` : approved ? '' : 'Manager cần duyệt trước khi tải file, tạo đơn hàng, sinh HĐKT.';
  {
    const b = $('#quote-make'), linked = editor.document;
    b.hidden = !saved;
    b.textContent = linked ? 'Xem Đơn hàng / HĐKT' : editor.documentLoading ? 'Đang kiểm tra Đơn hàng / HĐKT…'
      : editor.documentError ? 'Kiểm tra Đơn hàng / HĐKT' : 'Sinh Đơn hàng / HĐKT';
    b.disabled = !!editor.documentLoading || (!linked && !editor.documentError && !!block);
    b.title = linked ? 'Xem ' + (linked.contractNo || linked.orderNo) : editor.documentError ? 'Thử kiểm tra lại hồ sơ đã tạo'
      : block || 'Chọn tạo Đơn hàng (khách có HĐ nguyên tắc) hoặc HĐKT';
  }
  const capture = $('#quote-capture'); capture.disabled = !!saleDesignProblem({template: editor.base?.template, rows: editor.rows}); capture.title = 'Chụp nội dung đang nhập, không cần lưu hoặc duyệt báo giá';
  const dl = $('#quote-download'); dl.disabled = !!block; dl.title = block || ''; if (block) closeDownloadMenu();
  if (typeof drawQuoteHold === 'function' && $('#quote-hold')) drawQuoteHold();
  // Manager duyệt mọi báo giá; nhân viên phụ trách xác nhận báo giá khách gửi từ trang khách hàng.
  const canApprove = mgr || !!editor.approval?.canApprove;
  const ap = $('#approve-quote'); ap.hidden = !canApprove || !saved; ap.disabled = approved || !!saleDesignProblem({template: editor.base?.template, rows: editor.rows}); ap.textContent = approved ? 'Đã duyệt' : editor.approval?.fromCustomer ? 'Xác nhận báo giá khách' : 'Duyệt';
  // Báo giá nhân viên gửi duyệt: người duyệt trả lại kèm lý do (về nháp để sửa).
  $('#reject-quote').hidden = !canApprove || !saved || editor.approval?.status !== 'pending' || !!editor.approval?.fromCustomer;
  // Nhân viên xoá được báo giá chưa duyệt của mình; "Gửi duyệt" chỉ hiện với báo giá nháp (Manager duyệt thẳng).
  $('#delete-quote').hidden = !saved || (!mgr && approved) || readOnly;
  // Nhân viên luôn thấy nút: nháp → "Gửi duyệt"; đã gửi (chờ duyệt) → "Đã gửi duyệt" (khoá). Báo giá khách gửi thì dùng nút xác nhận.
  $('#save-quote-m').textContent=isSaleEditor()&&saleDesignProblem(collectQuote())?'Lưu nháp':editor.approval?.status==='approved'?'Lưu thay đổi':editor.approval?.status==='pending'?'Lưu báo giá':'Lưu & gửi duyệt';
  const sb = $('#submit-quote');
  sb.hidden = !saved || mgr || approved || !!editor.approval?.fromCustomer || readOnly;
  sb.disabled = saving || !draft || !!saleDesignProblem({template: editor.base?.template, rows: editor.rows}); sb.textContent = draft ? 'Gửi duyệt' : 'Đã gửi duyệt';
  sb.title = draft ? 'Gửi báo giá cho Manager duyệt' : 'Báo giá đã gửi, đang chờ Manager duyệt';
  $('#quote-history').hidden = !mgr || !saved;
}
function closeDownloadMenu() { $('#download-menu').hidden = true; $('#quote-download').setAttribute('aria-expanded', 'false'); }
$('#quote-capture').addEventListener('click', async () => {
  const problem=saleDesignProblem(collectQuote());if(problem)return toast(problem,'err');
  if (!window.matchMedia('(max-width: 850px)').matches) return;
  try { await openMobileQuoteCapture({doc:collectQuote()}); }
  catch (ex) { toast(ex.message, 'err'); }
});
function printLayout({type,template},format) {
  return isManager() ? readTemplate(state.user.id,type,format,template) : null;
}
$('#edit-quote-print').addEventListener('click',()=>{
  if(!isManager() || approvalBlock())return;
  const {type,id:quoteId}=editor, template=editor.base?.template, id=state.user.id, session=token, data=collectQuote();
  if(!data.rows.length)return toast('Chưa có sản phẩm để xem mẫu in.','err');
  if(!checkExportBank(data))return;
  const render=createQuotePreview({data,quickHtml:quickQuoteHtml,saleData:withSaleSuggestions,loadTools:loadPdfTools,loadFonts:loadTemplateFonts,
    loadImages:loadQuoteImages,loadDisplayImage,loadBanner:()=>loadCanvasImage(data.type === 'VIGIFTS' ? 'vigifts-letterhead.png' : 'hrc-letterhead.jpg')});
  const onExport=(format,hide)=>format==='quick'?$('#print-quote').click():format==='sale'?downloadSaleQuote('pdf'):downloadQuotePdf(hide);
  editTemplate({id,type,template,toast,render,onExport,current:()=>isManager() && token===session && state.user.id===id &&
    editor.id===quoteId && editor.type===type && editor.base?.template===template && !approvalBlock()});
});
$('#quote-download').addEventListener('click', e => {
  $('#edit-quote-print').hidden=!isManager();
  e.stopPropagation();
  const block = approvalBlock(); if (block) return toast(block, 'err');
  $('#pdf-quote-nock').hidden = editor.type === 'VIGIFTS'; // mẫu VIGIFTS không có cột CK
  const open = $('#download-menu').hidden; $('#download-menu').hidden = !open; $('#quote-download').setAttribute('aria-expanded', String(open));
});
document.addEventListener('click', e => { if (!e.target.closest('.menu-wrap')) closeDownloadMenu(); });
$('#download-menu').addEventListener('click', () => closeDownloadMenu());
/** Đơn của báo giá đang mở: có đơn đang hiệu lực thì dùng, chưa có thì tạo. */
/**
 * Tạo đơn cho báo giá: mở form nhập thông tin trước, sau đó chỉ kiểm Sapo nếu chọn có đẩy.
 * HĐKT dùng form riêng. Báo giá đã có đơn → mở đơn đó. Trả id đơn, null khi huỷ.
 */
async function productionTransfer(path,file){
 const session=token,res=await fetch(API+path,{method:file?'PUT':'GET',headers:{authorization:'Bearer '+session,...(file?{'content-type':'application/octet-stream'}:{})},body:file,cache:'no-store',redirect:'error'});
 if(session!==token)throw Error('Tài khoản đã thay đổi.');
 if(!res.ok){const d=await res.json().catch(()=>({}));throw Error(d.error||'Chưa xác minh được file Drive. Giữ file và thử lại.');}
 return file?res.json():res.blob();
}
const productionForm=opts=>{const session=token;return createProductionFiles({api,transfer:productionTransfer,esc,...opts,isCurrent:()=>session===token&&opts.isCurrent()});};
var orderCreateUi = null;
const orderCreate = () => orderCreateUi ||= initOrderCreate({ api, $, todayIso, confirmBox, canSubmitForApproval: () => !isManager(), createProductionFiles:productionForm, createSourcing:opts=>initQuoteSourcing({api,confirmBox,...opts}), chooseSapo: (ref, opts) => sapoPush().choose(ref, opts) });
async function handoffCreatedDocument(orderId,documentNo){const session=token;try{await openSaleAdminHandoff({api,orderId,documentNo,created:true,isCurrent:()=>token===session});}catch(ex){if(token===session)toast('Chứng từ đã tạo. Mở Sale Admin xử lý trên hồ sơ để giao sau.','err');}}
/** Sinh đơn / lập HĐKT xong (nút "… & gửi duyệt"): mở ngay phần gửi duyệt. Bỏ ngang thì chứng từ vẫn là nháp, gửi sau như cũ. */
async function submitCreatedDocument(orderId, label, deliveryEntered) {
  try {
    if (await requestOrderApproval({ id: orderId, api, verifyBox, esc, deliveryEntered })) toast(`Đã gửi Manager duyệt ${label.trim()}.`);
    else toast(`Đã lưu ${label.trim()} ở dạng nháp – mở lại để gửi duyệt khi đủ thông tin.`);
  } catch (ex) { toast(`Đã lưu ${label.trim()} nhưng chưa gửi duyệt được: ${ex.message || 'lỗi không rõ'}. Mở lại để gửi duyệt.`, 'err'); }
}
async function createOrderForQuote(quoteId, quoteNo, debtWarningAccepted = false) {
  let existed = null;
  const post = async (fields, loc, push) => {
    try { return await api('/orders', 'POST', { quoteId, ...fields, debtWarningAccepted, ...(loc ? { sapoLocationId: loc } : {}), pushSapo: push === true }); }
    catch (ex) {
      if (ex.code !== 'ORDER_EXISTS' || fields.saleChoiceOnly) throw ex;
      const found = (await api('/orders?q=' + encodeURIComponent(quoteNo))).orders.find(o => o.quoteId === quoteId && o.status !== 'cancelled');
      if (!found) throw ex; // báo giá đã lập HĐKT: báo lỗi rõ ("Báo giá này đã có HĐKT …"), không mở đơn
      existed = found; return { id: found.id };
    }
  };
  const r = await orderCreate().choose({ quoteId, quoteNo }, post);
  if (!r) return null;
  if (existed) toast('Báo giá này đã có đơn hàng – mở đơn đó.');
  else { toast('Đã sinh đơn đặt hàng.'); sapoToast(r.sapo); if (r.submitNow) await submitCreatedDocument(r.id, 'đơn ' + (r.orderNo || ''), true); await handoffCreatedDocument(r.id,r.orderNo||quoteNo); }
  if (typeof refreshQuoteHold === 'function' && typeof editor !== 'undefined' && editor.id) { refreshQuoteHold(editor.id); loadHolds(true); } // lập đơn từ báo giá → tự bỏ treo
  return r.id;
}
// Kiểm tồn cả báo giá (giống trang Khách hỏi tồn): tồn khả dụng, tồn NCC, hàng chờ về so với số lượng báo giá.
$('#quote-purchase').addEventListener('click', () => {
  if (!editor.id || editor.dirty) { toast('Lưu báo giá trước khi đặt hàng NCC.', 'err'); return; }
  go('#/purchases/new?type=quote&id=' + encodeURIComponent(editor.id));
});
$('#quote-stock').addEventListener('click', async () => {
  const d = collectQuote(), need = new Map();
  for (const r of d.rows) { const sku = quoteStockSku(r); if (!sku || !(Number(r.qty) > 0)) continue; const x = need.get(sku) || { sku, name: r.name, unit: r.unit, qty: 0 }; x.qty += Number(r.qty); need.set(sku, x); }
  if (!need.size) return toast('Báo giá chưa có sản phẩm để kiểm tồn.', 'err');
  $('#stock-check-title').textContent = `${d.quoteNo || 'Báo giá'}${d.customer ? ' · ' + d.customer : ''}`;
  $('#stock-check-body').innerHTML = '<p class="muted">Đang kiểm tồn…</p>'; $('#stock-check-note').textContent = ''; $('#stock-check-dialog').showModal();
  try {
    const skus = [...new Set([...need.values()].map(x => x.sku).filter(Boolean))], stock = new Map(), me = editor.id || '';
    const holdsReady = await loadHolds(true);
    for (let i = 0; i < skus.length; i += 200) { const r = await api('/products?skus=' + encodeURIComponent(skus.slice(i, i + 200).join(','))); applyCatalogMeta(r); for (const p of r.products) stock.set(p.sku, p); }
    let short = 0;
    // Luôn hiển thị tổng giữ, gồm cả phần của báo giá đang kiểm; khả dụng vẫn loại phần giữ của chứng từ khác.
    const anyLock = [...need.values()].some(i => i.sku && hasSupplierStock(stock.get(i.sku)));
    const rows = [...need.values()].map(i => {
      // Khả dụng cho báo giá này = tồn kho − phần báo giá KHÁC đang treo (phần chính báo giá này giữ vẫn tính là của mình).
      const p = i.sku ? stock.get(i.sku) : null, av = p && holdsReady ? availableStock(p, me) : null, miss = av === null ? null : Math.max(0, i.qty - av);
      const mine = i.sku && holdsReady ? (state.holds.get(i.sku) || []).filter(h => h.quoteId === me).reduce((t, h) => t + h.qty, 0) : 0;
      if (miss) short++;
      return `<tr data-stock-result="${miss === null ? 'unknown' : miss ? 'missing' : 'enough'}"><td><span class="stock-check-name" title="${esc(i.name)}">${esc(i.name)}</span><small>${esc(i.sku || 'Chưa có mã hàng')}${i.unit ? ' · ' + esc(i.unit) : ''}${mine ? ` · <b>báo giá này đang giữ ${fmtNum(mine)}</b>` : ''}</small></td><td class="right">${fmtNum(i.qty)}</td>
        <td class="right" data-stock-extra>${p ? fmtNum(stockTotal(p)) : '—'}</td><td class="right" data-stock-extra>${holdsReady ? heldQty(i.sku) > 0 ? heldCell(i.sku) : '0' : 'Chưa tải được'}</td>
        <td class="right ${miss ? 'danger-text' : ''}">${av === null ? '—' : fmtNum(av)}</td>
        ${anyLock ? `<td class="right" data-stock-extra>${p && hasSupplierStock(p) ? stockText(kindStock(p, 'supplier')) : ''}</td>` : ''}<td class="right" data-stock-extra>${p ? incomingCell(p) : '—'}</td>
        <td class="right">${miss === null ? '<span class="muted">Không có số liệu</span>' : miss ? `<span class="pill danger">Thiếu ${fmtNum(miss)}</span>` : '<span class="pill ok">Đủ</span>'}</td></tr>`;
    });
    $('#stock-check-body').innerHTML = `<div class="table-wrap" tabindex="0" aria-label="Bảng kiểm tồn báo giá, cuộn ngang để xem đầy đủ các cột"><table id="stock-check-table" class="data-table stock-check-table"><thead><tr><th>Sản phẩm</th><th class="right">Cần</th><th class="right" data-stock-extra>Tồn kho</th><th class="right" data-stock-extra>Hàng đang giữ</th><th class="right stock-check-available">Khả dụng</th>${anyLock ? '<th class="right" data-stock-extra>Kho NCC</th>' : ''}<th class="right" data-stock-extra>Hàng chờ về</th><th class="right">Kết quả</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
    bindStockCheckFilter($('#stock-check-body'));
    $('#stock-check-note').textContent = (!holdsReady ? 'Chưa tải được hàng đang giữ; chưa thể kết luận đủ hàng. Đóng và kiểm tồn lại.' : short ? `${short} sản phẩm không đủ tồn khả dụng – xem tồn NCC / hàng chờ về.` : 'Các sản phẩm có số liệu đều đủ tồn khả dụng.')
      + ' Hàng đang giữ gồm báo giá, đơn hàng và HĐKT; phần báo giá này đang giữ vẫn dùng được cho chính báo giá này.';
  } catch (e) { $('#stock-check-body').innerHTML = `<p class="error">${esc(e.message)}</p>`; }
});
/** Hộp chọn luồng: 'order' (khách đã có HĐ nguyên tắc) hoặc 'contract' (lập HĐKT); null = huỷ. */
function chooseFlow(label) {
  const dlg = $('#flow-dialog'); $('#flow-quote').textContent = label || 'Báo giá';
  return new Promise(resolve => {
    let picked = null;
    dlg.onclick = e => { const b = e.target.closest('[data-flow]'); if (b) { picked = b.dataset.flow; dlg.close(); } };
    dlg.onclose = () => { dlg.onclick = dlg.onclose = null; resolve(picked); };
    dlg.showModal();
  });
}
/**
 * Sinh chứng từ từ báo giá theo luồng đã chọn – 2 luồng ĐỘC LẬP:
 *  - 'order': sinh đơn hàng (+ đơn Sapo) rồi mở đơn;
 *  - 'contract': mở hộp lập HĐKT ngay (không sinh đơn hàng) → lập xong mở trang HĐKT.
 * `q`: { quoteId, quoteNo, quoteType, customer, address }. Trả true khi đã sinh / đã mở hộp lập HĐKT.
 */
async function makeFromQuote(flow, q, done) {
  const review = await (q.preflight || api('/quotes/' + encodeURIComponent(q.quoteId) + '/approval-preflight'));
  if (review.vatPaymentReview) {
    const {total,deposit}=review.vatPaymentReview;
    const preview=deposit==null?'Chưa có tỷ lệ cọc xác định.':'Cọc '+money(deposit)+', còn lại '+money(total-deposit)+'.';
    if (!confirm('Tổng sau đổi VAT '+money(total)+'. '+preview+' Ghi chú riêng có thể còn số cũ. Anh/chị đã đối chiếu số tiền và cập nhật điều khoản thanh toán chưa? Chọn Hủy để kiểm tra lại.')) return false;
  }
  const debtWarningAccepted=review.debt.total > 0 ? await confirmApprovalDebt(review,flow==='contract'?'Vẫn tạo HĐKT':'Vẫn tạo đơn') : false;
  if(review.debt.total > 0 && !debtWarningAccepted)return false;
  if (flow === 'contract') { openContractForm({ ...q, done, debtWarningAccepted }); return true; }
  const id = await createOrderForQuote(q.quoteId, q.quoteNo, debtWarningAccepted);
  if (!id) return false;
  done?.(); go('#/orders/' + id);
  return true;
}
/** Giữ hàng của báo giá đang mở (GET /quotes/:id/hold): hạn, các mã đang treo, quyền giữ / bỏ giữ / gia hạn. */
async function refreshQuoteHold(id) {
  editor.hold = null; editor.holdError = ''; drawQuoteHold();
  if (!id) return;
  try { const h = await api('/quotes/' + encodeURIComponent(id) + '/hold'); if (editor.id === id) { editor.hold = h; drawQuoteHold(); } }
  catch (ex) { if (editor.id === id) { editor.holdError = ex.message || 'Chưa đọc được trạng thái giữ hàng.'; drawQuoteHold(); } } // vẫn hiện nút – bấm sẽ báo lỗi rõ
}
function drawQuoteHold() {
  const h = editor.hold, pill = $('#editor-hold'), btn = $('#quote-hold'), ext = $('#quote-hold-extend');
  const active = !!h?.holds?.length, d = active ? new Date(h.expiresAt) : null, p2 = n => String(n).padStart(2, '0'), until = d ? `${p2(d.getDate())}/${p2(d.getMonth() + 1)} ${p2(d.getHours())}:${p2(d.getMinutes())}` : '';
  pill.hidden = !active; pill.textContent = active ? `Đang giữ hàng đến ${until}` : '';
  pill.title = active ? h.holds.map(x => `${x.sku} – ${x.name}: ${fmtNum(x.qty)}`).join('\n') + (h.by ? `\nNgười giữ: ${h.by}` : '') : '';
  btn.hidden = !editor.id; ext.hidden = !h?.canExtend;
  if (!h) { btn.textContent = 'Giữ hàng 5 ngày'; btn.disabled = false; btn.title = editor.holdError || 'Treo tồn kho cho báo giá này 5 ngày'; return; }
  btn.textContent = active ? 'Bỏ giữ hàng' : `Giữ hàng ${h.days || 5} ngày`;
  const block = active ? '' : editor.dirty ? 'Lưu thay đổi trước.' : !h.canHold ? (h.ordered ? 'Báo giá đã lập đơn / HĐKT – hàng do đơn giữ đến khi giao xong hoặc huỷ.' : 'Chỉ giữ hàng cho báo giá đã duyệt.') : '';
  btn.disabled = !!block; btn.title = block || (active ? 'Bỏ treo tồn kho cho báo giá này' : 'Treo tồn kho thật cho báo giá này 5 ngày; báo giá khác thấy khả dụng giảm tương ứng');
}
$('#quote-hold').addEventListener('click', async e => {
  const id = editor.id, h = editor.hold; if (!id) return;
  const active = !!h?.holds?.length;
  if (active && !await confirmBox('Bỏ giữ hàng cho báo giá này? Tồn sẽ trả lại khả dụng cho báo giá khác.', { title: 'Bỏ giữ hàng', ok: 'Bỏ giữ' })) return;
  e.target.disabled = true;
  try {
    if (active) { editor.hold = await api(`/quotes/${encodeURIComponent(id)}/hold/release`, 'POST', {}); toast('Đã bỏ giữ hàng.'); }
    else {
      const r = await api(`/quotes/${encodeURIComponent(id)}/hold`, 'POST', {}); editor.hold = r;
      const short = r.short || [];
      if (short.length) await confirmBox(`Đã giữ ${r.held.length} mã đến ${new Date(r.expiresAt).toLocaleString('vi-VN')}. Không đủ tồn khả dụng cho: ` + short.map(x => `${x.sku} (cần ${fmtNum(x.need)}, giữ được ${fmtNum(x.qty)})`).join('; ') + '.', { title: 'Giữ hàng một phần', ok: 'Đã hiểu' });
      else toast(`Đã giữ hàng ${r.days || 5} ngày cho ${r.held.length} mã.`);
    }
    loadHolds(true);
  } catch (ex) { toast(ex.message, 'err'); }
  finally { drawQuoteHold(); }
});
$('#quote-hold-extend').addEventListener('click', async e => {
  const id = editor.id; if (!id) return;
  e.target.disabled = true;
  try { editor.hold = await api(`/quotes/${encodeURIComponent(id)}/hold/extend`, 'POST', {}); toast('Đã gia hạn giữ hàng thêm 5 ngày.'); loadHolds(true); }
  catch (ex) { toast(ex.message, 'err'); } finally { e.target.disabled = false; drawQuoteHold(); }
});
/** Đọc lại khi mở/lưu báo giá và trước khi sinh, tránh dùng liên kết cũ hoặc sinh trùng. */
function refreshQuoteDocument(id) {
  const request = editor.documentRequest = (editor.documentRequest || 0) + 1;
  return editor.documentPromise = loadQuoteDocument(id, request);
}
async function loadQuoteDocument(id, request) {
  editor.document = null; editor.documentError = false; editor.documentLoading = !!id;
  if (!id) return null;
  updateQuoteActions();
  try {
    const { order } = await api('/orders/by-quote/' + encodeURIComponent(id));
    if (order !== null && !order?.id) throw Error('Dữ liệu liên kết không hợp lệ.');
    if (editor.id !== id) return undefined;
    // Trang vừa tự tải lại báo giá (sau khi duyệt / lưu / có dữ liệu mới) và gửi lượt kiểm tra mới: chờ lượt mới nhất thay vì
    // trả "bỏ qua" – trước đây cú bấm "Sinh Đơn hàng / HĐKT" rơi vào lúc này bị nuốt im lặng, phải bấm lại 2–3 lần.
    if (editor.documentRequest !== request) return editor.documentPromise;
    editor.document = order;
    return order;
  } catch (ex) {
    if (editor.id !== id) return undefined;
    if (editor.documentRequest !== request) return editor.documentPromise;
    editor.documentError = true;
    return null;
  } finally {
    if (editor.id === id && editor.documentRequest === request) {
      editor.documentLoading = false; updateQuoteActions();
    }
  }
}
$('#quote-make').dataset.noBusy = ''; // tự quản lý trạng thái bận (busy-buttons.js không mở khoá nút giữa chừng)
$('#quote-make').addEventListener('click', async () => {
  const id = editor.id; if (!id) return toast('Lưu báo giá trước.', 'err');
  // Kiểm tra công nợ khách (cần cho cả 2 luồng) chạy song song với kiểm tra đơn đã có – bớt một lượt chờ sau khi chọn luồng.
  const preflight = api('/quotes/' + encodeURIComponent(id) + '/approval-preflight'); preflight.catch(() => {});
  const linked = await refreshQuoteDocument(id);
  if (editor.id !== id || linked === undefined) return;
  if (editor.documentError) return toast('Chưa kiểm tra được Đơn hàng / HĐKT. Vui lòng thử lại.', 'err');
  if (linked) return go('#/' + (linked.contractNo ? 'contracts/' : 'orders/') + encodeURIComponent(linked.id));
  const block = approvalBlock(); if (block) return toast(block, 'err');
  const flow = await chooseFlow(`${field('quoteNo').value} · ${field('customer').value || ''}`); if (!flow || editor.id !== id) return;
  // Từ lúc chọn luồng tới khi form mở: nút báo đang mở (trước đây màn hình đứng im ~1 giây, người dùng bấm lại).
  const btn = $('#quote-make'); btn.disabled = true; btn.textContent = 'Đang mở form…'; btn.classList.add('is-busy'); btn.setAttribute('aria-busy', 'true');
  try { await makeFromQuote(flow, { quoteId: editor.id, quoteNo: field('quoteNo').value, quoteType: editor.type, customer: field('customer').value, address: field('customerAddress').value, preflight }); }
  catch (ex) { toast(ex.message, 'err'); } finally { btn.classList.remove('is-busy'); btn.removeAttribute('aria-busy'); updateQuoteActions(); }
});

// ＋ ở trang Đơn hàng / HĐKT: chọn một báo giá đã duyệt (chưa có đơn) → tạo đơn / lập HĐKT.
let quotePickFlow = 'order';
async function drawQuotePick() {
  const box = $('#quote-pick-list'); box.innerHTML = '<li class="muted">Đang tải…</li>';
  try {
    const { quotes } = await api('/order-quote-candidates?q=' + encodeURIComponent($('#quote-pick-search').value));
    box.innerHTML = quotes.length ? quotes.map(q => `<li><button type="button" data-pick-quote="${esc(q.id)}" data-pick-type="${esc(q.quoteType)}"><b>${esc(q.quoteNo)}</b><span>${esc(q.customer)}</span><small>${esc(q.quoteType)}${q.quoteDate ? ' · ' + fmtDate(q.quoteDate) : ''}</small></button></li>`).join('')
      : '<li class="muted">Không có báo giá đã duyệt nào chưa có đơn.</li>';
  } catch (e) { box.innerHTML = `<li class="error">${esc(e.message)}</li>`; }
}
function openQuotePick(flow) {
  quotePickFlow = flow; $('#quote-pick-title').textContent = flow === 'contract' ? 'Lập HĐKT từ báo giá' : 'Tạo đơn hàng từ báo giá';
  $('#quote-pick-search').value = ''; $('#quote-pick-dialog').showModal(); drawQuotePick();
}
$('#orders-new').addEventListener('click', () => openQuotePick('order'));
$('#contracts-new').addEventListener('click', () => openQuotePick('contract'));
$('#quote-pick-search').addEventListener('input', debounce(drawQuotePick));
$('#quote-pick-list').addEventListener('click', async e => {
  const b = e.target.closest('[data-pick-quote]'); if (!b) return;
  b.disabled = true;
  const q = { quoteId: b.dataset.pickQuote, quoteNo: b.querySelector('b')?.textContent || '', quoteType: b.dataset.pickType || '', customer: b.querySelector('span')?.textContent || '' };
  try {
    if (quotePickFlow === 'contract') { $('#quote-pick-dialog').close(); await makeFromQuote('contract', q); }
    else if (await makeFromQuote('order', q)) $('#quote-pick-dialog').close(); else b.disabled = false;
  }
  catch (ex) { toast(ex.message, 'err'); b.disabled = false; }
});
$('#approve-quote').addEventListener('click', async () => {
  if (!(isManager() || editor.approval?.canApprove) || !editor.id) return;
  const btn = $('#approve-quote'), targetId = editor.id; btn.disabled = true;
  try {
    const preflight = await api('/quotes/' + encodeURIComponent(targetId) + '/approval-preflight');
    if(editor.id!==targetId)return;
    if (!isManager() && !preflight.purchaseCostsReady) { toast(isSaleEditor()?'Vui lòng nhờ Manager bổ sung giá nhập và thông tin NCC trước khi duyệt báo giá Sale.':'Vui lòng nhờ Manager cập nhật giá mua trước khi duyệt báo giá.', 'err'); return; }
    const needPurchase = isManager() && editor.rows.some(r=>missingPurchaseCost(r)||(isSaleEditor()&&!String(r.supplierInfo||'').trim()));
    if (needPurchase && !await refreshPurchaseCosts({onlyMissing:true,approval:true})) return;
    if(editor.id!==targetId)return;
    // Manager nhập luôn chi phí in mua vào lúc duyệt báo giá → duyệt đơn / HĐKT không phải tìm lại.
    const printTargets = isManager() ? printingCostRows({type:editor.type,rows:editor.rows,printing:editor.base?.printing}) : [];
    if (printTargets.length) {
      const edits = await reviewQuotePrinting({type:editor.type,rows:editor.rows,targets:printTargets,verifyBox,esc,money});
      if (!edits || editor.id!==targetId) return;
      for (const e of edits) editor.rows[e.index].printing = e.printing;
      if (edits.length) { markDirty(); if (editor.showProfit) renderProfit(); }
    } else if (!needPurchase && !await confirmBox('Duyệt báo giá này?', {title:'Duyệt báo giá',ok:'Duyệt báo giá'})) return;
    if(editor.id!==targetId)return;
    if (editor.dirty) { await saveQuote(); if (editor.dirty) return; }
    if(editor.id!==targetId)return;
    const r = await api('/quotes/' + encodeURIComponent(targetId) + '/approve', 'POST', { revision: editor.revision });
    if(editor.id!==targetId)return;
    editor.approval = { ...editor.approval, status: 'approved', at: r.approvedAt, by: r.approvedByName };
    toast('Đã duyệt báo giá. Có thể tải file, tạo đơn hàng, sinh HĐKT.'); loadQuotes(); refreshQuoteHold(editor.id);
  } catch (ex) { toast(ex.message, 'err'); }
  finally { updateQuoteActions(); }
});
$('#reject-quote').addEventListener('click', async () => {
  if (!(isManager() || editor.approval?.canApprove) || !editor.id || editor.approval?.status !== 'pending') return;
  if (editor.dirty) return toast('Báo giá đang có thay đổi chưa lưu. Lưu hoặc tải lại trước khi trả lại.', 'err');
  const reason = await reasonBox({ title: 'Trả lại báo giá', text: `Báo giá ${field('quoteNo').value} về nháp; người lập nhận thông báo kèm lý do để sửa rồi gửi duyệt lại.`, placeholder: 'VD: giá ly sứ thấp hơn giá sàn, kiểm tra lại chiết khấu', ok: 'Trả lại' });
  if (!reason) return;
  try {
    await api('/quotes/' + encodeURIComponent(editor.id) + '/reject', 'POST', { revision: editor.revision, reason });
    editor.approval = { ...editor.approval, status: 'draft' };
    toast('Đã trả lại báo giá cho người lập.'); loadQuotes();
  } catch (ex) { toast(ex.message, 'err'); }
  finally { updateQuoteActions(); }
});
$('#delete-quote').addEventListener('click', async () => {
  if (!editor.id || (!isManager() && editor.approval?.status === 'approved')) return;
  if (!await confirmBox(`Xoá báo giá ${field('quoteNo').value} · ${field('customer').value || 'Chưa nhập khách hàng'} khỏi hệ thống? Thao tác này không thể hoàn tác.`, { title: 'Xoá báo giá', ok: 'Xoá báo giá', danger: true, typeToConfirm: field('quoteNo').value || 'XOA' })) return;
  try {
    await api('/quotes/' + encodeURIComponent(editor.id), 'DELETE', { revision: editor.revision });
    editor.dirty = false; editor.id = null; toast('Đã xoá báo giá.'); go('#/quotes'); loadQuotes();
  } catch (ex) { toast(ex.message, 'err'); }
});
$('#commission-form').addEventListener('submit',async e=>{
  e.preventDefault();
  const invalid=commissionRows().some(r=>!r.commission||!Number.isFinite(r.commission.value)||r.commission.value<0||r.commission.value>(r.commission.mode==='amount'?1e12:100));
  if(invalid)return toast('Nhập CK khách cho từng mã; không có CK thì nhập 0.','err');
  $('#commission-dialog').close();
  if(commissionSubmitting){commissionSubmitting=false;await submitQuoteForApproval(true);}
});
async function submitQuoteForApproval(confirmed=false) {
  const designProblem = saleDesignProblem(collectQuote()); if (designProblem) return toast(designProblem, 'err');
  if (!editor.id || editor.approval?.status !== 'draft') return;
  if(confirmed!==true){commissionSubmitting=true;renderCommission();$('#commission-form button.btn.primary').textContent='Xác nhận CK & gửi duyệt';$('#commission-dialog').showModal();return;}
  const btn = $('#submit-quote'); btn.disabled = true;
  try {
    if (editor.dirty) { await saveQuote(); if (editor.dirty) return; }
    await api('/quotes/' + encodeURIComponent(editor.id) + '/submit', 'POST', { revision: editor.revision });
    editor.approval = { ...editor.approval, status: 'pending' };
    toast('Đã gửi Manager duyệt báo giá.'); loadQuotes();
  } catch (ex) { toast(ex.message, 'err'); }
  finally { updateQuoteActions(); }
}
$('#submit-quote').addEventListener('click', submitQuoteForApproval);
// Excel theo mẫu web cũ (excel-export.js): ảnh sản phẩm + letterhead, 2 sheet báo giá và phí vận chuyển.
// excel-export.js (chép từ web cũ) gọi QuoteMath.totals và HrcPdf.amountInWords.
globalThis.QuoteMath = { ...(globalThis.QuoteMath || {}), totals:doc=>displayTotals(doc,totals), after, lineAmount, money2, manualLineDescription };
globalThis.HrcPdf = { ...(globalThis.HrcPdf || {}), amountInWords: n => moneyWords(n) };
function loadCanvasImage(src, timeoutMs = 15000) {
  return new Promise(resolve => {
    if (!src) return resolve(null);
    const img = new Image(); let done = false;
    const finish = v => { if (!done) { done = true; clearTimeout(t); resolve(v); } }, t = setTimeout(() => finish(null), timeoutMs);
    img.crossOrigin = 'anonymous'; img.referrerPolicy = 'no-referrer';
    img.onload = () => finish(img); img.onerror = () => finish(null); img.src = src;
  });
}
/**
 * Ảnh dòng báo giá cho PDF / Excel: link ngoài (Sapo CDN, link dán tay) thường không bật CORS nên trình duyệt không vẽ vào canvas được
 * → tải trực tiếp trước, không được thì nhờ máy chủ tải hộ (POST /images/fetch trả data URL). Mỗi link chỉ tải 1 lần mỗi lượt xuất file.
 */
function loadQuoteImages(rows) {
  const cache = new Map(), errors = [];
  /** Các link thử lần lượt: ảnh Google Drive (ảnh sản phẩm web cũ) đổi sang link ảnh thật (lh3, thumbnail) – link chia sẻ /file/d/… là trang HTML. */
  const sources = src => [...new Set([fallbackImage(src), displayImage(src), src].filter(Boolean))];
  const viaServer = url => api('/images/fetch', 'POST', { url }).then(r => loadCanvasImage(r.dataUrl), ex => { errors.push(ex.message); console.warn('Không tải được ảnh báo giá.'); return null; });
  const one = src => {
    if (!src) return Promise.resolve(null);
    if (!cache.has(src)) cache.set(src, (async () => {
      const list = sources(src);
      // Ảnh riêng tư web cũ: dùng phiên máy chủ chung, không phụ thuộc máy người tải đã đăng nhập web cũ hay chưa.
      if (/^https:\/\/baogia\.minhlongonline\.com\/api\/staff\/media-file\?key=/i.test(src)) return viaServer(src);
      for (const u of list) { const img = await loadCanvasImage(u, 8000); if (img) return img; }
      for (const u of list.filter(x => /^https?:\/\//i.test(x))) { const img = await viaServer(u); if (img) return img; }
      return null;
    })());
    return cache.get(src);
  };
  // `out.errors`: lý do máy chủ không tải được (hiện ở thông báo để biết ảnh nào lỗi vì sao).
  return (async () => { const out = []; for (let i = 0; i < rows.length; i += 6) out.push(...await Promise.all(rows.slice(i, i + 6).map(r => one(r.image)))); out.errors = errors; return out; })();
}
let excelBusy = false;
$('#excel-quote').addEventListener('click', async () => {
  const block = approvalBlock(); if (block) return toast(block, 'err');
  if (excelBusy) return;
  const d = collectQuote(); if (!d.rows.length) return toast('Chưa có sản phẩm để xuất Excel.', 'err');
  if (!globalThis.QuoteExcel?.downloadVerified) return toast('Chưa tải được bộ tạo Excel. Vui lòng tải lại trang.', 'err');
  if (!checkExportBank(d)) return;
  excelBusy = true;
  try {
    const verify = quoteExportGuard();
    await verify();
    toast('Đang tạo file Excel…');
    const images = await loadQuoteImages(d.rows);
    const banner = await loadCanvasImage(d.type === 'VIGIFTS' ? 'vigifts-letterhead.png' : 'hrc-letterhead.jpg');
    await QuoteExcel.downloadVerified(d, { images, banner }, verify);
    const missing = d.rows.filter((r, i) => r.image && !images[i]).length;
    toast('Đã tải file Excel gồm báo giá và phí vận chuyển' + (missing ? ` (${missing} ảnh không tải được nên để trống${images.errors[0] ? ': ' + images.errors[0] : ''})` : '') + '.', missing ? 'err' : undefined);
  } catch (ex) { console.error(ex); toast(ex?.message || 'Không thể tạo file Excel. Vui lòng thử lại.', 'err'); }
  finally { excelBusy = false; }
});
/** Thêm "Giá bán trung bình" cho bản Sale (xuất file và xem trước dùng chung). */
async function withSaleSuggestions(data) {
  const skus=[...new Set(data.rows.map(r=>r.sku).filter(Boolean))];
  const suggestions=await fetchSaleSuggestions(api,skus);
  const prices=new Map(suggestions.map(p=>[p.sku,p.average]));
  return {...data,rows:data.rows.map(r=>({...r,suggestedAverage:prices.get(r.sku)??null}))};
}
async function downloadSaleQuote(format) {
  const block=approvalBlock();if(block)return toast(block,'err');
  if(format==='pdf'?pdfBusy:excelBusy)return;
  let data=collectQuote();if(!data.rows.length)return toast('Chưa có sản phẩm để xuất báo giá Sale.','err');
  if (!checkExportBank(data)) return;
  const tab=format==='pdf'&&isIos()?window.open('about:blank','_blank'):null;
  if(tab)tab.document.body.textContent='Đang tạo PDF cho Sale…';
  if(format==='pdf')pdfBusy=true;else excelBusy=true;
  toast(`Đang tạo ${format==='pdf'?'PDF':'Excel'} cho Sale…`);
  try{
    const verify = quoteExportGuard();
    data = await verify();
    const problem=saleDesignProblem(data);if(problem)throw Error(problem);
    data=await withSaleSuggestions(data);
    if(format==='pdf')await loadPdfTools();
    const module=await import('./sale-quote-export.js'),options={images:module.canvasExportImages(await loadQuoteImages(data.rows))};
    if(format==='pdf'){const banner=await loadCanvasImage(data.type === 'VIGIFTS' ? 'vigifts-letterhead.png' : 'hrc-letterhead.jpg');if(!banner)throw Error('Chưa tải được tiêu đề báo giá. Tải lại trang rồi xuất PDF Sale.');options.layout=printLayout(data,'sale');options.banner=module.canvasExportImages([banner])[0];}
    const bytes=await (format==='pdf'?module.salePdfBytes(data,options):module.saleExcelBytes(data,options));
    await verify();
    const mime=format==='pdf'?'application/pdf':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    const url=URL.createObjectURL(new Blob([bytes],{type:mime}));
    if(tab&&!tab.closed)tab.location.href=url;
    else{
      const link=document.createElement('a');link.href=url;link.download='Sale-'+String(data.quoteNo||'Bao-gia').replace(/[\\/:*?"<>|]+/g,'-')+(format==='pdf'?'.pdf':'.xlsx');
      document.body.append(link);link.click();link.remove();
    }
    setTimeout(()=>URL.revokeObjectURL(url),60000);toast('Đã tạo báo giá Sale với 8 cột.');
  }catch(error){if(tab&&!tab.closed)tab.close();toast(error?.message||'Không thể xuất báo giá Sale.','err');}
  finally{if(format==='pdf')pdfBusy=false;else excelBusy=false;}
}
$('#pdf-quote-sale').addEventListener('click',()=>downloadSaleQuote('pdf'));
$('#excel-quote-sale').addEventListener('click',()=>downloadSaleQuote('excel'));

// Tin nhắn mới đến qua Web Push: cập nhật huy hiệu ngay (không chờ 20 giây).
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => { if (e.data?.type === 'bn-notification' && state.user) { if(e.data.note?.eventType==='pos_qr_display')return; chatView().refresh(); dataRefresh.request(); dataRefresh.tick(); } });




/**
 * Tự nhận bản giao diện mới: app mở sẵn (nhất là bản cài trên điện thoại) không tự tải lại nên vẫn chạy bản cũ.
 * Cứ 3 phút và mỗi lần quay lại app: đọc số phiên bản trong index.html trên máy chủ; khác bản đang chạy thì
 * tự tải lại khi không có báo giá đang sửa dở, còn đang sửa thì hiện thanh "Có bản mới – Tải lại".
 */
(() => {
  const running = $('#app-version')?.textContent?.trim();
  if (!running || running === '__BUILD__' || typeof fetch !== 'function') return;
  let shown = false;
  const busy = () => typeof editor !== 'undefined' && editor.dirty || !!document.querySelector('dialog[open]');
  async function check() {
    try {
      const html = await (await fetch('index.html', { cache: 'no-store' })).text();
      const latest = /id="app-version">([^<]+)</.exec(html)?.[1]?.trim();
      if (!latest || latest === '__BUILD__' || latest === running) return;
      if (!busy()) { location.reload(); return; }
      if (shown) return; shown = true;
      const bar = document.createElement('div'); bar.className = 'update-bar';
      bar.innerHTML = '<span>Đã có bản giao diện mới.</span><button type="button" class="btn primary small">Tải lại</button>';
      bar.querySelector('button').addEventListener('click', async () => { if (typeof editor === 'undefined' || !editor.dirty || await confirmBox('Báo giá đang có thay đổi chưa lưu. Vẫn tải lại?', { ok: 'Tải lại' })) location.reload(); });
      document.body.append(bar);
    } catch { /* mất mạng – lần sau kiểm tra lại */ }
  }
  setInterval(check, 180000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
})();

var custodyUi=null,custodyLoading=null;
function custodyView(){return custodyLoading ||= import('./product-custody.js').then(({initProductCustody})=>custodyUi=initProductCustody({api,root:$('#view-product-custody'),toast,compress:compressImage,identity:()=>token,userId:()=>state.user?.id}));}

// Trang chủ tải module khi mở; phần còn lại của CRM không phải tải giao diện này.
var homeUi = null, homeLoading = null, homeReminderUi = null, homeReminderLoading = null;
function openHomeReminder(){const who=state.user?.id;if(!who)return;return (homeReminderLoading ||= import('./home-reminder.js').then(({initHomeReminder})=>homeReminderUi=initHomeReminder({api,userId:()=>state.user?.id,toast,confirmBox,onCreated:()=>homeUi?.refresh()}))).then(ui=>{if(who===state.user?.id)return ui.open();}).catch(e=>toast(e.message,'err'));}
function openLookupQuote(items) {
  if (!can('page.quotes') || !items.length) return 'Bạn chưa có quyền lập báo giá.';
  const append = location.hash === '#/quotes/new';
  if (editor.loading || editor.pending || (append && (editor.id || qf.inert || $('#view-editor').hidden)))
    return 'Chờ báo giá tải xong rồi thử lại.';
  if (!append && editor.dirty) return 'Hãy lưu báo giá đang sửa trước khi tạo báo giá mới.';
  if (currentHash.startsWith('#/stocktake') && stocktakeUi?.hasDraft()) return 'Hãy xử lý bản kiểm kê đang nhập trước.';
  const rows = items.map(({product, policy})=>rowFromProduct(product,{lookupPolicy:policy,freshQuote:!append}));
  if (rows.some(row=>!row)) return 'Kiểm tra lại giá và thuế của sản phẩm đã chọn.';
  if (append) return addRowsToQuote(rows) ? '' : 'Báo giá tối đa 300 dòng.';
  editor.pending = newQuoteData({rows});
  go('#/quotes/new');
  return '';
}
installQuickLookup({quotePolicies,openLookupQuote,api,can,esc,fmtNum,money,seesPrices,priceOf,preferred:()=>preferredPolicy,session:()=>state.packingSession?.signal,hasSupplierStock});
$('#reminder-launcher').addEventListener('click',openHomeReminder);
function homeNavigation(){return [...document.querySelectorAll('.side-nav [data-nav]')].filter(a=>!a.hidden&&!a.closest('[hidden]')&&linkAllowed(a.getAttribute('href'))).map(a=>{const group=a.closest('.nav-group'),heading=group?.querySelector('h2');return{key:a.dataset.nav,label:a.querySelector('span')?.textContent?.trim()||a.textContent.trim(),href:a.getAttribute('href'),groupId:heading?.id||'',group:(heading?.querySelector('.nav-group-toggle>span:first-child')?.textContent||heading?.textContent)?.trim()||'Chức năng khác'};});}
function homeActions(){return [
  {key:'new-task',label:'Tạo công việc',icon:'work',run:()=>tasksView().openNew().catch(e=>toast(e.message,'err'))},
  ...(can('pos.sell')&&isCounterSales()?[{key:'pos',label:'Bán hàng nhanh',icon:'sell',run:()=>go('#/pos')}]:[]),
  ...(can('page.quotes')?[{key:'new-quote',label:'Lập báo giá',icon:'sell',run:()=>openNewQuote()}]:[]),
  ...(can('page.customers')?[{key:'new-customer',label:'Thêm khách hàng',icon:'customers',run:()=>openCustomer()}]:[]),
  ...(can('page.care')?[{key:'new-care',label:'Ghi nhận chăm sóc',icon:'customers',run:()=>careView().openForm({},()=>homeUi?.refresh())}]:[]),
];}
function homeView() { if(homeUi)return Promise.resolve(homeUi);return homeLoading ||= import('./home.js').then(({initHome}) => homeUi = initHome({root:$('#view-home'),api,packingSignal:()=>state.packingSession?.signal,user:()=>state.user,canApprove,go,
  entries:homeNavigation,actions:homeActions,approvalFeed:sharedApprovalFeed(),notifications:()=>homeNotifications.read('/notifications'),navigationRoot:document.querySelector('.side-nav'),
  noticeHref:n=>{try{const url=new URL(n.url,location.origin);return url.origin===location.origin&&/^#\/[\w-]+/.test(url.hash)&&linkAllowed(url.hash)?url.hash:'';}catch{return'';}},
  markRead:id=>{const who=state.user?.id;return homeNotifications.read('/notifications/read','POST',{ids:[id]}).then(()=>{if(who===state.user?.id)notifier.markRead(id);});},
  openBell:()=>{const button=$('#staff-bell .bell');if(button?.getAttribute('aria-expanded')!=='true')button?.click();window.scrollTo(0,0);},
})); }
function showHome() {
  const who=state.user?.id;
  homeView().then(ui=>{if(who===state.user?.id&&location.hash.split('?')[0]==='#/home')return ui.show();}).catch(e=>{
    if(who===state.user?.id&&location.hash.split('?')[0]==='#/home'){homeLoading=null;$('#view-home').innerHTML=`<h1>Trang chủ</h1><p class="error" role="alert">${esc(e.message||'Chưa tải được trang chủ.')}</p><button class="btn secondary" type="button" data-home-boot-retry>Thử lại</button>`;$('#view-home [data-home-boot-retry]').onclick=showHome;}
  });
}
