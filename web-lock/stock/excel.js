export function parseLockSheet(rows) {
  const clean = v => String(v ?? '').trim();
  const [header,...data] = rows;
  if (!header || clean(header[0]).toUpperCase() !== 'SKU' || !['tồn kho','tổng tồn','số lượng'].includes(clean(header[1]).toLowerCase()) || header.slice(2).some(clean)) throw Error('Cần đúng hai cột SKU và Tồn kho.');
  const used = new Set(), items = [];
  for (const [i,row] of data.entries()) {
    if (!row.some(clean)) continue;
    const sku = clean(row[0]), qty = clean(row[1]);
    if (typeof row[0] !== 'string' || !sku || sku.length > 100 || used.has(sku.toUpperCase()) || !/^(0|[1-9][0-9]{0,6})$/.test(qty) || row.slice(2).some(clean)) throw Error('Dòng ' + (i+2) + ' sai, trùng SKU hoặc thiếu tồn. Định dạng SKU là văn bản.');
    used.add(sku.toUpperCase());
    items.push({sku,qty:Number(qty)});
  }
  if (!items.length || items.length > 2000) throw Error('Mỗi file cần 1–2.000 mã.');
  return items;
}

async function readFile(file) {
  if(!file || file.size>2_000_000 || !/\.xlsx$/i.test(file.name)) throw Error('Chọn file .xlsx tối đa 2 MB.');
  if(!globalThis.XLSX) await new Promise((resolve,reject)=>{
    const s=document.createElement('script');
    s.src=new URL('./xlsx.full.min.js',import.meta.url).href;
    s.onload=resolve; s.onerror=()=>reject(Error('Không tải được bộ đọc Excel.'));
    document.head.append(s);
  });
  const x=globalThis.XLSX, book=x.read(await file.arrayBuffer(),{type:'array',cellFormula:true,cellDates:true});
  if(book.SheetNames.length!==1) throw Error('Chỉ dùng một trang tính.');
  const sheet=book.Sheets[book.SheetNames[0]];
  const range=x.utils.decode_range(sheet['!ref']||'A1');
  if(range.e.r>2000 || range.e.c>1 || Object.values(sheet).some(cell=>cell?.f)) throw Error('Chỉ dùng hai cột, tối đa 2.000 mã và không dùng công thức.');
  return parseLockSheet(x.utils.sheet_to_json(sheet,{header:1,raw:true,defval:null}));
}

export function openLockStock(api) {
  const d=document.createElement('dialog');
  d.style.cssText='width:min(94vw,780px);max-height:90vh;overflow:auto;border:0;border-radius:14px;padding:20px';
  function add(tag,label,parent=d) {
    const n=document.createElement(tag); n.textContent=label; parent.append(n);
    if(tag==='button'){n.type='button';n.className='button';}
    return n;
  }
  add('h2','Cập nhật tồn kho • LocknLock');
  add('p','File Excel thay thế tổng từng SKU trên Lock đến lần đồng bộ CRM tiếp theo. Sổ kho CRM giữ nguyên.');

  add('p','Excel .xlsx gồm hai cột SKU (văn bản) và Tồn kho. Mỗi mã một dòng. Số 0 sẽ đưa tồn về 0.');
  const file=add('input',''); file.type='file'; file.accept='.xlsx';
  const excel=add('button','Cập nhật tồn từ Excel');
  const status=add('p',''); status.setAttribute('role','status');
  const apply=add('button','Xác nhận cập nhật Lock'), close=add('button','Đóng');
  const box=add('div',''); box.style.cssText='overflow:auto;max-height:44vh';
  apply.disabled=true;
  let changes=[],source='',writing=false,expires=0;
  const reset=()=>{ changes=[]; apply.disabled=true; box.replaceChildren(); status.textContent=''; };
  file.onchange=reset;
  const busy=value=>{excel.disabled=file.disabled=close.disabled=value;writing=value;};
  close.onclick=()=>d.close();
  d.oncancel=e=>{if(writing)e.preventDefault();};
  d.onclose=()=>d.remove();
  async function preview(mode) {
    reset();busy(true);source=mode;
    try {
      const input=await readFile(file.files[0]);
      const rows=new Map();
      let cursor=0,writable=true;
      do {
        status.textContent='Đang đọc tồn Lock… '+rows.size+' mã';
        const page=await api('/inventory/lock-stock','POST',{cursor});
        writable=writable&&page.writable;
        for(const item of page.rows) {
          const row={sku:item.sku,id:Number(item.id),unique:Number(item.copies)===1,old:item.qty===null?null:Number(item.qty)};
          if(rows.has(row.sku)) row.unique=false;
          rows.set(row.sku,row);
        }
        if(page.next!==0 && !(page.next>cursor)) throw Error('Không đọc đủ danh sách.');
        cursor=page.next;
      } while(cursor);
      const table=add('table','',box),head=add('tr','',table); table.className='widefat striped';
      for(const t of ['SKU','Lock','Mới','Kết quả']) add('th',t,head);
      let skipped=0;
      for(const {sku,qty} of input){
        const r=rows.get(sku);
        const reason=!r?'Không có trên Lock':!r.unique?'Trùng SKU':!Number.isSafeInteger(r.old)?'Chưa quản lý tồn':
          !Number.isSafeInteger(qty)||qty<0||qty>9999999?'Kiểm tra tồn':qty===r.old?'Giữ nguyên':'';
        if(!reason) changes.push({id:r.id,sku,old:r.old,qty});
        else if(reason!=='Giữ nguyên') skipped++;
        const tr=add('tr','',table);
        for(const v of [sku,r?.old,qty,reason||'Thay đổi']) add('td',v??'—',tr);
      }
      status.textContent=changes.length+' thay đổi • '+skipped+' bỏ qua • '+changes.filter(x=>x.qty===0).length+' về 0.'+(writable?'':' Lock đang ở chế độ chỉ xem.');
      expires=Date.now()+180000;
      apply.disabled=!writable||!changes.length;
    } catch(e){reset();status.textContent=e.message;} finally{busy(false);}
  }
  excel.onclick=()=>preview('excel');
  apply.onclick=async()=>{
    if(!confirm('Ghi '+changes.length+' số tồn lên Lock từ '+(source==='excel'?'Excel':'tổng CRM')+'?'))return;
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
const button=document.getElementById('bn-lock-file');
button.onclick=()=>openLockStock(async (_path,method,body)=>{
  const response=await fetch(button.dataset.url,{method,credentials:'same-origin',redirect:'error',
    headers:{'Content-Type':'application/json','X-WP-Nonce':button.dataset.nonce},body:JSON.stringify(body)});
  const result=await response.json();
  if(!response.ok)throw Error(result.message||'Không thể cập nhật tồn Lock.');
  return result;
});
