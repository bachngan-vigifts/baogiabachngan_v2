import {excel} from './product-actions.js';
import {fileNumber, normalizeHeader} from './product-file.js';
export const taxColumns=[['taxable','Chịu thuế'],['taxIn','Thuế đầu vào (%)'],['taxOut','Thuế đầu ra (%)'],['taxBasis','Chính sách thuế']];
export const priceHeaders=policies=>['SKU',...policies.map(p=>p.name),...taxColumns.map(p=>p[1])];
export function parsePrices(rows,policies){
 const headers=priceHeaders(policies),keys=headers.map(normalizeHeader),incoming=(rows[0]||[]).map(normalizeHeader);
 if(new Set(keys).size!==keys.length)throw Error('Tên bảng giá trùng nhau hoặc trùng cột thuế. Đổi tên bảng giá trước khi nhập.');
 if(new Set(incoming).size!==incoming.length||incoming.some(k=>!keys.includes(k))||!incoming.includes('sku'))throw Error('Tiêu đề sai hoặc trùng. Dùng file mẫu hiện tại; có thể bỏ các cột không cập nhật.');
 const output=[],seen=new Set();
 for(let i=1;i<rows.length;i++){
  const values=rows[i]||[];if(values.every(v=>v==null||String(v).trim()===''))continue;
  const sku=values[incoming.indexOf('sku')];
  if(typeof sku!=='string'||!sku.trim())throw Error(`Dòng ${i+1}: SKU phải là văn bản, giữ nguyên số 0 đầu mã.`);
  const r={sku:sku.trim(),prices:{},tax:{}};
  if(seen.has(r.sku))throw Error(`Dòng ${i+1}: SKU ${r.sku} bị trùng.`);seen.add(r.sku);
  for(let col=0;col<incoming.length;col++){
   const value=values[col];if(value==null||String(value).trim()===''||incoming[col]==='sku')continue;
   const index=keys.indexOf(incoming[col]);
   if(index<=policies.length){const n=fileNumber(value,i+1,headers[index]);if(n<0)throw Error(`Dòng ${i+1}: giá không được âm.`);r.prices[policies[index-1].id]=n;}
   else {
    const field=taxColumns[index-policies.length-1][0],v=normalizeHeader(value);
    if(field==='taxable'){if(!['co','khong','true','false','1','0'].includes(v))throw Error(`Dòng ${i+1}: Chịu thuế nhập Có hoặc Không.`);r.tax[field]=['co','true','1'].includes(v);}
    else if(field==='taxBasis'){if(!['giadabaogomthue','giachuabaogomthue'].includes(v))throw Error(`Dòng ${i+1}: Chính sách thuế nhập Giá đã bao gồm thuế hoặc Giá chưa bao gồm thuế.`);r.tax[field]=v==='giadabaogomthue'?'Giá đã bao gồm thuế':'Giá chưa bao gồm thuế';}
    else {const n=fileNumber(value,i+1,headers[index]);if(n<0||n>100)throw Error(`Dòng ${i+1}: thuế phải từ 0 đến 100.`);if(field==='taxOut'&&n===8)throw Error(`Dòng ${i+1}: VAT 8% đã tắt. Nhập thuế đầu ra 10.`);r.tax[field]=n;}
   }
  }
  if(Object.keys(r.prices).length||Object.keys(r.tax).length)output.push(r);
 }
 if(!output.length||output.length>1000)throw Error('File cần từ 1 đến 1.000 SKU có dữ liệu cập nhật.');
 return output;
}
export async function openPriceImport({api,esc,onChanged,templateOnly=false}){
 const {policies}=await api('/admin/product-prices/template');
 async function download(){
  const x=await excel(),book=x.utils.book_new(),sheet=x.utils.aoa_to_sheet([priceHeaders(policies)]);
  sheet['!cols']=priceHeaders(policies).map((_,i)=>({wch:i?25:24}));
  sheet.A2={t:'s',v:'',z:'@'};sheet['!ref']=x.utils.encode_range({s:{r:0,c:0},e:{r:1,c:priceHeaders(policies).length-1}});
  x.utils.book_append_sheet(book,sheet,'Cap nhat gia');
  x.utils.book_append_sheet(book,x.utils.aoa_to_sheet([
   ['Hướng dẫn'],['SKU: định dạng Văn bản/Text để giữ số 0 đầu mã. Chỉ mã đang hoạt động, đã duyệt.'],
   ['Ô trống giữ nguyên; 0 cập nhật về 0. Giá không âm, nhập số tiền; không dùng công thức.'],
   ['Chịu thuế: Có hoặc Không. Thuế đầu vào/đầu ra: nhập 10 cho 10%. Thuế đầu ra 8% đã tắt, không nhập dạng phần trăm Excel.'],
   ['Chính sách thuế: Giá đã bao gồm thuế hoặc Giá chưa bao gồm thuế.'],
   ['Không tự quy đổi giá khi đổi chính sách thuế. Các bảng giá là độc lập.'],
   ['Tối đa 1.000 SKU/lượt. Không có SKU nào ngoài file bị thay đổi.'],
  ]),'Huong dan');x.writeFile(book,'Mau-cap-nhat-gia.xlsx');
 }
 if(templateOnly)return download();
 const dlg=document.createElement('dialog');dlg.className='modal';dlg.setAttribute('aria-label','Cập nhật giá bằng Excel');
 dlg.innerHTML=`<div class="modal-head"><h2>Cập nhật giá bằng Excel</h2><button class="icon-btn" data-close aria-label="Đóng">×</button></div><div class="modal-body"><p>Ô trống giữ nguyên · 0 cập nhật về 0 · Tối đa 1.000 SKU. SKU cần định dạng Văn bản để giữ số 0 đầu mã. Không tự quy đổi giá khi đổi thuế.</p><button class="btn secondary" data-template>Tải file mẫu Excel</button><label>File Excel<input type="file" accept=".xlsx,.xls" data-file></label><p role="alert" data-error></p><div data-preview></div></div><div class="modal-foot"><button class="btn secondary" data-review disabled>Xem trước</button><button class="btn primary" data-apply disabled>Xác nhận cập nhật</button></div>`;
 document.body.append(dlg);const $=s=>dlg.querySelector(s);let input=null,version=null,busy=false;
 const invalidate=()=>{version=null;$('[data-apply]').disabled=true;$('[data-preview]').innerHTML='';};
 function lock(v){busy=v;dlg.querySelectorAll('button,input,select').forEach(el=>el.disabled=v);if(!v){$('[data-review]').disabled=!input;$('[data-apply]').disabled=!version;}}
 $('[data-close]').onclick=()=>{if(!busy)dlg.close();};dlg.oncancel=e=>{if(busy)e.preventDefault();};dlg.onclose=()=>dlg.remove();
 $('[data-template]').onclick=()=>download().catch(e=>$('[data-error]').textContent=e.message);
 $('[data-file]').onchange=async e=>{
  invalidate();input=null;lock(true);$('[data-error]').textContent='';
  try{
   const file=e.target.files[0];if(!file)return;if(file.size>10_000_000)throw Error('File tối đa 10 MB.');
   const x=await excel(),book=x.read(await file.arrayBuffer(),{type:'array',cellStyles:true,sheetRows:1003}),ws=book.Sheets[book.SheetNames[0]];
   if(!ws||x.utils.decode_range(ws['!fullref']||ws['!ref']||'A1').e.r>1001)throw Error('Trang đầu vượt quá 1.000 SKU.');
   for(const [key,cell]of Object.entries(ws))if(!key.startsWith('!')&&(cell.f||cell.z?.includes('%')))throw Error('Không dùng công thức hoặc ô định dạng phần trăm. Nhập giá trị số, ví dụ 10 cho thuế 10%.');
   if(book.Workbook?.Sheets?.[0]?.Hidden || ws['!cols']?.some(c=>c?.hidden))throw Error('Trang đầu hoặc cột đang bị ẩn. Hiện dữ liệu trước khi nhập.');
   if(ws['!rows']?.some(r=>r?.hidden))throw Error('File có dòng ẩn. Hiện các dòng để kiểm tra trước khi nhập.');
   input={filename:file.name,rows:parsePrices(x.utils.sheet_to_json(ws,{header:1,raw:true,defval:null}),policies)};
   $('[data-error]').textContent=`Đã đọc ${input.rows.length} SKU. Bấm Xem trước để đối chiếu.`;
  }catch(e){invalidate();$('[data-error]').textContent=e.message;}finally{lock(false);}
 };
 $('[data-review]').onclick=async()=>{
  invalidate();lock(true);try{
   const p=await api('/admin/product-prices/preview','POST',input);version=p.version;
   const labels=Object.fromEntries(taxColumns);const format=v=>typeof v==='boolean'?(v?'Có':'Không'):v??'Chưa có';
   if(p.samples.length!==p.cells)throw Error('Bản so sánh chưa đầy đủ. Xem trước lại trước khi cập nhật.');
   const pages=Math.ceil(p.cells/100);
   const taxWarning=p.samples.some(r=>r.field==='taxBasis'&&r.before!==r.after)?'<p role="note">Đổi chính sách giá đã/chưa bao gồm thuế: giá lưu trong bảng có thể giữ nguyên, nhưng giá trên báo giá mới khi thêm sản phẩm có thể thay đổi do cách tách VAT. Hệ thống không tự quy đổi các bảng giá. Kiểm tra chính sách thuế và giá trước khi xác nhận.</p>':'';
   $('[data-preview]').innerHTML=`<p>${p.rows} SKU · ${p.cells} ô cập nhật. Có thể xem toàn bộ thay đổi theo trang.</p>${taxWarning}<label>Trang xem trước<select data-preview-page>${Array.from({length:pages},(_,i)=>`<option value="${i}">Trang ${i+1}/${pages} · Ô ${i*100+1}–${Math.min((i+1)*100,p.cells)}</option>`).join('')}</select></label><div class="table-wrap"><table class="data-table"><thead><tr><th>SKU</th><th>Cột</th><th>Trước</th><th>Sau</th></tr></thead><tbody data-preview-rows></tbody></table></div>`;
   const draw=()=>{
    const offset=Number($('[data-preview-page]').value)*100;
    $('[data-preview-rows]').innerHTML=p.samples.slice(offset,offset+100).map(r=>`<tr>${[r.sku,labels[r.field]||r.field,format(r.before),format(r.after)].map((v,i)=>`<td data-label="${['SKU','Cột','Trước','Sau'][i]}">${esc(v)}</td>`).join('')}</tr>`).join('');
   };
   $('[data-preview-page]').onchange=draw;draw();
   $('[data-error]').textContent='Kiểm tra giá và thuế trước khi xác nhận.';
  }catch(e){invalidate();$('[data-error]').textContent=e.message;}finally{lock(false);}
 };
 $('[data-apply]').onclick=async()=>{if(busy||!version)return;lock(true);try{
  const p=await api('/admin/product-prices/apply','POST',{...input,version});input=null;version=null;$('[data-preview]').innerHTML='';$('[data-error]').textContent=`Đã cập nhật ${p.rows} SKU.`;onChanged();
 }catch(e){invalidate();$('[data-error]').textContent=e.message;}finally{lock(false);}};
 dlg.showModal();
}
