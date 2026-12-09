// 0208 — span_id للفترات العابرة لنص الليل: الحالات الوجيعة بس (مش مسار السعادة).
// ١) تعديل الفترة بسطرين: لو أي كتابة فشلت جوه الـbatch، ولا سطر بيتغيّر (rollback كامل).
// ٢) نص فترة (سطر واحد من اتنين): بيظهر بعلامة، وبيتحذف لوحده، والحجز مش بيتمدّد.
// ٣) تعبئة span_id (backfill) منفصلة وidempotent: الملتبس بيفضل NULL، ومابتغيّرش سلوك expandAvailability.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { createCard, n, nextPhone, req, resetFamilies } from './support/families-harness';
import backfillRaw from '../scripts/backfill-teacher-availability-span.sql?raw';
/** نفس ملف الـbackfill اللي بيتشغّل على الداتابيز — بس من غير سطور التعليق (D1 في التست بيرفض جملة بتبدأ بتعليق). */
const backfillSql = backfillRaw.split('\n').filter((l: string) => !l.trim().startsWith('--')).join('\n');

beforeEach(resetFamilies);

let seq = 0;
/** معرّف 26 حرف [0-9A-Z] بنفس شكل ULID — للصفوف اللي بتتحقن مباشرة في التست. */
const id26 = (p: string) => (p + String(++seq).padStart(4, '0') + 'ABCDEFGHJKLMNPQRSTUV').slice(0, 26).toUpperCase();

async function teacher(over: Record<string, unknown> = {}) {
  const r = await req('POST', '/teachers', 'admin', {
    name: 'Fake Teacher', gender: 'male', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 600, ...over,
  });
  if (r.status !== 201) throw new Error(`create teacher ${r.status} ${JSON.stringify(r.json)}`);
  return r.json as { teacher: { id: string; updated_at: string }; availability: any[] };
}
const addSlot = (id: string, b: Record<string, unknown>) => req('POST', `/teachers/${id}/availability`, 'admin', b);
const profile = (id: string) => req('GET', `/teachers/${id}`, 'admin');
const occ = (id: string, from: string, days: number) => req('GET', `/teachers/${id}/availability?from=${from}&days=${days}&client_tz=Africa%2FCairo`, 'admin');
const rows = async (sql: string, ...p: unknown[]) => (await env.DB.prepare(sql).bind(...p).all<any>()).results;
const run = (sql: string, ...p: unknown[]) => env.DB.prepare(sql).bind(...p).run();

describe('0208 — الفترة العابرة لنص الليل كوحدة واحدة', () => {
  it('تعديل سطرين: فشل الكتابة التانية بيرجّع السطرين زي ما كانوا (rollback) ومفيش audit', async () => {
    const t = await teacher();
    expect((await addSlot(t.teacher.id, { weekday: 6, start_local: '22:00', end_local: '02:00' })).status).toBe(201);
    const before = await rows('SELECT id, weekday, start_local, end_local, span_id, updated_at FROM teacher_availability ORDER BY weekday');
    const audits = await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'teacher_availability'");
    // فشل مُحقون جوه نفس الـbatch: أي UPDATE بيحط end_local = 01:00 بيرفض من غير ما يلمس حاجة.
    await run("CREATE TRIGGER span_fail_second BEFORE UPDATE ON teacher_availability WHEN NEW.end_local = '01:00' BEGIN SELECT RAISE(ABORT, 'injected-failure'); END");
    const r = await req('PATCH', `/teachers/${t.teacher.id}/availability/${before[0]!.id}`, 'admin', { start_local: '22:00', end_local: '01:00', expected_updated_at: before[0]!.updated_at });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(await rows('SELECT id, weekday, start_local, end_local, span_id, updated_at FROM teacher_availability ORDER BY weekday')).toEqual(before);
    expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'teacher_availability'")).toBe(audits);
    await run('DROP TRIGGER span_fail_second');
    // ولما الفشل يتشال، نفس التعديل بينجح على السطرين بجملة واحدة.
    const ok = await req('PATCH', `/teachers/${t.teacher.id}/availability/${before[0]!.id}`, 'admin', { start_local: '22:00', end_local: '01:00', expected_updated_at: before[0]!.updated_at });
    expect(ok.status).toBe(200);
    const after = await rows('SELECT weekday, start_local, end_local FROM teacher_availability ORDER BY weekday');
    expect(after.map((x: any) => [x.weekday, x.start_local, x.end_local])).toEqual([[0, '00:00', '01:00'], [6, '22:00', '24:00']]);
  });

  it('تعديل طرف واحد من فترة عابرة بيترفض برسالة الكتالوج، والفترة بتفضل زي ما هي', async () => {
    const t = await teacher();
    expect((await addSlot(t.teacher.id, { weekday: 6, start_local: '22:00', end_local: '02:00' })).status).toBe(201);
    const p = (await profile(t.teacher.id)).json.availability[0];
    const r = await req('PATCH', `/teachers/${t.teacher.id}/availability/${p.id}`, 'admin', { end_local: '01:00', expected_updated_at: p.updated_at });
    expect(r.status).toBe(400);
    expect(r.json.error.reason).toBe('span_partial_edit');
    expect(r.json.error.message).toBe('الفترة دي عابرة لنص الليل، وبتتعدل كلها مع بعض. عدّل البداية والنهاية في نفس الطلب.');
    expect(await rows('SELECT weekday, start_local, end_local FROM teacher_availability ORDER BY weekday'))
      .toEqual([{ weekday: 0, start_local: '00:00', end_local: '02:00' }, { weekday: 6, start_local: '22:00', end_local: '24:00' }]);
  });

  it('نص فترة: بيظهر بعلامة، بيتحذف لوحده، والحجز اللي في فترة تانية مش بيتلمس', async () => {
    const t = await teacher();
    expect((await addSlot(t.teacher.id, { weekday: 3, start_local: '20:00', end_local: '21:00' })).status).toBe(201);
    expect((await addSlot(t.teacher.id, { weekday: 6, start_local: '22:00', end_local: '02:00' })).status).toBe(201);
    // النص التاني من الفترة العابرة بيتشال من برّه الخدمة (حذف مباشر = الحالة اللي التصميم لازم يستحملها).
    await run("UPDATE teacher_availability SET deleted_at = ?1 WHERE weekday = 0 AND end_local = '02:00'", new Date().toISOString());
    const p = await profile(t.teacher.id);
    const half = p.json.availability.find((a: any) => a.weekday === 6);
    expect(half).toMatchObject({ broken: true, overnight: false, start_local: '22:00', end_local: '24:00' });
    expect(half.ids).toHaveLength(1);
    expect(p.json.availability).toHaveLength(2);
    // الحجز: حصة مستقبلية في فترة تانية للمدرس نفسه — لازم تفضل زي ما هي بعد حذف النص.
    const card = await createCard(nextPhone());
    const kid = await req('POST', `/families/${card.family.id}/children`, 'admin', { name: 'Fake Child', birth_year: 2016 });
    expect(kid.status).toBe(201);
    const childId = (await rows('SELECT id FROM children WHERE family_id = ?1 AND deleted_at IS NULL', card.family.id))[0]!.id as string;
    // الحصة جوّه فترة الأربع (20:00–21:00) بالظبط — حصة برّه الإتاحة أصلاً بترفض أي حذف بحق.
    const today = new Date().toISOString().slice(0, 10);
    const slotStart = (await occ(t.teacher.id, today, 14)).json.occurrences.find((o: any) => o.cairo.start === '20:00').starts_at as string;
    const trialAt = new Date(slotStart);
    const trialId = id26('TRL');
    await run("INSERT INTO trials(id, child_id, family_id, teacher_id, starts_at, duration_min, status, created_at, updated_at) VALUES(?1,?2,?3,?4,?5,30,'booked',?6,?6)",
      trialId, childId, card.family.id, t.teacher.id, trialAt.toISOString(), new Date().toISOString());
    const trialBefore = await rows('SELECT * FROM trials WHERE id = ?1', trialId);
    const d = await req('DELETE', `/teachers/${t.teacher.id}/availability/${half.id}`, 'admin', { expected_updated_at: half.updated_at });
    expect(d.status).toBe(200);
    expect(d.json.availability.map((a: any) => a.weekday)).toEqual([3]);
    expect(await rows('SELECT * FROM trials WHERE id = ?1', trialId)).toEqual(trialBefore);
    // الفترة اللي عليها الحجز لسه موجودة، والحذف ماراحش لجدول الحجوزات أصلاً.
    expect((await profile(t.teacher.id)).json.availability.map((a: any) => a.weekday)).toEqual([3]);
  });

  it('expandAvailability بيرجّع نفس الموعد المتصل قبل وبعد ما الفترة تاخد span_id (الـbackfill)', async () => {
    const t = await teacher();
    const at = new Date().toISOString();
    // صفين قديمين بنفس شكل الفترة العابرة، بس من غير span_id (زي ما الـmigration بتسيبهم بالظبط).
    await run("INSERT INTO teacher_availability(id, teacher_id, weekday, start_local, end_local, tz, created_at, updated_at) VALUES(?1,?2,6,'22:00','24:00','Africa/Cairo',?3,?3)", id26('AVL'), t.teacher.id, at);
    await run("INSERT INTO teacher_availability(id, teacher_id, weekday, start_local, end_local, tz, created_at, updated_at) VALUES(?1,?2,0,'00:00','02:00','Africa/Cairo',?3,?3)", id26('AVL'), t.teacher.id, at);
    const before = (await occ(t.teacher.id, '2026-01-03', 7)).json.occurrences;
    expect(before).toHaveLength(1); // موعد واحد متصل في الأسبوع، مش اتنين
    expect(before[0].cairo).toMatchObject({ date: '2026-01-03', start: '22:00', end: '02:00', end_date: '2026-01-04' });
    expect(Date.parse(before[0].ends_at) - Date.parse(before[0].starts_at)).toBe(4 * 60 * 60_000);
    expect((await profile(t.teacher.id)).json.availability[0]).toMatchObject({ span_id: null, broken: false, overnight: false });
    // الـbackfill: جملة منفصلة idempotent — بتوصل الصفين وبس.
    await run(backfillSql);
    await run(backfillSql);
    const p = await profile(t.teacher.id);
    expect(p.json.availability).toHaveLength(1);
    expect(p.json.availability[0]).toMatchObject({ overnight: true, broken: false, start_local: '22:00', end_local: '02:00' });
    expect(p.json.availability[0].ids).toHaveLength(2);
    expect(p.json.availability[0].span_id).toHaveLength(26);
    const after = (await occ(t.teacher.id, '2026-01-03', 7)).json.occurrences;
    expect(after).toEqual(before); // نفس المواعيد بالحرف — span_id مش بيغيّر التوسيع
    expect(await n('SELECT COUNT(*) AS n FROM teacher_availability')).toBe(2);
  });

  it('backfill: الملتبس (نصّين اتنين بيتنافسوا على نفس الصف) بيفضل NULL ومش بيتخمن', async () => {
    const t = await teacher();
    const at = new Date().toISOString();
    const ins = (wd: number, s: string, e: string) => run(
      'INSERT INTO teacher_availability(id, teacher_id, weekday, start_local, end_local, tz, created_at, updated_at) VALUES(?1,?2,?3,?4,?5,\'Africa/Cairo\',?6,?6)',
      id26('AVL'), t.teacher.id, wd, s, e, at);
    await ins(6, '22:00', '24:00'); // النص الأول
    await ins(0, '00:00', '02:00'); // نص محتمل ١
    await ins(0, '00:00', '03:00'); // نص محتمل ٢ — نفس اليوم، مطابقة تانية
    await ins(2, '20:00', '21:00'); // فترة عادية: مش مرشحة
    await run(backfillSql);
    expect(await n('SELECT COUNT(*) AS n FROM teacher_availability WHERE span_id IS NOT NULL')).toBe(0);
    expect(await n('SELECT COUNT(*) AS n FROM teacher_availability WHERE span_id IS NULL')).toBe(4);
    // ولو اتشال المنافس، نفس الجملة بتوصل الصفين — من غير أي إعداد إضافي.
    await run("UPDATE teacher_availability SET deleted_at = ?1 WHERE start_local = '00:00' AND end_local = '03:00'", at);
    await run(backfillSql);
    expect(await n('SELECT COUNT(DISTINCT span_id) AS n FROM teacher_availability WHERE span_id IS NOT NULL')).toBe(1);
    expect(await n('SELECT COUNT(*) AS n FROM teacher_availability WHERE span_id IS NOT NULL')).toBe(2);
  });
});
