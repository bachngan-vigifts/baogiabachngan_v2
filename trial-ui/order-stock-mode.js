/**
 * CHẾ ĐỘ KHO CỦA ĐƠN / HĐKT (chi tiết đơn CRM) – API POST /orders/:id/stock-mode, docs/SALE-KHONG-QUAN-LY-TON.md.
 * Đơn Sale: không quản lý tồn (không rà nguồn, không giữ hàng, xác nhận đóng không trừ kho, trả hàng không nhập kho).
 * Manager đổi chế độ, bắt buộc lý do; server kiểm điều kiện (chưa có bút toán kho / chưa đóng, giao). DOM dựng bằng textContent.
 */
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = String(text); return n; };

export function showOrderStockMode({ api, toast, root, order, lines = [], isManager = () => false, onChanged = () => {}, isCurrent = () => true }) {
  if (order.lineInventory) {
    const box = el('div','order-stock-mode');box.dataset.inventoryOrder=order.id;
    box.append(el('h2','card-title','Quản lý tồn theo từng dòng'));
    for (const line of lines) {
      const row=el('div','sale-stock-line');
      const managed=line.inventoryPolicy==='managed', review=!managed&&line.inventoryPolicy!=='untracked';
      row.append(el('b','',line.lineNo+'. '+line.name),
        el('div','muted small',[line.sku,line.inventoryBrand||'Chưa rõ hãng',line.qty+' '+line.unit].filter(Boolean).join(' · ')),
        el('span',review?'pill warn':managed?'pill ok':'pill muted',review?'Cần kiểm tra thương hiệu':managed?'Quản lý tồn':'Không quản lý tồn'));
      if (isManager()&&(!managed||line.inventoryManual)&&order.status==='draft'&&!order.approvedAt) {
        const manual=line.inventoryManual;
        if(manual&&!managed)row.append(el('p','small','Dòng nhập tay chưa có mã kho. Gắn mã đã duyệt cùng đơn vị tính để giữ và xuất hàng, hoặc xác nhận không quản lý tồn.'));
        const open=el('button','btn secondary small',managed?'Gắn lại mã khi danh mục thay đổi':manual?'Gắn mã để quản lý tồn':'Bật quản lý tồn');
        open.type='button';
        open.disabled=!order.warehouseId||(!manual&&!line.sku);
        const exempt=el('button','btn secondary small',manual?'Không quản lý tồn':'Xác minh ngoài nhóm');
        exempt.type='button';exempt.disabled=open.disabled;
        row.append(open);
        if(review)row.append(exempt);
        if(open.disabled)row.append(el('p','warn small','Kiểm tra mã hàng và chọn kho bán trước.'));
        open.onclick=()=>choose(false);
        exempt.onclick=()=>choose(true);
        function choose(outside){
          if(!isCurrent())return;
          open.hidden=exempt.hidden=true;
          const form=el('div','sale-stock-confirm'),reason=el('input'),cancel=el('button','btn secondary small','Huỷ'),ok=el('button','btn primary small',outside?'Xác nhận không quản lý tồn':'Xác nhận bật');
          ok.type=cancel.type='button';reason.maxLength=500;reason.placeholder=outside?'Hãng thực tế và căn cứ xác minh':'Lý do bật quản lý tồn';reason.setAttribute('aria-label',reason.placeholder);
          const confirm=el('input');confirm.type='checkbox';
          const sku=el('input');
          if(manual&&!outside){
            sku.placeholder='Mã hàng trong danh mục';
            sku.setAttribute('aria-label',sku.placeholder);
            const label=el('label');
            label.append(confirm,' Tôi đã kiểm tra mã hàng và đơn vị tính của dòng '+line.lineNo+' · '+line.name+'.');
            form.append(sku,label);
            ok.disabled=true;
            sku.oninput=()=>{confirm.checked=false;ok.disabled=true;};
            confirm.onchange=()=>{ok.disabled=!confirm.checked||!sku.value.trim();};
          }else if(outside){
            const label=el('label');
            label.append(confirm,' Tôi đã kiểm tra hàng không thuộc Minh Long, LYS, HealthyCook hoặc Lock. Dòng này sẽ không giữ, trừ hay nhập lại tồn khi trả.');
            form.append(label);ok.disabled=true;
            confirm.onchange=()=>{ok.disabled=!confirm.checked;};
          }else form.append(el('p','small','Dòng này sẽ giữ và xuất kho khi xử lý. Không tự đổi các dòng cùng mã.'));
          form.append(reason,cancel,ok);
          row.append(form);(manual&&!outside?sku:reason).focus();
          cancel.onclick=()=>{form.remove();open.hidden=exempt.hidden=false;};
          ok.onclick=async()=>{
            if(!isCurrent()||ok.disabled)return;
            if(reason.value.trim().length<5){toast('Ghi lý do ít nhất 5 ký tự.','err');return;}
            if(outside&&!confirm.checked)return;
            ok.disabled=cancel.disabled=confirm.disabled=true;
            try{
              await api('/orders/'+encodeURIComponent(order.id)+(outside?'/exempt-line-stock':'/enable-line-stock'),'POST',{lineId:line.id,revision:order.revision,reason:reason.value.trim(),...(outside?{confirmOutsideBrands:true,...(manual?{confirmManual:true}:{})}:manual?{catalogSku:sku.value.trim(),confirmLink:true}:{})});
              if(isCurrent())onChanged();
            }catch(e){if(isCurrent()){toast(e.message,'err');ok.disabled=cancel.disabled=confirm.disabled=false;}}
          };
        };
      }
      box.append(row);
    }
    root.hidden=false;root.replaceChildren(box);return;
  }
  const untracked = order.stockMode === 'untracked', sale = String(order.quoteNo || '').toUpperCase().startsWith('SALE');
  if (!untracked && !(sale && isManager())) { root.replaceChildren(); root.hidden = true; return; }
  root.hidden = false;
  const box = el('div', 'order-stock-mode');
  box.append(el('h2', 'card-title', 'Chế độ kho'));
  box.append(el('p', untracked ? 'small' : 'muted small', untracked
    ? 'Không quản lý tồn (đơn Sale): bán khi không có tồn, xác nhận đóng hàng không trừ kho, trả hàng không nhập lại kho.'
    : 'Đơn Sale đang quản lý tồn như đơn thường.'));
  if (isManager() && order.status !== 'cancelled') {
    const to = untracked ? 'managed' : 'untracked';
    const open = el('button', 'btn secondary small', untracked ? 'Chuyển sang quản lý tồn' : 'Bỏ quản lý tồn (đơn Sale)'); open.type = 'button';
    open.addEventListener('click', () => {
      const form = el('div', 'stock-mode-form'), label = el('label', '', 'Lý do'), reason = document.createElement('textarea');
      reason.maxLength = 1000; reason.required = true; label.append(reason);
      const ok = el('button', 'btn primary small', 'Xác nhận'), cancel = el('button', 'btn secondary small', 'Huỷ'); ok.type = cancel.type = 'button';
      cancel.addEventListener('click', () => form.remove());
      ok.addEventListener('click', async () => {
        if (!isCurrent()) return;
        if (reason.value.trim().length < 5) { toast('Ghi lý do (ít nhất 5 ký tự).', 'err'); reason.focus(); return; }
        ok.disabled = cancel.disabled = true;
        try {
          const r = await api('/orders/' + encodeURIComponent(order.id) + '/stock-mode', 'POST', { mode: to, reason: reason.value.trim() });
          toast(to === 'untracked' ? 'Đã bỏ quản lý tồn' + (r.releasedHolds ? `, huỷ ${r.releasedHolds} dòng giữ hàng.` : '.') : 'Đã chuyển sang quản lý tồn.');
          onChanged();
        } catch (e) { toast(e.message, 'err'); ok.disabled = cancel.disabled = false; }
      });
      form.append(el('p', 'muted small', to === 'untracked'
        ? 'Chỉ đổi được khi đơn chưa có bút toán kho thật. Phần giữ hàng đang có sẽ được huỷ.'
        : 'Chỉ đổi được khi đơn chưa xác nhận đóng hàng và chưa giao.'), label, ok, cancel);
      open.after(form); reason.focus();
    });
    box.append(open);
  }
  root.replaceChildren(box);
}
