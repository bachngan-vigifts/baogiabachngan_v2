/** Read-only QR preview: never posts a receipt or marks payment confirmed. */
export function mountOrderPaymentQr({host,order,balance,held=0,allowed,api,toast,doc=document}){
 if(!allowed||order.channel!=='crm'||order.status==='cancelled'||balance-held<=0)return;
 const button=doc.createElement('button');button.className='btn primary';button.type='button';button.textContent='Tạo QR thanh toán';host.append(button);
 button.onclick=async()=>{
  button.disabled=true;
  try{
   const q=await api('/orders/'+encodeURIComponent(order.id)+'/payment-qr');
   if(!button.isConnected)return;
   // Khuôn popup chung: .modal-head (tiêu đề + ×) / .modal-body / .modal-foot [Đóng] căn phải.
   const dlg=doc.createElement('dialog');dlg.className='modal narrow order-payment-qr-dialog';dlg.setAttribute('aria-labelledby','order-payment-qr-title');
   const make=(tag,cls,text)=>{const e=doc.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;};
   const head=make('div','modal-head'),title=make('h2','','QR thanh toán');title.id='order-payment-qr-title';
   const x=make('button','icon-btn','×');x.type='button';x.dataset.close='';x.setAttribute('aria-label','Đóng');head.append(title,x);
   const body=make('div','modal-body'),add=(tag,text,cls)=>{const e=make(tag,cls,text);body.append(e);return e;};
   add('p',q.reference,'muted');add('strong',Number(q.amount).toLocaleString('vi-VN')+' đ','order-payment-qr-amount');
   add('p',q.bank+' · '+q.account);add('p',q.holder);add('p','Nội dung: '+q.content);
   const image=add('img','','order-payment-qr-image');image.alt='Mã QR thanh toán';
   const status=add('p','Đang tải mã QR…','muted');status.setAttribute('role','status');
   image.onload=()=>{status.textContent='Tạo QR chưa phải xác nhận đã thu tiền. Đối soát giao dịch ngân hàng sau khi khách chuyển khoản.';};
   image.onerror=()=>{image.hidden=true;status.className='error';status.setAttribute('role','alert');status.textContent='Không tải được mã QR. Vui lòng đóng và thử lại.';};
   const url=new URL(q.url);if(url.origin!=='https://img.vietqr.io')throw Error('Địa chỉ QR không hợp lệ.');image.src=url.href;
   const foot=make('div','modal-foot'),close=make('button','btn secondary','Đóng');close.type='button';close.dataset.close='';foot.append(close);
   x.onclick=close.onclick=()=>dlg.close();dlg.onclose=()=>dlg.remove();
   dlg.append(head,body,foot);doc.body.append(dlg);dlg.showModal();
  }catch(e){toast(e.message||'Không tạo được QR.');}finally{button.disabled=false;}
 };
}
