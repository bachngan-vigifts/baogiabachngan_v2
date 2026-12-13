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
  const reviewUrl='/orders/'+encodeURIComponent(o.id)+'/document-number-review';
  input.disabled=save.disabled=true;
  const status=document.createElement('p');
  status.setAttribute('role','status');status.textContent='Đang kiểm tra lịch sử cấp QR…';form.append(status);
  api(reviewUrl).then(result=>{
    if(result.evidence==='tracked'){
      input.disabled=save.disabled=false;
      status.remove();
      return;
    }
    status.textContent=(result.evidence==='qr_issued'?'Đã cấp QR theo số hiện tại.':'Cần đối chiếu số chứng từ. Hồ sơ cũ thiếu lịch sử cấp QR.')
      +' Kiểm tra bản đã gửi khách, QR, giao hàng, hóa đơn, Sapo và giao dịch SePay. Ghi căn cứ để theo dõi. Số chứng từ vẫn khóa.';
    const previous=document.createElement('p');
    previous.textContent=result.latest?'Lần đối chiếu gần nhất: '+result.latest.note:'';
    const evidence=document.createElement('textarea');evidence.setAttribute('aria-label','Căn cứ đối chiếu');evidence.maxLength=1000;
    const record=document.createElement('button');record.type='button';record.className='btn secondary';record.textContent='Ghi nhận đối chiếu';
    form.append(previous,evidence,record);
    record.onclick=async()=>{
      record.disabled=true;
      try{
        const note=evidence.value.trim();
        await api(reviewUrl,'POST',{note,revision:o.revision,contractRevision:contract?.revision??null});
        previous.textContent='Lần đối chiếu gần nhất: '+note;evidence.value='';
      }catch(ex){toast(ex.message,'err');}finally{record.disabled=false;}
    };
  }).catch(()=>{status.textContent='Chưa đọc được lịch sử cấp QR. Mở lại hồ sơ để thử lại.';});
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
