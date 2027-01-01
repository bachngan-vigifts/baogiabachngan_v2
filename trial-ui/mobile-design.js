/** UI-only layout coordinator. Original controls, form ownership and delegated listeners are retained. */
const make=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
const setText=(n,text)=>{if(n.textContent!==String(text))n.textContent=String(text);};
const visible=n=>n&&!n.closest('[hidden]')&&n.style.display!=='none';
const moneyPattern=/^\s*([\d.,\s]+)\s*(?:₫|đ)\s*$/;
export function compactKpi(text){
 const match=moneyPattern.exec(text);if(!match)return null;
 const amount=Number(match[1].replace(/[.,\s]/g,''));if(!Number.isSafeInteger(amount))return null;
 const scale=amount>=1e9?1e9:amount>=1e6?1e6:0;
 return scale?new Intl.NumberFormat('vi-VN',{maximumFractionDigits:2}).format(amount/scale)+(scale===1e9?' tỷ':' triệu'):null;
}
/** V0 footer order is shared by every role; callers supply only permission-visible links. */
export function orderedMobileNavKeys(keys) {
 const visible=[...new Set(keys)];
 const order=[
  // Bán hàng: Sản phẩm nằm ngay sau HĐKT.
  'pos','quotes','orders','contracts','products','product-custody','order-products','trips','assigned',
  // Tiền (gồm Công nợ).
  'cashbook','cash','sepay','accounting','receivables',
  // Khách hàng.
  'customers','care','stock-requests',
  // Công việc & tổng quan.
  'tasks','dashboard','flow','feedback','ai-chat',
  // Kho & giao nhận (gồm Lịch giao), gồm trang công việc riêng của Kho nếu được cấp quyền.
  'kho','deliveries','stock-lookup','transfers','stock-moves','inventory','stocktake','packing','receiving',
  // Mua hàng.
  'early-requests','purchases','suppliers',
  // Quản trị.
  'finance','profit','shift-reports','store-reports','weekly-reports','monthly-reports','staff','payroll','permissions',
 ];
 return [...order.filter(key=>visible.includes(key)),...visible.filter(key=>!order.includes(key))];
}
/**
 * BẢNG CẤU HÌNH DUY NHẤT route → nhóm điều hướng (menu chân trang điện thoại, bảng "Thêm", tô sáng).
 * primary: nhóm có ô riêng ở chân trang (tối đa 4 ô kể cả Trang chủ, ô thứ 5 là "Thêm"); nhóm còn lại nằm trong bảng "Thêm".
 * Thêm trang mới: thêm khoá vào đúng nhóm ở đây (và màu nhóm trong mobile-design.css).
 */
export const MOBILE_NAV_GROUPS=[
 {key:'sell',label:'Bán hàng',primary:true,keys:['pos','quotes','orders','contracts','products','product-custody','order-products','trips','assigned'],icon:'<path d="M4 19a2 2 0 1 0 4 0a2 2 0 1 0 -4 0" /><path d="M15 19a2 2 0 1 0 4 0a2 2 0 1 0 -4 0" /><path d="M17 17h-11v-14h-2" /><path d="M6 5l14 1l-1 7h-13" />'},
 {key:'money',label:'Tiền',primary:true,keys:['cashbook','cash','sepay','accounting','receivables'],icon:'<path d="M17 8v-3a1 1 0 0 0 -1 -1h-10a2 2 0 0 0 0 4h12a1 1 0 0 1 1 1v3m0 4v3a1 1 0 0 1 -1 1h-12a2 2 0 0 1 -2 -2v-12" /><path d="M20 12v4h-4a2 2 0 0 1 0 -4h4" />'},
 {key:'customers',label:'Khách hàng',short:'Khách',keys:['customers','care','stock-requests'],icon:'<path d="M10 13a2 2 0 1 0 4 0a2 2 0 0 0 -4 0" /><path d="M8 21v-1a2 2 0 0 1 2 -2h4a2 2 0 0 1 2 2v1" /><path d="M15 5a2 2 0 1 0 4 0a2 2 0 0 0 -4 0" /><path d="M17 10h2a2 2 0 0 1 2 2v1" /><path d="M5 5a2 2 0 1 0 4 0a2 2 0 0 0 -4 0" /><path d="M3 13v-1a2 2 0 0 1 2 -2h2" />'},
 {key:'work',label:'Công việc',keys:['tasks','dashboard','flow','feedback','ai-chat'],icon:'<path d="M3.5 5.5l1.5 1.5l2.5 -2.5" /><path d="M3.5 11.5l1.5 1.5l2.5 -2.5" /><path d="M3.5 17.5l1.5 1.5l2.5 -2.5" /><path d="M11 6l9 0" /><path d="M11 12l9 0" /><path d="M11 18l9 0" />'},
 {key:'stock',label:'Kho',primary:true,keys:['kho','deliveries','stock-lookup','transfers','stock-moves','inventory','stocktake','packing','receiving'],icon:'<path d="M12 3l8 4.5l0 9l-8 4.5l-8 -4.5l0 -9l8 -4.5" /><path d="M12 12l8 -4.5" /><path d="M12 12l0 9" /><path d="M12 12l-8 -4.5" /><path d="M16 5.25l-8 4.5" />'},
 {key:'buy',label:'Mua hàng',keys:['early-requests','purchases','suppliers'],icon:'<path d="M5 17a2 2 0 1 0 4 0a2 2 0 1 0 -4 0" /><path d="M15 17a2 2 0 1 0 4 0a2 2 0 1 0 -4 0" /><path d="M5 17h-2v-11a1 1 0 0 1 1 -1h9v12m-4 0h6m4 0h2v-6h-8m0 -5h5l3 5" />'},
 {key:'admin',label:'Quản trị',keys:['finance','profit','shift-reports','store-reports','weekly-reports','monthly-reports','staff','payroll','permissions'],icon:'<path d="M11.46 20.846a12 12 0 0 1 -7.96 -14.846a12 12 0 0 0 8.5 -3a12 12 0 0 0 8.5 3a12 12 0 0 1 -.09 7.06" /><path d="M15 19l2 2l4 -4" />'},
];
/** Nhóm có ít nhất một trang được phép (theo thứ tự `orderedMobileNavKeys`); trang lạ (mới thêm) vào nhóm "Khác". */
export function groupMobileNav(keys){
 const ordered=orderedMobileNavKeys(keys),known=new Set(MOBILE_NAV_GROUPS.flatMap(g=>g.keys));
 const groups=MOBILE_NAV_GROUPS.map(g=>({key:g.key,label:g.label,short:g.short||g.label,icon:g.icon,items:ordered.filter(k=>g.keys.includes(k))}));
 const other=ordered.filter(k=>!known.has(k));
 if(other.length)groups.push({key:'other',label:'Khác',short:'Khác',icon:'<path d="M4 5a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4" /><path d="M14 5a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4" /><path d="M4 15a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4" /><path d="M14 15a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4" />',items:other});
 return groups.filter(g=>g.items.length);
}
/** Ô cố định của chân trang: Trang chủ → Bán hàng → Kho → Tiền (thứ tự không đổi theo quyền), ô cuối "Thêm". */
export const MOBILE_FOOTER_ORDER=['home','sell','stock','money'];
const HOME_ICON='<path d="M5 12l-2 0l9 -9l9 9l-2 0" /><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-7" /><path d="M9 21v-6a2 2 0 0 1 2 -2h2a2 2 0 0 1 2 2v6" />';
const MORE_ICON='<path d="M4 6l16 0" /><path d="M4 12l16 0" /><path d="M4 18l16 0" />';
/** Route (#/trang/mã…) → khoá trang dùng để tô sáng; dùng chung cho thanh bên và chân trang. */
export function navKeyForRoute(page,id){
 if(page==='packing'&&id)return 'tasks'; // phiếu đóng gói mở từ Công việc
 if(page==='members')return 'staff';
 return page||'home';
}
export function navKeyForHash(hash){const [path]=String(hash||'').replace(/^#\/?/,'').split('?');const [page,id]=path.split('/');return navKeyForRoute(page,id);}
/** Chân trang đúng 5 ô khi đủ quyền: ô chính theo MOBILE_FOOTER_ORDER (nhóm không có quyền thì bỏ, không để trống) + "Thêm" chứa các nhóm còn lại. */
export function mobileFooter(keys,{home=true}={}){
 const groups=groupMobileNav(keys),byKey=new Map(groups.map(g=>[g.key,g]));
 const primaryKeys=new Set(MOBILE_NAV_GROUPS.filter(g=>g.primary).map(g=>g.key));
 const slots=[];
 for(const key of MOBILE_FOOTER_ORDER){
  if(key==='home'){if(home)slots.push({key:'home',label:'Trang chủ',short:'Trang chủ',icon:HOME_ICON,items:['home']});continue;}
  const g=byKey.get(key);if(g)slots.push(g);
 }
 const more=groups.filter(g=>!primaryKeys.has(g.key));
 if(more.length)slots.push({key:'more',label:'Thêm',short:'Thêm',icon:MORE_ICON,items:more.flatMap(g=>g.items),sections:more});
 return slots;
}
/** Ô được tô sáng cho khoá trang hiện tại (luôn tính từ route, không giữ trạng thái trang trước). */
export function footerSlotFor(slots,key){return slots.find(s=>s.items.includes(key))?.key||'';}
/** Màn có được nhớ cho ô chân trang không: 'keep' (nhớ), 'skip' (không nhớ: form tạo/sửa, màn có nháp), 'forget' (báo không tìm thấy / không có quyền). */
export function slotMemory(hash,{viewId='',formMode=false,text=''}={}){
 const h=String(hash||'');
 if(!/^#\//.test(h))return 'skip';
 // Chỉ màn chi tiết (#/trang/mã…) mới bị xoá khỏi bộ nhớ khi báo không tìm thấy / không có quyền; danh sách lọc không ra vẫn nhớ.
 if(/^#\/[^/?]+\/[^?]+/.test(h)&&/không tìm thấy|không có quyền|chưa được cấp quyền/i.test(String(text)))return 'forget';
 if(formMode||viewId==='view-editor'||/\/(new|edit)(?:[/?]|$)|[?&](draft|tmp|temp)=/i.test(h))return 'skip';
 return 'keep';
}
export function installMobileDesign(profiles){
 const media=matchMedia('(max-width: 850px)');
 const filters=new Map(),cardRows=new WeakSet();let frame=0,navSignature='';
 const nav=make('nav','crm-mobile-nav');nav.setAttribute('aria-label','Điều hướng điện thoại');
 document.body.append(nav);
 // Chiều cao thật của menu chân trang (gồm vùng an toàn iPhone; 0 khi ẩn) → --nav-h: thanh Lưu, nút nổi, vùng cuộn nằm ngay trên menu, không bị che.
 if('ResizeObserver'in window)new ResizeObserver(()=>document.documentElement.style.setProperty('--nav-h',nav.offsetHeight+'px')).observe(nav);
 // Contract detail uses the same permanent full-page view as an order at every viewport.
 function contractControls(){
  const order=document.querySelector('#view-order'),detail=/^#\/contracts\/[^?]+/.test(location.hash);
  order?.classList.toggle('crm-mobile-contract',media.matches&&detail);
  if(!detail)return;
  const mainAction=order?.querySelector('[data-contract-docs]');
  if(mainAction&&!mainAction.hasAttribute('data-mobile-primary'))mainAction.dataset.mobilePrimary='';
  for(const b of order?.querySelectorAll('[data-pack-print-for],[data-ship-print-for],#order-history')||[])if(!b.hasAttribute('data-mobile-inline'))b.dataset.mobileInline='';
 }
 // Same permission-filtered entries as the sidebar, gathered into one footer button per function group.
 const navLabels={pos:'Bán hàng nhanh',quotes:'Báo giá',orders:'Đơn hàng',contracts:'HĐKT',receivables:'Công nợ','shift-reports':'Báo cáo ca'};
 const svgNs='http://www.w3.org/2000/svg';
 const groupIcon=markup=>{const svg=document.createElementNS(svgNs,'svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.innerHTML=markup;return svg;}; // biểu tượng Tabler (MIT), cùng bộ với thanh bên
 const sheet=make('dialog','crm-sheet crm-nav-sheet');sheet.setAttribute('aria-labelledby','crm-nav-sheet-title');
 const sheetHead=make('header','crm-sheet-head'),sheetTitle=make('h2','',''),sheetClose=make('button','icon-btn','×'),sheetList=make('div','crm-nav-sheet-list');
 sheetTitle.id='crm-nav-sheet-title';sheetClose.type='button';sheetClose.setAttribute('aria-label','Đóng');sheetHead.append(sheetTitle,sheetClose);sheet.append(sheetHead,sheetList);document.body.append(sheet);
 sheetClose.onclick=()=>sheet.close();
 // Bấm nền → đóng. Chọn trang → đóng bảng trước, chờ mục history của bảng được gỡ (dialog-history lùi 1 bước) rồi mới đổi trang,
 // để Back / Forward sau đó đi đúng từng màn (không dừng ở mục history thừa của bảng đã đóng).
 sheet.addEventListener('click',e=>{
  if(e.target===sheet){sheet.close();return;}
  const a=e.target.closest('a[href^="#/"]');if(!a)return;
  const href=a.getAttribute('href');if(href===location.hash){e.preventDefault();sheet.close();return;}
  e.preventDefault();let done=false;const go=()=>{if(done)return;done=true;window.removeEventListener('popstate',go);location.hash=href;};
  window.addEventListener('popstate',go);setTimeout(go,400);sheet.close();
 });
 let navSources=new Map();
 const navLabel=(k,a)=>navLabels[k]||a.querySelector('span:last-of-type')?.textContent||a.textContent.trim();
 const navIcon=a=>{const icon=a.querySelector('svg');if(icon)return icon.cloneNode(true);const symbol=make('span','crm-nav-symbol',a.querySelector('span')?.textContent||'▣');symbol.setAttribute('aria-hidden','true');return symbol;};
 function navTarget(k,source,footer=false){
  const a=make('a');
  a.append(footer?make('span','crm-nav-label',navLabel(k,source)):document.createTextNode(navLabel(k,source)));
  a.dataset.mobileNav=k;a.prepend(navIcon(source));a.href=source.getAttribute('href');
  return a;
 }
 let footerSlots=[];
 const navLink=(k,cur)=>{const a=navTarget(k,navSources.get(k));if(k===cur)a.setAttribute('aria-current','page');return a;};
 function openGroup(g){
  const key=navKeyForHash(location.hash);
  setText(sheetTitle,g.label);sheet.dataset.group=g.key;sheetList.replaceChildren();
  const resume=continueLink(g);if(resume)sheetList.append(resume);
  if(g.sections){
   // "Thêm": các nhóm không có ô riêng, mỗi nhóm một mục có tiêu đề.
   for(const section of g.sections){
    const head=make('h3','crm-nav-sheet-section',section.label);head.dataset.mobileNavGroup=section.key;sheetList.append(head);
    for(const k of section.items){const a=navLink(k,key);a.dataset.mobileNavGroup=section.key;sheetList.append(a);}
   }
  }else for(const k of g.items)sheetList.append(navLink(k,key));
  if(!sheet.open)sheet.showModal();
 }
 const navBadge=(slot,sources)=>slot.key==='home'?0:slot.items.reduce((n,k)=>{const b=sources.get(k)?.querySelector('.badge:not(#nav-quote-count)'); /* số tổng báo giá không phải việc mới */const v=b&&!b.hidden&&/^\d+$/.test(b.textContent.trim())?Number(b.textContent.trim()):0;return n+v;},0);
 // Mỗi ô chân trang nhớ màn cuối đã xem trong phiên (sessionStorage). Ô Bán hàng / Kho / Tiền vào thẳng màn đã nhớ;
 // bảng chọn trang ("Thêm") có dòng "Tiếp tục: <tiêu đề màn>" ở đầu. Không nhớ form tạo/sửa, màn có nháp,
 // và xoá màn đã nhớ nếu mở ra báo không tìm thấy hoặc không có quyền.
 const slotKey=slot=>'crm-nav-last:'+slot;
 const readSlot=slot=>{try{return JSON.parse(sessionStorage.getItem(slotKey(slot))||'null');}catch{return null;}};
 // Xét một lần mỗi lần đổi route (sau khi màn vẽ xong), không xét lại ở mỗi lần DOM đổi.
 let rememberTimer=0,rememberedHash='';
 function scheduleRemember(slot){if(!slot||!media.matches||location.hash===rememberedHash)return;rememberedHash=location.hash;clearTimeout(rememberTimer);const hash=location.hash;rememberTimer=setTimeout(()=>rememberSlotRoute(slot,hash),700);}
 function rememberSlotRoute(slot,hash){
  if(location.hash!==hash)return;
  const view=[...document.querySelectorAll('main > .view')].find(v=>!v.hidden);
  const verdict=slotMemory(location.hash,{viewId:view?.id||'',formMode:document.body.classList.contains('crm-form-mode'),text:visibleNotices(view)});
  try{
   if(verdict==='forget'){if(readSlot(slot)?.hash===location.hash)sessionStorage.removeItem(slotKey(slot));return;}
   if(verdict!=='keep')return;
   const title=(document.querySelector('#breadcrumb')?.textContent||view?.querySelector('h1,h2')?.textContent||'').replace(/\s+/g,' ').trim();
   sessionStorage.setItem(slotKey(slot),JSON.stringify({hash:location.hash,title}));
  }catch{}
 }
 // Chỉ đọc chữ của khối báo lỗi / trống / thông báo lỗi đang hiện (không đọc cả màn, không đọc chữ ẩn sẵn trong mẫu).
 function visibleNotices(view){return [...(view?.querySelectorAll('.empty,.error,.err,[role=alert],.alert')||[]),...document.querySelectorAll('#toasts .toast.err')].filter(n=>n.isConnected&&!n.closest('[hidden]')&&n.getClientRects().length).map(n=>n.textContent).join(' ').slice(0,600);}
 function continueLink(g){
  const last=readSlot(g.key);if(!last?.hash||last.hash===location.hash||!g.items.includes(navKeyForHash(last.hash)))return null;
  const a=make('a','crm-nav-continue','Tiếp tục: '+(last.title||'màn đang xem dở'));a.href=last.hash;a.dataset.mobileNavContinue=g.key;return a;
 }
 /** Đích của ô nhóm: màn đã nhớ của ô (nếu còn thuộc ô và được phép), không thì trang đầu nhóm. */
 function slotHref(g,sources){
  const last=readSlot(g.key);
  if(last?.hash&&g.items.includes(navKeyForHash(last.hash)))return last.hash;
  const first=sources.get(g.items[0]);return first?.getAttribute('href')||'#/'+g.items[0];
 }
 /** Bấm lại ô đang mở: đang ở chi tiết → về trang danh sách của nó; đang ở danh sách → cuộn lên đầu. */
 function slotTap(e,g,current){
  if(g.key!==current)return; // ô khác: đi theo href (màn đã nhớ hoặc trang đầu)
  e.preventDefault();
  const m=/^#\/([^/?]+)/.exec(location.hash||'');
  if(m&&!/^#\/[^/?]+(\?.*)?$/.test(location.hash)&&g.items.includes(m[1])){location.hash='#/'+m[1];return;}
  document.querySelector('#workspace > .main')?.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
 }
 function syncNav(){
  const sources=new Map();
  for(const a of document.querySelectorAll('.sidebar [data-nav]'))if(visible(a)&&!sources.has(a.dataset.nav))sources.set(a.dataset.nav,a);
  const homeLink=document.querySelector('.sidebar [data-home-link]');
  const slots=mobileFooter(sources.keys(),{home:visible(homeLink)});
  // Tô sáng luôn tính lại từ route hiện tại (kể cả Back/Forward, đổi hash, tải lại trang, POS).
  const key=navKeyForHash(location.hash),current=footerSlotFor(slots,key);
  scheduleRemember(current);
  const signature=JSON.stringify(slots.map(g=>[g.key,navBadge(g,sources),g.items.map(k=>{const a=k==='home'?homeLink:sources.get(k);return [k,a.getAttribute('href'),navLabel(k,a)];})]))+'|'+current+'|'+key+'|'+slots.map(g=>readSlot(g.key)?.hash||'').join(',');
  if(signature===navSignature)return;navSignature=signature;navSources=sources;footerSlots=slots;nav.replaceChildren();
  nav.style.setProperty('--crm-nav-count',String(Math.max(1,slots.length)));
  for(const g of slots){
   const one=g.key!=='home'&&!g.sections&&g.items.length===1;
   let b;
   if(g.key==='home'){b=make('a');b.href=homeLink.getAttribute('href');b.append(make('span','crm-nav-label',g.short));b.prepend(groupIcon(g.icon));}
   else if(one)b=navTarget(g.items[0],sources.get(g.items[0]),true);
   else if(g.sections){b=make('button');b.append(make('span','crm-nav-label',g.short));b.setAttribute('aria-label',g.label);b.type='button';b.setAttribute('aria-haspopup','dialog');b.prepend(groupIcon(g.icon));b.onclick=()=>openGroup(g);}
   // Ô nhóm (Bán hàng, Kho, Tiền): vào thẳng màn đã nhớ của ô hoặc trang đầu nhóm; trang con chọn ở dải tab đầu trang.
   else{b=make('a');b.append(make('span','crm-nav-label',g.short));b.setAttribute('aria-label',g.label);b.prepend(groupIcon(g.icon));b.href=slotHref(g,sources);b.onclick=e=>slotTap(e,g,current);}
   const count=navBadge(g,sources);if(count){const badge=make('b','crm-nav-badge',count>99?'99+':String(count));badge.setAttribute('aria-hidden','true');b.append(badge);b.setAttribute('aria-label',g.label+' · '+count+' việc mới');}
   b.dataset.mobileNavGroup=g.key;if(g.key===current)b.setAttribute('aria-current','page');nav.append(b);
  }
  // Bảng nhóm đang mở: cập nhật mục được chọn theo route mới.
  if(sheet.open){const g=slots.find(x=>x.key===sheet.dataset.group);if(g)openGroup(g);else sheet.close();}
 }
 function homeLinks(){for(const row of document.querySelectorAll('.crm-home-row'))row.remove();}
 function createFilter(root,profile){
  const source=root.querySelector(profile.filters);if(!source||filters.has(source)||!('showPopover'in HTMLElement.prototype)||!media.matches||root.contains(document.activeElement))return;
  const parts=[...source.children].filter(n=>!n.matches(profile.keep||'.search,.search-box')&&!n.matches('.crm-filter-sheet,.crm-filter-trigger'));
  if(profile.extraFilters)parts.push(...root.querySelectorAll(profile.extraFilters));if(!parts.length)return;
  const group=make('div','crm-filter-sheet'),head=make('header','crm-sheet-head'),title=make('h2','','Lọc '+profile.title),close=make('button','icon-btn','×');
  group.setAttribute('role','dialog');group.dataset.mobileActions='off';group.setAttribute('aria-label','Lọc '+profile.title);group.setAttribute('popover','auto');close.type='button';close.setAttribute('aria-label','Đóng bộ lọc');head.append(title,close);
  const body=make('div','crm-filter-fields'),hint=make('p','muted small','Lọc chi tiết chỉ áp dụng khi bấm Xem. Xoá lọc chưa thay đổi danh sách. Tìm kiếm và trạng thái ngoài bảng lọc áp dụng ngay.'),foot=make('footer','crm-filter-foot'),clear=make('button','btn secondary','Xoá lọc'),apply=make('button','btn primary','Xem kết quả');clear.type=apply.type='button';clear.setAttribute('data-mobile-navigation','');body.append(hint);foot.append(clear,apply);group.append(head,body,foot);
  const trigger=make('button','btn secondary crm-filter-trigger','Lọc');trigger.type='button';trigger.setAttribute('aria-expanded','false');trigger.setAttribute('aria-haspopup','dialog');trigger.setAttribute('aria-label','Lọc '+profile.title);
  const slots=new Map();for(const n of parts){const slot=document.createComment('filter position');n.before(slot);slots.set(n,slot);n.classList.add('crm-filter-collapsed');}
  (root.querySelector('.page-head,.cash-head,.dash-head')||source).append(trigger);source.append(group);
  const controls=()=>parts.flatMap(n=>[...(n.matches('input,select,textarea')?[n]:[]),...n.querySelectorAll('input,select,textarea')]);
  const chips=()=>parts.flatMap(n=>[...n.querySelectorAll('.chip,.task-seg button')]);
  const capture=()=>new Map([...controls(),...chips()].map(n=>[n,{value:n.value,checked:n.checked,active:n.classList.contains('active'),pressed:n.getAttribute('aria-pressed'),selected:n.getAttribute('aria-selected')}]));
  const restore=values=>{for(const [n,v]of values){if('value'in n)n.value=v.value;if('checked'in n)n.checked=v.checked;n.classList.toggle('active',v.active);for(const [attr,value]of [['aria-pressed',v.pressed],['aria-selected',v.selected]]){if(value===null)n.removeAttribute(attr);else n.setAttribute(attr,value);}}};
  const r={root,source,group,body,trigger,parts,slots,clear,apply,profile,controls,chips,capture,restore,snapshot:null,choices:new Map(),applying:false,applied:false};filters.set(source,r);
  trigger.onclick=()=>{r.snapshot=capture();r.choices.clear();r.applied=false;for(const n of parts){n.classList.remove('crm-filter-collapsed');body.append(n);}group.showPopover();trigger.setAttribute('aria-expanded','true');};
  close.onclick=()=>{if(r.snapshot)restore(r.snapshot);group.hidePopover();};
  group.addEventListener('toggle',e=>{trigger.setAttribute('aria-expanded',String(e.newState==='open'));if(e.newState==='closed'){if(!r.applied&&r.snapshot)restore(r.snapshot);for(const n of parts){const slot=slots.get(n);if(slot?.isConnected)slot.after(n);n.classList.toggle('crm-filter-collapsed',media.matches);}}});
  clear.onclick=()=>{for(const input of controls()){if(input.type==='checkbox'||input.type==='radio')input.checked=input.defaultChecked;else input.value=input.tagName==='SELECT'?(input.options[0]?.value||''):'';}for(const button of chips()){const first=button.parentElement.querySelector('.chip,button');button.classList.toggle('active',button===first);if(button.hasAttribute('aria-pressed'))button.setAttribute('aria-pressed',String(button===first));if(button===first)r.choices.set(button.parentElement,button);}setText(apply,'Xem kết quả');};
  apply.onclick=()=>{r.applying=true;r.applied=true;try{for(const input of controls()){const old=r.snapshot?.get(input);if(!old||input.value!==old.value||input.checked!==old.checked)input.dispatchEvent(new Event(input.type==='search'?'input':'change',{bubbles:true}));}for(const button of r.choices.values())button.click();}finally{r.applying=false;group.hidePopover();}};
 }
 function syncFilters(){
  for(const [source,r]of filters){
   if(!source.isConnected){r.trigger.remove();r.group.remove();filters.delete(source);continue;}
   const unavailable=!visible(source);if(r.trigger.hidden!==unavailable)r.trigger.hidden=unavailable;
   if(!media.matches){if(r.group.matches(':popover-open'))r.group.hidePopover();for(const n of r.parts){const slot=r.slots.get(n);if(slot?.isConnected&&n.parentElement===r.body)slot.after(n);n.classList.remove('crm-filter-collapsed');}}
   else if(!r.group.matches(':popover-open'))for(const n of r.parts)if(!n.classList.contains('crm-filter-collapsed'))n.classList.add('crm-filter-collapsed');
   const count=r.controls().filter(n=>!['button','submit','hidden'].includes(n.type)&&((n.type==='checkbox'||n.type==='radio')?n.checked!==n.defaultChecked:n.value!==(n.tagName==='SELECT'?(n.options[0]?.value||''):''))).length;
   setText(r.trigger,count?'Bộ lọc · '+count:'Bộ lọc');if(!r.group.matches(':popover-open')){const total=r.root.dataset.resultCount;setText(r.apply,total===undefined?'Xem kết quả':'Xem '+Number(total).toLocaleString('vi-VN')+' kết quả');}
   for(const button of r.chips())if(button.textContent.trim().startsWith('Tất cả'))button.classList.add('crm-filter-default');
  }
 }
 // Intercept original business listeners while editing a sheet; replay only on Apply.
 for(const type of ['input','change','click'])window.addEventListener(type,e=>{
  if(!media.matches)return;const r=[...filters.values()].find(r=>r.group.matches(':popover-open')&&r.body.contains(e.target));if(!r||r.applying)return;
  e.stopImmediatePropagation();setText(r.apply,'Xem kết quả');
  if(type==='click'){const button=e.target.closest('.chip,.task-seg button');if(button){e.preventDefault();for(const n of button.parentElement.querySelectorAll('.chip,button')){n.classList.toggle('active',n===button);if(n.hasAttribute('aria-pressed'))n.setAttribute('aria-pressed',String(n===button));}r.choices.set(button.parentElement,button);}}
 },true);
 function annotateCards(root,p){
  for(const row of root.querySelectorAll(p.rows||'tbody tr')){
   if(cardRows.has(row)||row.querySelector('.skeleton'))continue;
   const cells=[...row.children].filter(n=>n.tagName==='TD');if(cells.length<2||cells.some(n=>n.colSpan>1))continue;
   const layout=typeof p.card==='function'?p.card(cells):p.card;if(!layout)continue;
   row.classList.add('crm-list-card');
   cells.forEach(n=>n.classList.add('crm-card-extra'));
   for(const [kind,index]of Object.entries(layout)){const n=cells[index];if(n){n.classList.remove('crm-card-extra');n.classList.add('crm-card-'+kind);}}
   // Ô đã có vai trò trong thẻ (vd. nút "Xem đơn hàng" ở ô trạng thái báo giá) giữ chỗ của nó, không dồn vào cột thao tác.
   for(const action of cells.filter(n=>n.matches('.row-actions,.actions-cell')||(n.classList.contains('crm-card-extra')&&n.querySelector('button,a.btn')))){action.classList.remove('crm-card-extra');action.classList.add('crm-card-actions');}
   if(p.details){
    row.dataset.mobileCardDetails='';
    const headers=row.closest('table')?.tHead?.rows[0]?.cells||[];
    cells.forEach((cell,i)=>{if(!cell.dataset.label)cell.dataset.label=headers[i]?.textContent.trim()||'';});
    const extras=cells.filter(cell=>cell.classList.contains('crm-card-extra'));
    if(extras.length){const host=make('td','crm-card-details'),button=make('button','btn secondary small','Chi tiết');button.type='button';button.dataset.mobileInline='';button.setAttribute('aria-expanded','false');button.setAttribute('aria-label','Chi tiết '+(cells[layout.title]?.textContent.trim()||''));button.onclick=e=>{e.stopPropagation();const on=row.classList.toggle('crm-card-expanded');button.setAttribute('aria-expanded',String(on));};host.append(button);row.append(host);}
   }
   cardRows.add(row);
  }
 }
 function primaryControls(){
  const mark=n=>{if(n&&!n.hasAttribute('data-mobile-primary'))n.dataset.mobilePrimary='';};
  for(const el of document.querySelectorAll('.page-head .btn-add'))mark(el);
  for(const header of document.querySelectorAll('.page-head')){
   const primary=header.querySelector('.btn.primary:not(.mobile-action-trigger)');if(primary&&!/huỷ|hủy|xoá|xóa|đóng/i.test(primary.textContent))mark(primary);
  }
  for(const n of document.querySelectorAll('#orders-new,#contracts-new,#new-customer,#tasks-new,[data-care-new]'))if(!n.hasAttribute('data-mobile-create')){n.dataset.mobileCreate='';mark(n);}
  for(const foot of document.querySelectorAll('.modal-foot,.sup-drawer-foot,.sup-drawer-foot-sticky,.pos-form-actions,.cash-dialog-foot')){
   const buttons=[...foot.querySelectorAll('.btn.primary')].filter(visible);mark(buttons.at(-1));
   foot.querySelectorAll('[data-close],[data-x]').forEach(b=>{if(!b.hasAttribute('data-mobile-inline'))b.dataset.mobileInline='';});
  }
 }
 function kpis(){
  for(const n of document.querySelectorAll('.stats .stat strong')){
   if(n.dataset.kpiFull&&n.textContent===n.dataset.kpiCompact){if(!media.matches)setText(n,n.dataset.kpiFull);continue;}
   const text=n.textContent.trim(),compact=compactKpi(text);if(!compact)continue;
   n.dataset.kpiFull=text;n.dataset.kpiCompact=compact;n.title=text;if(media.matches)setText(n,compact);
  }
 }
 function quoteLines(){
  for(const row of document.querySelectorAll('#line-list tr[data-i]')){
   if(row.querySelector('[data-mobile-line-toggle]'))continue;
   const actions=row.querySelector('.line-actions,.col-act');if(!actions)continue;
   const b=make('button','btn secondary small','Chi tiết');b.type='button';b.dataset.mobileLineToggle='';b.dataset.mobileInline='';b.setAttribute('aria-expanded','false');
   b.onclick=()=>{const on=row.dataset.mobileExpanded!=='true';row.dataset.mobileExpanded=String(on);b.setAttribute('aria-expanded',String(on));};actions.prepend(b);
  }
 }
 function formLabels(){
  for(const n of document.querySelectorAll('input[required],select[required],textarea[required]')){if(n.type==='checkbox'||n.type==='radio')continue;// Ô tick "Tôi xác nhận…": dấu * đứng lẻ bên trái ô tick, nút xác nhận đã nói rõ còn thiếu gì.
   const label=n.closest('label');if(label&&!label.querySelector('.crm-required')&&!label.textContent.includes('*')){const star=make('span','crm-required',' *');star.setAttribute('aria-hidden','true');const caption=label.querySelector(':scope > span');if(caption)caption.append(star);else{const text=make('span');for(const child of [...label.childNodes]){if(child.nodeType!==Node.TEXT_NODE)break;text.append(child);}text.append(star);label.prepend(text);}}
  }
 }
 function taskModes(){
  for(const label of document.querySelectorAll('[data-mobile-task-modes]'))label.closest('label')?.remove();
 }
 function workflowPages(){
  if(!media.matches){document.body.classList.remove('crm-mobile-stock-readonly');return;}
  const readOnly=/^#\/(kho|stock-moves|stock-lookup|inventory|transfers|products|flow)(?:[/?]|$)/.test(location.hash);
  document.body.classList.toggle('crm-mobile-stock-readonly',readOnly);
  // Nút lọc/tab ("Chờ duyệt", "Đã duyệt"…) chỉ đổi danh sách đang xem, không ghi kho: không ẩn dù chữ có "duyệt".
  // Stocktake owns its exit guard: a target hash can change before the editor is allowed to close.
  // Trước đây trang kho trên điện thoại chỉ để xem (ẩn nút ghi kho). Nay điện thoại có đủ nút như PC – quyền vẫn kiểm ở máy chủ.
  for(const root of document.querySelectorAll('#view-deliveries,#view-packing,#view-receivables,#view-cashbook,#view-purchases,#view-receiving,#view-suppliers'))for(const row of root.querySelectorAll('tbody>tr')){
   if(row.closest('form,.pur-lines,.ff-table,.buy-list')||row.querySelector('input,select,textarea')||row.children.length<3||row.classList.contains('crm-list-card'))continue;
   row.classList.add('crm-simple-list-row');for(const [i,td]of [...row.children].entries()){if(i<3)td.classList.add('crm-simple-main');else if(!td.classList.contains('crm-simple-more'))td.classList.add('crm-simple-more');}
   if(!row.querySelector('[data-mobile-row-detail]')){const cell=row.lastElementChild,button=make('button','btn secondary small','Chi tiết');button.type='button';button.dataset.mobileRowDetail='';button.dataset.mobileInline='';button.setAttribute('aria-expanded','false');button.onclick=e=>{e.stopPropagation();const open=row.classList.toggle('crm-row-expanded');button.setAttribute('aria-expanded',String(open));};cell.classList.add('crm-simple-actions');cell.append(button);}
  }
  const dashboard=document.querySelector('#view-dashboard');if(dashboard&&!dashboard.querySelector('[data-mobile-dashboard-more]')){const button=make('button','btn secondary crm-dashboard-more','Xem thêm thống kê');button.type='button';button.dataset.mobileDashboardMore='';button.onclick=()=>{const open=dashboard.classList.toggle('crm-dashboard-expanded');button.textContent=open?'Thu gọn thống kê':'Xem thêm thống kê';};dashboard.querySelector('.dash-kpis')?.after(button);}
  for(const row of document.querySelectorAll('#customer-list tr')){const title=row.querySelector('.first a'),contact=row.querySelector('[data-label=\"Liên hệ\"]');if(title&&contact){const norm=n=>n.textContent.trim().replace(/\s+/g,' ').toLocaleLowerCase('vi-VN');contact.classList.toggle('crm-customer-duplicate-contact',norm(title)===norm(contact));}const tel=row.querySelector('a[href^="tel:"]');if(tel)tel.closest('td').classList.add('crm-customer-call');const quote=row.querySelector('[data-quote-for]');if(quote&&!quote.hasAttribute('data-mobile-inline'))quote.dataset.mobileInline='';}
  const quoteNav=document.querySelector('.sidebar [data-nav=quotes]');for(const n of document.querySelectorAll('.crm-customer-hero [data-act=quote]'))n.classList.toggle('crm-mobile-no-permission',!!quoteNav?.hidden);
  const tabRoot=document.querySelector('#tasks-view');if(tabRoot&&!tabRoot.querySelector('[data-v=approvals]')&&!tabRoot.querySelector('.crm-task-no-approval')){const tab=make('button','task-tab crm-task-no-approval','Cần duyệt');tab.type='button';tab.disabled=true;tab.title='Tài khoản chưa được cấp quyền duyệt';tabRoot.append(tab);}
  for(const done of document.querySelectorAll('[data-set-status="done"]')){
   const parent=done.closest('.task-kv-value,.task-kv,.seg')||done.parentElement;if(parent.querySelector('.crm-task-complete'))continue;
   const label=make('label','crm-task-complete'),input=make('input');input.type='checkbox';input.checked=done.getAttribute('aria-pressed')==='true';input.disabled=done.disabled;input.setAttribute('aria-label','Hoàn thành công việc');input.onchange=()=>{const target=input.checked?done:done.parentElement.querySelector('[data-set-status=todo]');if(target&&!target.disabled)target.click();};label.append(input,make('span','','Hoàn thành'));parent.append(label);
  }
 }
 let errorSequence=0;
 function fieldError(input,bad){
  const host=input.closest('label')||input.parentElement;if(!host)return;let error=host.querySelector('.crm-field-error');
  if(!bad){input.removeAttribute('aria-invalid');if(error)error.hidden=true;return;}
  if(!error){error=make('small','crm-field-error');error.id='crm-field-error-'+(++errorSequence);host.append(error);input.setAttribute('aria-describedby',[input.getAttribute('aria-describedby'),error.id].filter(Boolean).join(' '));}
  error.hidden=false;error.textContent=input.validity?.valueMissing?'Vui lòng điền thông tin bắt buộc.':'Kiểm tra lại thông tin tại ô này.';input.setAttribute('aria-invalid','true');
 }
 // Inline disclosures retain form ownership and the original submit, reset and change handlers.
 const inlineBars=[
  '.sa-search','.sp-filters','.sp-document-filters','.transfer-filter-grid',
  '.incoming-filters','.dash-filters','.pf-filters','.fn-filters','.srp-filters','.store-filters',
  '.ww-filters','.center-filters','.acct-filters','.ac-filters','.fb-filters',
  '.st-filters','.packing-filter','.packing-filter-grid','.pos-order-filters','.pos-shift-filters','#view-products .panel > .toolbar'
 ].join(',');
 function updateInlineBars(root){
  if(!media.matches)return;
  for(const bar of root.querySelectorAll(inlineBars)){
   if(bar.closest('dialog,details,.crm-filter-sheet')||bar.querySelector(':scope > .crm-inline-filter-toggle'))continue;
   const search=bar.querySelector('input[type=search],input[name=q],input[placeholder^="Tìm" i]');
   const keep=search && [...bar.children].find(el=>el.contains(search));
   if(![...bar.children].some(el=>el!==keep && (el.matches('input,select,button')||el.querySelector('input,select,button'))))continue;
   // Tag siblings at each level so a second field in the same row also folds.
   for(let branch=search;branch && branch!==bar;branch=branch.parentElement){
    if(branch.parentElement===bar)break;
    for(const peer of branch.parentElement.children)if(peer!==branch && (peer.matches('select,input,button,label')||peer.querySelector('select,input,button')) && !(peer.tagName==='LABEL' && peer.htmlFor===search.id))peer.classList.add('crm-inline-field');
   }
   for(const el of bar.children)if(el!==keep && !el.matches('#product-count,.product-select-page,datalist'))el.classList.add('crm-inline-field');
   const toggle=make('button','btn secondary crm-inline-filter-toggle','Bộ lọc');
   toggle.type='button';toggle.dataset.mobileInline='';toggle.setAttribute('aria-expanded','false');
   toggle.onclick=()=>{const open=bar.classList.toggle('crm-inline-expanded');toggle.setAttribute('aria-expanded',String(open));};
   bar.classList.add('crm-inline-bar');bar.append(toggle);
  }
 }
 function scan(){
  frame=0;
  for(const view of document.querySelectorAll(".view:not([hidden])"))updateInlineBars(view);
  if(document.activeElement?.matches('input,select,textarea')){for(const p of profiles)for(const root of document.querySelectorAll(p.root))if(p.card)annotateCards(root,p);return;}
  if(location.hash.startsWith('#/pos')){syncNav();if(!nav.hidden)nav.hidden=true;document.body.classList.remove('crm-form-mode');return;}
  const ready=document.querySelector('#workspace')&&!document.querySelector('#workspace').hidden;
  nav.hidden=!ready;if(!ready){return;}
  for(const p of profiles)for(const root of document.querySelectorAll(p.root)){if(p.filters||p.card)root.classList.add('crm-designed-page');if(p.filters)createFilter(root,p);if(p.card)annotateCards(root,p);
   for(const b of root.querySelectorAll(':scope > .chips .chip.active,#type-filter .chip.active')){if(root.dataset.resultCount===undefined)continue;let count=b.querySelector('.crm-chip-count');if(!count){count=make('span','crm-chip-count');b.append(count);}setText(count,' '+Number(root.dataset.resultCount).toLocaleString('vi-VN'));}
   if(root.dataset.loadState==='error'){let retry=root.querySelector('.crm-list-retry');if(!retry){retry=make('button','btn secondary crm-list-retry','Thử lại');retry.type='button';retry.onclick=()=>window.dispatchEvent(new CustomEvent('crm-reload-current',{detail:{view:root.id.replace('view-','')}}));(root.querySelector('.empty')||root).append(retry);}retry.hidden=false;}else{const retry=root.querySelector('.crm-list-retry');if(retry&&!retry.hidden)retry.hidden=true;}
  }
  primaryControls();syncFilters();syncNav();contractControls();homeLinks();kpis();quoteLines();formLabels();taskModes();workflowPages();
  document.body.classList.toggle('crm-form-mode',/^#\/quotes\//.test(location.hash));
 }
 const schedule=()=>{if(!frame)frame=requestAnimationFrame(scan);};
 new MutationObserver(changes=>{if(location.hash.startsWith('#/pos')){if(changes.some(r=>[...r.addedNodes].some(n=>n.nodeType===1&&(n.matches('.pos-order-filters,.pos-shift-filters')||n.querySelector('.pos-order-filters,.pos-shift-filters')))))schedule();return;}if(changes.some(r=>!r.target.closest?.('#view-pos,.pos-modal')))schedule();}).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden','disabled','data-result-count','data-home-href']});
 document.addEventListener('focusout',schedule);document.addEventListener('change',schedule);document.addEventListener('input',schedule);
 document.addEventListener('invalid',e=>{if(!location.hash.startsWith('#/pos'))fieldError(e.target,true);},true);
 document.addEventListener('crm-field-validity',e=>fieldError(e.target,e.detail.invalid));
 document.addEventListener('input',e=>{if(e.target.matches('input,select,textarea')&&e.target.validity?.valid)fieldError(e.target,false);});
 document.addEventListener('focusin',e=>{if(location.hash.startsWith('#/pos'))return;if(e.target.matches('input:not([type=checkbox]):not([type=radio]),select,textarea'))document.body.classList.add('crm-keyboard-open');});
 document.addEventListener('focusout',()=>{if(location.hash.startsWith('#/pos'))return;setTimeout(()=>{if(!document.activeElement?.matches('input,select,textarea'))document.body.classList.remove('crm-keyboard-open');},0);});
 window.addEventListener('hashchange',()=>{for(const bar of document.querySelectorAll('.crm-inline-expanded')){bar.classList.remove('crm-inline-expanded');bar.querySelector('.crm-inline-filter-toggle')?.setAttribute('aria-expanded','false');}for(const r of filters.values())if(r.group.matches(':popover-open'))r.group.hidePopover();schedule();});
 const resize=()=>{for(const r of filters.values())if(r.group.matches(':popover-open'))r.group.hidePopover();schedule();};media.addEventListener('change',resize);
 scan();return {refresh:schedule};
}
