const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
export async function renderSynctimeAttendance(host,{api,toast},month){
 const section=el('section');host.append(section);section.append(el('h3','Duyệt công SyncTime · từ 12/2026'));
 if(!month||month<'2026-12'){section.append(el('p','Luồng SyncTime chỉ áp dụng từ tháng 12/2026. Đổi tháng bảng lương để tiếp tục.'));return;}
 section.append(el('p','Nhập nhật ký không tự ghi công. Ghép đúng mã máy với nhân viên, kiểm tra lượt quẹt rồi duyệt từng ngày đã kết thúc. Không ghi đè ngày có công hoặc phiếu lương đã chốt.'));
 const buttons=el('div'),body=el('div');buttons.className='row-gap';section.append(buttons,body);
 const action=(text,fn)=>{const b=el('button',text);b.type='button';b.className='btn secondary';b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){toast(e.message,'err');}finally{b.disabled=false;}};return b;};
 buttons.append(action('Đọc gói đã nhận',async()=>{const r=await api('/hr/synctime-attendance/import','POST',{});toast(`Nhập ${r.inserted} lượt; bỏ qua ${r.beforeStart} lượt trước 12/2026; ${r.rejected} mục chưa đúng định dạng${r.conflicts?`; ${r.conflicts} lượt trùng mã nhưng khác nội dung (giữ bản cũ, cần đối chiếu SyncTime)`:''}.`);await load();}),action('Tải lại công đề xuất',load));
 async function load(){const d=await api('/hr/synctime-attendance?month='+encodeURIComponent(month));body.replaceChildren();if(!d.days.length){body.append(el('p','Chưa có lượt chuẩn hóa trong tháng. Bấm Đọc gói đã nhận để xử lý hộp nhận.'));return;}
 for(const day of d.days){const card=el('div');card.className='card';card.style.padding='12px';card.style.marginTop='10px';body.append(card);
 card.append(el('h4',`${day.date} · Công ty ${day.companyId} · Mã máy ${day.empCode} · ${day.memberName||'Chưa ghép nhân viên'}`));
 card.append(el('p',day.logs.map(l=>l.time.slice(11)+' ('+({0:'Vào',1:'Ra',4:'Vào tăng ca',5:'Ra tăng ca',255:'Chưa rõ vào/ra'}[l.state]||l.state)+')').join(' · ')));
 card.append(el('p',day.minutes===null?'Chưa đủ căn cứ tính giờ: cần đối chiếu ca/lượt vào ra.':`Cặp vào/ra hợp lệ: ${Math.round(day.minutes)} phút. Manager đối chiếu ca trước khi chọn số công.`));
 if(!day.memberId){const select=el('select');select.setAttribute('aria-label',`Nhân viên cho mã ${day.empCode}`);select.append(new Option('Chọn nhân viên CRM',''));for(const m of d.members)select.append(new Option(m.name,m.id));card.append(select,action('Ghép nhân viên',async()=>{if(!select.value)throw Error('Chọn nhân viên.');await api('/hr/synctime-attendance/mapping','PUT',{companyId:day.companyId,empCode:day.empCode,memberId:select.value});await load();}));continue;}
 if(day.locked||day.existing||day.manualDays!==null){card.append(el('p',day.locked?'Lương đã chốt — khóa duyệt.':day.existing?'Đã có công: '+day.existing.status+' — không ghi đè.':`Đang dùng tổng công nhập tay ${day.manualDays}. Chuyển về Tự động trong bảng lương trước.`));continue;}
 const select=el('select');select.setAttribute('aria-label',`Ngày công ${day.memberName} ${day.date}`);for(const [v,t]of [['','Chọn số công sau đối chiếu'],['present','Đủ công (1)'],['half','Nửa công (0,5)'],['absent','Không công (0)']])select.append(new Option(t,v));
 const reason=el('input');reason.placeholder='Căn cứ duyệt: ca làm / xác nhận lượt quẹt';reason.maxLength=500;reason.setAttribute('aria-label','Căn cứ duyệt');
 card.append(select,reason,action('Duyệt ngày công',async()=>{if(!select.value||!reason.value.trim())throw Error('Chọn công và nhập căn cứ duyệt.');await api('/hr/synctime-attendance/approve','POST',{month,companyId:day.companyId,empCode:day.empCode,date:day.date,version:day.version,status:select.value,reason:reason.value.trim()});toast('Đã duyệt công. Tải lại bảng lương để thấy kết quả.');await load();}));
 }}
 try{await load();}catch(e){toast(e.message,'err');}
}
