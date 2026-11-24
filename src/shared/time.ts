// «اليوم» و«الشهر» دايمًا بتوقيت القاهرة (CLAUDE.md §٥ و§١٢) — الـ Cron بـ UTC.
export const CAIRO_TZ = 'Africa/Cairo';

/** YYYY-MM-DD للحظة دي في منطقة زمنية معينة (الافتراضي القاهرة). */
export function localDate(at: Date, timeZone: string = CAIRO_TZ): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}
