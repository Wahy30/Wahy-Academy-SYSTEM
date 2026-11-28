// مهمة ٣ — معايير التمام (TASKS.md «٣. families»). بيانات وهمية بس.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { cardInput, createCard, future, n, past, req, resetFamilies } from './support/families-harness';

beforeEach(resetFamilies);

describe('نفس الرقم بأي شكل ميعملش كارتين', () => {
  it('+1 (212)… و 1212… و 212.… ← كارت واحد بس، والباقي conflict', async () => {
    await createCard('+1 (212) 555-0100');
    for (const p of ['1212-555-0100', '212.555.0100', '0012125550100']) {
      const r = await req('POST', '/families', 'admin', cardInput(p));
      expect(r.status).toBe(409);
    }
    expect(await n('SELECT COUNT(*) AS n FROM families')).toBe(1);
    expect(await n("SELECT COUNT(*) AS n FROM family_contacts WHERE phone_e164 = '+12125550100'")).toBe(1);
  });

  it('طلبين في نفس اللحظة بنفس الرقم ← واحد بس بينجح', async () => {
    const [a, b] = await Promise.all([
      req('POST', '/families', 'admin', cardInput('+12125550101')),
      req('POST', '/families', 'admin', cardInput('12125550101')),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    expect(await n('SELECT COUNT(*) AS n FROM families')).toBe(1);
  });

  it('نفس الرقم متكرر في نفس الطلب، أو إضافته لكارت تاني ← مرفوض', async () => {
    const r = await req('POST', '/families', 'admin', cardInput('+12125550102', { contacts: [{ phone: '+12125550102' }, { phone: '1 212 555 0102' }] }));
    expect(r.status).toBe(400);
    await createCard('+12125550103');
    const other = await createCard('+12125550104');
    const add = await req('POST', `/families/${other.family.id}/contacts`, 'admin', { phone: '(212) 555-0103', relation: 'father' });
    expect(add.status).toBe(409);
  });

  it('البحث بالرقم بأي شكل بيلاقي الكارت', async () => {
    const c = await createCard('+12125550105');
    const r = await req('GET', `/families/lookup?phone=${encodeURIComponent('(212) 555-0105')}`, 'admin');
    expect(r.json).toMatchObject({ exists: true, family_id: c.family.id, phone_e164: '+12125550105' });
  });
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  it('lookup distinguishes a raw query plus from a percent-encoded international prefix', async () => {
    const us=await createCard('+12125550105'),gb=await createCard('+447700900001');
    const local=await req('GET','/families/lookup?phone=+12125550105','admin');
    expect(local).toMatchObject({status:200,json:{exists:true,family_id:us.family.id,phone_e164:'+12125550105'}});
    // Form-style query decoding turns raw + into a space; do not guess a non-NANP country.
    expect(await req('GET','/families/lookup?phone=+447700900001','admin')).toMatchObject({status:400,json:{error:{code:'validation',message:'write the number with its country code'}}});
    expect(await req('GET','/families/lookup?phone=%2B447700900001','admin')).toMatchObject({status:200,json:{exists:true,family_id:gb.family.id,phone_e164:'+447700900001'}});
    expect(await req('GET','/families/lookup?phone='+encodeURIComponent('+４４７７００９００００１'),'admin')).toMatchObject({status:200,json:{exists:true,family_id:gb.family.id,phone_e164:'+447700900001'}});
    expect(await n('SELECT COUNT(*) AS n FROM families')).toBe(2);
  });
});

describe('مفيش كارت من غير مصدر + خطوة جاية بتاريخها + مسؤول', () => {
  it.each([
    ['source_key', { source_key: undefined }],
    ['source_key غلط', { source_key: 'tiktok' }],
    ['next_step', { next_step: '' }],
    ['next_step_at', { next_step_at: undefined }],
    ['next_step_at مش تاريخ', { next_step_at: 'tomorrow' }],
    ['next_step_at في الماضي (أكتر من ساعة)', { next_step_at: new Date(Date.now() - 2 * 3600_000).toISOString() }],
    ['assignee_id', { assignee_id: undefined }],
    ['assignee_id مش موظف', { assignee_id: 'u_teacher' }],
    ['رقم', { contacts: [] }],
  ])('ناقص %s ← 400 ومفيش أي كتابة', async (_l, over) => {
    const r = await req('POST', '/families', 'admin', cardInput('+12125550110', over));
    expect(r.status).toBe(400);
    expect(await n('SELECT COUNT(*) AS n FROM families')).toBe(0);
    expect(await n('SELECT COUNT(*) AS n FROM family_contacts')).toBe(0);
  });

  it('الـ DB نفسها بترفض كارت من غيرهم (حتى لو حد عدّى الـ service)', async () => {
    await expect(
      env.DB.prepare(
        `INSERT INTO families (id, source_key, next_step, next_step_at, assignee_id, created_at, updated_at) VALUES ('x', 'whatsapp_ad', NULL, 'x', 'u_sales', 'x', 'x')`,
      ).run(),
    ).rejects.toThrow(/NOT NULL/);
  });

  it('سماح ساعة في الماضي (فرق ساعات الأجهزة) مقبول، والتعديل لتاريخ قديم مرفوض', async () => {
    const c = await createCard('+12125550112', { next_step_at: new Date(Date.now() - 30 * 60_000).toISOString() });
    const r = await req('PATCH', `/families/${c.family.id}`, 'admin', { next_step_at: past(), expected_updated_at: c.family.updated_at });
    expect(r.status).toBe(400);
  });

  it('مينفعش تفضّي الخطوة الجاية بالتعديل', async () => {
    const c = await createCard('+12125550111');
    const r = await req('PATCH', `/families/${c.family.id}`, 'admin', { next_step: ' ', expected_updated_at: c.family.updated_at });
    expect(r.status).toBe(400);
  });
});

describe('المنطقة الزمنية والسوق', () => {
  it('رقم +1 ← timezone افتراضي auto، والموظف يغيرها manual ويرجعها auto', async () => {
    const c = await createCard('+13105550120');
    expect(c.family).toMatchObject({ timezone: 'America/Los_Angeles', timezone_source: 'auto', country: 'US', out_of_market: false });
    const m = await req('PATCH', `/families/${c.family.id}`, 'admin', { timezone: 'America/Denver', expected_updated_at: c.family.updated_at });
    expect(m.status).toBe(200);
    expect(m.json.family).toMatchObject({ timezone: 'America/Denver', timezone_source: 'manual' });
    const a = await req('PATCH', `/families/${c.family.id}`, 'admin', { timezone_source: 'auto', expected_updated_at: m.json.family.updated_at });
    expect(a.json.family).toMatchObject({ timezone: 'America/Los_Angeles', timezone_source: 'auto' });
    const bad = await req('PATCH', `/families/${c.family.id}`, 'admin', { timezone: 'Mars/Base', expected_updated_at: a.json.family.updated_at });
    expect(bad.status).toBe(400);
  });

  it('area code مالوش منطقة واحدة ← timezone فاضي (الموظف يحدد) وauto', async () => {
    const c = await createCard('+18505550121');
    expect(c.family).toMatchObject({ timezone: null, timezone_source: 'auto', out_of_market: false });
  });

  it('رقم برّا السوق ← out_of_market', async () => {
    expect((await createCard('+201000000122')).family.out_of_market).toBe(true);
    expect((await createCard('+14165550122')).family.out_of_market).toBe(true);
  });
});

describe('دمج كارتين', () => {
  async function twoCards() {
    const t = await createCard('+12125550130', { parent_name: 'Fake Target', email: null });
    const s = await createCard('+12125550131', { parent_name: 'Fake Source', email: 'fake.source@example.test' });
    await req('POST', `/families/${s.family.id}/children`, 'admin', { name: 'Fake Child A', age: 8, level_key: 'beginner' });
    await req('POST', `/families/${s.family.id}/qualification`, 'admin', { question_key: 'goal', answer: 'tajweed' });
    await req('POST', `/families/${t.family.id}/qualification`, 'admin', { question_key: 'goal', answer: 'memorization' });
    await req('POST', `/families/${s.family.id}/qualification`, 'admin', { question_key: 'preferred_times', answer: 'evenings' });
    await req('POST', `/families/${s.family.id}/objections`, 'admin', { objection_key: 'price' });
    const tt = await req('GET', `/families/${t.family.id}`, 'admin');
    const ss = await req('GET', `/families/${s.family.id}`, 'admin');
    return { t: tt.json, s: ss.json };
  }

  it('بينقل الأطفال والأرقام والسجلات، ويقفل الكارت التاني، ويتسجل في audit + حدث', async () => {
    const { t, s } = await twoCards();
    const r = await req('POST', `/families/${t.family.id}/merge`, 'admin', {
      source_family_id: s.family.id, expected_updated_at: t.family.updated_at, source_expected_updated_at: s.family.updated_at,
    });
    expect(r.status).toBe(200);
    expect(r.json.children.map((c: any) => c.name)).toEqual(['Fake Child A']);
    expect(r.json.contacts).toHaveLength(2);
    expect(r.json.contacts.filter((c: any) => c.is_primary)).toHaveLength(1);
    expect(r.json.objections).toHaveLength(1);
    // السؤال المتجاوب في الاتنين ← إجابة target بتفضل
    const answers = Object.fromEntries(r.json.qualification_answers.map((a: any) => [a.question_key, a.answer]));
    expect(answers).toEqual({ goal: 'memorization', preferred_times: 'evenings' });
    // الحقول الفاضية اتملت من source
    expect(r.json.family.email).toBe('fake.source@example.test');

    const src = await env.DB.prepare('SELECT deleted_at, merged_into_id FROM families WHERE id = ?1').bind(s.family.id).first<any>();
    expect(src.merged_into_id).toBe(t.family.id);
    expect(src.deleted_at).not.toBeNull();
    expect((await req('GET', `/families/${s.family.id}`, 'admin')).status).toBe(404);
    // الرقم القديم بيوصل للكارت الجديد
    expect((await req('GET', `/families/lookup?phone=12125550131`, 'admin')).json.family_id).toBe(t.family.id);

    expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'families' AND entity_id = ?1 AND action = 'merge'", t.family.id)).toBe(1);
    expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'families' AND entity_id = ?1 AND action = 'merge_children'", t.family.id)).toBe(1);
    const ev = await env.DB.prepare("SELECT payload_json FROM events WHERE name = 'family.merged'").first<{ payload_json: string }>();
    expect(JSON.parse(ev!.payload_json)).toEqual({ targetFamilyId: t.family.id, sourceFamilyId: s.family.id });
  });

  it('أول لمسة إعلان بعد الدمج = الأقدم بين الكارتين', async () => {
    const pm = await req('POST', '/preapproved-messages', 'admin', { message_text: 'Salam, I want a trial', campaign_id: 'c_fake', ad_id: 'ad_fake' });
    const s = await createCard('+12125550132', { preapproved_id: pm.json.message.id });
    const t = await createCard('+12125550133', { preapproved_id: pm.json.message.id });
    await env.DB.prepare("UPDATE ads_attribution SET clicked_at = '2026-01-01T00:00:00.000Z' WHERE family_id = ?1").bind(s.family.id).run();
    const r = await req('POST', `/families/${t.family.id}/merge`, 'admin', {
      source_family_id: s.family.id, expected_updated_at: t.family.updated_at, source_expected_updated_at: s.family.updated_at,
    });
    expect(r.status).toBe(200);
    const touches = r.json.attribution.map((a: any) => [a.clicked_at, a.touch]);
    expect(touches).toEqual([['2026-01-01T00:00:00.000Z', 'first'], [expect.any(String), 'subsequent']]);
  });

  it('لو أي كارت اتغير بعد ما اتحمّل ← conflict ومفيش أي حاجة اتنقلت ولا اتسجلت', async () => {
    const { t, s } = await twoCards();
    const auditBefore = await n('SELECT COUNT(*) AS n FROM audit_log');
    const eventsBefore = await n('SELECT COUNT(*) AS n FROM events');
    await req('PATCH', `/families/${s.family.id}`, 'admin', { next_step: 'changed meanwhile', expected_updated_at: s.family.updated_at });
    const auditMid = await n('SELECT COUNT(*) AS n FROM audit_log');
    const r = await req('POST', `/families/${t.family.id}/merge`, 'admin', {
      source_family_id: s.family.id, expected_updated_at: t.family.updated_at, source_expected_updated_at: s.family.updated_at,
    });
    expect(r.status).toBe(409);
    expect(await n('SELECT COUNT(*) AS n FROM children WHERE family_id = ?1', s.family.id)).toBe(1);
    expect(await n('SELECT COUNT(*) AS n FROM families WHERE deleted_at IS NULL')).toBe(2);
    expect(await n('SELECT COUNT(*) AS n FROM audit_log')).toBe(auditMid);
    expect(auditMid).toBeGreaterThan(auditBefore);
    expect(await n("SELECT COUNT(*) AS n FROM events WHERE name = 'family.merged'")).toBe(0);
    expect(await n('SELECT COUNT(*) AS n FROM events')).toBe(eventsBefore + 1);
  });

  it('الدمج للإدارة بس', async () => {
    const { t, s } = await twoCards();
    const body = { source_family_id: s.family.id, expected_updated_at: t.family.updated_at, source_expected_updated_at: s.family.updated_at };
    for (const role of ['sales', 'marketing', 'coordinator', 'teacher'] as const) {
      expect((await req('POST', `/families/${t.family.id}/merge`, role, body)).status).toBe(403);
    }
    expect((await req('POST', `/families/${t.family.id}/merge`, 'owner', body)).status).toBe(200);
  });
});

describe('قائمة «عملاء ضايعين»', () => {
  it('الخطوة الجاية عدّت أو المسؤول اتعطل ← في القائمة؛ المقفول وopt-out لأ؛ المبيعات تشوف بتوعها بس', async () => {
    // الخطوة الجاية بتعدي مع الوقت (الـ API مبيقبلش تاريخ قديم) ← بنحاكي مرور الوقت في الـ DB.
    const expire = (id: string) => env.DB.prepare('UPDATE families SET next_step_at = ?2 WHERE id = ?1').bind(id, past()).run();
    const ok = await createCard('+12125550140');
    const overdue = await createCard('+12125550141');
    const other = await createCard('+12125550142', { assignee_id: 'u_sales2' });
    const inactive = await createCard('+12125550143', { assignee_id: 'u_sales2' });
    const opted = await createCard('+12125550144');
    await req('POST', `/families/${opted.family.id}/opt-out`, 'admin', { opt_out: true, expected_updated_at: opted.family.updated_at });
    const closed = await createCard('+12125550145');
    for (const c of [overdue, other, opted, closed]) await expire(c.family.id);
    await env.DB.prepare("UPDATE users SET active = 0 WHERE id = 'u_sales2'").run();
    await env.DB.prepare("UPDATE families SET stage_key = 'lost' WHERE id = ?1").bind(closed.family.id).run();

    const all = await req('GET', '/families/lost', 'admin');
    const got = Object.fromEntries(all.json.families.map((f: any) => [f.id, f.lost_reason]));
    expect(got).toEqual({
      [overdue.family.id]: 'next_step_overdue',
      [other.family.id]: 'assignee_inactive',
      [inactive.family.id]: 'assignee_inactive',
    });
    expect(got[ok.family.id]).toBeUndefined();
    const mine = await req('GET', '/families/lost', 'sales');
    expect(mine.json.families.map((f: any) => f.id)).toEqual([overdue.family.id]);
  });
});

describe('opt-out', () => {
  it('بيتسجل بتاريخه + audit + حدث، ومبيمسحش بيانات', async () => {
    const c = await createCard('+12125550150');
    const r = await req('POST', `/families/${c.family.id}/opt-out`, 'sales', { opt_out: true, expected_updated_at: c.family.updated_at });
    expect(r.status).toBe(200);
    expect(r.json.family).toMatchObject({ contact_opt_out: true, parent_name: 'Fake Parent' });
    expect(r.json.family.contact_opt_out_at).not.toBeNull();
    expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity_id = ?1 AND action = 'opt_out'", c.family.id)).toBe(1);
    const ev = await env.DB.prepare("SELECT payload_json FROM events WHERE name = 'family.updated' ORDER BY at DESC LIMIT 1").first<{ payload_json: string }>();
    expect(JSON.parse(ev!.payload_json)).toEqual({ familyId: c.family.id, fields: ['contact_opt_out'] });
  });
});

describe('قاعدة الـ race: WHERE updated_at = ? و conflict', () => {
  it('تعديل بنسخة قديمة ← 409 ومفيش audit ولا حدث', async () => {
    const c = await createCard('+12125550160');
    const first = await req('PATCH', `/families/${c.family.id}`, 'admin', { next_step: 'step A', expected_updated_at: c.family.updated_at });
    expect(first.status).toBe(200);
    const audits = await n('SELECT COUNT(*) AS n FROM audit_log WHERE entity_id = ?1', c.family.id);
    const events = await n('SELECT COUNT(*) AS n FROM events');
    const second = await req('PATCH', `/families/${c.family.id}`, 'admin', { next_step: 'step B', expected_updated_at: c.family.updated_at });
    expect(second.status).toBe(409);
    expect(await n('SELECT COUNT(*) AS n FROM audit_log WHERE entity_id = ?1', c.family.id)).toBe(audits);
    expect(await n('SELECT COUNT(*) AS n FROM events')).toBe(events);
    expect((await req('GET', `/families/${c.family.id}`, 'admin')).json.family.next_step).toBe('step A');
  });

  it('تعديلين في نفس اللحظة بنفس النسخة ← واحد بس بينجح', async () => {
    const c = await createCard('+12125550161');
    const rs = await Promise.all(
      ['x', 'y', 'z'].map((s) => req('PATCH', `/families/${c.family.id}`, 'admin', { next_step: s, expected_updated_at: c.family.updated_at })),
    );
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect(await n("SELECT COUNT(*) AS n FROM events WHERE name = 'family.updated'")).toBe(1);
  });

  it('من غير expected_updated_at ← 400', async () => {
    const c = await createCard('+12125550162');
    expect((await req('PATCH', `/families/${c.family.id}`, 'admin', { next_step: 'x' })).status).toBe(400);
  });
});

describe('الصلاحيات (الفلترة في الـ query + شيل الأرقام من الرد)', () => {
  it('التسويق بيقرا من غير أرقام ومبيكتبش؛ المدرس مبيشوفش؛ المبيعات بتوعها بس', async () => {
    const mine = await createCard('+12125550170');
    const theirs = await createCard('+12125550171', { assignee_id: 'u_sales2' });
    const mk = await req('GET', `/families/${mine.family.id}`, 'marketing');
    expect(mk.status).toBe(200);
    expect(mk.json.contacts[0]).not.toHaveProperty('phone_e164');
    expect(JSON.stringify(mk.json)).not.toContain('555017');
    expect((await req('GET', '/families/lookup?phone=12125550170', 'marketing')).status).toBe(403);
    expect((await req('POST', '/families', 'marketing', cardInput('+12125550172'))).status).toBe(403);
    expect((await req('GET', `/families/${mine.family.id}`, 'teacher')).status).toBe(403);
    expect((await req('GET', `/families/${theirs.family.id}`, 'sales')).status).toBe(404);
    expect((await req('GET', `/families/${mine.family.id}`, 'sales')).json.contacts[0].phone_e164).toBe('+12125550170');
    const list = await req('GET', '/families', 'sales');
    expect(list.json.families.map((f: any) => f.id)).toEqual([mine.family.id]);
  });

  it('المبيعات تسند لنفسها بس', async () => {
    expect((await req('POST', '/families', 'sales', cardInput('+12125550173', { assignee_id: 'u_sales2' }))).status).toBe(400);
    expect((await req('POST', '/families', 'sales', cardInput('+12125550174'))).status).toBe(201);
  });
});

describe('الأطفال والتأهيل والاعتراضات والترشيحات', () => {
  it('طفل بسن مسجل بتاريخه، وتعديله بـ optimistic check', async () => {
    const c = await createCard('+12125550180');
    const r = await req('POST', `/families/${c.family.id}/children`, 'sales', { name: 'Fake Kid', age: 7, goal_key: 'tajweed', teacher_gender_pref: 'female' });
    expect(r.status).toBe(201);
    const kid = r.json.children[0];
    expect(kid).toMatchObject({ age_at: 7, goal_key: 'tajweed' });
    expect(kid.age_recorded_at).not.toBeNull();
    expect((await req('POST', `/families/${c.family.id}/children`, 'sales', { name: 'X', level_key: 'genius' })).status).toBe(400);
    const u = await req('PATCH', `/families/${c.family.id}/children/${kid.id}`, 'sales', { level_key: 'advanced', expected_updated_at: kid.updated_at });
    expect(u.json.children[0].level_key).toBe('advanced');
    expect((await req('PATCH', `/families/${c.family.id}/children/${kid.id}`, 'sales', { level_key: 'beginner', expected_updated_at: kid.updated_at })).status).toBe(409);
  });

  it('إجابة واحدة سارية لكل سؤال، واعتراضات بمفاتيح ثابتة', async () => {
    const c = await createCard('+12125550181');
    await req('POST', `/families/${c.family.id}/qualification`, 'sales', { question_key: 'child_age', answer: '7' });
    const r = await req('POST', `/families/${c.family.id}/qualification`, 'sales', { question_key: 'child_age', answer: '8' });
    expect(r.json.qualification_answers).toEqual([expect.objectContaining({ question_key: 'child_age', answer: '8' })]);
    expect((await req('POST', `/families/${c.family.id}/qualification`, 'sales', { question_key: 'favorite_color', answer: 'x' })).status).toBe(400);
    expect((await req('POST', `/families/${c.family.id}/objections`, 'sales', { objection_key: 'price', note: 'fake note' })).status).toBe(201);
    expect((await req('POST', `/families/${c.family.id}/objections`, 'sales', { objection_key: 'السعر' })).status).toBe(400);
  });

  it('ترشيح: مرة واحدة لكل أسرة، مش لنفسها، والمكافأة بتتعتمد من الإدارة بس', async () => {
    const a = await createCard('+12125550182');
    const b = await createCard('+12125550183');
    expect((await req('POST', '/referrals', 'admin', { referrer_family_id: a.family.id, referred_family_id: a.family.id })).status).toBe(400);
    const r = await req('POST', '/referrals', 'admin', { referrer_family_id: a.family.id, referred_family_id: b.family.id });
    expect(r.status).toBe(201);
    expect((await req('POST', '/referrals', 'admin', { referrer_family_id: a.family.id, referred_family_id: b.family.id })).status).toBe(409);
    const ref = r.json.referral;
    const body = { reward_status: 'approved', reward_value: 2000, reward_currency: 'USD', expected_updated_at: ref.updated_at };
    expect((await req('PATCH', `/referrals/${ref.id}/reward`, 'sales', body)).status).toBe(403);
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    // The admin created this referral; the refusal is separation of duties, not a blanket admin ban.
    const before = await env.DB.prepare('SELECT * FROM referrals WHERE id=?1').bind(ref.id).first();
    const auditBefore = await n('SELECT COUNT(*) AS n FROM audit_log'), eventsBefore = await n('SELECT COUNT(*) AS n FROM events');
    expect(await req('PATCH', `/referrals/${ref.id}/reward`, 'admin', body)).toMatchObject({status:409,json:{error:{code:'conflict',message:'لازم اعتماد المكافأة من غير المنشئ'}}});
    expect(await env.DB.prepare('SELECT * FROM referrals WHERE id=?1').bind(ref.id).first()).toEqual(before);
    expect(await n('SELECT COUNT(*) AS n FROM audit_log')).toBe(auditBefore);
    expect(await n('SELECT COUNT(*) AS n FROM events')).toBe(eventsBefore);
    const ok = await req('PATCH', `/referrals/${ref.id}/reward`, 'owner', body);
    expect(ok.json.referral).toMatchObject({ reward_status: 'approved', approved_by: 'u_owner', reward_value: 2000 });
    expect((await req('PATCH', `/referrals/${ref.id}/reward`, 'owner', { reward_status: 'approved', reward_value: 1, reward_currency: 'USD', expected_updated_at: ok.json.referral.updated_at })).status).toBe(409);
  });

  it('مكافأة الإحالة: التسويق يشوف الإحالة من غير قيمة المكافأة ولا عملتها، والمالك والأدمن يشوفوها', async () => {
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    const a = await createCard('+12125550391'), b = await createCard('+12125550392');
    const r = await req('POST', '/referrals', 'admin', { referrer_family_id: a.family.id, referred_family_id: b.family.id });
    const ok = await req('PATCH', `/referrals/${r.json.referral.id}/reward`, 'owner', { reward_status: 'approved', reward_value: 2000, reward_currency: 'USD', expected_updated_at: r.json.referral.updated_at });
    expect(ok.json.referral).toMatchObject({ reward_status: 'approved', reward_value: 2000 });
    for (const role of ['owner', 'admin'] as const) expect((await req('GET', `/families/${a.family.id}`, role)).json.referrals[0]).toMatchObject({ reward_status: 'approved', reward_value: 2000, reward_currency: 'USD' });
    const mk = await req('GET', `/families/${a.family.id}`, 'marketing');
    expect(mk.json.referrals).toHaveLength(1);
    expect(mk.json.referrals[0]).toMatchObject({ reward_status: 'approved', reward_value: null, reward_currency: null });
    expect(JSON.stringify(mk.json)).not.toContain('2000');
  });

  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // reviewed by ChatGPT and Gemini only, not an independent human review
  it('REF-M01/M02/M03: marketing hides both currencies and every referral direction without changing staff views',async()=>{
    const a=await createCard('+12125550193'),b=await createCard('+12125550194'),c=await createCard('+12125550195');
    const refs=[];
    for(const [from,to,currency,amount] of [[a,b,'EGP',3179],[b,c,'USD',4281]] as const){
      const r=await req('POST','/referrals','admin',{referrer_family_id:from.family.id,referred_family_id:to.family.id});expect(r.status).toBe(201);
      const ok=await req('PATCH','/referrals/'+r.json.referral.id+'/reward','owner',{reward_status:'approved',reward_value:amount,reward_currency:currency,expected_updated_at:r.json.referral.updated_at});expect(ok.status).toBe(200);
      refs.push({id:r.json.referral.id,referrer_family_id:from.family.id,referred_family_id:to.family.id,reward_status:'approved',reward_value:amount,reward_currency:currency});
    }
    for(const role of ['owner','admin','sales','coordinator','marketing'] as const){
      for(const card of [a,b,c]){
        const r=await req('GET','/families/'+card.family.id,role);expect(r.status).toBe(200);
        const expected=refs.filter(x=>x.referrer_family_id===card.family.id||x.referred_family_id===card.family.id).map(x=>role==='marketing'?{...x,reward_value:null,reward_currency:null}:x);
        expect(r.json.referrals).toHaveLength(expected.length);
        for(const row of expected)expect(r.json.referrals).toContainEqual(expect.objectContaining(row));
      }
    }
  });

  it('خريطة الرسائل الجاهزة: الإدارة بتضيف، والكارت بياخد أول لمسة منها', async () => {
    expect((await req('POST', '/preapproved-messages', 'sales', { message_text: 'x' })).status).toBe(403);
    const pm = await req('POST', '/preapproved-messages', 'admin', { message_text: 'I want a free trial', campaign_id: 'c_fake', ad_id: 'ad_fake' });
    expect(pm.status).toBe(201);
    const c = await createCard('+12125550184', { preapproved_id: pm.json.message.id });
    expect(c).toMatchObject({ attribution: [expect.objectContaining({ campaign_id: 'c_fake', ad_id: 'ad_fake', touch: 'first' })] });
  });
});
