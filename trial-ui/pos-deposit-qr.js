/** Deposit QR identity survives expiry and uncertain responses; renewal never changes its reference. */
export function depositQrControls({el,button,modal,api,money,input,method,confirmed,total,payload,owner,changed,restore=null,externalSelected=()=>false}) {
  const box=el('div','pos-deposit-controls'),presets=el('div','pos-deposit-presets'),status=el('p','pos-note');
  let request=restore?.id?{...restore,paid:false}:null,attempt=restore?.creationAttempt??null,state='unknown',creating=false,polling=false,disposed=false,qrModal=null,lastError='';
  const identity=()=>JSON.stringify({owner:owner(),cart:payload(),total:total(),amount:Number(input.value)});
  let lastIdentity=identity();
  const matches=()=>request&&request.identity===identity();
  const valid=()=>input.value!==''&&Number.isSafeInteger(Number(input.value))&&Number(input.value)>0&&Number(input.value)<=total();
  const sameOwner=()=>{const known=request?.identity||attempt?.identity;try{return !known||JSON.parse(known).owner===owner();}catch{return false;}};
  const choices=[30,50,100].map(percent=>button(percent+'%','btn secondary small',()=>{
    const due=total();
    if(!(due>0))return;
    input.value=String(Math.round(due*percent/100));
    input.dispatchEvent(new Event('input',{bubbles:true}));
  }));
  presets.append(...choices);
  async function check(d){
    try{
      const result=await api('/pos/qr/'+d.id+'/status');
      if(disposed||request!==d||!sameOwner())return 'unknown';
      if(typeof result.paid!=='boolean'||typeof result.consumed!=='boolean')throw Error('Trạng thái chưa rõ');
      if(typeof result.expiresAt==='string')d.expiresAt=result.expiresAt;
      if(d.paid && result.paid && !result.consumed && !result.requiresReconciliation)return 'paid';
      if(result.consumed||result.requiresReconciliation){state='blocked';d.paid=false;d.review=!!result.requiresReconciliation;confirmed.checked=false;}
      else if(result.paid){d.paid=true;state='paid';if(matches()){method.value='transfer';confirmed.checked=true;}}
      else {d.paid=false;confirmed.checked=false;state=Date.parse(d.expiresAt)<=Date.now()?'expired':'waiting';}
      if(state!=='waiting'&&qrModal?.dlg.open)qrModal.close();
      changed();refresh();return state;
    }catch{if(request===d&&!d.paid){state='unknown';if(qrModal?.dlg.open)qrModal.close();refresh();}return 'unknown';}
  }
  async function showQr(d){
    if(method.value!=='transfer'||!matches()||state!=='waiting'||Date.parse(d.expiresAt)<=Date.now())return;
    const m=modal('QR thanh toán tiền cọc'),image=el('img','pos-qr');image.src=d.url;image.alt='QR chuyển khoản tiền cọc';
    const message=el('p','pos-note','SePay sẽ tự xác nhận khi tiền vào đúng tài khoản, nội dung và số tiền.'),target=el('select');target.setAttribute('aria-label','Cửa hàng nhận QR tiền cọc');
    m.dlg.className += ' pos-deposit-qr-modal';
    message.setAttribute('role','status');
    m.body.append(el('strong','pos-deposit-qr-amount',money(d.amount)),image,el('p','pos-deposit-qr-reference',d.content),message,target);
    target.hidden=true;
    const send=button('Gửi QR sang điện thoại NVBH','btn primary',async()=>{
      send.disabled=true;try{if(!matches()||request!==d||!target.value||await check(d)!=='waiting')return;
        await api('/pos/qr/'+d.id+'/share','POST',{targetRegisterId:target.value,key:crypto.randomUUID()});message.textContent='Đã gửi QR tiền cọc tới điện thoại NVBH.';
      }catch(e){message.textContent=e.message;}finally{send.disabled=false;}
    });send.disabled=true;
    m.body.append(send);
    if(qrModal?.dlg.open)qrModal.close();qrModal=m;m.show();
    // Phone destinations are optional. Never keep a verified QR hidden while this lookup is slow.
    void (async()=>{
      try{
        const options=await api('/pos/qr/'+d.id+'/share-options');
        if(disposed||qrModal!==m||!m.dlg.open||!matches()||request!==d||state!=='waiting'||Date.parse(d.expiresAt)<=Date.now())return;
        for(const o of options.options)target.append(Object.assign(el('option','',o.name),{value:o.id}));
        if(options.chooseStore)target.prepend(Object.assign(el('option','','Chọn cửa hàng nhận QR'),{value:'',selected:true}));
        target.hidden=!options.chooseStore;send.disabled=!options.options.length;
      }catch(e){if(!disposed&&qrModal===m&&m.dlg.open)message.textContent='QR đã sẵn sàng. Chưa tải được nơi nhận QR trên điện thoại: '+e.message;}
    })();
  }
  function verifyExpired(d){
    const m=modal('Kiểm tra tiền cọc trước khi dùng lại QR'),label=el('label','pos-note'),verified=el('input');verified.type='checkbox';
    label.append(verified,document.createTextNode(' Tôi đã kiểm tra tài khoản nhận và xác nhận chưa nhận khoản cọc này'));
    const note=el('p','pos-note','QR đã hết hạn. Chưa có báo tiền từ SePay không có nghĩa là khách chưa chuyển. Không yêu cầu khách trả lại nếu đã chuyển hoặc chưa kiểm tra được.');
    const renew=button('Dùng lại mã sau khi kiểm tra','btn secondary',async()=>{
      if(!verified.checked||!matches())return;renew.disabled=true;
      try{
        if(await check(d)!=='expired'){m.close();return;}
        const r=await api('/pos/qr/'+d.id+'/renew','POST',{...payload(),depositAmount:d.amount,confirmedUnpaid:true});
        if(disposed||request!==d)return;
        request={...r,identity:d.identity};changed();m.close();
        if(await check(request)==='waiting')await showQr(request);
      }catch(e){note.textContent=e.message||'Chưa xác minh được. Không yêu cầu khách chuyển lại.';await check(d);}finally{renew.disabled=!verified.checked;}
    });renew.disabled=true;verified.addEventListener('change',()=>renew.disabled=!verified.checked);
    m.body.append(note,label,renew,button('Đóng','btn secondary',()=>m.close()));m.show();
  }
  const create=button('Tạo / gửi mã thanh toán','btn secondary',async()=>{
    if(externalSelected()||method.value!=='transfer'||creating||!valid()||!sameOwner()||(matches()&&request.paid)||state==='blocked')return;
    creating=true;lastError='';refresh();
    try{
      if(!request){
        // Persist before the request so a lost response (including reload) retries the SAME key/body.
        if(!attempt)attempt={identity:identity(),body:{...payload(),depositAmount:Number(input.value),key:crypto.randomUUID()}};
        changed();
        const d=await api('/pos/qr','POST',attempt.body);
        if(disposed)return;request={...d,identity:attempt.identity};state='unknown';changed();
      }
      const d=request,result=await check(d);
      if(!matches())return;
      if(result==='expired')verifyExpired(d);
      else if(result==='waiting')await showQr(d);
    }catch(e){
      state='unknown';
      if(!request&&e.code==='POS_DEPOSIT_QR_NOT_CREATED'){
        attempt=null;lastError=e.message||'Chưa tạo được QR. Kiểm tra thông tin rồi thử lại.';changed();
      }else lastError=e.message||'Chưa rõ kết quả tạo mã. Kiểm tra lại, không yêu cầu khách trả lần nữa.';
    }
    finally{creating=false;refresh();}
  });
  // Switching sale modes temporarily detaches the same deposit editor.
  // Restart polling on remount or QR creation without keeping abandoned editors alive.
  let timer=null;
  function refresh(){
    if(!disposed && request && state!=='blocked' && timer===null)timer=setInterval(poll,2000);
    for(const choice of choices)choice.disabled=!(total()>0);
    status.className='pos-note'+(lastError&&!request?' pos-deposit-error':'');
    create.hidden=method.value!=='transfer'||externalSelected();
    box.className='pos-deposit-controls'+(create.hidden?' is-cash':'');
    if(create.hidden&&qrModal?.dlg.open)qrModal.close();
    const current=identity();if(current!==lastIdentity){confirmed.checked=!!(matches()&&request.paid&&method.value==='transfer');lastIdentity=current;}
    create.disabled=externalSelected()||creating||!valid()||!sameOwner()||!!(matches()&&request.paid)||state==='blocked';
    create.textContent=creating?'Đang kiểm tra / tạo QR…':matches()&&request.paid?'Đã nhận tiền cọc':request&&(state!=='waiting'||Date.parse(request.expiresAt)<=Date.now())?'Kiểm tra trạng thái QR':attempt&&!request?'Kiểm tra kết quả tạo QR':'Tạo / gửi mã thanh toán';
    if(externalSelected())status.textContent='Đã chọn giao dịch SePay. Không cần QR.';
    else if(creating)status.textContent='Đang tạo / kiểm tra QR…';
    else if(lastError&&!request)status.textContent=lastError+(attempt?' Bấm lại nút trên để kiểm tra, không bắt khách chuyển thêm.':'');
    else if(request&&!matches())status.textContent=request.paid?'QR cũ đã nhận tiền cho giỏ trước. Khôi phục giỏ cũ, không thu lại.':'Giỏ hoặc tiền cọc đã đổi so với QR. Tạo lại QR cho giỏ mới.';
    else if(state==='blocked')status.textContent=request?.review?'Cần đối soát tiền cọc với quản lý. Không yêu cầu khách chuyển lại.':'QR này đã được dùng. Không bắt khách chuyển lại; báo quản lý kiểm tra.';
    else if(request&&state==='paid')status.textContent='✓ SePay đã xác nhận nhận đủ tiền cọc. Bấm Kiểm tra lại để ra đơn.';
    else if(request&&state==='unknown')status.textContent='Mất kết nối, chưa kiểm tra được QR. Không bắt khách chuyển thêm.';
    else if(request&&(state==='expired'||Date.parse(request.expiresAt)<=Date.now()))status.textContent='QR đã hết hạn, chưa thấy tiền về. Khách đã chuyển rồi? Bấm "Chọn khoản thu SePay".';
    else if(request&&state==='waiting')status.textContent='Đang chờ khách chuyển '+money(request.amount)+'. Tiền về sẽ tự xác nhận.';
    else if(request||attempt)status.textContent='Chưa rõ trạng thái QR. Bấm lại nút trên để kiểm tra.';
    else status.textContent=method.value==='transfer'?'Bấm nút trên để khách quét QR. Khách đã chuyển rồi? Bấm "Chọn khoản thu SePay".':'Chọn mức cọc hoặc nhập tiền.';
  }
  async function poll(){
    if(disposed||!input.isConnected||state==='blocked'||(request?.paid&&Date.parse(request.expiresAt)<=Date.now())){clearInterval(timer);timer=null;return;}
    if(polling||creating||!request||!sameOwner())return;
    polling=true;try{await check(request);}finally{polling=false;}
  }
  box.append(presets,create,status);refresh();
  return {box,refresh,adoptConfirmed(d){
    if(disposed||creating||polling||!valid()||method.value!=='transfer'||!sameOwner()||!d?.id||d.amount!==Number(input.value)||
       (request && request.id!==d.id) || (!request && attempt))return false;
    request={...d,identity:identity(),paid:true};attempt=null;state='paid';confirmed.checked=true;changed();refresh();return true;
  },snapshot:()=>request||attempt?{...request,creationAttempt:attempt}:null,requestId:()=>sameOwner()&&matches()&&state==='paid'&&request.paid?request.id:undefined,
    /** QR còn hạn đang chờ tiền, hoặc đã nhận tiền: không chọn giao dịch SePay khác (tránh thu hai lần). */
    busy:()=>!!request&&(request.paid||state==='paid'||state==='blocked'||(state!=='expired'&&Date.parse(request.expiresAt)>Date.now())),dispose:()=>{disposed=true;clearInterval(timer);}};
}
