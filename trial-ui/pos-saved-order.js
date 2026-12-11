import {ghnStatusLabel} from './ghn-order-summary.js';
import {printPos} from './pos-print.js';
import {posCodReceipt,posOrderEditor,posPaymentText} from './pos-order-edit.js';
import {openPosOrderFlows} from './pos-order-flow.js';
import {openPosReturns} from './pos-returns.js';
export function orderOpenHref(o,canUsePos=true){return canUsePos&&!o.external&&o.channel==='pos'?'#/pos?orderId='+encodeURIComponent(o.id):'#/orders/'+encodeURIComponent(o.id);}
export function savedPosMode(o){let s={};try{s=JSON.parse(o.posSnapshot||'{}');}catch{}return o.fulfillmentMode==='cod'?'delivery':['deposit','prepaid'].includes(s.saleFlow)?'grid':'scan';}
const money=n=>Number(n||0).toLocaleString('vi-VN')+' đ';
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
/** Existing order only: never populates a new checkout or writes on entry. */
export async function mountSavedPosOrder({root,id,api,toast,go,isCurrent=()=>true}){
 const d=await api('/orders/'+encodeURIComponent(id));if(!isCurrent())return;
 const o=d.order;if(o?.channel!=='pos')throw new Error('Đơn này không phải đơn POS.');
 const mode=savedPosMode(o),page=el('div',null,'pos-page pos-workspace pos-saved-order pos-mode-'+mode),head=el('div',null,'pos-head'),body=el('div',null,'pos-layout'),items=el('section',null,'pos-card'),summary=el('section',null,'pos-card');
 const reload=()=>mountSavedPosOrder({root,id,api,toast,go,isCurrent});
 const button=(label,fn)=>{const b=el('button',label,'btn secondary');b.type='button';b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){toast(e.message,'err');}finally{b.disabled=false;}};return b;};
 head.append(button('← Đơn hàng',()=>go('#/orders')),el('h2',o.orderNo),el('span',{scan:'Bán nhanh',grid:'Bán thường',delivery:'Bán giao hàng / COD'}[mode]),button('Tải lại',reload));
 items.append(el('h3',o.customerName));const table=el('table',null,'data-table'),thead=el('thead'),hr=el('tr');for(const title of ['Sản phẩm','Số lượng','Thành tiền chưa VAT'])hr.append(el('th',title));thead.append(hr);table.append(thead);const tb=el('tbody');for(const l of d.lines){const row=el('tr');row.append(el('td',[l.sku,l.name].filter(Boolean).join(' · ')),el('td',l.qty),el('td',money(l.total??l.amount??l.qty*l.unitPrice)));tb.append(row);}table.append(tb);items.append(table);
 const r=d.receivable||{},paid=d.payments.filter(p=>!p.voidedAt).reduce((n,p)=>n+Number(p.amount),0);
 summary.append(el('h3','Thanh toán'),el('p',posPaymentText(d)),el('p','Tổng đơn: '+money(o.total)),el('p','Đã thu: '+money(paid)),el('strong','Còn phải thu: '+money(r.balance??Math.max(0,o.total-paid))));
 for(const trip of d.deliveries||[]){
  if(String(trip.carrier).trim().toUpperCase()!=='GHN'||!trip.trackingCode)continue;
  summary.append(el('p','GHN '+trip.trackingCode+' · '+ghnStatusLabel(trip.trackingStatus)+' · COD trên chuyến: '+money(trip.codAmount)));
  const reference='GHN '+trip.trackingCode;
  for(const receipt of d.payments.filter(p=>!p.voidedAt)){
   if(receipt.paymentSource==='sepay_allocation'&&receipt.reference?.startsWith(reference+' · SePay '))summary.append(el('p','Đối soát COD · Thực nhận: '+money(receipt.amount)));
   if(receipt.paymentSource==='ghn_fee_offset'&&receipt.reference===reference)summary.append(el('p','Phí GHN đã cấn trừ: '+money(receipt.amount)));
  }
 }
 summary.append(button('In lại bill',async()=>{const fresh=await api('/orders/'+encodeURIComponent(id)),bill=await api('/pos/bills/'+encodeURIComponent(id)),received=fresh.payments.filter(p=>!p.voidedAt).reduce((n,p)=>n+Number(p.amount),0);printPos({...bill,receivedAmount:received,remaining:fresh.receivable.balance,currentSettlement:{paid:received,balance:fresh.receivable.balance}});}));
 let snap={};try{snap=JSON.parse(o.posSnapshot||'{}');}catch{}
 const flow=['deposit','prepaid'].includes(snap.saleFlow);
 if(flow&&o.status!=='cancelled')summary.append(button('Cọc / Thu nốt / Trả trước',async()=>{const opts=await api('/pos/options');const s=opts.current,reg=opts.registers.find(x=>x.id===s?.registerId);await openPosOrderFlows({api,toast,shift:s,register:reg,orderId:id,onChanged:reload,onReturns:orderId=>openPosReturns({api,toast,shift:s,register:reg,orderId,onChanged:reload})});}));
 if(o.fulfillmentMode==='cod'&&o.status!=='cancelled'&&(r.balance??o.total-paid)>0){for(const delivery of d.deliveries.filter(x=>x.status==='delivered'&&x.codAmount>d.payments.filter(p=>!p.voidedAt&&p.deliveryId===x.id).reduce((n,p)=>n+p.amount,0)))summary.append(posCodReceipt({api,delivery,onSaved:reload}));if(d.deliveries.some(x=>x.status!=='delivered'&&x.status!=='cancelled'))summary.append(el('p','Đơn đang giao: ghi nhận COD theo chuyến đã giao; đối soát GHN giữ nguyên luồng hiện hành.','muted'));}
 if(o.canEdit&&o.status!=='cancelled')summary.append(posOrderEditor({api,detail:d,onSaved:reload}));
 summary.append(button('Chi tiết giao hàng / chứng từ',()=>go('#/orders/'+encodeURIComponent(id))));
 body.append(items,summary);page.append(head,body);if(isCurrent())root.replaceChildren(page);
}
