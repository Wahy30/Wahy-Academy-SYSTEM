// فحص تعارض المواعيد في فورم الاشتراك (٩ ديسمبر ٢٠٢٦، قرار المالك): نفس الفحص اللي بيحصل وقت الحفظ
// (`src/worker/teacher-busy.ts`) بس **قبل** الحفظ، عشان الموظف يشوف التعارض وهو بيكتب مش بعد ما يدوس تأكيد
// ويلاقي ٤٠٩. السطر اللي كان تحت الجدول الأسبوعي كان بيدّعي الفحص ده وهو مش موجود.
//
// مفيش منطق فحص تاني هنا — ده تجميع لنفس القطع اللي الحفظ والتوليد بيستخدموها:
//   • المتكرر: `recurringConflicts` (src/shared/recurring.ts) على جداول المدرس والطفل من `reservingRecurring`
//     — نفس المصدر اللي `SCHEDULES_BUSY` بيستخدمه، وبنفس حساب فترات التوقيت الصيفي على مدار سنة.
//   • المؤرخ (حصص متولدة وتجارب): `busyFor` من teacher-busy بنفس المصادر ومن غير الجداول (اتفحصت فوق).
// النتيجة **تحذير مش منع**: الحفظ لسه هو اللي بيرفض، والفحص ده بيرفع اليد اللي بتكتب قبلها.
import { addDays, cairoToday, canonicalZone, CAIRO_TZ, isIanaZone, isIsoDate, weekdayOf, zonedToUtc } from '../../shared/time';
import { offsetRegimes, recurringConflicts, type Recurring } from '../../shared/recurring';
import { busyFor } from '../../worker/teacher-busy';
import { getPackage, reservingRecurring } from './queries';
import { fail, schedulesInput, type Ctx } from './booking';

/** أفق الفحص للمواعيد المؤرخة (حصص متولدة وتجارب) — الجداول المتكررة بتتفحص على مدار سنة كاملة. */
export const CLASH_HORIZON_DAYS = 56;

export type ClashSide = 'teacher' | 'child' | 'both';
export interface ClashRow {
  /** ترتيب الموعد في الفورم (0-based) — الواجهة بتربط التحذير بالسطر اللي الموظف كتبه. */
  slot: number;
  weekday: number;
  start_local: string;
  side: ClashSide;
  /** المصدر اللي اشتكى: schedules / lessons / trials. */
  source: string;
  /** أول تاريخ اتأكد فيه التعارض (للمواعيد المؤرخة)؛ null لما التعارض متكرر كل أسبوع. */
  date: string | null;
}

function text(v: unknown, field: string): string {
  if (typeof v !== 'string' || !v) fail(`${field} required`);
  return v as string;
}
function jsonParam(v: unknown): unknown {
  if (typeof v !== 'string' || !v) fail('schedules must be a JSON list of { weekday, start_local }');
  try {
    return JSON.parse(v as string);
  } catch {
    return fail('schedules must be a JSON list of { weekday, start_local }');
  }
}

interface Hit {
  source: string;
  date: string | null;
}

/**
 * التعارضات بين المواعيد المقترحة ومواعيد المدرس/الطفل. فاضي = مفيش تعارض معروف.
 * `?schedules` = JSON لليستة المواعيد، و`?end_date` اختياري (نهاية غير شاملة زي العمود).
 */
export async function bookingClash(ctx: Ctx, q: Record<string, string | undefined>): Promise<{ clashes: ClashRow[] }> {
  const pkg = await getPackage(ctx.db, text(q.package_id, 'package_id'));
  if (!pkg) fail('package_id not found');
  const teacherId = text(q.teacher_id, 'teacher_id');
  const childId = text(q.child_id, 'child_id');
  const tz = isIanaZone(q.tz) ? canonicalZone(q.tz) : CAIRO_TZ;
  const startDate = isIsoDate(q.start_date) ? q.start_date : cairoToday(ctx.now);
  const endDate = isIsoDate(q.end_date) ? q.end_date : null;
  const slots = schedulesInput(jsonParam(q.schedules), pkg!.lessons_per_week);
  if (!slots.length) return { clashes: [] };
  const minutes = pkg!.lesson_minutes;

  const items: Recurring[] = slots.map((s, i) => ({ ref: `new:${i}`, weekday: s.weekday, start: s.start_local, minutes, tz }));
  const teacherHits = new Map<number, Hit>();
  const childHits = new Map<number, Hit>();
  /** أول تعارض بس لكل موعد وطرف: المتكرر أقوى من تاريخ واحد، فمش بنستبدله بتاريخ. */
  const put = (map: Map<number, Hit>, i: number, hit: Hit) => {
    if (!map.has(i)) map.set(i, hit);
  };

  // (١) المتكرر: جداول المدرس والطفل — كل أسبوع، على مدار السنة (فترات التوقيت الصيفي).
  const [teacherRec, childRec] = await Promise.all([reservingRecurring(ctx.db, { teacherId }), reservingRecurring(ctx.db, { childId })]);
  const regimes = offsetRegimes([tz, ...teacherRec.items.map((i) => i.tz), ...childRec.items.map((i) => i.tz)], ctx.now);
  for (const hit of recurringConflicts(items, teacherRec.items, regimes)) {
    const i = Number(hit.item.slice('new:'.length));
    if (Number.isInteger(i)) put(teacherHits, i, { source: 'schedules', date: null });
  }
  for (const hit of recurringConflicts(items, childRec.items, regimes)) {
    const i = Number(hit.item.slice('new:'.length));
    if (Number.isInteger(i)) put(childHits, i, { source: 'schedules', date: null });
  }

  // (٢) المؤرخ: حصص متولدة وتجارب جوه الأفق (من غير الجداول — اتفحصت في الخطوة اللي فوق).
  const today = cairoToday(ctx.now);
  const from = startDate > today ? startDate : today;
  const lastAllowed = endDate ? addDays(endDate, -1) : null;
  let to = addDays(from, CLASH_HORIZON_DAYS);
  if (lastAllowed && lastAllowed < to) to = lastAllowed;
  if (from <= to) {
    const winStart = zonedToUtc(from, '00:00', tz);
    const winEnd = new Date(zonedToUtc(addDays(to, 1), '00:00', tz).getTime() + 60 * 60_000);
    const [teacherBusy, childBusy] = await Promise.all([
      busyFor(ctx.db, { teacherId }, winStart, winEnd, { projected: false }),
      busyFor(ctx.db, { childId }, winStart, winEnd, { projected: false }),
    ]);
    const hitAt = (rows: readonly { source: string; starts_at: string; ends_at: string }[], a: number, b: number) =>
      rows.find((r) => Date.parse(r.starts_at) < b && a < Date.parse(r.ends_at));
    for (let d = from; d <= to; d = addDays(d, 1)) {
      for (let i = 0; i < slots.length; i++) {
        const s = slots[i]!;
        if (weekdayOf(d) !== s.weekday) continue;
        const a = zonedToUtc(d, s.start_local, tz).getTime();
        const b = a + minutes * 60_000;
        const t = hitAt(teacherBusy, a, b);
        const c = hitAt(childBusy, a, b);
        if (t) put(teacherHits, i, { source: t.source, date: d });
        if (c) put(childHits, i, { source: c.source, date: d });
      }
    }
  }

  const clashes: ClashRow[] = [];
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i]!;
    const t = teacherHits.get(i);
    const c = childHits.get(i);
    if (!t && !c) continue;
    const side: ClashSide = t && c ? 'both' : t ? 'teacher' : 'child';
    const pick = t ?? c!;
    clashes.push({ slot: i, weekday: s.weekday, start_local: s.start_local, side, source: pick.source, date: pick.date });
  }
  return { clashes };
}
