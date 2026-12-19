import {and,eq,sql} from 'drizzle-orm';
import {sepayTransactions as bank} from '../../integrations/schema.ts';
import {parseSepayBankTransaction} from '../../integrations/domain/sepay-payment.ts';
import {posPaymentRequests,posRegisters,posShifts} from '../pos-schema.ts';
import {normalizePosReference,reservedPosOrderNo} from '../domain/pos-qr-reference.ts';
import {sepayReconciliationStates as states} from '../sepay-allocation-schema.ts';
import {assertUnclaimed,conflict,matchesStore,qrBinding,sameBinding,pendingQr} from './sepay-credit-guard.ts';
import {onlyIssuedReference} from './pos-qr-recovery.ts';
import {cashLock,type CashDb} from './cash-store.ts';
import {posAccount} from './pos-bank-destination.ts';

type RequestRow=typeof posPaymentRequests.$inferSelect;
type Credit=typeof bank.$inferSelect;

async function validate(db:CashDb,q:RequestRow,e:Credit){
  const cart=JSON.parse(q.cart),no=reservedPosOrderNo(q.cart);
  const [row]=await db.select({reg:posRegisters}).from(posShifts)
    .innerJoin(posRegisters,eq(posRegisters.id,posShifts.registerId)).where(eq(posShifts.id,q.shiftId));
  if(!row || !no || !onlyIssuedReference(e.content,no) || e.transferType!=='in' || e.amount!==q.amount ||
    cart.registerId!==row.reg.id || cart.shiftId!==q.shiftId || cart.qrBank?.bankCode!==row.reg.bankCode ||
    cart.qrBank.bankAccountName!==row.reg.bankAccountName || posAccount(cart.qrBank.bankAccount)!==posAccount(row.reg.bankAccount) ||
    !await matchesStore(db,row.reg,e) || !Number.isFinite(Date.parse(e.transactionAt)) ||
    Date.parse(e.transactionAt)<Math.floor(Date.parse(q.createdAt)/1000)*1000 ||
    (cart.sepayCredit && !sameBinding(cart.sepayCredit,e)))throw conflict();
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
  if(!q||!event||event.amount!==p.amount||event.content!==p.content||event.transactionAt!==p.transactionAt||
    posAccount(event.accountNumber)!==posAccount(p.accountNumber)||event.transferType!==p.transferType)throw conflict();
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
