// «المدرس مشغول في الفترة دي؟» — واجهة واحدة مشتركة (قرار مهمة ٦، نقطة ٥).
// كل وحدة عندها مواعيد بتشغل المدرس (التجارب دلوقتي، الحصص في مهمة ٧) بتسجل مصدر هنا من queries.ts بتاعتها.
// الحجز (أي وحدة) بيسأل هنا بس — قبل الكتابة، وتاني جوه نفس الـ batch بـ tx.assert. مصدر جديد = سطر في BUSY_SOURCES
// من غير ما كود التجارب يتغير. مهمة ٧: الحصص تضيف مصدرها، وحجز الحصة نفسه يسأل هنا (فحص في الاتجاهين).
// كل المقارنات بلحظات UTC (مش يوم ووقت محلي) — CLAUDE.md §٦ schedules «بعد تحويلهم لنفس التوقيت لكل تاريخ».
import { ApiError } from '../contracts/api';
import type { HandlerTx } from '../contracts/module';
import { TRIALS_BUSY } from '../modules/trials/queries';

export interface BusySource {
  /** اسم المصدر (trials / lessons) — بيتبعت مع `exclude` عشان التعديل ميتصادمش مع نفسه. */
  name: string;
  /**
   * SELECT بيرجع صفوف المصدر اللي بتتقاطع مع [?2, ?3) للمدرس ?1.
   * ?4 = id يتستثنى (أو '') · ?5 = أقدم بداية ممكنة لموعد متقاطع (= ?2 ناقص أطول مدة — عشان الـ index على البداية).
   * الشكل: أعمدة `id, starts_at, ends_at` (ISO UTC). من غير `;`.
   */
  overlapSql: string;
}

/** المصادر المسجلة. TODO(task 7): `LESSONS_BUSY` من subscriptions/queries.ts. */
export const BUSY_SOURCES: readonly BusySource[] = [TRIALS_BUSY];

/** أطول موعد ممكن من أي مصدر (دقايق) — حد الـ lookback في ?5. */
export const MAX_BUSY_MINUTES = 24 * 60;

export interface BusyInterval {
  source: string;
  id: string;
  starts_at: string;
  ends_at: string;
}

function params(teacherId: string, start: Date, end: Date, excludeId: string) {
  return [teacherId, start.toISOString(), end.toISOString(), excludeId, new Date(start.getTime() - MAX_BUSY_MINUTES * 60_000).toISOString()];
}

/** كل المواعيد اللي بتشغل المدرس في [start, end) من كل المصادر. */
export async function busyIntervals(db: D1Database, teacherId: string, start: Date, end: Date, exclude?: { source: string; id: string }): Promise<BusyInterval[]> {
  const res = await db.batch<{ id: string; starts_at: string; ends_at: string }>(
    BUSY_SOURCES.map((s) => db.prepare(s.overlapSql).bind(...params(teacherId, start, end, exclude?.source === s.name ? exclude.id : ''))),
  );
  return res.flatMap((r, i) => r.results.map((x) => ({ source: BUSY_SOURCES[i]!.name, ...x })));
}

/**
 * الفترة فاضية للمدرس؟ قبل الكتابة (409 واضح) + شرط لكل مصدر جوه نفس الـ batch (حجزين متزامنين ← التاني بيترفض كله).
 */
export async function assertTeacherFree(db: D1Database, tx: Pick<HandlerTx, 'assert'>, teacherId: string, start: Date, end: Date, exclude?: { source: string; id: string }): Promise<void> {
  const busy = await busyIntervals(db, teacherId, start, end, exclude);
  if (busy.length) throw new ApiError('conflict', `teacher is busy in this period (${busy.map((b) => b.source).join(', ')})`);
  for (const s of BUSY_SOURCES) {
    tx.assert(`SELECT 1 WHERE NOT EXISTS (${s.overlapSql})`, params(teacherId, start, end, exclude?.source === s.name ? exclude.id : ''));
  }
}
