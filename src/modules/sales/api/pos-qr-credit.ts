import {bankTimeValid,requireCreditTime,proofInstant} from './pos-credit-time.ts';
import {AppError} from '../../../core/errors.ts';
import {posOrderPrefixFor} from './pos-number.ts';
import {customerPayments,salesOrders} from '../schema.ts';
import {sepayPaymentAllocations} from '../sepay-allocation-schema.ts';
import {and,eq,sql} from 'drizzle-orm';
import {sepayTransactions as bank} from '../../integrations/schema.ts';
import {parseSepayBankTransaction,type SepayPayment} from '../../integrations/domain/sepay-payment.ts';
import {posPaymentRequests,posRegisters,posShifts} from '../pos-schema.ts';
import { posOrderNoPrefix, normalizePosReference, reservedPosOrderNo, posQrOrderNumbers, matchesPosQrReference, posQrOrderNumbersInContent, matchesPosQrReferenceInContent } from '../domain/pos-qr-reference.ts';
import {sepayReconciliationStates as states} from '../sepay-allocation-schema.ts';
import {providerMatches,assertUnclaimed,conflict,matchesStore,qrBinding,sameBinding,pendingQr} from './sepay-credit-guard.ts';
import {onlyIssuedReference} from './pos-qr-recovery.ts';
import {cashLock,type CashDb} from './cash-store.ts';
import {bankCode,bankDestination,depositDestination,posAccount,qrBankEvidence} from './pos-bank-destination.ts';

type RequestRow=typeof posPaymentRequests.$inferSelect;
type Credit=typeof bank.$inferSelect;

export const destinationReview = 'Thông tin QR POS mâu thuẫn. Cần đối soát trước khi chốt đơn.';

async function hold(db:CashDb,event:Credit){
  await db.update(bank).set({status:'review',reason:destinationReview}).where(eq(bank.id,event.id));
}

// Called under the provider and inbox locks, before the duplicate shortcut.
// Never change a booked receipt or an event already in manual reconciliation.
export async function compareQrEvidence(db:CashDb,event:Credit,incoming:SepayPayment,channel:'webhook'|'pull'){
  if(event.orderId || event.paymentId || event.webOrderId || !pendingQr(event))return;
  const [state]=await db.select({id:states.transactionId}).from(states).where(eq(states.transactionId,event.id));
  if(state)return;
  const saved=qrBankEvidence(event.payload,event.accountNumber);
  const next=qrBankEvidence(incoming.payload,incoming.accountNumber);
  const raw=JSON.parse(incoming.payload);
  if(event.amount!==incoming.amount || event.content!==incoming.content ||
     event.accountNumber!==incoming.accountNumber || proofInstant(event.transactionAt)!==proofInstant(incoming.transactionAt) ||
     !saved || !next || (saved.code && next.code && saved.code!==next.code) ||
     (channel==='webhook' && (raw.source || raw.sepayApi)) ||
     !providerMatches(event) || !providerMatches(incoming) || !bankTimeValid(event) || !bankTimeValid(incoming)){
    await hold(db,event);
    return 'conflict';
  }
  if(!next.complete)return 'waiting';
  if(!saved.complete){
    // Preserve the original evidence. Use the complete authenticated statement
    // as one unit, without inventing a gateway from the register or the transfer description.
    const payload=JSON.stringify({...raw,previousQrEvidence:JSON.parse(event.payload)});
    await db.update(bank).set({payload,status:'unmatched',reason:'Chờ đối chiếu QR POS và phiếu thu gốc.'})
      .where(eq(bank.id,event.id));
  }
  return 'ready';
}

export async function qrDestinationHeld(db:CashDb,q:RequestRow){
  const {sepayCredit}=JSON.parse(q.cart);
  const no=reservedPosOrderNo(q.cart);
  if(!sepayCredit?.id && !no)return false;
  const rows=await db.select({content:bank.content}).from(bank).where(and(eq(bank.status,'review'),
    eq(bank.reason,destinationReview), sepayCredit?.id ? eq(bank.id,sepayCredit.id) :
      sql`position(${normalizePosReference(no!)} in regexp_replace(upper(${bank.content}),'[^A-Z0-9]','','g'))>0`));
  return rows.some(row=>sepayCredit?.id || matchesPosQrReferenceInContent(q,row.content));
}

// Resolve the number prefix from the authenticated register and its warehouse.
// The bank callback attributes the credit by the exact reserved number and the register's verified bank destination.
export async function qrDestination(db:CashDb,reg:typeof posRegisters.$inferSelect,q?:RequestRow){
  const prefix=await posOrderPrefixFor(db,reg);
  // Quầy không thuộc cửa hàng LOCK/ML (vd Sale Admin) dùng số chung POS_; vẫn bắt buộc ngân hàng và pháp nhân hợp lệ.
  if(!reg.active || !await bankDestination(db,reg))
    throw new AppError(409,'Chưa xác định được cửa hàng, ngân hàng nhận hoặc pháp nhân của quầy. Quản lý cần kiểm tra cấu hình trước khi tạo QR.');
  if(q){
    const cart=JSON.parse(q.cart), no=reservedPosOrderNo(q.cart);
    if(!no || posOrderNoPrefix(no)!==prefix || cart.registerId!==reg.id || cart.shiftId!==q.shiftId ||
       cart.qrBank?.bankCode!==reg.bankCode || cart.qrBank.bankAccountName!==reg.bankAccountName ||
       posAccount(cart.qrBank.bankAccount)!==posAccount(reg.bankAccount))throw conflict();
  }
  return prefix;
}

async function validate(db:CashDb,q:RequestRow,e:Credit){
  requireCreditTime(e,q);
  const cart=JSON.parse(q.cart),no=reservedPosOrderNo(q.cart);
  const [row]=await db.select({reg:posRegisters}).from(posShifts)
    .innerJoin(posRegisters,eq(posRegisters.id,posShifts.registerId)).where(eq(posShifts.id,q.shiftId));
  if(!row || !no || !onlyIssuedReference(e.content,no) || e.transferType!=='in' || e.amount!==q.amount ||
    !await matchesStore(db,row.reg,e) ||
    (cart.sepayCredit && !sameBinding(cart.sepayCredit,e)))throw conflict();
  await qrDestination(db,row.reg,q);
  if(e.orderId||e.paymentId||e.webOrderId||!pendingQr(e))throw conflict();
  await assertUnclaimed(db,e.id,e.providerId);
  const [state]=await db.select().from(states).where(eq(states.transactionId,e.id));
  if(state)throw conflict();
  // Two credits for one printed reference require human review, even when
  // only one has sent the confirmation callback so far.
  const [other]=await db.select({id:bank.id}).from(bank).where(and(eq(bank.transferType,'in'),
    sql`${bank.id}<>${e.id} and position(${normalizePosReference(no)} in regexp_replace(upper(${bank.content}),'[^A-Z0-9]','','g'))>0`)).limit(1);
  if(other)throw conflict();
  return row.reg;
}

// Authenticated callback. Persist the bank event even if the inbox pull has not
// arrived yet. Confirmation reserves evidence only; checkout links the receipt.
export async function receiveQrCredit(db:CashDb,body:Record<string,unknown>,id:string){
  const p=parseSepayBankTransaction(body);
  if(String(body.id??body.transactionId??body.transaction_id??'')!==p.providerId || body.source || body.sepayApi)throw conflict();
  await db.execute(sql`select pg_advisory_xact_lock(hashtext(${'sepay:'+p.providerId}))`);
  let [event]=await db.select().from(bank).where(eq(bank.providerId,p.providerId)).for('update');
  if(!event)[event]=await db.insert(bank).values({...p,id:crypto.randomUUID(),receivedAt:new Date().toISOString(),status:'unmatched'}).returning();
  await cashLock(db);
  const [q]=await db.select().from(posPaymentRequests).where(eq(posPaymentRequests.id,id)).for('update');
  if(!q||!event||event.amount!==p.amount||event.content!==p.content||proofInstant(event.transactionAt)!==proofInstant(p.transactionAt)||
    posAccount(event.accountNumber)!==posAccount(p.accountNumber)||event.transferType!==p.transferType)throw conflict();
  requireCreditTime(p,q);
  requireCreditTime(event,q);
  return {q,event,async replay(orderId:string){
    const [row]=await db.select({reg:posRegisters}).from(posShifts)
      .innerJoin(posRegisters,eq(posRegisters.id,posShifts.registerId)).where(eq(posShifts.id,q.shiftId));
    if(!row || event!.orderId!==orderId || !event!.paymentId || event!.status!=='matched' ||
       !await matchesStore(db,row.reg,p) || !await matchesStore(db,row.reg,event!))throw conflict();
  },async reserve(){
    const reg=await validate(db,q,event!);
    if(event!.payload!==p.payload && !await matchesStore(db,reg,p))throw conflict();
    if(q.confirmedAt&&!JSON.parse(q.cart).sepayCredit)throw conflict();
    return JSON.stringify({...JSON.parse(q.cart),sepayCredit:qrBinding(event!)});
  }};
}

export async function checkConfirmedQr(db:CashDb,q:RequestRow){
  const ref=JSON.parse(q.cart).sepayCredit;
  if(!ref?.id||!ref.providerId)throw conflict();
  // Checkout may discover a confirmed QR only after locking the cash ledger.
  // Never wait in reverse lock order; retry on contention.
  const [lock]=await db.select({ok:sql<boolean>`pg_try_advisory_xact_lock(hashtext(${'sepay:'+ref.providerId}))`}).from(posPaymentRequests).where(eq(posPaymentRequests.id,q.id));
  if(!lock?.ok)throw conflict();
  const [event]=await db.select().from(bank).where(and(eq(bank.id,ref.id),eq(bank.providerId,ref.providerId)))
    .for('update',{noWait:true}).catch(()=>{throw conflict();});
  if(!event)throw conflict();
  await validate(db,q,event);
  return event;
}

// Historical deposit checkouts created a receipt and consumed the QR, but
// sometimes left SePay unlinked. Only an explicit choice of the existing
// receipt can resolve that case. Caller holds provider, bank and cash locks.
export async function checkPriorDeposit(db:CashDb,e:Credit,orderId:string,paymentId?:string){
  const reject=()=>new AppError(409,'Cần chọn đúng phiếu cọc chuyển khoản của đơn QR gốc. Thiếu chứng từ hoặc có nhiều phiếu trùng, chưa gắn SePay.');
  if(!paymentId || orderId.startsWith('web:') || e.webOrderId || e.paymentId || e.status==='matched' ||
      (e.orderId && e.orderId!==orderId))throw reject();
  const [order]=await db.select().from(salesOrders).where(eq(salesOrders.id,orderId));
  if(!order?.posPaymentRequestId || order.channel!=='pos' || ['draft','cancelled'].includes(order.status))throw reject();
  const [q]=await db.select().from(posPaymentRequests).where(eq(posPaymentRequests.id,order.posPaymentRequestId));
  if(!q?.confirmedAt || q.shiftId!==order.shiftId || reservedPosOrderNo(q.cart)!==order.orderNo ||
     JSON.parse(q.cart).codDepositAmount!==e.amount)throw reject();
  const rows=await db.select().from(customerPayments).where(and(eq(customerPayments.orderId,orderId),
    eq(customerPayments.method,'transfer'),eq(customerPayments.amount,e.amount),
    sql`${customerPayments.voidedAt} is null`)).limit(2);
  const receipt=rows[0];
  if(rows.length!==1 || !receipt || receipt.id!==paymentId || receipt.shiftId!==order.shiftId ||
    !['pos_deposit','pos_cod_deposit'].includes(receipt.paymentSource) ||
    (receipt.reference && receipt.reference!==order.orderNo))throw reject();
  const [used]=await db.select({id:bank.id}).from(bank).where(eq(bank.paymentId,paymentId)).limit(1);
  const [allocated]=await db.select({id:sepayPaymentAllocations.id}).from(sepayPaymentAllocations)
    .where(and(eq(sepayPaymentAllocations.paymentId,paymentId),sql`${sepayPaymentAllocations.voidedAt} is null`)).limit(1);
  if(used||allocated)throw reject();
  await validate(db,q,e);
  // Allocation must verify the same source as the quick confirmation path.
  let raw;
  try { raw=parseSepayBankTransaction(JSON.parse(e.payload)); }
  catch { throw reject(); }
  if(raw.providerId!==e.providerId || raw.transferType!==e.transferType || raw.amount!==e.amount ||
     raw.accountNumber!==e.accountNumber || raw.content!==e.content ||
     proofInstant(raw.transactionAt)!==proofInstant(e.transactionAt))throw reject();
}

/**
 * Giao dịch SePay tải về theo lịch (API) mang đúng mã QR POS: xác nhận QR như webhook,
 * để quầy không phải tích tay. Cùng các bước kiểm tra của webhook (mã QR duy nhất, đúng số tiền,
 * đúng tài khoản/ngân hàng quầy, chuyển trong hạn QR, chưa gắn chứng từ, không có giao dịch trùng mã).
 * Không ghi phiếu thu: thanh toán tại quầy mới lập đơn và gắn giao dịch.
 * Trả về id QR đã xác nhận, hoặc null khi không đủ điều kiện (để quản lý đối soát tay).
 */
export async function confirmPulledQrCredit(db:CashDb,eventId:string,callback?:SepayPayment):Promise<string|null>{
  const [hint]=await db.select().from(bank).where(eq(bank.id,eventId)).limit(1);
  if(!hint || hint.transferType!=='in' || hint.orderId || hint.paymentId || hint.webOrderId || !pendingQr(hint))return null;
  const normalized=normalizePosReference(hint.content);
  const numbers=posQrOrderNumbersInContent(hint.content);
  if(numbers.length!==1)return null;
  const rows=await db.select().from(posPaymentRequests)
    .where(sql`${posPaymentRequests.cart}::jsonb->>'reservedOrderNo' = ${numbers[0]!}`);
  const matches=rows.filter(q=>matchesPosQrReferenceInContent(q,hint.content));
  if(matches.length!==1)return null;
  const id=matches[0]!.id;
  try{
    return await db.transaction(async tx=>{
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'sepay:'+hint.providerId}))`);
      const [event]=await tx.select().from(bank).where(eq(bank.id,hint.id)).for('update');
      await cashLock(tx);
      const [q]=await tx.select().from(posPaymentRequests).where(eq(posPaymentRequests.id,id)).for('update');
      if(!event || !q || q.confirmedAt)return null;
      const [used]=await tx.select({id:salesOrders.id}).from(salesOrders).where(eq(salesOrders.posPaymentRequestId,q.id)).limit(1);
      if(used)return null;
      // Chỉ tự xác nhận khi ca tạo QR còn mở; QR của ca đã kết để quản lý phục hồi theo mã gốc.
      const [shift]=await tx.select({closedAt:posShifts.closedAt}).from(posShifts).where(eq(posShifts.id,q.shiftId));
      if(!shift || shift.closedAt)return null;
      if(event.orderId || event.webOrderId || event.paymentId || !pendingQr(event))return null;
      const evidence=qrBankEvidence(event.payload,event.accountNumber);
      const issued=JSON.parse(q.cart).qrBank;
      if(!issued)return null;
      if(event.amount!==q.amount || !evidence || posAccount(issued.bankAccount)!==posAccount(event.accountNumber) ||
         (evidence.code && bankCode(issued.bankCode)!==evidence.code)){
        await hold(tx,event);
        return null;
      }
      if(!evidence.complete)return null;
      const reg=await validate(tx,q,event);
      if(callback){
        requireCreditTime(callback,q);
        if(callback.providerId!==event.providerId || callback.content!==event.content ||
           callback.amount!==event.amount || proofInstant(callback.transactionAt)!==proofInstant(event.transactionAt) ||
           !await matchesStore(tx,reg,callback))return null;
      }
      const cart=JSON.parse(q.cart);
      // Đổi hàng có tín dụng giữ chỗ: tiền đến muộn cần quản lý đối soát, không tự xác nhận.
      if(cart.exchangeAllocationId)return null;
      const deposit=cart.codDepositAmount!==undefined;
      if(deposit){
        const accepts=await depositDestination(tx,reg,q.cart,q.shiftId);
        if(!accepts?.(event.payload))return null;
      }
      await tx.update(posPaymentRequests).set({confirmedAt:new Date().toISOString(),
        cart:JSON.stringify({...cart,sepayCredit:qrBinding(event),...(deposit?{depositDestinationVerified:true}:{})})})
        .where(eq(posPaymentRequests.id,q.id));
      return q.id;
    });
  }catch(e){
    if(e instanceof AppError)return null;
    throw e;
  }
}
