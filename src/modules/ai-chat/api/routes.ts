import { and, count, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { AppError } from '../../../core/errors.ts';
import { json, readJson, type Router } from '../../../core/http/router.ts';
import type { SessionState, StaffEnv } from '../../staff/api/auth-routes.ts';
import { sha256Hex } from '../../staff/domain/session.ts';
import { cleanPageLabel } from '../domain/guide.ts';
import { askCrmHelper } from './claude.ts';
import { employees } from '../../staff/schema.ts';
import { aiChatHelpfulVotes as votes, aiChatQuestions as questions } from '../schema.ts';

type Ctx = Parameters<Parameters<Router<StaffEnv>['get']>[1]>[0];
const member = (c: Ctx) => (c.state.session as SessionState).member;
const nowIso = () => new Date().toISOString();
const clean = (value: unknown, max: number) => String(value ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);
const sensitive = (value: string) => /(?:mật\s*khẩu|password|access[_ -]?token|api[_ -]?key|secret|lương|thưởng|sức khỏe|kỷ luật|mâu thuẫn cá nhân|\b0\d{9}\b|\b\d{9,12}\b)/iu.test(value);

export function registerAiChatRoutes(router: Router<StaffEnv>) {
  router.get('/ai-chat/questions', async c => {
    const m = member(c), q = clean(c.url.searchParams.get('q'), 100), topic = clean(c.url.searchParams.get('topic'), 60), page = Math.max(1, Number(c.url.searchParams.get('page')) || 1), limit = 20;
    const where = and(eq(questions.createdBy, m.id), topic ? eq(questions.topic, topic) : undefined, q ? or(ilike(questions.question, `%${q.replace(/[%_\\]/g, '\\$&')}%`), ilike(questions.answer, `%${q.replace(/[%_\\]/g, '\\$&')}%`)) : undefined);
    const helpful = sql<number>`(select count(*) from ${votes} v where v.question_id = ${questions.id})`.mapWith(Number);
    const mine = sql<boolean>`exists(select 1 from ${votes} v where v.question_id = ${questions.id} and v.member_id = ${m.id})`;
    const [items, [total]] = await Promise.all([
      c.env.db.select({ id: questions.id, question: questions.question, answer: questions.answer, topic: questions.topic, status: questions.status, error: questions.error, createdAt: questions.createdAt, answeredAt: questions.answeredAt, authorName: employees.name, helpful, helpfulByMe: mine }).from(questions).leftJoin(employees, eq(employees.id, questions.createdBy)).where(where).orderBy(desc(questions.createdAt)).limit(limit).offset((page - 1) * limit),
      c.env.db.select({ n: count() }).from(questions).where(where),
    ]);
    return json({ items, total: total?.n ?? 0, page, pageSize: limit });
  }, 'business');

  // Nhân viên hỏi, AI chỉ trả lời bằng chữ (hướng dẫn thao tác / sửa lỗi). Mỗi người chỉ thấy câu hỏi của mình.
  router.post('/ai-chat/questions', async c => {
    const m = member(c), b = await readJson(c.req, 20_000), question = clean(b.question, 3000), page = cleanPageLabel(b.page);
    if (question.length < 5) throw new AppError(400, 'Nhập câu hỏi rõ hơn để AI hỗ trợ.');
    if (sensitive(question)) throw new AppError(422, 'Câu hỏi có thể chứa mật khẩu, số điện thoại, số tài khoản hoặc thông tin lương thưởng, cá nhân. Hãy bỏ các thông tin đó rồi hỏi lại, hoặc trao đổi riêng với quản lý.');
    if (!c.env.aiHelp?.apiKey) throw new AppError(503, 'Trợ lý AI chưa được cấu hình. Báo quản lý để bật.');
    const history = (await c.env.db.select({ question: questions.question, answer: questions.answer }).from(questions)
      .where(and(eq(questions.createdBy, m.id), eq(questions.status, 'answered'))).orderBy(desc(questions.createdAt)).limit(3)).reverse();
    const id = crypto.randomUUID(), at = nowIso();
    await c.env.db.insert(questions).values({ id, question, topic: page || 'CRM', createdBy: m.id, createdAt: at, updatedAt: at });
    try {
      const answer = await askCrmHelper(c.env.aiHelp, { question, page, history });
      const done = nowIso();
      await c.env.db.update(questions).set({ status: 'answered', answer, error: '', answeredAt: done, updatedAt: done }).where(eq(questions.id, id));
      return json({ id, status: 'answered', answer });
    } catch (err) {
      const message = err instanceof AppError ? err.message : 'AI chưa trả lời được, thử lại sau.';
      await c.env.db.update(questions).set({ status: 'failed', error: message, updatedAt: nowIso() }).where(eq(questions.id, id));
      return json({ id, status: 'failed', error: message });
    }
  }, 'business');

  router.post('/ai-chat/questions/:id/helpful', async c => {
    const m = member(c), b = await readJson(c.req, 1000), id = c.params.id || '';
    const [row] = await c.env.db.select({ id: questions.id }).from(questions).where(eq(questions.id, id)); if (!row) throw new AppError(404, 'Không tìm thấy câu hỏi.');
    if (b.on === false) await c.env.db.delete(votes).where(and(eq(votes.questionId, id), eq(votes.memberId, m.id)));
    else await c.env.db.insert(votes).values({ questionId: id, memberId: m.id, createdAt: nowIso() }).onConflictDoNothing();
    return json({ ok: true, on: b.on !== false });
  }, 'business');

  router.post('/integrations/ai-chat/:id/result', async c => {
    const token = /^Bearer (.+)$/.exec(c.req.headers.get('authorization') || '')?.[1] || '', b = await readJson(c.req, 40_000), id = c.params.id || '', got = sha256Hex(token), at = nowIso();
    const [row] = await c.env.db.select().from(questions).where(eq(questions.id, id));
    if (!row) throw new AppError(404, 'Không tìm thấy câu hỏi.');
    if (!row.callbackTokenHash || row.callbackTokenHash !== got) throw new AppError(401, 'Callback không hợp lệ hoặc đã sử dụng.');
    if (!['pending', 'needs_review'].includes(row.status)) throw new AppError(409, 'Câu hỏi không còn chờ trả lời.');
    const status = clean(b.status, 30), answer = clean(b.answer, 12_000), error = clean(b.error, 1000);
    if (status === 'answered' && answer.length < 2) throw new AppError(422, 'Kết quả phải có câu trả lời.');
    if (!['answered', 'needs_review', 'failed'].includes(status)) throw new AppError(422, 'Trạng thái callback không hợp lệ.');
    const [saved] = await c.env.db.update(questions).set({ status, answer: status === 'answered' ? answer : '', error: status === 'answered' ? '' : error || 'AI chưa thể trả lời; cần quản lý hỗ trợ.', callbackTokenHash: null, answeredAt: status === 'answered' ? at : null, updatedAt: at }).where(and(eq(questions.id, id), eq(questions.callbackTokenHash, got), or(eq(questions.status, 'pending'), eq(questions.status, 'needs_review')))).returning({id:questions.id});
    if (!saved) throw new AppError(401, 'Callback không hợp lệ hoặc đã sử dụng.');
    return json({ ok: true });
  }, 'ai-chat-sync');
}
