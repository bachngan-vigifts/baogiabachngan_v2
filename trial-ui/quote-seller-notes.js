import './quote-seller-identity.js';
const {sellers}=globalThis.QuoteSellerIdentity;
export function quoteSellerNotes(notes,type){
 const seller=type==='VIGIFTS'?sellers.VG:sellers.BN;
 const normalize=s=>s.trim().replace(/[.]$/,'').trim().toLocaleUpperCase('vi-VN');
 const known=Object.values(sellers);
 const hasPaymentOwner=String(notes||'').split(/\r?\n/).some(line=>/^\s*[-–•+]?\s*(?:Chủ tài khoản|Tên chủ tài khoản|Tên tài khoản|Người thụ hưởng|Tài khoản)\s*:/i.test(line));
 let hasSeller=false,hasTax=false;
 const lines=String(notes||'').split(/\r?\n/).map(line=>{
  const m=/^\s*[-–•]?\s*(Đơn vị bán hàng|Tài khoản|Mã số thuế|Số tài khoản):\s*(.*?)\s*$/i.exec(line);
  if(!m)return line;
  const label=m[1].toLowerCase(),value=normalize(m[2]);
  if(label==='tài khoản'&&value!==normalize(seller.name))return line;
  if((label==='đơn vị bán hàng'||label==='tài khoản')&&known.some(s=>normalize(s.name)===value)){hasSeller=true;return '- Đơn vị bán hàng: '+seller.name;}
  if(label==='mã số thuế'){hasTax=true;if(known.some(s=>s.tax===value))return '- Mã số thuế: '+seller.tax;}
  if(label==='số tài khoản'&&!hasPaymentOwner&&known.some(s=>normalize(s.bank)===value))return '- Số tài khoản: '+seller.bank;
  return line;
 });
 if(hasSeller&&!hasTax){const i=lines.findIndex(l=>l==='- Đơn vị bán hàng: '+seller.name);lines.splice(i+1,0,'- Mã số thuế: '+seller.tax);}
 return lines.join('\n');
}
