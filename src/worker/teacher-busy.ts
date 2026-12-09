// «المدرس (أو الطفل) مشغول في الفترة دي؟» — واجهة واحدة مشتركة (قرار مهمة ٦، نقطة ٥).
// كل وحدة عندها مواعيد بتشغل المدرس بتسجل مصدر هنا من queries.ts بتاعتها:
//   - التجارب (trials) والحصص الفعلية (lessons — مهمة ٧): SQL على صفوف موجودة.
//   - الجداول المتكررة اللي لسه متولدتش حصص (schedules — مهمة ٧): بتتحسب في الكود لكل تاريخ لوحده + لقطة.
// الحجز (أي وحدة) بيسأل هنا بس — قبل الكتابة (409 واضح)، وتاني جوه نفس الـ batch بـ tx.assert (حجزين متزامنين ← التاني يترفض).
// فحص في الاتجاهين: التجربة بتشوف الحصص والجداول، والحصة بتشوف التجارب — من غير تعديل كود التجارب.
// كل المقارنات بلحظات UTC `[start, end)` (CLAUDE.md §٦ schedules «بعد تحويلهم لنفس التوقيت لكل تاريخ»).
import { ApiError, type ApiErrorReason } from '../contracts/api';
import type { HandlerTx } from '../contracts/module';
import { TRIALS_BUSY } from '../modules/trials/queries';
import { LESSONS_BUSY, SCHEDULES_BUSY, type BusyWho } from '../modules/subscriptions/queries';

export interface BusySource {
  /** اسم المصدر (trials / lessons) — بيتبعت مع `exclude` عشان التعديل ميتصادمش مع نفسه. */
  name: string;
  /**
   * SELECT بيرجع صفوف المصدر اللي بتتقاطع مع [?2, ?3) للمدرس ?1.
   * ?4 = id يتستثنى (أو '') · ?5 = أقدم بداية ممكنة لموعد متقاطع (= ?2 ناقص أطول مدة — عشان الـ index على البداية).
   * الشكل: أعمدة `id, starts_at, ends_at` (ISO UTC). من غير `;`.
   */
  overlapSql: string;
  /** نفس الشكل بس ?1 = الطفل (تداخل مواعيد الطفل نفسه مع أي مدرس). */
  childOverlapSql?: string;
}

/** مصدر محسوب في الكود (مواعيد متكررة) + شرط commit (لقطة) بدل الـ SQL. */
export interface ProjectedSource {
  name: string;
  project(db: D1Database, who: BusyWho, start: Date, end: Date): Promise<{ rows: { id: string; starts_at: string; ends_at: string }[]; guard: { sql: string; params: unknown[] } }>;
}

/** المصادر المسجلة. */
export const BUSY_SOURCES: readonly BusySource[] = [TRIALS_BUSY, LESSONS_BUSY];
export const PROJECTED_SOURCES: readonly ProjectedSource[] = [SCHEDULES_BUSY];

/** أطول موعد ممكن من أي مصدر (دقايق) — حد الـ lookback في ?5. */
export const MAX_BUSY_MINUTES = 24 * 60;

export interface BusyInterval {
  source: string;
  id: string;
  starts_at: string;
  ends_at: string;
}
export type Exclude = { source: string; id: string };

function params(id: string, start: Date, end: Date, excludeId: string) {
  return [id, start.toISOString(), end.toISOString(), excludeId, new Date(start.getTime() - MAX_BUSY_MINUTES * 60_000).toISOString()];
}
const sqlOf = (s: BusySource, who: BusyWho) => ('teacherId' in who ? s.overlapSql : s.childOverlapSql);
const idOf = (who: BusyWho) => ('teacherId' in who ? who.teacherId : who.childId);
/** سبب مستقل لكل مصدر ولكل طرف (D4، ٩ ديسمبر ٢٠٢٦): «البيانات اتغيّرت» مكانش بيقول أي تعارض ولا مع مين. */
function clashCode(s: BusySource, who: BusyWho): ApiErrorReason {
  const teacher = 'teacherId' in who;
  if (s.name === 'trials') return teacher ? 'teacher_trial_clash' : 'child_trial_clash';
  return teacher ? 'teacher_lesson_clash' : 'child_lesson_clash';
}
const reservingCode = (who: BusyWho): ApiErrorReason => ('teacherId' in who ? 'teacher_reservations_changed' : 'child_reservations_changed');

interface Opts {
  exclude?: Exclude;
  /** false = الصفوف الموجودة بس (توليد الحصص نفسه — الجدول هو اللي بيتحول لصفوف). */
  projected?: boolean;
}

async function collect(db: D1Database, who: BusyWho, start: Date, end: Date, o: Opts) {
  const sources = BUSY_SOURCES.filter((s) => sqlOf(s, who));
  const res = await db.batch<{ id: string; starts_at: string; ends_at: string }>(
    sources.map((s) => db.prepare(sqlOf(s, who)!).bind(...params(idOf(who), start, end, o.exclude?.source === s.name ? o.exclude.id : ''))),
  );
  const busy: BusyInterval[] = res.flatMap((r, i) => r.results.map((x) => ({ source: sources[i]!.name, ...x })));
  const guards: { sql: string; params: unknown[] }[] = [];
  if (o.projected !== false) {
    for (const p of PROJECTED_SOURCES) {
      const r = await p.project(db, who, start, end);
      busy.push(...r.rows.map((x) => ({ source: p.name, ...x })));
      guards.push(r.guard);
    }
  }
  return { busy, sources, guards };
}

/** كل المواعيد اللي بتشغل المدرس في [start, end) من كل المصادر. */
export async function busyIntervals(db: D1Database, teacherId: string, start: Date, end: Date, exclude?: Exclude): Promise<BusyInterval[]> {
  return (await collect(db, { teacherId }, start, end, { exclude })).busy;
}

async function assertFree(db: D1Database, tx: Pick<HandlerTx, 'assert'>, who: BusyWho, start: Date, end: Date, o: Opts, label: string) {
  const { busy, sources, guards } = await collect(db, who, start, end, o);
  if (busy.length) throw new ApiError('conflict', `${label} is busy in this period (${[...new Set(busy.map((b) => b.source))].join(', ')})`, 'teacherId' in who ? 'teacher_slot_taken' : 'teacher_unavailable');
  for (const s of sources) {
    tx.assert(`SELECT 1 WHERE NOT EXISTS (${sqlOf(s, who)})`, params(idOf(who), start, end, o.exclude?.source === s.name ? o.exclude.id : ''), clashCode(s, who));
  }
  for (const g of guards) tx.assert(g.sql, g.params, reservingCode(who));
}

/**
 * الفترة فاضية للمدرس؟ قبل الكتابة (409 واضح) + شرط لكل مصدر جوه نفس الـ batch (حجزين متزامنين ← التاني بيترفض كله).
 */
export async function assertTeacherFree(db: D1Database, tx: Pick<HandlerTx, 'assert'>, teacherId: string, start: Date, end: Date, exclude?: Exclude, o: Omit<Opts, 'exclude'> = {}): Promise<void> {
  await assertFree(db, tx, { teacherId }, start, end, { ...o, exclude }, 'teacher');
}

/** الطفل نفسه فاضي (تجاربه وحصصه مع أي مدرس)؟ نفس الفحص قبل وجوه الـ batch. */
export async function assertChildFree(db: D1Database, tx: Pick<HandlerTx, 'assert'>, childId: string, start: Date, end: Date, exclude?: Exclude, o: Omit<Opts, 'exclude'> = {}): Promise<void> {
  await assertFree(db, tx, { childId }, start, end, { ...o, exclude }, 'child');
}

/** للتوليد (L-03): كل المواعيد المشغولة للمدرس أو الطفل في شباك كامل بقراية واحدة (batch) — المقارنة لكل حصة في الذاكرة. */
export async function busyFor(db: D1Database, who: BusyWho, start: Date, end: Date, o: Opts = {}): Promise<BusyInterval[]> {
  return (await collect(db, who, start, end, o)).busy;
}
export async function isFree(db: D1Database, who: BusyWho, start: Date, end: Date, o: Opts = {}): Promise<boolean> {
  return !(await busyFor(db, who, start, end, o)).length;
}
/**
 * شروط الـ commit لنفس الفحص (من غير قراءة تانية للـ projections).
 * H-04: `ignoreIds` = صفوف بتتشال في نفس الـ batch (حصص الاشتراك القديم في التغيير). الشروط بتشتغل قبل كتابات الـ batch،
 * فلازم تستثنيهم هي كمان — والمنادي مسؤول يثبت بـ tx.assert إن دول بالظبط اللي هيتشالوا.
 */
export function assertFreeAtCommit(tx: Pick<HandlerTx, 'assert'>, who: BusyWho, start: Date, end: Date, exclude?: Exclude, ignoreIds?: readonly string[]) {
  for (const s of BUSY_SOURCES) {
    const sql = sqlOf(s, who);
    if (!sql) continue;
    const p = params(idOf(who), start, end, exclude?.source === s.name ? exclude.id : '');
    if (ignoreIds?.length) {
      tx.assert(`SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM (${sql}) WHERE id NOT IN (SELECT value FROM json_each(?6)))`, [...p, JSON.stringify(ignoreIds)], clashCode(s, who));
    } else tx.assert(`SELECT 1 WHERE NOT EXISTS (${sql})`, p, clashCode(s, who));
  }
}
