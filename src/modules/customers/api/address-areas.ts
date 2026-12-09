import { eq, inArray } from 'drizzle-orm';
import type { AnyDb } from '../../../core/db/client.ts';
import { AppError } from '../../../core/errors.ts';
import { json, readJson, type Router } from '../../../core/http/router.ts';
import type { StaffEnv, SessionState } from '../../staff/api/auth-routes.ts';
import { addressAreas } from '../address-area-schema.ts';
import { addressArea, adminProvinces, adminWard, adminWardsOf, type AdminWard, type AreaStatus } from '../domain/address-area.ts';
import { normalizeAddress } from '../domain/province.ts';

export interface ResolvedArea { status: AreaStatus | 'manual'; provinceCode: string | null; provinceName: string | null; ward: AdminWard | null }
/** Khoá địa chỉ: bỏ dấu, chữ thường, gộp khoảng trắng / dấu câu – cùng địa chỉ gõ hơi khác vẫn dùng lại lần chọn tay. */
export const addressKey = (address: string) => normalizeAddress(address).slice(0, 2000);

/** Phường / xã của nhiều địa chỉ: lần chọn tay (nếu có) thắng phần tự đọc. */
export async function resolveAreas(db: AnyDb, addresses: readonly string[]): Promise<Map<string, ResolvedArea>> {
  const unique = [...new Set(addresses.map(a => String(a ?? '')))], keys = [...new Set(unique.map(addressKey).filter(Boolean))];
  const manual = new Map<string, string>();
  for (let i = 0; i < keys.length; i += 500) {
    const part = keys.slice(i, i + 500);
    for (const r of await db.select({ key: addressAreas.addressKey, ward: addressAreas.wardCode }).from(addressAreas).where(inArray(addressAreas.addressKey, part))) manual.set(r.key, r.ward);
  }
  const out = new Map<string, ResolvedArea>();
  for (const a of unique) {
    const saved = adminWard(manual.get(addressKey(a)));
    out.set(a, saved ? { status: 'manual', provinceCode: saved.provinceCode, provinceName: saved.provinceName, ward: saved } : addressArea(a));
  }
  return out;
}

const member = (c: { state: { session?: unknown } }) => (c.state.session as SessionState).member;
export function registerAddressAreaRoutes(router: Router<StaffEnv>) {
  router.get('/address-areas/provinces', async () => json({ provinces: adminProvinces() }), 'business');
  router.get('/address-areas/wards', async c => {
    const province = c.url.searchParams.get('province') || '';
    if (!adminProvinces().some(p => p.code === province)) throw new AppError(400, 'Tỉnh / thành không hợp lệ.');
    return json({ wards: adminWardsOf(province).map(w => ({ code: w.code, name: w.name, area: w.area })) });
  }, 'business');
  router.post('/address-areas/resolve', async c => {
    const b = await readJson(c.req, 400_000);
    if (!Array.isArray(b.addresses) || b.addresses.length > 300 || b.addresses.some((a: unknown) => typeof a !== 'string' || a.length > 2000)) throw new AppError(400, 'Danh sách địa chỉ không hợp lệ.');
    const resolved = await resolveAreas(c.env.db, b.addresses as string[]);
    return json({ items: (b.addresses as string[]).map(address => ({ address, ...resolved.get(address)! })) });
  }, 'business');
  /** Chọn tay phường / xã cho một địa chỉ (đọc sai hoặc không đọc được). Áp cho mọi chứng từ có cùng địa chỉ. */
  router.put('/address-areas', async c => {
    const b = await readJson(c.req, 8_000), address = typeof b.address === 'string' ? b.address.trim() : '';
    const key = addressKey(address), ward = adminWard(typeof b.wardCode === 'string' ? b.wardCode : '');
    if (!key) throw new AppError(400, 'Địa chỉ trống.');
    if (!ward) throw new AppError(400, 'Chọn phường / xã trong danh mục.');
    const now = new Date().toISOString(), me = member(c);
    const [old] = await c.env.db.select().from(addressAreas).where(eq(addressAreas.addressKey, key)).limit(1);
    if (old) await c.env.db.update(addressAreas).set({ address: address.slice(0, 2000), provinceCode: ward.provinceCode, wardCode: ward.code, updatedBy: me.id, updatedAt: now, revision: old.revision + 1 }).where(eq(addressAreas.addressKey, key));
    else await c.env.db.insert(addressAreas).values({ addressKey: key, address: address.slice(0, 2000), provinceCode: ward.provinceCode, wardCode: ward.code, updatedBy: me.id, updatedAt: now })
      .onConflictDoUpdate({ target: addressAreas.addressKey, set: { provinceCode: ward.provinceCode, wardCode: ward.code, updatedBy: me.id, updatedAt: now } });
    return json({ address, status: 'manual', provinceCode: ward.provinceCode, provinceName: ward.provinceName, ward });
  }, 'business');
}
