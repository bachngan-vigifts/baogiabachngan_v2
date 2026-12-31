/**
 * NGUỒN HÀNG THEO DÒNG ĐƠN (chi tiết đơn / HĐKT CRM) – API GET /orders/:id/sourcing, docs/PHAN-BO-NGUON-THEO-DONG.md.
 * Mỗi dòng: cần giao, đã có (giữ / đã xuất), điều chuyển đã duyệt, NCC kịp hạn, đang chờ, còn thiếu, cần lập thêm.
 * Thao tác: gắn nguồn có sẵn, xin điều chuyển, lập nháp đơn mua NCC (phân bổ ngay cho dòng, cùng giao dịch với chứng từ). Máy chủ kiểm quyền và giới hạn.
 * DOM dựng bằng createElement / textContent.
 */
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = String(text); return n; };
const num = v => Number(v || 0).toLocaleString('vi-VN', { maximumFractionDigits: 3 });
const STATE = {
  transfer_confirmed: 'Điều chuyển đã duyệt', transfer_pending: 'Điều chuyển chờ duyệt', purchase_on_time: 'NCC đã xác nhận, kịp hạn',
  purchase_late: 'NCC hẹn trễ', purchase_pending: 'Đơn mua chờ duyệt / NCC chưa xác nhận', source_short: 'Nguồn bị huỷ / giảm',
};
const field = (label, input) => { const l = el('label', 'sourcing-field', label); l.append(input); return l; };
const numberInput = (value, max) => { const i = document.createElement('input'); i.type = 'number'; i.min = '0.001'; i.step = 'any'; i.inputMode = 'decimal'; i.value = String(value || ''); if (max) i.max = String(max); return i; };
const select = options => { const s = document.createElement('select'); for (const [v, t] of options) { const o = document.createElement('option'); o.value = v; o.textContent = t; s.append(o); } return s; };

export async function showOrderSourcing({ api, toast, root, orderId, scheduledQty, choosePickup, onReceipt, isCurrent = () => true, onChanged = () => {} }) {
  let busy = false, suppliers = null;

  const base = '/orders/' + encodeURIComponent(orderId) + '/sourcing';
  const act = async (btn, fn) => {
    if (busy || !isCurrent()) return; busy = true; btn.disabled = true;
    try { await fn(); await draw(); onChanged(); } catch (e) { toast(e.message, 'err'); btn.disabled = false; } finally { busy = false; }
  };
  /** Một biểu mẫu nhỏ ngay dưới dòng; mở biểu mẫu khác thì đóng biểu mẫu cũ. */
  const openForm = (host, title, fields, submitText, onSubmit) => {
    root.querySelectorAll('.sourcing-form').forEach(f => f.remove());
    const form = el('div', 'sourcing-form'), ok = el('button', 'btn primary small', submitText), cancel = el('button', 'btn secondary small', 'Huỷ');
    ok.type = cancel.type = 'button';
    cancel.addEventListener('click', () => form.remove());
    ok.addEventListener('click', () => act(ok, onSubmit));
    form.append(el('p', 'small', title), ...fields, el('div', 'sourcing-actions'));
    form.lastChild.append(ok, cancel);
    host.append(form); fields[0]?.querySelector('input,select')?.focus();
  };
  const key = () => crypto.randomUUID();

  async function draw() {
    if (!isCurrent()) return;
    let d, packing;
    try {
      [d,packing] = await Promise.all([
        api(base,'GET',undefined,{fresh:true}),
        choosePickup ? api('/orders/'+encodeURIComponent(orderId)+'/packing?early=1','GET',undefined,{fresh:true}).catch(()=>null) : null
      ]);
    } catch (e) { if (isCurrent()) root.replaceChildren(el('p', 'muted small', e.message)); return; }
    if (!isCurrent()) return;
    const box = el('div', 'order-sourcing');
    box.append(el('h2', 'card-title', 'Nguồn hàng'));
    if (d.untracked) { root.replaceChildren(); root.hidden = true; return; }
    root.hidden = false;
    if (!d.lines.length) { box.append(el('p', 'muted small', 'Đơn không có mã hàng cần nguồn.')); root.replaceChildren(box); return; }
    box.append(el('p', 'muted small', `Kịp hạn = hàng về trước ngày giao ít nhất 2 ngày. Hàng về ${d.warehouseName || 'kho bán'} sẽ tự giữ cho dòng đã gắn nguồn.`));
    // Các mã lấy được từ kho gom vào một lần đóng gói → một phiếu (máy chủ gộp theo nguồn kho).
    const pickable=[];
    for (const l of d.lines) {
      const card = el('section', 'sourcing-line'), head = el('div', 'sourcing-head');
      const line=packing?.lines?.find(x=>x.id===l.lineId && x.sku===l.sku && x.qty===l.qty);
      const stock=packing?.stockAvailability?.find(x=>x.sku===l.sku && x.warehouseId===d.warehouseId);
      const available=stock?.available;
      const siblings=d.lines.filter(x=>x.sku===l.sku);
      const early=line?.early||[];
      const stale=choosePickup && (!line || (line.sourceRoom!=null && line.sourceRoom!==l.toAdd));
      const scheduled=scheduledQty?.(l.lineId);
      // A draft/sent pickup remains in pending until issue. Split that figure for display only.
      const received=stale ? 0 : Math.min(l.pending,(line?.pickupProgress||[]).reduce((n,a)=>n+a.received,0));
      const pendingReview=stale || early.length || line?.blockedEarly?.length || line?.earlyWarning;
      head.append(el('b', '', `${l.name} (${l.sku})`), el('span', l.unsecured > 0 ? 'pill warn' : 'pill ok', l.unsecured > 0 ? (stale ? 'Cần tải lại' : early.length ? 'Có phiếu NCC cần kiểm tra' : l.toAdd>0 ? 'Chưa phân bổ đủ' : 'Đã có kế hoạch · chờ xác nhận') : 'Đủ nguồn'));
      const stats = el('dl', 'sourcing-stats');
      for (const [label, value] of [['Cần giao', l.remaining], ...(scheduled!=null ? [['Đã lên lịch',scheduled],['Chưa lên lịch',Math.max(0,l.remaining-scheduled)]]:[]), ['Đã giữ', l.held], ['Đã xuất, chưa giao', l.issuedPending], ['Điều chuyển đã duyệt', l.transferConfirmed], ['NCC kịp hạn', l.purchaseOnTime], ...(received>0 ? [['Đã nhận theo PXH',received]]:[]), ['Đang chờ', l.pending-received], ...(l.plannedPacking ? [['Đã lập phiếu, chưa giữ', l.plannedPacking]] : []), ['Chưa phân bổ', l.toAdd]]) {
        const row = el('div'); row.append(el('dt', '', label), el('dd', '', num(value))); stats.append(row);
      }
      card.append(head, stats);
      if(available!=null)card.append(el('p','small',`${d.warehouseName || 'Kho bán'} khả dụng cho mã này${siblings.length>1?' (dùng chung '+siblings.length+' dòng)':''}: ${num(available)} ${l.unit}. Đã gồm phần giữ cho đơn, không cộng thêm vào số đã phân bổ.`));
      if(stale)card.append(el('p','warn small','Chưa đối chiếu được nguồn đóng gói. Tải lại đơn trước khi đặt hàng.'));
      if(line?.earlyWarning)card.append(el('p','warn small',line.earlyWarning));
      for(const a of line?.blockedEarly||[])card.append(el('p','warn small',`${a.ticket} · NCC duyệt ${num(a.qty)} ${l.unit}, vượt phần chưa phân bổ. Kiểm tra lại trước khi đặt hàng.`));
      if(!stale)for(const a of line?.pickupProgress||[]){
        card.append(el('p','pack-incoming-hint',`${a.ticket} · Đã lập phiếu đóng gói ${num(a.qty)} ${l.unit}. Đã nhận theo kế hoạch ${num(a.received)}, còn chờ ${num(a.qty-a.received)}. Không cộng thêm vào tồn.`));
      }
      if(!pendingReview && available!=null && l.toAdd>0 && l.toAdd===l.remaining && d.lines.filter(x=>x.sku===l.sku).length===1){
        card.append(el('p','small',`Nếu lấy từ kho hiện tại, còn thiếu ${num(Math.max(0,l.toAdd-available))} ${l.unit}. Chưa giữ hàng.`));
      }
      if(!stale && packing?.canRequest && d.warehouseName && stock){
        // Derive the shortcut from the refreshed order, including after Back/reload.
        const protectedElsewhere=packing.lines.filter(x=>x.id!==l.lineId && x.sku===l.sku).reduce((n,x)=>n+(x.heldForLine||0),0);
        const qty=Math.min(line.left,line.packRoom??line.left,available-protectedElsewhere,line.heldForLine||Infinity);
        if(qty>0 && packing.lines.filter(x=>x.sku===l.sku).length===1){
          pickable.push({lineId:l.lineId,qty});
          card.append(el('p','small','Sẵn trong kho cho dòng này · '+num(qty)+' '+l.unit+'.'));
        }else if(qty>0){
          const next=el('button','btn primary small','Đóng gói & lên lịch giao');
          next.type='button';
          next.onclick=()=>{if(isCurrent()&&!busy)choosePickup({lineId:l.lineId,stockQty:qty});};
          card.append(el('p','small','Có thể chọn từ kho cho dòng này · '+num(qty)+' '+l.unit+'. Kiểm tra số cần đóng và lịch giao trước khi lưu.'));
          card.append(next);
        }
        for(const a of line.quickPickups||[]){
          const box=el('div','pack-incoming-hint');
          const receive=el('button','btn secondary small','Chọn phiếu & nhập kho');
          receive.type='button';
          box.append(el('b','','Xin hàng trước · '+a.ticket+' · '+a.purchase),
            el('small','',d.warehouseName+' · Có thể nhận '+num(a.qty)+' '+l.unit+(a.allocated?' theo nguồn đã gắn.':' · Kiểm tra đúng phiếu trước khi nhập.')),
            receive);
          receive.onclick=async()=>{
            if(!isCurrent()||busy)return;
            busy=true;receive.disabled=true;
            try{
              const {openEarlyQuickReceipt}=await import('./early-receipt-quick.js');
              if(!isCurrent()||!box.isConnected)return;
              const guard={orderId,lineId:l.lineId,fingerprint:a.fingerprint};
              const request={id:a.requestId,ticketNumber:a.ticket,lines:[{sku:l.sku,name:l.name,unit:l.unit,
                allocations:[{status:'accepted',orderId:a.po,remainingToReceive:a.qty}]}]};
              await openEarlyQuickReceipt({request,scope:{guard,poLine:a.poLine,po:a.po,warehouse:d.warehouseName},
                api:(path,method,body)=>{
                  if(!isCurrent()||!box.isConnected)throw Error('Hồ sơ đã thay đổi. Mở lại đơn để kiểm tra.');
                  return api(path,method||'GET',body,{fresh:true});
                },
                onSaved:async qty=>{
                  if(!isCurrent())return;
                  root.replaceChildren(el('p','small muted','Đang kiểm tra số đã nhận và phần còn cần đóng…'));
                  if(qty>0)toast(a.ticket+' · Đã nhận '+num(qty)+' '+l.unit+'. Kiểm tra nguồn trước khi đóng gói.');
                  if(onReceipt) return onReceipt();
                  await draw();onChanged();
                }});
            }catch(e){toast(e.message,'err');}
            finally{busy=false;receive.disabled=false;}
          };
          card.append(box);
        }
      }
      if(!stale)for(const a of early){
        const box=el('div','pack-incoming-hint');
        const date=a.pickupDate?.split('-').reverse().join('/');
        box.append(el('b','',`NCC đã duyệt giao trước · ${a.ticket} · còn ${num(a.qty)} ${l.unit}`),
          el('small','',`${a.purchase}${date?' · Ngày lấy '+date:''} · Đã nhận trên phiếu: ${num(a.receivedQty)} ${l.unit}`),
          el('small','',a.linked?'Đã xin từ dòng này. Chưa lưu kế hoạch đóng gói.':'Chưa gắn dòng đơn. Kiểm tra đúng phiếu trước khi chọn.'),
          el('small','','Lịch giao và phiếu NCC chưa phải hàng giữ. Không cộng hai số này vào tồn.'));
        // Only show one hypothetical choice at a time. Shared stock is not a per-line promise.
        if(available!=null && l.toAdd===l.remaining && l.toAdd>=a.qty && d.lines.filter(x=>x.sku===l.sku).length===1){
          const warehouse=Math.min(available,l.toAdd-a.qty);
          box.append(el('small','',`Nếu chọn riêng phiếu này: lấy từ kho ${num(warehouse)} + chờ NCC ${num(a.qty)} · còn thiếu theo phương án ${num(l.toAdd-a.qty-warehouse)} ${l.unit}.`));
        }
        if(available!=null && siblings.length>1 && siblings.every(x=>x.toAdd===x.remaining) && l.toAdd>=a.qty){
          const gap=siblings.reduce((n,x)=>n+x.toAdd,0)-available-a.qty;
          box.append(el('small','',`Nếu chọn riêng phiếu này và chia tồn kho cho cả ${siblings.length} dòng cùng mã, còn thiếu ${num(Math.max(0,gap))} ${l.unit}.`));
        }
        if(packing.canRequest && a.qty<=l.toAdd){
          const choose=el('button','btn secondary small','Chọn phiếu để đóng gói');
          choose.type='button';
          choose.addEventListener('click',async()=>{
            if(!isCurrent()||busy)return;
            busy=true;choose.disabled=true;
            try{await choosePickup({lineId:l.lineId,id:a.id,fingerprint:a.fingerprint});}
            finally{busy=false;choose.disabled=false;}
          });
          box.append(choose);
        }
        card.append(box);
      }
      for (const w of l.warnings) card.append(el('p', 'warn small', w));
      const mine = d.allocations.filter(a => a.orderLineId === l.lineId && a.status === 'active');
      if (mine.length) {
        const list = el('ul', 'plain-list sourcing-allocs');
        for (const a of mine) {
          const li = el('li');
          li.append(el('span', '', `${a.kind === 'purchase' ? 'Đơn mua' : 'Điều chuyển'} ${a.label || ''}: ${num(a.qty - a.fulfilledQty)} ${l.unit}`), el('small', a.state === 'source_short' || a.state === 'purchase_late' ? 'warn' : 'muted', ' · ' + (STATE[a.state] || '')));
          if (a.canRelease) {
            const b = el('button', 'btn link small', 'Huỷ gắn'); b.type = 'button';
            b.addEventListener('click', () => {
              const reason = document.createElement('textarea'); reason.maxLength = 500;
              openForm(li, 'Huỷ gắn nguồn này cho dòng đơn?', [field('Lý do', reason)], 'Xác nhận huỷ', async () => {
                if (reason.value.trim().length < 5) throw new Error('Ghi lý do (ít nhất 5 ký tự).');
                await api(base + '/allocations/' + encodeURIComponent(a.id) + '/release', 'POST', { reason: reason.value.trim() }); toast('Đã huỷ gắn nguồn.');
              });
            });
            li.append(b);
          }
          list.append(li);
        }
        card.append(list);
      }
      const actions = el('div', 'sourcing-actions'), need = l.toAdd > 0 ? l.toAdd : 0;
      const candidates = d.candidates.filter(x => x.sku.toLowerCase() === l.sku.toLowerCase());
      if (need > 0 && candidates.length) {
        const b = el('button', 'btn secondary small', 'Gắn nguồn có sẵn'); b.type = 'button';
        b.addEventListener('click', () => {
          const src = select(candidates.map(x => [x.kind + '|' + x.sourceLineId, `${x.kind === 'purchase' ? 'Đơn mua' : 'Điều chuyển'} ${x.label} · còn ${num(x.free)}${x.arrivalDate ? ' · về ' + x.arrivalDate.split('-').reverse().join('/') : ''} · ${STATE[x.state] || ''}`]));
          const qty = numberInput(Math.min(need, candidates[0].free));
          const detail = el('div', 'sourcing-actions');
          const showPurchase = () => {
            const selected = candidates[src.selectedIndex];
            detail.replaceChildren();
            if (selected?.kind !== 'purchase' || !selected.purchaseId) return;
            const link = el('a', 'btn secondary small', 'Xem đơn mua ' + selected.label + ' ↗');
            link.href = '#/purchases/' + encodeURIComponent(selected.purchaseId);
            link.target = '_blank';
            link.rel = 'noopener';
            link.title = 'Mở chi tiết đơn mua trong thẻ mới';
            detail.append(link);
          };
          src.addEventListener('change', showPurchase);
          showPurchase();
          openForm(card, 'Gắn nguồn đã có cho dòng này', [field('Nguồn', src), detail, field('Số lượng', qty)], 'Gắn nguồn', async () => {
            const [kind, sourceLineId] = src.value.split('|');
            await api(base + '/allocations', 'POST', { clientKey: key(), orderLineId: l.lineId, kind, sourceLineId, qty: Number(qty.value) }); toast('Đã gắn nguồn.');
          });
        });
        actions.append(b);
      }
      const from = d.transferFrom.filter(w => Number(w.stock[l.sku] || 0) > 0);
      if (need > 0 && from.length && d.warehouseId) {
        const b = el('button', 'btn secondary small', 'Xin điều chuyển'); b.type = 'button';
        b.addEventListener('click', () => {
          const wh = select(from.map(w => [w.warehouseId, `${w.name} · có ${num(w.stock[l.sku])}`]));
          const qty = numberInput(Math.min(need, from[0].stock[l.sku])), reason = document.createElement('input'); reason.value = `Hàng cho ${d.orderNo}`; reason.maxLength = 500;
          openForm(card, `Xin chuyển hàng về ${d.warehouseName || 'kho bán'} (phiếu chờ duyệt)`, [field('Lấy từ kho', wh), field('Số lượng', qty), field('Lý do', reason)], 'Gửi xin hàng', async () => {
            const n = Number(qty.value);
            await api('/stock-transfers', 'POST', { clientKey: key(), fromWarehouseId: wh.value, toWarehouseId: d.warehouseId, reason: reason.value, lines: [{ sku: l.sku, qty: n }],
              allocations: [{ orderId, orderLineId: l.lineId, sku: l.sku, qty: n }] });
            toast('Đã gửi phiếu xin hàng và gắn cho dòng đơn.');
          });
        });
        actions.append(b);
      }
      if (need > 0 && d.canPurchase && !stale) {
        const b = el('button', 'btn secondary small', 'Lập nháp đơn mua NCC'); b.type = 'button';
        b.addEventListener('click', async () => {
          if(pendingReview && !confirm('Đã có phiếu NCC cần kiểm tra. Chỉ lập nháp nếu đã xác minh cần mua thêm. Tiếp tục?'))return;
          try { suppliers ||= (await api('/suppliers?active=1')).suppliers || []; } catch (e) { toast(e.message, 'err'); return; }
          if (!suppliers.length) { toast('Chưa có nhà cung cấp đang hoạt động.', 'err'); return; }
          const sup = select(suppliers.map(s => [s.id, s.name])), qty = numberInput(pendingReview ? 0 : need,need);
          openForm(card, `Lập đơn mua nháp (chưa gửi NCC), nhận về ${d.warehouseName || 'kho bán'}`, [field('Nhà cung cấp', sup), field('Số lượng', qty)], 'Lập nháp', async () => {
            const n = Number(qty.value);
            if(!(n>0 && n<=need))throw new Error('Nhập số lượng cần mua thêm trong phần chưa phân bổ.');
            await api('/purchase-orders', 'POST', { clientKey: key(), orders: [{ supplierId: sup.value, receivingWarehouseId: d.warehouseId || null, warehouse: d.warehouseName || 'Kho bán',
              note: `Lập từ ${d.orderNo}`, lines: [{ sku: l.sku, name: l.name, unit: l.unit, quantity: n, sources: [{ type: 'order', id: orderId, quantity: n, orderLineId: l.lineId }] }] }] });
            toast('Đã lập đơn mua nháp và gắn cho dòng đơn. Gửi duyệt ở trang Đơn mua.');
          });
        });
        actions.append(b);
      }
      if (actions.childElementCount) card.append(actions);
      box.append(card);
    }
    if(pickable.length){
      const trips=packing.schedules || [];
      const actions=el('div','sourcing-actions');
      if(trips.length && !packing.delivery?.hasPrintFee){
        // Keep quantities per order line, even when two lines use the same SKU.
        const choices=trips.map(trip=>({trip,stock:pickable.map(x=>({
          lineId:x.lineId,qty:Math.min(x.qty,trip.room?.[x.lineId]||0)
        })).filter(x=>x.qty>0)})).filter(x=>x.stock.length);
        if(choices.length!==1 || choices[0].stock.length!==pickable.length)
          actions.append(el('p','small','Chọn từng chuyến để đóng riêng. Dòng chưa có lịch phù hợp cần kiểm tra lại lịch giao.'));
        for(const {trip,stock} of choices){
          const button=el('button','btn primary small',`Đóng gói ${stock.length} mã · ${trip.deliveryNo} · ${trip.plannedDate.split('-').reverse().join('/')}`);
          button.type='button';
          button.onclick=()=>{if(isCurrent()&&!busy)choosePickup({stock,trip});};
          actions.append(button);
        }
      }else{
        const all=el('button','btn primary small',pickable.length>1?`Đóng gói & lên lịch giao ${pickable.length} mã từ ${d.warehouseName} (1 phiếu)`:'Đóng gói & lên lịch giao');
        all.type='button';
        all.onclick=()=>{if(isCurrent()&&!busy)choosePickup({stock:pickable.map(x=>({...x}))});};
        actions.append(all);
      }
      box.children[1].after(actions);
    }
    root.replaceChildren(box);
  }
  await draw();
}
