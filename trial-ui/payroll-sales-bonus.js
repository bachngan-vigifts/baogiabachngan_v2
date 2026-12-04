/** Explicit replacement of this member's monthly sales bonus, never an additional bonus. */
export function editSalesBonusInline({button,input,amount,save,done}) {
  const row=button.closest('tr');
  if(row.nextElementSibling?.hasAttribute('data-sales-bonus-editor'))return;
  const editor=document.createElement('tr');editor.setAttribute('data-sales-bonus-editor','');
  editor.innerHTML='<td colspan="2"><label>Thưởng DS sau đối soát (đ)<input name="salesBonus" inputmode="numeric" autocomplete="off"></label><label>Lý do đối soát<input name="salesBonusReason" maxlength="500"></label><p class="small muted">Thay số thưởng của riêng tháng này; không cộng thêm hoặc chia lại quỹ cho người khác. Nhập 0 nếu không thưởng.</p><p role="alert" class="error"></p><div class="row-actions"><button type="button" class="btn primary" data-save>Lưu thưởng</button><button type="button" class="btn secondary" data-auto>Về tự tính</button><button type="button" class="btn ghost" data-cancel>Huỷ</button></div></td>';
  row.after(editor);
  const value=editor.querySelector('[name=salesBonus]'),reason=editor.querySelector('[name=salesBonusReason]'),error=editor.querySelector('[role=alert]');
  value.value=String(input.salesBonusOverride??amount);reason.value=input.salesBonusReason||'';value.focus();value.select();
  editor.querySelector('[data-cancel]').onclick=()=>{editor.remove();button.focus();};
  const submit=async automatic=>{
    error.textContent='';
    const raw=value.value.trim(),parsed=Number(raw.replaceAll('.',''));
    if(!automatic&&(!/^(\d+|\d{1,3}(\.\d{3})+)$/.test(raw)||!Number.isSafeInteger(parsed)||parsed>1e10)){error.textContent='Nhập số đồng nguyên từ 0 đến 10.000.000.000; không nhập số lẻ.';return;}
    if(reason.value.trim().length<3){error.textContent='Nhập lý do đối soát (ít nhất 3 ký tự).';reason.focus();return;}
    const buttons=editor.querySelectorAll('button');buttons.forEach(b=>b.disabled=true);
    try{await save({amount:automatic?null:parsed,reason:reason.value.trim(),expectedAmount:input.salesBonusOverride??null,expectedReason:input.salesBonusReason||''});done();}
    catch(e){error.textContent=e.message;buttons.forEach(b=>b.disabled=false);}
  };
  editor.querySelector('[data-save]').onclick=()=>submit(false);
  editor.querySelector('[data-auto]').onclick=()=>submit(true);
  value.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();submit(false);}});
}
