import {deadlineOf, prevMonth, vnClock} from '../../store/domain/reports.ts';

export const creationMonth = (iso:string) => vnClock(iso).day.slice(0,7);
export function stocktakePeriods(now:string) {
  const month = creationMonth(now), previous = prevMonth(month);
  return now < deadlineOf('stocktake', previous) ? [month,previous] : [month];
}
