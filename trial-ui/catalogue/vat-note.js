import {displayQuoteNote,makeSlides,slideKey,vatLabel} from './core.js';

// Match assertions about quoted prices. Merely mentioning an invoice, tax or one fee is not a price assertion.
function priceClaim(text){
 const folded=text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[đĐ]/g,'d').toLowerCase()
  .replace(/\bv\s*\.\s*a\s*\.\s*t\b/g,'vat').replace(/[^\S\n]+/g,' ').trim();
 const clauses=folded.split(/[.;!\n]/);
 const claims=new Set();
 for(const clause of clauses){
  const match=clause.trim().match(/^(?:(?:tat ca|toan bo|moi|cac)\s+)?(?:(?:cac\s+)?(?:don gia|bao gia|gia)(?:\s+(?:tren|nay|san pham|de xuat|bao))?\s*[:–-]?\s*)?(?:(chua|khong|ko|k)(?:\s+(bao gom|gom|bao|co|tinh))?|(da\s+)?(bao gom|gom|bao|co|tinh)|da)\s*(?:\d+(?:[.,]\d+)?\s*%\s*)?(?:thue\s*)?(?:vat|gtgt)\b/);
  if(!match)continue;
  claims.add(match[1]?(!match[2]&&match[1]!=='chua'?'no-tax':'Chưa VAT'):'Đã gồm VAT');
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
    return 'Ghi chú VAT chưa khớp với '+(item.sku||item.name)+' ('+label+'). Sửa ghi chú hoặc xác nhận lại cơ sở giá trước khi xuất.'+(state.pageComposition?' Mở báo giá nguồn để sửa rồi gộp lại.':'');
   }
  }
 }
 return '';
}
