import {and,eq,inArray} from 'drizzle-orm';
import {z} from 'zod';
import {AppError} from '../../../core/errors.ts';
import {json,readJson,type Router} from '../../../core/http/router.ts';
import type {StaffEnv,SessionState} from '../../staff/api/auth-routes.ts';
import {can} from '../../staff/domain/permissions.ts';
import {products} from '../../catalog/schema.ts';
import {posPromotionPrograms} from '../promotion-schema.ts';
import {cashLock,cashAudit} from './cash-store.ts';
import {sellRegister} from './pos-register-scope.ts';
import {posLine} from '../domain/pos-money.ts';
type Db=StaffEnv['db']|Parameters<Parameters<StaffEnv['db']['transaction']>[0]>[0];
const giftInput=z.object({sku:z.string().trim().min(1).max(100),qty:z.number().int().min(1).max(100)});
const tierInput=z.object({id:z.string().trim().min(1).max(100),title:z.string().trim().min(1).max(200),enabled:z.boolean(),threshold:z.number().int().min(0).max(100000000000),gifts:z.array(giftInput).min(1).max(20)});
const modernInput=z.object({revision:z.number().int().min(0),programs:z.array(tierInput).min(1).max(20)}).strict();
const legacyInput=z.object({revision:z.number().int().min(0),title:z.string().trim().min(1).max(200),enabled:z.boolean(),threshold:z.number().int().min(0).max(100000000000),giftSku:z.string().trim().min(1).max(100),giftQty:z.number().int().min(1).max(100)}).strict();
const input=z.union([modernInput,legacyInput]).transform(b=>'programs'in b?b:{revision:b.revision,programs:[{id:'legacy',title:b.title,enabled:b.enabled,threshold:b.threshold,gifts:[{sku:b.giftSku,qty:b.giftQty}]}]});
type Tier=z.infer<typeof tierInput>;

const legacyTier=(row:typeof posPromotionPrograms.$inferSelect):Tier=>({id:'legacy-'+row.registerId,title:row.title,enabled:row.enabled,threshold:row.threshold,gifts:[{sku:row.giftSku,qty:row.giftQty}]});
const tiersOf=(row:typeof posPromotionPrograms.$inferSelect)=>Array.isArray(row.programs)&&row.programs.length?row.programs:[legacyTier(row)];

export async function promotionProgram(db:Db,registerId:string){
 const [row]=await db.select().from(posPromotionPrograms).where(eq(posPromotionPrograms.registerId,registerId));
 if(!row)return null;
 const programs=tiersOf(row),skus=[...new Set(programs.flatMap(p=>p.gifts.map(g=>g.sku)))];
 const catalog=skus.length?await db.select({sku:products.sku,name:products.name,unit:products.unit,active:products.active,approval:products.approvalStatus}).from(products).where(inArray(products.sku,skus)):[];
 const bySku=new Map(catalog.map(p=>[p.sku,p]));
 return {registerId:row.registerId,revision:row.revision,updatedAt:row.updatedAt,updatedBy:row.updatedBy,programs:programs.map(p=>({...p,gifts:p.gifts.map(g=>{const product=bySku.get(g.sku);return {...g,name:product?.name||'',unit:product?.unit||'',available:!!product?.active&&product.approval==='approved'};})}))};
}

export async function cartPromotion(db:Db,registerId:string,amount:number,rawReason:unknown,taxRate:number){
 const config=await promotionProgram(db,registerId),reason=typeof rawReason==='string'?rawReason.trim():'';
 if(rawReason!==undefined&&typeof rawReason!=='string'||reason.length>500||reason&&reason.length<5)throw new AppError(400,'Lý do không nhận quà cần từ 5 đến 500 ký tự.');
 if(!config)return {promotion:null,gifts:[]};
 const eligible=config.programs.filter(p=>p.enabled&&amount>p.threshold).sort((a,b)=>b.threshold-a.threshold)[0];
 if(!eligible)return {promotion:{revision:config.revision,qualifyingAmount:amount,eligible:false,applied:false,optOutReason:'',programs:config.programs},gifts:[]};
 const applied=!reason;
 if(applied&&eligible.gifts.some(g=>!g.available))throw new AppError(409,'Có quà khuyến mãi chưa hoạt động/được duyệt. Nhờ Manager kiểm tra chương trình.','POS_GIFT_UNAVAILABLE');
 const promotion={...eligible,revision:config.revision,qualifyingAmount:amount,eligible:true,applied,optOutReason:reason,programs:config.programs,giftSku:eligible.gifts[0]!.sku,giftQty:eligible.gifts[0]!.qty};
 const gifts=applied?giftLines(eligible.gifts,taxRate):[];
 return {promotion,gifts};
}

function giftLines(items:{sku:string;qty:number;name:string;unit:string}[],taxRate:number){
 return items.map(g=>({sku:g.sku,name:g.name+' · Quà tặng',unit:g.unit,...posLine({price:0,qty:g.qty,taxRate,priceIncludesVat:true,vatEnabled:true}),isPromotionGift:true}));
}

// Only called with the serialized offer authenticated by the QR issuance audit.
export async function issuedGiftOffer(db:Db,snapshot:string,amount:number,taxRate:number){
 const promotion=JSON.parse(snapshot) as NonNullable<Awaited<ReturnType<typeof cartPromotion>>['promotion']>;
 const unavailable=()=>new AppError(409,'Không thể xuất đúng quà trên QR. Giữ khoản chờ, báo quản lý và kế toán. Không thu lại.','POS_GIFT_UNAVAILABLE');
 if(!promotion?.applied || !('gifts' in promotion) || !promotion.gifts.length || promotion.qualifyingAmount!==amount)throw unavailable();
 const skus=promotion.gifts.map(g=>g.sku);
 const active=await db.select({sku:products.sku}).from(products).where(and(inArray(products.sku,skus),
   eq(products.active,true),eq(products.approvalStatus,'approved'))).orderBy(products.sku).for('share');
 if(active.length!==new Set(skus).size)throw unavailable();
 return {promotion,gifts:giftLines(promotion.gifts,taxRate)};
}

export function registerPosPromotions(router:Router<StaffEnv>){
 router.get('/pos/promotions',async c=>{if(!can((c.state.session as SessionState).member,'pos.sell'))throw new AppError(403,'Chưa được cấp quyền bán hàng nhanh.');const registerId=new URL(c.req.url).searchParams.get('registerId')||'';await sellRegister(c,registerId);return json({program:await promotionProgram(c.env.db,registerId)});},'business');
 router.put('/pos/promotions/:id',async c=>{
  const me=(c.state.session as SessionState).member;if(me.role!=='manager')throw new AppError(403,'Chỉ Manager thay đổi chương trình khuyến mãi.');
  const registerId=c.params.id!,parsed=input.safeParse(await readJson(c.req,20000));if(!parsed.success)throw new AppError(400,'Cấu hình khuyến mãi không hợp lệ.');await sellRegister(c,registerId);
  const ids=parsed.data.programs.map(p=>p.id),thresholds=parsed.data.programs.filter(p=>p.enabled).map(p=>p.threshold),giftKeys=parsed.data.programs.flatMap(p=>p.gifts.map(g=>g.sku));
  if(new Set(ids).size!==ids.length||new Set(thresholds).size!==thresholds.length)throw new AppError(400,'Mỗi mức khuyến mãi cần mã và ngưỡng riêng.');
  await c.env.db.transaction(async tx=>{await cashLock(tx);const before=await promotionProgram(tx,registerId),b=parsed.data;if((before?.revision||0)!==b.revision)throw new AppError(409,'Chương trình vừa thay đổi. Mở lại cấu hình.');
   const unique=[...new Set(giftKeys)],valid=unique.length?await tx.select({sku:products.sku}).from(products).where(and(inArray(products.sku,unique),eq(products.active,true),eq(products.approvalStatus,'approved'))).for('share'):[];
   if(valid.length!==unique.length)throw new AppError(400,'Tất cả mã quà phải là sản phẩm đang hoạt động và đã duyệt.');
   const first=b.programs[0]!,firstGift=first.gifts[0]!,row={registerId,title:first.title,enabled:first.enabled,threshold:first.threshold,giftSku:firstGift.sku,giftQty:firstGift.qty,programs:b.programs,revision:b.revision+1,updatedAt:new Date().toISOString(),updatedBy:me.id};
   await tx.insert(posPromotionPrograms).values(row).onConflictDoUpdate({target:posPromotionPrograms.registerId,set:row});await cashAudit(tx,me.id,'configure-promotion','pos-promotions',registerId,{before,after:row});
  });return json({program:await promotionProgram(c.env.db,registerId)});
 },'business');
}

/** Refunds crossing the selected tier threshold must recover every free gift line. */
export function assertPromotionReturn(snap:any,old:{id:string;lineNo:number}[],claimed:{returnId:string;orderLineId:string;requestedQty:number;subtotal:number;tax:number}[],returns:{id:string;receivedAt:string|null}[],requested:{orderLineId:string;requestedQty:number;subtotal:number;tax:number}[]){
 if(!snap.promotion?.applied)return;const giftIds=new Set(old.filter(l=>snap.lines?.[l.lineNo-1]?.isPromotionGift).map(l=>l.id));const paidReturned=[...claimed,...requested].filter(l=>!giftIds.has(l.orderLineId)).reduce((n,l)=>n+l.subtotal+l.tax,0);if(snap.promotion.qualifyingAmount-paidReturned>snap.promotion.threshold)return;
 const received=new Set(returns.filter(r=>r.receivedAt).map(r=>r.id));for(const id of giftIds){const original=old.find(l=>l.id===id)!,needed=snap.lines?.[original.lineNo-1]?.qty||0,got=claimed.filter(l=>l.orderLineId===id&&received.has(l.returnId)).reduce((n,l)=>n+l.requestedQty,0)+requested.filter(l=>l.orderLineId===id).reduce((n,l)=>n+l.requestedQty,0);if(got<needed)throw new AppError(409,'Giá trị còn lại không đủ điều kiện khuyến mãi. Cần nhận lại đủ quà tặng cùng phiếu trả hàng.','POS_GIFT_RETURN_REQUIRED');}
}
