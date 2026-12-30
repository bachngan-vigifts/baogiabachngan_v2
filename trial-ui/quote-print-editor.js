// Only presentation overrides are stored. Never copy a quote or customer into storage.
const colors = { '': 'Theo mẫu gốc', '#153e78': 'Xanh đậm', '#11644e': 'Xanh lá', '#932239': 'Đỏ rượu', '#171717': 'Đen' };
const formats = { a4: 'PDF A4', quick: 'In nhanh', sale: 'PDF cho Sale (8 cột)' };
const fields = { title: ['Tiêu đề', 40], intro: ['Lời cảm ơn', 110], lead: ['Lời giới thiệu', 110], signer: ['Chức danh người ký', 28] };
// Optional formatting per label. Only differences from the approved look are stored.
export const styleDefaults = {
  title: { bold: true, italic: false, align: 'center', scale: 100 }, intro: { bold: false, italic: false, align: 'left', scale: 100 },
  lead: { bold: false, italic: false, align: 'left', scale: 100 }, signer: { bold: true, italic: false, scale: 100 }
};
const scales = [80, 90, 100, 110, 120], aligns = ['left', 'center', 'right'];
function tidyStyles(styles) {
  if (styles === undefined) return null;
  if (!styles || typeof styles !== 'object' || Array.isArray(styles)) throw Error('Định dạng mẫu in không hợp lệ.');
  const out = {};
  for (const [name, defaults] of Object.entries(styleDefaults)) {
    if (styles[name] === undefined) continue;
    const diff = {};
    for (const [prop, normal] of Object.entries(defaults)) {
      const value = styles[name]?.[prop];
      if (value === undefined || value === normal) continue;
      if (prop === 'scale' ? !scales.includes(value) : prop === 'align' ? !aligns.includes(value) : typeof value !== 'boolean') throw Error('Định dạng mẫu in không hợp lệ.');
      diff[prop] = value;
    }
    if (Object.keys(diff).length) out[name] = diff;
  }
  return Object.keys(out).length ? out : null;
}
// Sale documents can share a seller type with regular quotes. The PDF for Sale
// is also available on regular quotes, so output format alone is insufficient.
// Do not reuse v1 keys, whose source document cannot be determined.
const key = (id,type,format,template) =>
  ['bn-quote-print-v2',encodeURIComponent(id),template==='sale'?'sale':'regular',type,format].join('/');

export function original(type, format) {
  const quick = format === 'quick';
  return {
    title: quick || (type === 'HRC' && format === 'a4') ? 'BẢNG BÁO GIÁ' : 'BẢNG CHÀO GIÁ',
    intro: quick ? '' : 'Rất cảm ơn sự quan tâm của Quý khách đến sản phẩm của Công ty chúng tôi.',
    lead: quick ? '' : 'Theo yêu cầu của Quý khách, chúng tôi xin gửi bảng chào giá các sản phẩm'+(type==='HRC' && format==='a4'?' sứ':'')+' theo chi tiết như sau:',
    signer: quick ? 'NGƯỜI LẬP BÁO GIÁ' : 'Phụ trách kinh doanh',
    color: ''
  };
}

export function cleanTemplate(data) {
  const out = {};
  for (const [name,[label,max]] of Object.entries(fields)) {
    if (typeof data?.[name] !== 'string') throw Error('Mẫu in không hợp lệ.');
    const value = data[name].normalize('NFC').replace(/\s+/g,' ').trim();
    if ((!value && ['title','signer'].includes(name)) || value.length > max ||
        !/^[\p{L}\p{N} .,!?&()'’“”+%/:–—\-]*$/u.test(value) || /\S{31}/u.test(value))
      throw Error(label+' cần dùng chữ và dấu câu thông thường, tối đa '+max+' ký tự. Mỗi từ tối đa 30 ký tự.');
    out[name] = value;
  }
  if (typeof data.color!=='string'||!Object.hasOwn(colors,data.color)) throw Error('Chọn lại màu tiêu đề.');
  out.color = data.color;
  const styles = tidyStyles(data.styles);
  if (styles) out.styles = styles;
  return out;
}

export function readTemplate(id,type,format,template) {
  if (!id) return null;
  try {
    const raw = localStorage.getItem(key(id,type,format,template));
    return raw ? cleanTemplate(JSON.parse(raw)) : null;
  } catch { return null; }
}

/** Kiểu chữ cho In nhanh (HTML). Giá trị đã qua cleanTemplate / lựa chọn cố định nên không nhận CSS tự do. */
export function labelCss(layout, name) {
  const s = layout?.styles?.[name], out = [];
  if (name === 'title' && layout?.color) out.push('color:' + layout.color);
  if (s?.bold !== undefined) out.push('font-weight:' + (s.bold ? 700 : 400));
  if (s?.italic !== undefined) out.push('font-style:' + (s.italic ? 'italic' : 'normal'));
  if (s?.align) out.push('text-align:' + s.align);
  if (s?.scale) out.push('font-size:' + ({ title: 18 }[name] || 10.5) * s.scale / 100 + 'pt');
  return out.join(';');
}

// Trang in nằm trong shadow DOM: phông Arial chung của màn hình (ui-font.css) không được áp lên bản xem.
const PAGE_CSS=`
:host{display:block}
.qpe-wrap{position:relative;max-width:794px;margin:0 auto}
.qpe-sheet{display:grid;gap:16px}
.qpe-page{position:relative;background:#fff;box-shadow:0 1px 6px #15284233}
.qpe-page canvas{display:block;width:100%;height:auto}
.qpe-page.qpe-quick{width:794px;min-height:1123px;padding:53px 45px;box-sizing:border-box}
.qpe-spot{position:absolute;min-height:0;padding:0;border:0;border-radius:0;background:transparent;outline:1px dashed #7f9fc9;outline-offset:2px;cursor:text}
.qpe-spot:is(:hover,:focus-visible){background:#1d4ed814;outline:2px solid #1d4ed8}
textarea.qpe-inline{position:absolute;z-index:2;margin:0;padding:0;border:0;border-radius:0;outline:2px solid #1d4ed8;outline-offset:2px;background:#fff;color:#000;font-family:"Times New Roman",Times,serif;line-height:1.3;resize:none;overflow:hidden;box-sizing:border-box;min-height:0}`;
/** Khung chứa trang in; bản In nhanh dùng lại đúng style.css nên phải chờ tệp này tải xong. */
function pageHost(host){
  const root=host.attachShadow({mode:'open'}), style=document.createElement('style');style.textContent=PAGE_CSS;
  const wrap=document.createElement('div');wrap.className='qpe-wrap';wrap.innerHTML='<div class="qpe-sheet"></div>';
  const href=[...document.styleSheets].map(x=>x.href).find(x=>/\/style\.css(\?|$)/.test(x||''));
  let ready=Promise.resolve();
  if(href){const link=document.createElement('link');link.rel='stylesheet';link.href=href;ready=new Promise(done=>{link.onload=link.onerror=done;});root.append(link);}
  root.append(style,wrap);
  return {wrap,sheet:wrap.firstElementChild,ready};
}
const same = (a,b) => JSON.stringify(a)===JSON.stringify(b);

/**
 * Form sửa mẫu in, cùng khung với hồ sơ HĐKT: cột trái là nội dung, bên phải là trang A4 thật của báo giá đang mở.
 * `render({format,layout,hideDiscount,width})` vẽ bản xem; `onExport(format,hideDiscount)` xuất file sau khi đã lưu, form vẫn mở.
 */
export function editTemplate({id,type,template,current,toast,render,onExport}) {
  const label=template==='sale'?'Sale · '+type:type;
  const canHide=type!=='VIGIFTS';
  const dlg=document.createElement('dialog');
  dlg.className='modal xwide contract-docs quote-print-editor';
  dlg.setAttribute('aria-labelledby','qpe-heading');
  dlg.innerHTML=`<div class="modal-head"><div><span class="eyebrow"></span><h2 id="qpe-heading">Chỉnh sửa mẫu in báo giá</h2></div><button type="button" class="icon-btn" data-x aria-label="Đóng">×</button></div>
    <div class="modal-body cd-body">
      <form class="cd-form" id="qpe-form"><h3>Nội dung mẫu</h3>
        ${Object.entries(fields).map(([name,[text,max]])=>`<label><span>${text}</span>${max>50?`<textarea name="${name}" maxlength="${max}" rows="3" placeholder="Để trống để ẩn"></textarea>`:`<input name="${name}" maxlength="${max}" autocomplete="off" required>`}</label>`).join('')}
        <label><span>Màu tiêu đề</span><select name="color"></select></label>
        <p class="muted small">Thông tin công ty, sản phẩm, giá, thuế và ghi chú lấy từ báo giá đã duyệt, không sửa ở đây.</p>
        <p class="muted small">Mẫu lưu cho tài khoản này trên trình duyệt này, dùng cho mọi báo giá ${label}.</p>
      </form>
      <section class="cd-preview">
        <div class="cd-tabs chips" role="tablist" aria-label="Kiểu in">${Object.entries(formats).map(([name,text])=>`<button type="button" class="chip" role="tab" data-format="${name}">${text}</button>`).join('')}</div>
        <div class="cd-format qpe-tools" role="group" aria-label="Định dạng"><div class="cd-format-controls"><div class="cd-format-group">
          <label><span>Đang định dạng</span><select data-target>${Object.entries(fields).map(([name,[text]])=>`<option value="${name}">${text}</option>`).join('')}</select></label>
          <button type="button" class="btn secondary small" data-toggle="bold">Đậm</button>
          <button type="button" class="btn secondary small" data-toggle="italic">Nghiêng</button>
          <label><span>Căn lề</span><select data-align><option value="left">Căn trái</option><option value="center">Căn giữa</option><option value="right">Căn phải</option></select></label>
          <label><span>Cỡ chữ</span><select data-scale>${scales.map(n=>`<option value="${n}">${n}%</option>`).join('')}</select></label>
        </div>${canHide?'<label class="qpe-hide"><input type="checkbox" data-hide> Ẩn cột CK</label>':''}</div></div>
        <p class="muted small" data-status role="status" aria-live="polite"></p>
        <p class="qpe-error" role="alert" hidden></p>
        <div class="cd-frame qpe-frame" tabindex="0" role="region" aria-label="Bản xem trang in"><div data-pages></div></div>
      </section>
    </div>
    <div class="modal-foot"><button type="button" class="btn ghost reset">Khôi phục mẫu gốc</button><button type="button" class="btn secondary cancel">Hủy</button><button type="button" class="btn secondary" data-export-now>Lưu và xuất</button><button type="submit" form="qpe-form" class="btn primary">Lưu mẫu</button></div>`;
  const find=s=>dlg.querySelector(s), form=find('form'), controls=form.elements, frame=find('.qpe-frame'), {wrap,sheet,ready}=pageHost(find('[data-pages]'));
  const names=[...Object.keys(fields),'color'];
  find('.eyebrow').textContent=label;
  for(const [value,text] of Object.entries(colors)) controls.color.add(new Option(text,value));

  const base=f=>original(type,f), saved=f=>readTemplate(id,type,f,template)||base(f);
  const drafts=Object.fromEntries(Object.keys(formats).map(f=>[f,saved(f)]));
  const changed=f=>!same(drafts[f],saved(f));
  let format=template==='sale'?'sale':'a4', target='title', seq=0, timer=0, inline=null;
  const status=text=>{find('[data-status]').textContent=text;};
  const fail=text=>{const box=find('[role=alert]');box.textContent=text;box.hidden=!text;};
  const styleOf=name=>({...styleDefaults[name],...drafts[format].styles?.[name]});

  function syncTools(){
    const s=styleOf(target);
    find('[data-target]').value=target;
    for(const b of dlg.querySelectorAll('[data-toggle]'))b.setAttribute('aria-pressed',String(s[b.dataset.toggle]));
    find('[data-align]').closest('label').hidden=!s.align;
    find('[data-align]').value=s.align||'left';
    find('[data-scale]').value=String(s.scale);
    for(const tab of dlg.querySelectorAll('[data-format]')){
      const f=tab.dataset.format;
      tab.setAttribute('aria-selected',String(f===format));tab.classList.toggle('active',f===format);
      tab.textContent=formats[f]+(changed(f)?' •':'');
      tab.setAttribute('aria-label',formats[f]+(changed(f)?' (chưa lưu)':''));
    }
    const hide=find('.qpe-hide');if(hide)hide.hidden=format!=='a4';
    find('[data-export-now]').textContent=format==='quick'?'Lưu và in nhanh':'Lưu và tải PDF';
  }
  function setStyle(patch){
    const next=tidyStyles({...drafts[format].styles,[target]:{...styleOf(target),...patch}});
    const {styles,...rest}=drafts[format];
    drafts[format]=next?{...rest,styles:next}:rest;
    syncTools();draw();
  }

  // --- Bản xem
  const draw=(wait=0)=>{clearTimeout(timer);timer=setTimeout(paint,wait);};
  async function paint(){
    const run=++seq, shown=format, layout=same(drafts[shown],base(shown))?null:drafts[shown];
    if(!sheet.childElementCount)status('Đang dựng bản xem…');
    frame.setAttribute('aria-busy','true');
    try{
      const width=Math.max(620,Math.min(1240,Math.round(frame.clientWidth*Math.min(2,window.devicePixelRatio||1))));
      const [view]=await Promise.all([render({format:shown,layout,hideDiscount:!!find('[data-hide]')?.checked,width}),ready]);
      if(run!==seq||!dlg.isConnected)return;
      let count;
      if(view.html!==undefined){
        const page=document.createElement('div');page.className='qpe-page qpe-quick ps-root';page.innerHTML=view.html;
        sheet.replaceChildren(page);
        page.style.zoom=String(Math.min(1,sheet.clientWidth/794));
        const box=page.getBoundingClientRect();
        for(const el of page.querySelectorAll('[data-qpe]')){
          const r=el.getBoundingClientRect();
          hotspot(page,{name:el.dataset.qpe,x:(r.left-box.left)/box.width,y:(r.top-box.top)/box.height,w:r.width/box.width,h:r.height/box.height,size:parseFloat(getComputedStyle(el).fontSize)*box.width/794/box.height});
        }
      }else{
        count=view.pages.length;
        const pages=view.pages.map((canvas,i)=>{
          const page=document.createElement('div');page.className='qpe-page';
          canvas.setAttribute('role','img');canvas.setAttribute('aria-label','Trang '+(i+1)+' / '+count);
          page.append(canvas);for(const f of view.fields)if(f.page===i)hotspot(page,f);
          return page;
        });
        sheet.replaceChildren(...pages);
      }
      status((count?count+' trang A4 · ':'Trình duyệt tự ngắt trang khi in · ')+'Bấm vào khung nét đứt để sửa chữ ngay trên trang.');
      if(inline)placeInline();
    }catch(error){
      if(run!==seq||!dlg.isConnected)return;
      console.error(error);sheet.replaceChildren();closeInline();status('Chưa dựng được bản xem: '+(error?.message||'thử lại sau.'));
    }finally{if(run===seq)frame.removeAttribute('aria-busy');}
  }
  const percent=n=>(n*100).toFixed(3)+'%';
  function hotspot(page,f){
    const b=document.createElement('button');b.type='button';b.className='qpe-spot';b.dataset.spot=f.name;b._field=f;
    b.title='Sửa '+fields[f.name][0].toLowerCase();b.setAttribute('aria-label',b.title);
    Object.assign(b.style,{left:percent(f.x),top:percent(f.y),width:percent(f.w),height:percent(f.h)});
    b.onclick=()=>openInline(f.name);
    page.append(b);
  }

  // --- Sửa ngay trên trang: ô nhập đặt đè lên đúng dòng chữ, dùng chung giá trị với cột trái.
  function openInline(name){
    target=name;syncTools();
    // Màn hẹp: chữ trên trang quá nhỏ để gõ, đưa về ô lớn ở phần nội dung.
    if(sheet.clientWidth<600){controls[name].focus();controls[name].scrollIntoView({block:'center'});return;}
    closeInline();
    inline=document.createElement('textarea');inline.className='qpe-inline';inline.rows=1;inline.dataset.name=name;
    inline.maxLength=fields[name][1];inline.value=controls[name].value;inline.setAttribute('aria-label',fields[name][0]);
    inline.oninput=()=>{inline.value=inline.value.replace(/\n/g,' ');controls[name].value=inline.value;readForm();placeInline();};
    inline.onkeydown=e=>{if(e.key==='Enter'||e.key==='Escape'){e.preventDefault();e.stopPropagation();closeInline();sheet.querySelector(`[data-spot="${name}"]`)?.focus();}};
    inline.onblur=e=>{if(!e.relatedTarget?.closest?.('.qpe-tools'))closeInline();};
    wrap.append(inline);placeInline();inline.focus();inline.select();
  }
  function placeInline(){
    const spot=sheet.querySelector(`[data-spot="${inline.dataset.name}"]`);if(!spot)return;
    const r=spot.getBoundingClientRect(), box=wrap.getBoundingClientRect(), page=spot.parentElement.getBoundingClientRect(), s=styleOf(inline.dataset.name);
    Object.assign(inline.style,{left:r.left-box.left+'px',top:r.top-box.top+'px',width:r.width+'px',
      fontWeight:s.bold?700:400,fontStyle:s.italic?'italic':'normal',textAlign:s.align||(format==='quick'||type!=='B2B'?'center':'right')});
    inline.style.setProperty('font-size',spot._field.size*page.height+'px','important');
    inline.style.height='0';inline.style.height=Math.max(r.height,inline.scrollHeight+2)+'px';
  }
  function closeInline(){const el=inline;inline=null;el?.remove();}

  // --- Nội dung
  function showForm(){for(const k of names)controls[k].value=drafts[format][k];}
  function readForm(){
    const {styles}=drafts[format];
    drafts[format]={...Object.fromEntries(names.map(k=>[k,controls[k].value])),...(styles?{styles}:{})};
    fail('');syncTools();draw(180);
  }
  function show(next){closeInline();format=next;fail('');showForm();syncTools();sheet.replaceChildren();draw();}
  form.oninput=readForm;
  form.addEventListener('focusin',e=>{if(fields[e.target.name]){target=e.target.name;syncTools();}});
  find('[data-target]').onchange=e=>{closeInline();target=e.target.value;syncTools();};
  for(const b of dlg.querySelectorAll('[data-toggle]')){b.onmousedown=e=>e.preventDefault();b.onclick=()=>setStyle({[b.dataset.toggle]:!styleOf(target)[b.dataset.toggle]});}
  find('[data-align]').onchange=e=>setStyle({align:e.target.value});
  find('[data-scale]').onchange=e=>setStyle({scale:Number(e.target.value)});
  if(find('[data-hide]'))find('[data-hide]').onchange=()=>draw();
  for(const tab of dlg.querySelectorAll('[data-format]'))tab.onclick=()=>{if(tab.dataset.format!==format)show(tab.dataset.format);};
  find('.reset').onclick=()=>{drafts[format]=base(format);closeInline();showForm();fail('');syncTools();draw();status('Đã đưa về mẫu gốc. Bấm Lưu mẫu để áp dụng.');};

  // --- Lưu / đóng
  function save(){
    let at=format;
    try{
      if(!current())throw Error('Báo giá hoặc tài khoản đã thay đổi. Mở lại mẫu in.');
      const clean={};
      for(const f of Object.keys(formats))if(changed(f)){at=f;clean[f]=cleanTemplate(drafts[f]);}
      for(const [f,data] of Object.entries(clean)){
        if(same(data,base(f)))localStorage.removeItem(key(id,type,f,template));
        else localStorage.setItem(key(id,type,f,template),JSON.stringify(data));
        drafts[f]=data;
      }
      return true;
    }catch(err){
      if(at!==format)show(at);
      fail(err instanceof DOMException?'Trình duyệt không cho lưu mẫu.':err.message);return false;
    }
  }
  const leave=()=>{if(!Object.keys(formats).some(changed)||confirm('Bỏ các thay đổi chưa lưu của mẫu in?'))dlg.close();};
  find('.cancel').onclick=find('[data-x]').onclick=leave;
  dlg.oncancel=e=>{e.preventDefault();leave();};
  form.onsubmit=e=>{e.preventDefault();if(!save())return;dlg.close();toast('Đã lưu mẫu in báo giá '+label+' trên trình duyệt này.');};
  // Giữ form mở khi xuất: đóng form sẽ cho phép tự làm mới dữ liệu nạp lại báo giá, và bước xác minh trước khi xuất sẽ từ chối.
  find('[data-export-now]').onclick=async e=>{
    const button=e.currentTarget;
    if(!form.reportValidity()||!save())return;
    syncTools();button.disabled=true;
    try{await onExport(format,!!find('[data-hide]')?.checked);}finally{button.disabled=false;}
  };
  dlg.onkeydown=e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();e.stopPropagation();form.requestSubmit();}};
  let lastWidth=0;
  const resize=new ResizeObserver(()=>{if(Math.abs(frame.clientWidth-lastWidth)<4)return;lastWidth=frame.clientWidth;draw(120);});
  dlg.onclose=()=>{seq++;clearTimeout(timer);resize.disconnect();dlg.remove();};
  showForm();syncTools();document.body.append(dlg);dlg.showModal();
  lastWidth=frame.clientWidth;resize.observe(frame);draw();
}
