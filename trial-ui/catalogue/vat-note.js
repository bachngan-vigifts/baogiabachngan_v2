import {displayQuoteNote,makeSlides,slideKey,vatLabel} from './core.js';

// Only complete, unambiguous price statements can establish a VAT claim.
// Other tax wording requires review, except explicitly neutral document instructions.
function priceClaim(text){
 const folded=text.normalize('NFC').toLowerCase()
  .replace(/(?<![\p{L}\p{N}])(?:vật|thuê)(?![\p{L}\p{N}])/gu,'neutralword')
  .normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d')
  .replace(/\bv\s*\.?\s*a\s*\.?\s*t\b/g,'vat')
  .replace(/\bg\s*\.?\s*t\s*\.?\s*g\s*\.?\s*t\b/g,'gtgt')
  .replace(/\s+/g,' ').trim();
 const claims=new Set();
 for(const part of folded.split(/[.;!]/)){
  const clause=part.trim().replace(/\b(?:thue\s+)?(?:gia tri gia tang|gtgt|vat)\b|\bthue\b/g,'vat');
  if(!/\bvat\b/.test(clause))continue;
  if(clause==='co so vat cua gia de xuat duoc ghi theo tung san pham'||
     /^(?:giao hang sau khi |vui long )?xuat hoa don vat$/.test(clause))continue;
  const match=clause.match(/^(?:(?:tat ca|toan bo|moi|cac)\s+)?(?:(?:cac\s+)?(?:don gia|bao gia|gia)(?:\s+(?:tren|nay|san pham|de xuat))?\s*[:–-]?\s*)?(?:(chua|khong|ko|k)(?:\s+(bao gom|gom|bao|co|tinh))?|(?:da\s+)?(bao gom|gom|bao|co|tinh)|da)\s+vat$/);
  if(!match||match[1]&&match[1]!=='chua'&&!match[2])claims.add('review');
  else claims.add(match[1]?'Chưa VAT':'Đã gồm VAT');
 }
 return claims;
}
export function vatNoteWarning(state,slides=makeSlides(state)){
 for(const slide of slides){
  if(slide.type!=='products')continue;
  const source=slide.sourceState||state;
  const note=source.pageText?.[slideKey({...slide,compositionId:undefined})]?.['730:70']??displayQuoteNote(source.meta.note);
  const claims=priceClaim(note||'');
  for(const item of slide.items){
   if(item.priceOnRequest)continue;
   const label=vatLabel(item,source);
   if([...claims].some(claim=>claim!==label)){
    return 'Ghi chú VAT chưa khớp với '+(item.sku||item.name)+' ('+label+'). Dùng ghi chú trung lập, ví dụ “Cơ sở VAT của giá đề xuất được ghi theo từng sản phẩm”, hoặc ghi đúng cơ sở giá trước khi xuất.'+(state.pageComposition?' Mở báo giá nguồn để sửa rồi gộp lại.':'');
   }
  }
 }
 return '';
}
