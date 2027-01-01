/**
 * Trang chủ dạng bảng điều khiển cho điện thoại (≤850px, khung app). Chỉ đọc các API đã có:
 * /approvals (qua approvalFeed dùng chung), /tasks/home (home.js đã tải), /deliveries của hôm nay, /receivables?status=overdue.
 * Không thêm API, không ghi dữ liệu. Desktop không gọi module này.
 */
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paths={file:'M7 3h7l5 5v13H7z M14 3v5h5',cart:'M4 5h3l2 11h10l2-8H8 M10 20h.01 M18 20h.01',cash:'M3 7h18v10H3z M12 12m-2 0a2 2 0 1 0 4 0 2 2 0 1 0-4 0',scan:'M4 8V5a1 1 0 0 1 1-1h3 M16 4h3a1 1 0 0 1 1 1v3 M20 16v3a1 1 0 0 1-1 1h-3 M8 20H5a1 1 0 0 1-1-1v-3 M4 12h16',
  work:'M9 11l3 3 8-8 M20 12v8H4V4h11',customers:'M8 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M2 21v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3 M17 5a3 3 0 0 1 0 6',care:'M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z',sell:'M4 5h3l2 11h10l2-8H8',
  download:'M12 4v11 M7 10l5 5 5-5 M5 20h14',chev:'m9 6 6 6-6 6',close:'M6 6l12 12 M18 6 6 18',link:'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1 M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1'};
const icon=(k,size=24)=>`<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path d="${paths[k]||paths.file}"/></svg>`;
const HINT_KEY='bn-install-hint';
const DELIVERY_STATUS={planned:['Chờ giao','wait'],in_transit:['Đang giao','info'],delivered:['Đã giao','ok'],failed:['Giao lỗi','bad']};

/** Số tiền gọn cho ô số liệu: 1,25 tr · 75,31 tỷ · 850.000 ₫. */
export function shortMoney(v) {
  const n=Math.round(Number(v)||0),abs=Math.abs(n),trim=x=>x.toLocaleString('vi-VN',{maximumFractionDigits:2});
  if(abs>=1e9)return trim(n/1e9)+' tỷ';
  if(abs>=1e6)return trim(n/1e6)+' tr';
  return n.toLocaleString('vi-VN')+' ₫';
}
/** Chỉ mở liên kết nội bộ dạng #/trang… ; còn lại về hộp Cần duyệt. */
export function safeHash(link,fallback='#/tasks/approvals') { return typeof link==='string'&&/^#\/[\w-]+(?:[/?][^\s"'<>]*)?$/.test(link)?link:fallback; }
/** Chuyến giao hôm nay: bỏ chuyến đã huỷ; chưa giao xếp trước, rồi theo khung giờ. */
export function todayDeliveries(rows,today) {
  const rank={in_transit:0,planned:1,failed:2,delivered:3};
  return (rows||[]).filter(d=>d&&d.plannedDate===today&&d.status!=='cancelled')
    .sort((a,b)=>(rank[a.status]??4)-(rank[b.status]??4)||String(a.timeSlot||'').localeCompare(String(b.timeSlot||''))||String(a.deliveryNo||'').localeCompare(String(b.deliveryNo||'')));
}
/** Tối đa 3 ô theo quyền: Chờ duyệt · Giao hôm nay · Nợ quá hạn; thiếu quyền thì bù bằng số việc của mình. */
export function dashTiles({approvals,deliveries,overdue,tasks,canApprove,canDeliveries,canReceivables,taskHref}) {
  const tiles=[];
  if(canApprove)tiles.push({key:'approvals',label:'Chờ duyệt',value:approvals==null?'—':Number(approvals).toLocaleString('vi-VN'),tone:'amber',href:'#/tasks/approvals'});
  if(canDeliveries)tiles.push({key:'deliveries',label:'Giao hôm nay',value:deliveries==null?'—':Number(deliveries).toLocaleString('vi-VN'),tone:'blue',href:'#/deliveries'});
  if(canReceivables)tiles.push({key:'overdue',label:'Nợ quá hạn',value:overdue==null?'—':shortMoney(overdue),tone:overdue>0?'red':'muted',href:'#/receivables'});
  const c=tasks?.counts;
  for(const [key,label,n,tone] of [['task-overdue','Việc quá hạn',c?.overdue,'red'],['task-today','Việc hôm nay',c?.today,'blue'],['task-open','Việc đang mở',c?.open,'ink']]){
    if(tiles.length>=3)break;
    tiles.push({key,label,value:n==null?'—':Number(n).toLocaleString('vi-VN'),tone:n>0?tone:'muted',href:taskHref(key.replace('task-','').replace('open','priority'))});
  }
  return tiles.slice(0,3);
}
const standalone=()=>globalThis.matchMedia?.('(display-mode: standalone)').matches||globalThis.navigator?.standalone===true;
let installPrompt=null;
globalThis.addEventListener?.('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;});

export function initHomeDash({api,identity,can,canApprove,approvals,tasks,quick,taskHref,openOverdue,today,user}) {
  let box=null,del=null,delError='',delAt=0,debt=null,debtError='',debtAt=0,owner='',seq=0;
  const fresh=(at,ttl)=>Date.now()-at<ttl;
  function scope(){const who=identity();if(who!==owner){owner=who;del=debt=null;delAt=debtAt=0;delError=debtError='';}return who;}
  function hintHidden(){try{return localStorage.getItem(HINT_KEY)==='hidden';}catch{return false;}}
  function section(title,more,body){return `<section class="home-dash-sec"><header><h2>${esc(title)}</h2>${more}</header><div class="home-dash-card">${body}</div></section>`;}
  function row({href,title,sub,pill,tone}){return `<a class="home-dash-row" href="${esc(href)}"><span class="home-dash-row-text"><b>${esc(title)}</b><small>${esc(sub)}</small></span>${pill?`<span class="home-dash-pill ${tone||''}">${esc(pill)}</span>`:''}<span class="home-dash-chev">${icon('chev',20)}</span></a>`;}
  function draw(){
    if(!box)return;scope();
    const a=approvals(),t=tasks(),u=user?.();
    const dayText=new Date((t?.today||today())+'T00:00:00+07:00').toLocaleDateString('vi-VN',{weekday:'long',day:'2-digit',month:'2-digit',year:'numeric',timeZone:'Asia/Ho_Chi_Minh'});
    const list=del?todayDeliveries(del,today()):null;
    const tiles=dashTiles({approvals:a?.counts?.total,deliveries:list?.length??null,overdue:debt,tasks:t,canApprove:canApprove(),canDeliveries:can('page.deliveries'),canReceivables:can('page.receivables'),taskHref});
    const items=quick();
    const html=[`<p class="home-dash-sub">${esc(dayText.charAt(0).toUpperCase()+dayText.slice(1))}${u?.name?` · Chào ${esc(u.name)}`:''}</p>`];
    if(!standalone()&&!hintHidden())html.push(`<div class="home-dash-install"><span class="home-dash-install-icon">${icon('download',22)}</span><span class="home-dash-install-text">Thêm CRM ra màn hình chính để mở như app.</span><button type="button" class="home-dash-install-how" data-dash-install>Cách thêm</button><button type="button" class="home-dash-install-close" data-dash-hint-close aria-label="Ẩn gợi ý thêm ra màn hình chính">${icon('close',18)}</button></div>`);
    if(tiles.length)html.push(`<div class="home-dash-tiles" style="--tiles:${tiles.length}">${tiles.map(x=>`<a class="home-dash-tile ${x.tone}" href="${esc(x.href)}" data-dash-tile="${esc(x.key)}"><b>${esc(x.value)}</b><span>${esc(x.label)}</span></a>`).join('')}</div>`);
    if(items.length)html.push(`<section class="home-dash-sec"><header><h2>Tạo nhanh</h2></header><div class="home-dash-quick">${items.map(q=>`<button type="button" data-dash-quick="${esc(q.key)}"><i>${icon(q.icon)}</i><span>${esc(q.label)}</span></button>`).join('')}</div></section>`);
    if(canApprove()){
      const rows=a?.items?.slice(0,3)||[];
      html.push(section('Cần duyệt','<a href="#/tasks/approvals">Xem tất cả</a>',a?(rows.length?rows.map(x=>row({href:safeHash(x.link),title:x.title,sub:[x.sub,x.amount!=null?shortMoney(x.amount):''].filter(Boolean).join(' · ')||x.by||'Chờ phê duyệt',pill:'Chờ duyệt',tone:'wait'})).join(''):'<p class="home-dash-empty">Không có hồ sơ đang chờ duyệt.</p>'):'<p class="home-dash-empty">Đang tải…</p>'));
    }
    if(can('page.deliveries')){
      const body=delError?`<p class="home-dash-empty error">${esc(delError)} <button type="button" class="link-btn" data-dash-retry>Thử lại</button></p>`:list?(list.length?list.slice(0,3).map(d=>{const [pill,tone]=DELIVERY_STATUS[d.status]||['',''];return row({href:'#/deliveries?deliveryId='+encodeURIComponent(d.id),title:[d.deliveryNo,d.customerName].filter(Boolean).join(' · '),sub:[d.timeSlot,d.carrier].filter(Boolean).join(' · ')||'Chưa có khung giờ',pill,tone});}).join('')+(list.length>3?`<a class="home-dash-more" href="#/deliveries">Xem cả ${list.length} chuyến</a>`:''):'<p class="home-dash-empty">Hôm nay không có chuyến giao.</p>'):'<p class="home-dash-empty">Đang tải…</p>';
      html.push(section('Giao hôm nay','<a href="#/deliveries">Lịch giao</a>',body));
    }
    box.innerHTML=html.join('');
  }
  async function loadDeliveries(force){
    if(!can('page.deliveries')||(!force&&del&&fresh(delAt,120000)))return;
    const who=scope(),v=seq,d=today();delError='';
    try{const r=await api('/deliveries?'+new URLSearchParams({from:d,to:d,sort:'date_asc'}));if(who!==owner||v!==seq)return;del=r.deliveries||[];delAt=Date.now();}
    catch(e){if(who!==owner||v!==seq)return;del=null;delError=e.message||'Chưa tải được lịch giao.';}
    draw();
  }
  async function loadDebt(force){
    if(!can('page.receivables')||(!force&&debt!=null&&fresh(debtAt,300000)))return;
    const who=scope(),v=seq;debtError='';
    try{const r=await api('/receivables?status=overdue');if(who!==owner||v!==seq)return;debt=Number(r.totals?.overdue)||0;debtAt=Date.now();}
    catch(e){if(who!==owner||v!==seq)return;debt=null;debtError=e.message||'';}
    draw();
  }
  function load(force=false){return Promise.allSettled([loadDeliveries(force),loadDebt(force)]);}
  function howTo(){
    if(installPrompt){const p=installPrompt;installPrompt=null;p.prompt();p.userChoice?.finally?.(()=>draw());return;}
    let dlg=document.getElementById('home-install-dialog');
    if(!dlg){dlg=document.createElement('dialog');dlg.id='home-install-dialog';dlg.className='home-install-dialog';dlg.setAttribute('aria-labelledby','home-install-title');
      dlg.innerHTML=`<h2 id="home-install-title">Thêm CRM ra màn hình chính</h2><p><b>iPhone (Safari):</b> bấm nút Chia sẻ, rồi chọn “Thêm vào MH chính”.</p><p><b>Android (Chrome):</b> bấm ⋮, rồi chọn “Thêm vào màn hình chính” hoặc “Cài đặt ứng dụng”.</p><p class="muted">Mở từ biểu tượng trên màn hình chính, CRM chạy toàn màn hình như app.</p><form method="dialog"><button class="btn primary" value="ok">Đã hiểu</button></form>`;
      document.body.append(dlg);}
    dlg.showModal();
  }
  function mount(el){box=el;seq++;draw();
    el.onclick=e=>{
      const b=e.target.closest('[data-dash-quick],[data-dash-install],[data-dash-hint-close],[data-dash-retry],[data-dash-tile="overdue"]');if(!b)return;
      if(b.dataset.dashQuick){quick().find(q=>q.key===b.dataset.dashQuick)?.run();}
      else if(b.hasAttribute('data-dash-install'))howTo();
      else if(b.hasAttribute('data-dash-hint-close')){try{localStorage.setItem(HINT_KEY,'hidden');}catch{}draw();}
      else if(b.hasAttribute('data-dash-retry'))loadDeliveries(true);
      else if(b.dataset.dashTile==='overdue'){e.preventDefault();openOverdue();}
    };
  }
  function close(){box=null;seq++;}
  return {mount,draw,load,close};
}
