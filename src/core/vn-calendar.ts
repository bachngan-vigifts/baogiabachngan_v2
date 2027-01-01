const VN = 7 * 3600_000;
const pad = (n: number) => String(n).padStart(2, '0');
export const isoDay = (t: number) => { const d = new Date(t); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
/** Mốc giờ Việt Nam → ISO UTC. */
export const vnAt = (day: string, hour: number) => new Date(Date.parse(day + 'T00:00:00Z') - VN + hour * 3600_000).toISOString();
export const addDays = (day: string, n: number) => isoDay(Date.parse(day + 'T00:00:00Z') + n * 86400_000);
export const nextMonth = (m: string) => { const y = +m.slice(0, 4), mo = +m.slice(5, 7); return mo === 12 ? `${y + 1}-01` : `${y}-${pad(mo + 1)}`; };
export const prevMonth = (m: string) => { const y = +m.slice(0, 4), mo = +m.slice(5, 7); return mo === 1 ? `${y - 1}-12` : `${y}-${pad(mo - 1)}`; };
/** Ngày / giờ Việt Nam của một thời điểm. */
export function vnClock(nowIso: string) { const t = Date.parse(nowIso) + VN, d = new Date(t); return { day: isoDay(t), hour: d.getUTCHours() + d.getUTCMinutes() / 60, weekday: d.getUTCDay() }; }

export const monthlyReportDeadline = (period: string) => vnAt(nextMonth(period) + '-02', 10);
