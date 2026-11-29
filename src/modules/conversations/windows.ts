// «مستني رد» بوقت الشغل (بتوقيت القاهرة صراحة — CLAUDE.md §٥). دالة نقية.
import { addDays, CAIRO_TZ, localDate, zonedToUtc } from '../../shared/time';

const hh = (h: number) => String(h).padStart(2, '0') + ':00';

/** دقايق الشغل بين لحظتين (ساعات الشغل [start, end) كل يوم بتوقيت القاهرة). حد ٣١ يوم. */
export function workingMinutesBetween(from: Date, to: Date, startHour: number, endHour: number): number {
  if (!(to > from) || endHour <= startHour) return 0;
  let total = 0;
  let day = localDate(from, CAIRO_TZ);
  const last = localDate(to, CAIRO_TZ);
  for (let i = 0; i < 32 && day <= last; i++, day = addDays(day, 1)) {
    const open = zonedToUtc(day, hh(startHour), CAIRO_TZ).getTime();
    const close = endHour >= 24 ? zonedToUtc(addDays(day, 1), '00:00', CAIRO_TZ).getTime() : zonedToUtc(day, hh(endHour), CAIRO_TZ).getTime();
    const a = Math.max(open, from.getTime()), b = Math.min(close, to.getTime());
    if (b > a) total += (b - a) / 60000;
  }
  return Math.floor(total);
}
