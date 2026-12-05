export function editStoreRevenueInline({button,store,amount,save,done}) {
  const row=button.closest('tr');
  if(row.nextElementSibling?.hasAttribute('data-store-revenue-editor'))return;
  const editor=document.createElement('tr');editor.setAttribute('data-store-revenue-editor','');
  editor.innerHTML='<td colspan="2"><label>Doanh số <span data-store></span> sau đối soát (đ)<input name="storeRevenue" inputmode="numeric" autocomplete="off"></label><label>Lý do đối soát<input name="reconcileReason" maxlength="500"></label><p class="small muted">Áp dụng cho NVBH của cửa hàng trong tháng. Phiếu có thưởng nhập tay vẫn dùng mức đã lưu.</p><p role="alert" class="error"></p><div class="row-actions"><button type="button" class="btn primary" data-save>Lưu doanh số</button><button type="button" class="btn ghost" data-cancel>Huỷ</button></div></td>';
  row.after(editor);
  const value=editor.querySelector('[name=storeRevenue]'),reason=editor.querySelector('[name=reconcileReason]'),error=editor.querySelector('[role=alert]');
  editor.querySelector('[data-store]').textContent=store;value.value=String(amount);value.focus();value.select();
  editor.querySelector('[data-cancel]').onclick=()=>{editor.remove();button.focus();};
  const submit=async ()=>{
    error.textContent='';
    const raw=value.value.trim(),parsed=Number(raw.replaceAll('.',''));
    if(!/^(\d+|\d{1,3}(\.\d{3})+)$/.test(raw)||!Number.isSafeInteger(parsed)||parsed>1e13){error.textContent='Nhập số đồng nguyên từ 0 đến 10.000.000.000.000; không nhập số lẻ.';return;}
    if(reason.value.trim().length<3){error.textContent='Nhập lý do đối soát (ít nhất 3 ký tự).';reason.focus();return;}
    const buttons=editor.querySelectorAll('button');buttons.forEach(b=>b.disabled=true);
    try{await save({amount:parsed,reason:reason.value.trim(),expected:amount});done();}
    catch(e){error.textContent=e.message;buttons.forEach(b=>b.disabled=false);}
  };
  editor.querySelector('[data-save]').onclick=submit;
  value.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();submit();}});
}
