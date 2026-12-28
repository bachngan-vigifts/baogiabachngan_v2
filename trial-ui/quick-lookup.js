/* #1121 · Đồng bộ URL tra nhanh, báo giá và giao diện di động. */
/** Keep selections in this lookup session until the user opens a draft. */
export function installQuickLookup({quotePolicies,openLookupQuote,api,can,esc,fmtNum,money,seesPrices,priceOf,preferred,session,hasSupplierStock}) {
  const byId=id=>document.getElementById(id);
  const launcher=byId('chat-launcher'), menu=byId('contact-actions');
  const dialog=byId('lookup-dialog'), query=byId('lookup-query'), policy=byId('lookup-policy');
  const status=dialog.querySelector('[role=status]'), results=byId('lookup-results');
  let timer, generation=0, data;
  const selectedProducts=new Map();
  const tray=document.createElement('div');
  tray.className='lookup-quote-tray';
  tray.hidden=true;
  dialog.append(tray);
  function updateTray(){
    tray.hidden=!selectedProducts.size;
    tray.innerHTML=!selectedProducts.size?'':`<div>${[...selectedProducts.values()].map(({product,policy})=>
      '<button type="button" data-drop="'+esc(product.sku)+'" aria-label="Bỏ '+esc(product.name)+'" title="'+esc(product.name+' · '+policy.name)+'">'+esc(product.sku)+' ×</button>').join('')}</div>
      <button type="button" class="btn primary" data-open-quote>${location.hash==='#/quotes/new'?'Thêm vào báo giá đang lập':'Mở báo giá nhanh'} (${selectedProducts.size})</button>`;
    results.querySelectorAll('[data-add-quote]').forEach(b=>{
      const added=selectedProducts.has(b.dataset.addQuote);
      b.disabled=added;
      b.textContent=added?'✓ Đã thêm':'+ Báo giá';
    });
  }
  tray.addEventListener('click',e=>{
    const drop=e.target.closest('[data-drop]');
    if(drop){selectedProducts.delete(drop.dataset.drop);updateTray();return;}
    if(!e.target.closest('[data-open-quote]')||!dialog.open||!selectedProducts.size)return;
    const error=openLookupQuote([...selectedProducts.values()]);
    if(error)status.textContent=error;
    else dismiss();
  });
  results.addEventListener('click',e=>{
    const b=e.target.closest('[data-add-quote]');
    if(!b||!dialog.open||!data||!can('page.quotes'))return;
    const product=data.products.find(p=>p.sku===b.dataset.addQuote);
    const chosen=data.policies?.find(x=>x.id===policy.value);
    if(!product||!chosen||!Number.isFinite(priceOf(product,chosen.id))){
      status.textContent='Chưa có giá cho mã này. Chọn bảng giá khác.';return;
    }
    if(!quotePolicies([chosen]).length){status.textContent='Bảng giá này chỉ dùng để tra cứu. Chọn bảng giá chưa VAT để thêm vào báo giá.';return;}
    if(product.taxable&&!Number.isFinite(product.taxOut)){status.textContent='Mã này chưa có thuế đầu ra.';return;}
    if(selectedProducts.size>=300){status.textContent='Báo giá tối đa 300 dòng.';return;}
    selectedProducts.set(product.sku,{product,policy:chosen});
    updateTray();
  });
  function reset() {
    clearTimeout(timer);
    generation++;
    selectedProducts.clear();updateTray();
    data=null;
    query.value='';
    policy.replaceChildren();
    policy.parentElement.hidden=true;
    results.replaceChildren();
    status.textContent='';
  }
  function dismiss() {
    if (menu.matches(':popover-open')) menu.hidePopover();
    if (dialog.open) dialog.close();
    reset();
  }
  function bindSession() {
    const signal=session();
    if (!signal || signal.aborted) return false;
    signal.addEventListener('abort',dismiss,{once:true});
    return true;
  }
  menu.addEventListener('beforetoggle',e=>{
    if(e.newState!=='open')return;
    if(!bindSession())return e.preventDefault();
    const box=launcher.getBoundingClientRect();
    menu.style.bottom=(innerHeight-box.top+10)+'px';
    menu.style.right=Math.max(12,innerWidth-box.right)+'px';
  });
  menu.addEventListener('click',e=>{if(e.target.closest('button'))menu.hidePopover();},true);
  window.addEventListener('hashchange',dismiss);
  byId('quick-lookup').addEventListener('click',()=>{
    if(!bindSession())return;
    reset();
    const title=seesPrices()?'Tra giá và tồn kho':'Tra tồn kho';
    byId('lookup-title').textContent=title;
    status.textContent='Tìm theo tên hoặc mã hàng để xem tồn từng kho.';
    dialog.showModal();
    query.focus();
  });
  dialog.querySelector('[data-lookup-close]').onclick=dismiss;
  dialog.addEventListener('close',()=>{if(!dialog.open)reset();});
  const quantity=n=>Number.isFinite(n)?'<b>'+fmtNum(n,4)+'</b>':'—';
  const fresh=path=>api(path,'GET',undefined,{fresh:true});
  const holdsPath=products=>'/inventory/lookup/holds?'+new URLSearchParams(products.map(p=>['sku',p.sku]));
  function chip(kind,label,n,id=''){
    const body=esc(label)+' '+quantity(n);
    return kind ? '<button type="button" data-docs="'+kind+'" data-wh="'+esc(id)+'" aria-expanded="false">'+body+'</button>' : '<span>'+body+'</span>';
  }
  async function loadHolds(response){
    if(!response.products.length)return;
    try {
      const {items}=await fresh(holdsPath(response.products));
      if(data!==response)return;
      response.held=new Map([...items.map(h=>[h.sku,h.held]),...(response.held||[])]);
    } catch {
      if(data!==response)return;
      response.held??=new Map();
    }
    results.querySelectorAll('[data-docs="held"]').forEach((b,i)=>{
      b.innerHTML='Đang giao dịch (tạm giữ) '+quantity(response.held.get(response.products[i].sku));
    });
  }
  const day=s=>esc(s.slice(0,10).split('-').reverse().join('/'));
  results.addEventListener('click',async e=>{
    const button=e.target.closest('[data-docs]');
    if(!button||!data)return;
    const article=button.closest('article'), p=data.products[Number(article.dataset.row)];
    const open=button.getAttribute('aria-expanded')==='true';
    article.querySelectorAll('[data-docs]').forEach(b=>b.setAttribute('aria-expanded','false'));
    article.querySelector('section')?.remove();
    if(open)return;
    button.setAttribute('aria-expanded','true');
    const panel=document.createElement('section');
    panel.setAttribute('aria-live','polite');
    panel.textContent='Đang tải chứng từ…';
    article.append(panel);
    const kind=button.dataset.docs, wh=button.dataset.wh;
    const current=()=>dialog.open && results.contains(panel);
    try{
      let rows=[], title='', note='';
      if(kind==='incoming'){
        const r=await fresh('/inventory/lookup?q='+encodeURIComponent(p.sku));
        if(!current())return;
        const incoming=r.products.find(x=>x.sku===p.sku)?.incoming;
        if(!incoming)throw new Error();
        const orders=incoming.orders.filter(o=>o.orderId);
        title='Đơn mua chờ về · '+fmtNum(incoming.qty,4);
        rows=orders.map(o=>{
          const no=esc([o.internalNo,o.ticketNumber].filter(Boolean).join(' · ')||'Đơn mua');
          const link=can('page.purchases')?'<a href="#/purchases/'+encodeURIComponent(o.orderId)+'">'+no+'</a>':no;
          return link+' · '+esc(o.supplierName||'NCC')+' · '+(o.arrivalDate?'Hẹn '+day(o.arrivalDate):'Chưa hẹn')+' · <b>'+fmtNum(o.qty,4)+'</b>';
        });
        if(!orders.length&&p.stock?.[wh]>0&&incoming.qty===0)throw new Error();
        if(incoming.qty>0&&!orders.length)note='Tài khoản chỉ được xem tổng số lượng.';
        else if(incoming.qty!==p.stock?.[wh])note='Số liệu khác lúc tìm kiếm. Vui lòng tra lại để đối chiếu.';
      }else{
        const r=await fresh(holdsPath([p])+'&docs=1');
        if(!current())return;
        const h=r.items.find(x=>x.sku===p.sku);
        if(!h)throw new Error();
        (data.held??=new Map()).set(p.sku,h.held);
        article.querySelector('[data-docs="held"]').innerHTML='Đang giao dịch (tạm giữ) '+quantity(h.held);
        const docs=h.docs.filter(d=>!wh||d.warehouseId===wh);
        const labels={quotes:'Báo giá',orders:'Đơn hàng',contracts:'HĐKT'};
        title=wh?'Chứng từ tạm giữ tại '+data.warehouses.find(w=>w.id===wh).name:'Đang giao dịch · '+fmtNum(h.held,4);
        rows=docs.map(d=>{
          if(!Object.hasOwn(labels,d.kind))throw new Error();
          return '<a href="#/'+d.kind+'/'+encodeURIComponent(d.id)+'">'+labels[d.kind]+' '+esc(d.no)+'</a> · '+esc(d.warehouse||'Giữ chung')+
            (d.expiresAt?' · Đến '+esc(new Date(d.expiresAt).toLocaleDateString('vi-VN')):'')+' · <b>'+fmtNum(d.qty,4)+'</b>';
        });
        if(wh)note='Chỉ liệt kê chứng từ giữ tại kho này trong quyền xem. Xem giữ chung ở mục Đang giao dịch.';
        else if(h.held>docs.reduce((n,d)=>n+d.qty,0)+0.0005)note='Một phần số lượng nằm ngoài phạm vi xem chi tiết.';
      }
      panel.innerHTML='<b>'+esc(title)+'</b>'+(rows.length?'<ul><li>'+rows.join('</li><li>')+'</li></ul>':note?'':'<p>Không có chứng từ liên quan.</p>')+
        (note?'<small>'+esc(note)+'</small>':'');
    }catch{
      if(current())panel.textContent='Chưa tải được chứng từ. Đóng và bấm lại để thử.';
    }
  });
  function render() {
    if(!data || !dialog.open)return;
    results.innerHTML=data.products.map((p,i)=>{
      const price=seesPrices() && policy.value ? priceOf(p,policy.value) : null;
      const stores=data.warehouses.filter(w=>w.kind==='stock'||(w.kind==='supplier'&&hasSupplierStock(p))||w.kind==='incoming');
      const stock=stores.map(w=>{
        const n=p.stock?.[w.id];
        return chip(w.kind==='incoming'?'incoming':w.kind==='stock'?'stock':'',w.name,n,w.id);
      }).join('')+chip('held','Đang giao dịch (tạm giữ)',data.held?.get(p.sku));
      const at=p.stockUpdatedAt||data.observedAt;
      return '<article data-row="'+i+'"><div><b>'+esc(p.name)+'</b>'+(seesPrices()?'<strong>'+(price===null?'Chưa có giá':money(price))+'</strong>':'')+
        (can('page.quotes')?'<button type="button" class="btn primary small" data-add-quote="'+esc(p.sku)+'">+ Báo giá</button> ':'')+
        '</div><small>'+esc(p.sku)+(p.unit?' · '+esc(p.unit):'')+(price!==null&&p.taxBasis?' · '+esc(p.taxBasis):'')+'</small>'+
        '<div class="lookup-stock">'+(stock||'Chưa có dữ liệu tồn kho')+'</div>'+
        (at?'<small>Cập nhật '+esc(new Date(at).toLocaleString('vi-VN'))+'</small>':'')+'</article>';
    }).join('');
    updateTray();
    results.scrollTop=0;
  }
  policy.onchange=render;
  query.addEventListener('input',()=>{
    clearTimeout(timer);
    const id=++generation, q=query.value.trim(), selected=policy.value||preferred();
    data=null;
    results.replaceChildren();
    policy.parentElement.hidden=true;
    status.textContent=q?'Đang tìm…':'Nhập tên hoặc mã sản phẩm.';
    if(!q)return;
    timer=setTimeout(async()=>{
      try {
        const response=await api('/products?limit=30&q='+encodeURIComponent(q));
        if(id!==generation||!dialog.open)return;
        data=response;
        const policies=seesPrices()?data.policies||[]:[];
        policy.replaceChildren(...policies.map(p=>new Option(p.name,p.id)));
        if(policies.some(p=>p.id===selected))policy.value=selected;
        policy.parentElement.hidden=!policies.length||!data.products.length;
        status.textContent=!data.products.length?'Không tìm thấy sản phẩm.':
          (data.total>data.products.length?'Hiện '+data.products.length+'/'+data.total+' kết quả. Nhập thêm để thu hẹp. ': '')+
          'Tồn tại kho chưa trừ hàng đang giữ. Bấm số lượng để xem chứng từ. Dấu — là chưa có dữ liệu.';
        render();
        loadHolds(response);
      } catch {
        if(id===generation&&dialog.open)status.textContent='Không tải được sản phẩm. Nhấn Enter để thử lại.';
      }
    },200);
  });
  query.onkeydown=e=>{
    if(e.isComposing)return;
    if(e.key==='Escape'){e.preventDefault();dismiss();}
    if(e.key==='Enter'){e.preventDefault();query.dispatchEvent(new Event('input'));}
  };
}
