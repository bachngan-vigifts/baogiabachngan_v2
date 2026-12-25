import { sourceLineHtml } from './source-summary.js';
/** Pure presentation: never adds warehouse balances or changes order/stock data. */
export function approvalProductTable({lines,sourcePlan=[],warehouses=[],label,total},{esc,fmtNum,money}) {
 const key=v=>String(v??'').trim().toUpperCase();
 const names={stock:'Lấy kho',transfer:'Điều chuyển',purchase:'Đặt NCC',incoming:'Hàng chờ về'},legacy={warehouse:'Lấy kho',store:'Điều chuyển cửa hàng',supplier:'NCC',agent:'Đại lý',other:'Nguồn khác'};
 const renderSource=(p,unit)=>`<div class="approval-source"><strong>${esc(names[p.planSource]||legacy[p.source]||'Nguồn hàng')} · ${fmtNum(p.qty)} ${esc(unit||'')}</strong>${p.warehouseName?`<small>Kho xuất dự kiến: ${esc(p.warehouseName)}</small>`:''}${p.sourceNote?`<small>${sourceLineHtml(p.sourceNote)}</small>`:''}<small>${esc(p.slipNo||'')} · ${esc(({draft:'Kế hoạch nháp',sent:'Đã gửi kho',packed:'Đã xuất kho'})[p.status]||p.status||'')}${p.plannedDate?' · '+esc(p.plannedDate):''}</small></div>`;
 const shared=sourcePlan.filter(p=>!p.orderLineId&&p.sku&&lines.some(l=>key(l.sku)===key(p.sku)));
 const sources=line=>{
  const items=sourcePlan.filter(p=>p.orderLineId&&p.orderLineId===line.id);
  const hint=shared.some(p=>key(p.sku)===key(line.sku))?'<small>Nguồn chung theo SKU: xem bên dưới bảng, chưa phân bổ cho dòng này.</small>':'';
  return (items.length?items.map(p=>renderSource(p,line.unit)).join(''):'<span class="muted">Chưa có kế hoạch nguồn hàng riêng cho dòng</span>')+hint;
 };
 const stock=(line,w)=>{
  const matches=line.sku?(w.lines||[]).filter(l=>key(l.sku)===key(line.sku)):[];
  const item=matches[0];
  if(!item||!Number.isFinite(item.stock)||matches.some(l=>!Number.isFinite(l.need)))return '<span class="muted">Chưa có dữ liệu</span>';
  // Demand can have several order lines for one SKU; the warehouse balance must be counted once.
  const need=matches.reduce((sum,l)=>sum+l.need,0),short=item.stock<need;
  return `<strong>${fmtNum(item.stock)}</strong><small>Cần ${fmtNum(need)} · <span class="${short?'danger-text':''}">${short?'Thiếu hàng':'Đủ hàng'}</span></small>`;
 };
 return `<section class="verify-page-card verify-products"><div class="verify-section-head"><h3>Sản phẩm trong ${esc(label)}</h3><span class="muted small">${fmtNum(lines.length)} dòng sản phẩm</span></div>
  <div class="table-wrap"><table class="data-table approval-product-table"><thead><tr><th>Mã hàng</th><th>Sản phẩm</th><th class="num">SL</th><th>ĐVT</th><th class="num">Đơn giá</th><th class="num">VAT</th><th>Nguồn hàng đã lập</th>${warehouses.length?warehouses.map(w=>`<th>Tồn · ${esc(w.name)}</th>`).join(''):'<th>Tồn tại kho bán</th>'}</tr></thead><tbody>
  ${lines.map((l,i)=>`<tr data-approval-product="${i}"><td data-label="Mã hàng">${l.sku?esc(l.sku):'—'}</td><td data-label="Sản phẩm">${esc(l.name)}</td><td class="num" data-label="SL">${fmtNum(l.qty)}</td><td data-label="ĐVT">${esc(l.unit||'—')}</td><td class="num" data-label="Đơn giá">${money(l.unitPrice)}</td><td class="num" data-label="VAT">${fmtNum(l.taxRate)}%</td><td data-label="Nguồn hàng đã lập">${sources(l)}</td>${warehouses.length?warehouses.map(w=>`<td data-label="Tồn · ${esc(w.name)}">${stock(l,w)}</td>`).join(''):'<td data-label="Tồn tại kho bán"><span class="muted">Chưa cấu hình kho bán</span></td>'}</tr>`).join('')}
  </tbody></table></div>${shared.length?`<div class="approval-shared-sources"><h4>Nguồn chung theo SKU · chưa phân bổ từng dòng</h4>${shared.map(p=>`<div><strong>Mã hàng: ${esc(p.sku)}</strong>${renderSource(p,p.unit)}</div>`).join('')}</div>`:''}<div class="verify-contract-total"><span>Giá trị ${esc(label)} (gồm VAT)</span><strong>${money(total)}</strong></div></section>`;
}
