// Đối chiếu doanh số theo NGÀY GIAO THÀNH CÔNG với cách tính hiện hành (chỉ đọc, chỉ Manager).
// Số do máy chủ tính (src/app/delivered-revenue.ts). Bản này chạy song song, chưa áp vào phiếu lương.
const money=v=>v==null?'—':Math.round(Number(v)).toLocaleString('vi-VN')+' đ';
const KIND={delivery:'Giao thành công',counter:'Bán tại quầy',return:'Trả hàng'};
export async function openDeliveredRevenue({api,esc},month){
 const dlg=document.createElement('dialog');dlg.className='modal payroll-delivered-revenue';
 dlg.innerHTML=`<div class="modal-head"><h2>Đối chiếu DS theo ngày giao · ${esc(month)}</h2><button class="icon-btn" type="button" data-close aria-label="Đóng">×</button></div><div class="modal-body"><p data-status>Đang tải…</p><div data-body hidden></div></div>`;
 document.body.append(dlg);dlg.showModal();dlg.querySelector('[data-close]').onclick=()=>dlg.close();dlg.addEventListener('close',()=>dlg.remove());
 const status=dlg.querySelector('[data-status]'),body=dlg.querySelector('[data-body]');
 let d;try{d=await api('/hr/delivered-revenue/'+month);}catch(ex){status.textContent=ex.message;return;}
 if(!dlg.isConnected)return;
 if(!d.active){status.textContent=d.fromMonth?`Cách tính theo ngày giao bắt đầu từ tháng ${d.fromMonth}. Tháng này vẫn theo cách cũ.`:'Chưa bật tính DS theo ngày giao (Thiết lập lương → Doanh số theo ngày giao).';return;}
 status.innerHTML=`Chỉ để đối chiếu, <b>chưa áp vào phiếu lương</b>. Đơn có ngày đơn từ tháng ${esc(d.fromMonth)}: ghi nhận vào tháng giao thành công (giờ Việt Nam), trừ hàng trả vào tháng duyệt phiếu trả. Sale Admin giữ cách cũ. Đơn web chưa có ngày giao thành công nên chưa tính.`;
 const store=(label,s)=>`<tr><td class="first">${esc(label)}</td><td class="right num">${money(s.old)}</td><td class="right num">${money(s.crm)}</td><td class="right num">${money(s.pos)}</td><td class="right num strong">${money(s.delivered)}</td></tr>`;
 body.innerHTML=`
  ${d.stores?`<h3>Cửa hàng</h3><div class="table-wrap"><table class="data-table"><thead><tr><th>Cửa hàng</th><th class="right">Cách cũ</th><th class="right">CRM (giao)</th><th class="right">POS (giao)</th><th class="right">Theo ngày giao</th></tr></thead><tbody>${store('ML (Bách Ngân)',d.stores.bn)}${store('Lock',d.stores.lock)}</tbody></table></div>`:'<p class="muted">Chưa cấu hình nguồn CRM + POS của cửa hàng.</p>'}
  <h3>Sale (người phụ trách đơn CRM)</h3>
  ${d.members.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>Nhân viên</th><th class="right">Cách cũ</th><th class="right">Theo ngày giao</th><th class="right">Đã duyệt, chờ giao</th></tr></thead><tbody>${d.members.map(m=>`<tr><td class="first">${esc(m.name)}${m.issues||m.oldIssues?` <small class="muted">· ${m.issues+m.oldIssues} đơn chưa đối chiếu hoa hồng</small>`:''}</td><td class="right num">${money(m.old)}</td><td class="right num strong">${money(m.delivered)}</td><td class="right num">${money(m.pending)}</td></tr>`).join('')}</tbody></table></div>`:'<p class="muted">Chưa có doanh số trong tháng.</p>'}
  ${d.issues.length?`<h3>Cần kiểm tra</h3><ul>${d.issues.map(i=>`<li>${esc(i.orderNo)}: ${esc(i.reason)}</li>`).join('')}</ul>`:''}
  <details><summary>Chi tiết ${d.events.length}${d.eventsTruncated?'+':''} lần ghi nhận</summary><div class="table-wrap"><table class="data-table"><thead><tr><th>Ngày</th><th>Đơn</th><th>Loại</th><th class="right">Giá trị</th></tr></thead><tbody>${d.events.map(e=>`<tr><td class="first">${esc(e.date)}</td><td>${esc(e.orderNo)} <small class="muted">${e.channel==='pos'?'POS':'CRM'}</small></td><td>${esc(KIND[e.kind]||e.kind)}</td><td class="right num">${money(e.amount)}</td></tr>`).join('')}</tbody></table></div>${d.eventsTruncated?'<p class="muted">Chỉ hiện 1.000 dòng đầu.</p>':''}</details>`;
 body.hidden=false;
}
