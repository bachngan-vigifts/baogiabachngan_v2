import {AppError} from '../../../core/errors.ts';

type Evidence={transactionAt:string;payload:string};
type Window={createdAt:string;expiresAt:string};

// Persisted instants require an explicit zone. The native SePay wire format
// YYYY-MM-DD HH:mm:ss is ICT, as in parseSepayBankTransaction.
export function proofInstant(value:unknown,wire=false):number {
  if(typeof value!=='string')return NaN;
  const m=/^(\d{4}-\d\d-\d\d)([T ])([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(\.\d{1,3})?(Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))?$/.exec(value);
  if(!m || m[7]==='-00:00' || (!m[7] && !(wire && m[2]===' ')))return NaN;
  const date=Date.parse(m[1]+'T00:00:00Z');
  if(!Number.isFinite(date)||new Date(date).toISOString().slice(0,10)!==m[1])return NaN;
  return Date.parse(value.replace(' ','T')+(m[7]?'':'+07:00'));
}
const keys=['transactionDate','transaction_date','transactionTime','transaction_time'];
export function bankTimeValid(e:Evidence){
  const paid=proofInstant(e.transactionAt);
  if(!Number.isFinite(paid)||paid>Date.now())return false;
  try{
    const raw=JSON.parse(e.payload);
    const agrees=(row:Record<string,unknown>)=>{
      const times=keys.filter(k=>Object.hasOwn(row,k));
      return times.length>0 && times.every(k=>proofInstant(row[k],true)===paid);
    };
    return agrees(raw) && ((raw.source!=='sepay_api' && !Object.hasOwn(raw,'sepayApi')) || agrees(raw.sepayApi));
  }catch{return false;}
}
export function qrTimeValid(q:Window,e:Evidence){
  const start=proofInstant(q.createdAt),end=proofInstant(q.expiresAt),paid=proofInstant(e.transactionAt);
  return start<end && start<=paid && paid<=end && bankTimeValid(e);
}
export function requireCreditTime(e:Evidence,q?:Window){
  if(!(q?qrTimeValid(q,e):bankTimeValid(e)))
    throw new AppError(409,'Chờ rà soát thời gian QR và giao dịch ngân hàng. Chưa gắn SePay hoặc ghi thu.');
}
