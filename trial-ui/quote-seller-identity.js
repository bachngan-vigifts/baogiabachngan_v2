// Shared by quote notes and every new PDF export. No account-number authorization is inferred.
globalThis.QuoteSellerIdentity = (() => {
const sellers = {
 BN: {name:'CÔNG TY TNHH SẢN XUẤT THƯƠNG MẠI BÁCH NGÂN',tax:'1801686576',bank:'579268 tại Ngân hàng TMCP Á Châu - Chi Nhánh Cần Thơ'},
 VG: {name:'CÔNG TY TNHH SẢN XUẤT THƯƠNG MẠI QUẢNG CÁO VIGIFTS',tax:'1801291722',bank:'159063909 tại Ngân Hàng TMCP Á Châu, CN Cần Thơ.'},
};

 const sellerFor = type => type === 'VIGIFTS' ? sellers.VG : sellers.BN;
 const normalized = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/Đ/g,'D').replace(/đ/g,'d').toUpperCase().replace(/[^A-Z0-9]/g,'');
 const aliases = seller => [seller.name, seller === sellers.VG ? 'CONG TY TNHH SX TM QUANG CAO VIGIFTS' : 'CONG TY TNHH SX TM BACH NGAN'].map(normalized);
 const accountLabels=['Số tài khoản','STK','Tài khoản'];
 const ownerLabels=['Chủ tài khoản','Tên chủ tài khoản','Tên tài khoản','Người thụ hưởng'];
 const separatorPattern=new RegExp('[,;|](?=\\s*(?:'+[...accountLabels,...ownerLabels].join('|')+')\\s*:)','i');
 const fieldPattern=new RegExp('^\\s*('+[...accountLabels,...ownerLabels].join('|')+')\\s*:\\s*(.*?)\\s*$','i');
 function paymentFields(line){
  const clean=line.replace(/^\s*[-–•+]?\s*/,'');
  // A payment field must start the line. Customer/freeform prose is never scanned.
  if(!fieldPattern.test(clean))return [];
  return clean.split(separatorPattern).map(part=>{
   const match=fieldPattern.exec(part);if(!match)return null;
   const label=match[1].toLocaleLowerCase('vi-VN'),value=match[2];
   if(ownerLabels.some(x=>x.toLocaleLowerCase('vi-VN')===label))return {owner:value};
   if(label==='tài khoản'&&/^(CÔNG TY|CONG TY)/i.test(value))return {owner:value};
   const number=/^([0-9][0-9 .-]*)(?=\s|$|[,;|])/.exec(value)?.[1]?.replace(/\D/g,'');
   return number?{number}:null;
  }).filter(Boolean);
 }
 function assertPaymentOwner(state) {
  const expected=sellerFor(state.type);
  for(const line of String(state.notes||'').replaceAll('\\n','\n').split(/\r?\n/)) {
   const identity=/^\s*[-–•+]?\s*(Đơn vị bán hàng|Mã số thuế)\s*:\s*(.+?)\s*$/i.exec(line);
   if(identity&&!(identity[1].toLowerCase()==='mã số thuế'?normalized(identity[2])===expected.tax:aliases(expected).includes(normalized(identity[2]))))throw Error('Chưa thể in/xuất báo giá: thông tin pháp nhân trong ghi chú chưa khớp mẫu báo giá. Mở lại và kiểm tra ghi chú trước khi xuất.');
   for(const {number,owner} of paymentFields(line)){
    if(number&&Object.values(sellers).some(s=>s!==expected&&s.bank.split(' ')[0]===number))throw Error('Chưa thể in/xuất báo giá: số tài khoản trong ghi chú thuộc pháp nhân khác. Đối chiếu lại tài khoản nhận tiền; hệ thống giữ nguyên số đã nhập.');
    if(owner&&!aliases(expected).includes(normalized(owner)))throw Error('Chưa thể in/xuất báo giá: chủ tài khoản trong thông tin thanh toán chưa khớp pháp nhân báo giá. Kiểm tra lại thông tin hoặc cấu hình tài khoản dùng chung đã được xác minh; hệ thống không tự thay tài khoản.');
   }
  }
 }
 // Matching text alone is insufficient for automatic changes. The editor
 // also requires an explicit marker from creation or a confirmed reset.
 function templateBankLine(notes) {
  const fields=String(notes).split(/\r?\n/).filter(line=>paymentFields(line).length);
  if(fields.length!==1)return;
  const line=fields[0];
  for(const [key,seller] of Object.entries(sellers)){
   if(line==='- Số tài khoản: '+seller.bank || line==='Số tài khoản: '+seller.bank)
    return {key,line};
  }
 }
 function switchBank(notes,key,type){
  const source=templateBankLine(notes);
  if(!source || source.key!==key)return notes;
  return notes.split('\n').map(line=>line===source.line?line.replace(sellers[key].bank,sellerFor(type).bank):line).join('\n');
 }
 // Explicit correction only. Never use this broader match for automatic template switches.
 function bankCorrection(notes,type){
  const lines=notes.split('\n');
  const entries=lines.filter(line=>paymentFields(line).some(f=>f.number));
  if(entries.length!==1)return;
  const line=entries[0],match=/^\s*[-–•+]?\s*(?:Số tài khoản|STK|Tài khoản)\s*:\s*(.+?)\s*$/i.exec(line);
  if(!match)return;
  const target=sellerFor(type);
  const source=Object.values(sellers).find(s=>s!==target && (match[1]===s.bank || match[1]===s.bank.split(' ')[0]));
  if(!source)return;
  const after=lines.map(l=>l===line?'- Số tài khoản: '+target.bank:l).join('\n');
  try{assertPaymentOwner({type,notes:after});}catch{return;}
  return {after,line};
 }
 return {sellers,sellerFor,assertPaymentOwner,templateBankLine,switchBank,bankCorrection};
})();
