/**
 * Khung điện thoại (chỉ giao diện): nút ⋯ ở header, 1 chuông (gộp "Cần duyệt"), 1 nút nổi mở menu nhỏ.
 * Các mục trong menu bấm đúng nút gốc (.click()) nên giữ nguyên quyền, sự kiện và luồng nghiệp vụ; không di chuyển DOM gốc.
 * Phần tử mới tạo một lần; ẩn/hiện theo khổ màn hình bằng CSS (mobile-shell.css). Desktop không đổi.
 * Chỉ khi menu mới cài xong, không lỗi, mới gắn html.crm-shell-ready; CSS chỉ ẩn nút cũ (Tin nhắn, Tra giá, Cần duyệt,
 * Tài khoản, chuông cũ…) dưới lớp này. Trình duyệt không có Popover (iOS 16 trở xuống) hoặc cài lỗi: gỡ phần đã dựng,
 * không gắn lớp → giữ nguyên bộ nút cũ.
 */
const $=s=>document.querySelector(s);
const make=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
const ICONS={
 more:'<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
 home:'<path d="m3 10 9-7 9 7 M5 9v12h14V9 M9 21v-8h6v8"/>',
 lookup:'<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6 M7 11v1 M10 8v4 M13 6v6"/>',
 chat:'<path d="M4 5h16v11H9l-5 4z M8 9h8 M8 12h5"/>',
 care:'<circle cx="10" cy="10" r="7"/><path d="M10 6v4l3 2 M18 15v6 M15 18h6"/>',
 approve:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
 breath:'<path d="M5 21c.5-4.5 2.5-8 7-10 M9 18c6.218-.38 9.5-3.5 11-13-6 0-10.5 2.5-11.5 8"/>',
 account:'<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
 fab:'<path d="M3 4h18v13H9l-6 4z M7 10h.5 M12 10h.5 M17 10h.5"/>',
};
const svg=name=>{const n=document.createElementNS('http://www.w3.org/2000/svg','svg');n.setAttribute('viewBox','0 0 24 24');n.setAttribute('aria-hidden','true');n.innerHTML=ICONS[name];return n;};
const count=n=>{if(!n||n.hidden||n.closest('[hidden]'))return 0;const v=Number(String(n.textContent).replace(/\D/g,''));return Number.isFinite(v)?v:0;};
/** Số "Cần duyệt" đang hiển thị trên nút chuông vàng (0 khi nút ẩn hoặc rỗng). */
function approvalCount(){const b=$('#approval-launcher');if(!b||b.hidden||b.dataset.empty==='true')return 0;return count($('#approval-launcher-count'));}
const available=sel=>{const n=$(sel);return !!n&&!n.hidden&&!n.closest('[hidden]:not(#contact-actions)');};
/** Một mục menu: bấm = bấm nút gốc. */
function proxyItem({icon,label,target,href,newTab,show,badge}){
 const item=href?make('a','crm-shell-item'):make('button','crm-shell-item');
 if(href){item.href=href;if(newTab){item.target='_blank';item.rel='noopener';}}else item.type='button';
 item.setAttribute('role','menuitem');item.append(svg(icon),make('span','',label));
 const b=make('b','crm-shell-badge');b.hidden=true;item.append(b);
 item.addEventListener('click',e=>{
  const box=item.closest('[popover]');if(box?.matches(':popover-open'))box.hidePopover();
  if(!target)return;
  e.preventDefault();e.stopPropagation(); // nút gốc tự xử lý (vd. menu tài khoản đóng khi click lan ra document)
  $(target)?.click();
 });
 return {item,update(){const visible=show?show():true;item.hidden=!visible;const n=badge?badge():0;b.hidden=!n;b.textContent=n>99?'99+':String(n);}};
}
function menu(id,label,items){
 const box=make('div','crm-shell-menu');box.id=id;box.setAttribute('popover','auto');box.setAttribute('role','menu');box.setAttribute('aria-label',label);box.dataset.mobileActions='off';
 for(const i of items)box.append(i.item);
 box.addEventListener('beforetoggle',e=>{if(e.newState==='open')for(const i of items)i.update();});
 return box;
}
const phone=matchMedia('(max-width: 850px)');
export const SHELL_READY='crm-shell-ready';
const SHELL_PARTS='.crm-head-more,#crm-head-menu,.crm-fab-trigger,#crm-fab-menu,.crm-bell-total,.crm-bell-approvals';
/** Cài khung điện thoại; trả về true khi đã cài (lớp crm-shell-ready), false khi giữ bộ nút cũ. */
export function installMobileShell(){
 const root=document.documentElement;
 if(root.classList.contains(SHELL_READY))return true;
 if(!('showPopover' in HTMLElement.prototype)||!('popover' in HTMLElement.prototype))return false;
 const topRight=$('.topbar .topbar-right');if(!topRight)return false;
 const bellNode=$('#staff-bell .bell'),bellLabel=bellNode?.getAttribute('aria-label');
 let alive=true;
 try{
  build(topRight,()=>alive);
  root.classList.add(SHELL_READY);
  return true;
 }catch(error){
  // Gỡ phần menu đang dựng dở, trả chuông về như cũ; không gắn lớp → CSS không ẩn nút cũ.
  alive=false;
  for(const n of document.querySelectorAll(SHELL_PARTS))n.remove();
  if(bellNode){if(bellLabel==null)bellNode.removeAttribute('aria-label');else bellNode.setAttribute('aria-label',bellLabel);}
  root.classList.remove(SHELL_READY);
  console.warn('Khung điện thoại: giữ bộ nút cũ vì cài menu lỗi.',error);
  return false;
 }
}
function build(topRight,isAlive){
 // 1) Header ≤480px: tiêu đề + 1 chuông + nút ⋯ (hành động phụ).
 const headItems=[
  proxyItem({icon:'home',label:'Trang chủ',href:'#/home'}),
  proxyItem({icon:'lookup',label:'Tra giá và tồn kho',target:'#quick-lookup',show:()=>available('#quick-lookup')}),
  proxyItem({icon:'chat',label:'Tin nhắn',target:'#quick-chat',show:()=>available('#chat-launcher'),badge:()=>count($('#nav-chat-count'))}),
  proxyItem({icon:'care',label:'Nhắc chăm sóc nhanh',target:'#reminder-launcher',show:()=>available('#reminder-launcher')}),
  proxyItem({icon:'approve',label:'Cần duyệt',target:'#approval-launcher',show:()=>available('#approval-launcher'),badge:approvalCount}),
  proxyItem({icon:'breath',label:'Bài tập thở',href:'breathing.html',newTab:true,show:()=>available('#breathing-open')}),
  proxyItem({icon:'account',label:'Tài khoản',target:'#account-button-m'}),
 ];
 const headMenu=menu('crm-head-menu','Thao tác khác',headItems);
 const headMore=make('button','icon-btn crm-head-more');headMore.type='button';headMore.setAttribute('aria-label','Thao tác khác');headMore.setAttribute('popovertarget','crm-head-menu');headMore.setAttribute('aria-haspopup','menu');headMore.append(svg('more'));
 topRight.append(headMore);document.body.append(headMenu);
 // 2) Một nút nổi (≤850px) mở menu nhỏ: thứ tự cố định ở mọi trang.
 const fabItems=[
  proxyItem({icon:'chat',label:'Tin nhắn',target:'#quick-chat',show:()=>available('#chat-launcher'),badge:()=>count($('#nav-chat-count'))}),
  proxyItem({icon:'lookup',label:'Tra giá và tồn kho',target:'#quick-lookup',show:()=>available('#quick-lookup')}),
  proxyItem({icon:'care',label:'Nhắc chăm sóc nhanh',target:'#reminder-launcher',show:()=>available('#reminder-launcher')}),
 ];
 const fabMenu=menu('crm-fab-menu','Tiện ích nhanh',fabItems);
 const fab=make('button','crm-fab-trigger');fab.type='button';fab.setAttribute('aria-label','Tiện ích nhanh: tin nhắn, tra giá');fab.setAttribute('popovertarget','crm-fab-menu');fab.setAttribute('aria-haspopup','menu');fab.append(svg('fab'));
 const fabBadge=make('b','crm-fab-badge');fabBadge.hidden=true;fab.append(fabBadge);
 document.body.append(fab,fabMenu);
 // 3) Chuông duy nhất: badge = thông báo + cần duyệt (tổng như 2 chuông cũ); mục "Cần duyệt" ở đầu bảng thông báo.
 const total=make('b','crm-bell-total');total.hidden=true;total.setAttribute('aria-hidden','true');
 const approvals=proxyItem({icon:'approve',label:'Cần duyệt',target:'#approval-launcher',show:()=>available('#approval-launcher'),badge:approvalCount});
 approvals.item.classList.add('crm-bell-approvals');approvals.item.removeAttribute('role');
 function sync(){
  const bell=$('#staff-bell .bell');
  if(bell&&!bell.contains(total))bell.append(total);
  const panel=$('#staff-bell .bell-panel');
  if(panel&&!panel.contains(approvals.item))(panel.querySelector('.bell-head')||panel.firstChild)?.after(approvals.item);
  approvals.update();
  const n=count($('#staff-bell .bell-badge'))+approvalCount();
  total.hidden=!n;total.textContent=n>99?'99+':String(n);
  // Tên đọc của chuông theo đúng số đang hiển thị: điện thoại = tổng, máy tính = số thông báo như cũ.
  if(bell){const base=bell.getAttribute('title')||'Thông báo',shown=phone.matches?n:count($('#staff-bell .bell-badge'));bell.setAttribute('aria-label',shown?base+' · '+shown+' mới':base);}
  const chat=count($('#nav-chat-count'));fabBadge.hidden=!chat;fabBadge.textContent=chat>99?'99+':String(chat);
  // Không có tiện ích nào được phép → không hiện nút nổi.
  fab.hidden=!(available('#chat-launcher')||available('#quick-lookup')||available('#reminder-launcher'));
 }
 // Lần đồng bộ đầu chạy trong lúc cài: lỗi ở đây cũng được gỡ như lỗi dựng menu.
 sync();
 let frame=0;const schedule=()=>{if(!frame&&isAlive())frame=requestAnimationFrame(()=>{frame=0;if(isAlive())sync();});};
 // Chỉ theo dõi các nút/badge nhỏ (không quét cả trang).
 const watch=new MutationObserver(schedule);
 for(const sel of ['#staff-bell','#approval-launcher','#chat-launcher','#quick-lookup','#reminder-launcher','#nav-chat-count'])
  {const n=$(sel);if(n)watch.observe(n,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['hidden','data-empty']});}
 addEventListener('hashchange',()=>{if(!isAlive())return;for(const m of [headMenu,fabMenu])if(m.matches(':popover-open'))m.hidePopover();schedule();});
 phone.addEventListener('change',schedule);
}
