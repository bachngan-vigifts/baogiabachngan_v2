import { sha256Hex } from '../../staff/domain/session.ts';
import { and, eq, inArray, or } from 'drizzle-orm';
import { AppError } from '../../../core/errors.ts';
import { mailerReady, type MailerConfig } from '../../../core/mail/send-mail.ts';
import { supplierOrderEvents as events } from '../schema.ts';
import type { Db } from './purchase-store.ts';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
// One durable slot for the order PDF across sessions, users and retries.
// An edited file or recipient cannot open a second slot for the same revision.
export const orderMailId = (id: string, revision: number) =>
  'purchase-mail:' + sha256Hex(JSON.stringify(['order-pdf', id, revision]));

export async function mailState(db: Db | Tx, id: string, revision: number) {
  const records = await db.select({ data: events.data, action: events.action }).from(events)
    .where(and(eq(events.shipmentId, id), or(eq(events.id, orderMailId(id, revision)), inArray(events.action, ['mail_pending','mail_verified']))));
  const pending = records.find(row => row.action === 'mail_pending');
  const verified = records.some(row => (row.action === 'mail_verified' || row.action === 'mail') && JSON.parse(row.data).revision === revision);
  return { pending: !!pending, attempt: pending ? JSON.parse(pending.data).attempt as string | undefined : undefined, verified };
}

const unknown = () => new AppError(409, 'Chưa đủ bằng chứng từ Resend cho lần gửi này. Vẫn khoá gửi lại.');
const addresses = (v: unknown) => Array.isArray(v) && v.every(x => typeof x === 'string')
  ? JSON.stringify(v.map(x => x.trim().toLowerCase()).sort()) : null;

// Never send from this path. Only the provider can supply the outcome and the matching attempt tag.
export async function reconcileMail(db: Db, cfg: MailerConfig | undefined, id: string, actorId: string,
  body: Record<string,unknown>) {
  const { attempt, providerId } = body;
  if (typeof attempt !== 'string' || !attempt || typeof providerId !== 'string' ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(providerId))
    throw new AppError(400, 'Nhập mã email Resend hợp lệ.');
  const [row] = await db.select().from(events).where(and(eq(events.shipmentId,id),eq(events.action,'mail_pending')));
  if (!row || !mailerReady(cfg)) throw unknown();
  const saved = JSON.parse(row.data);
  if (saved.attempt !== attempt) throw unknown();
  const result = await (cfg.fetch ?? fetch)('https://api.resend.com/emails/' + providerId, {
    method:'GET', headers:{authorization:'Bearer ' + cfg.apiKey}, redirect:'error', signal:AbortSignal.timeout(10000)
  }).catch(() => null);
  if (!result?.ok) throw unknown();
  const mail = await result.json().catch(() => null) as {
    id:string; subject:string; to:string[]; cc?:string[]; last_event:string; tags?:{name:string;value:string}[]
  } | null;
  if (!mail || mail.id !== providerId || mail.subject !== saved.subject ||
      addresses(mail.to) !== addresses([saved.to]) || addresses(mail.cc ?? []) !== addresses(saved.cc) ||
      !Array.isArray(mail.tags) || !mail.tags.some(t => t?.name === 'crm_attempt' && t.value === attempt)) throw unknown();
  const sent = ['sent','delivered','opened','clicked','complained'].includes(mail.last_event);
  if (!sent && mail.last_event !== 'failed') throw unknown();
  await db.transaction(async tx => {
    const at = new Date().toISOString();
    const evidence = { attempt, providerId, status:mail.last_event, revision:saved.revision };
    // Compare the original attempt as well as its key. Another reviewer may have released it already.
    const updated = await tx.update(events).set({
      ...(sent ? {} : {id:crypto.randomUUID()}), action:sent ? 'mail_verified' : 'mail_rejected',
      summary:sent ? 'Resend xác nhận đã gửi email.' : 'Resend xác nhận gửi thất bại.',
      data:JSON.stringify({...saved, ...evidence, sent})
    }).where(and(eq(events.id,row.id),eq(events.action,'mail_pending'),eq(events.data,row.data))).returning({id:events.id});
    if (!updated.length) throw new AppError(409,'Lần gửi đã thay đổi. Tải lại đơn.');
    await tx.insert(events).values({id:crypto.randomUUID(),shipmentId:id,actorId,at,action:'mail_review',
      summary:sent ? 'Đã đối chiếu Resend, không gửi lại.' : 'Đã đối chiếu Resend, có thể gửi lại.',
      data:JSON.stringify({...evidence, originalActor:row.actorId, originalAt:row.at})});
  });
  return {sent};
}
