// Truy cập WooCommerce REST + cPanel API2 của web Lock cho các workflow bảo trì webhook đơn.
// Không in khoá, tên đăng nhập, máy chủ hay URL nhận webhook (có token). Không in thông tin khách.
const raw = (process.env.WC_BASE_URL || '').trim().replace(/\/+$/, '');
const key = process.env.WC_CONSUMER_KEY || '', secret = process.env.WC_CONSUMER_SECRET || '';
export const wooBase = raw ? raw.replace(/\/wp-json.*$/, '') + '/wp-json/wc/v3' : '';
let queryAuth = false;
export async function woo(path, params = {}) {
  if (!wooBase || !key || !secret) throw new Error('Thiếu WC_BASE_URL / WC_CONSUMER_KEY / WC_CONSUMER_SECRET');
  const url = new URL(wooBase + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  const headers = { Accept: 'application/json', 'User-Agent': 'crm-webhook-maintenance' };
  if (queryAuth) { url.searchParams.set('consumer_key', key); url.searchParams.set('consumer_secret', secret); }
  else headers.Authorization = 'Basic ' + Buffer.from(`${key}:${secret}`).toString('base64');
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(60_000) });
  if (res.status === 401 && !queryAuth) { queryAuth = true; return woo(path, params); }
  const text = await res.text();
  let body; try { body = JSON.parse(text); } catch { body = null; }
  if (!res.ok || body === null) return { ok: false, status: res.status, error: String(body?.code || body?.message || text.slice(0, 120)) };
  return { ok: true, body, pages: Number(res.headers.get('x-wp-totalpages') || 1) };
}
export async function wooAll(path, params = {}, maxPages = 20) {
  const out = [];
  for (let page = 1; page <= maxPages; page++) {
    const r = await woo(path, { ...params, per_page: 100, page });
    if (!r.ok) throw new Error(`WooCommerce ${path}: ${r.status} ${r.error}`);
    out.push(...r.body);
    if (r.body.length < 100 || page >= r.pages) break;
  }
  return out;
}
const cpBase = (process.env.CPANEL_BASE_URL || '').trim(), cpUser = (process.env.CPANEL_USERNAME || '').trim(), cpToken = (process.env.CPANEL_API_TOKEN || '').trim();
export const docroot = (process.env.LOCKNLOCK_DOCROOT || '').trim().replace(/\/+$/, '');
export function redact(text) {
  let out = String(text);
  for (const s of [cpToken, cpUser, docroot, key, secret].filter(s => s && s.length >= 3)) out = out.split(s).join('<che>');
  return out.replace(/\/home\d*\/[^/\s"']+/g, '/home/<che>').replace(/([?&](?:token|key|secret)=)[^&\s"']+/gi, '$1<che>');
}
/** cPanel API2 Cron (UAPI không có module Cron trên hosting này). */
export async function cron(func, params = {}) {
  if (!cpBase || !cpUser || !cpToken) throw new Error('Thiếu CPANEL_BASE_URL / CPANEL_USERNAME / CPANEL_API_TOKEN');
  if (!['listcron', 'add_line'].includes(func)) throw new Error('Chỉ cho phép listcron / add_line');
  const b = new URL(/^https?:\/\//i.test(cpBase) ? cpBase : `https://${cpBase}`); if (!b.port) b.port = '2083';
  const u = new URL(`${b.origin}/json-api/cpanel`);
  for (const [k, v] of Object.entries({ cpanel_jsonapi_user: cpUser, cpanel_jsonapi_apiversion: 2, cpanel_jsonapi_module: 'Cron', cpanel_jsonapi_func: func, ...params })) u.searchParams.set(k, String(v));
  const res = await fetch(u, { headers: { Authorization: `cpanel ${cpUser}:${cpToken}`, Accept: 'application/json' }, signal: AbortSignal.timeout(45_000) });
  const body = await res.json().catch(() => null);
  return body?.cpanelresult ?? { error: `HTTP ${res.status}` };
}
export const cronJobs = async () => ((await cron('listcron')).data || []).filter(x => x.command);
export const describeCron = x => `${x.minute} ${x.hour} ${x.day} ${x.month} ${x.weekday}  ${redact(x.command).slice(0, 160)}`;
