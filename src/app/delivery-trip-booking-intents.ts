import { and, desc, eq, inArray, or } from 'drizzle-orm';
import type { AnyDb } from '../core/db/client.ts';
import { AppError } from '../core/errors.ts';
import { json, readJson, type Router } from '../core/http/router.ts';
import type { StaffEnv, SessionState } from '../modules/staff/api/auth-routes.ts';
import { deliveryTripBookingIntents as intents, deliveryTripBookings, deliveryTrips } from '../modules/sales/trip-schema.ts';
import { intlPhone, lalamoveQuote, lalamovePlaceOrder, lalamoveGetOrder, orderActive } from '../modules/sales/api/lalamove.ts';
import { lalamoveCfg, lalamoveRequest, matchStops } from './delivery-trip-booking.ts';
import { tripInput, validateNewTripPlan, lockTripPlanning, nextTripNo, writeStops, tellOwners, type TripInput } from './delivery-trips-routes.ts';

type Ctx = Parameters<Parameters<Router<StaffEnv>['get']>[1]>[0];
type Intent = typeof intents.$inferSelect;
const actor = (c: Ctx) => (c.state.session as SessionState).member.id;
const now = () => new Date().toISOString();
const stopped = new Set(['CANCELED','CANCELLED','REJECTED','EXPIRED']);
const acceptedStatus = new Set(['ASSIGNING_DRIVER','ON_GOING','PICKED_UP','COMPLETED']);
type RefreshOwner = { state:'running'|'failed'|'uncertain'; leaseUntil:number; resolves:string[] };
function refreshOwners(result: Record<string, any>): Record<string, RefreshOwner> {
  if (result.refreshOwners) return result.refreshOwners;
  // An old pending bit does not prove the previous process has stopped.
  return result.refreshPending ? { legacy:{state:'uncertain',leaseUntil:0,resolves:[]} } : {};
}
const refreshClock = (c: Ctx) => (c.env.nowSec?.() ?? Date.now()/1000)*1000;

// Provider responses have no ordering version. A stored terminal status is absorbing;
// conservatively prefer cancellation over success when observations conflict.
function latestStatus(stored: string, incoming: string) {
  if (stopped.has(stored)) return stored;
  if (stopped.has(incoming)) return incoming;
  const rank = ['ASSIGNING_DRIVER','ON_GOING','PICKED_UP','COMPLETED'];
  return rank.indexOf(stored) > rank.indexOf(incoming) ? stored : incoming;
}

const output = (i: Intent) => ({ id:i.id, env:i.env, state:i.state, tripId:i.tripId, createdAt:i.createdAt,
  planDate:(JSON.parse(i.plan) as TripInput).planDate, booking:JSON.parse(i.result).booking, quotationId:JSON.parse(i.result).quotationId, tripNo:JSON.parse(i.result).tripNo,
  guidance:stopped.has(JSON.parse(i.result).booking?.status) ? 'Nhà xe đã hủy / từ chối / hết hiệu lực. Không tạo thêm chuyến hoặc ghi phí từ yêu cầu này; đối chiếu nếu chuyến đã được ghi trước đó.' : JSON.parse(i.result).refreshPending ? 'Chưa xác minh xong tất cả lượt tra cứu. Có thể tra cứu lại; nếu vẫn bị chặn, đối chiếu bằng mã yêu cầu và mã Lalamove. Hết thời gian chờ không tự mở khóa tạo chuyến; không đặt xe mới.' : i.env === 'production' && i.state === 'confirmed' ? 'Nhà xe đã xác nhận nhưng chưa tạo chuyến trong CRM. Đối chiếu chứng từ và kết quả nhà xe; không đặt thêm xe.' : i.state === 'pending' || i.state === 'unknown' ? 'Không đặt lại. Đối chiếu lịch sử đặt xe Lalamove; cung cấp mã yêu cầu và mã báo giá cho hỗ trợ nếu chưa tìm được đơn. Chờ xác minh, không tự mở khóa theo thời gian.' : '' });
async function get(c: Ctx) {
  const [i] = await c.env.db.select().from(intents).where(eq(intents.id,String(c.params.id)));
  if (!i) throw new AppError(404,'Không tìm thấy yêu cầu đặt xe.');
  if (i.createdBy !== actor(c) && (c.state.session as SessionState).member.role !== 'manager') throw new AppError(403,'Chỉ người lập hoặc Manager được xử lý yêu cầu này.');
  return i;
}
/** Materialize once, only after a confirmed production response. No network while locked. */
async function apply(c: Ctx, intent: Intent) {
  const applied = await c.env.db.transaction(async tx => {
    await lockTripPlanning(tx);
    const [i] = await tx.select().from(intents).where(eq(intents.id,intent.id)).for('update');
    if (!i || i.env !== 'production') throw new AppError(409,'Yêu cầu thử nghiệm không tạo chuyến thật.');
    if (i.state === 'applied') return {intent:i,moved:[],tripNo:JSON.parse(i.result).tripNo};
    if (i.state !== 'confirmed') throw new AppError(409,'Chưa có xác nhận đặt xe.');
    const t = JSON.parse(i.plan) as TripInput, result = JSON.parse(i.result);
    if (result.refreshPending || Object.keys(refreshOwners(result)).length || !result.booking?.orderId || result.booking.orderId !== result.record?.orderId || result.record.env !== i.env || result.booking.env !== i.env || !acceptedStatus.has(result.booking.status) || result.booking.status !== result.record.status)
      throw new AppError(409,'Trạng thái nhà xe chưa đủ điều kiện tạo chuyến. Tra cứu và đối chiếu yêu cầu; không đặt lại.');
    if (await validateNewTripPlan(tx,t,i.id) !== i.snapshot) throw new AppError(409,'Nhà xe đã xác nhận nhưng chứng từ vừa đổi. Giữ yêu cầu để đối chiếu, không đặt lại.');
    const id = crypto.randomUUID(), tripNo = await nextTripNo(tx as unknown as AnyDb,t.planDate), stamp=now();
    const plan = {...t,cost:result.booking.total,vehicle:result.booking.vehicle,partner:'Lalamove'};
    await tx.insert(deliveryTrips).values({id,tripNo,...Object.fromEntries(Object.entries(plan).filter(([k])=>k!=='stops')),status:result.record.status==='COMPLETED'?'done':'planned',createdBy:i.createdBy,updatedBy:actor(c),createdAt:stamp,updatedAt:stamp} as typeof deliveryTrips.$inferInsert);
    const moved = await writeStops(tx,id,plan,[],i.id);
    await tx.insert(deliveryTripBookings).values({...result.record,id:i.id,tripId:id,createdBy:i.createdBy,createdAt:i.createdAt,updatedAt:stamp,refreshedAt:stamp});
    const [saved]=await tx.update(intents).set({state:'applied',tripId:id,result:JSON.stringify({...result,tripNo}),updatedAt:stamp}).where(eq(intents.id,i.id)).returning();
    return {intent:saved!,moved,tripNo};
  });
  await tellOwners(c,applied.tripNo,applied.moved);
  return json(output(applied.intent),201);
}
export function registerTripBookingIntentRoutes(router: Router<StaffEnv>) {
  router.get('/delivery-trips/lalamove/intents',async c=>{
    const scope=(c.state.session as SessionState).member.role === 'manager' ? undefined : eq(intents.createdBy,actor(c));
    const unresolved=await c.env.db.select().from(intents).where(and(scope,or(inArray(intents.state,['pending','unknown']),and(eq(intents.env,'production'),eq(intents.state,'confirmed'))))).orderBy(desc(intents.createdAt));
    const recent=await c.env.db.select().from(intents).where(scope).orderBy(desc(intents.createdAt)).limit(100);
    const rows=[...new Map([...unresolved,...recent].map(i=>[i.id,i])).values()];
    return json({intents:rows.map(output)});
  },'business');
  router.post('/delivery-trips/lalamove/intents',async c=>{
    const b=await readJson(c.req,40000),cfg=lalamoveCfg(c.env),t=tripInput({...b.plan as object,partner:'Lalamove',cost:0});
    if (b.expectedEnv!==cfg.env) throw new AppError(409,'Môi trường Lalamove đã đổi. Tải lại giá.');
    const id=String(b.operationId||'');if(!/^[a-f0-9-]{36}$/.test(id))throw new AppError(400,'Thiếu mã thao tác đặt xe.');
    const i=await c.env.db.transaction(async tx=>{
      await lockTripPlanning(tx);
      const [old]=await tx.select().from(intents).where(eq(intents.id,id));
      if(old){if(old.createdBy!==actor(c)||old.env!==cfg.env||old.plan!==JSON.stringify(t))throw new AppError(409,'Mã thao tác đã dùng cho yêu cầu khác.');return old;}
      const snapshot=await validateNewTripPlan(tx,t);
      const [saved]=await tx.insert(intents).values({id,env:cfg.env,plan:JSON.stringify(t),snapshot,createdBy:actor(c),createdAt:now(),updatedAt:now()}).returning();return saved!;
    });
    return json(output(i),201);
  },'business');
  router.post('/delivery-trips/lalamove/intents/:id/book',async c=>{
    const b=await readJson(c.req,20000),i=await get(c),cfg=lalamoveCfg(c.env);
    if(cfg.env!==i.env||b.expectedEnv!==i.env)throw new AppError(409,'Môi trường Lalamove không khớp yêu cầu.');
    if(i.state==='applied')return json(output(i));
    if(i.state==='confirmed')return i.env==='production'?apply(c,i):json(output(i));
    if(i.state!=='prepared')throw new AppError(409,'Yêu cầu đã gửi. Tra cứu kết quả, không đặt lại.');
    const t=JSON.parse(i.plan) as TripInput;
    const req=await lalamoveRequest(c.env,{...b,planDate:t.planDate},t.stops);
    if(req.points.some(p=>!p.name||!intlPhone(p.phone)))throw new AppError(400,'Nhập đủ tên và số điện thoại từng điểm.');
    const quote=await lalamoveQuote(req.cfg,{serviceType:req.serviceType,specialRequests:req.specialRequests,scheduleAt:req.scheduleAt,optimize:req.optimize,stops:req.points});
    if(!Number.isFinite(Number(b.expectedTotal))||quote.total>Number(b.expectedTotal))throw new AppError(409,'Giá Lalamove vừa đổi. Lấy lại giá để xác nhận.');
    const ordered=matchStops(req.points,quote.quoteStops);
    await c.env.db.transaction(async tx=>{
      await lockTripPlanning(tx);
      const [current]=await tx.select().from(intents).where(eq(intents.id,i.id)).for('update');
      if(current?.state!=='prepared')throw new AppError(409,'Yêu cầu đã gửi. Không đặt lại.');
      if(await validateNewTripPlan(tx,t,i.id)!==i.snapshot)throw new AppError(409,'Chứng từ vừa đổi. Đóng yêu cầu và tải lại bảng.');
      await tx.update(intents).set({state:'pending',result:JSON.stringify({quotationId:quote.quotationId,serviceType:req.serviceType,quotedTotal:quote.total,requestedAt:now()}),updatedAt:now()}).where(eq(intents.id,i.id));
    });
    let order;
    try { const [first,...rest]=ordered;
      order=await lalamovePlaceOrder(req.cfg,{quotationId:quote.quotationId,sender:{stopId:first!.stopId,name:first!.name,phone:intlPhone(first!.phone)},recipients:rest.map(p=>({stopId:p.stopId,name:p.name,phone:intlPhone(p.phone),remarks:String(b.note||'').slice(0,300)})),pod:b.pod!==false,sms:b.sms===true,metadata:{bookingRequestId:i.id}});
    } catch(error){
      await c.env.db.update(intents).set({state:error instanceof AppError&&error.code==='LALAMOVE_ORDER_REJECTED'?'rejected':'unknown',updatedAt:now()}).where(eq(intents.id,i.id));
      throw new AppError(409,'Yêu cầu '+i.id+': '+(error instanceof AppError&&error.code==='LALAMOVE_ORDER_REJECTED'?'nhà xe từ chối; chưa tạo chuyến.':'chưa rõ kết quả; tra cứu Lalamove, không đặt lại.'));
    }
    const accepted=acceptedStatus.has(order.status);
    const record={env:i.env,orderId:order.orderId,quotationId:quote.quotationId,serviceType:req.serviceType,vehicleLabel:req.vehicleLabel,specialRequests:JSON.stringify(req.specialRequests),status:order.status,active:!stopped.has(order.status)&&orderActive(order.status),total:order.total||quote.total,currency:quote.currency,shareLink:order.shareLink,driverId:order.driverId,scheduleAt:req.scheduleAt||'',stops:JSON.stringify(ordered.map(p=>({ref:p.ref,address:p.address,name:p.name})))};
    const booking={env:i.env,orderId:order.orderId,total:record.total,vehicle:req.vehicleLabel,status:order.status,shareLink:order.shareLink};
    let saved: Intent;
    try {
      saved=await c.env.db.transaction(async tx=>{
        await lockTripPlanning(tx);
        const [current]=await tx.select().from(intents).where(eq(intents.id,i.id)).for('update');
        if (!current || current.state!=='pending') throw new AppError(409,'Yêu cầu đã đổi trạng thái; cần đối chiếu.');
        const [row]=await tx.update(intents).set({state:accepted?'confirmed':stopped.has(order.status)?'rejected':'unknown',result:JSON.stringify({...JSON.parse(current.result),booking,record,quotationId:quote.quotationId}),updatedAt:now()}).where(eq(intents.id,i.id)).returning();
        return row!;
      });
    } catch {
      throw new AppError(409,'Nhà xe đã phản hồi nhưng CRM chưa lưu được kết quả. Không đặt lại. Đối chiếu mã yêu cầu '+i.id+', mã báo giá '+quote.quotationId+', mã Lalamove '+order.orderId+'.');
    }
    return accepted&&i.env==='production'?apply(c,saved):json(output(saved),201);
  },'business');
  router.post('/delivery-trips/lalamove/intents/:id/refresh',async c=>{
    const i=await get(c),cfg=lalamoveCfg(c.env),token=crypto.randomUUID();
    const reading=await c.env.db.transaction(async tx=>{
      await lockTripPlanning(tx);
      const [current]=await tx.select().from(intents).where(eq(intents.id,i.id)).for('update');
      if(!current || cfg.env!==current.env)throw new AppError(409,'Môi trường không khớp.');
      const result=JSON.parse(current.result);
      if(!result.booking?.orderId)return {current,orderId:''};
      const owners=refreshOwners(result),time=refreshClock(c);
      for(const owner of Object.values(owners)) if(owner.state==='running' && owner.leaseUntil<=time)owner.state='uncertain';
      // Only failures known to have settled before this lookup may be superseded.
      // A lease expiring is not proof of settlement and never releases the barrier.
      owners[token]={state:'running',leaseUntil:time+60_000,resolves:Object.keys(owners).filter(k=>owners[k]!.state==='failed')};
      const [marked]=await tx.update(intents).set({result:JSON.stringify({...result,refreshPending:true,refreshOwners:owners}),updatedAt:now()}).where(eq(intents.id,i.id)).returning();
      return {current:marked!,orderId:String(result.booking.orderId)};
    });
    if(!reading.orderId)return json(output(reading.current)); // no verified ID: preserve unknown, never unlock
    let order;
    try {
      order=await lalamoveGetOrder(cfg,reading.orderId);
      if(order.orderId!==reading.orderId || (!acceptedStatus.has(order.status)&&!stopped.has(order.status)))
        throw new AppError(409,'Chưa xác minh được đúng mã đơn / trạng thái Lalamove. Tra cứu lại; không tạo chuyến hoặc đặt lại.');
    } catch(error) {
      await c.env.db.transaction(async tx=>{
        await lockTripPlanning(tx);
        const [current]=await tx.select().from(intents).where(eq(intents.id,i.id)).for('update');
        if(!current)return;
        const result=JSON.parse(current.result),owners=refreshOwners(result);
        if(owners[token])owners[token].state='failed'; // this invocation has actually settled
        await tx.update(intents).set({result:JSON.stringify({...result,refreshOwners:owners,refreshPending:Object.keys(owners).length>0}),updatedAt:now()}).where(eq(intents.id,i.id));
      });
      throw error;
    }
    const saved=await c.env.db.transaction(async tx=>{
      await lockTripPlanning(tx);
      const [current]=await tx.select().from(intents).where(eq(intents.id,i.id)).for('update');
      if(!current || current.env!==cfg.env)throw new AppError(409,'Yêu cầu đã đổi.');
      const result=JSON.parse(current.result);
      if(result.booking?.orderId!==reading.orderId || result.record?.orderId!==reading.orderId)throw new AppError(409,'Mã đơn đã đổi; cần đối chiếu.');
      const status=latestStatus(latestStatus(result.record.status,result.booking.status),order.status);
      result.booking={...result.booking,status,shareLink:order.shareLink||result.booking.shareLink};
      result.record={...result.record,status,active:!stopped.has(status)&&orderActive(status),shareLink:result.booking.shareLink};
      const owners=refreshOwners(result),owner=owners[token];
      if(owner) {
        for(const previous of owner.resolves) if(owners[previous]?.state==='failed')delete owners[previous];
        delete owners[token]; // an invocation may settle only its own nonce
      }
      result.refreshOwners=owners;
      result.refreshPending=Object.keys(owners).length>0;
      const [row]=await tx.update(intents).set({state:current.state==='applied'?'applied':stopped.has(status)?'rejected':current.state,result:JSON.stringify(result),updatedAt:now()}).where(eq(intents.id,i.id)).returning();
      return row!;
    });
    return json(output(saved)); // Never replace the row with a pre-network snapshot.
  },'business');
}
