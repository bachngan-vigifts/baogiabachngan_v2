import {and,eq,isNull} from 'drizzle-orm';
import {AppError} from '../core/errors.ts';
import {json,readJson,type Router} from '../core/http/router.ts';
import {writeAudit} from '../core/audit.ts';
import type {StaffEnv,SessionState} from '../modules/staff/api/auth-routes.ts';
import {isMonth} from '../modules/hr/domain/payroll.ts';
import {deliveredRevenueOverrides} from '../modules/hr/delivered-revenue-schema.ts';
import {deliveredRevenue,deliveredRevenueAll} from './delivered-revenue.ts';

const KINDS=['delivery','counter','return','web'] as const;
type Ctx=Parameters<Parameters<Router<StaffEnv>['get']>[1]>[0];
function manager(c:Ctx){
 const m=(c.state.session as SessionState).member;
 if(m.role!=='manager')throw new AppError(403,'Chỉ Manager được chuyển tháng ghi nhận doanh số.');
 return m;
}
function reasonOf(v:unknown){
 const r=typeof v==='string'?v.trim():'';
 if(!r)throw new AppError(400,'Nhập lý do.');if(r.length>500)throw new AppError(400,'Lý do tối đa 500 ký tự.');
 return r;
}
/** Đối chiếu DS theo ngày giao (chỉ Manager). Chưa đổi phiếu lương; chỉ ghi bảng chuyển tháng do Manager nhập. */
export function registerDeliveredRevenueRoutes(router:Router<StaffEnv>){
 router.get('/hr/delivered-revenue/:month',async c=>{
  const month=c.params.month;if(!isMonth(month))throw new AppError(400,'Tháng không hợp lệ.');
  return json(await deliveredRevenue(c.env.db,month));
 },'admin');
 /** Chuyển một lần ghi nhận đang thuộc tháng `month` sang `targetMonth`. Máy chủ tự tìm lần ghi nhận, không tin ngày / số tiền từ trình duyệt. */
 router.post('/hr/delivered-revenue/overrides',async c=>{
  const m=manager(c),b=await readJson(c.req,4_000);
  const month=String(b.month??''),targetMonth=String(b.targetMonth??''),kind=String(b.kind??''),refId=String(b.refId??'');
  if(!isMonth(month)||!isMonth(targetMonth))throw new AppError(400,'Tháng không hợp lệ.');
  if(!(KINDS as readonly string[]).includes(kind)||!refId||refId.length>200)throw new AppError(400,'Lần ghi nhận không hợp lệ.');
  const reason=reasonOf(b.reason);
  const {report,all}=await deliveredRevenueAll(c.env.db,month);
  if(!report.active||!report.fromMonth)throw new AppError(400,'Tháng này chưa tính DS theo ngày giao.');
  const e=all.find(x=>x.kind===kind&&x.refId===refId&&x.date.slice(0,7)===month);
  if(!e)throw new AppError(404,'Không tìm thấy lần ghi nhận này trong tháng đang xem.');
  if(e.override)throw new AppError(409,'Lần ghi nhận đã được chuyển tháng. Huỷ lần chuyển cũ trước.');
  if(targetMonth===e.originalDate.slice(0,7))throw new AppError(400,'Tháng đích trùng tháng thực tế, không cần chuyển.');
  if(targetMonth<report.fromMonth)throw new AppError(400,`Không chuyển về trước tháng bắt đầu tính theo ngày giao (${report.fromMonth}).`);
  if(targetMonth<e.orderMonth)throw new AppError(400,`Không chuyển về trước tháng của đơn (${e.orderMonth}).`);
  const id=crypto.randomUUID(),now=new Date().toISOString();
  try{
   await c.env.db.insert(deliveredRevenueOverrides).values({id,kind:e.kind,refId:e.refId,orderId:e.orderId,orderNo:e.orderNo,originalDate:e.originalDate,targetMonth,reason,createdBy:m.id,createdAt:now});
  }catch{throw new AppError(409,'Lần ghi nhận vừa được chuyển tháng ở nơi khác. Tải lại để xem.');}
  await writeAudit(c.env.db,{actorId:m.id,module:'hr',action:'delivered_revenue.override',entityType:'delivered_revenue_override',entityId:id,data:{kind,refId,orderNo:e.orderNo,originalDate:e.originalDate,targetMonth,reason}});
  return json({id},201);
 },'admin');
 /** Huỷ lần chuyển tháng: giữ dòng (lịch sử), ghi người huỷ và lý do. */
 router.post('/hr/delivered-revenue/overrides/:id/void',async c=>{
  const m=manager(c),b=await readJson(c.req,4_000),reason=reasonOf(b.reason),id=String(c.params.id);
  const [row]=await c.env.db.update(deliveredRevenueOverrides).set({voidedAt:new Date().toISOString(),voidedBy:m.id,voidReason:reason})
   .where(and(eq(deliveredRevenueOverrides.id,id),isNull(deliveredRevenueOverrides.voidedAt))).returning({id:deliveredRevenueOverrides.id});
  if(!row)throw new AppError(404,'Không tìm thấy lần chuyển tháng còn hiệu lực.');
  await writeAudit(c.env.db,{actorId:m.id,module:'hr',action:'delivered_revenue.override_void',entityType:'delivered_revenue_override',entityId:id,data:{reason}});
  return json({id});
 },'admin');
}
