import {and,eq,sql} from 'drizzle-orm';
import {auditLogs} from '../../../core/db/schema.ts';
import {foldSql} from '../../../core/text/fold.ts';
import {sepayTransactions as bank} from '../../integrations/schema.ts';
import {parseSepayPayment} from '../../integrations/domain/sepay-payment.ts';
import type {StaffEnv} from '../../staff/api/auth-routes.ts';
import {salesOrders as orders,salesContracts as contracts} from '../schema.ts';
import {posRegisters as registers} from '../pos-schema.ts';
import {sepayEntityMap,sepayHolderEntity} from '../domain/sepay-entities.ts';
import {VG_SEPAY_ACCOUNT,defaultSepayCrmAccount} from '../domain/sepay-crm-account.ts';
import {bankTimeValid} from './pos-credit-time.ts';
import {acceptsDestination,bankCode,posAccount,qrBankEvidence} from './pos-bank-destination.ts';
import {providerMatches} from './sepay-credit-guard.ts';
import type {CashDb} from './cash-store.ts';

type Credit=typeof bank.$inferSelect;
type Config=Pick<StaffEnv,'sepayReceiptAccounts'>;

function originalCredit(e:Credit){
  if(!providerMatches(e))return false;
  try {
    const raw=JSON.parse(e.payload);
    const parsed=parseSepayPayment(raw);
    // CRM/Web historically accept local ICT with either separator. Normalize
    // only that exact wire shape for comparison, never the persisted evidence.
    // POS additionally checks the original, unmodified payload at claim time.
    for(const row of [raw,raw.sepayApi])if(row){
      for(const key of ['transactionDate','transaction_date','transactionTime','transaction_time']){
        const value=row[key];
        if(typeof value==='string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?$/.test(value))
          row[key]=value.replace('T',' ');
      }
    }
    if(!bankTimeValid({transactionAt:e.transactionAt,payload:JSON.stringify(raw)}))return false;
    if(![raw.id,raw.transactionId,raw.transaction_id].some(v=>String(v)===e.providerId) ||
       parsed.providerId!==e.providerId || parsed.amount!==e.amount ||
       parsed.content!==e.content || parsed.accountNumber!==e.accountNumber)return false;
    if(raw.source==='sepay_api'){
      const row=raw.sepayApi;
      const amount=(v:unknown)=>/^\d+(?:\.0+)?$/.test(String(v))?Number(v):NaN;
      if(String(row.id)!==e.providerId || amount(row.amount_in)!==e.amount ||
         amount(row.amount_out)!==0 || row.transaction_content?.trim()!==e.content)return false;
    }
    return true;
  }catch{return false;}
}

// Only a known different bank disambiguates identical account numbers.
// Unknown banks and conflicting owners, including inactive registers, block reuse.
export async function allocationSource(db:CashDb,env:Config,e:Credit,lock=false){
  const evidence=qrBankEvidence(e.payload,e.accountNumber);
  const account=posAccount(e.accountNumber);
  if(!account || !evidence?.complete || !evidence.code || !originalCredit(e))return null;
  const code=evidence.code;
  const query=db.select({id:registers.id,number:registers.bankAccount,name:registers.bankAccountName,
    code:registers.bankCode,active:registers.active}).from(registers)
    .where(sql`regexp_replace(${registers.bankAccount},'[^0-9]','','g')=${account}`);
  const rows=await (lock?query.for('share'):query);
  const matches=rows.filter(r=>!bankCode(r.code)||bankCode(r.code)===code);
  // Official CRM destinations use ACB, as in orderPaymentQr.
  const standard=code==='ACB'?sepayEntityMap([]).get(account):undefined;
  const owner=standard ?? (matches[0] && sepayHolderEntity(matches[0].name));
  if(!owner || owner==='unassigned' || matches.some(r=>posAccount(r.number)!==account ||
     bankCode(r.code)!==code || sepayHolderEntity(r.name)!==owner))return null;
  const active=matches.filter(r=>r.active);
  if(!active.length && (!standard || matches.length))return null;
  const entity=owner==='vigifts'?'VG':'BN';
  const approved=active.length>0 || !!env.sepayReceiptAccounts?.includes(account);
  if(!approved && !(code==='ACB' && account===VG_SEPAY_ACCOUNT))return null;

  // After an unlink, a changed register mapping cannot redirect this bank credit.
  const [history]=await db.select({data:auditLogs.data}).from(auditLogs).where(and(
    eq(auditLogs.module,'cash'),eq(auditLogs.entityType,'sepay_transaction'),
    eq(auditLogs.entityId,e.id),eq(auditLogs.action,'sepay.unlink-voided')));
  if(history){
    try{
      const saved=JSON.parse(history.data);
      if(saved.entity!==entity || saved.bankCode!==code || saved.account!==account ||
         saved.providerId!==e.providerId || saved.amount!==e.amount)return null;
    }catch{return null;}
  }
  // Match the exact raw bank evidence for stores, including every alias.
  // Do not reclassify these verified registers by account number alone.
  // On save the selected rows are held FOR SHARE until the batch commits.
  const registerIds=acceptsDestination(code,account)(e.payload)?active.map(r=>r.id):[];
  return {entity,account,bankCode:code,approved,registerIds,
    posRegisterIds:bankTimeValid(e)?registerIds:[]};
}

type Source=NonNullable<Awaited<ReturnType<typeof allocationSource>>>;

// Apply before LIMIT/OFFSET. Contract takes precedence over the quote type.
export function crmCandidateScope(source:Source){
  return and(eq(orders.channel,'crm'),
    sql`coalesce(${contracts.legalEntity},case when ${orders.quoteType}='VIGIFTS' then 'VG'
      when ${orders.quoteType} in ('HRC','B2B') then 'BN' end)=${source.entity}`,
    source.approved?undefined:sql`regexp_replace(${foldSql(contracts.contractNo)},'[[:space:]]','','g') ~ '(^|/)hdkt/vg-[a-z0-9]'`);
}

export function matchesCrmTarget(source:Source,quoteType:string,contract?:{entity:string;no:string}){
  const entity=contract?.entity ?? (quoteType==='VIGIFTS'?'VG':['HRC','B2B'].includes(quoteType)?'BN':null);
  return source.entity===entity && (source.approved || defaultSepayCrmAccount(contract?.no)===source.account);
}
