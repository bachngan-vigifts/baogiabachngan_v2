import {vatIdentity} from './vat-identity.js';
import {esc,money,selectedProducts,price} from './core.js';
import {defaultQuotePolicy,cleanQuotePolicy,policyUnitPrice} from './quote-pricing.js';
export function quotePolicySummary(state){
 if(state.pageComposition)return 'Giữ chính sách giá của từng báo giá nguồn; chỉnh nguồn trước khi gộp lại.';
 const p=state.settings.quotePolicy;if(!p?.enabled)return 'Đang dùng giá từng sản phẩm.';
 return p.basis==='cost'?`Biên lợi nhuận ${p.margin}% cho SP có giá vốn; SP thiếu vốn dùng CK ${p.discount}%.`:`Chiết khấu ${p.discount}% từ giá niêm yết, cộng chi phí riêng.`;
}
export function openQuotePricing({state,dialog,onApply}){
 const products=selectedProducts(state);if(!products.length)throw Error('Chọn sản phẩm trước khi thiết lập giá.');
 if(state.pageComposition)throw Error('Báo giá gộp giữ giá trang nguồn. Mở báo giá nguồn để thay đổi chính sách rồi gộp lại.');
 const initial=structuredClone(state.settings.quotePolicy||defaultQuotePolicy());
 const fields=[['discount','CK từ giá niêm yết (%)',100],['margin','Biên lợi nhuận trên giá bán (%)',95],['printFee','Phí in (đ/SP)',1e8],['shipping','Ship (đ/SP)',1e8],['gift','Gói quà (đ/SP)',1e8],['coffee','Cà phê / chi phí khách (đ/SP)',1e8]];
 dialog.innerHTML=`<form id="quote-pricing-form"><div class="modal-head"><div><h2>Chính sách giá riêng của báo giá</h2><p>Chỉ áp dụng cho báo giá đang sửa; không cập nhật giá thư viện hoặc CRM.</p></div><button type="button" class="icon-btn" data-action="close-modal" aria-label="Đóng">×</button></div><div class="modal-body"><label>Cách tính giá<select class="input" name="basis"><option value="list" ${initial.basis==='list'?'selected':''}>Giá niêm yết − chiết khấu + phí</option><option value="cost" ${initial.basis==='cost'?'selected':''}>(Giá vốn + phí) ÷ (1 − biên lợi nhuận)</option></select></label><div class="quote-policy-fields">${fields.map(([key,label,max])=>`<label>${label}<input class="input" type="number" name="${key}" value="${initial[key]}" min="0" max="${max}" step="any" required></label>`).join('')}</div><p class="inline-note">Nhập các phí chưa VAT theo đồng/sản phẩm. Với giá đã gồm VAT, phí được cộng VAT theo thuế suất của mã hàng. Nếu có tổng phí cho cả lô, chia cho số lượng trước khi nhập. Nhánh giá vốn không trừ CK thêm để giữ đúng biên lợi nhuận. SP thiếu giá vốn dùng giá niêm yết sau CK cộng phí. Giá vốn nhập bên dưới chỉ dùng cho chính sách báo giá này.</p><p class="hint">Bật chính sách này sẽ thay giá tự nhập của SP trong báo giá bằng công thức trên. Tắt chính sách để trở lại giá từng SP. Giá bộ 10 SP nhân 10 sau khi tính; SP “Liên hệ” vẫn giữ “Liên hệ”.</p><div class="quote-policy-products">${products.map(p=>`<div class="quote-policy-product"><span><strong>${esc(p.name)}</strong><small>${esc(p.sku)} · ${money(p.regular)} niêm yết/SP</small>${p.listVat?.needsConfirmation?'<small>Dữ liệu VAT của nguồn có mâu thuẫn. Kiểm tra lựa chọn VAT cho sản phẩm này khi có phí.</small>':''}</span><span>Giá vốn (đ/SP, có thể để trống)<input class="input" type="number" data-quote-cost="${esc(p.id)}" min="0" max="10000000000" step="any" value="${initial.costs[p.id]??''}" ${p.priceOnRequest?'disabled':''}></span><label>Cơ sở giá<select class="input" data-vat-basis><option value="">Xác nhận VAT</option><option value="net">Giá chưa VAT</option><option value="gross">Giá đã gồm VAT</option></select></label><label>Thuế suất (%)<input class="input" data-vat-rate type="number" min="0" max="100" step="any"></label><output data-quote-result="${esc(p.id)}"></output></div>`).join('')}</div><p data-policy-error class="error" role="alert"></p><p class="hint">Giá vốn và chính sách nằm trong bản báo giá dùng chung cho nhân viên có quyền mở catalogue; không xuất các trường này vào PDF/PowerPoint gửi khách.</p></div><div class="modal-foot"><button type="button" class="btn" data-policy-disable>Dùng giá từng sản phẩm</button><button type="submit" class="btn primary">Áp dụng riêng cho báo giá này</button></div></form>`;
 const form=dialog.querySelector('form'),error=form.querySelector('[data-policy-error]');
 const rows=[...form.querySelectorAll('.quote-policy-product')];
 function hydrate(row,item){
  const cost=row.querySelector('[data-quote-cost]').value;
  const useCost=form.elements.basis.value==='cost'&&cost!=='';
  const base=useCost?Number(cost):item.regular,kind=useCost?'cost':'list',source=useCost?'':item.listVat?.policyId||'';
  const saved=initial.feeVat?.[item.id],matches=saved&&saved.identity===vatIdentity(item)&&saved.kind===kind&&saved.base===base&&saved.source===source;
  const v=saved?(matches?saved:null):(useCost?null:item.listVat);
  row.querySelector('[data-vat-basis]').value=v?.basis||'';
  row.querySelector('[data-vat-rate]').value=v?.rate??'';
 }
 rows.forEach((row,i)=>hydrate(row,products[i]));
 form.elements.basis.addEventListener('change',()=>rows.forEach((row,i)=>hydrate(row,products[i])));
 rows.forEach((row,i)=>row.querySelector('[data-quote-cost]').addEventListener('input',()=>hydrate(row,products[i])));
 const read=()=>{const data=new FormData(form),p={enabled:true,basis:data.get('basis'),costs:{}};for(const [key]of fields)p[key]=Number(data.get(key));for(const input of form.querySelectorAll('[data-quote-cost]'))if(!input.disabled&&input.value.trim()!=='')Object.defineProperty(p.costs,input.dataset.quoteCost,{value:Number(input.value),enumerable:true});p.feeVat=Object.create(null);
  rows.forEach((row,i)=>{
   const item=products[i],basis=row.querySelector('[data-vat-basis]').value,rate=row.querySelector('[data-vat-rate]').value;
   const cost=p.basis==='cost'&&Object.hasOwn(p.costs,item.id);
   if(item.priceOnRequest||!basis)return;
   const hasFees=p.printFee+p.shipping+p.gift+p.coffee>0;
   if(!hasFees&&basis==='gross'&&rate==='')return;
   p.feeVat[item.id]={identity:vatIdentity(item),basis,rate:rate===''?null:Number(rate),kind:cost?'cost':'list',base:cost?p.costs[item.id]:item.regular,source:cost?'':item.listVat?.policyId||''};
  });return cleanQuotePolicy(p);};
 const preview=()=>{try{error.textContent='';const p=read();for(const output of form.querySelectorAll('[data-quote-result]')){const item=products.find(x=>x.id===output.dataset.quoteResult);output.textContent=item.priceOnRequest?'Liên hệ':money(policyUnitPrice(item,p,price(item)))+(p.basis==='cost'&&!Object.hasOwn(p.costs,item.id)?' · thiếu giá vốn, dùng CK':'');}}catch(e){error.textContent=e.message;for(const output of form.querySelectorAll('[data-quote-result]'))output.textContent='—';}};
 form.addEventListener('input',preview);form.addEventListener('change',preview);
 form.addEventListener('submit',e=>{e.preventDefault();try{if(!form.reportValidity())return;const p=read();for(const item of products)policyUnitPrice(item,p,price(item));onApply(p);dialog.close();}catch(e){error.textContent=e.message;}});
 form.querySelector('[data-policy-disable]').addEventListener('click',()=>{onApply(null);dialog.close();});
 preview();dialog.showModal();
}
