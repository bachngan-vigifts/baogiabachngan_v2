import {mountSavedPosOrder,orderOpenHref} from './pos-saved-order.js';
/** Chuyển khoản tại quầy chỉ ghi nhận khi SePay xác nhận QR; không có nút tự xác nhận thủ công. */
const TRANSFER_WAIT = 'Chờ SePay xác nhận đã nhận chuyển khoản qua mã QR, hoặc chọn giao dịch SePay đã về. Không ghi nhận chuyển khoản thủ công.';
import {depositQrControls} from './pos-deposit-qr.js';
import {mountPosReference,decorateReferenceLine,inlineCodSurface} from './pos-reference.js';
import {mountMobileQuick,decorateMobileQuickLine} from './pos-mobile.js';
import {createPosInvoiceBook,renderPosInvoiceTabs} from './pos-invoices.js';
import {incomingStockText,renderIncomingOrders,createPosDraftStore,posShortcut} from './pos-workspace.js';
import { createPurchaseOrders } from './purchase-order-create.js';
import {promotionPanel,configurePromotion} from './pos-promotions.js';
import { createLatestRead } from './latest-read.js';
import {setProductThumbnail,suspendProductThumbnail} from './product-images.js';
import {createPosOrderBoardCache} from './pos-order-board-cache.js';
import {createWebOrderReminder} from './web-order-reminder.js';
import { createPosStockCache, stockFirst } from './pos-stock-cache.js';
import { posCatalogProductVisible } from './pos-catalog-brand.js';
import { bindCustomerDuplicateCheck } from './customer-duplicate-check.js';
import { posCustomerIssue, canListRetailCustomers } from './pos-customer.js';
import { customerFormFields } from './customer-form-fields.js';
import { webOrderFinancialSummary } from './web-order-financials.js';
import { ghnStatusLabel, webCodReconciliation } from './ghn-order-summary.js';
import { openPosOrderFlows } from './pos-order-flow.js';
import { openPosReturns } from './pos-returns.js';
import { startBarcodeCamera } from './barcode-camera.js';
import { printPos } from './pos-print.js';
import { cancelGate } from './cancel-request.js';
import { printPaymentQr } from './pos-payment-qr-print.js';
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = String(text);
  return n;
};
const money = (n) => Number(n || 0).toLocaleString('vi-VN') + ' đ';
const key = () => crypto.randomUUID();
const button = (text, cls, fn) => {
  const b = el('button', cls || 'btn secondary', text);
  b.type = 'button';
  if (fn) b.addEventListener('click', fn);
  return b;
};
const ghnPortalLink = (orderCode = '', label = '') => {
  const a = el('a', 'btn primary', label || (orderCode ? 'Mở đơn trên GHN' : 'Mở GHN tạo vận đơn'));
  a.href = orderCode
    ? 'https://khachhang.ghn.vn/order/detail?order_code=' + encodeURIComponent(orderCode)
    : 'https://khachhang.ghn.vn/order/create';
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
};
const field = (label, type = 'text', value = '') => {
  const box = el('label', 'pos-field'),
    input = el('input');
  input.type = type;
  input.value = value;
  box.append(el('span', '', label), input);
  return { box, input };
};
const select = (items, value) => {
  const s = el('select');
  for (const [id, name] of items) {
    const o = el('option', '', name);
    o.value = id;
    s.append(o);
  }
  s.value = value;
  return s;
};
const when = (d) => new Date(d).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
/** Các quầy có tài khoản GHN riêng và được CRM tự tạo vận đơn trong luồng Ship COD. */
export const isAutoGhnRegister = (name = '') => {
  const folded = String(name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return /lock/.test(folded) || /minh\s*long|gom\s*su/.test(folded);
};
/** Ô voucher trống của giỏ (mã / ghi chú, kiểu VNĐ | %, giá trị). */
const emptyVoucher = () => ({ code: '', type: 'amount', value: '' });
/**
 * `localSearch(q, policyId)`: lọc + xếp hạng trên danh mục đã tải sẵn (cùng thuật toán trang Sản phẩm) → mảng {sku, name, unit, brand, imageUrl, price},
 * hoặc null khi chưa có danh mục. Có kết quả: hiện ngay từ danh mục (tô đậm từ khoá bằng `matchRanges`), rồi máy chủ chỉ trả tồn / hàng giữ
 * của các mã đang hiện (`/pos/catalog?skus=`, nhớ tạm vài giây) – gõ là ra, không quét cả danh mục.
 */
export function initPos({ api, root, toast, user, confirmBox, go, onCloseShift, localSearch = () => null, matchRanges = () => [] }) {
  const st = {
    options: null,
    shift: null,
    register: null,
    policy: '',
    cart: [],
    customer: null,
    serviceFees: [], shippingFee: '', note: '', promotionOptOutReason: '', exchangeAllocationId: '', voucher: emptyVoucher(),
    preview: null,
    method: 'cash',
    qr: null,
    busy: false,
    pending: null,
    products: [],
    orderBoard: null,
    orderBoardLoading: false,
    orderBoardError: null,
    orderStatus: 'all',
    orderQuery: '',
    orderFilters: { source: 'all', ownerId: '', from: '', to: '', payment: 'all' },
    orderBoardRequest: 0,
    orderRegisterId: '',
    productFilter: 'all',
    catalogLoading: false,
    catalogPages: [0],
    catalogDisplayPage: 0,
    offset: 0,
    request: 0,
    showMenu: false,
  };
  let catalogPageBusy=false,catalogFillPending=false;
  let paymentModal = null;
  let customerPaymentRun = 0;
  let searchTimer,
    previewTimer,
    previewSeq = 0, previewError = '', exactTender = false,
    searchSeq = 0,
    searchInputVersion = 0,
    pendingUser = '',
    nodes = {},
    lineTotals = new Map();
  const contactReminder=createWebOrderReminder({api,root,
    context:()=>({userId:user()?.id,registerId:st.orderRegisterId||st.register?.id,active:!root.hidden&&(globalThis.location?.hash||'').startsWith('#/pos'),busy:dirty()||st.orderBoardLoading}),
    onGhn:id=>openReminderOrder(id,'ghn'),onCancel:id=>openReminderOrder(id,'cancel'),
  });
  function webDeliveryOrder(d){
    const o=d.document;
    return {...o,id:o.webOrderId,external:true,orderNo:o.orderNo,lines:JSON.stringify(d.items),
      bucket:o.status==='cancelled'?'cancelled':o.status==='delivered'?'completed':o.ghnOrderCode?'waiting_delivery':o.status==='draft'?'pending':'packing',
      actionsAvailable:d.canManage,webRevision:d.revision};
  }
  async function openReminderOrder(id,action){
    const owner=user()?.id,register=st.orderRegisterId||st.register?.id;
    const d=await api('/orders/'+encodeURIComponent('web:'+id));
    if(owner!==user()?.id||register!==(st.orderRegisterId||st.register?.id)||!location.hash.startsWith('#/pos'))return;
    if(!d.canManage)throw Error('Bạn không được xử lý đơn của cửa hàng này.');
    const o=webDeliveryOrder(d);
    if(o.bucket!=='pending'||o.ghnOrderCode)throw Error('Đơn đã được xử lý hoặc đã có vận đơn GHN. Tải lại danh sách.');
    const popup=action==='ghn'?showGhnAddress(o):cancelWebOrder(o);
    popup?.dlg.addEventListener('close',()=>void contactReminder.refresh({force:true}),{once:true});
    return popup;
  }
  const catalogMedia = window.matchMedia?.('(max-width: 850px)');
  const mobileCatalog = () => catalogMedia?.matches === true;
  const desktopPos = () => catalogMedia?.matches === false&&typeof requestAnimationFrame==='function';
  const pagedDesktopCatalog = () => desktopPos() && workspace.mode === 'grid';
  const workspace = { mode:'scan', quantity:false, selectedSku:'', recent:[], tendered:'', quickOpen:true, recovery:false, recoveryError:'', draftScope:'', qrTimer:null };
  const scope = () => ({userId:user()?.id,registerId:st.register?.id,shiftId:st.shift?.id});
  let draftStore;try{if(typeof sessionStorage!=='undefined')draftStore=createPosDraftStore(sessionStorage);}catch{}
  const invoiceDraft=()=>({giftInvoice:st.giftInvoice,giftConsent:st.giftConsent,cart:st.cart.map(({sku,qty,discountType,discountValue,note})=>({sku,qty,discountType,discountValue,note})),customerId:st.customer?.id||'',policy:st.policy,voucher:st.voucher,serviceFees:st.serviceFees,shippingFee:st.shippingFee,note:st.note,promotionOptOutReason:st.promotionOptOutReason,exchangeAllocationId:st.exchangeAllocationId,method:st.method,tendered:workspace.tendered,quantity:workspace.quantity,counterDepositDraft:nodes.counterEditor?.draft()||workspace.counterDepositDraft||null,deliveryDraft:nodes.deliveryEditor?.draft()||workspace.deliveryDraft||null,qr:st.qr?{...st.qr,paid:false}:null});
  function ensureInvoiceBook(){
    const identity=JSON.stringify(scope());if(workspace.bookScope===identity)return true;
    try{let storage;try{storage=sessionStorage;}catch{}if(workspace.bookScope){const error=workspace.recoveryError;resetInvoice();workspace.recoveryError=error;}workspace.invoiceBook=createPosInvoiceBook(storage,scope(),draftStore?.read(scope())||null);workspace.bookScope=identity;return true;}
    catch(e){workspace.recoveryError='Không đọc được danh sách hóa đơn: '+e.message;return false;}
  }
  const invoiceLocked=()=>st.busy||st.pending||st.qr||st.exchangeAllocationId||workspace.invoiceSwitching||workspace.recovery||workspace.recoveryError||nodes.deliveryEditor?.busy()||nodes.counterEditor?.locked();
  function resetInvoice(){
    resetPrice();++customerPaymentRun;st.resumePaymentAt=0;
    nodes.counterEditor?.dispose();nodes.counterEditor=null;workspace.counterDepositDraft=null;nodes.deliveryEditor=null;workspace.deliveryDraft=null;
    st.sepayPick=null;st.cart=[];st.customer=null;st.serviceFees=[];st.shippingFee='';st.note='';st.giftInvoice=null;st.giftConsent=null;st.promotionOptOutReason='';st.voucher=emptyVoucher();st.exchangeAllocationId='';st.preview=null;st.qr=null;st.method='cash';st.policy=st.register.pricePolicyId;workspace.tendered='';workspace.draftScope='';workspace.recoveryError='';
  }
  async function selectInvoice(id,create=false){
    if(invoiceLocked())return toast('Hoàn tất giao dịch, QR hoặc tiền đổi hàng hiện tại trước khi chuyển hóa đơn.','err');
    if(!create&&id===workspace.invoiceBook?.current().id)return;
    if(saveDraft()===false)return toast('Chưa lưu được nháp hiện tại. Giữ hóa đơn mở và thử lại.','err');
    workspace.invoiceSwitching=true;root.inert=true;
    try{if(create)id=workspace.invoiceBook.add();workspace.invoiceBook.select(id);resetInvoice();await recoverDraft();draw();await Promise.all([search(false),st.cart.length?preview():Promise.resolve()]);}
    catch(e){workspace.recoveryError='Chưa chuyển được hóa đơn: '+e.message;toast(workspace.recoveryError,'err');}
    finally{workspace.invoiceSwitching=false;root.inert=false;saveDraft();refreshPay();}
  }
  async function closeInvoice(id){
    if(invoiceLocked())return toast('Hoàn tất giao dịch hiện tại trước khi đóng hóa đơn.','err');
    if(saveDraft()===false)return toast('Chưa lưu được nháp hiện tại. Giữ hóa đơn mở và thử lại.','err');
    const entry=workspace.invoiceBook.entries().find(e=>e.id===id);if(!entry)return;
    if(entry.dirty&&!await confirmBox('Đóng Hóa đơn '+entry.number+' và bỏ nháp chưa lưu?',{ok:'Đóng hóa đơn'}))return;
    if(id!==workspace.invoiceBook.current().id){workspace.invoiceBook.close(id);draw();return;}
    workspace.invoiceSwitching=true;root.inert=true;
    try{workspace.invoiceBook.close(id);resetInvoice();await recoverDraft();draw();await Promise.all([search(false),st.cart.length?preview():Promise.resolve()]);}
    finally{workspace.invoiceSwitching=false;root.inert=false;saveDraft();refreshPay();}
  }
  function saveDraft(){
    if(!st.shift||st.pending||workspace.recovery||workspace.recoveryError||workspace.invoiceSwitching)return;
    try{const draft=invoiceDraft();workspace.counterDepositDraft=draft.counterDepositDraft;workspace.deliveryDraft=draft.deliveryDraft;workspace.invoiceBook?.save(draft);if(!st.cart.length){draftStore?.clear(scope());return true;}draftStore?.save(scope(),draft);return true;}catch{if(nodes.draftWarning)nodes.draftWarning.textContent='Chưa lưu được nháp trên máy này. Giữ trang mở khi chưa hoàn tất.';return false;}
  }
  function clearDraft(){st.giftInvoice=null;st.giftConsent=null;workspace.counterDepositDraft=null;nodes.counterEditor?.dispose();nodes.counterEditor=null;workspace.deliveryDraft=null;nodes.deliveryEditor=null;try{draftStore?.clear(scope());workspace.invoiceBook?.save(null);}catch{}}
  async function recoverDraft(){
    const identity=JSON.stringify(scope());if(workspace.draftScope===identity||st.pending||st.cart.length||!st.shift||!active())return;
    workspace.draftScope=identity;let d;try{d=workspace.invoiceBook?workspace.invoiceBook.current().draft:draftStore?.read(scope());}catch{workspace.recoveryError='Không đọc được nháp. Kiểm tra giao dịch trước khi tạo đơn mới.';return;}
    if(!d?.cart)return;workspace.recovery=true;workspace.recoveryError='';
    try{
      const skus=d.cart.map(r=>r.sku);const catalog=d.cart.length?await api('/pos/catalog?registerId='+encodeURIComponent(st.register.id)+'&pricePolicyId='+encodeURIComponent(d.policy||st.policy)+'&skus='+encodeURIComponent(skus.join(','))):{products:[]};
      if(identity!==JSON.stringify(scope()))return;
      if(![st.register.pricePolicyId,st.register.secondPricePolicyId].includes(d.policy))throw Error('Bảng giá của nháp không còn được phép.');
      st.giftInvoice=d.giftInvoice;st.giftConsent=d.giftConsent;st.policy=d.policy;st.cart=d.cart.map(row=>{const item=catalog.products.find(p=>p.sku===row.sku);if(!item)throw Error('Không lấy được mã hàng '+row.sku+' của nháp.');return {...item,qty:row.qty,discountType:row.discountType,discountValue:row.discountValue,note:row.note||''};});
      if(d.customerId){const found=await api('/pos/customers?id='+encodeURIComponent(d.customerId));if(identity!==JSON.stringify(scope()))return;st.customer=found.customers.find(c=>c.id===d.customerId)||null;if(!st.customer)throw Error('Khách của nháp không còn được phép chọn.');}
      for(const k of ['voucher','serviceFees','shippingFee','note','promotionOptOutReason','exchangeAllocationId','method'])if(d[k]!==undefined)st[k]=d[k];
      workspace.tendered=d.tendered||'';workspace.quantity=!!d.quantity;
      workspace.counterDepositDraft=d.counterDepositDraft||null;workspace.deliveryDraft=d.deliveryDraft||null;
      if(d.qr?.id){const q=await api('/pos/qr/'+encodeURIComponent(d.qr.id)+'/status');if(identity!==JSON.stringify(scope()))return;if(q.requiresReconciliation)throw Error('QR của nháp cần đối soát với Manager.');if(q.consumed){st.cart=[];st.customer=null;clearDraft();toast('Đơn đã được ghi nhận: '+q.order.orderNo);return;}if(Date.parse(d.qr.expiresAt)>Date.now()||q.paid){st.qr={...d.qr,paid:!!q.paid};if(st.qr.paid)st.method='transfer';}else toast('QR của nháp đã hết hạn. Kiểm tra giao dịch trước khi tạo mã mới.','err');}
      toast('Đã khôi phục nháp. Giá và tồn sẽ được máy chủ kiểm tra lại.');
    }catch(e){workspace.recoveryError='Nháp cần kiểm tra: '+e.message;toast(workspace.recoveryError,'err');}
    finally{workspace.recovery=false;}
  }
  const pendingScans = new Map();
  let cameraOpen = false, lastScanMessage = '';
  function updateScanStatus() {
    const busy = pendingScans.size > 0;
    if (nodes.scanStatus) {
      nodes.scanStatus.textContent = busy ? pendingScans.size === 1 ? `Đang xử lý mã ${pendingScans.values().next().value}…` : `Đang xử lý ${pendingScans.size} mã…` : lastScanMessage;
      nodes.scanStatus.hidden = !busy && !lastScanMessage;
    }
    nodes.search?.setAttribute('aria-busy', String(busy));
    if (nodes.scanButton) { nodes.scanButton.disabled = busy || cameraOpen; nodes.scanButton.textContent = busy ? 'Đang xử lý…' : 'Quét mã'; }
  }
  async function submitScan() {
    const code = nodes.search?.value.trim();
    if (!code || !st.register || !active() || st.pending || st.busy) {
      if (code && !active()) toast('Mở ca trước khi thêm hàng.', 'err');
      return;
    }
    const id = st.register.id + '|' + st.policy + '|' + code;
    clearTimeout(searchTimer);
    if (pendingScans.has(id)) {
      nodes.search.value = ''; ++searchInputVersion; updateScanStatus();
      return; // Same code is already being added; a deliberate rescan works once it finishes.
    }
    pendingScans.set(id, code); updateScanStatus();
    try {
      const sku = await search(true);
      lastScanMessage = sku ? `Đã thêm ${sku} · SL trong giỏ: ${st.cart.find(x=>x.sku===sku)?.qty||0}. Sẵn sàng quét tiếp.` : `Chưa thêm mã ${code}. Kiểm tra thông báo và thử lại.`;
    } catch (e) {
      lastScanMessage = `Chưa thêm mã ${code}. Thử quét lại.`;
      throw e;
    } finally { pendingScans.delete(id); updateScanStatus(); }
  }
  const run = async (fn) => {
    try {
      return await fn();
    } catch (e) {
      toast(e.message, 'err');
      return null;
    }
  };
  /** Nút gọi API: khoá và đổi chữ khi đang chạy, mở lại khi xong (kể cả lỗi) – chống bấm trùng. */
  const busyButton = (text, cls, busyText, fn) => {
    const b = button(text, cls);
    b.addEventListener('click', async () => {
      if (b.dataset.busy) return;
      b.dataset.busy = '1'; b.disabled = true; b.textContent = busyText; b.classList?.add('is-busy');
      try { await run(fn); } finally { delete b.dataset.busy; b.disabled = false; b.textContent = text; b.classList?.remove('is-busy'); }
    });
    return b;
  };
  const pendingKey = () => 'bn-pos-pending:' + user().id;
  function restorePending() {
    if (pendingUser === user().id) return;
    pendingUser = user().id;
    workspace.registerCheck = '';
    st.qr = null;
    workspace.invoiceBook=null;workspace.bookScope='';workspace.invoiceSwitching=false;
    workspace.counterDepositDraft=null;nodes.counterEditor?.dispose();nodes.counterEditor=null;workspace.deliveryDraft=null;nodes.deliveryEditor=null;
    workspace.recent=[];workspace.mode='scan';workspace.tendered='';workspace.draftScope='';workspace.recoveryError='';
    st.register = null;
    st.policy = '';
    resetPrice();
    st.cart = [];
    st.customer = null;
    st.serviceFees = []; st.shippingFee = ''; st.note = ''; st.giftInvoice=null;st.giftConsent=null; st.promotionOptOutReason = ''; st.voucher = emptyVoucher(); st.exchangeAllocationId = '';
    st.preview = null;
    st.pending = null;
    st.method = 'cash';
    st.shift = null;
    st.showMenu = false;
    st.orderBoard = null;st.orderBoardLoading=false;st.orderBoardError=null;orderBoardApplied=null;orderBoardCache.clear();clearTimeout(orderBoardSearchTimer);orderBoardInFlight=null;
    st.orderStatus = 'all';
    st.orderQuery = '';
    st.orderFilters = { source: 'all', ownerId: '', from: '', to: '', payment: 'all' };
    st.orderBoardRequest++;
    st.orderRegisterId = '';
    try {
      st.pending = JSON.parse(sessionStorage.getItem(pendingKey()) || 'null');
    } catch {}
  }
  function persistPending(value) {
    st.pending = value;
    try {
      value ? sessionStorage.setItem(pendingKey(), JSON.stringify(value)) : sessionStorage.removeItem(pendingKey());
    } catch {}
  }
  /** Mã giảm giá gửi máy chủ: chỉ khi đã gõ mã hoặc số tiền (máy chủ kiểm: không vượt tiền hàng; mã không bắt buộc). */
  const voucherInput = () => {
    const code = st.voucher.code.trim(), value = Number(st.voucher.value) || 0;
    return code || value ? { code, type: st.voucher.type, value } : null;
  };
  const payload = () => ({
    registerId: st.register.id,
    shiftId: st.shift.id,
    pricePolicyId: st.policy,
    customerId: st.customer?.id || '',
    ...(st.note.trim() ? { note: st.note } : {}),
    ...(st.promotionOptOutReason?{promotionOptOutReason:st.promotionOptOutReason}:{}),
    ...(st.cart.some(l=>l.discountValue>0)||Number(st.voucher.value)>0 ? {
      giftInvoice:st.giftInvoice ||= key(), giftConsent:st.giftConsent || undefined,
    } : {}),
    ...(st.preview?.promotion?{promotionRevision:st.preview.promotion.revision}:{}),
    ...(st.exchangeAllocationId ? {exchangeAllocationId:st.exchangeAllocationId} : {}),
    ...(voucherInput() ? { voucher: voucherInput() } : {}),
    ...(st.serviceFees.length || st.shippingFee ? { serviceFees: st.serviceFees.map(f => ({ name: f.name, quantity: f.quantity || 1, unitPrice: f.unitPrice || 0 })), shippingFee: st.shippingFee || 0 } : {}),
    rows: st.cart.map((x) => ({
      sku: x.sku,
      qty: x.qty,
      discountType: x.discountType,
      discountValue: x.discountValue,
      ...(x.note?.trim()?{note:x.note}:{}),
    })),
  });
  function resetPrice() {
    // Invalidate an in-flight response immediately, before the debounce starts.
    clearTimeout(previewTimer);
    ++previewSeq;
    previewError = '';
    st.preview = null;
    if (exactTender) {
      workspace.tendered = '';
      if (nodes.tender) nodes.tender.value = '';
      exactTender = false;
    }
  }
  function priceLabel() { return previewError ? 'Chưa tính được' : 'Đang tính…'; }
  let pendingDiscount = null, typingDiscount = null;
  const sameGift = (a,b) => a && b && a.revision===b.revision && a.id===b.id &&
    JSON.stringify(a.gifts)===JSON.stringify(b.gifts);
  const giftMissing = d => d.promotion?.applied && !d.giftConsent &&
    (st.cart.some(l=>l.discountValue>0)||d.voucher?.amount>0);
  const lineDiscountReason = 'Chỉ áp dụng chiết khấu dòng, không kèm quà tặng';
  function invalidate(delay = 180) {
    pendingDiscount = typingDiscount = null;
    st.giftConsent = null;
    if (!st.cart.length) st.giftInvoice = null;
    if (st.promotionOptOutReason === lineDiscountReason && !st.cart.some(row => row.discountValue > 0) && !Number(st.voucher.value))
      st.promotionOptOutReason = '';
    resetPrice();
    if(nodes.checkoutError)nodes.checkoutError.textContent='';
    nodes.counterEditor?.refresh();
    nodes.deliveryEditor?.invalidate();
    const previousQr=st.qr;st.qr=null;st.sepayPick=null;
    saveDraft();
    if(previousQr?.id)api('/pos/qr/'+encodeURIComponent(previousQr.id)+'/hide-display','POST',{}).catch(()=>{});
    updateQrPanel();
    updateTotals();
    if (nodes.confirm) { nodes.confirm.checked = false; nodes.confirm.disabled = true; }
    if (nodes.transferLabel) nodes.transferLabel.textContent = TRANSFER_WAIT;
    refreshPay();
    clearTimeout(previewTimer);
    previewTimer = setTimeout(preview, delay);
  }
  function modal(title) {
    const dlg = el('dialog', 'pos-modal'),
      body = el('div', 'pos-modal-content');
    dlg.setAttribute('aria-label',title);
    const close = () => {
      dlg.close();
      dlg.remove();
    };
    const closeButton = button('×', 'icon-btn pos-modal-close', () => { if (!dlg.dataset.busy) close(); });
    closeButton.setAttribute('aria-label', 'Đóng');
    closeButton.title = 'Đóng';
    body.append(el('h2', '', title), closeButton);
    dlg.append(body);
    document.body.append(dlg);
    dlg.addEventListener('close', () => dlg.remove());
    dlg.addEventListener('cancel', (e) => { e.preventDefault?.(); if (!dlg.dataset.busy) close(); });
    /** Đang gửi máy chủ: khoá cả form (nút, ô nhập, nút ×, phím Esc) để không bấm trùng hay đóng giữa chừng. */
    const lock = (on, primary, label) => {
      on ? (dlg.dataset.busy = '1') : delete dlg.dataset.busy;
      dlg.classList.toggle('pos-modal-busy', on);
      for (const x of dlg.querySelectorAll('button,input,select,textarea')) {
        if (on) { x.dataset.wasDisabled = x.disabled ? '1' : ''; x.disabled = true; }
        else if ('wasDisabled' in x.dataset) { x.disabled = x.dataset.wasDisabled === '1'; delete x.dataset.wasDisabled; }
      }
      if (primary) {
        if (on) { primary.dataset.label = primary.textContent; primary.textContent = label; primary.classList.add('is-busy'); primary.setAttribute('aria-busy', 'true'); }
        else { if (primary.dataset.label != null) primary.textContent = primary.dataset.label; delete primary.dataset.label; primary.classList.remove('is-busy'); primary.setAttribute('aria-busy', 'false'); }
      }
    };
    return { dlg, body, close, lock, show: () => dlg.showModal() };
  }
  /** Ô chọn Tỉnh / Quận / Phường theo danh mục GHN (dùng chung cho đơn COD tại quầy và đơn website). */
  function ghnLocationFields(loadLocations) {
    const pick = (label) => { const box = el('label', 'pos-field'), s = select([['', 'Đang tải…']], ''); box.append(el('span', '', label), s); return { box, select: s }; };
    const province = pick('Tỉnh / Thành phố'), district = pick('Quận / Huyện'), ward = pick('Phường / Xã');
    const fill = (s, rows, placeholder) => { s.replaceChildren(); const first = el('option', '', placeholder); first.value = ''; s.append(first); for (const x of rows || []) { const op = el('option', '', x.name); op.value = x.id; s.append(op); } s.disabled = false; };
    fill(district.select, [], 'Chọn Tỉnh / Thành trước'); fill(ward.select, [], 'Chọn Quận / Huyện trước');
    district.select.disabled = true; ward.select.disabled = true;
    const retry = button('Tải lại địa chỉ GHN', 'btn secondary small'); retry.hidden = true;
    const loadProvinces = async () => {
      retry.disabled = true; fill(province.select, [], 'Đang tải Tỉnh / Thành phố…'); province.select.disabled = true;
      try { fill(province.select, await loadLocations(), 'Chọn Tỉnh / Thành phố'); retry.hidden = true; }
      catch (e) { fill(province.select, [], 'Không tải được địa chỉ GHN'); province.select.disabled = true; retry.hidden = false; toast(e.message, 'err'); }
      finally { retry.disabled = false; }
    };
    retry.addEventListener('click', () => run(loadProvinces));
    province.select.addEventListener('change', () => run(async () => {
      fill(ward.select, [], 'Chọn Quận / Huyện trước'); ward.select.disabled = true;
      fill(district.select, [], 'Đang tải Quận / Huyện…'); district.select.disabled = true;
      fill(district.select, await loadLocations({ provinceId: province.select.value }), 'Chọn Quận / Huyện');
    }));
    district.select.addEventListener('change', () => run(async () => {
      fill(ward.select, [], 'Đang tải Phường / Xã…'); ward.select.disabled = true;
      fill(ward.select, await loadLocations({ districtId: district.select.value }), 'Chọn Phường / Xã');
    }));
    const chosen = s => s.options[s.selectedIndex]?.textContent || '';
    return {
      province, district, ward, retry, loadProvinces, chosen,
      prefill: async (value = {}) => {
        await loadProvinces();
        if (!value.provinceId || ![...province.select.options].some(x => x.value === String(value.provinceId))) return;
        province.select.value = String(value.provinceId);
        fill(district.select, await loadLocations({ provinceId: value.provinceId }), 'Chọn Quận / Huyện');
        if (!value.districtId || ![...district.select.options].some(x => x.value === String(value.districtId))) return;
        district.select.value = String(value.districtId);
        fill(ward.select, await loadLocations({ districtId: value.districtId }), 'Chọn Phường / Xã');
        if (value.wardCode && [...ward.select.options].some(x => x.value === String(value.wardCode))) ward.select.value = String(value.wardCode);
      },
      complete: () => !!(province.select.value && district.select.value && ward.select.value),
      fullAddress: (line) => [line.trim(), chosen(ward.select), chosen(district.select), chosen(province.select)].filter(Boolean).join(', '),
    };
  }
  function formModal(title) {
    const m = modal(title),
      form = el('form');
    m.dlg.classList.add('pos-form-modal');
    m.body.append(form);
    return { ...m, form };
  }
  const active = () => !!st.shift && !st.shift.closedAt;
  function dirty() {
    return !!st.pending || st.cart.length > 0 || !!st.exchangeAllocationId || !!workspace.invoiceSwitching || !!workspace.invoiceBook?.hasOtherDrafts();
  }
  async function load() {
    const savedId=new URLSearchParams((globalThis.location?.hash||'').split('?')[1]||'').get('orderId');
    if(savedId){const seq=++st.request;clearTimeout(stockRefreshTimer);root.replaceChildren(el('p','','Đang tải đơn POS…'));try{await mountSavedPosOrder({root,id:savedId,api,toast,go,isCurrent:()=>seq===st.request&&location.hash===('#/pos?orderId='+encodeURIComponent(savedId))});}catch(e){if(seq===st.request){root.replaceChildren(el('p','danger-text',e.message),button('← Đơn hàng','btn secondary',()=>go('#/orders')));}}return;}
    restorePending();saveDraft();
    const previousScope=JSON.stringify(scope());
    clearTimeout(stockRefreshTimer);
    const seq = ++st.request;
    const d = await run(() => api('/pos/options?stock=0' + (st.register?.id ? '&registerId=' + encodeURIComponent(st.register.id) : '') + (st.policy ? '&pricePolicyId='+encodeURIComponent(st.policy):'')));
    if (seq !== st.request) return;
    if (workspace.registerCheck) {
      const target = st.register.id;
      const register = d?.registers?.find(r => r.id === target);
      if (!register?.warehouseId || register.warehouseId !== st.register.warehouseId || !register.pricePolicyId ||
          (d.current !== null && (!d.current?.id || d.current.registerId !== target || d.current.closedAt))) {
        workspace.registerCheck = 'failed';
        draw();
        return;
      }
      workspace.registerCheck = '';
    }
    if (!d) return;
    st.options = d;
    st.shift = d.current;
    st.register =
      d.registers.find((x) => x.id === st.shift?.registerId) ||
      d.registers.find((x) => x.id === st.register?.id) ||
      d.registers.find((x) => x.id === d.defaultRegisterId) ||
      d.registers[0] ||
      null;
    if (!st.register || ![st.register.pricePolicyId, st.register.secondPricePolicyId].includes(st.policy))
      st.policy = st.register?.pricePolicyId || '';
    if(st.cart.length&&previousScope!==JSON.stringify(scope())){const paid=!!st.qr?.paid;resetPrice();st.cart=[];st.customer=null;st.qr=null;st.preview=null;st.serviceFees=[];st.voucher=emptyVoucher();st.shippingFee='';st.note='';st.giftInvoice=null;st.giftConsent=null;st.promotionOptOutReason='';st.exchangeAllocationId='';workspace.tendered='';workspace.recoveryError=paid?'QR ở quầy/ca trước đã nhận tiền; cần đối soát trước khi bán tiếp.':'';toast('Nháp quầy/ca trước được giữ riêng; không chuyển giỏ sang quầy/ca mới.','err');}
    const embeddedStock = d.stockSnapshot?.version === 1;
    stockPreloadSupported = embeddedStock || d.stockSnapshotVersion === 1;
    firstCatalogRead = stockPreloadSupported && !embeddedStock;
    if (embeddedStock) acceptStockSnapshot(d.stockSnapshot);
    if (firstCatalogRead) { st.products = []; st.offset = null; st.localSkus = null; }
    justBootstrappedStock=stockPreloadSupported;
    if(st.shift&&!ensureInvoiceBook()){draw();return;}
    await recoverDraft();
    draw();
    if (st.register) {
      const owner = stockOwner();
      const firstPage = search(false).then(() => {
        if (seq !== st.request || owner !== stockOwner()) return;
        scheduleStockRefresh();
        if (!root.hidden && !embeddedStock) void refreshStockSnapshot(true);
      });
      await Promise.all([firstPage, run(loadOrderBoard)]);
    }
    if (st.cart.length && active()) await preview();
    const focus=new URLSearchParams((globalThis.location?.hash||'').split('?')[1]||'').get('webOrderId');
    if(focus&&seq===st.request){
      const route=location.hash;
      try{
        const detail=await api('/orders/'+encodeURIComponent('web:'+focus));
        if(seq===st.request&&location.hash===route&&detail.document.webOrderId===focus)showWebOrder(webDeliveryOrder(detail));
      }catch(e){if(seq===st.request&&location.hash===route)toast(e.message,'err');}
    }
  }
  let cartResizeObserver;
  function draw() {
    cartResizeObserver?.disconnect();
    for(const image of nodes.lines?.querySelectorAll('.pos-mobile-line-photo img')||[])suspendProductThumbnail(image);
    nodes.reference=null;nodes.mobileReference=null;
    root.replaceChildren();
    const page = el('div', 'pos-page' + (desktopPos()?' pos-workspace pos-mode-'+workspace.mode:'') + (st.showMenu ? ' pos-show-menu' : '')),
      head = el('div', 'pos-head'),
      title = el('div'),
      tools = el('div', 'pos-head-tools');
    title.append(el('h1', '', 'Bán hàng nhanh'), button('← Về CRM', 'btn secondary small', () => go('#/tasks')), el('span', 'pos-register-name', st.register?.name || (st.options?.canConfigure ? 'Chưa cấu hình quầy' : 'Chưa được giao quầy – nhờ Manager phân quầy theo chức vụ')));
    head.append(title, tools);
    const menu = button('☰ Menu CRM', 'btn secondary pos-menu-toggle', () => {
      st.showMenu = !st.showMenu;
      page.classList.toggle('pos-show-menu', st.showMenu);
      menu.setAttribute('aria-expanded', String(st.showMenu));
    });
    menu.setAttribute('aria-expanded', String(st.showMenu));
    title.append(menu);
    page.append(head);
    nodes.invoiceTabs=workspace.invoiceBook?renderPosInvoiceTabs(document,workspace.invoiceBook,{select:id=>run(()=>selectInvoice(id)),close:id=>run(()=>closeInvoice(id)),add:()=>run(()=>selectInvoice(null,true))}):null;
    if(nodes.invoiceTabs&&!desktopPos()&&workspace.invoiceBook.entries().length>1)page.append(nodes.invoiceTabs);
    const template = st.options.templates?.find(t => t.id === st.shift?.templateId),
      shiftLabel = active()
        ? `${template?.name || 'Ca bán hàng'}${template ? ` · ${template.startsAt}–${template.endsAt}` : ''} · Đang mở`
        : 'Chưa mở ca';
    tools.append(el('span', 'pos-shift-status' + (active() ? ' is-open' : ''), (active() ? '● ' : '○ ') + shiftLabel));
    if ((!active() || st.options.canChooseOpenRegister) && st.options.registers.length > 1) {
      const regSelect = select(
        st.options.registers.map((r) => [r.id, r.name]),
        st.register?.id,
      );
      regSelect.setAttribute('aria-label', 'Chọn quầy');
      regSelect.addEventListener('change', () => {
        const next = st.options.registers.find(r => r.id === regSelect.value);
        if (!next || next.id === st.register.id) { regSelect.value = st.register.id; return; }
        const draft = invoiceDraft();
        const delivery = draft.deliveryDraft;
        if (st.qr || qrBusy || delivery?.depositQr || nodes.counterEditor?.locked()) {
          regSelect.value = st.register.id;
          toast('Giữ nguyên quầy để kiểm tra QR và khoản tiền đã nhận trước khi đổi quầy.', 'err');
          return;
        }
        if (dirty() || invoiceLocked() || st.customer || st.note || st.serviceFees.length ||
            Number(st.shippingFee) || voucherInput() || Number(delivery?.deposit) ||
            delivery?.address || delivery?.receiver || delivery?.phone || delivery?.shipNote || delivery?.ghnOrderCode ||
            Number(draft.counterDepositDraft?.deposit)) { regSelect.value = st.register.id; toast('Hoàn tất hoặc huỷ đơn hiện tại trước khi đổi quầy.', 'err'); return; }
        st.register = next;
        // Dispose editors bound to the old shift before loading the new register.
        clearTimeout(searchTimer); clearTimeout(detailRefreshTimer);
        ++searchSeq; ++searchInputVersion;
        st.catalogLoading = false;
        workspace.registerCheck = 'loading';
        resetInvoice();
        workspace.invoiceBook = null; workspace.bookScope = '';
        st.products = []; st.offset = null; st.localSkus = null;
        st.orderRegisterId = st.register.id;
        st.orderBoard = null;
        st.shift = null;
        draw();
        run(load);
      });
      tools.append(regSelect);
    }
    if (workspace.registerCheck) {
      const failed = workspace.registerCheck === 'failed';
      tools.append(el('span', 'pos-warning', failed ? 'Chưa xác minh được quầy và ca.' : 'Đang kiểm tra quầy và ca…'));
      if (failed) tools.append(button('Thử lại quầy', 'btn secondary', () => {
        workspace.registerCheck = 'loading';
        draw();
        run(load);
      }));
    } else if (!active() || st.options.canCloseCurrent !== false) tools.append(button(active() ? 'Kết ca' : 'Mở ca', active() ? 'btn pos-close-shift' : 'btn primary', () => run(active() ? closeShift : openShift)));
    else { const shared = el('span', 'pos-note pos-shared-shift-note', 'Ca dùng chung'); shared.setAttribute('title', 'Người mở ca: ' + (st.shift.memberName || 'cửa hàng')); tools.append(shared); }
    const more = el('details', 'pos-more-menu'), moreSummary = el('summary', '', '⋯'), morePanel = el('div', 'pos-more-panel');
    moreSummary.setAttribute('aria-label', 'Thao tác khác');
    const menuAction = (label, fn) => { const b = button(label, 'btn ghost', () => { more.open = false; fn(); }); morePanel.append(b); };
    menuAction('Trả / Đổi / Hoàn', openReturns);
    menuAction('Báo cáo ca', () => go('#/shift-reports'));
    if (active() && user().role === 'manager') tools.append(button('Kiểm tra QR đã chuyển tiền', 'btn secondary', recoverBankQr));
    menuAction('Ship COD', () => run(() => codList()));
    if(st.options.orderFlowVersion>=1)menuAction('Đơn cọc đang xử lý',()=>run(flowOrders));
    menuAction('In bill tạm', () => run(printTemporary));
    menuAction('Chọn bảng giá', choosePricePolicy);
    if (st.options.canConfigure) { menuAction('Cấu hình', () => configure()); menuAction('+ Quầy', () => configure(true)); }
    more.append(moreSummary, morePanel); tools.append(more);
    if (!st.register) {
      page.append(el('div', 'pos-warning', 'Manager cần cấu hình quầy, kho và hai chính sách giá trước khi bán.'));
      root.append(page);
      return;
    }
    if (!active()) page.append(el('div', 'pos-warning', workspace.registerCheck
      ? 'Chờ xác minh quầy và ca trước khi bán.' : 'Mở ca trước khi bán.'));
    if (st.pending) {
      const warn = el('div', 'pos-warning');
      warn.append(
        el('p', '', 'Có giao dịch chưa xác định kết quả. Kiểm tra lại trước khi bán đơn khác để tránh thu hai lần.'),
        button('Kiểm tra lại giao dịch', 'btn primary', () => submit(st.pending)),
      );
      page.append(warn);
    }
    const orderBoard = el('section', 'pos-card pos-order-board');
    nodes.orderBoard = orderBoard;
    renderOrderBoard();
    const layout = el('div', 'pos-layout'),
      left = el('section', 'pos-card pos-catalog'),
      right = el('section', 'pos-card pos-checkout'),
      searchBox = el('div', 'pos-search scan-field');
    const input = el('input');
    input.type = 'search';
    input.placeholder = 'Nhập tên, mã SKU, barcode';
    input.autocomplete = 'off';
    input.setAttribute('aria-label', 'Tìm hoặc quét sản phẩm');
    nodes.search = input;
    input.addEventListener('input', () => {
      ++searchInputVersion;
      if(nodes.catalogSearch)nodes.catalogSearch.value=input.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => run(() => search(false, false, true)), !posSearchReady() ? 220 : 40);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        run(submitScan);
      }
    });
    // Nút mã vạch ở cuối ô tìm (scan-field): mở camera; quét xong tự thêm vào giỏ và xoá ô để quét tiếp.
    nodes.scanButton = button('Quét mã', 'scan-field-btn', () => run(scan)); nodes.scanButton.title = 'Quét mã bằng camera';
    nodes.scanStatus = el('p', 'pos-scan-status');
    nodes.scanStatus.setAttribute('role', 'status');
    nodes.scanStatus.setAttribute('aria-live', 'polite');
    searchBox.append(input, nodes.scanButton);
    updateScanStatus();
    const policies = st.options.policies || [];
    const price = select(
      [
        [st.register.pricePolicyId, policies.find((p) => p.id === st.register.pricePolicyId)?.name || 'Giá bán lẻ (+ VAT)'],
        [st.register.secondPricePolicyId, policies.find((p) => p.id === st.register.secondPricePolicyId)?.name || 'Giá bán lẻ'],
      ],
      st.policy,
    );
    nodes.policy = price;
    price.setAttribute('aria-label', 'Chính sách giá');
    price.addEventListener('change', () => {
      st.policy = price.value;
      invalidate();
      run(() => search(false));
    });
    const catalogTools = el('div', 'pos-catalog-tools'), priceField = el('label', 'pos-policy pos-policy-compact');
    priceField.append(el('span', 'pos-note', 'Chính sách giá'), price);
    catalogTools.append(priceField, button('Tìm tất cả SP', 'btn secondary pos-find-all', () => {
      nodes.search.value = '';
      st.productFilter = 'all';
      run(() => search(false));
    }));
    nodes.catalogSearch = el('input', 'pos-catalog-quick-search');
    nodes.catalogSearch.type = 'search'; nodes.catalogSearch.autocomplete = 'off';
    nodes.catalogSearch.placeholder = 'Tìm nhanh tên, mã sản phẩm';
    nodes.catalogSearch.setAttribute('aria-label', 'Tìm nhanh sản phẩm trong danh mục');
    nodes.catalogSearch.value = input.value;
    nodes.catalogSearch.addEventListener('input', () => { input.value=nodes.catalogSearch.value; input.dispatchEvent(new Event('input')); });
    nodes.catalogSearch.addEventListener('keydown', e => { if(e.key==='Enter')e.preventDefault(); });
    catalogTools.append(nodes.catalogSearch);
    const filters = el('div', 'pos-product-filters');
    nodes.productFilters=filters;
    for (const [id, label] of [['all','Tất cả'],['available','Còn hàng'],['low','Còn ít hàng'],['out','Hết hàng']]) {
      const b = button(label, 'btn pos-filter' + (st.productFilter === id ? ' active' : ''), () => { st.productFilter = id; st.catalogDisplayPage=0; renderProducts(); if(pagedDesktopCatalog())run(()=>fillCatalogPage());else fillFiltered(true); });
      b.dataset.filter = id; filters.append(b);
    }
    filters.hidden = true;
    const filterToggle = button('Xem bộ lọc ▾', 'btn ghost pos-filter-toggle', () => {
      filters.hidden = !filters.hidden;
      filterToggle.textContent = filters.hidden ? 'Xem bộ lọc ▾' : 'Ẩn bộ lọc ▴';
      filterToggle.setAttribute('aria-expanded', String(!filters.hidden));
    });
    filterToggle.setAttribute('aria-expanded', 'false');
    const controls = el('div', 'pos-catalog-controls');
    nodes.stockStamp=el('p','pos-note pos-stock-stamp');
    controls.append(searchBox, catalogTools, nodes.scanStatus, nodes.stockStamp, filterToggle, filters);updateStockStamp();
    left.append(controls);
    const grid = el('div', 'pos-grid');
    nodes.grid = grid;
    grid.addEventListener('scroll', () => {
      if (!mobileCatalog() && !pagedDesktopCatalog() && st.offset != null && !st.catalogLoading && grid.scrollTop + grid.clientHeight >= grid.scrollHeight - 120)
        run(() => search(false, true));
    });
    left.append(grid);
    const pages = el('nav', 'pos-catalog-pages');
    pages.setAttribute('aria-label', 'Trang sản phẩm');
    nodes.previous = button('‹ Trang trước', 'btn secondary', () => run(() => pagedDesktopCatalog() ? turnCatalogPage(-1) : search(false, true, false, true)));
    nodes.previous.hidden = true;
    nodes.more = button('Xem thêm sản phẩm', 'btn secondary', () => run(() => pagedDesktopCatalog() ? turnCatalogPage(1) : search(false, true)));
    nodes.catalogPageLabel=el('span','pos-catalog-page-label');
    nodes.catalogPageLabel.setAttribute('aria-live','polite');
    pages.append(nodes.previous, nodes.catalogPageLabel, nodes.more);
    left.append(pages);
    const bh = el('div', 'pos-basket-head'), basketTitle = el('div');
    nodes.cartCount = el('span', 'pos-cart-count', `${st.cart.length} món`);
    basketTitle.append(el('h2', '', 'Đơn hiện tại'), nodes.cartCount);
    bh.append(basketTitle);
    bh.append(button((st.customer?.name || 'Chọn khách hàng *') + '   Đổi ▾', 'btn primary pos-customer-trigger', chooseCustomer));
    right.append(bh);
    nodes.customer = bh.lastChild;
    nodes.lines = el('div', 'pos-lines');
    right.append(nodes.lines);
    drawFees(right);
    nodes.totals = el('div', 'pos-totals');
    right.append(nodes.totals);
    const actions = el('div', 'pos-main-actions');
    actions.append(
      button('Hủy đơn', 'btn secondary pos-cancel-order', cancelCurrentOrder),
      (nodes.pay = button('THANH TOÁN', 'btn primary pos-open-payment', openPayment)),
    );
    nodes.pay.dataset.mobilePrimary = '';
    right.append(actions);
    layout.append(left, right);
    const mobileDock = el('div', 'pos-mobile-cart-dock'), mobileInfo = el('div', 'pos-mobile-cart-info');
    nodes.mobileCartCount = el('strong', '', 'Đơn hiện tại · 0 món');
    nodes.mobileCartCustomer = el('small', '', 'Chưa chọn khách hàng');
    nodes.mobileCartTotal = el('b', '', '0 đ');
    nodes.mobileCartOpen = button('Xem đơn ›', 'btn primary pos-mobile-cart-open', () => nodes.mobileReference?nodes.mobileReference.openOrderDetails():right.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    mobileInfo.append(nodes.mobileCartCount, nodes.mobileCartCustomer);
    mobileDock.append(mobileInfo, nodes.mobileCartTotal, nodes.mobileCartOpen);
    page.append(layout, mobileDock, orderBoard);
    root.append(page);
    if(desktopPos())mountWorkspace(page,left,right,head,orderBoard,searchBox);
    else if(mobileCatalog()&&workspace.mode==='scan'&&typeof requestAnimationFrame==='function')nodes.mobileReference=mountMobileQuick({page,head,left,right,searchBox,nodes,mobileDock});
    drawCart();
    refreshPay();
  }
  const orderLabels = {
    all: 'Tất cả đơn', web: 'Đơn web', pending: 'Chờ xử lý', packing: 'Đang đóng hàng',
    waiting_delivery: 'Đợi giao', completed: 'Hoàn thành', cancelled: 'Đã hủy',
  };
  const orderBoardCache=createPosOrderBoardCache();
  let orderBoardInFlight=null,orderBoardApplied=null,orderBoardSearchTimer=null;
  const boardCriteria=()=>({registerId:st.orderRegisterId||st.register?.id,status:st.orderStatus,query:st.orderQuery,filters:{...st.orderFilters}});
  const applyBoardCriteria=c=>{st.orderRegisterId=c.registerId;st.orderStatus=c.status;st.orderQuery=c.query;st.orderFilters={...c.filters};};
  function syncOrderBoardFeedback(){
    const box=nodes.orderBoard;if(!box)return;
    box.setAttribute('aria-busy',String(st.orderBoardLoading));
    for(const n of box.querySelectorAll('button,input,select')){
      if(n.type==='search')continue;
      if(st.orderBoardLoading){if(n.dataset.boardLocked!=='1'){n.dataset.boardDisabled=n.disabled?'1':'0';n.dataset.boardLocked='1';}n.disabled=true;}
      else if(n.dataset.boardLocked==='1'){n.disabled=n.dataset.boardDisabled==='1';delete n.dataset.boardLocked;delete n.dataset.boardDisabled;}
      if(n.dataset.orderStatus){const active=n.dataset.orderStatus===st.orderStatus;n.classList.toggle('active',active);n.setAttribute('aria-pressed',String(active));n.setAttribute('aria-busy',String(active&&st.orderBoardLoading));}
    }
    const feedback=nodes.orderBoardFeedback;if(!feedback)return;
    feedback.replaceChildren();feedback.hidden=!st.orderBoardLoading&&!st.orderBoardError;
    if(st.orderBoardLoading)feedback.append(el('span','',st.orderBoard?'Đang lọc: '+orderLabels[st.orderStatus]+'…':'Đang tải đơn hàng…'));
    else if(st.orderBoardError){const failed=st.orderBoardError;feedback.append(el('span','danger-text','Chưa đổi được bộ lọc: '+failed.message+'. Đang giữ kết quả trước đó.'),button('Thử lại','btn secondary small',()=>{if(st.orderBoardLoading)return;applyBoardCriteria(failed.criteria);loadOrderBoard();}));}
  }
  async function loadOrderBoard(useCache=false) {
    if (!st.register) return;
    const criteria=boardCriteria(),owner=user()?.id||'',sellingRegister=st.register.id;
    const p=new URLSearchParams({registerId:criteria.registerId,status:criteria.status});if(criteria.query)p.set('q',criteria.query);
    for(const [key,value]of Object.entries(criteria.filters))if(value)p.set(key,value);
    const key=owner+'|'+p.toString();
    if(useCache&&orderBoardInFlight?.key===key&&orderBoardInFlight.seq===st.orderBoardRequest)return orderBoardInFlight.promise;
    if(!useCache)orderBoardCache.clear();
    const seq=++st.orderBoardRequest;st.orderBoardLoading=true;st.orderBoardError=null;syncOrderBoardFeedback();
    const request={key,seq,promise:null};orderBoardInFlight=request;
    const current=()=>seq===st.orderBoardRequest&&owner===(user()?.id||'')&&sellingRegister===st.register?.id;
    request.promise=(async()=>{
      try{
        const cached=useCache?orderBoardCache.get(p,owner):null,d=cached||await api('/pos/orders?'+p);
        if(!current())return;
        if(!cached)orderBoardCache.remember(p,d,owner);
        st.orderBoard={...d,analyticsFilters:Object.fromEntries(p)};st.orderRegisterId=d.registerId;orderBoardApplied={...criteria,registerId:d.registerId};
      }catch(e){
        if(!current())return;
        if(orderBoardApplied)applyBoardCriteria(orderBoardApplied);
        if([401,403].includes(e.status)){orderBoardCache.clear();st.orderBoard=null;orderBoardApplied=null;}
        st.orderBoardError={message:e.message,criteria};
      }finally{
        if(orderBoardInFlight===request)orderBoardInFlight=null;
        if(current()){st.orderBoardLoading=false;renderOrderBoard();void contactReminder.refresh();}
      }
    })();return request.promise;
  }
  function advertisingNotice(risk) {
    if(!risk)return null;
    const box=el('section','pos-ad-risk '+risk.level),high=['budget','improve'].includes(risk.level);
    box.setAttribute('role',high?'alert':'status');
    const rate=risk.rate==null?'—':new Intl.NumberFormat('vi-VN',{maximumFractionDigits:2}).format(risk.rate)+'%';
    const title=risk.level==='check_data'?'Cần đối soát dữ liệu web → GHN trước khi đánh giá quảng cáo':risk.level==='budget'?'Cảnh báo: rà soát cắt giảm ngân sách quảng cáo':risk.level==='improve'?'Cần cải thiện tỷ lệ đơn web':risk.level==='insufficient'?'Chưa đủ mẫu để đánh giá quảng cáo':'Tỷ lệ huỷ / hoàn đơn web dưới ngưỡng cảnh báo';
    box.append(el('strong','',title),el('p','',`${risk.unsuccessful}/${risk.ended} đơn web đã kết thúc bị huỷ/hoàn/thất bại (${rate}); còn ${risk.pending} đơn đang xử lý.`));
    if(risk.excludedDeleted)box.append(el('p','pos-note',`Không tính ${risk.excludedDeleted} đơn đã xoá trên website vào tỷ lệ quảng cáo; vẫn giữ trong danh sách để đối soát.`));
    const advice=risk.level==='check_data'?'Chưa ghi nhận đơn web giao thành công trong tập đang lọc. Cần đối chiếu đầy đủ các đơn website tạo trực tiếp trên GHN, trạng thái giao/hoàn và đơn đã xoá. Tỷ lệ hiện tại chỉ phản ánh dữ liệu CRM đã nhận; chưa dùng để đề nghị cắt ngân sách.':risk.level==='budget'?'Tỷ lệ từ 20%: đề nghị xem xét giảm hoặc tạm dừng ngân sách quảng cáo nguồn liên quan, rà soát các lý do chính và cải thiện về dưới 10% huỷ/hoàn trước khi tăng ngân sách.':risk.level==='improve'?'Tỷ lệ từ 10%: yêu cầu rà soát lý do huỷ, chất lượng khách và khâu xử lý/giao hàng để đưa tỷ lệ huỷ/hoàn về dưới 10%.':risk.level==='insufficient'?'Cần ít nhất 30 đơn web đã kết thúc trong kỳ mới áp ngưỡng cảnh báo.':'Tiếp tục theo dõi; ngưỡng cần cải thiện là 10%, ngưỡng rà soát ngân sách là 20% khi có ít nhất 30 đơn web đã kết thúc.';
    box.append(el('p','',advice),el('p','pos-note','Khuyến nghị tham khảo, không tự đổi ngân sách. Đơn web chưa được xác định theo chiến dịch quảng cáo; cần đối chiếu nguồn khách và nguyên nhân trước khi quyết định.'));
    return box;
  }
  function showCancellationAnalytics(d) {
    const a = d.analytics;
    if (!a) return;
    const title = 'Tổng quan huỷ đơn và kết quả xử lý', m = modal(title);
    m.dlg.classList.add('pos-cancellation-modal');
    m.dlg.setAttribute('aria-label', title);
    const pct = n => n == null ? 'Chưa có dữ liệu' : new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 }).format(n) + '%';
    const filters = d.analyticsFilters || {};
    const register = (d.registers || []).find(r => r.id === d.registerId)?.name || 'Cửa hàng đang chọn';
    m.body.append(el('p', 'pos-note', register), el('p', 'pos-note',
      `Kỳ đơn tạo: ${filters.from || d.windowFrom || 'Từ đầu'} → ${filters.to || 'Không giới hạn ngày kết thúc'}. Theo nguồn, nhân viên và từ khoá đang lọc; không áp dụng thẻ trạng thái hoặc bộ lọc thanh toán.`));
    const grid = el('div', 'pos-cancellation-kpis');
    const metrics = [
      ['Tổng đơn', a.total], ['Đã hoàn thành', a.completed], ['Huỷ / hoàn / thất bại', a.unsuccessful], ['Đang xử lý', a.pending],
      ['Huỷ / hoàn trên tổng đơn', pct(a.unsuccessfulRate)], ['Hoàn thành trên tổng đơn', pct(a.successRate)],
      ['Thành công trên đơn đã kết thúc', pct(a.closedSuccessRate)],
    ];
    for (const [label, value] of metrics) {
      const item = el('div');
      item.append(el('strong', '', value), el('span', '', label));
      grid.append(item);
    }
    const adRisk=advertisingNotice(a.advertising);if(adRisk)m.body.append(adRisk);
    m.body.append(grid, el('p', 'pos-note', 'Đơn đang xử lý chưa được coi là thành công. Tỷ lệ thành công trên đơn đã kết thúc = hoàn thành ÷ (hoàn thành + huỷ/hoàn/thất bại). Không coi tỷ lệ này là lỗi của nhân viên.'));
    const kindNames = { cancelled: 'Đã huỷ', returned: 'Hoàn / đang hoàn hàng', refunded: 'Đã hoàn tiền', failed: 'Thất bại / mất / hỏng hàng' };
    m.body.append(el('h3', '', 'Phân loại kết quả không thành công'));
    for (const k of a.kinds) m.body.append(el('p', '', `${kindNames[k.kind] || 'Chưa phân loại'}: ${k.count} đơn`));
    m.body.append(el('h3', '', 'Lý do huỷ đã ghi nhận'));
    const table = el('table', 'data-table'), head = el('tr'), thead = el('thead'), tbody = el('tbody');
    for (const name of ['Lý do', 'Số đơn', '% đơn huỷ / hoàn']) head.append(el('th', '', name));
    thead.append(head);
    for (const r of a.reasons) {
      const tr = el('tr');
      tr.append(el('td', '', r.reason), el('td', 'num', r.count), el('td', 'num', pct(a.unsuccessful ? 100 * r.count / a.unsuccessful : null)));
      tbody.append(tr);
    }
    table.append(thead, tbody);
    const wrap = el('div', 'table-wrap'); wrap.append(table); m.body.append(wrap);
    if (!a.unsuccessful) m.body.append(el('p', 'pos-note', 'Chưa có đơn huỷ / hoàn trong kỳ này.'));
    m.body.append(el('p', 'pos-note', `${a.missingReasons} đơn chưa ghi nhận lý do. Lý do đơn web lấy từ nhật ký huỷ tại CRM nếu có. Trạng thái website/GHN không tự suy ra lý do. Đơn web chưa gắn nhân viên bán.`));
    m.body.append(el('h3', '', 'Ngưỡng cảnh báo tham khảo'), el('p', 'pos-note', 'Chỉ xem xét quảng cáo khi có ít nhất 30 đơn web đã kết thúc trong kỳ: tỷ lệ huỷ/hoàn trên đơn web đã kết thúc từ 10% cần cải thiện, từ 20% cảnh báo rà soát ngân sách. Đây là ngưỡng thử nghiệm, chưa phải quy định phạt; phải đối chiếu nguồn đơn, khách hàng, hàng hoá và vận chuyển trước khi quy trách nhiệm.'));
    m.show();
  }
  function renderOrderBoard() {
    const box = nodes.orderBoard;
    if (!box) return;
    box.replaceChildren();
    const head = el('div', 'pos-order-head'), title = el('div');
    title.append(el('h2', '', 'Đơn hàng cửa hàng'), el('p', 'pos-note', 'Theo dõi đơn Lock và Minh Long theo đúng quầy phát sinh.'));
    head.append(title);
    const d = st.orderBoard;nodes.reference?.updateWebCount(st.orderBoardError?null:d?.counts?.web);if(nodes.pcWeb)nodes.pcWeb.textContent='Đơn web · '+(d?.counts?.web??'…');
    if (d?.registers?.length > 1) {
      const reg = select(d.registers.map(r => [r.id, r.name]), st.orderRegisterId || d.registerId);
      reg.setAttribute('aria-label', 'Lọc đơn theo cửa hàng');
      reg.addEventListener('change', () => { if(st.orderBoardLoading)return;st.orderRegisterId = reg.value; st.orderFilters.ownerId = ''; run(()=>loadOrderBoard(true)); });
      head.append(reg);
    }
    box.append(head);
    nodes.orderBoardFeedback=el('div','pos-order-feedback');nodes.orderBoardFeedback.setAttribute('role','status');nodes.orderBoardFeedback.setAttribute('aria-live','polite');
    if (!d) { box.append(nodes.orderBoardFeedback);syncOrderBoardFeedback(); return; }
    const filters = el('div', 'pos-order-filters');
    const addFilter = (labelText, key, choices, type = '') => {
      const label = el('label'), caption = el('span', 'pos-note', labelText);
      const input = choices ? select(choices, st.orderFilters[key]) : el('input');
      if (type) { input.type = type; input.value = st.orderFilters[key]; }
      input.setAttribute('aria-label', labelText);
      input.addEventListener('change', () => { if(st.orderBoardLoading)return;st.orderFilters[key] = input.value; run(()=>loadOrderBoard(true)); });
      label.append(caption, input); filters.append(label);
    };
    addFilter('Nguồn đơn', 'source', [['all', 'Tất cả nguồn'], ['pos', 'POS tại quầy'], ['web', 'Đơn website'], ['cod', 'POS giao COD']]);
    addFilter('Nhân viên bán', 'ownerId', [['', 'Tất cả nhân viên'], ...(d.owners || []).map(o => [o.id, o.name])]);
    addFilter('Từ ngày', 'from', null, 'date');
    addFilter('Đến ngày', 'to', null, 'date');
    addFilter('Thanh toán', 'payment', [['all', 'Tất cả thanh toán'], ['paid', 'Đã thanh toán đủ'], ['debt', 'Còn nợ'], ['unknown', 'Chưa rõ thanh toán']]);
    filters.append(button('Xóa bộ lọc', 'btn secondary', () => {
      if(st.orderBoardLoading)return;
      st.orderFilters = { source: 'all', ownerId: '', from: '', to: '', payment: 'all' };
      st.orderQuery = ''; st.orderStatus = 'all'; run(()=>loadOrderBoard(true));
    }));
    box.append(filters);
    const summary = el('div', 'pos-order-summary');
    summary.append(el('span', '', 'Doanh thu đơn theo bộ lọc (gồm VAT)'));
    if (!d.totals?.length) summary.append(el('strong', '', money(0)));
    for (const t of d.totals || []) {
      const amount = n => t.currency === 'VND' ? money(n) : new Intl.NumberFormat('vi-VN', { style: 'currency', currency: /^[A-Z]{3}$/.test(t.currency) ? t.currency : 'VND' }).format(n);
      const group = el('div');
      group.append(el('strong', '', amount(t.revenue)), el('p', 'pos-note', `${t.orders} đơn · Đã thu ${amount(t.paid)} · Còn nợ ${amount(t.outstanding)}${t.unknownPayment ? " · " + t.unknownPayment + " đơn chưa đối soát" : ""}`));
      if (t.unknownPayment) group.append(el('p', 'pos-note', `${t.unknownPayment} đơn web chưa có dữ liệu thu tiền; chưa cộng vào đã thu/còn nợ.`));
      summary.append(group);
    }
    summary.append(el('p', 'pos-note', 'Không tính đơn đã hủy. Tổng giá trị đơn, chưa trừ trả hàng/hoàn tiền. Đơn web chưa gắn nhân viên bán.'));
    box.append(summary);
    const cards = el('div', 'pos-order-counts');
    // "Đơn web": đơn website còn cần xử lý (chưa hoàn thành / chưa huỷ) – có đơn thì số đỏ nhấp nháy để nhân viên thấy ngay.
    for (const id of ['all', 'web', 'pending', 'packing', 'waiting_delivery', 'completed', 'cancelled']) {
      const n = d.counts[id] || 0, alert = id === 'web' && n > 0;
      const b = button('', 'pos-order-count' + (st.orderStatus === id ? ' active' : '') + (id === 'web' ? ' pos-order-web' : '') + (alert ? ' has-alert' : ''), () => {
        if(st.orderBoardLoading||st.orderStatus===id)return;st.orderStatus = id; run(()=>loadOrderBoard(true));
      });
      b.dataset.orderStatus=id;
      b.append(el('strong', alert ? 'pos-web-badge' : '', n), el('span', '', orderLabels[id]));
      if (alert) b.setAttribute('aria-label', `Đơn web: ${n} đơn cần xử lý`);
      cards.append(b);
    }
    if(d.analytics){const a=d.analytics,pct=a.successRate==null?'—':new Intl.NumberFormat('vi-VN',{maximumFractionDigits:1}).format(a.successRate)+'%';const report=button('','pos-order-count pos-cancellation-report',()=>showCancellationAnalytics(d));report.setAttribute('aria-label','Xem tỷ lệ hoàn thành và lý do huỷ đơn');report.append(el('strong','',pct),el('span','','Tỷ lệ hoàn thành'));cards.append(report);}
    box.append(cards,nodes.orderBoardFeedback,contactReminder.banner);
    const adRisk=advertisingNotice(d.analytics?.advertising);if(adRisk)box.append(adRisk);
    const search = el('input', 'pos-order-search');
    search.type = 'search'; search.placeholder = 'Tìm số đơn, khách hàng, điện thoại, nhân viên…'; search.value = st.orderQuery;
    search.setAttribute('aria-label', 'Tìm đơn hàng cửa hàng');
    nodes.orderBoardSearch=search;
    search.addEventListener('input', () => { clearTimeout(orderBoardSearchTimer);st.orderQuery=search.value.trim();++st.orderBoardRequest;const owner=user()?.id;orderBoardSearchTimer=setTimeout(()=>{if(owner!==user()?.id||nodes.orderBoardSearch!==search)return;run(()=>loadOrderBoard(true));},250); });
    box.append(search);
    const list = el('div', 'pos-order-list');
    if (!d.orders.length) list.append(el('p', 'pos-note', 'Không có đơn trong trạng thái này.'));
    for (const o of d.orders) {
      const row = el('div', 'pos-order-row');
      if(o.external)row.dataset.webOrderId=o.id;
      row.tabIndex = 0; row.setAttribute('role', 'button');
      const source = el('span', 'pos-note', (o.ownerName || 'Chưa có nhân viên') + ' · ' + (o.external ? 'Đơn website' : o.fulfillmentMode === 'cod' ? 'Giao COD' : 'Nhận tại quầy'));
      const shipments = o.external
        ? (o.ghnOrderCode ? [{ trackingCode: o.ghnOrderCode, trackingStatus: o.ghnStatus }] : [])
        : (o.ghnShipments || []);
      for (const shipment of shipments) {
        source.append(el('small', 'pos-order-shipping', `GHN ${shipment.trackingCode} · ${ghnStatusLabel(shipment.trackingStatus)}`));
      }
      if (!shipments.length && (o.external || o.fulfillmentMode === 'cod')) {
        source.append(el('small', 'pos-order-shipping', o.external && o.ghnStatus
          ? `Chưa có mã GHN · ${ghnStatusLabel(o.ghnStatus)}`
          : 'Chưa tạo GHN'));
      }
      row.append(
        el('b', '', o.orderNo),
        el('span', '', o.customerName + ' · ' + money(o.total)),
        source,
        el('span', 'pos-order-state', orderLabels[o.bucket] + (o.bucket === 'cancelled' ? '' : ' · ' + (o.paymentStatusLabel || { paid: 'Đã thanh toán', debt: 'Còn nợ', unknown: 'Chưa rõ thanh toán' }[o.paymentStatus] || ''))),
      );
      const open = () => {if(st.orderBoardLoading)return;if(o.external&&workspace.mode==='delivery')return go('#/pos?webOrderId='+encodeURIComponent(o.id));return go(orderOpenHref({...o,channel:o.external?'web':'pos',id:o.external?'web:'+o.id:o.id}));};
      row.addEventListener('click', open);
      row.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
      if (o.external && o.actionsAvailable && o.bucket === 'pending' && !o.ghnOrderCode) {
        const ship = button('Xử lý GHN', 'btn secondary small pos-order-quick-ghn', e => {
          e.stopPropagation();
          if (st.orderBoardLoading || ship.disabled) return;
          ship.disabled = true;
          try {
            const popup = showGhnAddress(o);
            popup.dlg.addEventListener('close', () => { ship.disabled = st.orderBoardLoading; });
          } catch (error) {
            ship.disabled = false;
            toast(error.message, 'err');
          }
        });
        ship.setAttribute('aria-label', 'Xử lý GHN đơn ' + o.orderNo);
        ship.addEventListener('keydown', e => e.stopPropagation());
        row.append(ship);
      }
      if (!o.external && o.bucket === 'cancelled' && Number(o.cancelledReturnQty) > 0) {
        const receive = busyButton('Nhận hàng hoàn', 'btn primary small pos-receive-cancelled', 'Đang nhận…', async () => {
          if (!await confirmBox(`Xác nhận đã nhận hàng hoàn của đơn ${o.orderNo} về kho? Hệ thống sẽ cộng lại ${Number(o.cancelledReturnQty).toLocaleString('vi-VN')} sản phẩm vào sổ kho.`, { title: 'Nhận hàng hoàn', ok: 'Xác nhận đã nhận' })) return;
          const result = await api('/pos/orders/' + encodeURIComponent(o.id) + '/receive-cancelled-stock', 'POST', {});
          toast(result.replayed ? 'Hàng của đơn này đã được nhập hoàn trước đó.' : 'Đã nhận hàng hoàn và cộng lại sổ kho.', 'ok');
          await loadOrderBoard();
        });
        receive.addEventListener('click', e => e.stopPropagation());
        receive.addEventListener('keydown', e => e.stopPropagation());
        row.append(receive);
      }
      list.append(row);
    }
    box.append(list);contactReminder.paint();
    if (d.nextOffset != null) {
      box.append(busyButton(`Xem thêm (${d.orders.length}/${d.totalOrders} đơn)`, 'btn secondary pos-order-more', 'Đang tải…', async () => {
        if(st.orderBoardLoading)return;
        const p = new URLSearchParams({ registerId: st.orderRegisterId || st.register.id, status: st.orderStatus, offset: String(d.nextOffset) });
        if (st.orderQuery) p.set('q', st.orderQuery);
        for (const [key, value] of Object.entries(st.orderFilters)) if (value) p.set(key, value);
        const request = st.orderBoardRequest, more = await api('/pos/orders?' + p);
        if (request !== st.orderBoardRequest || st.orderBoard !== d) return;
        st.orderBoard = { ...d, orders: [...d.orders, ...more.orders], nextOffset: more.nextOffset };
        renderOrderBoard();
      }));
    }
    syncOrderBoardFeedback();
    if (d.windowFrom) box.append(el('p', 'pos-note', `Đơn đã hoàn tất / đã huỷ: hiển thị từ ${d.windowFrom.split('-').reverse().join('/')}. Chọn "Từ ngày" để xem cũ hơn; đơn còn dang dở luôn hiện.`));
  }
  function showWebOrder(o) {
    const m = modal(o.orderNo + ' · ' + (o.source === 'lock' ? 'Web LocknLock' : 'Web Minh Long'));
    m.body.append(el('p', '', o.customerName + (o.phone ? ' · ' + o.phone : '')), el('p', '', o.address || 'Chưa có địa chỉ'), el('b', '', money(o.total)));
    let lines = []; try { lines = JSON.parse(o.lines || '[]'); } catch {}
    for (const x of lines) m.body.append(el('p', 'pos-note', `${x.sku || ''} · ${x.name || ''} × ${x.quantity || 0}`));
    m.body.append(webOrderFinancialSummary(o.financials, o.currency || 'VND'));
    m.body.append(el('p', 'pos-note', 'Phương thức: ' + (o.paymentMethod || 'Chưa cập nhật')));
    if(o.paymentStatusLabel)m.body.append(el('p','pos-note',o.paymentStatusLabel));
    if(o.orderCodSettlement || o.ghnOrderCode)m.body.append(el('p','pos-note',webCodReconciliation(o)));
    if (o.ghnOrderCode) m.body.append(
      el('p', '', 'Mã vận đơn GHN: ' + o.ghnOrderCode),
      el('p', 'pos-note', 'Trạng thái GHN: ' + ghnStatusLabel(o.ghnStatus) + (o.ghnFee ? ' · Phí: ' + money(o.ghnFee) : '')),
      ghnPortalLink(o.ghnOrderCode),
    );
    m.dlg.classList.add('pos-web-order-modal');
    // Nút chính (tạo vận đơn khi chờ xử lý, hoàn thành khi đang giao) chiếm cả dòng; Hoàn thành / Huỷ / Đóng chia đều dòng dưới.
    const actions = el('div', 'pos-actions pos-web-actions'), open = o.actionsAvailable && !['completed', 'cancelled'].includes(o.bucket), ghn = open && o.bucket === 'pending' && !o.ghnOrderCode;
    // Sổ kho đơn web theo GHN (web-order-stock.ts): đã lấy hàng → tự trừ kho quầy; đã hoàn về shop → tự cộng lại.
    const stockText={none:'Kho: chưa trừ – tự trừ kho quầy khi GHN báo đã lấy hàng.',issued:'Kho: đã trừ kho quầy (GHN đã lấy hàng).',returned:'Kho: đã cộng lại kho quầy (GHN đã hoàn về shop).',
      blocked:'Kho: chưa trừ được – cần đối soát. '+(o.stockNote||''),legacy:'Kho: đơn trước khi ghi sổ kho đơn web – đối soát theo hồ sơ.'}[o.stockStatus];
    if(stockText)m.body.append(el('p',o.stockStatus==='blocked'?'pos-note danger-text':'pos-note',stockText));
    else if(o.warehouseReconciliationRequired)m.body.append(el('p','pos-note','Kho: cần đối soát chứng từ nhập/xuất. Trạng thái GHN chỉ xác nhận tình trạng giao hàng.'));
    if (ghn) actions.append(button('Chọn địa chỉ & tạo vận đơn GHN', 'btn primary pos-web-main', () => { m.close(); showGhnAddress(o); }));
    if (open) {
      if(!o.warehouseReconciliationRequired)actions.append(busyButton('Hoàn thành', ghn ? 'btn secondary' : 'btn primary pos-web-main', 'Đang hoàn thành…', async () => {
        if (!await confirmBox(o.ghnDirect ? `Xác nhận đơn ${o.orderNo} đã hoàn thành? CRM ghi nhận hoàn thành; website Minh Long chưa có cầu nối nên cập nhật trạng thái trên website bằng tay.` : `Xác nhận đơn ${o.orderNo} đã hoàn thành? Website sẽ chuyển đơn sang "Hoàn thành".`, { title: 'Hoàn thành đơn website', ok: 'Hoàn thành' })) return;
        await api('/pos/web-orders/' + encodeURIComponent(o.id) + '/action', 'POST', { action: 'complete' }); m.close(); toast('Đã hoàn thành đơn ' + o.orderNo + '.', 'ok'); await loadOrderBoard();
      }));
      actions.append(button('Huỷ đơn', 'btn danger-outline', () => { m.close(); cancelWebOrder(o); }));
    }
    const documentLink=el('a','btn secondary','Mở đơn trong CRM');documentLink.href='#/orders/'+encodeURIComponent('web:'+o.id);documentLink.addEventListener('click',m.close);actions.append(documentLink,button('Đóng','btn secondary',m.close));
    m.body.append(actions);
    m.show();
    const route=location.hash, owner=user()?.id, register=st.register?.id;
    const current=()=>m.dlg.open && location.hash===route && user()?.id===owner && st.register?.id===register;
    const syncNote=el('p','pos-note','Trạng thái được đọc lại từ CRM mỗi 15 giây.');
    m.body.insertBefore(syncNote,actions);
    let timer;
    async function refresh(){
      if(!current())return;
      if(!document.hidden && !m.dlg.dataset.busy){
        try{
          const detail=await api('/orders/'+encodeURIComponent('web:'+o.id),'GET',undefined,{fresh:true});
          if(!current())return;
          if(m.dlg.dataset.busy){timer=setTimeout(refresh,15000);return;}
          if(detail.document.webOrderId!==o.id){m.close();return;}
          const next=webDeliveryOrder(detail);
          if(JSON.stringify(next)!==JSON.stringify(o)){
            m.close();
            showWebOrder(next);
            return;
          }
          syncNote.textContent='Đã kiểm tra CRM lúc '+new Date().toLocaleTimeString('vi-VN')+'.';
        }catch(error){
          if(!current())return;
          if(error.status===401 || error.status===403 || error.status===404){m.close();return;}
          syncNote.textContent='Chưa cập nhật được từ CRM. Đang hiển thị dữ liệu lần trước.';
        }
      }
      if(current())timer=setTimeout(refresh,15000);
    }
    timer=setTimeout(refresh,15000);
    m.dlg.addEventListener('close',()=>clearTimeout(timer),{once:true});
  }
  /** Nhân viên: xin Manager huỷ (máy chủ chặn huỷ khi chưa được duyệt). Manager: vào thẳng form huỷ. Trả về modal ngay để người gọi gắn sự kiện. */
  function cancelWebOrder(o) {
    if (user()?.role === 'manager') return cancelWebOrderForm(o);
    const m = formModal('Huỷ đơn web · ' + o.orderNo), info = el('p', '', o.customerName + ' · ' + money(o.total));
    const back = button('Quay lại', 'btn secondary', () => { m.close(); showWebOrder(o); });
    const render = async () => {
      try {
        const g = await cancelGate({ api, toast, targetType: 'web_order', targetId: o.id, onChanged: render, onCancelNow: async () => { m.close(); cancelWebOrderForm(o); } });
        m.form.replaceChildren(info, ...(g.panel ? [g.panel] : []), back);
      } catch (e) { m.form.replaceChildren(info, el('p', 'error', e.message || 'Chưa tải được yêu cầu huỷ.'), back); }
    };
    m.form.append(info, el('p', 'pos-note', 'Đang tải…'), back);
    m.show(); void render(); return m;
  }
  /** Huỷ đơn website: bắt buộc lý do (≥ 3 ký tự) – gửi website + ghi nhật ký. Form khoá trong lúc gửi; lỗi thì giữ lý do để gửi lại. */
  function cancelWebOrderForm(o) {
    const m = formModal('Huỷ đơn web · ' + o.orderNo);
    const reason = el('textarea'), box = el('label', 'pos-field'), error = el('p', 'error');
    reason.rows = 3; reason.maxLength = 500; reason.required = true; reason.placeholder = 'Ví dụ: Khách đổi ý, hết hàng, trùng đơn…';
    reason.setAttribute('aria-label', 'Lý do huỷ đơn'); error.setAttribute('role', 'alert');
    box.append(el('span', '', 'Lý do huỷ (bắt buộc)'), reason);
    const submit = el('button', 'btn danger', 'Huỷ đơn'); submit.type = 'submit';
    const back = button('Quay lại', 'btn secondary', () => { if (!m.dlg.dataset.busy) { m.close(); showWebOrder(o); } });
    const foot = el('div', 'pos-actions'); foot.append(back, submit);
    m.form.append(el('p', '', o.customerName + ' · ' + money(o.total) + (o.ghnOrderCode ? ' · vận đơn GHN ' + o.ghnOrderCode : '')), box, error, foot);
    m.form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (m.dlg.dataset.busy) return;
      const text = reason.value.trim();
      if (text.length < 3) { error.textContent = 'Nhập lý do huỷ đơn (ít nhất 3 ký tự).'; reason.focus?.(); return; }
      error.textContent = ''; m.lock(true, submit, 'Đang huỷ…');
      try {
        await api('/pos/web-orders/' + encodeURIComponent(o.id) + '/action', 'POST', { action: 'cancel', reason: text });
        m.lock(false, submit); m.close(); toast('Đã huỷ đơn ' + o.orderNo + (o.ghnOrderCode ? ' và vận đơn GHN.' : '.'), 'ok'); await run(loadOrderBoard);
      } catch (ex) { m.lock(false, submit); error.textContent = ex.message || 'Chưa huỷ được đơn.'; }
    });
    m.show(); reason.focus?.();return m;
  }
  /** Đơn website chờ xử lý: chọn địa chỉ chuẩn GHN → kiểm tra lại → tạo vận đơn. Form khoá trong lúc gửi; lỗi thì giữ dữ liệu để sửa. */
  function showGhnAddress(o) {
    const m = formModal('Hoàn thiện địa chỉ GHN · ' + o.orderNo);
    m.dlg.classList.add('pos-step-modal');
    // Web Minh Long chưa có cầu nối: CRM tự tạo vận đơn bằng tài khoản GHN Minh Long nên hỏi thêm tiền thu hộ / khối lượng / cách xem hàng.
    const direct = !!o.ghnDirect,shopLabel=o.source==='lock'?'LocknLock':'Minh Long';
    const intro = el('p', 'pos-note pos-step-intro', direct
      ? 'CRM tạo vận đơn bằng tài khoản GHN '+shopLabel+'. Kiểm tra tiền thu hộ (đơn đã thanh toán online nhập 0) và khối lượng.'
      : 'Thông tin khách, điện thoại, sản phẩm, COD và khối lượng được giữ nguyên. Chỉ cần chọn lại địa chỉ giao hàng.');
    const cod = field('Tiền thu hộ (COD)', 'number', o.paymentReviewRequired ? '' : String(o.suggestedCod ?? o.total ?? 0)), weight = field('Khối lượng (gram)', 'number', '1000');
    const paymentReview=field('Đã đối chiếu tiền thực nhận và COD trên website/GHN (không ghi nhận phiếu thu)', 'checkbox');
    paymentReview.input.checked=false;
    if(o.paymentReviewRequired){cod.input.required=direct;cod.input.placeholder='Nhập COD sau khi đối chiếu';}
    cod.input.min = '0'; cod.input.max = String(Math.round(o.total || 0)); cod.input.step = '1'; cod.input.inputMode = 'numeric';
    weight.input.min = '1'; weight.input.max = '50000'; weight.input.step = '1'; weight.input.inputMode = 'numeric';
    const requiredNote = el('select'), requiredBox = el('label', 'pos-field');
    requiredNote.setAttribute('aria-label', 'Cho khách xem hàng');
    for (const [v, t] of Object.entries({ CHOXEMHANGKHONGTHU: 'Cho xem hàng, không cho thử', CHOTHUHANG: 'Cho thử hàng', KHONGCHOXEMHANG: 'Không cho xem hàng' })) { const op = el('option', '', t); op.value = v; requiredNote.append(op); }
    requiredNote.value = 'CHOXEMHANGKHONGTHU';
    requiredBox.append(el('span', '', 'Khi giao'), requiredNote);
    const serverError = el('p', 'error pos-step-error'); serverError.setAttribute('role', 'alert');
    const address = field('Số nhà, tên đường', 'text', o.ghnAddress?.addressLine || o.address || '');
    address.input.required = true; address.input.placeholder = 'Ví dụ: 123 Nguyễn Trãi';
    const ghn = ghnLocationFields(async (extra = {}) => (await api('/pos/web-orders/' + encodeURIComponent(o.id) + '/action', 'POST', { action: 'locations', ...extra })).locations);
    const editView = el('div', 'pos-step-body'), section = el('section', 'pos-step-section'), grid = el('div', 'pos-step-grid');
    grid.append(ghn.province.box, ghn.district.box, ghn.ward.box);
    section.append(el('h3', '', 'Địa chỉ giao (chuẩn GHN)'), address.box, grid, ghn.retry);
    editView.append(intro, section);
    if(o.paymentReviewRequired)editView.append(el('p','pos-note','Website báo đã thanh toán nhưng CRM chưa có chứng từ đối soát. Không tự coi đã thu đủ hoặc tự thu lại toàn bộ.'),paymentReview.box);
    if (direct) { const shipBox = el('section', 'pos-step-section'), shipGrid = el('div', 'pos-step-grid'); shipGrid.append(cod.box, weight.box, requiredBox); shipBox.append(el('h3', '', 'Vận đơn GHN '+shopLabel), shipGrid); editView.append(shipBox); }
    const review = el('div', 'pos-step-body pos-step-review'); review.hidden = true;
    const submit = el('button', 'btn primary', 'Kiểm tra lại'); submit.type = 'submit';
    let reviewing = false;
    const edit = () => { reviewing = false; editView.hidden = false; review.hidden = true; back.textContent = 'Đóng'; submit.textContent = 'Kiểm tra lại'; };
    const back = button('Đóng', 'btn secondary', () => { if (m.dlg.dataset.busy) return; reviewing ? edit() : m.close(); });
    const footer = el('div', 'pos-step-footer'); footer.append(back, submit);
    m.form.append(serverError, editView, review, footer);
    m.form.addEventListener('submit', async e => {
      e.preventDefault();
      if (m.dlg.dataset.busy) return;
      if (!address.input.value.trim() || !ghn.complete()) { serverError.textContent = 'Nhập số nhà và chọn đủ Tỉnh/Thành, Quận/Huyện, Phường/Xã.'; return; }
      if(o.paymentReviewRequired&&(!paymentReview.input.checked||(direct&&!cod.input.value.trim()))){serverError.textContent='Đối chiếu tiền thực nhận, nhập rõ COD và đánh dấu đã kiểm tra trước khi tạo vận đơn.';return;}
      const codValue = Number(cod.input.value), weightValue = Number(weight.input.value);
      if (direct && (!Number.isFinite(codValue) || codValue < 0 || codValue > Math.round(o.total || 0))) { serverError.textContent = 'Tiền thu hộ phải từ 0 đến tổng đơn.'; return; }
      if (direct && (!Number.isInteger(weightValue) || weightValue < 1 || weightValue > 50000)) { serverError.textContent = 'Khối lượng phải từ 1 đến 50.000 gram.'; return; }
      serverError.textContent = '';
      if (!reviewing) {
        reviewing = true;
        const list = el('dl', 'pos-review-list');
        for (const [k, v] of [['Khách', o.customerName + (o.phone ? ' · ' + o.phone : '')], ['Địa chỉ', ghn.fullAddress(address.input.value)], ['Tổng đơn', money(o.total)],
          ...(direct ? [['Thu hộ (COD)', money(codValue)], ['Khối lượng', weightValue.toLocaleString('vi-VN') + ' g'], ['Khi giao', requiredNote.selectedOptions?.[0]?.textContent || requiredNote.value]] : [])]) list.append(el('dt', '', k), el('dd', '', v));
        review.replaceChildren(el('p', 'pos-note pos-step-intro', 'Kiểm tra lần cuối địa chỉ trước khi tạo vận đơn GHN.'), list);
        editView.hidden = true; review.hidden = false; back.textContent = '← Sửa địa chỉ'; submit.textContent = 'Xác nhận & tạo vận đơn GHN';
        return;
      }
      m.lock(true, submit, 'Đang tạo vận đơn GHN…');
      let result;
      try {
        result = await api('/pos/web-orders/' + encodeURIComponent(o.id) + '/action', 'POST', { action: 'confirm',paymentReviewed:paymentReview.input.checked,webRevision:o.webRevision??0,addressLine: address.input.value.trim(),
          provinceId: ghn.province.select.value, provinceName: ghn.chosen(ghn.province.select), districtId: ghn.district.select.value, districtName: ghn.chosen(ghn.district.select), wardCode: ghn.ward.select.value, wardName: ghn.chosen(ghn.ward.select),
          ...(direct ? { codAmount: Number(cod.input.value), ghnWeight: Number(weight.input.value), ghnRequiredNote: requiredNote.value } : {}) });
      } catch (err) {
        m.lock(false, submit);
        if (err.code === 'address_invalid') edit();
        serverError.textContent = err.message || 'Chưa tạo được vận đơn. Giữ nguyên thông tin và kiểm tra kết quả trước khi gửi lại.';
        return;
      }
      m.lock(false, submit); m.close(); toast('Đã lưu địa chỉ và tạo vận đơn GHN.', 'ok');
      const done = modal('Đã tạo vận đơn GHN');
      const crmLink=el('a','btn secondary','Mở đơn trong CRM');crmLink.href='#/orders/'+encodeURIComponent('web:'+o.id);crmLink.addEventListener('click',done.close);
      done.body.append(crmLink,
        el('p', '', 'Mã vận đơn: ' + (result.ghnOrderCode || 'Đã tạo thành công')),
        ghnPortalLink(result.ghnOrderCode || ''),
        button('Đóng', 'btn secondary', done.close),
      );
      done.show(); await run(loadOrderBoard);
    });
    m.show();
    run(() => ghn.prefill(o.ghnAddress || {}));
    return m;
  }
  let printingTemporary = false;
  async function printTemporary() {
    if (!st.cart.length || !active()) return toast('Mở ca và chọn hàng trước.', 'err');
    if (printingTemporary) return;
    printingTemporary = true;
    const b = nodes.temp, label = b?.textContent;
    if (b) { b.disabled = true; b.textContent = 'Đang in…'; }
    try {
      const d = await api('/pos/preview', 'POST', payload());
      if (d.giftChallenge || giftMissing(d)) throw Error('Xác nhận quà tặng trước khi in.');
      // QR đang mở của đúng giỏ (còn hạn, chưa thu) in kèm bill tạm; buildPosPrint còn kiểm lại số tiền.
      const qr = st.qr && !st.qr.paid && Date.now() < Date.parse(st.qr.expiresAt) ? { url: st.qr.url, content: st.qr.content, amount: st.qr.amount } : null;
      try { printPos(qr ? { ...d, qr } : d); }
      catch { toast('Chưa in được bill tạm. Kiểm tra máy in rồi thử lại.', 'err'); }
    } finally {
      printingTemporary = false;
      if (b) b.textContent = label;
      refreshPay();
    }
  }
  function choosePricePolicy() {
    if (!st.register) return;
    const m = modal('Chọn bảng giá'), policies = st.options.policies || [];
    const choices = el('div', 'pos-price-choices');
    for (const id of [st.register.pricePolicyId, st.register.secondPricePolicyId]) {
      const name = policies.find(p => p.id === id)?.name || (id === st.register.pricePolicyId ? 'Giá bán lẻ (+ VAT)' : 'Giá bán lẻ');
      const b = button(name, 'btn secondary' + (st.policy === id ? ' active' : ''), () => {
        st.policy = id; if (nodes.policy) nodes.policy.value = id; m.close(); invalidate(); run(() => search(false));
      });
      choices.append(b);
    }
    m.body.append(choices, button('Đóng', 'btn ghost', m.close)); m.show();
  }
  async function cancelCurrentOrder() {
    if(nodes.counterEditor?.locked())return toast('Hoàn tất hoặc đối soát QR tiền cọc trước khi bỏ hóa đơn.','err');
    if (st.busy || st.pending) return;
    if(st.qr?.paid)return toast('QR đã nhận tiền. Hoàn tất hoặc đối soát trước khi tạo đơn mới.','err');
    if (!st.cart.length && !st.customer && !st.exchangeAllocationId && !st.serviceFees.length && !st.note&&!workspace.recoveryError) return;
    if (!await confirmBox('Huỷ toàn bộ đơn hiện tại?', { ok: 'Huỷ đơn' })) return;
    // Tiền đổi hàng đang giữ cho đơn này phải được nhả trên máy chủ, không chỉ xoá ở giao diện.
    if (st.exchangeAllocationId) {
      try { await api('/pos/exchanges/' + encodeURIComponent(st.exchangeAllocationId) + '/cancel', 'POST', {}); }
      catch (e) { return toast('Chưa nhả được tiền đổi hàng: ' + e.message, 'err'); }
    }
    clearDraft();workspace.tendered='';workspace.recoveryError='';
    resetPrice();
    st.cart = []; st.customer = null; st.serviceFees = []; st.shippingFee = ''; st.note = ''; st.giftInvoice=null;st.giftConsent=null; st.promotionOptOutReason = ''; st.voucher = emptyVoucher(); st.exchangeAllocationId = ''; st.preview = null; st.qr = null; st.method = 'cash';
    draw(); if (st.register) await search(false);
  }
  async function flowOrders(orderId=''){
    return openPosOrderFlows({api,toast,shift:st.shift,register:st.register,orderId,onChanged:()=>Promise.all([search(),loadOrderBoard()]),onReturns:id=>openPosReturns({api,toast,shift:st.shift,register:st.register,orderId:id,onChanged:()=>Promise.all([search(),loadOrderBoard()])})});
  }
  function requireCustomer() {
    const issue = posCustomerIssue(st.customer);
    if (!issue) return true;
    toast(issue, 'err'); st.resumePaymentAt = Date.now(); ++customerPaymentRun; chooseCustomer(true); return false;
  }
  function resumePayment() {
    const at = st.resumePaymentAt; st.resumePaymentAt = 0;
    if (!at) return;
    const version=customerPaymentRun,hash=window.location?.hash||'';
    setTimeout(() => run(async () => {
      // invalidate() schedules a second preview at 180ms. It used to supersede this awaited
      // request, leaving preview null and silently preventing the payment form from opening.
      clearTimeout(previewTimer);
      if(version!==customerPaymentRun||(window.location?.hash||'')!==hash)return;
      const expected=JSON.stringify(payload());
      await preview();
      if(version===customerPaymentRun&&(window.location?.hash||'')===hash&&JSON.stringify(payload())===expected&&!paymentModal)openPayment();
    }), 0);
  }
  function openPayment() {
    if(paymentModal?.dlg.open)return;
    if (!active() || !st.preview || !st.cart.length || st.pending || st.busy) return;
    if (!requireCustomer()) return;
    if(desktopPos()&&workspace.mode==='grid'&&nodes.counterEditor?.hasDeposit()){nodes.counterEditor.checkout();return;}
    if(desktopPos()){nodes.reference?.openCheckout();nodes.modalPay?.focus();return;}
    const m = modal('Thanh toán'); m.dlg.classList.add('pos-payment-modal');
    paymentModal = m; m.dlg.addEventListener('close', () => { if (paymentModal === m) paymentModal = null; });
    const headerMeta = el('span', 'pos-payment-meta', `Đơn hiện tại · ${st.customer?.name || 'Chưa chọn khách hàng'}`),
      due = el('section', 'pos-payment-due');
    m.body.querySelectorAll?.('h2')?.[0]?.append?.(headerMeta);
    due.append(el('span', '', 'Cần thu'), el('strong', '', money(st.preview.payable ?? st.preview.total)));
    if(nodes.mobileReference)m.body.append(due);
    renderPayment(m.body,m);m.show();
  }
  function renderPayment(host,owner=null){
    st.sepayPick = null;
    const methods = el('div', 'pos-payment-methods');
    for (const [id, name, hint] of [['cash','Tiền mặt',''],['transfer','Chuyển khoản','Tạo mã QR'],['cod','Ship COD','Thu khi giao']]) {
      const b = button('', 'pos-payment-method', () => {
        if(st.qr?.paid&&id!=='transfer')return toast('QR đã nhận tiền. Hoàn tất chuyển khoản trước khi đổi phương thức.','err');
        if (id !== 'transfer' && st.sepayPick?.qrOrderNo) return toast('Bỏ chọn khoản QR trước khi đổi phương thức.', 'err');
        st.method = id; saveDraft();drawMethods(); refreshPay();
      });
      b.dataset.method = id; b.append(el('b', '', name), hint ? el('span', '', hint) : el('span', '', 'Thanh toán tại quầy')); methods.append(b);
    }
    nodes.methods = methods;
    const tender = el('div', 'pos-payment-cash'), moneyFields = el('div', 'pos-tender'), f = field('Khách thanh toán', 'number');
    f.input.min = '0'; f.input.step = '1'; f.input.inputMode = 'numeric'; f.input.placeholder = '0'; f.input.value=workspace.tendered;f.input.addEventListener('input',()=>{exactTender=false;workspace.tendered=f.input.value;saveDraft();refreshPay();}); nodes.tender = f.input;
    nodes.change = el('b', 'pos-change', '0 đ'); const cb = el('div', 'pos-change-card'); cb.append(el('span', 'pos-note', 'Tiền thừa trả khách'), nodes.change); moneyFields.append(f.box);
    const quick = el('div', 'pos-cash-quick');
    nodes.cashSuggestions=[];
    for(let i=0;i<4;i++){
      const b=button('', 'btn secondary',()=>{if(b.disabled||!st.preview)return;exactTender=i===0;nodes.tender.value=b.dataset.amount;workspace.tendered=nodes.tender.value;saveDraft();refreshPay();});
      nodes.cashSuggestions.push(b);quick.append(b);
    }
    tender.append(moneyFields, quick, cb); nodes.tenderBox = tender;
    const transfer = el('section', 'pos-payment-transfer'), check = el('input'); check.type = 'checkbox'; check.checked = !!st.qr?.paid; check.disabled = true; nodes.confirm = check;
    nodes.transferLabel = el('span', '', st.qr?.paid ? 'SePay đã xác nhận cửa hàng nhận đủ ' + money(st.qr.amount) : TRANSFER_WAIT);
    const confirm = el('label', 'pos-transfer-confirm'); confirm.append(check, nodes.transferLabel);
    nodes.qr = button('Tạo mã QR', 'btn secondary pos-create-qr', () => run(qr)); transfer.append(nodes.qr, confirm); nodes.transfer = transfer;
    // Khách chuyển khoản không quét QR: chọn đúng giao dịch SePay đã về (cần quyền đối soát SePay), không xác nhận tay.
    if (st.options?.canSelectSepayDeposit) transfer.append(button('Chọn giao dịch SePay đã về', 'btn secondary pos-counter-sepay', () => run(chooseCounterSepay)));
    nodes.clearSelectedQr = button('Bỏ chọn khoản QR','btn secondary',()=>{
      st.sepayPick=null;
      nodes.confirm.checked=!!st.qr?.paid;
      nodes.transferLabel.textContent=TRANSFER_WAIT;
      refreshPay();
    });
    nodes.clearSelectedQr.hidden=true;
    transfer.append(nodes.clearSelectedQr);
    if(desktopPos()){nodes.pcQr=el('div','pos-pc-qr');transfer.append(nodes.pcQr);updateQrPanel();}
    const cod = el('section', 'pos-payment-cod', 'Bước tiếp theo: nhập người nhận và chọn địa chỉ chuẩn Giao Hàng Nhanh, kiểm tra lại rồi tạo đơn COD.'); nodes.cod = cod;
    const footer = el('div', 'pos-payment-footer'); nodes.temp = button('In bill tạm', 'btn secondary', () => run(printTemporary));
    nodes.modalPay = button('Thu tiền & in bill', 'btn primary', async () => {
      if (st.method === 'cod') { owner?.close(); await pay(true); }
      else { await pay(false); if (!st.pending && !st.cart.length) owner?.close(); }
    });
    footer.append(nodes.temp, nodes.modalPay);
    nodes.checkoutError=el('div','error pos-checkout-error');
    nodes.checkoutError.setAttribute('role','alert');
    host.append(methods,tender,transfer,cod,nodes.checkoutError,footer);drawMethods();refreshPay();
  }
  function drawMethods() {
    if (!nodes.methods) return;
    for (const b of nodes.methods.querySelectorAll('button'))
      b.setAttribute('aria-pressed', String(b.dataset.method === st.method));
    nodes.tenderBox.hidden = st.method !== 'cash';
    nodes.transfer.hidden = st.method !== 'transfer';
    if (nodes.cod) nodes.cod.hidden = st.method !== 'cod';
    if (nodes.modalPay) nodes.modalPay.textContent = payLabel();
    updateQrPanel();
  }
  const payLabel = () => st.busy ? 'Đang lưu đơn & in bill…' : st.method === 'cod' ? desktopPos()?(isAutoGhnRegister(st.register?.name)?'Tạo vận đơn GHN & in':'Tạo đơn COD & in'):'TIẾP TỤC TẠO ĐƠN COD' : desktopPos()&&st.method==='transfer'?'Xác nhận đã thu & in':'Thu tiền & in bill';
  function renderQuick(){
    if(!nodes.quick)return;nodes.quick.replaceChildren();
    nodes.quick.append(button('Phí dịch vụ','btn secondary small',()=>{(nodes.feePanel||nodes.pcExtras).open=true;nodes.addFee?.click();}));
    for(const sku of workspace.recent){const p=st.cart.find(x=>x.sku===sku)||st.products.find(x=>x.sku===sku);if(p){const b=button('','btn secondary small',()=>add(p));b.append(el('span','pos-quick-label',sku+' · '+p.name));b.title=sku+' · '+p.name;b.disabled=!!st.pending||st.busy;nodes.quick.append(b);}}
  }
  function mountWorkspace(page,left,right,head,orderBoard,searchBox){
    const setHeight=()=>{if(!root.hidden&&desktopPos())page.style.height='calc(100dvh - '+Math.max(0,root.getBoundingClientRect().top)+'px)';};
    requestAnimationFrame(setHeight);
    const modes=el('div','pos-workspace-modes');modes.setAttribute('aria-label','Chế độ bán hàng');
    for(const [id,label]of [['scan','Quét nhanh'],['grid','Lưới ảnh'],['delivery','Giao hàng']]){const b=button(label,'btn secondary',()=>{});b.dataset.posMode=id;b.disabled=id!=='scan';b.setAttribute('aria-pressed',String(id==='scan'));if(id!=='scan')b.title='Sẽ bổ sung trong B2 sau khi duyệt';modes.append(b);}
    head.querySelector('.pos-head-tools').prepend(el('span','pos-current-order','Đơn hiện tại'));
    head.querySelector('div').append(el('span','pos-cashier',user()?.name||''),modes);
    const web=button('Đơn web · …','btn secondary',()=>{orderBoard.hidden=!orderBoard.hidden;if(!orderBoard.hidden){st.orderStatus='web';run(loadOrderBoard);orderBoard.scrollIntoView({block:'nearest'});}});nodes.pcWeb=web;
    head.querySelector('.pos-head-tools').prepend(web,button('Trả hàng','btn secondary',openReturns),button('Đơn mới (F12)','btn secondary',()=>run(cancelCurrentOrder)));
    orderBoard.hidden=true;page.classList.add('pos-pc-scan');
    const row=el('div','pos-workspace-search');searchBox.parentNode.insertBefore(row,searchBox);row.append(searchBox);
    const quantity=button(workspace.quantity?'Tự nhập SL (F11)':'+1 mỗi lần quét (F11)','btn secondary pos-scan-quantity',()=>{workspace.quantity=!workspace.quantity;quantity.textContent=workspace.quantity?'Tự nhập SL (F11)':'+1 mỗi lần quét (F11)';saveDraft();});nodes.quantityMode=quantity;row.append(quantity);
    const quick=el('details','pos-workspace-quick');quick.open=workspace.quickOpen;quick.append(el('summary','','Chọn nhanh · Mã vừa thêm trong phiên'));nodes.quick=el('div','pos-workspace-quick-items');quick.append(nodes.quick);quick.addEventListener('toggle',()=>workspace.quickOpen=quick.open);left.append(quick);renderQuick();
    nodes.cartHead=el('div','pos-cart-table-head');for(const label of ['#','Mã','Tên sản phẩm','Số lượng','Đơn giá','CK dòng','Thành tiền',''])nodes.cartHead.append(el('b','',label));
    const cart=el('section','pos-workspace-cart');cart.setAttribute('aria-label','Giỏ hàng dạng bảng');cart.append(nodes.cartHead,nodes.lines);left.append(cart);
    const note=nodes.feeControls.querySelector('.pos-order-note');if(note)left.append(note);
    nodes.pcExtras=el('details','pos-workspace-extras');nodes.pcExtras.append(el('summary','','CK đơn / mã giảm / phí / khuyến mãi'));
    const voucher=right.querySelector('.pos-voucher');if(voucher)nodes.pcExtras.append(voucher);if(nodes.promotion)nodes.pcExtras.append(nodes.promotion);nodes.pcExtras.append(nodes.feeControls);right.insertBefore(nodes.pcExtras,nodes.totals);
    nodes.draftWarning=el('p','pos-warning pos-draft-warning',workspace.recoveryError);nodes.draftWarning.setAttribute('role','alert');if(workspace.recoveryError)nodes.draftWarning.append(button('Kiểm tra lại nháp','btn secondary',()=>run(async()=>{workspace.draftScope='';st.cart=[];workspace.recoveryError='';await recoverDraft();draw();await preview();})));left.prepend(nodes.draftWarning);
    right.querySelector('.pos-main-actions').hidden=true;
    const due=el('div','pos-pc-due');nodes.pcDueLabel=el('span','','KHÁCH CẦN TRẢ');nodes.pcDue=el('strong','','0 đ');due.append(nodes.pcDueLabel,nodes.pcDue);right.append(due);
    renderPayment(right);
    const footer=right.querySelector('.pos-payment-footer'),scroll=el('div','pos-checkout-scroll');for(const child of [...right.children])if(child!==footer)scroll.append(child);right.append(scroll,footer);
    const shortcuts=el('div','pos-keyboard-bar');shortcuts.append(el('span','','F2 Tìm · F3 Khách · F4 CK · F6 Tiền mặt · F7 Chuyển khoản · F8 COD · F9 Hoàn tất · F10 Bill tạm · F11 SL · F12 Đơn mới'));page.append(shortcuts);
    updateQrPanel();
    nodes.counterEditor?.dispose();nodes.counterEditor=null;
    nodes.deliveryEditor=null;
    nodes.reference=mountPosReference({page,head,left,right,board:orderBoard,searchRow:row,nodes,user:user(),register:st.register,workspace,
      action:{cancel:()=>run(cancelCurrentOrder),orders:()=>web.click(),returns:openReturns,print:()=>run(printTemporary),web:()=>{orderBoard.hidden=false;st.orderStatus='web';run(loadOrderBoard);}},
      onMode:id=>{if(id!=='grid'&&nodes.counterEditor?.locked()){toast('Hoàn tất hoặc đối soát QR tiền cọc trước khi đổi chế độ.','err');return false;}if(st.busy||st.pending||nodes.deliveryEditor?.busy())return false;if((id==='delivery'||id==='grid')&&st.qr){toast('Hoàn tất hoặc đối soát QR hiện tại trước khi chuyển sang giao hàng.','err');return false;}workspace.mode=id;st.catalogDisplayPage=0;renderProducts();if(id==='grid')run(()=>fillCatalogPage());return true;},
      onDelivery:hosts=>{if(!active())return;if(!nodes.deliveryEditor)nodes.deliveryEditor=codForm(hosts);else if(st.preview)nodes.deliveryEditor.refresh();},
      onCounterDeposit:hosts=>{if(active())nodes.counterEditor=counterDepositForm(hosts);},
      onCheckout:openPayment,
    });
    nodes.reference.updateWebCount(st.orderBoardError?null:st.orderBoard?.counts?.web);
  }
  async function commitScan(p){
    const context=JSON.stringify([user()?.id,st.register?.id,st.shift?.id,st.policy]),cart=st.cart;
    let qty=1;
    if(desktopPos()&&workspace.quantity){
      qty=await new Promise(resolve=>{const m=formModal('Nhập số lượng · '+p.sku),f=field('Số lượng '+p.name,'number','1');f.input.min='0.001';f.input.step='0.001';f.input.required=true;const b=el('button','btn primary','Thêm vào giỏ');b.type='submit';m.form.append(f.box,b);let done=false;m.form.addEventListener('submit',e=>{e.preventDefault();const n=Number(f.input.value);if(!Number.isFinite(n)||n<0.001)return;if(done)return;done=true;resolve(n);m.close();});m.dlg.addEventListener('close',()=>{if(!done)resolve(null);},{once:true});m.show();f.input.focus();f.input.select();});
    }
    if(qty===null||context!==JSON.stringify([user()?.id,st.register?.id,st.shift?.id,st.policy])||cart!==st.cart||!active()||st.pending||st.busy)return false;
    add(p,false,qty);return true;
  }
  function updateQrPanel(){
    if(!nodes.pcQr)return;nodes.pcQr.replaceChildren();const d=st.qr;
    if(!d){nodes.pcQr.append(el('p','pos-note','Tạo QR để giữ số đơn trước khi chuyển khoản.'));return;}
    if(d.review){nodes.pcQr.append(el('p','pos-warning',d.review));return;}
    if(/^https:\/\/img\.vietqr\.io\//.test(d.url||'')){const im=el('img','pos-pc-qr-image');im.src=d.url;im.alt='VietQR thanh toán';nodes.pcQr.append(im);}
    if(!d.paid && Date.parse(d.expiresAt)>Date.now())watchQr(d,user().id);
    if(!workspace.qrTimer)workspace.qrTimer=setInterval(()=>{if(root.hidden||!st.qr){clearInterval(workspace.qrTimer);workspace.qrTimer=null;return;}updateQrPanel();},1000);
    const left=Math.max(0,Math.ceil((Date.parse(d.expiresAt)-Date.now())/1000));nodes.pcQr.append(el('p','',d.content),el('p','pos-note',d.paid?'SePay đã xác nhận nhận đủ tiền.':left?'Chờ SePay · còn '+Math.floor(left/60)+':'+String(left%60).padStart(2,'0'):'QR đã hết hạn. Kiểm tra tiền trước khi tạo mã mới.'));
  }
  document.addEventListener('keydown',event=>{
    if(workspace.invoiceSwitching)return;
    const dialog=document.querySelector?.('dialog[open]');
    if(dialog){if(event.key==='F9'&&dialog.classList.contains('pos-cod-modal')&&!dialog.dataset.busy){const submit=dialog.querySelector('button[type=submit]');if(submit&&!submit.disabled){event.preventDefault();dialog.querySelector('form').requestSubmit();}}return;}
    const action=posShortcut(event,{active:desktopPos()&&!root.hidden&&location.hash.startsWith('#/pos')&&!new URLSearchParams(location.hash.split('?')[1]||'').has('orderId'),typing:!!event.target.closest?.('input,textarea,select,[contenteditable=true]')});if(!action)return;
    if(action==='complete'&&workspace.mode==='delivery'){event.preventDefault();nodes.deliveryEditor?.submit();return;}
    if(action==='complete'&&workspace.mode==='grid'&&!root.querySelector('.pos-reference-checkout')){event.preventDefault();openPayment();return;}
    let target;
    if(action==='search'||action==='scan')target=nodes.search;else if(action==='customer')target=nodes.customer;else if(action==='discount'){nodes.pcExtras.open=true;target=nodes.voucherValue;}else if(action==='temporary')target=nodes.temp;else if(action==='complete')target=nodes.modalPay;else if(action==='scan-quantity')target=nodes.quantityMode;else if(['cash','transfer','cod'].includes(action))target=[...nodes.methods.querySelectorAll('button')].find(b=>b.dataset.method===action);else if(action==='new'){if(st.pending||st.busy)return;event.preventDefault();run(async()=>{await cancelCurrentOrder();if(!st.cart.length&&!st.pending)nodes.search?.focus();});return;}else return;
    if(!target||target.disabled)return;event.preventDefault();if(['search','discount','scan'].includes(action)){target.focus();target.select?.();}else target.click();
  });
  function markProductsInCart() {
    const skus = new Set(st.cart.map(x => x.sku));
    for (const b of nodes.grid?.querySelectorAll('button') || []) {
      if (!b.classList?.contains?.('pos-product') && !String(b.className || '').split(/\s+/).includes('pos-product')) continue;
      const selected = skus.has(b.dataset.sku);
      b.classList.toggle('pos-product-in-cart', selected);
      b.setAttribute('aria-pressed', String(selected));
      const badge = [...b.children].find(x => x.className === 'pos-product-selection');
      if (badge) { badge.textContent = selected ? '✓ Đã có trong giỏ' : ''; badge.hidden = !selected; }
    }
  }
  function add(p, refocusSearch = false, quantity=1) {
    if (!active()) return toast('Mở ca trước khi thêm hàng.', 'err');
    if (st.pending || st.busy) return;
    if(p.loading||p.stockStatus==='unopened')return toast('Chưa xác nhận tồn kho bán. Vui lòng kiểm tra kho trước khi thêm hàng.','err');
    const old = st.cart.find((x) => x.sku === p.sku);
    if (old) old.qty = Number(old.qty) + Number(quantity);
    else st.cart.push({ ...p, qty: Number(quantity), discountType: 'percent', discountValue: 0 });
    workspace.selectedSku=p.sku;workspace.recent=[p.sku,...workspace.recent.filter(sku=>sku!==p.sku)].slice(0,10);
    drawCart();renderQuick();
    invalidate();
    if (refocusSearch) {
      nodes.search.focus();
      nodes.search.select();
    }
    return true;
  }
  function askDiscountGift(offer, choose, cancel) {
    const m = modal('Áp dụng đồng thời quà tặng và chiết khấu?');
    const cart = st.cart, revision = previewSeq;
    const current = () => cart === st.cart && revision === previewSeq && !st.busy && !st.pending;
    let decided = false;
    m.dlg.addEventListener('close', () => { if (!decided && current()) cancel?.(); }, {once:true});
    const decide = keep => {
      decided = true;
      m.close();
      if (current()) choose(keep);
    };
    m.dlg.classList.add('pos-discount-gift');
    m.body.append(el('p', '', offer.title),
      el('p', 'pos-note', offer.gifts.map(g => g.qty + ' × ' + (g.name || g.sku)).join(' · ')),
      el('p', '', 'Lựa chọn áp dụng cho cả hóa đơn. Quà được tính lại theo tiền hàng sau chiết khấu.'),
      button('Chỉ áp dụng CK', 'btn primary', () => decide(false)),
      button('Áp dụng cả CK và quà', 'btn secondary', () => decide(true)));
    m.show();
  }
  function drawCart() {
    cartResizeObserver?.disconnect();
    for(const menu of nodes.lines?.querySelectorAll('.pos-ref-line-popover:popover-open')||[])menu.hidePopover();
    for(const image of nodes.lines?.querySelectorAll('.pos-mobile-line-photo img')||[])suspendProductThumbnail(image);
    nodes.lines.replaceChildren();
    markProductsInCart();
    if (nodes.cartCount) nodes.cartCount.textContent = `${st.cart.reduce((n,x)=>n+Number(x.qty||0),0)} món`;
    updateMobileDock();
    lineTotals = new Map();
    if (!st.cart.length) nodes.lines.append(el('p', 'pos-note', 'Tìm hoặc quét sản phẩm để thêm vào giỏ.'));
    for (const [index,x] of st.cart.entries()) {
      const row = el('article', 'pos-line'),
        top = el('div', 'pos-line-top'),
        amount = el('strong');
      const remove = button('×', 'btn ghost small', () => {
        if (st.pending) return;
        st.cart = st.cart.filter((r) => r !== x);
        drawCart();
        invalidate();
      });
      remove.setAttribute('aria-label', 'Bỏ ' + x.name + ' khỏi đơn');
      // Gọn: tên đã chứa mã thì không lặp dòng mã riêng; tên dài cắt 2 dòng (rê chuột xem đủ).
      const name = el('b', 'pos-line-name', x.name);
      name.title = x.name + ' · ' + x.sku;
      if (!String(x.name).toLowerCase().includes(String(x.sku).toLowerCase())) name.append(el('small', 'pos-line-sku', ' · ' + x.sku));
      row.dataset.sku=x.sku;row.setAttribute('aria-selected',String(workspace.selectedSku===x.sku));row.addEventListener('focusin',()=>{workspace.selectedSku=x.sku;for(const r of nodes.lines.children)r.setAttribute('aria-selected',String(r===row));});
      const idx=el('span','pos-line-index',index+1),sku=el('span','pos-line-code',x.sku),base=el('span','pos-line-price',money(x.price));
      top.append(idx,sku,name,base,amount,remove);
      if(x.stockStale||Number(x.available)<Number(x.qty))name.append(el('small','pos-row-warning',x.stockStale?'Tồn cần cập nhật':'Số lượng vượt tồn tham khảo; máy chủ sẽ kiểm tra.'));
      if(st.preview?.promotion?.applied&&st.preview.promotion.gifts?.some(g=>g.sku===x.sku))name.append(el('small','pos-row-promotion','Khuyến mãi'));
      const unit = el('strong', 'pos-line-unit-value', 'Đang tính…');
      lineTotals.set(x.sku, {amount,unit,base});
      row.append(top);
      const edit = el('div', 'pos-line-edit'),
        qtyBox = el('div', 'pos-qty'),
        qty = el('input');
      qty.type = 'number';
      qty.min = '0.001';
      qty.step = '0.001';
      qty.value = x.qty;
      qty.setAttribute('aria-label', 'Số lượng ' + x.name);
      qty.addEventListener('input', () => {
        const n = Number(qty.value);
        if (qty.value === '' || !(n > 0)) return; // đang gõ dở: chờ lúc rời ô mới sửa lại
        x.qty = n;
        invalidate();
      });
      // Ô trống / 0 / số âm: trả về số lượng hợp lệ gần nhất thay vì gửi qty 0 để máy chủ báo lỗi.
      qty.addEventListener('change', () => {
        const n = Number(qty.value);
        if (qty.value === '' || !(n > 0)) { qty.value = x.qty; return; }
      });
      const minus = button('−', 'btn secondary small', () => {
        if (st.pending) return;
        const n = Number(x.qty);
        if (!(n > 1)) return;
        x.qty = n - 1;
        qty.value = x.qty;
        invalidate();
      });
      const plus = button('+', 'btn secondary small', () => {
        if (st.pending) return;
        x.qty = Number(x.qty) + 1;
        qty.value = x.qty;
        invalidate();
      });
      minus.setAttribute('aria-label', 'Giảm số lượng ' + x.name);
      plus.setAttribute('aria-label', 'Tăng số lượng ' + x.name);
      qtyBox.append(minus, qty, plus);
      const disc = el('input');
      disc.type = 'number';
      disc.min = '0';
      disc.step = '1';
      disc.value = Number(x.discountValue) === 0 ? '' : x.discountValue;
      edit.dataset.discountType = x.discountType;
      disc.placeholder = 'CK'; disc.title = 'Chiết khấu';
      disc.setAttribute('aria-label', 'Chiết khấu ' + x.name);
      let resuming = false;
      const resumeDiscount = (selectAll=false) => {
        if (!disc.isConnected || st.busy || st.pending || !st.cart.includes(x)) return;
        // Chromium can restore focus without a working insertion point after dialog.close().
        // Re-enter the editor synchronously while the tap still activates the mobile keyboard.
        resuming = true;
        const active = document.activeElement;
        if (active === disc || (active?.dataset?.moneyProxy && active.nextElementSibling === disc)) active.blur();
        disc.focus({preventScroll:true});
        if (selectAll) disc.select();
        resuming = false;
      };
      // One decision per edit, including the formatted money input and keyboard entry.
      let choice;
      const offer = () => {
        const p = st.preview?.promotion;
        return p?.eligible && (p.applied || st.promotionOptOutReason === lineDiscountReason) ? p : null;
      };
      disc.addEventListener('blur', () => {
        if (resuming) return;
        choice = undefined;
        if (typingDiscount?.line === x) typingDiscount = null;
      });
      // Slow typing can span several previews. Only continue the same edit on the
      // same row and tier, and always check the final offer again on the server.
      const intentFor = value => {
        if (choice?.revision === previewSeq) return choice;
        if (typingDiscount?.line !== x || value <= x.discountValue ||
            !String(value).startsWith(String(x.discountValue))) return null;
        return !st.preview || sameGift(typingDiscount.intent.offer,offer()) ? typingDiscount.intent : null;
      };
      const apply = value => {
        const previous = pendingDiscount?.line === x ? pendingDiscount.previous : {
          value:x.discountValue, reason:st.promotionOptOutReason, consent:st.giftConsent,
        };
        const selected = intentFor(value);
        choice = undefined;
        x.discountValue = value;
        if (value > 0 && selected && (!st.promotionOptOutReason || st.promotionOptOutReason === lineDiscountReason))
          st.promotionOptOutReason = selected.keep ? '' : lineDiscountReason;
        invalidate();
        if (value > 0) {
          pendingDiscount = {line:x, previous, accepted:selected?.keep && selected.offer};
          if (selected) typingDiscount = {line:x,intent:selected};
        }
      };
      row.addEventListener('click', event => {
        if (event.target !== disc && !event.target.matches?.('.pos-ref-discount-label') &&
            !(event.target.dataset?.moneyProxy && event.target.nextElementSibling === disc)) return;
        const p = offer();
        if (!p || st.pending || st.busy || st.qr?.paid || choice?.revision === previewSeq) return;
        choice = undefined;
        askDiscountGift(p, keep => {
          if (!st.cart.includes(x)) return;
          choice = {keep,offer:p,revision:previewSeq};
          if (x.discountValue > 0 && keep !== p.applied) apply(x.discountValue);
          resumeDiscount(true);
        }, () => resumeDiscount(true));
      });
      disc.addEventListener('input', () => {
        const value = Number(disc.value), p = offer();
        // Stage the input outside the live invoice. Escape/reload must leave the previous
        // consent, total and QR intact even when replacing a nonzero discount.
        if (st.qr?.paid || st.busy || st.pending) {
          disc.value = x.discountValue || '';
          return;
        }
        if (value > 0 && p && !intentFor(value)) {
          disc.value = x.discountValue || '';
          askDiscountGift(p, keep => {
            if (!st.cart.includes(x)) return;
            choice = {keep,offer:p,revision:previewSeq};
            disc.value = value;
            apply(value);
            resumeDiscount();
          }, () => resumeDiscount(true));
          return;
        }
        apply(value);
      });
      const mode = select(
        [
          ['percent', '%'],
          ['amount', 'đ/dòng'],
        ],
        x.discountType,
      );
      mode.setAttribute('aria-label', 'Loại chiết khấu ' + x.name);
      mode.addEventListener('change', () => {
        if (st.qr?.paid || st.busy || st.pending) { mode.value=x.discountType; return; }
        choice = undefined;
        x.discountType = mode.value;
        edit.dataset.discountType = mode.value;
        x.discountValue = 0;
        disc.value = '';
        invalidate();
      });
      const afterPrice=el('div','pos-line-unit-after');
      afterPrice.append(el('span','pos-note','Sau CK / SP'),unit);
      if(desktopPos()){const dc=el('div','pos-line-discount');dc.append(disc,mode);edit.append(qtyBox,dc,afterPrice);}else edit.append(qtyBox, disc, mode, afterPrice);
      row.append(edit);
      const lineNote=el('input','pos-line-note');lineNote.type='text';lineNote.maxLength=2000;
      lineNote.placeholder='Ghi chú sản phẩm';lineNote.setAttribute('aria-label','Ghi chú '+x.name);
      lineNote.value=x.note||'';lineNote.hidden=!x.note;lineNote.disabled=!!st.pending;
      lineNote.addEventListener('input',()=>{if(st.pending)return;x.note=lineNote.value;invalidate();});
      row.append(lineNote);
      if(desktopPos())decorateReferenceLine(row,{unit:x.unit,onDetails:()=>run(async()=>{
        // Scans deliberately omit other warehouses. Read only this SKU on demand
        // through the existing permission-scoped endpoint; never amend the cart.
        const registerId=st.register.id,policy=st.policy,cart=st.cart;
        const data=await api(`/pos/catalog?registerId=${encodeURIComponent(registerId)}&pricePolicyId=${encodeURIComponent(policy)}&skus=${encodeURIComponent(x.sku)}`);
        if(st.register?.id!==registerId||st.policy!==policy||st.cart!==cart||!row.isConnected)return;
        const product=data.products?.find(p=>p.sku===x.sku);
        if(!product?.stockSources)throw Error('Chưa có dữ liệu tồn chi tiết. Vui lòng thử lại.');
        showProductStock(product,'store');
      })});
      else if(nodes.mobileReference)decorateMobileQuickLine(row,x);
      nodes.lines.append(row);
    }
    if(desktopPos()&&nodes.cartHead)nodes.cartHead.hidden=!st.cart.length;
    sizeCartLines();
    updateTotals();saveDraft();
  }
  function sizeCartLines() {
    const host = nodes.lines, rows = [...host.children];
    // Desktop cart height is constrained by the workspace, even with fewer than ten rows.
    if (desktopPos()) {
      host.style.maxHeight = 'none';
      host.style.overflowY = 'auto';
      host.style.overflowX = 'hidden';
      host.style.scrollbarGutter = 'stable';
      return;
    }
    const scroll = st.cart.length > 10;
    host.style.maxHeight = 'none';
    host.style.overflowY = scroll ? 'auto' : 'visible';
    host.style.overflowX = scroll ? 'hidden' : 'visible';
    host.style.scrollbarGutter = scroll ? 'stable' : 'auto';
    if (!scroll || typeof host.getBoundingClientRect !== 'function') return;
    // Đo đủ 10 mã thực tế: tên dài, font và độ rộng màn hình có thể đổi chiều cao từng dòng.
    const resize = () => {
      const height = Math.ceil(rows[9].getBoundingClientRect().bottom - host.getBoundingClientRect().top + host.scrollTop);
      if (height > 0 && host.style.maxHeight !== height + 'px') host.style.maxHeight = height + 'px';
    };
    resize();
    if (typeof ResizeObserver !== 'undefined') {
      cartResizeObserver = new ResizeObserver(resize);
      cartResizeObserver.observe(host);
      rows.slice(0, 10).forEach(row => cartResizeObserver.observe(row));
    }
  }
  function drawFees(right) {
    const box = el('section', 'pos-extra-fees'), list = el('div', 'pos-service-fees');
    const shipping = field('Phí ship', 'number', st.shippingFee);
    shipping.input.min = '0'; shipping.input.step = '1'; shipping.input.inputMode = 'numeric'; shipping.input.placeholder = '0 đ';
    // Invalidate payment immediately, then coalesce keystrokes within this edit.
    // A different cart edit or an in-flight preview advances previewSeq.
    const shippingDelay = 550;
    let shippingSeq = -1;
    shipping.input.addEventListener('input', () => {
      st.shippingFee = shipping.input.value;
      if (shippingSeq !== previewSeq) {
        invalidate(shippingDelay);
        shippingSeq = previewSeq;
      } else {
        clearTimeout(previewTimer);
        saveDraft();
        previewTimer = setTimeout(preview, shippingDelay);
      }
    });
    const finishShipping = () => {
      if (shippingSeq === previewSeq && nodes.shippingField === shipping.box) run(preview);
    };
    shipping.input.addEventListener('blur', finishShipping);
    shipping.input.addEventListener('keydown', e => { if (e.key === 'Enter') finishShipping(); });
    const add = button('+ Thêm khoản phí', 'btn secondary small', () => {
      if (st.serviceFees.length >= 50) return;
      st.serviceFees.push({ name: '', quantity: '1', unitPrice: '' }); renderServices()?.focus(); invalidate();
    });
    function renderServices() {
      list.replaceChildren(); let lastName;
      for (const fee of st.serviceFees) {
        const service = el('div', 'pos-service-fee'), name = field('Khoản phí'), quantity = field('Số lượng', 'number', fee.quantity), amount = field('Đơn giá', 'number', fee.unitPrice), total = field('Thành tiền', 'text', '');
        name.input.value = fee.name; name.input.placeholder = 'Ví dụ: Phí khắc, gói quà, túi…'; name.input.maxLength = 200;
        total.input.readOnly = true; total.input.tabIndex = -1;
        const update = () => { total.input.value = money((Number(fee.quantity) || 0) * (Number(fee.unitPrice) || 0)); }; update();
        for (const [f, property] of [[name, 'name'], [quantity, 'quantity'], [amount, 'unitPrice']]) {
          if (property !== 'name') { f.input.min = property === 'quantity' ? '1' : '0'; f.input.step = '1'; f.input.inputMode = 'numeric'; }
          f.input.addEventListener('input', () => { fee[property] = f.input.value; update(); invalidate(); });
        }
        const remove = button('×', 'icon-btn pos-row-remove', () => {
          st.serviceFees = st.serviceFees.filter(row => row !== fee); renderServices(); invalidate();
        });
        remove.setAttribute('aria-label', 'Bỏ khoản phí'); remove.title = 'Bỏ khoản phí';
        service.append(name.box, quantity.box, amount.box, total.box, remove);
        list.append(service); lastName = name.input;
      }
      add.disabled = st.serviceFees.length >= 50; return lastName;
    }
    renderServices();
    const noteBox = el('label', 'pos-field pos-order-note'), note = el('textarea');
    note.rows = 2; note.maxLength = 2000; note.value = st.note;
    note.placeholder = 'Ví dụ: Gói riêng từng món, giao sau 17h…';
    note.setAttribute('aria-label', 'Ghi chú đơn hàng');
    note.addEventListener('input', () => { st.note = note.value;saveDraft(); });
    noteBox.append(el('span', '', 'Ghi chú đơn hàng'), note);
    box.append(list, add, noteBox);
    nodes.promotion = el('section','pos-promotion');
    st.promotionProgram=null;
    right.append(drawVoucher(), nodes.promotion, box);
    const host=nodes.promotion,registerId=st.register.id;
    api('/pos/promotions?registerId='+encodeURIComponent(registerId)).then(d=>{if(nodes.promotion!==host||st.register?.id!==registerId)return;st.promotionProgram=d.program||null;updateTotals();}).catch(()=>{});
    nodes.feeControls = box;
    nodes.addFee = add;
    nodes.shippingField = shipping.box;
  }
  /** VOUCHER nhập tay cho cả đơn (pos-money.ts › parsePosVoucher): mã / ghi chú + số tiền VNĐ hoặc %; máy chủ chia vào các dòng, trừ thẳng vào giá đã gồm VAT rồi tách lại VAT. */
  function drawVoucher() {
    const box = el('section', 'pos-voucher'), row = el('div', 'pos-voucher-row');
    const value = field('Voucher giảm giá', 'number', st.voucher.value);
    value.input.min = '0'; value.input.step = '1'; value.input.inputMode = 'numeric'; value.input.placeholder = '0';
    const mode = el('select'); mode.setAttribute('aria-label', 'Giảm theo');
    for (const [v, t] of [['amount', 'VNĐ'], ['percent', '%']]) { const o = el('option', '', t); o.value = v; mode.append(o); }
    mode.value = st.voucher.type;
    const modeBox = el('label', 'pos-field pos-voucher-mode'); modeBox.append(el('span', '', 'Theo'), mode);
    value.input.addEventListener('input', () => { st.voucher.value = value.input.value; invalidate(); });
    mode.addEventListener('change', () => { st.voucher.type = mode.value; invalidate(); });
    const clear = button('×', 'icon-btn pos-row-remove', () => { st.voucher = emptyVoucher(); value.input.value = ''; mode.value = 'amount'; invalidate(); });
    clear.setAttribute('aria-label', 'Bỏ giảm giá'); clear.title = 'Bỏ giảm giá';
    row.append(value.box, modeBox, clear);
    nodes.voucherValue=value.input;box.append(row);
    return box;
  }
  function updateTotals() {
    // Keep the focused input (and its formatted money proxy) attached throughout
    // pending and completed previews, including when the server replies mid-edit.
    const beforeShipping = [], afterShipping = [];
    let rows = beforeShipping;
    const d = st.preview;
    nodes.previewNotice?.remove();
    if (!d) for (const line of lineTotals.values()) {
      line.unit.textContent = priceLabel();
      line.amount.textContent = '—';
    }
    if (previewError && st.cart.length) {
      const notice = el('div','pos-warning pos-price-error',previewError + ' ');
      notice.setAttribute('role','alert');
      notice.append(button('Tính lại','btn secondary',()=>{if(previewError&&!st.busy&&!st.pending)run(preview);}));
      nodes.lines.prepend(notice);
      nodes.previewNotice = notice;
    }
    if(nodes.promotion)promotionPanel({root:nodes.promotion,program:d?.promotion||st.promotionProgram,manager:user()?.role==='manager',onConfigure:()=>run(async()=>{await configurePromotion({api,register:st.register,document,toast});st.promotionProgram=(await api('/pos/promotions?registerId='+encodeURIComponent(st.register.id))).program;invalidate();updateTotals();}),reason:st.promotionOptOutReason,onReason:value=>{if(value&&value.length<5){toast('Lý do cần ít nhất 5 ký tự.','err');return;}st.promotionOptOutReason=value;invalidate();}});
    for (const [label, value] of [
      ['Tạm tính', d ? money(d.total + d.discount) : st.cart.length ? priceLabel() : '0 đ'],
      ['Giảm giá', d ? '−' + money(d.discount - (d.voucher?.amount || 0)) : '—'],
      ...(d?.voucher?.amount ? [['Mã giảm giá' + (d.voucher.code ? ' ' + d.voucher.code : ''), '−' + money(d.voucher.amount)]] : []),
      ...((d?.fees?.services ?? (d?.fees?.service ? [d.fees.service] : [])).filter(f => f.amount).map(f => [f.name + ' (trước thuế)', money(f.subtotal)])),
      ['VAT', d ? money(d.tax) : '—'],
      ['Cần thu', d ? money(d.payable ?? d.total) : st.cart.length ? priceLabel() : '0 đ'],
      ...(d?.exchange?.amount ? [['Tiền đổi hàng áp dụng', '−'+money(d.exchange.amount)],['Khách cần trả thêm',money(d.payable)]]:[]),
    ]) {
      if (label === 'Cần thu') rows = afterShipping;
      const row = el('div', 'pos-total-row' + (label === 'Cần thu' ? ' pos-total' : ''));
      row.append(el('span', '', label), el('strong', '', value));
      rows.push(row);
    }
    const shipping = nodes.shippingField;
    if (shipping.parentNode === nodes.totals) {
      for (const child of [...nodes.totals.children]) if (child !== shipping) child.remove();
      shipping.before(...beforeShipping);
      shipping.after(...afterShipping);
    } else {
      nodes.totals.replaceChildren(...beforeShipping, shipping, ...afterShipping);
    }
    for(const old of nodes.lines?.querySelectorAll?.('.pos-gift-line')||[])old.remove();
    if(desktopPos())for(const gift of (d?.lines||[]).filter(x=>x.isPromotionGift)){const row=el('article','pos-line pos-gift-line'),name=el('b','pos-line-name',gift.name);name.append(el('small','pos-row-promotion','Quà khuyến mãi · 0 đ · có trừ tồn'));row.append(el('span','pos-line-index',st.cart.length+1),el('span','pos-line-code',gift.sku),name,el('span','pos-qty',gift.qty),el('span','pos-line-price','0 đ'),el('strong','pos-gift-total','0 đ'));nodes.lines.append(row);}
    for (const x of (d?.lines || []).filter(x=>!x.isPromotionGift)) {
      const cell=lineTotals.get(x.sku);if(!cell)continue;
      cell.amount.replaceChildren(document.createTextNode(money(x.total)));
      // Same price basis as the price list; line CK only, before whole-order voucher.
      const after=(x.listAmount-x.discountAmount+(x.voucherAmount||0))/x.qty;
      cell.unit.textContent=Number.isFinite(after)?money(after):'—';
      if(cell.base)cell.base.textContent=Number.isFinite(x.listAmount/x.qty)?money(x.listAmount/x.qty):'—';
    }
    updateMobileDock();
    if(st.exchangeAllocationId)nodes.totals.append(busyButton('Bỏ áp dụng tiền đổi hàng','btn secondary small','Đang bỏ áp dụng…',async()=>{await api('/pos/exchanges/'+encodeURIComponent(st.exchangeAllocationId)+'/cancel','POST',{});st.exchangeAllocationId='';invalidate();await preview();}));
    refreshPay();
  }
  function updateMobileDock() {
    if (!nodes.mobileCartCount) return;
    const count = st.cart.reduce((n, x) => n + Number(x.qty || 0), 0), d = st.preview;
    nodes.mobileCartCount.textContent = `Đơn hiện tại · ${count} món`;
    nodes.mobileCartCustomer.textContent = st.customer?.name || 'Chưa chọn khách hàng';
    nodes.mobileCartTotal.textContent = d ? money(d.payable ?? d.total) : count ? priceLabel() : '0 đ';
    // Viewing the order/customer is useful even before adding the first product.
  }
  function refreshPay() {
    if (!nodes.pay) return;
    const invalid = workspace.recovery||workspace.invoiceSwitching||!!workspace.recoveryError||!active() || !st.preview || !st.cart.length || !!st.pending || st.busy;
    nodes.pay.disabled = invalid;
    nodes.reference?.update({quantity:st.cart.reduce((n,x)=>n+Number(x.qty||0),0),total:st.preview?money(st.preview.total):st.cart.length?priceLabel():'0 đ',valid:!invalid});
    nodes.counterEditor?.refresh();
    if(st.preview)nodes.deliveryEditor?.refresh();
    if (nodes.temp) nodes.temp.disabled = invalid;
    if (nodes.clearSelectedQr) nodes.clearSelectedQr.hidden=!st.sepayPick?.qrOrderNo;
    if (nodes.qr) nodes.qr.disabled = invalid || !!st.sepayPick?.qrOrderNo || (st.preview?.payable ?? st.preview?.total ?? 0)<=0 || !!st.qr?.paid;
    if(nodes.qr&&desktopPos())nodes.qr.textContent=st.qr?'In / gửi mã QR':'Tạo mã QR';
    if (nodes.modalPay) nodes.modalPay.disabled =
      invalid ||
      (st.method === 'transfer' && !nodes.confirm.checked) ||
      (st.method === 'cash' && Number(nodes.tender?.value || 0) < (st.preview?.payable ?? st.preview?.total ?? 0));
    if (nodes.modalPay) {
      nodes.modalPay.textContent = desktopPos()&&!st.busy&&st.method!=='cod'?'THANH TOÁN':payLabel();
      nodes.modalPay.setAttribute('aria-label',payLabel());
      nodes.modalPay.classList.toggle('is-busy', st.busy);
      nodes.modalPay.setAttribute('aria-busy', String(st.busy));
    }
    for (const b of nodes.methods?.querySelectorAll('button') || []) b.disabled = st.busy||!!st.pending||!!st.qr?.paid&&b.dataset.method!=='transfer';
    if(desktopPos()){if(nodes.pcDue)nodes.pcDue.textContent=st.preview?money(st.preview.payable??st.preview.total):st.cart.length?priceLabel():'0 đ';if(nodes.pcDueLabel)nodes.pcDueLabel.textContent=st.method==='cod'?'SHIPPER THU HỘ':'KHÁCH CẦN TRẢ';}
    const cashDue=Math.max(0,Number(st.preview?.payable??st.preview?.total??0));
    const suggestions=[cashDue];
    for(const step of [10000,50000,100000,200000,500000,1000000]){
      const value=Math.ceil(cashDue/step)*step;if(value>0&&!suggestions.includes(value))suggestions.push(value);
      if(suggestions.length===4)break;
    }
    while(suggestions.length<4)suggestions.push(suggestions[suggestions.length-1]+100000);
    for(const [i,b] of (nodes.cashSuggestions||[]).entries()){
      b.disabled=!!invalid;
      b.dataset.amount=String(suggestions[i]);b.textContent=money(suggestions[i]).replace(/\s*đ$/, '');
      b.setAttribute('aria-label',i===0?'Đủ tiền':b.textContent);
      b.setAttribute('aria-pressed',String(Number(nodes.tender?.value||0)===suggestions[i]));
    }
    if (nodes.change) nodes.change.textContent = money(Math.max(0, Number(nodes.tender?.value || 0) - (st.preview?.payable ?? st.preview?.total ?? 0)));
    nodes.lines?.classList.toggle('pos-busy', !!st.pending || st.busy);
    for (const i of nodes.lines?.querySelectorAll('input,select,button') || []) i.disabled = !!st.pending || st.busy;
    if (nodes.policy) nodes.policy.disabled = !!st.pending || st.busy;
    for (const i of [...(nodes.feeControls?.querySelectorAll('input,textarea,button') || []), ...(nodes.shippingField?.querySelectorAll('input') || [])]) i.disabled = !!st.pending || st.busy;
  }
  async function preview() {
    clearTimeout(previewTimer);
    const seq = ++previewSeq;
    const cart = st.cart;
    const current = () => seq === previewSeq && cart === st.cart;
    previewError = '';
    if (!active() || !st.cart.length) {
      st.preview = null;
      updateTotals();
      return;
    }
    try {
      const body = payload();
      const savedDeposit=(nodes.counterEditor?.draft()||workspace.counterDepositDraft)?.depositQr ||
        (nodes.deliveryEditor?.draft()||workspace.deliveryDraft)?.depositQr;
      if(savedDeposit?.id && body.giftInvoice){
        body.depositQrId=savedDeposit.id;
        body.depositQrAmount=savedDeposit.amount;
      }
      st.preview = null;
      updateTotals();
      const d = await api('/pos/preview', 'POST', body);
      if (!current()) return;
      const pending = pendingDiscount;
      pendingDiscount = null;
      if (giftMissing(d)) throw Error('API chưa hỗ trợ xác nhận quà cùng CK. Vui lòng tính lại sau.');
      if (d.giftChallenge) {
        st.giftConsent = null;
        saveDraft();
        const resolve = async keep => {
          if (!current()) return;
          if (keep) {
            try {
              const accepted = await api('/pos/confirm-discount-gift','POST',{
                ...body, promotionRevision:d.promotion.revision, giftChallenge:d.giftChallenge, acceptGift:true,
              });
              if (!current()) return;
              if (!accepted.giftConsent) throw Error('Chưa xác nhận được quà tặng.');
              st.giftConsent = accepted.giftConsent;
            } catch (e) {
              if (!current()) return;
              previewError = e.message || 'Chưa xác nhận được quà. Tính lại để thử tiếp.';
              updateTotals();
              toast(previewError,'err');
              return;
            }
          } else st.promotionOptOutReason = lineDiscountReason;
          saveDraft();
          await preview();
        };
        if (sameGift(pending?.accepted,d.promotion)) return resolve(true);
        typingDiscount = null;
        askDiscountGift(d.promotion, resolve, () => {
          if (!current()) return;
          if (pending && cart.includes(pending.line)) {
            pending.line.discountValue = pending.previous.value;
            st.promotionOptOutReason = pending.previous.reason;
            st.giftConsent = pending.previous.consent;
            drawCart();
            saveDraft();
            void preview();
          } else void resolve(false);
        });
        return;
      }
      st.giftConsent = d.giftConsent || null;
      st.preview = d;
      if(st.qr&&st.qr.amount!==(d.payable??d.total)){workspace.recoveryError='QR không còn khớp số tiền của giỏ; cần kiểm tra giao dịch.';}
      updateTotals();saveDraft();
    } catch (e) {
      if (!current()) return;
      st.preview = null;
      previewError = 'Chưa tính được giá. ' + (e.message || 'Vui lòng thử lại.');
      updateTotals();
      toast(previewError, 'err');
    }
  }
  /** Short-lived, register/price-policy scoped snapshots; never used as checkout authority. */
  const liveCache = new Map(), scanLookup = new Map(), LIVE_MS = 15000;
  let readyCatalog = null,detailRefreshTimer=null;
  const stockCache=createPosStockCache();
  let stockPreloadSupported=false,justBootstrappedStock=false,firstCatalogRead=false,stockRefreshTimer=null,stockRefreshRequest=null,stockFetchFailed=false;
  let liveOwner='';
  const stockOwner=()=>{const owner=user()?.id||'';if(owner!==liveOwner){liveOwner=owner;liveCache.clear();scanLookup.clear();stockCache.clear();readyCatalog=null;}return owner;};
  const posSearchReady=()=>!!stockCache.scope(st.register?.id,st.policy,stockOwner())?.catalogItems||(localSearch.ready?localSearch.ready():localSearch('', '')!==null);
  const posSearch=(q,policyId)=>{const own=stockCache.search(q,st.register?.id,policyId,stockOwner());return own??localSearch(q,policyId);};
  const cachedLive = (sku, registerId, policyId, preview) => {
    const owner=stockOwner(),hit=liveCache.get(registerId+'|'+policyId+'|'+sku),stock=stockCache.get(sku,registerId,policyId,owner);
    if(hit&&Date.now()-hit.at<LIVE_MS&&(!stock||(hit.p.stockAsOf&&hit.p.stockAsOf>=stock.stockAsOf)))return {...hit.p,stockStale:hit.p.stockStale||stockFetchFailed};
    if(stock){const meta=preview||hit?.p||posSearch(sku,policyId)?.find(p=>p.sku===sku);if(meta)return {...meta,...stock,stockStale:stock.stockStale||stockFetchFailed,loading:false};}
    return null;
  };
  let stockSnapshotAt=0,stockFullAt=0;
  // Tải đủ bản tồn ít nhất 5 phút/lần (mã vạch, danh mục); giữa các lần chỉ hỏi phần tồn đổi.
  const STOCK_FULL_MS=5*60_000;
  function acceptStockSnapshot(snapshot,merged=false){
    if(!merged){if(!stockCache.adopt(snapshot,stockOwner()))return;stockFullAt=Date.now();}stockSnapshotAt=Date.now();stockFetchFailed=false;updateStockStamp();
    // A slow full preload must not replace a newer per-product read.
    for(const [key,hit]of liveCache)if(!hit.p.stockAsOf||hit.p.stockAsOf<=snapshot.asOf)liveCache.delete(key);
    scanLookup.clear();
    for(const [sku,p]of stockCache.scope(snapshot.registerId,snapshot.pricePolicyId,stockOwner()).products){const hit=liveCache.get(snapshot.registerId+'|'+snapshot.pricePolicyId+'|'+sku);for(const code of (hit?.p||p).scanCodes||[])scanLookup.set(snapshot.registerId+'|'+snapshot.pricePolicyId+'|'+code,sku);}
    if(st.register?.id===snapshot.registerId&&st.policy===snapshot.pricePolicyId){st.products=st.products.map(p=>cachedLive(p.sku,snapshot.registerId,snapshot.pricePolicyId,p)||{...p,loading:true});if(nodes.grid)renderProducts();}
  }
  async function refreshStockSnapshot(background=false){
    if(!stockPreloadSupported||!st.register)return;
    const registerId=st.register.id,policyId=st.policy,owner=stockOwner(),scope=registerId+'|'+policyId+'|'+owner;
    if(stockRefreshRequest?.scope===scope)return stockRefreshRequest.promise;
    const have=stockCache.scope(registerId,policyId,owner),delta=have?.base&&have.asOf&&Date.now()-stockFullAt<STOCK_FULL_MS?'&since='+encodeURIComponent(have.asOf)+'&base='+encodeURIComponent(have.base):'';
    const request={scope,promise:null};request.promise=api('/pos/stock-snapshot?registerId='+encodeURIComponent(registerId)+'&pricePolicyId='+encodeURIComponent(policyId)+(!have?.catalogItems?'&metadata=2':'')+delta+(background?'&background=1':'')).then(snapshot=>{
      if(delta&&stockOwner()===owner&&st.register?.id===registerId&&st.policy===policyId){
        if(snapshot?.delta&&stockCache.merge(snapshot,owner)){acceptStockSnapshot(snapshot,true);return;}
        // Danh mục / giá đổi hoặc không ghép được: tải lại bản đầy đủ.
        stockFullAt=0;stockRefreshRequest=null;return refreshStockSnapshot(background);
      }
      if(stockOwner()===owner&&st.register?.id===registerId&&st.policy===policyId){
        if (snapshot?.version !== 1) { stockPreloadSupported = false; clearTimeout(stockRefreshTimer); return; }
        acceptStockSnapshot(snapshot);
      }
    }).catch(e=>{if(stockOwner()!==owner||st.register?.id!==registerId||st.policy!==policyId)return;stockFetchFailed=true;updateStockStamp();if([401,403].includes(e.status)){stockPreloadSupported=false;clearTimeout(stockRefreshTimer);stockCache.clear();liveCache.clear();scanLookup.clear();st.products=st.products.map(p=>({...p,onHand:null,reserved:null,available:undefined,stockSources:null,loading:true}));renderProducts();}else{st.products=st.products.map(p=>({...p,stockStale:true}));renderProducts();}}).finally(()=>{if(stockRefreshRequest===request)stockRefreshRequest=null;});
    stockRefreshRequest=request;return request.promise;
  }
  function updateStockStamp(){if(!nodes.stockStamp)return;const s=st.register&&stockCache.scope(st.register.id,st.policy,stockOwner());nodes.stockStamp.textContent=s?'Tồn cập nhật '+new Date(s.asOf).toLocaleTimeString('vi-VN')+(stockFetchFailed?' · chưa lấy được số mới':' · tự cập nhật nền'):'';}
  function scheduleStockRefresh(){clearTimeout(stockRefreshTimer);if(!stockPreloadSupported)return;stockRefreshTimer=setTimeout(async()=>{if(!root.hidden&&!document.hidden)await refreshStockSnapshot(true);scheduleStockRefresh();},30000);}
  // Quay lại tab: chỉ tải lại khi bản tồn đã cũ (> 15 giây) – thu ngân chuyển tab liên tục không làm máy chủ đọc lại toàn bộ tồn mỗi lần.
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!root.hidden&&Date.now()-stockSnapshotAt>15000)refreshStockSnapshot(true);});

  const cacheProducts = (products, registerId, policyId) => {
    stockOwner();
    const at = Date.now(), prefix = registerId + '|' + policyId + '|';
    for (let p of products) {
      const current=liveCache.get(prefix+p.sku);if(current?.p.stockAsOf&&p.stockAsOf&&current.p.stockAsOf>p.stockAsOf){if(!current.p.stockSources&&p.stockSources)current.p={...current.p,stockSources:p.stockSources};continue;}
      const snapshot=stockCache.scope(registerId,policyId,stockOwner());if(snapshot&&(!p.stockAsOf||p.stockAsOf<snapshot.asOf))p={...p,...stockCache.get(p.sku,registerId,policyId,stockOwner())};
      liveCache.set(prefix + p.sku, { p, at });
      for (const code of p.scanCodes || []) scanLookup.set(prefix + code, p.sku);
    }
  };
  function restoreReadyCatalog(registerId, policyId) {
    st.query = ''; st.catalogPages = [0]; st.catalogDisplayPage=0;
    const ready = readyCatalog?.registerId === registerId && readyCatalog.policyId === policyId ? readyCatalog : null;
    st.localSkus = ready?.localSkus || null; // trang tiếp theo đi tiếp đúng danh sách đã hiện (danh mục tại chỗ hoặc máy chủ)
    if (ready) st.products = ready.products.map(p => cachedLive(p.sku, registerId, policyId,p) || {...p,loading:true});
    st.offset = ready?.nextOffset ?? null;
    renderProducts(); nodes.previous.hidden = true; nodes.more.hidden = st.offset == null;
    nodes.more.textContent = mobileCatalog() ? 'Trang tiếp ›' : 'Xem thêm sản phẩm';
    updateCatalogPager();
    nodes.mobileReference?.closeCatalog();
    return !!ready;
  }
  function addCatalogProduct(p) {
    if(!active()||st.pending||st.busy||p.loading||p.stockStatus==='unopened'||!Number.isFinite(p.available)||p.available<=0)return;
    if(!add(p,false,1))return;
    const hadQuery=!!nodes.search.value||!!st.query;
    clearTimeout(searchTimer);++searchInputVersion;++searchSeq;
    st.catalogLoading=false;nodes.more.disabled=false;nodes.previous.disabled=false;
    nodes.search.value='';if(nodes.catalogSearch)nodes.catalogSearch.value='';
    if(hadQuery){if(!restoreReadyCatalog(st.register.id,st.policy))run(()=>search(false,false,true));}
    else updateCatalogPager();
    nodes.search.focus();
    nodes.mobileReference?.closeCatalog();
  }
  async function search(addScanned = false, more = false, typed = false, previous = false) {
    if (!st.register || workspace.registerCheck) return;
    if (addScanned && (!active() || st.pending || st.busy)) { if (!active()) toast('Mở ca trước khi thêm hàng.', 'err'); return; }
    if (more && st.catalogLoading) return;
    if (more && (nodes.search?.value.trim() || '') !== st.query) return;
    if (previous && st.catalogPages.length < 2) return;
    if(!more)st.catalogDisplayPage=0;
    const registerId=st.register.id,registerName=st.register.name,policyId=st.policy;
    const initialPage = firstCatalogRead && !more && !typed && !addScanned;
    if (initialPage) firstCatalogRead = false;
    if (addScanned && !more) {
      const code = nodes.search?.value.trim();
      if (!code) return;
      const sku = scanLookup.get(registerId + '|' + policyId + '|' + code);
      const cached = sku && cachedLive(sku, registerId, policyId);
      if (cached && cached.scanCodes?.includes(code) && cached.available > 0) {
        clearTimeout(searchTimer); ++searchInputVersion; ++searchSeq;
        nodes.search.value = ''; nodes.search.focus();
        st.catalogLoading = false; nodes.more.disabled = false; nodes.previous.disabled = false;
        if(!await commitScan(cached))return null;
        restoreReadyCatalog(registerId, policyId);
        return cached.sku;
      }
    }
    if (!typed && !more && !addScanned) { liveCache.clear(); if(!stockPreloadSupported)scanLookup.clear(); if(justBootstrappedStock)justBootstrappedStock=false;else await refreshStockSnapshot(); } // bán xong, đổi bảng giá, mở ca…: lấy tồn mới
    if (workspace.registerCheck || st.register?.id !== registerId || st.policy !== policyId) return;
    st.catalogLoading = true;
    nodes.more.disabled = true;
    nodes.previous.disabled = true;
    const seq = ++searchSeq,
      q = nodes.search?.value.trim() || '',
      offset = previous ? st.catalogPages.at(-2) : more ? st.offset : 0,
      mobile = mobileCatalog(), append = more && !mobile,
      limit = mobile ? 20 : 60;
    const scanned = addScanned && !more && !!q, inputVersion = scanned ? ++searchInputVersion : searchInputVersion,
      scanCart = st.cart, scanShift = st.shift?.id, catalogBefore = st.products;
    const restoreScan = () => {
      if (scanned && inputVersion === searchInputVersion && !nodes.search.value) { nodes.search.value = q; nodes.search.focus(); nodes.search.select(); }
    };
    if (scanned) {
      // Consume the scanner's Enter immediately: the next scan must start with an empty field.
      clearTimeout(searchTimer); nodes.search.value = ''; nodes.search.focus();
    }
    try {
      // Cache misses ask the server to resolve exact codes. Typed searches still rank locally.
      if (!more) {
        st.searchVersion=null;
        st.localSkus = !addScanned && !initialPage ? posSearch(q, policyId)?.filter(p=>posCatalogProductVisible(registerName,p)) : null;
        if(q){
          if(stockCache.scope(registerId,policyId,stockOwner())?.catalogItems)st.localSkus=st.localSkus&&stockFirst(st.localSkus,p=>cachedLive(p.sku,registerId,policyId,p));
          else st.localSkus=null;
        }
      }
      const local = st.localSkus?.length ? st.localSkus : null; // [{sku, name, price…}] theo thứ tự xếp hạng
      const base = `/pos/catalog?registerId=${encodeURIComponent(registerId)}&pricePolicyId=${encodeURIComponent(policyId)}`;
      st.query = q;
      // Danh mục tải sẵn: hiện ngay (tồn "đang tải" với mã chưa có trong bộ nhớ tạm), chỉ hỏi máy chủ phần còn thiếu.
      const bySkus = async (previews) => {
        const snapshot=stockCache.scope(registerId,policyId,stockOwner());if(snapshot&&!q)previews=previews.filter(p=>snapshot.products.has(p.sku));
        const page = previews.slice(offset, offset + limit), nextOffset = offset + limit < previews.length ? offset + limit : null;
        const show = () => page.map(x => cachedLive(x.sku,registerId,policyId,x) || { ...x, onHand: 0, reserved: 0, available: 0, loading: true });
        const missing = page.filter(x => !cachedLive(x.sku,registerId,policyId,x)).map(x => x.sku);
        if (missing.length && seq === searchSeq && (!mobile || !more)) { st.products = append ? [...catalogBefore, ...show()] : show(); renderProducts(); }
        if (missing.length) {
          const fresh = await api(`${base}&skus=${encodeURIComponent(missing.join(','))}`), got = new Set(), asked = new Set(missing);
          // Máy chủ chưa hiểu `skus=` (đang triển khai dở / bản cũ) thì trả danh sách khác: không xoá các ô, chuyển sang tìm theo từ khoá.
          if (fresh.products.some(p => !asked.has(p.sku))) return null;
          if (st.register?.id === registerId && st.policy === policyId && st.cart === scanCart && st.shift?.id === scanShift) cacheProducts(fresh.products, registerId, policyId);
          for (const p of fresh.products) got.add(p.sku);
          // Mã không còn bán ở quầy (máy chủ không trả): bỏ khỏi danh sách.
          return { products: show().filter(p => !p.loading || got.has(p.sku)).map(p => cachedLive(p.sku,registerId,policyId) || p), nextOffset };
        }
        return { products: show(), nextOffset };
      };
      const byQuery = async () => {
        const fresh = await api(`${base}&q=${encodeURIComponent(q)}&offset=${offset}&limit=${limit}${scanned ? '&scan=1' : ''}${more&&st.searchVersion?'&searchVersion='+encodeURIComponent(st.searchVersion):''}`);
        if (st.register?.id === registerId && st.policy === policyId && st.cart === scanCart && st.shift?.id === scanShift) cacheProducts(fresh.products, registerId, policyId);
        return fresh;
      };
      // Until stock preload is ready, show allowed metadata as pending, then let
      // the server rank all matches (not just the first local page).
      if(!local&&q&&!more){st.products=(posSearch(q,policyId)||[]).filter(p=>posCatalogProductVisible(registerName,p)).slice(0,limit).map(p=>({...p,loading:true}));renderProducts();}
      let d = local ? await bySkus(local) : null;
      if (!d) { if (local) st.localSkus = null; d = await byQuery(); } // trang tiếp theo cũng tìm theo từ khoá
      // Enter / quét mã: chỉ tự thêm vào giỏ khi máy chủ báo khớp CHÍNH XÁC mã vạch / SKU. Chữ thường (tìm theo tên): chỉ hiện danh sách
      // (ưu tiên danh sách lọc tại chỗ – cùng thứ tự với khi gõ), không tự thêm sản phẩm nào.
      const exact = addScanned && !more ? d.products.find(p => p.sku === d.exactSku) : null;
      if (addScanned && !more && !exact) {
        const fallback = posSearch(q, policyId)?.filter(p=>posCatalogProductVisible(registerName,p));
        if (fallback?.length) { const viaLocal = await bySkus(fallback); if (viaLocal) { st.localSkus = fallback; d = viaLocal; } }
      }
      if (scanned && exact && exact.available > 0) {
        if (st.register?.id !== registerId || st.policy !== policyId || st.shift?.id !== scanShift || st.cart !== scanCart || !active() || st.pending || st.busy) {
          restoreScan(); toast('Đơn hoặc quầy đã thay đổi. Quét lại mã ' + q + '.', 'err'); return;
        }
        // A later typed search/scan may supersede catalog rendering, but must not discard this scan.
        if(!await commitScan(exact))return null;
        if (seq === searchSeq && inputVersion === searchInputVersion) { nodes.search.focus(); restoreReadyCatalog(registerId, policyId); }
        return exact.sku; // Keep the existing catalog; do not refetch 60 products after every scan.
      }
      if (scanned) restoreScan();
      if (seq !== searchSeq) return;
      if(d.searchRestart){toast('Tồn kho đã đổi, kết quả tìm kiếm được làm mới từ trang đầu.');return search(false,false,true);}
      if(!more)st.searchVersion=d.searchVersion||null;
      st.offset = d.nextOffset;
      st.products = append ? [...catalogBefore, ...d.products] : d.products;
      if (!q && !more && !addScanned) readyCatalog = { registerId, policyId, products: d.products, nextOffset: d.nextOffset, localSkus: st.localSkus };
      if (!more) st.catalogPages = [0];
      else if (previous) st.catalogPages.pop();
      else if (mobile) st.catalogPages.push(offset);
      renderProducts();
      const needsDetails=d.products.filter(p=>!p.stockSources).map(p=>p.sku);
      clearTimeout(detailRefreshTimer);
      if(stockPreloadSupported&&needsDetails.length)detailRefreshTimer=setTimeout(()=>api(`${base}&skus=${encodeURIComponent(needsDetails.join(','))}&background=1`).then(fresh=>{
        if(st.register?.id!==registerId||st.policy!==policyId||st.cart!==scanCart||st.shift?.id!==scanShift)return;
        cacheProducts(fresh.products,registerId,policyId);st.products=st.products.map(p=>cachedLive(p.sku,registerId,policyId,p)||p);renderProducts();
      }).catch(()=>{}),200);
      if (mobile || !more) nodes.grid.scrollTop = 0;
      nodes.previous.hidden = !mobile || st.catalogPages.length < 2;
      nodes.more.textContent = mobile ? 'Trang tiếp ›' : 'Xem thêm sản phẩm';
      nodes.more.hidden = d.nextOffset == null;
      updateCatalogPager();
      if (addScanned && !more) {
        if (exact && exact.available > 0) await commitScan(exact);
        else toast(exact ? 'Mã ' + exact.sku + ' đã hết hàng ở quầy.' : d.products.length ? 'Chọn đúng sản phẩm trong danh sách.' : 'Không tìm thấy sản phẩm.');
      }
    } catch (e) {
      restoreScan(); throw e;
    } finally {
      // Chỉ request mới nhất mới mở khoá (request cũ kết thúc muộn không làm nút "Xem thêm" chạy trùng).
      if (seq === searchSeq) {
        st.catalogLoading = false;
        nodes.more.disabled = false;
        nodes.previous.disabled = false;
        updateCatalogPager();
      }
    }
    if (seq === searchSeq) {
      fillFiltered(!more);
      if(!more&&pagedDesktopCatalog()&&st.productFilter!=='all')run(()=>fillCatalogPage());
    }
  }
  /** Lọc Còn hàng / Còn ít / Hết hàng chỉ lọc trên các mã đã tải: ít quá (không đủ cuộn) thì tự tải thêm, tối đa 5 trang mỗi lượt lọc. */
  let autoMore = 0;
  function fillFiltered(reset = false) {
    if (reset) autoMore = 0;
    if (mobileCatalog() || pagedDesktopCatalog()) return; // Both paged layouts stay bounded.
    if (st.productFilter === 'all' || st.offset == null || st.catalogLoading || autoMore >= 5) return;
    const shown = nodes.grid?.querySelectorAll?.('.pos-product-tile')?.length ?? 0;
    if (shown >= 12) return;
    autoMore++;
    run(() => search(false, true));
  }
  function filteredCatalogProducts() {
    const items=st.products.filter(p => st.productFilter === 'all' || !p.loading && Number.isFinite(p.available) && p.stockStatus!=='unopened' && (st.productFilter === 'available' && p.available > 0 || st.productFilter === 'low' && p.available > 0 && p.available < 5 || st.productFilter === 'out' && p.available <= 0));
    return items; // Keep page membership stable; refresh quantities without reordering IDs.
  }
  function updateCatalogPager() {
    if(!nodes.catalogPageLabel)return;
    const paged=pagedDesktopCatalog();
    nodes.catalogPageLabel.hidden=!paged;
    if(!paged){
      nodes.previous.setAttribute('aria-label','Trang trước');nodes.more.setAttribute('aria-label',mobileCatalog()?'Trang tiếp':'Xem thêm sản phẩm');
      nodes.previous.textContent='‹ Trang trước';nodes.more.textContent=mobileCatalog()?'Trang tiếp ›':'Xem thêm sản phẩm';
      nodes.previous.hidden=!mobileCatalog()||st.catalogPages.length<2;nodes.more.hidden=st.offset==null;
      return;
    }
    nodes.previous.hidden=false;nodes.more.hidden=false;
    nodes.previous.textContent='‹';nodes.more.textContent='›';
    nodes.previous.setAttribute('aria-label','Trang sản phẩm trước');nodes.more.setAttribute('aria-label','Trang sản phẩm tiếp');
    nodes.catalogPageLabel.textContent='Trang '+(st.catalogDisplayPage+1);
    nodes.previous.disabled=st.catalogLoading||catalogPageBusy||st.catalogDisplayPage===0;
    nodes.more.disabled=st.catalogLoading||catalogPageBusy||(st.offset==null&&filteredCatalogProducts().length<=(st.catalogDisplayPage+1)*24);
  }
  // Reuse fetched catalog/stock pages, but mount only 24 cards. Paging never mutates the cart.
  async function fillCatalogPage(target=st.catalogDisplayPage) {
    if(!pagedDesktopCatalog())return;
    if(catalogPageBusy){catalogFillPending=true;return;}
    if(st.catalogLoading)return;
    catalogPageBusy=true;updateCatalogPager();
    const query=nodes.search.value,filter=st.productFilter,registerId=st.register?.id,policy=st.policy,version=searchInputVersion,cart=st.cart,shiftId=st.shift?.id,ownerId=user()?.id;
    const current=()=>st.cart===cart&&st.shift?.id===shiftId&&user()?.id===ownerId&&pagedDesktopCatalog()&&nodes.search.value===query&&st.productFilter===filter&&st.register?.id===registerId&&st.policy===policy&&searchInputVersion===version;
    try {
      // Sparse stock filters may need another server page; each request retains the existing scope and price policy.
      while(current()&&st.offset!=null&&filteredCatalogProducts().length<(target+1)*24){
        const offset=st.offset;await search(false,true);
        if(st.offset===offset)break;
      }
      if(current()&&(target===0||filteredCatalogProducts().length>target*24))st.catalogDisplayPage=target;
    } finally {
      catalogPageBusy=false;renderProducts();
      if(catalogFillPending){catalogFillPending=false;queueMicrotask(()=>run(()=>fillCatalogPage()));}
    }
  }
  async function turnCatalogPage(direction) {
    if(st.catalogLoading||catalogPageBusy)return;
    const target=Math.max(0,st.catalogDisplayPage+direction);
    if(direction<0){st.catalogDisplayPage=target;renderProducts();}
    else await fillCatalogPage(target);
    nodes.grid.scrollTop=0;
  }
  function renderProducts() {
    if (!nodes.grid) return;
    // Reuse decoded images across stock refresh/filter redraws of the same SKU.
    const images = new Map([...nodes.grid.querySelectorAll('.pos-product img')].map(img => [img.closest('[data-sku]').dataset.sku, img]));
    for (const image of images.values()) suspendProductThumbnail(image);
    nodes.grid.replaceChildren();
    const matching=filteredCatalogProducts();
    if(pagedDesktopCatalog())st.catalogDisplayPage=Math.min(st.catalogDisplayPage,Math.max(0,Math.ceil(matching.length/24)-1));
    const displayed=pagedDesktopCatalog()?matching.slice(st.catalogDisplayPage*24,(st.catalogDisplayPage+1)*24):matching;
    for (const p of displayed) {
      const tile = el('article', 'pos-product-tile');
      const b = button('', 'pos-product', () => addCatalogProduct(p));
      b.dataset.sku = p.sku;
      b.setAttribute('aria-pressed', String(st.cart.some(x => x.sku === p.sku)));
      if (p.imageUrl && /^https:\/\//.test(p.imageUrl)) {
        const old = images.get(p.sku);
        const im = setProductThumbnail(old?.dataset.productImageSource === p.imageUrl ? old : el('img'), p.imageUrl, 'grid');
        im.alt = p.name;
        b.append(im);
      } else b.append(el('span', 'pos-image-empty', 'Sản phẩm'));
      const priceStock = el('span', 'pos-product-price-stock');
      priceStock.append(
        el('strong', 'pos-product-price', money(p.price)),
        p.loading||!Number.isFinite(p.available) ? el('small', 'pos-stock pos-stock-unknown', 'Chưa xác nhận tồn')
          : el('small', p.available <= 0 ? 'pos-stock pos-stock-out' : p.available < 5 ? 'pos-stock pos-stock-low' : 'pos-stock', (p.stockStatus==='unopened'?'Chưa chốt tồn':p.available<=0?(p.onHand>0&&p.reserved>0?'Đã giữ hết':'Hết tại kho bán'):'Còn '+number(p.available))+(p.stockStale?' · đang cập nhật':'')),
      );
      const displayName=desktopPos()&&workspace.mode==='scan'&&!String(p.name).toLowerCase().includes(String(p.sku).toLowerCase())?p.sku+' · '+p.name:p.name;
      b.append(marked('b', 'pos-product-name', displayName), marked('small', 'pos-product-sku', p.sku), priceStock, el('span', 'pos-product-selection'));
      b.title = p.name + ' · ' + p.sku;
      b.disabled = !active() || p.loading || !Number.isFinite(p.available) || p.stockStatus==='unopened' || p.available <= 0 || !!st.pending;
      tile.append(b);
      if (p.stockSources) {
        const details = el('details', 'pos-product-stock-details');
        const summary = el('summary', '', 'Tồn các kho');
        summary.setAttribute('aria-label', 'Xem tồn các kho của ' + p.sku);
        details.append(summary);
        const stocks = el('div', 'pos-product-stocks');
        for (const entry of stockEntries(p)) {
          const view = button(`${entry.label}: ${number(entry.qty)}`, 'pos-source-stock', () => showProductStock(p, entry.key));
          view.title = entry.explanation;
          view.setAttribute('aria-label', `${entry.label} của ${p.sku}: ${number(entry.qty)}. Xem tồn và xin hàng`);
          stocks.append(view);
        }
        details.append(stocks);
        tile.append(details);
      }
      nodes.grid.append(tile);
    }
    if (!nodes.grid.children.length) nodes.grid.append(el('p', 'pos-note', mobileCatalog() && st.productFilter !== 'all'
      ? 'Không có sản phẩm phù hợp trên trang này. Đổi trang hoặc tìm theo tên/mã.' : 'Không có sản phẩm phù hợp.'));
    if(nodes.catalogSearch)nodes.catalogSearch.value=nodes.search.value;
    for(const b of nodes.productFilters?.querySelectorAll('[data-filter]')||[])b.classList.toggle('active',b.dataset.filter===st.productFilter);
    updateCatalogPager();
    nodes.mobileReference?.syncSearch();
    markProductsInCart();
    if(desktopPos())nodes.grid.hidden=workspace.mode!=='grid'&&!nodes.search?.value.trim();
  }
  /** Chữ có tô đậm từ khoá đang tìm (cùng cách trang Sản phẩm). */
  function marked(tag, cls, text) {
    const t = String(text ?? ''), ranges = st.query ? matchRanges(t, st.query) : [];
    if (!ranges.length) return el(tag, cls, t);
    const node = el(tag, cls);
    let i = 0;
    for (const [a, b] of ranges) { if (a > i) node.append(el('span', '', t.slice(i, a))); node.append(el('mark', '', t.slice(a, b))); i = b; }
    if (i < t.length) node.append(el('span', '', t.slice(i)));
    return node;
  }
  const number = n => new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 3 }).format(Number(n) || 0);
  function stockEntries(p) {
    const d = p.stockSources, names = group => (group.warehouses || []).map(w => `${w.name}: ${number(w.qty)}`).join(' · ');
    return [
      { key: 'store', label: 'Cửa hàng', qty: p.available, explanation: `${d.destination?.name || st.register.name}: tồn sổ kho ${number(p.onHand)}, đang giữ ${number(p.reserved)}, có thể bán ${number(p.available)}.` },
      { key: 'vigifts', label: 'VIGIFTS', qty: d.vigifts.qty, explanation: (names(d.vigifts) || 'Chưa có kho VIGIFTS được phép xem.') + ' Tồn sổ kho nếu đã chốt đầu kỳ, nếu chưa thì tồn đồng bộ; chưa trừ giữ hàng.' },
      { key: 'supplier', label: 'NCC', qty: d.supplier.qty, explanation: (names(d.supplier) || 'Chưa có dữ liệu tồn NCC.') + ' Tồn nguồn NCC đồng bộ, chưa phải hàng có sẵn tại cửa hàng.' },
      { key: 'incoming', label: 'Đang về', qty: d.incoming.qty, explanation: d.incoming.orders.map(incomingStockText).join('\n') || 'Không có đơn mua NCC đã duyệt còn chờ về. Không cộng hàng đang về vào tồn sẵn.' },
    ];
  }
  function showProductStock(p, key) {
    const m = modal('Tồn kho · ' + p.sku);
    m.dlg.classList.add('pos-stock-dialog');
    m.body.append(el('h3', '', p.name));
    for (const entry of stockEntries(p)) {
      const row = el('section', 'pos-stock-detail');
      row.append(el('strong', '', `${entry.label}: ${number(entry.qty)} ${p.unit || ''}`), el('p', 'pos-note', entry.explanation));
      m.body.append(row);
    }
    if (Number(p.reserved) > 0) m.body.append(stockHoldersSection(p));
    renderIncomingOrders(m.body,p.stockSources.incoming.orders,id=>{m.close();go('#/purchases/'+encodeURIComponent(id));});
    m.body.append(el('p', 'pos-note', 'Hàng đang về đã có đơn mua. Muốn lấy trước: mở đơn để làm việc với Sale Admin/Manager, tránh tạo đơn mua trùng.'));
    const actions = el('div', 'pos-stock-actions');
    actions.append(button('Xin hàng', 'btn primary', () => { m.close(); requestProductStock(p, key === 'supplier'); }), button('Đóng', 'btn secondary', m.close));
    m.body.append(actions); m.show();
  }
  /** Ai đang giữ hàng ở kho bán của quầy: cùng số "đang giữ" POS trừ khi tính có thể bán. */
  function stockHoldersSection(p) {
    const box = el('section', 'pos-stock-detail pos-stock-holders');
    box.append(el('strong', '', `Đang giữ: ${number(p.reserved)} ${p.unit || ''}`), el('p', 'pos-note', 'Đang tải danh sách giữ hàng…'));
    const registerId = st.register?.id;
    api('/pos/stock-holders?registerId=' + encodeURIComponent(registerId || '') + '&sku=' + encodeURIComponent(p.sku)).then(d => {
      if (!box.isConnected || st.register?.id !== registerId) return;
      const kind = { quote: 'Báo giá treo tồn', order: 'Đơn / HĐKT chưa giao', pos: 'Bill POS đang giữ chỗ' };
      const line = h => el('li', '', `${kind[h.kind] || 'Giữ hàng'} ${h.ref}${h.customer ? ' · ' + h.customer : ''}: ${number(h.qty)}${h.expiresAt ? ' · hết hạn ' + new Date(h.expiresAt).toLocaleString('vi-VN') : ''}`);
      const parts = [];
      if (d.here.length) { const ul = el('ul', 'pos-stock-holder-list'); ul.append(...d.here.map(line)); parts.push(el('p', 'pos-note', 'Giữ tại kho này:'), ul); }
      if (d.shared.length) {
        const ul = el('ul', 'pos-stock-holder-list'); ul.append(...d.shared.map(line));
        parts.push(el('p', 'pos-note', `Giữ chung trên tổng tồn mọi kho (chưa chọn kho): ${number(d.sharedTotal)}. Kho này phải gánh ${number(d.sharedHere)} vì các kho khác không còn đủ hàng trống.`), ul);
      }
      if (!parts.length) parts.push(el('p', 'pos-note', 'Không còn dòng giữ hàng nào. Số "đang giữ" có thể đã cũ: tải lại tồn để cập nhật.'));
      else if (Math.abs(Number(d.total) - Number(p.reserved)) > 0.0005) parts.push(el('p', 'pos-note', `Hiện tính được đang giữ ${number(d.total)} (khác số trên màn hình): tải lại tồn để cập nhật.`));
      box.replaceChildren(el('strong', '', `Đang giữ: ${number(p.reserved)} ${p.unit || ''}`), ...parts);
    }).catch(e => { if (box.isConnected) box.lastChild.textContent = 'Chưa tải được danh sách giữ hàng: ' + (e.message || 'lỗi không rõ'); });
    return box;
  }
  async function requestProductStock(p, fromSupplier = false) {
    const d = p.stockSources, m = formModal('Xin hàng · ' + p.sku);
    m.dlg.classList.add('pos-stock-dialog');
    const options = d.requestWarehouses.map(w => [w.id, `${w.name} · tồn ${number(w.qty)}`]);
    options.push(['__supplier', 'NCC – tạo đơn mua nháp mới']);
    const source = select([['', 'Chọn kho xin hàng'], ...options], fromSupplier ? '__supplier' : d.requestWarehouses[0]?.id || '');
    source.setAttribute('aria-label', 'Kho xin hàng');
    const qty = field('Số lượng xin', 'number', '1'); qty.input.min = '0.001'; qty.input.step = '0.001'; qty.input.required = true;
    const reason = field('Lý do xin hàng', 'text', 'Bổ sung hàng bán tại ' + st.register.name); reason.input.required = true; reason.input.maxLength = 500;
    const label = el('label', 'pos-field'); label.append(el('span', '', 'Kho xin hàng'), source);
    const supplier = select([['', 'Chọn nhà cung cấp']], ''); supplier.setAttribute('aria-label', 'Nhà cung cấp');
    const supplierLabel = el('label', 'pos-field'); supplierLabel.append(el('span', '', 'Nhà cung cấp'), supplier);
    const address = field('Địa chỉ nhận hàng', 'text', ''); address.input.maxLength = 120;
    const arrival = field('Ngày cần hàng', 'date', '');
    const ncc = el('div'); ncc.append(supplierLabel, address.box, arrival.box, el('p', 'pos-note', 'Tạo đơn mua nháp để kiểm tra và gửi duyệt. Chưa gửi NCC, chưa nhận hàng. Kiểm tra đơn đang về trước khi đặt thêm.'));
    const message = el('p', 'pos-note'), error = el('p', 'pos-stock-error'); error.setAttribute('role', 'alert');
    const send = button('Gửi xin điều chuyển', 'btn primary'); send.type = 'submit';
    let suppliersLoaded = false, loading = false, submitting = false;
    const mode = async () => {
      const isNcc = source.value === '__supplier'; ncc.hidden = !isNcc;
      qty.input.step = isNcc ? '1' : '0.001'; qty.input.min = isNcc ? '1' : '0.001';
      send.textContent = isNcc ? 'Lưu đơn mua nháp' : 'Gửi xin điều chuyển';
      message.textContent = isNcc ? 'Nguồn NCC không phải kho nội bộ để điều chuyển.' : `Kho nhận: ${d.destination?.name || st.register.name}. Gửi chờ duyệt, chưa thay đổi tồn.`;
      if (isNcc && !suppliersLoaded && !loading) {
        loading = true; send.disabled = true;
        try { const result = await api('/purchase-options'); supplier.replaceChildren();
          for (const [id, name] of [['', 'Chọn nhà cung cấp'], ...(result.suppliers || []).map(x => [x.id, x.name])]) { const o = el('option', '', name); o.value = id; supplier.append(o); }
          supplier.value = ''; suppliersLoaded = true;
        } catch (e) { error.textContent = e.message; } finally { loading = false; send.disabled = submitting; }
      }
    };
    source.addEventListener('change', mode);
    m.form.append(label, qty.box, reason.box, ncc, message, error);
    const actions = el('div', 'pos-stock-actions'); actions.append(send, button('Hủy', 'btn secondary', m.close)); m.form.append(actions);
    m.form.addEventListener('submit', async e => {
      e.preventDefault(); if (submitting || loading) return;
      const quantity = Number(qty.input.value), isNcc = source.value === '__supplier';
      error.textContent = '';
      if (!source.value || !Number.isFinite(quantity) || quantity <= 0 || quantity > 1e7 || isNcc && !Number.isInteger(quantity)) { error.textContent = 'Chọn kho xin và nhập số lượng hợp lệ; đơn NCC cần số nguyên dương.'; return; }
      if (reason.input.value.trim().length < 3) { error.textContent = 'Nhập lý do xin hàng.'; return; }
      if (isNcc && (!supplier.value || !address.input.value.trim())) { error.textContent = 'Chọn nhà cung cấp và nhập địa chỉ nhận hàng.'; return; }
      submitting = true; send.disabled = true;
      try {
        if (isNcc) {
          const result = await createPurchaseOrders(api, [{ supplierId: supplier.value, warehouse: address.input.value.trim(), arrivalDate: arrival.input.value, note: reason.input.value.trim(), lines: [{ sku: p.sku, name: p.name, unit: p.unit, quantity, sources: [] }] }]);
          m.close(); toast('Đã lưu đơn mua nháp. Kiểm tra trước khi gửi duyệt.', 'ok'); go('#/purchases/' + encodeURIComponent(result.ids[0]));
        } else {
          const result = await api('/stock-transfers', 'POST', { fromWarehouseId: source.value, toWarehouseId: d.destination.id, reason: reason.input.value.trim(), lines: [{ sku: p.sku, qty: quantity }] });
          m.close(); toast(`Đã gửi ${result.transferNo} – chờ duyệt.`, 'ok');
        }
      } catch (e) { error.textContent = e.message; } finally { submitting = false; send.disabled = false; }
    });
    m.show(); await mode();
  }
  async function scan() {
    if (cameraOpen || pendingScans.size) return;
    cameraOpen = true; updateScanStatus();
    const m = modal('Quét mã bằng camera'), video = el('video', 'pos-camera'),
      hint = el('p', 'pos-note', 'Cho phép camera, đưa mã vạch vào giữa khung và giữ máy ổn định.');
    video.style.width = '100%';
    const scanActions = el('div', 'pos-scan-actions');
    scanActions.append(button('Đóng camera', 'btn secondary', m.close));
    m.body.append(video, hint, scanActions);
    let handle, closed = false;
    const controller = new AbortController();
    const leave = () => m.close();
    window.addEventListener('hashchange', leave);
    m.dlg.addEventListener('close', () => { closed = true; cameraOpen = false; updateScanStatus(); window.removeEventListener('hashchange', leave); controller.abort(); handle?.stop(); });
    m.show();
    try {
      handle = await startBarcodeCamera(video, code => {
        if (closed) return;
        nodes.search.value = code;
        m.close();
        run(submitScan);
      }, { signal: controller.signal, keepWarmMs: 30000 }); // quét món kế tiếp trong 30 giây: dùng lại luồng camera, không xin quyền lại
      if (closed) handle.stop();
    } catch (e) {
      handle?.stop();
      if (closed) return;
      hint.textContent = e.name === 'NotAllowedError' ? 'Chưa được cấp quyền camera. Anh bật quyền Camera cho trang CRM trong cài đặt trình duyệt rồi thử lại.'
        : e.name === 'NotFoundError' ? 'Không tìm thấy camera trên thiết bị này.'
        : e.name === 'NotReadableError' ? 'Camera đang được ứng dụng khác sử dụng. Đóng ứng dụng đó rồi thử lại.' : e.message;
      video.hidden = true;
      scanActions.append(button('Nhập mã thủ công', 'btn primary', () => { m.close(); nodes.search.focus(); }));
    }
  }
  function chooseCustomer(forPayment = false) {
    if (st.pending || st.busy) return;
    if(forPayment!==true){st.resumePaymentAt=0;++customerPaymentRun;}
    run(async () => {
      const m = modal('Chọn khách hàng');
      m.dlg.classList.add('pos-customer-picker');
      const search = el('div', 'pos-customer-search'),
        input = el('input', 'pos-customer-input'),
        suggestions = el('div', 'pos-customer-suggestions'),
        status = el('p', 'pos-customer-hint', 'Đang tải khách hàng…'),
        actions = el('div', 'pos-customer-actions'),
        footer = el('div', 'pos-customer-footer');
      const listId = 'pos-customer-options-' + key();
      let canRetail = canListRetailCustomers(user()), kind = canRetail ? 'retail' : 'business', seq = 0, timer, matches = [], activeIndex = -1, nextOffset = null, loading = false;
      input.type = 'search';
      input.placeholder = 'Tìm tên hoặc số điện thoại…';
      input.autocomplete = 'off';
      input.setAttribute('aria-label', 'Tìm khách hàng');
      input.setAttribute('role', 'combobox');
      input.setAttribute('aria-autocomplete', 'list');
      input.setAttribute('aria-controls', listId);
      suggestions.id = listId;
      suggestions.setAttribute('role', 'listbox');
      suggestions.hidden = true;
      status.setAttribute('role', 'status');
      function collapse() {
        suggestions.hidden = true;
        input.setAttribute('aria-expanded', 'false');
        input.setAttribute('aria-activedescendant', '');
        activeIndex = -1;
      }
      let continuing=false;
      function close(keepPayment=false) { continuing=keepPayment===true;clearTimeout(timer); ++seq; m.close(); }
      function pick(c) {
        const issue = posCustomerIssue(c); if (issue) return toast(issue, 'err');
        st.customer = c;
        nodes.customer.textContent = c ? c.name : 'Chọn khách hàng *';
        invalidate();
        close(true); if (c) resumePayment();
      }
      function filter(value) {
        kind = value;
        for (const [b, v] of [[retail, 'retail'], [business, 'business']]) {
          b.setAttribute('aria-pressed', String(kind === v));
        }
        input.placeholder = value === 'retail' ? 'Tìm khách lẻ theo tên, điện thoại…' : 'Tìm khách B2B theo tên, điện thoại, MST…';
        clearTimeout(timer);
        ++seq;
        matches = [];
        collapse();
        const request = find();
        input.focus();
        return request;
      }
      const retail = button('Khách lẻ', 'btn secondary', () => filter('retail')),
        business = button('Khách B2B', 'btn secondary', () => filter('business')),
        create = button('+ Khách mới', 'btn primary', () => { close(true); newCustomer(); });
      retail.disabled = !canRetail;
      retail.title = canRetail ? 'Danh sách khách lẻ' : 'Tài khoản chưa được cấp quyền xem khách lẻ';
      retail.setAttribute('aria-pressed', String(kind === 'retail'));
      business.setAttribute('aria-pressed', String(kind === 'business'));
      actions.dataset.mobileActions = 'off';
      actions.append(retail, business, create);
      const more = button('Tải thêm khách', 'btn secondary', () => run(() => find(matches.length > 0 && nextOffset !== null)));
      more.hidden = true;
      footer.append(el('span', 'pos-customer-hint', 'Bắt buộc chọn khách hàng cụ thể để lưu đơn.'), button('Đóng', 'btn secondary', close));
      search.append(input, suggestions);
      m.body.append(el('p', 'pos-customer-subtitle', 'Chọn khách trong danh sách hoặc tìm theo tên, số điện thoại.'), actions, search, status, more, footer);
      function renderCustomers(rows, append) {
        if (!append) { matches = []; suggestions.replaceChildren(); activeIndex = -1; }
        const seen = new Set(matches.map(c => c.id)), added = rows.filter(c => !seen.has(c.id)), start = matches.length;
        matches.push(...added);
        suggestions.append(...added.map((c, index) => {
          const i = start + index;
          const option = button('', 'pos-customer-option', () => pick(c));
          option.id = listId + '-' + i;
          option.setAttribute('role', 'option');
          option.setAttribute('aria-selected', 'false');
          option.append(el('strong', '', c.name), el('span', '', [c.phone || 'Chưa có số điện thoại',c.taxCode?.trim()?'MST: '+c.taxCode.trim():''].filter(Boolean).join(' · ')));
          return option;
        }));
        suggestions.hidden = !matches.length;
        input.setAttribute('aria-expanded', String(!!matches.length));
      }
      const latestCustomerRead = createLatestRead();
      async function find(append = false) {
        if (append && (loading || nextOffset === null)) return;
        const n = append ? seq : ++seq, offset = append ? nextOffset : 0, query = input.value.trim();
        if (!append) { nextOffset = null; activeIndex = -1; input.setAttribute('aria-activedescendant', ''); }
        loading = true; more.disabled = true;
        input.setAttribute('aria-busy', 'true');
        status.textContent = append ? 'Đang tải thêm khách…' : 'Đang tìm khách…';
        try {
          const path = '/pos/customers?q=' + encodeURIComponent(query) + '&kind=' + kind + '&offset=' + offset;
          const d = await latestCustomerRead(() => n === seq && m.dlg.open ? api(path) : undefined);
          if (n !== seq || !m.dlg.open) return;
          canRetail = !!d.canListRetail;
          retail.disabled = !canRetail;
          if (!canRetail && kind === 'retail') { filter('business'); return; }
          nextOffset = d.nextOffset ?? null;
          renderCustomers(d.customers, append);
          more.hidden = nextOffset === null;
          more.textContent = 'Tải thêm khách';
          status.textContent = matches.length ? `Đang hiện ${matches.length} khách · cuộn danh sách để tải tiếp.` : 'Không tìm thấy khách. Thử tên, số điện thoại khác hoặc tạo khách mới.';
        } catch (e) {
          if (n === seq && m.dlg.open) { status.textContent = 'Không tải được khách. Bấm để thử lại.'; more.hidden = false; more.textContent = 'Thử lại'; }
        } finally { if (n === seq) { loading = false; more.disabled = false; input.setAttribute('aria-busy', 'false'); } }
      }
      suggestions.addEventListener('scroll', () => { if (suggestions.scrollHeight - suggestions.scrollTop - suggestions.clientHeight < 60) run(() => find(true)); });
      input.addEventListener('input', () => {
        ++seq;
        nextOffset = null; loading = false; more.hidden = true;
        clearTimeout(timer);
        timer = setTimeout(() => run(find), 100);
      });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !suggestions.hidden) { e.preventDefault(); e.stopPropagation(); collapse(); return; }
        if (suggestions.hidden || !matches.length) return;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          activeIndex = activeIndex < 0 ? (e.key === 'ArrowDown' ? 0 : matches.length - 1) : (activeIndex + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length;
          Array.from(suggestions.children).forEach((o, i) => o.setAttribute('aria-selected', String(i === activeIndex)));
          input.setAttribute('aria-activedescendant', listId + '-' + activeIndex);
          suggestions.children[activeIndex].scrollIntoView?.({ block: 'nearest' });
        } else if (e.key === 'Enter' && activeIndex >= 0) { e.preventDefault(); pick(matches[activeIndex]); }
      });
      const leave=()=>{st.resumePaymentAt=0;++customerPaymentRun;};window.addEventListener('hashchange',leave);
      m.dlg.addEventListener('close', () => { ++seq; clearTimeout(timer);if(!continuing)leave();window.removeEventListener('hashchange',leave); });
      collapse();
      m.show();
      input.focus();
      await find();
    });
  }
  function newCustomer() {
    const m = formModal('Khách mới – dùng ngay');
    m.dlg.className += ' pos-customer-create';
    let selected=false;
    const leave=()=>{st.resumePaymentAt=0;++customerPaymentRun;};window.addEventListener('hashchange',leave);
    m.dlg.addEventListener('close',()=>{if(!selected)leave();window.removeEventListener('hashchange',leave);});
    const fields = customerFormFields({requireName:false});
    fields.controls.phone.placeholder = 'Để trống = Bán người tiêu dùng';
    const error = el('p', 'error'); error.setAttribute('role', 'alert');
    const actions = el('div', 'pos-customer-form-actions');
    const save = el('button', 'btn primary', 'Lưu & chọn khách'); save.type = 'submit';
    save.dataset.mobilePrimary = '';
    actions.className += ' pos-form-actions';
    actions.append(button('Huỷ', 'btn secondary', m.close), save);
    m.form.append(fields.root, error, actions);
    const duplicateCheck = bindCustomerDuplicateCheck({api, root:fields.root, read:fields.read, endpoint:'/pos/customers/duplicates/check', active:()=>m.dlg.open,
      onChoose: async c => {
        try {
          const result=await api('/pos/customers?id='+encodeURIComponent(c.id));
          const existing=result.customers.find(x=>x.id===c.id);
          if(!existing){error.textContent='Khách chưa được duyệt hoặc chưa có quyền chọn. Nhờ Manager kiểm tra.';return;}
          const issue=posCustomerIssue(existing);if(issue){error.textContent=issue;return;}
          st.customer=existing;nodes.customer.textContent=existing.name;invalidate();selected=true;m.close();resumePayment();
        }catch(ex){error.textContent=ex.message;}
      }});
    m.dlg.addEventListener('close', duplicateCheck.reset);
    m.form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (save.disabled) return;
      error.textContent = '';
      save.disabled = true;
      try {
        const typed = fields.read(), c = await api('/pos/customers', 'POST', typed);
        st.customer = c;
        nodes.customer.textContent = c.name;
        // Không SĐT / MST: máy chủ trả khách chung "Bán người tiêu dùng"; tên vừa nhập ghi vào ghi chú đơn để không mất.
        if (c.shared) {
          const who = 'Người mua: ' + typed.name;
          if (typed.name && !st.note.includes(who)) st.note = st.note.trim() ? who + '\n' + st.note : who;
          toast('Không có SĐT: dùng khách chung "' + c.name + '", tên khách ghi vào ghi chú đơn.');
        }
        invalidate();
        selected=true;m.close(); resumePayment();
      } catch (ex) { error.textContent = ex.message; }
      finally { save.disabled = false; }
    });
    m.show();
    fields.controls.name.focus();
  }
  async function openShift() {
    const latest = await api('/pos/options' + (st.register?.id ? '?registerId=' + encodeURIComponent(st.register.id) : ''));
    if (latest.current && !latest.current.closedAt) { await load(); toast('Đã sử dụng ca đang mở của cửa hàng.'); return; }
    if (!st.register) return toast(st.options?.canConfigure ? 'Cấu hình quầy trước.' : 'Bạn chưa được giao quầy bán hàng. Nhờ Manager phân quầy theo chức vụ.', 'err');
    // Lấy tiền bàn giao trước khi dựng form: lỗi mạng thì không để lại hộp thoại mồ côi.
    const drawer = await api('/cash?registerId=' + encodeURIComponent(st.register.id));
    const m = formModal('Mở ca bán hàng'),
      reg = select(
        st.options.registers.map((r) => [r.id, r.name]),
        st.register.id,
      ),
      template = select(
        st.options.templates.map((t) => [t.id, `${t.name} ${t.startsAt}–${t.endsAt}`]),
        st.options.templates[0]?.id || '',
      ),
      cash = field('Tiền thực đếm đầu ca trong két', 'text', ''),
      note = field('Ghi chú ca');
    m.dlg.classList.add('pos-open-shift');
    reg.setAttribute('aria-label', 'Quầy bán hàng');
    template.setAttribute('aria-label', 'Ca làm việc');
    const heading = el('header', 'pos-shift-heading');
    heading.append(
      el('span', 'pos-shift-badge', 'BẮT ĐẦU CA LÀM VIỆC'),
      el('h2', '', 'Mở ca bán hàng'),
      el('p', 'pos-note', user().name + ' · ' + when(new Date())),
    );
    m.body.replaceChildren(heading, m.form);
    let openingCash = Number(drawer.nextOpeningCash ?? 0);
    cash.input.type = 'text';
    cash.input.value = '';
    cash.input.inputMode = 'numeric';
    cash.input.placeholder = 'Nhập tổng tiền mặt thực đếm';
    cash.input.min = '0';
    cash.input.required = true;
    const content = el('div', 'pos-shift-content'),
      choices = el('div', 'pos-shift-choices'),
      registerField = el('label', 'pos-field'),
      templateField = el('label', 'pos-field'),
      opening = el('section', 'pos-shift-opening');
    registerField.append(el('span', '', 'Quầy bán hàng'), reg);
    templateField.append(el('span', '', 'Ca làm việc'), template);
    choices.append(registerField, templateField);
    cash.box.classList.add('pos-opening-money');
    cash.box.append(el('span', 'pos-money-unit', 'VNĐ'));
    const comparisonNote = el('p', 'pos-note');
    const countedValue = () => {
      const raw = cash.input.value.trim();
      if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)$/.test(raw)) return null;
      const n = Number(raw.replace(/\./g, ''));
      return Number.isSafeInteger(n) && n >= 0 && n <= 1e12 ? n : null;
    };
    const showComparison = () => {
      const counted = countedValue(), difference = counted == null ? null : counted - openingCash;
      comparisonNote.className = difference ? 'pos-note cash-warning' : 'pos-note';
      comparisonNote.textContent = 'Tiền bàn giao tham chiếu: ' + money(openingCash) + '. ' +
        (difference ? 'Lệch ' + money(difference) + '. Vẫn được mở bán; hệ thống tự tạo tra soát.' : 'Nhập tiền mặt thực đếm. Nếu lệch vẫn được mở bán và tự tạo tra soát.');
    };
    cash.input.addEventListener('input', showComparison);
    showComparison();
    opening.append(cash.box, comparisonNote);
    note.input.placeholder = 'Ghi chú bàn giao hoặc lưu ý trong ca (nếu có)';
    content.append(choices, opening, note.box);
    m.form.append(content);
    if (!st.options.templates.length) template.append(new Option('Ca sáng 08:00–14:00', ''));
    const b = el('button', 'btn primary', 'Bắt đầu bán');
    b.type = 'submit';
    const footer = el('div', 'pos-shift-footer');
    footer.append(button('Huỷ', 'btn secondary', m.close), b);
    m.form.append(footer);
    const requestKey = key();
    m.form.addEventListener('submit', (e) => {
      e.preventDefault();
      run(async () => {
        const countedCash = countedValue();
        if (countedCash == null) throw Error('Nhập tiền thực đếm đầu ca bằng số nguyên VNĐ, từ 0 trở lên.');
        if (m.dlg.dataset.busy) return;
        m.lock(true, b, 'Đang mở ca…');
        try {
          const opened = await api('/pos/shifts/open', 'POST', {
            key: requestKey,
            registerId: reg.value,
            templateId: template.value,
            openingCash: countedCash,
            note: note.input.value,
          });
          if (opened.openingReconciliationId) toast('Đã mở ca bán hàng. Chênh lệch đầu ca đã gửi tra soát tại Sổ quỹ.');
          m.lock(false, b);
          m.close();
          resetPrice();
          st.cart = [];
          await load();
        } finally {
          if (m.dlg.dataset.busy) m.lock(false, b);
        }
      });
    });
    m.show();
    let cashSeq = 0;
    reg.addEventListener('change', () => run(async () => {
      const version = ++cashSeq;
      b.disabled = true;
      cash.input.value = '';
      comparisonNote.textContent = 'Đang lấy tiền bàn giao của quầy…';
      const cashState = await api('/cash?registerId=' + encodeURIComponent(reg.value));
      if (version !== cashSeq) return;
      openingCash = Number(cashState.nextOpeningCash ?? 0);
      cash.input.value = '';
      showComparison();
      if (!m.dlg.dataset.busy) b.disabled = false;
    }));
  }
  function openReturns() {
    openPosReturns({api,toast,shift:st.shift,register:st.register,cartTotal:st.preview?.total||0,onExchange:async({allocation,customer})=>{st.exchangeAllocationId=allocation.id;st.customer=customer;if(allocation.amount >= (st.preview?.total||0))st.method='cash';invalidate();draw();await preview();},onChanged:()=>Promise.all([search(),loadOrderBoard()])});
  }
  async function closeShift() {
    if (dirty()) return toast('Xử lý giỏ hàng hoặc giao dịch chưa rõ kết quả trước khi kết ca.', 'err');
    if (onCloseShift) {
      await onCloseShift();
      await load();
    } else go('#/cash');
  }
  let qrBusy = false;
  function currentShareQr(d=st.qr,ownerId=user()?.id) {
    return !!ownerId&&!!d&&st.qr===d&&user()?.id===ownerId&&!d.paid&&Date.now()<Date.parse(d.expiresAt)&&active()&&!!st.cart.length&&!!st.preview&&d.amount===(st.preview.payable??st.preview.total)&&!st.pending&&!st.busy&&!workspace.recovery&&!workspace.recoveryError&&!workspace.invoiceSwitching;
  }
  async function qr() {
    if(nodes.counterEditor?.locked()||(desktopPos()&&workspace.mode==='grid'&&nodes.counterEditor?.hasDeposit()))return toast('Dùng nút tạo mã trong khối tiền cọc để thu đúng khoản cọc.','err');
    if (st.sepayPick?.qrOrderNo) return toast('Đã chọn tiền về từ QR cũ. Không tạo thêm mã.', 'err');
    if (!requireCustomer() || qrBusy || st.busy) return;
    if(st.qr?.review)return toast(st.qr.review,'err');
    qrBusy = true;
    const reuse=!!st.qr&&(st.qr.paid||Date.parse(st.qr.expiresAt)>Date.now());
    const qrButton = nodes.qr, qrLabel = qrButton?.textContent;
    if (qrButton) { qrButton.disabled = true; qrButton.textContent = 'Đang tạo mã QR…'; qrButton.classList.add('is-busy'); }
    let d;
    try { d = reuse?st.qr:await api('/pos/qr', 'POST', { ...payload(), key: key() }); }
    finally {
      qrBusy = false;
      if (qrButton) { qrButton.textContent = qrLabel; qrButton.classList.remove('is-busy'); }
      refreshPay();
    }
    const m = modal('VietQR – chờ xác nhận thu');
    m.dlg.classList.add('pos-step-modal', 'pos-qr-modal');
    st.qr = d;saveDraft();updateQrPanel();
    const image = el('img', 'pos-qr');
    const status = el('p', 'pos-qr-status is-waiting', 'Đang chờ SePay xác nhận tiền vào…');
    status.setAttribute('role', 'status');
    image.src = d.url;
    image.alt = 'VietQR thanh toán';
    const amount = el('section', 'pos-step-due');
    amount.append(el('span', '', 'Số tiền chuyển khoản'), el('strong', '', money(d.amount)));
    const info = el('div', 'pos-qr-info');
    info.append(image, el('p', 'pos-qr-content', 'Nội dung: ' + d.content), status);
    const received = button('Đã nhận tiền – thu & in', 'btn primary', async () => {
      // Chỉ hoàn tất khi SePay đã xác nhận QR; không cho thu ngân tự đánh dấu đã nhận chuyển khoản.
      if (!d.paid) return toast(TRANSFER_WAIT, 'err');
      if (!(await confirmBox('Cửa hàng đã thực nhận đủ ' + money(d.amount) + ' qua chuyển khoản?'))) return;
      st.method = 'transfer';
      nodes.confirm.checked = true;
      drawMethods();
      m.lock(true, received, 'Đang lưu đơn & in bill…');
      const result = await pay(false, d.id);
      if (m.dlg.open !== false) m.lock(false, received);
      if (!st.pending && result !== 'rejected' && result !== 'busy') m.close();
    });
    const ownerId = user().id;
    const printQr = button('In mã thanh toán', 'btn secondary pos-qr-print', () => run(async () => {
      if (printQr.disabled) return;
      m.lock(true, printQr, 'Đang chuẩn bị in…');
      try {
        await printPaymentQr({ ...d, register: st.register }, () => st.qr === d && !d.review && user().id === ownerId && Date.now() < Date.parse(d.expiresAt));
      } finally { m.lock(false, printQr); }
    }));
    const footer = el('div', 'pos-step-footer pos-qr-footer');
    const shareArea=el('section','pos-qr-share'),shareStatus=el('p','muted','Điện thoại NVBH cần đang mở CRM để tự hiện mã.');
    const target=el('select','');target.setAttribute('aria-label','Cửa hàng nhận mã QR');target.hidden=true;
    let shareOptions=null;
    const prepareShare=()=>api('/pos/qr/'+encodeURIComponent(d.id)+'/share-options').then(x=>{
      if(user()?.id!==ownerId||st.qr!==d)return null;
      shareOptions=x;target.replaceChildren();
      if(x.chooseStore){target.hidden=false;target.append(Object.assign(el('option','','Chọn cửa hàng nhận…'),{value:''}));}
      for(const r of x.options)target.append(Object.assign(el('option','',r.name+' · '+r.recipientCount+' NVBH'),{value:r.id}));
      if(!x.options.length)shareStatus.textContent='Chưa có NVBH được phân quyền nhận QR ở cửa hàng này.';
      return x;
    }).catch(e=>{shareStatus.textContent=e.message||'Chưa chuẩn bị được nơi nhận QR.';return null;});
    const shareOptionsPromise=prepareShare();
    async function sendToPhone(){
      if(sendQr.disabled)return;sendQr.disabled=true;
      try{
        const x=shareOptions||await shareOptionsPromise||await prepareShare();
        if(!x?.options.length||!currentShareQr(d,ownerId))return;
        const targetRegisterId=x.chooseStore?target.value:x.options[0].id;
        if(!targetRegisterId){shareStatus.textContent='Chọn cửa hàng nhận QR trước khi gửi.';target.focus();return;}
        const r=await api('/pos/qr/'+encodeURIComponent(d.id)+'/share','POST',{targetRegisterId,key:crypto.randomUUID()});
        if(user()?.id===ownerId&&st.qr===d)shareStatus.textContent='Đã gửi yêu cầu hiển thị QR tới '+r.recipientCount+' tài khoản NVBH. Điện thoại đang mở CRM sẽ tự hiện mã.';
      }catch(e){shareStatus.textContent=e.message||'Chưa gửi được mã QR.';}finally{if(sendQr.isConnected)sendQr.disabled=false;}
    }
    const sendQr=button('Gửi QR sang điện thoại NVBH','btn secondary pos-qr-send',sendToPhone);
    shareArea.append(target,shareStatus);
    footer.append(button('Đóng', 'btn secondary', () => { if (!m.dlg.dataset.busy) m.close(); }), printQr, sendQr, received);
    received.hidden = !d.paid;
    m.body.append(amount, info, shareArea, footer);
    m.show();
    watchQr(d,ownerId,status,m);
    // Continue watching this QR after closing the popup; cart changes invalidate it.
  }
  function watchQr(d,ownerId,status=null,m=null){
    // Desktop starts polling from the side panel before the dialog opens.
    // Reuse that poll but always notify the latest dialog for this QR.
    if(workspace.watching?.request===d){
      if(m)Object.assign(workspace.watching,{status,modal:m});
      return;
    }
    clearInterval(workspace.statusTimer);
    const watch=workspace.watching={request:d,status,modal:m};
    let polling=false;
    const timer = setInterval(async () => {
      if (workspace.watching!==watch || st.qr !== d || user()?.id !== ownerId || Date.now() > Date.parse(d.expiresAt)) {
        if(workspace.watching===watch)workspace.watching=null;
        return clearInterval(timer);
      }
      if(polling)return;
      polling=true;
      try {
        const state = await api('/pos/qr/' + encodeURIComponent(d.id) + '/status');
        if (workspace.watching!==watch || st.qr !== d || user()?.id !== ownerId) return;
        const {status,modal:m}=watch;
        if(state.requiresReconciliation){
          clearInterval(timer);workspace.watching=null;
          d.paid=false;nodes.confirm.checked=false;
          d.review=state.paid?'Chuyển khoản đến sau khi hết giữ tiền đổi hàng. Cần Manager tra soát trước khi bán.':'Cần đối soát giao dịch QR với quản lý. Không yêu cầu khách chuyển lại.';
          workspace.recoveryError=d.review;
          if(status){status.textContent=d.review;status.className='pos-qr-status pos-warning';}
          for(const item of m?.dlg.querySelectorAll('.pos-qr,.pos-qr-print,.pos-qr-send,.pos-qr-share')||[])item.hidden=true;
          nodes.transferLabel.textContent=d.review;
          refreshPay();updateQrPanel();toast(d.review,'err');return;
        }
        if(!state.paid || (d.paid && (!state.consumed || st.pending || st.busy)))return;
        if (state.consumed) {
          clearInterval(timer);workspace.watching=null;
          st.qr = null;workspace.recoveryError='QR đã được ghi nhận ở đơn '+state.order.orderNo+'. Kiểm tra đơn trước khi bán tiếp.';
          nodes.confirm.checked = false;
          refreshPay();
          toast('Giao dịch đã được ghi nhận: ' + state.order.orderNo);
          if (m?.dlg.open) m.close();
          return;
        }
        d.paid = true;
        if(status){status.textContent = 'SePay đã xác nhận nhận đủ tiền.'; status.className = 'pos-qr-status is-paid';}
        st.method = 'transfer';
        nodes.confirm.checked = true;
        drawMethods();
        nodes.confirm.disabled = true;
        nodes.transferLabel.textContent = 'SePay đã xác nhận cửa hàng nhận đủ ' + money(d.amount);
        refreshPay();saveDraft();updateQrPanel();
        toast('SePay đã xác nhận nhận đủ tiền. Bấm Thu tiền & in để hoàn tất.');
        if (m?.dlg.open) m.close();
      } catch { /* Mất mạng tạm thời: lượt kiểm tra tiếp theo sẽ thử lại. */ }
      finally { polling=false; }
    }, 2000);workspace.statusTimer=timer;
  }
  /** Ship COD: nhập người nhận + địa chỉ chuẩn GHN → kiểm tra lại → tạo đơn. Form giữ nguyên tới khi máy chủ trả lời. */
  function counterDepositForm(hosts) {
    const recovered=workspace.counterDepositDraft;
    const input=el('input'),method=select([['cash','Tiền mặt'],['transfer','Chuyển khoản']],recovered?.method||'transfer');
    input.type='number';input.min='0';input.step='1';input.inputMode='numeric';input.value=recovered?.deposit||'0';input.setAttribute('aria-label','Đã cọc tại quầy (VNĐ)');
    method.setAttribute('aria-label','Hình thức cọc tại quầy');
    const methodBox=el('label','pos-field pos-deposit-method');methodBox.append(method);
    const confirmed=el('input'),confirmation=el('label','pos-note pos-cod-confirm'),error=el('p','error');confirmed.type='checkbox';
    confirmation.append(confirmed,document.createTextNode(' Tôi xác nhận cửa hàng đã thực nhận tiền cọc'));
    const hint=el('p','pos-note','Có cọc: lưu đơn giữ hàng, thu phần còn lại khi nhận hàng trong “Đơn cọc đang xử lý”. Không cọc: thanh toán thường.');
    let qr=null, selected=null;
    const identity=()=>JSON.stringify([counterSepayIdentity(),method.value,input.value]);
    const linked=()=>selected && selected.identity===identity() && !qr?.busy() && !st.qr;
    const bankBox=el('div','pos-deposit-controls pos-sepay-deposit-picker');
    const bankStatus=el('p','pos-note');
    bankStatus.setAttribute('role','status');
    const choose=button('Chọn khoản thu SePay','btn secondary',()=>{
      if(choose.disabled || !active() || !st.preview)return;
      run(()=>pickBankCredit(Number(input.value),identity,(entry,reason,identity)=>{
        if(!input.isConnected || qr.busy() || st.qr)return;
        if(entry.confirmedDepositQr){if(!qr.adoptConfirmed(entry))toast('Giỏ/QR đã đổi. Kiểm tra lại, không thu lần hai.','err');return;}
        selected={entry,reason,identity};
        changed();
      },'counter-deposit'));
    });
    const clear=button('Bỏ chọn khoản SePay','btn secondary small',()=>{selected=null;confirmed.checked=false;changed();});
    bankBox.append(choose,clear,bankStatus);
    const total=()=>st.preview?.total||0;
    const valid=()=>input.value!==''&&Number.isSafeInteger(Number(input.value))&&Number(input.value)>=0&&Number(input.value)<=total();
    const refresh=()=>{
      if(selected && !linked()){selected=null;confirmed.checked=false;}
      qr?.refresh();
      const amount=Number(input.value), hasQr=!!qr?.busy() || !!st.qr;
      input.max=String(total());
      hosts.onDeposit({remaining:valid()?money(total()-amount):'—'});
      confirmation.hidden=amount===0 || method.value==='transfer';
      bankBox.hidden=!st.options?.canSelectSepayDeposit || method.value!=='transfer';
      choose.hidden=!!selected;
      clear.hidden=!selected;
      choose.disabled=!valid() || amount<=0 || hasQr;
      if(selected){
        confirmed.checked=true;
        bankStatus.textContent='SePay · '+money(amount)+' · TK …'+selected.entry.accountLast4+' · '+new Date(selected.entry.transactionAt).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'});
      }else if(hasQr)bankStatus.textContent='';
      else bankStatus.textContent='';
      error.textContent=valid()?'':'Nhập tiền cọc từ 0 đến tổng đơn, không có số lẻ.';
    };
    const changed=()=>{refresh();saveDraft();};
    qr=depositQrControls({el,button,modal,api,money,input,method,confirmed,total,payload,owner:()=>user()?.id,restore:recovered?.depositQr,externalSelected:linked,changed});
    input.addEventListener('input',()=>{confirmed.checked=false;changed();});method.addEventListener('change',()=>{confirmed.checked=false;changed();});confirmed.addEventListener('change',changed);
    hosts.depositHost.replaceChildren(methodBox,input,qr.box,bankBox,confirmation,hint,error);
    refresh();
    return {
      draft:()=>({deposit:input.value,method:method.value,depositQr:qr.snapshot()}),
      dispose:()=>qr.dispose(),refresh,
      locked:()=>!!qr.snapshot(),
      hasDeposit:()=>!valid()||Number(input.value)!==0||!!qr.snapshot(),
      checkout(){
        if(!valid()||Number(input.value)<=0)return toast('Nhập tiền cọc hợp lệ. Nếu đã tạo QR, giữ đúng số cọc để hoàn tất.','err');
        if(method.value==='transfer'&&!linked()&&!qr.requestId())return toast('Chọn khoản thu SePay hoặc chờ xác nhận QR.','err');
        if(!confirmed.checked)return toast('Chỉ lưu cọc khi cửa hàng đã thực nhận tiền.','err');
        const known=qr.snapshot(), bankSelection=linked()?selected:null;
        if(known&&(!qr.requestId()||method.value!=='transfer'))return toast('Khôi phục đúng giỏ và khoản QR trước khi lưu cọc.','err');
        if(st.qr)return toast('Hoàn tất QR thanh toán đang có trước khi lưu cọc.','err');
        const identity=JSON.stringify({cart:payload(),amount:input.value,method:method.value});
        const m=formModal('Kiểm tra tiền cọc tại quầy'),save=el('button','btn primary','Xác nhận lưu đơn cọc');save.type='submit';
        const rejection=el('div','error pos-checkout-error');rejection.setAttribute('role','alert');
        if(qr.requestId() && st.preview?.giftConsent)
          m.form.append(el('p','pos-note','Quà theo QR cọc gốc: '+st.preview.promotion.gifts.map(g=>g.sku+' × '+g.qty).join(', ')));
        m.form.append(rejection,el('p','',`Tổng đơn: ${money(total())} · Đã nhận: ${money(Number(input.value))} · Còn lại: ${money(total()-Number(input.value))}`),el('p','pos-note','Đơn giữ hàng để nhận sau. Mở “Đơn cọc đang xử lý” để thu nốt và giao hàng.'),save);
        m.form.addEventListener('submit',async event=>{
          event.preventDefault();if(st.busy||st.pending||!active()||!st.preview||!requireCustomer())return;
          if(!valid()||!confirmed.checked||(bankSelection && (!linked() || bankSelection!==selected))||identity!==JSON.stringify({cart:payload(),amount:input.value,method:method.value})){m.close();return toast('Giỏ hoặc tiền cọc đã đổi. Kiểm tra lại trước khi lưu.','err');}
          save.disabled=true;
          const result=await submit({...payload(),key:key(),counterDeposit:true,initialAmount:Number(input.value),method:method.value,confirmed:true,...(bankSelection?{sepayDeposit:{id:bankSelection.entry.id,reason:bankSelection.reason,confirmed:true}}:{}),...(qr.requestId()?{paymentRequestId:qr.requestId()}: {})},()=>m.close(),rejection);
          if(result==='unknown')m.close();else save.disabled=false;
        });m.show();
      },
    };
  }
  function codForm(embedded=null) {
    let total = st.preview?.total || 0;
    const m = embedded ? inlineCodSurface(document,embedded.formHost,embedded.carrierBody,embedded.carrierFooter,embedded.depositHost) : formModal('Giao Hàng Nhanh · nhập địa chỉ');
    m.dlg.classList.add('pos-step-modal', 'pos-cod-modal');
    m.body.querySelectorAll?.('h2')?.[0]?.append?.(el('span', 'pos-payment-meta', st.customer?.name || ''));
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
    const address = field('Số nhà, tên đường'),
      phone = field('Điện thoại người nhận', 'tel', st.customer?.phone || ''),
      receiver = field('Người nhận', 'text', st.customer?.name || ''),
      date = field('Ngày giao', 'date', today),
      ghnOrderCode = field('Mã vận đơn GHN (nếu đã có)', 'text', '');
    ghnOrderCode.input.placeholder = 'Ví dụ: GYMNNELK';
    // Quầy Lock và showroom Minh Long: bấm xác nhận là CRM tự tạo vận đơn GHN bằng đúng tài khoản của quầy.
    const deliveryLabels={ghn:'GHN',anh_chinh:'Xe anh Chinh',chanh_xe:'Chành xe',nhat_tin:'Nhất Tín',other:'Đơn vị khác'};
    const deliveryMethod=select(Object.entries(deliveryLabels),workspace.deliveryDraft?.deliveryMethod||'ghn');deliveryMethod.setAttribute('aria-label','Hình thức giao');
    const deliveryMethodBox=el('label','pos-field');deliveryMethodBox.append(el('span','','Hình thức giao'),deliveryMethod);
    const manual=()=>deliveryMethod.value!=='ghn';
    const autoGhn=()=>!manual()&&isAutoGhnRegister(st.register?.name||'');
    const carrierName=field('Tên nhà xe / người giao'),carrierPhone=field('Điện thoại đơn vị giao','tel'),trackingCode=field('Mã vận đơn / phiếu gửi');
    carrierName.input.maxLength=200;carrierPhone.input.maxLength=100;trackingCode.input.maxLength=100;

    const weight = field('Khối lượng (gram)', 'number', '500'), shipNote = field('Ghi chú cho shipper', 'text', '');
    weight.input.min = '1'; weight.input.max = '50000'; weight.input.step = '1'; weight.input.inputMode = 'numeric';
    shipNote.input.maxLength = 500; shipNote.input.placeholder = 'Ví dụ: Gọi trước khi giao, hàng dễ vỡ…';
    const requiredNote = el('select'), requiredBox = el('label', 'pos-field');
    requiredNote.setAttribute('aria-label', 'Cho khách xem hàng');
    const requiredLabels = { CHOXEMHANGKHONGTHU: 'Cho xem hàng, không cho thử', CHOTHUHANG: 'Cho thử hàng', KHONGCHOXEMHANG: 'Không cho xem hàng' };
    for (const [v, t] of Object.entries(requiredLabels)) { const o = el('option', '', t); o.value = v; requiredNote.append(o); }
    requiredNote.value = 'CHOXEMHANGKHONGTHU';
    requiredBox.append(el('span', '', 'Khi giao'), requiredNote);
    let shipFee = Number(st.preview?.fees?.shippingFee || 0);
    const shippingInfoText=()=>shipFee ? `Phí ship thu khách ${money(shipFee)} (đã cộng vào tiền COD). GHN tính phí vận chuyển cho shop.` : 'Free ship: không thu phí ship của khách (nhập ở ô "Phí ship" trong giỏ nếu cần thu). GHN tính phí vận chuyển cho shop.';
    const shipInfo = el('p', 'pos-note', shippingInfoText());
    const steps = el('ol', 'pos-steps');
    const stepItems = ['Thông tin giao', 'Kiểm tra lại', 'Tạo đơn COD'].map((t, i) => { const li = el('li', i ? '' : 'is-current'); li.append(el('b', '', String(i + 1)), el('span', '', t)); steps.append(li); return li; });
    const setStep = (n) => stepItems.forEach((li, i) => { li.className = i < n ? 'is-done' : i === n ? 'is-current' : ''; });
    const ghnIntro = el('p', 'pos-note pos-step-intro', 'Thông tin đơn hàng và người nhận đã được lấy sẵn. Chọn địa chỉ chuẩn Giao Hàng Nhanh trước khi xác nhận đơn COD.');
    address.input.required = phone.input.required = receiver.input.required = true;
    address.input.placeholder = 'Ví dụ: 123 Nguyễn Trãi';
    phone.input.inputMode = 'tel';
    const ghn = ghnLocationFields(async (extra = {}) => (await api('/pos/ghn/locations', 'POST', { registerId: st.register.id, ...extra })).locations);
    const { province, district, ward } = ghn;
    const deposit = field('Đã thu trước / tạm ứng (VNĐ)', 'number', '0');
    deposit.input.min = '0'; deposit.input.max = String(total); deposit.input.step = '1'; deposit.input.inputMode = 'numeric'; deposit.input.required = true;
    const method = el('select'), methodBox = el('label', 'pos-field');
    method.setAttribute('aria-label', 'Hình thức thu trước');
    for (const [value, name] of [['cash', 'Tiền mặt'], ['transfer', 'Chuyển khoản']]) {
      const option = el('option', '', name); option.value = value; method.append(option);
    }
    method.value = 'transfer';
    methodBox.append(el('span', '', 'Hình thức thu trước'), method);
    const confirmed = el('input'), confirmation = el('label', 'pos-note pos-cod-confirm'); confirmed.type = 'checkbox';
    confirmation.append(confirmed, document.createTextNode(' Tôi xác nhận cửa hàng đã thực nhận tiền cọc'));
    const remaining = el('strong', 'pos-cod-remaining'), paidBefore = el('b', '', money(0)), validation = el('p', 'error'), serverError = el('p', 'error pos-step-error'); validation.setAttribute('role', 'alert'); serverError.setAttribute('role', 'alert');
    const summary = el('div', 'pos-step-summary');
    const row = (label, value, cls = '') => { const r = el('div', cls); r.append(el('span', '', label), value); return r; };
    const totalAmount=el('b','',money(total));
    const depositSummaryRow=row('Đã thu trước',paidBefore);
    summary.append(row('Tổng đơn', totalAmount), depositSummaryRow, row('Còn thu khi giao', remaining, 'is-main'));
    const section = (title, ...children) => { const box = el('section', 'pos-step-section'); box.append(el('h3', '', title), ...children); return box; };
    const grid = (...children) => { const g = el('div', 'pos-step-grid'); g.append(...children); return g; };
    const editView = el('div', 'pos-step-body');
    const addressSection=section('Địa chỉ giao (chuẩn GHN)', address.box, grid(province.box, district.box, ward.box), ghn.retry, grid(date.box, ghnOrderCode.box));
    const ghnSection=section('Vận đơn GHN (tự tạo khi xác nhận)',grid(weight.box,requiredBox),shipNote.box,shipInfo);
    const manualSection=section('Thông tin đơn vị giao',carrierName.box,carrierPhone.box,trackingCode.box);
    editView.append(
      deliveryMethodBox,ghnIntro,
      section('Người nhận', grid(receiver.box, phone.box)),
      addressSection,ghnSection,
      ...(!embedded?[manualSection]:[]),
      section('Thu trước', grid(deposit.box, methodBox), confirmation, summary),
      el('p', 'pos-note', 'Tiền mặt: tích đã nhận. Chuyển khoản: tạo QR, tiền về tự xác nhận. Phần còn lại thu khi giao.'),
      validation,
    );
    const review = el('div', 'pos-step-body pos-step-review'); review.hidden = true;
    const save = el('button', 'btn primary', 'Kiểm tra lại');
    save.type = 'submit';
    const back = button('← Quay lại thanh toán', 'btn secondary', () => {
      if (m.dlg.dataset.busy) return;
      if (reviewing) return edit();
      if(embedded){nodes.reference.setMode('scan');return;}
      m.close(); openPayment();
    });
    const footer = el('div', 'pos-step-footer'); footer.append(back, save);
    const fullAddress = () => manual()?address.input.value.trim():ghn.fullAddress(address.input.value);
    let depositQr=null, sepayDeposit=null;
    const depositIdentity=()=>JSON.stringify({owner:user()?.id,cart:payload(),total,amount:Number(deposit.input.value),method:method.value});
    const chosenSepay=()=>sepayDeposit?.identity===depositIdentity()?sepayDeposit:null;
    const sepayStatus=el('p','pos-note');
    sepayStatus.setAttribute('role','status');
    const sepayBox=el('div','pos-deposit-controls pos-sepay-deposit-picker');
    const clearSepay=button('Bỏ chọn khoản SePay','btn secondary small',()=>{
      sepayDeposit=null;confirmed.checked=false;if(reviewing)edit();updateDeposit();
    });
    const bankTime=(iso)=>new Date(iso).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'});
    const chooseSepay=button('Chọn khoản thu SePay','btn secondary',async()=>{
      const amount=Number(deposit.input.value),identity=depositIdentity();
      if(!st.options?.canSelectSepayDeposit||method.value!=='transfer'||amount<=0||amount>total||depositQr?.busy())return;
      const picker=modal('Chọn khoản thu SePay');
      const status=el('p','pos-note','Đang tải khoản thu chưa gắn…');status.setAttribute('role','status');
      picker.body.append(el('p','pos-note',money(amount)+' · Đúng tài khoản quầy · 14 ngày gần nhất'),status);
      picker.show();
      try{
        const restored=await api('/pos/confirmed-deposit-qr-preview','POST',{...payload(),depositAmount:amount});
        if(!picker.dlg.open)return;
        if(identity!==depositIdentity()||depositQr?.busy()){status.textContent='Giỏ hoặc QR đã đổi. Đóng và mở lại để kiểm tra.';return;}
        if(restored?.qr){
          const d=restored.qr;
          if(d.amount!==amount||!d.id||!d.orderNo||!d.transactionAt)throw Error('Chưa xác minh QR cọc gốc.');
          status.textContent='Đúng QR cọc của giỏ này · '+d.orderNo+' · '+money(amount)+' · '+bankTime(d.transactionAt)+'. Không thu lại.';
          picker.body.append(button('Chọn QR đã nhận tiền','btn primary',()=>{
            if(!picker.dlg.open||identity!==depositIdentity()||depositQr?.busy()||!depositQr.adoptConfirmed(d))return toast('Giỏ/QR đã đổi. Kiểm tra lại, không thu lần hai.','err');
            picker.close();if(reviewing)edit();updateDeposit();saveDraft();
          }));return;
        }
        const q=new URLSearchParams({registerId:st.register.id,shiftId:st.shift.id,amount:String(amount)});
        const result=await api('/pos/sepay-deposit-candidates?purpose=cod&'+q);
        if(!picker.dlg.open)return;
        if(identity!==depositIdentity()||depositQr?.busy()){status.textContent='Giỏ hoặc QR đã đổi. Đóng và mở lại để kiểm tra.';return;}
        const entries=Array.isArray(result.candidates)?result.candidates:[];
        if(!entries.length){status.textContent='Không có khoản chưa gắn khớp số tiền và tài khoản quầy.';return;}
        status.textContent='Chọn giao dịch theo ngày và nội dung. Không chọn chỉ vì trùng số tiền.';
        const group=el('div','pos-sepay-deposit-list'), reason=field('Lý do đối soát','text');
        reason.input.maxLength=500;
        const verify=el('input');verify.type='checkbox';
        const verifyLabel=el('label','pos-note');verifyLabel.append(verify,document.createTextNode(' Tôi đã kiểm đúng khách, ngày chuyển và khoản này chưa được ghi thu.'));
        let picked=null;
        const use=button('Dùng khoản này','btn primary',()=>{
          if(!picked||!verify.checked||reason.input.value.trim().length<10||identity!==depositIdentity()||depositQr?.busy())return;
          confirmed.checked=false;
          sepayDeposit={id:picked.id,reason:reason.input.value.trim(),confirmed:true,identity,transactionAt:picked.transactionAt,accountLast4:picked.accountLast4};
          picker.close();if(reviewing)edit();updateDeposit();
        });
        const sync=()=>{use.disabled=!picked||!verify.checked||reason.input.value.trim().length<10;};
        for(const entry of entries){
          const label=el('label','pos-sepay-deposit-option'), radio=el('input');radio.type='radio';radio.name='pos-sepay-deposit-'+m.form.id;
          radio.addEventListener('change',()=>{picked=entry;verify.checked=false;sync();});
          label.append(radio,el('strong','',bankTime(entry.transactionAt)+' · '+money(entry.amount)+' · •••• '+entry.accountLast4),el('span','',entry.content||'Không có nội dung'));
          group.append(label);
        }
        verify.addEventListener('change',sync);reason.input.addEventListener('input',sync);sync();
        picker.body.append(group,reason.box,verifyLabel,use);
      }catch(e){status.textContent=e.message||'Chưa tải được khoản thu SePay.';}
    });
    sepayStatus.id=m.form.id+'-sepay-status';
    chooseSepay.setAttribute('aria-describedby',sepayStatus.id);
    sepayBox.append(chooseSepay,clearSepay,sepayStatus);
    const pendingDeliveryTotals = () => {
      totalAmount.textContent = remaining.textContent = paidBefore.textContent = '—';
      summary.setAttribute('aria-label', 'Chưa có tổng tiền mới');
      embedded?.onDeposit?.({paid:'—',remaining:'—'});
      save.disabled = chooseSepay.disabled = true;
    };
    const updateDeposit = () => {
      const selectionChanged=sepayDeposit&&!chosenSepay();
      if(selectionChanged){
        sepayDeposit=null;confirmed.checked=false;
      }
      const linked=chosenSepay();
      depositQr?.refresh();
      if (embedded && !st.preview) return pendingDeliveryTotals();
      const n = Number(deposit.input.value), valid = deposit.input.value !== '' && Number.isSafeInteger(n) && n >= 0 && n <= total;
      remaining.textContent = money(valid ? total - n : total);
      paidBefore.textContent = money(valid ? n : 0);
      embedded?.onDeposit?.({paid:valid?money(n):'—',remaining:valid?money(total-n):'—'});
      summary.setAttribute('aria-label', 'Còn lại thu COD: ' + remaining.textContent);
      validation.textContent = valid ? '' : 'Nhập số tiền thu trước từ 0 đến tổng đơn, không có số lẻ.';
      methodBox.hidden = false;
      const transfer=method.value==='transfer';
      // Only a matching paid QR or an explicitly selected credit proves a transfer.
      confirmed.disabled=transfer;
      confirmation.hidden = !valid || n === 0 || transfer;
      if(transfer)confirmed.checked=!!depositQr?.requestId() && !linked;
      sepayBox.hidden=method.value!=='transfer';
      // Không có quyền đối soát SePay: chỉ hiện hướng dẫn ngắn thay cho nút chọn giao dịch.
      chooseSepay.hidden=!st.options?.canSelectSepayDeposit;
      if(linked)chooseSepay.hidden=true;
      chooseSepay.disabled=!valid||n===0||!!depositQr?.busy();
      clearSepay.hidden=!linked;
      if(linked)sepayStatus.textContent='SePay đã chọn · '+bankTime(linked.transactionAt)+' · '+money(n)+' · •••• '+linked.accountLast4;
      else if(depositQr?.busy())sepayStatus.textContent='';
      else if(!st.options?.canSelectSepayDeposit)sepayStatus.textContent='Khách chuyển không theo QR: nhờ quản lý chọn giao dịch SePay.';
      else if(!valid||n===0)sepayStatus.textContent='';
      else sepayStatus.textContent=selectionChanged?'Giỏ hoặc tiền cọc đã đổi. Chọn lại khoản SePay.':'';
      depositSummaryRow.firstChild.textContent=linked?'Đã chọn khoản thu SePay':n>0&&!confirmed.checked?'Tiền cọc chờ thu':'Đã thu trước';
      save.disabled = !valid || (n > 0 && !confirmed.checked && !linked);
    };
    deposit.input.addEventListener('input', () => { confirmed.checked = false; updateDeposit(); });
    method.addEventListener('change', () => { confirmed.checked = false; updateDeposit(); });
    confirmed.addEventListener('change', updateDeposit);
    let reviewing = false;
    const edit = () => {
      reviewing = false; setStep(0); editView.hidden = false; review.hidden = true;
      back.textContent = '← Quay lại thanh toán'; save.textContent = 'Kiểm tra lại'; updateDeposit();
    };
    const showReview = () => {
      reviewing = true; setStep(1);
      const n = Number(deposit.input.value);
      const lines = [
        ['Hình thức giao',deliveryLabels[deliveryMethod.value]],
        ...(manual()?[['Đơn vị giao',carrierName.input.value.trim()||deliveryLabels[deliveryMethod.value]],['Điện thoại đơn vị giao',carrierPhone.input.value.trim()],['Mã vận đơn',trackingCode.input.value.trim()]]:[]),
        ['Người nhận', `${receiver.input.value.trim()} · ${phone.input.value.trim()}`],
        ['Địa chỉ', fullAddress()],
        ['Ngày giao', date.input.value.split('-').reverse().join('/')],
        ['Tổng đơn', money(total)],
        ...(depositQr.requestId() && st.preview?.giftConsent ? [['Quà theo QR cọc gốc',st.preview.promotion.gifts.map(g=>g.sku+' × '+g.qty).join(', ')]] : []),
        ...(n > 0 ? [['Đã thu trước', money(n) + (chosenSepay() ? ' · SePay '+bankTime(chosenSepay().transactionAt) : method.value === 'transfer' ? ' · chuyển khoản' : ' · tiền mặt')]] : []),
        ...(autoGhn() && !ghnOrderCode.input.value.trim() ? [['Vận đơn GHN', `Tự tạo · ${Number(weight.input.value).toLocaleString('vi-VN')} g · ${requiredLabels[requiredNote.value] || ''}` + (shipNote.input.value.trim() ? ' · ' + shipNote.input.value.trim() : '')],
          ['Phí ship thu khách', shipFee ? money(shipFee) : 'Free ship']] : !manual()&&ghnOrderCode.input.value.trim() ? [['Mã vận đơn GHN', ghnOrderCode.input.value.trim()]] : []),
      ];
      const list = el('dl', 'pos-review-list');
      for (const [k, v] of lines) list.append(el('dt', '', k), el('dd', '', v));
      const due = el('section', 'pos-step-due'); due.append(el('span', '', 'Còn lại thu khi giao (COD)'), el('strong', '', money(total - n)));
      review.replaceChildren(el('p', 'pos-note pos-step-intro', 'Kiểm tra lần cuối thông tin người nhận, địa chỉ và tiền thu COD. Bấm xác nhận để tạo đơn.'), due, list);
      editView.hidden = true; review.hidden = false;
      back.textContent = '← Sửa thông tin'; save.textContent = autoGhn() && !ghnOrderCode.input.value.trim() ? 'Xác nhận, tạo đơn COD & vận đơn GHN' : 'Xác nhận & tạo đơn COD'; save.disabled = false;
    };
    m.form.append(steps, serverError, editView, review, footer);
    if(embedded){embedded.carrierBody.append(manualSection,summary);for(const n of manualSection.querySelectorAll('input')){n.setAttribute('form',m.form.id);n.addEventListener('input',()=>{if(reviewing)edit();saveDraft();});}deposit.input.setAttribute('form',m.form.id);deposit.input.setAttribute('aria-label','Đã cọc (VNĐ)');embedded.depositHost.replaceChildren(deposit.input);deposit.box.hidden=true;deposit.input.addEventListener('input',()=>{if(reviewing)edit();saveDraft();});save.setAttribute('form',m.form.id);embedded.carrierFooter.append(footer);}
    const recovered=embedded?workspace.deliveryDraft:null;let restoringDelivery=!!recovered;
    if(recovered){for(const [f,k]of [[address,'address'],[phone,'phone'],[receiver,'receiver'],[date,'date'],[ghnOrderCode,'ghnOrderCode'],[weight,'weight'],[shipNote,'shipNote'],[deposit,'deposit'],[carrierName,'carrierName'],[carrierPhone,'carrierPhone'],[trackingCode,'trackingCode']])if(recovered[k]!=null)f.input.value=recovered[k];if(recovered.method)method.value=recovered.method;if(recovered.requiredNote)requiredNote.value=recovered.requiredNote;}
    const updateCarrier=()=>{
      const hand=manual();embedded?.onCarrier?.(deliveryLabels[deliveryMethod.value]);
      manualSection.hidden=!hand;ghnSection.hidden=!autoGhn();ghnIntro.hidden=hand;
      addressSection.querySelector('h3').textContent=hand?'Địa chỉ giao đầy đủ':'Địa chỉ giao (chuẩn GHN)';
      for(const f of [province,district,ward])f.box.hidden=hand;
      ghnOrderCode.box.hidden=hand;ghn.retry.hidden=hand||!province.select.disabled;
      carrierName.input.required=hand&&['chanh_xe','other'].includes(deliveryMethod.value);
      for(const n of manualSection.querySelectorAll('input'))n.disabled=!hand;
    };
    deliveryMethod.addEventListener('change',()=>{if(reviewing)edit();updateCarrier();saveDraft();});
    depositQr=depositQrControls({el,button,modal,api,money,input:deposit.input,method,confirmed,total:()=>st.preview?total:0,payload,owner:()=>user()?.id,restore:recovered?.depositQr,externalSelected:()=>!!chosenSepay(),changed:()=>{updateDeposit();if(reviewing)edit();saveDraft();}});
    const closeDepositForm=m.close;m.close=()=>{depositQr.dispose();closeDepositForm();};
    if(embedded){methodBox.classList.add('pos-deposit-method');method.addEventListener('change',()=>{if(reviewing)edit();saveDraft();});embedded.depositHost.prepend(methodBox);embedded.depositHost.append(depositQr.box,sepayBox,confirmation);}else deposit.box.append(depositQr.box,sepayBox);
    updateCarrier();updateDeposit();
    m.form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (m.dlg.dataset.busy) return;
      if(embedded){if(!requireCustomer())return;if(st.busy||st.pending||workspace.recovery||workspace.recoveryError||!active()||!st.preview||!st.cart.length)return;}
      if (!reviewing) {
        updateDeposit(); if (save.disabled) return;
        if (!receiver.input.value.trim() || !phone.input.value.trim() || !address.input.value.trim()) { validation.textContent = 'Nhập đủ người nhận, điện thoại và số nhà, tên đường.'; return; }
        if(manual()&&['chanh_xe','other'].includes(deliveryMethod.value)&&!carrierName.input.value.trim()){validation.textContent='Nhập tên nhà xe / đơn vị giao.';return;}
        if (!manual()&&!ghn.complete()) { validation.textContent = 'Chọn đủ Tỉnh/Thành, Quận/Huyện và Phường/Xã theo GHN.'; return toast(validation.textContent, 'err'); }
        if (autoGhn() && !ghnOrderCode.input.value.trim()) {
          const w = Number(weight.input.value);
          if (!Number.isInteger(w) || w < 1 || w > 50000) { validation.textContent = 'Nhập khối lượng từ 1 đến 50.000 gram (số nguyên).'; return; }
          if (!/^0\d{9}$/.test(phone.input.value.replace(/[^\d+]/g, '').replace(/^\+?84/, '0'))) { validation.textContent = 'Số điện thoại người nhận cần 10 số, bắt đầu bằng 0 (GHN yêu cầu).'; return; }
        }
        return showReview();
      }
      updateDeposit(); if(save.disabled)return;
      const n = Number(deposit.input.value), linked=chosenSepay();
      const body = {
        ...payload(),
        key: key(),
        fulfillmentMode: 'cod',
        ...(linked?{sepayDeposit:{id:linked.id,reason:linked.reason,confirmed:true}}:{}),
        ...(n > 0 ? { depositAmount: n, method: method.value, confirmed: method.value === 'transfer' && confirmed.checked, ...(method.value==='transfer'&&depositQr.requestId()?{paymentRequestId:depositQr.requestId()}: {}) } : {}),
        delivery: {
          deliveryMethod:deliveryMethod.value,
          ...(manual()?{carrierName:carrierName.input.value.trim()||deliveryLabels[deliveryMethod.value],carrierPhone:carrierPhone.input.value.trim(),trackingCode:trackingCode.input.value.trim()}:{}),
          address: fullAddress(),
          receiverName: receiver.input.value,
          receiverPhone: phone.input.value,
          plannedDate: date.input.value,
          ...(!manual()&&ghnOrderCode.input.value.trim() ? { ghnOrderCode: ghnOrderCode.input.value.trim() } : {}),
          ...(!manual()?{ghnProvinceId:province.select.value,ghnDistrictId:district.select.value,ghnWardCode:ward.select.value}:{}),
          ...(autoGhn() ? { ghnWeight: Number(weight.input.value), ghnRequiredNote: requiredNote.value, ghnNote: shipNote.input.value.trim() } : {}),
        },
      };
      setStep(2); serverError.textContent = '';
      m.lock(true, save, 'Đang tạo đơn COD…');
      const result = await submit(body, m.close, serverError);
      if (result === 'saved' || result === 'unknown') { if (m.dlg.open !== false) m.close(); return; }
      m.lock(false, save);
      setStep(1);
      if (result === 'rejected') { edit(); serverError.textContent = 'Máy chủ chưa tạo đơn. ' + serverError.textContent; }
    });
    m.show();
    run(async()=>{try{if(recovered&&!manual())await ghn.prefill(recovered);else if(!manual())await ghn.loadProvinces();}finally{restoringDelivery=false;updateCarrier();if(embedded)saveDraft();}});
    deliveryMethod.addEventListener('change',()=>{if(!manual()&&!province.select.value)run(ghn.loadProvinces);});
    if(embedded){m.form.addEventListener('input',saveDraft);m.form.addEventListener('change',saveDraft);}
    if(embedded)return {
      busy:()=>!!m.dlg.dataset.busy,
      submit(){if(!save.disabled)m.form.requestSubmit(save);},
      draft:()=>({depositQr:depositQr.snapshot(),deliveryMethod:deliveryMethod.value,carrierName:carrierName.input.value,carrierPhone:carrierPhone.input.value,trackingCode:trackingCode.input.value,address:address.input.value,phone:phone.input.value,receiver:receiver.input.value,date:date.input.value,ghnOrderCode:ghnOrderCode.input.value,weight:weight.input.value,shipNote:shipNote.input.value,deposit:deposit.input.value,method:method.value,requiredNote:requiredNote.value,provinceId:restoringDelivery?recovered?.provinceId:province.select.value,districtId:restoringDelivery?recovered?.districtId:district.select.value,wardCode:restoringDelivery?recovered?.wardCode:ward.select.value}),
      invalidate(){
        depositQr.refresh();
        if(!m.dlg.dataset.busy && reviewing) edit();
        pendingDeliveryTotals();
      },
      refresh(){
        if(m.dlg.dataset.busy)return;
        total=st.preview.total;totalAmount.textContent=money(total);
        shipFee=Number(st.preview.fees?.shippingFee||0);shipInfo.textContent=shippingInfoText();deposit.input.max=String(total);
        if(!receiver.input.value)receiver.input.value=st.customer?.name||'';
        if(!phone.input.value)phone.input.value=st.customer?.phone||'';
        updateDeposit();
      },
    };
  }
  const counterSepayIdentity = () => JSON.stringify({ owner: user()?.id, cart: payload(), payable: st.preview?.payable ?? st.preview?.total });
  /** Chọn giao dịch SePay đã về khớp số phải thu (khách chuyển khoản không qua QR) để chốt đơn tại quầy. */
  async function chooseCounterSepay() {
    if (!active() || !st.preview || !st.cart.length) return toast('Mở ca và chọn hàng trước.', 'err');
    if (qrBusy) return toast('Đang tạo QR. Chờ kiểm tra giao dịch.', 'err');
    if (st.qr?.paid) return toast('QR đã nhận tiền, bấm Thu tiền & in để hoàn tất.', 'err');
    if (st.qr?.id && Date.now() < Date.parse(st.qr.expiresAt)) return toast('Giỏ đang có mã QR chờ khách chuyển. Chờ QR hết hạn rồi mới chọn giao dịch SePay, tránh thu hai lần.', 'err');
    return pickBankCredit(Number(st.preview.payable ?? st.preview.total), counterSepayIdentity, (picked, reason, identity) => {
      st.sepayPick = {id:picked.id, reason, identity, confirmedQrId:picked.confirmedQrId, providerId:picked.providerId, qrOrderNo:picked.qrOrderNo,giftReview:picked.giftReview};
      nodes.confirm.checked = true;
      nodes.transferLabel.textContent = 'Đã chọn giao dịch SePay ' + (picked.qrOrderNo ? picked.qrOrderNo+' · '+(picked.confirmedGifts?'Quà gốc '+picked.confirmedGifts.map(g=>g.sku+' × '+g.qty).join(', ')+' · ':'') : '') + money(picked.amount) + ' · ' + new Date(picked.transactionAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
      refreshPay();
    });
  }
  async function pickBankCredit(amount, currentIdentity, onSelect, purpose = '') {
    const identity = currentIdentity();
    if (!(amount > 0)) return toast('Đơn không còn số phải thu chuyển khoản.', 'err');
    const picker = modal('Chọn giao dịch SePay đã về');
    const status = el('p', 'pos-note', 'Đang tải giao dịch chưa gắn…'); status.setAttribute('role', 'status');
    picker.body.append(el('p', 'pos-note', money(amount) + ' · Đúng tài khoản quầy · 14 ngày gần nhất'), status);
    picker.show();
    try {
      if(purpose==='counter-deposit'){
        const restored=await api('/pos/confirmed-deposit-qr-preview','POST',{...payload(),depositAmount:amount});
        if(!picker.dlg.open)return;
        if(identity!==currentIdentity()){status.textContent='Giỏ đã đổi. Đóng và mở lại để kiểm tra.';return;}
        if(restored?.qr){const d=restored.qr;
          if(d.amount!==amount||!d.id||!d.orderNo||!d.transactionAt)throw Error('Chưa xác minh QR cọc gốc.');
          status.textContent='Đúng QR cọc của giỏ này · '+d.orderNo+' · '+money(amount)+'. Không thu lại.';
          picker.body.append(button('Chọn QR đã nhận tiền','btn primary',()=>{
            if(!picker.dlg.open||identity!==currentIdentity()||!active())return toast('Giỏ đã đổi. Mở lại danh sách.','err');
            onSelect({...d,confirmedDepositQr:true},'',identity);picker.close();
          }));return;
        }
      }
      const q = new URLSearchParams({ registerId: st.register.id, shiftId: st.shift.id, amount: String(amount) });
      if (!purpose) q.set('qrReview','1');
      const endpoint = purpose === 'counter-deposit' ? '/pos/counter-deposit/sepay-candidates?' : '/pos/sepay-deposit-candidates?';
      const result = await api(endpoint + q);
      if (!picker.dlg.open) return;
      if (identity !== currentIdentity()) { status.textContent = 'Giỏ đã đổi. Đóng và mở lại để kiểm tra.'; return; }
      const entries = Array.isArray(result.candidates) ? result.candidates : [];
      const hints = !purpose && Array.isArray(result.qrHints) ? result.qrHints : [];
      if (!purpose) picker.body.append(el('p','pos-note','Khách đã chuyển theo QR cũ? Kiểm tra mã POS trong nội dung chuyển khoản. Chỉ chọn khi đúng khách và giỏ gốc. Không thu lại.'));
      for (const hint of hints) {
        const box = el('div','pos-note');
        box.append(el('strong','',hint.orderNo + ' · Cần đối chiếu riêng'));
        const message = hint.reason === 'other-shift' ? 'QR thuộc ca khác hoặc ngày trước. Báo quản lý kiểm tra đơn, phiếu thu và xuất kho của ca gốc.'
          : hint.reason === 'outside-window' ? 'Thời điểm chuyển ngoài hạn QR. Báo quản lý kiểm tra giao dịch.'
          : hint.reason === 'confirmed' ? 'QR đã xác nhận. Kiểm tra giỏ gốc và đơn đã tạo.'
          : 'Nhờ quản lý kiểm tra QR trong ca gốc trước khi kết ca.';
        box.append(el('p','',message));
        if (hint.reason === 'review' && user()?.role === 'manager') {
          box.append(button('Xem giỏ gốc', 'btn secondary', () => {
            if (identity !== currentIdentity()) return toast('Giỏ đã đổi. Mở lại danh sách.', 'err');
            picker.close();
            recoverBankQr(hint.orderNo);
          }));
        }
        if (hint.reason==='confirmed' && user()?.role!=='manager') {
          const detail=el('div','pos-note');
          detail.setAttribute('role','status');
          const valid=()=>picker.dlg.open && identity===currentIdentity() && active() && !st.busy && !st.pending && !st.qr?.paid;
          const check=button('Kiểm tra QR với giỏ này','btn secondary',async()=>{
            if(!valid())return toast('Giỏ hoặc ca đã đổi. Mở lại danh sách.','err');
            check.disabled=true;
            detail.textContent='Đang kiểm tra giỏ và khoản thu…';
            try{
              const d=await api('/pos/confirmed-qr-preview','POST',{...payload(),qrOrderNo:hint.orderNo});
              if(!valid() || d.orderNo!==hint.orderNo || d.amount!==amount || !d.qrId || !d.transactionAt)
                throw Error('Chưa xác minh được QR. Mở lại danh sách.');
              const choose=button('Chọn QR đã nhận tiền','btn primary',()=>{
                if(!valid())return toast('Giỏ hoặc ca đã đổi. Mở lại danh sách.','err');
                onSelect({...d,confirmedQrId:d.qrId,qrOrderNo:d.orderNo},'',identity);
                picker.close();
              });
              detail.replaceChildren(el('p','','Đúng giỏ gốc · '+money(amount)+' · '+new Date(d.transactionAt).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})+'. Bấm Thanh toán để lập đơn. Không thu lại.'),choose);
            }catch(e){detail.textContent=(e.message||'Không xác minh được QR.')+' Nhờ quản lý kiểm tra, không thu lại.';check.disabled=false;}
          });
          box.append(check,detail);
        }
        if (['review','other-shift','confirmed'].includes(hint.reason) && user()?.role === 'manager') {
          const detail = el('div');
          const valid = () => picker.dlg.open && identity === currentIdentity() && active() && !st.busy && !st.pending && !st.qr?.paid;
          const check = button('Kiểm tra để chọn khoản này', 'btn secondary', async () => {
            if (!valid()) return toast('Giỏ hoặc ca đã đổi. Mở lại danh sách.', 'err');
            check.disabled = true;
            detail.textContent = 'Đang kiểm tra đơn, phiếu thu và giỏ hàng…';
            try {
              const data = await api('/pos/qr-selection-preview','POST',{...payload(),qrOrderNo:hint.orderNo});
              if (!valid() || data.orderNo !== hint.orderNo || data.amount !== amount || !data.id || typeof data.providerId!=='string' || !data.providerId.trim())
                throw Error('Chưa xác minh được giao dịch. Mở lại danh sách.');
              const verify = el('input'); verify.type = 'checkbox';
              const label = el('label');
              const giftText=data.confirmedGifts?.map(g=>g.sku+' × '+g.qty).join(', ');
              if(giftText)label.append(el('strong','','Xuất đúng quà gốc trên QR thay cho quà giỏ hiện tại: '+giftText+'. '));
              label.append(verify,document.createTextNode((giftText?' Tôi xác nhận đã giao đúng quà gốc.':'')+' Tôi đã kiểm tra đúng khách, đã giao hàng, chưa lập đơn, ghi thu hoặc xuất kho cho lần bán này.'));
              const reason = field('Lý do đối soát QR (ít nhất 10 ký tự)','text');
              reason.input.maxLength = 500;
              const use = button('Chọn khoản QR này','btn primary',()=>{
                if (!valid() || !verify.checked || reason.input.value.trim().length < 10) return;
                onSelect({...data,qrOrderNo:hint.orderNo},reason.input.value.trim(),identity);
                picker.close();
              });
              const sync = () => { use.disabled = !verify.checked || reason.input.value.trim().length < 10; };
              verify.addEventListener('change',sync);reason.input.addEventListener('input',sync);sync();
              detail.replaceChildren(el('strong','',money(amount)+' · SePay '+data.providerId+' · '+new Date(data.transactionAt).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})),
                el('p','','Chọn chưa ghi tiền. Khi thanh toán, CRM sẽ lập đơn theo mã QR gốc trong ca hiện tại, xuất kho và ghi một phiếu thu theo ngày tiền về.'),label,reason.box,use);
            } catch(e) { detail.textContent=e.message||'Chưa thể kiểm tra. Chưa ghi thu.';check.disabled=false; }
          });
          box.append(check,detail);
        }
        picker.body.append(box);
      }
      if (!entries.length) { status.textContent = 'Không có khoản chuyển tự do. Khoản có mã QR cần kiểm tra riêng.'; return; }
      status.textContent = 'Chọn giao dịch theo ngày và nội dung. Không chọn chỉ vì trùng số tiền.';
      const group = el('div', 'pos-sepay-deposit-list'), reason = field('Lý do đối soát', 'text');
      reason.input.maxLength = 500;
      const verify = el('input'); verify.type = 'checkbox';
      const verifyLabel = el('label', 'pos-note'); verifyLabel.append(verify, document.createTextNode(' Tôi đã kiểm đúng khách, ngày chuyển và khoản này chưa được ghi thu.'));
      let picked = null;
      const use = button('Dùng giao dịch này', 'btn primary', () => {
        if (!picked || !verify.checked || reason.input.value.trim().length < 10 || identity !== currentIdentity()) return;
        onSelect(picked,reason.input.value.trim(),identity);
        picker.close();
      });
      const sync = () => { use.disabled = !picked || !verify.checked || reason.input.value.trim().length < 10; };
      for (const entry of entries) {
        const label = el('label', 'pos-sepay-deposit-option'), radio = el('input'); radio.type = 'radio'; radio.name = 'pos-counter-sepay';
        radio.addEventListener('change', () => { picked = entry; verify.checked = false; sync(); });
        label.append(radio, el('strong', '', new Date(entry.transactionAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) + ' · ' + money(entry.amount) + ' · •••• ' + entry.accountLast4), el('span', '', entry.content || 'Không có nội dung'));
        group.append(label);
      }
      verify.addEventListener('change', sync); reason.input.addEventListener('input', sync); sync();
      picker.body.append(group, reason.box, verifyLabel, use);
    } catch (e) { status.textContent = e.message || 'Chưa tải được giao dịch SePay.'; }
  }
  function recoverBankQr(source) {
    const previewOnly = typeof source === 'string' || !!st.cart.length;
    if (st.pending || st.busy || workspace.recoveryError)
      return toast('Mở một giỏ trống và kiểm tra giao dịch đang chờ trước khi khôi phục QR.', 'err');
    const shiftId = st.shift.id, owner = user().id;
    const dialog = modal('Kiểm tra QR đã chuyển tiền');
    const ref = field('Mã POS trong nội dung chuyển khoản', 'text');
    const detail = el('div'), status = el('p', 'pos-note');
    status.setAttribute('role', 'status');
    const valid = () => dialog.dlg.open && user()?.id === owner && st.shift?.id === shiftId && active()
      && (previewOnly || !st.cart.length) && !st.pending && !st.busy && !workspace.recoveryError;
    const check = button('Xem trước', 'btn secondary', async () => {
      const reference = ref.input.value.trim();
      if (!reference || !valid()) return;
      detail.replaceChildren();
      check.disabled = true;
      status.textContent = 'Đang kiểm tra QR và SePay…';
      try {
        const data = await api('/pos/qr-recovery?' + new URLSearchParams({reference,shiftId}));
        if (!valid() || reference !== ref.input.value.trim()) return;
        const time = new Date(data.transactionAt).toLocaleString('vi-VN', {timeZone:'Asia/Ho_Chi_Minh'});
        const lines = data.rows.map(row => row.sku + ' × ' + row.qty).join(', ');
        status.textContent = data.register + ' · ' + data.orderNo;
        if (data.confirmedGifts?.length) detail.append(el('p','','Quà đã xác nhận cùng CK: ' +
          data.confirmedGifts.map(g=>g.sku+' × '+g.qty).join(', ')));
        if (previewOnly) {
          detail.append(el('p','',lines),el('p','',money(data.amount)+' · TK …'+data.account+' · '+time),
            el('p','','Chỉ xem. Giỏ hiện tại được giữ nguyên. Để xử lý, mở giỏ trống trong ca gốc rồi chọn Kiểm tra QR đã chuyển tiền và nhập '+data.orderNo+'.'));
          return;
        }
        const approve = button('Tạo đơn và ghi thu một lần', 'btn primary', async () => {
          if (!valid() || reference !== ref.input.value.trim()) return;
          approve.disabled = check.disabled = ref.input.disabled = true;
          try {
            const {id,qrId,orderNo} = data;
            const result = await api('/pos/checkout','POST',{qrRecovery:{id,providerId:data.providerId,qrId,orderNo,shiftId},confirmed:true});
            detail.replaceChildren();
            status.textContent = 'Đã ghi nhận ' + result.orderNo + '. Kiểm tra đơn trong danh sách trước khi bán tiếp.';
          } catch (e) {
            status.textContent = (e.message || 'Chưa biết kết quả.') + ' Kiểm tra danh sách đơn trước khi thử lại.';
            detail.replaceChildren();
            check.disabled = ref.input.disabled = false;
          }
        });
        detail.append(el('p','',lines),el('p','',money(data.amount)+' · TK …'+data.account+' · '+time),
          el('p','','SePay '+data.providerId+' · Xác nhận hàng đã giao và chưa lập đơn khác. Thao tác sẽ xuất kho, tạo phiếu thu và gắn giao dịch SePay.'),approve);
      } catch (e) { status.textContent = e.message; }
      finally { check.disabled = false; }
    });
    ref.input.addEventListener('input', () => {detail.replaceChildren(); status.textContent = '';});
    dialog.body.append(ref.box,check,status,detail,button('Đóng','btn secondary',dialog.close));
    dialog.show();
    if (typeof source === 'string') { ref.input.value = source; check.click(); }
  }
  async function pay(cod = false, qrId) {
    if(nodes.counterEditor?.locked()&&workspace.mode!=='grid')return toast('Mở Bán thường để hoàn tất QR tiền cọc đang có.','err');
    if(desktopPos()&&workspace.mode==='grid'&&nodes.counterEditor?.hasDeposit()){if(requireCustomer())nodes.counterEditor.checkout();return;}
    if (!requireCustomer()) return;
    if (st.busy || st.pending||workspace.recovery||workspace.recoveryError) return;
    if (!active() || !st.preview || !st.cart.length) return toast('Mở ca và chọn hàng trước.', 'err');
    if (cod) return codForm();
    // Chuyển khoản chỉ hoàn tất khi SePay đã xác nhận QR nhận đủ tiền; thu ngân không tự đánh dấu đã nhận.
    const sepayPick = st.method === 'transfer' && !st.qr?.paid && st.sepayPick?.identity === counterSepayIdentity() ? st.sepayPick : null;
    if (st.method === 'transfer' && !st.qr?.paid && !sepayPick) return toast(TRANSFER_WAIT, 'err');
    return submit({
      ...payload(),
      key: key(),
      method: st.method,
      tendered: Number(nodes.tender.value || 0),
      confirmed: st.method === 'transfer',
      ...(sepayPick?.confirmedQrId ? {paymentRequestId:sepayPick.confirmedQrId,confirmedQrOrderNo:sepayPick.qrOrderNo} : sepayPick ? { sepayDeposit: { id: sepayPick.id, reason: sepayPick.reason, confirmed: true, ...(sepayPick.qrOrderNo ? {qrOrderNo:sepayPick.qrOrderNo,providerId:sepayPick.providerId,giftReview:sepayPick.giftReview,handoverChecked:true} : {}) } } : {}),
      // QR đang hiện (chưa hết hạn) luôn đi kèm, kể cả khi thu ngân tự xác nhận trước SePay: đơn giữ đúng số trên nội dung chuyển khoản.
      ...(st.method === 'transfer' && !sepayPick && (qrId || st.qr?.paid || (st.qr?.id && Date.now() < Date.parse(st.qr.expiresAt))) ? { paymentRequestId: qrId || st.qr.id } : {}),
    });
  }
  /**
   * Gửi đơn lên máy chủ. Trả về 'saved' (đã lưu), 'rejected' (máy chủ từ chối – form giữ nguyên để sửa),
   * 'unknown' (mất kết nối – giữ giao dịch chờ kiểm tra lại) hoặc 'busy' (đang gửi lượt khác).
   * `onSaved` chạy ngay khi máy chủ xác nhận, trước khi hiện hộp "Đã lưu đơn hàng" (đóng form đang mở).
   */
  async function submit(body, onSaved, rejection=nodes.checkoutError) {
    if (st.busy) return 'busy';
    if(rejection)rejection.textContent='';
    persistPending(body);
    st.busy = true;
    const payModal = paymentModal;
    if (payModal) payModal.dlg.dataset.busy = '1';
    refreshPay();
    try {
      const d = await api('/pos/checkout', 'POST', body);
      onSaved?.();
      paymentModal?.close();
      persistPending(null);clearDraft();st.sepayPick=null;workspace.tendered='';workspace.recoveryError='';
      resetPrice();
      st.cart = [];
      st.customer = null;
      st.serviceFees = []; st.shippingFee = ''; st.note = ''; st.giftInvoice=null;st.giftConsent=null; st.promotionOptOutReason = ''; st.voucher = emptyVoucher(); st.exchangeAllocationId = '';
      st.preview = null;
      st.qr = null;
      st.policy = st.register.pricePolicyId;
      st.method = 'cash';
      try {
        printPos(d);
      } catch {
        toast('Đơn đã lưu. Bấm In lại bill nếu máy in chưa sẵn sàng.', 'err');
      }
      toast('Đã lưu ' + d.orderNo + '. Nếu chưa in được, dùng In lại bill.');
      const saved = modal('Đã lưu đơn hàng');
      saved.dlg.className += ' pos-saved-modal';
      const summary = el('div', 'pos-saved-summary'), check = el('span', 'pos-saved-check', '✓');
      check.setAttribute('aria-hidden', 'true');
      const identity = el('div'); identity.append(el('span', 'pos-saved-label', 'Mã đơn hàng'), el('strong', 'pos-saved-order', d.orderNo));
      summary.append(check, identity);
      const total = el('div', 'pos-saved-total'); total.append(el('span', '', 'Tổng đơn hàng'), el('strong', '', money(d.total)));
      const actions = el('div', 'pos-saved-actions');
      actions.dataset.mobileActions = 'off';
      actions.append(button('In lại bill', 'btn secondary', () => printPos(d)));
      if (d.saleFlow === 'deposit') actions.append(button('Thu nốt / giao hàng', 'btn secondary', () => { saved.close(); run(flowOrders); }));
      if (body.fulfillmentMode === 'cod') actions.append(ghnPortalLink(d.ghnOrderCode || ''));
      // Vận đơn GHN tự tạo: hiện mã + phí, hoặc lỗi + nút tạo lại (đơn COD đã lưu dù GHN lỗi).
      const ghnInfo = el('div', 'pos-saved-ghn');
      if (d.ghnShipment?.ok) ghnInfo.append(el('p', 'pos-saved-hint', `Đã tạo vận đơn GHN ${d.ghnShipment.orderCode}` + (d.ghnShipment.fee != null ? ` · phí GHN ${money(d.ghnShipment.fee)}` : '') + '.'));
      else if (d.ghnShipment) {
        const err = el('p', 'error', 'Chưa tạo được vận đơn GHN: ' + d.ghnShipment.message);
        const retry = busyButton('Tạo lại vận đơn GHN', 'btn secondary', 'Đang tạo vận đơn GHN…', async () => {
          const r = await api('/pos/cod/' + encodeURIComponent(d.ghnShipment.deliveryId) + '/ghn', 'POST', {});
          err.className = 'pos-saved-hint'; err.textContent = `Đã tạo vận đơn GHN ${r.orderCode}` + (r.fee != null ? ` · phí GHN ${money(r.fee)}` : '') + '.';
          retry.remove(); actions.prepend(ghnPortalLink(r.orderCode));
        });
        ghnInfo.append(err, retry);
      }
      const next = button('Bán đơn tiếp', 'btn primary pos-saved-next', () => { saved.close(); nodes.search?.focus(); }); actions.append(next);
      saved.body.append(summary, total, el('p', 'pos-saved-hint', 'Đơn đã được lưu. Có thể in lại bill hoặc tiếp tục bán hàng.'), ghnInfo, actions);
      saved.show();
      next.focus();
      await load();
      return 'saved';
    } catch (e) {
      if (e.status >= 400 && e.status < 500) {
        persistPending(null);
        if(rejection)rejection.textContent=e.message||'Kiểm tra lại thông tin đơn.';
        toast(e.message, 'err');
        return 'rejected';
      }
      toast('Chưa rõ kết quả. Bấm Kiểm tra lại giao dịch để lấy đúng đơn, không thu lần nữa.', 'err');
      paymentModal?.close();
      draw();
      return 'unknown';
    } finally {
      st.busy = false;
      if (payModal) delete payModal.dlg.dataset.busy;
      refreshPay();
    }
  }
  async function codList() {
    if (!active()) return toast('Mở ca để theo dõi và thu COD.', 'err');
    const d = await api('/pos/cod?shiftId=' + st.shift.id),
      m = modal('Ship COD của quầy');
    m.body.append(el('p', 'pos-note', 'Trạng thái vận chuyển được GHN tự động cập nhật.'));
    if (!d.deliveries.length) m.body.append(el('p', '', 'Không có đơn COD chưa thu.'));
    for (const x of d.deliveries) {
      const row = el('div', 'pos-cod-row');
      row.append(
        el('b', '', x.orderNo + ' · ' + x.customer),
        el(
          'p',
          '',
          x.deliveryNo +
            ' · ' +
            (x.status === 'delivered' ? 'Đã giao' : 'Chưa giao') +
            ' · ' +
            money(x.codAmount - x.paid),
        ),
      );
      if (x.trackingCode) row.append(el('p', 'pos-note', 'GHN ' + x.trackingCode + (x.trackingStatus ? ' · ' + x.trackingStatus : '')), ghnPortalLink(x.trackingCode));
      else if (x.canCreateGhn) {
        const create = busyButton('Tạo vận đơn GHN', 'btn primary', 'Đang tạo vận đơn GHN…', async () => {
          const r = await api('/pos/cod/' + encodeURIComponent(x.id) + '/ghn', 'POST', {});
          toast('Đã tạo vận đơn GHN ' + r.orderCode + '.'); m.close(); run(codList);
        });
        row.append(el('p', 'pos-note', 'Chưa có vận đơn GHN.'), create);
      }
      if (x.status === 'delivered') {
        const method = select(
            [
              ['cash', 'Thực nhận tiền mặt'],
            ],
            'cash',
          ),
          b = button('Xác nhận đã thu', 'btn primary', () =>
            run(async () => {
              if (b.dataset.busy) return;
              b.dataset.busy = '1'; b.disabled = true;
              try {
                if (!(await confirmBox('Cửa hàng đã thực nhận ' + money(x.codAmount - x.paid) + '?'))) return;
                b.textContent = 'Đang ghi thu…';
                await api('/pos/cod/' + encodeURIComponent(x.id) + '/collect', 'POST', {
                  key: requestKey,
                  shiftId: st.shift.id,
                  method: method.value,
                  confirmed: true,
                });
                m.close();
                toast('Đã ghi thu vào ca hiện tại.');
                await run(loadOrderBoard);
              } finally {
                delete b.dataset.busy; b.disabled = false; b.textContent = 'Xác nhận đã thu';
              }
            }),
          ),
          requestKey = key();
        method.setAttribute('aria-label', 'Hình thức thu COD ' + x.orderNo);
        row.append(method, b);
      }
      const perms = user().perms || [];
      if (user().role === 'manager' || perms.includes('page.deliveries'))
        row.append(
          button('Mở chuyến giao', 'btn secondary', () => {
            m.close();
            go('#/deliveries?deliveryId=' + encodeURIComponent(x.id));
          }),
        );
      m.body.append(row);
    }
    m.body.append(button('Đóng', 'btn secondary', m.close));
    m.show();
  }
  function configure(forceNew = false) {
    const m = formModal('Cấu hình quầy POS'),
      existing = forceNew ? null : st.register,
      fields = el('div', 'pos-config-fields'),
      name = field('Tên quầy', 'text', existing?.name || 'Quầy 1'),
      address = field('Địa chỉ cửa hàng', 'text', existing?.address || ''),
      phone = field('Điện thoại cửa hàng', 'tel', existing?.phone || ''),
      bank = field('Mã ngân hàng VietQR', 'text', existing?.bankCode || ''),
      account = field('Số tài khoản', 'text', existing?.bankAccount || ''),
      holder = field('Tên chủ tài khoản', 'text', existing?.bankAccountName || ''),
      tax = field('Thuế suất VAT (%)', 'number', existing?.taxRate ?? 10);
    const policies = st.options.policies || [],
      vatDefault = policies.find((p) => /vat/i.test(p.name))?.id || '',
      baseDefault = policies.find((p) => !/vat/i.test(p.name) && /bán lẻ|ban le/i.test(p.name))?.id || '';
    const wh = select(
        st.options.warehouses.map((w) => [w.id, w.name]),
        existing?.warehouseId || st.options.warehouses[0]?.id || '',
      ),
      vat = select(
        policies.map((p) => [p.id, p.name]),
        existing?.pricePolicyId || vatDefault,
      ),
      base = select(
        policies.map((p) => [p.id, p.name]),
        existing?.secondPricePolicyId || baseDefault,
      );
    for (const [label, input] of [
      ['Kho đã chốt tồn đầu kỳ', wh],
      ['Giá bán lẻ (+ VAT) – mặc định', vat],
      ['Giá bán lẻ – không VAT', base],
    ]) {
      const box = el('label', 'pos-field');
      box.append(el('span', '', label), input);
      fields.append(box);
    }
    for (const f of [name, address, phone, tax, bank, account, holder]) fields.append(f.box);
    m.form.append(
      fields,
      el('p', 'pos-note', 'Chiết khấu VNĐ áp dụng trên cả dòng. Quầy chỉ bán sau khi kho đã chốt tồn đầu kỳ.'),
    );
    const save = el('button', 'btn primary', 'Lưu quầy');
    save.type = 'submit';
    const actions = el('div', 'pos-form-actions');
    actions.append(button('Đóng', 'btn secondary', m.close), save);
    m.form.append(actions);
    m.form.addEventListener('submit', (e) => {
      e.preventDefault();
      run(async () => {
        save.disabled = true;
        try {
          const saved = await api('/pos/registers', 'POST', {
            id: existing?.id,
            name: name.input.value,
            warehouseId: wh.value,
            pricePolicyId: vat.value,
            secondPricePolicyId: base.value,
            taxRate: Number(tax.input.value),
            priceIncludesVat: true,
            address: address.input.value,
            phone: phone.input.value,
            bankCode: bank.input.value,
            bankAccount: account.input.value,
            bankAccountName: holder.input.value,
          });
          st.register = { id: saved.id };
          m.close();
          await load();
          toast('Đã lưu cấu hình.');
        } finally {
          save.disabled = false;
        }
      });
    });
    const extra = el('details'),
      summary = el('summary', '', 'Thêm ca làm việc / mã vạch');
    extra.append(summary);
    const tn = field('Tên ca'),
      start = field('Giờ bắt đầu', 'time', '08:00'),
      end = field('Giờ kết thúc', 'time', '14:00');
    extra.append(
      tn.box,
      start.box,
      end.box,
      busyButton('Thêm ca', 'btn secondary', 'Đang thêm…', async () => {
        await api('/pos/templates', 'POST', {
          name: tn.input.value,
          startsAt: start.input.value,
          endsAt: end.input.value,
        });
        tn.input.value = '';
        toast('Đã thêm ca.');
        await load(); // ca mới hiện ngay trong hộp Mở ca
      }),
    );
    const sku = field('Mã hàng SKU'),
      barcode = field('Mã vạch');
    extra.append(
      sku.box,
      barcode.box,
      busyButton('Gắn mã vạch', 'btn secondary', 'Đang gắn…', async () => {
        await api('/pos/barcodes', 'POST', {
          sku: sku.input.value,
          barcode: barcode.input.value,
        });
        barcode.input.value = '';
        toast('Đã gắn mã vạch.');
      }),
    );
    m.body.append(extra);
    m.show();
  }
  window.addEventListener('pagehide',saveDraft);
  window.addEventListener('beforeunload', (e) => {
    saveDraft();
    if (dirty() && location.hash.startsWith('#/pos')) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  catalogMedia?.addEventListener?.('change', () => {
    if (root.isConnected && !root.hidden && st.register){saveDraft();paymentModal?.close();draw();if(st.preview)updateTotals();run(() => search(false));}
  });
  return { load, dirty };
}
