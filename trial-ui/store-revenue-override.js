// Manager đối soát thủ công doanh số cửa hàng của tháng (API: PUT /hr/store-revenue/:month – src/app/store-revenue-override-routes.ts).
// Số đối soát thay số tự tính (CRM + POS) khi xét thưởng DS cửa hàng; số tự tính vẫn hiện để đối chiếu.
const money=v=>v==null?'—':Math.round(Number(v)).toLocaleString('vi-VN')+' đ';
const NAMES={bn:'Cửa hàng ML (Bách Ngân)',lock:'Cửa hàng Lock'};
export function openStoreRevenueOverride({api,esc,toast},month,team,onSaved){
 const dlg=document.createElement('dialog');dlg.className='modal store-revenue-override';
 const row=g=>{const t=team[g],o=t.override;return `<fieldset data-group="${g}"><legend>${NAMES[g]}</legend>
  <p>Tự tính: <b>${money(t.auto)}</b> <small class="muted">(CRM ${money(t.crm)} + POS ${money(t.pos)})</small></p>
  ${o?`<p>Đang dùng số đối soát: <b>${money(o.amount)}</b> · ${esc(o.updatedAt.slice(0,16).replace('T',' '))}<br><small>Lý do: ${esc(o.reason)}</small>${o.autoAmount!==t.auto?`<br><small class="error">Số tự tính đã đổi từ ${money(o.autoAmount)} khi đối soát – kiểm tra lại.</small>`:''}</p>`:'<p class="muted">Đang dùng số tự tính.</p>'}
  <label>Doanh số đối soát (đ)<input name="amount-${g}" data-money inputmode="numeric" value="${o?Number(o.amount).toLocaleString('vi-VN'):''}" placeholder="Để trống = dùng số tự tính"></label>
  <label>Lý do / căn cứ đối soát<textarea name="reason-${g}" maxlength="2000" rows="2">${esc(o?.reason??'')}</textarea></label>
  <div class="row-actions"><button type="button" class="btn primary small" data-save="${g}">Lưu số đối soát</button>${o?`<button type="button" class="btn secondary small" data-clear="${g}">Bỏ đối soát</button>`:''}</div></fieldset>`;};
 dlg.innerHTML=`<div class="modal-head"><h2>Đối soát DS cửa hàng · ${esc(month)}</h2><button class="icon-btn" type="button" data-close aria-label="Đóng">×</button></div>
  <div class="modal-body"><p class="muted">Chỉ dùng khi số tự tính sai so với chứng từ (đơn sót, đơn ghi nhầm cửa hàng…). Số đối soát thay số tự tính khi xét thưởng DS cửa hàng của mọi nhân viên thuộc cửa hàng. Không sửa được khi cửa hàng đã có phiếu lương chốt.</p>
  ${row('bn')}${row('lock')}<p class="error" role="alert" data-error></p></div>`;
 document.body.append(dlg);dlg.showModal();dlg.querySelector('[data-close]').onclick=()=>dlg.close();dlg.addEventListener('close',()=>dlg.remove());
 const err=dlg.querySelector('[data-error]');
 const send=async(g,amount)=>{err.textContent='';const reason=dlg.querySelector(`[name="reason-${g}"]`).value.trim();
  if(reason.length<3){err.textContent='Nhập lý do đối soát (ít nhất 3 ký tự).';return;}
  try{await api('/hr/store-revenue/'+month,'PUT',{group:g,amount,reason,expectedAuto:team[g].auto});toast(amount===null?'Đã bỏ số đối soát.':'Đã lưu số đối soát.');dlg.close();onSaved();}
  catch(ex){err.textContent=ex.message;}};
 dlg.addEventListener('click',e=>{const s=e.target.closest('[data-save]'),c=e.target.closest('[data-clear]');
  if(s){const g=s.dataset.save,raw=dlg.querySelector(`[name="amount-${g}"]`).value.replace(/\D/g,'');if(!raw){err.textContent='Nhập doanh số đối soát, hoặc bấm Bỏ đối soát để dùng số tự tính.';return;}send(g,Number(raw));}
  if(c)send(c.dataset.clear,null);});
}
