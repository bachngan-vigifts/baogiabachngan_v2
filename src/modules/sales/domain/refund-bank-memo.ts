import { fold } from '../../../core/text/fold.ts';
import { isPayrollTransfer } from './sepay-page.ts';

// Accept a single instruction, optionally followed by one complete reference.
// Separators inside a code are significant (e.g. DH-12 and DH-12-1).
const instruction = /^(?:hoan(?: tien)? (?:cho )?(?:khach(?: hang)?(?: (?:ma )?don(?: hang)?)?|don(?: hang)?)|tra lai tien (?:cho )?khach(?: hang)?(?: (?:ma )?don(?: hang)?)?)(?=$|[\s:#])/;
const trailingCode = /^(?:\s*:\s*#?|\s+#?|#)([a-z0-9]+(?:[-_.\/][a-z0-9]+)*)$/;

// Validate the bank-generated suffix before folding: its reference must be ASCII.
const bankWebSuffix = / ([0-9]+)-[0-9]{6}-(?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9] [A-Za-z0-9]{16}$/;

export function customerRefundMemo(content: string, orderNo: string | null, source: 'web' | 'pos-crm' = 'web') {
  const memo = fold(content);
  if (isPayrollTransfer(content) || /ncc|nha cung cap|supplier|vendor/.test(memo)) return false;
  if (source === 'web' && orderNo) {
    const raw = content.trim();
    const suffix = bankWebSuffix.exec(raw);
    if (suffix && fold(raw.slice(0,suffix.index)) === 'chuyen hoan tien web')
      return suffix[1] === orderNo.trim().replace(/^#/, '');
  }
  const phrase = instruction.exec(memo);
  if (!phrase) return false;
  const remainder = memo.slice(phrase[0].length);
  if (!remainder) return source === 'pos-crm';
  const code = trailingCode.exec(remainder)?.[1];
  return !!code && code === fold(orderNo).replace(/^#/, '');
}
