// مواعيد متكررة (وقت محلي + منطقة IANA) — فحص التضارب والاحتواء على **كل فترات التوقيت الصيفي** في السنة الجاية.
// مصر وأمريكا بيغيروا التوقيت في تواريخ مختلفة (CLAUDE.md §٧ قاعدة ٤)، فجدولين مش متضاربين النهارده ممكن يتضاربوا
// بعد شهر. بدل ما نحوّل كل تاريخ في السنة (آلاف التحويلات — حد الـ CPU)، بنلاقي «الفترات» اللي الـ offsets فيها ثابتة
// لكل المناطق مع بعض، ونفحص كل فترة مرة واحدة بدقايق الأسبوع بتوقيت UTC (0..10079).
// التواريخ المحددة (الحصص المتولدة، التجارب) بتتفحص لكل تاريخ لوحده في مكان تاني — ده للمتكرر بس.
import { offsetMinutes } from './time';

export const WEEK_MIN = 7 * 1440;
const DAY_MS = 86_400_000;

export interface Recurring {
  /** للتقرير (مثلًا schedule id أو slot id). */
  ref: string;
  weekday: number;
  /** 'HH:MM' (والنهاية ممكن تبقى '24:00' في الإتاحة). */
  start: string;
  minutes: number;
  tz: string;
}

const hm = (t: string) => {
  const [h, m] = t.split(':').map(Number) as [number, number];
  return h * 60 + m;
};

/** إتاحة (من–لحد) ← Recurring. */
export const fromRange = (ref: string, weekday: number, start: string, end: string, tz: string): Recurring => ({
  ref, weekday, start, minutes: hm(end) - hm(start), tz,
});

/**
 * مجموعات الـ offsets المختلفة لكل المناطق دي من `from` لمدة `days` (الافتراضي سنة + أسبوع).
 * عينات أسبوعية لكل منطقة + بحث ثنائي لحد الساعة عند كل تغيير ← كل فترة بيتاخد منها نقطة.
 */
export function offsetRegimes(zones: readonly string[], from: Date, days = 371): Record<string, number>[] {
  const uniq = [...new Set(zones)];
  const t0 = from.getTime();
  const points = new Set<number>([t0]);
  for (const tz of uniq) {
    let prevT = t0;
    let prevO = offsetMinutes(prevT, tz);
    for (let t = t0 + 7 * DAY_MS; t <= t0 + (days + 7) * DAY_MS; t += 7 * DAY_MS) {
      const o = offsetMinutes(t, tz);
      if (o !== prevO) {
        let lo = prevT;
        let hi = t;
        while (hi - lo > 3_600_000) {
          const mid = Math.floor((lo + hi) / 2);
          if (offsetMinutes(mid, tz) === prevO) lo = mid;
          else hi = mid;
        }
        points.add(hi + 3_600_000);
      }
      prevT = t;
      prevO = o;
    }
  }
  const seen = new Map<string, Record<string, number>>();
  for (const p of points) {
    const v: Record<string, number> = {};
    for (const tz of uniq) v[tz] = offsetMinutes(p, tz);
    seen.set(JSON.stringify(v), v);
  }
  return [...seen.values()];
}

/** بداية الموعد بدقايق الأسبوع UTC (0..10079) في فترة offsets معينة. */
export function weekStartUtc(r: Recurring, offsets: Record<string, number>): number {
  const local = r.weekday * 1440 + hm(r.start);
  return (((local - offsets[r.tz]!) % WEEK_MIN) + WEEK_MIN) % WEEK_MIN;
}

/** تقاطع [s1, s1+l1) و [s2, s2+l2) على دايرة الأسبوع. */
function overlapsOnWeek(s1: number, l1: number, s2: number, l2: number): boolean {
  for (const k of [-WEEK_MIN, 0, WEEK_MIN]) if (s1 < s2 + k + l2 && s2 + k < s1 + l1) return true;
  return false;
}

/** أزواج (جديد، موجود) بتتقاطع في أي فترة من السنة. */
export function recurringConflicts(items: readonly Recurring[], existing: readonly Recurring[], regimes: readonly Record<string, number>[]) {
  const out: { item: string; with: string }[] = [];
  for (const a of items) {
    for (const b of existing) {
      if (regimes.some((o) => overlapsOnWeek(weekStartUtc(a, o), a.minutes, weekStartUtc(b, o), b.minutes))) out.push({ item: a.ref, with: b.ref });
    }
  }
  return out;
}

/** تداخل جوه نفس المجموعة (حصتين في نفس الجدول الجديد). */
export function selfConflicts(items: readonly Recurring[], regimes: readonly Record<string, number>[]) {
  const out: { item: string; with: string }[] = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i]!;
      const b = items[j]!;
      if (regimes.some((o) => overlapsOnWeek(weekStartUtc(a, o), a.minutes, weekStartUtc(b, o), b.minutes))) out.push({ item: a.ref, with: b.ref });
    }
  }
  return out;
}

/**
 * المواعيد اللي **مش** جوه الإتاحة في فترة واحدة على الأقل من السنة. الإتاحة بتتجمع (فترة نص الليل سطرين لازقين)
 * على شريط أسبوعين عشان الموعد اللي بيعدي آخر الأسبوع يتفحص صح.
 */
export function outsideAvailability(items: readonly Recurring[], slots: readonly Recurring[], regimes: readonly Record<string, number>[]): string[] {
  const out = new Set<string>();
  for (const o of regimes) {
    const iv: [number, number][] = [];
    for (const s of slots) {
      const st = weekStartUtc(s, o);
      iv.push([st, st + s.minutes], [st + WEEK_MIN, st + WEEK_MIN + s.minutes]);
    }
    iv.sort((a, b) => a[0] - b[0]);
    const merged: [number, number][] = [];
    for (const x of iv) {
      const last = merged[merged.length - 1];
      if (last && x[0] <= last[1]) last[1] = Math.max(last[1], x[1]);
      else merged.push([...x]);
    }
    for (const it of items) {
      const st = weekStartUtc(it, o);
      if (!merged.some(([a, b]) => a <= st && st + it.minutes <= b)) out.add(it.ref);
    }
  }
  return [...out];
}
