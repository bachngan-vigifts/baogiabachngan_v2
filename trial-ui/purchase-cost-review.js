import { defaultCostDiscount, costModeOf, parsePurchaseCost, purchasePrice } from './quote-math.js';
const el = (tag, cls, text) => { const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n; };
const money = n => new Intl.NumberFormat('vi-VN').format(n) + ' đ';
/** Approval only needs costs for active product lines; explicit zero is a valid cost. */
export const missingPurchaseCost = row => !!(row.name || row.sku) && Number(row.qty) > 0 && !Number.isFinite(row.costPrice);

/** Existing CK is always preserved, including a manually entered percentage. No new stored flag needed. */
export function purchaseCostReviewRows(rows, products = []) {
  const bySku=new Map(products.map(p=>[String(p.sku||'').trim().toLowerCase(),p]));
  return rows.flatMap((row,index)=>{
    if(!(row.name||row.sku))return [];
    const product=bySku.get(String(row.sku||'').trim().toLowerCase());
    const suggested=defaultCostDiscount({...row,...product,name:product?.name||row.name,brand:product?.brand||row.brand,pattern:product?.pattern||row.pattern});
    const mode=costModeOf(row),existing=mode==='manual'?row.costPrice:row.purchaseDiscount;
    const value=Number.isFinite(existing)?existing:mode==='discount'?suggested:null;
    return [{index,row,mode,value,suggested,kept:Number.isFinite(existing)}];
  });
}

const fold = v => String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/gi,'d').toLowerCase();
/** Plain text for the quote's existing supplierInfo field; the supplier id is never stored. */
export function supplierInfoText(supplier, contacts = []) {
  const c=contacts.find(x=>x&&(x.name||x.phone))||{},phone=c.phone||supplier.phone||'';
  return [supplier.name,c.name?'Liên hệ: '+c.name:'',phone?'ĐT: '+phone:''].filter(Boolean).join(' · ');
}

/** Combobox over the supplier directory; selection stores contact details without a second visible field. */
function supplierPicker({ textarea, index, source, host }) {
  const box=el('div','purchase-cost-supplier-pick'),input=el('input'),list=el('ul','purchase-cost-supplier-list'),listId='pcs-'+index+'-'+Math.random().toString(36).slice(2,8);
  input.value=textarea.value;input.required=true;input.maxLength=2000;textarea.validationControl=input;
  input.type='text';input.autocomplete='off';input.placeholder='Chọn NCC đang có…';input.setAttribute('role','combobox');input.setAttribute('aria-autocomplete','list');input.setAttribute('aria-expanded','false');input.setAttribute('aria-controls',listId);input.setAttribute('aria-label','Chọn NCC đang có dòng '+(index+1));
  list.id=listId;list.setAttribute('role','listbox');list.setAttribute('aria-label','Nhà cung cấp');list.hidden=true;
  let items=[],active=-1,seq=0,pickVersion=0;
  const close=()=>{seq++;list.hidden=true;input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant');active=-1;};
  const mark=i=>{active=i;[...list.children].forEach((li,k)=>li.setAttribute('aria-selected',String(k===i)));const li=list.children[i];if(li&&i>=0){input.setAttribute('aria-activedescendant',li.id);li.scrollIntoView?.({block:'nearest'});}else input.removeAttribute('aria-activedescendant');};
  const pick=async s=>{close();const version=++pickVersion;input.value=s.name||'';textarea.value=supplierInfoText(s,s.contacts instanceof Array?s.contacts:[]);input.setCustomValidity('Đang tải thông tin NCC.');let contacts=s.contacts;if(!Array.isArray(contacts)){try{contacts=(await source.detail(s.id))?.contacts||[];}catch{contacts=[];}}if(version!==pickVersion)return;textarea.value=supplierInfoText(s,contacts);input.setCustomValidity('');input.focus();};
  const open=async()=>{const n=++seq,all=await source.list();if(n!==seq)return;const q=fold(input.value).trim();items=all.filter(s=>!q||fold([s.name,s.phone,s.taxCode].join(' ')).includes(q)).slice(0,8);
    list.replaceChildren(...(items.length?items.map((s,i)=>{const li=el('li','',s.name);li.id=listId+'-'+i;li.setAttribute('role','option');if(s.phone)li.append(el('small','muted',s.phone));li.addEventListener('mousedown',e=>e.preventDefault());li.addEventListener('click',()=>pick(s));return li;}):[Object.assign(el('li','muted purchase-cost-supplier-empty',all.length?'Không thấy NCC phù hợp. Nhập thông tin ngay trong ô này hoặc bấm “+ Thêm NCC”.':'Chưa tải được danh sách NCC. Có thể nhập thông tin ngay trong ô này.'),{role:'presentation'})]));
    list.hidden=false;input.setAttribute('aria-expanded','true');mark(-1);};
  input.addEventListener('input',()=>{pickVersion++;textarea.value=input.value;input.setCustomValidity('');open();});input.addEventListener('click',()=>{if(list.hidden)open();});
  input.addEventListener('keydown',e=>{
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(list.hidden){open();return;}if(items.length)mark(e.key==='ArrowDown'?Math.min(active+1,items.length-1):Math.max(active-1,0));}
    else if(e.key==='Enter'&&!list.hidden){e.preventDefault();if(items[active])pick(items[active]);}
    else if(e.key==='Escape'&&!list.hidden){e.preventDefault();e.stopPropagation();close();}
  });
  box.addEventListener('focusout',e=>{if(!box.contains(e.relatedTarget))close();});
  const row=el('div','purchase-cost-supplier-row');row.append(input);
  if(source.create){const add=el('button','btn secondary purchase-cost-supplier-add','+ Thêm NCC');add.type='button';add.setAttribute('aria-label','Thêm NCC mới cho dòng '+(index+1));
    add.addEventListener('click',async()=>{close();add.disabled=true;let created=null;try{created=await source.create(host);}finally{add.disabled=false;}if(created){source.invalidate();await pick(created);}else add.focus();});row.append(add);}
  box.append(row,list);return box;
}

/** Returns validated edits only after explicit Apply. Cancelling never mutates the quote. */
export function reviewPurchaseCosts(rows, products = [], { onlyMissing = false, approval = false, sale = false, suppliers = null } = {}) {
  const entries=purchaseCostReviewRows(rows,products).filter(entry=>!onlyMissing||missingPurchaseCost(entry.row)||(sale&&!String(entry.row.supplierInfo||'').trim())),dlg=el('dialog','modal purchase-cost-dialog'),form=el('form');
  const head=el('div','modal-head'),heading=el('div');heading.append(el('span','eyebrow','GIÁ MUA · CHỈ MANAGER'),el('h2','',sale?'Giá nhập và NCC · Báo giá Sale':onlyMissing?'Bổ sung giá mua còn thiếu':'Kiểm tra CK mua vào từng mã'));head.append(heading);
  const body=el('div','modal-body');body.append(el('p','muted',onlyMissing?'Chỉ bổ sung các dòng chưa có giá mua. Các dòng đã đủ giá và CK được giữ nguyên.':'Giữ nguyên CK và giá anh đã nhập. Dòng chưa có giá mua dùng CK gợi ý; bấm “Dùng gợi ý” nếu muốn đổi dòng đã có.'));
  if(sale)body.append(el('p','muted','Chọn hoặc thêm NCC cho từng sản phẩm; thông tin liên hệ được lưu tự động. Có thể nhập trực tiếp nếu cần. Thông tin này dùng nội bộ, không in trên báo giá khách hàng.'));
  const wrap=el('div','purchase-cost-table-wrap'),table=el('table','purchase-cost-table'),thead=el('thead'),labels=el('tr');
  for(const label of ['Mã / sản phẩm','Chế độ','CK / giá nhập','Giá nhập mỗi SP','CK gợi ý',...(sale?['Thông tin NCC *']:[])])labels.append(el('th','',label));thead.append(labels);table.append(thead);
  const tbody=el('tbody'),controls=[];
  let directory=null;const source=sale&&suppliers?{list:()=>directory||=Promise.resolve().then(suppliers.list).then(r=>Array.isArray(r)?r:[]).catch(()=>{directory=null;return [];}),detail:suppliers.detail,create:suppliers.create,invalidate:()=>{directory=null;}}:null;source?.list();
  for(const entry of entries){
    const {row,index}=entry,tr=el('tr'),name=el('td');name.append(el('strong','',row.sku||'Chưa có mã'),el('span','purchase-cost-product-name',row.name||''),el('small','muted',entry.kept?'Giữ số đã nhập':entry.value!==null?'CK gợi ý · chưa lưu':'Chưa có giá mua'));
    const modeCell=el('td'),mode=el('select');mode.setAttribute('aria-label','Chế độ giá mua dòng '+(index+1));
    for(const [value,label] of [['discount','CK mua (%)'],['manual','Giá nhập (đ)']]){const option=el('option','',label);option.value=value;mode.append(option);}mode.value=entry.mode;modeCell.append(mode);
    const inputCell=el('td'),input=el('input');input.type='text';input.inputMode='decimal';input.value=entry.value===null?'':String(entry.value);input.setAttribute('aria-label','CK hoặc giá nhập dòng '+(index+1));input.required=true;inputCell.append(input);
    const amount=el('td','num-cell'),suggestion=el('td');
    if(entry.suggested!==null){suggestion.append(el('strong','',entry.suggested+'%'));const use=el('button','btn secondary small','Dùng gợi ý');use.type='button';use.addEventListener('click',()=>{mode.value='discount';input.value=String(entry.suggested);sync();});suggestion.append(use);}else suggestion.append(el('span','muted','Chưa xác định'));
    const sync=()=>{const parsed=parsePurchaseCost(input.value,mode.value),valid=parsed&&parsed.value!==null;input.setCustomValidity(valid?'':'Nhập CK từ 0–100% hoặc giá nhập hợp lệ.');amount.textContent=valid?money(parsed.mode==='manual'?parsed.value:purchasePrice(row.price,parsed.value)):'Chưa có giá';return valid?parsed:null;};
    input.addEventListener('input',()=>{const parsed=sync();if(parsed)mode.value=parsed.mode;});mode.addEventListener('change',()=>{input.value='';sync();input.focus();});sync();
    const supplier=el('input');supplier.type='text';supplier.value=row.supplierInfo||'';supplier.maxLength=2000;supplier.required=sale;supplier.addEventListener('input',()=>supplier.setCustomValidity('')); supplier.placeholder='Tên NCC, người liên hệ / số điện thoại';supplier.setAttribute('aria-label','Thông tin NCC dòng '+(index+1));
    controls.push({entry,input,mode,sync,supplier});tr.append(name,modeCell,inputCell,amount,suggestion);if(sale){const cell=el('td','purchase-cost-supplier');if(source)cell.append(supplierPicker({textarea:supplier,index,source,host:dlg}));if(!source)cell.append(supplier);tr.append(cell);}tbody.append(tr);
  }
  table.append(tbody);wrap.append(table);body.append(wrap);
  const foot=el('div','modal-foot'),cancel=el('button','btn secondary','Huỷ'),apply=el('button','btn primary',approval?'Lưu giá mua & duyệt':'Áp dụng & lưu báo giá');cancel.type='button';apply.type='submit';foot.append(cancel,apply);form.append(head,body,foot);dlg.append(form);document.body.append(dlg);
  return new Promise(resolve=>{
    let settled=false;const done=value=>{if(settled)return;settled=true;dlg.close();dlg.remove();resolve(value);};
    cancel.addEventListener('click',()=>done(null));dlg.addEventListener('cancel',e=>{e.preventDefault();if(dlg.querySelector('.sup-drawer:not([hidden])'))return;done(null);});dlg.addEventListener('close',()=>done(null));
    form.addEventListener('submit',e=>{e.preventDefault();const edits=[];for(const c of controls){const parsed=c.sync();if(!parsed){c.input.reportValidity();return;}if(sale&&!c.supplier.value.trim()){const target=c.supplier.validationControl||c.supplier;target.setCustomValidity('Nhập thông tin NCC.');target.reportValidity();return;}edits.push({index:c.entry.index,...parsed,...(sale?{supplierInfo:c.supplier.value.trim()}:{})});}done(edits);});
    dlg.showModal();
  });
}
