// Calendar dates and instants are different; never use the browser's local zone implicitly.
import { CAIRO_TZ, cairoToday, zonedToUtc } from '../shared/time';
export { CAIRO_TZ };
export const todayInCairo = (now = new Date()) => cairoToday(now);
const isInstant = (value: string): boolean => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
export function formatInstant(value: string | null | undefined, tz = CAIRO_TZ): string {
  if (!value || !isInstant(value)) return '—';
  try { return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: tz, dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)); }
  catch { return '—'; }
}
export function formatDate(value: string | null | undefined): string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return '—';
  const date = new Date(value + 'T00:00:00.000Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) return '—';
  return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: 'UTC', dateStyle: 'medium' }).format(date);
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

/** عدد الفواتير بالجمع العربي الصح: 1 فاتورة واحدة، 2 فاتورتين، 3-10 فواتير، 11+ فاتورة (Gemini 83). */
export function invoicesText(n: number): string {
  if (n === 1) return 'فاتورة واحدة';
  if (n === 2) return 'فاتورتين';
  if (n >= 3 && n <= 10) return `${n} فواتير`;
  return `${n} فاتورة`;
}

/** نفس الجمع مع الصفة «متأخرة» (فاتورتين متأخرتين). */
export function overdueInvoicesText(n: number): string {
  return n === 2 ? 'فاتورتين متأخرتين' : `${invoicesText(n)} متأخرة`;
}
