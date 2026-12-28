// Only presentation overrides are stored. Never copy a quote or customer into storage.
const colors = { '': 'Theo mẫu gốc', '#153e78': 'Xanh đậm', '#11644e': 'Xanh lá', '#932239': 'Đỏ rượu', '#171717': 'Đen' };
const formats = { a4: 'PDF A4', quick: 'In nhanh', sale: 'PDF cho Sale (8 cột)' };
const fields = { title: ['Tiêu đề', 40], intro: ['Lời cảm ơn', 110], lead: ['Lời giới thiệu', 110], signer: ['Chức danh người ký', 28] };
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
  return out;
}

export function readTemplate(id,type,format,template) {
  if (!id) return null;
  try {
    const raw = localStorage.getItem(key(id,type,format,template));
    return raw ? cleanTemplate(JSON.parse(raw)) : null;
  } catch { return null; }
}

export function editTemplate({id,type,template,current,toast}) {
  const label=template==='sale'?'Sale · '+type:type;
  const dlg = document.createElement('dialog');
  dlg.className = 'quote-print-editor';
  dlg.setAttribute('aria-labelledby','qpe-heading');
  dlg.innerHTML = `<form method="dialog">
    <header><h2 id="qpe-heading">Chỉnh sửa mẫu in báo giá</h2><button type="button" class="btn ghost" aria-label="Đóng">✕</button></header>
    <p class="muted scope"></p>
    <section><div class="qpe-fields">
      <label>Kiểu in<select name="format"></select></label>
      ${Object.entries(fields).map(([name,[label,max]])=>`<label>${label}${max>50?`<textarea name="${name}" maxlength="${max}" rows="2" placeholder="Để trống để ẩn"></textarea>`:`<input name="${name}" maxlength="${max}" autocomplete="off" required>`}</label>`).join('')}
      <label>Màu tiêu đề<select name="color"></select></label>
    </div><aside><strong>Xem trước bố cục</strong>
      <article><b></b><p>Kính gửi Quý khách hàng</p><p></p><p></p><div>Danh sách sản phẩm và tổng tiền</div><small></small></article>
      <p class="muted">Thông tin công ty, giá, thuế và điều khoản lấy từ báo giá đã duyệt.</p>
    </aside></section>
    <p role="alert"></p>
    <footer><button type="button" class="btn ghost reset">Khôi phục mẫu gốc</button><button type="button" class="btn secondary cancel">Hủy</button><button type="submit" class="btn primary">Lưu mẫu</button></footer>
  </form>`;
  const find = s=>dlg.querySelector(s), form=find('form'), controls=form.elements;
  const names=[...Object.keys(fields),'color'];
  find('.scope').textContent=label+' · Chỉ lưu cho tài khoản này trên trình duyệt này. PDF A4 dùng chung cho cả bản ẩn CK nếu có.';
  for(const [name,label] of Object.entries(formats)) controls.format.add(new Option(label,name));
  for(const [value,label] of Object.entries(colors)) controls.color.add(new Option(label,value));
  const values=()=>Object.fromEntries(names.map(k=>[k,controls[k].value]));
  const preview=()=>{
    const v=values(), title=find('article b');
    title.textContent=v.title; title.style.color=v.color||'#153e78';
    find('article p:nth-of-type(2)').textContent=v.intro;
    find('article p:nth-of-type(3)').textContent=v.lead;
    find('article small').textContent=v.signer;
    find('[role=alert]').textContent='';
  };
  let format='a4';
  const display=data=>{for(const k of names)controls[k].value=data[k];preview();};
  const load=()=>display(readTemplate(id,type,format,template)||original(type,format));
  const dirty=()=>JSON.stringify(values())!==JSON.stringify(readTemplate(id,type,format,template)||original(type,format));
  controls.format.onchange=()=>{
    if(dirty()&&!confirm('Bỏ thay đổi chưa lưu để chuyển kiểu in?')){controls.format.value=format;return;}
    format=controls.format.value;load();
  };
  form.oninput=preview;
  find('.reset').onclick=()=>{display(original(type,format));find('[role=alert]').textContent='Bấm Lưu mẫu để khôi phục.';};
  find('.cancel').onclick=find('header button').onclick=()=>dlg.close();
  form.onsubmit=e=>{
    e.preventDefault();
    try {
      if(!current())throw Error('Báo giá hoặc tài khoản đã thay đổi. Mở lại mẫu in.');
      const data=cleanTemplate(values());
      if(JSON.stringify(data)===JSON.stringify(original(type,format)))localStorage.removeItem(key(id,type,format,template));
      else localStorage.setItem(key(id,type,format,template),JSON.stringify(data));
      dlg.close();toast('Đã lưu mẫu '+formats[format]+' · '+label+' trên trình duyệt này.');
    } catch(err){find('[role=alert]').textContent=err instanceof DOMException?'Trình duyệt không cho lưu mẫu.':err.message;}
  };
  dlg.onclose=()=>dlg.remove();
  dlg.onkeydown=e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();e.stopPropagation();form.requestSubmit();}};
  load(); document.body.append(dlg); dlg.showModal();
}
