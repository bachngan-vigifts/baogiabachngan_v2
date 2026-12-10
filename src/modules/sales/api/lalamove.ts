import { AppError } from '../../../core/errors.ts';

/**
 * LALAMOVE API v3 – chỉ BÁO GIÁ (chưa đặt xe). Ký HMAC-SHA256 theo SDK chính thức @lalamove/lalamove-js:
 *   chuỗi ký = `${ms}\r\n${METHOD}\r\n${path}\r\n\r\n${body}`; header `Authorization: hmac <key>:<ms>:<chữ ký hex>`, `Market: VN`.
 * Key/secret chỉ ở secret máy chủ (LALAMOVE_API_KEY / LALAMOVE_API_SECRET / LALAMOVE_ENV), không bao giờ gửi ra trình duyệt.
 * Địa chỉ → toạ độ: OpenStreetMap Nominatim (miễn phí, ≤ 1 yêu cầu/giây), có bộ nhớ đệm trong tiến trình.
 */
export interface LalamoveConfig { apiKey: string; apiSecret: string; env: 'sandbox' | 'production'; fetch?: typeof fetch; geoFetch?: typeof fetch; sleep?: (ms: number) => Promise<void> }
export interface LalamoveService { key: string; description: string; load: string }
export interface GeoPoint { lat: string; lng: string; precision: 'exact' | 'street' | 'area'; label: string }
export interface LalamoveQuote {
  env: string; serviceType: string; total: number; currency: string; distanceKm: number | null; expiresAt: string;
  breakdown: Record<string, number>; stops: { address: string; lat: string; lng: string; precision: GeoPoint['precision'] }[];
}

export const LALAMOVE_MAX_STOPS = 15;
const host = (c: LalamoveConfig) => c.env === 'production' ? 'https://rest.lalamove.com' : 'https://rest.sandbox.lalamove.com';
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');

export async function lalamoveSignature(secret: string, ms: number, method: string, path: string, body = ''): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${ms}\r\n${method}\r\n${path}\r\n\r\n${body}`)));
}

async function call(c: LalamoveConfig, method: 'GET' | 'POST', path: string, data?: unknown): Promise<unknown> {
  const body = data === undefined ? '' : JSON.stringify({ data }), ms = Date.now();
  const headers: Record<string, string> = {
    Accept: 'application/json', 'Content-Type': 'application/json; charset=UTF-8', Market: 'VN', 'Request-ID': crypto.randomUUID(),
    Authorization: `hmac ${c.apiKey}:${ms}:${await lalamoveSignature(c.apiSecret, ms, method, path, body)}`,
  };
  let res: Response;
  try {
    res = await (c.fetch ?? fetch)(host(c) + path, { method, headers, body: body || undefined, signal: typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(20_000) : undefined });
  } catch { throw new AppError(504, 'Không kết nối được Lalamove. Thử lại sau.', 'LALAMOVE_TIMEOUT'); }
  const raw = await res.text();
  let parsed: Record<string, unknown> = {};
  try { parsed = raw ? JSON.parse(raw) : {}; } catch { /* Lalamove có thể trả text khi lỗi */ }
  if (!res.ok) {
    const errs = Array.isArray(parsed.errors) ? parsed.errors as Record<string, unknown>[] : [];
    const msg = errs.map(e => [e.id, e.message, e.detail].filter(Boolean).join(': ')).join('; ') || String(parsed.message || '') || `lỗi ${res.status}`;
    if (res.status === 401) throw new AppError(502, 'Lalamove từ chối key (401). Kiểm tra LALAMOVE_API_KEY / LALAMOVE_API_SECRET và LALAMOVE_ENV đúng môi trường.', 'LALAMOVE_AUTH');
    throw new AppError(502, 'Lalamove: ' + msg.slice(0, 300), 'LALAMOVE_FAILED');
  }
  return parsed.data;
}

const str = (v: unknown) => (v == null ? '' : String(v)).trim();
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

/** Loại xe Lalamove ở TP.HCM (mã thành phố có "SGN"), không có thì thành phố đầu tiên của thị trường VN. */
export async function lalamoveServices(c: LalamoveConfig): Promise<LalamoveService[]> {
  const cities = await call(c, 'GET', '/v3/cities');
  const list = Array.isArray(cities) ? cities as Record<string, unknown>[] : [];
  const city = list.find(x => /SGN|HCM/i.test(str(x.locode) + ' ' + str(x.name))) ?? list[0];
  const services = Array.isArray(city?.services) ? city.services as Record<string, unknown>[] : [];
  return services.map(s => {
    const load = s.load && typeof s.load === 'object' ? s.load as Record<string, unknown> : {};
    return { key: str(s.key), description: str(s.description), load: load.value ? `${str(load.value)} ${str(load.unit)}` : '' };
  }).filter(s => s.key);
}

const geoCache = new Map<string, GeoPoint | null>();
let lastGeo = 0;
async function nominatim(c: LalamoveConfig, q: string): Promise<{ lat: string; lng: string; label: string } | null> {
  const wait = lastGeo + 1100 - Date.now();
  if (wait > 0) await (c.sleep ?? (ms => new Promise(r => setTimeout(r, ms))))(wait);
  lastGeo = Date.now();
  const url = 'https://nominatim.openstreetmap.org/search?' + new URLSearchParams({ q, format: 'jsonv2', limit: '1', countrycodes: 'vn', 'accept-language': 'vi' });
  try {
    const res = await (c.geoFetch ?? fetch)(url, { headers: { 'User-Agent': 'BachNgan-CRM/1.0 (delivery trip planning)', Accept: 'application/json' }, signal: typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(10_000) : undefined });
    if (!res.ok) return null;
    const [hit] = await res.json() as Record<string, unknown>[];
    return hit?.lat && hit?.lon ? { lat: str(hit.lat), lng: str(hit.lon), label: str(hit.display_name) } : null;
  } catch { return null; }
}

/** Địa chỉ → toạ độ: thử đủ địa chỉ, rồi bỏ số nhà, rồi chỉ phường + tỉnh (gần đúng). */
export async function geocode(c: LalamoveConfig, address: string, area?: { wardName?: string | null; provinceName?: string | null }): Promise<GeoPoint | null> {
  const full = address.replace(/\s+/g, ' ').trim();
  const cacheKey = full.toLowerCase() + '|' + (area?.wardName ?? '') + '|' + (area?.provinceName ?? '');
  if (geoCache.has(cacheKey)) return geoCache.get(cacheKey)!;
  const noHouse = full.replace(/^(số\s*)?[\d/\-a-zA-Z]*\d[\d/\-a-zA-Z]*\s*,?\s*/i, '');
  const tries: [string, GeoPoint['precision']][] = [[full, 'exact']];
  if (noHouse && noHouse !== full) tries.push([noHouse, 'street']);
  const areaQ = [area?.wardName, area?.provinceName].filter(Boolean).join(', ');
  if (areaQ) tries.push([areaQ, 'area']);
  let out: GeoPoint | null = null;
  for (const [q, precision] of tries) {
    if (!q) continue;
    const hit = await nominatim(c, q);
    if (hit) { out = { ...hit, precision }; break; }
  }
  geoCache.set(cacheKey, out);
  if (geoCache.size > 500) geoCache.delete(geoCache.keys().next().value!);
  return out;
}

/** Báo giá một chuyến nhiều điểm theo đúng thứ tự (điểm đầu = nơi xe nhận hàng). */
export async function lalamoveQuote(c: LalamoveConfig, input: { serviceType: string; scheduleAt?: string; stops: { address: string; lat: string; lng: string; precision: GeoPoint['precision'] }[] }): Promise<LalamoveQuote> {
  if (input.stops.length < 2) throw new AppError(400, 'Cần ít nhất 2 điểm (điểm lấy hàng và điểm giao).');
  if (input.stops.length > LALAMOVE_MAX_STOPS) throw new AppError(400, `Lalamove nhận tối đa ${LALAMOVE_MAX_STOPS} điểm một chuyến.`);
  const payload = (language: string) => ({
    serviceType: input.serviceType, specialRequests: [], language, isRouteOptimized: false,
    ...(input.scheduleAt ? { scheduleAt: input.scheduleAt } : {}),
    stops: input.stops.map(s => ({ coordinates: { lat: s.lat, lng: s.lng }, address: s.address.slice(0, 500) })),
  });
  let data: unknown;
  try { data = await call(c, 'POST', '/v3/quotations', payload('vi_VN')); }
  catch (e) {
    if (!(e instanceof AppError) || !/language/i.test(e.message)) throw e;
    data = await call(c, 'POST', '/v3/quotations', payload('en_VN'));
  }
  const d = data && typeof data === 'object' ? data as Record<string, unknown> : {};
  const pb = d.priceBreakdown && typeof d.priceBreakdown === 'object' ? d.priceBreakdown as Record<string, unknown> : {};
  const dist = d.distance && typeof d.distance === 'object' ? d.distance as Record<string, unknown> : null;
  const breakdown: Record<string, number> = {};
  for (const [k, v] of Object.entries(pb)) if (k !== 'currency' && k !== 'total' && num(v)) breakdown[k] = num(v);
  const meters = dist ? num(dist.value) * (str(dist.unit).toLowerCase() === 'km' ? 1000 : 1) : 0;
  return {
    env: c.env, serviceType: str(d.serviceType) || input.serviceType, total: Math.round(num(pb.total)), currency: str(pb.currency) || 'VND',
    distanceKm: meters ? Math.round(meters / 100) / 10 : null, expiresAt: str(d.expiresAt), breakdown, stops: input.stops,
  };
}
