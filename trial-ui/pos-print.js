import { shiftSummaryRows, shiftCodRows } from './pos-report.js';
const money = (n) => Number(n || 0).toLocaleString('vi-VN') + ' đ';
const num = (n) => Number(n || 0).toLocaleString('vi-VN');
/** Chỉ nhận ảnh VietQR do máy chủ tạo cho đúng số tiền còn phải trả. */
const billQr = (data) => {
  const q = data.qr, due = data.payable ?? data.total;
  return q && /^https:\/\/img\.vietqr\.io\//.test(q.url || '') && q.content && Number.isSafeInteger(q.amount) && q.amount > 0 && q.amount === due ? q : null;
};
const node = (doc, tag, text, cls) => {
  const n = doc.createElement(tag);
  if (text != null) n.textContent = String(text);
  if (cls) n.className = cls;
  return n;
};
/** DOM-only K80 renderer. Reprinting has no API side effects; ESC/POS can implement the same data contract later. */
export function buildPosPrint(doc, data, kind = 'bill') {
  const sheet = node(doc, 'main', null, 'pos-paper'+(kind==='bill'?' pos-sale-receipt':''));
  const line = (label, value, strong = false) => {
    const p = node(doc, 'div', null, 'pair' + (strong ? ' strong' : ''));
    p.append(node(doc, 'span', label), node(doc, 'span', value));
    sheet.append(p);
  };
  if (kind === 'bill') {
    const name = String(data.register?.name || '').toLowerCase();
    const lock = name.includes('lock'), ml = /minh\s+long/.test(name);
    const code = /^POS_(LOCK|ML)_/i.exec(data.orderNo || '')?.[1].toUpperCase()
      || (lock !== ml ? (lock ? 'LOCK' : 'ML') : '');
    if (code) {
      const logo = node(doc, 'img', null, 'receipt-logo');
      logo.alt = code === 'LOCK' ? 'LocknLock' : 'Minh Long';
      logo.src = new URL(code === 'LOCK' ? './receipt-lock.svg' : './receipt-ml.png', import.meta.url).href;
      sheet.append(logo);
    }
    sheet.append(node(doc,'h2',data.register?.name || 'Bách Ngân'),
      node(doc,'p',[data.register?.address,data.register?.phone && 'ĐT '+data.register.phone].filter(Boolean).join(' · '),'center'));
  } else {
    sheet.append(node(doc,'h2',data.register?.name || 'Bách Ngân'),node(doc,'p',data.register?.address || '','center'));
    if (data.register?.phone) sheet.append(node(doc,'p','ĐT '+data.register.phone,'center'));
  }
  if(kind==='bill'&&data.register?.taxCode)sheet.append(node(doc,'p','MST: '+data.register.taxCode,'center small'));
  if (kind === 'return') {
    const r=data.return;
    sheet.append(node(doc,'h3','PHIẾU ĐỔI / TRẢ HÀNG'),node(doc,'p',r.returnNo),node(doc,'p','Bill gốc: '+data.order.orderNo),node(doc,'p',data.order.customerName),node(doc,'p','Lý do: '+r.reason));
    for(const l of r.lines||[])line(l.name+' × '+l.requestedQty,money(l.total));
    line('Phí được duyệt hoàn',money(r.approvedServiceFee+r.approvedShippingFee));line('Giá trị trả',money(r.total),true);
    for(const f of r.refunds||[])line('Đã hoàn '+(f.method==='cash'?'tiền mặt':'chuyển khoản'),money(f.amount));
    sheet.append(node(doc,'p',r.requestContext==='before_fulfillment'?'Huỷ trước xuất: không phát sinh nhập hàng':r.receivedAt?'Đã xác nhận thực nhận hàng':'Chưa xác nhận nhận hàng'),node(doc,'p','Giá trị trả hàng không đồng nghĩa đã hoàn tiền.'));
  } else if (kind === 'shift') {
    sheet.append(node(doc, 'h3', 'BÁO CÁO KẾT CA'), node(doc, 'p', data.memberName || data.shift.memberId));
    line('Mở ca', new Date(data.shift.openedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }));
    line(
      'Kết ca',
      data.shift.closedAt
        ? new Date(data.shift.closedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
        : 'ĐANG MỞ',
    );
    for (const [k, v] of [
      ...shiftSummaryRows(data),
      ['Thực đếm', data.countedCash == null ? '—' : money(data.countedCash)],
      ['Chênh lệch', data.cashDifference == null ? '—' : money(data.cashDifference)],
    ])
      line(k, v);
    if (data.differenceReason) sheet.append(node(doc, 'p', 'Lý do: ' + data.differenceReason));
    for (const a of data.bookAdjustments || [])
      sheet.append(
        node(
          doc,
          'p',
          'Điều chỉnh két: ' +
            money(a.direction === 'in' ? a.amount : -a.amount) +
            ' (không thu/chi tiền thực trong ca)',
        ),
      );
    if (data.openingCount?.count) sheet.append(node(doc, 'p', `Kiểm đếm đầu ca: đếm nhanh một phần (${data.openingCount.count} mã), không phải kiểm kê toàn kho.`));
    sheet.append(node(doc, 'h3', 'SHIP COD'));
    for (const [label, value] of shiftCodRows(data)) line(label, value);
    sheet.append(node(doc, 'p', 'COD chưa thu không nằm trong tiền két. Ca đã kết được lưu cố định.'));
  } else {
    const temporary = data.temporary === true,
      cod = data.method === 'cod',flow=data.saleFlow;
    const balance=data.currentSettlement?.balance;
    let settlementTitle='ĐƠN BÁN HÀNG - CHƯA XÁC MINH SỐ DƯ';
    if(Number.isSafeInteger(balance)){
      if(balance<0)settlementTitle='ĐƠN BÁN HÀNG - CÒN PHẢI HOÀN';
      else settlementTitle=balance>0?'ĐƠN BÁN HÀNG - CÒN PHẢI THU':'ĐƠN BÁN HÀNG - ĐÃ THU ĐỦ';
    }
    sheet.append(
      node(
        doc,
        'h3',
        temporary ? 'BILL TẠM TÍNH - CHƯA THANH TOÁN' : data.currentSettlement ? settlementTitle : flow==='deposit'?'PHIẾU ĐẶT CỌC - NHẬN HÀNG SAU':flow==='prepaid'?'ĐƠN SHIP TRẢ TRƯỚC 100%': cod ? (data.depositAmount ? (data.codAmount === 0 ? 'ĐƠN GIAO HÀNG - ĐÃ THU ĐỦ' : 'ĐƠN SHIP COD - ĐÃ THU MỘT PHẦN') : 'ĐƠN SHIP COD - CHƯA THU') : 'HÓA ĐƠN BÁN HÀNG',
      ),
    );
    // Mẫu gọn kiểu siêu thị: mỗi dòng hàng 2 dòng in (mã · tên / giá × SL, giảm, thành tiền).
    const when = new Date(data.createdAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    const meta = (left, right) => { const p = node(doc, 'div', null, 'meta'); p.append(node(doc, 'span', left), node(doc, 'span', right)); sheet.append(p); };
    sheet.append(node(doc,'p',temporary?'Chưa có số đơn':'Số: '+(data.orderNo||''),'center receipt-number'));
    meta('Ngày giờ:',when);
    meta('Thu ngân:',data.memberName||'');
    const customer = typeof data.customer === 'string' ? data.customer : data.customer?.name;
    meta('Khách hàng:',customer||'Khách lẻ');
    const phone=data.customerPhone||data.customer?.phone;
    if(phone)meta('SĐT khách:',phone);
    const headings=node(doc,'div',null,'receipt-columns');
    headings.append(node(doc,'b','MẶT HÀNG / ĐƠN GIÁ × SL'),node(doc,'b','THÀNH TIỀN'));sheet.append(headings);
    sheet.append(node(doc, 'div', '', 'rule'));
    let listTotal = 0, quantity = 0;

    for (const item of data.lines) {
      listTotal += Number(item.listAmount) || 0; quantity += Number(item.qty) || 0;
      const title=node(doc,'p',null,'item-name'), sku=String(item.sku || '').trim();
      let name=String(item.name || '');
      if(sku && name.toUpperCase().startsWith(sku.toUpperCase()) && /^[\s–—:-]/.test(name.slice(sku.length))) name=name.slice(sku.length).replace(/^[\s–—:-]+/,'');
      if(sku)title.append(node(doc,'b',sku+' · '));
      title.append(node(doc,'span',name));sheet.append(title);
      // discountAmount gồm cả phần voucher chia vào dòng (voucherAmount); mã giảm giá in riêng ở phần tổng.
      const lineDiscount = (item.discountAmount || 0) - (item.voucherAmount || 0);
      const row = node(doc, 'div', null, 'item-row');
      row.append(
        node(doc,'span',num(item.listUnitPrice)+' × '+num(item.qty)+(item.unit?' '+item.unit:'')+
          (lineDiscount?' · CK '+(item.discountType==='percent'?item.discountValue+'%':money(lineDiscount)):'')),
        node(doc, 'span', num(item.total), 'amount'),
      );
      sheet.append(row);
    }
    sheet.append(node(doc, 'div', '', 'rule'));
    line(`Tiền hàng (${data.lines.length} mã · SL ${num(quantity)})`, money(listTotal));
    const discountTotal = data.lines.reduce((s, item) => s + ((item.discountAmount || 0) - (item.voucherAmount || 0)), 0);
    if (discountTotal) line('Chiết khấu', '−' + money(discountTotal));
    for (const fee of data.fees?.services ?? (data.fees?.service ? [data.fees.service] : [])) {
      if (!fee.amount) continue;
      line(fee.name + ' (trước thuế)', money(fee.subtotal));
      if (fee.quantity != null && fee.unitPrice != null) line(`${fee.quantity} × ${money(fee.unitPrice)}`, money(fee.amount));
    }
    if (data.fees?.shippingFee) line(data.fees.shipping?.taxRate ? 'Phí ship (trước thuế)' : 'Phí ship (không VAT)', money(data.fees.shipping?.subtotal ?? data.fees.shippingFee));
    sheet.append(node(doc, 'div', '', 'bill-total-separator'));
    if (data.voucher?.amount) line('Mã giảm giá' + (data.voucher.code ? ' ' + data.voucher.code : '') + (data.voucher.type === 'percent' ? ` (${data.voucher.value}%)` : ''), '−' + money(data.voucher.amount));
    line('TỔNG THÀNH TIỀN', money(data.subtotal));
    line('VAT', money(data.tax));
    line('TỔNG THANH TOÁN', money(data.total), true);
    if(data.exchangeCredit){line('Thanh toán bằng tiền đổi hàng',money(data.exchangeCredit));line('Khách trả thêm',money(data.payable));}
    if (data.note) sheet.append(node(doc, 'p', 'Ghi chú: ' + data.note, 'order-note'));
    const qr = billQr(data);
    if (qr && (temporary || (!flow && !cod && data.paid === false && (!data.currentSettlement || balance===qr.amount)))) {
      // Chỉ in QR khi CHƯA thu tiền; nội dung CK = số đơn giữ chỗ để SePay tự khớp.
      const box = node(doc, 'div', null, 'qr-pay'), img = node(doc, 'img');
      img.src = qr.url; img.alt = 'VietQR thanh toán'; img.width = 96; img.height = 96;
      box.append(node(doc,'h3','QUÉT MÃ QR THANH TOÁN'),img);
      const bank=node(doc,'div',null,'receipt-bank');
      const bankLine=(label,value)=>{if(!value)return;const p=node(doc,'div',null,'pair');p.append(node(doc,'span',label),node(doc,'span',value));bank.append(p);};
      bankLine('Ngân hàng:',data.register?.bankCode);bankLine('Số TK:',data.register?.bankAccount);bankLine('Chủ TK:',data.register?.bankAccountName);bankLine('Số tiền:',money(qr.amount));bankLine('Nội dung:',qr.content);
      box.append(bank);sheet.append(box);
    }
    if (temporary) sheet.append(node(doc, 'p', 'Chưa ghi thu, chưa trừ kho. Không phải hóa đơn VAT.', 'center'));
    else if(data.currentSettlement){
      line('Đã thực nhận',money(data.currentSettlement.paid));
      if(Number.isSafeInteger(balance))line(balance<0?'Còn phải hoàn':'Còn phải thu',money(Math.abs(balance)),true);
      else line('Số dư','Chưa xác minh',true);
    }
    else if(flow){
      line('Đã thực nhận',money(data.receivedAmount));line('Chuyển khoản đang chờ',money(data.pendingAmount??(data.pendingTransfer?data.initialAmount:0)));line('Còn phải thu',money(data.remaining??(data.total-(data.receivedAmount||0))),true);
      if(data.holdUntil&&!data.holdUntil.startsWith('9999'))line('Giữ hàng đến',new Date(data.holdUntil).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'}));
      sheet.append(node(doc,'p',flow==='deposit'?'Mang số đơn khi nhận hàng. Chỉ xuất hàng sau khi thu đủ.':'Chỉ đóng gói/giao sau khi thực nhận đủ. COD: 0 đ.'));
      sheet.append(node(doc,'p','Chuyển khoản đang chờ chưa phải tiền đã thu. Huỷ/hoàn theo xác nhận và phê duyệt.'));
    }
    else if (cod) {
      line('Đã thu trước / tạm ứng' + (data.depositAmount ? (data.depositMethod === 'cash' ? ' (tiền mặt)' : ' (chuyển khoản)') : ''), money(data.depositAmount || 0));
      line('Còn lại thu COD', money(data.codAmount ?? data.total));
      sheet.append(node(doc, 'p', 'Phần COD chỉ ghi thu sau khi cửa hàng thực nhận tiền.'));
    }
    else if(data.paid===false){line('Thanh toán','Chuyển khoản đang chờ');sheet.append(node(doc,'p','CHƯA THU TIỀN','center paid-stamp'));}
    else {
      line('Thanh toán', data.method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản đã xác nhận');
      if (data.method === 'cash') {
        line('Khách đưa', money(data.tendered));
        line('Tiền thối', money(data.change));
      }
      sheet.append(node(doc, 'p', 'ĐÃ THU TIỀN', 'center paid-stamp'));
    }
    const footer=node(doc,'footer',null,'receipt-footer');
    footer.append(node(doc,'p','Cảm ơn Quý khách! Vui lòng giữ bill để đối chiếu.','center'),node(doc,'p','Phiếu này không thay thế hóa đơn GTGT. Vui lòng cung cấp thông tin xuất hóa đơn tại quầy.','center small'));sheet.append(footer);
  }
  return sheet;
}
/** Mẫu K80 gọn kiểu siêu thị: số tiền in đậm, mỗi dòng hàng 2 dòng in. */
export const POS_PRINT_CSS = '@page{size:80mm auto;margin:0}body{margin:0;font:11.5px/1.3 Arial,sans-serif;color:#000;background:#fff}.pos-paper{width:72mm;padding:3mm 3.5mm 4mm;overflow-wrap:anywhere}h2,h3,.center{text-align:center}h2{font-size:15px;margin:0 0 2px}h3{font-size:12.5px;border-top:1px dashed;padding-top:5px;margin:5px 0 3px}p{margin:3px 0}.small{font-size:10px}.meta{display:flex;justify-content:space-between;gap:6px;margin:2px 0}.meta span:first-child{font-weight:bold}.rule{border-top:1px dashed;margin:5px 0}.item-name{font-weight:bold;margin:4px 0 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.item-row{display:grid;grid-template-columns:1fr 13mm 19mm;gap:2mm;font-variant-numeric:tabular-nums}.item-row span:nth-child(2),.item-row span:nth-child(3){text-align:right}.amount{font-weight:bold}.pair{display:flex;justify-content:space-between;gap:8px;margin:2px 0}.pair span:last-child{text-align:right;white-space:nowrap;font-weight:bold}.bill-total-separator{border-top:1px dashed;margin-top:5px;padding-top:2px}.strong,.strong span{font-weight:800;font-size:14px}.order-note{white-space:pre-wrap;overflow-wrap:anywhere}.qr-pay{display:grid;grid-template-columns:25mm 1fr;gap:3mm;align-items:center;border-top:1px dashed;border-bottom:1px dashed;padding:2mm 0;margin:4px 0}.qr-pay img{width:25mm;height:25mm;display:block}.qr-pay .amount{font-size:14px}.paid-stamp{font-weight:bold;font-size:13px;border:1.5px solid #000;padding:2px 0;margin:5px 8mm}';
export const POS_RECEIPT_CSS = `
.pos-sale-receipt{box-sizing:border-box;width:80mm;padding:2.5mm 4mm;font:7px/1.22 Arial,sans-serif}
.receipt-logo{display:block;width:22mm;height:5.5mm;object-fit:contain;margin:0 auto 1mm}
.pos-sale-receipt h2,.pos-sale-receipt h3{font-size:8px;margin:2px 0;padding:0;border:0}
.receipt-number,.pos-sale-receipt .amount{font-weight:bold}
.pos-sale-receipt p,.pos-sale-receipt .meta,.pos-sale-receipt .pair{margin:1px 0}
.receipt-columns,.pos-sale-receipt .item-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px}
.receipt-columns{border-top:1px solid;margin-top:3px;padding-top:2px}
.pos-sale-receipt .item-name{font-weight:normal;white-space:normal;overflow:visible;margin:3px 0 1px;break-after:avoid}
.pos-sale-receipt .strong{border-top:1px solid;padding-top:2px;margin-top:2px}
.pos-sale-receipt .strong span{font-size:8.5px}
.receipt-footer{border-top:1px dashed;margin-top:3px;padding-top:2px;font-size:6.5px}
.pos-sale-receipt .small{font-size:6.5px}.pos-sale-receipt .paid-stamp{font-size:8.5px;margin:3px 10mm}.pos-sale-receipt .qr-pay .amount{font-size:8.5px}
.pos-sale-receipt .qr-pay{display:flex;flex-direction:column;gap:2mm;text-align:center}
.pos-sale-receipt .qr-pay img{width:36mm;height:36mm;object-fit:contain}
.receipt-bank{box-sizing:border-box;width:100%;text-align:left}.receipt-bank .pair span:last-child{white-space:normal;max-width:70%}
.receipt-bank,.receipt-footer,.pos-sale-receipt .item-row{break-inside:avoid}`;
export function printPos(data, kind = 'bill') {
  const frame = document.createElement('iframe');
  frame.title = 'In bill K80';
  frame.className = 'pos-print-frame';
  document.body.append(frame);
  const doc = frame.contentDocument;
  if (!doc) {
    frame.remove();
    throw new Error('Không mở được trang in.');
  }
  doc.head.append(node(doc, 'style', POS_PRINT_CSS+POS_RECEIPT_CSS));
  const sheet = buildPosPrint(doc, data, kind);
  doc.body.append(sheet);
  const win = frame.contentWindow;
  win.addEventListener('afterprint', () => frame.remove(), { once: true });
  const qrImage = sheet.querySelector('.qr-pay img');
  // Chờ ảnh QR tối đa 8 giây; không tải được thì bỏ khung QR và vẫn in bill (khách quét mã trên màn hình).
  const ready = qrImage ? Promise.race([qrImage.decode(), new Promise((_, reject) => setTimeout(() => reject(Error('timeout')), 8000))]).then(() => { if (!qrImage.naturalWidth) throw Error('empty'); }).catch(() => { const box = qrImage.closest('.qr-pay'); box.replaceWith(node(doc, 'p', 'Không tải được mã QR – quét mã trên màn hình quầy.', 'center small')); }) : Promise.resolve();
  const logo=sheet.querySelector('.receipt-logo');
  const logoReady=logo ? logo.decode().catch(()=>logo.remove()) : Promise.resolve();
  Promise.all([ready,logoReady]).then(() => setTimeout(() => {
    try {
      win.focus();
      win.print();
    } catch {
      frame.remove();
    }
  }, 100));
}
