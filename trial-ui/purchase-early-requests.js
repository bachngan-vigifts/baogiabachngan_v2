import { createPurchaseOrders } from './purchase-order-create.js';
import {openEarlyQuickReceipt} from './early-receipt-quick.js';
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=String(text);return n;};
const btn=(text,fn,cls='btn secondary small')=>{const b=el('button',cls,text);b.type='button';b.addEventListener('click',fn);return b;};
const number=n=>Number(n||0).toLocaleString('vi-VN');
const date=d=>d?String(d).slice(0,10).split('-').reverse().join('/'):'Chưa nhập';
const time=d=>new Intl.DateTimeFormat('vi-VN',{dateStyle:'short',timeStyle:'short',timeZone:'Asia/Ho_Chi_Minh'}).format(new Date(d));
const labels={unresolved:'Chưa chốt đơn mua',draft:'Nháp — chưa gửi NCC',pending:'Chờ NCC xác nhận',accepted:'NCC đồng ý',rejected:'NCC từ chối',mixed:'NCC phản hồi khác nhau'};
/** Split a saved request into operational slips without changing its persisted ID or allocations. */
function supplierSlips(request) {
  const groups=new Map();
  for(const line of request.lines)for(const a of line.allocations){
    const ref=String(a.supplierOrderNo||'').trim(),key=JSON.stringify([a.supplierId,ref?'ncc':'crm',ref?ref.toLocaleLowerCase('vi'):a.orderId]);
    if(!groups.has(key))groups.set(key,{...request,groupKey:request.id+':'+key,slipLabel:ref?'NCC: '+ref:'Đơn mua '+a.ticketNumber,supplierName:a.supplierName,lines:[]});
    const group=groups.get(key);let item=group.lines.find(l=>l.id===line.id);
    if(!item){item={...line,quantity:0,allocations:[]};group.lines.push(item);}
    item.quantity+=a.quantity;item.allocations.push(a);
  }
  const state=values=>values.every(s=>s==='accepted')?'accepted':values.every(s=>s==='rejected')?'rejected':values.some(s=>s==='pending')?'pending':'mixed';
  for(const group of groups.values()){
    for(const line of group.lines)line.status=state(line.allocations.map(a=>a.status));
    group.status=state(group.lines.flatMap(l=>l.allocations.map(a=>a.status)));
  }
  return [...groups.values()];
}
export function initEarlyRequests({api,host,canWrite=()=>false,portal=false,supplierId='',onSaved=()=>{},onDeleted=()=>{},requestHref=id=>'#/purchases?mode=incoming&request='+encodeURIComponent(id),currentRequest=()=>'',portalNavigation=null}) {
  let requestNo=0,dialog=null,batchBusy=false,confirmDialog=null,renderedRequests=[],renderedMeta={};const selected=new Map();
  const title=el('h2','card-title',portal?'Yêu cầu xin lấy trước':'Chi tiết phiếu lấy hàng trước'),list=el('div','early-request-list');
  const operations=el('div','early-request-operations');
  operations.dataset.mobileActions='off';
  const bulk=el('div','row-gap early-request-bulk'),all=el('input');all.type='checkbox';all.setAttribute('aria-label','Chọn tất cả phiếu chờ xác nhận');
  const allLabel=el('label');allLabel.append(all,el('span','','Chọn tất cả'));
  const batch=btn('Xác nhận thay NCC (0)',()=>confirmSlips([...selected.values()]),'btn primary small');batch.disabled=true;
  bulk.append(allLabel,batch);bulk.hidden=true;host.append(title,operations,bulk,list);
  const syncBatch=()=>{batch.textContent='Xác nhận thay NCC ('+selected.size+')';batch.disabled=batchBusy||!selected.size;};
  all.addEventListener('change',()=>{for(const entry of selectable){entry.check.checked=all.checked;if(all.checked)selected.set(entry.request.groupKey,entry.request);else selected.delete(entry.request.groupKey);}syncBatch();});
  let selectable=[];
  async function load(id='') {
    id ||= currentRequest();
    selected.clear();selectable=[];all.checked=false;syncBatch();bulk.hidden=true;
    const n=++requestNo;
    try {const params=new URLSearchParams();if(id)params.set('id',id);if(supplierId&&!portal)params.set('supplierId',supplierId);
      const data=await api((portal?'/supplier-portal/early-requests':'/purchase-early-requests')+(params.size?'?'+params:''));if(n!==requestNo)return;
      render(data.requests,!!data.canRespond,!!data.canViewPortal,!!data.canReceive);return data.requests;
    } catch(e) {if(n===requestNo) list.replaceChildren(el('p','error',e.message||'Không tải được phiếu xin lấy trước.'));}
  }
  function render(requests,canRespond,canViewPortal,canReceive) {
    renderedRequests=requests;renderedMeta={canRespond,canViewPortal,canReceive};
    list.replaceChildren();operations.replaceChildren();selected.clear();selectable=[];all.checked=false;syncBatch();bulk.hidden=portal||!canViewPortal;
    if(!requests.length) list.append(el('p','muted','Chưa có phiếu xin lấy trước.'));
    if(!portal&&canViewPortal)for(const request of requests){
      const groups=supplierSlips(request),bar=el('div','row-gap');bar.append(el('span','small','Phiếu '+(request.ticketNumber||request.id.slice(0,8).toUpperCase())));
      if(groups.length>1)bar.append(btn('Tách thành '+groups.length+' phiếu NCC',()=>changeRequest(request,'split')));
      operations.append(bar);
    }

    for(const request of requests.flatMap(r=>!portal&&r.requestStatus==='submitted'?supplierSlips(r):[r])) {
      const card=el('article','card early-request-card'),head=el('div','row-gap early-request-head');card.dataset.requestId=request.id;
      const browse=portal&&portalNavigation?.canBrowse(),heading=el('strong'),ordersForHeading=new Map(request.lines.flatMap(l=>l.allocations).map(a=>[a.orderId,a.ticketNumber]));
      const titleText=request.slipLabel||'Phiếu lấy trước '+(request.ticketNumber||request.id.slice(0,8).toUpperCase());
      if(!portal&&request.groupKey&&ordersForHeading.size===1){const a=el('a','early-order-link',titleText);a.href='#/purchases/'+encodeURIComponent(ordersForHeading.keys().next().value);heading.append(a);}
      else if(browse){const a=el('a','early-order-link',titleText);a.href='/#/early-requests/'+encodeURIComponent(request.id);heading.append(a);}
      else heading.append(el('span','',titleText));
      heading.append(el('span','',` · ${time(request.createdAt)}`));
      if(!portal&&request.groupKey&&ordersForHeading.size>1)for(const [id,no]of ordersForHeading){const a=el('a','early-order-choice',no);a.href='#/purchases/'+encodeURIComponent(id);heading.append(a);}
      if(request.pxkNo)heading.append(el('small','',' · PXK: '+request.pxkNo));
      const status=el('span','sup-pill early-status early-status-'+request.status,labels[request.status]||request.status);head.append(heading);
      if(browse){const actions=el('div','early-request-status-actions'),details=btn('Xem chi tiết',()=>portalNavigation.onDetail(request));actions.dataset.mobileActions='off';details.dataset.mobileInline='';actions.append(status,details);head.append(actions);}else head.append(status);
      if(!portal&&canViewPortal&&request.groupKey&&request.lines.some(l=>l.allocations.some(a=>a.status==='pending'))){
        const check=el('input');check.type='checkbox';check.setAttribute('aria-label','Chọn phiếu '+request.slipLabel+' · '+request.supplierName);
        check.addEventListener('change',()=>{if(check.checked)selected.set(request.groupKey,request);else selected.delete(request.groupKey);all.checked=selectable.length>0&&selectable.every(e=>e.check.checked);syncBatch();});
        selectable.push({check,request});head.replaceChildren(check,...head.children);head.append(btn('Xác nhận thay NCC',()=>confirmSlips([request]),'btn primary small'));
      }
      card.append(head,el('p','small',(request.supplierName?request.supplierName+' · ':'')+'Ngày lấy: '+date(request.pickupDate)));if(request.groupKey)card.dataset.supplierSlip=request.groupKey;
      if(!portal&&canViewPortal){
        const actions=el('div','row-gap early-slip-actions');actions.dataset.mobileActions='off';
        if(request.lines.some(l=>l.allocations.some(a=>a.receivedQty>0)))actions.append(el('span','small muted','Đã nhận hàng · giữ phiếu để đối soát'));
        else actions.append(btn(request.requestStatus==='submitted'?'Huỷ phiếu':'Xoá phiếu',()=>changeRequest(request,request.requestStatus==='submitted'?'cancel-slip':'delete'),'btn danger-outline small'));card.append(actions);
      }
      if(!portal&&canReceive&&request.requestStatus==='submitted'&&request.lines.some(l=>l.allocations.some(a=>a.status==='accepted'&&a.remainingToReceive>0))){
        const receive=el('div','row-gap early-slip-actions');receive.dataset.mobileActions='off';
        receive.append(btn('Nhận hàng',()=>openEarlyQuickReceipt({api,request,onSaved:async()=>{await load(currentRequest());await onSaved(request);}}),'btn primary small'));card.append(receive);
      }
      if(!portal) {
        const open=el('a','small','Mở phiếu');open.href=requestHref(request.id);card.append(open);
        if(request.requestStatus==='draft'&&canWrite()) card.append(btn('Sửa phiếu nháp',()=>edit(request)));
        if(request.requestStatus==='submitted'&&canViewPortal){const link=el('a','small','Xem trên cổng NCC');link.href='supplier.html?request='+encodeURIComponent(request.id);link.target='_blank';link.rel='noopener';card.append(link);}
      }
      for(const line of request.lines) {
        const box=el('section','early-request-line');
        const productTitle=line.name.includes(line.sku)?line.name:`${line.name} (${line.sku})`;
        const product=portal?(browse?el('a','early-product-link',productTitle):el('b','',productTitle)):btn(productTitle,()=>{},'link-btn early-product-link');
        if(browse)product.href='/#/products?sku='+encodeURIComponent(line.sku);
        if(!portal){product.dataset.productCard=line.sku;product.dataset.name=line.name;product.title='Xem tồn kho và lịch sử sản phẩm';}
        box.append(product,el('p','',`${number(line.quantity)} ${line.unit||''} · ${labels[line.status]||line.status}`));
        if(!portal&&canViewPortal){
          box.append(el('p','small',line.orderLineId?'Cho đơn '+line.forOrder+' · dòng '+line.forLine:'Chưa gắn đơn'));
          if(!line.orderLineId&&request.requestStatus==='draft'&&canWrite()){
            const bind=btn('Gắn dòng đơn',async()=>{
              const orderNo=window.prompt('Số đơn bán cho '+line.sku)?.trim();
              if(!orderNo)return;
              const lineNo=Number(window.prompt('Số dòng trên đơn '+orderNo));
              if(!Number.isSafeInteger(lineNo)||lineNo<1)return;
              if(!window.confirm('Gắn '+number(line.quantity)+' '+line.unit+' mã '+line.sku+' cho '+orderNo+' dòng '+lineNo+'?'))return;
              bind.disabled=true;
              try{
                await api('/purchase-early-requests/'+encodeURIComponent(request.id)+'/bind-line','POST',{revision:request.revision,lineId:line.id,orderNo,lineNo});
                await load();
              }catch(error){window.alert(error.message);bind.disabled=false;}
            });
            box.append(bind);
          }
        }
        for(const a of line.allocations) {
          const p=el('p','muted small');
          if(!portal||browse) {const order=el('a','',a.ticketNumber);order.href=(portal?'/':'')+'#/purchases/'+encodeURIComponent(a.orderId)+'?mode=incoming';p.append(order);}
          else p.append(el('span','',a.ticketNumber));
          p.append(el('span','',` · ${a.supplierName} · ${number(a.quantity)} · Hẹn ${date(a.due)} · ${labels[a.status]}`));
          if(a.supplierOrderNo){p.append(el('span','',' · Số đơn NCC: '));if(!portal||browse){const link=el('a','',a.supplierOrderNo);link.href=(portal?'/':'')+'#/purchases/'+encodeURIComponent(a.orderId);p.append(link);}else p.append(el('span','',a.supplierOrderNo));}
          if(a.respondedAt)p.append(el('span','',` · ${time(a.respondedAt)}`));if(a.responseNote)p.append(el('span','',' · '+a.responseNote));box.append(p);
          if(!portal&&a.status==='accepted'){
            if(a.receivedQty>0)box.append(el('p','small muted',`Đã nhận ${number(a.receivedQty)}/${number(a.quantity)} theo phiếu này · Còn nhận ${number(a.remainingToReceive)}`));
            if(a.receivedElsewhere>0&&a.purchaseRemaining===0)box.append(el('p','small muted',`${a.ticketNumber} đã nhận đủ qua phiếu nhận khác · Còn nhận 0. Mở đơn mua để đối soát phiếu nhận.`));
          }
        }
        if(portal&&canRespond&&line.status==='pending') {
          const note=el('input');note.type='text';note.maxLength=1000;note.placeholder='Ghi chú phản hồi (tùy chọn)';note.setAttribute('aria-label','Ghi chú mã '+line.sku);
          const error=el('p','error');error.setAttribute('role','alert');const actions=el('div','row-gap');let busy=false;
          const respond=async status=>{if(busy)return;busy=true;accept.disabled=reject.disabled=true;error.textContent='';
            try {await api('/supplier-portal/early-requests/'+encodeURIComponent(line.id)+'/respond','POST',{status,note:note.value.trim()});await load();}
            catch(e){error.textContent=e.message||'Không lưu được phản hồi.';busy=false;accept.disabled=reject.disabled=false;}
          };
          const accept=btn('Đồng ý mã '+line.sku,()=>respond('accepted'),'btn primary small'),reject=btn('Từ chối mã '+line.sku,()=>respond('rejected'));
          actions.append(accept,reject);box.append(note,actions,error);
        }
        card.append(box);
      }
      list.append(card);
    }
    bulk.hidden=portal||!canViewPortal||selectable.length<2; // Một phiếu thì dùng nút trên phiếu, không cần thanh chọn nhiều.
  }
  function changeRequest(request,action,reload=true){
    if(batchBusy||confirmDialog)return;
    const slip=action==='cancel-slip',remove=action==='delete'||action==='cancel-delete'||slip,cancel=action==='cancel-delete'||slip,modal=confirmDialog=el('dialog','modal early-request-dialog'),head=el('div','modal-head'),body=el('div','modal-body'),foot=el('div','modal-foot');let busy=false;
    const close=btn('Đóng',()=>{if(!busy)modal.close();});head.append(el('h2','',cancel?'Huỷ phiếu lấy hàng trước':remove?'Xoá phiếu xin hàng':'Tách theo số đơn NCC'),close);
    const groups=supplierSlips(request);
    body.append(el('p','',slip?'Huỷ và xoá '+request.slipLabel+', gồm '+request.lines.length+' mã hàng.':remove?(cancel?'Huỷ yêu cầu xin lấy trước và xoá toàn bộ phiếu ':'Xoá toàn bộ phiếu ')+(request.ticketNumber||request.id.slice(0,8).toUpperCase())+', gồm '+groups.length+' nhóm nguồn và '+request.lines.length+' mã hàng.':'Lưu '+groups.length+' phiếu riêng theo NCC + số đơn NCC; giữ nguyên số lượng và trạng thái phản hồi.'));
    if(slip)body.append(el('p','','Chỉ huỷ phiếu NCC này. Các phiếu NCC khác được giữ nguyên.'));
    for(const group of groups)body.append(el('p','small',group.supplierName+' · '+group.slipLabel+' · '+group.lines.map(l=>l.sku+' × '+number(l.quantity)).join('; ')));
    body.append(el('p','muted small',cancel?'Sau xác nhận, phiếu không còn trên CRM và cổng NCC, không thể tiếp tục nhận theo phiếu này. Phiếu NCC đã phát sinh nhận hàng sẽ bị chặn. Phiếu NCC chưa nhận vẫn được huỷ riêng. Đơn mua NCC, tồn kho và nhật ký đối soát được giữ nguyên.':'Phiếu đã phát sinh nhận hàng sẽ bị chặn. Không thay đổi tồn kho hoặc xoá đơn mua NCC.'));
    const error=el('p','error');error.setAttribute('role','alert');body.append(error);
    const submit=btn(cancel?'Xác nhận huỷ phiếu':remove?'Xác nhận xoá phiếu':'Xác nhận tách phiếu',async()=>{
      if(busy)return;busy=batchBusy=true;close.disabled=submit.disabled=true;syncBatch();error.textContent='';
      try{const result=await api('/purchase-early-requests/'+encodeURIComponent(request.id)+(slip?'/cancel-slip':remove?'':'/split'),remove&&!slip?'DELETE':'POST',slip?{allocationIds:request.lines.flatMap(l=>l.allocations.map(a=>a.id))}:{});modal.close();
        if(slip&&(result.remainingRequestIds?.length||currentRequest()&&currentRequest()!==request.id)){const remaining=await load(currentRequest());if(remaining?.length){await onSaved(request);return;}}
        if(remove){await onDeleted(request);if(reload){if(!currentRequest())await load();else list.replaceChildren(el('p','muted','Đã xoá phiếu.'));}}else{await load(currentRequest());await onSaved(request);}
      }catch(e){error.textContent=e.message||'Không xử lý được phiếu. Tải lại để kiểm tra.';}
      finally{busy=batchBusy=false;close.disabled=submit.disabled=false;syncBatch();}
    },remove?'btn primary danger-bg':'btn primary');foot.append(submit);modal.append(head,body,foot);document.body.append(modal);
    modal.addEventListener('cancel',e=>{if(busy)e.preventDefault();});modal.addEventListener('close',()=>{confirmDialog=null;modal.remove();},{once:true});modal.showModal();
  }
  function confirmSlips(requests) {
    if(batchBusy||confirmDialog||!requests.length)return;
    const allocationIds=[...new Set(requests.flatMap(r=>r.lines.flatMap(l=>l.allocations.filter(a=>a.status==='pending').map(a=>a.id))))];
    const modal=confirmDialog=el('dialog','modal early-request-dialog'),header=el('div','modal-head'),body=el('div','modal-body'),foot=el('div','modal-foot');
    let busy=false;const close=btn('Đóng',()=>{if(!busy)modal.close();});header.append(el('h2','','Xác nhận thay NCC'),close);
    body.append(el('p','muted','Chỉ xác nhận những phiếu NCC đã đồng ý. Thao tác này không nhận hàng hoặc cộng tồn kho.'));
    for(const r of requests)body.append(el('p','',r.slipLabel+' · '+r.supplierName+' · '+r.lines.map(l=>l.sku+' · '+number(l.quantity)+' '+(l.unit||'')).join('; ')));
    const error=el('p','error');error.setAttribute('role','alert');body.append(error);
    const confirm=btn('Xác nhận '+requests.length+' phiếu',async()=>{
      if(busy)return;busy=batchBusy=true;close.disabled=confirm.disabled=true;syncBatch();error.textContent='';
      const view=requestNo;
      try{const result=await api('/purchase-early-requests/manager-confirm-batch','POST',{allocationIds,returnRequests:true});modal.close();if(view!==requestNo)return;
        if(result.requests){const changes=new Map(result.requests.map(r=>[r.id,r]));render(renderedRequests.map(r=>changes.get(r.id)||r),renderedMeta.canRespond,renderedMeta.canViewPortal,renderedMeta.canReceive);}else await load(currentRequest());
        void Promise.resolve().then(()=>onSaved(requests[0])).catch(()=>{});}
      catch(e){error.textContent=e.message||'Không xác nhận được. Tải lại phiếu để kiểm tra.';}
      finally{busy=batchBusy=false;close.disabled=confirm.disabled=false;syncBatch();}
    },'btn primary');
    if(allocationIds.length>300){confirm.disabled=true;error.textContent='Mỗi lần xác nhận tối đa 300 dòng phân bổ. Chọn ít phiếu hơn.';}
    foot.append(confirm);modal.append(header,body,foot);document.body.append(modal);modal.addEventListener('cancel',e=>{if(busy)e.preventDefault();});modal.addEventListener('close',()=>{confirmDialog=null;modal.remove();},{once:true});modal.showModal();
  }
  function edit(initial) {
    if(!canWrite()||portal)return;
    dialog?.close();dialog?.remove();
    const modal=dialog=el('dialog','modal early-request-dialog');document.body.append(modal);
    let draft=initial.id?initial:null,busy=false,dirty=!draft,lastAttempt=null,adding=false;
    const form=el('form'),header=el('div','modal-head'),body=el('div','modal-body'),foot=el('div','modal-foot');
    header.append(el('h2','','Phiếu xin lấy trước — nháp'),btn('Đóng',()=>{if(!busy)dialog.close();}));
    const dateInput=el('input');dateInput.type='date';dateInput.value=initial.pickupDate||'';dateInput.setAttribute('aria-label','Ngày lấy');
    const label=el('label','','Ngày lấy');label.append(dateInput);
    const hint=el('p','muted small','Lưu nháp để chỉnh sửa tiếp. Bấm "Lưu & gửi NCC" để lưu và gửi luôn – NCC chỉ thấy phiếu sau khi gửi.');
    const table=el('table','data-table'),head=el('thead'),tr=el('tr');for(const t of ['Mã hàng','Sản phẩm','Đơn lấy hàng / Số đơn NCC','SL cần lấy trước',''])tr.append(el('th','',t));head.append(tr);
    const rows=el('tbody'),fields=[];table.append(head,rows);const wrap=el('div','table-wrap');wrap.append(table);
    const error=el('p','error incoming-validation');error.hidden=true;error.setAttribute('role','alert');
    const changed=()=>{dirty=true;sync();};
    const pinned=JSON.parse(initial.scope?.orderSources||'{}');
    const editLines=initial.lines.flatMap(line=>pinned[line.sku]?.length?pinned[line.sku].map(source=>({...line,quantity:source.quantity,source})):[line]);
    function appendLine(line,options) {
      const row=el('tr'),qty=el('input');qty.type='number';qty.min='1';qty.step='1';qty.value=line.quantity;qty.setAttribute('aria-label','Số lượng nháp mã '+line.sku+(line.source?' · '+line.source.orderNo:''));
      const orderCell=el('td'),orderSelect=el('select');orderSelect.setAttribute('aria-label','Đơn mua cho mã '+line.sku);
      orderSelect.append(Object.assign(el('option','',line.source?.orderNo||line.source?.supplierOrderNo?'Đang kiểm tra đơn đã ghi…':'Chưa chốt đơn mua'),{value:''}));
      let creatingBackfill=false;const createBackfill=btn('Tạo đơn mua bù',async()=>{
        if(creatingBackfill||busy||adding)return;creatingBackfill=true;createBackfill.disabled=true;
        try{
          const options=await api('/purchase-options'),names=options.suppliers.map((s,i)=>`${i+1}. ${s.name}`).join('\n');
          const picked=Number(prompt('Chọn NCC bằng số:\n'+names));if(!Number.isInteger(picked)||!options.suppliers[picked-1])return;
          const warehouse=prompt('Nhập kho/địa chỉ giao hàng của đơn mua bù:','Kho SR');if(!warehouse?.trim())return;
          createBackfill.disabled=true;
          const created=await createPurchaseOrders(api,[{supplierId:options.suppliers[picked-1].id,warehouse:warehouse.trim(),note:'Đơn mua bù cho phiếu '+(initial.pxkNo||initial.scope?.pxkNo||''),lines:[{sku:line.sku,name:line.name||'',unit:line.unit||'',quantity:Number(qty.value),price:null,taxRate:null,sources:[]}]}]);
          await loadOrders(created.ids?.[0]||'');
        }catch(e){fail(e.message||'Không tạo được đơn mua bù.');}finally{creatingBackfill=false;createBackfill.disabled=false;}
      });
      orderCell.append(orderSelect,createBackfill);
      const td=el('td');td.append(qty);const remove=el('td');let removed=false;
      const removeButton=btn('Xoá dòng',()=>{if(busy||adding)return;removed=true;row.remove();changed();});removeButton.setAttribute('aria-label','Bỏ mã '+line.sku);remove.append(removeButton);
      row.append(el('td','',line.sku),el('td','',line.name||''),orderCell,td,remove);rows.append(row);
      const field={sku:line.sku,source:line.source,qty,row,removed:()=>removed};fields.push(field);qty.addEventListener('input',changed);orderSelect.addEventListener('change',()=>{const option=orderSelect.selectedOptions[0];field.source=option?.value?JSON.parse(option.value):line.source;changed();});
      let orderLoad=0,selectionChanged=false;orderSelect.addEventListener('change',()=>{selectionChanged=true;});
      async function loadOrders(createdId=''){
        const n=++orderLoad,wanted=field.source?.supplierOrderNo||line.source?.supplierOrderNo||'',q=new URLSearchParams({sku:line.sku,supplierOrderNo:wanted});if(initial.scope?.supplierId)q.set('supplierId',initial.scope.supplierId);
        const result=options&&!createdId?{options}:await api('/purchase-early-requests/order-options?'+q);if(n!==orderLoad||!modal.open||removed)return;
        if(selectionChanged&&!createdId)return;
        const exact=result.options.filter(o=>o.exactSupplierOrderNo),pinnedOrder=field.source?.orderNo;
        const matches=createdId?result.options.filter(o=>o.orderId===createdId):pinnedOrder?result.options.filter(o=>o.ticketNumber===pinnedOrder):exact;
        const chosen=matches.length===1?matches[0]:null;
        orderSelect.replaceChildren(Object.assign(el('option','',matches.length>1?'Nhiều đơn trùng mã NCC — chọn đúng đơn':line.source?'Giữ số đơn đã ghi (chưa khớp)':'Chưa chọn / tự phân bổ'),{value:'',disabled:!!line.source}));
        for(const order of result.options){const source={orderNo:order.ticketNumber,supplierOrderNo:order.supplierOrderNo||'',quantity:Number(qty.value)},label=order.ticketNumber+' · '+order.supplierName+(order.supplierOrderNo?' · NCC: '+order.supplierOrderNo:' · chưa có mã NCC')+(order.approvalStatus==='approved'?'':' · chưa duyệt');const option=Object.assign(el('option','',label),{value:JSON.stringify(source),selected:order===chosen});orderSelect.append(option);}
        if(!chosen)orderSelect.selectedIndex=0;
        createBackfill.hidden=result.options.length>0;
        if(chosen){const source={orderNo:chosen.ticketNumber,supplierOrderNo:chosen.supplierOrderNo||'',quantity:Number(qty.value)},before=JSON.stringify(field.source);field.source=source;if(JSON.stringify(source)!==before)changed();}
      }
      loadOrders().catch(e=>fail(e.message||'Không tải được danh sách đơn mua của '+line.sku+'.'));
    }
    const manual=el('div','early-draft-add'),skuInput=el('input');skuInput.type='text';skuInput.maxLength=200;skuInput.placeholder='Nhập mã SKU';skuInput.setAttribute('aria-label','Mã hàng thêm thủ công');
    const add=btn('Thêm mã',addManual,'btn secondary');manual.append(skuInput,add);
    skuInput.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();void addManual();}});
    const save=btn('Lưu nháp',()=>saveDraft(),'btn secondary'),send=btn('Lưu & gửi NCC',()=>saveDraft(true),'btn primary'),state=el('span','muted small');
    const back=btn('Đóng',()=>{if(!busy)dialog.close();});foot.append(state,back,save,send);body.append(label,hint,manual,wrap,error);form.append(header,body,foot);dialog.append(form);
    form.addEventListener('submit',e=>{e.preventDefault();saveDraft();});dateInput.addEventListener('input',changed);
    modal.addEventListener('cancel',e=>{if(busy)e.preventDefault();});modal.addEventListener('close',()=>modal.remove(),{once:true});
    function sync(){const unresolved=Object.keys(JSON.parse(draft?.scope?.unresolvedOrders||'{}')).length>0;save.disabled=busy||adding;add.disabled=busy||adding;skuInput.disabled=busy||adding;dateInput.disabled=busy||adding;for(const f of fields.filter(f=>!f.removed()))for(const control of f.row.querySelectorAll('input,select,button'))control.disabled=busy||adding;send.disabled=busy||adding||!dateInput.value||unresolved;send.title=unresolved?'Chốt đơn mua và lưu lại nháp trước khi gửi NCC.':!dateInput.value?'Nhập ngày lấy trước khi gửi':'';state.textContent=draft?`Đã lưu nháp · phiên bản ${draft.revision}`:'Chưa lưu';}
    for(const line of editLines)appendLine(line);
    async function addManual(){
      if(busy||adding)return;fail('');const sku=skuInput.value.trim();
      if(!sku){fail('Nhập mã SKU cần thêm.');skuInput.focus();return;}
      if(fields.some(f=>!f.removed()&&f.sku===sku)){fail('Mã '+sku+' đã có trên phiếu. Chỉnh số lượng ở dòng hiện có.');return;}
      if(new Set(fields.filter(f=>!f.removed()).map(f=>f.sku)).size>=300){fail('Mỗi phiếu tối đa 300 mã.');return;}
      adding=true;sync();
      try{const q=new URLSearchParams({sku});if(initial.scope?.supplierId)q.set('supplierId',initial.scope.supplierId);
        const result=await api('/purchase-early-requests/order-options?'+q);if(!modal.open)return;
        if(!result.options.length){fail('Không tìm thấy mã '+sku+' trong đơn mua của NCC đang chọn. Kiểm tra mã và đơn mua trước khi thêm.');return;}
        appendLine({sku,name:result.options[0].name||'',unit:result.options[0].unit||'',quantity:1},result.options);skuInput.value='';changed();
      }catch(e){if(modal.open)fail(e.message||'Không kiểm tra được mã hàng. Thử lại.');}
      finally{adding=false;if(modal.open){sync();skuInput.focus();}}
    }
    function fail(message){error.textContent=message;error.hidden=!message;}
    function values(){
      const groups=new Map();
      for(const f of fields.filter(f=>!f.removed())){
        const quantity=Number(f.qty.value);if(!Number.isSafeInteger(quantity)||quantity<=0)throw Error('Số lượng phải là số nguyên dương.');
        const line=groups.get(f.sku)||{sku:f.sku,quantity:0,sourceOrders:[]};line.quantity+=quantity;
        if(!Number.isSafeInteger(line.quantity))throw Error('Tổng số lượng quá lớn.');
        line.sourceOrders.push({...f.source,quantity});groups.set(f.sku,line);
      }
      if(!groups.size)throw Error('Chọn ít nhất một mã.');return [...groups.values()];
    }
    // submit=true: lưu và gửi NCC trong một lần gọi (máy chủ kiểm ngày lấy, nguồn đã chốt, lượng còn phân bổ được).
    async function saveDraft(submit=false){if(busy||adding)return;fail('');let items;try{items=values();}catch(e){fail(e.message);return;}
      busy=true;sync();
      try {
        const body={lines:items,pickupDate:dateInput.value,scope:initial.scope||{},allowUnresolvedSources:true,...(submit?{submit:true}:{})};
        let result;
        if(draft) result=await api('/purchase-early-requests/'+encodeURIComponent(draft.id),'PUT',{...body,revision:draft.revision});
        else {const fingerprint=JSON.stringify(body);if(lastAttempt?.fingerprint!==fingerprint)lastAttempt={fingerprint,key:crypto.randomUUID()};
          result=await api('/purchase-early-requests','POST',{...body,clientKey:lastAttempt.key});}
        draft=result.request;dirty=false;onSaved(draft);
        if(submit){dialog.close();await load();return;}
        await load();
      }catch(e){fail(e.message||(submit?'Không gửi được NCC.':'Không lưu được nháp.'));}finally{busy=false;sync();}
    }
    sync();dialog.showModal();
  }
  return {load,newDraft:edit,remove(request){changeRequest(request,request.requestStatus==='submitted'?'cancel-delete':'delete',false);},async open(id){const requests=await load(id);if(requests?.[0]?.requestStatus==='draft'&&canWrite())edit(requests[0]);else list.querySelector('[data-request-id]')?.scrollIntoView({block:'nearest'});}};
}
