import { edgeBody } from '../../../src/core/http/edge-body.ts';
import {productionDrive} from '../../../src/core/storage/production-drive.ts';
import { sql } from 'drizzle-orm';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createDb, closeDb } from '../../../src/core/db/client.ts';
import { createDbLifecycle, createDbReadiness } from '../../../src/core/db/request-lifecycle.ts';
import * as schema from '../../../src/db/schema.ts';
import { createAppRouter } from '../../../src/app/router.ts';
import { SYNC_PREFIX } from '../../../src/modules/staff/api/auth-routes.ts';
import { supabaseFileStore } from '../../../src/core/storage/file-store.ts';
// Trang giao diện được phép gọi API. Thêm địa chỉ mới (vd Cloudflare Pages) bằng secret ALLOWED_ORIGINS="https://a,https://b".
const ORIGINS = new Set(["https://bachngan-baogia-v2.lucky-thyme-5212.chatgpt.site", "https://crm.minhlongonline.com",
  ...(Deno.env.get('ALLOWED_ORIGINS') || '').split(',').map(s => s.trim().replace(/\/+$/, '')).filter(s => /^https:\/\/[^/]+$/.test(s))]);
const router = createAppRouter();
const driveConfig={clientId:Deno.env.get('GOOGLE_DRIVE_CLIENT_ID')||'',clientSecret:Deno.env.get('GOOGLE_DRIVE_CLIENT_SECRET')||'',refreshToken:Deno.env.get('GOOGLE_DRIVE_REFRESH_TOKEN')||'',folderId:Deno.env.get('GOOGLE_DRIVE_PRODUCTION_FOLDER_ID')||''};
const productionFilesDrive=Object.values(driveConfig).every(Boolean)&&/^[A-Za-z0-9_-]{10,160}$/.test(driveConfig.folderId)?productionDrive(driveConfig):undefined;
// Kho file (đính kèm tin nhắn): bucket private baogiabachngan-v2-files. SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY do Supabase tự cấp cho Edge Function.
const FILES_URL = Deno.env.get('SUPABASE_URL') || '', FILES_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const files = FILES_URL && FILES_KEY ? supabaseFileStore({ url: FILES_URL, serviceKey: FILES_KEY }) : undefined;
// Ảnh sản phẩm: bucket public product-images (migration 0042). Ảnh cũ chuyển từ web cũ bằng tài khoản web cũ
// (secret LEGACY_STAFF_EMAIL / LEGACY_STAFF_PASSWORD – Manager tự đặt trong Supabase → Edge Functions → Secrets).
const productImages = FILES_URL && FILES_KEY ? supabaseFileStore({ url: FILES_URL, serviceKey: FILES_KEY, bucket: 'product-images', publicBucket: true }) : undefined;
const legacySite = { base: 'https://baogia.minhlongonline.com', email: Deno.env.get('LEGACY_STAFF_EMAIL') || '', password: Deno.env.get('LEGACY_STAFF_PASSWORD') || '' };
// Direct Postgres: share only during active requests/background jobs, then close immediately.
// Keeping one idle socket per Edge isolate exhausted this project's 60-connection database.
// Supabase reserves SUPABASE_* names. GitHub SUPABASE_POOLER_URL is deployed as DB_POOLER_URL.
// Supavisor transaction pooler (port 6543) allows safe connection reuse.
const POOLER_URL = Deno.env.get('DB_POOLER_URL') || Deno.env.get('SUPABASE_POOLER_URL') || '';
// ĐO TỐC ĐỘ: mỗi phản hồi có header Server-Timing (db = chờ kết nối CSDL, app = xử lý + số truy vấn, total, vùng chạy Edge).
// Trình duyệt đọc được (expose) để trang "Đo tốc độ" tách thời gian mạng / máy chủ / CSDL. Không chứa SQL, tham số hay dữ liệu.
const timing = new AsyncLocalStorage<{ queries: number }>();
const REGION = (Deno.env.get('SB_REGION') || '').replace(/[^\w-]/g, '').slice(0, 40);
const SLOW_MS = 1500;
// Vùng của CSDL, đọc từ tên máy pooler (aws-0-us-east-1.pooler.supabase.com) hoặc secret DB_REGION. Giao diện dùng nó để
// yêu cầu Edge chạy CÙNG vùng với CSDL (?forceFunctionRegion=…): mỗi truy vấn khỏi phải đi xa (đo thật: ~150–200 ms/truy vấn
// khi Edge ở ap-southeast-1 còn CSDL ở vùng khác).
const DB_REGION = (/@aws-\d+-([a-z]{2}-[a-z]+-\d)\.pooler\.supabase\.com/.exec(POOLER_URL)?.[1] || Deno.env.get('DB_REGION') || '').replace(/[^\w-]/g, '').slice(0, 40);
const countQuery=()=>{const t=timing.getStore();if(t)t.queries++;};
const dbPool = createDbLifecycle({
  create:()=>createDb(POOLER_URL||Deno.env.get('SUPABASE_DB_URL')||'',schema,{max:POOLER_URL?3:1,idleTimeout:POOLER_URL?20:1,onQuery:countQuery}),
  close:closeDb,keepWarm:!!POOLER_URL,onCloseError:()=>console.warn('API database client close failed'),
});
// THỬ POOLER CÓ KIỂM SOÁT (07/11/2026): secret DB_POOLER_CANARY_URL (deploy chỉ đặt khi biến ENABLE_DB_POOLER_CANARY=true và
// pooler qua kiểm tra chỉ đọc). CHỈ lượt gọi có header `x-db-pool: pooler` (Manager tự bật trong "Đo tốc độ" trên máy mình) đi qua
// pooler; mọi lượt khác giữ nguyên kết nối trực tiếp max 1. Tắt: bỏ chọn trên máy đó (tức thì) hoặc ENABLE_DB_POOLER_CANARY=false rồi deploy.
const POOLER_CANARY_URL = POOLER_URL ? '' : Deno.env.get('DB_POOLER_CANARY_URL') || '';
const poolerCanary = POOLER_CANARY_URL ? createDbLifecycle({
  create:()=>createDb(POOLER_CANARY_URL,schema,{max:3,idleTimeout:20,onQuery:countQuery}),
  close:closeDb,keepWarm:true,onCloseError:()=>console.warn('API pooler canary client close failed'),
}) : null;
// Số lượt đang xử lý cùng lúc trong isolate này (Server-Timing `inflight`) – để thấy lượt gọi phải chờ chung một kết nối.
let inflight = 0;
/**
 * Chắc chắn có kết nối trước khi xử lý: CSDL hết chỗ kết nối (lúc đông) thì chờ rồi thử lại vài lần thay vì báo lỗi ngay.
 * Kết nối vừa dùng (< 5 giây) thì bỏ qua bước kiểm tra.
 */
const isFull = (e: unknown) => /remaining connection slots|too many connections|53300|53400/i.test(String((e as { code?: string })?.code ?? '') + ' ' + String((e as Error)?.message ?? e) + ' ' + String((e as { cause?: Error })?.cause?.message ?? ''));
const ready=createDbReadiness<ReturnType<typeof createDb>>({probe:db=>db.execute(sql`select 1`),isTransient:isFull});
// Việc chạy nền sau khi đã trả lời (vd gửi Web Push): Supabase Edge giữ isolate sống tới khi xong.
// deno-lint-ignore no-explicit-any
const waitUntil = (p: Promise<unknown>) => { const rt = (globalThis as any).EdgeRuntime; if (rt?.waitUntil) rt.waitUntil(p); else p.catch(() => {}); };
// Đồng bộ Sapo gọi từ máy chủ (webhook Sapo, luồng trung gian): không có Origin, xác thực bằng SAPO_SYNC_TOKEN trong router.
const SYNC_ORIGIN = 'https://crm.minhlongonline.com';
Deno.serve(async req => {
  const started = performance.now(), traceId = crypto.randomUUID();
  const incoming = new URL(req.url);
  // Đường dẫn API (bỏ tiền tố /functions/v1/baogia-v2-api). Nhận diện luồng đồng bộ ĐÚNG như router (bắt đầu bằng SYNC_PREFIX),
  // không dùng "có chứa" – tránh đường dẫn lắt léo được coi là đồng bộ (bỏ qua kiểm tra Origin).
  const at = incoming.pathname.indexOf('/api/staff'), path = at < 0 ? '' : incoming.pathname.slice(at), sync = path.startsWith(SYNC_PREFIX);
  const origin = sync ? SYNC_ORIGIN : req.headers.get('origin') || '';
  const ORIGIN = origin; // liên kết kích hoạt/đặt lại mật khẩu trỏ về đúng trang đã gửi yêu cầu
  const cors = { 'access-control-allow-origin': ORIGIN, 'access-control-allow-headers': 'authorization, content-type, x-region, x-db-pool', 'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS', 'vary': 'Origin', 'cache-control': 'no-store', 'access-control-max-age': '7200', 'access-control-expose-headers': 'server-timing, x-crm-request-id', 'x-crm-request-id': traceId, 'timing-allow-origin': ORIGIN };
  if (!ORIGINS.has(origin)) return new Response(JSON.stringify({error:'Nguồn yêu cầu không hợp lệ.'}), {status:403,headers:{'content-type':'application/json'}});
  if (req.method === 'OPTIONS') return new Response(null, {status:204,headers:cors});
  const url = POOLER_URL || Deno.env.get('SUPABASE_DB_URL');
  if (!url) return new Response(JSON.stringify({error:'Kết nối dữ liệu chưa sẵn sàng.'}), {status:503,headers:{...cors,'content-type':'application/json'}});
  let lease:ReturnType<typeof dbPool.acquire>|undefined;
  const canary = !!poolerCanary && req.headers.get('x-db-pool') === 'pooler';
  const pool = canary ? poolerCanary! : dbPool, dbMode = canary ? 'pooler-canary' : POOLER_URL ? 'pooler' : 'direct';
  const concurrent = ++inflight;
  const timingTail = () => (REGION ? `, region;desc="${REGION}"` : '') + (DB_REGION ? `, dbregion;desc="${DB_REGION}"` : '') + `, dbmode;desc="${dbMode}", inflight;desc="${concurrent}"`;
  try {
    const currentLease=pool.acquire();lease=currentLease;const db=currentLease.db;
    const requestWaitUntil=(work:Promise<unknown>)=>waitUntil(currentLease.track(work));
    // This exact public GET reads only deployment config; a queued DB probe must not delay login UI.
    // Router still performs its usual authorization; data endpoints and all writes retain readiness checks.
    if (!(req.method === 'GET' && path === '/api/staff/auth-config')) await ready(db);
    const dbReady = performance.now();
    if (incoming.pathname.endsWith('/health')) {
      await db.select({id:schema.positions.id}).from(schema.positions).limit(1);
      return new Response(JSON.stringify({ok:true,databaseMode:canary?'transaction-pooler-canary':POOLER_URL?'transaction-pooler':'direct-request-scoped'}), {headers:{...cors,'content-type':'application/json'}});
    }
    if (!path) return new Response('{}',{status:404,headers:cors});
    const headers = new Headers(req.headers); headers.delete('cookie');
    if (!sync) { // phiên đăng nhập của giao diện: Bearer → cookie; đồng bộ Sapo giữ nguyên Authorization cho router kiểm mã bí mật
      const token = /^Bearer ([a-f0-9]{64})$/.exec(headers.get('authorization') || '')?.[1];
      headers.delete('authorization');
      if(token) headers.set('cookie', '__Host-bn-session=' + token);
    }
    incoming.searchParams.delete('forceFunctionRegion'); // chỉ để chọn vùng chạy Edge, không phải tham số nghiệp vụ
    const forwardedInit: RequestInit & {duplex?:'half'} = {method:req.method,headers,body:['GET','HEAD'].includes(req.method)?undefined:req.body,duplex:'half'};
    const forwarded = new Request(ORIGIN+path+incoming.search,forwardedInit);
// Dedicated transfer credentials; disabled in the database until n8n is ready.
const transferIntegration=Deno.env.get('STOCK_TRANSFER_WEBHOOK_URL') ? {
  webhookUrl:Deno.env.get('STOCK_TRANSFER_WEBHOOK_URL')||'',webhookToken:Deno.env.get('STOCK_TRANSFER_WEBHOOK_TOKEN')||'',
  syncToken:Deno.env.get('STOCK_TRANSFER_SYNC_TOKEN')||'',destinationOrigin:Deno.env.get('STOCK_TRANSFER_DESTINATION_ORIGIN')||'',
}:undefined;
const warehouseImageIntegration=Deno.env.get('WAREHOUSE_IMAGE_WEBHOOK_URL')&&Deno.env.get('WAREHOUSE_IMAGE_WEBHOOK_TOKEN')?{
  webhookUrl:Deno.env.get('WAREHOUSE_IMAGE_WEBHOOK_URL')||'',webhookToken:Deno.env.get('WAREHOUSE_IMAGE_WEBHOOK_TOKEN')||'',
  callbackOrigin:Deno.env.get('WAREHOUSE_IMAGE_CALLBACK_ORIGIN')||'https://crm.minhlongonline.com',
}:undefined;
const aiChatIntegration=Deno.env.get('AI_CHAT_WEBHOOK_URL')&&Deno.env.get('AI_CHAT_WEBHOOK_TOKEN')?{
  webhookUrl:Deno.env.get('AI_CHAT_WEBHOOK_URL')||'',webhookToken:Deno.env.get('AI_CHAT_WEBHOOK_TOKEN')||'',
  callbackOrigin:Deno.env.get('AI_CHAT_CALLBACK_ORIGIN')||'https://crm.minhlongonline.com',
}:undefined;
// Accounting AI is opt-in after provider/data-processing approval; secrets stay server-side.
const accountingAi=Deno.env.get('ACCOUNTING_AI_ENABLED')==='true'&&Deno.env.get('ACCOUNTING_AI_PROVIDER')==='openai'&&Deno.env.get('ACCOUNTING_AI_MODEL')&&Deno.env.get('ACCOUNTING_AI_API_KEY')?{
  model:Deno.env.get('ACCOUNTING_AI_MODEL')||'',apiKey:Deno.env.get('ACCOUNTING_AI_API_KEY')||'',
}:undefined;
const stats = { queries: 0 };
const response = await timing.run(stats, () => router.handle(forwarded,{db,supplierReturnsDisabled:Deno.env.get('SUPPLIER_RETURNS_DISABLED')==='true',durableSyncJobs:true,syncTickBatch:{maxSteps:20,budgetMs:20_000},accountingAi,transferIntegration,warehouseImageIntegration,aiChatIntegration,adms:{url:Deno.env.get('ADMS_API_URL')||'',companyId:Number(Deno.env.get('ADMS_COMPANY_ID')||0),token:Deno.env.get('ADMS_API_TOKEN')||''},waitUntil:requestWaitUntil,productionDrive:productionFilesDrive,productionFilesRequired:Deno.env.get('PRODUCTION_FILES_REQUIRED')==='true',files,productImages,legacySite,sapoSyncToken:Deno.env.get('SAPO_SYNC_TOKEN') || '',sapoAdminBase:Deno.env.get('SAPO_ADMIN_BASE') || undefined,sapoOrderMode:'n8n',sapoOrderWebhookUrl:Deno.env.get('SAPO_ORDER_WEBHOOK_URL')||undefined,sapoHdktOrderWebhookUrl:Deno.env.get('SAPO_HDKT_ORDER_WEBHOOK_URL')||undefined,sapoPosOrderWebhookUrl:Deno.env.get('SAPO_POS_ORDER_WEBHOOK_URL')||undefined,sapoOrderUpdate:Deno.env.get('SAPO_ORDER_UPDATE_WEBHOOK_URL')&&Deno.env.get('SAPO_ORDER_UPDATE_WEBHOOK_TOKEN')?{webhookUrl:Deno.env.get('SAPO_ORDER_UPDATE_WEBHOOK_URL')||'',webhookToken:Deno.env.get('SAPO_ORDER_UPDATE_WEBHOOK_TOKEN')||''}:undefined,sapoGoodsReceiptWebhookUrl:Deno.env.get('SAPO_GOODS_RECEIPT_WEBHOOK_URL')||'https://n8nthai.moarchvn.com/webhook/sapo-goods-receipt-from-quote-web',posShiftReportWebhook:Deno.env.get('POS_SHIFT_REPORT_WEBHOOK_URL')&&Deno.env.get('POS_SHIFT_REPORT_WEBHOOK_TOKEN')?{url:Deno.env.get('POS_SHIFT_REPORT_WEBHOOK_URL')||'',token:Deno.env.get('POS_SHIFT_REPORT_WEBHOOK_TOKEN')||''}:undefined,lalamove:Deno.env.get('LALAMOVE_API_KEY')&&Deno.env.get('LALAMOVE_API_SECRET')?{apiKey:Deno.env.get('LALAMOVE_API_KEY')||'',apiSecret:Deno.env.get('LALAMOVE_API_SECRET')||'',env:Deno.env.get('LALAMOVE_ENV')==='production'?'production':'sandbox'}:undefined,goongKey:Deno.env.get('GOONG_API_KEY')||undefined,ghnToken:Deno.env.get('GHN_API_TOKEN')||undefined,ghnMlToken:Deno.env.get('GHN_ML_API_TOKEN')||undefined,ghnMlShopId:Deno.env.get('GHN_ML_SHOP_ID')||undefined,ghnWebhookToken:Deno.env.get('GHN_WEBHOOK_TOKEN')||undefined,sepayPosApiKeyHash:Deno.env.get('SEPAY_POS_API_KEY_HASH')||undefined,sepayApiToken:Deno.env.get('SEPAY_API_TOKEN')||undefined,sepayDebitImportEnabled:Deno.env.get('SEPAY_DEBIT_IMPORT_ENABLED')==='true',sepayReceiptAccounts:(Deno.env.get('SEPAY_RECEIPT_ACCOUNTS')||'').split(',').map(x=>x.replace(/\s+/g,'')).filter(Boolean),turnstile:Deno.env.get('TURNSTILE_SECRET_KEY')?{secret:Deno.env.get('TURNSTILE_SECRET_KEY')||'',siteKey:Deno.env.get('TURNSTILE_SITE_KEY')||''}:undefined,wooLockTokenHash:Deno.env.get('WOO_LOCK_TOKEN_HASH')||undefined,wooMinhLongTokenHash:Deno.env.get('WOO_MINHLONG_TOKEN_HASH')||undefined,webOrderAction:Deno.env.get('WEB_ORDER_ACTION_TOKEN')?{token:Deno.env.get('WEB_ORDER_ACTION_TOKEN')||'',lockUrl:'https://locknlockonline.com/wp-json/vigifts/v1/order-action-v7',minhlongUrl:''}:undefined,mailer:Deno.env.get('RESEND_API_KEY')?{apiKey:Deno.env.get('RESEND_API_KEY')||'',from:Deno.env.get('MAIL_FROM')||'',alwaysCc:(Deno.env.get('MAIL_CC')||'').split(',').map(s=>s.trim()).filter(Boolean)}:undefined}));
    const handled = performance.now();
    // Chỉ khi đăng nhập / đổi phiên (có Set-Cookie) mới phải sửa JSON để trả sessionToken; còn lại chuyển nguyên văn bản
    // (không phân tích rồi ghi lại JSON – danh mục ~3 MB tốn đáng kể CPU của Edge).
    const prepared = await edgeBody(response, req.headers.get('accept-encoding') || '');
    const workload = path.endsWith('/catalog-snapshot') ? (incoming.searchParams.has('pageSize')?'catalog-paged':'catalog-legacy') : path.endsWith('/sync-jobs/tick')?'sync-job-step':undefined;
    const total = performance.now() - started, ms = (n: number) => Math.round(n * 10) / 10;
    const serverTiming = `db;dur=${ms(dbReady - started)}, app;dur=${ms(handled - dbReady)};desc="${stats.queries} queries", total;dur=${ms(total)}` + timingTail();
    // Yêu cầu chậm: ghi log (đường dẫn đã bỏ mã / query string) để xem ở Supabase → Edge Functions → Logs.
    if (total > SLOW_MS) console.warn('API slow', JSON.stringify({ method: req.method, route: path.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}|[A-Za-z0-9_-]{20,}/g, ':id'), status: response.status, ms: Math.round(total), dbMs: Math.round(dbReady - started), queries: stats.queries, traceId, workload, pooled: !!POOLER_URL, dbMode, inflight: concurrent }));
    const jsonHeaders = {...cors,'content-type':'application/json; charset=utf-8','x-content-type-options':'nosniff','server-timing':serverTiming,'x-crm-request-id':traceId};
    // Nén gzip khi trình duyệt hỗ trợ (danh sách 20–200 KB còn ~1/5; bản chụp danh mục ~3 MB còn ~0,5 MB) – đỡ chờ trên 4G.
    return new Response(prepared.body,{status:response.status,headers:{...jsonHeaders,...(prepared.gzip?{'content-encoding':'gzip','vary':'Origin, Accept-Encoding'}:{})}});
  } catch(e) {
    const code=String((e as {code?:unknown})?.code||(e as {cause?:{code?:unknown}})?.cause?.code||'unknown').slice(0,40);
    console.error('API database unavailable',JSON.stringify({code,traceId,phase:'request',pooled:!!POOLER_URL,dbMode}));
    return new Response(JSON.stringify({error:'Kết nối dữ liệu đang bận. Vui lòng thử lại sau ít giây.',code:'DB_CONNECTION_UNAVAILABLE'}),{status:503,headers:{...cors,'retry-after':'1','content-type':'application/json','server-timing':`total;dur=${Math.round(performance.now()-started)}`+timingTail()}});
  } finally {
    inflight--;
    // Đóng kết nối SAU khi trả phản hồi (chạy nền): trước đây trình duyệt phải chờ cả bước đóng kết nối – phần này không có trong
    // Server-Timing nên bị tính nhầm vào "mạng". Lượt mới đến trong lúc đóng sẽ mở client mới (lifecycle đã bỏ client đang đóng).
    if (lease) { const done = lease.release(); if ((globalThis as any).EdgeRuntime?.waitUntil) waitUntil(done); else await done; } // eslint-disable-line @typescript-eslint/no-explicit-any
  }
});
