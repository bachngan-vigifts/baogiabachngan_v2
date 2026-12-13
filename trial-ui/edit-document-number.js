export function mountDocumentNumber({host,order:o,contract,api,confirmBox,toast,refresh}) {
  const isK = !!contract;
  const reference = contract?.contractNo || o.orderNo;
  const form = document.createElement('form');
  const label = document.createElement('label');
  label.textContent = isK ? 'Số HĐKT' : 'Số đơn';
  const input = document.createElement('input');
  input.value = reference;
  input.required = true;
  input.maxLength = 120;
  label.append(input);
  const save = document.createElement('button');
  save.className = 'btn secondary'; save.textContent = 'Lưu số';
  form.append(label,save); host.append(form);
  form.onsubmit = async event => {
    event.preventDefault();
    const number = input.value.trim();
    if (!number || number === reference || save.disabled) return;
    save.disabled = true;
    try {
      if (!await confirmBox('Xác nhận chứng từ chưa phát hành và chưa gửi số cũ cho khách? Đổi từ '+reference+' sang '+number+'?',{title:'Đổi số chứng từ',ok:'Xác nhận đổi số'})) return;
      await api('/orders/'+encodeURIComponent(o.id)+'/document-number','PUT',{number,revision:o.revision,contractRevision:contract?.revision??null,confirmUnissued:true});
      if (form.isConnected) await refresh();
    } catch (ex) { toast(ex.message,'err'); }
    finally { save.disabled = false; }
  };
}
