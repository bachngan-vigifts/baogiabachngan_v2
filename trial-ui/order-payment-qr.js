/** Read-only QR preview: never posts a receipt or marks payment confirmed. */
export function mountOrderPaymentQr({host,order,balance,held=0,allowed,api,toast,doc=document,validForMs=30000}){
 if(!allowed||order.channel!=='crm'||order.status==='cancelled'||balance-held<=0)return;
 const button=doc.createElement('button');button.className='btn primary';button.type='button';button.textContent='Tạo QR thanh toán';host.append(button);
 button.onclick=async()=>{
  button.disabled=true;
  try{
   const requestedAt=Date.now();
   const q=await api('/orders/'+encodeURIComponent(order.id)+'/payment-qr');
   if(!button.isConnected)return;
   const dlg=doc.createElement('dialog');dlg.className='order-payment-qr-dialog';
   const add=(tag,text)=>{const e=doc.createElement(tag);e.textContent=text;dlg.append(e);return e;};
   add('h2','QR thanh toán');add('p',q.reference);add('strong',Number(q.amount).toLocaleString('vi-VN')+' đ');
   add('p',q.bank+' · '+q.account);add('p',q.holder);add('p','Nội dung: '+q.content);
   const image=add('img','');image.alt='Mã QR thanh toán';image.style.cssText='display:block;width:300px;max-width:100%;margin:12px auto';
   const status=add('p','Đang tải mã QR…');
   add('p','Mã trên màn hình hết hạn sau 30 giây. QR tĩnh đã chụp hoặc chia sẻ không thu hồi được; cần đối chiếu lại số tiền trước khi chuyển.');
   let expired=false;
   const expire=()=>{expired=true;image.hidden=true;image.removeAttribute('src');status.textContent='QR trên màn hình đã hết hạn. Đóng và mở lại để kiểm tra công nợ mới.';};
   const deadline=requestedAt+Math.min(30000,Math.max(0,validForMs));
   const visibility=()=>{if(doc.visibilityState==='hidden'||Date.now()>=deadline)expire();};
   doc.addEventListener('visibilitychange',visibility);
   const timer=setTimeout(expire,Math.max(0,deadline-Date.now()));

   image.onload=()=>{if(expired||Date.now()>=deadline){expire();return;}status.textContent='Tạo QR chưa phải xác nhận đã thu tiền. Đối soát giao dịch ngân hàng sau khi khách chuyển khoản.';};
   image.onerror=()=>{if(expired)return;image.hidden=true;status.textContent='Không tải được mã QR. Vui lòng đóng và thử lại.';};
   const url=new URL(q.url);if(url.origin!=='https://img.vietqr.io')throw Error('Địa chỉ QR không hợp lệ.');if(Date.now()<deadline)image.src=url.href;else expire();
   const close=add('button','Đóng');close.className='btn secondary';close.onclick=()=>dlg.close();dlg.onclose=()=>{clearTimeout(timer);doc.removeEventListener('visibilitychange',visibility);dlg.remove();};
   doc.body.append(dlg);dlg.showModal();
  }catch(e){toast(e.message||'Không tạo được QR.');}finally{button.disabled=false;}
 };
}
