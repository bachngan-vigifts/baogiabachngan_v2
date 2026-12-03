/** Use the same server-scoped query for the visible list and its export. */
export function contractsQuery(root = document, {limit=50,offset=0}={}) {
  const $=selector=>root.querySelector(selector);
  const p=new URLSearchParams({limit:String(limit),offset:String(offset),q:$('#contracts-search').value});
  const values={status:$('#contracts-status-tabs .chip.active')?.dataset.status,
    invoice:$('#contracts-filters .chip.active')?.dataset.invoice};
  for(const [key,id] of [['entity','entity'],['owner','owner'],['dateBy','date-by'],['from','from'],['to','to']])values[key]=$('#contracts-'+id).value;
  for(const [key,value] of Object.entries(values))if(value)p.set(key,value);
  return p;
}
export function contractListExportSheets(rows,labels={}) {
  return [{name:'HĐKT',autoFilter:true,widths:[30,30,30,12,24,22,20,14,14,22,14,22,22,22,22,22],
    header:['Số HĐKT','Khách hàng','Số báo giá','Pháp nhân','Nhân viên','Trạng thái','Tình trạng ký','Ngày lập','Ngày ký','Giá trị HĐKT','Tỷ lệ cọc (%)','Tiền cọc','Đã thu','Còn phải thu','Thanh toán','Hóa đơn'],
    rows:rows.map(k=>[k.contractNo,k.customerName,k.quoteNo||'',k.legalEntity,k.ownerName||'',
      labels.order?.(k)||k.orderStatus,labels.contract?.(k)||k.status,
      k.createdAt?new Date(k.createdAt).toLocaleDateString('sv-SE',{timeZone:'Asia/Ho_Chi_Minh'}):'',k.signedDate||'',
      k.value,k.depositRate,k.depositAmount,k.debtCounts?k.receivable?.paid??'':'',k.debtCounts?k.receivable?.balance??'':'',
      k.orderStatus==='cancelled'?'HĐKT đã huỷ':!k.debtCounts?'Chưa phát sinh':labels.payment?.(k)||k.receivable?.payState||'',
      k.orderStatus==='cancelled'?'':k.invoiceNo||labels.invoice?.(k)||k.invoiceStatus||''])}];
}
export function bindContractExport({button,root=document,api,downloadExcel,toast,labels}) {
 button.addEventListener('click',async()=>{
  if(button.disabled)return;
  const label=button.textContent;button.disabled=true;button.textContent='Đang xuất…';
  try {
   const d=await api('/contracts?'+contractsQuery(root,{limit:500,offset:0}));
   if(!d.contracts.length)return toast('Không có HĐKT để xuất.','err');
   if(d.total>d.contracts.length)throw Error(`Bộ lọc có ${d.total} HĐKT, vượt giới hạn xuất 500 HĐKT/lần. Vui lòng thu hẹp khoảng ngày hoặc bộ lọc để xuất đủ dữ liệu.`);
   await downloadExcel('danh-sach-hdkt',contractListExportSheets(d.contracts,labels));
  } catch(e){toast(e.message,'err');}finally{button.disabled=false;button.textContent=label;}
 });
}
