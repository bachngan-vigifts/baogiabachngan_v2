import {printingInfo,requiresPrinting} from './quote-math.js';

/**
 * Chi phí in / khắc mua vào nhập ngay lúc Manager duyệt báo giá, để lúc duyệt đơn / HĐKT chỉ còn xác nhận.
 * Dòng cần nhập: báo giá có in, dòng có in và còn số lượng, chưa có đơn giá in > 0.
 * Báo giá cũ chỉ lưu tổng chi phí in (doc.printing.totalCost > 0) thì coi như đã có, không hỏi lại.
 */
export function printingCostRows({type,rows=[],printing}={}){
 if(!printingInfo({type,rows}).enabled)return [];
 if(Number(printing?.totalCost)>0&&!rows.some(r=>Number(r.printing?.unitPrice)>0))return [];
 return rows.map((row,index)=>({row,index})).filter(({row})=>Number(row.qty)>0&&requiresPrinting(row)&&!(Number(row.printing?.unitPrice)>0));
}

/** Xưởng in mặc định cho một dòng (như initPrintingLines ở trang báo giá). */
function defaultWorkshop(type,row){return printingInfo({type,rows:[{...row,qty:1,printFee:1}]}).defaultWorkshop;}

/**
 * Hộp duyệt báo giá có ô chi phí in. Trả null khi bỏ qua; ngược lại trả danh sách
 * { index, printing } chỉ cho các dòng đã nhập (ô để trống = chưa biết, lúc duyệt đơn sẽ hỏi).
 */
export async function reviewQuotePrinting({type,rows,targets,verifyBox,esc,money}){
 const field=({row,index})=>{
  const fee=Number(row.printFee)>0?` · thu khách ${money(Number(row.printFee))}/sp`:'';
  const workshop=row.printing?.workshop||defaultWorkshop(type,row);
  return `<label class="verify-field"><span>${esc(row.name||row.sku||'Dòng '+(index+1))} — ${esc(String(row.qty))} ${esc(row.unit||'sp')}${esc(fee)}<small class="muted"> · Xưởng: ${esc(workshop)}</small></span><input type="number" name="printing-${index}" inputmode="decimal" min="0" max="1000000000000" step="any" data-money="1" data-money-decimal="1" placeholder="Chưa biết thì để trống"></label>`;
 };
 const valid=v=>typeof v==='string'&&v.trim()!==''&&Number.isFinite(Number(v))&&Number(v)>=0&&Number(v)<=1e12;
 const result=await verifyBox({
  title:'Duyệt báo giá',eyebrow:'Chi phí in / khắc mua vào',
  intro:'Nhập đơn giá in / khắc công ty trả xưởng cho mỗi sản phẩm (chưa VAT), không phải phí in thu khách. Số này được dùng lại khi duyệt đơn / HĐKT. Chưa có giá xưởng thì để trống, lúc duyệt đơn sẽ hỏi lại.',
  fields:`<section class="approval-cost-section quote-approval-printing">${targets.map(field).join('')}</section>`,
  checks:['Đã kiểm tra giá bán, CK khách và nội dung báo giá'],
  validate:v=>targets.some(({index})=>String(v['printing-'+index]??'').trim()!==''&&!valid(v['printing-'+index]))?'Chi phí in phải là số từ 0 trở lên; chưa biết thì để trống.':'',
  ok:'Lưu chi phí in và duyệt'});
 if(!result)return null;
 return targets.filter(({index})=>valid(result['printing-'+index])).map(({row,index})=>({index,printing:{workshopExplicit:false,...row.printing,workshop:row.printing?.workshop||defaultWorkshop(type,row),unitPrice:Number(result['printing-'+index])}}));
}
