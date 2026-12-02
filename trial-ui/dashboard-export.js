import {downloadExcel} from './sheet-export.js';
const labels={confirmed:'Đã duyệt',delivering:'Đang giao',delivered:'Đã giao',draft:'Nháp (HĐKT đã ký)'};
const sheet=(name,header,rows)=>({name,header,rows,autoFilter:true});
/** Always group by stable identifiers, not names; money stays numeric in XLSX. */
export function dashboardExportSheets(data,kind='all'){
 const docs=data.documents,byId=new Map(docs.map(o=>[o.id,o]));
 const detail=sheet('Chi tiết chứng từ',['ID','Loại','Số chứng từ','Số đơn hệ thống','Ngày đơn','Mã nhân viên','Nhân viên','Chi nhánh / quầy POS','Kho','Kênh','Khách hàng','Trạng thái','Tiền trước VAT','Tổng gồm VAT'],docs.map(o=>[o.id,o.contractNo?'HĐKT':'Đơn hàng',o.contractNo||o.orderNo,o.orderNo,o.date,o.ownerId,o.ownerName,o.branchName,o.warehouseName||'Chưa gắn kho',o.channel,o.customer,labels[o.status]||o.status,o.subtotal,o.total]));
 const items=sheet('Chi tiết sản phẩm',['ID chứng từ','Số chứng từ','Ngày đơn','Nhân viên','Chi nhánh / quầy POS','Mã hàng','Sản phẩm - khoản phí','ĐVT','Số lượng','Đã giao','Thành tiền dòng','Thuế suất %'],data.lines.map(l=>{const o=byId.get(l.orderId);if(!o)throw Error('Dữ liệu chứng từ và sản phẩm không đồng nhất. Vui lòng xuất lại.');return[l.orderId,o.contractNo||o.orderNo,o.date,o.ownerName,o.branchName,l.sku,l.name,l.unit,l.qty,l.deliveredQty,l.amount,l.taxRate];}));
 const grouped=(name,rows)=>sheet(name,['Mã nhóm','Tên nhóm','Số chứng từ','Tiền trước VAT','Tổng gồm VAT'],rows.map(r=>[r.id,r.name,r.count,r.subtotal,r.total]));
 if(!data.summary||!data.detailScope)throw Error('API chưa có phạm vi xuất an toàn. Vui lòng thử lại sau khi triển khai API.');
 const staff=grouped('Theo nhân viên',data.summary.staff),branch=grouped('Chi nhánh - quầy POS',data.summary.branch),time=grouped('Theo ngày',data.summary.time);
 const products=new Map();for(const l of data.lines){const key=JSON.stringify([l.sku,l.sku?'':l.name,l.unit,l.taxRate]),r=products.get(key)||[l.sku,l.name,l.unit,l.taxRate,0,0,0,new Set()];r[4]+=l.qty;r[5]+=l.deliveredQty;r[6]+=l.amount;r[7].add(l.orderId);products.set(key,r);}
 const product=sheet('Theo sản phẩm',['Mã hàng','Sản phẩm - khoản phí','ĐVT','Thuế suất %','Số lượng','Đã giao','Thành tiền dòng','Số chứng từ'],[...products.values()].map(r=>[...r.slice(0,7),r[7].size]));
 const info=sheet('Thông tin',['Mục','Giá trị'],[['Từ tháng',data.from],['Đến tháng',data.to],['Xuất lúc',data.generatedAt],['Phạm vi',data.scope==='self'?'Của tôi':'Theo quyền toàn công ty'],['Nhân viên lọc',data.owner||'Tất cả trong phạm vi'],['Nhóm lọc',data.group||'Tất cả trong phạm vi'],['Số chứng từ tổng hợp',data.summary.count],['Tổng gồm VAT (tổng hợp)',data.summary.total],['Phạm vi chi tiết',data.detailScope.basis],['Số chứng từ được xuất chi tiết',docs.length],['Số chứng từ chỉ nằm trong tổng hợp',data.detailScope.excludedCount],['Phạm vi sản phẩm',data.detailScope.products],['Căn cứ','Theo ngày đơn và người phụ trách, cùng quy tắc khối doanh số Tổng quan. Không phải KPI/thưởng hoặc doanh số theo ngày giao.'],['Trạng thái','Không tính đơn hủy; nháp chỉ tính nếu có HĐKT đã ký/hoàn thành.'],['Chi nhánh / quầy POS','Nhóm theo ID quầy, không mặc định mỗi quầy là một chi nhánh. Theo quầy POS; đơn không gắn quầy thuộc VIGIFTS / CRM, kho ghi riêng. Không suy đoán nhóm lương.'],['Sản phẩm','Thành tiền dòng giữ nguyên chứng từ; không tự phân bổ giảm giá/phí cấp đơn, hoàn trả hoặc hoa hồng. Tổng dòng có thể khác tổng đơn.'],['Dữ liệu','Lấy mới từ CRM khi xuất, không dùng bản Tổng quan lưu tạm. Đơn không có dòng sản phẩm vẫn có trong chi tiết chứng từ.']]);
 const summaries={staff,branch,time,product};return [info,...(kind==='all'?[staff,branch,time,product]:[summaries[kind]||staff]),detail,items];
}
export function mountDashboardExports({host,api,getFilters,getViewer,isCurrent}){
 const box=document.createElement('div');box.className='dash-export';const title=document.createElement('span');title.textContent='Xuất Excel chi tiết:';box.append(title);
 const status=document.createElement('span');status.setAttribute('role','status');let busy=false;
 for(const [kind,label]of [['staff','Nhân viên'],['branch','Chi nhánh / quầy POS'],['time','Thời gian'],['product','Sản phẩm'],['all','Toàn bộ']]){
  const b=document.createElement('button');b.type='button';b.className='btn secondary';b.textContent=label;b.setAttribute('aria-label','Xuất báo cáo '+label);box.append(b);
  b.onclick=async()=>{if(busy)return;busy=true;const viewer=getViewer(),filters={...getFilters()};delete filters.page;status.textContent='Đang lấy dữ liệu báo cáo…';box.querySelectorAll('button').forEach(n=>n.disabled=true);
   try{const data=await api('/dashboard/export?'+new URLSearchParams(filters));if(viewer!==getViewer()||!isCurrent())return;
    await downloadExcel('Tong-quan_'+kind+'_'+data.from+'_'+data.to,dashboardExportSheets(data,kind));status.textContent=`Đã xuất tổng hợp ${data.summary.count} chứng từ; chi tiết ${data.documents.length} chứng từ được phép đọc, ${data.lines.length} dòng sản phẩm.`;
   }catch(e){status.textContent=e.message||'Không xuất được báo cáo.';}finally{busy=false;box.querySelectorAll('button').forEach(n=>n.disabled=false);}
  };
 }
 box.append(status);host.append(box);
}
