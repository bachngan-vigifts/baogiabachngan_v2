/** Manager: tách một kho thành hai theo thương hiệu (API src/app/warehouse-split.ts). Xem trước → xác nhận; DOM dựng bằng textContent. */
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=String(text);return n;};
const num=v=>Number(v||0).toLocaleString('vi-VN',{maximumFractionDigits:3});
export async function openWarehouseSplit({api,toast,confirmBox},onDone){
 const dlg=el('dialog','modal pr-params');const form=el('form');dlg.append(form);
 form.innerHTML=`<div class="modal-head"><h2>Tách kho theo thương hiệu</h2><button type="button" class="icon-btn" data-close aria-label="Đóng">×</button></div>
 <div class="modal-body form-grid"><p class="muted">Chuyển toàn bộ tồn dương của một thương hiệu sang kho mới, đổi tên kho cũ và gán quầy đã chọn sang kho mới. Hai kho giữ chung tên kho Sapo cũ. Làm cuối ngày, khi quầy chuyển đã đóng ca.</p>
 <label>Kho cần tách<select name="sourceId" required></select></label><label>Thương hiệu chuyển sang kho mới<select name="brand" required></select></label>
 <label>Quầy dùng kho mới<select name="registerId" required></select></label>
 <label>Tên kho mới<input name="newName" required minlength="2" maxlength="120" value="CH LOCK"></label><label>Đổi tên kho hiện tại thành<input name="sourceName" required minlength="2" maxlength="120" value="CH MINH LONG"></label>
 <div data-result aria-live="polite"></div></div>
 <div class="modal-foot"><button type="button" class="btn secondary" data-close>Đóng</button><button type="button" class="btn secondary" data-preview>Xem trước</button><button type="submit" class="btn primary" disabled>Xác nhận tách kho</button></div>`;
 const f=form.elements,result=form.querySelector('[data-result]'),submit=form.querySelector('[type=submit]');let opts,preview=null;
 const fill=(select,items,label,value)=>{select.replaceChildren(...items.map(i=>{const o=el('option','',label(i));o.value=value(i);return o;}));};
 const load=async()=>{opts=await api('/inventory/warehouse-split/options'+(f.sourceId.value?'?sourceId='+encodeURIComponent(f.sourceId.value):''));
  if(!f.sourceId.options.length){fill(f.sourceId,opts.warehouses,w=>w.name,w=>w.id);const both=opts.warehouses.find(w=>/lock/i.test(w.name)&&/minh long/i.test(w.name));if(both)f.sourceId.value=both.id;return load();}
  fill(f.brand,opts.brands,b=>`${b.brand} (${num(b.skus)} mã)`,b=>b.brand);const lock=opts.brands.find(b=>/^lock$/i.test(b.brand.trim()));if(lock)f.brand.value=lock.brand;
  const regs=opts.registers.filter(r=>r.warehouseId===f.sourceId.value);fill(f.registerId,regs,r=>r.name,r=>r.id);const reg=regs.find(r=>/lock/i.test(r.name));if(reg)f.registerId.value=reg.id;
  reset();};
 const reset=()=>{preview=null;submit.disabled=true;result.replaceChildren();};
 const body=()=>({sourceId:f.sourceId.value,brand:f.brand.value,registerId:f.registerId.value,newName:f.newName.value.trim(),sourceName:f.sourceName.value.trim()});
 const show=p=>{const box=el('div');
  box.append(el('p','',`Chuyển ${num(p.skuCount)} mã, ${num(p.quantity)} sản phẩm thương hiệu ${p.brand} từ "${p.source.name}" sang kho mới "${p.newName}". Kho cũ đổi tên thành "${p.sourceName}". Quầy "${p.register?.name||'—'}" dùng kho mới${p.stayingRegisters.length?`; quầy giữ kho cũ: ${p.stayingRegisters.join(', ')}`:''}. Tên kho Sapo của cả hai: "${p.source.sapoLocation}".`));
  for(const b of p.blockers)box.append(el('p','error',b));for(const w of p.warnings)box.append(el('p','pur-late',w));
  const d=el('details');d.append(el('summary','',`Danh sách mã chuyển (${num(p.lines.length)})`));const t=el('table','data-table');const tb=el('tbody');
  for(const l of p.lines.slice(0,300)){const tr=el('tr');tr.append(el('td','',l.sku),el('td','',l.name),el('td','num',num(l.qty)));tb.append(tr);}t.append(tb);const w=el('div','table-wrap');w.append(t);d.append(w);
  if(p.lines.length>300)d.append(el('p','muted small',`… và ${num(p.lines.length-300)} mã khác.`));box.append(d);result.replaceChildren(box);};
 form.querySelector('[data-preview]').addEventListener('click',async()=>{if(!form.reportValidity())return;reset();result.textContent='Đang tính…';
  try{preview=await api('/inventory/warehouse-split/preview','POST',body());show(preview);submit.disabled=preview.blockers.length>0;}catch(e){result.replaceChildren(el('p','error',e.message));}});
 f.sourceId.addEventListener('change',()=>load().catch(e=>toast(e.message,'err')));for(const k of ['brand','registerId','newName','sourceName'])f[k].addEventListener('input',reset);
 form.addEventListener('submit',async e=>{e.preventDefault();if(!preview||preview.blockers.length)return;
  if(!await confirmBox(`Tách ${num(preview.skuCount)} mã ${preview.brand} sang "${preview.newName}" và gán quầy "${preview.register?.name}". Thao tác ghi sổ kho, không tự hoàn tác. Tiếp tục?`,{title:'Xác nhận tách kho',ok:'Tách kho'}))return;
  submit.disabled=true;try{const r=await api('/inventory/warehouse-split','POST',{...body(),expected:preview.hash});toast(`Đã tách kho: ${num(r.skuCount)} mã sang ${preview.newName} (${r.refNo}).`);dlg.close();onDone?.();}
  catch(ex){result.prepend(el('p','error',ex.message));submit.disabled=false;}});
 dlg.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',()=>dlg.close()));dlg.addEventListener('close',()=>dlg.remove());
 document.body.append(dlg);dlg.showModal();
 try{await load();}catch(e){result.replaceChildren(el('p','error',e.message));}
}
