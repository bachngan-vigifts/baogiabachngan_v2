/**
 * Nút nổi (tin nhắn + nhắc việc) trên mọi khổ màn hình: tránh che nút của trang.
 * Cuộn xuống quá ~80px → nút lùi xuống (ẩn); cuộn lên, gần đầu trang hoặc tới cuối trang → hiện lại.
 * Không ẩn khi khung chat / hộp nhắc việc đang mở hoặc nút đang có focus bàn phím.
 * Chỉ đổi class trên <body> và inert/aria-hidden của 2 nút; không đổi dữ liệu hay luồng tin nhắn.
 */
export const FAB_SHOW_TOP=80;
export function chatFabDirection(previous,current,{top,bottom}){
 if(current<=top+FAB_SHOW_TOP||current>=bottom-8)return'show';
 if(current-previous>8)return'hide';
 if(previous-current>8)return'show';
 return'keep';
}
const FABS='#chat-launcher,#quick-lookup,.crm-fab-trigger';
export function installChatFab({win=window,doc=document}={}){
 const positions=new WeakMap();let frame=0;
 const busy=()=>doc.querySelector('#chat-launcher.active,#contact-actions:popover-open,#crm-fab-menu:popover-open,.chat-panel:not([hidden]),dialog[open]')||doc.activeElement?.matches?.(FABS);
 function set(tucked){
  if(tucked&&busy())tucked=false;
  if(doc.body.classList.contains('chat-fab-tucked')===tucked)return;
  doc.body.classList.toggle('chat-fab-tucked',tucked);
  for(const b of doc.querySelectorAll(FABS)){b.inert=tucked;if(tucked)b.setAttribute('aria-hidden','true');else b.removeAttribute('aria-hidden');}
 }
 function onScroll(event){
  if(frame)return;
  const node=event.target===doc||event.target===doc.documentElement||event.target===doc.body?doc.scrollingElement||doc.documentElement:event.target;
  if(!(node instanceof win.Element)||node.closest?.('dialog,.chat-panel,.crm-filter-sheet,.mobile-action-list'))return;
  if(node!==doc.scrollingElement&&node.scrollHeight<=node.clientHeight+80)return; // ô cuộn nhỏ (bảng, danh sách gợi ý) không điều khiển nút
  frame=win.requestAnimationFrame(()=>{frame=0;
   const current=node.scrollTop,previous=positions.get(node)??0;positions.set(node,current);
   const verdict=chatFabDirection(previous,current,{top:0,bottom:node.scrollHeight-node.clientHeight});
   if(verdict!=='keep')set(verdict==='hide');
  });
 }
 doc.addEventListener('scroll',onScroll,{capture:true,passive:true});
 const reset=()=>set(false);win.addEventListener('hashchange',reset);
 return()=>{doc.removeEventListener('scroll',onScroll,{capture:true});win.removeEventListener('hashchange',reset);reset();};
}
