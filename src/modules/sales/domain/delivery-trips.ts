/**
 * Xếp xe thuê (docs/KE-HOACH-GIAO-HANG.md, bước 2) – phần tính thuần, không đụng DB.
 * Mỗi điểm dừng có "cửa sổ ngày" được phép chạy; chuyến chỉ hợp lệ khi ngày chuyến nằm trong cửa sổ mọi điểm.
 */
export type StopKind = 'delivery' | 'supplier_order' | 'early_pickup' | 'workshop_slip';
export const STOP_KINDS: readonly StopKind[] = ['delivery', 'supplier_order', 'early_pickup', 'workshop_slip'];
/** Được dời sớm hơn ngày hẹn tối đa bấy nhiêu ngày. Dời trễ hơn ngày hẹn: không cho trên bảng xếp xe (Sale đổi ngày hẹn với khách trước). */
export const EARLY_DAYS = 2;
/** Lấy hàng NCC (Minh Long): ±1 ngày quanh ngày hàng sẵn / ngày hẹn lấy. */
export const PICKUP_SLACK = 1;

export const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
export const addDays = (date: string, n: number) => { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** Cửa sổ ngày của một điểm: giao khách / gửi xưởng in = [hẹn − 2, hẹn]; lấy hàng NCC = [ngày − 1, ngày + 1]. */
export function stopWindow(kind: StopKind, date: string): { from: string; to: string } {
  return kind === 'delivery' || kind === 'workshop_slip' ? { from: addDays(date, -EARLY_DAYS), to: date } : { from: addDays(date, -PICKUP_SLACK), to: addDays(date, PICKUP_SLACK) };
}
export const inWindow = (w: { from: string; to: string }, date: string) => w.from <= date && date <= w.to;

/**
 * Chia tiền chuyến cho các điểm: theo cân nặng khi mọi điểm đều có cân (> 0), không thì chia đều.
 * Làm tròn đồng; phần lẻ dồn vào điểm cuối để tổng luôn bằng tiền chuyến.
 */
export function splitTripCost(cost: number, weights: readonly (number | null | undefined)[]): number[] {
  const n = weights.length;
  if (!n) return [];
  const byWeight = weights.every(w => typeof w === 'number' && Number.isFinite(w) && w > 0);
  const basis = byWeight ? weights.map(w => w as number) : weights.map(() => 1), total = basis.reduce((s, w) => s + w, 0);
  const out = basis.map(w => Math.floor(cost * w / total));
  out[n - 1] = (out[n - 1] ?? 0) + cost - out.reduce((s, v) => s + v, 0);
  return out;
}

export interface SuggestStop { kind: StopKind; refId: string; date: string; areaKey: string; areaLabel: string }
export interface TripSuggestion { date: string; areaLabel: string; stops: { kind: StopKind; refId: string }[] }
/**
 * Gợi ý gom chuyến (chưa dùng AI): cùng khu vực (quận / huyện cũ trong tỉnh) và cửa sổ ngày giao nhau → một chuyến.
 * Duyệt theo hạn chót tăng dần, ngày chuyến = hạn chót sớm nhất trong nhóm (vẫn trong cửa sổ mọi điểm).
 * Điểm chưa rõ khu vực không được gom tự động.
 */
export function suggestTrips(stops: readonly SuggestStop[]): TripSuggestion[] {
  const byArea = new Map<string, SuggestStop[]>();
  for (const s of stops) if (s.areaKey) byArea.set(s.areaKey, [...(byArea.get(s.areaKey) ?? []), s]);
  const out: TripSuggestion[] = [];
  for (const list of byArea.values()) {
    const items = list.map(s => ({ s, w: stopWindow(s.kind, s.date) })).sort((a, b) => a.w.to.localeCompare(b.w.to) || a.w.from.localeCompare(b.w.from));
    const used = new Set<number>();
    items.forEach((first, i) => {
      if (used.has(i)) return;
      const date = first.w.to, group = items.filter((it, j) => j >= i && !used.has(j) && inWindow(it.w, date));
      if (group.length < 2) return;
      group.forEach(it => used.add(items.indexOf(it)));
      out.push({ date, areaLabel: first.s.areaLabel, stops: group.map(it => ({ kind: it.s.kind, refId: it.s.refId })) });
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || b.stops.length - a.stops.length);
}
