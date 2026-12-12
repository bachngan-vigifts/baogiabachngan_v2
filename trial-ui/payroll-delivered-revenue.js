// Đối chiếu doanh số theo NGÀY GIAO THÀNH CÔNG với cách tính hiện hành (chỉ Manager).
// Số do máy chủ tính (src/app/delivered-revenue.ts). Bản này chạy song song, chưa áp vào phiếu lương.
// Manager chuyển được một lần ghi nhận sang tháng khác (bắt buộc lý do, huỷ được, giữ lịch sử).
const money=v=>v==null?'—':Math.round(Number(v)).toLocaleString('vi-VN')+' đ';
const KIND={delivery:'Giao thành công',counter:'Bán tại quầy',return:'Trả hàng',web:'Đơn web hoàn tất'};
const CHANNEL={crm:'CRM',pos:'POS',web:'Web'};
export async function openDeliveredRevenue({api,esc},month){
 const dlg=document.createElement('dialog');dlg.className='modal payroll-delivered-revenue';
 dlg.innerHTML=`<div class="modal-head"><h2>Đối chiếu DS theo ngày giao · ${esc(month)}</h2><button class="icon-btn" type="button" data-close aria-label="Đóng">×</button></div><div class="modal-body"><p data-status>Đang tải…</p><div data-body hidden></div></div>`;
 document.body.append(dlg);dlg.showModal();dlg.querySelector('[data-close]').onclick=()=>dlg.close();dlg.addEventListener('close',()=>dlg.remove());
 const status=dlg.querySelector('[data-status]'),body=dlg.querySelector('[data-body]');
 let d;
 const load=async()=>{
  try{d=await api('/hr/delivered-revenue/'+month);}catch(ex){status.textContent=ex.message;body.hidden=true;return;}
  if(!dlg.isConnected)return;
  if(!d.active){status.textContent=d.fromMonth?`Cách tính theo ngày giao bắt đầu từ tháng ${d.fromMonth}. Tháng này vẫn theo cách cũ.`:'Chưa bật tính DS theo ngày giao (Thiết lập lương → Doanh số theo ngày giao).';body.hidden=true;return;}
  status.innerHTML=`Chỉ để đối chiếu, <b>chưa áp vào phiếu lương</b>. Đơn có ngày đơn từ tháng ${esc(d.fromMonth)}: ghi nhận vào tháng giao thành công (giờ Việt Nam), đơn web ghi nhận ngày hoàn tất, trừ hàng trả vào tháng duyệt phiếu trả. Sale Admin giữ cách cũ. Manager có thể chuyển một lần ghi nhận sang tháng khác (có lý do).`;
  render();body.hidden=false;
 };
 const store=(label,s)=>`<tr><td class="first">${esc(label)}</td><td class="right num">${money(s.old)}</td><td class="right num">${money(s.crm)}</td><td class="right num">${money(s.pos)}</td><td class="right num">${money(s.web)}</td><td class="right num strong">${money(s.delivered)}</td></tr>`;
 const eventRow=(e,i)=>`<tr><td class="first">${esc(e.date)}${e.override?`<br><small class="muted">Thực tế ${esc(e.originalDate)} · chuyển tháng: ${esc(e.override.reason)}</small>`:''}${e.estimated?'<br><small class="muted">Ngày ước tính</small>':e.dateSource==='ghn-callback'?'<br><small class="muted">GHN xác nhận ngày giao</small>':''}</td>
  <td>${esc(e.orderNo)} <small class="muted">${CHANNEL[e.channel]||esc(e.channel)}</small></td><td>${esc(KIND[e.kind]||e.kind)}</td><td class="right num">${money(e.amount)}</td>
  <td class="right">${e.override?'':`<button class="btn ghost small" type="button" data-move="${i}">Chuyển tháng</button>`}</td></tr>`;
 const overrideRow=o=>`<tr><td class="first">${esc(o.orderNo)} <small class="muted">${esc(KIND[o.kind]||o.kind)}</small></td><td>${esc(o.originalDate)} → ${esc(o.targetMonth)}</td><td>${esc(o.reason)}<br><small class="muted">${esc(o.createdByName)} · ${esc(String(o.createdAt).slice(0,16).replace('T',' '))}</small></td>
  <td>${o.voidedAt?`<small class="muted">Đã huỷ ${esc(String(o.voidedAt).slice(0,10))}: ${esc(o.voidReason)}</small>`:`<button class="btn ghost small" type="button" data-void="${esc(o.id)}">Huỷ chuyển</button>`}</td></tr>`;
 const render=()=>{
  body.innerHTML=`
  ${d.stores?`<h3>Cửa hàng</h3><div class="table-wrap"><table class="data-table"><thead><tr><th>Cửa hàng</th><th class="right">Cách cũ</th><th class="right">CRM (giao)</th><th class="right">POS (giao)</th><th class="right">Web (hoàn tất)</th><th class="right">Theo ngày giao</th></tr></thead><tbody>${store('ML (Bách Ngân)',d.stores.bn)}${store('Lock',d.stores.lock)}</tbody></table></div><p class="muted">Cách cũ chưa gồm đơn web. Giá trị web là tiền hàng chưa VAT, không gồm phí ship.</p>`:'<p class="muted">Chưa cấu hình nguồn CRM + POS của cửa hàng.</p>'}
  <h3>Sale (người phụ trách đơn CRM)</h3>
  ${d.members.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>Nhân viên</th><th class="right">Cách cũ</th><th class="right">Theo ngày giao</th><th class="right">Đã duyệt, chờ giao</th></tr></thead><tbody>${d.members.map(m=>`<tr><td class="first">${esc(m.name)}${m.issues||m.oldIssues?` <small class="muted">· ${m.issues+m.oldIssues} đơn chưa đối chiếu hoa hồng</small>`:''}</td><td class="right num">${money(m.old)}</td><td class="right num strong">${money(m.delivered)}</td><td class="right num">${money(m.pending)}</td></tr>`).join('')}</tbody></table></div>`:'<p class="muted">Chưa có doanh số trong tháng.</p>'}
  ${d.issues.length?`<h3>Cần kiểm tra</h3><ul>${d.issues.map(i=>`<li>${esc(i.orderNo)}: ${esc(i.reason)}</li>`).join('')}</ul>`:''}
  ${d.overrides?.length?`<h3>Chuyển tháng (đến hoặc đi khỏi tháng này)</h3><div class="table-wrap"><table class="data-table"><thead><tr><th>Đơn</th><th>Ngày thực tế → tháng tính</th><th>Lý do</th><th></th></tr></thead><tbody>${d.overrides.map(overrideRow).join('')}</tbody></table></div>`:''}
  <form data-move-form hidden class="form-grid"><p data-move-label></p>
   <label>Tính vào tháng<input type="month" name="target" required></label>
   <label>Lý do<textarea name="reason" maxlength="500" rows="2" required></textarea></label>
   <p class="error" data-move-error hidden></p>
   <div class="actions"><button class="btn" type="submit">Lưu</button><button class="btn ghost" type="button" data-move-cancel>Bỏ qua</button></div></form>
  <details><summary>Chi tiết ${d.events.length}${d.eventsTruncated?'+':''} lần ghi nhận</summary><div class="table-wrap"><table class="data-table"><thead><tr><th>Ngày tính</th><th>Đơn</th><th>Loại</th><th class="right">Giá trị</th><th></th></tr></thead><tbody>${d.events.map(eventRow).join('')}</tbody></table></div>${d.eventsTruncated?'<p class="muted">Chỉ hiện 1.000 dòng đầu.</p>':''}</details>`;
  const form=body.querySelector('[data-move-form]'),err=body.querySelector('[data-move-error]');let picked=null;
  body.querySelectorAll('[data-move]').forEach(b=>b.onclick=()=>{
   picked=d.events[Number(b.dataset.move)];form.hidden=false;err.hidden=true;form.reset();
   body.querySelector('[data-move-label]').textContent=`Chuyển ${picked.orderNo} (${KIND[picked.kind]||picked.kind}, ${money(picked.amount)}, ngày ${picked.originalDate}) sang tháng khác`;
   form.scrollIntoView({block:'nearest'});form.elements.target.focus();
  });
  body.querySelector('[data-move-cancel]').onclick=()=>{form.hidden=true;picked=null;};
  form.onsubmit=async ev=>{ev.preventDefault();if(!picked)return;
   const btn=form.querySelector('[type=submit]');btn.disabled=true;
   try{await api('/hr/delivered-revenue/overrides','POST',{month,kind:picked.kind,refId:picked.refId,targetMonth:form.elements.target.value,reason:form.elements.reason.value});await load();}
   catch(ex){err.textContent=ex.message;err.hidden=false;btn.disabled=false;}
  };
  body.querySelectorAll('[data-void]').forEach(b=>b.onclick=async()=>{
   const reason=prompt('Lý do huỷ lần chuyển tháng này?');if(!reason||!reason.trim())return;
   b.disabled=true;
   try{await api('/hr/delivered-revenue/overrides/'+encodeURIComponent(b.dataset.void)+'/void','POST',{reason});await load();}
   catch(ex){alert(ex.message);b.disabled=false;}
  });
 };
 await load();
}
