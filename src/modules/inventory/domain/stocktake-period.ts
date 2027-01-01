import {monthlyReportDeadline, prevMonth, vnClock} from '../../../core/vn-calendar.ts';

export const creationMonth = (iso:string) => vnClock(iso).day.slice(0,7);
export function stocktakePeriods(now:string) {
  const month = creationMonth(now), previous = prevMonth(month);
  return now < monthlyReportDeadline(previous) ? [month,previous] : [month];
}
