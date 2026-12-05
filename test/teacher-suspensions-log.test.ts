// سجل تعليق الطوارئ (0170): كل تعليق بيسيب سطر — مربوط بحساب أو لأ — ومعاه السبب والملاحظة والكاتب.
// قبل 0170: المدرس اللي مش مربوط بحساب كان بيتعلّق من غير أي سطر سجل. والسجلات القديمة بتتقرا من audit_log.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { loginFull, resetAuth, seedUser, send } from './support/auth-harness';

beforeEach(resetAuth);

const insertTeacher = async (id: string, userId: string | null) => {
  const at = new Date().toISOString();
  await env.DB.prepare(`INSERT INTO teachers (id, user_id, name, gender, max_weekly_minutes, active, created_at, updated_at) VALUES (?1, ?2, 'Fake Teacher', 'female', 600, 1, ?3, ?3)`)
    .bind(id, userId, at).run();
  return at;
};

describe('سجل تعليق الطوارئ', () => {
  it('مدرس مش مربوط بحساب: التعليق بيسيب سطر في teacher_suspensions بالسبب والملاحظة، والمسار بيرجّعه', async () => {
    const owner = await seedUser('owner', { totp: true });
    const cookie = await loginFull(owner);
    const at = await insertTeacher('tch_susp_1', null);
    const res = await send('POST', '/teachers/tch_susp_1/suspend', { cookie, body: { expected_updated_at: at, reason_key: 'conduct', note: 'شكوى متكررة من أسرتين' } });
    expect(res.status).toBe(200);
    const row = await env.DB.prepare("SELECT user_id, reason_key, note, actor FROM teacher_suspensions WHERE teacher_id='tch_susp_1'")
      .first<{ user_id: string | null; reason_key: string | null; note: string | null; actor: string }>();
    expect(row?.user_id).toBeNull();
    expect(row?.reason_key).toBe('conduct');
    expect(row?.note).toBe('شكوى متكررة من أسرتين');
    expect(row?.actor).toBe(`user:${owner.id}`);

    const list = await send('GET', '/teachers/tch_susp_1/suspensions', { cookie });
    expect(list.status).toBe(200);
    const rows = list.json as { reason_key: string | null; note: string | null; actor_name: string | null; legacy: boolean }[];
    expect(rows).toHaveLength(1);
    expect(rows[0].reason_key).toBe('conduct');
    expect(rows[0].note).toBe('شكوى متكررة من أسرتين');
    expect(rows[0].actor_name).toBe('Test owner');
    expect(rows[0].legacy).toBe(false);
  });

  it('السجلات القديمة (قبل 0170) بتتقرا من audit_log ومن غير ما تتكرر مع سطر الجدول', async () => {
    const owner = await seedUser('owner', { totp: true });
    const cookie = await loginFull(owner);
    await insertTeacher('tch_susp_2', null);
    const oldAt = '2026-11-01T10:00:00.000Z';
    await env.DB.prepare("INSERT INTO teacher_suspensions (id, teacher_id, user_id, suspended_at, created_at, created_by, updated_at) VALUES ('tsusp_old_2', 'tch_susp_2', NULL, ?1, ?1, 'user:x', ?1)")
      .bind(oldAt).run();
    await env.DB.prepare("INSERT INTO audit_log (id, user_id, actor, entity, entity_id, action, before_json, after_json, request_id, at) VALUES ('aud_old_2', NULL, ?1, 'teachers', 'tch_susp_2', 'emergency_suspend', NULL, ?2, NULL, ?3)")
      .bind(`user:${owner.id}`, JSON.stringify({ active: 0, reason_key: 'other', note: 'ملاحظة قديمة' }), oldAt).run();
    // تعليق قديم مالوش سطر في الجدول خالص (المدرس كان مش مربوط بحساب)
    await env.DB.prepare("INSERT INTO audit_log (id, user_id, actor, entity, entity_id, action, before_json, after_json, request_id, at) VALUES ('aud_old_3', NULL, ?1, 'teachers', 'tch_susp_2', 'emergency_suspend', NULL, ?2, NULL, '2026-10-01T10:00:00.000Z')")
      .bind(`user:${owner.id}`, JSON.stringify({ active: 0, reason_key: 'security_concern', note: 'سجل قديم' })).run();

    const list = await send('GET', '/teachers/tch_susp_2/suspensions', { cookie });
    expect(list.status).toBe(200);
    const rows = list.json as { at: string; reason_key: string | null; legacy: boolean }[];
    // السطر اللي في الجدول مرة واحدة (مش مرتين من الـaudit)، والقديم اللي ملهوش سطر جاي من audit_log
    expect(rows.map((r) => r.at)).toEqual([oldAt, '2026-10-01T10:00:00.000Z']);
    expect(rows[0].legacy).toBe(false);
    expect(rows[1].legacy).toBe(true);
    expect(rows[1].reason_key).toBe('security_concern');
  });

  it('الملاحظة بتتمسح عند إخفاء الهوية (NULL) لكن ممنوع أي تعديل تاني عليها', async () => {
    const owner = await seedUser('owner', { totp: true });
    const cookie = await loginFull(owner);
    const at = await insertTeacher('tch_susp_4', null);
    expect((await send('POST', '/teachers/tch_susp_4/suspend', { cookie, body: { expected_updated_at: at, reason_key: 'other', note: 'ملاحظة فيها اسم' } })).status).toBe(200);
    const id = (await env.DB.prepare("SELECT id FROM teacher_suspensions WHERE teacher_id='tch_susp_4'").first<{ id: string }>())!.id;
    // الإخفاء: note → NULL مسموح
    await env.DB.prepare('UPDATE teacher_suspensions SET note = NULL WHERE id = ?1').bind(id).run();
    expect((await env.DB.prepare('SELECT note FROM teacher_suspensions WHERE id = ?1').bind(id).first<{ note: string | null }>())!.note).toBeNull();
    // أي تعديل تاني مرفوض: من NULL لنص، وتغيير السبب
    await expect(env.DB.prepare("UPDATE teacher_suspensions SET note = 'نص تاني' WHERE id = ?1").bind(id).run()).rejects.toThrow(/append_only/);
    await expect(env.DB.prepare("UPDATE teacher_suspensions SET reason_key = 'conduct' WHERE id = ?1").bind(id).run()).rejects.toThrow(/append_only/);
  });

  it('الصلاحية: حساب مش مالك/إدارة مش بيقرا السجل', async () => {
    await insertTeacher('tch_susp_3', null);
    const sales = await seedUser('sales');
    const cookie = await loginFull(sales);
    expect((await send('GET', '/teachers/tch_susp_3/suspensions', { cookie })).status).toBe(403);
  });
});
