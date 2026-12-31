import { isRegistrationInvite } from '../domain/registration-invite.ts';
import { AppError } from '../../../core/errors.ts';
import type { FileStore } from '../../../core/storage/file-store.ts';
import { hashPassword, verifyPassword } from '../../../core/auth/password.ts';
import { Router, json, readJson, type RouteContext } from '../../../core/http/router.ts';
import { checkMethodAndOrigin } from '../../../core/http/security.ts';
import { auditFromRequest, writeAudit } from '../../../core/audit.ts';
import { noteRequestMethod } from '../../../core/http/write-generation.ts';
import type { AnyDb } from '../../../core/db/client.ts';
import { can, routePermission } from '../domain/permissions.ts';
import { CUSTOMER_FORBIDDEN_MESSAGE, FORBIDDEN_MESSAGE, SUPPLIER_FORBIDDEN_MESSAGE, canAccessArea, type Area } from '../domain/area-policy.ts';
import { isCustomer, isSupplier } from '../domain/roles.ts';
import { parseLoginId } from '../domain/login-id.ts';
import { RATE_LIMITS, SESSION_LIFETIME_SECONDS, shouldRenewSession, clearedSessionCookie, isToken, newToken, publicMember, readSessionToken, sessionCookie, sha256Hex, tooManyAttempts, type MemberRow } from '../domain/session.ts';
import * as repo from '../repo/auth-repo.ts';
import { registerMemberRoutes } from './member-routes.ts';
import { registerAvatarRoutes } from './avatar-routes.ts';
import { isEmail, mailerReady, sendMail, type MailerConfig } from '../../../core/mail/send-mail.ts';

/** Môi trường mà các route của `staff` cần. Nơi lắp ráp ứng dụng (src/app) tạo ra từ bindings của Cloudflare. */
export interface StaffEnv {
  /** Optional server-only accounting explanation adapter. Disabled until provider approval. */
  accountingAi?: import('../../accounting/api/assistant.ts').AccountingAiConfig;
  db: AnyDb;
  /** Server-only rollout switch; requires edge_sync_jobs and the durable tick schedule. */
  durableSyncJobs?: boolean;
  /** Bước đồng bộ tối đa mỗi lượt gọi tick và ngân sách thời gian (ms). Mặc định 1 bước. */
  syncTickBatch?: { maxSteps?: number; budgetMs?: number };
  /** Kết nối API chấm công ADMS: cấu hình server, không gửi URL/token ra trình duyệt. */
  adms?: import('../../hr/domain/adms.ts').AdmsConfig;
  /** Giây Unix hiện tại; mặc định đồng hồ hệ thống (test truyền đồng hồ giả). */
  nowSec?: () => number;
  /** Số vòng PBKDF2 khi tạo hash mới (mặc định 600.000; test hạ xuống cho nhanh). */
  passwordIterations?: number;
  /** Mã bí mật cho luồng đồng bộ Sapo (secret SAPO_SYNC_TOKEN, ≥ 32 ký tự). Thiếu thì mọi yêu cầu đồng bộ bị từ chối. */
  sapoSyncToken?: string;
  /** Địa chỉ Sapo admin (mặc định cửa hàng Bách Ngân) và hàm fetch gọi Sapo (test truyền Sapo giả). */
  sapoAdminBase?: string;
  sapoFetch?: typeof fetch;
  /** Tải website ngoài (tạo nhanh sản phẩm từ link, tra MST): test truyền hàm giả, production dùng fetch mặc định. */
  externalFetch?: typeof fetch;
  /** Đẩy đơn sang Sapo khi sinh đơn hàng / lập HĐKT: mặc định BẮT BUỘC; 'off' chỉ dùng cho test các luồng không liên quan Sapo. */
  sapoOrderPush?: 'off';
  /** Production routes việc tạo đơn Sapo qua n8n → Claw; bỏ trống giữ adapter trực tiếp cũ cho test/rollback. */
  sapoOrderMode?: 'n8n';
  sapoOrderWebhookUrl?: string;
  sapoHdktOrderWebhookUrl?: string;
  sapoPosOrderWebhookUrl?: string;
  /** Luồng n8n riêng để sửa số lượng đơn Sapo đã liên kết. Bỏ trống = tắt, báo giá vẫn bị chặn đổi số lượng. */
  sapoOrderUpdate?: { webhookUrl: string; webhookToken: string };
  /** Phiếu nhận hàng CRM → n8n/OpenClaw → Sapo; callback dùng chung SAPO_SYNC_TOKEN. */
  supplierReturnsDisabled?: boolean;
  sapoGoodsReceiptWebhookUrl?: string;
  sapoWebhookFetch?: typeof fetch;
  /** Tách credential điều chuyển khỏi Sapo; không nhận từ trình duyệt hay query string. */
  transferIntegration?: { webhookUrl: string; webhookToken: string; syncToken: string; destinationOrigin: string; fetch?: typeof fetch };
  /** Hàng đợi ảnh xin hàng: CRM giữ khóa tuần tự, Madam Sen trả kết quả bằng callback dùng một lần. */
  warehouseImageIntegration?: { webhookUrl: string; webhookToken: string; callbackOrigin?: string; fetch?: typeof fetch };
  /** Hỏi đáp CRM công khai: n8n chuyển câu hỏi cho Claw, trả lời qua callback dùng một lần. */
  aiChatIntegration?: { webhookUrl: string; webhookToken: string; callbackOrigin?: string; fetch?: typeof fetch };
  /** Báo cáo kết ca POS được đẩy bất đồng bộ sang hàng đợi Claw/Zalo. */
  posShiftReportWebhook?: { url: string; token: string; fetch?: typeof fetch };
  /** Cho phép tạo mới đơn cọc / ship trả trước. Production tắt (đã bỏ tính năng); chỉ bộ kiểm thử bật để dựng dữ liệu đơn cũ. */
  posOrderFlowCreate?: boolean;
  sepayPosApiKeyHash?: string;
  /** Read-only SePay API token, never returned to browsers; injectable fetch for isolated tests. */
  sepayApiToken?: string;
  /** Enable outgoing imports only after the guarded API rollout is verified. */
  sepayDebitImportEnabled?: boolean;
  sepayApiFetch?: typeof fetch;
  /** Server-only approved company accounts for CRM SePay receipts. Missing = reconciliation only. */
  sepayReceiptAccounts?: readonly string[];
  /**
   * Cloudflare Turnstile (chống bot) ở đăng nhập / quên mật khẩu. Chỉ bật khi có secret; siteKey là khoá công khai trả cho giao diện.
   * Secret không bao giờ gửi ra trình duyệt.
   */
  turnstile?: { secret: string; siteKey: string; fetch?: typeof fetch };
  wooLockTokenHash?: string;
  wooMinhLongTokenHash?: string;
  /** Cầu nối máy chủ → WooCommerce để chốt/huỷ/làm mới đơn web; token không bao giờ gửi ra trình duyệt. */
  webOrderAction?: { token: string; lockUrl: string; minhlongUrl: string; fetch?: typeof fetch };
  /** Token GHN phía máy chủ để tải danh mục tỉnh/huyện/xã; không bao giờ gửi ra trình duyệt. */
  ghnToken?: string;
  /** Token/shop GHN riêng của showroom Minh Long; ShopId có thể bỏ trống để lấy từ API shop/all. */
  ghnMlToken?: string;
  ghnMlShopId?: string;
  /** Mã riêng trong URL callback GHN; tách biệt hoàn toàn với GHN_API_TOKEN. */
  ghnWebhookToken?: string;
  /** Lalamove (báo giá xe thuê) – secret LALAMOVE_API_KEY / LALAMOVE_API_SECRET / LALAMOVE_ENV; thiếu thì tắt. */
  lalamove?: import('../../sales/api/lalamove.ts').LalamoveConfig;
  /** Goong (bản đồ VN) – secret GOONG_API_KEY: gợi ý địa chỉ + tìm toạ độ ở trang Xếp xe; thiếu thì dùng OpenStreetMap. */
  goongKey?: string;
  /** Chỉ dùng trong test: thay fetch khi gọi bản đồ. */
  geoFetch?: typeof fetch;
  /** Hàm gọi GHN thay thế khi kiểm thử; production dùng fetch mặc định. */
  ghnFetch?: typeof fetch;
  /** Chạy việc nền sau khi đã trả lời (Edge: EdgeRuntime.waitUntil). Không có thì việc nền được chờ xong rồi mới trả lời (test). */
  waitUntil?: (p: Promise<unknown>) => void;
  /** Hàm fetch gửi Web Push (test truyền dịch vụ push giả). */
  pushFetch?: typeof fetch;
  /** Kho file (đính kèm tin nhắn): Supabase Storage ở Edge, bộ nhớ trong khi test. Thiếu thì không gửi được file. */
  files?: FileStore;
  productionDrive?: import('../../../core/storage/production-drive.ts').ProductionDrive;
  productionFilesRequired?: boolean;
  /** Hàm fetch tải ảnh ngoài cho PDF / Excel báo giá (test truyền máy chủ ảnh giả). */
  imageFetch?: typeof fetch;
  /** Kho ảnh sản phẩm (bucket public product-images): ảnh chuyển từ web cũ sang. */
  productImages?: FileStore;
  /** Web cũ (baogia.minhlongonline.com): ảnh sản phẩm cũ chỉ tải được khi đăng nhập – tài khoản riêng lưu ở secret. */
  legacySite?: { base: string; email: string; password: string; fetch?: typeof fetch };
  /** Gửi email từ máy chủ (Resend): secret RESEND_API_KEY + MAIL_FROM. Thiếu thì các nút gửi email quay về soạn mail ở máy. */
  mailer?: MailerConfig;
}
type Ctx = RouteContext<StaffEnv>;
export interface SessionState { member: MemberRow & { active: boolean }; tokenHash: string }

const now = (c: Ctx) => (c.env.nowSec ?? (() => Math.floor(Date.now() / 1000)))();
const session = (c: Ctx) => c.state.session as SessionState;

/** Giới hạn số lần thử theo khoá (IP, link kích hoạt / mời…) – dùng chung cho route công khai của module khác (portal). */
/**
 * Kiểm mã Turnstile của trình duyệt (khi đã bật). Thiếu / sai mã → từ chối. Không gọi được máy chủ Cloudflare thì cho qua
 * (vẫn còn giới hạn số lần thử) để sự cố của Cloudflare không khoá đăng nhập cả công ty.
 */
export async function verifyTurnstile(c: Ctx, token: unknown) {
  const cfg = c.env.turnstile;
  if (!cfg?.secret) return;
  if (typeof token !== 'string' || !token || token.length > 2048) throw new AppError(400, 'Vui lòng hoàn tất bước xác minh "Không phải robot" rồi thử lại.', 'TURNSTILE_REQUIRED');
  let ok: boolean;
  try {
    const form = new URLSearchParams({ secret: cfg.secret, response: token });
    const ip = clientIp(c.req.headers); if (ip !== 'unknown') form.set('remoteip', ip);
    const res = await (cfg.fetch ?? fetch)('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form, signal: AbortSignal.timeout(5000) });
    ok = !!(await res.json() as { success?: boolean }).success;
  } catch { console.warn('turnstile_verify_unavailable'); return; }
  if (!ok) throw new AppError(403, 'Xác minh "Không phải robot" chưa đạt. Vui lòng thử lại.', 'TURNSTILE_FAILED');
}
export async function limit(c: Ctx, key: string, max: number) {
  if (await repo.countAttempt(c.env.db, key, now(c)) > max) throw tooManyAttempts();
}
/**
 * IP người gửi để giới hạn thử: `cf-connecting-ip` do Cloudflare (đứng trước Supabase Edge) ghi đè bằng IP thật – trình duyệt
 * không giả được. Thiếu thì lấy phần tử CUỐI của x-forwarded-for (do proxy gần nhất thêm; phần đầu trình duyệt tự ghi được).
 */
export function clientIp(h: Headers): string {
  const cf = h.get('cf-connecting-ip')?.trim();
  if (cf) return cf;
  const xff = (h.get('x-forwarded-for') || '').split(',').map(x => x.trim()).filter(Boolean);
  return xff.at(-1) || 'unknown';
}

export interface StaffRouterOptions {
  afterBusinessWrite?: (c:Ctx,info:import('../../../core/http/router.ts').SuccessInfo)=>Promise<void>;
  /** Kiểm phạm vi nghiệp vụ do lớp ứng dụng lắp ráp sau khi xác thực và kiểm quyền. */
  authorizeSession?: (c: Ctx) => Promise<void>;
  /** Lớp ứng dụng cung cấp xác thực webhook; staff không phụ thuộc module tích hợp. */
  authorizeSynctime?: (req: Request, db: AnyDb) => Promise<void>;
}
/**
 * Chốt quyền cho MỌI route (gắn vào Router qua `authorize`): route 'public' đi thẳng; còn lại phải có phiên hợp lệ
 * và khu vực của route phải nằm trong quyền của người dùng. NCC đi sai khu vực nhận đúng thông báo của bản cũ.
 */
export async function authorizeRoute(c: Ctx, options: StaffRouterOptions = {}): Promise<void> {
  const area = c.meta as Area;
  if (area === 'public') return;
  if (area === 'sapo-sync') return checkSyncToken(c);
  if (area === 'transfer-sync') {
    const secret = c.env.transferIntegration?.syncToken || '';
    const token = /^Bearer (.+)$/.exec(c.req.headers.get('authorization') || '')?.[1] || '';
    if (secret.length < 32) throw new AppError(503, 'Chưa cấu hình tích hợp điều chuyển.');
    const want = sha256Hex(secret), got = sha256Hex(token);
    let diff = 0; for (let i=0;i<want.length;i++) diff |= want.charCodeAt(i)^got.charCodeAt(i);
    if (diff) throw new AppError(401, 'Không được phép tích hợp điều chuyển.');
    return;
  }
  if (area === 'warehouse-image-sync') {
    const token = /^Bearer ([0-9a-f-]{36})$/i.exec(c.req.headers.get('authorization') || '')?.[1] || '';
    if (!token) throw new AppError(401, 'Callback xử lý ảnh không hợp lệ.');
    return; // Mã chỉ dùng một lần được băm và kiểm tra với đúng job trong handler.
  }
  if (area === 'ai-chat-sync') {
    const token = /^Bearer ([0-9a-f-]{36})$/i.exec(c.req.headers.get('authorization') || '')?.[1] || '';
    if (!token) throw new AppError(401, 'Callback Chat cùng AI không hợp lệ.');
    return; // Handler kiểm tra hash của mã một lần với đúng câu hỏi.
  }
  if (area === 'sepay-sync') {
    const auth = c.req.headers.get('authorization') || '';
    const key = /^Apikey\s+(.+)$/i.exec(auth)?.[1] || '';
    // Thiếu SEPAY_POS_API_KEY_HASH thì từ chối (không còn mã dự phòng ghi trong code).
    const got = sha256Hex(key), want = c.env.sepayPosApiKeyHash || '';
    if (!want) throw new AppError(401, 'Webhook SePay không hợp lệ.');
    let diff = got.length ^ want.length;
    for (let i = 0; i < want.length; i++) diff |= (got.charCodeAt(i) || 0) ^ want.charCodeAt(i);
    if (diff) throw new AppError(401, 'Webhook SePay không hợp lệ.');
    return;
  }
  if (area === 'web-order-sync') {
    const token = c.url.searchParams.get('token') || '';
    const got = sha256Hex(token), wants = [c.env.wooLockTokenHash || '', c.env.wooMinhLongTokenHash || ''].filter(Boolean);
    if (!wants.some(want => { let d = got.length ^ want.length; for (let i = 0; i < want.length; i++) d |= (got.charCodeAt(i) || 0) ^ want.charCodeAt(i); return d === 0; }))
      throw new AppError(401, 'Webhook đơn web không hợp lệ.');
    return;
  }
  if (area === 'ghn-webhook') {
    // GHN gọi kèm ?token=…; so khớp băm (thời gian không đổi). Thiếu GHN_WEBHOOK_TOKEN (≥ 32 ký tự) thì từ chối.
    const secret = c.env.ghnWebhookToken || '', got = sha256Hex(c.url.searchParams.get('token') || ''), want = secret.length >= 32 ? sha256Hex(secret) : '';
    let diff = want ? got.length ^ want.length : 1;
    for (let i = 0; i < want.length; i++) diff |= (got.charCodeAt(i) || 0) ^ want.charCodeAt(i);
    if (diff) throw new AppError(401, 'Webhook GHN không hợp lệ.');
    return;
  }
  if (area === 'synctime-sync') {
    if (!options.authorizeSynctime) throw new AppError(503, 'Chưa cấu hình xác thực SyncTime.');
    return options.authorizeSynctime(c.req, c.env.db);
  }
  const token = readSessionToken(c.req.headers.get('cookie'));
  const tokenHash = sha256Hex(token);
  const member = await repo.findSessionMember(c.env.db, tokenHash, now(c));
  if (!member) throw new AppError(401, 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
  if (shouldRenewSession(member.sessionExpires, now(c))) await repo.extendSession(c.env.db, tokenHash, now(c) + SESSION_LIFETIME_SECONDS);
  if (!canAccessArea(member, area)) throw new AppError(403, isSupplier(member) ? SUPPLIER_FORBIDDEN_MESSAGE : isCustomer(member) ? CUSTOMER_FORBIDDEN_MESSAGE : FORBIDDEN_MESSAGE[area]);
  // Quyền trang theo chức vụ (trang Phân quyền – domain/permissions.ts): nhân viên cần MỘT trong các quyền của API này.
  if (member.role === 'employee' && area === 'business') {
    const need = routePermission(c.req.method, c.url.pathname, c.url.searchParams);
    if (need && !need.some(k => can(member, k))) throw new AppError(403, 'Chức vụ của bạn chưa được cấp quyền dùng chức năng này. Liên hệ Manager.', 'NO_PERMISSION');
  }
  c.state.session = { member, tokenHash } satisfies SessionState;
  await options.authorizeSession?.(c);
}

/**
 * Luồng đồng bộ Sapo gửi mã bí mật theo một trong ba cách như web cũ: `Authorization: Bearer <mã>`,
 * header `x-sapo-sync-token` (hoặc `x-sapo-inventory-token`), hay `?token=<mã>` (webhook Sapo không đặt được header).
 * So sánh trên mã băm để thời gian không phụ thuộc nội dung.
 */
function checkSyncToken(c: Ctx): void {
  const secret = c.env.sapoSyncToken ?? '';
  if (secret.length < 32) throw new AppError(503, 'Chưa cấu hình đồng bộ Sapo.');
  const h = c.req.headers, bearer = /^Bearer (.+)$/.exec(h.get('authorization') || '')?.[1] ?? '';
  const want = sha256Hex(secret);
  // Token callback của handler Claw hiện hữu. Chỉ lưu SHA-256 để không đưa credential thật vào source;
  // giữ song song SAPO_SYNC_TOKEN nhằm không làm gián đoạn các webhook Sapo đang chạy.
  const clawCallbackTokenHash = '1659955a97f5257de809b7c653e943f22a181254fd2e1917b3d710933fb33484';
  const ok = [bearer, h.get('x-sapo-sync-token') || '', h.get('x-sapo-inventory-token') || '', c.url.searchParams.get('token') || '']
    .map(t => { const got = sha256Hex(t); let d = 0, dc = 0; for (let i = 0; i < want.length; i++) { d |= want.charCodeAt(i) ^ got.charCodeAt(i); dc |= clawCallbackTokenHash.charCodeAt(i) ^ got.charCodeAt(i); } return d === 0 || dc === 0; })
    .some(Boolean);
  if (!ok) throw new AppError(401, 'Không được phép đồng bộ.');
}

export function registerAuthRoutes(router: Router<StaffEnv>): void {
  // ---- Công khai ----
  // Same sender/config as supplier order mail; recovery is private (no order-mail CC list).
  /** Cấu hình công khai cho màn hình đăng nhập (khoá công khai Turnstile; rỗng = chưa bật). */
  router.get('/auth-config', c => json({ turnstileSiteKey: c.env.turnstile?.secret ? c.env.turnstile.siteKey : '' }, 200, { 'cache-control': 'no-store' }), 'public');
  router.post('/forgot-password', async c => {
    const body = await readJson(c.req,4096);
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!isEmail(email)) throw new AppError(400,'Nhập email đã đăng ký tài khoản.');
    if (body.audience !== undefined && (typeof body.audience !== 'string' || !['supplier','customer'].includes(body.audience))) throw new AppError(400,'Loại tài khoản không hợp lệ.');
    await limit(c,'reset-ip:'+clientIp(c.req.headers),10);
    await verifyTurnstile(c, body.turnstileToken);
    await limit(c,'reset-email:'+email,3);
    if (!mailerReady(c.env.mailer)) throw new AppError(503,'Chức năng gửi email chưa sẵn sàng. Vui lòng thử lại sau.');
    const token = newToken();
    const deliver = async () => {
      try {
        await repo.issuePortalPasswordReset(c.env.db,{email,audience:body.audience as 'supplier'|'customer'|undefined,tokenHash:sha256Hex(token),expires:now(c)+3600},async member=>{
          const url = new URL('/reset-password.html',c.url.origin);
          url.hash = new URLSearchParams({token,portal:member.role}).toString();
          await sendMail(c.env.mailer,{to:[member.email],subject:'Đặt lại mật khẩu tài khoản Bách Ngân',
            text:`Anh/chị đã yêu cầu đặt lại mật khẩu tài khoản Bách Ngân.\n\nMở liên kết sau để đặt mật khẩu mới (hiệu lực 60 phút, dùng một lần):\n${url.href}\n\nNếu không yêu cầu, anh/chị có thể bỏ qua email này. Mật khẩu hiện tại vẫn giữ nguyên.`});
        });
      } catch { console.warn('password_reset_mail_failed'); } // Never expose account existence, tokens or provider responses.
    };
    if (c.env.waitUntil) c.env.waitUntil(deliver()); else await deliver();
    return json({ok:true,message:'Nếu email khớp tài khoản đang hoạt động, hệ thống sẽ gửi liên kết đặt lại mật khẩu. Vui lòng kiểm tra cả thư rác.'},200,{'cache-control':'no-store'});
  },'public');

  router.post('/activation-info', async c => {
    const body = await readJson(c.req, 4096);
    await limit(c, 'ip:' + clientIp(c.req.headers), RATE_LIMITS.ip);
    const hash = await activationHash(body);
    const found = await repo.findActivation(c.env.db, hash, now(c));
    if (!found || isRegistrationInvite(found.email)) throw expiredLink();
    return json({ email: found.email, expiresAt: found.expires! * 1000 });
  }, 'public');

  router.post('/activate', async c => {
    const body = await readJson(c.req, 4096);
    await limit(c, 'ip:' + clientIp(c.req.headers), RATE_LIMITS.ip);
    const hash = await activationHash(body);
    const found = await repo.findActivation(c.env.db, hash, now(c));
    if (!found || isRegistrationInvite(found.email)) throw expiredLink();
    await limit(c, 'activation:' + hash, RATE_LIMITS.activation);
    const passwordHash = await hashPassword(body.password, c.env.passwordIterations);
    const ok = await repo.completeActivation(c.env.db, { memberId: found.memberId, email: found.email, tokenHash: hash, passwordHash, now: now(c) });
    if (!ok) throw new AppError(400, 'Liên kết đã được sử dụng.');
    return json({ ok: true });
  }, 'public');

  router.post('/login', async c => {
    const body = await readJson(c.req, 4096);
    // Email (mọi tài khoản) hoặc số điện thoại (tài khoản khách hàng). Giới hạn thử tính theo định danh đã chuẩn hoá.
    const id = parseLoginId(body.email ?? body.login);
    await limit(c, 'ip:' + clientIp(c.req.headers), RATE_LIMITS.ip);
    await verifyTurnstile(c, body.turnstileToken);
    await limit(c, 'email:' + id.value, RATE_LIMITS.email);
    const row = id.kind === 'phone' ? await repo.findLoginRowByPhone(c.env.db, id.value) : await repo.findLoginRow(c.env.db, id.value);
    // Luôn tốn thời gian băm như nhau dù email có tồn tại hay không (verifyPassword dùng hash giả khi thiếu).
    const valid = await verifyPassword(body.password, row?.passwordHash, c.env.passwordIterations);
    if (!valid || !row?.active) throw new AppError(401, id.kind === 'email' ? 'Email hoặc mật khẩu không đúng, hoặc tài khoản chưa được kích hoạt.' : 'Số điện thoại / email hoặc mật khẩu không đúng, hoặc tài khoản chưa được kích hoạt.');
    // Đăng nhập đúng: xoá bộ đếm của tài khoản – chỉ các lần SAI liên tiếp mới dẫn tới khoá 15 phút.
    await repo.clearAttempts(c.env.db, 'email:' + id.value);
    const token = newToken();
    await repo.createSession(c.env.db, { tokenHash: sha256Hex(token), memberId: row.id, version: row.version, now: now(c), lifetime: SESSION_LIFETIME_SECONDS });
    return json({ user: publicMember(row) }, 200, { 'set-cookie': sessionCookie(token) });
  }, 'public');

  // ---- Tài khoản của chính mình (mọi vai trò, kể cả NCC) ----
  router.get('/me', c => json({ user: publicMember(session(c).member) }), 'self');

  router.post('/logout', async c => {
    await repo.deleteSession(c.env.db, session(c).tokenHash);
    return json({ ok: true }, 200, { 'set-cookie': clearedSessionCookie() });
  }, 'self');

  router.post('/password', async c => {
    const body = await readJson(c.req, 4096);
    const me = session(c).member;
    await limit(c, 'password:' + me.id, RATE_LIMITS.password);
    const current = await repo.getPasswordHash(c.env.db, me.id);
    if (!await verifyPassword(body.currentPassword, current, c.env.passwordIterations)) throw new AppError(400, 'Mật khẩu hiện tại không đúng.');
    const next = await hashPassword(body.password, c.env.passwordIterations);
    await repo.changePassword(c.env.db, me.id, next);
    return json({ ok: true }, 200, { 'set-cookie': clearedSessionCookie() });
  }, 'self');
}

const expiredLink = () => new AppError(400, 'Liên kết đã hết hạn, đã sử dụng hoặc đã được thay bằng liên kết mới. Vui lòng nhờ Manager cấp lại và mở đúng liên kết mới nhất.');
async function activationHash(body: Record<string, unknown>): Promise<string> {
  if (!isToken(body.token)) throw new AppError(400, 'Liên kết kích hoạt không hợp lệ hoặc đã hết hạn.');
  return sha256Hex(body.token);
}

/** Router của module staff: đã gắn chốt Origin/phương thức và chốt quyền; mọi route BẮT BUỘC khai báo khu vực. */
/**
 * Đường dẫn đồng bộ Sapo được gọi từ máy chủ khác (không có Origin) nên bỏ qua kiểm tra Origin chống CSRF:
 * chúng không dùng cookie mà xác thực bằng mã bí mật. Test kiến trúc bắt buộc mọi route dưới đây dùng khu vực xác thực riêng 'sapo-sync' hoặc 'synctime-sync'.
 */
export const SYNC_PREFIX = '/api/staff/integrations/';
export const isSyncPath = (url: URL) => url.pathname.startsWith(SYNC_PREFIX);

/**
 * NHẬT KÝ THAY ĐỔI: mọi thao tác GHI thành công ở khu vực làm việc / quản trị / trang khách / NCC được ghi vào `audit_logs`
 * (người làm, route, mã bản ghi, thân yêu cầu đã che mật khẩu và bỏ ảnh). Bỏ qua thao tác cá nhân không phải nghiệp vụ:
 * đăng nhập, đổi mật khẩu, tin nhắn, đánh dấu đã đọc, bật thông báo, tải ảnh hộ.
 */
const AUDIT_AREAS = new Set<unknown>(['business', 'admin', 'ncc-admin', 'customer-portal', 'supplier-portal']);
// AppSheet imports record a counts-only run inside their transaction; never duplicate source PII in generic request logs.
const AUDIT_SKIP = /^\/api\/staff\/(appsheet-customers(?:\/|$)|quotes\/[^/]+\/production-files\/[^/]+|images\/fetch|chat\/|notifications\/read|push\/|csp-report)/;
const auditable = (c: RouteContext<StaffEnv>) => AUDIT_AREAS.has(c.meta) && !AUDIT_SKIP.test(c.url.pathname);

export function createStaffRouter(options: StaffRouterOptions = {}): Router<StaffEnv> {
  const router = new Router<StaffEnv>({ prefix: '/api/staff', requireMeta: true, beforeAll: (req, url) => { noteRequestMethod(req.method); if (!isSyncPath(url)) checkMethodAndOrigin(req, url); }, authorize: c => authorizeRoute(c, options),
    onSuccess: { wants: auditable, run: async (c, info) => {
      const member = (c.state.session as SessionState | undefined)?.member;
      const path = c.url.pathname.replace(/^\/api\/staff/, '') || '/';
      const job = writeAudit(c.env.db, { actorId: member?.id ?? null, module: String(c.meta), ...auditFromRequest({ ...info, path, params: c.params }) });
      // Nhật ký ghi nền sau khi trả lời (bớt một lượt gọi DB cho mỗi thao tác ghi); không có waitUntil (test) thì chờ như cũ.
      if (c.env.waitUntil) c.env.waitUntil(job.catch(e => console.error('audit log failed', e instanceof Error ? e.message : e))); else await job;
      const source=options.afterBusinessWrite?.(c,info);if(source){const safe=source.catch(e=>console.error('warehouse source assignment sync failed',e instanceof Error?e.message:e));if(c.env.waitUntil)c.env.waitUntil(safe);else await safe;}
    } } });
  registerAuthRoutes(router);
  registerMemberRoutes(router);
  registerAvatarRoutes(router);
  return router;
}
