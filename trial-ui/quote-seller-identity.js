// Shared by quote notes and every new PDF export. No account-number authorization is inferred.
globalThis.QuoteSellerIdentity = (() => {
const sellers = {
 BN: {name:'CÔNG TY TNHH SẢN XUẤT THƯƠNG MẠI BÁCH NGÂN',tax:'1801686576',bank:'579268 tại Ngân hàng TMCP Á Châu - Chi Nhánh Cần Thơ'},
 VG: {name:'CÔNG TY TNHH SẢN XUẤT THƯƠNG MẠI QUẢNG CÁO VIGIFTS',tax:'1801291722',bank:'159063909 tại Ngân Hàng TMCP Á Châu, CN Cần Thơ.'},
};

 const sellerFor = type => type === 'VIGIFTS' ? sellers.VG : sellers.BN;
 const normalized = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/Đ/g,'D').replace(/đ/g,'d').toUpperCase().replace(/[^A-Z0-9]/g,'');
 const aliases = seller => [seller.name, seller === sellers.VG ? 'CONG TY TNHH SX TM QUANG CAO VIGIFTS' : 'CONG TY TNHH SX TM BACH NGAN'].map(normalized);
 function assertPaymentOwner(state) {
  const expected=sellerFor(state.type);
  for(const line of String(state.notes||'').replaceAll('\\n','\n').split(/\r?\n/)) {
   // Only labelled payment fields, never a mention in customer/delivery/freeform prose.
   const explicit=/^\s*[-–•+]?\s*(?:Chủ tài khoản|Tên chủ tài khoản|Tên tài khoản|Người thụ hưởng)\s*:\s*(.+?)\s*$/i.exec(line);
   const legacy=/^\s*[-–•+]?\s*Tài khoản\s*:\s*((?:CÔNG TY|CONG TY).+?)\s*$/i.exec(line);
   const inline=/^\s*[-–•+]?\s*Số tài khoản\s*:.*?[,;|]\s*(?:Chủ tài khoản|Tên chủ tài khoản|Tên tài khoản|Người thụ hưởng)\s*:\s*(.+?)\s*$/i.exec(line);
   const identity=/^\s*[-–•+]?\s*(Đơn vị bán hàng|Mã số thuế)\s*:\s*(.+?)\s*$/i.exec(line);
   if(identity&&!(identity[1].toLowerCase()==='mã số thuế'?normalized(identity[2])===expected.tax:aliases(expected).includes(normalized(identity[2]))))throw Error('Chưa thể in/xuất báo giá: thông tin pháp nhân trong ghi chú chưa khớp mẫu báo giá. Mở lại và kiểm tra ghi chú trước khi xuất.');
   const account=/^\s*[-–•+]?\s*(?:Số tài khoản|STK|Tài khoản)\s*:\s*([0-9][0-9 .-]*)(?=\s|$|[,;|])/i.exec(line);
   if(account){const number=account[1].replace(/\D/g,'');const other=Object.values(sellers).find(s=>s!==expected&&s.bank.split(' ')[0]===number);if(other)throw Error('Chưa thể in/xuất báo giá: số tài khoản trong ghi chú thuộc pháp nhân khác. Đối chiếu lại tài khoản nhận tiền; hệ thống giữ nguyên số đã nhập.');}
   const owner=(explicit||legacy||inline)?.[1];
   if(owner&&!aliases(expected).includes(normalized(owner)))throw Error('Chưa thể in/xuất báo giá: chủ tài khoản trong thông tin thanh toán chưa khớp pháp nhân báo giá. Kiểm tra lại thông tin hoặc cấu hình tài khoản dùng chung đã được xác minh; hệ thống không tự thay tài khoản.');
  }
 }
 return {sellers,sellerFor,assertPaymentOwner};
})();
