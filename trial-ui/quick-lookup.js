/** Read-only catalogue search. No quote, customer or payment state. */
export function installQuickLookup({api,esc,fmtNum,money,seesPrices,priceOf,preferred,session,hasSupplierStock}) {
  const byId=id=>document.getElementById(id);
  const launcher=byId('chat-launcher'), menu=byId('contact-actions');
  const dialog=byId('lookup-dialog'), query=byId('lookup-query'), policy=byId('lookup-policy');
  const status=dialog.querySelector('[role=status]'), results=byId('lookup-results');
  let timer, generation=0, data;
  function reset() {
    clearTimeout(timer);
    generation++;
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
  function render() {
    if(!data || !dialog.open)return;
    results.innerHTML=data.products.map(p=>{
      const price=seesPrices() && policy.value ? priceOf(p,policy.value) : null;
      const stores=data.warehouses.filter(w=>w.kind==='stock'||(w.kind==='supplier'&&hasSupplierStock(p))||w.kind==='incoming');
      const stock=stores.map(w=>{
        const n=p.stock?.[w.id];
        const quantity=Number.isFinite(n)?'<b>'+fmtNum(n,4)+'</b>':'—';
        return '<span>'+esc(w.name)+' '+quantity+'</span>';
      }).join('');
      const at=p.stockUpdatedAt||data.observedAt;
      return '<article><div><b>'+esc(p.name)+'</b>'+(seesPrices()?'<strong>'+(price===null?'Chưa có giá':money(price))+'</strong>':'')+'</div>'+
        '<small>'+esc(p.sku)+(p.unit?' · '+esc(p.unit):'')+(price!==null&&p.taxBasis?' · '+esc(p.taxBasis):'')+'</small>'+
        '<div class="lookup-stock">'+(stock||'Chưa có dữ liệu tồn kho')+'</div>'+
        (at?'<small>Cập nhật '+esc(new Date(at).toLocaleString('vi-VN'))+'</small>':'')+'</article>';
    }).join('');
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
          'Tồn tại kho chưa trừ hàng đang giữ. Dấu — là chưa có dữ liệu.';
        render();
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
