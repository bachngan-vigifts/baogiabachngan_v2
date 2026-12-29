// Only an original 8% line or an inherited rate follows the quote switch.
// An explicit catalogue 10% stays fixed, even after saving and reopening.
export function followsVat(row,vat) {
  return row.taxRate===8 || (row.taxRate===10 && row.vatFrom8===true) ||
    (row.taxRate==null && (vat===8||vat===10));
}
export function setRowVat(row,vat){
  if(row.taxRate===8 || (row.taxRate===10 && row.vatFrom8===true)){
    row.taxRate=vat;
    if(vat===10) row.vatFrom8=true;
    else delete row.vatFrom8;
  }
}
export function vatHint(rows,deliveryDate) {
  const dates=rows.map(r=>r.deliveryDate||r.delivery_date||deliveryDate);
  const years=new Set(dates.map(d=>!d?'':d>='2027-01-01'?'10':d>='2025-07-01'?'8':''));
  if(years.size===1 && !years.has('')) return 'Dự kiến '+[...years][0]+'% theo ngày giao cho hàng thuộc diện giảm. Kiểm tra khi lập hoá đơn.';
  return 'Kiểm tra ngày giao từng dòng. Hàng thuộc diện giảm áp dụng 8% đến 31/12/2026, 10% từ 01/01/2027.';
}

// The order rounds net and gross only at the end. Keep raw prices for calculations.
export function displayTotals(doc,totals){
  const result=totals(doc);
  if(doc.vatChoice!==8 && doc.vatChoice!==10)return result;
  const subtotal=Math.round(result.subtotal), total=Math.round(result.total);
  return {...result,subtotal,total,tax:total-subtotal};
}

// Group the same raw line taxes, assigning any whole-dong rounding difference
// to the largest taxable group. A zero-rated line never receives rounding VAT.
export function vatGroups(doc, totals) {
  const groups = new Map();
  for (const row of doc.rows) {
    const rate = row.taxRate ?? doc.vat;
    groups.set(rate, (groups.get(rate) || 0) + totals({...doc,rows:[row]}).tax);
  }
  const parts = [...groups].sort((a,b)=>b[1]-a[1]).map(([rate,tax])=>({rate,tax:Math.round(tax)}));
  let delta = displayTotals(doc,totals).tax - parts.reduce((n,p)=>n+p.tax,0);
  for (const part of parts) {
    if (!delta || !part.rate) continue;
    const change = Math.max(delta,-part.tax);
    part.tax += change;
    delta -= change;
  }
  return parts;
}
