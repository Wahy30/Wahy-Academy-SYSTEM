// «اليوم» و«الشهر» دايمًا بتوقيت القاهرة (CLAUDE.md §٥ و§١٢) — الـ Cron بـ UTC.
// + تحويل المواعيد المتكررة (وقت محلي + منطقة IANA) للحظة UTC لكل تاريخ لوحده (CLAUDE.md §٧ قاعدة ٤):
//   مصر وأمريكا بيغيروا التوقيت الصيفي في تواريخ مختلفة، فالفرق بينهم مش ثابت — ممنوع offset ثابت.
export const CAIRO_TZ = 'Africa/Cairo';

/** YYYY-MM-DD للحظة دي في منطقة زمنية معينة (الافتراضي القاهرة). */
export function localDate(at: Date, timeZone: string = CAIRO_TZ): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Cairo calendar date of the supplied instant (no implicit clock read). */
export const cairoToday = (now: Date) => localDate(now, CAIRO_TZ);

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
/** 'HH:MM' من 00:00 لـ 23:59، و'24:00' = نهاية اليوم (لنهاية فترة بس). */
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$|^24:00$/;

export function isIsoDate(v: unknown): v is string {
  if (typeof v !== 'string') return false;
  const m = DATE_RE.exec(v);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!));
  return d.getUTCFullYear() === +m[1]! && d.getUTCMonth() === +m[2]! - 1 && d.getUTCDate() === +m[3]!;
}

/**
 * أقدم تاريخ مقبول في فترة فاتورة (قرار 7 ديسمبر 2026، عيب QA: سنة 1900 كانت بتتقبل وتعدّي).
 * القاعدة واحدة للواجهة (dateProblem) والسيرفر (normalizeDraft) — ممنوع نسخة تانية في شاشة.
 */
export const PERIOD_FLOOR_DATE = '2000-01-01';
export const beforePeriodFloor = (v: string) => isIsoDate(v) && v < PERIOD_FLOOR_DATE;

/** وقت محلي 'HH:MM'. `allowEndOfDay` بيسمح بـ '24:00' (نهاية فترة). */
export function isLocalTime(v: unknown, allowEndOfDay = false): v is string {
  return typeof v === 'string' && TIME_RE.test(v) && (allowEndOfDay || v !== '24:00');
}

const zoneCache = new Map<string, Intl.DateTimeFormat>();
function fmt(timeZone: string): Intl.DateTimeFormat {
  let f = zoneCache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    zoneCache.set(timeZone, f);
  }
  return f;
}

/** منطقة IANA صحيحة؟ (Intl بيرفض الغلط). */
export function isIanaZone(v: unknown): v is string {
  if (typeof v !== 'string' || !v || v.length > 64) return false;
  try {
    fmt(v);
    return true;
  } catch {
    return false;
  }
}

/** الاسم القانوني للمنطقة (aliases زي 'Egypt' أو 'US/Eastern' ← Africa/Cairo / America/New_York). */
export function canonicalZone(timeZone: string): string {
  return fmt(timeZone).resolvedOptions().timeZone;
}

interface Wall { y: number; mo: number; d: number; h: number; mi: number }

function wallAt(ms: number, timeZone: string): Wall {
  const parts = fmt(timeZone).formatToParts(new Date(ms));
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  return { y: get('year'), mo: get('month'), d: get('day'), h: get('hour') % 24, mi: get('minute') };
}

/** فرق المنطقة عن UTC بالدقايق في اللحظة دي (القاهرة شتاءً +120، نيويورك شتاءً -300). */
export function offsetMinutes(ms: number, timeZone: string): number {
  const w = wallAt(ms, timeZone);
  return Math.round((Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi) - Math.floor(ms / 60_000) * 60_000) / 60_000);
}

function parseDate(date: string): [number, number, number] {
  if (!isIsoDate(date)) throw new RangeError(`invalid date "${date}"`);
  const m = DATE_RE.exec(date)!;
  return [+m[1]!, +m[2]!, +m[3]!];
}

/**
 * التاريخ المحلي + الوقت المحلي في المنطقة دي ← لحظة UTC.
 * حوالين تغيير التوقيت (نفس سلوك Temporal `disambiguation: 'compatible'`):
 * - وقت مش موجود (الساعة اللي بتتنط في الصيفي، مثلًا ٠٠:٣٠ القاهرة يوم بداية الصيفي) ← بيتأخر بطول الفجوة.
 * - وقت متكرر (الساعة اللي بتتعاد في الشتوي) ← أول مرة (الـ offset الأقدم).
 */
export function zonedToUtc(date: string, time: string, timeZone: string): Date {
  const [y, mo, d] = parseDate(date);
  if (!isLocalTime(time, true)) throw new RangeError(`invalid time "${time}"`);
  const [h, mi] = time.split(':').map(Number) as [number, number];
  const guess = Date.UTC(y, mo - 1, d, h, mi); // '24:00' ← Date.UTC بيعديها لليوم اللي بعده لوحده
  const before = offsetMinutes(guess - 86_400_000, timeZone);
  const after = offsetMinutes(guess + 86_400_000, timeZone);
  const valid = [...new Set([before, after])]
    .map((o) => guess - o * 60_000)
    .filter((t) => offsetMinutes(t, timeZone) * 60_000 === guess - t)
    .sort((a, b) => a - b);
  // متكرر ← الأقدم · موجود مرة واحدة ← هو · فجوة ← بالـ offset اللي قبل التغيير (بيطلع بعد الفجوة).
  return new Date(valid.length ? valid[0]! : guess - before * 60_000);
}

export interface LocalView {
  tz: string;
  date: string;
  /** 0 = الحد … 6 = السبت (زي Date.getDay). */
  weekday: number;
  time: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** اللحظة دي بالوقت المحلي لمنطقة معينة. */
export function utcToZoned(at: Date, timeZone: string): LocalView {
  const w = wallAt(at.getTime(), timeZone);
  return {
    tz: timeZone,
    date: `${w.y}-${pad(w.mo)}-${pad(w.d)}`,
    weekday: new Date(Date.UTC(w.y, w.mo - 1, w.d)).getUTCDay(),
    time: `${pad(w.h)}:${pad(w.mi)}`,
  };
}

/** يوم الأسبوع لتاريخ (0 = الحد). */
export function weekdayOf(date: string): number {
  const [y, mo, d] = parseDate(date);
  return new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
}

/** التاريخ + n يوم (تقويم، من غير توقيت). */
export function addDays(date: string, n: number): string {
  const [y, mo, d] = parseDate(date);
  const t = new Date(Date.UTC(y, mo - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}
