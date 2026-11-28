import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { dispatchEvent, EVENT_LEASE_MS, runOutbox } from '../src/worker/outbox';
import { MAX_EVENT_ATTEMPTS } from '../src/contracts/events';
import { cairoToday } from '../src/shared/time';
import { call, count, listenerControl, resetTables, testRuntime } from './support/harness';

const rt = testRuntime();
const later = (ms: number) => new Date(Date.now() + ms);

describe('مهمة ١ — outbox: الحدث مع التغيير في نفس db.batch()', () => {
  beforeEach(resetTables);

  it('التغيير وسطر الحدث بيتكتبوا مع بعض، والـ handler بيتنفذ بعد الرد', async () => {
    const res = await call(rt, 'POST', '/api/demo/items', { role: 'sales', body: { name: 'أسرة تجريبية' } });
    expect(res.status).toBe(201);
    const { id, eventId } = await res.json<{ id: string; eventId: string }>();
    expect(await count('SELECT COUNT(*) AS n FROM demo_items WHERE id = ?1', id)).toBe(1);
    const ev = await env.DB.prepare('SELECT name, status, payload_json FROM events WHERE id = ?1').bind(eventId).first<{ name: string; status: string; payload_json: string }>();
    expect(ev!.name).toBe('family.created');
    expect(JSON.parse(ev!.payload_json)).toEqual({ familyId: id });
    // waitUntil شغّل الـ dispatcher
    expect(ev!.status).toBe('done');
    expect(await count('SELECT COUNT(*) AS n FROM demo_effects WHERE event_id = ?1', eventId)).toBe(1);
  });

  it('لو أي كتابة في الـ batch فشلت: لا التغيير ولا الحدث بيتكتبوا', async () => {
    const res = await call(rt, 'POST', '/api/demo/items-bad', { role: 'sales' });
    expect(res.status).toBe(500);
    expect(await count('SELECT COUNT(*) AS n FROM demo_items')).toBe(0);
    expect(await count('SELECT COUNT(*) AS n FROM events')).toBe(0);
  });

  it('الـ handler بيتنفذ مرة واحدة حتى لو الـ Cron عاد الحدث', async () => {
    const res = await call(rt, 'POST', '/api/demo/items', { role: 'sales', body: { name: 'x' } });
    const { eventId } = await res.json<{ eventId: string }>();
    expect(listenerControl.calls).toBe(1);

    // الـ Cron بيلف تاني — الحدث done فمبيتلمش.
    await runOutbox(env, rt, later(EVENT_LEASE_MS + 1000));
    // حتى لو الحدث رجع pending (تشغيلة اتقطعت قبل ما تعلّم done) — event_handlers_done بيمنع التكرار.
    await env.DB.prepare("UPDATE events SET status = 'pending' WHERE id = ?1").bind(eventId).run();
    await runOutbox(env, rt, later(EVENT_LEASE_MS + 2000));
    await runOutbox(env, rt, later(EVENT_LEASE_MS + 3000));

    expect(listenerControl.calls).toBe(1);
    expect(await count('SELECT COUNT(*) AS n FROM demo_effects WHERE event_id = ?1', eventId)).toBe(1);
    expect(await count('SELECT COUNT(*) AS n FROM event_handlers_done WHERE event_id = ?1', eventId)).toBe(1);
    expect(await count("SELECT COUNT(*) AS n FROM events WHERE id = ?1 AND status = 'done'", eventId)).toBe(1);
  });

  it('تشغيلتين في نفس اللحظة (waitUntil + Cron) ← الأثر مرة واحدة', async () => {
    listenerControl.alwaysFail = true; // نخلي الحدث يفضل pending بعد الطلب
    const res = await call(rt, 'POST', '/api/demo/items', { role: 'sales', body: { name: 'x' } });
    const { eventId } = await res.json<{ eventId: string }>();
    listenerControl.alwaysFail = false;
    listenerControl.failTimes = 0;
    const t = later(5 * 60_000 + 1000);
    const results = await Promise.all([dispatchEvent(env, rt, eventId, t), dispatchEvent(env, rt, eventId, t), runOutbox(env, rt, t)]);
    expect(results).toBeDefined();
    expect(await count('SELECT COUNT(*) AS n FROM demo_effects WHERE event_id = ?1', eventId)).toBe(1);
  });
});

describe('مهمة ١ — outbox: فشل الـ handler وإعادة المحاولة', () => {
  beforeEach(resetTables);

  it('handler بيفشل ← بيتعاد لحد ٥ مرات ← بعدها failed + مهمة تنبيه (مرة واحدة)', async () => {
    listenerControl.alwaysFail = true;
    const res = await call(rt, 'POST', '/api/demo/items', { role: 'sales', body: { name: 'x' } });
    const { eventId } = await res.json<{ eventId: string }>();
    // المحاولة ١ حصلت بعد الرد.
    let ev = await env.DB.prepare('SELECT status, attempts, last_error FROM events WHERE id = ?1').bind(eventId).first<{ status: string; attempts: number; last_error: string }>();
    expect(ev).toMatchObject({ status: 'failed', attempts: 1 });
    expect(ev!.last_error).toContain('listener.onCreated: boom');

    const retryStart = Date.now(), retryAt = (minutes: number) => new Date(retryStart + minutes * 60_000);
    for (const minutes of [6, 16, 36, 76, 86, 96, 106]) await runOutbox(env, rt, retryAt(minutes));

    ev = await env.DB.prepare('SELECT status, attempts FROM events WHERE id = ?1').bind(eventId).first();
    expect(ev).toMatchObject({ status: 'failed', attempts: MAX_EVENT_ATTEMPTS });
    expect(listenerControl.calls).toBe(MAX_EVENT_ATTEMPTS);
    expect(await count('SELECT COUNT(*) AS n FROM demo_effects')).toBe(0);

    const task = await env.DB.prepare("SELECT scope, type_key, status, assignee_id, family_id FROM tasks WHERE dedupe_key = ?1").bind(`event_failed:handler_failure:${cairoToday(retryAt(76))}`).first();
    expect(task).toEqual({ scope: 'system', type_key: 'system_alert', status: 'open', assignee_id: 'role:admin', family_id: null });
    expect(await count("SELECT COUNT(*) AS n FROM tasks WHERE type_key = 'system_alert'")).toBe(1);
    expect(await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'tasks' AND entity_id = (SELECT id FROM tasks WHERE dedupe_key=?1) AND action='create'", `event_failed:handler_failure:${cairoToday(retryAt(76))}`)).toBe(1);
  });

  it('handler فشل مرتين وبعدين نجح ← done والأثر مرة واحدة ومفيش تنبيه', async () => {
    listenerControl.failTimes = 2;
    const res = await call(rt, 'POST', '/api/demo/items', { role: 'sales', body: { name: 'x' } });
    const { eventId } = await res.json<{ eventId: string }>();
    const retryStart = Date.now();
    for (const minutes of [1, 6, 16]) await runOutbox(env, rt, new Date(retryStart + minutes * 60_000));
    const ev = await env.DB.prepare('SELECT status, attempts FROM events WHERE id = ?1').bind(eventId).first();
    expect(ev).toMatchObject({ status: 'done', attempts: 2 });
    expect(await count('SELECT COUNT(*) AS n FROM demo_effects WHERE event_id = ?1', eventId)).toBe(1);
    expect(await count('SELECT COUNT(*) AS n FROM tasks')).toBe(0);
  });

  it('مسؤول مهام النظام بيتاخد من settings لو موجود', async () => {
    await env.DB.prepare(
      "INSERT INTO settings (id, key, value_json, created_at, updated_at) VALUES ('s1', 'tasks.system_alert_assignee_id', '\"u_admin_1\"', 'now', 'now') ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
    ).run();
    listenerControl.alwaysFail = true;
    const res = await call(rt, 'POST', '/api/demo/items', { role: 'sales', body: { name: 'x' } });
    const { eventId } = await res.json<{ eventId: string }>();
    const retryStart = Date.now(), retryAt = (minutes: number) => new Date(retryStart + minutes * 60_000);
    for (const minutes of [6, 16, 36, 76]) await runOutbox(env, rt, retryAt(minutes));
    expect(await env.DB.prepare('SELECT status, attempts FROM events WHERE id=?1').bind(eventId).first()).toEqual({status:'failed', attempts:MAX_EVENT_ATTEMPTS});
    const t = await env.DB.prepare('SELECT assignee_id FROM tasks WHERE dedupe_key = ?1').bind(`event_failed:handler_failure:${cairoToday(retryAt(76))}`).first();
    expect(t).toEqual({ assignee_id: 'u_admin_1' });
    await env.DB.prepare("DELETE FROM settings WHERE key = 'tasks.system_alert_assignee_id'").run();
  });
});
