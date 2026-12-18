import { eq } from 'drizzle-orm';
import { sepayEntityMap } from '../domain/sepay-entities.ts';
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

// A receiving account belongs to a bank and a legal entity. The transfer memo
// and the originating bank are never evidence for the destination.
export async function bankDestination(db: CashDb, register: Destination) {
  const code = bankCode(register.bankCode);
  const account = register.bankAccount;
  if (!code || !account) return;
  const registers = await db.select({accountNumber:posRegisters.bankAccount,
    accountName:posRegisters.bankAccountName, bankCode:posRegisters.bankCode})
    .from(posRegisters).where(eq(posRegisters.bankAccount,account));
  const entity = sepayEntityMap(registers).get(account);
  if (registers.some(r => !bankCode(r.bankCode) || sepayEntityMap([r]).get(account)!==entity)) return;
  if (!entity || entity==='unassigned' || sepayEntityMap([{accountNumber:account,
    accountName:register.bankAccountName}]).get(account)!==entity) return;
  return (payload:string) => {
    try {
      const body = JSON.parse(payload);
      const read = body.source === 'sepay_api';
      const row = read ? body.sepayApi : body;
      if (!row || (!read && (body.source || body.sepayApi)) ||
          (read ? row.account_number : body.accountNumber)!==account) return false;
      if (bankCode(read ? row.bank_brand_name : body.gateway)!==code) return false;
      return [row.bank_code,row.bank_brand_name,row.bankCode,row.gateway,body.gateway,body.bankCode,body.bank_code,body.bank_brand_name]
        .every(value => value===undefined || bankCode(value)===code)
        && [body.accountNumber,body.account_number,row.account_number].every(value => value===undefined || value===account);
    } catch { return false; }
  };
}
