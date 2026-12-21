import { sql, type SQLWrapper } from 'drizzle-orm';
import { sepayEntityMap, sepayHolderEntity } from '../domain/sepay-entities.ts';
import { posRegisters } from '../pos-schema.ts';
import type { CashDb } from './cash-store.ts';

type Destination = Pick<typeof posRegisters.$inferSelect,'bankAccount'|'bankCode'|'bankAccountName'>;
const aliases = new Map([
  ['VIETCOMBANK','VCB'], ['VCB','VCB'], ['970436','VCB'],
  ['ACB','ACB'], ['970416','ACB'],
  ['MBBANK','MB'], ['MB','MB'], ['970422','MB'],
  ['TECHCOMBANK','TCB'], ['TCB','TCB'], ['970407','TCB'],
]);
function bankCode(value: unknown) {
  if (typeof value !== 'string') return;
  return aliases.get(value.trim().toUpperCase());
}

// Same separators for register configuration, issued QR, ledger and raw SePay data.
// Never coerce numbers (leading zeroes), or discard punctuation to make a match.
const spaces = ' \t\u00a0';
export function posAccount(value: unknown) {
  if (typeof value !== 'string') return '';
  const number = value.replace(/[ \t\u00a0]/g,'');
  return /^[0-9]{4,100}$/.test(number) ? number : '';
}
export function matchesAccount(column: SQLWrapper, number: string) {
  return sql`translate(${column}, ${spaces}, '') = ${number}`;
}

// Only the authenticated shift's register supplies the target. Other registers,
// including inactive ones, may invalidate it but never supply missing evidence.
export async function bankDestination(db: CashDb, register: Destination) {
  const code = bankCode(register.bankCode);
  const account = posAccount(register.bankAccount);
  const entity = sepayHolderEntity(register.bankAccountName);
  if (!code || !account || !entity) return;
  const registers = await db.select({accountNumber:posRegisters.bankAccount,
    accountName:posRegisters.bankAccountName, bankCode:posRegisters.bankCode})
    .from(posRegisters);
  const scoped = [];
  for (const r of registers) {
    const other = bankCode(r.bankCode);
    if (other && other !== code) continue;
    if (posAccount(r.accountNumber) !== account) {
      // Malformed variants cannot prove ownership. Block a possible collision.
      if (r.accountNumber.replace(/[^0-9]/g,'') === account) return;
      continue;
    }
    if (!other || sepayHolderEntity(r.accountName) !== entity) return;
    scoped.push({...r,accountNumber:account});
  }
  if (!scoped.length || sepayEntityMap(scoped).get(account) !== entity) return;
  return acceptsDestination(code, account);
}

function acceptsDestination(code:string, account:string) {
  return (payload:string) => {
    try {
      const body = JSON.parse(payload);
      const read = body.source === 'sepay_api';
      const row = read ? body.sepayApi : body;
      if (!row || (!read && (body.source || body.sepayApi)) ||
          posAccount(read ? row.account_number : body.accountNumber)!==account) return false;
      if (bankCode(read ? row.bank_brand_name : body.gateway)!==code) return false;
      return [row.bank_code,row.bank_brand_name,row.bankCode,row.gateway,body.gateway,body.bankCode,body.bank_code,body.bank_brand_name]
        .every(value => value===undefined || bankCode(value)===code)
        && [body.accountNumber,body.account_number,row.account_number,row.accountNumber].every(value => value===undefined || posAccount(value)===account);
    } catch { return false; }
  };
}

// A confirmed timestamp alone does not prove which bank received a deposit.
export async function depositDestination(db: CashDb, register: typeof posRegisters.$inferSelect,
  cart: string, shiftId: string) {
  const snapshot = JSON.parse(cart);
  const issued = snapshot.qrBank;
  if (!issued || snapshot.registerId !== register.id || snapshot.shiftId !== shiftId ||
      bankCode(issued.bankCode) !== bankCode(register.bankCode) ||
      posAccount(issued.bankAccount) !== posAccount(register.bankAccount) ||
      typeof issued.bankAccountName !== 'string' ||
      sepayHolderEntity(issued.bankAccountName) !== sepayHolderEntity(register.bankAccountName)) return;
  return bankDestination(db, register);
}

// Compare both raw sources before a duplicate can be reused. The register
// and the issued QR are still checked separately under the cash lock.
export function sameQrDestination(saved:string, incoming:string, accountNumber:string, channel:'webhook'|'pull') {
  try {
    const body=JSON.parse(incoming);
    if(channel==='webhook' && (body.source || body.sepayApi))return false;
    const code=bankCode(channel==='pull' ? body.sepayApi?.bank_brand_name : body.gateway);
    const account=posAccount(accountNumber);
    if(!code || !account)return false;
    const accepts=acceptsDestination(code,account);
    return accepts(saved) && accepts(incoming);
  } catch { return false; }
}
