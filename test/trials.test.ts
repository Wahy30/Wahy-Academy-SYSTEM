// مهمة ٦ — trials + نواة tasks: معايير التمام (TASKS.md) + قرارات المراجعة. بيانات وهمية بس.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, CAIRO_TZ, localDate, utcToZoned, zonedToUtc } from '../src/shared/time';
import { handleScheduled, CRON_EVERY_5_MIN } from '../src/worker/cron';
import { runOutbox } from '../src/worker/outbox';
import { computeStage } from '../src/modules/pipeline/queries';
import { createCard, frt, n, req, resetFamilies } from './support/families-harness';

beforeEach(resetFamilies);

const NY = 'America/New_York';
const DAY = addDays(localDate(new Date()), 14); // تاريخ جاي بتوقيت القاهرة
const at = (time: string, date = DAY) => zonedToUtc(date, time, CAIRO_TZ).toISOString();
const flush = () => runOutbox(env, frt, new Date());
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
async function retryTrialEvent(name: string, trialId: string) {
  const ev = await env.DB.prepare('SELECT status, attempts, next_attempt_at FROM events WHERE name = ?1 AND payload_json LIKE ?2').bind(name, `%${trialId}%`).first<{status:string;attempts:number;next_attempt_at:string|null}>();
  expect(ev).toMatchObject({status:'failed',attempts:1,next_attempt_at:expect.any(String)});
  await runOutbox(env, frt, new Date(ev!.next_attempt_at!));
}

async function teacher(over: Record<string, unknown> = {}, fullDay = false) {
  const r = await req('POST', '/teachers', 'admin', {
    name: 'Fake Teacher', gender: 'female', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 600, user_id: 'u_teacher', ...over,
  });
  if (r.status !== 201) throw new Error(`teacher ${r.status} ${JSON.stringify(r.json)}`);
  const id = r.json.teacher.id as string;
  // ١٨:٠٠–٢٢:٠٠ القاهرة كل يوم
  for (let wd = 0; wd < 7; wd++) {
    const s = await req('POST', `/teachers/${id}/availability`, 'admin', fullDay ? { weekday: wd, start_local: '00:00', end_local: '24:00' } : { weekday: wd, start_local: '18:00', end_local: '22:00' });
    if (s.status !== 201) throw new Error(`slot ${s.status}`);
  }
  return id;
}

async function family(phone: string, over: Record<string, unknown> = {}) {
  const c = await createCard(phone, { timezone: NY, ...over });
  const ch = await req('POST', `/families/${c.family.id}/children`, 'admin', { name: 'Fake Child' });
  if (ch.status !== 201) throw new Error(`child ${ch.status} ${JSON.stringify(ch.json)}`);
  const childId = (ch.json.children as any[])[0].id as string;
  return { familyId: c.family.id, childId };
}

async function book(childId: string, teacherId: string, startsAt: string, duration = 30, role: any = 'sales', envOverride?: any) {
  return req('POST', '/trials', role, { child_id: childId, teacher_id: teacherId, starts_at: startsAt, duration_min: duration }, envOverride);
}
async function booked(childId: string, teacherId: string, startsAt: string, duration = 30) {
  const r = await book(childId, teacherId, startsAt, duration);
  if (r.status !== 201) throw new Error(`book ${r.status} ${JSON.stringify(r.json)}`);
  await flush();
  return r.json.trial as { id: string; updated_at: string; [k: string]: any };
}
const trialRow = (id: string) => env.DB.prepare('SELECT * FROM trials WHERE id = ?1').bind(id).first<any>();
const stageOf = async (familyId: string) => (await req('GET', `/pipeline/families/${familyId}/history`, 'admin')).json.current.stage_key;
const tasksOf = (familyId: string) =>
  env.DB.prepare('SELECT type_key, dedupe_key, status, due_at, assignee_id, title FROM tasks WHERE family_id = ?1 ORDER BY dedupe_key').bind(familyId).all<any>().then((r) => r.results);
/** التجربة بدأت (تيست بس): نحرك الميعاد لورا عشان الحضور يتسجل. */
const moveToPast = (id: string, minutesAgo = 10) =>
  env.DB.prepare('UPDATE trials SET starts_at = ?2 WHERE id = ?1').bind(id, new Date(Date.now() - minutesAgo * 60_000 - 1).toISOString().replace(/\.\d{3}Z$/, '.000Z')).run();
const fresh = async (id: string) => (await req('GET', `/trials/${id}`, 'admin')).json.trial;

/** زي raceDb بس بيستنى أول batch بعد ما يتحضّر SQL فيه `marker` (مثلًا إدخال مهمة جوه handler معين). */
const raceDbOn = (marker: string, before: string) => {
  const real = env.DB;
  const proxy = Object.create(real) as D1Database;
  let armed = false;
  let fired = false;
  proxy.prepare = (sql: string) => {
    if (sql.includes(marker)) armed = true;
    return real.prepare(sql);
  };
  proxy.batch = async (stmts) => {
    if (armed && !fired) {
      fired = true;
      await real.prepare(before).run();
    }
    return real.batch(stmts);
  };
  return proxy;
};

const raceDb = (before: string | (() => Promise<unknown>)) => {
  const real = env.DB;
  const proxy = Object.create(real) as D1Database;
  proxy.prepare = real.prepare.bind(real);
  let fired = false;
  proxy.batch = async (stmts) => {
    if (!fired) {
      fired = true;
      if (typeof before === 'string') await real.prepare(before).run();
      else await before();
    }
    return real.batch(stmts);
  };
  return proxy;
};

describe('الحجز من الأوقات المتاحة بتوقيتين', () => {
  it('الأوقات الفاضية بتوقيت مصر + العميل، والحجز من واحدة منها بيشيلها من القائمة', async () => {
    const t = await teacher();
    const f = await family('+12125550801');
    const r = await req('GET', `/trials/slots?teacher_id=${t}&from=${DAY}&days=1&duration_min=30&family_id=${f.familyId}`, 'sales');
    expect(r.status).toBe(200);
    expect(r.json.client_tz).toBe(NY);
    const s = r.json.slots[0];
    expect(s.cairo).toMatchObject({ tz: CAIRO_TZ, date: DAY, start: '18:00', end: '22:00' });
    const ny = utcToZoned(new Date(s.starts_at), NY);
    expect(s.client).toMatchObject({ tz: NY, date: ny.date, start: ny.time });
    expect(s.client.start).not.toBe(s.cairo.start);
    await booked(f.childId, t, at('19:00'));
    const after = (await req('GET', `/trials/slots?teacher_id=${t}&from=${DAY}&days=1&duration_min=30`, 'sales')).json.slots;
    expect(after.map((x: any) => [x.cairo.start, x.cairo.end])).toEqual([['18:00', '19:00'], ['19:30', '22:00']]);
  });

  it('الرد فيه الميعاد بتوقيت مصر والعميل، و starts_at بيتخزن UTC', async () => {
    const t = await teacher();
    const f = await family('+12125550802');
    const tr = await booked(f.childId, t, at('20:00'));
    expect(tr.cairo).toMatchObject({ start: '20:00', end: '20:30' });
    expect(tr.client.tz).toBe(NY);
    expect((await trialRow(tr.id)).starts_at).toBe(at('20:00'));
  });

  it('برّا الإتاحة ← 409 · في الماضي ← 400 · مدة برّا الحد ← 400', async () => {
    const t = await teacher();
    const f = await family('+12125550803');
    expect((await book(f.childId, t, at('21:45'))).status).toBe(409); // بتعدي ٢٢:٠٠
    expect((await book(f.childId, t, at('17:00'))).status).toBe(409);
    expect((await book(f.childId, t, '2020-01-01T18:00:00.000Z')).status).toBe(400);
    expect((await book(f.childId, t, at('19:00'), 5)).status).toBe(400);
    expect((await book(f.childId, t, '2030-01-01T18:00:00Z')).status).toBe(400); // لازم الشكل الثابت
    expect(await n('SELECT COUNT(*) AS n FROM trials')).toBe(0);
  });
});

describe('معيار التمام: مينفعش تتحجز تجربة فوق تجربة تانية لنفس المدرس (والحصص في مهمة ٧)', () => {
  it('تداخل ← 409 · لازقة [start,end) مسموحة · مدرس تاني مسموح · نفس الطفل مع مدرس تاني ← 409', async () => {
    const t1 = await teacher();
    const t2 = await teacher({ user_id: 'u_teacher2', confirm_duplicate: true });
    const a = await family('+12125550811');
    const b = await family('+12125550812');
    await booked(a.childId, t1, at('19:00'), 60);
    expect((await book(b.childId, t1, at('19:30'))).status).toBe(409);
    expect((await book(b.childId, t1, at('18:45'), 30)).status).toBe(409);
    expect((await book(b.childId, t1, at('18:30'), 30)).status).toBe(201); // بتخلص ١٩:٠٠ بالظبط
    expect((await book(b.childId, t1, at('20:00'), 30)).status).toBe(201); // بتبدأ ٢٠:٠٠ بالظبط
    expect((await book(a.childId, t2, at('19:15'))).status).toBe(409); // نفس الطفل في نفس الوقت
    expect((await book(a.childId, t2, at('21:00'))).status).toBe(201);
  });

  it('سباق: حجزين متزامنين على نفس الفترة ← tx.assert بيرفض التاني كله (409) ومفيش تكرار', async () => {
    const t = await teacher();
    const a = await family('+12125550813');
    const b = await family('+12125550814');
    // الحجز التاني «شاف» الفترة فاضية؛ الأول اتعمل commit قبل batch التاني.
    const r = await book(b.childId, t, at('19:00'), 30, 'sales', {
      DB: raceDb(async () => {
        const ok = await book(a.childId, t, at('19:15'));
        expect(ok.status).toBe(201);
      }),
    });
    expect(r.status).toBe(409);
    expect(await n("SELECT COUNT(*) AS n FROM trials WHERE teacher_id = ?1 AND status = 'booked'", t)).toBe(1);
    expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'trials' AND action = 'create' AND json_extract(after_json, '$.teacher_id') = ?1", t)).toBe(1);
    expect(await n("SELECT COUNT(*) AS n FROM events WHERE name = 'trial.booked'")).toBe(1);
  });

  it('المدرس متعطل أو من غير حساب ← 409 · اتعطل/اتفك في نص الطلب ← tx.assert بيرفض (409)', async () => {
    const t = await teacher();
    const f = await family('+12125550815');
    for (const sql of [`UPDATE teachers SET active = 0 WHERE id = '${t}'`, `UPDATE teachers SET user_id = NULL WHERE id = '${t}'`, `UPDATE users SET active = 0 WHERE id = 'u_teacher'`]) {
      expect((await book(f.childId, t, at('19:00'), 30, 'sales', { DB: raceDb(sql) })).status).toBe(409);
      await env.DB.batch([
        env.DB.prepare(`UPDATE teachers SET active = 1, user_id = 'u_teacher' WHERE id = ?1`).bind(t),
        env.DB.prepare(`UPDATE users SET active = 1 WHERE id = 'u_teacher'`),
      ]);
    }
    await env.DB.prepare(`UPDATE teachers SET active = 0 WHERE id = ?1`).bind(t).run();
    expect((await book(f.childId, t, at('19:00'))).status).toBe(409);
    expect(await n('SELECT COUNT(*) AS n FROM trials')).toBe(0);
  });

  it('الكارت اتدمج في نص الطلب ← family_closed (409) ومفيش تجربة', async () => {
    const t = await teacher();
    const f = await family('+12125550816');
    const other = await createCard('+12125550817');
    const r = await book(f.childId, t, at('19:00'), 30, 'sales', {
      DB: raceDb(`UPDATE families SET merged_into_id = '${other.family.id}', deleted_at = '${new Date().toISOString()}' WHERE id = '${f.familyId}'`),
    });
    expect(r.status).toBe(409);
    expect(await n('SELECT COUNT(*) AS n FROM trials')).toBe(0);
  });

  it('M-01: تجربة اتنقلت لفترة تانية في نفس اللحظة (العدد وآخر updated_at زي ما هم) ← اللقطة الدقيقة بترفض التعديل (409)', async () => {
    const { t, tr, slot } = await availSetup();
    // فترة تانية في يوم تاني؛ حذفها لوحده آمن (مفيش عليها تجارب).
    const other = (await req('GET', `/teachers/${t}`, 'admin')).json.availability.find((s: any) => s.weekday !== slot.weekday);
    const moved = new Date(Date.parse(tr.starts_at) + 86400_000 * ((other.weekday - slot.weekday + 7) % 7)).toISOString();
    const r = await req('DELETE', `/teachers/${t}/availability/${other.id}`, 'coordinator', { expected_updated_at: other.updated_at }, {
      DB: raceDb(`UPDATE trials SET starts_at = '${moved}' WHERE id = '${tr.id}'`), // نفس updated_at — البصمة القديمة مكانتش هتلاحظ
    });
    expect(r.status).toBe(409);
    expect((await env.DB.prepare('SELECT deleted_at FROM teacher_availability WHERE id = ?1').bind(other.id).first<any>()).deleted_at).toBeNull();
  });

  it('M-02: تعديلين إتاحة متزامنين (كل واحد لوحده آمن) ← التاني بيترفض (409) والتجربة فضلت جوه الإتاحة', async () => {
    const { t, slot } = await availSetup();
    // تغطية مكررة لنفس الميعاد (زي حالة DST): سطر تاني بيغطي ١٨:٣٠–٢٠:٠٠ في نفس اليوم.
    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO teacher_availability (id, teacher_id, weekday, start_local, end_local, tz, created_at, updated_at) VALUES ('ta_dup', ?1, ?2, '18:30', '20:00', 'Africa/Cairo', ?3, ?3)`,
    ).bind(t, slot.weekday, nowIso).run();
    const r = await req('DELETE', `/teachers/${t}/availability/${slot.id}`, 'coordinator', { expected_updated_at: slot.updated_at }, {
      DB: raceDb(`UPDATE teacher_availability SET deleted_at = '${nowIso}', updated_at = '${nowIso}' WHERE id = 'ta_dup'`),
    });
    expect(r.status).toBe(409);
    expect((await env.DB.prepare('SELECT deleted_at FROM teacher_availability WHERE id = ?1').bind(slot.id).first<any>()).deleted_at).toBeNull();
  });
});

async function availSetup() {
  const t = await teacher();
  const f = await family('+12125550821');
  const tr = await booked(f.childId, t, at('19:00'));
  const wd = utcToZoned(new Date(at('19:00')), CAIRO_TZ).weekday;
  const slot = (await req('GET', `/teachers/${t}`, 'admin')).json.availability.find((s: any) => s.weekday === wd);
  return { t, f, tr, slot };
}

describe('حماية الإتاحة: فترة عليها تجربة محجوزة متتغيرش ولا تتمسح بصمت (شرط مهمة ٥)', () => {
  async function setup() {
    const t = await teacher();
    const f = await family('+12125550821');
    const tr = await booked(f.childId, t, at('19:00'));
    const wd = utcToZoned(new Date(at('19:00')), CAIRO_TZ).weekday;
    const slot = (await req('GET', `/teachers/${t}`, 'admin')).json.availability.find((s: any) => s.weekday === wd);
    return { t, f, tr, slot };
  }

  it('تعديل أو حذف بيطلّع تجربة برّا الإتاحة ← 409 بعدد التجارب · تعديل مبيأثرش مسموح', async () => {
    const { t, slot } = await setup();
    const up = await req('PATCH', `/teachers/${t}/availability/${slot.id}`, 'coordinator', { start_local: '19:15', expected_updated_at: slot.updated_at });
    expect(up.status).toBe(409);
    expect(up.json.error).toMatchObject({ reason: 'teacher_unavailable', counts: { trials: 1 } });
    const del = await req('DELETE', `/teachers/${t}/availability/${slot.id}`, 'coordinator', { expected_updated_at: slot.updated_at });
    expect(del.status).toBe(409);
    expect(del.json.error).toMatchObject({ reason: 'teacher_unavailable', counts: { trials: 1 } });
    const ok = await req('PATCH', `/teachers/${t}/availability/${slot.id}`, 'coordinator', { end_local: '21:00', expected_updated_at: slot.updated_at });
    expect(ok.status).toBe(200);
  });

  it('سباق: تجربة اتحجزت بين فحص تعديل الإتاحة والـ commit ← التعديل بيترفض كله (409)', async () => {
    const t = await teacher();
    const f = await family('+12125550822');
    const wd = utcToZoned(new Date(at('19:00')), CAIRO_TZ).weekday;
    const slot = (await req('GET', `/teachers/${t}`, 'admin')).json.availability.find((s: any) => s.weekday === wd);
    const r = await req('DELETE', `/teachers/${t}/availability/${slot.id}`, 'coordinator', { expected_updated_at: slot.updated_at }, {
      DB: raceDb(async () => expect((await book(f.childId, t, at('19:00'))).status).toBe(201)),
    });
    expect(r.status).toBe(409);
    expect((await env.DB.prepare('SELECT deleted_at FROM teacher_availability WHERE id = ?1').bind(slot.id).first<any>()).deleted_at).toBeNull();
  });

  it('سباق: الإتاحة اتعدلت بين فحص الحجز والـ commit ← الحجز بيترفض كله (409)', async () => {
    const t = await teacher();
    const f = await family('+12125550823');
    const wd = utcToZoned(new Date(at('19:00')), CAIRO_TZ).weekday;
    const slot = (await req('GET', `/teachers/${t}`, 'admin')).json.availability.find((s: any) => s.weekday === wd);
    const r = await book(f.childId, t, at('19:00'), 30, 'sales', {
      DB: raceDb(async () => {
        const x = await req('PATCH', `/teachers/${t}/availability/${slot.id}`, 'coordinator', { start_local: '20:00', expected_updated_at: slot.updated_at });
        expect(x.status).toBe(200);
      }),
    });
    expect(r.status).toBe(409);
    expect(await n('SELECT COUNT(*) AS n FROM trials')).toBe(0);
  });
});

describe('معيار التمام: trial.booked و trial.attended بينقلوا المرحلة صح', () => {
  it('حجز ← trial_booked · حضور ← trial_attended · بسطر في stage_history بفاعل الـ handler', async () => {
    const t = await teacher();
    const f = await family('+12125550831');
    const tr = await booked(f.childId, t, at('19:00'));
    expect(await stageOf(f.familyId)).toBe('trial_booked');
    await moveToPast(tr.id);
    const cur = await fresh(tr.id);
    expect((await req('POST', `/trials/${tr.id}/attendance`, 'coordinator', { status: 'attended', expected_updated_at: cur.updated_at })).status).toBe(200);
    await flush();
    expect(await stageOf(f.familyId)).toBe('trial_attended');
    expect(await n("SELECT COUNT(*) AS n FROM stage_history WHERE family_id = ?1 AND actor LIKE 'handler:pipeline.onTrial%'", f.familyId)).toBe(2);
    expect((await env.DB.prepare('SELECT stage_key FROM families WHERE id = ?1').bind(f.familyId).first<any>()).stage_key).toBe('trial_attended');
  });

  it('مبيرجعش لورا: كارت في offer_sent وأخ حجز ← المرحلة متتغيرش', async () => {
    const t = await teacher();
    const f = await family('+12125550832');
    const h = (await req('GET', `/pipeline/families/${f.familyId}/history`, 'admin')).json.current;
    expect((await req('POST', `/pipeline/families/${f.familyId}/move`, 'admin', { to_stage_key: 'offer_sent', expected_last_history_id: h.last_history_id })).status).toBe(200);
    await booked(f.childId, t, at('19:00'));
    expect(await stageOf(f.familyId)).toBe('offer_sent');
  });

  it('lost ← الحجز بيرجّعه trial_booked · disqualified ← الحجز بيترفض (409)', async () => {
    const t = await teacher();
    const f = await family('+12125550833');
    const g = await family('+12125550834');
    const mv = async (id: string, to: string, reason: string) => {
      const h = (await req('GET', `/pipeline/families/${id}/history`, 'admin')).json.current;
      expect((await req('POST', `/pipeline/families/${id}/move`, 'admin', { to_stage_key: to, reason_key: reason, expected_last_history_id: h.last_history_id })).status).toBe(200);
    };
    await mv(f.familyId, 'lost', 'price');
    await booked(f.childId, t, at('19:00'));
    expect(await stageOf(f.familyId)).toBe('trial_booked');
    await mv(g.familyId, 'disqualified', 'not_a_customer');
    expect((await book(g.childId, t, at('20:00'))).status).toBe(409);
  });

  it('حدث متأخر أو متعاد: الكارت اتقفل lost بعد الحجز ← إعادة الحدث مبتفتحوش (القرار من stage_history)', async () => {
    const t = await teacher();
    const f = await family('+12125550835');
    await booked(f.childId, t, at('19:00'));
    const h = (await req('GET', `/pipeline/families/${f.familyId}/history`, 'admin')).json.current;
    await new Promise((r) => setTimeout(r, 5));
    expect((await req('POST', `/pipeline/families/${f.familyId}/move`, 'admin', { to_stage_key: 'lost', reason_key: 'no_response', expected_last_history_id: h.last_history_id })).status).toBe(200);
    await flush();
    // نعيد trial.booked كأنه اتأخر/اتعاد
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM event_handlers_done WHERE handler = 'pipeline.onTrialBooked'`),
      env.DB.prepare(`UPDATE events SET status = 'pending', attempts = 0, locked_until = NULL WHERE name = 'trial.booked'`),
    ]);
    await flush();
    expect(await stageOf(f.familyId)).toBe('lost');
  });
});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
describe('P1-T04-05 — trial.offerSent advances pipeline through the existing outbox', () => {
  async function attendedOfferFixture() {
    const t = await teacher(), f = await family('+12125550836'), tr = await booked(f.childId, t, at('19:00'));
    await moveToPast(tr.id);
    expect((await req('POST', `/trials/${tr.id}/attendance`, 'coordinator', { status: 'attended', expected_updated_at: (await fresh(tr.id)).updated_at })).status).toBe(200);
    await flush();
    expect(await stageOf(f.familyId)).toBe('trial_attended');
    return { f, tr };
  }
  async function sendOffer(trialId: string) {
    const r = await req('POST', `/trials/${trialId}/offer`, 'sales', { expected_updated_at: (await fresh(trialId)).updated_at });
    expect(r.status).toBe(200);
    expect(r.json.trial.offer_sent_at).toEqual(expect.any(String));
    await flush();
    const ev = await env.DB.prepare("SELECT id, at, status FROM events WHERE name='trial.offerSent' AND json_extract(payload_json,'$.trialId')=?1").bind(trialId).first<{id:string;at:string;status:string}>();
    expect(ev).toMatchObject({status:'done'});
    return ev!;
  }
  const transitionCount = (familyId: string) => n("SELECT COUNT(*) AS n FROM stage_history WHERE family_id=?1 AND actor='handler:pipeline.onTrialOfferSent'", familyId);
  const stageEventCount = (familyId: string) => n("SELECT COUNT(*) AS n FROM events WHERE name='family.stageChanged' AND json_extract(payload_json,'$.familyId')=?1 AND json_extract(payload_json,'$.to')='offer_sent' AND emitted_by='handler:pipeline.onTrialOfferSent'", familyId);
  async function expectCache(familyId: string) {
    const computed = await computeStage(env.DB, familyId);
    const cached = await env.DB.prepare('SELECT stage_key,lost_reason_key,disqualify_reason_key FROM families WHERE id=?1').bind(familyId).first();
    expect(cached).toEqual({stage_key:computed.stage_key,lost_reason_key:computed.lost_reason_key,disqualify_reason_key:computed.disqualify_reason_key});
    expect((await req('GET', '/pipeline/cache-check', 'admin')).json.drift).toEqual([]);
  }
  it('records one audited transition, closes the existing task, and remains idempotent after two forced handler replays', async () => {
    const {f,tr} = await attendedOfferFixture(), before = await computeStage(env.DB, f.familyId);
    const ev = await sendOffer(tr.id);
    const row = await env.DB.prepare("SELECT id,from_stage_key,to_stage_key,prev_id,by_user_id,actor FROM stage_history WHERE family_id=?1 AND actor='handler:pipeline.onTrialOfferSent'").bind(f.familyId).first<{id:string}>();
    expect(row).toMatchObject({from_stage_key:'trial_attended',to_stage_key:'offer_sent',prev_id:before.last_history_id,by_user_id:null,actor:'handler:pipeline.onTrialOfferSent'});
    const auditCount = () => n("SELECT COUNT(*) AS n FROM audit_log WHERE entity='stage_history' AND entity_id=?1 AND action='create' AND actor='handler:pipeline.onTrialOfferSent'", row!.id);
    expect(await stageOf(f.familyId)).toBe('offer_sent');
    expect(await transitionCount(f.familyId)).toBe(1);
    expect(await auditCount()).toBe(1);
    expect(await stageEventCount(f.familyId)).toBe(1);
    expect((await tasksOf(f.familyId)).find(x=>x.type_key==='trial_offer')).toMatchObject({status:'done'});
    await expectCache(f.familyId);
    // Re-submit the real route with its fresh token, then force the same outbox event through the pipeline handler twice.
    expect((await sendOffer(tr.id)).id).toBe(ev.id);
    expect(await n("SELECT COUNT(*) AS n FROM events WHERE name='trial.offerSent' AND json_extract(payload_json,'$.trialId')=?1",tr.id)).toBe(1);
    for (let i=0;i<2;i++) {
      await env.DB.batch([
        env.DB.prepare("DELETE FROM event_handlers_done WHERE event_id=?1 AND handler='pipeline.onTrialOfferSent'").bind(ev.id),
        env.DB.prepare("UPDATE events SET status='pending',attempts=0,locked_until=NULL,next_attempt_at=NULL WHERE id=?1").bind(ev.id),
      ]);
      await flush();
      expect(await n("SELECT COUNT(*) AS n FROM event_handlers_done WHERE event_id=?1 AND handler='pipeline.onTrialOfferSent'",ev.id)).toBe(1);
      expect(await transitionCount(f.familyId)).toBe(1);
      expect(await auditCount()).toBe(1);
      expect(await stageEventCount(f.familyId)).toBe(1);
      expect((await computeStage(env.DB,f.familyId)).last_history_id).toBe(row!.id);
      await expectCache(f.familyId);
    }
  });
  it.each([['offer_sent',null],['subscribed_unpaid',null],['lost','no_response'],['disqualified','not_a_customer']] as const)('does not move a card already at %s', async (stage,reason) => {
    const {f,tr} = await attendedOfferFixture(), initial = await computeStage(env.DB,f.familyId);
    expect((await req('POST', `/pipeline/families/${f.familyId}/move`, 'admin', {to_stage_key:stage,expected_last_history_id:initial.last_history_id,...(reason?{reason_key:reason}:{})})).status).toBe(200);
    await flush();
    const before = await computeStage(env.DB,f.familyId);
    expect(before.stage_key).toBe(stage);
    const history = await n('SELECT COUNT(*) AS n FROM stage_history WHERE family_id=?1',f.familyId);
    const ev = await sendOffer(tr.id);
    // A new offer after a terminal transition must not reopen it, even when the offer event is newer.
    expect(Date.parse(ev.at)).toBeGreaterThanOrEqual(Date.parse(before.since!));
    expect(await computeStage(env.DB,f.familyId)).toEqual(before);
    expect(await n('SELECT COUNT(*) AS n FROM stage_history WHERE family_id=?1',f.familyId)).toBe(history);
    expect(await transitionCount(f.familyId)).toBe(0);
    expect(await stageEventCount(f.familyId)).toBe(0);
    await expectCache(f.familyId);
  });
});

describe('الجروب: الشارة بمرحلتين + المهلة بتطلع مهمة مرة واحدة بس', () => {
  it('link_pending ← join_pending ← joined، والشارة بتختفي لما الأسرة تدخل', async () => {
    const t = await teacher();
    const f = await family('+12125550841');
    const tr = await booked(f.childId, t, at('19:00'));
    expect(tr).toMatchObject({ waiting_group_link: true, group_stage: 'link_pending' });
    expect(Date.parse(tr.group_link_deadline_at) - Date.parse(tr.created_at)).toBe(12 * 3600_000);
    let cur = await fresh(tr.id);
    cur = (await req('POST', `/trials/${tr.id}/group`, 'sales', { group_link_sent: true, expected_updated_at: cur.updated_at })).json.trial;
    expect(cur).toMatchObject({ waiting_group_link: true, group_stage: 'join_pending' });
    cur = (await req('POST', `/trials/${tr.id}/group`, 'sales', { group_joined: true, expected_updated_at: cur.updated_at })).json.trial;
    expect(cur).toMatchObject({ waiting_group_link: false, group_stage: 'joined', group_link_deadline_at: null });
  });

  it('المهلة (١٢ ساعة من الحجز) بتعدي ← الـ Cron بيطلع مهمة واحدة حتى لو اتشغل مرتين · دخل الجروب ← مفيش', async () => {
    const t = await teacher();
    const f = await family('+12125550842');
    const g = await family('+12125550843');
    const tr = await booked(f.childId, t, at('19:00'));
    const tr2 = await booked(g.childId, t, at('20:00'));
    let c2 = await fresh(tr2.id);
    await req('POST', `/trials/${tr2.id}/group`, 'sales', { group_joined: true, expected_updated_at: c2.updated_at });
    const before = new Date(Date.parse(tr.created_at) + 11 * 3600_000);
    await handleScheduled(CRON_EVERY_5_MIN, env, frt, before);
    expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE type_key = 'group_link_timeout'")).toBe(0);
    const after = new Date(Date.parse(tr.created_at) + 12 * 3600_000 + 60_000);
    await handleScheduled(CRON_EVERY_5_MIN, env, frt, after);
    await handleScheduled(CRON_EVERY_5_MIN, env, frt, new Date(after.getTime() + 5 * 60_000));
    const rows = (await tasksOf(f.familyId)).filter((x: any) => x.type_key === 'group_link_timeout');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ dedupe_key: `group_link_timeout:${tr.id}`, status: 'open', assignee_id: 'u_sales' });
    expect((await tasksOf(g.familyId)).filter((x: any) => x.type_key === 'group_link_timeout')).toHaveLength(0);
  });

  it('حجز قبل التجربة بأقل من ١٣ ساعة ← المهلة = ساعة قبل البداية · المهلة عدّت وقت الحجز ← المهمة فورًا من الحدث', async () => {
    const g = await teacher({ user_id: 'u_teacher2' }, true); // متاح طول اليوم
    const f = await family('+12125550844');
    // تجربة بعد ٣٠ دقيقة: «ساعة قبل البداية» عدّت وقت الحجز ← المهمة من حدث الحجز نفسه (من غير الـ Cron).
    const soon = new Date(Math.ceil((Date.now() + 30 * 60_000) / 60_000) * 60_000);
    const tr = await booked(f.childId, g, soon.toISOString(), 15);
    expect(Date.parse(tr.group_link_deadline_at)).toBe(Date.parse(tr.created_at));
    expect((await tasksOf(f.familyId)).filter((x: any) => x.type_key === 'group_link_timeout')).toHaveLength(1);
    // تجربة بعد ١٠ ساعات ← المهلة = ساعة قبل البداية (مش ١٢ ساعة من الحجز)، والـ Cron بيطلعها في معادها.
    const h = await family('+12125550845');
    const later = new Date(Math.ceil((Date.now() + 10 * 3600_000) / 60_000) * 60_000);
    const tr2 = await booked(h.childId, g, later.toISOString(), 15);
    expect(tr2.group_link_deadline_at).toBe(new Date(later.getTime() - 3600_000).toISOString());
    expect((await tasksOf(h.familyId)).filter((x: any) => x.type_key === 'group_link_timeout')).toHaveLength(0);
    await handleScheduled(CRON_EVERY_5_MIN, env, frt, new Date(later.getTime() - 3600_000 + 60_000));
    expect((await tasksOf(h.familyId)).filter((x: any) => x.type_key === 'group_link_timeout')).toHaveLength(1);
  });
});

describe('التذكيرات (٢٤س وساعة) كمهام + الإلغاء لما التجربة تتلغي أو تتأجل أو تخلص', () => {
  it('حجز ← تذكيرين بمعادهم، لمسؤول الكارت، والعنوان من غير بيانات شخصية · إعادة الحدث مبتكررش', async () => {
    const t = await teacher();
    const f = await family('+12125550851');
    const tr = await booked(f.childId, t, at('19:00'));
    const rows = await tasksOf(f.familyId);
    expect(rows.map((r: any) => r.dedupe_key)).toEqual([`trial_reminder_1h:${tr.id}`, `trial_reminder_24h:${tr.id}`]);
    expect(rows[0]).toMatchObject({ type_key: 'trial_reminder', status: 'open', assignee_id: 'u_sales', due_at: new Date(Date.parse(at('19:00')) - 3600_000).toISOString() });
    expect(rows[1].due_at).toBe(new Date(Date.parse(at('19:00')) - 86400_000).toISOString());
    for (const r of rows) expect(r.title).not.toMatch(/Fake/);
    // dedupe: نعيد الحدث كله
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM event_handlers_done WHERE handler = 'tasks.onTrialBooked'`),
      env.DB.prepare(`UPDATE events SET status = 'pending', attempts = 0, locked_until = NULL WHERE name = 'trial.booked'`),
    ]);
    const audits = await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'tasks' AND action = 'create' AND json_extract(after_json, '$.family_id') = ?1", f.familyId);
    await flush();
    expect(await tasksOf(f.familyId)).toHaveLength(2);
    // Low: الإعادة مبتكتبش audit «create» لمهمة متعملتش
    expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'tasks' AND action = 'create' AND json_extract(after_json, '$.family_id') = ?1", f.familyId)).toBe(audits);
  });

  it('M-03: التجربة اتلغت بين قراءة handler الحجز والـ commit ← مفيش تذكيرات، والـ handler بيتعاد على الحالة الحالية', async () => {
    const t = await teacher();
    const f = await family('+12125550852');
    // الحجز نفسه بيشغّل الـ outbox بعد الرد؛ الإلغاء بيحصل أول ما handler المهام يحضّر الإدخال (قبل الـ commit بتاعه).
    const startsAt = at('19:00');
    const r = await book(f.childId, t, startsAt, 30, 'sales', {
      DB: raceDbOn('INSERT INTO tasks', `UPDATE trials SET status = 'cancelled', updated_at = '2099-01-01T00:00:00.000Z' WHERE starts_at = '${startsAt}'`),
    });
    expect(r.status).toBe(201);
    const id = r.json.trial.id;
    await retryTrialEvent('trial.booked', id);
    expect((await trialRow(id)).status).toBe('cancelled');
    expect(await tasksOf(f.familyId)).toEqual([]);
    // أول تشغيلة اترفضت (tx.assert) والإعادة شافت الحالة الحالية (cancelled) وخلصت من غير مهام
    const ev = await env.DB.prepare(`SELECT status, attempts FROM events WHERE name = 'trial.booked' AND payload_json LIKE ?1`).bind(`%${id}%`).first<any>();
    expect(ev).toMatchObject({ status: 'done', attempts: 1 });
  });

  it('تأجيل ← تذكيرات القديمة اتلغت والجديدة اتعملت · القديمة rescheduled · إعادة الحجز مرة واحدة بس', async () => {
    const t = await teacher();
    const f = await family('+12125550852');
    const tr = await booked(f.childId, t, at('19:00'));
    let cur = await fresh(tr.id);
    const r = await req('POST', `/trials/${tr.id}/rebook`, 'sales', { starts_at: at('19:15'), expected_updated_at: cur.updated_at }); // نفس الوقت تقريبًا: القديمة بتفضى
    expect(r.status).toBe(201);
    await flush();
    expect((await trialRow(tr.id)).status).toBe('rescheduled');
    expect(r.json.trial.rescheduled_from_id).toBe(tr.id);
    const rows = await tasksOf(f.familyId);
    expect(rows.filter((x: any) => x.dedupe_key.endsWith(tr.id)).map((x: any) => x.status)).toEqual(['cancelled', 'cancelled']);
    expect(rows.filter((x: any) => x.dedupe_key.endsWith(r.json.trial.id) && x.status === 'open')).toHaveLength(2);
    cur = await fresh(tr.id);
    expect((await req('POST', `/trials/${tr.id}/rebook`, 'sales', { starts_at: at('20:00'), expected_updated_at: cur.updated_at })).status).toBe(409);
  });

  it('إلغاء ← التذكيرات اتلغت والوقت فضي', async () => {
    const t = await teacher();
    const f = await family('+12125550853');
    const tr = await booked(f.childId, t, at('19:00'));
    const cur = await fresh(tr.id);
    expect((await req('POST', `/trials/${tr.id}/cancel`, 'coordinator', { expected_updated_at: cur.updated_at })).status).toBe(200);
    await flush();
    expect((await tasksOf(f.familyId)).every((x: any) => x.status === 'cancelled')).toBe(true);
    const g = await family('+12125550854');
    expect((await book(g.childId, t, at('19:00'))).status).toBe(201);
  });
});

describe('الحضور / عدم الحضور / إعادة الحجز + العرض في نفس اليوم', () => {
  it('قبل ميعاد التجربة ← 409 · حضور ← التذكيرات اتلغت + مهمة عرض آخر يوم التجربة بتوقيت القاهرة', async () => {
    const t = await teacher();
    const f = await family('+12125550861');
    const tr = await booked(f.childId, t, at('19:00'));
    let cur = await fresh(tr.id);
    expect((await req('POST', `/trials/${tr.id}/attendance`, 'coordinator', { status: 'attended', expected_updated_at: cur.updated_at })).status).toBe(409);
    await moveToPast(tr.id, 60 * 30); // اتسجل متأخر (من ٣٠ ساعة)
    cur = await fresh(tr.id);
    expect((await req('POST', `/trials/${tr.id}/attendance`, 'coordinator', { status: 'attended', expected_updated_at: cur.updated_at })).status).toBe(200);
    await flush();
    const rows = await tasksOf(f.familyId);
    expect(rows.filter((x: any) => x.type_key === 'trial_reminder').every((x: any) => x.status === 'cancelled')).toBe(true);
    const offer = rows.find((x: any) => x.type_key === 'trial_offer');
    const day = localDate(new Date((await trialRow(tr.id)).starts_at), CAIRO_TZ);
    expect(offer).toMatchObject({ status: 'open', due_at: zonedToUtc(day, '23:59', CAIRO_TZ).toISOString() });
    expect(Date.parse(offer.due_at)).toBeLessThan(Date.now()); // متأخرة فورًا
  });

  it('عدم حضور ← مهمة إعادة حجز · إعادة الحجز ← القديمة بتفضل no_show والجديدة بتشاور عليها', async () => {
    const t = await teacher();
    const f = await family('+12125550862');
    const tr = await booked(f.childId, t, at('19:00'));
    await moveToPast(tr.id);
    let cur = await fresh(tr.id);
    expect((await req('POST', `/trials/${tr.id}/attendance`, 'sales', { status: 'no_show', expected_updated_at: cur.updated_at })).status).toBe(200);
    await flush();
    expect((await tasksOf(f.familyId)).find((x: any) => x.type_key === 'rebook_trial')).toMatchObject({ status: 'open', dedupe_key: `rebook_trial:${tr.id}` });
    cur = await fresh(tr.id);
    const r = await req('POST', `/trials/${tr.id}/rebook`, 'sales', { starts_at: at('20:00'), expected_updated_at: cur.updated_at });
    expect(r.status).toBe(201);
    expect((await trialRow(tr.id)).status).toBe('no_show');
    expect(r.json.trial).toMatchObject({ status: 'booked', rescheduled_from_id: tr.id });
    await flush();
    // مراجعة PR #7: مهمة إعادة الحجز القديمة اتقفلت done (مش فاضلة مفتوحة)
    expect((await tasksOf(f.familyId)).find((x: any) => x.dedupe_key === `rebook_trial:${tr.id}`)).toMatchObject({ status: 'done' });
  });

  it('مراجعة PR #7: دخل الجروب ← مهمة المهلة done · العرض اتبعت ← مهمة العرض done', async () => {
    const g = await teacher({ user_id: 'u_teacher2' }, true);
    const f = await family('+12125550865');
    const soon = new Date(Math.ceil((Date.now() + 30 * 60_000) / 60_000) * 60_000);
    const tr = await booked(f.childId, g, soon.toISOString(), 15); // المهلة عدّت ← المهمة فورًا
    expect((await tasksOf(f.familyId)).find((x: any) => x.type_key === 'group_link_timeout')).toMatchObject({ status: 'open' });
    let cur = await fresh(tr.id);
    expect((await req('POST', `/trials/${tr.id}/group`, 'sales', { group_joined: true, expected_updated_at: cur.updated_at })).status).toBe(200);
    await flush();
    expect((await tasksOf(f.familyId)).find((x: any) => x.type_key === 'group_link_timeout')).toMatchObject({ status: 'done' });
    await moveToPast(tr.id);
    cur = await fresh(tr.id);
    expect((await req('POST', `/trials/${tr.id}/attendance`, 'sales', { status: 'attended', expected_updated_at: cur.updated_at })).status).toBe(200);
    await flush();
    expect((await tasksOf(f.familyId)).find((x: any) => x.type_key === 'trial_offer')).toMatchObject({ status: 'open' });
    cur = await fresh(tr.id);
    expect((await req('POST', `/trials/${tr.id}/offer`, 'sales', { expected_updated_at: cur.updated_at })).status).toBe(200);
    await flush();
    await flush(); // إعادة التشغيل مبتغيرش حاجة
    expect((await tasksOf(f.familyId)).find((x: any) => x.type_key === 'trial_offer')).toMatchObject({ status: 'done' });
    expect(await n(`SELECT COUNT(*) AS n FROM events WHERE name IN ('trial.groupJoined','trial.offerSent') AND payload_json LIKE '%${tr.id}%'`)).toBe(2);
  });

  it('opt-out ← مفيش مهمة عرض ولا إعادة حجز (متابعة)', async () => {
    const t = await teacher();
    const f = await family('+12125550863');
    const card = (await req('GET', `/families/${f.familyId}`, 'admin')).json.family;
    expect((await req('POST', `/families/${f.familyId}/opt-out`, 'admin', { opt_out: true, expected_updated_at: card.updated_at })).status).toBe(200);
    const a = await booked(f.childId, t, at('19:00'));
    const b = await booked(f.childId, t, at('20:00'));
    for (const [tr, st] of [[a, 'attended'], [b, 'no_show']] as const) {
      await moveToPast(tr.id, st === 'attended' ? 120 : 60);
      const cur = await fresh(tr.id);
      expect((await req('POST', `/trials/${tr.id}/attendance`, 'admin', { status: st, expected_updated_at: cur.updated_at })).status).toBe(200);
    }
    await flush();
    // قرار مراجعة PR #7: opt-out ← مفيش أي مهمة تواصل (تذكير ولا جروب ولا عرض ولا إعادة حجز)
    const soon = new Date(Math.ceil((Date.now() + 30 * 60_000) / 60_000) * 60_000);
    const g = await teacher({ user_id: 'u_teacher2', confirm_duplicate: true }, true);
    await booked(f.childId, g, soon.toISOString(), 15); // مهلة الجروب عدّت وقت الحجز
    await handleScheduled(CRON_EVERY_5_MIN, env, frt, new Date(Date.parse(at('19:00')) - 30 * 60_000));
    expect(await tasksOf(f.familyId)).toEqual([]);
  });

  it('المسؤول: مسؤول الكارت · مش نشط ← المنسّق من settings · مفيش ← طابور دور التنسيق', async () => {
    const t = await teacher();
    const f = await family('+12125550864');
    await env.DB.prepare(`UPDATE users SET active = 0 WHERE id = 'u_sales'`).run();
    await booked(f.childId, t, at('19:00'));
    expect((await tasksOf(f.familyId)).map((x: any) => x.assignee_id)).toEqual(['role:coordinator', 'role:coordinator']);
    await env.DB.prepare(`INSERT INTO settings (id, key, value_json, created_at, updated_at) VALUES ('st_fx', 'tasks.fallback_coordinator_id', '"u_coordinator"', ?1, ?1)`).bind(new Date().toISOString()).run();
    await booked(f.childId, t, at('20:00'));
    expect((await tasksOf(f.familyId)).filter((x: any) => x.assignee_id === 'u_coordinator')).toHaveLength(2);
    // Low: المنسّق في settings لازم يبقى بدور التنسيق فعلًا (حساب مبيعات نشط ← طابور الدور)
    await env.DB.prepare(`UPDATE settings SET value_json = '"u_sales2"' WHERE key = 'tasks.fallback_coordinator_id'`).run();
    await booked(f.childId, t, at('21:00'));
    expect((await tasksOf(f.familyId)).filter((x: any) => x.assignee_id === 'u_sales2')).toHaveLength(0);
    expect((await tasksOf(f.familyId)).filter((x: any) => x.assignee_id === 'role:coordinator')).toHaveLength(4);
  });
});

describe('مراجعة 34e908a: الأحداث بالعكس أو بالتزامن مبتعملش مهمة قديمة', () => {
  const replay = (handler: string, event: string) =>
    env.DB.batch([
      env.DB.prepare(`DELETE FROM event_handlers_done WHERE handler = ?1`).bind(handler),
      env.DB.prepare(`UPDATE events SET status = 'pending', attempts = 0, locked_until = NULL WHERE name = ?1`).bind(event),
    ]);
  const ofType = async (familyId: string, type: string) => (await tasksOf(familyId)).filter((x: any) => x.type_key === type);
  const evOf = (name: string, trialId: string) =>
    env.DB.prepare(`SELECT status, attempts FROM events WHERE name = ?1 AND payload_json LIKE ?2`).bind(name, `%${trialId}%`).first<any>();

  async function attendedTrial(phone: string, status: 'attended' | 'no_show', envOverride?: any, user = 'u_teacher', confirmDuplicate = false) {
    const t = await teacher({ user_id: user, ...(confirmDuplicate ? {confirm_duplicate:true} : {}) });
    const f = await family(phone);
    const tr = await booked(f.childId, t, at('19:00'));
    await moveToPast(tr.id);
    const cur = await fresh(tr.id);
    const r = await req('POST', `/trials/${tr.id}/attendance`, 'sales', { status, expected_updated_at: cur.updated_at }, envOverride?.(tr.id, f, t));
    expect(r.status).toBe(200);
    await flush();
    return { t, f, tr };
  }

  it('(١) العرض اتبعت قبل ما trial.attended يتعالج (بالعكس) أو في نفس اللحظة ← مفيش مهمة عرض', async () => {
    // بالعكس: العرض اتبعت، وبعدين حدث الحضور اتعاد
    const a = await attendedTrial('+12125550901', 'attended');
    let cur = await fresh(a.tr.id);
    expect((await req('POST', `/trials/${a.tr.id}/offer`, 'sales', { expected_updated_at: cur.updated_at })).status).toBe(200);
    await flush();
    await env.DB.prepare(`DELETE FROM tasks WHERE dedupe_key = ?1`).bind(`trial_offer:${a.tr.id}`).run();
    await replay('tasks.onTrialAttended', 'trial.attended');
    await flush();
    expect(await ofType(a.f.familyId, 'trial_offer')).toEqual([]);
    // بالتزامن: offer_sent_at اتسجل بين قراءة الـ handler والـ commit بتاعه
    const b = await attendedTrial('+12125550902', 'attended', (id: string) => ({
      DB: raceDbOn('INSERT INTO tasks', `UPDATE trials SET offer_sent_at = '2026-01-01T00:00:00.000Z' WHERE id = '${id}'`),
    }), 'u_teacher2', true);
    await retryTrialEvent('trial.attended', b.tr.id);
    expect(await ofType(b.f.familyId, 'trial_offer')).toEqual([]);
    expect(await evOf('trial.attended', b.tr.id)).toMatchObject({ status: 'done', attempts: 1 });
  });

  it('(٢) اتحجزت تجربة بديلة قبل ما trial.noShow يتعالج (بالعكس) أو في نفس اللحظة ← مفيش rebook_trial', async () => {
    const a = await attendedTrial('+12125550903', 'no_show');
    const cur = await fresh(a.tr.id);
    expect((await req('POST', `/trials/${a.tr.id}/rebook`, 'sales', { starts_at: at('20:00'), expected_updated_at: cur.updated_at })).status).toBe(201);
    await flush();
    await env.DB.prepare(`DELETE FROM tasks WHERE dedupe_key = ?1`).bind(`rebook_trial:${a.tr.id}`).run();
    await replay('tasks.onTrialNoShow', 'trial.noShow');
    await flush();
    expect(await ofType(a.f.familyId, 'rebook_trial')).toEqual([]);
    const alt = at('21:00');
    const b = await attendedTrial('+12125550904', 'no_show', (id: string, f: any, t: string) => ({
      DB: raceDbOn('INSERT INTO tasks', `INSERT INTO trials (id, child_id, family_id, teacher_id, starts_at, duration_min, status, rescheduled_from_id, created_at, updated_at)
        VALUES ('tr_alt_fx', '${f.childId}', '${f.familyId}', '${t}', '${alt}', 30, 'booked', '${id}', '${new Date().toISOString()}', '${new Date().toISOString()}')`),
    }), 'u_teacher2', true);
    await retryTrialEvent('trial.noShow', b.tr.id);
    expect(await ofType(b.f.familyId, 'rebook_trial')).toEqual([]);
    expect(await evOf('trial.noShow', b.tr.id)).toMatchObject({ status: 'done', attempts: 1 });
  });

  it('(٣) الأسرة دخلت الجروب أو التجربة اتلغت في نفس لحظة مسح المهلة ← مفيش group_link_timeout', async () => {
    const t = await teacher();
    const f = await family('+12125550905');
    const g = await family('+12125550906');
    const tr = await booked(f.childId, t, at('19:00'));
    const tr2 = await booked(g.childId, t, at('20:00'));
    const after = new Date(Date.parse(tr.created_at) + 12 * 3600_000 + 60_000);
    // الاتنين اتقروا في المسح؛ قبل الـ commit: الأولى دخلت الجروب والتانية اتلغت ← الـ batch بيترفض
    await handleScheduled(CRON_EVERY_5_MIN, { ...env, DB: raceDbOn('INSERT INTO tasks',
      `UPDATE trials SET group_joined_at = CASE WHEN id = '${tr.id}' THEN '${after.toISOString()}' ELSE group_joined_at END,
         status = CASE WHEN id = '${tr2.id}' THEN 'cancelled' ELSE status END WHERE id IN ('${tr.id}', '${tr2.id}')`) } as any, frt, after);
    expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE type_key = 'group_link_timeout'")).toBe(0);
    // المسح الجاي بيشوف الحالة الحالية ← برضه مفيش
    await handleScheduled(CRON_EVERY_5_MIN, env, frt, new Date(after.getTime() + 5 * 60_000));
    expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE type_key = 'group_link_timeout'")).toBe(0);
  });
});

describe('تقرير المدرس (trials.report) + IDOR', () => {
  async function attended(phone: string, teacherUser = 'u_teacher', confirmDuplicate = false) {
    const t = await teacher({ user_id: teacherUser, ...(confirmDuplicate ? {confirm_duplicate:true} : {}) });
    const f = await family(phone);
    const tr = await booked(f.childId, t, at('19:00'));
    await moveToPast(tr.id);
    const cur = await fresh(tr.id);
    await req('POST', `/trials/${tr.id}/attendance`, 'admin', { status: 'attended', expected_updated_at: cur.updated_at });
    return { t, f, tr: await fresh(tr.id) };
  }
  const body = (exp: string) => ({ level_key: 'beginner', plan: 'Fake plan', lessons_per_week: 2, expected_updated_at: exp });

  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  it('report plan rejects invalid Unicode and persists only cleaned multiline text',async()=>{
    const own=await attended('+12125550124'),path='/trials/'+own.tr.id+'/report',input=body(own.tr.updated_at);
    for(const plan of ['Fake\uD800','Fake\0Plan','Fake\u0085Plan','\u202e\n\u2069','\u200b\n\u200b']){
      expect((await req('POST',path,'teacher',{...input,plan})).status).toBe(400);
    }
    expect((await trialRow(own.tr.id)).report_submitted_at).toBeNull();
    const plan='  Cafe\u0301\u200b \r\n  مُعَلِّم\u202e  ',clean='Café\nمُعَلِّم';
    expect((await req('POST',path,'teacher',{...input,plan})).status).toBe(200);
    expect((await fresh(own.tr.id)).report.plan).toBe(clean);
    const audit=await env.DB.prepare("SELECT after_json FROM audit_log WHERE entity='trials' AND entity_id=?1 AND action='report'").bind(own.tr.id).first<{after_json:string}>();
    expect(JSON.parse(audit!.after_json).report_plan).toBe(clean);
  });
  it('المدرس بيكتب تقرير تجاربه اللي حضرت بس · تجربة مدرس تاني ← 404 · trial.reportReady مرة واحدة', async () => {
    const mine = await attended('+12125550871');
    const other = await attended('+12125550872', 'u_teacher2', true);
    expect((await req('POST', `/trials/${other.tr.id}/report`, 'teacher', body(other.tr.updated_at))).status).toBe(404);
    expect((await req('GET', `/trials/${other.tr.id}`, 'teacher')).status).toBe(404);
    expect((await req('GET', '/trials', 'teacher')).json.trials.map((x: any) => x.id)).toEqual([mine.tr.id]);
    const r = await req('POST', `/trials/${mine.tr.id}/report`, 'teacher', body(mine.tr.updated_at));
    expect(r.status).toBe(200);
    expect(r.json.trial.report).toMatchObject({ level_key: 'beginner', lessons_per_week: 2 });
    const again = await req('POST', `/trials/${mine.tr.id}/report`, 'teacher', body(r.json.trial.updated_at));
    expect(again.status).toBe(200);
    expect(await n("SELECT COUNT(*) AS n FROM events WHERE name = 'trial.reportReady'")).toBe(1);
    expect(await n("SELECT COUNT(*) AS n FROM events WHERE payload_json LIKE '%Fake plan%'")).toBe(0); // الحمولة معرفات بس
    // المدرس ميقدرش يسجل حضور ولا يحجز
    expect((await req('POST', '/trials', 'teacher', {})).status).toBe(403);
  });

  it('تجربة لسه محجوزة ← 409 · الحساب اتفك في نص الطلب ← 409 ومفيش تقرير', async () => {
    const own = await attended('+12125550875');
    const f = await family('+12125550873');
    const tr = await booked(f.childId, own.t, at('20:00'));
    expect((await req('POST', `/trials/${tr.id}/report`, 'teacher', body((await fresh(tr.id)).updated_at))).status).toBe(409);
    const r2 = await req('POST', `/trials/${own.tr.id}/report`, 'teacher', body(own.tr.updated_at), {
      DB: raceDb(`UPDATE teachers SET user_id = NULL WHERE id = '${own.t}'`),
    });
    expect(r2.status).toBe(409);
    expect((await trialRow(own.tr.id)).report_submitted_at).toBeNull();
  });

  it('مراجعة PR #7: بعد ما العرض يتبعت ← المدرس ميعدلش التقرير (409) · الإدارة تقدر', async () => {
    const own = await attended('+12125550876');
    const r = await req('POST', `/trials/${own.tr.id}/report`, 'teacher', body(own.tr.updated_at));
    expect(r.status).toBe(200);
    const o = await req('POST', `/trials/${own.tr.id}/offer`, 'sales', { expected_updated_at: r.json.trial.updated_at });
    expect(o.status).toBe(200);
    const late = await req('POST', `/trials/${own.tr.id}/report`, 'teacher', { ...body(o.json.trial.updated_at), plan: 'Fake plan 2' });
    expect(late.status).toBe(409);
    const adm = await req('POST', `/trials/${own.tr.id}/report`, 'admin', { ...body(o.json.trial.updated_at), plan: 'Fake plan 3' });
    expect(adm.status).toBe(200);
    expect((await trialRow(own.tr.id)).report_plan).toBe('Fake plan 3');
  });
});

describe('M-04 + الأهلية: /trials/slots', () => {
  it('المدرس بـ family_id ← 403 (ميعرفش الأسرة ولا منطقتها) · client_tz مسموح · الإدارة بـ family_id ← منطقة الكارت', async () => {
    const t = await teacher();
    const f = await family('+12125550885');
    const q = `/trials/slots?teacher_id=${t}&from=${DAY}&days=1&duration_min=30`;
    expect((await req('GET', `${q}&family_id=${f.familyId}`, 'teacher')).status).toBe(403);
    expect((await req('GET', `${q}&family_id=fam_does_not_exist`, 'teacher')).status).toBe(403);
    const tz = await req('GET', `${q}&client_tz=${NY}`, 'teacher');
    expect(tz.status).toBe(200);
    expect(tz.json.client_tz).toBe(NY);
    const adm = await req('GET', `${q}&family_id=${f.familyId}`, 'admin');
    expect(adm.status).toBe(200);
    expect(adm.json.client_tz).toBe(NY);
  });

  it('Low: حساب المدرس المربوط بقى بدور تاني ← مش قابل للحجز (slots فاضية + الحجز 409)', async () => {
    const t = await teacher();
    const f = await family('+12125550886');
    await env.DB.prepare(`UPDATE users SET role = 'sales' WHERE id = 'u_teacher'`).run();
    const s = await req('GET', `/trials/slots?teacher_id=${t}&from=${DAY}&days=1&duration_min=30`, 'admin');
    expect(s.json).toMatchObject({ bookable: false, slots: [] });
    expect((await book(f.childId, t, at('19:00'))).status).toBe(409);
    await env.DB.prepare(`UPDATE users SET role = 'teacher' WHERE id = 'u_teacher'`).run();
  });
});

describe('الصلاحيات (CLAUDE.md §١١)', () => {
  it('التسويق قراءة بس · المبيعات بتحجز لأي كارت (all — قرار المالك) · التنسيق يحجز ويعدّل', async () => {
    const t = await teacher();
    const f = await family('+12125550881', { assignee_id: 'u_sales2' });
    expect((await book(f.childId, t, at('19:00'), 30, 'marketing')).status).toBe(403);
    expect((await req('GET', '/trials', 'marketing')).status).toBe(200);
    expect((await book(f.childId, t, at('19:00'), 30, 'sales')).status).toBe(201);
    expect((await book(f.childId, t, at('20:00'), 30, 'coordinator')).status).toBe(201);
    expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'trials' AND action = 'create' AND json_extract(after_json, '$.teacher_id') = ?1", t)).toBe(2);
  });
});

describe('اسم الطفل في قائمة التجارب (أحمد 1:11 ص)', () => {
  it('الإدارة والتنسيق والمبيعات يشوفوا اسم الطفل · التسويق لأ', async () => {
    const t = await teacher();
    const f = await family('+12125550901');
    await booked(f.childId, t, at('19:00'));
    expect((await req('GET', '/trials', 'admin')).json.trials[0].child_name).toBe('Fake Child');
    expect((await req('GET', '/trials', 'coordinator')).json.trials[0].child_name).toBe('Fake Child');
    expect((await req('GET', '/trials', 'marketing')).json.trials[0].child_name).toBeNull();
  });
});

describe('الدمج والإخفاء للتجارب والمهام', () => {
  it('دمج ← التجارب والمهام بتتنقل للكارت النهائي · إخفاء ← خطة المدرس وعنوان المهمة بيتمسحوا', async () => {
    const t = await teacher();
    const s = await family('+12125550891');
    const target = await createCard('+12125550892');
    const tr = await booked(s.childId, t, at('19:00'));
    await moveToPast(tr.id);
    let cur = await fresh(tr.id);
    await req('POST', `/trials/${tr.id}/attendance`, 'admin', { status: 'attended', expected_updated_at: cur.updated_at });
    cur = await fresh(tr.id);
    expect((await req('POST', `/trials/${tr.id}/report`, 'admin', { level_key: 'beginner', plan: 'Fake plan', lessons_per_week: 2, expected_updated_at: cur.updated_at })).status).toBe(200);
    await flush();
    const src = (await req('GET', `/families/${s.familyId}`, 'admin')).json.family;
    const tgt = (await req('GET', `/families/${target.family.id}`, 'admin')).json.family;
    const m = await req('POST', `/families/${target.family.id}/merge`, 'admin', {
      source_family_id: s.familyId, expected_updated_at: tgt.updated_at, source_expected_updated_at: src.updated_at,
    });
    expect(m.status).toBe(200);
    await flush();
    expect((await trialRow(tr.id)).family_id).toBe(target.family.id);
    expect(await n('SELECT COUNT(*) AS n FROM tasks WHERE family_id = ?1', s.familyId)).toBe(0);
    expect(await n('SELECT COUNT(*) AS n FROM tasks WHERE family_id = ?1', target.family.id)).toBeGreaterThan(0);
    const fin = (await req('GET', `/families/${target.family.id}`, 'admin')).json.family;
    expect((await req('POST', `/families/${target.family.id}/anonymize`, 'admin', { reason: 'erasure_request', expected_updated_at: fin.updated_at })).status).toBe(200);
    await flush();
    expect((await trialRow(tr.id)).report_plan).toBe('[REDACTED]');
    expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE family_id = ?1 AND title <> '[REDACTED]'", target.family.id)).toBe(0);
    // M-05: الإخفاء بيلغي المهام المفتوحة، وحدث متأخر مبيعملش مهمة جديدة (من غير فشل)، والـ trigger بيرفض الإدخال المباشر
    expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE family_id = ?1 AND status = 'open'", target.family.id)).toBe(0);
    const before = await n('SELECT COUNT(*) AS n FROM tasks WHERE family_id = ?1', target.family.id);
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM event_handlers_done WHERE handler = 'tasks.onTrialAttended'`),
      env.DB.prepare(`UPDATE events SET status = 'pending', attempts = 0, locked_until = NULL WHERE name = 'trial.attended'`),
    ]);
    await env.DB.prepare(`DELETE FROM tasks WHERE dedupe_key = ?1`).bind(`trial_offer:${tr.id}`).run();
    await flush();
    expect(await n('SELECT COUNT(*) AS n FROM tasks WHERE family_id = ?1', target.family.id)).toBe(before - 1);
    expect(await n("SELECT COUNT(*) AS n FROM events WHERE name = 'trial.attended' AND status <> 'done'")).toBe(0);
    expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity_id = ?1 AND (after_json LIKE '%Fake plan%' OR before_json LIKE '%Fake plan%')", tr.id)).toBe(0);
    expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity_id = ?1 AND action = 'report'", tr.id)).toBe(1);
  });
});
