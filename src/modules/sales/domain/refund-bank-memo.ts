import { fold } from '../../../core/text/fold.ts';
import { isPayrollTransfer } from './sepay-page.ts';

// Accept a single instruction, optionally followed by one complete reference.
// Separators inside a code are significant (e.g. DH-12 and DH-12-1).
const instruction = /^(?:hoan(?: tien)? (?:cho )?(?:khach(?: hang)?(?: (?:ma )?don(?: hang)?)?|don(?: hang)?)|tra lai tien (?:cho )?khach(?: hang)?(?: (?:ma )?don(?: hang)?)?)(?=$|[\s:#])/;
const trailingCode = /^(?:\s*:\s*#?|\s+#?|#)([a-z0-9]+(?:[-_.\/][a-z0-9]+)*)$/;

export function customerRefundMemo(content: string, orderNo?: string) {
  const memo = fold(content);
  if (isPayrollTransfer(content) || /ncc|nha cung cap|supplier|vendor/.test(memo)) return false;
  const phrase = instruction.exec(memo);
  if (!phrase) return false;
  const remainder = memo.slice(phrase[0].length);
  if (!remainder) return orderNo === undefined;
  const code = trailingCode.exec(remainder)?.[1];
  return !!code && (orderNo === undefined || code === fold(orderNo).replace(/^#/, ''));
}
