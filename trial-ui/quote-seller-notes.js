// Only replace known generated identity lines; custom wording/accounts remain user-owned.
const sellers = {
 BN: {name:'CÔNG TY TNHH SẢN XUẤT THƯƠNG MẠI BÁCH NGÂN',tax:'1801686576',bank:'579268 tại Ngân hàng TMCP Á Châu - Chi Nhánh Cần Thơ'},
 VG: {name:'CÔNG TY TNHH SẢN XUẤT THƯƠNG MẠI QUẢNG CÁO VIGIFTS',tax:'1801291722',bank:'159063909 tại Ngân Hàng TMCP Á Châu, CN Cần Thơ.'},
};
export function quoteSellerNotes(notes,type){
 const seller=type==='VIGIFTS'?sellers.VG:sellers.BN;
 const normalize=s=>s.trim().replace(/[.]$/,'').trim().toLocaleUpperCase('vi-VN');
 const known=Object.values(sellers);
 let hasSeller=false,hasTax=false;
 const lines=String(notes||'').split(/\r?\n/).map(line=>{
  const m=/^\s*[-–•]?\s*(Đơn vị bán hàng|Tài khoản|Mã số thuế|Số tài khoản):\s*(.*?)\s*$/i.exec(line);
  if(!m)return line;
  const label=m[1].toLowerCase(),value=normalize(m[2]);
  if((label==='đơn vị bán hàng'||label==='tài khoản')&&known.some(s=>normalize(s.name)===value)){hasSeller=true;return '- Đơn vị bán hàng: '+seller.name;}
  if(label==='mã số thuế'){hasTax=true;if(known.some(s=>s.tax===value))return '- Mã số thuế: '+seller.tax;}
  if(label==='số tài khoản'&&known.some(s=>normalize(s.bank)===value))return '- Số tài khoản: '+seller.bank;
  return line;
 });
 if(hasSeller&&!hasTax){const i=lines.findIndex(l=>l==='- Đơn vị bán hàng: '+seller.name);lines.splice(i+1,0,'- Mã số thuế: '+seller.tax);}
 return lines.join('\n');
}
