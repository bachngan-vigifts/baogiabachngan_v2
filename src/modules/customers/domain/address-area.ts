import { fold } from '../../../core/text/fold.ts';
import units from '../data/admin-units-2025.json' with { type: 'json' };
import { customerProvince } from './province.ts';

/**
 * Chuẩn hoá địa chỉ giao hàng về đơn vị hành chính hiện hành (34 tỉnh, 2 cấp, từ 01/07/2025; danh mục GSO – data/NOTICE-admin-units.md).
 * - Địa chỉ mới ("…, Phường Hạnh Thông, TP.HCM") khớp thẳng phường / xã hiện hành.
 * - Địa chỉ cũ ("…, Phường 4, TP. Cà Mau, Cà Mau", "Phường Bình Thọ, Thành phố Thủ Đức") đổi qua phường / quận cũ sang phường mới.
 * - "Khu vực" của phường = quận / huyện cũ chiếm phần lớn phường đó (vd Hạnh Thông → Gò Vấp), dùng để gom chuyến theo vùng quen thuộc.
 * Chỉ khớp đoạn có tiền tố đơn vị (Phường / Xã / Quận / Huyện…) – tên đường trùng tên phường không bị nhận nhầm. Không chắc thì trả về chưa rõ để người dùng chọn.
 */
type Data = { p: [string, string][]; w: [string, string, string, string][]; lp: [string, string, string][]; ld: [string, string, string][]; lw: [string, string, string, string][] };
const data = units as unknown as Data;

export interface AdminWard { code: string; name: string; provinceCode: string; provinceName: string; area: string }
export type AreaStatus = 'exact' | 'converted' | 'province_only' | 'none';
export interface AddressArea { status: AreaStatus; provinceCode: string | null; provinceName: string | null; ward: AdminWard | null }

const provinceName = new Map(data.p.map(([code, name]) => [code, name]));
const WARD_PREFIX = /^(phuong|xa|dac khu|thi tran|p) +/;
const DISTRICT_PREFIX = /^(quan|huyen|thi xa|thanh pho|tp|tx|q) +/;
/** Khoá so khớp: không dấu, bỏ tiền tố đơn vị; phường số giữ nguyên ("phuong 4") vì tên chỉ có số. */
const key = (name: string, prefix: RegExp, numbered: (unit: string) => string) => { const f = fold(name).replace(/[.]/g, ' ').replace(/\s+/g, ' ').trim(), m = prefix.exec(f), rest = m ? f.slice(m[0].length) : f;
  return /^\d+$/.test(rest) ? numbered(m?.[1] ?? '') + ' ' + Number(rest) : rest; };
const wardKey = (name: string) => key(name, WARD_PREFIX, u => u === 'xa' ? 'xa' : 'phuong');
const districtKey = (name: string) => key(name, DISTRICT_PREFIX, () => 'quan');

const wards = data.w.map(([code, name, provinceCode, area]) => ({ code, name, provinceCode, provinceName: provinceName.get(provinceCode) ?? '', area }));
const wardByCode = new Map(wards.map(w => [w.code, w]));
const wardsByKey = new Map<string, AdminWard[]>();
for (const w of wards) { const k = wardKey(w.name), list = wardsByKey.get(k); if (list) list.push(w); else wardsByKey.set(k, [w]); }
const legacyProvinceToCurrent = new Map(data.lp.map(([code, , current]) => [code, current]));
const legacyDistricts = data.ld.map(([code, name, legacyProvince]) => ({ code, key: districtKey(name), province: legacyProvinceToCurrent.get(legacyProvince) ?? '' }));
const legacyWardsByDistrict = new Map<string, { key: string; target: string }[]>();
for (const [, name, district, target] of data.lw) { const list = legacyWardsByDistrict.get(district) ?? []; list.push({ key: wardKey(name), target }); legacyWardsByDistrict.set(district, list); }

export const adminProvinces = () => data.p.map(([code, name]) => ({ code, name }));
export const adminWardsOf = (provinceCode: string) => wards.filter(w => w.provinceCode === provinceCode).sort((a, b) => a.name.localeCompare(b.name, 'vi'));
export const adminWard = (code: string | null | undefined) => code ? wardByCode.get(code) ?? null : null;

/** Tách các đoạn có tiền tố phường / quận (đã bỏ dấu, gộp viết tắt "P." "Q." "TP."). */
function segments(address: string) {
  return fold(address).replace(/[\r\n;]+/g, ',').split(',').map(s => s.replace(/\b(p|q|tp|tx)\s*\.\s*/g, '$1 ').replace(/[.()]/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
}

export function addressArea(address: unknown): AddressArea {
  const text = String(address ?? '');
  const province = customerProvince(text)?.code ?? null;
  const segs = segments(text);
  const wardSegs = segs.filter(s => WARD_PREFIX.test(s)).map(wardKey);
  // "Thành phố Hồ Chí Minh" cũng có dạng này: vô hại vì phường còn phải khớp trong đúng quận cũ.
  const districtSegs = segs.filter(s => DISTRICT_PREFIX.test(s)).map(districtKey);
  const result = (status: AreaStatus, ward: AdminWard | null): AddressArea => {
    const p = ward?.provinceCode ?? province;
    return { status, provinceCode: p, provinceName: p ? provinceName.get(p) ?? null : null, ward };
  };
  const fromLegacy = (districtFilter: (d: typeof legacyDistricts[number]) => boolean) => {
    const found = new Set<string>();
    for (const d of legacyDistricts.filter(d => (!province || d.province === province) && districtFilter(d)))
      for (const w of legacyWardsByDistrict.get(d.code) ?? []) if (wardSegs.includes(w.key) && w.target) found.add(w.target);
    return found.size === 1 ? wardByCode.get([...found][0]!) ?? null : null;
  };
  // Có quận / huyện / thành phố trực thuộc tỉnh (cấp cũ): đọc theo địa chỉ cũ trước.
  if (wardSegs.length && districtSegs.length) {
    const w = fromLegacy(d => districtSegs.includes(d.key));
    if (w) return result('converted', w);
  }
  for (const k of [...wardSegs].reverse()) {
    const hits = (wardsByKey.get(k) ?? []).filter(w => !province || w.provinceCode === province);
    if (hits.length === 1) return result('exact', hits[0]!);
  }
  // Phường cũ không còn tên trong danh mục mới (vd "Phường Bình Thọ"): đổi qua phường cũ trong tỉnh nếu chỉ có một nơi khớp.
  if (wardSegs.length && province) { const w = fromLegacy(() => true); if (w) return result('converted', w); }
  return province ? result('province_only', null) : result('none', null);
}
