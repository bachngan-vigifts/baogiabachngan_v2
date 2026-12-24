import { AppError } from '../../../core/errors.ts';
const tracked = new Set(['minhlong','minhlongi','minhlong1','lys','minhlonglys','healthycook','minhlonghealthycook','sứdưỡngsinh','suduongsinh','minhlongsứdưỡngsinh','minhlongsuduongsinh','lock','locknlock','locklock','lockandlock']);
export function classifySaleBrand(brand?:string|null):'managed'|'untracked'|'review' {
 const key=(brand||'').normalize('NFKC').toLowerCase().replace(/[\s_&-]+/gu,'');
 if(tracked.has(key))return 'managed';
 if(!/[\p{L}]/u.test(key)||/minhlong|lys|healthycook|lock/.test(key.replace(/[^a-z0-9]/g,''))||['khác','unknown','other','n/a','na','chưaphânloại','khôngrõ','horeca'].includes(key))return 'review';
 return 'untracked';
}
export function managedIds(lines:readonly {id:string;inventoryPolicy:string|null}[]) {
 if(!lines.length||lines.some(l=>!['managed','untracked'].includes(l.inventoryPolicy||'')))
  throw new AppError(409,'Kiểm tra thương hiệu và chế độ kho từng dòng trước khi tiếp tục.','LINE_REVIEW');
 return new Set(lines.filter(l=>l.inventoryPolicy==='managed').map(l=>l.id));
}
