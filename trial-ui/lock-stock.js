export function openLockStock(api) {
  const d=document.createElement('dialog');
  d.style.cssText='width:min(94vw,780px);max-height:90vh;overflow:auto;border:0;border-radius:14px;padding:20px';
  function add(tag,label,parent=d) {
    const n=document.createElement(tag); n.textContent=label; parent.append(n);
    if(tag==='button'){n.type='button';n.className='btn secondary';}
    return n;
  }
  add('h2','Cập nhật tồn kho • LocknLock');
  add('p','Tổng tồn tất cả kho đang hoạt động. Lần cập nhật này thay thế cả số nhập Excel trên Lock cho mã tương ứng. Sổ kho CRM giữ nguyên.');
  const crm=add('button','Xem tổng tồn CRM');
  const status=add('p',''); status.setAttribute('role','status');
  const apply=add('button','Xác nhận cập nhật Lock'), close=add('button','Đóng');
  const box=add('div',''); box.style.cssText='overflow:auto;max-height:44vh';
  apply.disabled=true;
  let changes=[],source='',writing=false,expires=0;
  const reset=()=>{ changes=[]; apply.disabled=true; box.replaceChildren(); status.textContent=''; };
  
  const busy=value=>{crm.disabled=close.disabled=value;writing=value;};
  close.onclick=()=>d.close();
  d.oncancel=e=>{if(writing)e.preventDefault();};
  d.onclose=()=>d.remove();
  async function preview(mode) {
    reset();busy(true);source=mode;
    try {
      
      const rows=new Map();
      let cursor=0,writable=true,count=0;
      do {
        status.textContent='Đang đọc tồn Lock… '+rows.size+' mã';
        const page=await api('/inventory/lock-stock','POST',{cursor});
        writable=writable&&page.writable;count=page.warehouses;
        for(const row of page.rows) {
          if(rows.has(row.sku)) row.unique=false;
          rows.set(row.sku,row);
        }
        if(page.next!==0 && !(page.next>cursor)) throw Error('Không đọc đủ danh sách.');
        cursor=page.next;
      } while(cursor);
      const table=add('table','',box),head=add('tr','',table);
      for(const t of ['SKU','Lock','Tổng CRM','Mới','Kết quả']) add('th',t,head);
      let skipped=0;
      for(const {sku,qty} of Array.from(rows.values(),r=>({sku:r.sku,qty:r.crm}))){
        const r=rows.get(sku);
        const reason=!r?'Không có trên Lock':!r.unique?'Trùng SKU':!Number.isSafeInteger(r.old)?'Chưa quản lý tồn':
          !Number.isSafeInteger(qty)||qty<0||qty>9999999?'Kiểm tra tồn':qty===r.old?'Giữ nguyên':'';
        if(!reason) changes.push({id:r.id,sku,old:r.old,qty});
        else if(reason!=='Giữ nguyên') skipped++;
        const tr=add('tr','',table);
        for(const v of [sku,r?.old,r?.crm,qty,reason||'Thay đổi']) add('td',v??'—',tr);
      }
      status.textContent=count+' kho • '+changes.length+' thay đổi • '+skipped+' bỏ qua • '+changes.filter(x=>x.qty===0).length+' về 0.'+(writable?'':' Lock đang ở chế độ chỉ xem.');
      expires=Date.now()+180000;
      apply.disabled=!writable||!changes.length;
    } catch(e){reset();status.textContent=e.message;} finally{busy(false);}
  }
  crm.onclick=()=>preview('crm');
  apply.onclick=async()=>{
    if(!confirm('Ghi '+changes.length+' số tồn lên Lock từ '+'tổng CRM'+'?'))return;
    busy(true);apply.disabled=true;
    let done=0;
    try{
      for(let i=0;i<changes.length;i+=50){
        if(Date.now()>expires) throw Error('Bản xem đã hết hạn.');
        const batch=changes.slice(i,i+50);
        const {results}=await api('/inventory/lock-stock','POST',{mode:'apply',source,confirm:true,changes:batch});
        const n=batch.filter((x,j)=>results[j]?.id===x.id&&results[j].ok===true).length;
        done+=n;
        if(n!==batch.length)throw Error('Có mã bị từ chối hoặc tồn đã thay đổi.');
      }
      status.textContent='Lock xác nhận '+done+' mã. Xem lại tổng để đối chiếu.';
    }catch(e){status.textContent='Đã xác nhận '+done+' mã. '+e.message+' Đọc lại tồn trước khi thử tiếp.';}
    finally{busy(false);changes=[];box.replaceChildren();}
  };
  document.body.append(d);d.showModal();
}