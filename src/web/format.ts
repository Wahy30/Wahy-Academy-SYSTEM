// Calendar dates and instants are different; never use the browser's local zone implicitly.
import { CAIRO_TZ, cairoToday, zonedToUtc } from '../shared/time';
export { CAIRO_TZ };
export const todayInCairo = (now = new Date()) => cairoToday(now);
const isInstant = (value: string): boolean => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
/** fallback: ما يتعرض لما القيمة مش موجودة فعلًا (الافتراضي «غير متاح»)؛ قيمة موجودة ما بتتبدلش أبدًا. */
export function formatInstant(value: string | null | undefined, tz = CAIRO_TZ, fallback = 'غير متاح'): string {
  if (!value || !isInstant(value)) return fallback;
  try {
    // التنسيق الموحد: «3 ديسمبر 2026، 12:49 م» — أرقام لاتينية وفاصلة مش «في»
    const parts = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: tz, day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(new Date(value));
    const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(p => p.type === type)?.value ?? '';
    return part('day') + ' ' + part('month') + ' ' + part('year') + '، ' + part('hour') + ':' + part('minute') + ' ' + part('dayPeriod');
  }
  catch { return fallback; }
}
/** ساعة 12-ساعة بصيغة ص/م من نص «HH:MM»: «09:00» → «9:00 ص». */
export function formatClock12(value: string): string {
  const m = /^(\d{2}):(\d{2})$/.exec(value);
  if (!m) return value;
  const h = Number(m[1]);
  if (h > 23) return value;
  return (h % 12 === 0 ? 12 : h % 12) + ':' + m[2] + (h < 12 ? ' ص' : ' م');
}
/** شهر «2026-12» → «ديسمبر 2026» بأرقام لاتينية؛ القيمة المشهورة بتفضل زي ما هي. */
export function monthText(value: string | null | undefined, fallback = 'غير متاح'): string {
  if (!value || !/^\d{4}-\d{2}$/.test(value)) return fallback;
  try {
    const parts = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: 'UTC', month: 'long', year: 'numeric' }).formatToParts(new Date(value + '-01T00:00:00.000Z'));
    const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(p => p.type === type)?.value ?? '';
    return part('month') + ' ' + part('year');
  }
  catch { return fallback; }
}
export function formatDate(value: string | null | undefined, fallback = 'غير متاح'): string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return fallback;
  const date = new Date(value + 'T00:00:00.000Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) return fallback;
  return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: 'UTC', dateStyle: 'long' }).format(date);
}
export function cairoDateTimeInput(value: string): string {
  if (!isInstant(value)) return '';
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: CAIRO_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(value));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(p => p.type === type)?.value ?? '';
  return part('year') + '-' + part('month') + '-' + part('day') + 'T' + part('hour') + ':' + part('minute');
}
export function cairoInputToUtc(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  try { const instant = zonedToUtc(value.slice(0, 10), value.slice(11), CAIRO_TZ).toISOString(); return cairoDateTimeInput(instant) === value ? instant : null; }
  catch { return null; }
}

export { invoicesText, overdueInvoicesText } from '../shared/arabic';
